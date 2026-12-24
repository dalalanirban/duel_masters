import type { DuelResultRecord, Player, RankingCandidate } from '../model/types.ts';
import type { Deck, DeckStore } from './deckStore.ts';

export class DuplicateUsernameError extends Error {
  constructor() {
    super('username already taken');
    this.name = 'DuplicateUsernameError';
  }
}

export interface PlayerStore {
  create(
    username: string,
    passwordHash: string,
    displayName: string,
    avatarId: string,
    email?: string,
    activeMode?: import('../model/gachaTypes.ts').ActiveMode
  ): Promise<Player>;
  findByUsername(username: string): Promise<Player | null>;
  findByEmail(email: string): Promise<Player | null>;
  findById(id: string): Promise<Player | null>;
  updateProfile(
    id: string,
    displayName: string,
    avatarId: string,
    favoriteCivilization: string | null,
    favoriteCard: string | null,
    email: string,
    activeMode: import('../model/gachaTypes.ts').ActiveMode
  ): Promise<Player | null>;
  updatePassword(id: string, passwordHash: string): Promise<Player | null>;
  rankingCandidates(limit: number): Promise<RankingCandidate[]>;
  delete(id: string): Promise<boolean>;
}

export interface DuelResultStore {
  add(record: DuelResultRecord): Promise<DuelResultRecord>;
  allForPlayer(playerId: string): Promise<DuelResultRecord[]>;
  listForPlayer(playerId: string, limit: number, offset: number): Promise<DuelResultRecord[]>;
  countForPlayer(playerId: string): Promise<number>;
  delete(id: string, playerId: string): Promise<boolean>;
  deleteAllForPlayer(playerId: string): Promise<boolean>;
}

export type { Deck, DeckStore };
