# Simulation-Backed Master AI Architecture (`web/src/engine/ai/`)

- **Date:** 2026-12-10
- **Branch:** `feat/master-ai-simulation-upgrade`
- **Status:** Implemented & Verified (`2,179` unit tests passing, `76.0%` mirrored win rate vs legacy AI)

---

## 1. Goals & Module Decomposition

Replaces the greedy heuristic rules in `web/src/engine/ai.ts` with a deterministic, hidden-information-clean lookahead architecture while keeping `getAiAction(state, aiPlayer, difficulty)` and `shouldUseTapAbility(state, creature, aiPlayer)` backwards compatible across `DuelArena.tsx` and existing engine tests:

```
web/src/engine/ai.ts                ──► Backwards-compatible facade + re-exports
web/src/engine/ai/maskHiddenInfo.ts ──► Anti-cheat GameState masking & deterministic PRNG
web/src/engine/ai/aiEvaluator.ts    ──► Duel Masters board evaluation, crack-back risk & race ranking
web/src/engine/ai/aiCombat.ts       ──► Guaranteed lethal solver, blocker solver, Shield-Break Discipline & $tap scoring
web/src/engine/ai/aiPlanner.ts      ──► Joint charge-to-main beam search, verified plan cache & interaction resolution
```

All files under `web/src/engine/ai/` strictly import only engine modules via `.ts` relative specifiers and maintain zero static dependencies on `all_cards.json` or `cardLoader.ts`.

---

## 2. Anti-Cheat Hidden Information Boundary (`maskHiddenInfo.ts`)

Every simulation branch operates on a shallow-structural copy produced by `maskHiddenInfo(state, viewerPlayer, { preserveOwnDeckForTutor })`:

- **Face-down shields (`!isFaceUp`) on both sides** are replaced with `MASKED_SHIELD_CARD`.
- **Opponent hand cards** are replaced with `MASKED_OPP_HAND_CARD` (modeled conservatively as a 7000-power Double Breaker so free hand-drop downsides like *Terradragon Gamiratar* are priced accurately).
- **Opponent deck cards** are replaced with `MASKED_OPP_DECK_CARD`.
- **AI's own unpeeked deck** is replaced with `MASKED_OWN_DECK_CARD` during non-tutor lookahead (`Energy Stream`, `Faerie Life`, `Bronze-Arm Tribe`, etc.) so topdeck ordering never influences decisions; canonical name-sorted deck ordering is exposed strictly for `DECK_SEARCH` tutors.
- **Hidden `ZoneCardOption` prompts (`isHidden: true`)** replace `card` with `MASKED_SHIELD_CARD` so shield-selection prompts (`COSMIC_DARTS_PICK_SHIELD`, `MIRACULOUS_MELTDOWN_KEEP`, `OPPONENT_CHOOSE_SHIELD`, `PLAYER_SHIELD_TO_GY`, `PLAYER_SHIELD_TO_HAND`, `PLAYER_SHIELD_TO_MANA`) never inspect Shield Triggers, costs, or powers.
- Order-independent hypergeometric expectations (`getUnorderedOwnDeckStats` / `computeTopNHitProb`) evaluate filtered top-`N` reveals (*Rise and Shine*, *Psychic Shaper*, *Marinomancer*) strictly from remaining deck multiset density without peeking top positions.

---

## 3. Tactical Search, Evaluation & Combat (`aiEvaluator.ts`, `aiPlanner.ts`, `aiCombat.ts`)

1. **Difficulty Config (`AiDifficulty = 'master' | 'tactical' | 'casual'`):** Defaults to `'master'`, scaling beam width (`4 / 2 / 1`), search depth (`3 / 2 / 1`), node budgets, and combat lookahead caps.
2. **Joint `MANA_CHARGE` -> `MAIN` Beam Search:** Simulates both `SKIP_CHARGE` (`PASS_PHASE`) and deduplicated `CHARGE_MANA` candidates paired with resulting `MAIN` sequences, naturally skipping unnecessary late-game mana charges when holding playable spells/creatures and avoiding tapped multicolor bottlenecks when mono-civ lines exist.
3. **Pass-Baseline Self-Sabotage Rejection & Micro-Cache:** Evaluates the idle `PASS_PHASE` baseline directly; negative-EV symmetric board wipes (*Vampire Silphy*, *Crystal Paladin*), opponent hand refills (*Necrodragon Zalva*, *Terradragon Gamiratar* into opponent cards), and wasteful resource resets are rejected. Multi-step plans are cached in `turnPlanCache` keyed by `getPublicStateFingerprint` to avoid recomputation across UI ticks.
4. **Main-to-Attack Coupling & Guaranteed Lethal (`+500_000`):** Leaf scoring in `MAIN` invokes `hasGuaranteedLethalThisTurn` and `runAttackPhasePreview`, crediting removal, *Holy Awe* mass taps, *Diamond Cutter* / *Miracle Portal*, Speed Attackers, and evolutions for immediate lethal or favorable attacks. Shield Trigger prompts during AI's own turn (*Benzo, the Hidden Fury*) similarly evaluate via `scoreSettledMainLeaf`.
5. **Combat Safety & `$tap` Auras:** `chooseAttackAction` orders lethal sequences first, keeps Blockers untapped when tapping them creates `estimateCrackBackLethalRisk`, applies Shield-Break Discipline on risky single-shield pokes against counter-kills, excludes opponent *Ulex, the Dauntless* from tap targeting, and evaluates all 5 shared `$tap` evolution auras cleanly via `abilitySource`.

---

## 4. Benchmark & Verification Summary

- **Legacy Test Update:** Updated [drawSearchManaGyContract.test.mjs](file:///d:/Duel_Masters/web/src/engine/tests/drawSearchManaGyContract.test.mjs) (`Enchanted Soil`, `Divine Riptide`, `Rise and Shine`, and `Psychic Shaper`) to verify both Master AI's rational hold behavior on zero-value dummy boards (e.g., `40x Vorg` decks with `0` Blockers / `0` Water cards, or `10-vs-1` mana resets) and eager casting on valid ramp/control/filtered-deck setups.
- **Tactical Suite ([aiTacticalUpgrade.test.mjs](file:///d:/Duel_Masters/web/src/engine/tests/aiTacticalUpgrade.test.mjs)):** `20/20` passing (`0` failures, `0` skipped).
- **Full Test Suite (`node --test "web/src/**/*.test.mjs"`):** `2,179/2,179` passing across `670` suites in `25.38s`.
- **Strict Card Audit (`node scripts/audit_card_effects.mjs --strict`):** Exit `0`, `LIKELY_MISSING: 0` across `890` unique cards (`900` printings).
- **Mirrored 50-Game Benchmark (`node scripts/benchmark_ai.mjs`):** **Master AI `38` – Legacy AI `12` (`76.0%`)**, `0` draws/caps, `0` action errors, `avg = 3.22ms`, `p95 = 20.25ms`, `max = 65.07ms`.
- **Production Build (`npm --prefix web run build`):** `0` TypeScript errors, isolated chunks preserved (`index`, `vendor-react`, `vendor-three`, `DuelArena`, `card-data`).
