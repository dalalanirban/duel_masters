# Duel Masters Game (Android)

A Duel Masters card game for Android with local and online multiplayer support.

## Stack

| Layer | Technology |
|-------|------------|
| **Android UI** | Kotlin, Jetpack Compose, Material 3 |
| **Local storage** | Room Database |
| **Backend** | Kotlin, Ktor |
| **Online database** | PostgreSQL |

## Project structure

```
duel-masters-game-android/
├── app/          # Android client (Compose + Room)
├── backend/      # Ktor server for online multiplayer
└── docs/         # Architecture and setup notes
```

## Prerequisites

- **Android Studio** (Ladybug or newer recommended)
- **JDK 17+**
- **PostgreSQL 15+** (for online multiplayer backend)
- **Gradle 8.9+** (wrapper included)

## Getting started

### Android app

1. Open this repository in Android Studio.
2. Sync Gradle when prompted.
3. Run the `app` configuration on an emulator or device.

### Backend (Ktor)

1. Start PostgreSQL and create a database:

```sql
CREATE DATABASE duel_masters;
```

2. Copy the backend env template and set your connection details:

```bash
cp backend/.env.example backend/.env
```

3. Run the server:

```bash
./gradlew :backend:run
```

The server starts on `http://localhost:8080` by default.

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
  - **Ergonomic Desktop & Mobile (`390px`) Controls:** Compact corner utility pill, collapsible desktop Inspector (`w-72`) and Duel Log rails (`#N` + high-severity unread badge + `L` / `Escape` shortcuts), Midline Phase CTA anchor, collapsible auto-expanding mobile Mana Strip with drag-to-tap, tap-to-select hand actions, ornate SVG `CardBack` art, and timer-safe `Peek Board` interrupt modals.
- **Verification Suites:**
  - Full Test Sweep (`2,192` tests / `671` suites across engine, data, presentation, audio, VFX, utils, and UI seam contracts covering DM-01–DM-12 Sweeps #1–#4): `node --test "web/src/**/*.test.mjs"`
  - Strict 890-Unique-Card Effect Audit (`LIKELY_MISSING: 0`): `node scripts/audit_card_effects.mjs --strict`
  - TypeScript & Production Build (isolated `vendor-three` split): `npm --prefix web run build`

## Player Profiles

Signed-in duelist accounts backed by the Ktor/PostgreSQL backend: register & login (hand-rolled HS256 JWT + PBKDF2-HMAC-SHA256 password hashing), a profile page with avatar presets, win/loss record, win rate, current streak, and favorite civilization, server-side match history, public profiles, and a global rankings board.

### Running the profile backend

The backend reads its configuration from `backend/.env` (template: `backend/.env.example`):

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD` | PostgreSQL connection; Flyway migrations (`V1`, `V2`) run automatically on boot |
| `JWT_SECRET` | HS256 signing secret. If unset, a random per-boot secret is generated and every token expires on restart — always set this in production |
| `PBKDF2_ITERATIONS` | Password-hashing work factor (default `310000`) |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the profile API (defaults: `http://localhost:3000,http://localhost:5173,http://localhost:4173`) |

Start the server with `./gradlew :backend:run` — it listens on `http://localhost:8080`.

### Connecting the web app

- **Development:** `npm run dev` proxies every `/api/*` request to `http://localhost:8080` (configured in `web/vite.config.ts`), so no CORS setup or extra configuration is needed.
- **Production builds:** set `VITE_API_BASE_URL` at build time when the API is not served from the same origin as the web app (defaults to `/api`).

Finished duels are synced to the server profile history while signed in (fire-and-forget; the local match history stays the source of truth). Previously stored local match history is **not** migrated to the server — only new duels are synced; migrating local history is future work.

## Documentation

- [Removal & Bounce Spec-First Sweep (DM-01–DM-12)](docs/superpowers/specs/2026-12-02-removal-bounce-spec-sweep-design.md)
- [Engine Primitive Audit & Consolidation Spec](docs/superpowers/specs/2026-12-02-engine-primitive-consolidation-design.md)
- [Battle Arena v2 (Lite + Anime Drama) Design Spec](docs/superpowers/specs/2026-11-27-battle-arena-ui-vfx-design.md)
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
- [ ] Online matchmaking and real-time sync via Ktor WebSockets
- [x] PostgreSQL-backed player accounts and rankings

## License

MIT
