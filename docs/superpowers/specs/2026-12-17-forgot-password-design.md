# Forgot Password — Design

## Intent and the why

Players who forget their password currently have no way back in. This adds a
password-reset flow: a "Forgot Password?" entry on the login page, an email
carrying the player's **userId + a one-time OTP**, a step where the user enters
both, and finally a step to set a new password. It mirrors the existing
register/login surface and reuses the PBKDF2 password store already in place.

## Goals, non-goals, anti-goals

**Goals**
- Add a "Forgot Password?" toggle inside the existing login panel that asks for
  the registered email.
- `POST /api/auth/forgot-password` finds the player by email, issues a single-use
  OTP, and emails **userId + OTP**.
- `POST /api/auth/verify-otp` validates userId + OTP and issues a short-lived
  reset token on success.
- `POST /api/auth/reset-password` rotates the stored PBKDF2 hash.
- Three-stage UI: email → userId+OTP → new password, with inline server errors.

**Non-goals**
- No email verification at registration.
- No OAuth / social login.
- No expiry notifications or "resend OTP" resend endpoint.

**Anti-goals (what would make this fail even if it works)**
- User enumeration via the email step (unknown email must not 404 — return a
  generic "if found, an email was sent" message).
- OTPs valid forever, reusable, or long-lived (token replay).
- SMTP credentials leaked in logs; OTPs sent to the wrong recipient.

## Constraints
- **SMTP only** — no console/dev fallback; real JavaMail transport.
- **OTP in-memory** — ephemeral, single-use, short TTL. Survives restarts as
  "lost", which is acceptable for a dev preview.
- Email is already persisted at registration (`players.email`); reuse it.
- Follow existing conventions: injectable `AppServices`, `AppError`/`HttpError`,
  `Validation` rules, camelCase DTOs, `respondError`, route tests via in-memory
  store doubles.
- Frontend: React + Vite + Tailwind + `lucide-react`; errors from `ApiError`.

## Approaches
1. **Three REST endpoints (chosen).** `forgot-password`, `verify-otp`,
   `reset-password`. Explicit, individually testable, mirrors the existing
   register/login split. OTPs in-memory, reset token short-lived.
2. **Two endpoints.** Combine verify+reset into one call (OTP + newPassword in a
   single request after email). Fewer round trips, but weaker separation and the
   OTP payload leaks the password intent. Dropped: less testable, matches the
   spec's "input both, then give a new password" wording less precisely.

Chosen: **three endpoints**, because the spec describes distinct stages
(email → both → new password) and each stage benefits from an isolated, testable
endpoint.

## The how (decided parts)

### Backend
- **`OtpStore`** (in-memory): keyed by `userId`, stores a single OTP string with
  an expiry `Instant`. `issue(userId, otp)` replaces any existing entry;
  `consume(userId)` verifies + deletes single-use. TTL via `OTP_VALIDITY_SECONDS`
  (default 600). A stale or unknown OTP yields a 404/400 with a generic message.
- **`EmailSender`** interface + **`SmtpEmailSender`** impl (JavaMail): sends
  **userId + OTP** to the player's stored email. Config via env:
  `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`.
  Wiring lives in `Application.module`/`AppServices` — injected so tests use a
  no-op sender.
- **OTP length**: 6 digits. Configurable constant `OTP_DIGITS = 6`.
- **Reset token**: a short-lived JWT (`JwtService`) bound to the player id,
  issued only on successful `verify-otp`. `reset-password` requires it as a
  bearer token and rotates the hash like `/api/me/password`.
- **Routes** (`AuthRoutes.kt`):
  - `POST /api/auth/forgot-password { email }` → 200 "sent" (generic, even for
    unknown email — no user enumeration), 400 on malformed email.
  - `POST /api/auth/verify-otp { userId, otp }` → 200 + reset token (JWT) or
    400/404 on bad OTP.
  - `POST /api/auth/reset-password` (Bearer reset token) + `{ newPassword }` →
    200 `{ ok: true }`, 400 on weak password / unknown player / bad token.
- **DTOs**: `ForgotPasswordRequest`, `ForgotPasswordResponse`,
  `VerifyOtpRequest`, `VerifyOtpResponse { token }`, `ResetPasswordRequest`.
- **`AppServices`**: add `emailSender` (and `otpStore` if not a singleton).

### Frontend
- **`apiClient.ts`**: `forgotPassword(email)`, `verifyAndResetPassword(userId, otp)`,
  `resetPassword(token, newPassword)`.
- **`useAuth.tsx`**: `forgotPassword(email): Promise<void>` (throws on error),
  `verifyAndResetPassword(...)` / `resetPassword(...)` orchestration.
- **`AuthPage` / `AuthModal`**: add a "Forgot Password?" toggle in the login
  panel → email field → submit; then a two-field (userId + OTP) stage → then a
  new-password field. Server errors render inline in rose, matching existing UX.

## What's left to the builder
- Exact reset-token lifetime (propose 15 min, `RESET_TOKEN_SECONDS`).
- Whether `forgot-password` returns player metadata (keep minimal — just a
  "sent" confirmation) — proposed: minimal, generic.

## Tests
- Route tests mirroring `registerStoresAndUpdatesEmail`: invalid OTP → 400,
  expired OTP → 404/400, verify issues token, reset rotates hash end-to-end,
  forgot-password never enumerates users. Wire a no-op `EmailSender` and a
  shared `OtpStore` double.
