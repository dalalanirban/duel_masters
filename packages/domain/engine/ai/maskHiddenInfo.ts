import type { CardDefinition } from '../../types/card.ts';
import type {
  CardInstance,
  GameState,
  PendingInteraction,
  PlayerId,
  PlayerState,
  ShieldInstance,
  ZoneCardOption
} from '../types.ts';
import { getOpponentId } from '../cardUtils.ts';

function makeMaskedCardDef(
  id: string,
  name: string,
  power: number,
  manaCost: number,
  breakerCount: number = 1
): CardDefinition {
  return {
    id,
    name,
    set: 'SYNTH',
    collectorNumber: '000',
    civilizations: [],
    type: 'Creature',
    manaCost,
    manaNumber: 1,
    power,
    races: [],
    isShieldTrigger: false,
    isBlocker: false,
    isSlayer: false,
    isSpeedAttacker: false,
    powerAttackerBonus: 0,
    breakerCount,
    rulesText: '',
    flavorText: '',
    rarity: 'Common',
    illustrator: 'Masked',
    imageAssetPath: '',
    isEvolution: false,
    isSurvivor: false,
    isCharger: false,
    isMultiCiv: false
  };
}

export const MASKED_SHIELD_CARD = makeMaskedCardDef('__ai_masked_shield__', 'Hidden Shield', 2000, 4);
// Modeled as a threatening 7000 Double Breaker so free hand-drop downsides (e.g. Gamiratar) are priced accurately
export const MASKED_OPP_HAND_CARD = makeMaskedCardDef('__ai_masked_opp_hand__', 'Hidden Hand Card', 7000, 6, 2);
export const MASKED_OPP_DECK_CARD = makeMaskedCardDef('__ai_masked_opp_deck__', 'Hidden Opponent Deck Card', 3000, 4);
export const MASKED_OWN_DECK_CARD = makeMaskedCardDef('__ai_masked_own_deck__', 'Unknown Deck Card', 3000, 4);

/**
 * Returns true if `card` is a neutral dummy placeholder inserted by `maskHiddenInfo`.
 */
export function isMaskedDummyCard(card?: CardDefinition | null): boolean {
  return Boolean(card?.id?.startsWith('__ai_masked_'));
}

function maskShields(shields: ShieldInstance[]): ShieldInstance[] {
  return shields.map((s) => {
    if (s.isBroken || s.isFaceUp) return s;
    return {
      ...s,
      card: MASKED_SHIELD_CARD
    };
  });
}

function maskCardArray(cards: CardInstance[], dummyCard: CardDefinition): CardInstance[] {
  return cards.map((c) => ({
    instanceId: c.instanceId,
    card: dummyCard,
    owner: c.owner
  }));
}

function sortDeckCanonicallyForTutor(deck: CardInstance[]): CardInstance[] {
  return [...deck].sort((a, b) => {
    if (a.card.manaCost !== b.card.manaCost) return a.card.manaCost - b.card.manaCost;
    const idCmp = a.card.id.localeCompare(b.card.id);
    if (idCmp !== 0) return idCmp;
    return a.instanceId.localeCompare(b.instanceId);
  });
}

function maskPendingInteraction(
  interaction: PendingInteraction | null,
  state: GameState
): PendingInteraction | null {
  if (!interaction) return null;

  if (interaction.type === 'ZONE_SELECTION') {
    const faceUpShieldIds = new Set<string>();
    for (const pid of ['player', 'opponent'] as const) {
      for (const s of state.players[pid].shields) {
        if (s.isFaceUp && !s.isBroken) {
          faceUpShieldIds.add(s.id);
        }
      }
    }

    const maskedOptions: ZoneCardOption[] = interaction.options.map((opt) => {
      const isHiddenShield =
        opt.zone === 'shields' && !faceUpShieldIds.has(opt.instanceId);
      if (opt.isHidden || isHiddenShield) {
        return {
          ...opt,
          isHidden: true,
          card: MASKED_SHIELD_CARD
        };
      }
      return opt;
    });

    return {
      ...interaction,
      options: maskedOptions
    };
  }

  return interaction;
}

export interface MaskHiddenInfoOptions {
  /**
   * Preserve unordered remaining cards in AI's own deck (canonically sorted so `deck[0]` topdeck
   * order is still hidden) strictly when evaluating legal deck-search tutor effects.
   */
  preserveOwnDeckForTutor?: boolean;
}

/**
 * Shallow-structural state sanitizer for simulation & AI decision-making:
 * - Masks opponent hand, opponent deck, and all face-down shields (`!isFaceUp`) on BOTH sides.
 * - Masks AI's own unpeeked deck during non-tutor lookahead so draws/ramps cannot peek topdeck order.
 * - Sanitizes hidden `ZoneCardOption` entries and forces `interactiveHuman: false`.
 */
export function maskHiddenInfo(
  state: GameState,
  viewerPlayer: PlayerId,
  options: MaskHiddenInfoOptions = {}
): GameState {
  const oppId = getOpponentId(viewerPlayer);
  const viewerState = state.players[viewerPlayer];
  const oppState = state.players[oppId];

  const isLegalDeckInteraction =
    Boolean(options.preserveOwnDeckForTutor) ||
    state.pendingInteraction?.type === 'DECK_SEARCH' ||
    (state.pendingInteraction?.type === 'ZONE_SELECTION' &&
      state.pendingInteraction.options.some((o) => o.zone === 'deck' && o.owner === viewerPlayer));

  const nextViewerState: PlayerState = {
    ...viewerState,
    shields: maskShields(viewerState.shields),
    deck: isLegalDeckInteraction
      ? sortDeckCanonicallyForTutor(viewerState.deck)
      : maskCardArray(viewerState.deck, MASKED_OWN_DECK_CARD)
  };

  const nextOppState: PlayerState = {
    ...oppState,
    shields: maskShields(oppState.shields),
    hand: maskCardArray(oppState.hand, MASKED_OPP_HAND_CARD),
    deck: maskCardArray(oppState.deck, MASKED_OPP_DECK_CARD)
  };

  return {
    ...state,
    interactiveHuman: false,
    seatControl: { player: 'ai', opponent: 'ai' },
    actionLog: [],
    pendingInteraction: maskPendingInteraction(state.pendingInteraction, state),
    players: {
      ...state.players,
      [viewerPlayer]: nextViewerState,
      [oppId]: nextOppState
    } as Record<PlayerId, PlayerState>
  };
}

function fnv1aUpdate(hash: number, str: string): number {
  let h = hash;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Produces a stable string fingerprint over ONLY public/viewer-known state so:
 * - Swapping hidden face-down shields or opponent hand/deck yields the exact same fingerprint.
 * - Any mutation to public zones, hand IDs, mana tap state, turn/phase, or interactions invalidates cached plans.
 */
export function getPublicStateFingerprint(state: GameState, viewerPlayer: PlayerId): string {
  const oppId = getOpponentId(viewerPlayer);
  const v = state.players[viewerPlayer];
  const o = state.players[oppId];

  const vBZ = v.battleZone
    .map(
      (c) =>
        `${c.instanceId}:${c.card.id}:${c.isTapped ? 1 : 0}:${c.powerModifier}:${c.summonedTurn}:${c.evolvedOn?.length || 0}:${c.chosenRace || ''}:${c.tempCantAttack ? 1 : 0}:${c.tempUnblockable ? 1 : 0}:${c.tempBlocker ? 1 : 0}:${c.tempDoubleBreaker ? 1 : 0}:${c.tempTripleBreaker ? 1 : 0}:${c.tempIgnoreAttackPrevention ? 1 : 0}`
    )
    .join(',');
  const oBZ = o.battleZone
    .map(
      (c) =>
        `${c.instanceId}:${c.card.id}:${c.isTapped ? 1 : 0}:${c.powerModifier}:${c.summonedTurn}:${c.evolvedOn?.length || 0}:${c.chosenRace || ''}:${c.wasAttackedThisTurn ? 1 : 0}`
    )
    .join(',');
  const vMana = v.manaZone
    .map((m) => `${m.instanceId}:${m.card.id}:${m.isTapped ? 1 : 0}:${m.isSpent ? 1 : 0}:${m.isStaged ? 1 : 0}`)
    .join(',');
  const oMana = o.manaZone.map((m) => `${m.instanceId}:${m.card.id}:${m.isTapped ? 1 : 0}`).join(',');
  const vHand = v.hand.map((h) => `${h.instanceId}:${h.card.id}`).join(',');
  const vShields = v.shields
    .map((s) => `${s.id}:${s.isBroken ? 1 : 0}:${s.isFaceUp ? s.card.id : 'H'}`)
    .join(',');
  const oShields = o.shields
    .map((s) => `${s.id}:${s.isBroken ? 1 : 0}:${s.isFaceUp ? s.card.id : 'H'}`)
    .join(',');
  const vGy = v.graveyard.map((g) => g.card.id).join(',');
  const oGy = o.graveyard.map((g) => g.card.id).join(',');

  const pendingTag = state.pendingInteraction
    ? `${state.pendingInteraction.type}:${
        'actionKind' in state.pendingInteraction ? state.pendingInteraction.actionKind : ''
      }:${'attackerId' in state.pendingInteraction ? state.pendingInteraction.attackerId : ''}`
    : '';

  const flags = [
    v.manaChargedThisTurn ? 1 : 0,
    v.spellsCastThisTurn || 0,
    v.tempAllBlockersUntilNextTurn ? 1 : 0,
    o.tempAllBlockersUntilNextTurn ? 1 : 0,
    v.tempIgnoreAttackPrevention ? 1 : 0,
    (v.tempProtectedFromAttackCivs || []).join('/'),
    (o.tempProtectedFromAttackCivs || []).join('/'),
    v.shieldsBrokenThisTurn?.length || 0,
    o.shieldsBrokenThisTurn?.length || 0,
    state.extraTurnPlayer || '',
    state.loseAtEndOfTurn || ''
  ].join(':');

  return `${viewerPlayer}|${state.turn}|${state.activePlayer}|${state.phase}|${state.winner || ''}|${flags}|${pendingTag}|VH[${vHand}]|VB[${vBZ}]|OB[${oBZ}]|VM[${vMana}]|OM[${oMana}]|VS[${vShields}]|OS[${oShields}]|VG[${vGy}]|OG[${oGy}]|OH:${o.hand.length}|VD:${v.deck.length}|OD:${o.deck.length}`;
}

/**
 * Computes a deterministic 32-bit PRNG seed strictly from public/masked game state.
 */
export function computePublicStateSeed(maskedState: GameState, viewerPlayer: PlayerId): number {
  const fp = getPublicStateFingerprint(maskedState, viewerPlayer);
  return fnv1aUpdate(0x811c9dc5, fp) || 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Executes `fn` while temporarily binding `Math.random` to a deterministic PRNG seeded from
 * `seed`, always restoring the original `Math.random` in a `finally` block.
 */
export function withDeterministicRandom<T>(seed: number, fn: () => T): T {
  const prevRandom = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = prevRandom;
  }
}
