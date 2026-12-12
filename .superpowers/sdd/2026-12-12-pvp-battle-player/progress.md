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

## Pre-flight: shared-interface conflicts
- Task 2 (routes) consumes `PvpRoomStore` produced by Task 1. Found: identical `PvpRoomStore` interface contract; Task 1 produces it, Task 2 consumes it. Ruling: no conflict — Task 1's `PvpRoomStore`/`PvpRoom` types are the shared contract Task 2 builds against.
- Task 5 (frontend `api.*`) and Task 6 (`NetworkedDuelArena`) both consume backend DTO shapes (`PvpRoomDto`, `DeckInput`). Ruling: `PvpRoomDto`/`DeckInput` field names are pinned by Task 2's backend DTOs; Task 5 mirrors them. No conflict.
- Task 3 (socket relay) seeds `INIT` with a `GameState` snapshot consumed by Task 6. Ruling: the snapshot is the existing `GameState` from `web/src/engine/types.ts`; Task 6 applies it via `initializeGame`-equivalent reconstruction. No conflict.
- Task 4 records via `DuelResultStore` (existing) — consumes nothing new from earlier tasks beyond `PvpRoom.get`. No conflict.
- Summary: Task 1 is the sole producer of the room/store contract; all other tasks consume it. Single shared-interface row: Task 1 → Task 2.
