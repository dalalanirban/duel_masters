import allCardsData from '../../../web/src/data/all_cards.json' with { type: 'json' };
import setsData from '../../../web/src/data/sets.json' with { type: 'json' };
import { buildCardCatalog, registerCardCatalog } from '../../../web/src/data/cardCatalogCore.ts';
import type { CardDefinition, Deck, DeckItem, SetDefinition } from '../../../web/src/types/card.ts';
import { LEGAL_DECK_SIZE, validateDeckLegality } from '../../../web/src/utils/deckStorage.ts';
import { ValidationError } from '../security/validation.ts';
import type { DeckCardCountInput, DeckSubmissionInput } from './pvpTypes.ts';

const ALL_CARDS = allCardsData as unknown as CardDefinition[];
const ALL_SETS = setsData as unknown as SetDefinition[];

let serverCatalogInitialized = false;
const SERVER_CARD_MAP = new Map<string, CardDefinition>();

export function ensureServerCardCatalog(): Map<string, CardDefinition> {
  if (!serverCatalogInitialized) {
    const catalog = buildCardCatalog(ALL_CARDS, ALL_SETS);
    registerCardCatalog(catalog);
    for (const [id, card] of catalog.cardMap.entries()) {
      SERVER_CARD_MAP.set(id, card);
    }
    serverCatalogInitialized = true;
  }
  return SERVER_CARD_MAP;
}

// Initialize on import so any engine invocation via reducer/cardUtils sees all 900 printings.
ensureServerCardCatalog();

export function getServerCardById(cardId: string): CardDefinition | undefined {
  return ensureServerCardCatalog().get(cardId);
}

/**
 * Validates and rehydrates a client-submitted PvP deck strictly against `all_cards.json`
 * and `validateDeckLegality(..., { requiredTotalCards: 40 })`.
 * Rejects tampered card definitions, unknown card IDs, >4 copies per canonical name,
 * and decks whose card total is not exactly 40 cards.
 */
export function validateAndHydratePvpDeck(raw: unknown): Deck {
  const cardMap = ensureServerCardCatalog();
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Deck submission must be an object.');
  }

  const input = raw as DeckSubmissionInput;
  const rawName = typeof input.deckName === 'string'
    ? input.deckName
    : typeof input.name === 'string'
    ? input.name
    : 'Custom Deck';
  const deckName = rawName.trim().slice(0, 64) || 'Custom Deck';

  const mode: 'GACHA' | 'STANDARD' =
    input.mode === 'STANDARD' ? 'STANDARD' : 'GACHA';

  const rawEntries = Array.isArray(input.cards)
    ? input.cards
    : Array.isArray(input.items)
    ? input.items
    : null;
  if (!rawEntries || rawEntries.length === 0) {
    throw new ValidationError('Deck must contain card entries.');
  }

  const mergedCounts = new Map<string, number>();
  for (const rawEntry of rawEntries) {
    if (!rawEntry || typeof rawEntry !== 'object') {
      throw new ValidationError('Invalid deck card entry.');
    }
    const entry = rawEntry as DeckCardCountInput;
    let cardId: string | null = null;
    if (typeof entry.cardId === 'string' && entry.cardId.trim().length > 0) {
      cardId = entry.cardId.trim();
    } else if (typeof entry.card === 'string' && entry.card.trim().length > 0) {
      cardId = entry.card.trim();
    } else if (
      entry.card &&
      typeof entry.card === 'object' &&
      typeof (entry.card as { id?: unknown }).id === 'string'
    ) {
      cardId = ((entry.card as { id: string }).id || '').trim();
    }

    if (!cardId) {
      throw new ValidationError('Each deck entry must specify a valid cardId.');
    }
    if (!cardMap.has(cardId)) {
      throw new ValidationError(`Unknown cardId: ${cardId}`);
    }

    if (
      typeof entry.count !== 'number' ||
      !Number.isInteger(entry.count) ||
      entry.count <= 0 ||
      entry.count > 4
    ) {
      throw new ValidationError(`Invalid copy count for card ${cardId}.`);
    }

    mergedCounts.set(cardId, (mergedCounts.get(cardId) ?? 0) + entry.count);
  }

  const items: DeckItem[] = [];
  for (const [cardId, count] of mergedCounts.entries()) {
    const authoritativeCard = cardMap.get(cardId)!;
    items.push({ card: authoritativeCard, count });
  }

  const deck: Deck = {
    id: 'pvp-submitted-deck',
    name: deckName,
    items,
    mode,
    updatedAt: Date.now()
  };

  const legality = validateDeckLegality(deck, { requiredTotalCards: LEGAL_DECK_SIZE });
  if (legality.overLimitCards.length > 0) {
    const first = legality.overLimitCards[0];
    throw new ValidationError(
      `Deck exceeds ${first.limit}-copy limit for "${first.name}" (${first.count}/${first.limit}).`
    );
  }
  if (!legality.isLegal || legality.totalCards !== LEGAL_DECK_SIZE) {
    throw new ValidationError(
      `PvP deck must contain exactly ${LEGAL_DECK_SIZE} cards (received ${legality.totalCards}).`
    );
  }

  return deck;
}
