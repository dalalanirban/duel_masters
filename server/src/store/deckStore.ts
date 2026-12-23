import type { Player } from '../model/types.ts';
import type { ActiveMode } from '../model/gachaTypes.ts';

/**
 * A persisted player deck. `data` is opaque JSON describing the deck contents.
 * `mode` isolates Gacha vs Standard decks so toggling the active profile never
 * mixes or overwrites data across modes.
 */
export interface Deck {
  id: string;
  playerId: string;
  name: string;
  data: unknown;
  mode: ActiveMode;
  updatedAt: Date;
}

export interface DeckStore {
  save(playerId: string, name: string, data: unknown, mode: ActiveMode): Promise<Deck>;
  list(playerId: string, mode: ActiveMode): Promise<Deck[]>;
  delete(playerId: string, id: string): Promise<boolean>;
  deleteAllForPlayer(playerId: string): Promise<boolean>;
}

/**
 * Ensures `data` is a plain JSON object (not array, null, or primitive), matching
 * the Kotlin backend's requirement that deck payloads be objects.
 */
export function assertObjectData(data: unknown): void {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('deck data must be an object');
  }
}

export function isDeckStore(store: PlayerStore | DeckStore): store is DeckStore {
  return 'save' in store && typeof (store as DeckStore).save === 'function';
}

interface PlayerStore {
  findById(id: string): Promise<Player | null>;
}
