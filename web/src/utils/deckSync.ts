import { api } from './apiClient.ts';
import type { Deck } from '@duel-masters/types/card.ts';

/**
 * Persist a deck to the backend profile store, awaiting the write so callers
 * can treat the DB as authoritative. Rejects on failure.
 */
export async function saveDeckToServer(deck: Deck): Promise<void> {
  await api.saveDeck({ name: deck.name, data: JSON.stringify(deck) });
}

/**
 * Fire-and-forget persistence of a deck to the backend profile store.
 * NEVER throws and never blocks the caller: callers that need the write to
 * complete should use `saveDeckToServer`.
 */
export function persistDeckToServer(deck: Deck): void {
  api
    .saveDeck({ name: deck.name, data: JSON.stringify(deck) })
    .catch((err) => console.warn('[profiles] deck sync failed', err));
}

/**
 * Awaitable deletion of a deck from the backend profile store. Rejects on failure.
 */
export async function deleteDeckFromServer(deckId: string): Promise<void> {
  await api.deleteDeck(deckId);
}

/**
 * Fire-and-forget deletion of a deck from the backend profile store.
 * NEVER throws and never blocks the caller.
 */
export function discardDeckFromServer(deckId: string): Promise<void> {
  return api
    .deleteDeck(deckId)
    .catch((err: unknown) => {
      console.warn('[profiles] deck delete sync failed', err);
    });
}
