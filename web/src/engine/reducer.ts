import type { GameState, GameAction, PlayerId, AttackTarget } from './types.ts';
import { getActiveForcedLureTargets, getOpponentId, isCreatureMandatoryAttacker } from './cardUtils.ts';
import { chargeMana, undoChargeMana, toManaCard, toggleManaTap } from './mana.ts';
import { summonCreature } from './evolution.ts';
import { canCreatureAttack } from './continuous.ts';
import { castSpell, resolveSpellEffect } from './spells.ts';
import { getRegisteredCardById } from '../data/cardCatalogCore.ts';
import {
  applyOpponentShieldTriggerWatchers,
  declareAttack,
  declareBlock,
  resolveShieldTrigger,
  hasMandatoryAttackers,
  resumeCombatAfterInteraction
} from './combat.ts';
import { passToMainPhase, endTurn, startTurn, completeHumanSilentSkills, finalizeEndTurn } from './turn.ts';
import { resolveSilentSkill } from './advancedMechanics.ts';
import { canActivateTapAbility, resolveTapAbility } from './tapAbilities.ts';
import { resolveZoneSelectionAction, resolveOptionalChoiceAction } from './zoneSelection.ts';
import { putCardFromZoneIntoBZWithBait } from './cardEffectRegistry.ts';
import {
  canSeatDispatchAction,
  enqueueInteraction,
  resolvePendingInteractionPlayer
} from './interactionHelpers.ts';
import { isUntargetableByOpponent } from './targeting.ts';
import { enforceZeroPowerDestruction, shuffleDeckForPlayer, destroyCreaturesBatch } from './zones.ts';
import {
  applySpellWatcherBuffs,
  collectSpellCastWatcherBuffs,
  commitOrDeferSpellWatcherBuffs
} from './spellWatchers.ts';

function findCardDefInState(state: GameState, cardId: string) {
  for (const pid of ['player', 'opponent'] as const) {
    const p = state.players[pid];
    for (const c of p.hand) if (c.card.id === cardId) return c.card;
    for (const c of p.manaZone) if (c.card.id === cardId) return c.card;
    for (const c of p.graveyard) if (c.card.id === cardId) return c.card;
    for (const c of p.deck) if (c.card.id === cardId) return c.card;
    for (const s of p.shields) if (s.card.id === cardId) return s.card;
    for (const bz of p.battleZone) {
      if (bz.card.id === cardId) return bz.card;
      if (bz.evolvedOn) {
        for (const base of bz.evolvedOn) {
          if (base.card.id === cardId) return base.card;
        }
      }
    }
  }
  return undefined;
}

/**
 * Checks whether any creature controlled by the active player in the battle zone
 * can currently legally declare an attack.
 */
function hasEligibleAttackers(state: GameState): boolean {
  const activeId = state.activePlayer;
  return state.players[activeId].battleZone.some(
    (creature) =>
      canCreatureAttack(state, creature, undefined, activeId).valid ||
      canActivateTapAbility(state, creature, activeId, { ignorePhase: true }).valid
  );
}

/**
 * Automatically triggers a required attack for mandatory attackers (e.g. Deadly Fighter Braid Claw).
 */
function executeMandatoryAttack(state: GameState, player: PlayerId): GameState {
  const activePlayer = state.players[player];
  const oppId = getOpponentId(player);
  const opp = state.players[oppId];

  const forcedRaces = activePlayer.tempAttacksIfAbleRacesThisTurn || [];

  const activeGiants = getActiveForcedLureTargets(state, player);

  const mandatoryCreature = activePlayer.battleZone.find((c) => {
    const isLured = activeGiants.some(
      (g) => canCreatureAttack(state, c, { type: 'creature', instanceId: g.instanceId }, player).valid
    );
    return (
      (isCreatureMandatoryAttacker(c, forcedRaces, state, player) || isLured) &&
      canCreatureAttack(state, c, undefined, player).valid
    );
  });

  if (!mandatoryCreature) {
    return endTurn(state);
  }

  // Prefer shield/player if legally able to attack players
  const unbrokenShieldIdx = opp.shields.findIndex((s) => !s.isBroken);
  const playerTarget: AttackTarget =
    unbrokenShieldIdx !== -1
      ? { type: 'shield', index: unbrokenShieldIdx }
      : { type: 'player' };

  if (canCreatureAttack(state, mandatoryCreature, playerTarget, player).valid) {
    return declareAttack(state, mandatoryCreature.instanceId, playerTarget);
  }

  // Otherwise find a legal creature target
  for (const def of opp.battleZone) {
    const cTarget: AttackTarget = { type: 'creature', instanceId: def.instanceId };
    if (canCreatureAttack(state, mandatoryCreature, cTarget, player).valid) {
      return declareAttack(state, mandatoryCreature.instanceId, cTarget);
    }
  }

  return endTurn(state);
}

/**
 * After resolving an interaction (target selection, optional choice, deck search, or shield trigger),
 * restores any queued Shield Trigger batches or resumes paused combat steps cleanly.
 */
function advancePendingState(state: GameState): GameState {
  if (Boolean(state.winner) || state.pendingInteraction) {
    return state;
  }

  if (state.pendingInteractionQueue && state.pendingInteractionQueue.length > 0) {
    const [nextInteraction, ...restQueue] = state.pendingInteractionQueue;
    return {
      ...state,
      pendingInteraction: nextInteraction,
      pendingInteractionQueue: restQueue.length > 0 ? restQueue : undefined
    };
  }

  let curState = state;
  if (curState.pendingSpellWatcherBuffs && curState.pendingSpellWatcherBuffs.length > 0) {
    curState = applySpellWatcherBuffs(curState, curState.pendingSpellWatcherBuffs);
    if (curState.pendingInteraction) {
      return curState;
    }
  }

  while (
    !curState.winner &&
    !curState.pendingInteraction &&
    !(curState.pendingInteractionQueue && curState.pendingInteractionQueue.length > 0) &&
    curState.pendingBatchDestroyIds &&
    curState.pendingBatchDestroyIds.length > 0
  ) {
    const batchIds = curState.pendingBatchDestroyIds;
    curState = destroyCreaturesBatch(
      { ...curState, pendingBatchDestroyIds: undefined },
      batchIds
    );
  }

  if (curState.winner || curState.pendingInteraction) {
    return curState;
  }
  if (curState.pendingInteractionQueue && curState.pendingInteractionQueue.length > 0) {
    const [nextInteraction, ...restQueue] = curState.pendingInteractionQueue;
    return {
      ...curState,
      pendingInteraction: nextInteraction,
      pendingInteractionQueue: restQueue.length > 0 ? restQueue : undefined
    };
  }

  if (curState.pendingShieldTriggerWatchers && curState.pendingShieldTriggerWatchers.length > 0) {
    curState = applyOpponentShieldTriggerWatchers(curState, curState.pendingShieldTriggerWatchers);
    if (curState.winner || curState.pendingInteraction) {
      return curState;
    }
    if (curState.pendingInteractionQueue && curState.pendingInteractionQueue.length > 0) {
      const [nextInteraction, ...restQueue] = curState.pendingInteractionQueue;
      return {
        ...curState,
        pendingInteraction: nextInteraction,
        pendingInteractionQueue: restQueue.length > 0 ? restQueue : undefined
      };
    }
  }

  if (curState.pendingTriggerQueue && curState.pendingTriggerQueue.length > 0) {
    const [head, ...rest] = curState.pendingTriggerQueue;
    return {
      ...curState,
      pendingTriggerQueue: rest.length > 0 ? rest : undefined,
      pendingInteraction: {
        type: 'SHIELD_TRIGGER_RESOLUTION',
        player: head.player,
        shieldCards: head.shieldCards,
        triggers: head.triggers
      }
    };
  }

  if (curState.phase === 'START_OF_TURN') {
    return completeHumanSilentSkills(curState, curState.pendingKeptSilentIds || []);
  }

  if (
    curState.combatState &&
    (curState.combatState.stage === 'ATTACK' ||
      curState.combatState.stage === 'BATTLE' ||
      curState.combatState.stage === 'SHIELD_BREAK')
  ) {
    return resumeCombatAfterInteraction(curState);
  }

  return curState;
}

/**
 * Master Reducer for the Duel Masters Engine.
 * Dispatches player actions and advances the game state cleanly and immutably.
 */
export function step(state: GameState, action: GameAction): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  try {
    const result = stepAction(state, action);
    return enforceZeroPowerDestruction(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ...state,
      actionLog: [...state.actionLog, `Action error (${action.type}): ${message}`]
    };
  }
}

function stepAction(state: GameState, action: GameAction): GameState {
  if (action.type === 'CONCEDE') {
    const check = canSeatDispatchAction(state, action.player, action);
    if (!check.valid) {
      throw new Error(check.reason || 'Invalid concede action.');
    }
    const winner = getOpponentId(action.player);
    return {
      ...state,
      combatState: null,
      pendingInteraction: null,
      pendingInteractionQueue: undefined,
      pendingTriggerQueue: undefined,
      pendingShieldTriggerWatchers: undefined,
      pendingBatchDestroyIds: undefined,
      winner,
      actionLog: [
        ...state.actionLog,
        `${action.player} conceded the duel. ${winner} wins!`
      ]
    };
  }

  // Validate explicit player claims and pending-interrupt locks without breaking
  // internal no-ops when a caller omits `player` on an already-cleared prompt.
  const isNoOpClearedInterrupt =
    !state.pendingInteraction &&
    (action.type === 'SELECT_TARGETS' ||
      action.type === 'RESOLVE_OPTIONAL_CHOICE' ||
      action.type === 'RESOLVE_ZONE_SELECTION' ||
      action.type === 'RESOLVE_SILENT_SKILL_CHOICE' ||
      action.type === 'RESOLVE_DECK_SEARCH');

  if (!isNoOpClearedInterrupt) {
    const actingSeat: PlayerId =
      action.player ??
      (state.pendingInteraction
        ? resolvePendingInteractionPlayer(state.pendingInteraction)
        : state.activePlayer);
    const ownershipCheck = canSeatDispatchAction(state, actingSeat, action);
    if (!ownershipCheck.valid) {
      throw new Error(ownershipCheck.reason || `Invalid action ${action.type}.`);
    }
  }

  switch (action.type) {
      case 'CHARGE_MANA': {
        const player: PlayerId = action.player || state.activePlayer;
        return chargeMana(state, player, action.cardInstanceId);
      }

      case 'UNDO_CHARGE_MANA': {
        const player: PlayerId = action.player || state.activePlayer;
        return undoChargeMana(state, player);
      }

      case 'SUMMON_CREATURE': {
        const player: PlayerId = action.player || state.activePlayer;
        const baits = action.baitInstanceIds || action.baitInstanceId;
        return advancePendingState(
          summonCreature(state, player, action.cardInstanceId, baits, action.targets, action.manaInstanceIds)
        );
      }

      case 'CAST_SPELL': {
        const player: PlayerId = action.player || state.activePlayer;
        return advancePendingState(
          castSpell(state, player, action.cardInstanceId, action.targets, action.manaInstanceIds)
        );
      }

      case 'DECLARE_ATTACK': {
        const attackerId = action.attackerInstanceId || action.attackerId;
        if (!attackerId) {
          throw new Error('DECLARE_ATTACK requires an attackerInstanceId or attackerId.');
        }
        return declareAttack(state, attackerId, action.target);
      }

      case 'DECLARE_BLOCK': {
        const blockerId =
          action.blockerInstanceId !== undefined
            ? action.blockerInstanceId
            : action.blockerId;
        return declareBlock(state, blockerId ?? null);
      }

      case 'RESOLVE_SHIELD_TRIGGER':
      case 'RESOLVE_TRIGGER': {
        const activate =
          action.activate !== undefined
            ? action.activate
            : action.playTrigger !== undefined
            ? action.playTrigger
            : true;
        return advancePendingState(
          resolveShieldTrigger(state, action.shieldId, activate, action.targets)
        );
      }

      case 'PASS_PHASE':
      case 'NEXT_PHASE': {
        if (state.phase === 'MANA_CHARGE') {
          return passToMainPhase(state);
        }

        if (state.phase === 'MAIN') {
          if (
            action.targetPhase === 'END_OF_TURN' ||
            action.targetPhase === 'END_TURN'
          ) {
            if (hasMandatoryAttackers(state, state.activePlayer)) {
              return executeMandatoryAttack(state, state.activePlayer);
            }
            return endTurn(state);
          }

          if (!hasEligibleAttackers(state)) {
            if (hasMandatoryAttackers(state, state.activePlayer)) {
              return executeMandatoryAttack(state, state.activePlayer);
            }
            return endTurn(state);
          }

          return {
            ...state,
            phase: 'ATTACK',
            actionLog: [...state.actionLog, `${state.activePlayer} entered ATTACK phase.`]
          };
        }

        if (state.phase === 'ATTACK') {
          if (hasMandatoryAttackers(state, state.activePlayer)) {
            return executeMandatoryAttack(state, state.activePlayer);
          }
          return endTurn(state);
        }

        return state;
      }

      case 'END_TURN': {
        const player = action.player || state.activePlayer;
        if (hasMandatoryAttackers(state, player)) {
          return executeMandatoryAttack(state, player);
        }
        return endTurn(state);
      }

      case 'START_TURN': {
        return startTurn(state);
      }

      case 'SELECT_TARGETS': {
        if (!state.pendingInteraction || state.pendingInteraction.type !== 'TARGET_SELECTION') {
          return state;
        }
        const interaction = state.pendingInteraction;
        const player = action.player || interaction.player;
        if (player !== interaction.player) {
          throw new Error(`Target selection is pending for ${interaction.player}, not ${player}.`);
        }
        const selectedIds = action.selectedIds || [];
        for (const id of selectedIds) {
          if (!interaction.validTargetIds.includes(id)) {
            throw new Error(`Invalid target ${id} selected.`);
          }
        }
        if (selectedIds.length < interaction.minTargets || selectedIds.length > interaction.maxTargets) {
          throw new Error(
            `Invalid number of targets: expected ${interaction.minTargets}-${interaction.maxTargets}, got ${selectedIds.length}.`
          );
        }

        const stateWithoutPending: GameState = {
          ...state,
          pendingInteraction: null
        };

        let result = stateWithoutPending;
        if (interaction.actionType === 'SPELL_TARGET') {
          const cardDef =
            getRegisteredCardById(interaction.sourceCardId) ??
            findCardDefInState(stateWithoutPending, interaction.sourceCardId);
          if (cardDef) {
            const hasPendingWatchers = Boolean(
              stateWithoutPending.pendingSpellWatcherBuffs &&
                stateWithoutPending.pendingSpellWatcherBuffs.length > 0
            );
            const fallbackWatchers = hasPendingWatchers
              ? []
              : collectSpellCastWatcherBuffs(stateWithoutPending, player);
            result = resolveSpellEffect(stateWithoutPending, player, cardDef, selectedIds);
            if (!hasPendingWatchers && fallbackWatchers.length > 0) {
              result = commitOrDeferSpellWatcherBuffs(result, fallbackWatchers);
            }
          }
        } else if (interaction.actionType === 'EFFECT_TARGET') {
          if (selectedIds.length === 0) {
            result = {
              ...stateWithoutPending,
              actionLog: [...stateWithoutPending.actionLog, `${player} skipped optional target selection.`]
            };
          } else {
            const oppId = getOpponentId(player);
            const oppBZ = stateWithoutPending.players[oppId].battleZone;
            const targetId = selectedIds[0];
            const targetCreature = oppBZ.find((c) => c.instanceId === targetId);
            if (targetCreature && !isUntargetableByOpponent(targetCreature)) {
              const updatedOppBZ = oppBZ.map((c) =>
                c.instanceId === targetId ? { ...c, isTapped: true } : c
              );
              result = {
                ...stateWithoutPending,
                players: {
                  ...stateWithoutPending.players,
                  [oppId]: {
                    ...stateWithoutPending.players[oppId],
                    battleZone: updatedOppBZ
                  }
                },
                actionLog: [
                  ...stateWithoutPending.actionLog,
                  `${player} tapped ${targetCreature.card.name} with creature ability.`
                ]
              };
            }
          }
        }

        return advancePendingState(result);
      }

      case 'RESOLVE_OPTIONAL_CHOICE': {
        if (!state.pendingInteraction || state.pendingInteraction.type !== 'OPTIONAL_CHOICE') {
          return state;
        }
        const interaction = state.pendingInteraction;
        const player = action.player || interaction.player;
        let result = resolveOptionalChoiceAction(
          state,
          interaction,
          player,
          action.accept,
          action.selectedTargetId
        );
        if (interaction.followUpAction?.kind === 'COMPLETE_END_TURN' && !result.pendingInteraction && !result.pendingInteractionQueue?.length) {
          result = finalizeEndTurn(result);
        }
        return advancePendingState(result);
      }

      case 'RESOLVE_ZONE_SELECTION': {
        if (!state.pendingInteraction || state.pendingInteraction.type !== 'ZONE_SELECTION') {
          return state;
        }
        const interaction = state.pendingInteraction;
        const player = action.player || interaction.player;
        const result = resolveZoneSelectionAction(
          state,
          interaction,
          player,
          action.selectedIds || [],
          action.selectedRace
        );
        return advancePendingState(result);
      }

      case 'RESOLVE_SILENT_SKILL_CHOICE': {
        if (!state.pendingInteraction || state.pendingInteraction.type !== 'SILENT_SKILL_CHOICE') {
          return state;
        }
        const interaction = state.pendingInteraction;
        const player = action.player || interaction.player;
        const kept = [...(interaction.keptTappedIds || [])];
        let result: GameState = {
          ...state,
          pendingInteraction: null,
          pendingKeptSilentIds: kept
        };

        if (action.activate) {
          kept.push(interaction.creatureInstanceId);
          result = { ...result, pendingKeptSilentIds: kept };
          result = resolveSilentSkill(result, interaction.creatureInstanceId, action.targets);
        }

        const remaining = [...(interaction.remainingCreatureIds || [])];
        while (remaining.length > 0) {
          const nextId = remaining.shift()!;
          const nextCreature = result.players[player].battleZone.find((c) => c.instanceId === nextId);
          if (nextCreature && nextCreature.isTapped) {
            result = enqueueInteraction(result, {
              type: 'SILENT_SKILL_CHOICE',
              player,
              creatureInstanceId: nextCreature.instanceId,
              card: nextCreature.card,
              remainingCreatureIds: remaining,
              keptTappedIds: kept
            });
            break;
          }
        }

        return advancePendingState(result);
      }

      case 'RESOLVE_DECK_SEARCH': {
        if (!state.pendingInteraction || state.pendingInteraction.type !== 'DECK_SEARCH') {
          return state;
        }
        const interaction = state.pendingInteraction;
        const player = action.player || interaction.player;
        const pState = state.players[player];
        const stateWithoutPending: GameState = {
          ...state,
          pendingInteraction: null
        };

        if (!action.selectedCardInstanceId) {
          const shuffledState = shuffleDeckForPlayer(
            stateWithoutPending,
            player,
            `${player} searched deck (${interaction.sourceCardName}) but chose not to take a card.`
          );
          return advancePendingState(shuffledState);
        }

        const cardIndex = pState.deck.findIndex((c) => c.instanceId === action.selectedCardInstanceId);
        if (cardIndex === -1) {
          return advancePendingState(shuffleDeckForPlayer(stateWithoutPending, player));
        }

        const chosenCard = pState.deck[cardIndex];
        const nextDeck = pState.deck.filter((_, idx) => idx !== cardIndex);
        const shuffledDeck = shuffleDeckForPlayer(
          {
            ...stateWithoutPending,
            players: {
              ...stateWithoutPending.players,
              [player]: {
                ...pState,
                deck: nextDeck
              }
            }
          },
          player
        ).players[player].deck;

        const dest = interaction.destination;
        if (dest === 'manaZone') {
          const manaCard = toManaCard(chosenCard);
          return advancePendingState({
            ...stateWithoutPending,
            players: {
              ...stateWithoutPending.players,
              [player]: {
                ...pState,
                deck: shuffledDeck,
                manaZone: [...pState.manaZone, manaCard]
              }
            },
            actionLog: [
              ...stateWithoutPending.actionLog,
              `${player} searched deck (${interaction.sourceCardName}) and put ${chosenCard.card.name} into mana zone${
                manaCard.isTapped ? ' (tapped)' : ''
              }.`
            ]
          });
        }

        if (dest === 'battleZone') {
          const isKachua = interaction.sourceCardName.toLowerCase().includes('kachua');
          const afterPut = putCardFromZoneIntoBZWithBait(
            stateWithoutPending,
            player,
            chosenCard,
            'deck',
            interaction.sourceCardName,
            interaction.sourceCardName,
            undefined,
            {
              shuffleDeckAfter: true,
              ...(isKachua
                ? {
                    extraCreatureFields: {
                      tempSpeedAttacker: true,
                      tempDestroyAtEndTurn: true
                    }
                  }
                : {})
            }
          );
          if (afterPut.pendingInteraction) {
            return advancePendingState(afterPut);
          }
          // If Evo lacked bait and stayed in deck, still persist remaining shuffled deck cleanly
          const stillInDeck = afterPut.players[player].battleZone.every(
            (c) => c.instanceId !== chosenCard.instanceId
          );
          if (stillInDeck) {
            return advancePendingState(shuffleDeckForPlayer(afterPut, player));
          }
          return advancePendingState(afterPut);
        }

        return advancePendingState({
          ...stateWithoutPending,
          players: {
            ...stateWithoutPending.players,
            [player]: {
              ...pState,
              deck: shuffledDeck,
              hand: [...pState.hand, chosenCard]
            }
          },
          actionLog: [
            ...stateWithoutPending.actionLog,
            `${player} searched deck (${interaction.sourceCardName}) and put ${chosenCard.card.name} into hand.`
          ]
        });
      }

      case 'TOGGLE_MANA_TAP': {
        const player = action.player || state.activePlayer;
        return toggleManaTap(state, player, action.cardInstanceId, action.forceTapped);
      }

      case 'ACTIVATE_SILENT_SKILL': {
        return advancePendingState(resolveSilentSkill(state, action.creatureInstanceId, action.targets));
      }

      case 'ACTIVATE_TAP_ABILITY': {
        return advancePendingState(
          resolveTapAbility(
            state,
            action.creatureInstanceId,
            action.targets,
            action.selectedRace,
            action.abilitySource
          )
        );
      }

      default: {
        const unknownType = (action as { type: string }).type;
        return {
          ...state,
          actionLog: [...state.actionLog, `Unhandled action type: ${unknownType}`]
        };
      }
    }
}

export { step as gameReducer };
