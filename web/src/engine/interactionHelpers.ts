import type {
  GameAction,
  GameState,
  PendingInteraction,
  PlayerId,
  SeatControlMap,
  ZoneCardOption,
  ZoneKind
} from './types.ts';
import { getOpponentId } from './cardUtils.ts';
import { getCreatureEffectivePower } from './continuous.ts';

const SYNTHETIC_PICKER_ACTION_KINDS = new Set([
  'TAP_CHOOSE_RACE',
  'SPELL_CHOOSE_RACE',
  'CIP_CHOOSE_RACE',
  'CHOOSE_NUMBER'
]);

const INTERRUPT_ACTION_TYPES = new Set<GameAction['type']>([
  'DECLARE_BLOCK',
  'RESOLVE_SHIELD_TRIGGER',
  'RESOLVE_TRIGGER',
  'SELECT_TARGETS',
  'RESOLVE_OPTIONAL_CHOICE',
  'RESOLVE_ZONE_SELECTION',
  'RESOLVE_SILENT_SKILL_CHOICE',
  'RESOLVE_DECK_SEARCH'
]);

/**
 * Resolves the effective human/AI control map for a state, defaulting legacy
 * `interactiveHuman` states to `'human'` for `'player'` and `'ai'` for `'opponent'`.
 */
export function resolveSeatControl(
  state: Pick<GameState, 'seatControl' | 'interactiveHuman'>
): SeatControlMap {
  if (state.seatControl) {
    return state.seatControl;
  }
  return {
    player: state.interactiveHuman ? 'human' : 'ai',
    opponent: 'ai'
  };
}

/**
 * Returns true if `seat` is controlled by a human player rather than AI/headless automation.
 */
export function isSeatHuman(
  state: Pick<GameState, 'seatControl' | 'interactiveHuman'>,
  seat: PlayerId,
  options?: { defaultTrueWhenUnset?: boolean }
): boolean {
  if (state.seatControl) {
    return state.seatControl[seat] === 'human';
  }
  if (seat !== 'player') {
    return false;
  }
  if (options?.defaultTrueWhenUnset) {
    return state.interactiveHuman !== false;
  }
  return Boolean(state.interactiveHuman);
}

/**
 * Resolves which player seat owns and must respond to a PendingInteraction.
 */
export function resolvePendingInteractionPlayer(interaction: PendingInteraction): PlayerId {
  if ('defendingPlayer' in interaction) {
    return interaction.defendingPlayer;
  }
  return interaction.player;
}

/**
 * Authoritative action ownership & phase/interrupt guard used by MatchTransport and server dispatch.
 */
export function canSeatDispatchAction(
  state: GameState,
  seat: PlayerId,
  action: GameAction
): { valid: boolean; reason?: string } {
  if (Boolean(state.winner)) {
    return { valid: false, reason: `Game has already ended. Winner: ${state.winner}` };
  }

  if (action.player !== undefined && action.player !== seat) {
    return {
      valid: false,
      reason: `Action player (${action.player}) does not match authenticated seat (${seat}).`
    };
  }

  if (action.type === 'CONCEDE') {
    return action.player === seat
      ? { valid: true }
      : { valid: false, reason: `Concede must specify conceding seat ${seat}.` };
  }

  if (INTERRUPT_ACTION_TYPES.has(action.type)) {
    const interaction = state.pendingInteraction;
    if (!interaction || interaction.type === 'WAITING_FOR_OPPONENT') {
      return { valid: false, reason: `No actionable pending interaction for ${action.type}.` };
    }
    const owner = resolvePendingInteractionPlayer(interaction);
    if (owner !== seat) {
      return {
        valid: false,
        reason: `Pending interaction belongs to ${owner}, not ${seat}.`
      };
    }

    switch (action.type) {
      case 'DECLARE_BLOCK': {
        if (
          interaction.type !== 'BLOCK_DECLARATION' &&
          interaction.type !== 'BLOCKER_CHOICE'
        ) {
          return { valid: false, reason: 'No block declaration interaction is pending.' };
        }
        if (state.combatState?.stage !== 'BLOCK') {
          return { valid: false, reason: 'Combat is not in BLOCK stage.' };
        }
        const blockerId =
          action.blockerInstanceId !== undefined
            ? action.blockerInstanceId
            : action.blockerId ?? null;
        if (blockerId === null) {
          if (interaction.isMandatory && interaction.validBlockerIds.length > 0) {
            return { valid: false, reason: 'You must block with a forced blocker.' };
          }
          return { valid: true };
        }
        if (!interaction.validBlockerIds.includes(blockerId)) {
          return { valid: false, reason: `Invalid blocker ${blockerId}.` };
        }
        return { valid: true };
      }

      case 'RESOLVE_SHIELD_TRIGGER':
      case 'RESOLVE_TRIGGER': {
        if (
          interaction.type !== 'SHIELD_TRIGGER_RESOLUTION' &&
          interaction.type !== 'SHIELD_TRIGGER_CHOICE'
        ) {
          return { valid: false, reason: 'No shield trigger interaction is pending.' };
        }
        const hasTrigger = interaction.triggers?.length
          ? interaction.triggers.some(
              (t) => t.shieldId === action.shieldId || t.card.id === action.shieldId
            )
          : (interaction.shieldCards || []).some(
              (c) => c.instanceId === action.shieldId || c.card.id === action.shieldId
            );
        if (!hasTrigger) {
          return { valid: false, reason: `Trigger ${action.shieldId} not found in pending queue.` };
        }
        return { valid: true };
      }

      case 'SELECT_TARGETS': {
        if (interaction.type !== 'TARGET_SELECTION') {
          return { valid: false, reason: 'No target selection interaction is pending.' };
        }
        const selected = action.selectedIds || [];
        if (new Set(selected).size !== selected.length) {
          return { valid: false, reason: 'Duplicate target selections are not allowed.' };
        }
        for (const id of selected) {
          if (!interaction.validTargetIds.includes(id)) {
            return { valid: false, reason: `Invalid target ${id}.` };
          }
        }
        if (selected.length < interaction.minTargets || selected.length > interaction.maxTargets) {
          return {
            valid: false,
            reason: `Expected ${interaction.minTargets}-${interaction.maxTargets} targets, got ${selected.length}.`
          };
        }
        return { valid: true };
      }

      case 'RESOLVE_OPTIONAL_CHOICE': {
        if (interaction.type !== 'OPTIONAL_CHOICE') {
          return { valid: false, reason: 'No optional choice interaction is pending.' };
        }
        if (
          action.selectedTargetId &&
          interaction.validTargetIds &&
          !interaction.validTargetIds.includes(action.selectedTargetId)
        ) {
          return { valid: false, reason: `Invalid optional target ${action.selectedTargetId}.` };
        }
        return { valid: true };
      }

      case 'RESOLVE_ZONE_SELECTION': {
        if (interaction.type !== 'ZONE_SELECTION') {
          return { valid: false, reason: 'No zone selection interaction is pending.' };
        }
        if (SYNTHETIC_PICKER_ACTION_KINDS.has(interaction.actionKind)) {
          const choices = interaction.raceOptions || [];
          if (choices.length > 0 && (!action.selectedRace || !choices.includes(action.selectedRace))) {
            return { valid: false, reason: `Invalid option "${action.selectedRace ?? ''}" for ${interaction.actionKind}.` };
          }
          return { valid: true };
        }
        const selected = action.selectedIds || [];
        if (new Set(selected).size !== selected.length) {
          return { valid: false, reason: 'Duplicate zone selections are not allowed.' };
        }
        const optionById = new Map(interaction.options.map((o) => [o.instanceId, o]));
        for (const sid of selected) {
          if (!optionById.has(sid)) {
            return { valid: false, reason: `Invalid zone card selection: ${sid}` };
          }
        }
        if (selected.length < interaction.minSelections || selected.length > interaction.maxSelections) {
          return {
            valid: false,
            reason: `Expected ${interaction.minSelections}-${interaction.maxSelections} selections, got ${selected.length}.`
          };
        }
        if (interaction.actionKind === 'WARPED_LUNATRON_TAP_MANA' && selected.length % 2 !== 0) {
          return { valid: false, reason: 'Warped Lunatron requires an even number of mana cards.' };
        }
        const maxTotalPower =
          typeof interaction.contextData?.maxTotalPower === 'number'
            ? interaction.contextData.maxTotalPower
            : undefined;
        if (maxTotalPower !== undefined) {
          const sumPower = selected.reduce((sum, sid) => {
            const opt = optionById.get(sid);
            return sum + (opt ? opt.effectivePower ?? opt.card.power ?? 0 : 0);
          }, 0);
          if (sumPower > maxTotalPower) {
            return {
              valid: false,
              reason: `Selected total power (${sumPower}) exceeds ${maxTotalPower}.`
            };
          }
        }
        return { valid: true };
      }

      case 'RESOLVE_SILENT_SKILL_CHOICE': {
        if (interaction.type !== 'SILENT_SKILL_CHOICE') {
          return { valid: false, reason: 'No Silent Skill interaction is pending.' };
        }
        return { valid: true };
      }

      case 'RESOLVE_DECK_SEARCH': {
        if (interaction.type !== 'DECK_SEARCH') {
          return { valid: false, reason: 'No deck search interaction is pending.' };
        }
        if (
          action.selectedCardInstanceId !== null &&
          !interaction.validCardInstanceIds.includes(action.selectedCardInstanceId)
        ) {
          return {
            valid: false,
            reason: `Card ${action.selectedCardInstanceId} is not a valid search target.`
          };
        }
        return { valid: true };
      }
    }
  }

  if (state.pendingInteraction !== null) {
    return {
      valid: false,
      reason: `Resolve pending interaction before dispatching ${action.type}.`
    };
  }

  if (state.activePlayer !== seat) {
    return {
      valid: false,
      reason: `It is ${state.activePlayer}'s turn, not ${seat}'s.`
    };
  }

  const pState = state.players[seat];

  switch (action.type) {
    case 'CHARGE_MANA': {
      if (state.phase !== 'MANA_CHARGE') {
        return { valid: false, reason: `Cannot charge mana during ${state.phase} phase.` };
      }
      if (pState.manaChargedThisTurn) {
        return { valid: false, reason: `Player ${seat} has already charged mana this turn.` };
      }
      if (!pState.hand.some((c) => c.instanceId === action.cardInstanceId)) {
        return { valid: false, reason: `Card ${action.cardInstanceId} not found in ${seat}'s hand.` };
      }
      return { valid: true };
    }

    case 'UNDO_CHARGE_MANA': {
      if (state.phase !== 'MANA_CHARGE') {
        return { valid: false, reason: `Cannot undo mana charge during ${state.phase} phase.` };
      }
      if (!pState.manaChargedThisTurn || pState.manaZone.length === 0) {
        return { valid: false, reason: 'No mana card was charged this turn to undo.' };
      }
      return { valid: true };
    }

    case 'TOGGLE_MANA_TAP': {
      if (state.phase !== 'MANA_CHARGE' && state.phase !== 'MAIN') {
        return { valid: false, reason: `Cannot toggle mana tap during ${state.phase} phase.` };
      }
      const mana = pState.manaZone.find((m) => m.instanceId === action.cardInstanceId);
      if (!mana) {
        return { valid: false, reason: `Mana card ${action.cardInstanceId} not found in ${seat}'s mana zone.` };
      }
      const nextTapped = action.forceTapped !== undefined ? action.forceTapped : !mana.isTapped;
      if (mana.isSpent && !nextTapped) {
        return { valid: false, reason: `${mana.card.name} has already been spent this turn.` };
      }
      return { valid: true };
    }

    case 'SUMMON_CREATURE': {
      if (state.phase !== 'MANA_CHARGE' && state.phase !== 'MAIN') {
        return { valid: false, reason: `Cannot summon creature during ${state.phase} phase.` };
      }
      const card = pState.hand.find((c) => c.instanceId === action.cardInstanceId);
      if (!card) {
        return { valid: false, reason: `Card ${action.cardInstanceId} not found in ${seat}'s hand.` };
      }
      if (!card.card.type.includes('Creature') && !card.card.isEvolution) {
        return { valid: false, reason: `${card.card.name} is not a creature.` };
      }
      return { valid: true };
    }

    case 'CAST_SPELL': {
      if (state.phase !== 'MANA_CHARGE' && state.phase !== 'MAIN') {
        return { valid: false, reason: `Cannot cast spell during ${state.phase} phase.` };
      }
      const card = pState.hand.find((c) => c.instanceId === action.cardInstanceId);
      if (!card) {
        return { valid: false, reason: `Card ${action.cardInstanceId} not found in ${seat}'s hand.` };
      }
      if (card.card.type !== 'Spell') {
        return { valid: false, reason: `${card.card.name} is not a spell.` };
      }
      return { valid: true };
    }

    case 'DECLARE_ATTACK': {
      if (state.combatState !== null && state.combatState !== undefined) {
        return { valid: false, reason: 'Combat is already in progress.' };
      }
      if (state.phase !== 'MAIN' && state.phase !== 'ATTACK') {
        return { valid: false, reason: `Cannot declare attack during ${state.phase} phase.` };
      }
      const attackerId = action.attackerInstanceId || action.attackerId;
      if (!attackerId || !pState.battleZone.some((c) => c.instanceId === attackerId)) {
        return { valid: false, reason: `Attacker creature not found in ${seat}'s battle zone.` };
      }
      return { valid: true };
    }

    case 'ACTIVATE_TAP_ABILITY': {
      if (state.phase !== 'MAIN' && state.phase !== 'ATTACK') {
        return { valid: false, reason: `Cannot activate tap ability during ${state.phase} phase.` };
      }
      if (!pState.battleZone.some((c) => c.instanceId === action.creatureInstanceId)) {
        return { valid: false, reason: `Creature ${action.creatureInstanceId} not found in ${seat}'s battle zone.` };
      }
      return { valid: true };
    }

    case 'ACTIVATE_SILENT_SKILL': {
      if (!pState.battleZone.some((c) => c.instanceId === action.creatureInstanceId)) {
        return { valid: false, reason: `Creature ${action.creatureInstanceId} not found in ${seat}'s battle zone.` };
      }
      return { valid: true };
    }

    case 'PASS_PHASE':
    case 'NEXT_PHASE':
    case 'END_TURN':
    case 'START_TURN': {
      return { valid: true };
    }

    default:
      return { valid: false, reason: `Unhandled action type: ${(action as { type: string }).type}` };
  }
}

/**
 * Sets `pendingInteraction` if free, or appends to `pendingInteractionQueue` so nested prompts never overwrite one another.
 */
export function enqueueInteraction(
  state: GameState,
  interaction: PendingInteraction
): GameState {
  if (!state.pendingInteraction) {
    return {
      ...state,
      pendingInteraction: interaction
    };
  }
  return {
    ...state,
    pendingInteractionQueue: [...(state.pendingInteractionQueue || []), interaction]
  };
}

/**
 * Builds ZoneCardOption items for any player's requested zone(s).
 */
export function buildZoneOptions(
  state: GameState,
  owner: PlayerId,
  zones: ZoneKind[],
  filterFn?: (option: ZoneCardOption) => boolean,
  options?: { hideCards?: boolean }
): ZoneCardOption[] {
  const p = state.players[owner];
  const collected: ZoneCardOption[] = [];

  for (const zone of zones) {
    if (zone === 'battleZone') {
      const opp = getOpponentId(owner);
      const isOpponentsTurn = state.activePlayer !== owner;
      for (const c of p.battleZone) {
        const effPower = getCreatureEffectivePower(
          c,
          false,
          p,
          state.players[opp],
          isOpponentsTurn,
          state
        );
        collected.push({
          instanceId: c.instanceId,
          zone: 'battleZone',
          owner,
          card: c.card,
          isTapped: c.isTapped,
          effectivePower: effPower,
          label: `${c.card.name} (${effPower})`
        });
      }
    } else if (zone === 'hand') {
      for (const h of p.hand) {
        collected.push({
          instanceId: h.instanceId,
          zone: 'hand',
          owner,
          card: h.card,
          isHidden: options?.hideCards,
          label: options?.hideCards ? 'Hidden Hand Card' : h.card.name
        });
      }
    } else if (zone === 'manaZone') {
      for (const m of p.manaZone) {
        collected.push({
          instanceId: m.instanceId,
          zone: 'manaZone',
          owner,
          card: m.card,
          isTapped: m.isTapped,
          label: m.card.name
        });
      }
    } else if (zone === 'shields') {
      p.shields.forEach((s, idx) => {
        if (!s.isBroken) {
          collected.push({
            instanceId: s.id,
            zone: 'shields',
            owner,
            card: s.card,
            isHidden: options?.hideCards ?? true,
            label: `Shield #${idx + 1}`
          });
        }
      });
    } else if (zone === 'graveyard') {
      for (const g of p.graveyard) {
        collected.push({
          instanceId: g.instanceId,
          zone: 'graveyard',
          owner,
          card: g.card,
          label: g.card.name
        });
      }
    } else if (zone === 'deck') {
      for (const d of p.deck) {
        collected.push({
          instanceId: d.instanceId,
          zone: 'deck',
          owner,
          card: d.card,
          label: d.card.name
        });
      }
    }
  }

  return filterFn ? collected.filter(filterFn) : collected;
}
