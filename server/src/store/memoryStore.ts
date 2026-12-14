import { randomUUID } from 'node:crypto';
import type { DuelResultRecord, Player, RankingCandidate } from '../model/types.ts';
import { StatsCalculator } from '../stats/statsCalculator.ts';
import { DuplicateUsernameError, type DuelResultStore, type PlayerStore } from './types.ts';

export class InMemoryDuelResultStore implements DuelResultStore {
  private readonly results: DuelResultRecord[] = [];

  async add(record: DuelResultRecord): Promise<DuelResultRecord> {
    this.results.push(record);
    return record;
  }

  async allForPlayer(playerId: string): Promise<DuelResultRecord[]> {
    return this.results
      .filter((r) => r.playerId === playerId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async listForPlayer(playerId: string, limit: number, offset: number): Promise<DuelResultRecord[]> {
    const all = await this.allForPlayer(playerId);
    return all.slice(offset, offset + limit);
  }

  async countForPlayer(playerId: string): Promise<number> {
    let count = 0;
    for (const r of this.results) {
      if (r.playerId === playerId) count += 1;
    }
    return count;
  }

  async delete(id: string, playerId: string): Promise<boolean> {
    const idx = this.results.findIndex((r) => r.id === id && r.playerId === playerId);
    if (idx < 0) return false;
    this.results.splice(idx, 1);
    return true;
  }
}

export class InMemoryPlayerStore implements PlayerStore {
  private readonly players: Player[] = [];
  private readonly duelResults: DuelResultStore;

  constructor(duelResults: DuelResultStore = new InMemoryDuelResultStore()) {
    this.duelResults = duelResults;
  }

  async create(
    username: string,
    passwordHash: string,
    displayName: string,
    avatarId: string
  ): Promise<Player> {
    const normalized = username.trim().toLowerCase();
    if (this.players.some((p) => p.username === normalized)) {
      throw new DuplicateUsernameError();
    }
    const player: Player = {
      id: randomUUID(),
      username: normalized,
      displayName,
      avatarId,
      createdAt: new Date(),
      passwordHash
    };
    this.players.push(player);
    return player;
  }

  async findByUsername(username: string): Promise<Player | null> {
    const normalized = username.trim().toLowerCase();
    return this.players.find((p) => p.username === normalized) ?? null;
  }

  async findById(id: string): Promise<Player | null> {
    return this.players.find((p) => p.id === id) ?? null;
  }

  async updateProfile(id: string, displayName: string, avatarId: string): Promise<Player | null> {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const updated: Player = {
      ...this.players[idx],
      displayName,
      avatarId
    };
    this.players[idx] = updated;
    return updated;
  }

  async rankingCandidates(limit: number): Promise<RankingCandidate[]> {
    const candidates: RankingCandidate[] = [];
    for (const player of this.players) {
      const results = await this.duelResults.allForPlayer(player.id);
      if (results.length === 0) continue;
      const stats = StatsCalculator.compute(results);
      candidates.push({
        username: player.username,
        displayName: player.displayName,
        avatarId: player.avatarId,
        games: stats.games,
        wins: stats.wins,
        losses: stats.losses,
        createdAt: player.createdAt
      });
    }
    candidates.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      const rateDiff =
        StatsCalculator.roundRate(b.wins, b.games) - StatsCalculator.roundRate(a.wins, a.games);
      if (rateDiff !== 0) return rateDiff > 0 ? 1 : -1;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
    return candidates.slice(0, limit);
  }
}
