import { performance } from 'node:perf_hooks';
import { PRESET_DECKS } from '../web/src/data/presets.ts';
import { initializeGame } from '../web/src/engine/state.ts';
import { step } from '../web/src/engine/reducer.ts';
import { getAiAction, clearAiPlanCache } from '../web/src/engine/ai.ts';
import { canPayManaCost, getEffectiveManaCost } from '../web/src/engine/mana.ts';
import {
  canSummonCreature,
  isValidEvolutionBait,
  isEvolutionCreature,
  isVortexEvolution,
  findValidVortexBaits
} from '../web/src/engine/evolution.ts';
import {
  getCreatureEffectivePower,
  hasCreatureBlocker,
  hasCreatureSlayer,
  getCreatureBreakerCount,
  canCreatureAttack
} from '../web/src/engine/combat.ts';
import { getSpellTargetRequirement, isUntargetableByOpponent } from '../web/src/engine/targeting.ts';
import { canCastSpell } from '../web/src/engine/spells.ts';
import { canActivateTapAbility } from '../web/src/engine/tapAbilities.ts';
import { shouldAiActivateSilentSkill } from '../web/src/engine/advancedMechanics.ts';
import {
  getActiveForcedLureTargets,
  getCardCapabilities,
  getCardCivilizations,
  getCreatureRaces,
  isCreatureForcedBlocker,
  isCreatureMandatoryAttacker,
  normalizeRace
} from '../web/src/engine/cardUtils.ts';

// ---------------------------------------------------------------------------
// Legacy Greedy Baseline Snapshot (Self-Contained Outside web/src/, Unbundled)
// ---------------------------------------------------------------------------
function legacyShouldSkipSpell(card, oppState, req) {
  const rulesLower = (card.rulesText || '').toLowerCase();
  const rulesWithoutReminders = rulesLower.replace(/\([^)]*\)/g, ' ');
  const hasNonTargetBenefit =
    /\bdraw\b|put the top|add the top|tap all|destroy all|return .* from your graveyard|search your deck|during your opponent's next turn|each of your opponent's creatures attacks|mana zone|graveyard|look at the top|reveal the top|for each shield|whenever any of your creatures|at the end of this turn|your shields|of his shields|of your opponent's shields/i.test(
      rulesWithoutReminders
    );

  if (req.minTargets > req.validTargetIds.length) return true;
  if (req.requiresTarget && req.validTargetIds.length === 0) return true;
  if (!hasNonTargetBenefit && req.validTargetIds.length === 0 && /choose|destroy|return|tap/i.test(rulesLower)) {
    return true;
  }
  if (req.requiresTarget && req.validTargetIds.length > 0) {
    const oppHit = oppState.battleZone.some((c) => req.validTargetIds.includes(c.instanceId));
    const isFriendlyBuff =
      /energy charger|colossus boost|protective force|magma gazer|burning power|sonic wing|cosmic wing|laser wing|miracle portal|fists of forever|lunar charger|supersonic jet pack|venom charger/i.test(
        card.name.toLowerCase()
      );
    if (!oppHit && !isFriendlyBuff) return true;
  }
  return false;
}

function legacyShouldUseTapAbility(state, creature, aiPlayer) {
  if (!canActivateTapAbility(state, creature, aiPlayer).valid) return false;
  const defendingPlayer = aiPlayer === 'player' ? 'opponent' : 'player';
  const aiState = state.players[aiPlayer];
  const oppState = state.players[defendingPlayer];
  const n = getCardCapabilities(creature.card).nameLower;
  if (
    n.includes('kachua') &&
    aiState.deck.some((d) => (d.card.races || []).some((r) => /dragon/i.test(r) && !/dragonoid/i.test(r)))
  ) {
    return true;
  }
  if (n.includes('charmilia') && aiState.deck.some((d) => d.card.type.includes('Creature'))) return true;
  if (n.includes('neon cluster') && aiState.deck.length > 3) return true;
  if (n.includes('tank mutant') && oppState.battleZone.length > 0) return true;
  if (n.includes('aeropica') && oppState.battleZone.some((o) => !isUntargetableByOpponent(o))) return true;
  if (
    n.includes("kipo's contraption") &&
    oppState.battleZone.some(
      (o) =>
        !isUntargetableByOpponent(o) &&
        getCreatureEffectivePower(o, false, oppState, aiState, state.activePlayer !== o.owner, state) <= 2000
    )
  ) {
    return true;
  }
  if (
    n.includes("rikabu's screwdriver") &&
    oppState.battleZone.some(
      (o) => !isUntargetableByOpponent(o) && hasCreatureBlocker(o, oppState.battleZone, aiState.battleZone, oppState)
    )
  ) {
    return true;
  }
  if (n.includes('mighty bandit') && aiState.battleZone.length >= 2) return true;
  return false;
}

function legacyGetAiAction(state, aiPlayer = 'opponent') {
  if (Boolean(state.winner)) return null;
  const defendingPlayer = aiPlayer === 'player' ? 'opponent' : 'player';
  const aiState = state.players[aiPlayer];
  const oppState = state.players[defendingPlayer];

  if (state.pendingInteraction) {
    const inter = state.pendingInteraction;
    if ((inter.type === 'BLOCK_DECLARATION' || inter.type === 'BLOCKER_CHOICE') && inter.defendingPlayer === aiPlayer) {
      const valid = aiState.battleZone.filter((c) => inter.validBlockerIds.includes(c.instanceId));
      if (valid.length === 0) return { type: 'DECLARE_BLOCK', player: aiPlayer, blockerId: null };
      const mandatory = valid.filter((b) => inter.isMandatory || isCreatureForcedBlocker(b, inter.attackerId));
      if (mandatory.length === 1) return { type: 'DECLARE_BLOCK', player: aiPlayer, blockerId: mandatory[0].instanceId };
      const pool = mandatory.length > 0 ? mandatory : valid;
      const attacker = oppState.battleZone.find((c) => c.instanceId === inter.attackerId);
      const win = pool.find((b) => {
        const attP = attacker ? getCreatureEffectivePower(attacker, true, oppState, aiState, false, state, b) : 0;
        return getCreatureEffectivePower(b, false, aiState, oppState, true, state, attacker) > attP;
      });
      if (win) return { type: 'DECLARE_BLOCK', player: aiPlayer, blockerId: win.instanceId };
      const attPower = attacker ? getCreatureEffectivePower(attacker, true, oppState, aiState, false, state) : 0;
      const isDirect = state.combatState?.target.type === 'player';
      if (attPower >= 4000 || isDirect || mandatory.length > 0) {
        const slayers = pool.filter((b) => hasCreatureSlayer(b, aiState.battleZone, oppState.battleZone, aiState));
        if (slayers.length > 0) return { type: 'DECLARE_BLOCK', player: aiPlayer, blockerId: slayers[0].instanceId };
      }
      const unbroken = aiState.shields.filter((s) => !s.isBroken).length;
      if ((unbroken === 0 && isDirect) || mandatory.length > 0) {
        return { type: 'DECLARE_BLOCK', player: aiPlayer, blockerId: pool[0].instanceId };
      }
      return { type: 'DECLARE_BLOCK', player: aiPlayer, blockerId: null };
    }

    if ((inter.type === 'SHIELD_TRIGGER_RESOLUTION' || inter.type === 'SHIELD_TRIGGER_CHOICE') && inter.player === aiPlayer) {
      const triggers = inter.triggers || [];
      if (triggers.length > 0) {
        const trig = triggers[0];
        if (trig.card.type === 'Spell') {
          if (!canCastSpell(state, aiPlayer, trig.card, { ignoreManaCost: true }).allowed) {
            return { type: 'RESOLVE_SHIELD_TRIGGER', player: aiPlayer, shieldId: trig.shieldId, activate: false };
          }
          const req = getSpellTargetRequirement(trig.card, state, aiPlayer);
          if (legacyShouldSkipSpell(trig.card, oppState, req)) {
            return { type: 'RESOLVE_SHIELD_TRIGGER', player: aiPlayer, shieldId: trig.shieldId, activate: false };
          }
          let targets;
          if (req.requiresTarget && req.validTargetIds.length > 0) {
            const oppTargets = oppState.battleZone.filter((c) => req.validTargetIds.includes(c.instanceId));
            targets = oppTargets.length > 0 ? oppTargets.slice(0, req.maxTargets).map((c) => c.instanceId) : req.validTargetIds.slice(0, req.maxTargets);
          }
          return { type: 'RESOLVE_SHIELD_TRIGGER', player: aiPlayer, shieldId: trig.shieldId, activate: true, targets };
        }
        const choosableOpp = oppState.battleZone.filter((c) => !isUntargetableByOpponent(c));
        return {
          type: 'RESOLVE_SHIELD_TRIGGER',
          player: aiPlayer,
          shieldId: trig.shieldId,
          activate: true,
          targets: choosableOpp.length > 0 ? [choosableOpp[0].instanceId] : undefined
        };
      }
    }

    if (inter.type === 'TARGET_SELECTION' && inter.player === aiPlayer) {
      return {
        type: 'SELECT_TARGETS',
        player: aiPlayer,
        selectedIds: inter.validTargetIds.slice(0, Math.min(inter.minTargets || 1, inter.validTargetIds.length))
      };
    }
    if (inter.type === 'OPTIONAL_CHOICE' && inter.player === aiPlayer) {
      return { type: 'RESOLVE_OPTIONAL_CHOICE', player: aiPlayer, accept: inter.effectType !== 'DRAW' || aiState.deck.length > 2 };
    }
    if (inter.type === 'SILENT_SKILL_CHOICE' && inter.player === aiPlayer) {
      const c = aiState.battleZone.find((x) => x.instanceId === inter.creatureInstanceId);
      return { type: 'RESOLVE_SILENT_SKILL_CHOICE', player: aiPlayer, activate: c ? shouldAiActivateSilentSkill(state, aiPlayer, c) : false };
    }
    if (inter.type === 'ZONE_SELECTION' && inter.player === aiPlayer) {
      if (inter.actionKind === 'TAP_CHOOSE_RACE' || inter.actionKind === 'SPELL_CHOOSE_RACE' || inter.actionKind === 'CIP_CHOOSE_RACE' || inter.actionKind === 'CHOOSE_NUMBER') {
        const bestRace = aiState.battleZone.flatMap((c) => getCreatureRaces(c))[0] || inter.raceOptions?.[0] || 'Liquid People';
        return { type: 'RESOLVE_ZONE_SELECTION', player: aiPlayer, selectedIds: [], selectedRace: inter.actionKind === 'CHOOSE_NUMBER' ? (inter.raceOptions?.[0] || '2000') : bestRace };
      }
      const pickN = inter.minSelections === 0 && inter.options.length > 0 && inter.actionKind !== 'PLAYER_SHIELD_PEEK'
        ? Math.min(inter.maxSelections, inter.options.length)
        : Math.min(Math.max(inter.minSelections, 0), inter.options.length);
      return { type: 'RESOLVE_ZONE_SELECTION', player: aiPlayer, selectedIds: inter.options.slice(0, pickN).map((o) => o.instanceId) };
    }
    if (inter.type === 'DECK_SEARCH' && inter.player === aiPlayer) {
      return { type: 'RESOLVE_DECK_SEARCH', player: aiPlayer, selectedCardInstanceId: inter.validCardInstanceIds[0] ?? null };
    }
    return null;
  }

  if (state.activePlayer !== aiPlayer) return null;

  switch (state.phase) {
    case 'MANA_CHARGE': {
      if (!aiState.manaChargedThisTurn && aiState.hand.length > 1) {
        const currentMana = aiState.manaZone.length;
        const manaCivs = new Set(aiState.manaZone.flatMap((m) => getCardCivilizations(m.card)));
        const allCivsMet = aiState.hand.every((c) => {
          const cardCivs = getCardCivilizations(c.card);
          return cardCivs.length === 0 || cardCivs.some((civ) => manaCivs.has(civ));
        });
        const totalCost = aiState.hand.reduce((s, c) => s + Math.max(0, c.card.manaCost), 0);
        if (aiState.hand.length <= 2 && allCivsMet && currentMana >= totalCost) {
          return { type: 'PASS_PHASE', player: aiPlayer };
        }
        const sorted = [...aiState.hand].sort((a, b) => b.card.manaCost - a.card.manaCost);
        return { type: 'CHARGE_MANA', player: aiPlayer, cardInstanceId: sorted[0].instanceId };
      }
      return { type: 'PASS_PHASE', player: aiPlayer };
    }

    case 'MAIN': {
      const affordable = [];
      for (const item of aiState.hand) {
        if (!item.card.type.includes('Creature')) continue;
        if (!canSummonCreature(state, aiPlayer, item.card).allowed) continue;
        if (!canPayManaCost(aiState.manaZone, item.card, aiState.battleZone, oppState.battleZone)) continue;
        if (isEvolutionCreature(item.card)) {
          if (isVortexEvolution(item.card)) {
            const vb = findValidVortexBaits(item.card, aiState.battleZone);
            if (vb) affordable.push({ cardInstance: item, baitIds: [vb[0].instanceId, vb[1].instanceId] });
          } else {
            const b = aiState.battleZone.find((c) => isValidEvolutionBait(item.card, c));
            if (b) affordable.push({ cardInstance: item, baitId: b.instanceId });
          }
        } else {
          affordable.push({ cardInstance: item });
        }
      }
      if (affordable.length > 0) {
        affordable.sort(
          (a, b) =>
            getEffectiveManaCost(b.cardInstance.card, aiState.battleZone, oppState.battleZone) -
            getEffectiveManaCost(a.cardInstance.card, aiState.battleZone, oppState.battleZone)
        );
        const pick = affordable[0];
        return {
          type: 'SUMMON_CREATURE',
          player: aiPlayer,
          cardInstanceId: pick.cardInstance.instanceId,
          baitInstanceId: pick.baitId,
          baitInstanceIds: pick.baitIds
        };
      }
      for (const item of aiState.hand) {
        if (!item.card.type.includes('Spell')) continue;
        if (!canPayManaCost(aiState.manaZone, item.card, aiState.battleZone, oppState.battleZone)) continue;
        if (!canCastSpell(state, aiPlayer, item.card).allowed) continue;
        const req = getSpellTargetRequirement(item.card, state, aiPlayer);
        if (legacyShouldSkipSpell(item.card, oppState, req)) continue;
        const targets =
          req.minTargets > 0 || (req.requiresTarget && req.validTargetIds.length > 0)
            ? req.validTargetIds.slice(0, req.maxTargets)
            : undefined;
        return { type: 'CAST_SPELL', player: aiPlayer, cardInstanceId: item.instanceId, targets };
      }
      return { type: 'PASS_PHASE', player: aiPlayer };
    }

    case 'ATTACK': {
      const forcedRaces = aiState.tempAttacksIfAbleRacesThisTurn || [];
      const activeGiants = getActiveForcedLureTargets(state, aiPlayer);
      const isForced = (c) =>
        isCreatureMandatoryAttacker(c, forcedRaces, state, aiPlayer) ||
        activeGiants.some((g) => canCreatureAttack(state, c, { type: 'creature', instanceId: g.instanceId }, aiPlayer).valid);
      const hasMandatoryPending = aiState.battleZone.some(
        (c) => isForced(c) && canCreatureAttack(state, c, undefined, aiPlayer).valid
      );
      if (!hasMandatoryPending) {
        const tapCand = aiState.battleZone.find((c) => legacyShouldUseTapAbility(state, c, aiPlayer));
        if (tapCand) {
          return { type: 'ACTIVATE_TAP_ABILITY', player: aiPlayer, creatureInstanceId: tapCand.instanceId };
        }
      }
      const eligible = aiState.battleZone.filter((c) => canCreatureAttack(state, c, undefined, aiPlayer).valid);
      if (eligible.length === 0) return { type: 'END_TURN', player: aiPlayer };
      const mandatory = eligible.filter((c) => isForced(c));
      const ordered = mandatory.length > 0 ? mandatory : eligible;
      const unbrokenShields = oppState.shields.map((s, idx) => ({ s, idx })).filter((x) => !x.s.isBroken);
      for (const att of ordered) {
        if (unbrokenShields.length === 0 && canCreatureAttack(state, att, { type: 'player' }, aiPlayer).valid) {
          return { type: 'DECLARE_ATTACK', player: aiPlayer, attackerInstanceId: att.instanceId, target: { type: 'player' } };
        }
        const legalC = oppState.battleZone.filter(
          (c) => canCreatureAttack(state, att, { type: 'creature', instanceId: c.instanceId }, aiPlayer).valid
        );
        const beatable = legalC.filter(
          (c) =>
            getCreatureEffectivePower(att, true, aiState, oppState, false, state, c) >
            getCreatureEffectivePower(c, false, oppState, aiState, true, state, att)
        );
        if (beatable.length > 0) {
          return {
            type: 'DECLARE_ATTACK',
            player: aiPlayer,
            attackerInstanceId: att.instanceId,
            target: { type: 'creature', instanceId: beatable[0].instanceId }
          };
        }
        if (unbrokenShields.length > 0) {
          const bc = getCreatureBreakerCount(att, aiState.battleZone, oppState.battleZone, state, aiPlayer, true);
          const targetIdx = unbrokenShields.slice(0, bc).map((x) => x.idx);
          const shieldTarget = { type: 'shield', index: targetIdx[0], indices: targetIdx };
          if (canCreatureAttack(state, att, shieldTarget, aiPlayer).valid) {
            return { type: 'DECLARE_ATTACK', player: aiPlayer, attackerInstanceId: att.instanceId, target: shieldTarget };
          }
        }
        if (legalC.length > 0 && (isForced(att) || hasCreatureSlayer(att, aiState.battleZone, oppState.battleZone, aiState))) {
          return {
            type: 'DECLARE_ATTACK',
            player: aiPlayer,
            attackerInstanceId: att.instanceId,
            target: { type: 'creature', instanceId: legalC[0].instanceId }
          };
        }
      }
      return { type: 'END_TURN', player: aiPlayer };
    }

    default:
      return { type: 'END_TURN', player: aiPlayer };
  }
}

function makeSeededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveActor(state) {
  if (!state.pendingInteraction) return state.activePlayer;
  const inter = state.pendingInteraction;
  return inter.type === 'BLOCK_DECLARATION' || inter.type === 'BLOCKER_CHOICE'
    ? inter.defendingPlayer
    : inter.player;
}

function runMirroredMatch(deckA, deckB, seed, masterSide, startingPlayer, traceLabel = '') {
  clearAiPlanCache();
  let state = initializeGame(deckA, deckB, startingPlayer, {
    shuffle: true,
    rng: makeSeededRng(seed),
    interactiveHuman: false
  });

  const latenciesMs = [];
  let steps = 0;
  let errorCount = 0;
  const MAX_STEPS = 800;

  const verbose = Boolean(traceLabel);
  while (!state.winner && steps < MAX_STEPS) {
    const actor = resolveActor(state);
    let action;
    if (actor === masterSide) {
      const t0 = performance.now();
      action = getAiAction(state, actor, 'master');
      latenciesMs.push(performance.now() - t0);
    } else {
      action = legacyGetAiAction(state, actor);
    }

    if (verbose && action) {
      const tag = actor === masterSide ? '[M]' : '[L]';
      const detail =
        action.type === 'CHARGE_MANA' || action.type === 'SUMMON_CREATURE' || action.type === 'CAST_SPELL'
          ? state.players[actor].hand.find((h) => h.instanceId === action.cardInstanceId)?.card.name
          : action.type === 'DECLARE_ATTACK'
          ? `${state.players[actor].battleZone.find((c) => c.instanceId === action.attackerInstanceId)?.card.name} -> ${JSON.stringify(action.target)}`
          : '';
      if (action.type !== 'PASS_PHASE' || state.phase === 'MAIN') {
        console.log(`${traceLabel} T${state.turn} ${tag} ${state.phase} ${action.type} ${detail}`);
      }
    }

    if (!action) break;
    const prevLogLen = state.actionLog.length;
    state = step(state, action);
    const newLogs = state.actionLog.slice(prevLogLen);
    if (newLogs.some((l) => l.startsWith('Action error ('))) {
      errorCount++;
      break;
    }
    steps++;
  }

  return {
    winnerSide: state.winner,
    masterWon: state.winner === masterSide,
    legacyWon: state.winner && state.winner !== masterSide,
    steps,
    errorCount,
    latenciesMs
  };
}

// Execute 50 mirrored games across all 5 PRESET_DECKS (5 mirrored pairs * 2 decks, Wait: 25 ordered matchups * 2 seat/starter swaps = 50 games!)
function main() {
  const decks = PRESET_DECKS;
  const perMatchup = new Map();
  const allLatencies = [];

  let totalGames = 0;
  let masterWins = 0;
  let legacyWins = 0;
  let draws = 0;
  let totalErrors = 0;

  // All 5 decks vs all 5 decks (25 matchups * 2 games each alternating seat & starter = 50 balanced mirrored games)
  for (let i = 0; i < decks.length; i++) {
    for (let j = 0; j < decks.length; j++) {
      const deckMaster = decks[i];
      const deckLegacy = decks[j];
      const key = `${deckMaster.name} (Master) vs ${deckLegacy.name} (Legacy)`;
      const stat = { master: 0, legacy: 0, draw: 0 };

      for (let mirror = 0; mirror < 2; mirror++) {
        // Exact same deck shuffle seed; swap who plays/starts on Player 1 vs Player 2
        const seed = (i * 100 + j * 10 + 1) * 7919;
        const masterSide = mirror === 0 ? 'player' : 'opponent';
        const deckPlayer = masterSide === 'player' ? deckMaster : deckLegacy;
        const deckOpponent = masterSide === 'player' ? deckLegacy : deckMaster;
        const starter = 'player';

        const traceTag =
          process.env.BENCH_TRACE === `${i},${j}` ? `[${i},${j}:m${mirror}]` : '';
        const res = runMirroredMatch(deckPlayer, deckOpponent, seed, masterSide, starter, traceTag);
        if (traceTag) {
          console.log(`${traceTag} RESULT: winner=${res.winnerSide} masterWon=${res.masterWon} steps=${res.steps}`);
        }
        totalGames++;
        totalErrors += res.errorCount;
        allLatencies.push(...res.latenciesMs);

        if (res.masterWon) {
          masterWins++;
          stat.master++;
        } else if (res.legacyWon) {
          legacyWins++;
          stat.legacy++;
        } else {
          draws++;
          stat.draw++;
        }
      }
      perMatchup.set(key, stat);
    }
  }

  allLatencies.sort((a, b) => a - b);
  const avgMs = allLatencies.reduce((s, x) => s + x, 0) / Math.max(1, allLatencies.length);
  const p95Ms = allLatencies[Math.floor(allLatencies.length * 0.95)] || 0;
  const maxMs = allLatencies[allLatencies.length - 1] || 0;

  const decisive = masterWins + legacyWins;
  const decisiveWinRate = decisive > 0 ? (masterWins / decisive) * 100 : 0;

  console.log('\n=== DUEL MASTERS AI BENCHMARK: MASTER AI vs LEGACY AI ===');
  console.log(`Total Games: ${totalGames} | Decisive: ${decisive} | Draws/Cap: ${draws} | Action Errors: ${totalErrors}`);
  console.log(`Master AI Wins: ${masterWins} | Legacy AI Wins: ${legacyWins} | Decisive Win Rate: ${decisiveWinRate.toFixed(1)}%`);
  console.log(`Latency (Master getAiAction across ${allLatencies.length} calls): avg=${avgMs.toFixed(2)}ms | p95=${p95Ms.toFixed(2)}ms | max=${maxMs.toFixed(2)}ms`);
  console.log('\n--- Per-Matchup Summary ---');
  for (const [label, s] of perMatchup.entries()) {
    console.log(`${label}: M=${s.master} L=${s.legacy} D=${s.draw}`);
  }

  void normalizeRace;

  if (totalErrors > 0) {
    console.error(`ERROR: Detected ${totalErrors} illegal AI action errors.`);
    process.exit(1);
  }
}

main();
