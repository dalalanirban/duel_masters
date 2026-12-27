# Delete Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a password-confirmed "Delete Account" action that permanently removes a player's account (full wipe) from the Node.js/PostgreSQL backend and resets the web profile UI to the guest state.

**Architecture:** A single `DELETE /api/me` route verifies the submitted password against the stored PBKDF2 hash, then delegates to a new `PlayerStore.delete(id)` method. In Postgres, dependent rows cascade via existing `ON DELETE CASCADE`; the in-memory store removes dependents explicitly. The client adds `api.deleteAccount()` + `useAuth.deleteAccount()` and a password modal on the Profile page.

**Tech Stack:** Node.js, TypeScript, PostgreSQL (Flyway migrations), React + TypeScript + Tailwind (web), `node:test` for both server and web test suites.

**Spec:** `docs/superpowers/specs/2026-12-24-delete-account-design.md` (the plan argues from the spec; read both).

## Global Constraints

- Password verification must use `verifyPassword(password, hash)` from `server/src/security/passwordHasher.ts`; never compare plaintext.
- Response contract mirrors existing DELETE routes: `204 No Content` on success (`sendNoContent(res)`), `401 invalid_password` on mismatch (`sendError(res, 401, 'invalid_password', 'the password does not match')`).
- All changes must keep `tsc --noEmit` clean on both `web` and `server` and pass the existing test sweeps (`node --test "server/tests/**/*.test.mjs"` and `node --test "web/src/**/*.test.mjs"`).
- Follow the existing route/store/client patterns in `server/src/routes/meRoutes.ts`, `server/src/store/*.ts`, `web/src/utils/apiClient.ts`, `web/src/hooks/useAuth.tsx`.
- Full wipe: the `players` row plus all dependent rows must be gone. Postgres cascades automatically; the in-memory store must remove `duel_results`, `decks`, `gacha`, and `pvp_rooms` explicitly.

## Review Focus

- A `DELETE /me` with the correct password deletes the account and returns `204`; a wrong password leaves the account intact and returns `401 invalid_password`.
- Deleting a player cascades: no orphaned `duel_results`, `decks`, `gacha`, or `pvp_rooms` rows remain (Postgres via `ON DELETE CASCADE`; in-memory store via explicit removal).
- An unauthenticated request (no/invalid bearer token) to `DELETE /me` returns `401 unauthorized` and deletes nothing.
- The client `deleteAccount()` clears the stored auth token and the in-memory session after a successful delete.
- The Profile UI prompts for the password, shows a brief confirmation, then falls back to the guest hero; errors surface without crashing the page.

---

### Task 1: PlayerStore.delete — in-memory store

**Files:**
- Modify: `server/src/store/types.ts`
- Modify: `server/src/store/memoryStore.ts`
- Test: `server/tests/deleteAccount.test.mjs`

**Interfaces:**
- Consumes: `PlayerStore` interface (adds `delete(id: string): Promise<boolean>`).
- Produces: `InMemoryPlayerStore.delete(id)` removes the player row and filters dependent `duelResults`, `decks`, and any gacha/room entries for that player.

- [ ] **Step 1: Write the failing test** in `server/tests/deleteAccount.test.mjs`, mirroring `server/tests/modeToggle.test.mjs` (same `withTestApp` helper, `createAppServer`, in-memory stores). Assert: after registering a player and saving a deck + recording a match, `DELETE /api/me` with the correct password returns `204`, and a follow-up `GET /api/auth/me` returns `401`.

```js
// server/tests/deleteAccount.test.mjs
// describe('Delete account (full wipe)') {
//   it('deletes the player and dependent rows with the correct password', async () => {
//     // register -> save a deck -> record a match -> DELETE /me { password }
//     // assert 204, then GET /auth/me === 401
//   });
//   it('rejects a wrong password with 401 invalid_password and leaves the account', async () => {
//     // register -> DELETE /me { password: 'wrong' }
//     // assert 401, error.code === 'invalid_password', then GET /auth/me === 200
//   });
//   it('rejects an unauthenticated delete with 401 unauthorized', async () => {
//     // register -> DELETE /me with no Authorization header
//     // assert 401 unauthorized
//   });
// }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/tests/deleteAccount.test.mjs`
Expected: FAIL — route `DELETE /api/me` not handled / `PlayerStore.delete` not defined.

- [ ] **Step 3: Implement `delete(id: string): Promise<boolean>`** in `server/src/store/memoryStore.ts` and add the method to the `PlayerStore` interface in `server/src/store/types.ts`. Remove the player from `this.players`; filter out dependent `this.results` (DuelResultStore), `this.decks`, and any gacha/room arrays for `playerId`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/tests/deleteAccount.test.mjs`
Expected: PASS (all three it-blocks).

- [ ] **Step 5: Commit**

```bash
git add server/src/store/types.ts server/src/store/memoryStore.ts server/tests/deleteAccount.test.mjs
git commit -m "feat(server): PlayerStore.delete for full account wipe"
```

---

### Task 2: DELETE /api/me route

**Files:**
- Modify: `server/src/routes/meRoutes.ts`
- Test: `server/tests/deleteAccount.test.mjs` (extend Task 1 file)

**Interfaces:**
- Consumes: `requireAuthenticatedPlayer(req, res, services)` and `verifyPassword` (import from `../security/passwordHasher.ts`).
- Produces: `DELETE /api/me` handler returning `204` on success, `401 invalid_password` on mismatch, `401 unauthorized` when no valid token.

- [ ] **Step 1: Extend the Task 1 test** with an end-to-end assertion that a saved deck (`POST /api/me/decks`) and recorded match (`POST /api/me/matches`) are gone after a successful delete — verify via `GET /api/me/decks` returning an empty list and `GET /api/me/matches` returning `total === 0`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/tests/deleteAccount.test.mjs`
Expected: FAIL — route `DELETE /api/me` not handled.

- [ ] **Step 3: Add the `DELETE /api/me` handler** at the top of `server/src/routes/meRoutes.ts`, following the existing `DELETE /me/decks/{id}` pattern. Read `{ password }` from the JSON body, verify with `verifyPassword`, and on match call `services.players.delete(player.id)`; return `sendNoContent(res)` on success, `sendError(res, 401, 'invalid_password', 'the password does not match')` on mismatch.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/tests/deleteAccount.test.mjs`
Expected: PASS (all blocks, including the cascade assertions).

- [ ] **Step 5: Verify type-check passes**

Run: `npm.cmd --prefix server run build`
Expected: `✓ built in ...` with no `error TS` lines.

- [ ] **Step 6: Commit**

```bash
git add server/src/routes/meRoutes.ts
git commit -m "feat(server): DELETE /api/me password-verified account deletion"
```

---

### Task 3: Client API + auth hook

**Files:**
- Modify: `web/src/utils/apiClient.ts`
- Modify: `web/src/hooks/useAuth.tsx`
- Test: `web/src/utils/apiClient.test.mjs` (extend)

**Interfaces:**
- Consumes: `apiRequest<T>(path, init)` wrapper.
- Produces: `api.deleteAccount(): Promise<void>` (`DELETE /me` with `{ password }` body); `useAuth().deleteAccount(password: string): Promise<void>` that calls the API, clears the session (`setAuthToken(null)`, `setUser(null)`, `setStats(null)`, `setStatus('guest')`) on success, and rethrows on failure.

- [ ] **Step 1: Write the failing test** in `web/src/utils/apiClient.test.mjs`, mirroring the existing `withMockFetch` pattern. Assert: `api.deleteAccount()` issues `DELETE /me` with `{ password }` and attaches the bearer token; on a `401 invalid_password` response it throws `ApiError` with that code.

```js
// web/src/utils/apiClient.test.mjs
// it('deleteAccount issues DELETE /me with the password', async () => {
//   // mock fetch returns 204 -> expect a DELETE to /me with body { password }
// });
// it('deleteAccount surfaces invalid_password as an ApiError', async () => {
//   // mock fetch returns 401 invalid_password -> expect ApiError.code === 'invalid_password'
// });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/utils/apiClient.test.mjs`
Expected: FAIL — `api.deleteAccount` not defined.

- [ ] **Step 3: Add `api.deleteAccount(password: string)`** to the `api` object in `web/src/utils/apiClient.ts`, then add `deleteAccount(password)` to the `AuthContextValue` interface and `AuthProvider` in `web/src/hooks/useAuth.tsx`, clearing the session on success.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/utils/apiClient.test.mjs`
Expected: PASS.

- [ ] **Step 5: Verify type-check passes**

Run: `npm.cmd --prefix web run build`
Expected: `✓ built in ...` with no `error TS` lines.

- [ ] **Step 6: Commit**

```bash
git add web/src/utils/apiClient.ts web/src/hooks/useAuth.tsx web/src/utils/apiClient.test.mjs
git commit -m "feat(web): deleteAccount API + auth hook session clear"
```

---

### Task 4: Profile UI — Delete Account button + password modal

**Files:**
- Modify: `web/src/components/profile/ProfilePage.tsx`
- Test: `web/src/components/profile/ProfilePage.test.mjs` (new)

**Interfaces:**
- Consumes: `useAuth().deleteAccount(password)`, existing `status`/`user` state, `AuthModal` styling conventions.
- Produces: a "Delete Account" button in a destructive zone on the authenticated profile, a password prompt modal, and a brief confirmation that resets to the guest hero after deletion.

- [ ] **Step 1: Write the failing test** in `web/src/components/profile/ProfilePage.test.mjs` (new file, mirroring an existing component test's provider/mock pattern). Assert: clicking "Delete Account" opens a password prompt; submitting the correct password calls `useAuth().deleteAccount` and renders a confirmation / guest state.

```js
// web/src/components/profile/ProfilePage.test.mjs
// describe('ProfilePage Delete Account') {
//   it('prompts for password and calls deleteAccount on submit', async () => {
//     // render <ProfilePage/> within an AuthProvider stub (status authed)
//     // click Delete Account, type password, submit -> expect deleteAccount called
//   });
// }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/components/profile/ProfilePage.test.mjs`
Expected: FAIL — component under test not found / assertions fail.

- [ ] **Step 3: Implement the UI** in `web/src/components/profile/ProfilePage.tsx`: add delete-state (`[deleteAccountOpen, setDeleteAccountOpen]`, `[password, setPassword]`, `[deleting, setDeleting]`, `[deleteError, setDeleteError]`, `[deleted, setDeleted]`), a "Delete Account" button in a destructive zone below the profile header, a password modal (reusing `AuthModal` styling), and a `handleDeleteAccount` callback that calls `deleteAccount(password)`, shows a brief "Account deleted" confirmation, then resets to the guest hero. Surface API errors inline.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/components/profile/ProfilePage.test.mjs`
Expected: PASS.

- [ ] **Step 5: Web test sweep**

Run: `node --test "web/src/**/*.test.mjs"`
Expected: full pass (no regressions).

- [ ] **Step 6: Commit**

```bash
git add web/src/components/profile/ProfilePage.tsx web/src/components/profile/ProfilePage.test.mjs
git commit -m "feat(web): Delete Account button + password modal on profile"
```

---

### Task 5: README update

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: the implemented feature.
- Produces: a "Delete Account" note under the Player Profiles section describing the button, password confirmation, and full wipe.

- [ ] **Step 1: Add a bullet** to the "Player Profiles" section of `README.md` documenting the Delete Account action.

- [ ] **Step 2: Run the full verification sweep**

Run: `npm.cmd --prefix server run build` and `node --test "server/tests/**/*.test.mjs"` and `node --test "web/src/**/*.test.mjs"` and `npm.cmd --prefix web run build`
Expected: all pass with no `error TS` lines.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs(readme): document Delete Account"
```
