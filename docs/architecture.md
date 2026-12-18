# Architecture

## Overview

This repository is a monorepo containing the active Web client & Duel Masters rules engine (`web/`), the Android Jetpack Compose client (`app/`), and the online multiplayer backend (`server/`).

```
Web Client (React/TS) ──► Pure-TS Rules Engine (DM-01–DM-12) & AI Agent
Android App (Compose)  <--REST/WebSocket-->  Node.js Backend  -->  PostgreSQL
        |
     Room DB (local decks, offline cache)
```

## Web client & Rules Engine (`web/`)

- **UI & Presentation**: React 18, TypeScript, Tailwind CSS, Vite (`manualChunks` isolating `vendor-three` and `vendor-motion`), `motion/react` (`LazyMotion` + `domMax` strict), ref-backed Async Presentation Queue (`web/src/presentation/`), lazy WebGL2/`THREE.GLSL3` VFX (`web/src/vfx/`, 0 KB loaded in `Lite`), procedural Web Audio synthesizer (`web/src/audio/`), and responsive arena UI (`web/src/components/duel/`)
- **Rules Engine**: Modular, acyclic TypeScript engine in `web/src/engine/` covering 900 cards (890 unique canonical cards) across 12 sets with a simulation-backed Master AI in `web/src/engine/ai/` — see [RULES_ENGINE_ARCHITECTURE.md](RULES_ENGINE_ARCHITECTURE.md), [2026-12-10-master-ai-simulation-upgrade-design.md](superpowers/specs/2026-12-10-master-ai-simulation-upgrade-design.md), [2026-11-27-battle-arena-ui-vfx-design.md](superpowers/specs/2026-11-27-battle-arena-ui-vfx-design.md), [2026-12-02-engine-primitive-consolidation-design.md](superpowers/specs/2026-12-02-engine-primitive-consolidation-design.md), and [2026-12-02-removal-bounce-spec-sweep-design.md](superpowers/specs/2026-12-02-removal-bounce-spec-sweep-design.md)
- **Verification**: Verified via `node --test "web/src/**/*.test.mjs"` (`2,217` tests / `679` suites), `node scripts/benchmark_ai.mjs` (`76.0%` Master AI mirrored win rate across 50 games), `node scripts/audit_card_effects.mjs --strict` (`LIKELY_MISSING: 0`), and `npm --prefix web run build` (`0` errors)
- **Knowledge Graph**: Indexed via Graphify (`graphify-out/`, `.graphifyignore`, git hooks)

## Android client (`app/`)

- **UI**: Jetpack Compose with Material 3
- **Navigation**: Navigation Compose (to be expanded)
- **Local persistence**: Room for decks and cached game data
- **Networking**: Ktor Client for REST and WebSocket communication with the backend

## Backend (`server/`)

- **Framework**: Node.js (http) with `pg`
- **API**: REST endpoints for accounts/matches; WebSockets (SSE) for real-time duel sync
- **Database**: PostgreSQL with Flyway migrations
- **Connection pooling**: `pg` pool

## Data flow (online multiplayer)

1. Player authenticates and opens a match lobby via REST.
2. Match is created in PostgreSQL with status `pending`.
3. Both clients connect to a WebSocket room for the match ID.
4. Game state updates are broadcast between clients through Ktor.
5. Final match result is persisted to PostgreSQL.

## Next implementation steps

1. Game rules engine (shared logic module or duplicated with tests)
2. Deck builder UI backed by Room
3. Matchmaking REST API
4. WebSocket protocol for turn-based actions
5. Player registration and session tokens
