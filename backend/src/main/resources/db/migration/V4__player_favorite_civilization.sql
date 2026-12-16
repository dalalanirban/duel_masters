-- User-settable favorite preferences, kept distinct from the derived
-- `StatsCalculator` stats (which are computed from match history and returned by
-- the stats DTO). Both columns are nullable so existing rows keep "unset" until
-- the player picks a value, and both are surfaced via the profile edit form.
--
-- Idempotent: safe to re-run against an existing database.

ALTER TABLE players
    ADD COLUMN IF NOT EXISTS favorite_civilization VARCHAR(32);

ALTER TABLE players
    ADD COLUMN IF NOT EXISTS favorite_card VARCHAR(64);
