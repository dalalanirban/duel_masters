# Delete Account UI — Design Doc

**Date:** 2026-12-24
**Feature:** Delete Account button on the profile page (Task 4 of the Delete Account epic)
**Base:** `23fa701` (branch `feature-delete-account`)

## Intent and the why

Authenticated users need a clear, irreversible way to delete their account from the
profile page. Deletion is gated by a password re-confirmation so a stray click cannot
wipe an account. This is the final piece of the Delete Account epic; the backend
(`DELETE /api/me`, password-verified, cascading delete) and the client call
(`api.deleteAccount(password)` + `useAuth().deleteAccount`) are already in place and
tested. This change adds the UI that surfaces them.

## Goals, non-goals, anti-goals

**Goals**
- A "Delete Account" action on the authenticated profile page, gated by password.
- A password prompt (modal) that calls `useAuth().deleteAccount(password)`.
- On success: a brief "Account deleted" confirmation, then the guest (signed-out) hero.
- Inline error surfacing for failed deletes (wrong password / network).

**Non-goals**
- No confirmation via email/OTP round-trip (password re-confirm only).
- No bulk deck/gacha deletion UI (backend cascade already handles that).
- No Android-app parity in this task.

**Anti-goals**
- Deleting the account without a correct password.
- A delete that leaves the UI stuck in a loading state.
- Losing the user's session silently without any confirmation.

## Constraints
- Web tests run via `node --test "web/src/**/*.test.mjs"`; the suite must stay green.
- `web/node_modules` has only `react-dom` (no `jsdom`/`testing-library`); Node 26 cannot
  import `.tsx` natively — full-component `renderToString` fails on transitive deps.
- Follow the repo's existing testable pattern: extract pure-logic to a `.ts` module and
  unit-test it (cf. `web/src/components/gacha/gachaWorkspaceLogic.ts` + its `.test.mjs`).
- Reuse `AuthModal` styling for the password prompt; destructive zone = red/rose.

## Approaches

1. **Extract pure-logic module + wire into `ProfilePage`** (chosen). Move the
   delete-account state machine (open/close/submit/error/confirm transitions) into
   `web/src/components/profile/deleteAccountFlow.ts`, unit-test it, and have
   `ProfilePage` render a "Danger Zone" card at the bottom that consumes it. Robust
   under the test sweep; deterministic; matches repo conventions.
2. **Full-component render test with `react-dom/server`.** Rejected: fails on transitive
   `.tsx` deps (three.js, motion) in Node 26.
3. **Inline all delete state in `ProfilePage`, test via mock.** Rejected: needs
   `--experimental-test-module-mocks` (not auto-enabled by `node --test`), less robust.

## The parts of the how (decided)
- **Placement:** standalone "Danger Zone" card at the bottom of the profile page, below
  Server Duels History.
- **Prompt:** password modal reusing `AuthModal` styling; Escape/backdrop closes it.
- **Post-success:** brief "Account deleted" confirmation → guest hero.
- **Test style:** pure-logic extraction + `node --test`.

## What's left to the builder
- Exact JSX/CSS for the Danger Zone card and modal (match existing profile styling).
- Whether the confirmation is timed (brief) or persistent until navigation — chosen:
  brief confirmation, then guest hero.
