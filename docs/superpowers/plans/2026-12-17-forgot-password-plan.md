# Forgot Password Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a forgot-password flow — email your account, receive userId+OTP by email, verify it, and set a new password.

**Architecture:** Kotlin/Ktor backend with an in-memory OTP store and a JavaMail SMTP email sender, three new auth routes (forgot-password, verify-otp, reset-password), and a three-stage React UI mirroring the existing register/login surface. Frontend calls thin `apiClient` methods driven by `useAuth`.

**Tech Stack:** Kotlin 17, Ktor, JavaMail/Java Activation Framework, PostgreSQL, React 18 + Vite + Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-17-forgot-password-design.md` (the plan argues from the spec; read both).

## Global Constraints

- Email is stored at registration on `players.email` (reuse it; do not add a new collection step).
- SMTP delivery only — no console/log fallback.
- OTPs are in-memory, ephemeral, single-use, with a short TTL.
- No user enumeration on the email step: unknown email returns the same generic response.
- Follow existing conventions: injectable `AppServices`, `AppError`/`HttpError`, `Validation` rules, camelCase DTOs, `respondError`, route tests via in-memory store doubles.
- Frontend errors surface inline in rose via `ApiError`.
- Frontend uses React 18 + Vite + Tailwind + `lucide-react`.

## Review Focus

For each input class or failure mode the spec implies, a task's tests pin it (the exact test is added in that task's steps):

- **Expired OTP** → verify-otp returns 404/400, not a false success. (owns Task 3)
- **Wrong OTP** → verify-otp returns 400 without consuming a correct OTP. (owns Task 3)
- **Repeated OTP use** → a consumed OTP is rejected single-use. (owns Task 3)
- **Unknown user on forgot-password** → 200 "sent", no enumeration. (owns Task 3)
- **Weak new password on reset** → reset-password returns 400 (PBKDF2 8–128 char rule). (owns Task 3)

---

### Task 1: In-memory OTP Store

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/security/OtpStore.kt`
- Create: `backend/src/test/kotlin/com/duelmasters/backend/security/OtpStoreTest.kt`

**Interfaces:**
- Consumes: none.
- Produces: `OtpStore` with `issue(userId: String, digits: Int = 6): String` (generates a single-use OTP string, replaces any prior entry, stores expiry) and `consume(userId: String, otp: String): Boolean` (true only for a non-expired, matching, unconsumed OTP; deletes it single-use). Configurable TTL via `OTP_VALIDITY_SECONDS` env (default `600`); OTP length constant `OTP_DIGITS = 6`.

- [x] **Step 1: Write the failing test** — `OtpStoreTest`: issue returns a 6-digit string; consume of a fresh OTP is true and single-use (second consume false); wrong OTP false; expired OTP (advance clock past TTL) false.

- [x] **Step 2: Run test to verify it fails** — `./gradlew :backend:test --tests "com.duelmasters.backend.security.OtpStoreTest"` — Expected: FAIL "class OtpStore not found / method not defined".

- [x] **Step 3: Implement `OtpStore`** in `OtpStore.kt` — backed by a `Map<String, OtpEntry>` (otp + expiry Instant); `issue` builds a random N-digit string and stores it; `consume` verifies non-expiry, equality, then deletes. TTL/length from env constants.

- [x] **Step 4: Run test to verify it passes** — same test command — Expected: PASS.

- [x] **Step 5: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/security/OtpStore.kt backend/src/test/kotlin/com/duelmasters/backend/security/OtpStoreTest.kt; git commit -m "feat(backend): in-memory single-use OTP store"`.

---

### Task 2: Email Sender (SMTP) + AppServices Wiring

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/mail/EmailSender.kt`
- Create: `backend/src/main/kotlin/com/duelmasters/backend/mail/SmtpEmailSender.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/services/AppServices.kt:1`
- Create: `backend/src/test/kotlin/com/duelmasters/backend/mail/NoOpEmailSender.kt` (test double)

**Interfaces:**
- Consumes: `AppServices` (data class) — add `emailSender: EmailSender`.
- Produces: `EmailSender.send(to: String, subject: String, body: String): void`; `SmtpEmailSender` configured from `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, using JavaMail `Transport.send`. In production `Application.module` injects `SmtpEmailSender`; tests inject `NoOpEmailSender`.

- [x] **Step 1: Write the failing test** — `AppServices` construction with a `NoOpEmailSender` and a test asserting a `SmtpEmailSender` instance builds without a live server when wired (no-send assertion).

- [x] **Step 2: Run test to verify it fails** — `./gradlew :backend:test` — Expected: FAIL "EmailSender not found / AppServices missing field".

- [x] **Step 3: Implement `EmailSender` + `SmtpEmailSender` + wire `AppServices`** — interface with one `send`; SMTP impl via `javax.mail.Session`/`Transport`; add `emailSender` to `AppServices`; ensure `Application.module` builds `SmtpEmailSender` from env when `services == null`.

- [x] **Step 4: Run test to verify it passes** — `./gradlew :backend:test` — Expected: PASS.

- [x] **Step 5: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/mail/EmailSender.kt backend/src/main/kotlin/com/duelmasters/backend/mail/SmtpEmailSender.kt backend/src/main/kotlin/com/duelmasters/backend/services/AppServices.kt; git commit -m "feat(backend): SMTP email sender for OTP delivery"` (commit `442bbe8`).

---

### Task 3: Auth Routes — forgot-password, verify-otp, reset-password

**Files:**
- Create: `backend/src/main/kotlin/com/duelmasters/backend/model/AuthResetModels.kt`
- Modify: `backend/src/main/kotlin/com/duelmasters/backend/routes/AuthRoutes.kt:1`

**Interfaces:**
- Consumes: `OtpStore` and `EmailSender` from `AppServices` (Task 1 + Task 2).
- Produces: three endpoints and DTOs:
  - `POST /api/auth/forgot-password { email } → 200 { sent: true }` (400 on malformed email via `Validation.email`).
  - `POST /api/auth/verify-otp { userId, otp } → 200 { token: <short-lived reset JWT> }` (400/404 on bad/expired/consumed OTP).
  - `POST /api/auth/reset-password` (Bearer reset token) + `{ newPassword } → 200 { ok: true }` (400 on weak password via `Validation.password`, 401 on bad/expired token). Reset token is a short-lived `JwtService`-issued token bound to the player id.
- DTOs: `ForgotPasswordRequest { email }`, `ForgotPasswordResponse { sent: Boolean }`, `VerifyOtpRequest { userId, otp }`, `VerifyOtpResponse { token: String }`, `ResetPasswordRequest { newPassword: String }`.

- [ ] **Step 1: Write the failing test** — `AuthResetTest` (mirroring `RoutesTest.registerStoresAndUpdatesEmail`): end-to-end — forgot-password accepts a known email and returns 200 (and the same 200 for an unknown email); verify-otp rejects a wrong OTP (400), rejects an expired OTP (404), and issues a reset token on a correct pair; reset-password with the issued token rotates the hash (a subsequent login with the new password succeeds) and rejects a weak password (400). Wire `InMemoryPlayerStore(results)`, `results`, `InMemoryDeckStore()`, `JwtService(secret)`, `OtpStore()`, `NoOpEmailSender()`.

- [ ] **Step 2: Run test to verify it fails** — `./gradlew :backend:test --tests "com.duelmasters.backend.routes.AuthResetTest"` — Expected: FAIL "route not defined / method not found".

- [ ] **Step 3: Implement DTOs + three routes** — add `AuthResetModels.kt`; in `authRoutes`, register the three `post` handlers using `call.requirePlayer`-style bearer verification for reset-password, `Validation.email`/`Validation.password`, `OtpStore.issue/consume`, and `JwtService` for the reset token. Keep forgot-password generic (no enumeration).

- [ ] **Step 4: Run test to verify it passes** — same test command — Expected: PASS.

- [ ] **Step 5: Commit** — `git add backend/src/main/kotlin/com/duelmasters/backend/model/AuthResetModels.kt backend/src/main/kotlin/com/duelmasters/backend/routes/AuthRoutes.kt backend/src/test/kotlin/com/duelmasters/backend/routes/AuthResetTest.kt; git commit -m "feat(backend): forgot-password auth routes (email, verify-otp, reset-password)"`.

---

### Task 4: Frontend apiClient Methods

**Files:**
- Modify: `web/src/utils/apiClient.ts:1`
- Create: `web/src/utils/apiClient.test.mjs`

**Interfaces:**
- Consumes: `ApiError`, `apiRequest` (existing).
- Produces: three methods on `api`: `forgotPassword(email: string): Promise<void>`, `verifyAndResetPassword(userId: string, otp: string): Promise<{ token: string }>` (or `AuthResponse`-like), `resetPassword(token: string, newPassword: string): Promise<{ ok: boolean }>`. Mapped to `POST /auth/forgot-password`, `POST /auth/verify-otp`, `POST /auth/reset-password`.

- [x] **Step 1: Write the failing test** — `apiClient.test.mjs`: `api.forgotPassword('x@y.com')` issues a `POST /auth/forgot-password` with the email body; `verifyAndResetPassword` POSTs userId+otp and returns the token; `resetPassword` POSTs a Bearer reset token + newPassword and returns `{ ok: true }`.

- [x] **Step 2: Run test to verify it fails** — `cd web && npm run build` or the node test runner — Expected: FAIL "api.forgotPassword is not a function".

- [x] **Step 3: Implement the three methods** — add to the `api` object in `apiClient.ts`.

- [x] **Step 4: Run test to verify it passes** — same runner — Expected: PASS.

- [x] **Step 5: Commit** — `git add web/src/utils/apiClient.ts web/src/utils/apiClient.test.mjs; git commit -m "feat(web): apiClient forgot-password methods"` (commit `92c5ee4`).

---

### Task 5: Frontend useAuth Orchestration

**Files:**
- Modify: `web/src/hooks/useAuth.tsx:1`

**Interfaces:**
- Consumes: new `api` methods (Task 4), `ApiError`.
- Produces: two context methods — `forgotPassword(email: string): Promise<void>` (throws `ApiError` on failure) and `resetPassword(token: string, newPassword: string): Promise<void>` (rotates hash; no token persistence — the reset token is ephemeral and consumed by the call).

- [x] **Step 1: Write the failing test** — (if a hook test harness exists) assert `forgotPassword` calls `api.forgotPassword` and `resetPassword` calls `api.resetPassword` in order; otherwise a smoke test that the context exposes the new methods.

- [x] **Step 2: Run test to verify it fails** — run the frontend test harness — Expected: FAIL "useAuth.forgotPassword is undefined".

- [x] **Step 3: Implement the two methods** — add to the `useMemo` value in `useAuth.tsx`; keep the ephemeral reset token in closure state (no `setAuthToken`, since it is short-lived and single-use).

- [x] **Step 4: Run test to verify it passes** — run the frontend test harness — Expected: PASS.

- [x] **Step 5: Commit** — `git add web/src/hooks/useAuth.tsx; git commit -m "feat(web): useAuth forgotPassword + resetPassword"` (commit `cd1be37`).

---

### Task 6: Frontend Three-Stage Forgot Password UI

**Files:**
- Modify: `web/src/components/profile/AuthPage.tsx:1`
- Modify: `web/src/components/profile/AuthModal.tsx:1`

**Interfaces:**
- Consumes: `useAuth().forgotPassword` + `resetPassword` (Task 5), existing `AuthMode`/UI patterns.
- Produces: a "Forgot Password?" toggle inside the login panel that flows email → userId+OTP → new-password, with inline rose `ApiError` messages and a reset on stage switch. Register panel is unchanged.

- [x] **Step 1: Write the failing test** — (if a component test harness exists) a stage-transition smoke test; otherwise verify via `npm run build` that the UI compiles with the new stages.

- [x] **Step 2: Run test to verify it fails** — `cd web && npm run build` — Expected: FAIL only if new JSX references undefined symbols; otherwise a compile smoke check.

- [x] **Step 3: Add the three-stage UI** — shared `ForgotPasswordView.tsx` (email → userId+OTP → new-password stage machine) plus a "Forgot Password?" toggle on the login panel in both `AuthPage` and `AuthModal`; reset fields/state on stage exit; render inline rose `ApiError` messages. Match existing Tailwind classes.

- [x] **Step 4: Run build to verify it passes** — `cd web && npm run build` — Expected: PASS (tsc + vite build clean).

- [x] **Step 5: Commit** — `git add web/src/components/profile/AuthPage.tsx web/src/components/profile/AuthModal.tsx web/src/components/profile/ForgotPasswordView.tsx; git commit -m "feat(web): three-stage forgot-password UI on login panel"` (commit `12eb728`).
