import type { Pool } from 'pg';
import type { ActiveMode } from '../model/gachaTypes.ts';

/**
 * Server-side mirror of `server/src/model/gachaTypes.ts` `PlayerProfile` minus
 * the pure domain logic. A single row per player is the single source of truth
 * for gacha state: active mode, one-time starter-bonus flag, and the 2/day
 * free-pack window. See issue #88: "Wire Starter Claim & Pack Opening
 * Persistence Flow".
 */
export interface GachaProfile {
  playerId: string;
  activeMode: ActiveMode;
  starterBonusClaimed: boolean;
  dailyPacksUsed: number;
  lastPackDate: string;
}

/**
 * Server-side mirror of `GachaCollection`: owned card counts keyed by canonical
 * card id. Absent keys mean 0 owned. See issue #81.
 */
export interface GachaCollection {
  playerId: string;
  ownedCards: Record<string, number>;
}

export interface GachaStore {
  /** Load the player's gacha profile. Missing rows resolve to a fresh default. */
  loadProfile(playerId: string): Promise<GachaProfile | null>;
  /** Persist the player's gacha profile. */
  saveProfile(profile: GachaProfile): Promise<void>;
  /** Load the player's gacha collection. Missing rows resolve to an empty collection. */
  loadCollection(playerId: string): Promise<GachaCollection | null>;
  /** Persist the player's gacha collection. */
  saveCollection(collection: GachaCollection): Promise<void>;
  /** Delete the player's gacha row (full wipe). */
  deletePlayer(playerId: string): Promise<boolean>;
}

/**
 * In-memory gacha store used when `IN_MEMORY_STORE` is enabled or no PostgreSQL
 * is configured. Mirrors the `PgGachaStore` shape so route behaviour is
 * identical across backends.
 */
export class InMemoryGachaStore implements GachaStore {
  private readonly profiles = new Map<string, GachaProfile>();
  private readonly collections = new Map<string, GachaCollection>();

  async loadProfile(playerId: string): Promise<GachaProfile | null> {
    return this.profiles.get(playerId) ?? null;
  }

  async saveProfile(profile: GachaProfile): Promise<void> {
    this.profiles.set(profile.playerId, profile);
  }

  async loadCollection(playerId: string): Promise<GachaCollection | null> {
    return this.collections.get(playerId) ?? null;
  }

  async saveCollection(collection: GachaCollection): Promise<void> {
    this.collections.set(collection.playerId, collection);
  }

  async deletePlayer(playerId: string): Promise<boolean> {
    const profileGone = this.profiles.delete(playerId);
    this.collections.delete(playerId);
    return profileGone;
  }
}

/**
 * PostgreSQL-backed gacha store. Reads and writes the `gacha` table created by
 * `ensureSchema`. See issue #88.
 */
export class PgGachaStore implements GachaStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async loadProfile(playerId: string): Promise<GachaProfile | null> {
    const res = await this.pool.query(
      `SELECT player_id, active_mode, starter_bonus_claimed, daily_packs_used, last_pack_date
       FROM gacha WHERE player_id = $1::uuid`,
      [playerId]
    );
    if (res.rows.length === 0) return null;
    return mapProfileRow(res.rows[0]);
  }

  async saveProfile(profile: GachaProfile): Promise<void> {
    await this.pool.query(
      `INSERT INTO gacha (player_id, active_mode, starter_bonus_claimed, daily_packs_used, last_pack_date, owned_cards)
       VALUES ($1::uuid, $2, $3, $4, $5, '{}'::jsonb)
       ON CONFLICT (player_id) DO UPDATE
         SET active_mode = EXCLUDED.active_mode,
             starter_bonus_claimed = EXCLUDED.starter_bonus_claimed,
             daily_packs_used = EXCLUDED.daily_packs_used,
             last_pack_date = EXCLUDED.last_pack_date,
             updated_at = NOW()`,
      [
        profile.playerId,
        profile.activeMode,
        profile.starterBonusClaimed,
        profile.dailyPacksUsed,
        profile.lastPackDate,
      ]
    );
  }

  async loadCollection(playerId: string): Promise<GachaCollection | null> {
    const res = await this.pool.query(
      `SELECT player_id, owned_cards
       FROM gacha WHERE player_id = $1::uuid`,
      [playerId]
    );
    if (res.rows.length === 0) return null;
    return mapCollectionRow(res.rows[0]);
  }

  async saveCollection(collection: GachaCollection): Promise<void> {
    await this.pool.query(
      `INSERT INTO gacha (player_id, active_mode, starter_bonus_claimed, daily_packs_used, last_pack_date, owned_cards)
       VALUES ($1::uuid, 'GACHA', false, 0, '', $2::jsonb)
       ON CONFLICT (player_id) DO UPDATE
         SET owned_cards = EXCLUDED.owned_cards,
             updated_at = NOW()`,
      [collection.playerId, JSON.stringify(collection.ownedCards)]
    );
  }

  async deletePlayer(playerId: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM gacha WHERE player_id = $1::uuid', [playerId]);
    return (res.rowCount ?? 0) > 0;
  }
}

function mapProfileRow(row: Record<string, unknown>): GachaProfile {
  return {
    playerId: String(row.player_id),
    activeMode: (row.active_mode ?? 'GACHA') as ActiveMode,
    starterBonusClaimed: Boolean(row.starter_bonus_claimed),
    dailyPacksUsed: Number(row.daily_packs_used ?? 0),
    lastPackDate: String(row.last_pack_date ?? '')
  };
}

function mapCollectionRow(row: Record<string, unknown>): GachaCollection {
  const ownedCards = row.owned_cards && typeof row.owned_cards === 'object'
    ? (row.owned_cards as Record<string, number>)
    : {};
  return {
    playerId: String(row.player_id),
    ownedCards
  };
}
