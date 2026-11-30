# SDD ledger — plan: docs/superpowers/plans/2026-11-30-ai-difficulty-levels.md

BASE: 2491bc6

## Pre-flight
- Task 1 produces `aiDifficulty.ts` (config + shouldAiError); Task 2 consumes it in `ai.ts`. Shared interface: `getAiLevelConfig`, `shouldAiError`, `AiDifficulty`, `AI_DIFFICULTIES`. Ruling: Task 2 imports from `aiDifficulty.ts` — no conflict, Task 1 fully defines the interface.
- Task 3 consumes `AI_DIFFICULTIES`/`AiDifficulty` from Task 1 in `UtilityCornerPill.tsx` + `DuelArena.tsx`. No conflict.

## Tasks
Task 1: complete (commits 2491bc6..0ac8b2c, tests: node --test web/src/engine/tests/aiDifficulty.test.mjs → 7/7 PASS)
Task 2: complete (commit f458a23) — WITHIN-GAME ADAPTATION (user-requested scope addition)
- `getAiAction` now takes optional `difficulty: AiDifficulty = 'challenging'`. Internal `getAiActionInternal(state, aiPlayer, difficulty)` reads `getAiLevelConfig`; when `config.adaptive` (Insane-only) it builds `buildOpponentModel(state, aiPlayer)` and, on ATTACK Strategy 2, if `opponentModel.removalThreat` and shields remain, defers the creature hit to the shield strategy (conserves board vs a mana-hoarder).
- `shouldAiError(difficulty)` fires per the level's `errorRate`; on fire, falls back to `getNaiveLegalAction` (naive-but-legal: declines blocks, cheapest charge/spell, weakest attacker into weakest target). Reuses canonical legality helpers only — never illegal.
- Beginner toggles: `smartBlocking=false` declines all non-forced blocks; `castSpells=false` skips spell casting; `activateTapAbilities=false` skips tap-ability activation. Challenging/Insane byte-identical except adaptive.
- Test: `web/src/engine/tests/aiDifficultyBehavior.test.mjs` → 6/6 PASS. Regression `ai.test.mjs` → 5/5 PASS. Full sweep 496/496 PASS. `tsc --noEmit` clean. Build clean.
Task 3: complete (commit 8c6822e) — in-arena difficulty selector in `UtilityCornerPill.tsx` + wired in `DuelArena.tsx` (`difficulty` state default 'challenging', passed to `getAiAction(current, 'opponent', difficulty)` and to the pill). Dropdown lists the four levels with mapped lucide icons; outside-click closes; no crash on empty hand.

### Within-game adaptation design (Insane-only)
- `getAiAction` is stateless between calls; `GameState` is the game's memory. So adaptation = derive a richer opponent model from the CURRENT board state (no persistence, no new plumbing, no spec non-goal violation).
- New module `web/src/engine/opponentModel.ts`: pure `buildOpponentModel(state, aiPlayer)` → `OpponentModel { manaAvailable, boardPower, shieldsRemaining, deckSize, removalThreat, aggressive, controlling }`. Inferred signals: mana-hoard (high unspent mana + small board → removalThreat), aggression (low shields + many attackers), controlling (big board).
- Gate adaptation behind new config flag `adaptive: boolean` (true only for Insane) added to `AiLevelConfig`. Challenging stays byte-identical to current bot.
- Insane uses the model to adjust attack/posture: vs mana-hoarder (removalThreat) → don't over-extend, prefer shields/weak targets; vs aggressive → press face/combat kills. Reuses canonical legality helpers only.
- Card-specific rules (turbo rush, silent skill, evolution, vortex) already in ai.ts; "utilize to the fullest" = verify Insane path exercises them (no new subsystem).
