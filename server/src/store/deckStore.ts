import type { Player } from '../model/types.ts';

/**
 * A persisted player deck. `data` is opaque JSON describing the deck contents.
 */
export interface Deck {
  id: string;
  playerId: string;
  name: string;
  data: unknown;
  updatedAt: Date;
}

export interface DeckStore {
  save(playerId: string, name: string, data: unknown): Promise<Deck>;
  list(playerId: string): Promise<Deck[]>;
  delete(playerId: string, id: string): Promise<boolean>;
}

/**
 * A persisted, shared deck catalog entry. Unlike a profile-scoped `Deck`, a
 * shared deck has no owning profile (`playerId` is null) so it can be seen by
 * anyone. `data` is opaque JSON describing the deck contents.
 */
export interface SharedDeck {
  id: string;
  playerId: null;
  name: string;
  data: unknown;
  updatedAt: Date;
}

export interface PresetDeckStore {
  /** All shared decks, visible to every profile. */
  list(): Promise<SharedDeck[]>;
  /** Insert or upsert a shared deck by name. */
  save(name: string, data: unknown): Promise<SharedDeck>;
  /** Delete a shared deck by id. */
  delete(id: string): Promise<boolean>;
}

/**
 * Normalizes a stored deck `data` value into the wire representation expected
 * by clients: a JSON string. The in-memory store keeps the value it was given
 * (already a string from the client) while PostgreSQL returns parsed JSONB as
 * an object, so both paths are reconciled here.
 */
export function serializeDeckData(data: unknown): string {
  return typeof data === 'string' ? data : JSON.stringify(data ?? {});
}

/**
 * Reconciles a stored `data` value into a plain JSON object. The web client
 * persists decks as JSON strings (localStorage round-trips), while PostgreSQL
 * returns parsed JSONB objects; both must normalize to objects so the shared
 * catalog and profile stores stay consistent.
 *
 * Throws if `data` cannot be interpreted as an object (array, null, or
 * a primitive string that is not valid JSON), matching the Kotlin backend's
 * requirement that deck payloads be objects.
 */
export function assertObjectData(data: unknown): unknown {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    if (typeof data === 'string') {
      try {
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        // fall through to the object assertion below
      }
    }
    throw new Error('deck data must be an object');
  }
  return data;
}

export function isDeckStore(store: PlayerStore | DeckStore): store is DeckStore {
  return 'save' in store && typeof (store as DeckStore).save === 'function';
}

interface PlayerStore {
  findById(id: string): Promise<Player | null>;
}
