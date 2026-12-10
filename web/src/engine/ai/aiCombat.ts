import type {
  AttackTarget,
  CreatureInstance,
  GameAction,
  GameState,
  PlayerId
} from '../types.ts';
import {
  getActiveForcedLureTargets,
  getCardCapabilities,
  getCreatureRaces,
  getOpponentId,
  hasDragonRace,
  isCreatureForcedBlocker,
  isCreatureMandatoryAttacker,
  normalizeRace
} from '../cardUtils.ts';
import {
  canBeBlockedBy,
  canCreatureAttack,
  checkStealth,
  getCreatureBreakerCount,
  getCreatureEffectivePower,
  hasCreatureBlocker,
  hasCreatureSlayer,
  isCreatureUnblockable
} from '../continuous.ts';
import { hasShieldBurnReplacement } from '../replacements.ts';
import { step } from '../reducer.ts';
import {
  canActivateTapAbility,
  getAvailableTapAbilities,
  type TapAbilitySource
} from '../tapAbilities.ts';
import {
  canOpponentTapCreature,
  getChoosableOpponentCreatures,
  isUntargetableByOpponent
} from '../targeting.ts';
import {
  type AiDifficulty,
  estimateCrackBackLethalRisk,
  evaluateGameState,
  rankRacesForAi
} from './aiEvaluator.ts';
import {
  computePublicStateSeed,
  maskHiddenInfo,
  withDeterministicRandom
} from './maskHiddenInfo.ts';

function isForcedAttackerCreature(
  state: GameState,
  creature: CreatureInstance,
  playerId: PlayerId
): boolean {
  const forcedRaces = state.players[playerId].tempAttacksIfAbleRacesThisTurn || [];
  const activeGiants = getActiveForcedLureTargets(state, playerId);
  return (
    isCreatureMandatoryAttacker(creature, forcedRaces, state, playerId) ||
    activeGiants.some(
      (g) =>
        canCreatureAttack(state, creature, { type: 'creature', instanceId: g.instanceId }, playerId)
          .valid
    )
  );
}

/**
 * Lightweight deterministic interaction drainer used inside combat lookahead (`BLOCK_DECLARATION`,
 * `SHIELD_TRIGGER_RESOLUTION`, optional combat triggers like Pokolul / Quazla / Bubble Scarab / Turtle Horn).
 */
export function resolveBasicInteractionAction(
  state: GameState,
  actor: PlayerId,
  difficulty: AiDifficulty = 'master'
): GameAction | null {
  const inter = state.pendingInteraction;
  if (!inter) return null;

  if (inter.type === 'BLOCK_DECLARATION' || inter.type === 'BLOCKER_CHOICE') {
    return chooseBlockAction(state, actor, difficulty);
  }

  const oppId = getOpponentId(actor);
  const aiState = state.players[actor];
  const oppState = state.players[oppId];

  if (inter.type === 'SHIELD_TRIGGER_RESOLUTION' || inter.type === 'SHIELD_TRIGGER_CHOICE') {
    const trig = inter.triggers?.[0];
    if (!trig) return null;
    if (trig.card.type === 'Spell') {
      return {
        type: 'RESOLVE_SHIELD_TRIGGER',
        player: actor,
        shieldId: trig.shieldId,
        activate: false
      };
    }
    const choosable = getChoosableOpponentCreatures(state, actor).sort(
      (a, b) =>
        getCreatureEffectivePower(b, false, oppState, aiState, true, state) -
        getCreatureEffectivePower(a, false, oppState, aiState, true, state)
    );
    return {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: actor,
      shieldId: trig.shieldId,
      activate: true,
      targets: choosable.length > 0 ? [choosable[0].instanceId] : undefined
    };
  }

  if (inter.type === 'OPTIONAL_CHOICE') {
    let accept = true;
    if (inter.effectType === 'DRAW') accept = aiState.deck.length > 2;
    else if (inter.effectType === 'MANA_ADD_SHIELD_DECK') accept = aiState.deck.length > 1;
    else if (inter.effectType === 'SHIELD_SACRIFICE_REPLACEMENT') {
      accept = aiState.shields.filter((s) => !s.isBroken).length <= 2;
    }
    return { type: 'RESOLVE_OPTIONAL_CHOICE', player: actor, accept };
  }

  if (inter.type === 'TARGET_SELECTION') {
    const oppTargets = oppState.battleZone
      .filter((c) => inter.validTargetIds.includes(c.instanceId))
      .sort(
        (a, b) =>
          getCreatureEffectivePower(b, false, oppState, aiState, true, state) -
          getCreatureEffectivePower(a, false, oppState, aiState, true, state)
      );
    if (oppTargets.length > 0) {
      return {
        type: 'SELECT_TARGETS',
        player: actor,
        selectedIds: oppTargets.slice(0, inter.maxTargets || 1).map((c) => c.instanceId)
      };
    }
    return {
      type: 'SELECT_TARGETS',
      player: actor,
      selectedIds: inter.validTargetIds.slice(0, Math.min(inter.minTargets || 0, inter.validTargetIds.length))
    };
  }

  if (inter.type === 'ZONE_SELECTION') {
    const kind = inter.actionKind;
    if (
      kind === 'TAP_CHOOSE_RACE' ||
      kind === 'SPELL_CHOOSE_RACE' ||
      kind === 'CIP_CHOOSE_RACE'
    ) {
      const ranked = rankRacesForAi(state, actor, inter.raceOptions);
      return {
        type: 'RESOLVE_ZONE_SELECTION',
        player: actor,
        selectedIds: [],
        selectedRace: ranked[0] || inter.raceOptions?.[0] || 'Liquid People'
      };
    }
    if (kind === 'CHOOSE_NUMBER') {
      return {
        type: 'RESOLVE_ZONE_SELECTION',
        player: actor,
        selectedIds: [],
        selectedRace: inter.raceOptions?.[0] || '2000'
      };
    }
    const opts = [...inter.options];
    const isHiddenShieldKind = opts.some((o) => o.isHidden);
    if (!isHiddenShieldKind) {
      const sacrifice =
        kind.includes('SACRIFICE') ||
        kind.includes('DISCARD') ||
        kind.includes('DESTROY') ||
        kind.includes('TO_GY') ||
        kind.includes('SPINAL_PARASITE');
      const ownsOpts = opts[0]?.owner === actor;
      if (sacrifice && ownsOpts) {
        opts.sort(
          (a, b) =>
            (a.card.power ?? a.card.manaCost * 1000) - (b.card.power ?? b.card.manaCost * 1000)
        );
      } else {
        opts.sort(
          (a, b) =>
            (b.card.power ?? b.card.manaCost * 1000) - (a.card.power ?? a.card.manaCost * 1000)
        );
      }
    }
    const pickN =
      inter.minSelections === 0 && opts.length > 0 && kind !== 'PLAYER_SHIELD_PEEK'
        ? Math.min(inter.maxSelections, opts.length)
        : inter.minSelections === 0
        ? 0
        : Math.min(Math.max(inter.minSelections, 1), opts.length);
    return {
      type: 'RESOLVE_ZONE_SELECTION',
      player: actor,
      selectedIds: opts.slice(0, pickN).map((o) => o.instanceId)
    };
  }

  if (inter.type === 'DECK_SEARCH') {
    const cands = aiState.deck.filter((c) => inter.validCardInstanceIds.includes(c.instanceId));
    cands.sort(
      (a, b) => (b.card.power || b.card.manaCost * 1000) - (a.card.power || a.card.manaCost * 1000)
    );
    return {
      type: 'RESOLVE_DECK_SEARCH',
      player: actor,
      selectedCardInstanceId: cands[0]?.instanceId ?? null
    };
  }

  return null;
}

/**
 * Simulates a single action inside deterministic PRNG and settles intermediate interactions
 * (including rational opponent blocker responses on combat actions).
 */
export function simulateCombatAction(
  maskedState: GameState,
  action: GameAction,
  actorHint: PlayerId,
  difficulty: AiDifficulty = 'master'
): GameState {
  const seed = computePublicStateSeed(maskedState, actorHint);
  return withDeterministicRandom(seed, () => {
    let cur = step(maskedState, action);
    let guard = 0;
    while (cur.pendingInteraction && !cur.winner && guard < 8) {
      guard += 1;
      const inter = cur.pendingInteraction;
      const actor: PlayerId =
        'defendingPlayer' in inter ? inter.defendingPlayer : inter.player;
      const nextAct = resolveBasicInteractionAction(cur, actor, difficulty);
      if (!nextAct) break;
      const nextState = step(cur, nextAct);
      if (nextState === cur) break;
      cur = nextState;
    }
    return cur;
  });
}

interface LethalCandidate {
  attacker: CreatureInstance;
  breakers: number;
  unblockable: boolean;
  shieldBurn: boolean;
  blockedByFiniteCount: number;
  stoppedForeverByRepeater: boolean;
}

/**
 * Exact guaranteed lethal analysis for `aiPlayer` in the current turn (`MAIN` or `ATTACK`),
 * accounting for unbroken shields, legal blockers (`canBeBlockedBy`), repeating untap blockers
 * (Spiral Grass, La Byle, Kuukai), unblockables/`Stealth`, forced-lure intercepts, and Breakers.
 */
export function analyzeGuaranteedLethal(
  state: GameState,
  aiPlayer: PlayerId
): { isLethal: boolean; lureTargetId: string | null; orderedAttackers: LethalCandidate[] } {
  const oppId = getOpponentId(aiPlayer);
  const aiState = state.players[aiPlayer];
  const oppState = state.players[oppId];
  const unbrokenIndices = oppState.shields
    .map((s, idx) => ({ s, idx }))
    .filter((x) => !x.s.isBroken)
    .map((x) => x.idx);
  const shieldCount = unbrokenIndices.length;

  const sampleShieldOrPlayerTarget: AttackTarget =
    shieldCount > 0
      ? {
          type: 'shield',
          index: unbrokenIndices[0],
          indices: [unbrokenIndices[0]]
        }
      : { type: 'player' };

  // Account for Bodacious Giant / Forbidding Totem forced-lure targets
  const forcedGiants = getActiveForcedLureTargets(state, aiPlayer);
  const directReady: CreatureInstance[] = [];
  for (const c of aiState.battleZone) {
    if (forcedGiants.length > 0) {
      const canHitDirectIgnoringLure =
        !c.isTapped &&
        canCreatureAttack(
          {
            ...state,
            players: {
              ...state.players,
              [oppId]: {
                ...oppState,
                battleZone: oppState.battleZone.map((o) =>
                  forcedGiants.some((g) => g.instanceId === o.instanceId)
                    ? { ...o, wasAttackedThisTurn: true }
                    : o
                )
              }
            }
          },
          c,
          sampleShieldOrPlayerTarget,
          aiPlayer
        ).valid;
      if (canHitDirectIgnoringLure) {
        directReady.push(c);
      }
    } else if (canCreatureAttack(state, c, sampleShieldOrPlayerTarget, aiPlayer).valid) {
      directReady.push(c);
    }
  }

  if (directReady.length === 0) {
    return { isLethal: false, lureTargetId: null, orderedAttackers: [] };
  }

  let lureSacrificeId: string | null = null;
  let availableAttackers = directReady;

  if (forcedGiants.length > 0) {
    // At least one capable attacker must absorb the lure target (Bodacious Giant) if forced
    const giant = forcedGiants[0];
    const luredCandidates = directReady
      .filter((c) => canCreatureAttack(state, c, { type: 'creature', instanceId: giant.instanceId }, aiPlayer).valid)
      .sort(
        (a, b) =>
          getCreatureEffectivePower(a, true, aiState, oppState, false, state) -
          getCreatureEffectivePower(b, true, aiState, oppState, false, state)
      );
    if (luredCandidates.length === 0) {
      return { isLethal: false, lureTargetId: null, orderedAttackers: [] };
    }
    lureSacrificeId = giant.instanceId;
    availableAttackers = directReady.filter((c) => c.instanceId !== luredCandidates[0].instanceId);
    if (availableAttackers.length === 0) {
      return { isLethal: false, lureTargetId: null, orderedAttackers: [] };
    }
  }

  const oppBlockers = oppState.battleZone.filter(
    (b) => !b.isTapped && hasCreatureBlocker(b, oppState.battleZone, aiState.battleZone, oppState)
  );

  // Identify repeating blockers that cannot be killed by our attackers (conservative)
  const repeatingBlockers = oppBlockers.filter((b) =>
    /whenever this creature blocks,\s*untap it after it battles/i.test(b.card.rulesText || '')
  );
  const finiteBlockers = oppBlockers.filter((b) => !repeatingBlockers.includes(b));

  const candidates: LethalCandidate[] = [];
  for (const att of availableAttackers) {
    const breakers = Math.max(
      1,
      getCreatureBreakerCount(att, aiState.battleZone, oppState.battleZone, state, aiPlayer, true)
    );
    const attPwr = getCreatureEffectivePower(att, true, aiState, oppState, false, state);
    const attSlayer = hasCreatureSlayer(att, aiState.battleZone, oppState.battleZone, aiState);

    const legalBlockersForAtt = oppBlockers.filter((b) =>
      canBeBlockedBy(att, b, sampleShieldOrPlayerTarget, state)
    );
    const stoppedForever = repeatingBlockers.some((rb) => {
      if (!canBeBlockedBy(att, rb, sampleShieldOrPlayerTarget, state)) return false;
      const rbPwr = getCreatureEffectivePower(rb, false, oppState, aiState, true, state, att);
      return rbPwr > attPwr && !attSlayer;
    });

    if (stoppedForever) continue;

    // Note: if opponent has a repeating blocker that CAN be killed if it blocks a stronger attacker,
    // conservatively treat it as finite (1 block use).
    const finiteForAtt = legalBlockersForAtt.filter((b) => finiteBlockers.includes(b)).length +
      legalBlockersForAtt.filter((b) => repeatingBlockers.includes(b)).length;

    const unblockable =
      legalBlockersForAtt.length === 0 ||
      isCreatureUnblockable(
        att,
        sampleShieldOrPlayerTarget,
        oppState.manaZone,
        aiState.battleZone,
        oppState.battleZone,
        aiState,
        oppState,
        state
      ) ||
      checkStealth(att, oppState.manaZone, aiState.battleZone, oppState.battleZone);

    candidates.push({
      attacker: att,
      breakers,
      unblockable,
      shieldBurn: hasShieldBurnReplacement(att),
      blockedByFiniteCount: finiteForAtt,
      stoppedForeverByRepeater: false
    });
  }

  // Worst-case opponent blocking: total finite blockers absorb up to totalBlockSlots of blockable attackers
  // (prioritizing absorbing highest-breaker blockable attackers first).
  const totalBlockSlots = oppBlockers.length;
  const unblockables = candidates.filter((c) => c.unblockable);
  const blockables = candidates
    .filter((c) => !c.unblockable)
    .sort((a, b) => b.breakers - a.breakers);

  // Opponent absorbs up to `totalBlockSlots` strongest blockable attackers
  const survivingBlockables =
    totalBlockSlots >= blockables.length ? [] : blockables.slice(totalBlockSlots);

  const guaranteedConnectors = [...unblockables, ...survivingBlockables];
  if (guaranteedConnectors.length === 0) {
    return { isLethal: false, lureTargetId: null, orderedAttackers: [] };
  }

  if (shieldCount === 0) {
    // Only 1 connecting direct attacker needed!
    const ordered = [...guaranteedConnectors, ...blockables].sort((a, b) => {
      if (a.unblockable !== b.unblockable) return a.unblockable ? -1 : 1;
      return a.breakers - b.breakers;
    });
    return { isLethal: true, lureTargetId: lureSacrificeId, orderedAttackers: ordered };
  }

  // Must connect at least 2 attacks total (at least shield breaks >= shieldCount plus 1 final direct attacker).
  // Optimal break assignment: save lowest-breaker attacker as finisher for final direct swing.
  const sortedByBreakersDesc = [...guaranteedConnectors].sort((a, b) => b.breakers - a.breakers);
  const finisherCount = 1;
  if (sortedByBreakersDesc.length <= finisherCount) {
    return { isLethal: false, lureTargetId: null, orderedAttackers: [] };
  }
  const shieldBreakersCapacity = sortedByBreakersDesc
    .slice(0, sortedByBreakersDesc.length - 1)
    .reduce((sum, c) => sum + c.breakers, 0);

  if (shieldBreakersCapacity < shieldCount) {
    return { isLethal: false, lureTargetId: null, orderedAttackers: [] };
  }

  // Order attacks cleanly: lure sacrifice -> Shield Burn -> unblockables -> Double/Triple Breakers -> smallest finisher
  const orderedAttackers = [...candidates].sort((a, b) => {
    if (a.shieldBurn !== b.shieldBurn) return a.shieldBurn ? -1 : 1;
    if (a.unblockable !== b.unblockable) return a.unblockable ? -1 : 1;
    if (b.breakers !== a.breakers) return b.breakers - a.breakers;
    return (
      getCreatureEffectivePower(b.attacker, true, aiState, oppState, false, state) -
      getCreatureEffectivePower(a.attacker, true, aiState, oppState, false, state)
    );
  });

  return { isLethal: true, lureTargetId: lureSacrificeId, orderedAttackers };
}

/**
 * Returns true if `aiPlayer` can guarantee lethal damage this turn past worst-case opponent blocking.
 */
export function hasGuaranteedLethalThisTurn(state: GameState, aiPlayer: PlayerId): boolean {
  return analyzeGuaranteedLethal(state, aiPlayer).isLethal;
}

/**
 * Chooses the optimal first attack step when guaranteed lethal is present on board.
 */
export function findBestLethalAttackAction(
  state: GameState,
  aiPlayer: PlayerId
): GameAction | null {
  const analysis = analyzeGuaranteedLethal(state, aiPlayer);
  if (!analysis.isLethal) return null;

  const oppId = getOpponentId(aiPlayer);
  const aiState = state.players[aiPlayer];
  const oppState = state.players[oppId];
  const unbrokenIndices = oppState.shields
    .map((s, idx) => ({ s, idx }))
    .filter((x) => !x.s.isBroken)
    .map((x) => x.idx);

  if (analysis.lureTargetId) {
    const luredAtt = aiState.battleZone.find(
      (c) =>
        !c.isTapped &&
        canCreatureAttack(state, c, { type: 'creature', instanceId: analysis.lureTargetId! }, aiPlayer).valid
    );
    if (luredAtt) {
      return {
        type: 'DECLARE_ATTACK',
        player: aiPlayer,
        attackerInstanceId: luredAtt.instanceId,
        target: { type: 'creature', instanceId: analysis.lureTargetId }
      };
    }
  }

  for (const cand of analysis.orderedAttackers) {
    const att = cand.attacker;
    if (unbrokenIndices.length === 0) {
      if (canCreatureAttack(state, att, { type: 'player' }, aiPlayer).valid) {
        return {
          type: 'DECLARE_ATTACK',
          player: aiPlayer,
          attackerInstanceId: att.instanceId,
          target: { type: 'player' }
        };
      }
    } else {
      const targetIndices = unbrokenIndices.slice(0, cand.breakers);
      const shieldTarget: AttackTarget = {
        type: 'shield',
        index: targetIndices[0],
        indices: targetIndices
      };
      if (canCreatureAttack(state, att, shieldTarget, aiPlayer).valid) {
        return {
          type: 'DECLARE_ATTACK',
          player: aiPlayer,
          attackerInstanceId: att.instanceId,
          target: shieldTarget
        };
      }
    }
  }

  return null;
}

/**
 * Evaluates all legal blocker choices (`null` vs each legal blocker) via simulation + board evaluation.
 */
export function chooseBlockAction(
  rawState: GameState,
  defendingPlayer: PlayerId,
  difficulty: AiDifficulty = 'master'
): GameAction {
  const interaction = rawState.pendingInteraction;
  if (
    !interaction ||
    (interaction.type !== 'BLOCK_DECLARATION' && interaction.type !== 'BLOCKER_CHOICE') ||
    interaction.defendingPlayer !== defendingPlayer
  ) {
    return { type: 'DECLARE_BLOCK', player: defendingPlayer, blockerId: null };
  }

  const defState = rawState.players[defendingPlayer];
  const validBlockers = defState.battleZone.filter((c) =>
    interaction.validBlockerIds.includes(c.instanceId)
  );
  if (validBlockers.length === 0) {
    return { type: 'DECLARE_BLOCK', player: defendingPlayer, blockerId: null };
  }

  const mandatoryBlockers = validBlockers.filter(
    (b) => interaction.isMandatory || isCreatureForcedBlocker(b, interaction.attackerId)
  );
  if (mandatoryBlockers.length === 1) {
    return {
      type: 'DECLARE_BLOCK',
      player: defendingPlayer,
      blockerId: mandatoryBlockers[0].instanceId
    };
  }

  const candidates = mandatoryBlockers.length > 0 ? mandatoryBlockers : validBlockers;
  const isMandatoryChoice = mandatoryBlockers.length > 0;

  if (difficulty === 'casual') {
    const oppId = getOpponentId(defendingPlayer);
    const att = rawState.players[oppId].battleZone.find((c) => c.instanceId === interaction.attackerId);
    const win = candidates.find((b) => {
      const attPwr = att
        ? getCreatureEffectivePower(att, true, rawState.players[oppId], defState, false, rawState, b)
        : 0;
      return getCreatureEffectivePower(b, false, defState, rawState.players[oppId], true, rawState, att) > attPwr;
    });
    if (win) return { type: 'DECLARE_BLOCK', player: defendingPlayer, blockerId: win.instanceId };
    if (isMandatoryChoice) {
      return { type: 'DECLARE_BLOCK', player: defendingPlayer, blockerId: candidates[0].instanceId };
    }
    return { type: 'DECLARE_BLOCK', player: defendingPlayer, blockerId: null };
  }

  const masked = maskHiddenInfo(rawState, defendingPlayer);
  const oppId = getOpponentId(defendingPlayer);
  let bestAction: GameAction = {
    type: 'DECLARE_BLOCK',
    player: defendingPlayer,
    blockerId: isMandatoryChoice ? candidates[0].instanceId : null
  };
  let bestScore = -Infinity;

  if (!isMandatoryChoice) {
    const noBlockState = simulateCombatAction(
      masked,
      { type: 'DECLARE_BLOCK', player: defendingPlayer, blockerId: null },
      defendingPlayer,
      'casual'
    );
    bestScore = evaluateGameState(noBlockState, defendingPlayer, difficulty);

    // Extra urgency if letting this attack go unblocked leaves opponent with immediate lethal from remaining untapped attackers
    const unbrokenShieldsAfter = noBlockState.players[defendingPlayer].shields.filter((s) => !s.isBroken).length;
    if (unbrokenShieldsAfter === 0) {
      const otherReadyOpp = noBlockState.players[oppId].battleZone.some(
        (c) =>
          !c.isTapped &&
          canCreatureAttack(noBlockState, c, { type: 'player' }, oppId).valid
      );
      if (otherReadyOpp) {
        bestScore -= 12000;
      }
    }
  }

  // Deduplicate identical blocker definitions in BZ
  const seenKeys = new Set<string>();
  for (const b of candidates) {
    const key = `${b.card.id}:${b.powerModifier}:${b.tempSlayer ? 1 : 0}:${b.evolvedOn?.length || 0}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const action: GameAction = {
      type: 'DECLARE_BLOCK',
      player: defendingPlayer,
      blockerId: b.instanceId
    };
    const afterBlock = simulateCombatAction(masked, action, defendingPlayer, 'casual');
    const score = evaluateGameState(afterBlock, defendingPlayer, difficulty);
    if (score > bestScore) {
      bestScore = score;
      bestAction = action;
    }
  }

  return bestAction;
}

/**
 * Generates specific legal `ACTIVATE_TAP_ABILITY` actions (covering BOTH native `$tap` abilities
 * and all 5 shared `$tap` evolution auras with explicit `abilitySource` + smart targets).
 */
export function buildTapAbilityCandidates(
  state: GameState,
  creature: CreatureInstance,
  aiPlayer: PlayerId
): GameAction[] {
  if (!canActivateTapAbility(state, creature, aiPlayer).valid) {
    return [];
  }

  const aiState = state.players[aiPlayer];
  const oppId = getOpponentId(aiPlayer);
  const oppState = state.players[oppId];
  const available = getAvailableTapAbilities(aiState.battleZone, creature);
  const actions: GameAction[] = [];

  for (const opt of available) {
    const src: TapAbilitySource = opt.source;
    const baseAction: GameAction = {
      type: 'ACTIVATE_TAP_ABILITY',
      player: aiPlayer,
      creatureInstanceId: creature.instanceId,
      abilitySource: src
    };

    if (src === 'ARC_BINE') {
      const tappableOpp = getChoosableOpponentCreatures(state, aiPlayer, (c) =>
        !c.isTapped && canOpponentTapCreature(c, aiPlayer)
      ).sort(
        (a, b) =>
          (hasCreatureBlocker(b, oppState.battleZone, aiState.battleZone, oppState) ? 1 : 0) -
            (hasCreatureBlocker(a, oppState.battleZone, aiState.battleZone, oppState) ? 1 : 0) ||
          getCreatureEffectivePower(b, false, oppState, aiState, true, state) -
            getCreatureEffectivePower(a, false, oppState, aiState, true, state)
      );
      if (tappableOpp.length === 0) continue;
      actions.push({ ...baseAction, targets: [tappableOpp[0].instanceId] });
      continue;
    }

    if (src === 'GIGAZALD' || src === 'FORT_MEGACLUSTER' || src === 'VOSH' || src === 'EXECUTO') {
      actions.push(baseAction);
      continue;
    }

    // Native `$tap` targeting & race tuning
    const n = getCardCapabilities(creature.card).nameLower;

    // Anti-untargetable fast guard when no choosable opponent targets exist
    if (n.includes('aeropica') && getChoosableOpponentCreatures(state, aiPlayer).length === 0) {
      continue;
    }
    if (
      n.includes("kipo's contraption") &&
      getChoosableOpponentCreatures(
        state,
        aiPlayer,
        (c) => getCreatureEffectivePower(c, false, oppState, aiState, true, state) <= 2000
      ).length === 0
    ) {
      continue;
    }
    if (
      n.includes("rikabu's screwdriver") &&
      getChoosableOpponentCreatures(state, aiPlayer, (c) =>
        hasCreatureBlocker(c, oppState.battleZone, aiState.battleZone, oppState)
      ).length === 0
    ) {
      continue;
    }
    if (
      (n.includes('chen treg') || n.includes('techno totem')) &&
      getChoosableOpponentCreatures(
        state,
        aiPlayer,
        (c) => !c.isTapped && canOpponentTapCreature(c, aiPlayer)
      ).length === 0
    ) {
      continue;
    }

    // Friendly buff `$tap`s (Sopian, Biancus, Lupa, Legionnaire Lizard, Migasa, Mighty Bandit)
    if (
      n.includes('sopian') ||
      n.includes('biancus') ||
      n.includes('lupa') ||
      n.includes('legionnaire lizard') ||
      n.includes('migasa') ||
      n.includes('mighty bandit')
    ) {
      const readyAllies = aiState.battleZone.filter((c) => c.instanceId !== creature.instanceId && !c.isTapped);
      if (readyAllies.length === 0 && !n.includes('migasa')) continue;
      const topAllies = readyAllies
        .sort(
          (a, b) =>
            getCreatureEffectivePower(b, true, aiState, oppState, false, state) -
            getCreatureEffectivePower(a, true, aiState, oppState, false, state)
        )
        .slice(0, 2);
      for (const ally of topAllies) {
        actions.push({ ...baseAction, targets: [ally.instanceId] });
      }
      if (actions.length === 0 && n.includes('migasa') && aiState.battleZone.some((c) => c.instanceId !== creature.instanceId)) {
        const firstOther = aiState.battleZone.find((c) => c.instanceId !== creature.instanceId)!;
        actions.push({ ...baseAction, targets: [firstOther.instanceId] });
      }
      continue;
    }

    // Race-picking `$tap`s (Tra Rion, Hokira, Venom Worm, Gigio's Hammer, Silvermoon Trailblazer)
    if (
      n.includes('tra rion') ||
      n.includes('hokira') ||
      n.includes('venom worm') ||
      n.includes("gigio's hammer") ||
      n.includes('silvermoon trailblazer')
    ) {
      const races = rankRacesForAi(state, aiPlayer);
      if (races.length > 0) {
        actions.push({ ...baseAction, selectedRace: races[0] });
      }
      continue;
    }

    // Kachua / Charmilia deck check
    if (n.includes('kachua')) {
      const dragons = aiState.deck.filter((d) =>
        hasDragonRace(d.card.races || [])
      );
      if (dragons.length === 0) continue;
      actions.push(baseAction);
      continue;
    }
    if (n.includes('charmilia')) {
      if (!aiState.deck.some((d) => d.card.type.includes('Creature'))) continue;
      actions.push(baseAction);
      continue;
    }

    actions.push(baseAction);
  }

  return actions;
}

/**
 * Evaluates whether `creature` has at least one simulation-backed beneficial `$tap` ability.
 */
export function getBestTapAbilityActionForCreature(
  rawState: GameState,
  creature: CreatureInstance,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty = 'master'
): { action: GameAction; delta: number } | null {
  const masked = maskHiddenInfo(rawState, aiPlayer, {
    preserveOwnDeckForTutor: /kachua|charmilia/i.test(creature.card.name)
  });
  const candidates = buildTapAbilityCandidates(masked, creature, aiPlayer);
  if (candidates.length === 0) return null;

  const baseScore = evaluateGameState(masked, aiPlayer, difficulty);
  let best: { action: GameAction; delta: number } | null = null;

  const riskBefore = estimateCrackBackLethalRisk(masked, aiPlayer, getOpponentId(aiPlayer));

  for (const act of candidates) {
    const sim = simulateCombatAction(masked, act, aiPlayer, difficulty);
    let score = evaluateGameState(sim, aiPlayer, difficulty);
    if (difficulty === 'master' && !sim.winner) {
      const hasOtherReadyAttackers = sim.players[aiPlayer].battleZone.some(
        (c) => !c.isTapped && canCreatureAttack(sim, c, undefined, aiPlayer).valid
      );
      if (hasOtherReadyAttackers) {
        const previewScore = runAttackPhasePreview(sim, aiPlayer, difficulty);
        score = Math.max(score, Math.round(previewScore * 0.92 + score * 0.08));
      }
    }
    const riskAfter = estimateCrackBackLethalRisk(sim, aiPlayer, getOpponentId(aiPlayer));
    if (!riskBefore.isLethalThreat && riskAfter.isLethalThreat) {
      score -= 40_000;
    }
    const delta = score - baseScore;
    if (delta > 0 && (!best || delta > best.delta)) {
      best = { action: act, delta };
    }
  }

  return best;
}

/**
 * Evaluates `shouldUseTapAbility` via real simulation + anti-untargetable checks.
 */
export function shouldUseTapAbilitySim(
  state: GameState,
  creature: CreatureInstance,
  aiPlayer: PlayerId
): boolean {
  return getBestTapAbilityActionForCreature(state, creature, aiPlayer, 'master') !== null;
}

function buildAttackCandidatesForState(
  state: GameState,
  aiPlayer: PlayerId
): GameAction[] {
  const oppId = getOpponentId(aiPlayer);
  const aiState = state.players[aiPlayer];
  const oppState = state.players[oppId];

  const eligible = aiState.battleZone.filter(
    (c) => canCreatureAttack(state, c, undefined, aiPlayer).valid
  );
  if (eligible.length === 0) return [];

  const mandatory = eligible.filter((c) => isForcedAttackerCreature(state, c, aiPlayer));
  const pool = mandatory.length > 0 ? mandatory : eligible;

  const unbrokenIndices = oppState.shields
    .map((s, idx) => ({ s, idx }))
    .filter((x) => !x.s.isBroken)
    .map((x) => x.idx);

  const candidates: GameAction[] = [];
  const seenAttackerKeys = new Set<string>();

  for (const attacker of pool) {
    const attSig = `${attacker.card.id}:${attacker.powerModifier}:${attacker.summonedTurn}:${
      attacker.tempDoubleBreaker ? 1 : 0
    }:${attacker.tempTripleBreaker ? 1 : 0}:${attacker.tempSlayer ? 1 : 0}:${
      attacker.tempUnblockable ? 1 : 0
    }:${attacker.tempIgnoreAttackPrevention ? 1 : 0}:${attacker.evolvedOn?.length || 0}`;
    if (seenAttackerKeys.has(attSig)) continue;
    seenAttackerKeys.add(attSig);

    const isMandatory = isForcedAttackerCreature(state, attacker, aiPlayer);
    const attSlayer = hasCreatureSlayer(attacker, aiState.battleZone, oppState.battleZone, aiState);
    const attCaps = getCardCapabilities(attacker.card);

    // 1. Direct player attack
    if (
      unbrokenIndices.length === 0 &&
      canCreatureAttack(state, attacker, { type: 'player' }, aiPlayer).valid
    ) {
      candidates.push({
        type: 'DECLARE_ATTACK',
        player: aiPlayer,
        attackerInstanceId: attacker.instanceId,
        target: { type: 'player' }
      });
    }

    // 2. Shield break attack
    if (unbrokenIndices.length > 0) {
      const breakerCount = getCreatureBreakerCount(
        attacker,
        aiState.battleZone,
        oppState.battleZone,
        state,
        aiPlayer,
        true
      );
      const targetIndices = unbrokenIndices.slice(0, breakerCount);
      const shieldTarget: AttackTarget = {
        type: 'shield',
        index: targetIndices[0],
        indices: targetIndices
      };
      if (canCreatureAttack(state, attacker, shieldTarget, aiPlayer).valid) {
        candidates.push({
          type: 'DECLARE_ATTACK',
          player: aiPlayer,
          attackerInstanceId: attacker.instanceId,
          target: shieldTarget
        });
      }
    }

    // 3. Creature targets (pruned against non-mandatory obvious losing suicides)
    const seenDefKeys = new Set<string>();
    for (const def of oppState.battleZone) {
      if (
        !canCreatureAttack(state, attacker, { type: 'creature', instanceId: def.instanceId }, aiPlayer)
          .valid
      ) {
        continue;
      }
      const defSig = `${def.card.id}:${def.isTapped ? 1 : 0}:${def.powerModifier}:${
        def.evolvedOn?.length || 0
      }:${def.wasAttackedThisTurn ? 1 : 0}`;
      if (seenDefKeys.has(defSig)) continue;
      seenDefKeys.add(defSig);

      const attPow = getCreatureEffectivePower(attacker, true, aiState, oppState, false, state, def);
      const defPow = getCreatureEffectivePower(def, false, oppState, aiState, true, state, attacker);
      if (
        !isMandatory &&
        attPow < defPow &&
        !attSlayer &&
        !attCaps.noBattleOnBlock &&
        !attCaps.noBattleWhenBlocked
      ) {
        continue;
      }

      candidates.push({
        type: 'DECLARE_ATTACK',
        player: aiPlayer,
        attackerInstanceId: attacker.instanceId,
        target: { type: 'creature', instanceId: def.instanceId }
      });
    }
  }

  return candidates;
}

function evaluateSimulatedAttackCandidate(
  maskedState: GameState,
  action: GameAction,
  aiPlayer: PlayerId,
  oppId: PlayerId,
  baseScore: number,
  riskBefore: { isLethalThreat: boolean },
  difficulty: AiDifficulty
): { score: number; simState: GameState } {
  const sim = simulateCombatAction(maskedState, action, aiPlayer, difficulty);
  let score = evaluateGameState(sim, aiPlayer, difficulty);

  // Explicit crack-back lethal preservation penalty
  const riskAfter = estimateCrackBackLethalRisk(sim, aiPlayer, oppId);
  if (!riskBefore.isLethalThreat && riskAfter.isLethalThreat) {
    score -= 40_000;
  }

  // Shield-break exposure calibration for non-Shield-Burn non-lethal pokes
  if (action.type === 'DECLARE_ATTACK' && action.target.type === 'shield' && !sim.winner) {
    const att = maskedState.players[aiPlayer].battleZone.find(
      (c) => c.instanceId === action.attackerInstanceId
    );
    const shieldsBefore = maskedState.players[oppId].shields.filter((s) => !s.isBroken).length;
    const shieldsAfter = sim.players[oppId].shields.filter((s) => !s.isBroken).length;
    const actualBroken = Math.max(0, shieldsBefore - shieldsAfter);
    if (att && actualBroken > 0 && !hasShieldBurnReplacement(att)) {
      const oppHasBoard = sim.players[oppId].battleZone.length > 0;
      const breakers = getCreatureBreakerCount(
        att,
        maskedState.players[aiPlayer].battleZone,
        maskedState.players[oppId].battleZone,
        maskedState,
        aiPlayer,
        true
      );
      const attAfter = sim.players[aiPlayer].battleZone.find(
        (c) => c.instanceId === att.instanceId
      );
      const attPower = attAfter
        ? getCreatureEffectivePower(
            attAfter,
            false,
            sim.players[aiPlayer],
            sim.players[oppId],
            true,
            sim
          )
        : 0;
      const canBeCounterKilled = sim.players[oppId].battleZone.some((oppC) => {
        const oCaps = getCardCapabilities(oppC.card);
        if (oCaps.cantAttack || oppC.tempCantAttack || oCaps.cantAttackCreatures) return false;
        const oppPow = getCreatureEffectivePower(
          oppC,
          true,
          sim.players[oppId],
          sim.players[aiPlayer],
          false,
          sim,
          attAfter
        );
        const oppSlayer = hasCreatureSlayer(
          oppC,
          sim.players[oppId].battleZone,
          sim.players[aiPlayer].battleZone,
          sim.players[oppId],
          attAfter
        );
        return oppPow >= attPower || oppSlayer;
      });
      const oppThreatensTap =
        canBeCounterKilled || maskedState.players[oppId].hand.length > 0;
      const isRiskySingleChipWithoutBoardEdge =
        breakers === 1 &&
        shieldsAfter >= 3 &&
        oppThreatensTap &&
        sim.players[oppId].battleZone.length >= sim.players[aiPlayer].battleZone.length;
      score -=
        actualBroken * (oppHasBoard && shieldsAfter >= 2 && oppThreatensTap ? 200 : 120) +
        (isRiskySingleChipWithoutBoardEdge ? 320 : 0);
    }
  }

  // Slight preference for acting when equal only if mandatory; otherwise require real edge over baseline
  void baseScore;
  return { score, simState: sim };
}

/**
 * Simulates up to 4 tactical combat steps from a settled `MAIN` leaf state so `aiPlanner.ts`
 * accurately credits buffs, removal, and tap spells for the combat wins & shield pressure they unlock.
 */
export function runAttackPhasePreview(
  maskedMainState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty = 'master',
  maxSteps: number = 3
): number {
  if (difficulty === 'casual') {
    return evaluateGameState(maskedMainState, aiPlayer, difficulty);
  }
  if (hasGuaranteedLethalThisTurn(maskedMainState, aiPlayer)) {
    return evaluateGameState(maskedMainState, aiPlayer, difficulty) + 500_000;
  }

  let cur: GameState = { ...maskedMainState, phase: 'ATTACK' };
  let bestScore = evaluateGameState(cur, aiPlayer, difficulty);
  const oppId = getOpponentId(aiPlayer);

  for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
    if (cur.winner || cur.pendingInteraction) break;
    const candidates = buildAttackCandidatesForState(cur, aiPlayer);
    if (candidates.length === 0) break;

    const curBase = evaluateGameState(cur, aiPlayer, difficulty);
    const riskBefore = estimateCrackBackLethalRisk(cur, aiPlayer, oppId);
    let stepBestScore = curBase;
    let stepBestState: GameState | null = null;

    for (const act of candidates.slice(0, 6)) {
      const { score, simState } = evaluateSimulatedAttackCandidate(
        cur,
        act,
        aiPlayer,
        oppId,
        curBase,
        riskBefore,
        difficulty
      );
      if (score > stepBestScore) {
        stepBestScore = score;
        stepBestState = simState;
      }
    }

    if (!stepBestState) break;
    cur = stepBestState;
    if (stepBestScore > bestScore) {
      bestScore = stepBestScore;
    }
  }

  return bestScore;
}

/**
 * Selects the optimal `ATTACK`-phase action (`DECLARE_ATTACK`, `ACTIVATE_TAP_ABILITY`, or `END_TURN`)
 * via guaranteed lethal detection, simulation against rational opponent blocking, and crack-back safety.
 */
export function chooseAttackAction(
  rawState: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty = 'master'
): GameAction {
  const masked = maskHiddenInfo(rawState, aiPlayer);
  const aiState = masked.players[aiPlayer];
  const oppId = getOpponentId(aiPlayer);

  const eligible = aiState.battleZone.filter(
    (c) => canCreatureAttack(masked, c, undefined, aiPlayer).valid
  );
  const mandatoryPending = eligible.some((c) => isForcedAttackerCreature(masked, c, aiPlayer));

  // 1. Guaranteed Lethal Check (Master / Tactical) — takes unobstructed / multi-breaker lethal immediately
  if (difficulty !== 'casual' && !mandatoryPending) {
    const lethalAction = findBestLethalAttackAction(masked, aiPlayer);
    if (lethalAction) {
      return lethalAction;
    }
  }

  const baseScore = evaluateGameState(masked, aiPlayer, difficulty);
  const riskBefore = estimateCrackBackLethalRisk(masked, aiPlayer, oppId);

  let bestAction: GameAction | null = null;
  let bestScore = mandatoryPending ? -Infinity : baseScore + 40;

  // 2. Evaluate all legal `$tap` abilities (when no mandatory attack blocks them)
  if (!mandatoryPending) {
    for (const c of aiState.battleZone) {
      if (!canActivateTapAbility(masked, c, aiPlayer).valid) continue;
      const tapRes = getBestTapAbilityActionForCreature(rawState, c, aiPlayer, difficulty);
      if (tapRes && baseScore + tapRes.delta > bestScore) {
        bestScore = baseScore + tapRes.delta;
        bestAction = tapRes.action;
      }
    }
  }

  // 3. Evaluate all legal `DECLARE_ATTACK` candidates
  const attackCandidates = buildAttackCandidatesForState(masked, aiPlayer);
  if (mandatoryPending && attackCandidates.length > 0 && bestAction === null) {
    bestAction = attackCandidates[0];
  }

  const attackDeadlineMs = Date.now() + 28;
  let rolloutChecks = 0;
  const oppHasBlockers = masked.players[oppId].battleZone.some(
    (b) =>
      !b.isTapped &&
      hasCreatureBlocker(
        b,
        masked.players[oppId].battleZone,
        masked.players[aiPlayer].battleZone,
        masked.players[oppId]
      )
  );

  for (const act of attackCandidates) {
    const res = evaluateSimulatedAttackCandidate(
      masked,
      act,
      aiPlayer,
      oppId,
      baseScore,
      riskBefore,
      difficulty
    );
    let finalScore = res.score;
    if (
      difficulty === 'master' &&
      rolloutChecks < 6 &&
      Date.now() < attackDeadlineMs &&
      !res.simState.winner &&
      !res.simState.pendingInteraction
    ) {
      const shieldsLeft = res.simState.players[oppId].shields.filter((s) => !s.isBroken).length;
      const hasFollowUp = res.simState.players[aiPlayer].battleZone.some(
        (c) => !c.isTapped && canCreatureAttack(res.simState, c, undefined, aiPlayer).valid
      );
      if (hasFollowUp && (oppHasBlockers || shieldsLeft <= 2)) {
        rolloutChecks += 1;
        const previewScore = runAttackPhasePreview(res.simState, aiPlayer, difficulty, 2);
        finalScore = Math.max(finalScore, Math.round(previewScore * 0.92 + finalScore * 0.08));
      }
    }
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestAction = act;
    }
  }

  if (bestAction) {
    return bestAction;
  }

  // Fallback for edge cases where mandatory attack exists on tapped/rare states
  if (mandatoryPending && eligible.length > 0) {
    const m = eligible.find((c) => isForcedAttackerCreature(masked, c, aiPlayer)) || eligible[0];
    for (const def of masked.players[oppId].battleZone) {
      const target: AttackTarget = { type: 'creature', instanceId: def.instanceId };
      if (canCreatureAttack(masked, m, target, aiPlayer).valid) {
        return {
          type: 'DECLARE_ATTACK',
          player: aiPlayer,
          attackerInstanceId: m.instanceId,
          target
        };
      }
    }
  }

  return { type: 'END_TURN', player: aiPlayer };
}

export { getCreatureRaces, normalizeRace, isUntargetableByOpponent };
