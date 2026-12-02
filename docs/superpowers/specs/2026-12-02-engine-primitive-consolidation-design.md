# Engine Primitive Audit & Safe Consolidation Design Spec

**Date:** 2026-12-02  
**Branch / Workspace Note:** Executed in place on `d:\Duel_Masters` (`main` @ `9352478`) because `.git/` lock/worktree writes are restricted inside the execution sandbox.

## 1. Goal & Scope Boundary

Eliminate high-risk duplicated zone mutations and rule bypasses across `web/src/engine/` by routing discard/Madness, shield burn, multicolor Shield Trigger mana entry, AI CIP chains, and opponent-creature untargetability (`isUntargetableByOpponent`) through canonical engine primitives in `targeting.ts`, `zoneOps.ts`, `mana.ts`, and `boardRemoval.ts`.

### Included in Scope
1. **Core Helper Extensions:**
   - `web/src/engine/targeting.ts`:
     - Export `isLegalOpponentTarget(creature, chooserPlayer)` — `true` iff `creature.owner === chooserPlayer || !isUntargetableByOpponent(creature)`.
     - Export `getChoosableOpponentCreatures(state, chooserPlayer, predicate?)` — returns `state.players[getOpponentId(chooserPlayer)].battleZone` filtered by `!isUntargetableByOpponent(c)` and optional `predicate`.
     - Extend `getSpellTargetRequirement` with explicit `chains of sacrifice` handling (`minTargets: 0`, `maxTargets: 2`, `requiresTarget: valid.length > 0`, `validTargetIds` from `getChoosableOpponentCreatures`).
   - `web/src/engine/zoneOps.ts`:
     - Export `discardAllHandCards(state, targetPlayer, reasonLabel = 'discarded entire hand')` — no-ops when `state.winner` is set or `hand.length === 0`; otherwise delegates every hand index to `discardHandCardsByIndices` so canonical Madness replacement applies.
     - Extend `sendOwnShieldToGraveyard(state, owner, sourceCard, targetShieldIds?)` — supports explicit shield matching against `s.id` / `s.shieldId`, enqueues `PLAYER_SHIELD_TO_GY` (`hideCards: true`) when `owner === 'player' && state.interactiveHuman && unbroken.length > 1 && !explicitShield`, and burns `explicitShield || unbroken[0]` synchronously (without Shield Trigger) for single-shield, AI `'opponent'`, or non-interactive calls.
2. **High-Risk Bypasses & Coupled Zone Cleanup:**
   - **Madness / Discard:** `advancedMechanics.ts` (*Gigaclaws* -> `discardAllHandCards`), `boardRemoval.ts` (*Death Phoenix* -> `discardAllHandCards`), `zoneSelection.ts` (`OPPONENT_DISCARD_HAND` / `PLAYER_DISCARD_FROM_HAND` -> `discardHandCardsByIndices`, removing the stale `summonedTurn: nextState.turn` bug).
   - **Shield Burn & Multicolor Charger ST:** `zoneSelection.ts` (`PLAYER_BURN_OPP_SHIELD` -> `destroyOpponentShields`), `combat.ts` (Shield Trigger Charger -> `toManaCard`), `spells.ts` (*Volcanic Arrows*, *Searing Wave*, *Snake Attack* -> `sendOwnShieldToGraveyard`).
   - **AI CIP Continuity:** `triggers.ts` (*Stratosphere Giant* AI branch calls `triggerCIP(nextState, opponent, s)` for each summoned creature).
   - **Untargetability Filtering (`isUntargetableByOpponent`):**
     - `spells.ts`: *Moonlight Flash*, *Laser Whip*, *Apocalypse Vise*, *Chains of Sacrifice*, *Miraculous Rebirth*, *Hydro Hurricane*, *Teleportation*.
     - `triggers.ts`: *Ripple Lotus Q* Survivor, *Wind Axe*, *Corile*, *Aqua Surfer* / *Aqua Sniper* / *Unicorn Fish* / bounce CIP, *Miele* / *Kolon* / tap CIP, On-attack Blocker destroy / Power-or-less destroy / Tap, *Storm Wrangler*, *Tentacle Cluster*, *Shock Trooper Mykee*.
     - `tapAbilities.ts`: *Aeropica*, *Chen Treg*, *Techno Totem*, *Rikabu's Screwdriver*, *Kipo's Contraption*, *Heavyweight Dragon*.
     - `advancedMechanics.ts`: *Aqua Trickster*, *Bonfire Lizard*, *Flame Trooper Goliac*, *Slaphappy Soldier Galback*, *Gachack*, *Brad*, *Flohdani*, *Pinpoint Lunatron*.
     - `ai.ts`: Creature Shield Trigger target pre-selection and `shouldUseTapAbility` target availability checks.
     - `reducer.ts`: `EFFECT_TARGET` opponent creature guard (`!isUntargetableByOpponent(targetCreature)`).

### Explicitly Excluded (Out of Scope)
- Medium cleanup refactors for working inline `manaZone -> graveyard/hand`, `graveyard -> hand`, `turn.ts` draw, and `RESOLVE_DECK_SEARCH` blocks.

## 2. Guardrails

1. **Preserve Intentional Exceptions:** Do not alter `"opponent chooses"` effects (*Proclamation of Death*, *Swamp Worm*, *Hazaria*, *Crisis Boulder*, *Static Warp*, *Tank Mutant*, *Skyscraper Shell*, *Soderlight*, *Storm Shell*, *Rothus*, *Dolmarks*, *Tropic Crawler*, *Trixo*, *Vine Charger*, *Miraculous Plague*'s opponent sub-choice), non-targeting mass wipes (*Holy Awe*, *Burst Shot*, *Ballom*, *King Tsunami*, etc.), top-card de-evolution (*Pangaea's Will*, *Pouch Shell*), or explicit Shield Trigger opt-in/opt-out cards (*Benzo*, *Uliya*, *Bryzenaga*, *Ghastly Drain*, *Baraga*).
2. **Exact Untargetability Semantics:** Only creatures that cannot be chosen by opponent's spells or abilities (*Petrova, Channeler of Suns*, *Yuliana, Channeler of Suns*, *Warlord Ailzonius*) satisfy `isUntargetableByOpponent`. Attack/block-only restrictions (*Kooc Pollon*, *Titanium Cluster*, *Gulan Rias*, etc.) remain targetable by spells and abilities.
3. **Interactive Self-Shield Burn Consistency:** *Volcanic Arrows*, *Searing Wave*, and *Snake Attack* route through `sendOwnShieldToGraveyard`. Explicit `targetShieldIds`, single unbroken shield, AI `'opponent'`, and `interactiveHuman: false` resolve synchronously; interactive multi-shield `'player'` casts without an explicit shield ID enqueue `PLAYER_SHIELD_TO_GY`, which `ai.ts` already handles safely.
4. **Canonical Madness Timing:** `discardHandCardsByIndices` sets `summonedTurn: (state.turn ?? 1) - 1` when discarded during the opponent's turn (`state.activePlayer !== targetPlayer`), preventing false Turn-1 summoning sickness; own-turn self-discards stay in the graveyard.

## 3. Verification Gate (Required After Final Edit)

1. New regression suite `web/src/engine/tests/primitiveConsolidation.test.mjs` passes covering all 4 Phase 3 groups plus negative tests proving intentional exceptions remain intact.
2. Full Node test suite `node --test "web/src/**/*.test.mjs"` passes with `0` failures and `0` silent no-ops (including `allCardsRuntimeAudit.test.mjs`).
3. Strict card audit `node scripts/audit_card_effects.mjs --strict` exits `0` with `LIKELY_MISSING: 0`.
4. Production Vite/TypeScript build `npm --prefix web run build` exits `0` with `0` TypeScript errors and preserves bundle splits (`index`, `vendor-react`, `card-data`, `DuelArena`, `vendor-three`).
