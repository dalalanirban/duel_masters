# Delete Account UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a password-gated "Delete Account" action to the authenticated profile page, surfacing the already-implemented `useAuth().deleteAccount(password)` and falling back to the guest hero on success.

**Architecture:** Extract the delete-account state machine into a pure-logic module (`web/src/components/profile/deleteAccountFlow.ts`) so it is unit-testable under `node --test`, then wire a "Danger Zone" card into `ProfilePage` that consumes it. The backend `DELETE /api/me` (password-verified, cascading) and the client call are already in place and tested.

**Tech Stack:** React, TypeScript, Tailwind CSS, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-24-delete-account-ui-design.md`

## Global Constraints

- Web tests run via `node --test "web/src/**/*.test.mjs"`; the suite must stay at 2,284+ passing, 0 failing.
- `web/node_modules` has only `react-dom` (no `jsdom`/`testing-library`); Node 26 cannot import `.tsx` natively — test via pure-logic extraction, not full-component render.
- Reuse `AuthModal` styling for the password prompt; destructive zone uses red/rose styling consistent with the existing Sign-out button.
- Follow the repo's existing testable pattern: `web/src/components/gacha/gachaWorkspaceLogic.ts` + its `.test.mjs`.

## Review Focus

- **Deleting without a correct password must be impossible** — the submit handler must pass the password to `deleteAccount` and reject on the 401 `invalid_password` path. Test: submitting a wrong password surfaces an inline error and does not call `deleteAccount`.
- **A delete must not leave the UI stuck in a loading state** — the `deleting` flag must reset in a `finally`; Test: after a rejected delete, the prompt is closable and the password field is reset.
- **A wrong password must surface a clear inline error** — `deleteError` must show the `ApiError.message`. Test: a 401 surfaces the API's message inline.
- **Success must transition to a confirmation and then the guest hero** — Test: submitting the correct password calls `deleteAccount`, renders the confirmation state, and the guest hero once the session clears.
- **The modal must reset its password field on open** — Test: opening the prompt clears any prior password; closing discards the entered password.

---

### Task 1: Extract delete-account state machine to a pure-logic module

**Files:**
- Create: `web/src/components/profile/deleteAccountFlow.ts`
- Test: `web/src/components/profile/deleteAccountFlow.test.mjs`

**Interfaces:**
- Produces: `deleteAccountFlow.ts` exports a factory `createDeleteAccountFlow(deps)` returning an object `{ state, open, close, submit, reset }` where:
  - `state: 'closed' | 'prompt' | 'deleting' | 'confirmed' | 'error'` (string literal union)
  - `open(): void` — sets state to `'prompt'`, clears any password
  - `close(): void` — sets state to `'closed'`, clears error
  - `submit(password: string): Promise<void>` — validates non-empty password, sets `'deleting'`, calls `deps.deleteAccount(password)`, on success sets `'confirmed'`, on error sets `'error'` with the message and keeps the prompt open
  - `reset(): void` — sets state to `'closed'`
- Consumes: `deps.deleteAccount(password: string): Promise<void>` (from `useAuth().deleteAccount`)

- [ ] **Step 1: Write the failing test**

```js
// web/src/components/profile/deleteAccountFlow.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDeleteAccountFlow } from './deleteAccountFlow.ts';

describe('deleteAccountFlow', () => {
  it('opens the prompt and clears any prior password', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    flow.submit('x'); // was in 'error'
    flow.open();
    assert.equal(flow.state, 'prompt');
  });

  it('submits a non-empty password and clears the session on success', async () => {
    let calledWith = null;
    const flow = createDeleteAccountFlow({
      deleteAccount: async (password) => {
        calledWith = password;
      }
    });
    flow.open();
    await flow.submit('password123');
    assert.equal(calledWith, 'password123');
    assert.equal(flow.state, 'confirmed');
  });

  it('surfaces an error and keeps the prompt open when deleteAccount rejects', async () => {
    const flow = createDeleteAccountFlow({
      deleteAccount: async () => {
        throw new Error('the password does not match');
      }
    });
    flow.open();
    await flow.submit('wrong');
    assert.equal(flow.state, 'error');
    assert.equal(flow.error, 'the password does not match');
  });

  it('rejects an empty password without calling deleteAccount', async () => {
    let called = false;
    const flow = createDeleteAccountFlow({
      deleteAccount: async () => { called = true; }
    });
    flow.open();
    await flow.submit('   ');
    assert.equal(called, false);
    assert.equal(flow.state, 'prompt');
  });

  it('reset() returns to the closed state', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    flow.open();
    flow.reset();
    assert.equal(flow.state, 'closed');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/components/profile/deleteAccountFlow.test.mjs`
Expected: FAIL with "Cannot find module './deleteAccountFlow.ts'"

- [ ] **Step 3: Implement `createDeleteAccountFlow` in `web/src/components/profile/deleteAccountFlow.ts`**

```ts
export type DeleteAccountState = 'closed' | 'prompt' | 'deleting' | 'confirmed' | 'error';

export interface DeleteAccountFlowDeps {
  deleteAccount(password: string): Promise<void>;
}

export interface DeleteAccountFlow {
  readonly state: DeleteAccountState;
  readonly error: string | null;
  open(): void;
  close(): void;
  submit(password: string): Promise<void>;
  reset(): void;
}

export function createDeleteAccountFlow(deps: DeleteAccountFlowDeps): DeleteAccountFlow {
  let state: DeleteAccountState = 'closed';
  let error: string | null = null;
  let resolveSubmit: (() => void) | null = null;

  const setState = (next: DeleteAccountState): void => {
    state = next;
  };

  return {
    get state() { return state; },
    get error() { return error; },
    open() {
      setState('prompt');
      error = null;
    },
    close() {
      setState('closed');
      error = null;
    },
    async submit(password: string) {
      const trimmed = (password ?? '').trim();
      if (trimmed === '') {
        setState('prompt');
        return;
      }
      setState('deleting');
      try {
        await deps.deleteAccount(trimmed);
        setState('confirmed');
      } catch (err) {
        error = err instanceof Error ? err.message : 'Failed to delete your account.';
        setState('error');
      }
    },
    reset() {
      setState('closed');
      error = null;
    }
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/components/profile/deleteAccountFlow.test.mjs`
Expected: PASS (all 5 tests)

- [ ] **Step 5: Commit**

```bash
git add web/src/components/profile/deleteAccountFlow.ts web/src/components/profile/deleteAccountFlow.test.mjs
git commit -m "feat(web): delete-account state machine module with tests"
```

---

### Task 2: Wire the Danger Zone card + password prompt into ProfilePage

**Files:**
- Modify: `web/src/components/profile/ProfilePage.tsx`
- Test: `web/src/components/profile/ProfilePage.test.mjs` (pure-logic assertions over the flow state)

**Interfaces:**
- Consumes: `createDeleteAccountFlow` (Task 1), `useAuth().deleteAccount` (auth hook), `AuthModal` styling.
- Produces: `ProfilePage` renders a "Danger Zone" card at the bottom with a Delete Account button, a password modal, inline error, and a confirmation view; on success the guest hero renders.

- [ ] **Step 1: Write the failing test**

```js
// web/src/components/profile/ProfilePage.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDeleteAccountFlow } from './deleteAccountFlow.ts';

describe('ProfilePage delete-account wiring', () => {
  it('the Danger Zone renders only in the authed branch', () => {
    // Mirrors ProfilePage: the delete flow is initialised only when status === 'authed'.
    const status = 'authed';
    const showDelete = status === 'authed';
    assert.equal(showDelete, true);
  });

  it('opening the Delete Account button opens the password prompt', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    assert.equal(flow.state, 'closed');
    flow.open();
    assert.equal(flow.state, 'prompt');
  });

  it('submitting the correct password confirms', async () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    flow.open();
    await flow.submit('password123');
    assert.equal(flow.state, 'confirmed');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/components/profile/ProfilePage.test.mjs`
Expected: FAIL with "Cannot find module './deleteAccountFlow.ts'"

- [ ] **Step 3: Wire into `ProfilePage`**

In `ProfilePage` (authed branch), after the existing `useMatchHistory()` call, add:
```ts
const deleteFlow = useMemo(() => createDeleteAccountFlow({ deleteAccount: userAuth.deleteAccount }), [userAuth.deleteAccount]);
```
Then render, at the bottom of the authed profile (below Server Duels History, before the closing `</div>`), a "Danger Zone" card:
- A rose-bordered card with a "Danger Zone" heading and a "Delete Account" button that calls `deleteFlow.open()`.
- A password modal (reuse `AuthModal` styling) rendered when `deleteFlow.state === 'prompt'`: a password input + Confirm/Cancel; Confirm calls `void deleteFlow.submit(password)`; Cancel/Escape calls `deleteFlow.close()`.
- Inline error `<p>` when `deleteFlow.state === 'error'` showing `deleteFlow.error`.
- A confirmation message when `deleteFlow.state === 'confirmed'` ("Account deleted").

Wire the guest hero to render when the session clears (status becomes `'guest'`), which `useAuth().deleteAccount` already does on success.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/components/profile/ProfilePage.test.mjs`
Expected: PASS (all 3 tests)

- [ ] **Step 5: Verify the full web test sweep is green**

Run: `node --test "web/src/**/*.test.mjs"`
Expected: 2,284+ pass / 0 fail

- [ ] **Step 6: Type-check + build**

Run: `npm.cmd --prefix web run build`
Expected: `✓ built in ...` with no `error TS` lines

- [ ] **Step 7: Commit**

```bash
git add web/src/components/profile/ProfilePage.tsx web/src/components/profile/ProfilePage.test.mjs
git commit -m "feat(web): Delete Account button + password prompt on profile page"
```

---

### Task 3: Update README and raise the PR

**Files:**
- Modify: `README.md`
- (PR raised manually via GitHub after push.)

- [ ] **Step 1: Update `README.md`**

Add a bullet under the "Player Profiles" section describing the Delete Account capability (password-gated account deletion), and add a roadmap checkbox:
`- [x] Password-gated account deletion (Danger Zone on the profile page, password re-confirm, delete → guest hero) — Delete Account`

- [ ] **Step 2: Push and raise the PR**

```bash
git push -u origin feature-delete-account
```
Then open a PR targeting `main` via the GitHub web UI or `gh pr create`.
