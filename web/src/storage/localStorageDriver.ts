import type { NewProfileInput, ProfilePatch } from '../types/profile';
import type { Deck } from '../types/card';
import type { MatchRecord } from '../types/match';
import type {
  Storage,
  ProfileRepository,
  DeckRepository,
  MatchHistoryRepository,
} from './interfaces';

const PROFILES_KEY = 'dm_profiles_v1';
const DECKS_KEY = 'dm_decks_v1';
const MATCHES_KEY = 'dm_match_history_v1';

/**
 * Offline-first storage adapter backed by browser `localStorage`.
 *
 * Decks and match records are keyed by `profileId` so switching profiles (or
 * logging into another account) never mixes data. Profiles are a flat array.
 */
export class LocalStorageDriver implements Storage {
  private readonly profiles: ProfileRepository = {
    get: async (profileId) => {
      const list = this.readProfiles();
      return list.find((p) => p.id === profileId) ?? null;
    },
    create: async (input) => {
      const list = this.readProfiles();
      const player: Player = {
        id: crypto.randomUUID(),
        username: input.username,
        displayName: input.displayName ?? input.username,
        avatarId: input.avatarId ?? 'duelist',
        bio: input.bio ?? '',
        createdAt: new Date().toISOString(),
      };
      list.push(player);
      this.writeProfiles(list);
      return player;
    },
    update: async (profileId, patch) => {
      const list = this.readProfiles();
      const idx = list.findIndex((p) => p.id === profileId);
      if (idx < 0) throw new Error(`Profile ${profileId} not found`);
      const updated = { ...list[idx], ...patch };
      list[idx] = updated;
      this.writeProfiles(list);
      return updated;
    },
    list: async () => this.readProfiles(),
  };

  private readonly decks: DeckRepository = {
    list: async (profileId) => this.readDecks()[profileId] ?? [],
    create: async (profileId, input) => {
      const store = this.readDecks();
      const deck: Deck = {
        ...input,
        id: `deck-${crypto.randomUUID()}`,
        updatedAt: Date.now(),
      };
      (store[profileId] ??= []).push(deck);
      this.writeDecks(store);
      return deck;
    },
    update: async (profileId, deckId, patch) => {
      const store = this.readDecks();
      const decks = store[profileId] ?? [];
      const idx = decks.findIndex((d) => d.id === deckId);
      if (idx < 0) throw new Error(`Deck ${deckId} not found for profile ${profileId}`);
      const updated: Deck = { ...decks[idx], ...patch, updatedAt: Date.now() };
      decks[idx] = updated;
      store[profileId] = decks;
      this.writeDecks(store);
      return updated;
    },
    delete: async (profileId, deckId) => {
      const store = this.readDecks();
      const decks = (store[profileId] ?? []).filter((d) => d.id !== deckId);
      if (decks.length !== (store[profileId] ?? []).length) store[profileId] = decks;
      this.writeDecks(store);
    },
  };

  private readonly matches: MatchHistoryRepository = {
    list: async (profileId) => this.readMatches()[profileId] ?? [],
    create: async (profileId, record) => {
      const store = this.readMatches();
      const entry: MatchRecord = {
        ...record,
        profileId,
        id: crypto.randomUUID(),
        timestamp: Date.now(),
      };
      (store[profileId] ??= []).push(entry);
      this.writeMatches(store);
      return entry;
    },
    delete: async (profileId, id) => {
      const store = this.readMatches();
      const decks = (store[profileId] ?? []).filter((r) => r.id !== id);
      store[profileId] = decks;
      this.writeMatches(store);
    },
  };

  // --- persistence helpers -------------------------------------------------
  private readProfiles(): Player[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeProfiles(list: Player[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(PROFILES_KEY, JSON.stringify(list));
    } catch {
      /* storage full / unavailable — silently ignore */
    }
  }

  private readDecks(): Record<string, Deck[]> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(DECKS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeDecks(store: Record<string, Deck[]>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(DECKS_KEY, JSON.stringify(store));
    } catch {
      /* ignore */
    }
  }

  private readMatches(): Record<string, MatchRecord[]> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(MATCHES_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeMatches(store: Record<string, MatchRecord[]>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(MATCHES_KEY, JSON.stringify(store));
    } catch {
      /* ignore */
    }
  }
}
