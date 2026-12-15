import type { NewProfileInput, Player, ProfilePatch } from '../types/profile';
import type { Deck } from '../types/card';
import type { MatchRecord } from '../types/match';

/**
 * Repository interfaces that domain services and UI components depend on. All
 * queries take an explicit `profileId` so cross-profile data leaks are
 * impossible at the type level. Drivers (local storage vs. server/PostgreSQL)
 * are fully interchangeable behind these interfaces.
 */

export interface ProfileRepository {
  /** Fetch a single profile by id. Resolves to null when absent. */
  get(profileId: string): Promise<Player | null>;
  /** Create a brand new profile (a new account / local profile). */
  create(input: NewProfileInput): Promise<Player>;
  /** Update mutable profile metadata (display name, avatar, bio). */
  update(profileId: string, patch: ProfilePatch): Promise<Player>;
  /** List every profile known to the active storage driver. */
  list(): Promise<Player[]>;
}

export interface DeckRepository {
  /** All decks owned by a profile, strictly scoped to `profileId`. */
  list(profileId: string): Promise<Deck[]>;
  /** Create a deck owned by `profileId`. */
  create(profileId: string, input: Omit<Deck, 'id' | 'updatedAt'>): Promise<Deck>;
  /** Update the name/items of a deck owned by `profileId`. */
  update(profileId: string, deckId: string, patch: Partial<Pick<Deck, 'name' | 'items'>>): Promise<Deck>;
  /** Delete a deck owned by `profileId`. */
  delete(profileId: string, deckId: string): Promise<void>;
}

export interface MatchHistoryRepository {
  /** Immutable match history for a profile, newest first. */
  list(profileId: string): Promise<MatchRecord[]>;
  /** Record an immutable match entry tied to `profileId`. */
  create(profileId: string, record: Omit<MatchRecord, 'id' | 'timestamp'>): Promise<MatchRecord>;
  /** Delete a match entry by id for a profile. */
  delete(profileId: string, id: string): Promise<void>;
}

/** Aggregated storage surface exposed to the app. */
export interface Storage {
  profiles: ProfileRepository;
  decks: DeckRepository;
  matches: MatchHistoryRepository;
}
