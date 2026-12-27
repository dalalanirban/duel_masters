# Gacha UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the remaining Gacha UI (#90 starter choice & daily pack opener, #91 mode-aware deck manager, #92 lobby toggle + eligibility gating) on top of the already-implemented Gacha backend.

**Architecture:** A new lazily-loaded "Gacha" top-nav tab (`GachaWorkspace`) owns the starter prompt and daily pack opener (#90), hosts a two-panel mode-aware deck manager (`GachaDeckManager`, #91), and threads a `LobbyConfig` through the existing PvP lobby flow (#92). UI calls the existing `api` gacha methods; a small pure `lobbyDeckEligibility` helper gates Ready client-side.

**Tech Stack:** React 18 + TypeScript + Tailwind + lucide-react. Tests via `node --test` on `.mjs` modules (matching the repo's `web/src/**/*.test.mjs` convention). Type-check via `tsc --noEmit` on `web`.

**Spec:** `docs/superpowers/specs/2026-12-18-daily-pack-generator-design.md` (parent Gacha design, #70/#80–#92) and GitHub issues #90, #91, #92. This plan argues from that spec; executors read both.

## Global Constraints

- Gacha UI lives in a **new dedicated top-nav "Gacha" tab** (not a profile section); mirror `App.tsx` lazy-loading (`React.lazy` + `Suspense` + skeleton).
- UI MUST consume the existing `api` gacha methods (`fetchGachaState`, `claimStarterBonus`, `openDailyPack`) — do not add new API methods.
- Card display uses `getRegisteredCardById(id)` from the registered catalog; set metadata from `web/src/data/sets.json` (12 sets `DM-01`–`DM-12`).
- `useDeckBuilder` manages a single localStorage mode key; a second instance fights over it, so #91 uses a mode-locked, ownership-aware variant — never two instances of the same hook.
- Reuse shared UI constants (`LABEL_CLASS`, `INPUT_CLASS`) and existing components (`DuelCard`, `DeckCardItem`, `AvatarBadge`, `StatTile`).
- Preserve the dark slate / amber theme and `font-cinzel` headings.
- Type-checks (`tsc --noEmit` on `web`) must pass; no new runtime dependencies.

## Review Focus

- Opening a pack when `dailyPacksUsed >= 2` for the day must be disabled with a visible reason (not a silent no-op, not a server error).
- The starter prompt must render only when `starterBonusClaimed === false` and disappear (with the granted deck/packs shown) once claimed.
- A Gacha deck must be blocked from a Standard lobby without `allowGachaDecksInStandard`, and vice-versa, with the reason shown before Ready is submitted.
- The Gacha builder must reject adding any card not present in `GachaCollection.ownedCards` and show the owned count; Standard builder allows the full catalogue.
- Switching Gacha/Standard in the manager must never mix or overwrite decks or saved decks across modes.

---

### Task 1: Lobby eligibility helper (#92, pure logic)

**Files:**
- Create: `web/src/types/lobbyEligibility.ts`
- Test: `web/src/types/lobbyEligibility.test.mjs`

**Interfaces:**
- Consumes: `LobbyConfig` (`GachaLobbyConfig` | `StandardLobbyConfig`) from `web/src/types/lobby.ts`; `Deck.mode` (`'GACHA'` | `'STANDARD'`) from `web/src/types/card.ts`; `StandardLobbyConfig.allowGachaDecksInStandard`.
- Produces: `lobbyDeckEligibility(config: LobbyConfig, deck: Deck): { eligible: boolean; reason?: string }`.

- [ ] **Step 1: Write the failing test**

```js
// web/src/types/lobbyEligibility.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lobbyDeckEligibility } from './lobbyEligibility.ts';
import { createLobbyConfig } from './lobby.ts';

const gachaDeck = { mode: 'GACHA' };
const standardDeck = { mode: 'STANDARD' };

describe('lobbyDeckEligibility', () => {
  it('allows a Gacha deck in a Gacha lobby', () => {
    const config = createLobbyConfig('GACHA');
    const result = lobbyDeckEligibility(config, gachaDeck);
    assert.equal(result.eligible, true);
  });

  it('blocks a Gacha deck in a Standard lobby without the opt-in', () => {
    const config = createLobbyConfig('STANDARD'); // allowGachaDecksInStandard = false
    const result = lobbyDeckEligibility(config, gachaDeck);
    assert.equal(result.eligible, false);
    assert.match(result.reason, /Gacha deck/i);
  });

  it('allows a Gacha deck in a Standard lobby when the opt-in is true', () => {
    const config = createLobbyConfig('STANDARD');
    config.allowGachaDecksInStandard = true;
    assert.equal(lobbyDeckEligibility(config, gachaDeck).eligible, true);
  });

  it('allows a Standard deck in a Standard lobby and blocks one in a Gacha lobby', () => {
    const std = createLobbyConfig('STANDARD');
    assert.equal(lobbyDeckEligibility(std, standardDeck).eligible, true);
    assert.equal(lobbyDeckEligibility(createLobbyConfig('GACHA'), standardDeck).eligible, false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/types/lobbyEligibility.test.mjs`
Expected: FAIL with "function not defined" / module not found.

- [ ] **Step 3: Implement `lobbyDeckEligibility(config, deck)` in `web/src/types/lobbyEligibility.ts`**

Return `{ eligible: true }` for a Gacha deck in a Gacha lobby, or a Standard deck in a Standard lobby. Return `{ eligible: false, reason }` for the three mismatched cases, with a reason naming the exact rule (e.g. `"Gacha decks are not allowed in this Standard room"` / `"Standard decks are not allowed in a Gacha room"`). Use `isStandardLobby`/`isGachaLobby` guards; the Standard branch checks `allowGachaDecksInStandard`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && node --test src/types/lobbyEligibility.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/types/lobbyEligibility.ts web/src/types/lobbyEligibility.test.mjs
git commit -m "add lobbyDeckEligibility helper for client-side lobby gating (#92)"
```

---

### Task 2: Thread lobbyConfig through pvpClient.createRoom (#92)

**Files:**
- Modify: `web/src/utils/pvpClient.ts`
- Test: `web/src/utils/pvpClient.test.mjs` (append)

**Interfaces:**
- Consumes: `LobbyConfig` from `web/src/types/lobby.ts`.
- Produces: `pvpApi.createRoom(displayName?, opts?: { baseUrl?, fetchImpl?, lobbyConfig? })` — POST body gains `{ displayName, lobbyConfig }` when `lobbyConfig` is provided.

- [ ] **Step 1: Extend the existing `pvpClient.test.mjs`** — add a test asserting `createRoom('X', { lobbyConfig: createLobbyConfig('STANDARD') })` posts `{ displayName: 'X', lobbyConfig: { lobbyMode: 'STANDARD', allowGachaDecksInStandard: false } }`, and that a call without `lobbyConfig` posts only `{ displayName }`. Follow the existing `withMockFetch` capture pattern in that file.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/utils/pvpClient.test.mjs`
Expected: FAIL (new assertions) — `createRoom` currently ignores `opts.lobbyConfig`.

- [ ] **Step 3: Implement the change in `web/src/utils/pvpClient.ts`**

Add `lobbyConfig?: LobbyConfig` to the `opts` param; when present, include it in the POST body alongside `displayName`. Keep the existing `displayName ? { displayName } : {}` shape when `lobbyConfig` is absent.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && node --test src/utils/pvpClient.test.mjs`
Expected: PASS (all assertions, existing + new).

- [ ] **Step 5: Commit**

```bash
git add web/src/utils/pvpClient.ts web/src/utils/pvpClient.test.mjs
git commit -m "thread lobbyConfig through pvpApi.createRoom (#92)"
```

---

### Task 3: Daily pack opener + starter prompt (#90)

**Files:**
- Create: `web/src/components/gacha/GachaWorkspace.tsx`
- Test: `web/src/components/gacha/GachaWorkspace.test.mjs` (light render test, or logic-level test of the derived state)

**Interfaces:**
- Consumes: `api.fetchGachaState()`, `api.claimStarterBonus({ kind, setId | deckId })`, `api.openDailyPack(setId)`, `getRegisteredCardById(id)` (catalog), `sets.json` set list, `DuelCard`.
- Produces: `GachaWorkspace` — renders the starter prompt gated on `starterBonusClaimed`, the daily pack opener, and a 10-card pull grid.

- [ ] **Step 1: Write the failing test** — assert that with `starterBonusClaimed === true` the starter prompt section is absent and the pack opener renders; with `starterBonusClaimed === false` the prompt renders with set options and both grant actions; assert `openDailyPack` is called with the selected `setId` and the pull grid renders 10 `DuelCard` rows from `result.pulls`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/components/gacha/GachaWorkspace.test.mjs`
Expected: FAIL (module not found / component undefined).

- [ ] **Step 3: Implement `GachaWorkspace` in `web/src/components/gacha/GachaWorkspace.tsx`**

On mount call `api.fetchGachaState()` into `{ profile, collection }` state. Render a **starter prompt** block only when `profile.starterBonusClaimed === false`: a set `<select>` (`DM-01`–`DM-12` from `sets.json`), a "Grant 10 starter packs" button calling `claimStarterBonus({ kind: 'PACKS', setId })`, and a "Start with starter deck" button calling `claimStarterBonus({ kind: 'DECK', deckId })`; on success apply the returned `profile`/`collection`/`deck`/`packResults`. Below it render the **daily pack opener**: set `<select>`, a remaining-daily pill showing `2 - profile.dailyPacksUsed` (disabled when `0` with a visible reason), and an Open button calling `openDailyPack(setId)`, then a 10-card pull grid mapping `result.pulls` → `DuelCard` via `getRegisteredCardById`. Show `ApiError(status, code, message)` on failure; re-fetch state after each mutation. Reuse `LABEL_CLASS`/`INPUT_CLASS` and the dark/amber theme.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && node --test src/components/gacha/GachaWorkspace.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/gacha/GachaWorkspace.tsx web/src/components/gacha/GachaWorkspace.test.mjs
git commit -m "add GachaWorkspace: starter prompt + daily pack opener (#90)"
```

---

### Task 4: Mode-aware deck builder hook (#91)

**Files:**
- Create: `web/src/hooks/useModeAwareDeckBuilder.ts`
- Test: `web/src/hooks/useModeAwareDeckBuilder.test.mjs`

**Interfaces:**
- Consumes: `useDeckBuilder` (base hook), `GachaCollection.ownedCards`, `getCanonicalCardName` from `web/src/utils/deckStorage.ts`.
- Produces: `useModeAwareDeckBuilder(mode, ownedCards)` returning the full `useDeckBuilder` shape **plus** `canAddCard(card)` (true when `ownedCards[card.id] > 0` for `GACHA`, always true for `STANDARD`) and `ownedCount(cardId)`.

- [ ] **Step 1: Write the failing test** — assert `canAddCard` returns `false` for a card absent from `ownedCards` and `true` when present in a Gacha deck; assert switching `mode` between `GACHA`/`STANDARD` keeps decks isolated (a card added to the Standard deck is not visible in the Gacha deck); assert `ownedCount` reflects `ownedCards`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/hooks/useModeAwareDeckBuilder.test.mjs`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `useModeAwareDeckBuilder(mode, ownedCards)` in `web/src/hooks/useModeAwareDeckBuilder.ts`**

Wrap `useDeckBuilder(catalog)` and derive `canAddCard`/`ownedCount` from the passed `ownedCards`. The mode is fixed per instance (the manager creates one hook per mode), so no two instances share the mode key. Re-export the base hook shape so callers are unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && node --test src/hooks/useModeAwareDeckBuilder.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/hooks/useModeAwareDeckBuilder.ts web/src/hooks/useModeAwareDeckBuilder.test.mjs
git commit -m "add useModeAwareDeckBuilder with ownership gating (#91)"
```

---

### Task 5: Mode-aware deck manager view (#91)

**Files:**
- Create: `web/src/components/gacha/GachaDeckManager.tsx`
- Test: `web/src/components/gacha/GachaDeckManager.test.mjs` (light render test)

**Interfaces:**
- Consumes: `GachaDeckBuilder` (per-mode builder using `useModeAwareDeckBuilder` + `DeckPanel`), `GachaCollection.ownedCards`, `getRegisteredCardCatalog`.
- Produces: `GachaDeckManager` — two side-by-side panels: a **Gacha builder** (adds gated to `ownedCards`) and a **Standard builder** (full catalogue).

- [ ] **Step 1: Write the failing test** — assert the view renders two titled panels (Gacha / Standard); assert the Gacha panel's add control is disabled for a card not in `ownedCards`; assert the Standard panel allows adding the same card.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/components/gacha/GachaDeckManager.test.mjs`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `GachaDeckManager` in `web/src/components/gacha/GachaDeckManager.tsx`**

Render two independent panels. The Gacha panel mounts `useModeAwareDeckBuilder('GACHA', collection.ownedCards)` and passes its `addCard` through `DeckPanel` (via `DeckCardItem` onIncrement/onDecrement), disabling adds for cards with `ownedCount === 0`. The Standard panel mounts `useModeAwareDeckBuilder('STANDARD', {})` (full catalogue). Reuse `DeckPanel`/`DeckCardItem`/`validateDeckLegality`. Keep the dark/amber theme.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && node --test src/components/gacha/GachaDeckManager.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/gacha/GachaDeckManager.tsx web/src/components/gacha/GachaDeckManager.test.mjs
git commit -m "add GachaDeckManager: two mode-scoped builders with Gacha ownership gating (#91)"
```

---

### Task 6: Lobby toggle + client-side gating (#92)

**Files:**
- Modify: `web/src/components/pvp/PvpLobbyModal.tsx`
- Modify: `web/src/components/duel/DuelArena.tsx`

**Interfaces:**
- Consumes: `lobbyDeckEligibility` (Task 1), `createLobbyConfig` (lobby.ts), `PvpLobbyModalProps` (add `activeMode`, `lobbyConfig`, `onToggleAllowGachaDecksInStandard`).
- Produces: `PvpLobbyModal` renders a Standard-only `allowGachaDecksInStandard` toggle and disables Ready with a reason when `lobbyDeckEligibility(config, activeDeck)` is ineligible. `DuelArena.handleCreateRoom` passes `createLobbyConfig(activeMode)` into `pvpApi.createRoom`.

- [ ] **Step 1: Write the failing test** — assert the modal shows the toggle only for a Standard lobby; assert the Ready button is disabled and shows the eligibility reason when `lobbyDeckEligibility(config, deck)` is false.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/components/pvp/PvpLobbyModal.test.mjs`
Expected: FAIL (module not found / prop absent).

- [ ] **Step 3: Implement the modal changes in `web/src/components/pvp/PvpLobbyModal.tsx`**

Accept `activeMode`, `lobbyConfig`, and `onToggleAllowGachaDecksInStandard`. Render a checkbox "Allow Gacha decks in this Standard room" only when `isStandardLobby(lobbyConfig)`. Compute `const eligibility = lobbyDeckEligibility(lobbyConfig, activeDeck)`; disable the Ready button when `!eligibility.eligible` and render `eligibility.reason`.

- [ ] **Step 4: Implement `DuelArena` changes in `web/src/components/duel/DuelArena.tsx`**

In `handleCreateRoom`, call `pvpApi.createRoom(displayName, { lobbyConfig: createLobbyConfig(activeMode) })` (find the existing `createRoom(displayName)` call ~line 3014).

- [ ] **Step 5: Run test to verify it passes**

Run: `cd web && node --test src/components/pvp/PvpLobbyModal.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/components/pvp/PvpLobbyModal.tsx web/src/components/duel/DuelArena.tsx
git commit -m "add Standard lobby toggle + client-side eligibility gating (#92)"
```

---

### Task 7: Wire the Gacha tab into App (#90/#91)

**Files:**
- Modify: `web/src/App.tsx`

**Interfaces:**
- Consumes: `LazyGachaWorkspace` (`React.lazy(() => import('./components/gacha/GachaWorkspace'))`), `LazyGachaDeckManager` (`React.lazy(() => import('./components/gacha/GachaDeckManager'))`), the existing `ActiveTab` type + `AppHeader` nav pattern.
- Produces: `ActiveTab` extended with `'gacha'`; a Gacha nav button in `AppHeader`; a lazily-loaded Gacha panel wrapping `GachaWorkspace` (starter + pack opener) and `GachaDeckManager`.

- [ ] **Step 1: Write the failing test** — assert navigating to the Gacha tab renders both `GachaWorkspace` and `GachaDeckManager`, and that the Gacha nav button carries the active gradient when `activeTab === 'gacha'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && node --test src/App.test.mjs`
Expected: FAIL (no gacha tab / module not found).

- [ ] **Step 3: Implement the App changes in `web/src/App.tsx`**

Add `LazyGachaWorkspace`/`LazyGachaDeckManager` loaders, extend `ActiveTab` with `'gacha'`, add a Gacha nav button in `AppHeader` (Sparkles icon, active = amber gradient, matching the existing tab styling), a `GachaLoadingSkeleton` fallback, and a `ChunkErrorBoundary`-wrapped `Suspense` panel rendering both `GachaWorkspace` and `GachaDeckManager` when `activeTab === 'gacha'`. Mirror the existing explorer/profile lazy-loading structure exactly.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && node --test src/App.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/App.tsx web/src/App.test.mjs
git commit -m "add Gacha top-nav tab wiring GachaWorkspace + GachaDeckManager (#90/#91)"
```

---

### Task 8: README + full type-check gate

**Files:**
- Modify: `C:\Github\duel_masters\README.md`

**Interfaces:**
- Consumes: the implemented `GachaWorkspace` / `GachaDeckManager` / lobby gating; the existing "Gacha Mode & Card Catalogue Types" section (~lines 225–238) and "Development roadmap" checkboxes (~lines 306–322).
- Produces: README bullets documenting #90/#91/#92 as implemented and roadmap checkboxes marked.

- [ ] **Step 1: Write the failing test** — no automated test; the check is `tsc --noEmit` + README content.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx tsc --noEmit`
Expected: FAIL (new components not yet type-correct) — or a manual check that README lacks #90/#91/#92.

- [ ] **Step 3: Fix type errors and update README**

Run `tsc --noEmit` to completion; add README bullets for #90 (starter + daily pack opener), #91 (mode-aware deck manager), #92 (lobby toggle + eligibility gating) under the Gacha section and mark the roadmap checkboxes.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx tsc --noEmit`
Expected: PASS (exit 0, no output).

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "document Gacha UI #90/#91/#92 and mark roadmap (#70 chain)"
```

---

## Self-Review Notes

- **Spec coverage:** #90 → Task 3 + Task 7; #91 → Tasks 4 + 5 + Task 7; #92 → Tasks 1 + 2 + 6. README/docs → Task 8. Every spec requirement has a owning task.
- **Review Focus:** each bullet maps to a test in the owning task (daily-cap disable → Task 3; starter gating → Task 3; lobby eligibility → Tasks 1/6; Gacha ownership gating → Tasks 4/5; mode isolation → Task 4).
- **Type consistency:** `lobbyDeckEligibility` (Task 1) is consumed by Task 6; `useModeAwareDeckBuilder` (Task 4) feeds Task 5; `createLobbyConfig`/`LobbyConfig` (lobby.ts, existing) feed Tasks 2/6; `GachaWorkspace`/`GachaDeckManager` (Tasks 3/5) feed Task 7. No signature mismatches introduced.
- **Proportion:** tests are names + assertions; bodies are single-line descriptions, not transcripts.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-21-gacha-ui-plan.md`. Please review the plan. Which execution approach would you prefer?

- **Native** - I implement every task myself in this session, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end. Runs well with a mid-tier session model, since the plan carries the design.
- **Subagent-driven** - A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.

**For this plan I recommend Native**, because the six tasks share tightly-coupled interfaces (lobby config → eligibility → modal → arena), the repo has no React test runner (tests are pure-logic `.mjs`), and the type-check gate catches integration errors at the end. Does the plan capture what you want, and which approach should we use?
