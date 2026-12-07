import type { GameState, PlayerId, SpellWatcherBuff } from './types.ts';
import { getCardCapabilities, getOpponentId } from './cardUtils.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';

let discardByIndicesHook:
  | ((state: GameState, player: PlayerId, indices: number[], reason: string) => GameState)
  | null = null;
let manaToGyHook:
  | ((
      state: GameState,
      targetPlayer: PlayerId,
      manaInstanceIds: string[],
      options?: { causedByPlayer?: PlayerId; sourceCardId?: string; sourceCardName?: string }
    ) => GameState)
  | null = null;

/**
 * Registers `discardHandCardsByIndices` from `zoneOps.ts` so `applySpellWatcherBuffs`
 * can resolve Ice Vapor discards without circular module imports.
 */
export function registerSpellWatcherDiscardHook(
  fn: (state: GameState, player: PlayerId, indices: number[], reason: string) => GameState
): void {
  discardByIndicesHook = fn;
}

/**
 * Registers `moveManaCardsToGraveyard` from `zoneOps.ts` so `applySpellWatcherBuffs`
 * can resolve Ice Vapor mana destruction (including Snork La watchers) without circular imports.
 */
export function registerSpellWatcherManaToGyHook(
  fn: (
    state: GameState,
    targetPlayer: PlayerId,
    manaInstanceIds: string[],
    options?: { causedByPlayer?: PlayerId; sourceCardId?: string; sourceCardName?: string }
  ) => GameState
): void {
  manaToGyHook = fn;
}

function isSpellCastPowerBuffWatcher(nameLower: string, rulesText: string): number {
  if (
    nameLower.includes('sol galla') ||
    /whenever a player casts a spell,\s*this creature gets \+3000 power until the end of the turn/i.test(rulesText)
  ) {
    return 3000;
  }
  return 0;
}

function isIceVaporWatcher(nameLower: string, rulesText: string): boolean {
  return (
    nameLower.includes('ice vapor') ||
    /whenever your opponent casts a spell,\s*he chooses and discards a card from his hand/i.test(
      rulesText
    )
  );
}

function isTempBlockerSpellWatcher(nameLower: string, rulesText: string): boolean {
  return (
    nameLower.includes('aqua rider') ||
    nameLower.includes('king triumphant') ||
    nameLower.includes('overload cluster') ||
    /whenever your opponent casts a spell,\s*this creature gets "blocker" until the end of the turn/i.test(
      rulesText
    )
  );
}

/**
 * Snapshots surviving battle-zone creatures with spell-cast watchers right before a spell effect runs,
 * so reminder text like Sol Galla's "(Do what the spell says before this creature gets the extra power.)"
 * prevents creatures destroyed or bounced by the spell from receiving the buff, and captures
 * Ice Vapor, Shadow of Anguish and temporary Blocker (Aqua Rider / King Triumphant / Overload Cluster) opponent-spell-cast triggers.
 */
export function collectSpellCastWatcherBuffs(
  state: GameState,
  spellCaster?: PlayerId
): SpellWatcherBuff[] {
  const buffs: SpellWatcherBuff[] = [];
  for (const pid of ['player', 'opponent'] as const) {
    for (const c of state.players[pid].battleZone) {
      const caps = getCardCapabilities(c.card);
      const rules = c.card.rulesText || '';
      const bonus = isSpellCastPowerBuffWatcher(caps.nameLower, rules);
      if (bonus > 0) {
        buffs.push({ instanceId: c.instanceId, bonus, kind: 'POWER_BUFF' });
      }
      if (spellCaster && pid !== spellCaster && isTempBlockerSpellWatcher(caps.nameLower, rules)) {
        buffs.push({ instanceId: c.instanceId, bonus: 0, kind: 'GRANT_TEMP_BLOCKER' });
      }
      if (spellCaster && pid !== spellCaster && isIceVaporWatcher(caps.nameLower, rules)) {
        buffs.push({
          instanceId: c.instanceId,
          bonus: 0,
          kind: 'ICE_VAPOR',
          spellCaster,
          sourceCardId: c.card.id,
          sourceCardName: c.card.name
        });
      }
    }
  }
  return buffs;
}

/**
 * Applies deferred spell-cast watcher buffs and Ice Vapor penalties after the spell finishes resolving.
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
  const blockerIds = new Set<string>();
  const iceVaporTriggers: SpellWatcherBuff[] = [];
  for (const b of buffs) {
    if (b.kind === 'ICE_VAPOR') {
      iceVaporTriggers.push(b);
    } else if (b.kind === 'GRANT_TEMP_BLOCKER') {
      blockerIds.add(b.instanceId);
    } else if (b.bonus) {
      deltaById.set(b.instanceId, (deltaById.get(b.instanceId) || 0) + b.bonus);
    }
  }

  let nextState = state;
  const logs: string[] = [];

  if (deltaById.size > 0 || blockerIds.size > 0) {
    for (const pid of ['player', 'opponent'] as const) {
      let changed = false;
      const updatedBZ = nextState.players[pid].battleZone.map((c) => {
        const bonus = deltaById.get(c.instanceId);
        const gainsBlocker = blockerIds.has(c.instanceId);
        if (!bonus && !gainsBlocker) return c;
        changed = true;
        if (bonus) {
          logs.push(`${c.card.name} gained +${bonus} power until the end of the turn.`);
        }
        if (gainsBlocker) {
          logs.push(`${c.card.name} gained Blocker until the end of the turn.`);
        }
        return {
          ...c,
          ...(bonus ? { powerModifier: (c.powerModifier || 0) + bonus } : {}),
          ...(gainsBlocker ? { tempBlocker: true } : {})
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
  }

  nextState = {
    ...nextState,
    pendingSpellWatcherBuffs: undefined,
    actionLog: logs.length > 0 ? [...nextState.actionLog, ...logs] : nextState.actionLog
  };

  for (const iv of iceVaporTriggers) {
    const caster = iv.spellCaster || getOpponentId(state.activePlayer);
    const casterState = nextState.players[caster];
    const sourceId = iv.sourceCardId || iv.instanceId;
    const sourceName = iv.sourceCardName || 'Ice Vapor, Shadow of Anguish';

    if (caster === 'player' && nextState.interactiveHuman) {
      if (casterState.hand.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: sourceId,
          sourceCardName: sourceName,
          actionKind: 'OPPONENT_DISCARD_HAND',
          prompt: `${sourceName}: Choose 1 card from your hand to discard.`,
          options: buildZoneOptions(nextState, 'player', ['hand']),
          minSelections: 1,
          maxSelections: 1
        });
      }
      if (casterState.manaZone.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: sourceId,
          sourceCardName: sourceName,
          actionKind: 'OPPONENT_MANA_TO_GY',
          prompt: `${sourceName}: Choose 1 card in your mana zone to put into your graveyard.`,
          options: buildZoneOptions(nextState, 'player', ['manaZone']),
          minSelections: 1,
          maxSelections: 1,
          contextData: { causedByPlayer: getOpponentId(caster) }
        });
      }
      continue;
    }

    if (casterState.hand.length > 0) {
      if (discardByIndicesHook) {
        nextState = discardByIndicesHook(nextState, caster, [0], `discarded (${sourceName})`);
      } else {
        const lost = casterState.hand[0];
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [caster]: {
              ...casterState,
              hand: casterState.hand.slice(1),
              graveyard: [...casterState.graveyard, lost]
            }
          },
          actionLog: [...nextState.actionLog, `${caster} discarded ${lost.card.name} (${sourceName}).`]
        };
      }
    }

    const postDiscardState = nextState.players[caster];
    if (postDiscardState.manaZone.length > 0) {
      const lostMana = postDiscardState.manaZone[0];
      if (manaToGyHook) {
        nextState = manaToGyHook(nextState, caster, [lostMana.instanceId], {
          causedByPlayer: getOpponentId(caster),
          sourceCardId: sourceId,
          sourceCardName: sourceName
        });
      } else {
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [caster]: {
              ...postDiscardState,
              manaZone: postDiscardState.manaZone.slice(1),
              graveyard: [
                ...postDiscardState.graveyard,
                { instanceId: lostMana.instanceId, card: lostMana.card, owner: caster }
              ]
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${caster} put ${lostMana.card.name} from mana zone into graveyard (${sourceName}).`
          ]
        };
      }
    }
  }

  return nextState;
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
