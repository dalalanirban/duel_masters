# SDD ledger — plan: docs/superpowers/plans/2026-12-12-pvp-battle-player.md

## Task 1 (DONE) — room model, manager, deck validation
- Files: `pvp/PvpRoom.kt` (DeckInput, DeckSizeRule, RoomStatus, PvpRoom, PvpRoomResult+Outcome, ValidationResult, RoomFullException, PvpRoomStore), `pvp/DeckValidator.kt`, `pvp/PvpRoomManager.kt`; tests `DeckValidatorTest` (7) + `PvpRoomManagerTest` (12) → 19/0 green.
- SEMANTICS RESOLUTION: plan inline Step 4 wording ("host closes / challenger transfers host") inverts the design doc + Review Focus. Implemented per authoritative design doc: host leave from WAITING → CLOSED; host leave from IN_PROGRESS → HOST_TRANSFERRED (challenger becomes host); challenger leave → BACK_TO_WAITING. Flagged plan wording as a typo.
- Fixed inverted deck-switch reset in setReady (`ready = deck==null || deck==storedDeck`).
- Commit: `feat: add pvp room model, manager, and deck validation`

## Task 2 (DONE) — HTTP routes + DTOs + route tests
- Files: `model/PvpModels.kt` (CreateRoomRequest, JoinRoomRequest, OpenRoomsDto, PvpRoomDto + `toDto(callerId)` mapper), `routes/PvpRoutes.kt` (5 endpoints: create/join/browse/ready/state), wired via `configureRouting(services, rooms)` + `module(..., roomManager)`.
- `DeckSizeRule` enum gained `@Serializable` (kotlinx requires enums in a @Serializable class be annotated) — without it every create/join body failed to deserialize ("Failed to convert request body").
- `InvalidDeckException(reason)` added to `pvp/PvpRoom.kt`; `create`/`join` now throw it instead of `require(...)`. Routes map it → 400 `invalid_deck` (distinct from `validation_error` for malformed JSON bodies).
- Full backend suite: 90/0 green (was 19 before Task 2).
- TEST BUGS FIXED (production was correct): `deckJson` helper had a trailing `"` (`}""""`) corrupting the `deck` value; assertions compared `hostId`/`challengerId` to usernames but those are player UUIDs — added `playerId(token)` JWT-`sub` decoder and asserted on real ids.
- Commit: `feat: add pvp HTTP routes, DTOs, and route tests`

## Task 3 (DONE) — WebSocket `/ws/pvp` signaling relay + relay tests
- Files: `plugins/PvpSockets.kt` (new: `PvpWebSocketHandler` + `Route.pvpSocket(...)`), `routes/PvpRoutes.kt` (wired `pvpSocket(services, rooms)` into `pvpRoutes`), `build.gradle.kts` (added `ktor-client-websockets-jvm` test dep), `plugins/PvpSocketsTest.kt` (new, 7 tests).
- Server treats `GameState`/`GameAction` as opaque JSON: relays `ACTION` to the opponent, seeds `INIT` to a late-connecting challenger, awards `FORFEIT`/`opponent_disconnected` after the reconnect window to the sole survivor, and sends `ROOM_CLOSED` on `LEAVE`.
- TEST BUGS FIXED (test-side, not production):
  - `testApplication` block receiver is `ApplicationTestBuilder` (NOT a `CoroutineScope`), so `async { }` could not resolve; ran the background receiver on `CoroutineScope(Dispatchers.Default).async { }` and `testApplication(Dispatchers.Default) { }` to avoid the virtual-test-dispatcher deadlock.
  - `createClient` uses the in-process `DelegatingTestClientEngine`; installed the client `WebSockets` plugin via `createClient { install(ClientWebSockets) }` and used **relative** URLs (no `host`/`protocol` override) so the delegating engine routes in-process.
  - Shared a single `AppServices` instance between the test server and the player factory — a fresh `services()` per call meant `authenticate()` could not resolve the minted tokens (`unauthorized`).
- PRODUCTION BUG FIXED: `handleLeave` called `removeSession(session.id)` **before** `occupantsExcluding(session.id)`, but that helper resolves the excluded session's code via `sessions[sessionId]?.code` (now null after removal) → `ROOM_CLOSED` was never delivered; the disconnect path then awarded `FORFEIT` instead. Reordered to compute `others` before removal.
- Full backend suite: **97/0 green** (was 90 before Task 3). `PvpSocketsTest`: 7/0 green (state-seed→INIT, action relay, disconnect→FORFEIT after reconnect window, LEAVE→ROOM_CLOSED, unauthorized/invalid_request/not_found rejections).
- Commit: `feat: add pvp websocket relay, initial-state seed, and disconnect-forfeit`

## Task 4 (DONE) — HTTP `finish` endpoint + both-players result record
- Files: `model/PvpModels.kt` (new `FinishMatchPayload`), `routes/PvpRoutes.kt` (new `POST /pvp/rooms/{code}/finish`), `routes/PvpRoutesTest.kt` (2 new tests).
- Body `{ playerId, result: 'win'|'loss', playerDeckName, opponentDeckName, turns, playerShieldsLeft, opponentShieldsLeft, primaryCivilization }`. Records **one `DuelResultRecord` per present room member**: reporter recorded as-is, the other member recorded with `result` flipped and deck/shield fields swapped. Finish from **either** client records both correctly (host- and challenger-perspective tests). Auth-gated via `requirePlayer`; non-occupants get `403 not_a_room_member`.
- Full backend suite: **99/0 green** (was 97 before Task 4).
- Commit: `feat: record pvp match results to both players' profile history`

## Task 5 (DONE) — frontend API client methods + `usePvpSocket` hook
- Files: `web/src/utils/apiClient.ts` (add `createRoom`, `joinRoom`, `openRooms`, `readyRoom`, `finishRoom`, `forfeitRoom`), `web/src/hooks/usePvpSocket.ts` (new), `web/src/hooks/usePvpSocket.test.mjs` (new).
- Consumes existing `apiRequest<T>` + `getAuthToken()`; produces thin `api.*` pvp wrappers + an authenticated WebSocket hook (control surface: `connected`/`join`/`sendAction`/`leave`/`disconnect`). Test covers the message contract: `buildPvpActionMessage` shape, `handlePvpMessage` routing (INIT/ACTION/FORFEIT/ROOM_CLOSED/unknown), and `buildPvpSocketUrl` auth.
- Note: `apiRequest` prepends `/api` via `getApiBaseUrl()`, so api-wrapper tests assert `/api/pvp/...` paths.
- Full suite: frontend **2225/2225 green** (flaky `aiTacticalUpgrade` test passes in isolation, not in my diff).
- Commit: `be4a515` `feat: add pvp socket hook for peer-to-peer battle relay` (4 files, 324 insertions)

## Pre-flight: shared-interface conflicts
- Task 2 (routes) consumes `PvpRoomStore` produced by Task 1. Found: identical `PvpRoomStore` interface contract; Task 1 produces it, Task 2 consumes it. Ruling: no conflict — Task 1's `PvpRoomStore`/`PvpRoom` types are the shared contract Task 2 builds against.
- Task 5 (frontend `api.*`) and Task 6 (`NetworkedDuelArena`) both consume backend DTO shapes (`PvpRoomDto`, `DeckInput`). Ruling: `PvpRoomDto`/`DeckInput` field names are pinned by Task 2's backend DTOs; Task 5 mirrors them. No conflict.
- Task 3 (socket relay) seeds `INIT` with a `GameState` snapshot consumed by Task 6. Ruling: the snapshot is the existing `GameState` from `web/src/engine/types.ts`; Task 6 applies it via `initializeGame`-equivalent reconstruction. No conflict.
- Task 4 records via `DuelResultStore` (existing) — consumes nothing new from earlier tasks beyond `PvpRoom.get`. No conflict.
- Summary: Task 1 is the sole producer of the room/store contract; all other tasks consume it. Single shared-interface row: Task 1 → Task 2.
