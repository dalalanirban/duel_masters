import type { Storage } from './interfaces';
import type { NewProfileInput, ProfilePatch } from '../types/profile';
import type { Deck } from '../types/card';
import type { MatchRecord } from '../types/match';

/**
 * Subset of the HTTP `api` client the profile repository depends on.
 */
export interface ProfileApi {
  fetchPublicProfile(username: string): Promise<{ player: Player; stats: PlayerStats } | null>;
  register(input: NewProfileInput & { password: string }): Promise<{ token: string; player: Player }>;
  updateProfile(patch: ProfilePatch): Promise<Player>;
  rankings(limit?: number): Promise<{ rankings: Player[] }>;
}

/**
 * Subset of the HTTP `api` client the match repository depends on.
 */
export interface MatchApi {
  recordMatch(payload: any): Promise<any>;
  fetchMatches(limit?: number, offset?: number): Promise<{ matches: MatchRecord[]; total: number }>;
  deleteMatch(id: string): Promise<void>;
}

/**
 * Online storage adapter backed by the server/PostgreSQL through the `api`
 * client. Decks are persisted server-side once the backend exposes a deck API;
 * until then the deck methods raise a clear, actionable error.
 */
export class ServerStorageDriver implements Storage {
  private readonly profileApi: ProfileApi;
  private readonly matchApi: MatchApi;

  constructor(
    profileApi: ProfileApi,
    matchApi: MatchApi,
  ) {
    this.profileApi = profileApi;
    this.matchApi = matchApi;
  }

  private static deckNotSupported(): Error {
    return new Error(
      'ServerStorageDriver: deck persistence is not exposed by the backend API yet.',
    );
  }

  readonly profiles: ProfileRepository = {
    get: async (profileId) => {
      const res = await this.profileApi.fetchPublicProfile(profileId);
      return res?.player ?? null;
    },
    create: async (input) => {
      const res = await this.profileApi.register({ ...input, password: input.password ?? 'changeme' });
      return res.player;
    },
    update: async (profileId, patch) => this.profileApi.updateProfile(patch),
    list: async () => (this.profileApi.rankings().then((r) => r.rankings ?? [])),
  };

  readonly decks: DeckRepository = {
    list: async () => { throw ServerStorageDriver.deckNotSupported(); },
    create: async () => { throw ServerStorageDriver.deckNotSupported(); },
    update: async () => { throw ServerStorageDriver.deckNotSupported(); },
    delete: async () => { throw ServerStorageDriver.deckNotSupported(); },
  };

  readonly matches: MatchHistoryRepository = {
    list: async (profileId) => {
      const res = await this.matchApi.fetchMatches();
      return res.matches ?? [];
    },
    create: async (profileId, record) => {
      const entry = await this.matchApi.recordMatch({ ...record, profileId });
      return entry;
    },
    delete: async (profileId, id) => {
      await this.matchApi.deleteMatch(id);
    },
  };
}
