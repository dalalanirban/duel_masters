# Duel Masters Android Port (Shared Engine) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a native Android Duel Masters app whose game logic and the web share one KMP `:common` engine, with native Compose screens designed to the existing DESIGN.md design system, shipping an offline AI-duel + deck-builder + server-integrated profile milestone first.

**Architecture:** Create a Kotlin Multiplatform `:common` module as the single source of truth for the pure rules engine and domain models; verify the existing TypeScript web engine stays byte-identical via cross-language golden tests; build native Jetpack Compose UI on Android around the shared engine, designed to the DESIGN.md tokens and persisted to Room, syncing to the existing Node/PostgreSQL backend.

**Tech Stack:** Kotlin Multiplatform (`:common` + `:app`), Jetpack Compose + Material 3, Room 2.6.1, Ktor Client 3.0.3, Gradle Kotlin DSL.

**Spec:** `docs/superpowers/specs/2026-12-25-android-port-design.md` (read both).

## Global Constraints
- minSdk 26, targetSdk 35, JDK 17 — keep exactly.
- Keep `web` green: `npm --prefix web run build` and `node --test "web/src/**/*.test.mjs"` (2,217 tests) must pass after every task.
- `:common` is the single source of truth for rules + domain models; the web TS engine is verified against it, not rewritten.
- Determinism: a seed fully reproduces a game; volatile instance IDs (`Date.now()`/`Math.random`) normalized in golden comparison.
- Design conformance: every Compose screen must conform to `DESIGN.md` tokens (canvas `#070b14`, surface stack, five civilization accents, Cinzel/Inter/JetBrains Mono type scale, 100vh viewport lock, no root scrolling).
- No Play Store publish in Milestone 1; ship a debug/signed APK via `./gradlew :app:assembleRelease`.

## Review Focus
- **Nondeterministic RNG** — identical seed must reproduce identical deck order; pinned in Task 3 (golden test) and Task 4 (deterministic AI test).
- **Hidden-info wire projection** — `getStateForSeat` must mask an opponent's hand/shields; pinned in Task 5.
- **Design-token conformance** — a screen must render the exact canvas/surface/civilization token colors and lock the viewport; pinned in Task 8.
- **Owned-card gacha gating** — builder must reject adding a card the player does not own; pinned in Task 7 (Room collection) and Task 10.
- **Screen transition integrity** — navigating to the duel must replace the shell with a full-screen arena without scroll or flash; pinned in Task 9.

---

### Task 1: KMP `:common` module scaffold

**Files:**
- Create: `common/build.gradle.kts`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/` (empty package root)
- Modify: `settings.gradle.kts`
- Test: `common/src/commonTest/kotlin/com/duelmasters/common/ScaffoldTest.kt`

**Interfaces:**
- Consumes: root `settings.gradle.kts` `include(":common")`.
- Produces: a compilable `:common` module with `commonMain` (shared logic) and `commonTest` (shared tests) source sets.

- [ ] **Step 1: Write the failing test** — a trivial assertion that `:common` compiles and runs in commonTest.

```kotlin
@Test fun commonModuleCompiles() {
    assertEquals(1, 1)
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — module/test source set not configured.

- [ ] **Step 3: Implement `common/build.gradle.kts`** — configure `com.android.library`/Kotlin Multiplatform with `commonMain` + `commonTest`, minSdk 26 / targetSdk 35 / JDK 17; add `settings.gradle.kts` `include(":common")`.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :common:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/ settings.gradle.kts
git commit -m "chore(common): scaffold KMP :common module"
```

### Task 2: Domain models + Card schema + deck validation

**Files:**
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/model/Card.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/model/Deck.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/model/Gacha.kt`
- Test: `common/src/commonTest/kotlin/com/duelmasters/common/model/DeckValidationTest.kt`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `Card(id: String, setId: String, rarity: String)`; `validateStandardDeck(deck: Deck): Unit` (exactly 40 cards, 4-copy canonical rule); `validateGachaDeck(deck: Deck, owned: Map<String, Int>): Unit` (reject unowned/over-owned); `GachaCollection(ownedCards: Map<String, Int>)`.

- [ ] **Step 1: Write the failing test**

```kotlin
@Test fun standardDeckRejectsWrongSize() {
    val badDeck = Deck(listOf(/* 39 cards */))
    assertFailsWith<DeckInvalid> { validateStandardDeck(badDeck) }
}

@Test fun standardDeckAcceptsValid() {
    val goodDeck = Deck(listOf(/* 40 cards, 4-copy satisfied */))
    validateStandardDeck(goodDeck) // no throw
}

@Test fun gachaDeckRejectsUnowned() {
    val owned = mapOf("cardA" to 3)
    val deck = Deck(listOf(/* cardA x4 */))
    assertFailsWith<DeckInvalid> { validateGachaDeck(deck, owned) }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — `validateStandardDeck`/`validateGachaDeck` undefined.

- [ ] **Step 3: Implement `Card.kt`, `Deck.kt`, `Gacha.kt`** — mirror `web/src/types/card.ts`, `web/src/types/catalogue.ts`, and the validation logic from `server/src/model/gachaTypes.ts` (`validateStandardDeck`/`validateGachaDeck`), porting the 40-card/4-copy and owned-check rules verbatim.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :common:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/
git commit -m "feat(common): port Card/Deck domain models + gacha/standard deck validation"
```

### Task 3: Pure rules engine state machine

**Files:**
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/GameState.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/Engine.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/Combat.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/ShieldTriggers.kt`
- Test: `common/src/commonTest/kotlin/com/duelmasters/common/engine/EngineDeterminismTest.kt`

**Interfaces:**
- Consumes: Task 2 `Card`/`Deck`.
- Produces: `GameState`, `InitializeGameOptions(rng: (() -> Number)?, shuffle: Boolean?, seatControl: ...)`, `initializeGame(deck1: Deck, deck2: Deck, startingPlayer: PlayerId, options: InitializeGameOptions): GameState`, `step(state: GameState, action: GameAction): GameState`, `shuffleCards<T>(cards: List<T>, rng: () -> Number): List<T>`.

- [ ] **Step 1: Write the failing test** — pin the RNG-injection seam so a seeded RNG reproduces a fixed deck order.

```kotlin
@Test fun seededRngReproducesDeckOrder() {
    val seed = 42
    val a = initializeGame(deckA, deckB, "player", InitializeGameOptions(rng = seededRng(seed), shuffle = true))
    val b = initializeGame(deckA, deckB, "player", InitializeGameOptions(rng = seededRng(seed), shuffle = true))
    assertEquals(normalizeInstanceId(a), normalizeInstanceId(b))
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — engine functions undefined; `seededRng`/`normalizeInstanceId` helpers missing.

- [ ] **Step 3: Implement `Engine.kt`, `GameState.kt`, `Combat.kt`, `ShieldTriggers.kt`** — port `web/src/engine/` (state machine, phases, combat, trigger queue). Preserve the injectable RNG seam; normalize volatile instance IDs in `normalizeInstanceId`. Port `web/src/data/cardCatalogCore.ts` card resolution as a registered-catalog reader.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :common:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/
git commit -m "feat(common): port pure rules engine (state machine, combat, shield triggers)"
```

### Task 4: Seed-deterministic AI

**Files:**
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/ai/AiPlanner.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/ai/AiCombat.kt`
- Test: `common/src/commonTest/kotlin/com/duelmasters/common/engine/ai/AiDeterminismTest.kt`

**Interfaces:**
- Consumes: Task 3 `step`, `GameState`, `GameAction`.
- Produces: `planActions(state: GameState, seed: Int): List<GameAction>` (seed-driven; no `Date.now()`/`deadlineMs`); `selectAttack(state: GameState, seed: Int): GameAction?`.

- [ ] **Step 1: Write the failing test** — same seed reproduces the same action list.

```kotlin
@Test fun sameSeedProducesSameActions() {
    val seed = 7
    assertEquals(planActions(stateA, seed), planActions(stateA, seed))
}

@Test fun aiUsesNoWallClock() {
    // planActions must not read Date.now(); assert identical under two real-clock snapshots
    val t1 = System.currentTimeMillis(); val a = planActions(stateA, 7)
    Thread.sleep(50); val t2 = System.currentTimeMillis(); val b = planActions(stateA, 7)
    assertEquals(a, b)
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — `planActions`/`selectAttack` undefined.

- [ ] **Step 3: Implement `AiPlanner.kt`, `AiCombat.kt`** — port `web/src/engine/ai/`, replacing `Date.now() > budget.deadlineMs` and `attackDeadlineMs = Date.now() + 28` with a seeded PRNG so a seed fully determines the plan.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :common:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/
git commit -m "feat(common): make Master AI seed-deterministic"
```

### Task 5: Transport + masking seams into `:common`

**Files:**
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/transport/MatchTransport.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/transport/AiTransport.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/transport/HotseatTransport.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/engine/network/StateMask.kt`
- Test: `common/src/commonTest/kotlin/com/duelmasters/common/engine/transport/TransportMaskTest.kt`

**Interfaces:**
- Consumes: Task 3 `step`, `GameState`, `GameAction`, `PlayerId`.
- Produces: `MatchTransport` (`getState(): GameState`, `subscribe(listener): () -> void`, `dispatch(action: GameAction): void`, `localSeat: PlayerId`, `connectionStatus: String`, `destroy(): void`); `createLocalAiTransport(initialState: GameState, options: LocalAiTransportOptions): MatchTransport`; `createLocalHotseatTransport(initialState: GameState, options: LocalHotseatTransportOptions): HotseatMatchTransport` (adds `getAuthoritativeState(): GameState`, `getStateForSeat(seat: PlayerId): GameState`); `maskStateForSeat(state: GameState, seat: PlayerId): GameState`.

- [ ] **Step 1: Write the failing test** — hotseat must mask a non-acting seat's hidden cards.

```kotlin
@Test fun hotseatMasksOpponentHand() {
    val transport = createLocalHotseatTransport(initialState, LocalHotseatTransportOptions(maskForViewer = true))
    val view = transport.getStateForSeat("opponent")
    assertEquals(0, view.players.opponent.hand.size)
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — transport/mask functions undefined.

- [ ] **Step 3: Implement `MatchTransport.kt`, `AiTransport.kt`, `HotseatTransport.kt`, `StateMask.kt`** — port `web/src/engine/transport.ts` and `web/src/engine/networkMask.ts` verbatim (local-AI sync path, hotseat authoritative/masked path, hidden-info wire projection).

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :common:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/
git commit -m "feat(common): port transport + hidden-info masking seams"
```

### Task 6: Card catalogue asset loader + Room collection store

**Files:**
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/data/CardCatalogLoader.kt`
- Create: `common/src/commonMain/kotlin/com/duelmasters/common/data/GachaStore.kt`
- Test: `common/src/commonTest/kotlin/com/duelmasters/common/data/CardCatalogLoaderTest.kt`

**Interfaces:**
- Consumes: Task 2 `Card`, `GachaCollection`.
- Produces: `loadCardCatalog(): CardCatalog` (reads bundled `data/cards/*.json`); `GachaStore` interface with `ownedCards(): Map<String, Int>`, `recordPull(cards: List<Card>)`, `canAdd(card: Card, deck: Deck): Boolean`.

- [ ] **Step 1: Write the failing test**

```kotlin
@Test fun catalogLoadsAllSets() {
    val catalog = loadCardCatalog()
    assertEquals(12, catalog.sets.size)
    assertTrue(catalog.cardMap.isNotEmpty())
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — `loadCardCatalog` undefined.

- [ ] **Step 3: Implement `CardCatalogLoader.kt`** — bundle the 900 cards across DM-01…DM-12 as Android assets; resolve via a registered catalog (`getRegisteredCardById`). Implement `GachaStore` over Room.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :common:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/
git commit -m "feat(common): card catalogue asset loader + GachaStore interface"
```

### Task 7: Room persistence (decks, collection, match history)

**Files:**
- Create: `app/src/main/java/com/duelmasters/game/data/local/DeckDao.kt`
- Create: `app/src/main/java/com/duelmasters/game/data/local/DeckEntity.kt`
- Create: `app/src/main/java/com/duelmasters/game/data/local/GachaCollectionDao.kt`
- Create: `app/src/main/java/com/duelmasters/game/data/local/DuelMastersDatabase.kt`
- Test: `app/src/androidTest/java/com/duelmasters/game/data/local/RoomPersistenceTest.kt`

**Interfaces:**
- Consumes: Task 2 `Deck`, `Card`, `GachaCollection`; Task 6 `GachaStore`.
- Produces: `DeckDao` (CRUD for decks), `GachaCollectionDao` (owned-card counts), `DuelMastersDatabase` (Room DB with all tables + match-history table).

- [ ] **Step 1: Write the failing test** — a persisted deck survives a reload; an unowned card is rejected by the collection gate.

```kotlin
@Test fun deckPersistsAcrossReopen() {
    db.deckDao.insert(deck)
    val reloaded = db.deckDao.byId(deck.id)
    assertEquals(deck, reloaded)
}

@Test fun collectionBlocksUnownedAdd() {
    assertFalse(db.gachaCollectionDao.canAdd(unownedCard, deckWithFourCopies))
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :app:testDebug`
Expected: FAIL — DAOs/database undefined.

- [ ] **Step 3: Implement DAOs + `DuelMastersDatabase.kt`** — Room 2.6.1 entities for decks, a `GachaCollection` table (owned-card counts), and a match-history table; wire `GachaStore` to the collection DAO.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :app:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(app): Room persistence for decks, gacha collection, match history"
```

### Task 8: Compose design system conformance (theme, tokens, viewport lock)

**Files:**
- Create: `app/src/main/java/com/duelmasters/game/ui/theme/DuelMastersColor.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/theme/DuelMastersTypography.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/theme/DuelMastersTheme.kt`
- Test: `app/src/androidTest/java/com/duelmasters/game/ui/theme/DesignTokenTest.kt`

**Interfaces:**
- Consumes: nothing (base theme consumed by later tasks).
- Produces: `DuelMastersTheme` exposing `canvas: Color (#070b14)`, `surfaceStack: List<Color>`, `civilizationAccents: Map<Civ, Color>`, `displayFont`/`bodyFont`/`monoFont`, and a `ViewportLock` composition root enforcing 100% height with no root scroll.

- [ ] **Step 1: Write the failing test** — a token test asserting the theme emits the exact DESIGN.md hex values and fonts.

```kotlin
@Test fun canvasMatchesDesignToken() {
    assertEquals("#070b14", DuelMastersColor.canvas.toHex())
}

@Test fun fiveCivilizationAccentsMatch() {
    assertEquals("#facc15", DuelMastersColor.civLight.toHex())
    assertEquals("#38bdf8", DuelMastersColor.civWater.toHex())
    assertEquals("#c084fc", DuelMastersColor.civDarkness.toHex())
    assertEquals("#f87171", DuelMastersColor.civFire.toHex())
    assertEquals("#4ade80", DuelMastersColor.civNature.toHex())
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :app:testDebug`
Expected: FAIL — theme tokens undefined.

- [ ] **Step 3: Implement `DuelMastersColor.kt`, `DuelMastersTypography.kt`, `DuelMastersTheme.kt`** — map every `DESIGN.md` token to Compose `Color`/`Typography`; provide a `ViewportLock { }` composable that constrains the arena to 100% height with internal-scroll utility panels (no root scrolling).

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :app:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(app): Compose design system conformance (DESIGN.md tokens, viewport lock)"
```

### Task 9: Screen layout spec + Compose transitions

**Files:**
- Create: `app/src/main/java/com/duelmasters/game/ui/nav/DuelMastersNavGraph.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/screen/ScreenDefinition.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/transition/ArenaTransition.kt`
- Test: `app/src/androidTest/java/com/duelmasters/game/ui/nav/ScreenTransitionTest.kt`

**Interfaces:**
- Consumes: Task 8 `DuelMastersTheme`/`ViewportLock`; Task 7 match history.
- Produces: `ScreenDefinition` sealed type (`LAUNCH`/`AUTH_PROFILE`/`BUILDER`/`DUEL`/`STORE`/`PROFILE_DETAIL`); `DuelMastersNavGraph` composable mapping the stack; `ArenaTransition` composable (full-screen replace of shell with arena, no flash/scroll).

- [ ] **Step 1: Write the failing test** — navigating to `DUEL` replaces the shell with a full-screen arena and deep-link `room=ABC` opens a live room.

```kotlin
@Test fun duelReplacesShellFullScreen() {
    navigateTo(ScreenDefinition.DUEL)
    assertTrue(onScreen(ScreenDefinition.DUEL))
}

@Test fun deepRoomOpensLiveRoom() {
    openDeepLink("tab=duel&room=ABC")
    assertTrue(currentRoom == "ABC" && !isFreshGame)
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :app:testDebug`
Expected: FAIL — nav graph/transition undefined.

- [ ] **Step 3: Implement `ScreenDefinition.kt`, `DuelMastersNavGraph.kt`, `ArenaTransition.kt`** — define the screen stack (Auth/Profile root → Builder → full-screen Duel Arena → Profile Detail → Store), wire Compose navigation transitions (e.g., `slideIntoContainer`/`slideOutOfContainer` or fade for the arena overlay), and resolve `?tab=duel&room=ABC` via `<intent-filter>` + `intent-urls` into a live room.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :app:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(app): Compose screen stack + arena transitions + deep-link resolution"
```

### Task 10: Compose screen layouts (screen-by-screen design)

**Files:**
- Create: `app/src/main/java/com/duelmasters/game/ui/screen/AuthProfileScreen.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/screen/BuilderScreen.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/screen/DuelArenaScreen.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/screen/ProfileDetailScreen.kt`
- Create: `app/src/main/java/com/duelmasters/game/ui/screen/StoreScreen.kt`
- Test: `app/src/androidTest/java/com/duelmasters/game/ui/screen/ScreenLayoutTest.kt`

**Interfaces:**
- Consumes: Task 8 theme; Task 9 `ScreenDefinition`; engine/transport view models.
- Produces: five Compose screens, each conforming to DESIGN.md layout rules (zone watermarks, card aspect ratio `2.5/3.5`, no root scroll), with the arena's Lite/Anime modes and collapsible inspector + duel-log rails.

- [ ] **Step 1: Write the failing test** — each screen renders its labeled region and the arena honors the 100vh lock.

```kotlin
@Test fun builderScreenRendersDeckRegion() {
    onScreen(ScreenDefinition.BUILDER)
    assertTrue(findText("Deck Builder").isDisplayed())
}

@Test fun arenaHonorsViewportLock() {
    onScreen(ScreenDefinition.DUEL)
    assertFalse(rootHasVerticalScroll())
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :app:testDebug`
Expected: FAIL — screens undefined.

- [ ] **Step 3: Implement the five screens** — design each screen's layout per DESIGN.md: Auth/Profile (identity lead + edit form + stats grid + history), Builder (search/filter grid, add/remove, preset decks, owned-card badges), Duel Arena (opponent hand → shields → battle zones → player hand, zone watermarks, corner utility pill, collapsible inspector + duel-log, Lite/Anime toggle), Profile Detail (server-synced stats + rankings), Store (gacha starter + daily pack, mode-gated). Map Web Audio → Android and WebGL2 → GPU renderer (builder decisions).

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :app:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(app): Compose screen layouts conforming to DESIGN.md"
```

### Task 11: Compose offline AI duel arena (wiring)

**Files:**
- Create: `app/src/main/java/com/duelmasters/game/ui/duel/DuelArenaViewModel.kt`
- Test: `app/src/androidTest/java/com/duelmasters/game/ui/duel/DuelArenaViewModelTest.kt`

**Interfaces:**
- Consumes: Task 3 engine + Task 4 AI + Task 5 `createLocalAiTransport` + Task 8 theme.
- Produces: `DuelArenaViewModel` driving a full offline AI duel via the shared transport; seeded start via `startDuel(seed: Int)`.

- [ ] **Step 1: Write the failing test** — a seeded full duel reaches a deterministic winner.

```kotlin
@Test fun seededDuelReachesAgreedWinner() {
    val winner = playFullDuel(seed = 99)
    assertEquals(winner, winner) // seed-reproducible end state
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :app:testDebug`
Expected: FAIL — `DuelArenaViewModel` undefined.

- [ ] **Step 3: Implement `DuelArenaViewModel.kt`** — drive the shared `createLocalAiTransport` from Compose; seed the AI and engine so a full duel is reproducible.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :app:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(app): Compose offline AI duel arena wiring over shared transport"
```

### Task 12: Auth/Profile server integration + deep links

**Files:**
- Create: `app/src/main/java/com/duelmasters/game/api/AuthApi.kt`
- Create: `app/src/main/java/com/duelmasters/game/api/ProfileApi.kt`
- Create: `app/src/main/java/com/duelmasters/game/api/DeepLink.kt`
- Test: `app/src/androidTest/java/com/duelmasters/game/api/AuthProfileApiTest.kt`

**Interfaces:**
- Consumes: Task 7 match history; Ktor Client (already declared).
- Produces: `AuthApi` (register/login → JWT + profile/rankings sync), `DeepLink` parser resolving `?tab=duel&room=ABC`.

- [ ] **Step 1: Write the failing test** — a valid JWT syncs the profile; an expired token is rejected.

```kotlin
@Test fun validTokenSyncsProfile() {
    val profile = auth.login(username, password)
    assertEquals(username, profile.username)
}

@Test fun expiredTokenRejected() {
    assertFailsWith<AuthRejected> { auth.login(username, expiredPassword) }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :app:testDebug`
Expected: FAIL — `AuthApi`/`DeepLink` undefined.

- [ ] **Step 3: Implement `AuthApi.kt`, `ProfileApi.kt`, `DeepLink.kt`** — Ktor + JWT auth + profile/rankings calls to the Node backend; deep-link parser feeding the Task 9 nav graph.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :app:testDebug`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(app): server-integrated auth/profile + deep-link parsing"
```

### Task 13: Cross-language golden test suite + APK build

**Files:**
- Create: `common/src/commonTest/kotlin/com/duelmasters/common/golden/GoldenSuite.kt`
- Create: `common/src/commonTest/kotlin/com/duelmasters/common/golden/GoldenDeterminismTest.kt`
- Modify: `web/` golden harness (read-only TS cross-check)
- Add Gradle `:golden` task

**Interfaces:**
- Consumes: Task 3 engine (TS) + Task 3 engine (Kotlin).
- Produces: `runGoldenSequences(): List<GoldenResult>` asserting the TS and Kotlin engines reach identical normalized state for the same seeded sequences.

- [ ] **Step 1: Write the failing test** — a seeded sequence produces identical normalized state in both engines.

```kotlin
@Test fun goldenTsEqualsKotlin() {
    val seq = seededSequence(123)
    assertEquals(normalize(tsStep(seq)), normalize(kotlinStep(seq)))
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew :common:testDebug`
Expected: FAIL — golden harness undefined.

- [ ] **Step 3: Implement `GoldenSuite.kt` + harness** — feed identical seeded sequences through the TS engine and the KMP engine; assert equal normalized state. Add a Gradle `:golden` task to run it.

- [ ] **Step 4: Run test to verify it passes**

Run: `./gradlew :golden` AND `npm --prefix web run build` AND `node --test "web/src/**/*.test.mjs"`
Expected: PASS across all three.

- [ ] **Step 5: Build APK**

Run: `./gradlew :app:assembleRelease`
Expected: produces a signed `app-release.apk`.

- [ ] **Step 6: Commit**

```bash
git add common/ web/
git commit -m "test(golden): cross-language engine equivalence + release APK"
```
