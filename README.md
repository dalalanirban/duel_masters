# Duel Masters Game (Android)

A Duel Masters card game for Android with local and online multiplayer support.

## Stack

| Layer | Technology |
|-------|------------|
| **Android UI** | Kotlin, Jetpack Compose, Material 3 |
| **Local storage** | Room Database |
| **Backend** | Node.js, TypeScript, PostgreSQL |
| **Online database** | PostgreSQL |

## Project structure

```
duel-masters-game-android/
├── app/          # Android client (Compose + Room)
├── server/       # Node.js server for online multiplayer
└── docs/         # Architecture and setup notes
```

## Getting started — step by step

This guide walks a complete beginner through running the **web game** (Card Explorer, Deck Builder, AI Duel Arena) together with its **player-profile backend**. Commands are shown for Windows PowerShell (verified on Windows 11); macOS/Linux equivalents are noted wherever a command differs.

### What you'll be running

| Piece | What it is | Where it runs |
|-------|-----------|---------------|
| **Web app** (`web/`) | The game itself: card explorer, deck builder, duels vs AI, player profiles | Your browser, served at http://localhost:3000 |
| **Backend** (`server/`) | Node.js REST API for accounts, profiles, match history & rankings, backed by PostgreSQL | Your machine, at http://localhost:10000 |
| **Android app** (`app/`) | Still in development. Once complete it will ship as downloadable **APK releases**, so no Android Studio setup is needed for now. | — |

### Step 0 — Install the tools

Install these four things, in this order. After each install, open a **new** terminal window so the commands below can find them.

1. **Git** (downloads the code) → https://git-scm.com/downloads — accept the defaults.
   - Verify: `git --version` prints something like `git version 2.x`.
2. **JDK 17 or newer** (runs the backend and Gradle) → https://adoptium.net — pick **JDK 17** (or 21), Windows x64, `.msi` installer, accept all defaults (it configures `JAVA_HOME` for you).
   - Verify: `java -version` prints `openjdk version "17..."` or newer. If it already does, skip this install.
3. **Node.js 20 LTS or newer** (runs the web app's tooling) → https://nodejs.org — pick the **LTS** `.msi` installer, accept defaults.
   - Verify: `node --version` prints `v20...` or newer.
4. **PostgreSQL 16** (the game's database) — choose **one**:
   - **Docker Desktop (recommended, no installer fuss):** https://www.docker.com/products/docker-desktop/ — install, launch it once, then use *Option A* in Step 2.
   - **Native install:** https://www.postgresql.org/download/windows/ — run the installer, keep the default port `5432`, and **remember the password you set for the `postgres` user** (you'll need it in Step 3). Use *Option B* in Step 2.

You do **not** need to install Gradle separately — the repository bundles the Gradle wrapper (`gradlew.bat`). You do **not** need Android Studio unless you want to build the Android app from source.

### Step 1 — Get the code

```powershell
git clone https://github.com/dalalanirban/duel_masters.git
cd duel_masters
```

(If you already have the repository downloaded, just `cd` into its folder. Every command below runs **from the repository root** unless stated otherwise.)

### Step 2 — Start PostgreSQL

The backend needs a database called `duel_masters`.

**Option A — Docker (recommended):**

```powershell
docker run --name duel-masters-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=duel_masters -p 5432:5432 -d postgres:16
```

This creates the database **and** the `postgres`/`postgres` login that the backend's default settings expect. Verify with `docker ps` — you should see `duel-masters-db` listed as *Up*. On later days, start it again with `docker start duel-masters-db`.

**Option B — native PostgreSQL:**

Create the database once:

```powershell
psql -U postgres -c "CREATE DATABASE duel_masters;"
```

It will ask for the `postgres` password you set during installation. (`psql` lives in the PostgreSQL `bin` folder; if PowerShell can't find it, use **pgAdmin** instead — it ships with the installer: connect, right-click *Databases* → *Create* → *Database* → name it `duel_masters`.) Verify the server is running: the PostgreSQL service should be active (check *Services* for `postgresql-*`, or just proceed — Step 4 will tell you if it isn't).

### Step 3 — Configure the backend

The backend reads its settings from `server/.env`. Copy the template, then open the copy in any text editor (Notepad is fine):

```powershell
Copy-Item server\.env.example server\.env    # macOS/Linux: cp server/.env.example server/.env
notepad server\.env
```

What to check in the file:

| Setting | Usually leave as-is… | …change it when |
|---------|----------------------|-----------------|
| `DATABASE_URL` | you're using the local database from Step 2 | your PostgreSQL runs on another machine/port |
| `DATABASE_USER`, `DATABASE_PASSWORD` | you used Docker (Option A), or your native `postgres` password is also `postgres` | your native install uses a different password — **this is the #1 cause of backend startup failures** |
| `JWT_SECRET` | — | set a long random string **now**; without it, every login is invalidated whenever the backend restarts |
| `SERVER_PORT`, `PBKDF2_ITERATIONS`, `CORS_ALLOWED_ORIGINS` | almost always | only if you know why |

Real OS environment variables always take precedence over the file, so Docker/CI deployments can skip `.env` entirely. `server/.env` is git-ignored — your passwords never get committed.

### Step 4 — Run the backend

```powershell
cd server
npm.cmd install
npm.cmd run build
node dist/server.mjs     # macOS/Linux: node dist/server.mjs
```

- **The first run is slow** (several minutes): npm downloads all dependencies. Later runs take seconds. Keep internet connected.
- **Leave this terminal open** — it *is* the server. Open a **second** terminal for the web app.
- **Success looks like:** Flyway applying migrations `V1` and `V2`, then the server reporting it listens on port `10000`.
- **Verify:** open http://localhost:10000/api/rankings in your browser — you should see JSON like `{"rankings":[]}`.

If the backend crashes instead, the console prints exactly why — match it against the Troubleshooting table below.

### Step 5 — Run the web app

In the second terminal, from the repository root:

```powershell
npm.cmd --prefix web install     # first time only (~1-2 minutes)
npm.cmd --prefix web run dev
```

Then open **http://localhost:3000** — you should see the Card Explorer with 900 cards.

Why `npm.cmd` instead of `npm`? On some Windows setups PowerShell blocks npm's script wrapper; see Troubleshooting. On macOS/Linux plain `npm` works.

The dev server automatically forwards every `/api/*` call to the backend on port 10000 — no other configuration needed.

### Step 6 — Test it end to end

1. **Sign in / create an account.** On first visit the app opens a full-screen register/login page (no guest entry) — choose a username (3–32 letters/digits/underscores), a password (8+ characters), an optional display name, an avatar, and a mandatory email address → submit. The header chip should then show your avatar and name.
2. **Win a duel.** Card Explorer → pick a deck (preset decks are ready-made) → Duel Arena → play until someone wins. While signed in, the finished duel uploads to your server profile automatically.
3. **Check your profile.** Open the **Player Profile** tab: it leads with your identity (avatar, display name, `@username`, member-since) and an inline **Edit profile** form for your display name, avatar/logo, and email address, your server stats grid, and a clearly-labeled **Server Duels History** subsection with your just-played duels. Try **Edit** to change your display name or avatar/logo.
4. **Deep link.** Visit http://localhost:3000/?tab=profile directly — the profile tab should open.
5. **Rankings.** Open the site in a private/incognito window, register a second account, win a duel there, then check the **Rankings** panel on either profile — both players appear, ordered by wins, then win rate, then oldest account first.
6. **Log out.** The header chip returns to "Sign in"; new duels still record locally but stop syncing to the server.

**Optional — poke the API directly (PowerShell):**

```powershell
$body = @{ username = 'tester1'; password = 'password123'; displayName = 'Tester'; avatarId = 'fire' } | ConvertTo-Json
$reg = Invoke-RestMethod -Uri http://localhost:10000/api/auth/register -Method Post -Body $body -ContentType 'application/json'
$reg.token    # your JWT
Invoke-RestMethod -Uri http://localhost:10000/api/auth/me -Headers @{ Authorization = "Bearer $($reg.token)" }
Invoke-RestMethod -Uri http://localhost:10000/api/rankings
```

### Step 7 — Run the automated checks (optional)

| What | Command (from repo root) | Expected |
|------|--------------------------|----------|
| Backend type-check + build | `npm.cmd --prefix server run build` | `✓ built in ...` with no `error TS` lines |
| Web test sweep | `node --test "web/src/**/*.test.mjs"` | `2,217` pass / `0` fail |
| Type-check + production build | `npm.cmd --prefix web run build` | `✓ built in ...` with no `error TS` lines |

### Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `npm : File ...npm.ps1 cannot be loaded because running scripts is disabled` | PowerShell execution policy blocks npm's wrapper script | Use `npm.cmd` instead of `npm` (as shown above), or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once |
| `'npm' is not recognized` | Node.js not installed, or terminal opened before installing | Install Node.js LTS, then open a **new** terminal |
| `'java' is not recognized`, or Gradle complains about Java | JDK not installed | Install Temurin JDK 17+, open a new terminal, re-check `java -version` |
| Backend exits with `Connection to localhost:5432 refused` | PostgreSQL isn't running | Native: start the `postgresql-*` service. Docker: `docker start duel-masters-db` |
| Backend exits with `database "duel_masters" does not exist` | Database not created | Do Step 2 — Option A creates it automatically; Option B needs the `CREATE DATABASE` command |
| Backend exits with `password authentication failed for user "postgres"` | `.env` credentials don't match your PostgreSQL | Fix `DATABASE_USER`/`DATABASE_PASSWORD` in `server/.env` |
| `Port 10000 is already in use` | Another app occupies the port | Close it, or set `SERVER_PORT` in `.env` — and update the proxy target in `web/vite.config.ts` to match |
| Sign-up/sign-in fails with a network error in the browser | Backend isn't running | Complete Step 4 first — the web app proxies `/api` to it |
| You're logged out every time the backend restarts | `JWT_SECRET` unset → random secret per boot | Set a long random `JWT_SECRET` in `server/.env` |
| First `gradlew` run takes many minutes | Gradle + dependencies downloading | Normal, happens once — keep internet connected |
| Web app opens on a port other than 3000 | Port 3000 busy | Vite picks the next free port; use the URL printed in the terminal |

## Web Application (Card Explorer, Deck Builder & AI Duel Arena)

A modern web application built with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **`motion` (`motion/react` strict `LazyMotion`)**, lazy-loaded **Three.js (`WebGL2` / `THREE.GLSL3`)**, and zero-dependency **Web Audio API** synthesis, powered by a modular pure-TypeScript Duel Masters rules engine.

```bash
cd web
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

- **900 Cards across 12 Sets (DM-01 through DM-12)** with localized scan assets, Search, and multi-filter Explorer (Civilization, Cost, Power, Type, Race, Keywords).
- **Tournament Deck Builder:** Strict 40-card limit, 4-copy rule, Mana Curve, Civilization breakdown, and ready-made dual-civ/mechanics preset decks.
- **Full Rules Engine & Battle Arena v2 (`Lite` + `Anime Drama`):**
  - **Ref-Backed Async Presentation Queue:** Decouples canonical `step()` state from sequenced UI beats (`DRAW`, `CHARGE_MANA`, `SUMMON_CREATURE`, `CAST_SPELL`, `EVOLVE`, `DECLARE_ATTACK`, `BLOCK`, `SHIELD_BROKEN`, `SHIELD_TRIGGER`, `CREATURE_DESTROYED`, `GAME_OVER`), supporting `Space` / click fast-forward without click-through and `0ms` instant mana tapping.
  - **Dual Visual Modes:** Auto-selects **Lite** on narrow mobile (`< 1024px`), `prefers-reduced-motion`, or missing WebGL2 (**0 bytes** of `vendor-three` fetched) and **Anime Drama** on desktop WebGL2 (`THREE.GLSL3` summoning portals, energy beams, 3D Fresnel shield shatters, damped `trauma^2` viewport shake, and real-artwork diagonal speed-line Cut-Ins with automatic `webglcontextlost` Lite fallback). Toggle mid-turn via the top utility corner pill.
  - **Procedural Web Audio Engine:** Zero-asset synthesizer with 5 civilization timbre signatures, pre-baked hall reverb, dynamics compressor limiter, staggered multi-break cues, `visibilitychange` suspend/resume, Mute, and squared-curve volume persistence.
  - **Ergonomic Desktop & Mobile (`390px`) Controls:** Compact corner utility pill, collapsible desktop Inspector (`w-72`) with a random-by-default AI opponent deck selector (`Random` rotation + manual dropdown override) and Duel Log rails (`#N` + high-severity unread badge + `L` / `Escape` shortcuts), Midline Phase CTA anchor, collapsible auto-expanding mobile Mana Strip with drag-to-tap, tap-to-select hand actions, ornate SVG `CardBack` art, and timer-safe `Peek Board` interrupt modals.
- **Simulation-Backed Master AI & Verification Suites:**
  - **Master AI (`web/src/engine/ai/`):** Anti-cheat hidden-info masking (`maskHiddenInfo.ts`), joint charge-to-main beam search with pass-baseline rejection (`aiPlanner.ts`), lethal & crack-back combat solver (`aiCombat.ts`), and card/board evaluator (`aiEvaluator.ts`), achieving a **76.0% (`38-12`)** mirrored win rate against the legacy heuristic baseline (`avg 3.22ms` latency).
  - Full Test Sweep (`2,217` tests / `679` suites across engine, AI tactical contracts, data, presentation, audio, VFX, utils, and UI seam contracts covering DM-01–DM-12 Sweeps #1–#4): `node --test "web/src/**/*.test.mjs"`
  - Mirrored 50-Game AI Benchmark: `node scripts/benchmark_ai.mjs`
  - Strict 890-Unique-Card Effect Audit (`LIKELY_MISSING: 0`): `node scripts/audit_card_effects.mjs --strict`
  - TypeScript & Production Build (isolated `vendor-three` split): `npm --prefix web run build`

## Player Profiles

Signed-in duelist accounts backed by the Node.js/PostgreSQL backend (`server/`): register & login (hand-rolled HS256 JWT + PBKDF2-HMAC-SHA256 password hashing), a profile page with avatar presets, win/loss record, win rate, current streak, and favorite civilization, server-side match history, public profiles, and a global rankings board.

### Running the profile backend

The backend reads its configuration from `server/.env` (template: `server/.env.example`); real OS environment variables always take precedence over file values:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD` | PostgreSQL connection; Flyway migrations (`V1`, `V2`) run automatically on boot |
| `JWT_SECRET` | HS256 signing secret. If unset, a random per-boot secret is generated and every token expires on restart — always set this in production |
| `PBKDF2_ITERATIONS` | Password-hashing work factor (default `310000`) |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the profile API (defaults: `http://localhost:3000,http://localhost:5173,http://localhost:4173`) |

Start the server with `cd server && node dist/server.mjs` (after `npm --prefix server run build`) — it listens on `http://localhost:10000`.

### Connecting the web app

- **Development:** `npm run dev` proxies every `/api/*` request to `http://localhost:8080` (configured in `web/vite.config.ts`), so no CORS setup or extra configuration is needed.
- **Production builds:** set `VITE_API_BASE_URL` at build time when the API is not served from the same origin as the web app (defaults to `/api`).

Finished duels are synced to the server profile history while signed in (fire-and-forget; the local match history stays the source of truth). Previously stored local match history is **not** migrated to the server — only new duels are synced; migrating local history is future work.

## Gacha Mode & Card Catalogue Types

The core domain types that power the gacha and tournament game modes live in `web/src/types/` and are mirrored as backend state models in `server/src/model/`:

- **Mode & catalogue types** (`web/src/types/catalogue.ts`, `web/src/types/card.ts`) — `GameMode` (`GACHA` | `STANDARD`), the twelve physical set IDs `DM-01` through `DM-12`, rarity tiers, and the base `Card` contract (id, set id, rarity). These compile with zero runtime or business-logic dependencies so they are safe to import from both the web app and the Node backend. *(Issue #80 — implemented)*
- **Player-mode / gacha backend models** (`server/src/model/gachaTypes.ts`) — `PlayerProfile` (active mode, one-time starter-bonus-claimed flag, and a 2-per-day free-pack counter), `GachaCollection` (owned card counts per card id), `PackResult` (a 10-card pack opening), and a discriminated `GachaDeck` vs `StandardDeck` union so the two deck kinds cannot be confused at the type level. *(Issue #81 — implemented)*
- **Lobby & matchmaking schemas** (`web/src/types/lobby.ts`, `server/src/pvp/pvpTypes.ts`) — a `LobbyConfig` discriminated union declaring a room's `lobbyMode` (`GACHA` | `STANDARD`) plus, for Standard rooms, an explicit `allowGachaDecksInStandard` boolean toggle. The server persists it per room (`PvpRoomRecord.lobbyConfig`), advertises the mode on the room summary (`PublicRoomSummary.lobbyMode`), and accepts it via the create-room request. *(Issue #82 — implemented)*
- **Starter bonus logic** (`server/src/model/gachaTypes.ts`) — `claimStarterBonus(profile, collection, choice, packGenerator)` grants a new Gacha player one of two mutually exclusive one-time choices: 10 starter packs (each 10 cards from a chosen set `DM-01`–`DM-12`, via an injected `PackGenerator`) or 1 pre-constructed starter deck (built from a preset recipe). It marks `starterBonusClaimed`, blocks subsequent claims, adds granted cards to `GachaCollection`, and leaves the 2-per-day free-pack allowance untouched. The function is pure and unit-testable (pack generation is injected), decoupling it from issue #84's concrete rarity-weighted generator. *(Issue #83 — implemented)*
- **Daily pack allowance & set RNG generator** (`server/src/model/packGenerator.ts`) — `generatePack(setId)` draws a 10-card pack from a chosen set (`DM-01`–`DM-12`) weighted by the confirmed rarity distribution (Common 52 / Uncommon 24 / Rare 12 / Very Rare 8 / Super Rare 4), and `canOpenPackToday(profile, today)` enforces the 2-free-packs-per-day cap while resetting when the day rolls over. Both are pure and unit-testable. *(Issue #84 — implemented)*
- **Collection & deck validation** (`server/src/model/gachaTypes.ts`) — `openDailyPack(profile, collection, setId, today, packGenerator)` opens a free daily pack under the 2/day cap and permanently adds the pulled cards to `GachaCollection`. `validateGachaDeck(deck, collection)` rejects a Gacha deck that includes any card the player does not own or more copies than owned (hard fail on both). `validateStandardDeck(deck)` rehydrates each item against the authoritative catalogue, aggregates by canonical card name for the 4-copy rule, and requires exactly 40 cards — accepting any valid catalogue card. Gacha and Standard decks stay strictly separated with no cross-mode mutation. *(Issue #85 — implemented)*
- **Room & matchmaking eligibility** (`server/src/pvp/eligibility.ts`) — `checkRoomEligibility(lobbyConfig, deck)` infers a submitted deck's kind from the lobby config (`STANDARD` lobby → Standard deck; `GACHA` lobby → Gacha deck) and validates structural legality via `validateStandardDeck` (exactly 40 cards, 4-copy rule), returning a clear `{ eligible, reason }` result and throwing `ValidationError` on illegality. It is wired into `pvpManager.setReady` after the deck is validated + hydrated, enforcing issue #86's lobby-mode rules at deck-accept. *(Issue #86 — implemented)*
- **Profile mode toggle & deck isolation** (`server/src/db/migrations.ts`, `server/src/store/*`, `server/src/routes/*`, `web/src/types/profile.ts`, `web/src/hooks/useDeckBuilder.ts`, `web/src/components/profile/ProfilePage.tsx`) — the player profile gains a persisted `activeMode` (`GACHA` | `STANDARD`) column (default `GACHA`), and decks are isolated by a `mode` column on the `decks` table with a `UNIQUE(player_id, name, mode)` constraint. Switching modes in the Profile page edit form persists `activeMode` across sessions and scopes local storage + server persistence per mode, so Gacha and Standard decks never overwrite or mix. *(Issue #87 — implemented)*
- **Starter claim & pack opening persistence** (`server/src/db/migrations.ts`, `server/src/store/gachaStore.ts`, `server/src/routes/gachaRoutes.ts`, `web/src/utils/apiClient.ts`) — wires the pure model functions from issues #83/#85 to storage over HTTP. A new `gacha` table holds per-player markers (`starter_bonus_claimed`, `daily_packs_used`, `last_pack_date`) and owned-card counts; `GachaStore` (memory + PostgreSQL) persists them. `POST /api/me/gacha/starter` claims the one-time bonus (PACKS or DECK), persists the claimed flag + granted cards, and leaves the 2/day pack count untouched. `POST /api/me/gacha/packs` opens a daily pack under the 2/day cap, persists the incremented counter (resetting across day rollover) and added collection cards, and rejects a 3rd pull the same day without mutating state. `GET /api/me/gacha/state` reads back markers + collection for the UI. Both endpoints require a valid bearer token (401 otherwise) and validate `setId` (`DM-01`–`DM-12`) / starter choice. *(Issue #88 — implemented)*
- **Profile mode switcher UI** (`web/src/components/profile/ProfilePage.tsx`, `web/src/utils/deckStorage.ts`) — a standalone Deck Mode card on the post-login Profile Screen that shows the active mode (`GACHA` | `STANDARD`) and toggles between the two, persisting the switch via `updateProfile(displayName, avatarId, favoriteCard, email, activeMode)` and refreshing the display in place. Gacha and Standard decks remain mode-isolated and never mix. *(Issue #89 — implemented)*
- **Store top-nav tab UI** (`web/src/components/gacha/StoreTab.tsx`, `web/src/components/gacha/StoreWorkspace.tsx`, `web/src/components/explorer/GachaDeckExplorer.tsx`, `web/src/App.tsx`) — a lazily-loaded "Store" tab (mirroring `App.tsx` `React.lazy` + `Suspense` + skeleton) that owns the starter-bonus claim + daily-pack opener. A single `StoreTab` fetches gacha state once and shares `{ profile, collection }` with the workspace so they never fetch independently or drift out of sync. The starter bonus supports **multi-set claiming**: the player picks how many of the 10 starter packs to draw from each set (`DM-01`–`DM-12`), summing to 10, via `POST /api/me/gacha/starter/multi` (the single-set `POST /api/me/gacha/starter` endpoint is kept intact). The mode-aware **Explorer** tab surfaces only the player's collected Gacha cards in Gacha mode (gated by `canAddCard`), the one-time claimed starter deck in its own "Claimed Starter Deck" section, and saved decks; in Standard mode it shows the full catalogue plus preset decks. Switching modes reverts the Explorer to Standard and hides the Store tab. *(Issues #90/#91/#93 — implemented)*
- **Lobby toggle + client-side eligibility gating** (`web/src/components/pvp/PvpLobbyModal.tsx`, `web/src/components/duel/DuelArena.tsx`) — threads a `LobbyConfig` through the existing PvP lobby flow (#92): `DuelArena.handleCreateRoom` passes `createLobbyConfig(activeDeck.mode)` to `pvpApi.createRoom`, and `PvpLobbyModal` renders a "Allow Gacha decks in this Standard room" checkbox (Standard rooms only) plus a client-side `lobbyDeckEligibility` gate that blocks the Ready button with a visible reason when the selected deck's mode is incompatible with the lobby. *(Issue #92 — implemented)*

Type-checks (`tsc --noEmit` on `web` and `server`) pass cleanly.

## Deployment (production hosting)

Production hosting is split across two providers, matching the stack:

| Layer | Hosted on | How it runs |
|-------|-----------|-------------|
| **Backend** (`server/`) | **Render** | Docker-built web service from `server/Dockerfile`; reads env vars Render provides natively; Flyway migrates on boot |
| **Frontend** (`web/`) + **database** | **Prisma** | Alchemy stack (`web/alchemy.run.ts`) deploys the Vite SPA to Prisma Compute and a Prisma Postgres database |

The backend connects to the Prisma Postgres database over a secure Postgres connection string (`?sslmode=require`); Flyway applies migrations `V1`/`V2` automatically on boot.

### Tag-driven deploy pipeline

A single manual GitHub Actions workflow deploys a specific git tag and **replaces the previous production deployment**:

```yaml
# .github/workflows/deploy-node.yml
name: Deploy Node
on:
  workflow_dispatch:
    inputs:
      tag:
        description: 'Git tag to deploy (must already exist, e.g. 1.0.2)'
        required: true
```

Run it from the **Actions → Workflows → Deploy Node** tab, entering the tag to ship. The workflow:

1. Checks out the given tag and resolves its commit SHA.
2. **Backend → Render:** repoints the Render backend service's Dockerfile to `server/Dockerfile` (`PUT /v1/services/{id}`), then triggers a deploy of that commit (`POST /v1/services/{id}/deploys` with `commitId`). Render rebuilds the Docker image and replaces the running service.
3. **Frontend + DB → Prisma:** runs `npx alchemy deploy --stage prod --yes`, which reconciles the stack (frontend + database) to the current `alchemy.run.ts`.

Each new tag supersedes the previous one. **Auto-deploy is disabled on the Render service** so the pipeline is the only thing that triggers backend deploys.

### One-time setup (first production deploy)

The pipeline is ready to run, but the services and secrets must be wired up once:

1. **Create the Render backend service** (once): a git-linked Docker web service pointing at `server/Dockerfile`, with auto-deploy **off**. This yields a `RENDER_SERVICE_ID` and the backend's public URL.
2. **Store repository secrets** (Settings → Secrets and variables → Secrets) — never commit these:
   - `RENDER_API_KEY` — a Render key scoped to **Deploys: Run**
   - `PRISMA_SERVICE_TOKEN` — Prisma CI service token
   - `JWT_SECRET` — a long random string (the backend's HS256 signing secret)
   - `FRONTEND_API_BASE_URL` — the frontend's public URL once deployed (baked into the build via `VITE_API_BASE_URL`)
   - and a repository **variable** `RENDER_SERVICE_ID` (Settings → Variables).
3. **First Alchemy deploy:** run `npx alchemy deploy --stage prod --yes` from `web/` once (with `PRISMA_SERVICE_TOKEN` set) to provision the database and frontend. It prints the database connection string and the frontend URL.
4. **Point the backend at the database:** set these as Render env vars on the backend service — `DATABASE_URL` (the Prisma Postgres connection string, with `?sslmode=require`), `DATABASE_USER`, `DATABASE_PASSWORD`, `CORS_ALLOWED_ORIGINS` (the frontend URL), `SERVER_PORT=10000`, and `JWT_SECRET`. Then trigger a backend deploy.

After these steps, the `Deploy` workflow can ship any tag with a single click.

## Documentation

- [Simulation-Backed Master AI Architecture](docs/superpowers/specs/2026-12-10-master-ai-simulation-upgrade-design.md)
- [Removal & Bounce Spec-First Sweep (DM-01–DM-12)](docs/superpowers/specs/2026-12-02-removal-bounce-spec-sweep-design.md)
- [Engine Primitive Audit & Consolidation Spec](docs/superpowers/specs/2026-12-02-engine-primitive-consolidation-design.md)
- [Battle Arena v2 (Lite + Anime Drama) Design Spec](docs/superpowers/specs/2026-11-27-battle-arena-ui-vfx-design.md)
- [Daily Pack Allowance & Set RNG Generator Spec](docs/superpowers/specs/2026-12-18-daily-pack-generator-design.md)
- [Rules Engine & Interactive UI Architecture](docs/RULES_ENGINE_ARCHITECTURE.md)
- [Game Overview, Rules & Mechanics Specification](docs/GAME_OVERVIEW.md)
- [Web-First Architecture & Strategy](docs/WEB_FIRST_STRATEGY.md)
- [Card Sets Knowledge & Database Roadmap](docs/CARD_SETS_AND_DATABASE_ROADMAP.md)
- [Card Database & Asset Storage Pipeline](docs/CARD_STORAGE_AND_ASSET_PIPELINE.md)
- [Architecture & Setup Notes](docs/architecture.md)

## Development roadmap

- [x] Core card game rules engine (DM-01–DM-12)
- [x] Local single-player Duel Arena vs AI
- [ ] Room persistence for decks and match history
- [ ] Online matchmaking and real-time sync via Node.js rooms (HTTP polling + broadcast stream)
- [x] PostgreSQL-backed player accounts and rankings
- [x] Mode & card catalogue types (GameMode, DM-01–DM-12 sets, rarity, Card) — Issues #80
- [x] Player-mode / gacha backend models (PlayerProfile, GachaCollection, PackResult, Gacha/Standard decks) — Issue #81
- [x] Lobby & matchmaking rule schemas (LobbyConfig: lobbyMode + allowGachaDecksInStandard) — Issue #82
- [x] One-time Gacha starter bonus (10 starter packs or 1 pre-constructed starter deck) — Issue #83
- [x] Daily pack allowance & set RNG generator (2 free packs/day, 10-card weighted pack `DM-01`–`DM-12`) — Issue #84
- [x] Collection & deck validation rules (daily-pack collection updates, GachaDeck unowned/over-owned hard-fail, StandardDeck 40-card / 4-copy catalogue validation) — Issue #85
- [x] Room & matchmaking eligibility (lobby-mode-aware deck acceptance at setReady, clear pass/fail with reason) — Issue #86
- [x] Profile mode toggle & deck isolation (persisted activeMode GACHA|STANDARD, mode-isolated decks via UNIQUE(player_id, name, mode), mode-scoped local + server storage, profile edit-form toggle) — Issue #87
- [x] Starter claim & pack opening persistence (gacha table + GachaStore memory/PostgreSQL, POST /api/me/gacha/starter + /api/me/gacha/packs, GET /api/me/gacha/state, 2/day cap, bearer auth) — Issue #88
- [x] Profile mode switcher UI (standalone Deck Mode card showing active mode + GACHA/STANDARD toggle on the profile screen, persists via updateProfile, updates display in place) — Issue #89
- [x] Gacha top-nav tab UI (lazily-loaded Gacha tab: starter-prompt + daily-pack opener #90, two-panel mode-aware deck manager #91 with owned-card gating and mode isolation, single-fetch shared state) — Issues #90/#91
- [x] Lobby toggle + client-side eligibility gating (LobbyConfig threaded through create-room; Standard-room Gacha-deck toggle + lobby-mode Ready gating with reason) — Issue #92

## License

MIT
