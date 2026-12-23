import { api } from './apiClient.ts';
import type { Deck } from '../types/card.ts';

/**
 * Fire-and-forget persistence of a deck to the backend profile store.
 * NEVER throws and never blocks the caller: localStorage stays the source of
 * truth, so sync failures are logged and ignored.
 */
export function persistDeckToServer(deck: Deck): void {
  api
    .saveDeck({ name: deck.name, data: JSON.stringify(deck), mode: deck.mode })
    .catch((err) => console.warn('[profiles] deck sync failed', err));
}

/**
 * Fire-and-forget deletion of a deck from the backend profile store.
 * NEVER throws and never blocks the caller.
 */
export function deleteDeckFromServer(deckId: string): void {
  api
    .deleteDeck(deckId)
    .catch((err) => console.warn('[profiles] deck delete sync failed', err));
}
