-- Player profile columns + duel result history (stats, match history, rankings).
-- Idempotent: safe to re-run against an existing database.

ALTER TABLE players ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS display_name VARCHAR(64);
ALTER TABLE players ADD COLUMN IF NOT EXISTS avatar_id VARCHAR(32) NOT NULL DEFAULT 'duelist';
ALTER TABLE players ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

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
CREATE INDEX IF NOT EXISTS idx_duel_results_player_created ON duel_results (player_id, created_at DESC);