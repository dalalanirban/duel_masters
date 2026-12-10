import type { CardDefinition } from '../../types/card.ts';
import type {
  CardInstance,
  CreatureInstance,
  GameAction,
  GameState,
  PlayerId,
  ZoneCardOption,
  ZoneSelectionInteraction
} from '../types.ts';
import {
  getCardCapabilities,
  getOpponentId,
  normalizeRace
} from '../cardUtils.ts';
import { canCastSpell } from '../spells.ts';
import { canSummonCreature, findAllValidVortexBaitPairs, isEvolutionCreature, isValidEvolutionBait, isVortexEvolution } from '../evolution.ts';
import { canPayManaCost, getEffectiveManaCost, isMultiCivilization } from '../mana.ts';
import { getCreatureEffectivePower, hasCreatureBlocker, hasCreatureSpeedAttacker } from '../continuous.ts';
import { canActivateTapAbility } from '../tapAbilities.ts';
import { getSpellTargetRequirement, isUntargetableByOpponent } from '../targeting.ts';
import { shouldAiActivateSilentSkill } from '../advancedMechanics.ts';
import { step } from '../reducer.ts';
import {
  type AiDifficulty,
  evaluateGameState,
  rankRacesForAi
} from './aiEvaluator.ts';
import {
  buildTapAbilityCandidates,
  chooseAttackAction,
  chooseBlockAction,
  hasGuaranteedLethalThisTurn,
  resolveBasicInteractionAction,
  runAttackPhasePreview
} from './aiCombat.ts';
import {
  computePublicStateSeed,
  getPublicStateFingerprint,
  isMaskedDummyCard,
  maskHiddenInfo,
  withDeterministicRandom
} from './maskHiddenInfo.ts';

interface CachedStep {
  action: GameAction;
  nextFingerprint: string;
}

interface PlanCacheEntry {
  expectedFingerprint: string;
  steps: CachedStep[];
}

const turnPlanCache = new Map<PlayerId, PlanCacheEntry>();

function isTutorCard(card: CardDefinition): boolean {
  const n = getCardCapabilities(card).nameLower;
  const r = card.rulesText || '';
  return (
    n.includes('dimension gate') ||
    n.includes('crystal memory') ||
    n.includes('logic cube') ||
    n.includes('kachua') ||
    n.includes('charmilia') ||
    n.includes('live and breathe') ||
    /search your deck/i.test(r)
  );
}

/**
 * Executes a single action inside deterministic PRNG and settles intermediate interactions
 * up to a small safety cap. Uses canonically sorted own deck ONLY for tutor actions so
 * natural topdeck draws remain strictly hidden.
 */
export function simulateActionToSettled(
  rawOrMaskedState: GameState,
  action: GameAction,
  viewerPlayer: PlayerId,
  difficulty: AiDifficulty = 'master',
  preserveOwnDeckForTutor: boolean = false
): GameState {
  const masked = maskHiddenInfo(rawOrMaskedState, viewerPlayer, {
    preserveOwnDeckForTutor
  });
  const seed = computePublicStateSeed(masked, viewerPlayer);

  return withDeterministicRandom(seed, () => {
    let cur = step(masked, action);
    let guard = 0;
    while (cur.pendingInteraction && !cur.winner && guard < 8) {
      guard += 1;
      const inter = cur.pendingInteraction;
      const actor: PlayerId =
        'defendingPlayer' in inter ? inter.defendingPlayer : inter.player;
      const nextAct =
        inter.type === 'BLOCK_DECLARATION' || inter.type === 'BLOCKER_CHOICE'
          ? chooseBlockAction(cur, actor, difficulty)
          : resolveBasicInteractionAction(cur, actor, difficulty);
      if (!nextAct) break;
      const nextState = step(cur, nextAct);
      if (nextState === cur) break;
      cur = nextState;
    }
    return cur;
  });
}

function getCreatureStrengthScore(c: CreatureInstance, state: GameState): number {
  const owner = state.players[c.owner];
  const opp = state.players[getOpponentId(c.owner)];
  const n = getCardCapabilities(c.card).nameLower;
  let s = getCreatureEffectivePower(c, false, owner, opp, state.activePlayer !== c.owner, state);
  if (n.includes('cocco lupia') || n.includes('mist rias') || n.includes('alcadeias') || n.includes('petrova')) {
    s += 10000;
  }
  return s;
}

function buildBaitCandidates(card: CardDefinition, state: GameState, aiPlayer: PlayerId): Array<{
  baitId?: string;
  baitIds?: string[];
}> {
  const bz = state.players[aiPlayer].battleZone;
  if (isVortexEvolution(card)) {
    const pairs = findAllValidVortexBaitPairs(card, bz);
    if (pairs.length === 0) return [];
    const sorted = [...pairs].sort(
      (a, b) =>
        getCreatureStrengthScore(a[0], state) +
        getCreatureStrengthScore(a[1], state) -
        (getCreatureStrengthScore(b[0], state) + getCreatureStrengthScore(b[1], state))
    );
    return [{ baitIds: [sorted[0][0].instanceId, sorted[0][1].instanceId] }];
  }

  const validBaits = bz
    .filter((c) => isValidEvolutionBait(card, c))
    .sort((a, b) => getCreatureStrengthScore(a, state) - getCreatureStrengthScore(b, state));
  if (validBaits.length === 0) return [];

  const picked: Array<{ baitId: string }> = [{ baitId: validBaits[0].instanceId }];
  const untappedAlt = validBaits.find(
    (b) => b.instanceId !== validBaits[0].instanceId && b.isTapped !== validBaits[0].isTapped
  );
  if (untappedAlt) {
    picked.push({ baitId: untappedAlt.instanceId });
  }
  return picked;
}

function buildSpellTargetCandidates(
  card: CardDefinition,
  state: GameState,
  aiPlayer: PlayerId
): Array<string[] | undefined> {
  const req = getSpellTargetRequirement(card, state, aiPlayer);
  if (req.minTargets > req.validTargetIds.length) return [];

  const oppId = getOpponentId(aiPlayer);
  const aiState = state.players[aiPlayer];
  const oppState = state.players[oppId];
  const nameLower = getCardCapabilities(card).nameLower;

  if (!req.requiresTarget && req.validTargetIds.length === 0) {
    return [undefined];
  }

  if (req.validTargetIds.length === 0) {
    return req.minTargets === 0 ? [undefined] : [];
  }

  const isFriendlyBuff =
    /energy charger|colossus boost|protective force|magma gazer|burning power|sonic wing|cosmic wing|laser wing|miracle portal|fists of forever|lunar charger|supersonic jet pack|venom charger/i.test(
      nameLower
    );

  const oppTargets = oppState.battleZone.filter((c) => req.validTargetIds.includes(c.instanceId));
  const ownTargets = aiState.battleZone.filter((c) => req.validTargetIds.includes(c.instanceId));

  if (isFriendlyBuff) {
    if (ownTargets.length === 0) return [];
    const rankedFriendly = [...ownTargets].sort((a, b) => {
      const aAtk =
        !a.isTapped &&
        (!hasCreatureSpeedAttacker(a, aiState.battleZone, state, aiPlayer) ? a.summonedTurn < state.turn : true)
          ? 1
          : 0;
      const bAtk =
        !b.isTapped &&
        (!hasCreatureSpeedAttacker(b, aiState.battleZone, state, aiPlayer) ? b.summonedTurn < state.turn : true)
          ? 1
          : 0;
      if (aAtk !== bAtk) return bAtk - aAtk;
      return (
        getCreatureEffectivePower(b, true, aiState, oppState, false, state) -
        getCreatureEffectivePower(a, true, aiState, oppState, false, state)
      );
    });

    const out: Array<string[] | undefined> = [];
    const maxT = Math.min(req.maxTargets || 1, rankedFriendly.length);
    out.push(rankedFriendly.slice(0, maxT).map((c) => c.instanceId));
    if (rankedFriendly.length > 1 && maxT === 1) {
      out.push([rankedFriendly[1].instanceId]);
    }
    return out;
  }

  // Non-friendly offensive/utility spells: avoid casting pure offensive targeting spells only onto own board
  if (oppTargets.length === 0) {
    const rulesWithoutReminders = (card.rulesText || '').toLowerCase().replace(/\([^)]*\)/g, ' ');
    const hasNonTargetBenefit =
      /\bdraw\b|put the top|add the top|tap all|destroy all|return .* from your graveyard|search your deck|mana zone|graveyard|look at the top/i.test(
        rulesWithoutReminders
      );
    if (!hasNonTargetBenefit && req.minTargets === 0) {
      return [];
    }
    if (!hasNonTargetBenefit && req.minTargets > 0 && ownTargets.length > 0) {
      return [];
    }
    return [req.minTargets === 0 ? [] : [ownTargets[0].instanceId]];
  }

  const out: Array<string[] | undefined> = [];
  const byPowerDesc = [...oppTargets].sort(
    (a, b) =>
      getCreatureEffectivePower(b, false, oppState, aiState, true, state) -
      getCreatureEffectivePower(a, false, oppState, aiState, true, state)
  );
  const maxT = Math.min(req.maxTargets || 1, byPowerDesc.length);
  out.push(byPowerDesc.slice(0, maxT).map((c) => c.instanceId));

  // Alternative target candidate: highest untapped blocker / untapped creature first
  const byUntappedBlocker = [...oppTargets].sort((a, b) => {
    const aRank =
      (!a.isTapped && hasCreatureBlocker(a, oppState.battleZone, aiState.battleZone, oppState) ? 2 : 0) +
      (!a.isTapped ? 1 : 0);
    const bRank =
      (!b.isTapped && hasCreatureBlocker(b, oppState.battleZone, aiState.battleZone, oppState) ? 2 : 0) +
      (!b.isTapped ? 1 : 0);
    if (aRank !== bRank) return bRank - aRank;
    return (
      getCreatureEffectivePower(b, false, oppState, aiState, true, state) -
      getCreatureEffectivePower(a, false, oppState, aiState, true, state)
    );
  });
  const altIds = byUntappedBlocker.slice(0, maxT).map((c) => c.instanceId);
  if (altIds.join(',') !== out[0]?.join(',')) {
    out.push(altIds);
  }

  return out;
}

function generateMainPhaseCandidates(
  state: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty
): Array<{ action: GameAction; isTutor: boolean }> {
  const aiState = state.players[aiPlayer];
  const oppId = getOpponentId(aiPlayer);
  const oppState = state.players[oppId];
  const actions: Array<{ action: GameAction; isTutor: boolean }> = [];
  const seenCardIds = new Set<string>();

  // 1. Creatures (summon & evolution)
  for (const item of aiState.hand) {
    if (isMaskedDummyCard(item.card)) continue;
    if (!item.card.type.includes('Creature')) continue;
    if (seenCardIds.has(`CR:${item.card.id}`)) continue;
    if (!canSummonCreature(state, aiPlayer, item.card).allowed) continue;
    if (!canPayManaCost(aiState.manaZone, item.card, aiState.battleZone, oppState.battleZone)) continue;

    seenCardIds.add(`CR:${item.card.id}`);

    if (isEvolutionCreature(item.card)) {
      const baitChoices = buildBaitCandidates(item.card, state, aiPlayer);
      for (const bait of baitChoices) {
        actions.push({
          action: {
            type: 'SUMMON_CREATURE',
            player: aiPlayer,
            cardInstanceId: item.instanceId,
            baitInstanceId: bait.baitId,
            baitInstanceIds: bait.baitIds
          },
          isTutor: isTutorCard(item.card)
        });
      }
    } else {
      actions.push({
        action: {
          type: 'SUMMON_CREATURE',
          player: aiPlayer,
          cardInstanceId: item.instanceId
        },
        isTutor: isTutorCard(item.card)
      });
    }
  }

  // 2. Spells
  for (const item of aiState.hand) {
    if (isMaskedDummyCard(item.card)) continue;
    if (item.card.type !== 'Spell') continue;
    if (seenCardIds.has(`SP:${item.card.id}`)) continue;
    if (!canCastSpell(state, aiPlayer, item.card).allowed) continue;
    if (!canPayManaCost(aiState.manaZone, item.card, aiState.battleZone, oppState.battleZone)) continue;

    seenCardIds.add(`SP:${item.card.id}`);
    const targetSets = buildSpellTargetCandidates(item.card, state, aiPlayer);
    for (const targets of targetSets) {
      actions.push({
        action: {
          type: 'CAST_SPELL',
          player: aiPlayer,
          cardInstanceId: item.instanceId,
          targets
        },
        isTutor: isTutorCard(item.card)
      });
    }
  }

  // 3. Beneficial Main-phase `$tap` abilities (skip for casual to keep depth trivial)
  if (difficulty !== 'casual') {
    const seenTapIds = new Set<string>();
    for (const c of aiState.battleZone) {
      if (!canActivateTapAbility(state, c, aiPlayer).valid) continue;
      if (seenTapIds.has(c.card.id)) continue;
      seenTapIds.add(c.card.id);
      const tapActs = buildTapAbilityCandidates(state, c, aiPlayer);
      for (const act of tapActs.slice(0, 2)) {
        actions.push({
          action: act,
          isTutor: /kachua|charmilia/i.test(c.card.name)
        });
      }
    }
  }

  return actions;
}

function scoreSettledMainLeaf(
  state: GameState,
  aiPlayer: PlayerId,
  depth: number,
  difficulty: AiDifficulty,
  enableAttackPreview: boolean = true
): number {
  const baseEval = evaluateGameState(state, aiPlayer, difficulty);
  if (difficulty === 'casual') {
    return baseEval - depth * 4;
  }

  // Refinement #1: Main-to-Attack lethal coupling (+500_000 for guaranteed lethal this turn!)
  if (hasGuaranteedLethalThisTurn(state, aiPlayer)) {
    return baseEval + 500_000 - depth * 4;
  }

  // Run combat rollout when requested (e.g. spell/evo/SA/tap changed this turn's combat upside or final leaf)
  if (difficulty === 'master' && enableAttackPreview) {
    const attackScore = runAttackPhasePreview(state, aiPlayer, difficulty);
    return Math.max(baseEval, Math.round(attackScore * 0.92 + baseEval * 0.08)) - depth * 4;
  }

  return baseEval - depth * 4;
}

interface MainPlanResult {
  score: number;
  steps: CachedStep[];
  finalState: GameState;
}

function computeTopNHitProb(total: number, hits: number, n: number): number {
  if (total <= 0 || hits <= 0 || n <= 0) return 0;
  const draws = Math.min(n, total);
  if (hits > total - draws) return 1;
  let missProb = 1;
  for (let i = 0; i < draws; i++) {
    missProb *= (total - hits - i) / (total - i);
  }
  return Math.max(0, Math.min(1, 1 - missProb));
}

function getUnorderedOwnDeckStats(
  state: GameState,
  aiPlayer: PlayerId
): { total: number; blockers: number; water: number; lightOrDark: number } {
  const deck = state.players[aiPlayer].deck;
  let blockers = 0;
  let water = 0;
  let lightOrDark = 0;
  for (const d of deck) {
    if (getCardCapabilities(d.card).isBlocker) blockers += 1;
    const civs = d.card.civilizations || [];
    if (civs.includes('Water')) water += 1;
    if (civs.includes('Light') || civs.includes('Darkness')) lightOrDark += 1;
  }
  return { total: deck.length, blockers, water, lightOrDark };
}

function planMainSequence(
  maskedStartState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty,
  budget: { nodesLeft: number; deadlineMs: number },
  unorderedOwnDeckStats?: { total: number; blockers: number; water: number; lightOrDark: number }
): MainPlanResult {
  const beamWidth = difficulty === 'master' ? 4 : difficulty === 'tactical' ? 2 : 1;
  const maxDepth = difficulty === 'master' ? 3 : difficulty === 'tactical' ? 2 : 1;

  const passAction: GameAction = { type: 'PASS_PHASE', player: aiPlayer };
  const passScore = scoreSettledMainLeaf(maskedStartState, aiPlayer, 0, difficulty);
  let bestPlan: MainPlanResult = {
    score: passScore,
    steps: [
      {
        action: passAction,
        nextFingerprint: getPublicStateFingerprint(
          simulateActionToSettled(maskedStartState, passAction, aiPlayer, difficulty),
          aiPlayer
        )
      }
    ],
    finalState: maskedStartState
  };

  interface BeamNode {
    state: GameState;
    steps: CachedStep[];
    staticScore: number;
    finalScore: number;
    unorderedBonus: number;
  }

  let frontier: BeamNode[] = [
    {
      state: maskedStartState,
      steps: [],
      staticScore: passScore,
      finalScore: passScore,
      unorderedBonus: 0
    }
  ];

  for (let depth = 1; depth <= maxDepth; depth++) {
    if (budget.nodesLeft <= 0 || Date.now() > budget.deadlineMs) break;
    const nextNodes: BeamNode[] = [];
    const seenFingerprints = new Set<string>();

    for (const node of frontier) {
      if (node.state.winner || node.state.phase !== 'MAIN') continue;
      if (budget.nodesLeft <= 0 || Date.now() > budget.deadlineMs) break;

      const candidates = generateMainPhaseCandidates(node.state, aiPlayer, difficulty);
      // Priority sort by highest cost / impact so node caps always preserve big plays & engine pieces
      candidates.sort((a, b) => {
        const getCost = (act: GameAction): number => {
          if (act.type === 'SUMMON_CREATURE' || act.type === 'CAST_SPELL') {
            const cardInst = node.state.players[aiPlayer].hand.find(
              (h) => h.instanceId === act.cardInstanceId
            );
            return cardInst
              ? getEffectiveManaCost(
                  cardInst.card,
                  node.state.players[aiPlayer].battleZone,
                  node.state.players[getOpponentId(aiPlayer)].battleZone
                )
              : 0;
          }
          return 3;
        };
        return getCost(b.action) - getCost(a.action);
      });

      const maxPerNode = difficulty === 'master' ? 8 : 5;
      for (const { action, isTutor } of candidates.slice(0, maxPerNode)) {
        if (budget.nodesLeft <= 0 || Date.now() > budget.deadlineMs) break;
        budget.nodesLeft -= 1;

        const sim = simulateActionToSettled(node.state, action, aiPlayer, difficulty, isTutor);
        const fp = getPublicStateFingerprint(sim, aiPlayer);
        if (seenFingerprints.has(fp)) continue;
        seenFingerprints.add(fp);

        const stepList: CachedStep[] = [...node.steps, { action, nextFingerprint: fp }];
        const affectsCombatThisTurn =
          action.type === 'CAST_SPELL' ||
          action.type === 'ACTIVATE_TAP_ABILITY' ||
          depth === maxDepth ||
          (action.type === 'SUMMON_CREATURE' && sim.players[aiPlayer].battleZone.some((c) => c.summonedTurn === sim.turn && hasCreatureSpeedAttacker(c, sim.players[aiPlayer].battleZone, sim, aiPlayer))) ||
          isEvolutionCreature(
            node.state.players[aiPlayer].hand.find(
              (h) => h.instanceId === (action.type === 'SUMMON_CREATURE' ? action.cardInstanceId : '')
            )?.card || ({} as CardDefinition)
          );
        const playedCard =
          action.type === 'CAST_SPELL' || action.type === 'SUMMON_CREATURE'
            ? node.state.players[aiPlayer].hand.find((h) => h.instanceId === action.cardInstanceId)?.card
            : undefined;
        let stepUnorderedBonus = node.unorderedBonus;
        if (playedCard && unorderedOwnDeckStats && unorderedOwnDeckStats.total > 0) {
          const playedName = getCardCapabilities(playedCard).nameLower;
          if (playedName.includes('rise and shine')) {
            const pHit = computeTopNHitProb(unorderedOwnDeckStats.total, unorderedOwnDeckStats.blockers, 4);
            const emptyHandOffset = sim.players[aiPlayer].hand.length === 0 ? 380 : 0;
            stepUnorderedBonus += Math.round(pHit * (960 + emptyHandOffset));
          } else if (playedName.includes('psychic shaper')) {
            const draws = Math.min(4, unorderedOwnDeckStats.total);
            const expectedWater = draws * (unorderedOwnDeckStats.water / unorderedOwnDeckStats.total);
            // Only cast if deck has healthy Water density and won't mill near deck-out
            if (unorderedOwnDeckStats.total >= 6) {
              stepUnorderedBonus += Math.round(expectedWater * 860);
            }
          } else if (playedName.includes('marinomancer') && unorderedOwnDeckStats.total >= 5) {
            const draws = Math.min(3, unorderedOwnDeckStats.total);
            const expectedHits = draws * (unorderedOwnDeckStats.lightOrDark / unorderedOwnDeckStats.total);
            stepUnorderedBonus += Math.round(expectedHits * 840);
          }
        }

        const leafScore =
          scoreSettledMainLeaf(sim, aiPlayer, depth, difficulty, affectsCombatThisTurn) + stepUnorderedBonus;
        const staticEval = evaluateGameState(sim, aiPlayer, difficulty) + stepUnorderedBonus;

        if (leafScore > bestPlan.score) {
          const passSim =
            sim.phase === 'MAIN'
              ? simulateActionToSettled(sim, passAction, aiPlayer, difficulty)
              : sim;
          const tail: CachedStep[] =
            sim.phase === 'MAIN'
              ? [{ action: passAction, nextFingerprint: getPublicStateFingerprint(passSim, aiPlayer) }]
              : [];
          bestPlan = {
            score: leafScore,
            steps: [...stepList, ...tail],
            finalState: sim
          };
        }

        // Only expand further if we still have potential plays or won't waste nodes
        if (!sim.winner && sim.phase === 'MAIN' && sim.players[aiPlayer].hand.length > 0) {
          nextNodes.push({
            state: sim,
            steps: stepList,
            staticScore: staticEval,
            finalScore: leafScore,
            unorderedBonus: stepUnorderedBonus
          });
        }
      }
    }

    if (nextNodes.length === 0) break;
    nextNodes.sort((a, b) => b.finalScore - a.finalScore || b.staticScore - a.staticScore);
    frontier = nextNodes.slice(0, beamWidth);
  }

  return bestPlan;
}

function chooseChargeAndMainPlan(
  rawState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty
): { action: GameAction; cachedSteps: CachedStep[] } {
  const masked = maskHiddenInfo(rawState, aiPlayer);
  const aiState = masked.players[aiPlayer];

  // Never charge final card in hand (leaves 0 cards) or after already charging
  if (aiState.manaChargedThisTurn || aiState.hand.length <= 1) {
    return {
      action: { type: 'PASS_PHASE', player: aiPlayer },
      cachedSteps: []
    };
  }

  const budget = {
    nodesLeft: difficulty === 'master' ? 48 : difficulty === 'tactical' ? 20 : 8,
    deadlineMs: Date.now() + 42
  };

  // Deduplicate charge options by (card.id, isMultiCivilization)
  const chargeCandidates: Array<{ cardInst: CardInstance; priority: number }> = [];
  const seenCharge = new Set<string>();
  const currentMana = aiState.manaZone.length;

  for (const h of aiState.hand) {
    if (isMaskedDummyCard(h.card)) continue;
    const isMulti = isMultiCivilization(h.card);
    const key = `${h.card.id}:${isMulti ? 1 : 0}`;
    if (seenCharge.has(key)) continue;
    seenCharge.add(key);

    // Order higher excess cost and duplicate mana charges first
    const copyCount = aiState.hand.filter((x) => x.card.id === h.card.id).length;
    const isExcess = h.card.manaCost > currentMana + 1 ? 10 : 0;
    const priority = isExcess + (copyCount > 1 ? 5 : 0) + (isMulti ? -1 : 1) + h.card.manaCost * 0.5;
    chargeCandidates.push({ cardInst: h, priority });
  }

  chargeCandidates.sort((a, b) => b.priority - a.priority);

  const unorderedOwnDeckStats = getUnorderedOwnDeckStats(rawState, aiPlayer);

  // Baseline: SKIP_CHARGE -> Main beam search
  const passChargeAct: GameAction = { type: 'PASS_PHASE', player: aiPlayer };
  const afterSkipState = simulateActionToSettled(masked, passChargeAct, aiPlayer, difficulty);
  const skipMainPlan = planMainSequence(afterSkipState, aiPlayer, difficulty, budget, unorderedOwnDeckStats);
  const skipNextFp = getPublicStateFingerprint(afterSkipState, aiPlayer);

  let bestScore = skipMainPlan.score;
  let bestAction: GameAction = passChargeAct;
  let bestFollowSteps: CachedStep[] =
    skipMainPlan.steps.length > 0 ? skipMainPlan.steps : [];

  // Re-key first main step with `skipNextFp` expected entry fingerprint
  const maxChargesToTest = difficulty === 'master' ? 5 : difficulty === 'tactical' ? 3 : 2;
  for (const cand of chargeCandidates.slice(0, maxChargesToTest)) {
    if (budget.nodesLeft <= 0 || Date.now() > budget.deadlineMs) break;

    const chargeAct: GameAction = {
      type: 'CHARGE_MANA',
      player: aiPlayer,
      cardInstanceId: cand.cardInst.instanceId
    };
    const afterChargeOnly = simulateActionToSettled(masked, chargeAct, aiPlayer, difficulty);
    const afterPassToMain = simulateActionToSettled(afterChargeOnly, passChargeAct, aiPlayer, difficulty);

    const chargeMainPlan = planMainSequence(afterPassToMain, aiPlayer, difficulty, budget, unorderedOwnDeckStats);

    if (chargeMainPlan.score > bestScore) {
      bestScore = chargeMainPlan.score;
      bestAction = chargeAct;
      bestFollowSteps = [
        {
          action: passChargeAct,
          nextFingerprint: getPublicStateFingerprint(afterPassToMain, aiPlayer)
        },
        ...chargeMainPlan.steps
      ];
    }
  }

  // Keep cache aligned strictly with exact state after `bestAction`
  void skipNextFp;
  return {
    action: bestAction,
    cachedSteps: bestFollowSteps
  };
}

function chooseZombieCarnivalSubset(
  interaction: ZoneSelectionInteraction,
  _state: GameState
): string[] {
  const byRace = new Map<string, ZoneCardOption[]>();
  for (const opt of interaction.options) {
    const races = opt.card.races || [];
    for (const r of races) {
      const k = normalizeRace(r);
      if (!k) continue;
      const list = byRace.get(k) || [];
      list.push(opt);
      byRace.set(k, list);
    }
  }

  let bestSubset: string[] = [];
  let bestGroupScore = -1;
  const maxPick = Math.max(1, interaction.maxSelections || 2);

  for (const group of byRace.values()) {
    const sorted = [...group].sort(
      (a, b) =>
        (b.card.power ?? b.card.manaCost * 1000) - (a.card.power ?? a.card.manaCost * 1000)
    );
    const subset = sorted.slice(0, maxPick);
    const groupScore = subset.reduce(
      (s, opt) => s + 1000 + Math.min(opt.card.power ?? 2000, 12000) * 0.25,
      0
    );
    if (groupScore > bestGroupScore) {
      bestGroupScore = groupScore;
      bestSubset = subset.map((s) => s.instanceId);
    }
  }

  if (bestSubset.length === 0 && interaction.options.length > 0 && interaction.minSelections > 0) {
    return [interaction.options[0].instanceId];
  }
  return bestSubset;
}

function resolveAiZoneSelection(
  rawState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty
): GameAction | null {
  const masked = maskHiddenInfo(rawState, aiPlayer);
  const interaction = masked.pendingInteraction;
  if (!interaction || interaction.type !== 'ZONE_SELECTION' || interaction.player !== aiPlayer) {
    return null;
  }

  const kind = interaction.actionKind;

  // 1. Race / Number Pickers
  if (
    kind === 'TAP_CHOOSE_RACE' ||
    kind === 'SPELL_CHOOSE_RACE' ||
    kind === 'CIP_CHOOSE_RACE' ||
    kind === 'CHOOSE_NUMBER'
  ) {
    if (kind === 'CHOOSE_NUMBER') {
      const numOpts = interaction.raceOptions || ['2000'];
      if (difficulty === 'casual' || numOpts.length <= 1) {
        return {
          type: 'RESOLVE_ZONE_SELECTION',
          player: aiPlayer,
          selectedIds: [],
          selectedRace: numOpts[0]
        };
      }
      let bestNum = numOpts[0];
      let bestNumScore = -Infinity;
      for (const nOpt of numOpts) {
        const act: GameAction = {
          type: 'RESOLVE_ZONE_SELECTION',
          player: aiPlayer,
          selectedIds: [],
          selectedRace: nOpt
        };
        const sim = simulateActionToSettled(masked, act, aiPlayer, difficulty);
        const s = evaluateGameState(sim, aiPlayer, difficulty);
        if (s > bestNumScore) {
          bestNumScore = s;
          bestNum = nOpt;
        }
      }
      return {
        type: 'RESOLVE_ZONE_SELECTION',
        player: aiPlayer,
        selectedIds: [],
        selectedRace: bestNum
      };
    }

    const ranked = rankRacesForAi(masked, aiPlayer, interaction.raceOptions);
    let bestRace = ranked[0] || interaction.raceOptions?.[0] || 'Liquid People';
    if (difficulty !== 'casual' && ranked.length > 1) {
      let bestScore = -Infinity;
      for (const rOpt of ranked.slice(0, 4)) {
        const act: GameAction = {
          type: 'RESOLVE_ZONE_SELECTION',
          player: aiPlayer,
          selectedIds: [],
          selectedRace: rOpt
        };
        const sim = simulateActionToSettled(masked, act, aiPlayer, difficulty);
        const s = evaluateGameState(sim, aiPlayer, difficulty);
        if (s > bestScore) {
          bestScore = s;
          bestRace = rOpt;
        }
      }
    }
    return {
      type: 'RESOLVE_ZONE_SELECTION',
      player: aiPlayer,
      selectedIds: [],
      selectedRace: bestRace
    };
  }

  // 2. Anti-cheat guard: NEVER sort hidden face-down options by card.isShieldTrigger / power / manaCost!
  const opts = [...interaction.options];
  const hasHiddenOptions = opts.some((o) => o.isHidden);
  if (hasHiddenOptions) {
    const pickN =
      interaction.minSelections === 0 && opts.length > 0 && kind !== 'PLAYER_SHIELD_PEEK'
        ? Math.min(interaction.maxSelections, opts.length)
        : interaction.minSelections === 0
        ? 0
        : Math.min(Math.max(interaction.minSelections, 1), opts.length);
    return {
      type: 'RESOLVE_ZONE_SELECTION',
      player: aiPlayer,
      selectedIds: opts.slice(0, pickN).map((o) => o.instanceId)
    };
  }

  // 3. Zombie Carnival common-race GY salvage grouping
  if (
    kind === 'PLAYER_SALVAGE_GY' &&
    (Boolean(interaction.contextData?.requireSharedRace) ||
      interaction.sourceCardName.toLowerCase().includes('zombie carnival'))
  ) {
    return {
      type: 'RESOLVE_ZONE_SELECTION',
      player: aiPlayer,
      selectedIds: chooseZombieCarnivalSubset(interaction, masked)
    };
  }

  // 4. Simulation-backed evaluation for bounded Zone Selection choices (Warped Lunatron, Put Mana to BZ, Spinal Parasite, Static Warp, etc.)
  if (difficulty !== 'casual' && opts.length > 0 && opts.length <= 10) {
    const candidateSets: string[][] = [];
    if (interaction.minSelections === 0) {
      candidateSets.push([]);
    }
    if (kind === 'WARPED_LUNATRON_TAP_MANA') {
      for (let k = 2; k <= Math.min(opts.length, interaction.maxSelections); k += 2) {
        candidateSets.push(opts.slice(0, k).map((o) => o.instanceId));
      }
    } else if (interaction.maxSelections === 1) {
      for (const o of opts.slice(0, 6)) {
        candidateSets.push([o.instanceId]);
      }
    } else {
      const sorted = [...opts].sort((a, b) => {
        const owns = a.owner === aiPlayer;
        const harmful =
          kind.includes('SACRIFICE') ||
          kind.includes('DISCARD') ||
          kind.includes('DESTROY') ||
          kind.includes('TO_GY') ||
          kind === 'OPPONENT_MANA_SEND_BZ' ||
          kind === 'PLAYER_MANA_RECOVERY';
        const valA = a.card.power ?? a.card.manaCost * 1000;
        const valB = b.card.power ?? b.card.manaCost * 1000;
        return owns && harmful ? valA - valB : valB - valA;
      });
      const count =
        interaction.minSelections === 0
          ? Math.min(interaction.maxSelections, sorted.length)
          : Math.min(Math.max(interaction.minSelections, 1), sorted.length);
      candidateSets.push(sorted.slice(0, count).map((o) => o.instanceId));
      if (interaction.minSelections === 0 && count > 1) {
        candidateSets.push([sorted[0].instanceId]);
      }
    }

    if (candidateSets.length > 0) {
      let bestIds = candidateSets[0];
      let bestScore = -Infinity;
      const isDeckOpt = opts.some((o) => o.zone === 'deck');
      for (const ids of candidateSets) {
        const act: GameAction = {
          type: 'RESOLVE_ZONE_SELECTION',
          player: aiPlayer,
          selectedIds: ids
        };
        const sim = simulateActionToSettled(masked, act, aiPlayer, difficulty, isDeckOpt);
        const s = evaluateGameState(sim, aiPlayer, difficulty);
        if (s > bestScore) {
          bestScore = s;
          bestIds = ids;
        }
      }
      return {
        type: 'RESOLVE_ZONE_SELECTION',
        player: aiPlayer,
        selectedIds: bestIds
      };
    }
  }

  return resolveBasicInteractionAction(masked, aiPlayer, difficulty);
}

function resolveAiShieldTrigger(
  rawState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty
): GameAction | null {
  const masked = maskHiddenInfo(rawState, aiPlayer);
  const interaction = masked.pendingInteraction;
  if (
    !interaction ||
    (interaction.type !== 'SHIELD_TRIGGER_RESOLUTION' &&
      interaction.type !== 'SHIELD_TRIGGER_CHOICE') ||
    interaction.player !== aiPlayer
  ) {
    return null;
  }

  const triggers = interaction.triggers || [];
  if (triggers.length === 0) return null;
  const currentTrigger = triggers[0];
  const oppId = getOpponentId(aiPlayer);
  const aiState = masked.players[aiPlayer];
  const oppState = masked.players[oppId];

  if (currentTrigger.card.type === 'Spell') {
    const castCheck = canCastSpell(masked, aiPlayer, currentTrigger.card, {
      ignoreManaCost: true
    });
    if (!castCheck.allowed) {
      return {
        type: 'RESOLVE_SHIELD_TRIGGER',
        player: aiPlayer,
        shieldId: currentTrigger.shieldId,
        activate: false
      };
    }

    const targetSets = buildSpellTargetCandidates(currentTrigger.card, masked, aiPlayer);
    if (targetSets.length === 0) {
      return {
        type: 'RESOLVE_SHIELD_TRIGGER',
        player: aiPlayer,
        shieldId: currentTrigger.shieldId,
        activate: false
      };
    }

    if (difficulty === 'casual') {
      return {
        type: 'RESOLVE_SHIELD_TRIGGER',
        player: aiPlayer,
        shieldId: currentTrigger.shieldId,
        activate: true,
        targets: targetSets[0]
      };
    }

    const declineAction: GameAction = {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: aiPlayer,
      shieldId: currentTrigger.shieldId,
      activate: false
    };
    const isTutor = isTutorCard(currentTrigger.card);
    const useOwnTurnCombatPreview =
      masked.activePlayer === aiPlayer && (masked.phase === 'MAIN' || masked.phase === 'MANA_CHARGE');
    const scoreTriggerOutcome = (sim: GameState): number =>
      useOwnTurnCombatPreview
        ? scoreSettledMainLeaf(sim, aiPlayer, 0, difficulty, true)
        : evaluateGameState(sim, aiPlayer, difficulty);

    const declineSim = simulateActionToSettled(masked, declineAction, aiPlayer, difficulty);
    let bestScore = scoreTriggerOutcome(declineSim);
    let bestAction = declineAction;

    for (const targets of targetSets) {
      const act: GameAction = {
        type: 'RESOLVE_SHIELD_TRIGGER',
        player: aiPlayer,
        shieldId: currentTrigger.shieldId,
        activate: true,
        targets
      };
      const sim = simulateActionToSettled(masked, act, aiPlayer, difficulty, isTutor);
      const s = scoreTriggerOutcome(sim);
      if (s > bestScore) {
        bestScore = s;
        bestAction = act;
      }
    }

    return bestAction;
  }

  // Creature Shield Trigger: pick best legal opponent target if CIP takes one; never force self-bounce
  const choosableOpp = oppState.battleZone
    .filter((c) => !isUntargetableByOpponent(c))
    .sort(
      (a, b) =>
        getCreatureEffectivePower(b, false, oppState, aiState, true, masked) -
        getCreatureEffectivePower(a, false, oppState, aiState, true, masked)
    );
  const targets = choosableOpp.length > 0 ? [choosableOpp[0].instanceId] : undefined;

  return {
    type: 'RESOLVE_SHIELD_TRIGGER',
    player: aiPlayer,
    shieldId: currentTrigger.shieldId,
    activate: true,
    targets
  };
}

function resolveAiPendingInteraction(
  rawState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty
): GameAction | null {
  const inter = rawState.pendingInteraction;
  if (!inter) return null;

  if (
    (inter.type === 'BLOCK_DECLARATION' || inter.type === 'BLOCKER_CHOICE') &&
    inter.defendingPlayer === aiPlayer
  ) {
    return chooseBlockAction(rawState, aiPlayer, difficulty);
  }

  if (
    (inter.type === 'SHIELD_TRIGGER_RESOLUTION' || inter.type === 'SHIELD_TRIGGER_CHOICE') &&
    inter.player === aiPlayer
  ) {
    return resolveAiShieldTrigger(rawState, aiPlayer, difficulty);
  }

  if (inter.type === 'SILENT_SKILL_CHOICE' && inter.player === aiPlayer) {
    const masked = maskHiddenInfo(rawState, aiPlayer);
    const c = masked.players[aiPlayer].battleZone.find(
      (x) => x.instanceId === inter.creatureInstanceId
    );
    const defaultActivate = c ? shouldAiActivateSilentSkill(masked, aiPlayer, c) : false;
    if (!defaultActivate || difficulty === 'casual') {
      return {
        type: 'RESOLVE_SILENT_SKILL_CHOICE',
        player: aiPlayer,
        activate: defaultActivate
      };
    }
    const actYes: GameAction = { type: 'RESOLVE_SILENT_SKILL_CHOICE', player: aiPlayer, activate: true };
    const actNo: GameAction = { type: 'RESOLVE_SILENT_SKILL_CHOICE', player: aiPlayer, activate: false };
    const sYes = evaluateGameState(
      simulateActionToSettled(masked, actYes, aiPlayer, difficulty, isTutorCard(inter.card)),
      aiPlayer,
      difficulty
    );
    const sNo = evaluateGameState(
      simulateActionToSettled(masked, actNo, aiPlayer, difficulty),
      aiPlayer,
      difficulty
    );
    return sYes >= sNo ? actYes : actNo;
  }

  if (inter.type === 'OPTIONAL_CHOICE' && inter.player === aiPlayer) {
    const masked = maskHiddenInfo(rawState, aiPlayer);
    if (inter.effectType === 'DRAW' && masked.players[aiPlayer].deck.length <= 2) {
      return { type: 'RESOLVE_OPTIONAL_CHOICE', player: aiPlayer, accept: false };
    }
    if (difficulty === 'casual') {
      return resolveBasicInteractionAction(masked, aiPlayer, difficulty);
    }
    const actYes: GameAction = { type: 'RESOLVE_OPTIONAL_CHOICE', player: aiPlayer, accept: true };
    const actNo: GameAction = { type: 'RESOLVE_OPTIONAL_CHOICE', player: aiPlayer, accept: false };
    const sYes = evaluateGameState(simulateActionToSettled(masked, actYes, aiPlayer, difficulty), aiPlayer, difficulty);
    const sNo = evaluateGameState(simulateActionToSettled(masked, actNo, aiPlayer, difficulty), aiPlayer, difficulty);
    return sYes >= sNo ? actYes : actNo;
  }

  if (inter.type === 'ZONE_SELECTION' && inter.player === aiPlayer) {
    return resolveAiZoneSelection(rawState, aiPlayer, difficulty);
  }

  if (inter.type === 'DECK_SEARCH' && inter.player === aiPlayer) {
    const masked = maskHiddenInfo(rawState, aiPlayer, { preserveOwnDeckForTutor: true });
    const cands = masked.players[aiPlayer].deck.filter((c) =>
      inter.validCardInstanceIds.includes(c.instanceId)
    );
    if (cands.length === 0) {
      return { type: 'RESOLVE_DECK_SEARCH', player: aiPlayer, selectedCardInstanceId: null };
    }
    if (difficulty === 'casual' || cands.length === 1) {
      return {
        type: 'RESOLVE_DECK_SEARCH',
        player: aiPlayer,
        selectedCardInstanceId: cands[0].instanceId
      };
    }

    const dedup = new Map<string, CardInstance>();
    for (const c of cands) {
      if (!dedup.has(c.card.id)) dedup.set(c.card.id, c);
    }
    const topCands = Array.from(dedup.values())
      .sort(
        (a, b) =>
          (b.card.power || b.card.manaCost * 1000) - (a.card.power || a.card.manaCost * 1000)
      )
      .slice(0, 4);

    let bestId: string | null = topCands[0].instanceId;
    let bestScore = -Infinity;
    for (const c of topCands) {
      const act: GameAction = {
        type: 'RESOLVE_DECK_SEARCH',
        player: aiPlayer,
        selectedCardInstanceId: c.instanceId
      };
      const sim = simulateActionToSettled(masked, act, aiPlayer, difficulty, true);
      const s = evaluateGameState(sim, aiPlayer, difficulty);
      if (s > bestScore) {
        bestScore = s;
        bestId = c.instanceId;
      }
    }
    return { type: 'RESOLVE_DECK_SEARCH', player: aiPlayer, selectedCardInstanceId: bestId };
  }

  if (inter.type === 'TARGET_SELECTION' && inter.player === aiPlayer) {
    const masked = maskHiddenInfo(rawState, aiPlayer);
    return resolveBasicInteractionAction(masked, aiPlayer, difficulty);
  }

  return null;
}

/**
 * Computes the next optimal `GameAction` for `aiPlayer` across all phases & pending interactions
 * using masked hidden-info simulation, joint Charge-to-Main lookahead, combat solver, and micro-cache.
 */
export function computePlannedAiAction(
  state: GameState,
  aiPlayer: PlayerId = 'opponent',
  difficulty: AiDifficulty = 'master'
): GameAction | null {
  if (Boolean(state.winner)) return null;

  if (state.pendingInteraction) {
    turnPlanCache.delete(aiPlayer);
    return resolveAiPendingInteraction(state, aiPlayer, difficulty);
  }

  if (state.activePlayer !== aiPlayer) {
    return null;
  }

  const masked = maskHiddenInfo(state, aiPlayer);
  const currentFp = getPublicStateFingerprint(masked, aiPlayer);

  // Check verified micro-cache
  if (difficulty !== 'casual' && (state.phase === 'MANA_CHARGE' || state.phase === 'MAIN')) {
    const cached = turnPlanCache.get(aiPlayer);
    if (cached && cached.expectedFingerprint === currentFp && cached.steps.length > 0) {
      const [nextStep, ...rest] = cached.steps;
      if (rest.length > 0) {
        turnPlanCache.set(aiPlayer, {
          expectedFingerprint: nextStep.nextFingerprint,
          steps: rest
        });
      } else {
        turnPlanCache.delete(aiPlayer);
      }
      return nextStep.action;
    }
  }
  turnPlanCache.delete(aiPlayer);

  switch (state.phase) {
    case 'MANA_CHARGE': {
      const { action, cachedSteps } = chooseChargeAndMainPlan(state, aiPlayer, difficulty);
      if (cachedSteps.length > 0 && difficulty !== 'casual') {
        const afterActionSim = simulateActionToSettled(masked, action, aiPlayer, difficulty);
        turnPlanCache.set(aiPlayer, {
          expectedFingerprint: getPublicStateFingerprint(afterActionSim, aiPlayer),
          steps: cachedSteps
        });
      }
      return action;
    }

    case 'MAIN': {
      // Fast exit if no affordable cards and no beneficial `$tap` abilities exist
      const quickCandidates = generateMainPhaseCandidates(masked, aiPlayer, difficulty);
      if (quickCandidates.length === 0) {
        return { type: 'PASS_PHASE', player: aiPlayer };
      }

      const budget = {
        nodesLeft: difficulty === 'master' ? 40 : difficulty === 'tactical' ? 18 : 6,
        deadlineMs: Date.now() + 40
      };
      const plan = planMainSequence(masked, aiPlayer, difficulty, budget, getUnorderedOwnDeckStats(state, aiPlayer));
      if (plan.steps.length === 0) {
        return { type: 'PASS_PHASE', player: aiPlayer };
      }
      const [first, ...rest] = plan.steps;
      if (rest.length > 0 && difficulty !== 'casual') {
        turnPlanCache.set(aiPlayer, {
          expectedFingerprint: first.nextFingerprint,
          steps: rest
        });
      }
      return first.action;
    }

    case 'ATTACK': {
      return chooseAttackAction(state, aiPlayer, difficulty);
    }

    default:
      return { type: 'END_TURN', player: aiPlayer };
  }
}

export function clearAiPlanCache(): void {
  turnPlanCache.clear();
}
