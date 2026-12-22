import type { CardDefinition, Civilization, Deck } from '@duel-masters/types/card';

/** Canonical tie-break order: on equal counts the earlier civilization wins. */
export const CIVILIZATION_ORDER = ['Light', 'Water', 'Darkness', 'Fire', 'Nature'] as const;

/** Card lookup used only for legacy/string-id deck items; embedded CardDefinitions need no map. */
export type CardMapLike = Map<string, CardDefinition> | Record<string, CardDefinition>;

function normalizeCardMap(cardMap?: CardMapLike): Map<string, CardDefinition> {
  if (!cardMap) return new Map();
  if (cardMap instanceof Map) return cardMap;
  return new Map(Object.entries(cardMap));
}

/**
 * Deck items normally embed the full CardDefinition (see `DeckItem` in types/card.ts).
 * Older/serialized decks may reference cards by id instead — resolve those via `cardMap`.
 * Returns null when the card cannot be resolved (the item is then skipped).
 */
function resolveDeckItemCard(
  item: { card?: unknown; count?: unknown },
  cardMap: Map<string, CardDefinition>
): CardDefinition | null {
  const raw = item?.card;
  if (typeof raw === 'string') {
    return cardMap.get(raw) ?? null;
  }
  if (raw !== null && typeof raw === 'object' && Array.isArray((raw as CardDefinition).civilizations)) {
    return raw as CardDefinition;
  }
  return null;
}

/**
 * Primary civilization of a deck: each item's `count` is added to EVERY civilization
 * its card lists (multi-civ cards count toward each). Highest total wins; ties are
 * broken by CIVILIZATION_ORDER (earlier wins). Returns null for null/empty decks or
 * decks whose cards cannot all be resolved.
 */
export function getPrimaryCivilization(
  deck: Deck | null | undefined,
  cardMap?: CardMapLike
): Civilization | null {
  const lookup = normalizeCardMap(cardMap);
  const counts = new Map<Civilization, number>();

  for (const item of deck?.items ?? []) {
    const count = typeof item.count === 'number' && item.count > 0 ? item.count : 0;
    if (count === 0) continue;
    const card = resolveDeckItemCard(item, lookup);
    if (!card) continue;
    for (const civ of card.civilizations) {
      counts.set(civ, (counts.get(civ) ?? 0) + count);
    }
  }

  let best: Civilization | null = null;
  let bestCount = 0;
  for (const civ of CIVILIZATION_ORDER) {
    const civCount = counts.get(civ);
    if (civCount !== undefined && civCount > bestCount) {
      best = civ;
      bestCount = civCount;
    }
  }
  return best;
}