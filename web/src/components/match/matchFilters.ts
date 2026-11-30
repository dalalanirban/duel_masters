import type { MatchRecord } from '../../types/match';

export type ResultFilter = 'all' | 'win' | 'loss';

/**
 * Pure filter over match records by result and (optional) player deck name.
 * Deck filter matches the local player's deck name (case-insensitive).
 */
export function filterMatches(
  matches: MatchRecord[],
  resultFilter: ResultFilter,
  deckFilter?: string
): MatchRecord[] {
  const normalizedDeck = (deckFilter ?? '').trim().toLowerCase();

  return matches.filter((match) => {
    if (resultFilter !== 'all' && match.result !== resultFilter) {
      return false;
    }
    if (normalizedDeck.length > 0 && match.playerDeckName.toLowerCase() !== normalizedDeck) {
      return false;
    }
    return true;
  });
}

/**
 * Unique player-deck names across the given records, newest-first ordering preserved.
 */
export function uniquePlayerDecks(matches: MatchRecord[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const match of matches) {
    const key = match.playerDeckName.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(match.playerDeckName);
    }
  }
  return names;
}
