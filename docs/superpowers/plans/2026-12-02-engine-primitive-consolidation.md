# Engine Primitive Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate high-risk zone-mutation and opponent-targeting bypasses across `web/src/engine/` by routing discard/Madness, shield burn, multicolor Shield Trigger Charger mana entry, AI CIP chains, and `isUntargetableByOpponent` guards through canonical primitives without altering intentional exceptions or skipped medium refactors.

**Architecture:** Extend `targeting.ts` (`isLegalOpponentTarget`, `getChoosableOpponentCreatures`, `chains of sacrifice` target requirement) and `zoneOps.ts` (`discardAllHandCards`, `sendOwnShieldToGraveyard` optional `targetShieldIds`), then consolidate bypass call sites across discard/mana/AI-CIP helpers, spell resolution (`spells.ts`), and batched creature/trigger/AI/reducer targeting (`triggers.ts`, `tapAbilities.ts`, `advancedMechanics.ts`, `ai.ts`, `reducer.ts`). Verify every behavior and intentional exception with a dedicated regression suite (`primitiveConsolidation.test.mjs`), full test suite, strict card audit, and TypeScript production build.

**Tech Stack:** TypeScript (Node `--test` native ESM loader in `web/src/engine/tests/*.test.mjs`), Vite production build (`npm --prefix web run build`), strict card audit script (`node scripts/audit_card_effects.mjs --strict`).

**Spec:** [2026-12-02-engine-primitive-consolidation-design.md](../specs/2026-12-02-engine-primitive-consolidation-design.md)

## Global Constraints

- **Approved Scope Boundary Only:** Implement ONLY the approved helper extensions, High-Risk Bypasses, and `PLAYER_BURN_OPP_SHIELD` cleanup listed in Spec Section 1. Do NOT refactor skipped Medium cleanup paths (inline `manaZone -> graveyard/hand`, `graveyard -> hand`, `turn.ts` draw, or `RESOLVE_DECK_SEARCH` blocks).
- **Preserve Intentional Exceptions:** Do NOT modify `"opponent chooses"` effects (*Proclamation of Death*, *Swamp Worm*, *Hazaria*, *Crisis Boulder*, *Static Warp*, *Tank Mutant*, *Skyscraper Shell*, *Soderlight*, *Storm Shell*, *Rothus*, *Dolmarks*, *Tropic Crawler*, *Trixo*, *Vine Charger*, *Miraculous Plague*'s opponent sub-choice), non-targeting mass wipes (*Holy Awe*, *Burst Shot*, *Ballom*, *King Tsunami*, etc.), top-card de-evolution (*Pangaea's Will*, *Pouch Shell*), or Shield Trigger opt-in/opt-out rules (*Benzo*, *Uliya*, *Bryzenaga*, *Ghastly Drain*, *Baraga*).
- **Exact Untargetability Semantics:** `isUntargetableByOpponent` matches ONLY creatures that cannot be chosen by opponent spells or abilities (*Petrova, Channeler of Suns*, *Yuliana, Channeler of Suns*, *Warlord Ailzonius*). Attack/block-only restrictions (*Kooc Pollon*, etc.) remain legal spell/ability targets.
- **Canonical Madness Timing:** Opponent-turn forced discards set Madness creature `summonedTurn` to `(state.turn ?? 1) - 1`; own-turn self-discards stay in graveyard.
- **Interactive Self-Shield Burn:** `sendOwnShieldToGraveyard` burns `explicitShield` (matching `s.id` or `s.shieldId`) or single-shield / AI / `interactiveHuman: false` synchronously without Shield Trigger, and enqueues `PLAYER_SHIELD_TO_GY` (`hideCards: true`) when interactive `'player'` has >1 unbroken shields without an explicit matching shield ID.
- **Windows Sandbox Git Constraint:** Do NOT run `git commit` or mutate `.git/` inside the sandbox (locked by environment). Leave verified edits in the working tree; report exact test commands and outputs without fake commit SHAs.

## Review Focus

- **Creature ID vs. Shield ID Collision in `sendOwnShieldToGraveyard`:** Spells like *Volcanic Arrows* pass `[creatureInstanceId]` as `targets`; `sendOwnShieldToGraveyard` must ONLY treat `targetShieldIds` as an explicit shield choice when an ID matches an unbroken shield's `id` or `shieldId` (pinned by Task 1 tests).
- **Interactive Multi-Shield *Searing Wave* Follow-up Wipe:** When an interactive `'player'` with >1 shields casts *Searing Wave* without an explicit shield ID, `PLAYER_SHIELD_TO_GY` must defer and execute the `power <= 3000` wipe once the shield is sacrificed, whereas 1-shield / AI / non-interactive / explicit-shield casts resolve synchronously (pinned by Task 3 & Task 5 tests).
- **Turn-1 Madness Summoning Sickness & Self-Discard Guard:** Turn-1 opponent-forced discard via `OPPONENT_DISCARD_HAND` or `discardAllHandCards` must put Madness into battle zone with `summonedTurn === 0` (`(state.turn ?? 1) - 1`), while own-turn self-discard puts Madness into graveyard (pinned by Task 1 & Task 2 tests).
- **Zero-Legal-Target Graceful Fallback vs. Explicit Rejection:** When *Petrova* is the opponent's only creature, AI/auto targeted effects (*Moonlight Flash*, *Chains of Sacrifice*, *Hydro Hurricane*, *Aeropica*, *Pinpoint Lunatron*, *Tentacle Cluster*, AI ST *Aqua Surfer*) must skip or fall back safely (never self-bounce or crash), while explicit invocation targeting an untargetable opponent creature throws `/cannot be chosen/i` (pinned by Task 3 & Task 4 tests).
- **Intentional Exception & Shield-Trigger Preservation:** Negative regression tests must prove *Kooc Pollon* stays spell-targetable, `"opponent chooses"` and mass wipes still hit *Petrova*, *Pangaea's Will*/*Pouch Shell* keep bait, and *Benzo*/*Uliya*/*Bryzenaga* vs *Ghastly Drain*/*Baraga* preserve Shield Trigger eligibility (pinned by Task 5 tests).

---

### Task 1: Core Targeting & ZoneOps Helpers

**Files:**
- Modify: `web/src/engine/targeting.ts`
- Modify: `web/src/engine/zoneOps.ts`
- Create: `web/src/engine/tests/primitiveConsolidation.test.mjs`

**Interfaces:**
- Consumes: `isUntargetableByOpponent` (`targeting.ts`), `discardHandCardsByIndices` (`zoneOps.ts`), `getOpponentId` (`cardUtils.ts`), `enqueueInteraction` (`interactionHelpers.ts`), `buildZoneOptions` (`zoneSelection.ts`)
- Produces:
  - `isLegalOpponentTarget(creature: CreatureInstance, chooserPlayer: PlayerId): boolean` (`targeting.ts`)
  - `getChoosableOpponentCreatures(state: GameState, chooserPlayer: PlayerId, predicate?: (c: CreatureInstance) => boolean): CreatureInstance[]` (`targeting.ts`)
  - `getSpellTargetRequirement` support for `'chains of sacrifice'` (`minTargets: 0`, `maxTargets: 2`, `requiresTarget: valid.length > 0`, `validTargetIds` of choosable opponent creatures) (`targeting.ts`)
  - `discardAllHandCards(state: GameState, targetPlayer: PlayerId, reasonLabel?: string): GameState` (`zoneOps.ts`, auto-exported via `zones.ts`)
  - `sendOwnShieldToGraveyard(state: GameState, owner: PlayerId, sourceCard: CardDefinition, targetShieldIds?: string[]): GameState` (`zoneOps.ts`)

- [ ] **Step 1: Write failing unit tests for new helpers in `web/src/engine/tests/primitiveConsolidation.test.mjs`**

Create `web/src/engine/tests/primitiveConsolidation.test.mjs` testing:
1. `isLegalOpponentTarget` returns `false` for opponent's *Petrova, Channeler of Suns*, `true` for caster's own *Petrova*, and `true` for opponent's non-protected creatures.
2. `getChoosableOpponentCreatures` filters out opponent *Petrova*/*Yuliana*/*Warlord Ailzonius* while keeping eligible opponent creatures matching optional `predicate`.
3. `getSpellTargetRequirement` for *Chains of Sacrifice* returns `maxTargets: 2`, `minTargets: 0`, excludes opponent *Petrova*, and sets `requiresTarget: false` when *Petrova* is the only opponent creature.
4. `discardAllHandCards` on `turn: 1` when `'player'` discards `'opponent'`'s hand puts *Gnarvash, Merchant of Blood* into `'opponent'` battle zone with `summonedTurn === 0`, clears hand, and no-ops safely when hand is empty or `state.winner` is set.
5. `sendOwnShieldToGraveyard` burns explicit matching `shieldId` synchronously on interactive `'player'` with 2 shields; enqueues `PLAYER_SHIELD_TO_GY` (`hideCards: true`) when `targetShieldIds` holds an unrelated creature ID on interactive `'player'` with 2 shields; and burns synchronously without Shield Trigger when `'player'` has 1 shield or `owner === 'opponent'`.

- [ ] **Step 2: Run focused test to verify it fails**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs"`
Expected: FAIL (`SyntaxError` / missing exports `isLegalOpponentTarget`, `getChoosableOpponentCreatures`, `discardAllHandCards`, and failing *Chains of Sacrifice* / `targetShieldIds` assertions).

- [ ] **Step 3: Implement helpers in `web/src/engine/targeting.ts` and `web/src/engine/zoneOps.ts`**

- In `web/src/engine/targeting.ts`: export `isLegalOpponentTarget` and `getChoosableOpponentCreatures` using `isUntargetableByOpponent` and `getOpponentId`. Before Terror Pit (`1g`) in `getSpellTargetRequirement`, add `'chains of sacrifice'` branch matching the file's existing `SpellTargetRequirement` shape (`minTargets: 0`, `maxTargets: 2`, `requiresTarget: valid.length > 0`, `validTargetIds: valid.map((c) => c.instanceId)`).
- In `web/src/engine/zoneOps.ts`:
  - Export `discardAllHandCards(state: GameState, targetPlayer: PlayerId, reasonLabel = 'discarded entire hand'): GameState` returning `state` immediately if `state.winner || state.players[targetPlayer].hand.length === 0`, otherwise calling `discardHandCardsByIndices(state, targetPlayer, state.players[targetPlayer].hand.map((_, i) => i), reasonLabel)`.
  - Extend `sendOwnShieldToGraveyard` signature to `(state: GameState, owner: PlayerId, sourceCard: CardDefinition, targetShieldIds?: string[]): GameState`. Match `explicitShield = targetShieldIds?.length ? unbroken.find((s) => targetShieldIds.includes(s.id) || (s.shieldId && targetShieldIds.includes(s.shieldId))) : undefined;`. Only prompt `PLAYER_SHIELD_TO_GY` when `owner === 'player' && state.interactiveHuman && !explicitShield && unbroken.length > 1`; otherwise remove `explicitShield || unbroken[0]` into graveyard with `isBroken: false` semantics (never triggering Shield Trigger) and append game log entry.

- [ ] **Step 4: Run focused test to verify it passes**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs"`
Expected: PASS (all Task 1 assertions passing, 0 failures).

---

### Task 2: Madness Discard, Shield Burn, Multicolor Charger ST & AI CIP Consolidation

**Files:**
- Modify: `web/src/engine/advancedMechanics.ts` (*Gigaclaws* whole-hand discard)
- Modify: `web/src/engine/boardRemoval.ts` (*Death Phoenix* leaves-BZ whole-hand discard)
- Modify: `web/src/engine/zoneSelection.ts` (`OPPONENT_DISCARD_HAND` / `PLAYER_DISCARD_FROM_HAND` -> `discardHandCardsByIndices`; `PLAYER_BURN_OPP_SHIELD` -> `destroyOpponentShields`)
- Modify: `web/src/engine/combat.ts` (Shield Trigger Charger -> `toManaCard`)
- Modify: `web/src/engine/triggers.ts` (*Stratosphere Giant* AI branch CIP loop)
- Test: `web/src/engine/tests/primitiveConsolidation.test.mjs`

**Interfaces:**
- Consumes: `discardAllHandCards`, `discardHandCardsByIndices`, `destroyOpponentShields` (`zoneOps.ts` / `zones.ts`), `toManaCard` (`mana.ts`), `triggerCIP` (`triggers.ts`)
- Produces: Canonical Madness resolution across *Gigaclaws*, *Death Phoenix*, and `OPPONENT_DISCARD_HAND` / `PLAYER_DISCARD_FROM_HAND`; canonical shield burn on `PLAYER_BURN_OPP_SHIELD`; tapped multicolor Charger ST mana entry; AI CIP firing for *Stratosphere Giant* summons.

- [ ] **Step 1: Add failing tests for Task 2 paths in `web/src/engine/tests/primitiveConsolidation.test.mjs`**

Add tests asserting:
1. *Gigaclaws* attack trigger discards opponent's Madness creature (*Gnarvash*) into battle zone with `summonedTurn === 0` on Turn 1 instead of burying it in graveyard.
2. *Death Phoenix, Avatar of Doom* leaving battle zone triggers opponent's Madness creature into battle zone instead of skipping replacement/Madness.
3. `ZONE_SELECTION` (`OPPONENT_DISCARD_HAND` and `PLAYER_DISCARD_FROM_HAND`) discards via `discardHandCardsByIndices` (opponent Madness enters BZ with `summonedTurn === (state.turn ?? 1) - 1`; own-turn self-discard sends Madness to graveyard) and preserves `drawPerDiscard` / `thenGrantDoubleBreaker` / `thenBounceSameCount` counts.
4. `ZONE_SELECTION` (`PLAYER_BURN_OPP_SHIELD`) routes through `destroyOpponentShields` (burning chosen shield to graveyard without Shield Trigger, incrementing turn tracking cleanly if applicable, and guarding empty shield selection).
5. Shield Trigger multicolor Charger (e.g. *Slash Charger* / multicolor Charger Shield Trigger resolved during combat shield break) enters `manaZone` via `toManaCard` with `isTapped: true` if multicolored (or `false` if monocolored).
6. *Stratosphere Giant* AI (`owner === 'opponent'`) CIP summons up to 2 dragons from hand and invokes `triggerCIP` for each summoned creature (e.g. *Cocco Lupia* / *Bolshack* / dragon with CIP trigger resolves its CIP).

- [ ] **Step 2: Run focused test to verify Task 2 assertions fail**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs"`
Expected: FAIL on the newly added Task 2 cases.

- [ ] **Step 3: Refactor the 5 engine call sites**

- In `web/src/engine/advancedMechanics.ts`: replace *Gigaclaws* manual `hand -> graveyard` block with `discardAllHandCards(state, opponent, 'discarded entire hand (Gigaclaws)')`.
- In `web/src/engine/boardRemoval.ts`: replace *Death Phoenix* manual `opp.hand -> opp.graveyard` block in `triggerLeavesBattleZone` with `discardAllHandCards(state, oppId, \`discarded entire hand (${cardName})\`)`.
- In `web/src/engine/zoneSelection.ts`:
  - Import `destroyOpponentShields` (and `discardHandCardsByIndices` already available via `./zones.ts` — check imports and remove unused `isMadnessDiscardReplacement` import if no longer referenced anywhere in `zoneSelection.ts`).
  - In `OPPONENT_DISCARD_HAND` / `PLAYER_DISCARD_FROM_HAND`: map `selectedIds` to indices in `targetState.hand`, call `discardHandCardsByIndices(nextState, targetOwner, indicesToDiscard, \`discarded (${interaction.sourceCardName})\`)`, and keep `discardedCount = indicesToDiscard.length` for `drawPerDiscard`, `thenGrantDoubleBreaker`, and `thenBounceSameCount` (note: match existing hand-count behavior when duplicates/indices exist).
  - In `PLAYER_BURN_OPP_SHIELD`: call `destroyOpponentShields(nextState, player, selectedIds.length, selectedIds)` when `selectedIds.length > 0`.
- In `web/src/engine/combat.ts`: import `toManaCard` from `./mana.ts` and replace `{ instanceId: trigger.shieldId, card: trigger.card, isTapped: false }` on Charger ST resolution with `toManaCard({ instanceId: trigger.shieldId, card: trigger.card })`.
- In `web/src/engine/triggers.ts`: in *Stratosphere Giant* AI branch, iterate `for (const s of summoned) { nextState = triggerCIP(nextState, opponent, s); }` after updating `hand` and `battleZone`.

- [ ] **Step 4: Run focused test + affected existing tests (`replacements.test.mjs`, `combat.test.mjs`)**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs" "web/src/engine/tests/replacements.test.mjs" "web/src/engine/tests/combat.test.mjs"`
Expected: PASS (0 failures).

---

### Task 3: Spell Untargetability & Self-Shield Burn Consolidation (`spells.ts`)

**Files:**
- Modify: `web/src/engine/spells.ts` (*Moonlight Flash*, *Laser Whip*, *Apocalypse Vise*, *Chains of Sacrifice*, *Miraculous Rebirth*, *Hydro Hurricane*, *Teleportation*, *Volcanic Arrows*, *Searing Wave*, *Snake Attack*)
- Inspect & conditionally update (only if interactive check applies): `web/src/engine/zoneSelection.ts` (`PLAYER_SHIELD_TO_GY` / `SEARING_WAVE_SHIELD` follow-up check)
- Test: `web/src/engine/tests/primitiveConsolidation.test.mjs` (+ verify `web/src/engine/tests/advancedSpells.test.mjs` & `web/src/engine/tests/targetSelection.test.mjs`)

**Interfaces:**
- Consumes: `isUntargetableByOpponent`, `getChoosableOpponentCreatures`, `isLegalOpponentTarget` (`targeting.ts`), `resolveSingleCreatureTarget` (`spells.ts`), `sendOwnShieldToGraveyard` (`zoneOps.ts`)
- Produces: Untargetability enforcement across all 7 named spells + `sendOwnShieldToGraveyard` routing for *Volcanic Arrows*, *Searing Wave*, and *Snake Attack*.

- [ ] **Step 1: Add failing tests for Task 3 in `web/src/engine/tests/primitiveConsolidation.test.mjs`**

Add tests asserting against an opponent *Petrova, Channeler of Suns*:
1. *Moonlight Flash*, *Laser Whip*, *Apocalypse Vise*, *Chains of Sacrifice*, *Miraculous Rebirth*, *Hydro Hurricane*, and *Teleportation* never auto-select or bounce/tap/destroy opponent *Petrova* when other legal targets exist OR when *Petrova* is the only opponent creature (no-op / secondary friendly effect like *Laser Whip* unblockable or *Chains of Sacrifice* own sacrifice still behaves cleanly).
2. Explicitly passing *Petrova*'s `instanceId` in `targets` throws `/cannot be chosen/i` for targeted opponent picks on those spells (without throwing if *Petrova* is friendly to the caster).
3. *Volcanic Arrows* destroys a legal opponent creature (not *Petrova*) and delegates own-shield sacrifice via `sendOwnShieldToGraveyard` (burning synchronously when 1 shield / `interactiveHuman: false` / explicit matching `shieldId` in `targets`, or enqueueing `PLAYER_SHIELD_TO_GY` when interactive `'player'` has >1 shields without an explicit shield ID).
4. *Snake Attack* grants Double Breaker to own creatures and calls `sendOwnShieldToGraveyard` (interactive `PLAYER_SHIELD_TO_GY` on >1 player shields; sync on 1 shield / AI).
5. *Searing Wave* delegates own-shield sacrifice via `sendOwnShieldToGraveyard`: resolves synchronously + wipes power `<= 3000` when 1 shield / AI / explicit shield ID / `interactiveHuman: false`, and enqueues `PLAYER_SHIELD_TO_GY` then completes the `<= 3000` wipe on selection when interactive `'player'` has >1 shields (check existing `zoneSelection.ts:495-535` `SEARING_WAVE_SHIELD` / `PLAYER_SHIELD_TO_GY` metadata wiring and align so both cases execute cleanly!).

- [ ] **Step 2: Run focused test to verify Task 3 cases fail**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs"`
Expected: FAIL on *Petrova* spell targeting and self-shield burn assertions.

- [ ] **Step 3: Refactor targeted spells & self-shield burn spells in `web/src/engine/spells.ts` (and `PLAYER_SHIELD_TO_GY` carry-over if needed for *Searing Wave*)**

- Inspect `spells.ts` for each of the 10 spells and `zoneSelection.ts` around `PLAYER_SHIELD_TO_GY` / `SEARING_WAVE_SHIELD`.
- Apply `getChoosableOpponentCreatures` / `isLegalOpponentTarget` / `isUntargetableByOpponent` guards consistently across *Moonlight Flash*, *Laser Whip*, *Apocalypse Vise*, *Chains of Sacrifice*, *Miraculous Rebirth* (via `resolveSingleCreatureTarget`), *Hydro Hurricane*, and *Teleportation*. Throw `Error(\`\${c.card.name} cannot be chosen by opponent spells or abilities.\`)` when an explicit target belongs to an opponent creature satisfying `isUntargetableByOpponent`. Ensure 0 choosable opponent targets never throws during AI/fallback resolution.
- Route *Volcanic Arrows*, *Searing Wave*, and *Snake Attack* own-shield sacrifice through `sendOwnShieldToGraveyard(nextState, player, card, targets)` cleanly (preserving *Searing Wave*'s deferred `<= 3000` wipe if `PLAYER_SHIELD_TO_GY` is enqueued interactively).

- [ ] **Step 4: Run focused test + spell test suites**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs" "web/src/engine/tests/advancedSpells.test.mjs" "web/src/engine/tests/targetSelection.test.mjs" "web/src/engine/tests/battleZoneTargeting.test.mjs"`
Expected: PASS (0 failures).

---

### Task 4: Batched Untargetability Guard Consolidation (`triggers.ts`, `tapAbilities.ts`, `advancedMechanics.ts`, `ai.ts`, `reducer.ts`)

**Files:**
- Modify: `web/src/engine/triggers.ts` (*Ripple Lotus Q*, *Wind Axe*, *Corile*, bounce CIPs *Aqua Surfer*/*Aqua Sniper*/*Unicorn Fish*, tap CIPs *Miele*/*Kolon*, on-attack Blocker destroy / Power<=X destroy / Tap, *Storm Wrangler*, *Tentacle Cluster*, *Shock Trooper Mykee*)
- Modify: `web/src/engine/tapAbilities.ts` (*Aeropica*, *Chen Treg*, *Techno Totem*, *Rikabu's Screwdriver*, *Kipo's Contraption*, *Heavyweight Dragon*)
- Modify: `web/src/engine/advancedMechanics.ts` (*Aqua Trickster*, *Bonfire Lizard*, *Flame Trooper Goliac*, *Slaphappy Soldier Galback*, *Gachack*, *Brad*, *Flohdani*, *Pinpoint Lunatron*)
- Modify: `web/src/engine/ai.ts` (Creature Shield Trigger target pre-pick; `shouldUseTapAbility` for *Aeropica*, *Kipo's Contraption*, *Rikabu's Screwdriver*)
- Modify: `web/src/engine/reducer.ts` (`EFFECT_TARGET` opponent creature lookup guard)
- Test: `web/src/engine/tests/primitiveConsolidation.test.mjs`

**Interfaces:**
- Consumes: `isUntargetableByOpponent`, `isLegalOpponentTarget`, `getChoosableOpponentCreatures` (`targeting.ts`)
- Produces: Complete opponent untargetability enforcement across CIP triggers, attack triggers, tap abilities, Wave Striker / Turbo Rush / Silent Skill mechanics, AI Shield Trigger & tap decisions, and `EFFECT_TARGET` reducer guard.

- [ ] **Step 1: Add failing tests for Task 4 branches in `web/src/engine/tests/primitiveConsolidation.test.mjs`**

Add tests verifying opponent's *Petrova, Channeler of Suns* cannot be chosen or affected by:
1. CIP triggers: *Corile*, *Aqua Surfer* (including AI Shield Trigger *Aqua Surfer* picking legal target over *Petrova* and no-oping on Petrova-only board), *Miele, Vizier of Lightning*, *Ripple Lotus Q* Survivor.
2. Attack / Unblocked triggers: *Wind Axe*, *Storm Wrangler*, *Tentacle Cluster* (no self-bounce on Petrova-only board), *Shock Trooper Mykee*, generic on-attack blocker-destroy / power<=X / tap branches.
3. Tap abilities (`tapAbilities.ts` + `ai.ts` `shouldUseTapAbility`): *Aeropica*, *Chen Treg*, *Techno Totem*, *Rikabu's Screwdriver*, *Kipo's Contraption*, *Heavyweight Dragon* (AI does not activate tap ability when only *Petrova* is present; interactive options exclude opponent *Petrova*).
4. Wave Striker / Turbo Rush / Silent Skill (`advancedMechanics.ts`): *Aqua Trickster*, *Bonfire Lizard*, *Flame Trooper Goliac*, *Slaphappy Soldier Galback*, *Gachack*, *Brad*, *Flohdani*, *Pinpoint Lunatron* (*Pinpoint Lunatron* falls back cleanly to opponent mana zone when opponent's only BZ creature is *Petrova*).
5. `reducer.ts` `EFFECT_TARGET`: dispatching `EFFECT_TARGET` with *Petrova*'s `instanceId` leaves *Petrova* untouched in battle zone.

- [ ] **Step 2: Run focused test to verify Task 4 cases fail**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs"`
Expected: FAIL on Task 4 trigger/tap/mechanics/AI/reducer cases.

- [ ] **Step 3: Apply batched untargetability filters across all 5 files**

Apply `!isUntargetableByOpponent(c)` / `getChoosableOpponentCreatures` / `isLegalOpponentTarget` consistently to every interactive option builder, explicit `targets` filter/validation, and AI fallback across the exact listed branches in `triggers.ts`, `tapAbilities.ts`, `advancedMechanics.ts`, `ai.ts`, and `reducer.ts`.

- [ ] **Step 4: Run focused test + affected trigger/AI/mechanics tests**

Run: `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs" "web/src/engine/tests/ai.test.mjs" "web/src/engine/tests/advancedMechanics.test.mjs" "web/src/engine/tests/attackTriggers.test.mjs" "web/src/engine/tests/cipAndShields.test.mjs"`
Expected: PASS (0 failures).

---

### Task 5: Guardrail & Intentional Exception Negative Regression Suite

**Files:**
- Modify: `web/src/engine/tests/primitiveConsolidation.test.mjs`

**Interfaces:**
- Consumes: Consolidated engine helpers and call sites from Tasks 1–4.
- Produces: Complete Phase 3 negative regression coverage verifying Guardrails 1–3 remain unbroken across all intentional exceptions and interactive AI/human shield selection paths.

- [ ] **Step 1: Add intentional-exception & cross-card guardrail tests to `web/src/engine/tests/primitiveConsolidation.test.mjs`**

Add tests proving:
1. **Attack-Only vs. Choose Protection (`Guardrail 2`):** *Kooc Pollon* IS targetable and destroyed/bounced/tapped by *Terror Pit*, *Aqua Surfer*, and *Miele*, whereas *Petrova*, *Yuliana, Channeler of Suns*, and *Warlord Ailzonius* are immune.
2. **"Opponent Chooses" (`Guardrail 1`):** *Proclamation of Death*, *Swamp Worm*, *Crisis Boulder*, *Rothus, the Traveler*, and *Miraculous Plague*'s opponent mana sub-choice still hit *Petrova* when chosen by her controller / only legal candidate.
3. **Non-Targeting Mass Wipes (`Guardrail 1`):** *Holy Awe* taps *Petrova*, *Burst Shot* / *Ballom, Master of Death* destroys *Petrova* (respecting civilization rules), *King Tsunami* bounces *Petrova*.
4. **Top-Card De-Evolution (`Guardrail 1`):** *Pangaea's Will* and *Pouch Shell* remove only the top Evolution card and leave `evolvedOn` base creature(s) in the battle zone.
5. **Shield-to-Hand ST Eligibility (`Guardrail 1`):** *Benzo, the Hidden Fury*, *Uliya, the Entrancer*, and *Necrodragon Bryzenaga* allow Shield Trigger eligibility; *Ghastly Drain* and *Baraga* forbid it.
6. **AI `PLAYER_SHIELD_TO_GY` (`Guardrail 3`):** Interactive AI choice selection (`ai.ts`) resolves `PLAYER_SHIELD_TO_GY` interactions from *Volcanic Arrows* / *Searing Wave* / *Snake Attack* without throwing or hanging.

- [ ] **Step 2: Run full regression suite & full repository verification gate**

Run:
1. `node --test "web/src/engine/tests/primitiveConsolidation.test.mjs"`
2. `node --test "web/src/**/*.test.mjs"`
3. `node scripts/audit_card_effects.mjs --strict`
4. `npm --prefix web run build`
Expected: All unit/integration tests pass (`0` failures, `0` skipped), `audit_card_effects.mjs --strict` exits `0` with `LIKELY_MISSING: 0`, and `npm --prefix web run build` exits `0` preserving bundle splits.
