# Player Profiles & Accounts — Design Spec

Date: 2026-12-09
Status: Approved (user delegated all design decisions: "Build on decisions whatever you see best. Implement end to end.")

## Intent & Why

The game currently has no player identity: decks, match history, and settings live only in
browser localStorage, and matches are recorded anonymously against the AI. The roadmap calls
for "PostgreSQL-backed player accounts and rankings". This spec adds that system:
registration/login with backend authentication, persistent player profiles (name, avatar,
stats, win/loss record, favorite civilization), server-synced duel results, and a public
rankings leaderboard.

## Goals

- Players can register and log in against the Ktor backend (PostgreSQL).
- A profile shows: display name, avatar, username, join date, games played, wins, losses,
  win rate, favorite civilization, current win streak.
- Duel results from the Battle Arena sync to the server for logged-in players.
- Players can edit display name and avatar.
- A public rankings leaderboard (top 50) and public player profiles.
- Guests keep the existing fully-local experience (no regressions).

## Non-Goals / Anti-Goals

- No email verification, password reset, OAuth, or account deletion UI (future work).
- No online PvP — the existing skeleton `matches` table (player_one/player_two) is for
  future matchmaking and stays untouched.
- No file uploads for avatars — presets only (avoids storage/abuse surface).
- No migration/merge of pre-existing local match history into a new account (future work;
  documented as such).
- Android app: out of scope for this pass (skeleton; web-first strategy).

## Constraints

- Ktor 3.0.3, Kotlin 2.0.21, JVM 17; Flyway migrations; raw JDBC via HikariCP
  (existing pattern — no ORM introduced).
- React 18 + TypeScript + Vite 6; tests via `node --test "web/src/**/*.test.mjs"`
  (Node type-stripping imports `.ts` directly); `tsc && vite build` must pass.
- Backend tests must run without PostgreSQL: pure-logic unit tests + route tests on
  ktor `testApplication` with in-memory stores. DB-backed integration tests are
  env-guarded and skipped when no database is configured.
- No new heavyweight dependencies. Crypto uses the JDK only (PBKDF2, HMAC).

## Approaches Considered

1. **Ktor auth plugins + JWT library** (`ktor-server-auth-jwt`): idiomatic but adds
   dependency surface and indirection for a small token need. Rejected.
2. **Hand-rolled HS256 JWT + JDK PBKDF2 + explicit auth helper**: ~100 lines total, zero
   new crypto dependencies, fully unit-testable, standard algorithms (no rolled-your-own
   crypto). **Chosen.**
3. **Server-side sessions with cookies**: stateful, CSRF surface, awkward for a
   token-based web client. Rejected.

Storage: raw JDBC (existing `DatabaseFactory.connection()` pattern) over Exposed/ORM.
Rankings/stats aggregation lives in pure Kotlin functions over fetched rows, shared by
production (JDBC store) and tests (in-memory store) so the two cannot diverge.

## Data Model (Flyway `V2__player_profiles.sql`)

- `players` gains: `password_hash TEXT NULL`, `display_name VARCHAR(64) NULL`,
  `avatar_id VARCHAR(32) NOT NULL DEFAULT 'duelist'`, `updated_at TIMESTAMPTZ NULL`.
  Usernames are normalized to lowercase on write; login is case-insensitive.
- New table `duel_results`:

| column | type | notes |
|---|---|---|
| id | UUID PK | `gen_random_uuid()` |
| player_id | UUID FK → players(id) ON DELETE CASCADE | |
| result | VARCHAR(8) | CHECK IN ('win','loss') |
| player_deck_name | VARCHAR(128) | default '' |
| opponent_deck_name | VARCHAR(128) | default '' |
| primary_civilization | VARCHAR(16) NULL | client-derived from deck |
| turns | INTEGER | default 0 |
| player_shields_left | INTEGER | default 0 |
| opponent_shields_left | INTEGER | default 0 |
| created_at | TIMESTAMPTZ | default NOW() |

Index: `(player_id, created_at DESC)`.

## Security Decisions

- **Passwords**: PBKDF2-HMAC-SHA256, 16-byte random salt, stored as
  `pbkdf2$sha256$<iterations>$<b64 salt>$<b64 hash>`; constant-time compare via
  `MessageDigest.isEqual`. Iterations from `PBKDF2_ITERATIONS` env, default 310000.
  Password length validated 8–128.
- **Tokens**: HS256 JWT, claims `sub` (player id), `usr` (username), `iat`, `exp`
  (7 days). Secret from `JWT_SECRET` env; when unset, a random 32-byte secret is
  generated per boot with a logged warning (dev convenience; no secret committed).
- **Transport/auth**: `Authorization: Bearer <token>` on protected routes; explicit
  helper returns 401 `{error:{code,message}}` on missing/invalid/expired tokens.
- **CORS**: `ktor-server-cors`, allowed origins from `CORS_ALLOWED_ORIGINS` env
  (default `http://localhost:3000,http://localhost:5173,http://localhost:4173`),
  methods GET/POST/PUT/DELETE/OPTIONS, headers `Authorization` + `Content-Type`.
  Vite dev server also proxies `/api` → `http://localhost:8080` (same-origin in dev).
- **Validation**: username `^[A-Za-z0-9_]{3,32}$` (lowercased for storage/uniqueness),
  display name trimmed 1–32 chars, avatarId must be one of the preset ids (server list).
- Errors are uniform: `{ "error": { "code": "...", "message": "..." } }` with proper
  HTTP status (400 validation, 401 auth, 404 not found, 409 conflict, 500 internal).

## API Surface

| Method & path | Auth | Body / query | Success |
|---|---|---|---|
| POST /api/auth/register | – | {username, password, displayName?, avatarId?} | 201 {token, player} |
| POST /api/auth/login | – | {username, password} | 200 {token, player} |
| GET /api/auth/me | Bearer | – | 200 {player, stats} |
| PUT /api/me/profile | Bearer | {displayName?, avatarId?} | 200 {player} |
| GET /api/me/stats | Bearer | – | 200 {stats} |
| GET /api/me/matches | Bearer | ?limit=&offset= | 200 {matches, total} |
| POST /api/me/matches | Bearer | {result, playerDeckName, opponentDeckName, turns, playerShieldsLeft, opponentShieldsLeft, primaryCivilization?} | 201 {match} |
| DELETE /api/me/matches/{id} | Bearer | – | 204 |
| GET /api/players/{username} | – | – | 200 {player, stats} (public) |
| GET /api/rankings | – | ?limit= (default 50, max 100) | 200 {rankings} |

DTOs:
- `player`: {id, username, displayName, avatarId, createdAt}
- `stats`: {games, wins, losses, winRate (0–1, 3 decimals), favoriteCivilization (nullable), currentStreak}
- `match`: {id, result, playerDeckName, opponentDeckName, primaryCivilization?, turns, playerShieldsLeft, opponentShieldsLeft, createdAt}
- `ranking entry`: {rank, username, displayName, avatarId, games, wins, losses, winRate}

Semantics (pure, unit-tested):
- **favoriteCivilization**: civilization with the most *wins* among wins that have a
  `primary_civilization`; tie → lexicographic order; null when no wins have one.
- **currentStreak**: consecutive wins counting back from the newest result; 0 when the
  newest result is a loss or there are none.
- **winRate**: wins/games, rounded to 3 decimals; 0 when games = 0.
- **rankings**: players with ≥1 result, ordered wins DESC, winRate DESC, createdAt ASC.

## Web UX

- New **Profile** tab (4th nav pill; short label "Profile"; `?tab=profile` deep link).
  - Guest: hero with sign-in/register CTA + local (localStorage) stats from existing
    match history, clearly labeled as local.
  - Authed: profile card (avatar, display name, @username, joined date), stats grid,
    edit mode (display name + avatar picker), server-synced match list, sign-out.
  - Sub-view toggle: **My Profile | Rankings** (leaderboard table; top 3 accented;
    current user highlighted).
- `AuthModal`: Login/Register tabs, inline validation errors matching server codes.
- Header: avatar+name chip when authed (click → Profile tab); "Sign in" button when guest.
- **Match sync**: when a duel finishes and the player is authed, DuelArena additionally
  POSTs the result to `/api/me/matches` (fire-and-forget; local record unchanged;
  failure logs a warning, never blocks play). Primary civilization derived from the
  player's deck (most cards; tie → fixed civ order).
- `useAuth` context: {user, stats, status, login, register, logout, updateProfile,
  refresh}; token persisted at `dm_auth_token_v1`; rehydrates via GET /api/auth/me on
  boot; clears token on 401.
- Avatar presets (id → lucide icon + color): `duelist` (Swords, amber, default),
  `fire` (Flame, red), `water` (Droplets, sky), `nature` (Leaf, emerald),
  `light` (Sun, yellow), `darkness` (Moon, violet), `crown` (Crown, amber).

## Testing Strategy

- Backend: unit tests for PasswordHasher, JwtService, validation, StatsCalculator;
  route tests via `testApplication` + in-memory `PlayerStore`/`DuelResultStore`
  implementations covering auth, profile edit, match recording/listing/deletion,
  rankings, public profile, error shapes. DB integration test env-guarded.
- Web: `node --test` for apiClient (mocked fetch: happy paths, 401, error shape,
  token attachment), avatar presets, primary-civilization helper, token storage
  helpers; `tsc && vite build`; full existing sweep must stay green.

## Rollout Notes

- `backend/.env.example` gains JWT_SECRET, PBKDF2_ITERATIONS, CORS_ALLOWED_ORIGINS.
- README roadmap: "PostgreSQL-backed player accounts and rankings" → done (accounts,
  profiles, results sync, rankings; PvP matchmaking still open).