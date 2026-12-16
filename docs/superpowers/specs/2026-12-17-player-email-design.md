# Player Email Address — Design Spec

Date: 2026-12-17
Status: Approved (user delegated all design decisions: "Build on decisions whatever you see best. Implement end to end.")

## Intent & Why

The player-profile system introduced on 2026-12-09 (`2026-12-09-player-profiles-design.md`)
records identity (name, avatar, stats, history) but has no email. Email is the primary
recoverable identifier for an account and a required field for registration in most real
systems. This change adds an email address to the player profile: it is captured at
registration (mandatory input) and editable via the profile edit form, with server-side
validation and partial-update semantics.

## Goals

- Registration requires an email address; the web register form exposes a mandatory email
  input.
- Email is stored on the `players` row and returned on every profile payload.
- Email is updatable through `PUT /api/me/profile`, validated, and blank keeps the current
  value (partial-update semantics, consistent with the rest of the profile form).
- Guests keep the fully-local experience; no regressions.

## Non-Goals / Anti-Goals

- No email verification, confirmation links, or password-reset-by-email (future work).
- No sending of transactional email — validation only; the backend never emits mail.
- No migration of pre-existing rows beyond a `NOT NULL DEFAULT ''` seed (see Data Model).

## Data Model (Flyway `V5__player_email.sql`)

- `players` gains `email VARCHAR(255) NOT NULL DEFAULT ''`. The empty string means
  "unset"; a non-null `String` (default `""`) is used rather than a nullable column so the
  wire contract never emits `null` for the field.
- Migration is additive and idempotent (`ADD COLUMN IF NOT EXISTS`), so it applies cleanly
  on fresh and existing databases.

## Backend Contract

- `Player` domain model gains `email: String = ""`; `PlayerDto` mirrors it.
- `RegisterRequest` gains `email: String = ""`; `UpdateProfileRequest` gains
  `email: String? = null`.
- `PlayerStore.create(...)` and `updateProfile(...)` take the email parameter. The Jdbc
  store INSERTs the column on create; on update it uses
  `email = COALESCE(NULLIF(TRIM(?)::text, ''), email)` so a blank/whitespace value is
  treated as "leave unchanged" rather than overwritten.
- Validation: `Validation.email(raw?)` maps blank → `""` (unset), otherwise the value must
  match `^[^\s@]+@[^\s@]+\.[^\s@]+$` (case-insensitive); anything else is a 400
  `validation_error`.
- **Serialization:** `ContentNegotiation`'s `Json` block must set `encodeDefaults = true`.
  kotlinx.serialization omits fields whose value equals their declared default, so without
  this flag `email = ""` would silently disappear from the serialized `player` object
  (a real regression observed during verification and fixed here).

## API Surface Changes

| Method & path | Auth | Body / query | Success |
|---|---|---|---|
| POST /api/auth/register | – | {username, password, displayName?, avatarId?, **email**} | 201 {token, player} |
| GET /api/auth/me | Bearer | – | 200 {player, stats} |
| PUT /api/me/profile | Bearer | {displayName?, avatarId?, **email?**} | 200 {player} |

- `player` gains `email: String` (empty = unset).
- Registration validates email and rejects invalid values with 400.
- Profile update validates email and rejects invalid values with 400; blank keeps the
  current value.

## Web UX

- `RegisterPayload` gains `email?: string`; `UpdateProfilePayload` gains `email?: string`.
- `useAuth.register()` and `useAuth.updateProfile()` accept an email argument and pass it
  through to the API.
- `AuthPage` and `AuthModal` register forms gain a mandatory `<input type="email" required>`
  that trims before submit.
- `ProfilePage` edit form gains an editable email field; the header shows an email row when
  non-empty.
- `Player` type gains `email: string`.

## Testing Strategy

- Backend: `ValidationTest` covers email rules (blank → unset, valid accepted, invalid
  rejected); `RoutesTest` covers registration round-trip, invalid → 400, and partial-update
  (blank keeps current). Full sweep (`:backend:test`) must stay green.
- Web: `node --test "web/src/**/*.test.mjs"` must stay green; `tsc && vite build` must pass.

## Rollout Notes

- README: Step 6 (register flow) and Player Profiles section note the mandatory email input
  and editable profile email.
- Backend migration `V5__player_email.sql` runs on boot via Flyway.
