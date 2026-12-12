# Design: Battle Player (PvP) — Issue #74

**Parent:** #68 "Enable Player Vs Player"
**Scope:** Sub-issue B — rooms, custom rules, lobby, ready-check, live 1v1, disconnect/forfeit, match recording.
**Status:** Approved approach (reuse existing engine; server owns rooms/rules/signaling/recording).

## Intent and the Why

Issue #68 asks players to select a deck, choose **Battle Player (PvP)**, create or join a room with custom rules, complete a 1v1 match, and have the result recorded to both profiles' match history. The spec explicitly says to do this *"via custom rooms and **the existing AI battle flow**."* The AI battle flow already exists and is fully tested. The job is to add a networked layer on top — matchmaking (rooms/rules/lobby) and persistence (recording) — while reusing the battle mechanism rather than rebuilding it.

## Goals, Non-Goals, Anti-Goals

**Goals**
- Two-player matchmaking: create/join a room (public browse or invite code), with deck validation against room rules and a ready-check before launch.
- A live 1v1 match that reuses the existing AI battle engine unchanged.
- Disconnect handling: a reconnect window, then forfeit to the remaining player.
- Record the finished match (or forfeit) to **both** players' profile match history.

**Non-goals** (not in this sub-issue)
- Environment-aware storage adapter (sub-issue A).
- AI difficulty / AI deck selection (sub-issue C).
- Matchmaking beyond two players; no ladders, queues, or ELO.

**Anti-goals**
- Do not port the game engine to the server (server-authoritative). That is a large, error-prone effort out of scope for this sub-issue.
- Do not break the existing AI arena or its tests.
- Do not leave a match unrecorded on forfeit or disconnect.

## Constraints
- Backend: Ktor/Kotlin (JDBC/PostgreSQL). Frontend: React/TS/Vite.
- The web engine (`web/src/engine/*`) is the single source of truth for game rules; the server must not reimplement them.
- The WebSockets plugin is already installed (`configureSockets`); only routing for rooms needs adding.
- Match recording must reuse the existing `DuelResultStore` / `recordMatch` path so history shape stays consistent.
- Max 2 players per room. Deck size rule: exact `40` OR range `40–60`. Rainbow-card toggle.

## Approaches (decided)
- **A — Reuse the existing engine; server owns rooms/rules/signaling/recording.** *(chosen)* The client keeps playing locally; a WebSocket layer relays each move to the opponent and streams state. The server manages rooms, validates decks, runs the ready-check, handles disconnects (reconnect window or forfeit), and records the finished match to both profiles.
- **B — Server-authoritative (port the engine to Kotlin).** Dropped: ~2,500 lines to port faithfully; high divergence risk; out of scope.
- **C — Dumb relay.** Dropped: no deck-rule enforcement, ready-check, forfeit, or recording — incomplete.

## The Parts of the How (as decided)

### 1. Backend — room + signaling layer (Ktor)
- New routes under a `pvpRoutes` group: `POST /api/pvp/rooms` (create), `POST /api/pvp/rooms/{code}/join`, `GET /api/pvp/rooms` (browse open), `POST /api/pvp/rooms/{code}/ready`, `POST /api/pvp/rooms/{code}/forfeit`, `GET /api/pvp/rooms/{code}` (state).
- Room model: `code` (short invite code), `hostId`, `challengerId?`, `deckSizeRule` (40 vs 40–60), `allowRainbow` (bool), `status` (WAITING/IN_PROGRESS/FINISHED), timestamps.
- Deck validation: on create/join, validate the submitted deck against the room rules (size + rainbow). Reject with a clear `invalid_deck` error.
- WebSocket endpoint `/ws/pvp` authenticated via bearer token; server maps socket connections to room membership and broadcasts messages to the two occupants.

### 2. Match flow
- Host creates a room with a selected deck + rules; challenger joins with a validated deck.
- Both toggle Ready; host can start once challenger is in. On start, the room moves to IN_PROGRESS and both clients are signaled to launch the battle.
- Each client runs the **existing** `DuelArena` battle locally against the engine; the client's own actions are relayed to the opponent's client. Each client renders its own perspective (own hand visible, opponent hidden), exactly like the current AI opponent.
- On match end (winner set) or forfeit, the host client (or the surviving player) calls the record endpoint with the match summary; the server writes a record to **both** players' profiles.

### 3. Disconnect / forfeit
- On disconnect, the room enters a reconnect window (~30s). If the opponent does not return, forfeit is awarded to the remaining player and the match is recorded.
- Leaving the lobby returns the room to WAITING, or closes it / transfers host if the host leaves.

### 4. Match recording
- Reuse the existing `recordMatch` / `DuelResultRecord` shape (result, deck names, civ, turns, shields left, timestamp, profile_id). The server writes one record per player.

## What's Left to the Builder
- Exact WebSocket message schema (action relay vs. full-state broadcast) — see note below; recommend action relay.
- Reconnect window duration and whether to show a "waiting for opponent" overlay.
- UI placement: lobby as a pre-duel screen in the Battle tab; reuse existing deck selector.
- Invite-code format and length.

## Note on Server vs. Client Authority (builder decision)
Recommend **action relay**: the client owns the game state and renders it; the server relays each legal action to the opponent and streams a lightweight snapshot. The engine validates every action, so malformed moves cannot slip through. This matches the spec's "existing battle flow" and keeps risk low. Server-authoritative is intentionally out of scope.
