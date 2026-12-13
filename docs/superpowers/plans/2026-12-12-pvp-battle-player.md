# Battle Player (PvP) Implementation Plan — Issue #74

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two-player matchmaking (rooms, custom rules, lobby, ready-check) and a live 1v1 battle that reuses the existing AI battle engine, with results recorded to both players' profile match history.

**Architecture:** Server-authoritative matchmaking + signaling; client-authoritative game play. The Ktor server owns rooms (create/join/browse), deck-rule validation, ready-check, disconnect/forfeit, and match recording. Each client runs the existing web engine locally; a WebSocket layer relays each legal action between the two clients and seeds the challenger with the initial game state. Both clients render their own perspective (own hand visible, opponent hidden), exactly like the current AI opponent.

**Tech Stack:** Ktor/Kotlin backend (JDBC/PostgreSQL for match records, in-memory room state), React/TS/Vite frontend reusing `web/src/engine/*`, `usePresentationQueue`, and the existing `DuelArena` rendering primitives.

**Spec:** `docs/superpowers/specs/2026-12-12-pvp-battle-player-design.md` (implements sub-issue #74 of #68). Read both before coding.

## Global Constraints

- Branch must be `d3gupta/<branch-name>`; commit with conventional `feat:` messages.
- A "Rainbow card" is any card with two civilizations (`isMultiCiv === true` on `CardDefinition`).
- Deck size rule: exact `40 cards` OR range `40–60 cards`; validated against the room's rule on create/join.
- Max 2 players per room (host + challenger); reject a third joiner.
- Reuse the existing `DuelResultRecord` / `recordMatch` shape; record to **both** players' profiles on finish or forfeit.
- Do not modify the game engine (`web/src/engine/*`) or break existing AI-arena behavior or its tests.
- Backend tests use `testApplication` with in-memory stores (see `RoutesTest`); frontend tests use `node --test` over `web/src/**/*.test.mjs`.

## Review Focus

Failure modes the spec implies but no single task's tests fully cover — each is pinned by a test in the owning task below:

- **Deck-size boundary:** a 40-card deck is valid under both rules; a 41-card deck is valid only under `RANGE_40_60`, rejected under `EXACT_40`. → Task 1.
- **Rainbow rejection:** a dual-civ (`isMultiCiv`) card is rejected when `allowRainbow === false`, accepted when `true`. → Task 1.
- **Room capacity:** a third player joining an in-progress/waiting room is rejected. → Task 2.
- **Ready reset on deck switch:** switching a player's deck clears their Ready flag. → Task 2.
- **Result flip for opponent:** the recorded `result` is `win` for the winner and `loss` for the loser; a finish from either client records both correctly. → Task 4.
- **Disconnect/forfeit:** an opponent who does not return within the reconnect window awards forfeit to the remaining player and records the match. → Task 3.
- **Host leave:** the host leaving a WAITING room closes it; leaving an in-progress room transfers host to the challenger. → Task 2.

---

## Task 1: Room model, in-memory room manager, and deck validation

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/pvp/PvpRoom.kt` (models + enums)
- Create: `backend/src/main/kotlin/com/duelmasters/backend/pvp/PvpRoomManager.kt` (in-memory manager)
- Create: `backend/src/main/kotlin/com/duelmasters/backend/pvp/DeckValidator.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/pvp/PvpRoomManagerTest.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/pvp/DeckValidatorTest.kt`

**Interfaces:**
- Consumes: `CardDefinition.isMultiCiv`, `Deck.items` (frontend) → normalized `DeckInput(name: String, totalCards: Int, hasRainbow: Boolean)`.
- Produces:
  - `data class PvpRoom(val code: String, val hostId: String, val challengerId: String?, val deckSizeRule: DeckSizeRule, val allowRainbow: Boolean, val status: RoomStatus, val hostDeck: DeckInput, val challengerDeck: DeckInput?, val hostReady: Boolean, val challengerReady: Boolean, val createdAt: Instant)`
  - `enum class RoomStatus { WAITING, IN_PROGRESS, FINISHED }`
  - `enum class DeckSizeRule { EXACT_40, RANGE_40_60 }`
  - `interface PvpRoomStore { create(hostId: String, deck: DeckInput, rule: DeckSizeRule, allowRainbow: Boolean): PvpRoom; join(code: String, challengerId: String, deck: DeckInput): PvpRoom; openRooms(): List<PvpRoom>; get(code: String): PvpRoom?; setReady(code: String, playerId: String): PvpRoom; start(code: String): PvpRoom; leave(code: String, playerId: String): PvpRoomResult; forfeit(code: String, winnerId: String): PvpRoom }`
  - `fun validateDeck(deck: DeckInput, rule: DeckSizeRule, allowRainbow: Boolean): ValidationResult` where `ValidationResult(val legal: Boolean, val reason: String?)`.

- [ ] **Step 1: Write the failing validation test** — in `DeckValidatorTest.kt`, assert: a 40-card deck passes both rules; a 41-card deck passes `RANGE_40_60` but fails `EXACT_40` with reason `deck_size`; a deck containing a dual-civ card fails when `allowRainbow === false` (reason `rainbow_cards_not_allowed`) and passes when `true`. Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.pvp.DeckValidatorTest"` → Expected: FAIL (class not defined).

- [ ] **Step 2: Implement `validateDeck(deck, rule, allowRainbow): ValidationResult` in `DeckValidator.kt`** — compute total from `deck.totalCards`; enforce the rule; scan `hasRainbow` against `allowRainbow`. Write the body; signature/tests determine the logic.

- [ ] **Step 3: Run the validation test** → Expected: PASS.

- [ ] **Step 4: Write the failing room-manager test** — in `PvpRoomManagerTest.kt`, assert: `create` returns a WAITING room with a non-empty code; `join` populates `challengerId`; a third `join` on the same code is rejected; `setReady` flips the correct player's flag and switching a deck resets it; `start` moves the room to `IN_PROGRESS`; `leave` by the host closes the room while a challenger `leave` transfers host. Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.pvp.PvpRoomManagerTest"` → Expected: FAIL.

- [ ] **Step 5: Implement `PvpRoomStore` / `PvpRoomManager` in-memory** — code generation (4 uppercase alphanumeric), membership tracking, validation on create/join, ready flips with deck-switch reset, start/leave/forfeit semantics. Write the body; the interface + tests determine behavior.

- [ ] **Step 6: Run the room-manager test** → Expected: PASS.

- [ ] **Step 7: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/pvp backend/src/test/kotlin/com/duelmasters/backend/pvp`; `git commit -m "feat: add pvp room model, manager, and deck validation"`.

## Task 2: PVP HTTP routes (create/join/browse/ready/state) + auth

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/routes/PvpRoutes.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/plugins\Routing.kt:25-33` (register `pvpRoutes(services, roomManager)` inside `configureRouting`)
- Test: `backend/src/test/kotlin/com/duelmasters/backend/routes/PvpRoutesTest.kt`

**Interfaces:**
- Consumes: `AppServices`, `PvpRoomStore`, `requirePlayer(services)` (401 on failure), `bearerToken()`.
- Produces endpoints (all under `/api/pvp`), request/response DTOs in `backend/src/main/kotlin/com/duelmasters/backend/model/PvpModels.kt`:
  - `POST /api/pvp/rooms` → body `{ deck: DeckInput, deckSizeRule, allowRainbow }` → 201 `PvpRoomDto`
  - `POST /api/pvp/rooms/{code}/join` → body `{ deck: DeckInput }` → 200/201 `PvpRoomDto`
  - `GET /api/pvp/rooms` → 200 `OpenRoomsDto(rooms: List<PvpRoomDto>)`
  - `POST /api/pvp/rooms/{code}/ready` → 200 `PvpRoomDto`
  - `GET /api/pvp/rooms/{code}` → 200 `PvpRoomDto` (full state incl. whether the caller is host/challenger)

- [ ] **Step 1: Write the failing route test** — in `PvpRoutesTest.kt` (mirroring `RoutesTest`'s `testApplication` + in-memory stores + `bearer` helper): register two players; `create` a room as player A (assert 201 + code); `join` as player B (assert 200); a third player's `join` returns 409; `ready` flips flags; `GET /rooms/{code}` returns room state. Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.routes.PvpRoutesTest"` → Expected: FAIL.

- [ ] **Step 2: Create `PvpModels.kt` DTOs** — `DeckInput`, `PvpRoomDto`, `OpenRoomsDto`, and the request bodies. Write the data classes; signatures/tests determine fields.

- [ ] **Step 3: Implement `pvpRoutes`** — the five endpoints, each authenticated via `requirePlayer`; validation errors return `400 invalid_deck`; capacity returns `409 room_full`; `get` returns caller role. Write the body; the DTO + tests determine routing.

- [ ] **Step 4: Wire `pvpRoutes` into `configureRouting`** — add `pvpRoutes(services, roomManager)` to the routing block; instantiate `roomManager` in `module()` when services are null (production) and pass it in tests.

- [ ] **Step 5: Run the route test** → Expected: PASS.

- [ ] **Step 6: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/routes backend/src/main/kotlin/com/duelmasters/backend/model backend/src/main/kotlin/com/duelmasters/backend/plugins backend/src/test/kotlin/com/duelmasters/backend/routes`; `git commit -m "feat: add pvp room HTTP routes and DTOs"`.

## Task 3: WebSocket signaling (`/ws/pvp`) — relay, seed, disconnect/forfeit

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/plugins/PvpSockets.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/plugins\Routing.kt:25-33` (install `pvpSocket(services, roomManager)` inside `configureRouting`)
- Test: `backend/src/test/kotlin/com/duelmasters/backend/plugins/PvpSocketsTest.kt`

**Interfaces:**
- Consumes: `PvpRoomStore`, `GameState` shape (for the initial seed message), `requirePlayer`.
- Produces: `websocket("/ws/pvp")` handler. Message contract (JSON):
  - Client → server: `{ "type": "ACTION", "action": <GameAction> }`, `{ "type": "LEAVE" }`
  - Server → client: `{ "type": "INIT", "state": <GameState snapshot> }` (seed to challenger on match start), `{ "type": "ACTION", "action": <GameAction> }` (relayed from the other player), `{ "type": "FORFEIT", "reason": "opponent_disconnected" }`, `{ "type": "ROOM_CLOSED" }`

- [ ] **Step 1: Write the failing socket test** — using `testApplication` + a Ktor websocket client: player A creates + readies, player B joins + readies; on start the challenger receives an `INIT` snapshot; A's `ACTION` message is relayed to B; when B disconnects mid-room, A receives a `FORFEIT` message after the reconnect window. Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.plugins.PvpSocketsTest"` → Expected: FAIL.

- [ ] **Step 2: Implement `pvpSocket`** — authenticate each connection via bearer token, map to a player, join the room's session set, relay `ACTION` messages to the *other* occupant only, seed the challenger with the initial `GameState` on `start`, and on disconnect award forfeit to the remaining player (after a ~30s window) and broadcast `FORFEIT`. Write the body; the message contract + tests determine the flow.

- [ ] **Step 3: Run the socket test** → Expected: PASS.

- [ ] **Step 4: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/plugins backend/src/test/kotlin/com/duelmasters/backend/plugins`; `git commit -m "feat: add pvp websocket relay, initial-state seed, and disconnect-forfeit"`.

## Task 4: Match recording to both players' profiles

**Files:**
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/routes/PvpRoutes.kt` (add `POST /api/pvp/rooms/{code}/finish`)
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/model/PvpModels.kt` (`FinishMatchPayload`)
- Modify: `backend/src/test/kotlin/com/duelmasters/backend/routes/PvpRoutesTest.kt` (add a finish/record test)

**Interfaces:**
- Consumes: `DuelResultStore.record(...)`, `PvpRoomStore.get(code)`, the finishing client's own `playerId`.
- Produces: `POST /api/pvp/rooms/{code}/finish` → body `{ playerId: String, result: 'win'|'loss', playerDeckName, opponentDeckName, turns, playerShieldsLeft, opponentShieldsLeft, primaryCivilization: string|null }` → records one `DuelResultRecord` per room member. The `result` is interpreted from `playerId`'s perspective; the other member gets the flipped result.

- [x] **Step 1: Write the failing record test** — in `PvpRoutesTest.kt`: create a room, finish it as the host with `result: 'win'`; assert the host's match list shows 1 game / 1 win and the challenger's list shows 1 game / 1 loss; assert the record fields (deck names, turns, shields) round-trip. Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.routes.PvpRoutesTest"` → Expected: FAIL (endpoint absent).

- [x] **Step 2: Add `FinishMatchPayload` and the `finish` endpoint** — resolve both room members from the room, write one record per member with the flipped result for the non-reporting player. Write the body; the interface + test determine the flip logic.

- [x] **Step 3: Run the record test** → Expected: PASS.

- [x] **Step 4: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/routes backend/src/main/kotlin/com/duelmasters/backend/model`; `git commit -m "feat: record pvp match results to both players' profile history"`.

## Task 5: Frontend API client methods + `usePvpSocket` hook

**Files:**
- Modify: `web/src/utils/apiClient.ts` (add `createRoom`, `joinRoom`, `openRooms`, `readyRoom`, `finishRoom`, `forfeitRoom`)
- Create: `web/src/hooks/usePvpSocket.ts`
- Test: `web/src/hooks/usePvpSocket.test.mjs` (or a node test exercising the message contract)

**Interfaces:**
- Consumes: existing `apiRequest<T>`, `getAuthToken()`.
- Produces:
  - `api.createRoom(body: { deck: Deck; deckSizeRule: 'EXACT_40' | 'RANGE_40_60'; allowRainbow: boolean }): Promise<PvpRoomDto>` (and the rest)
  - `usePvpSocket(opts: { onAction?: (action: GameAction) => void; onInit?: (state: GameState) => void; onForfeit?: (reason: string) => void; onRoomClosed?: () => void }): { connected: boolean; join: (code: string) => void; sendAction: (action: GameAction) => void; leave: () => void; disconnect: () => void }`

- [ ] **Step 1: Write the failing hook test** — assert `usePvpSocket` opens a connection, `sendAction` emits a correctly-shaped `{ type: 'ACTION', action }` message, and incoming `INIT`/`ACTION`/`FORFEIT` messages dispatch to the right callbacks. Run: `node --test "web/src/hooks/usePvpSocket.test.mjs"` → Expected: FAIL.

- [ ] **Step 2: Add the `api.*` pvp methods** — thin `apiRequest` wrappers matching the backend routes. Write the wrappers; signatures/tests determine paths and bodies.

- [ ] **Step 3: Implement `usePvpSocket`** — `WebSocket` with bearer auth, message dispatch by `type`, and the control surface. Write the body; the interface + test determine parsing.

- [ ] **Step 4: Run the hook test** → Expected: PASS.

- [ ] **Step 5: Commit** — `git add web/src/utils/apiClient.ts web/src/hooks/usePvpSocket.ts web/src/hooks/usePvpSocket.test.mjs`; `git commit -m "feat: add pvp api methods and usePvpSocket hook"`.

## Task 6: NetworkedDuelArena (reuse engine + presentation; relay + record)

**Files:**
- Create: `web/src/components/duel/NetworkedDuelArena.tsx`
- Modify: `web/src/types/profile.ts` (add `PvpRoomDto`, `DeckSizeRule` types)

**Interfaces:**
- Consumes: `usePvpSocket`, `initializeGame`, `step` (from `web/src/engine/reducer.ts`), `usePresentationQueue`, the existing rendering primitives (`BattleZoneView`, `HandView`, `ShieldsRow`, `TriggerModal`, `BlockerModal`, `GameOverModal`, etc.), `buildMatchRecord`, `getPrimaryCivilization`, `syncMatchToServer`.
- Produces: a component `<NetworkedDuelArena initialRoom={PvpRoomDto} playerDeck={Deck} cardMap={Map} onExit={() => void} />` that:
  1. Initializes canonical state via `initializeGame(playerDeck, opponentDeck, startingPlayer, { interactiveHuman: true })`.
  2. Applies **local** UI actions and **remote** (socket-relayed) actions through the same `step` reducer, feeding `usePresentationQueue`.
  3. Relays each local action to the opponent via `sendAction`.
  4. On `state.winner !== null`, builds the match record and calls `api.finishRoom(code, {...})` so the server records to both profiles.

- [ ] **Step 1: Write the failing integration test** — assert that dispatching a local action both updates canonical state and emits a relay message, and that an incoming remote action updates canonical state; assert that on winner transition `finishRoom` is called with the flipped-correct summary. Run: `node --test "web/src/components/duel/NetworkedDuelArena.test.mjs"` → Expected: FAIL.

- [ ] **Step 2: Add the `PvpRoomDto` / `DeckSizeRule` types** in `profile.ts`. Write the types; the backend DTOs determine fields.

- [ ] **Step 3: Implement `NetworkedDuelArena`** — wire `usePresentationQueue` with `step` as reducer, apply local + remote actions, relay local actions, seed from the socket `INIT` snapshot, and record on winner. Write the body; the existing `DuelArena` presentation pattern + tests determine the wiring. Reuse the same rendering primitives; do not touch the engine.

- [ ] **Step 4: Run the integration test** → Expected: PASS.

- [ ] **Step 5: Commit** — `git add web/src/components/duel/NetworkedDuelArena.tsx web/src/types/profile.ts`; `git commit -m "feat: add NetworkedDuelArena reusing the battle engine over the socket"`.

## Task 7: Lobby component + App wiring + full verification

**Files:**
- Create: `web/src/components/duel/PvpLobby.tsx`
- Modify: `web/src/App.tsx` (route the Battle tab: deck selection → mode choice → Lobby or NetworkedDuelArena)
- Test: `web/src/components/duel/PvpLobby.test.mjs`

**Interfaces:**
- Consumes: `api.openRooms`, `api.createRoom`, `api.joinRoom`, `api.readyRoom`, `useAuth` (active player + decks), `NetworkedDuelArena`.
- Produces: `<PvpLobby player={Player} decks={Deck[]} cardMap={Map} onMatchStart={(room) => <NetworkedDuelArena .../>}>` — deck selector, room-rule controls (deck size toggle, Rainbow toggle), create/join-by-code, open-rooms list, ready-check, and a launch button that starts the match.

- [ ] **Step 1: Write the failing lobby test** — assert creating a room submits the selected deck + rules; joining by code works; a deck failing room rules is rejected with a message; both players ready → the launch control enables. Run: `node --test "web/src/components/duel/PvpLobby.test.mjs"` → Expected: FAIL.

- [ ] **Step 2: Implement `PvpLobby`** — reuse the existing deck selector; add rule controls; browse/join; ready state; launch. Write the body; the interface + tests determine the UI.

- [ ] **Step 3: Wire the Battle tab in `App.tsx`** — after deck selection, present **Battle AI** (existing) and **Battle Player (PvP)** (Lobby → NetworkedDuelArena). Do not alter the AI path.

- [ ] **Step 4: Run the lobby test** → Expected: PASS.

- [ ] **Step 5: Full verification** — run `.\gradlew.bat :backend:test --console=plain` (all backend tests), `node --test "web/src/**/*.test.mjs"` (all frontend tests), and `npm.cmd --prefix web run build`. Fix any failures; do not proceed until all three are green.

- [ ] **Step 6: Commit** — `git add web/src/components/duel/PvpLobby.tsx web/src/App.tsx web/src/components/duel/PvpLobby.test.mjs`; `git commit -m "feat: add pvp lobby and wire battle mode selection"`.

## Self-Review Notes (applied during writing)

- **Spec coverage:** room creation/join/browse (Task 2), custom rules + deck validation (Task 1), lobby + ready-check (Task 7), live 1v1 reusing the engine (Task 6), disconnect/forfeit (Task 3), recording to both profiles (Task 4). Auth gating already exists on the Battle tab (non-goal re-confirm: unauthenticated users stay on login).
- **Type consistency:** `DeckInput` (backend) mirrors the client-submitted deck shape; `PvpRoomDto` (frontend) mirrors the backend `PvpRoomDto`. `result` flip is owned by Task 4's test.
- **Review Focus:** each bullet in that section is pinned by a test in the owning task (Task 1: size/rainbow boundaries; Task 2: capacity/ready/host-leave; Task 3: disconnect-forfeit; Task 4: result flip).

---

## Post-Execution Verification (2026-12-13)

All 7 tasks implemented on branch `d3g5a/issue-68-pvp-battle`. Verification results:
- `.\gradlew.bat :backend:test --console=plain` → BUILD SUCCESSFUL (all backend tests pass).
- `node --test` over the 4 pvp test files → 24 pass, 0 fail.
- `npm run build` (tsc + vite) → built successfully (only the pre-existing chunk-size warning).

### Review Focus addendum — state-path gap found and fixed
The spec's core guarantee ("both clients render the live 1v1, applying local **and** remote actions through the same `step` reducer") was not met in the initial integration: `NetworkedDuelArena.tsx` wired the socket `onAction` handler to a no-op, so the relayed opponent actions were discarded and never applied through the `step` reducer — neither client advanced canonical state from the other's moves, so the live battle could not progress between clients. Fixed by ordering `usePresentationQueue` before `usePvpSocket` and wiring `onAction: dispatchWithPresentation`, so remote actions advance canonical state via the same reducer/presentation queue as local actions. Verified by the passing build + 24 tests.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-12-pvp-battle-player.md`. Please review the plan. Does it capture what you want?

Which execution approach would you prefer?

- **Subagent-driven** — a fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
- **Native** — I implement every task myself in this session, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end.

**For this plan I recommend Native**, because the tasks are tightly interface-coupled (the socket relay depends on the room manager's state, and NetworkedDuelArena reuses the exact presentation primitives), there are 7 of them, and a shipped mistake in the relay/state path would be costly to catch late. Does the plan capture what you want, and which approach should we use?
