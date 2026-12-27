import type { CardDefinition } from '../types/card.ts';
import type {
  CardInstance,
  DeckSearchInteraction,
  GameState,
  PendingInteraction,
  PlayerId,
  PlayerState,
  ShieldInstance,
  ZoneCardOption
} from './types.ts';
import { getOpponentId } from './cardUtils.ts';
import { resolvePendingInteractionPlayer } from './interactionHelpers.ts';

function makeNetworkMaskedCard(
  id: string,
  name: string,
  type: CardDefinition['type'] = 'Creature'
): CardDefinition {
  return {
    id,
    name,
    set: 'SYNTH',
    collectorNumber: '000',
    civilizations: [],
    type,
    manaCost: 0,
    manaNumber: 1,
    power: 0,
    races: [],
    isShieldTrigger: false,
    isBlocker: false,
    isSlayer: false,
    isSpeedAttacker: false,
    powerAttackerBonus: 0,
    breakerCount: 1,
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

export const MASKED_HAND_CARD = makeNetworkMaskedCard('__pvp_masked_hand__', 'Hidden Hand Card');
export const MASKED_SHIELD_CARD = makeNetworkMaskedCard('__pvp_masked_shield__', 'Hidden Shield');
export const MASKED_DECK_CARD = makeNetworkMaskedCard('__pvp_masked_deck__', 'Unknown Deck Card');

/**
 * Returns true if `card` is a network-sanitized placeholder created by `maskStateForSeat`.
 */
export function isNetworkMaskedCard(card?: CardDefinition | null): boolean {
  return Boolean(card?.id?.startsWith('__pvp_masked_'));
}

function maskCardArrayWithOpaqueIds(
  cards: CardInstance[],
  dummyCard: CardDefinition,
  prefix: string,
  owner: PlayerId
): CardInstance[] {
  return cards.map((_, idx) => ({
    instanceId: `${prefix}-${owner}-${idx}`,
    card: dummyCard,
    owner
  }));
}

function maskShieldsForWire(shields: ShieldInstance[]): ShieldInstance[] {
  return shields.map((s) => {
    if (s.isFaceUp) {
      return s;
    }
    return {
      ...s,
      card: MASKED_SHIELD_CARD
    };
  });
}

function sortCardsCanonically(cards: CardInstance[]): CardInstance[] {
  return [...cards].sort((a, b) => {
    if (a.card.manaCost !== b.card.manaCost) {
      return a.card.manaCost - b.card.manaCost;
    }
    const idCmp = a.card.id.localeCompare(b.card.id);
    if (idCmp !== 0) {
      return idCmp;
    }
    return a.instanceId.localeCompare(b.instanceId);
  });
}

function sortDeckZoneOptionsCanonically(options: ZoneCardOption[]): ZoneCardOption[] {
  return [...options].sort((a, b) => {
    if (a.owner !== b.owner) {
      return a.owner.localeCompare(b.owner);
    }
    if (a.card.manaCost !== b.card.manaCost) {
      return a.card.manaCost - b.card.manaCost;
    }
    const idCmp = a.card.id.localeCompare(b.card.id);
    if (idCmp !== 0) {
      return idCmp;
    }
    return a.instanceId.localeCompare(b.instanceId);
  });
}

/**
 * Redacts card identities in hidden-information `actionLog` lines (peeks, face-down
 * hand-to-shield placements, hidden deck searches, and unrevealed shield breaks) so a seat's
 * log never exposes cards the viewer is not legally permitted to know, while preserving
 * parseable log prose for `duelLogParser`.
 */
export function maskActionLogForSeat(actionLog: string[], viewerSeat: PlayerId): string[] {
  return actionLog.map((entry) => {
    // 1. Recon Operation: `${player} looked at N opponent shield(s) (...) with CardName.`
    const reconMatch = entry.match(
      /^(player|opponent) looked at (\d+) opponent shield\(s\) \(.+?\) with ([^.]+)\.$/
    );
    if (reconMatch) {
      const [, actor, count, source] = reconMatch;
      return actor === viewerSeat
        ? entry
        : `${actor} looked at ${count} opponent shield(s) with ${source}.`;
    }

    // 2. Liquid Scope: `${player} looked at ${opp}'s hand [...] and shields [...] (CardName).`
    const liquidMatch = entry.match(
      /^(player|opponent) looked at (player|opponent)'s hand \[[^\]]*\] and shields \[[^\]]*\] \(([^)]+)\)\.$/
    );
    if (liquidMatch) {
      const [, actor, target, source] = liquidMatch;
      return actor === viewerSeat
        ? entry
        : `${actor} looked at ${target}'s hand and shields (${source}).`;
    }

    // 3. Telitol: `${player} looked at own shields [...] with CardName.`
    const telitolMatch = entry.match(
      /^(player|opponent) looked at own shields \[[^\]]*\] with ([^.]+)\.$/
    );
    if (telitolMatch) {
      const [, actor, source] = telitolMatch;
      return actor === viewerSeat ? entry : `${actor} looked at own shields with ${source}.`;
    }

    // 4. Grape Globbo: `${source}: ${player} looked at ${opp}'s hand [...].`
    const globboMatch = entry.match(
      /^(.+?): (player|opponent) looked at (player|opponent)'s hand \[[^\]]*\]\.$/
    );
    if (globboMatch) {
      const [, source, actor, target] = globboMatch;
      return actor === viewerSeat ? entry : `${source}: ${actor} looked at ${target}'s hand.`;
    }

    // 5. Tekorax: `${source}: ${player} looked at ${opp}'s shields [...].`
    const tekoraxMatch = entry.match(
      /^(.+?): (player|opponent) looked at (player|opponent)'s shields \[[^\]]*\]\.$/
    );
    if (tekoraxMatch) {
      const [, source, actor, target] = tekoraxMatch;
      return actor === viewerSeat ? entry : `${source}: ${actor} looked at ${target}'s shields.`;
    }

    // 6. Time Scout: `${source}: ${player} looked at top card of ${opp}'s deck [...].`
    const timeScoutMatch = entry.match(
      /^(.+?): (player|opponent) looked at top card of (player|opponent)'s deck \[[^\]]*\]\.$/
    );
    if (timeScoutMatch) {
      const [, source, actor, target] = timeScoutMatch;
      return actor === viewerSeat
        ? entry
        : `${source}: ${actor} looked at top card of ${target}'s deck.`;
    }

    // 7. Aqua Strummer: `${source}: ${player} looked at top N cards of deck [...] and put them back in order.`
    const strummerMatch = entry.match(
      /^(.+?): (player|opponent) looked at top (\d+) cards of deck \[[^\]]*\] and put them back in order\.$/
    );
    if (strummerMatch) {
      const [, source, actor, count] = strummerMatch;
      return actor === viewerSeat
        ? entry
        : `${source}: ${actor} looked at top ${count} cards of deck and put them back in order.`;
    }

    // 8. Adomis: `${owner} looked at a shield of ${target} (...) using Source.`
    const adomisMatch = entry.match(
      /^(player|opponent) looked at a shield of (player|opponent) \(.+?\) using ([^.]+)\.$/
    );
    if (adomisMatch) {
      const [, actor, target, source] = adomisMatch;
      return actor === viewerSeat
        ? entry
        : `${actor} looked at a shield of ${target} using ${source}.`;
    }

    // 9. Garatyano: `${owner} looked at the top N cards of deck (...) using Garatyano.`
    const garatyanoMatch = entry.match(
      /^(player|opponent) looked at the top (\d+) cards of deck \(.+?\) using Garatyano\.$/
    );
    if (garatyanoMatch) {
      const [, actor, count] = garatyanoMatch;
      return actor === viewerSeat
        ? entry
        : `${actor} looked at the top ${count} cards of deck using Garatyano.`;
    }

    // 10. Emeral / Hand->Shield: `${player} added ${cardName} from hand to shields (using X | (X)).`
    const emeralMatch = entry.match(
      /^(player|opponent) added (.+?) from hand to shields( using [^.]+\.|\s*\([^)]+\)\.)$/
    );
    if (emeralMatch) {
      const [, actor, , suffix] = emeralMatch;
      return actor === viewerSeat ? entry : `${actor} added a card from hand to shields${suffix}`;
    }

    // 11. Lalicious: `${player} peeked with ${source}: ${opp}'s hand [...]; top (of )deck [...].`
    const laliciousMatch = entry.match(
      /^(player|opponent) peeked with ([^:]+): (player|opponent)'s hand \[[^\]]*\]; top(?: of)? deck \[[^\]]*\]\.$/
    );
    if (laliciousMatch) {
      const [, actor, source, target] = laliciousMatch;
      return actor === viewerSeat
        ? entry
        : `${actor} peeked with ${source}: ${target}'s hand and top card of deck.`;
    }

    // 12. PLAYER_SHIELD_PEEK: `${player} peeked at N shield(s) of ${target} (Source): revealed ....`
    const peekModalMatch = entry.match(
      /^(player|opponent) peeked at (\d+) shield\(s\) of (player|opponent) \(([^)]+)\): revealed .+\.$/
    );
    if (peekModalMatch) {
      const [, actor, count, target, source] = peekModalMatch;
      return actor === viewerSeat
        ? entry
        : `${actor} peeked at ${count} shield(s) of ${target} (${source}).`;
    }

    // 13. Deck search -> hidden destinations (`into hand`, `to shields`)
    const deckSearchMatch = entry.match(
      /^(player|opponent) searched deck(?: \(([^)]+)\))? and (put|added) .+? (into hand|to shields)\.$/
    );
    if (deckSearchMatch) {
      const [, actor, source, verb, dest] = deckSearchMatch;
      if (actor === viewerSeat) {
        return entry;
      }
      const sourcePart = source ? ` (${source})` : '';
      return `${actor} searched deck${sourcePart} and ${verb} a card ${dest}.`;
    }

    // 14. Kulus shield peek: `${source}: looked at ${opp}'s shield (...).`
    const kulusMatch = entry.match(/^([^:]+): looked at (player|opponent)'s shield \(.+?\)\.$/);
    if (kulusMatch) {
      const [, source, target] = kulusMatch;
      return target === viewerSeat ? `${source}: looked at ${target}'s shield.` : entry;
    }

    // 15. Shield break reveal log when victim's shields go to their own hand
    const shieldRevealMatch = entry.match(
      /^(.+?) revealed (\d+) shield\(s\) of (player|opponent): .+\.$/
    );
    if (shieldRevealMatch) {
      const [, source, count, target] = shieldRevealMatch;
      return target === viewerSeat
        ? entry
        : `${source} broke ${count} shield(s) of ${target}.`;
    }

    // 16. Live and Breathe fail-to-find must not expose the unrevealed creature in actor's hand
    const liveBreatheMissMatch = entry.match(
      /^Live and Breathe: (player|opponent) searched deck and found no "[^"]+" \(shuffled\)\.$/
    );
    if (liveBreatheMissMatch) {
      const [, actor] = liveBreatheMissMatch;
      return actor === viewerSeat
        ? entry
        : `Live and Breathe: ${actor} searched deck and found no matching card (shuffled).`;
    }

    return entry;
  });
}

function buildFaceUpShieldIdSet(state: GameState): Set<string> {
  const faceUpIds = new Set<string>();
  for (const pid of ['player', 'opponent'] as const) {
    for (const s of state.players[pid].shields) {
      if (s.isFaceUp) {
        faceUpIds.add(s.id);
      }
    }
  }
  return faceUpIds;
}

function maskOwnPendingInteraction(
  interaction: PendingInteraction,
  state: GameState,
  viewerSeat: PlayerId
): PendingInteraction {
  if (interaction.type === 'DECK_SEARCH') {
    const validSet = new Set(interaction.validCardInstanceIds);
    const matching = state.players[viewerSeat].deck.filter((c) => validSet.has(c.instanceId));
    const candidateCards = sortCardsCanonically(matching);
    const sanitized: DeckSearchInteraction = {
      ...interaction,
      candidateCards
    };
    return sanitized;
  }

  if (interaction.type === 'ZONE_SELECTION') {
    const faceUpShieldIds = buildFaceUpShieldIdSet(state);
    const oppId = getOpponentId(viewerSeat);
    let maskedOptions: ZoneCardOption[] = interaction.options.map((opt) => {
      if (opt.zone === 'shields') {
        const isPublicFaceUp = faceUpShieldIds.has(opt.instanceId);
        const isOwnExplicitPeek = opt.owner === viewerSeat && opt.isHidden === false;
        if (!isPublicFaceUp && !isOwnExplicitPeek) {
          return {
            ...opt,
            isHidden: true,
            card: MASKED_SHIELD_CARD,
            label: opt.label?.startsWith('Shield #') ? opt.label : 'Hidden Shield'
          };
        }
        return opt;
      }

      if (opt.zone === 'hand' && opt.owner === oppId && opt.isHidden) {
        return {
          ...opt,
          isHidden: true,
          card: MASKED_HAND_CARD,
          label: 'Hidden Hand Card'
        };
      }

      return opt;
    });

    if (
      interaction.actionKind === 'PLAYER_DECK_TO_HAND_MULTI' ||
      interaction.actionKind === 'SEARCH_DECK_TO_GY'
    ) {
      maskedOptions = sortDeckZoneOptionsCanonically(maskedOptions);
    }

    return {
      ...interaction,
      options: maskedOptions
    };
  }

  return interaction;
}

/**
 * Produces an authoritative wire-safe projection of `GameState` for `viewerSeat`.
 * Guarantees zero information leakage across hidden zones, unpeeked topdecks,
 * face-down shields (both intact and broken), internal queues, foreign prompts, and logs.
 */
export function maskStateForSeat(state: GameState, viewerSeat: PlayerId): GameState {
  const oppId = getOpponentId(viewerSeat);
  const viewerState = state.players[viewerSeat];
  const oppState = state.players[oppId];

  const maskedViewerState: PlayerState = {
    ...viewerState,
    shields: maskShieldsForWire(viewerState.shields),
    deck: maskCardArrayWithOpaqueIds(viewerState.deck, MASKED_DECK_CARD, 'masked-deck', viewerSeat)
  };

  const maskedOppState: PlayerState = {
    ...oppState,
    shields: maskShieldsForWire(oppState.shields),
    hand: maskCardArrayWithOpaqueIds(oppState.hand, MASKED_HAND_CARD, 'masked-hand', oppId),
    deck: maskCardArrayWithOpaqueIds(oppState.deck, MASKED_DECK_CARD, 'masked-deck', oppId)
  };

  let maskedPending: PendingInteraction | null = null;
  if (state.pendingInteraction) {
    if (state.pendingInteraction.type === 'WAITING_FOR_OPPONENT') {
      maskedPending = state.pendingInteraction;
    } else {
      const owner = resolvePendingInteractionPlayer(state.pendingInteraction);
      if (owner !== viewerSeat) {
        maskedPending = {
          type: 'WAITING_FOR_OPPONENT',
          player: owner
        };
      } else {
        maskedPending = maskOwnPendingInteraction(state.pendingInteraction, state, viewerSeat);
      }
    }
  }

  return {
    ...state,
    pendingInteraction: maskedPending,
    pendingTriggerQueue: undefined,
    pendingInteractionQueue: undefined,
    pendingBatchDestroyIds: undefined,
    pendingSpellWatcherBuffs: undefined,
    pendingShieldTriggerWatchers: undefined,
    pendingKeptSilentIds: undefined,
    actionLog: maskActionLogForSeat(state.actionLog || [], viewerSeat),
    players: {
      ...state.players,
      [viewerSeat]: maskedViewerState,
      [oppId]: maskedOppState
    } as Record<PlayerId, PlayerState>
  };
}
