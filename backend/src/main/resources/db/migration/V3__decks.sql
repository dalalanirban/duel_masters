-- Profile-scoped deck persistence.
-- Decks are JSON blobs owned by a player; scoped by player_id with an
-- (player_id, name) uniqueness guard so a named deck upserts cleanly.
-- Idempotent: safe to re-run against an existing database.

CREATE TABLE IF NOT EXISTS decks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name VARCHAR(128) NOT NULL,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (player_id, name)
);
CREATE INDEX IF NOT EXISTS idx_decks_player ON decks (player_id, updated_at DESC);
