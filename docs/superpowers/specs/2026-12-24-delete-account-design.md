# Delete Account Spec-First Design

- **Date:** 2026-12-24
- **Scope:** Delete a player's account from the Node.js/PostgreSQL backend and the web profile UI.
- **Approach:** Full wipe (player row + all cascaded match history, decks, gacha collection, rooms).

## Intent and the why

A signed-in duelist should be able to permanently remove their account from the server with one deliberate action on the Profile page. Password confirmation ensures only the account owner can perform the destructive operation, and a full wipe removes every trace of the player's data.

## Goals

- Delete the authenticated player's account from the database.
- Require the current account password before deleting (second factor on top of the existing bearer session).
- Perform a full wipe: the `players` row and all dependent rows.
- Clear the client session and reset the profile UI to the guest state after deletion.

## Non-goals

- Email confirmation / cooldown / soft-delete.
- Migrating or exporting local match history before deletion.
- Deleting individual decks, matches, or gacha items in isolation (this is an all-or-nothing wipe).

## Anti-goals

- Deleting an account with just a valid session token and no password (session alone is not enough).
- Leaving orphaned `decks`/`duel_results`/`gacha`/`pvp_rooms` rows after a player is removed.
- Surfacing a generic server error to the user on a password mismatch; the message must distinguish "wrong password" from a real failure.

## Constraints

- Backend is Node/TypeScript (Ktor-style route modules), PostgreSQL with Flyway migrations; also supports an in-memory store for local/dev runs.
- Passwords are stored as PBKDF2 hashes (`server/src/security/passwordHasher.ts`); verification must use `verifyPassword`, never plaintext comparison.
- The web app proxies `/api/*` to the backend; the client layer is `web/src/utils/apiClient.ts` + `useAuth`.
- Existing `DELETE /me/decks/{id}` and `DELETE /me/matches/{id}` routes are the reference pattern for auth + store calls + `204` responses.

## Approaches considered

1. **Password-verified `DELETE /api/me` with a store `delete(id)` method (chosen).** Reuses `verifyPassword` and the existing route/store pattern. Minimal new surface: one route, one store method, one client call, one UI modal.
2. **Reuse `PUT /me/password` flow + a separate delete route.** More indirection; the password route is for rotation, not deletion. Rejected — semantically different, and duplicating the verify logic.
3. **Dedicated `POST /api/me/delete-account` with a fresh request body.** Functionally equivalent to a DELETE, but a DELETE with `{ password }` body matches the repo's existing verb conventions and the `sendNoContent` contract. Rejected in favor of #1.

## Decisions (as decided)

- **Confirmation:** password-only (session token is the first factor; password is the second).
- **Post-delete behavior:** clear the session, show a brief confirmation, then behave as guest.
- **Scope:** full wipe. In Postgres, `duel_results`, `decks`, `gacha`, and `pvp_rooms` already declare `ON DELETE CASCADE`, so deleting the `players` row cascades automatically. The in-memory store must replicate this by removing dependent collections explicitly.

## What's left to the builder

- Exact placement of the Delete Account button (destructive zone below the profile header).
- Whether the password modal is a new component or an inline expansion (recommend a small dedicated modal mirroring `AuthModal` styling).
- Test coverage: backend unit tests for the route/store, web sweep additions.
