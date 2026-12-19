import type { Pool } from 'pg';

/**
 * Idempotent schema setup matching Kotlin Flyway V1 + V2 migrations plus
 * additive `pvp_rooms` storage for Node PvP Phase 2.
 * Never alters Flyway metadata tables (`flyway_schema_history`).
 */
export async function ensureSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS players (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username VARCHAR(32) NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      password_hash TEXT,
      display_name VARCHAR(64),
      avatar_id VARCHAR(32) NOT NULL DEFAULT 'duelist',
      updated_at TIMESTAMPTZ
    );

    ALTER TABLE players ADD COLUMN IF NOT EXISTS password_hash TEXT;
    ALTER TABLE players ADD COLUMN IF NOT EXISTS display_name VARCHAR(64);
    ALTER TABLE players ADD COLUMN IF NOT EXISTS avatar_id VARCHAR(32) NOT NULL DEFAULT 'duelist';
    ALTER TABLE players ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
    ALTER TABLE players ADD COLUMN IF NOT EXISTS favorite_civilization VARCHAR(32);
    ALTER TABLE players ADD COLUMN IF NOT EXISTS favorite_card VARCHAR(64);
    ALTER TABLE players ADD COLUMN IF NOT EXISTS email VARCHAR(255) NOT NULL DEFAULT '';
    ALTER TABLE players ADD COLUMN IF NOT EXISTS active_mode VARCHAR(16) NOT NULL DEFAULT 'GACHA';

    CREATE TABLE IF NOT EXISTS duel_results (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      result VARCHAR(8) NOT NULL CHECK (result IN ('win','loss')),
      player_deck_name VARCHAR(128) NOT NULL DEFAULT '',
      opponent_deck_name VARCHAR(128) NOT NULL DEFAULT '',
      primary_civilization VARCHAR(16),
      turns INT NOT NULL DEFAULT 0,
      player_shields_left INT NOT NULL DEFAULT 0,
      opponent_shields_left INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_duel_results_player_created
      ON duel_results (player_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS decks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      name VARCHAR(128) NOT NULL,
      data JSONB NOT NULL,
      mode VARCHAR(16) NOT NULL DEFAULT 'GACHA',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (player_id, name, mode)
    );

    CREATE INDEX IF NOT EXISTS idx_decks_player_id
      ON decks (player_id);

    CREATE TABLE IF NOT EXISTS pvp_rooms (
      code VARCHAR(16) PRIMARY KEY,
      status VARCHAR(24) NOT NULL,
      seq INT NOT NULL DEFAULT 0,
      room_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_pvp_rooms_updated_at
      ON pvp_rooms (updated_at DESC);

    CREATE TABLE IF NOT EXISTS gacha (
      player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      active_mode VARCHAR(16) NOT NULL DEFAULT 'GACHA',
      starter_bonus_claimed BOOLEAN NOT NULL DEFAULT false,
      daily_packs_used INT NOT NULL DEFAULT 0,
      last_pack_date VARCHAR(10) NOT NULL DEFAULT '',
      owned_cards JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
