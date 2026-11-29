# Match History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a third tab that records and displays the player's past duels, with rematch and delete actions and filtering.

**Architecture:** A compact match record is persisted to `localStorage` the moment a duel's `winner` is set, exposed through a `useMatchHistory` hook, and rendered in a new lazy-loaded `MatchHistory` tab that reuses the existing tab/nav wiring in `App.tsx`.

**Tech Stack:** TypeScript, React, Vite, `node --test` (`.test.mjs`), Tailwind, lucide-react.

**Spec:** `docs/superpowers/specs/2026-11-30-match-history-design.md`

## Global Constraints

- Storage: `localStorage`, mirroring `utils/deckStorage.ts` (same safe-load pattern, same `dm_*_v1` key convention).
- Storage key: `dm_match_history_v1`.
- Match records must be compact (no full `GameState`); fields: `id`, `timestamp` (ms), `result` (`win` | `loss`), `playerDeckName`, `opponentDeckName`, `turns`, `playerShieldsLeft`, `opponentShieldsLeft`.
- Cap stored records at 200 (drop oldest) to bound storage growth.
- Record a match the moment `state.winner` becomes set in `DuelArena.tsx`.
- New tab must be lazy-loaded (`React.lazy`) with its own loading skeleton, and visually consistent with the existing tabs (same header nav, `font-cinzel` headings, slate/amber palette).
- No new dependencies.

## Review Focus

- **Corrupt/missing storage:** `loadMatches()` must return `[]` on missing or invalid JSON, never throw.
- **Storage cap:** recording past 200 must drop the oldest entries, not grow unbounded.
- **Record timing:** a match is recorded exactly once per finished game (when `winner` transitions to non-null), not every render.
- **Rematch safety:** rematch must not crash when the opponent deck is no longer available (e.g. deleted); it should fall back to the default opponent deck.
- **Result labeling:** `win`/`loss` must map from `winner === 'player'` / `'opponent'` correctly.

---

### Task 1: Match Storage Module

**Files:**
- Create: `web/src/utils/matchStorage.ts`
- Test: `web/src/utils/matchStorage.test.mjs`

**Interfaces:**
- Produces:
  - `MATCH_HISTORY_STORAGE_KEY = 'dm_match_history_v1'`
  - `MAX_MATCH_RECORDS = 200`
  - `interface MatchRecord { id: string; timestamp: number; result: 'win' | 'loss'; playerDeckName: string; opponentDeckName: string; turns: number; playerShieldsLeft: number; opponentShieldsLeft: number }`
  - `function loadMatches(): MatchRecord[]` — safe load from `localStorage`, returns `[]` on missing/corrupt/unavailable.
  - `function saveMatches(records: MatchRecord[]): void` — writes to `localStorage`.
  - `function addMatch(record: Omit<MatchRecord, 'id' | 'timestamp'>, existing: MatchRecord[]): MatchRecord[]` — prepends the new record, assigns `id` (via `crypto.randomUUID` or fallback) and `timestamp: Date.now()`, caps to 200 by dropping oldest, returns the new list.
  - `function deleteMatch(id: string, existing: MatchRecord[]): MatchRecord[]` — removes by id.

- [ ] **Step 1: Write the failing test**

```js
// web/src/utils/matchStorage.test.mjs
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  MATCH_HISTORY_STORAGE_KEY,
  MAX_MATCH_RECORDS,
  loadMatches,
  saveMatches,
  addMatch,
  deleteMatch
} from './matchStorage.ts';

// Provide a temporary mock localStorage on globalThis (node has none by default).
function withMockStorage(fn) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
  try { return fn(); } finally { delete globalThis.localStorage; }
}

describe('Match Storage', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

  it('exports the expected storage key and cap', () => {
    assert.equal(MATCH_HISTORY_STORAGE_KEY, 'dm_match_history_v1');
    assert.equal(MAX_MATCH_RECORDS, 200);
  });

  it('returns [] when storage is unavailable or empty', () => {
    assert.deepEqual(loadMatches(), []);
  });

  it('returns [] on corrupt JSON', () => {
    withMockStorage(() => {
      globalThis.localStorage.setItem(MATCH_HISTORY_STORAGE_KEY, '{bad');
      assert.deepEqual(loadMatches(), []);
    });
  });

  it('round-trips records through save and load', () => {
    withMockStorage(() => {
      const recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 12, playerShieldsLeft: 2, opponentShieldsLeft: 0 }, []);
      saveMatches(recs);
      assert.deepEqual(loadMatches(), recs);
    });
  });

  it('assigns id and timestamp to a new record', () => {
    const recs = addMatch({ result: 'loss', playerDeckName: 'A', opponentDeckName: 'B', turns: 5, playerShieldsLeft: 1, opponentShieldsLeft: 3 }, []);
    assert.equal(typeof recs[0].id, 'string');
    assert.ok(recs[0].id.length > 0);
    assert.equal(typeof recs[0].timestamp, 'number');
  });

  it('caps the list at MAX_MATCH_RECORDS, dropping oldest', () => {
    let recs = [];
    for (let i = 0; i < MAX_MATCH_RECORDS + 10; i++) {
      recs = addMatch({ result: 'win', playerDeckName: `D${i}`, opponentDeckName: 'O', turns: 1, playerShieldsLeft: 0, opponentShieldsLeft: 0 }, recs);
    }
    assert.equal(recs.length, MAX_MATCH_RECORDS);
    // Oldest (D0) dropped, newest (D9) kept at the front.
    assert.equal(recs[0].playerDeckName, `D${MAX_MATCH_RECORDS + 9}`);
    assert.ok(!recs.some(r => r.playerDeckName === 'D0'));
  });

  it('removes a record by id', () => {
    let recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 1, playerShieldsLeft: 0, opponentShieldsLeft: 0 }, []);
    const id = recs[0].id;
    recs = deleteMatch(id, recs);
    assert.equal(recs.length, 0);
  });

  it('returns the same list when deleting a missing id', () => {
    const recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 1, playerShieldsLeft: 0, opponentShieldsLeft: 0 }, []);
    assert.deepEqual(deleteMatch('nope', recs), recs);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/utils/matchStorage.test.mjs`
Expected: FAIL with "Cannot find module"

- [ ] **Step 3: Implement `matchStorage.ts`**

Mirror `deckStorage.ts`'s safe-load pattern. `addMatch` prepends, assigns `id` (use `crypto.randomUUID` if available, else a fallback), sets `timestamp: Date.now()`, and slices to `MAX_MATCH_RECORDS` if longer. `saveMatches` wraps `JSON.stringify` in try/catch.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/utils/matchStorage.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/src/utils/matchStorage.ts web/src/utils/matchStorage.test.mjs
git commit -m "feat: add match storage module with cap and delete"
```

### Task 2: Match History Hook

**Files:**
- Create: `web/src/hooks/useMatchHistory.ts`
- Test: `web/src/hooks/useMatchHistory.test.mjs`

**Interfaces:**
- Consumes: `loadMatches`, `saveMatches`, `addMatch`, `deleteMatch`, `MatchRecord` from `utils/matchStorage.ts`.
- Produces:
  - `interface MatchHistoryState { matches: MatchRecord[]; recordMatch(params: { result: 'win' | 'loss'; playerDeckName: string; opponentDeckName: string; turns: number; playerShieldsLeft: number; opponentShieldsLeft: number }): void; deleteMatch(id: string): void }`
  - `function useMatchHistory(): MatchHistoryState` — loads matches on mount, syncs to `localStorage` on change, `recordMatch` appends via `addMatch`, `deleteMatch` removes via `deleteMatch`.

- [ ] **Step 1: Write the failing test**

```js
// web/src/hooks/useMatchHistory.test.mjs
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { addMatch, saveMatches, MATCH_HISTORY_STORAGE_KEY } from '../utils/matchStorage.ts';

// Hook logic is tiny; test the pure behavior it wraps.
describe('Match History hook behavior', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

  function withMockStorage(fn) {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear()
    };
    try { return fn(); } finally { delete globalThis.localStorage; }
  }

  it('recordMatch appends and persists', () => {
    withMockStorage(() => {
      const recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 10, playerShieldsLeft: 2, opponentShieldsLeft: 0 }, []);
      saveMatches(recs);
      const loaded = JSON.parse(globalThis.localStorage.getItem(MATCH_HISTORY_STORAGE_KEY));
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0].result, 'win');
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/hooks/useMatchHistory.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement `useMatchHistory.ts`**

Use `useState` initialized from `loadMatches()`, a `useEffect` to `saveMatches` on change, `recordMatch` using `addMatch`, `deleteMatch` using `deleteMatch`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/hooks/useMatchHistory.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/src/hooks/useMatchHistory.ts web/src/hooks/useMatchHistory.test.mjs
git commit -m "feat: add useMatchHistory hook"
```

### Task 3: Record Matches in the Duel Arena

**Files:**
- Modify: `web/src/components/duel/DuelArena.tsx`

**Interfaces:**
- Consumes: `useMatchHistory()` hook.
- Wire: add a `useEffect` keyed on `state.winner` that records a match when `state.winner` transitions from `null` to a value. Use `selectedPlayerDeck.name` and `selectedOpponentDeck.name`, `state.turn`, and final shield counts (`state.players.player.shields.filter(s => !s.isBroken).length` and opponent equivalent). Guard against double-recording with a ref.

- [ ] **Step 1: Write the failing test**

The recording logic is event-driven UI state; add a focused unit test on a pure helper that derives the record from a `GameState`-shaped input. Create `web/src/components/duel/matchRecordFactory.ts` with `function buildMatchRecord(state, playerDeckName, opponentDeckName): Omit<MatchRecord,'id'|'timestamp'>` and test it in `web/src/components/duel/matchRecordFactory.test.mjs` with a minimal `GameState` stub (winner set, turn, shield counts).

```js
// web/src/components/duel/matchRecordFactory.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMatchRecord } from './matchRecordFactory.ts';

describe('buildMatchRecord', () => {
  const state = {
    turn: 14,
    winner: 'player',
    players: {
      player: { shields: [{ isBroken: false }, { isBroken: true }] },
      opponent: { shields: [{ isBroken: true }, { isBroken: true }] }
    }
  };

  it('maps player win and counts unbroken shields', () => {
    const rec = buildMatchRecord(state, 'Deck A', 'Deck B');
    assert.equal(rec.result, 'win');
    assert.equal(rec.turns, 14);
    assert.equal(rec.playerShieldsLeft, 1);
    assert.equal(rec.opponentShieldsLeft, 0);
    assert.equal(rec.playerDeckName, 'Deck A');
    assert.equal(rec.opponentDeckName, 'Deck B');
  });

  it('maps opponent loss', () => {
    const rec = buildMatchRecord({ ...state, winner: 'opponent' }, 'A', 'B');
    assert.equal(rec.result, 'loss');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/components/duel/matchRecordFactory.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement `matchRecordFactory.ts`**

`buildMatchRecord` computes unbroken shield counts and maps `winner === 'player'` → `'win'`, else `'loss'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test web/src/components/duel/matchRecordFactory.test.mjs`
Expected: PASS

- [ ] **Step 5: Wire into `DuelArena.tsx`**

Import `useMatchHistory` and `buildMatchRecord`. Add a `useEffect` on `[state.winner]` that, when `state.winner` is non-null and a ref `recordedRef` is false, calls `recordMatch(buildMatchRecord(state, selectedPlayerDeck.name, selectedOpponentDeck.name))` and sets `recordedRef.current = true`. Reset the ref on `RESET_GAME`/restart so the next game records.

- [ ] **Step 6: Run test to verify it passes**

Run: `node --test web/src/components/duel/matchRecordFactory.test.mjs`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add web/src/components/duel/DuelArena.tsx web/src/components/duel/matchRecordFactory.ts web/src/components/duel/matchRecordFactory.test.mjs
git commit -m "feat: record finished duels into match history"
```

### Task 4: Match History Component

**Files:**
- Create: `web/src/components/match/MatchHistory.tsx`

**Interfaces:**
- Consumes: `useMatchHistory()` → `{ matches, deleteMatch }`.
- Props: `onRematch: (opponentDeckName: string) => void`.
- Renders: a filter bar (All / Wins / Losses toggle, plus a deck-name dropdown filter), a win/loss tally, an empty state, and a list of match cards each showing date/time, result badge, your deck vs opponent deck, turns, shields-left, and Rematch + Delete buttons. Rematch calls `onRematch(opponentDeckName)`; Delete calls `deleteMatch(id)`.

- [ ] **Step 1: Write the failing test**

Test the pure filter reducer used by the component. Create `web/src/components/match/matchFilters.ts` with `function filterMatches(matches, resultFilter: 'all' | 'win' | 'loss', deckFilter?: string): MatchRecord[]` and test in `web/src/components/match/matchFilters.test.mjs` with sample records covering win/loss and multiple decks.

```js
// web/src/components/match/matchFilters.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterMatches } from './matchFilters.ts';

const sample = [
  { id: '1', timestamp: 1, result: 'win', playerDeckName: 'A', opponentDeckName: 'X', turns: 10, playerShieldsLeft: 1, opponentShieldsLeft: 0 },
  { id: '2', timestamp: 2, result: 'loss', playerDeckName: 'B', opponentDeckName: 'Y', turns: 8, playerShieldsLeft: 0, opponentShieldsLeft: 2 },
  { id: '3', timestamp: 3, result: 'win', playerDeckName: 'A', opponentDeckName: 'Z', turns: 12, playerShieldsLeft: 3, opponentShieldsLeft: 0 }
];

describe('filterMatches', () => {
  it('returns all for filter all', () => {
    assert.equal(filterMatches(sample, 'all').length, 3);
  });
  it('filters by result', () => {
    assert.equal(filterMatches(sample, 'win').length, 2);
    assert.equal(filterMatches(sample, 'loss')[0].id, '2');
  });
  it('filters by deck name (player deck)', () => {
    const a = filterMatches(sample, 'all', 'A');
    assert.equal(a.length, 2);
    assert.ok(a.every(r => r.playerDeckName === 'A'));
  });
  it('combines result and deck filters', () => {
    const a = filterMatches(sample, 'win', 'A');
    assert.equal(a.length, 2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test web/src/components/match/matchFilters.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement `matchFilters.ts`**

Pure filter over `matches` by `result` and `playerDeckName`.

- [ ] **Step 4: Implement `MatchHistory.tsx`**

Build the UI using the existing tab's styling conventions (slate panels, `font-cinzel` headings, amber/emerald/rose result badges, lucide icons `Trophy`/`Skull`/`RotateCcw`/`Trash2`). Use `matchFilters` for filtering and local state for the active filters.

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test web/src/components/match/matchFilters.test.mjs`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add web/src/components/match/MatchHistory.tsx web/src/components/match/matchFilters.ts web/src/components/match/matchFilters.test.mjs
git commit -m "feat: add MatchHistory component with filters, rematch, delete"
```

### Task 5: Wire the Match History Tab into App

**Files:**
- Modify: `web/src/App.tsx`

**Interfaces:**
- Consumes: `MatchHistory` component, `useMatchHistory` hook.
- Wire: add `'matchHistory'` to the `ActiveTab` union, add a nav button in `AppHeader`, lazy-load the component, render it in the workspace with its own skeleton, and pass `onRematch` (which switches to the Duel tab and selects the matching opponent deck).

- [ ] **Step 1: Wire the tab in `App.tsx`**

Add the tab type, nav button (icon + label, matching existing style), `React.lazy` loader, a `MatchHistoryLoadingSkeleton`, and the render branch. For `onRematch`, navigate to the duel tab and set the opponent deck by name — reuse the existing deck-selection path in `DuelArena` (pass `onRematch` as a callback that the arena can resolve against `availableOpponentDecks`).

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npm --prefix web run build`
Expected: succeeds (no type errors). Note: this also runs the full production build; if it is slow, at minimum run `npx tsc --noEmit -p web/tsconfig.json`.

- [ ] **Step 3: Run the full test sweep**

Run: `node --test web/src/engine/tests/*.test.mjs web/src/data/cardLoader.test.mjs web/src/presentation/tests/*.test.mjs web/src/audio/tests/*.test.mjs web/src/vfx/tests/*.test.mjs web/src/utils/matchStorage.test.mjs web/src/hooks/useMatchHistory.test.mjs web/src/components/duel/matchRecordFactory.test.mjs web/src/components/match/matchFilters.test.mjs`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add web/src/App.tsx
git commit -m "feat: add Match History tab to app navigation"
```
