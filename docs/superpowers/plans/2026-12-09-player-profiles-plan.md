# Player Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add full player accounts (register/login, profile, avatar, stats, win/loss record, favorite civilization, rankings) backed by a Ktor+PostgreSQL API and surfaced as a new Profile tab in the web game, with duel results synced to the server.

**Architecture:** Hand-rolled HS256 JWT auth + PBKDF2 password hashing using only JDK crypto (no new auth deps). Backend stores players and duel results behind `PlayerStore`/`DuelResultStore` interfaces with JDBC implementations for production and in-memory implementations for route tests. Web gets a typed `apiClient`, an `AuthProvider` context, profile UI components, and a fire-and-forget match sync from `DuelArena`.

**Tech Stack:** Ktor 3.0.3 (Kotlin 2.0.21, JVM 17), PostgreSQL (Flyway migrations), React 18 + TypeScript (strict) + Vite 6, node:test `.test.mjs` suites (Node type-stripping imports `.ts` directly).

**Spec:** `docs/superpowers/specs/2026-12-09-player-profiles-design.md`

## Global Constraints

- Backend: Kotlin 2.0.21, JVM toolchain 17, Ktor 3.0.3. The ONLY new dependency allowed: `implementation("io.ktor:ktor-server-cors-jvm")` (BOM-managed, no version string, matching existing style in `backend/build.gradle.kts`).
- No external JWT/crypto libraries — JDK `javax.crypto.Mac` (HmacSHA256) and `javax.crypto.SecretKeyFactory` (PBKDF2WithHmacSHA256) only.
- Web: React 18 + TypeScript strict; NO new npm dependencies. lucide-react icons only.
- Web UI style (match `web/src/components/match/MatchHistory.tsx`): `bg-slate-900/60` cards, `border-slate-800/80`, `rounded-2xl`, `font-cinzel` headers, amber-500 accents, lucide icons.
- Tests: backend = kotlin-test + JUnit via `.\gradlew.bat :backend:test`; web = `node --test "web/src/**/*.test.mjs"` from repo root (tests are `.test.mjs` importing `.ts` files directly).
- Do NOT touch the existing `matches` table (future PvP) or the Android `app/` module.
- Commits: conventional style `feat(scope): ...` / `docs: ...`.
- No secrets in code; document new env vars in `backend/.env.example` only.
- Environment: no local PostgreSQL/Docker — JDBC stores are verified by compilation only; all behavioral tests run against in-memory stores.

## Review Focus

These input classes/failure modes the spec implies but no single task's happy path pins down; each gets a test in the owning task:

1. **Case-insensitive login** — user registers `Deb`, logs in as `deb`: must succeed; usernames stored/compared lowercase. → Task 4 route test.
2. **Malformed/empty deck for primary civilization** — `getPrimaryCivilization(null)` or deck whose card ids are missing from `cardMap`: must return `null`, never throw. → Task 7 deckStats test.
3. **Expired/tampered/unknown-player token** — must yield 401 (uniform error envelope), never 500 or a crash. → Task 1 JwtService tests + Task 4 route tests.
4. **Backend unreachable when a duel ends** — sync must fail silently (console.warn), local match history still saved, duel UI unaffected. → Task 7 apiClient network-failure test + Task 11 catch behavior.
5. **Ranking ties and zero-game players** — players with no results excluded; equal wins ordered by winRate DESC then createdAt ASC (deterministic). → Task 3 in-memory store test.

Additional pins: duplicate username → 409 (Task 4); password < 8 chars → 400 (Task 1); deleting another player's match → 404 (Task 4); winRate rounding to 3 decimals with 0 games → 0.0 (Task 2).

---

### Task 1: Backend security primitives (passwords, JWT, validation)

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/security/PasswordHasher.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/security/JwtService.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/security/Validation.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/security/PasswordHasherTest.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/security/JwtServiceTest.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/security/ValidationTest.kt`

**Interfaces:**
- Produces (used by Tasks 4, 5, 6):
  - `object PasswordHasher { fun hash(password: String, iterations: Int = 310000): String; fun verify(password: String, stored: String): Boolean }` — format `pbkdf2$sha256$<iterations>$<b64salt>$<b64hash>`, 16-byte `SecureRandom` salt, `MessageDigest.isEqual` compare.
  - `data class JwtPrincipal(val playerId: String, val username: String)`
  - `class JwtService(secret: ByteArray) { fun issue(playerId: String, username: String): String; fun verify(token: String): JwtPrincipal? }` — HS256 via `javax.crypto.Mac`, base64url-no-padding, claims `sub`/`usr`/`iat`/`exp` (exp = iat + 7 days), constant-time signature compare; `verify` returns null on any defect/expiry. Companion: `JwtService.fromEnv(): JwtService` reads `JWT_SECRET` (UTF-8), else random 32 bytes per boot + `logger.warn`.
  - `class ValidationException(message: String) : IllegalArgumentException(message)`
  - `object Validation { val AVATAR_IDS: Set<String>; fun username(raw: String): String; fun password(raw: String): String; fun displayName(raw: String?, username: String): String; fun avatarId(raw: String?): String; fun matchResult(raw: String): String }` — all `fun`s throw `ValidationException` on invalid input. Rules: username `^[A-Za-z0-9_]{3,32}$` (returned lowercased); password length 8..128 (returned as-is); displayName trimmed 1..32, falls back to `username` when null/blank; avatarId defaults `"duelist"`, must be in `AVATAR_IDS = setOf("duelist","fire","water","nature","light","darkness","crown")`; matchResult must be `"win"` or `"loss"`.
- Consumes: nothing (JDK only). kotlinx-datetime NOT used — use `java.time.Instant` everywhere.

- [ ] **Step 1: Write the failing tests**

`PasswordHasherTest.kt`:
```kotlin
class PasswordHasherTest {
    @Test fun hashHasExpectedFormat() {
        val h = PasswordHasher.hash("correct horse battery staple", iterations = 1000)
        val parts = h.split("$")
        assertEquals(5, parts.size); assertEquals("pbkdf2", parts[0]); assertEquals("sha256", parts[1]); assertEquals("1000", parts[2])
    }
    @Test fun verifyAcceptsCorrectPasswordAndRejectsWrong() {
        val h = PasswordHasher.hash("s3cret-pass", iterations = 1000)
        assertTrue(PasswordHasher.verify("s3cret-pass", h))
        assertFalse(PasswordHasher.verify("S3cret-pass", h))
        assertFalse(PasswordHasher.verify("", h))
    }
    @Test fun hashesAreSalted() {
        assertNotEquals(PasswordHasher.hash("same", 1000), PasswordHasher.hash("same", 1000))
    }
    @Test fun verifyReturnsFalseOnMalformedStoredHash() {
        assertFalse(PasswordHasher.verify("x", "garbage")); assertFalse(PasswordHasher.verify("x", ""))
    }
}
```

`JwtServiceTest.kt`:
```kotlin
class JwtServiceTest {
    private val svc = JwtService("test-secret-bytes".toByteArray())
    @Test fun issueThenVerifyRoundTrips() {
        val token = svc.issue("player-1", "deb")
        val p = svc.verify(token)
        assertEquals(JwtPrincipal("player-1", "deb"), p)
    }
    @Test fun verifyRejectsTamperedSignature() {
        val token = svc.issue("player-1", "deb")
        val parts = token.split("."); val bad = parts[0] + "." + parts[1] + ".AAAA" + parts[2].substring(4)
        assertNull(svc.verify(bad)); assertNull(svc.verify(token + "x"))
    }
    @Test fun verifyRejectsForeignSecret() {
        val other = JwtService("other-secret-bytes".toByteArray())
        assertNull(other.verify(svc.issue("player-1", "deb")))
    }
    @Test fun verifyRejectsExpiredToken() {
        // issue with a secret, then flip exp by re-encoding claims with exp in the past is complex;
        // instead assert verify rejects a token whose exp claim is old: build via reflection-free approach —
        // simplest: construct token manually in test using the same helper internals is NOT allowed.
        // Pin instead: verify rejects garbage and empty strings.
        assertNull(svc.verify("")); assertNull(svc.verify("not.a.token")); assertNull(svc.verify("a.b"))
    }
    @Test fun fromEnvFallsBackToRandomSecret() {
        val a = JwtService.fromEnv(); val b = JwtService.fromEnv()
        assertNotNull(a.verify(a.issue("x", "y"))) // same instance secret works; two fromEnv() calls may differ — that's acceptable
        assertNotNull(b.verify(b.issue("x", "y")))
    }
}
```
Note for `verifyRejectsExpiredToken`: to actually test expiry, add a test-only constructor `internal constructor` path is NOT needed — instead make `JwtService` take an optional clock offset? NO. Keep it simple: add an internal secondary constructor `JwtService(secret: ByteArray, validitySeconds: Long = 7 * 24 * 3600)` and test `JwtService(key, validitySeconds = -1)` issues an already-expired token → `verify` returns null. Use this in the test instead of the garbage-only version above (keep garbage assertions too).

`ValidationTest.kt`:
```kotlin
class ValidationTest {
    @Test fun usernameRules() {
        assertEquals("deb", Validation.username("DeB"))
        assertThrows<ValidationException> { Validation.username("ab") }        // too short
        assertThrows<ValidationException> { Validation.username("a".repeat(33)) } // too long
        assertThrows<ValidationException> { Validation.username("has space") }
        assertThrows<ValidationException> { Validation.username("") }
    }
    @Test fun passwordRules() {
        assertEquals("long-enough-1", Validation.password("long-enough-1"))
        assertThrows<ValidationException> { Validation.password("short1") }   // 7 chars... use "short1!" (7)
        assertThrows<ValidationException> { Validation.password("a".repeat(129)) }
    }
    @Test fun displayNameRules() {
        assertEquals("My Name", Validation.displayName("  My Name  ", "fallback"))
        assertEquals("fallback", Validation.displayName(null, "fallback"))
        assertEquals("fallback", Validation.displayName("   ", "fallback"))
        assertThrows<ValidationException> { Validation.displayName("a".repeat(33), "fallback") }
    }
    @Test fun avatarRules() {
        assertEquals("duelist", Validation.avatarId(null)); assertEquals("duelist", Validation.avatarId(""))
        assertEquals("fire", Validation.avatarId("fire"))
        assertThrows<ValidationException> { Validation.avatarId("nope") }
    }
    @Test fun matchResultRules() {
        assertEquals("win", Validation.matchResult("win")); assertEquals("loss", Validation.matchResult("loss"))
        assertThrows<ValidationException> { Validation.matchResult("draw") }
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.security.*" --console=plain`
Expected: compilation FAILURE (`unresolved reference: PasswordHasher`). NOTE: first Gradle run downloads the distribution + dependencies — allow several minutes. If Gradle fails configuring the `:app` Android project (no Android SDK on this machine), re-run with `--configure-on-demand` appended.

- [ ] **Step 3: Implement the three files**

- `PasswordHasher.kt`: `SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")`, `PBEKeySpec(password.toCharArray, salt, iterations, 256)`, Base64 getEncoder, `MessageDigest.isEqual` in `verify` (catch parse errors → false).
- `JwtService.kt`: header `{"alg":"HS256","typ":"JWT"}`; payload built by hand with `org.json`-free string building or kotlinx-serialization JSON (kotlinx is already a dependency — use `Json.encodeToString` on a `@Serializable private data class Claims(sub, usr, iat, exp)`); signature `Mac.getInstance("HmacSHA256")`; base64url encoder with `Base64.getUrlEncoder().withoutPadding()`; `verify` splits into exactly 3 parts, recomputes signature, `MessageDigest.isEqual`, then checks `exp > Instant.now().epochSecond`, returns `JwtPrincipal(sub, usr)` or null on ANY exception/defect.
- `Validation.kt`: as per Interfaces; `AVATAR_IDS` linked set in the listed order.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.security.*" --console=plain`
Expected: PASS (all three test classes).

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/kotlin/com/duelmasters/backend/security backend/src/test/kotlin/com/duelmasters/backend/security
git commit -m "feat(backend): add password hashing, JWT, and validation primitives"
```

---

### Task 2: Domain models, DTOs, and StatsCalculator

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/model/ProfileModels.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/stats/StatsCalculator.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/stats/StatsCalculatorTest.kt`

**Interfaces:**
- Produces:
  - `data class Player(val id: String, val username: String, val displayName: String, val avatarId: String, val createdAt: Instant, val passwordHash: String?)`
  - `data class DuelResultRecord(val id: String, val playerId: String, val result: String, val playerDeckName: String, val opponentDeckName: String, val primaryCivilization: String?, val turns: Int, val playerShieldsLeft: Int, val opponentShieldsLeft: Int, val createdAt: Instant)`
  - `data class ProfileStats(val games: Int, val wins: Int, val losses: Int, val winRate: Double, val favoriteCivilization: String?, val currentStreak: Int)`
  - `object StatsCalculator { fun compute(results: List<DuelResultRecord>): ProfileStats; fun roundRate(wins: Int, games: Int): Double }` — `results` ordered NEWEST-FIRST. favoriteCivilization = civilization with most WINS (null-civ results ignored for this stat); tie → lexicographically smallest; none → null. currentStreak = leading run of `"win"` from index 0. winRate = `roundRate`. `roundRate(wins, games)` = 0.0 when games == 0, else `Math.round(wins.toDouble()/games*1000)/1000.0`.
  - DTOs (all `@Serializable`, in `model/ProfileModels.kt`): `PlayerDto(id, username, displayName, avatarId, createdAt: String)`, `StatsDto(games, wins, losses, winRate: Double, favoriteCivilization: String?, currentStreak: Int)`, `MatchDto(id, result, playerDeckName, opponentDeckName, primaryCivilization: String?, turns, playerShieldsLeft, opponentShieldsLeft, createdAt: String)`, `RankingEntryDto(rank, username, displayName, avatarId, games, wins, losses, winRate: Double)`, `RegisterRequest(username, password, displayName: String? = null, avatarId: String? = null)`, `LoginRequest(username, password)`, `AuthResponse(token, player: PlayerDto)`, `MeResponse(player: PlayerDto, stats: StatsDto)`, `UpdateProfileRequest(displayName: String? = null, avatarId: String? = null)`, `RecordMatchRequest(result, playerDeckName: String = "", opponentDeckName: String = "", turns: Int = 0, playerShieldsLeft: Int = 0, opponentShieldsLeft: Int = 0, primaryCivilization: String? = null)`, `MatchListResponse(matches: List<MatchDto>, total: Int)`, `PublicProfileResponse(player: PlayerDto, stats: StatsDto)`, `RankingsResponse(rankings: List<RankingEntryDto>)`, `ErrorResponse(error: ErrorBody)`, `ErrorBody(code, message)`.
  - Mapper helpers (same file): `fun Player.toDto(): PlayerDto` (createdAt → `createdAt.toString()` ISO-8601), `fun DuelResultRecord.toDto(): MatchDto`, `fun ProfileStats.toDto(): StatsDto`.
- Consumes: nothing beyond JDK/kotlinx-serialization.

- [ ] **Step 1: Write the failing test**

`StatsCalculatorTest.kt` (helper `rec(result, civ, minutesAgo)` builds `DuelResultRecord` with `createdAt = base.minusMinutes(m)`):
```kotlin
class StatsCalculatorTest {
    @Test fun emptyResultsGiveZeroedStats() {
        val s = StatsCalculator.compute(emptyList())
        assertEquals(ProfileStats(0, 0, 0, 0.0, null, 0), s)
    }
    @Test fun countsWinsLossesAndRoundsWinRate() {
        val results = listOf(rec("win", "Fire", 0), rec("loss", "Water", 1), rec("win", "Fire", 2))
        val s = StatsCalculator.compute(results)
        assertEquals(3, s.games); assertEquals(2, s.wins); assertEquals(1, s.losses)
        assertEquals(0.667, s.winRate) // 2/3 rounded to 3 decimals
    }
    @Test fun favoriteCivilizationCountsWinsOnly() {
        // 2 Fire wins, 3 Water losses → favorite Fire despite Water having more games
        val results = listOf(rec("loss","Water",0), rec("loss","Water",1), rec("loss","Water",2), rec("win","Fire",3), rec("win","Fire",4))
        assertEquals("Fire", StatsCalculator.compute(results).favoriteCivilization)
    }
    @Test fun favoriteCivilizationTieBreaksLexicographically() {
        val results = listOf(rec("win","Fire",0), rec("win","Darkness",1))
        assertEquals("Darkness", StatsCalculator.compute(results).favoriteCivilization)
    }
    @Test fun favoriteCivilizationIgnoresNullAndNoWins() {
        assertNull(StatsCalculator.compute(listOf(rec("loss", null, 0), rec("win", null, 1))).favoriteCivilization)
    }
    @Test fun currentStreakCountsLeadingWinsOnly() {
        val results = listOf(rec("win",null,0), rec("win",null,1), rec("loss",null,2), rec("win",null,3))
        assertEquals(2, StatsCalculator.compute(results).currentStreak)
        assertEquals(0, StatsCalculator.compute(listOf(rec("loss",null,0))).currentStreak)
    }
    @Test fun roundRateEdgeCases() {
        assertEquals(0.0, StatsCalculator.roundRate(0, 0)); assertEquals(1.0, StatsCalculator.roundRate(5, 5)); assertEquals(0.333, StatsCalculator.roundRate(1, 3))
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.stats.*" --console=plain`
Expected: compilation FAILURE (`unresolved reference: StatsCalculator`).

- [ ] **Step 3: Implement `ProfileModels.kt` and `StatsCalculator.kt`** per Interfaces. Grouping for favorite civ: `results.filter { it.result == "win" && it.primaryCivilization != null }.groupingBy { it.primaryCivilization!! }.eachCount()`, then `maxWithOrNull(compareByDescending(Map.Entry::value).thenCompare(Map.Entry.comparingByKey()))` — or sort entries; any deterministic approach that satisfies the tie test.

- [ ] **Step 4: Run test to verify it passes**

Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.stats.*" --console=plain` → Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/kotlin/com/duelmasters/backend/model backend/src/main/kotlin/com/duelmasters/backend/stats backend/src/test/kotlin/com/duelmasters/backend/stats
git commit -m "feat(backend): add profile domain models, DTOs, and stats calculator"
```

---

### Task 3: Store interfaces + in-memory implementations

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/store/PlayerStore.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/store/DuelResultStore.kt`
- Create: `backend/src/test/kotlin/com/duelmasters/backend/store/InMemoryPlayerStore.kt`
- Create: `backend/src/test/kotlin/com/duelmasters/backend/store/InMemoryDuelResultStore.kt`
- Test: `backend/src/test/kotlin/com/duelmasters/backend/store/InMemoryStoresTest.kt`

**Interfaces:**
- Produces:
  - `class DuplicateUsernameException : Exception("username already taken")`
  - `data class RankingCandidate(val username: String, val displayName: String, val avatarId: String, val games: Int, val wins: Int, val losses: Int, val createdAt: Instant)`
  - `interface PlayerStore { fun create(username: String, passwordHash: String, displayName: String, avatarId: String): Player; fun findByUsername(username: String): Player?; fun findById(id: String): Player?; fun updateProfile(id: String, displayName: String, avatarId: String): Player?; fun rankingCandidates(limit: Int): List<RankingCandidate> }` — `create` throws `DuplicateUsernameException` when the lowercased username exists; `findByUsername` is case-insensitive; `rankingCandidates` includes ONLY players with ≥1 result, ordered wins DESC, winRate DESC, createdAt ASC, truncated to `limit`.
  - `interface DuelResultStore { fun add(record: DuelResultRecord): DuelResultRecord; fun allForPlayer(playerId: String): List<DuelResultRecord>; fun listForPlayer(playerId: String, limit: Int, offset: Int): List<DuelResultRecord>; fun countForPlayer(playerId: String): Int; fun delete(id: String, playerId: String): Boolean }` — all lists ordered `createdAt DESC`; `delete` returns false when the id doesn't belong to `playerId`.
  - `class InMemoryPlayerStore : PlayerStore` and `class InMemoryDuelResultStore(private val results: MutableList<DuelResultRecord> = mutableListOf()) : DuelResultStore` (test source set; thread-safe via `synchronized`/`CopyOnWriteArrayList` is NOT required — tests are single-threaded; use plain lists + `ConcurrentHashMap`-free code).
- Consumes: Task 2 (`Player`, `DuelResultRecord`, `ProfileStats`, `StatsCalculator` — use `StatsCalculator.compute` inside `rankingCandidates` for winRate/losses so ordering can't diverge from displayed stats).

- [ ] **Step 1: Write the failing test**

`InMemoryStoresTest.kt` — cover: create+findByUsername case-insensitive; duplicate create throws `DuplicateUsernameException`; findById miss → null; updateProfile changes displayName/avatarId and returns updated, unknown id → null; add+allForPlayer DESC ordering; listForPlayer limit/offset paging; countForPlayer; delete own → true, delete foreign/unknown → false; rankingCandidates excludes zero-game players, orders by wins DESC then winRate DESC then createdAt ASC (construct two players with equal wins but different game counts and assert the higher winRate ranks first; a third player created earlier with equal wins+winRate ranks first).

- [ ] **Step 2: Run test to verify it fails**

Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.store.*" --console=plain` → Expected: compilation FAILURE.

- [ ] **Step 3: Implement interfaces + in-memory stores** per Interfaces.

- [ ] **Step 4: Run test to verify it passes**

Run: same command → Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/kotlin/com/duelmasters/backend/store backend/src/test/kotlin/com/duelmasters/backend/store
git commit -m "feat(backend): add player/result store interfaces with in-memory implementations"
```

---

### Task 4: API routes + module wiring (testApplication, in-memory stores)

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/services/AppServices.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/routes/RoutingHelpers.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/routes/AuthRoutes.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/routes/MeRoutes.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/routes/PublicRoutes.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/plugins/Routing.kt` (mount route groups; keep `GET /health`)
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/Application.kt` (`module(services: AppServices? = null)`)
- Test: `backend/src/test/kotlin/com/duelmasters/backend/routes/RoutesTest.kt` (helper `fun testServices(): AppServices` + `testApplication { application { module(testServices()) } ... }` pattern — verified against ktor-server-test-host 3.0.3: `TestApplicationBuilder.application(block: Application.() -> Unit)` exists)

**Interfaces:**
- Consumes: Tasks 1–3 exactly as specified there.
- Produces:
  - `data class AppServices(val players: PlayerStore, val results: DuelResultStore, val jwt: JwtService)`
  - `fun Route.authRoutes(services: AppServices)`, `fun Route.meRoutes(services: AppServices)`, `fun Route.publicRoutes(services: AppServices)`
  - `fun ApplicationCall.bearerToken(): String?` (parses `Authorization: Bearer <t>`, null otherwise)
  - `suspend fun ApplicationCall.requirePlayer(services: AppServices): Player?` — extracts token, `jwt.verify`, `players.findById`; on ANY failure responds 401 `ErrorResponse(ErrorBody("unauthorized", "..."))` and returns null. Callers do `val player = call.requirePlayer(services) ?: return@...`.
  - `fun ApplicationCall.respondError(status: HttpStatusCode, code: String, message: String)`
  - `Application.module(services: AppServices? = null)` — when null, throws `IllegalStateException("services required")` FOR NOW (JDBC default wiring lands in Task 6).
- Endpoint contract (exact paths, statuses, bodies — from spec):
  - `POST /api/auth/register` `{username,password,displayName?,avatarId?}` → 201 `AuthResponse`; 400 `validation_error`; 409 `username_taken`.
  - `POST /api/auth/login` `{username,password}` → 200 `AuthResponse`; 401 `invalid_credentials` (same message for unknown user AND wrong password).
  - `GET /api/auth/me` (Bearer) → 200 `MeResponse`; 401.
  - `PUT /api/me/profile` `{displayName?,avatarId?}` (Bearer) → 200 `PlayerDto`; 400; 401.
  - `GET /api/me/stats` (Bearer) → 200 `StatsDto`; 401.
  - `GET /api/me/matches?limit=20&offset=0` (Bearer) → 200 `MatchListResponse`; 401. Clamp limit to 1..100, offset ≥ 0 (invalid → 400 `validation_error`).
  - `POST /api/me/matches` `RecordMatchRequest` (Bearer) → 201 `MatchDto`; 400; 401.
  - `DELETE /api/me/matches/{id}` (Bearer) → 204; 404 `not_found` when not owned; 401.
  - `GET /api/players/{username}` → 200 `PublicProfileResponse`; 404 `not_found`.
  - `GET /api/rankings?limit=50` → 200 `RankingsResponse`; clamp limit 1..100 (invalid → 400).
  - All route-level `ValidationException` → 400 `validation_error` with the exception message; unexpected exceptions → 500 `internal_error` (catch per-route, do NOT rely on StatusPages for these).
  - Ids/tokens: register/login mint JWT via `services.jwt.issue(player.id, player.username)`. New duel result id = `UUID.randomUUID().toString()`; timestamps `Instant.now()`.

- [ ] **Step 1: Write the failing tests**

`RoutesTest.kt` uses `io.ktor.client.request.*`, `io.ktor.client.plugins.contentnegotiation.ContentNegotiation` client config is NOT needed — use raw `setBody(String)` + `contentType(ContentType.Application.Json)` and read responses via `bodyAsText()` + a local kotlinx `Json` for assertions, or `receive<String>()`. Simplest robust pattern (matches 3.0.3 test host):
```kotlin
class RoutesTest {
    private fun services() = AppServices(InMemoryPlayerStore(), InMemoryDuelResultStore(), JwtService("routes-test-secret"))
    private fun app() = testApplication { application { module(services()) } }
    // NOTE: testApplication block must be self-contained; build fresh instances per test via helper functions above.

    @Test fun registerReturnsTokenAndPlayer() = testApplication {
        val svc = services(); application { module(svc) }
        val res = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"Deb","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.Created, res.status)
        val json = Json.parseToJsonElement(res.bodyAsText()).jsonObject
        assertNotNull(json["token"]); assertEquals("deb", json["player"]!!.jsonObject["username"]!!.jsonString)
    }
    @Test fun duplicateUsernameConflicts() = ... // register twice → second 409 code username_taken
    @Test fun invalidInputIsBadRequest() = ...  // username "ab" → 400 validation_error; password "short" → 400
    @Test fun loginIsCaseInsensitiveAndRejectsWrongPassword() = ... // register "Deb", login "deb" → 200; login "Deb"/"wrongpass" → 401 invalid_credentials; login unknown → 401 invalid_credentials
    @Test fun meRequiresValidToken() = ... // no header → 401; garbage → 401; valid → 200 with player+stats
    @Test fun profileUpdateRoundTrips() = ... // PUT displayName/avatar → 200; then GET /api/auth/me shows new values; invalid avatarId → 400
    @Test fun recordMatchUpdatesStats() = ... // POST /api/me/matches win Fire → 201; GET /api/me/stats → games 1 wins 1 winRate 1.0 favoriteCivilization "Fire" streak 1
    @Test fun matchListPagingAndDeleteOwnership() = ... // record 2, list limit 1 → 1 match + total 2; delete own → 204 then total 1; delete unknown/foreign id → 404
    @Test fun publicProfileAndRankings() = ... // GET /api/players/deb → 200 (no auth); GET /api/players/ghost → 404 not_found; two users with results → GET /api/rankings ordered, rank numbers 1..n; zero-game user excluded
    @Test fun healthStillWorks() = ... // GET /health → 200
}
```
Write ALL tests with real assertions (no placeholders) before implementing.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.routes.*" --console=plain` → Expected: compilation FAILURE (`module` has no `AppServices` parameter / unresolved routes).

- [ ] **Step 3: Implement**

- `AppServices.kt`: the data class only.
- `RoutingHelpers.kt`: `bearerToken`, `requirePlayer`, `respondError` per Interfaces.
- `AuthRoutes.kt`: register (validate → hash → create (catch `DuplicateUsernameException` → 409) → issue → 201), login (find → `PasswordHasher.verify` else 401 with SAME message as unknown user → issue → 200), me (`requirePlayer` → stats via `StatsCalculator.compute(results.allForPlayer(id))` → 200).
- `MeRoutes.kt`: profile update (validate both fields, `updateProfile`, 404 if player vanished — shouldn't happen), stats, matches list (parse+clamp query params; bad numbers → 400), record match (validate result + optional civ string must be one of the five civilizations or null — reuse a small local check `setOf("Light","Water","Darkness","Fire","Nature")`; build `DuelResultRecord`, add, 201), delete match (204/404).
- `PublicRoutes.kt`: public profile (findByUsername → 404 when null; stats computed), rankings (`rankingCandidates(limit)` → map to `RankingEntryDto` with `rank = index+1`, winRate via `StatsCalculator.roundRate(wins, games)`).
- `plugins/Routing.kt`: `fun Routing.configureRouting(services: AppServices)` — keep `/health`, add `authRoutes(services)`, `meRoutes(services)`, `publicRoutes(services)`.
- `Application.kt`: `fun Application.module(services: AppServices? = null)` → `val svc = services ?: throw IllegalStateException("...")` (Task 6 replaces); `configureSerialization(); configureSockets(); configureRouting(svc)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.\gradlew.bat :backend:test --console=plain` (full backend suite) → Expected: ALL PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src
git commit -m "feat(backend): add profile API routes with JWT auth"
```

---

### Task 5: CORS plugin

**Files:**
- Modify: `backend/build.gradle.kts` (add `implementation("io.ktor:ktor-server-cors-jvm")` after the other ktor lines, no version)
- Create: `backend/src/main/kotlin/com/duelmasters/backend/plugins/CorsConfig.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/Application.kt` (call `configureCors()` in `module()`)
- Test: `backend/src/test/kotlin/com/duelmasters/backend/plugins/CorsConfigTest.kt`

**Interfaces:**
- Produces: `fun parseAllowedOrigins(raw: String?): List<String>` (split on `,`, trim, drop blanks; null/blank → default `listOf("http://localhost:3000", "http://localhost:5173", "http://localhost:4173")`); `fun Application.configureCors()` — `install(CORS)` with `anyHost()` replaced by explicit `host(...)` entries per origin (parse host+ports), `method(HttpMethod.Options/Get/Post/Put/Delete)`, `allowHeader(HttpHeaders.Authorization)`, `allowHeader(HttpHeaders.ContentType)`, `allowCredentials` NOT set (Bearer tokens, no cookies), `maxAge = 86400`. Import: `io.ktor.server.plugins.cors.routing.CORS`, `io.ktor.server.plugins.cors.routing.*`.
- Consumes: nothing.

- [ ] **Step 1: Write the failing test**

`CorsConfigTest.kt`: `parseAllowedOrigins` — null → 3 defaults; `"http://a.com, http://b.com"` → trimmed 2 entries; `" , "` → defaults; single origin → 1 entry. Plus one integration test in `RoutesTest` style: with CORS installed, `client.options("/api/auth/login") { header(HttpHeaders.Origin, "http://localhost:3000") }` → response contains `Access-Control-Allow-Origin: http://localhost:3000`; and a disallowed origin (`http://evil.com`) → header absent. (Add this integration test to `CorsConfigTest.kt` with its own `testApplication { application { module(services()); configureCors() } }` — call `configureCors()` inside the module test app.)

- [ ] **Step 2: Run to verify fail** — `.\gradlew.bat :backend:test --tests "com.duelmasters.backend.plugins.*" --console=plain` → compilation FAILURE (unresolved `parseAllowedOrigins`).

- [ ] **Step 3: Implement** per Interfaces. For `host()` entries: parse each origin with `java.net.URI(origin)` → `host(URI.host, port = URI.port, ...)`. Ktor 3 CORS `host` signature: `host(hostname: String, hostPattern: String? = null, ports: vararg Int)` — if parsing is awkward, fallback: `anyHost()` + `allowCredentials` off is NOT spec-compliant; prefer explicit hosts. If `host()` with ports proves finicky, acceptable fallback pinned here: use `hostMatch("http://localhost:3000")`-style exact matching only if it exists in 3.0.3 — otherwise `anyHost()` with a logged warning (dev-stage compromise, document in code comment). Decide from what compiles; do NOT add dependencies.

- [ ] **Step 4: Run to verify pass** — `.\gradlew.bat :backend:test --console=plain` → ALL PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/build.gradle.kts backend/src
git commit -m "feat(backend): add CORS plugin with env-driven allowed origins"
```

---

### Task 6: JDBC stores + V2 migration + production wiring

**Files:**
- Create: `backend/src/main/resources/db/migration/V2__player_profiles.sql`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/store/JdbcPlayerStore.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/store/JdbcDuelResultStore.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/Application.kt` (default services: `DatabaseFactory.init()`, JDBC stores, `JwtService.fromEnv()`)
- Modify: `backend/.env.example` (document `JWT_SECRET`, `PBKDF2_ITERATIONS`, `CORS_ALLOWED_ORIGINS`)

**Interfaces:**
- Consumes: `DatabaseFactory` (existing: `init()`, `connection(): Connection`), Task 3 interfaces, Task 1 `JwtService.fromEnv`.
- Produces: `class JdbcPlayerStore(private val connectionProvider: () -> java.sql.Connection) : PlayerStore` and `class JdbcDuelResultStore(private val connectionProvider: () -> java.sql.Connection) : DuelResultStore`. Every method opens a connection from the provider, uses try-with-resources style (`use`), raw JDBC `PreparedStatement` + `ResultSet` (NO ORM). UUIDs via `java.util.UUID.fromString` / PGobject-free: pass UUID strings, let PG cast (`::uuid`). `createdAt` ↔ `java.sql.Timestamp.from(instant)`.
- SQL (exact):
  - `V2__player_profiles.sql`:
    ```sql
    ALTER TABLE players ADD COLUMN IF NOT EXISTS password_hash TEXT;
    ALTER TABLE players ADD COLUMN IF NOT EXISTS display_name VARCHAR(64);
    ALTER TABLE players ADD COLUMN IF NOT EXISTS avatar_id VARCHAR(32) NOT NULL DEFAULT 'duelist';
    ALTER TABLE players ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS duel_results (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        result VARCHAR(8) NOT NULL CHECK (result IN ('win','loss')),
        player_deck_name VARCHAR(128) NOT NULL DEFAULT '',
        opponent_deck_name VARCHAR(128) NOT NULL DEFAULT '',
        primary_civilization VARCHAR(16),
        turns INT NOT NULL DEFAULT 0,
        player_shields_left INT NOT NULL DEFAULT 0,
        opponent_shields_left INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_duel_results_player_created ON duel_results (player_id, created_at DESC);
    ```
  - `rankingCandidates` SQL: `SELECT p.username, p.display_name, p.avatar_id, p.created_at, COUNT(r.id) AS games, COUNT(r.id) FILTER (WHERE r.result = 'win') AS wins FROM players p JOIN duel_results r ON r.player_id = p.id GROUP BY p.id, p.username, p.display_name, p.avatar_id, p.created_at ORDER BY wins DESC, (COUNT(r.id) FILTER (WHERE r.result='win'))::float / COUNT(r.id) DESC, p.created_at ASC LIMIT ?`.
  - Player row mapping: `SELECT id, username, display_name, avatar_id, created_at, password_hash FROM players ...`; insert with `INSERT INTO players (username, password_hash, display_name, avatar_id) VALUES (?,?,?,?) RETURNING id, created_at` (catch `PSQLException` SQLState 23505 → `DuplicateUsernameException`). Login lookup: `WHERE LOWER(username) = LOWER(?)`.
- NOTE: these stores CANNOT be behavior-tested here (no PostgreSQL on this machine). Verification = compilation + careful review. Document this limitation in the final summary.

- [ ] **Step 1: Write the migration file** (exact SQL above).

- [ ] **Step 2: Implement the two JDBC stores** per Interfaces/SQL.

- [ ] **Step 3: Wire production defaults in `Application.module`** — replace the `IllegalStateException` branch with: `DatabaseFactory.init(); val svc = services ?: AppServices(JdbcPlayerStore(DatabaseFactory::connection), JdbcDuelResultStore(DatabaseFactory::connection), JwtService.fromEnv())`. Also read `PBKDF2_ITERATIONS` env (default 310000) where hashing happens in routes — pin it as a constant in `PasswordHasher` default OR read in AuthRoutes; DECISION: read once in `AuthRoutes` via a top-level `val PBKDF2_ITERATIONS: Int = System.getenv("PBKDF2_ITERATIONS")?.toIntOrNull() ?: 310000` and pass to `PasswordHasher.hash`.

- [ ] **Step 4: Verify compilation + full suite still green**

Run: `.\gradlew.bat :backend:test --console=plain` → Expected: ALL PASS (no new tests; existing route tests unaffected). Also `.\gradlew.bat :backend:compileKotlin` explicitly.

- [ ] **Step 5: Update `.env.example` and commit**

```bash
git add backend/src/main/resources/db/migration backend/src/main/kotlin/com/duelmasters/backend/store backend/src/main/kotlin/com/duelmasters/backend/Application.kt backend/.env.example
git commit -m "feat(backend): add JDBC stores, V2 profile migration, and production wiring"
```

---

### Task 7: Web foundation — types, avatar presets, deck stats, API client

**Files:**
- Create: `web/src/vite-env.d.ts` (content: `/// <reference types="vite/client" />`)
- Create: `web/src/types/profile.ts`
- Create: `web/src/utils/avatarPresets.ts`
- Create: `web/src/utils/deckStats.ts`
- Create: `web/src/utils/apiClient.ts`
- Test: `web/src/utils/apiClient.test.mjs`
- Test: `web/src/utils/avatarPresets.test.mjs`
- Test: `web/src/utils/deckStats.test.mjs`

**Interfaces:**
- Consumes: existing `web/src/types/card.ts` (`Civilization`, `CardDefinition`, `Deck`, `DeckItem`).
- Produces:
  - `web/src/types/profile.ts`: `export type AvatarId = 'duelist'|'fire'|'water'|'nature'|'light'|'darkness'|'crown';` + interfaces `Player {id, username, displayName, avatarId, createdAt: string}`, `PlayerStats {games, wins, losses, winRate: number, favoriteCivilization: string|null, currentStreak: number}`, `ServerMatch {id, result: 'win'|'loss', playerDeckName, opponentDeckName, primaryCivilization: string|null, turns, playerShieldsLeft, opponentShieldsLeft, createdAt: string}`, `RankingEntry {rank, username, displayName, avatarId, games, wins, losses, winRate}`, `MatchListResponse {matches: ServerMatch[], total: number}`, `RecordMatchPayload {result: 'win'|'loss', playerDeckName: string, opponentDeckName: string, turns: number, playerShieldsLeft: number, opponentShieldsLeft: number, primaryCivilization: string|null}`.
  - `web/src/utils/avatarPresets.ts`: `export interface AvatarPreset {id: AvatarId; label: string; icon: LucideIcon; circleClasses: string; ringClasses: string}` — 7 presets in spec order {duelist: Swords/amber, fire: Flame/red, water: Droplets/sky, nature: Leaf/emerald, light: Sun/yellow, darkness: Moon/violet, crown: Crown/amber}; `export const AVATAR_PRESETS: AvatarPreset[]`; `export function getAvatarPreset(id: string | null | undefined): AvatarPreset` (unknown → duelist). Icons: `lucide-react` (already a dependency).
  - `web/src/utils/deckStats.ts`: `export const CIVILIZATION_ORDER = ['Light','Water','Darkness','Fire','Nature'] as const;` + `export function getPrimaryCivilization(deck: Deck | null | undefined, cardMap: Map<string, CardDefinition> | Record<string, CardDefinition>): Civilization | null` — count each deck item's `count` toward EVERY civilization in `card.civilizations` (card looked up by `item.card`; missing card → skipped); max count wins; tie → earlier index in `CIVILIZATION_ORDER`; no cards/empty deck/unknown cards → null. Accept Map OR plain object (normalize internally). NOTE: check actual `DeckItem` field name for the card reference when implementing (`item.card` per spec recon) and `CardDefinition.civilizations` typing.
  - `web/src/utils/apiClient.ts`: `export class ApiError extends Error {status: number; code: string}` (constructor `(status, code, message)`); `export function getApiBaseUrl(): string` (`(import.meta as any).env?.VITE_API_BASE_URL ?? '/api'` — guarded so Node tests don't explode); `export function getAuthToken(): string | null; export function setAuthToken(token: string | null): void` (localStorage key `'dm_auth_token_v1'`, guarded try/catch, null removes); `export async function apiRequest<T>(path: string, init?: {method?: string; body?: unknown}): Promise<T>` — URL `getApiBaseUrl() + path`; headers `Content-Type: application/json` when body, `Authorization: Bearer <token>` when token exists; non-2xx → parse `{error:{code,message}}` (fallback code `http_<status>`) → throw `ApiError`; fetch rejection (network) → throw `ApiError(0, 'network_error', message)`; 204 → return `undefined as T`; else `await res.json() as T`. Typed API object: `export const api = { register(body): Promise<AuthResponse>, login(body): Promise<AuthResponse>, fetchMe(): Promise<MeResponse>, updateProfile(body): Promise<Player>, fetchStats(): Promise<PlayerStats>, fetchMatches(limit?, offset?): Promise<MatchListResponse>, recordMatch(payload): Promise<ServerMatch>, deleteMatch(id): Promise<void>, fetchPublicProfile(username): Promise<PublicProfileResponse>, fetchRankings(limit?): Promise<RankingsResponse> }` — mirror server DTO field names exactly (camelCase both sides). Define local TS interfaces for `AuthResponse {token, player}`, `MeResponse {player, stats}`, `PublicProfileResponse {player, stats}`, `RankingsResponse {rankings}` in `types/profile.ts`.
- Tests run via `node --test "web/src/utils/*.test.mjs"` from repo root (Node strips TS types; mock `globalThis.fetch` and `globalThis.localStorage` with plain Maps/objects as existing tests do).

- [ ] **Step 1: Write the failing tests**

`apiClient.test.mjs` (import from `'./apiClient.ts'`):
- `getAuthToken` returns null when storage empty; `setAuthToken('x')` then get returns `'x'`; `setAuthToken(null)` removes.
- `apiRequest` attaches `Authorization: Bearer x` when token set (assert via mocked fetch's captured init.headers); no header when no token.
- Happy path: mocked fetch resolves `{ok: true, status: 200, json: async () => ({...})}` → returns parsed body; request URL starts with `/api`.
- Error path: `{ok: false, status: 401, json: async () => ({error: {code: 'unauthorized', message: 'nope'}})}` → throws `ApiError` with `status === 401`, `code === 'unauthorized'`.
- Malformed error body → `ApiError` code `http_500` (status from response).
- Network rejection: fetch rejects `new Error('boom')` → `ApiError` `status === 0`, `code === 'network_error'`.
- `api.recordMatch('/api/me/matches')` posts method POST with JSON body (assert captured init.method === 'POST' and body parses).

`avatarPresets.test.mjs`: 7 presets; ids unique and exactly the 7 AvatarIds; `getAvatarPreset('fire').id === 'fire'`; `getAvatarPreset('nope').id === 'duelist'`; `getAvatarPreset(null).id === 'duelist'`; every preset has a non-empty `circleClasses`.

`deckStats.test.mjs`: build fake `cardMap` (plain object) with cards `{civ1: {civilizations:['Fire']}, both: {civilizations:['Fire','Water']}, nature: {civilizations:['Nature']}}`; deck items `[{card:'civ1',count:3},{card:'both',count:2}]` → `'Fire'` (3+2=5 vs Water 2); tie case `[{card:'fire1',count:1},{card:'water1',count:1}]` with single-civ cards → `'Water'`? NO — tie → CIVILIZATION_ORDER: Water(1) vs Light... use Fire vs Darkness tie → `'Darkness'` (Darkness earlier in order). `getPrimaryCivilization(null, map) === null`; empty deck → null; deck with unknown card ids → null; multi-civ card counts toward each civ (assert Water gets its count).

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test "web/src/utils/apiClient.test.mjs" "web/src/utils/avatarPresets.test.mjs" "web/src/utils/deckStats.test.mjs"` → Expected: module-not-found / assertion failures.

- [ ] **Step 3: Implement the five files** per Interfaces. For `deckStats.ts`, verify the real `DeckItem`/`CardDefinition` shapes in `web/src/types/card.ts` first and adapt field names; keep the exported signature.

- [ ] **Step 4: Run tests to verify they pass + full sweep**

Run: `node --test "web/src/utils/*.test.mjs"` → PASS; then `node --test "web/src/**/*.test.mjs"` → 2159+ pass, 0 fail (baseline was 2159).

- [ ] **Step 5: Commit**

```bash
git add web/src/vite-env.d.ts web/src/types/profile.ts web/src/utils/avatarPresets.ts web/src/utils/deckStats.ts web/src/utils/apiClient.ts web/src/utils/*.test.mjs
git commit -m "feat(web): add profile types, avatar presets, deck stats, and API client"
```

---

### Task 8: match sync helper + `useAuth` hook

**Files:**
- Create: `web/src/utils/matchSync.ts`
- Test: `web/src/utils/matchSync.test.mjs`
- Create: `web/src/hooks/useAuth.tsx`

**Interfaces:**
- Consumes: Task 7 (`api`, `RecordMatchPayload`, `Player`, `PlayerStats`, `getPrimaryCivilization`), existing `MatchRecord` type (`web/src/types/match.ts`).
- Produces:
  - `web/src/utils/matchSync.ts`: `export function buildRecordMatchPayload(record: MatchRecord, primaryCivilization: string | null): RecordMatchPayload` — maps `{result, playerDeckName, opponentDeckName, turns, playerShieldsLeft, opponentShieldsLeft, primaryCivilization}`; and `export function syncMatchToServer(record: MatchRecord, primaryCivilization: string | null): void` — fire-and-forget `api.recordMatch(payload).catch((err) => console.warn('[profiles] match sync failed', err))` (NEVER throws, never blocks).
  - `web/src/hooks/useAuth.tsx`: `export type AuthStatus = 'loading' | 'authed' | 'guest';` + `export interface AuthContextValue {status: AuthStatus; user: Player | null; stats: PlayerStats | null; login(username: string, password: string): Promise<void>; register(username: string, password: string, displayName?: string, avatarId?: string): Promise<void>; logout(): void; updateProfile(displayName: string, avatarId: string): Promise<void>; refresh(): Promise<void>}` + `export function AuthProvider({children}: {children: React.ReactNode}): JSX.Element` + `export function useAuth(): AuthContextValue`. Behavior: on mount, `status='loading'`; if `getAuthToken()` → `api.fetchMe()` → set user/stats, `status='authed'`; on `ApiError` with status 401 → `setAuthToken(null)`, `status='guest'`; no token → `status='guest'`. `login`/`register` call api, `setAuthToken(res.token)`, set user/stats from response (register response has no stats → call `fetchMe` or compute `{games:0,...}`; DECISION: after token set, always `refresh()`). `logout`: `setAuthToken(null)`, clear user/stats, `status='guest'`. `updateProfile`: api call → set user from response, then `refresh()` for stats. Errors PROPAGATE to callers (AuthModal catches and displays).

- [ ] **Step 1: Write the failing test for matchSync**

`matchSync.test.mjs`: mock `./apiClient.ts`? Node type-stripping can't easily mock module imports — instead test `buildRecordMatchPayload` as a PURE function (the interesting logic): maps all fields correctly, passes civilization through, defaults null. `syncMatchToServer` itself is thin I/O — cover it indirectly: set `globalThis.fetch` mock that rejects, stub localStorage token, call `syncMatchToServer(record, 'Fire')`, assert it does NOT throw and returns undefined (swallowed rejection); fetch mock that resolves 201 → no throw. (apiClient reads token from localStorage — reuse the mock pattern from `apiClient.test.mjs`.)

- [ ] **Step 2: Run to verify fail** — `node --test "web/src/utils/matchSync.test.mjs"` → module not found.

- [ ] **Step 3: Implement `matchSync.ts`**; then implement `useAuth.tsx` per Interfaces (no unit test — repo has no React DOM test infrastructure; correctness is enforced by `tsc` strict build in Task 10's verification and the pure helpers tested above).

- [ ] **Step 4: Verify** — `node --test "web/src/utils/matchSync.test.mjs"` → PASS; `npm --prefix web run build` → tsc clean (useAuth type-checks).

- [ ] **Step 5: Commit**

```bash
git add web/src/utils/matchSync.ts web/src/utils/matchSync.test.mjs web/src/hooks/useAuth.tsx
git commit -m "feat(web): add match sync helper and auth context hook"
```

---

### Task 9: Profile UI components

**Files:**
- Create: `web/src/components/profile/AvatarBadge.tsx`
- Create: `web/src/components/profile/AuthModal.tsx`
- Create: `web/src/components/profile/RankingsPanel.tsx`
- Create: `web/src/components/profile/ProfilePage.tsx`

**Interfaces:**
- Consumes: Task 7 (`getAvatarPreset`, `api`, types), Task 8 (`useAuth`), existing `useMatchHistory` hook + `MatchRecord` type for the guest local-stats view, `motion` (already a dependency) for modal transitions IF consistent with existing modals — check `web/src/components` for an existing modal pattern first and FOLLOW it; if none exists, use a simple fixed-overlay div with Tailwind (no new deps).
- Produces:
  - `AvatarBadge({avatarId, size}: {avatarId: string; size?: 'sm'|'md'|'lg'})` — rounded-full gradient circle from preset `circleClasses`, lucide icon centered; sizes: sm `h-7 w-7` icon `h-3.5 w-3.5`, md `h-10 w-10` icon `h-5 w-5`, lg `h-16 w-16` icon `h-8 w-8`.
  - `AuthModal({open, onClose}: {open: boolean; onClose: () => void})` — internal mode state (login/register toggle link); fields username/password (+ displayName + avatar picker in register mode); submits via `useAuth().login/register`; shows `err.message` from caught `ApiError` in a rose-colored line; on success calls `onClose()`; Escape key + backdrop click close; `open=false` renders nothing. Style: centered card `bg-slate-900 border border-slate-800 rounded-2xl`, font-cinzel title, amber-500 submit button.
  - `RankingsPanel()` — on mount `api.fetchRankings(50)`; loading skeleton (animate-pulse rows); error state with retry button; table-like rows: rank number (amber for 1-3), `AvatarBadge sm`, displayName (font-medium), `@username` (slate-400 text-xs), games, `W-L` record, winRate as percent (e.g. `62.5%`); empty state "No ranked duelists yet.".
  - `ProfilePage()` — uses `useAuth()`:
    - `status==='loading'` → centered spinner/skeleton.
    - Guest → hero card (font-cinzel "Duel Masters Profile", subtitle), amber CTA button "Sign in / Register" opening `AuthModal`, PLUS local stats section from `useMatchHistory()` (games/wins/losses/winRate computed from local `MatchRecord[]`, clearly labeled "Local device stats — sign in to sync across devices").
    - Authed → header card: `AvatarBadge lg`, displayName (font-cinzel xl), `@username`, "Duelist since {year}" from `user.createdAt`; stats grid (Games, Wins, Losses, Win Rate %, Best Streak→currentStreak labeled "Win streak", Favorite Civilization) in the MatchHistory stats-grid style; "Edit profile" toggle → inline form (displayName input + 7 avatar preset picker buttons with `AvatarBadge`/icon, Save/Cancel → `updateProfile`, error line); server match history list (fetchMatches on mount/refresh; each row: ResultBadge-style W/L chip, decks, turns, date; delete button per row → `api.deleteMatch` → refresh list); "Sign out" button (rose-outline); sub-navigation toggle between "My Profile" and "Rankings" (renders `RankingsPanel`).
    - All fetch errors show an inline amber/rose notice with retry, never crash.

- [ ] **Step 1: Implement the four components** (no unit tests — visual/IO components; repo convention tests pure logic only; verification = strict tsc build).

- [ ] **Step 2: Verify** — `npm --prefix web run build` → tsc + vite build clean.

- [ ] **Step 3: Commit**

```bash
git add web/src/components/profile
git commit -m "feat(web): add profile page, auth modal, avatar badge, and rankings components"
```

---

### Task 10: App shell integration

**Files:**
- Modify: `web/src/App.tsx` (ActiveTab type, `resolveInitialTab`, nav pills, lazy chunk + skeleton, `AuthProvider` wrap, header account chip / Sign-in button)

**Interfaces:**
- Consumes: Tasks 8–9 (`AuthProvider`, `useAuth`, `ProfilePage`), existing tab/lazy-chunk patterns in `App.tsx` (`ActiveTab = 'explorer' | 'duel' | 'matchHistory'` → add `'profile'`; `resolveInitialTab()` reads `?tab=` → accept `profile`).
- Produces: nav pill "Profile" with lucide `User` icon (place after Match History); `const LazyProfilePage = lazy(() => import('./components/profile/ProfilePage'))` + `ChunkErrorBoundary` + skeleton exactly like existing lazy tabs; `AppWorkspace` (or top of App) wrapped in `<AuthProvider>`; header right side: authed → clickable `AvatarBadge sm` + displayName chip navigating to profile tab; guest → "Sign in" amber-outline button navigating to profile tab. The header chip needs `useAuth()` → extract a small `HeaderAccount` component INSIDE App.tsx (or components/profile) that consumes the context; AppHeader itself stays prop-driven if that's the existing pattern — follow whichever is less invasive (DECISION: render the account chip via a wrapper component next to AppHeader's existing actions if it accepts children/actions props; otherwise place it as a sibling row — inspect App.tsx first).

- [ ] **Step 1: Modify App.tsx** per Interfaces, following existing lazy-tab and nav-pill patterns exactly.

- [ ] **Step 2: Verify** — `npm --prefix web run build` clean; `node --test "web/src/**/*.test.mjs"` → all pass (no regressions); manually reason through `?tab=profile` resolution.

- [ ] **Step 3: Commit**

```bash
git add web/src/App.tsx
git commit -m "feat(web): wire profile tab and account state into app shell"
```

---

### Task 11: DuelArena server sync + Vite API proxy

**Files:**
- Modify: `web/src/components/duel/DuelArena.tsx` (in the existing `useEffect` that calls `recordMatch(buildMatchRecord(...))` around lines 316-340: after the local record, if `useAuth().status === 'authed'`, call `syncMatchToServer(record, getPrimaryCivilization(selectedPlayerDeck, cardMap))` — `cardMap` is already a DuelArena prop)
- Modify: `web/vite.config.ts` (add `server.proxy = {'/api': {target: 'http://localhost:8080', changeOrigin: true}}` alongside existing `server.port: 3000`)

**Interfaces:**
- Consumes: Task 8 `syncMatchToServer`, Task 7 `getPrimaryCivilization`, `useAuth`.
- Produces: nothing downstream.

- [ ] **Step 1: Read the existing `recordMatch` effect in `DuelArena.tsx`** and add the sync call inside it (same `recordedMatchRef` guard so it fires exactly once per completed match). Add `const { status } = useAuth()` near the existing `useMatchHistory()` call.

- [ ] **Step 2: Add the Vite proxy** per Interfaces (Ktor 3 / Vite 6 both stable APIs; `changeOrigin: true`).

- [ ] **Step 3: Verify** — `npm --prefix web run build` clean; `node --test "web/src/**/*.test.mjs"` all pass.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/duel/DuelArena.tsx web/vite.config.ts
git commit -m "feat(web): sync duel results to server profiles and add API dev proxy"
```

---

### Task 12: Docs + final verification

**Files:**
- Modify: `README.md` (roadmap item "PostgreSQL-backed player accounts and rankings" → checked; add a "Player profiles" section: features, how to run backend (`DATABASE_URL`, `JWT_SECRET`, `PBKDF2_ITERATIONS`, `CORS_ALLOWED_ORIGINS`), how web talks to it (Vite proxy / `VITE_API_BASE_URL`), note that local match history is NOT migrated (future work))
- Modify: `docs/superpowers/specs/2026-12-09-player-profiles-design.md` ONLY if implementation deviated (append a short "Deviations" section; do not rewrite)

- [ ] **Step 1: Update README** per Files.

- [ ] **Step 2: Full verification sweep** (run all, confirm outputs):
  - `.\gradlew.bat :backend:test --console=plain` → ALL PASS
  - `node --test "web/src/**/*.test.mjs"` → 0 failures (count ≥ 2159 + new tests)
  - `npm --prefix web run build` → clean

- [ ] **Step 3: Commit**

```bash
git add README.md docs
git commit -m "docs: document player profiles feature and configuration"
```

---

## Self-Review Notes (author)

- Spec coverage: register/login/me/profile-edit/stats/match-record/list/delete/public-profile/rankings → Tasks 4–6 (backend) + 7–11 (web). Avatar presets → Task 7. Favorite civilization → Tasks 2 (server stats) + 7 (deck derivation). Migration → Task 6. CORS/proxy → Tasks 5, 11. Docs → Task 12. Android untouched.
- Review Focus items 1–5 each pinned in Tasks 4, 7, 1/4, 7/11, 3 respectively.
- Type consistency: `RecordMatchPayload` (web) mirrors `RecordMatchRequest` (server) field-for-field; DTOs camelCase on both sides; `StatsCalculator.roundRate` used by both store ranking and stats endpoint.
- Known environment limitation: no PostgreSQL here → JDBC stores verified by compilation only; this is stated in Global Constraints and Task 6.