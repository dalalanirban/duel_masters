import type { DuelResultRecord, Player, RankingCandidate } from '../model/types.ts';

export class DuplicateUsernameError extends Error {
  constructor() {
    super('username already taken');
    this.name = 'DuplicateUsernameError';
  }
}

export interface PlayerStore {
  create(username: string, passwordHash: string, displayName: string, avatarId: string): Promise<Player>;
  findByUsername(username: string): Promise<Player | null>;
  findById(id: string): Promise<Player | null>;
  updateProfile(id: string, displayName: string, avatarId: string): Promise<Player | null>;
  rankingCandidates(limit: number): Promise<RankingCandidate[]>;
}

export interface DuelResultStore {
  add(record: DuelResultRecord): Promise<DuelResultRecord>;
  allForPlayer(playerId: string): Promise<DuelResultRecord[]>;
  listForPlayer(playerId: string, limit: number, offset: number): Promise<DuelResultRecord[]>;
  countForPlayer(playerId: string): Promise<number>;
  delete(id: string, playerId: string): Promise<boolean>;
}
