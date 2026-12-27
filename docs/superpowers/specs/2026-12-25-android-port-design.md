---
version: "1.0"
name: duel-masters-android-port
description: >-
  Hybrid Android port of the Duel Masters web game. Share the pure rules engine and
  domain models between web (TS) and Android (Kotlin) via a KMP :common module, build a
  native Jetpack Compose UI for Android, reuse the Node/PostgreSQL backend for online play,
  and ship an offline AI-duel + deck-builder milestone first.
---

# Duel Masters — Android Port (Hybrid / Shared Engine)

## Intent & the Why

The web game (`web/`) is mature and fully tested (2,217 tests). The Android module (`app/`)
is a "coming soon" scaffold. The goal is a genuine **Android app** that plays the full game
offline (AI duels + deck building) and, later, online against the existing backend — without
breaking the web build and without rebuilding the networking layer.

The hybrid approach gives Android the one thing that actually matters for correctness:
**shared, single-source-of-truth game logic**, plus native platform UX. It deliberately
keeps the web running on TypeScript so we don't fund the Android build by destabilizing a
working product.

## Goals, Non-Goals, Anti-Goals

**Goals**
- Share the pure rules engine + domain models across web/Android via a KMP `:common` module.
- Native Jetpack Compose UI for Android (Material 3, edge-to-edge, gesture-friendly arena).
- Offline-first: full AI duel + deck builder work with no network, decks persisted in Room.
- Reuse `server/` (Node/PostgreSQL + WebSocket) for online multiplayer and profiles.

**Non-goals**
- Rewriting the web game onto Kotlin/JS (keep web on TS for now).
- Rebuilding matchmaking/networking — reuse the backend.
- Porting the web's React/Tailwind/VFX/Audio verbatim to Compose.

**Anti-goals (failures even if it "works")**
- Web and Android rules diverging (silent bugs). Mitigated by cross-language golden tests.
- An APK that can't play a full duel offline.
- Breaking the existing `web` build or its 2,217 tests.

## Constraints
- `app/` already declares Jetpack Compose + Material 3, Room 2.6.1, and Ktor Client (REST +
  WebSocket). Keep those; they're the right stack.
- minSdk 26 / targetSdk 35 / JDK 17 — keep.
- The rules engine must stay pure and framework-agnostic so it can live in `:common`.
- The web build must keep passing `npm --prefix web run build` and `node --test`.

## Approaches (decided in conversation)

Three considered; the hybrid/shared-engine path was chosen:

1. **WebView/Capacitor wrap** — reuse ~100% of web code, ship an APK fastest. Rejected:
   web chrome, not native UX; no offline-first tailoring; feels like a PWA, not an app.
2. **Native Compose + full rewrite** — build Android UI in Compose and a from-scratch Kotlin
   engine. Rejected: throws away the web's tested logic and doubles the test surface.
3. **Hybrid / shared engine** (chosen) — move the pure engine + models into a KMP `:common`
   module as the single source of truth; build native Compose UI; reuse the backend. Native
   UX + shared correctness + reused networking.

**Engine mechanism (my call):** `:common` (Kotlin) is the single source of truth for the
rules engine and domain models. The web keeps running on TypeScript but is verified against
the KMP engine via a **cross-language golden test suite** (same game sequences → assert equal
state in both). This avoids a risky full web→Kotlin/JS migration while still giving Android
the real shared logic.

**Determinism contract (decided):** the engine keeps its existing injectable RNG seam
(`initializeGame({rng})`, `shuffleCards(cards, rng)`), but the shared AI is made
**seed-deterministic** — a seed fully reproduces a game, so `aiPlanner`/`aiCombat` swap
wall-clock budgets (`Date.now()`/`deadlineMs`) for seed-driven logic. Golden tests assert
identical state; volatile instance IDs (from `Date.now()`/`Math.random` in
`createCardInstance`/`createShieldInstance`) are normalized in comparison.

## The Parts of the How (as decided)

**Milestone 1 (in scope): offline AI duel + deck builder**
- KMP `:common` module: port the pure rules engine (state machine, combat, shield triggers,
  seed-deterministic AI) + domain models (Card schema, deck validation, gacha/standard types)
  from `web/src/engine/` and `web/src/types/`.
- **Transport/masking seam:** `transport.ts` (`createLocalAiTransport`,
  `createLocalHotseatTransport`) and `networkMask.ts` (`maskStateForSeat`) move into `:common`
  now so online multiplayer (M2+) wraps the shared transport without a networking rewrite.
- **Profile/Auth:** server-integrated — Ktor + JWT auth + profile/rankings calls wired into M1,
  so signed-in profile syncs to the Node backend from day one.
- **Deck builder:** owned-card / gacha gating — validates against a local `GachaCollection`
  model (unowned/over-owned rejection), persisted in Room.
- **Card catalogue:** bundle the existing `data/cards/*.json` (900 cards, DM-01…DM-12) as
  Android assets; no schema change.
- **UI:** native Compose — launcher/deep-link, Auth/Profile, Deck Builder/Explorer, full-screen
  Duel Arena (100vh-locked, Lite/Anime modes, inspector + duel-log), GameOver, offline AI.
- **Room persistence** for decks, local `GachaCollection`, and cached match history.
- **Deep links** via `<intent-filter>` + `intent-urls` so `?tab=duel&room=ABC` opens a live room.

**Screen flow & navigation (decided):** Compose `NavHost` stack — Auth/Profile (root) →
Builder/Explorer → full-screen Duel Arena (Win/Lose, Shield/Blocker modals, Match History →
Profile → Rankings). Deep links via `<intent-filter>` + `intent-urls` so `?tab=duel&room=ABC`
opens a live room. The web's flat tab model maps to a stack with a full-screen game overlay.

**Verification (decided):** cross-language golden tests (web TS engine == KMP engine), plus
the existing web test sweep must keep green.

**Deployment (my call for M1):** build a debug/signed APK via `./gradlew :app:assembleRelease`;
no Play Store publish in this milestone.

## What's Left to the Builder
- Exact engine boundaries in `:common` (which engine files port vs. stay web-only).
- Compose arena layout specifics, audio (Web Audio → Android), and VFX (WebGL2 → GPU
  renderer) mapping.
- Golden-test fixture set.

## Builder Check (pending)
A reviewer will read this doc and may return with a few clarifying questions before build.
