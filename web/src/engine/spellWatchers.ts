import type { GameState, PlayerId, SpellWatcherBuff } from './types.ts';
import { getCardCapabilities } from './cardUtils.ts';

function isSpellCastPowerBuffWatcher(nameLower: string, rulesText: string): number {
  if (
    nameLower.includes('sol galla') ||
    /whenever a player casts a spell,\s*this creature gets \+3000 power until the end of the turn/i.test(rulesText)
  ) {
    return 3000;
  }
  return 0;
}

/**
 * Snapshots surviving battle-zone creatures with spell-cast watchers right before a spell effect runs,
 * so reminder text like Sol Galla's "(Do what the spell says before this creature gets the extra power.)"
 * prevents creatures destroyed or bounced by the spell from receiving the buff.
 */
export function collectSpellCastWatcherBuffs(state: GameState): SpellWatcherBuff[] {
  const buffs: SpellWatcherBuff[] = [];
  for (const pid of ['player', 'opponent'] as const) {
    for (const c of state.players[pid].battleZone) {
      const caps = getCardCapabilities(c.card);
      const bonus = isSpellCastPowerBuffWatcher(caps.nameLower, c.card.rulesText || '');
      if (bonus > 0) {
        buffs.push({ instanceId: c.instanceId, bonus });
      }
    }
  }
  return buffs;
}

/**
 * Applies deferred spell-cast watcher buffs to any listed creatures that remain in the battle zone.
 */
export function applySpellWatcherBuffs(
  state: GameState,
  buffs?: SpellWatcherBuff[]
): GameState {
  if (!buffs || buffs.length === 0 || Boolean(state.winner)) {
    return state.pendingSpellWatcherBuffs
      ? { ...state, pendingSpellWatcherBuffs: undefined }
      : state;
  }

  const deltaById = new Map<string, number>();
  for (const b of buffs) {
    deltaById.set(b.instanceId, (deltaById.get(b.instanceId) || 0) + b.bonus);
  }

  let nextState = state;
  const logs: string[] = [];

  for (const pid of ['player', 'opponent'] as const) {
    let changed = false;
    const updatedBZ = nextState.players[pid].battleZone.map((c) => {
      const bonus = deltaById.get(c.instanceId);
      if (!bonus) return c;
      changed = true;
      logs.push(`${c.card.name} gained +${bonus} power until the end of the turn.`);
      return {
        ...c,
        powerModifier: (c.powerModifier || 0) + bonus
      };
    });

    if (changed) {
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [pid]: {
            ...nextState.players[pid],
            battleZone: updatedBZ
          }
        }
      };
    }
  }

  return {
    ...nextState,
    pendingSpellWatcherBuffs: undefined,
    actionLog: logs.length > 0 ? [...nextState.actionLog, ...logs] : nextState.actionLog
  };
}

/**
 * Applies spell-cast watcher buffs immediately if the spell left no pending interactions,
 * or defers them until the spell's interactive selections finish resolving.
 */
export function commitOrDeferSpellWatcherBuffs(
  state: GameState,
  buffs: SpellWatcherBuff[]
): GameState {
  if (buffs.length === 0) return state;
  if (state.pendingInteraction || (state.pendingInteractionQueue && state.pendingInteractionQueue.length > 0)) {
    return {
      ...state,
      pendingSpellWatcherBuffs: [...(state.pendingSpellWatcherBuffs || []), ...buffs]
    };
  }
  return applySpellWatcherBuffs(state, buffs);
}

/**
 * Increments `spellsCastThisTurn` for `player` when casting a spell outside normal `castSpell`
 * (e.g., Shield Trigger or Cosmic Darts free cast).
 */
export function incrementSpellsCastCount(state: GameState, player: PlayerId): GameState {
  const p = state.players[player];
  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...p,
        spellsCastThisTurn: (p.spellsCastThisTurn || 0) + 1
      }
    }
  };
}
