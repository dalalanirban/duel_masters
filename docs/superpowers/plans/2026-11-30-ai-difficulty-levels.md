# AI Difficulty Levels Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add four AI difficulty levels (Beginner, Easy, Challenging, Insane) to the web Duel Arena with an in-arena difficulty selector.

**Architecture:** A single AI code path (`getAiAction`) gains an optional `difficulty` parameter. A per-level config object drives an `errorRate` knob and per-decision toggles; when `errorRate` fires, that decision is overridden with a naive/random-but-legal choice. The selector is a compact dropdown in the existing `UtilityCornerPill`.

**Tech Stack:** TypeScript, React, Node test runner (`node --test`), Vite.

**Spec:** `docs/superpowers/specs/2026-11-30-ai-difficulty-levels-design.md`

## Global Constraints

- `getAiAction(state, aiPlayer, difficulty?)` keeps its existing signature; `difficulty` is an optional third argument defaulting to `Challenging`, so no existing caller or test breaks.
- Difficulty must only degrade decision quality — the AI must never produce an illegal action (it always reuses the engine's canonical legality helpers).
- The selector matches the existing arena UI: `font-cinzel` labels, `rounded-full` pills, `bg-slate-950/90` background, `lucide-react` icons, rose/amber accent.
- Difficulty is changeable mid-match and takes effect on the AI's next action; changing it does not reset the match.
- Default difficulty is `Challenging`.
- No new dependencies.

## Review Focus

- **Beginner never blocks sensibly** — a Beginner AI must pass/decline a block even when it has a winning blocker.
- **Insane beats the strongest target** — Insane must attack the highest-power legal creature target (greedy Easy may not).
- **Legality under degradation** — every difficulty level must still return a legal action (never an illegal attack/spell/block).
- **No regression** — `getAiAction(state, 'opponent')` with no difficulty arg must behave exactly as today (Challenging).
- **Selector persistence** — the dropdown must not crash when the AI has no valid actions (empty hand, no blockers).

---

### Task 1: AI difficulty config + error helper

**Files:**
- Create: `web/src/engine/aiDifficulty.ts`
- Modify: `web/src/engine/ai.ts:84`

**Interfaces:**
- Consumes: nothing (self-contained module).
- Produces:
  - `export type AiDifficulty = 'beginner' | 'easy' | 'challenging' | 'insane';`
  - `export const AI_DIFFICULTIES: { id: AiDifficulty; label: string; icon: string }[]` — the four levels in order, with UI labels/icons.
  - `export function getAiLevelConfig(difficulty: AiDifficulty): AiLevelConfig` — returns `{ errorRate, activateTapAbilities, smartBlocking, castSpells, combatDepth }`.
  - `export function shouldAiError(difficulty: AiDifficulty): boolean` — returns `Math.random() < getAiLevelConfig(difficulty).errorRate`.

- [ ] **Step 1: Write the failing test** — `web/src/engine/tests/aiDifficulty.test.mjs`:
  - `getAiLevelConfig('beginner').errorRate === 1.0`
  - `getAiLevelConfig('challenging').errorRate === 0.0`
  - `getAiLevelConfig('insane').combatDepth === 'optimal'`
  - `getAiLevelConfig('easy').activateTapAbilities === false`
  - `AI_DIFFICULTIES.length === 4` and ids are the four levels in order.

- [ ] **Step 2: Run test to verify it fails** — `node --test web/src/engine/tests/aiDifficulty.test.mjs`. Expected: FAIL with "module not defined".

- [ ] **Step 3: Implement `aiDifficulty.ts`** — the config object, the four-level table from the spec, and `shouldAiError`.

- [ ] **Step 4: Run test to verify it passes** — `node --test web/src/engine/tests/aiDifficulty.test.mjs`. Expected: PASS.

- [ ] **Step 5: Commit** — `git add web/src/engine/aiDifficulty.ts web/src/engine/tests/aiDifficulty.test.mjs` then commit.

### Task 2: Wire difficulty into getAiAction

**Files:**
- Modify: `web/src/engine/ai.ts:84`

**Interfaces:**
- Consumes: `getAiLevelConfig`, `shouldAiError`, `AiDifficulty` from `aiDifficulty.ts`.
- Produces: `getAiAction(state, aiPlayer, difficulty: AiDifficulty = 'challenging')`.

- [ ] **Step 1: Write the failing test** — extend `ai.test.mjs` (or a new `aiDifficultyBehavior.test.mjs`):
  - `getAiAction(state, 'opponent')` (no arg) returns the same action as before (regression).
  - A Beginner AI, given a state with a winning blocker, returns `DECLARE_BLOCK` with `blockerId: null` (declines the block).
  - An Insane AI, given a state with multiple beatable creature targets, attacks the highest-power one.

- [ ] **Step 2: Run test to verify it fails** — `node --test web/src/engine/tests/aiDifficultyBehavior.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Modify `getAiAction`** — add the `difficulty` param; read `getAiLevelConfig(difficulty)`; at each decision point (mana charge, summon, spell, tap-ability, block, attack), call `shouldAiError(difficulty)` and, when true, fall back to a naive/random-but-legal choice. Beginner: `activateTapAbilities=false` skips tap-ability activation, `smartBlocking=false` declines blocks, `castSpells=false` skips spell casting, `combatDepth='none'` attacks only shields/weak targets. Insane: `combatDepth='optimal'` sorts attackers by effective power and picks the best target. Keep all legality via existing helpers.

- [ ] **Step 4: Run test to verify it passes** — `node --test web/src/engine/tests/aiDifficultyBehavior.test.mjs`. Expected: PASS.

- [ ] **Step 5: Run full AI regression** — `node --test web/src/engine/tests/ai.test.mjs`. Expected: PASS (no regression).

- [ ] **Step 6: Commit** — `git add web/src/engine/ai.ts web/src/engine/tests/aiDifficultyBehavior.test.mjs` then commit.

### Task 3: Difficulty selector in UtilityCornerPill

**Files:**
- Modify: `web/src/components/duel/UtilityCornerPill.tsx`
- Modify: `web/src/components/duel/DuelArena.tsx`

**Interfaces:**
- Consumes: `AI_DIFFICULTIES`, `AiDifficulty` from `aiDifficulty.ts`.
- Produces: a dropdown prop `difficulty` + `onDifficultyChange` on `UtilityCornerPill`; `difficulty` state in `DuelArena`.

- [ ] **Step 1: Write the failing test** — no unit test needed (UI). Instead, verify by manual render: the pill shows the current difficulty label and opens the four options.

- [ ] **Step 2: Add props to `UtilityCornerPill`** — `difficulty: AiDifficulty` and `onDifficultyChange: (d: AiDifficulty) => void`. Render a compact dropdown (rose/amber accent, `font-cinzel`, `rounded-full`) listing the four levels; the selected one is highlighted.

- [ ] **Step 3: Wire state in `DuelArena`** — add `const [difficulty, setDifficulty] = useState<AiDifficulty>('challenging')`; pass `difficulty` and `onDifficultyChange={setDifficulty}` to `UtilityCornerPill`; pass `difficulty` into the `getAiAction(current, 'opponent', difficulty)` call in `triggerAiStep`.

- [ ] **Step 4: Verify** — start the dev server (`npm --prefix web run dev`), open the Duel Arena, confirm the selector appears in the top-right pill, switching it changes the AI's behavior, and it takes effect on the next AI action without resetting the match.

- [ ] **Step 5: Commit** — `git add web/src/components/duel/UtilityCornerPill.tsx web/src/components/duel/DuelArena.tsx` then commit.

### Task 4: Full test sweep + build

**Files:**
- Modify: `web/src/engine/tests/` (as needed)

- [ ] **Step 1: Run the full test sweep** — `node --test web/src/engine/tests/*.test.mjs web/src/data/cardLoader.test.mjs web/src/presentation/tests/*.test.mjs web/src/audio/tests/*.test.mjs web/src/vfx/tests/*.test.mjs`. Expected: PASS.

- [ ] **Step 2: Run the TypeScript/production build** — `npm --prefix web run build`. Expected: PASS (no type errors).

- [ ] **Step 3: Commit** — `git add -A` then commit.
