-- Player email address, captured at registration and editable via the profile form.
-- Non-null with an empty-string sentinel meaning "unset", matching the display_name
-- fallback convention. Kept distinct from the derived stats.
--
-- Idempotent: safe to re-run against an existing database.

ALTER TABLE players
    ADD COLUMN IF NOT EXISTS email VARCHAR(255) NOT NULL DEFAULT '';
