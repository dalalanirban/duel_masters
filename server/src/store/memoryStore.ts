import { randomUUID } from 'node:crypto';
import type { DuelResultRecord, Player, RankingCandidate } from '../model/types.ts';
import type { ActiveMode } from '../model/gachaTypes.ts';
import { StatsCalculator } from '../stats/statsCalculator.ts';
import { assertObjectData, type Deck, type DeckStore } from './deckStore.ts';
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

  async deleteAllForPlayer(playerId: string): Promise<boolean> {
    const before = this.results.length;
    this.results.splice(0, this.results.length, ...this.results.filter((r) => r.playerId !== playerId));
    return this.results.length !== before;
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
    avatarId: string,
    email = '',
    activeMode: ActiveMode = 'GACHA'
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
      passwordHash,
      email: email.trim(),
      favoriteCivilization: null,
      favoriteCard: null,
      activeMode
    };
    this.players.push(player);
    return player;
  }

  async findByUsername(username: string): Promise<Player | null> {
    const normalized = username.trim().toLowerCase();
    return this.players.find((p) => p.username === normalized) ?? null;
  }

  async findByEmail(email: string): Promise<Player | null> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    return this.players.find((p) => p.email.trim().toLowerCase() === normalized) ?? null;
  }

  async findById(id: string): Promise<Player | null> {
    return this.players.find((p) => p.id === id) ?? null;
  }

  async updateProfile(
    id: string,
    displayName: string,
    avatarId: string,
    favoriteCivilization: string | null,
    favoriteCard: string | null,
    email: string,
    activeMode: ActiveMode
  ): Promise<Player | null> {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const updated: Player = {
      ...this.players[idx],
      displayName,
      avatarId,
      favoriteCivilization,
      favoriteCard,
      email: email.trim(),
      activeMode
    };
    this.players[idx] = updated;
    return updated;
  }

  async updatePassword(id: string, passwordHash: string): Promise<Player | null> {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const updated: Player = { ...this.players[idx], passwordHash };
    this.players[idx] = updated;
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    this.players.splice(idx, 1);
    await this.duelResults.deleteAllForPlayer(id);
    return true;
  }

  async rankingCandidates(limit: number): Promise<RankingCandidate[]> {
    const candidates: RankingCandidate[] = [];
    for (const player of this.players) {
      const results = await this.duelResults.allForPlayer(player.id);
      if (results.length === 0) continue;
      const stats = StatsCalculator.compute(results);
      candidates.push({
        id: player.id,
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

export class InMemoryDeckStore implements DeckStore {
  private readonly decks: Deck[] = [];

  async save(playerId: string, name: string, data: unknown, mode: ActiveMode): Promise<Deck> {
    assertObjectData(data);
    const normalized = name.trim();
    const existingIdx = this.decks.findIndex(
      (d) => d.playerId === playerId && d.name.toLowerCase() === normalized.toLowerCase() && d.mode === mode
    );
    const now = new Date();
    if (existingIdx >= 0) {
      const existing = this.decks[existingIdx];
      const updated: Deck = {
        id: existing.id,
        playerId: existing.playerId,
        name: existing.name,
        data,
        mode: existing.mode,
        updatedAt: now
      };
      this.decks[existingIdx] = updated;
      return updated;
    }
    const deck: Deck = {
      id: randomUUID(),
      playerId,
      name: normalized,
      data,
      mode,
      updatedAt: now
    };
    this.decks.push(deck);
    return deck;
  }

  async list(playerId: string, mode: ActiveMode): Promise<Deck[]> {
    return this.decks
      .filter((d) => d.playerId === playerId && d.mode === mode)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async delete(playerId: string, id: string): Promise<boolean> {
    const idx = this.decks.findIndex((d) => d.id === id && d.playerId === playerId);
    if (idx < 0) return false;
    this.decks.splice(idx, 1);
    return true;
  }

  async deleteAllForPlayer(playerId: string): Promise<boolean> {
    const before = this.decks.length;
    this.decks.splice(0, this.decks.length, ...this.decks.filter((d) => d.playerId !== playerId));
    return this.decks.length !== before;
  }
}
