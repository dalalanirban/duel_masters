# Spec-First Removal & Bounce Mechanic Sweep (DM-01–DM-12)

**Date:** 2026-12-02  
**Branch / Target Base:** `fix/removal-bounce-spec-sweep` on `main` (`6ebf8a1`, after PR #37)

## 1. Goal & Spec Contract

Eliminate qualifier drift, missing triggers, wrong target scopes, optional/mandatory mismatches, and replacement-bypass follow-ups across every Battle Zone creature removal and bounce effect in `DM-01`–`DM-12` (`web/src/data/all_cards.json`, **900** printings / **890** unique canonical cards).

- **Machine-Readable Spec Table ([removalAndBounceSpec.json](file:///d:/Duel_Masters/web/src/engine/tests/specs/removalAndBounceSpec.json)):** **151** parameterized contract entries covering **145** unique canonical cards extracted strictly from printed English TCG `rulesText` (`DESTROY`, `BOUNCE`, `SEND_TO_MANA`, `SEND_TO_DECK_TOP`, `DE_EVOLVE`, plus paired multi-clause entries for dual removal/bounce cards such as *Chains of Sacrifice*, *Miraculous Plague*, *Emperor Maroll*, etc.).
- **Explicit Out-of-Scope / Exclusions Verified Across Catalog:**
  - *Apocalypse Day*: not present in [all_cards.json](file:///d:/Duel_Masters/web/src/data/all_cards.json) (later-era card referenced only by a defensive string guard in [spells.ts](file:///d:/Duel_Masters/web/src/engine/spells.ts)).
  - *Aqua Trickster* (`DM11-015`): Wave Striker tap-only ability (does not remove a creature from the battle zone).
  - *Slash and Burn* (`DM11-054`): Mana and shield destruction death watcher (does not remove a creature from the battle zone).
- **Parameterized & Regression Suite ([removalBounceContract.test.mjs](file:///d:/Duel_Masters/web/src/engine/tests/removalBounceContract.test.mjs)):** Generates positive contracts (destination zone, count, `WHOLE_STACK` `evolvedOn` flattening vs. `TOP_CARD_ONLY` bait retention, condition gates) and negative contracts (printed filters, `Petrova` untargetability vs. `respectsUntargetable: false` mass/forced choices, unmet conditions), plus targeted regression tests (**315** tests / **153** suites).

## 2. Newly Implemented Card Handlers (9 Cards)

1. **Three-Eyed Dragonfly** (`DM04-054`, `ON_ATTACK`): Optional other-creature sacrifice (`PLAYER_SACRIFICE_BZ` via `contextData.buffThreeEyedDragonflyId` in [triggers.ts](file:///d:/Duel_Masters/web/src/engine/triggers.ts) & [zoneSelection.ts](file:///d:/Duel_Masters/web/src/engine/zoneSelection.ts)) granting `+2000` power and `tempDoubleBreaker` until end of turn when the sacrificed creature reaches the graveyard.
2. **Gnarvash, Merchant of Blood** (`DM06-057`), **Lone Tear, Shadow of Solitude** (`DM06-063`), **Skullcutter, Swarm Leader** (`DM06-067`, `END_OF_TURN`): Added `selfDestroyIfOnlyCreatureAtEndTurn` in [cardUtils.ts](file:///d:/Duel_Masters/web/src/engine/cardUtils.ts) and solo-creature EOT self-destruction (`initialBZ.length === 1`) in [triggers.ts](file:///d:/Duel_Masters/web/src/engine/triggers.ts).
3. **Hazard Hopper** (`DM11-042`), **Hearty Cap'n Polligon** (`DM11-043`, `END_OF_TURN`): Added `selfBounceIfBrokeShieldAtEndTurn` in [cardUtils.ts](file:///d:/Duel_Masters/web/src/engine/cardUtils.ts) checked per-creature against `PlayerState.shieldsBrokenThisTurn` (`string[]` of attacker `instanceId`s) in [triggers.ts](file:///d:/Duel_Masters/web/src/engine/triggers.ts); confirmed another ally breaking a shield never bounces them.
4. **Motorcycle Mutant** (`DM08-031`, `ON_OTHER_SUMMON`): Wired alongside *Tyrant Worm* in `resolveSummonWatchersInTriggers` in [cardEffectRegistry.ts](file:///d:/Duel_Masters/web/src/engine/cardEffectRegistry.ts).
5. **Evil Incarnate** (`DM11-001`, `START_OF_TURN`): Added `resolveStartOfTurnEvilIncarnate` inside `performStartTurnUntapAndDraw` in [turn.ts](file:///d:/Duel_Masters/web/src/engine/turn.ts) supporting interactive sacrifice prompts and weakest-creature AI/sync selection.
6. **Necrodragon Jagraveen** (`DM12-003`, `ON_BLOCK` / post-battle): Added `destroyAfterBlock` in [cardUtils.ts](file:///d:/Duel_Masters/web/src/engine/cardUtils.ts) and unified post-battle destruction under `shouldDestroyAfterBattle` in [combat.ts](file:///d:/Duel_Masters/web/src/engine/combat.ts).

## 3. Card Bug & Drift Fixes

- **Stinger Worm (`DM01-061`):** Removed erroneous `stinger worm` entry from `checkDestroyZoneReplacement`'s `manaZone` replacement list in [boardRemoval.ts](file:///d:/Duel_Masters/web/src/engine/boardRemoval.ts).
- **Sinister General Damudo (`DM05-003`):** Checked capped `power (\d+) or less` (`3000`) destruction ahead of *Stallob*'s uncapped wipe in [boardRemoval.ts](file:///d:/Duel_Masters/web/src/engine/boardRemoval.ts).
- **Slaphappy Soldier Galback (`DM08-042`):** Added `stripTurboRushAbilityText` in [cardUtils.ts](file:///d:/Duel_Masters/web/src/engine/cardUtils.ts) and applied it to generic capability and on-attack triggers in [triggers.ts](file:///d:/Duel_Masters/web/src/engine/triggers.ts) so inactive Turbo Rush text never fires.
- **Lowest-Power Tie-Break ([cardEffectRegistry.ts](file:///d:/Duel_Masters/web/src/engine/cardEffectRegistry.ts)):** `resolveDestroyLowestPowerCreature` (*Scream Slicer*, *Punch Trooper Bronks*) destroys solo lowest *Petrova*, excludes *Petrova* when tied with choosable creatures, and destroys nothing when all tied lowest-power creatures are untargetable.
- **Cloned Spiral & Cloned Blade ([targeting.ts](file:///d:/Duel_Masters/web/src/engine/targeting.ts), [cardEffectRegistry.ts](file:///d:/Duel_Masters/web/src/engine/cardEffectRegistry.ts)):** Added *Cloned Spiral* target requirements via shared `countGraveyardCopies` and explicit target rejection (`resolveValidatedClonedTargets`).
- **Scope, Optionality & Interactive Continuity ([cardEffectRegistry.ts](file:///d:/Duel_Masters/web/src/engine/cardEffectRegistry.ts), [tapAbilities.ts](file:///d:/Duel_Masters/web/src/engine/tapAbilities.ts), [triggers.ts](file:///d:/Duel_Masters/web/src/engine/triggers.ts)):** Allowed *Zaltan* `EITHER` discard-to-bounce on empty opponent boards; removed friendly fallback from optional *Aqua Bouncer*/*King Mazelan* while enforcing mandatory self-bounce fallback on *Aeropica* when `0` opponent targets exist (`ai.ts` continues guarding AI activation on *Petrova*-only boards); bounced 1-creature boards before queuing mana splits on interactive *Miraculous Plague*; added optional interactive prompts for *Tentacle Cluster* (`EITHER`), *Shock Trooper Mykee*, *Metalwing Skyterror*, and *Muramasa, Duke of Blades*.
- **Follow-Up Replacement Guard & Effective Power Sorting ([boardRemoval.ts](file:///d:/Duel_Masters/web/src/engine/boardRemoval.ts), [spells.ts](file:///d:/Duel_Masters/web/src/engine/spells.ts), [cardEffectRegistry.ts](file:///d:/Duel_Masters/web/src/engine/cardEffectRegistry.ts), [zoneSelection.ts](file:///d:/Duel_Masters/web/src/engine/zoneSelection.ts), [tapAbilities.ts](file:///d:/Duel_Masters/web/src/engine/tapAbilities.ts)):** Added canonical `wasCreatureDestroyedToGraveyard` helper guarding *Miraculous Rebirth*, *Eldritch Poison*, *Rapid Reincarnation*, and *Transmogrify* follow-ups against *Chilias*/*Mighty Shouter*/*Aless*/*Mihail* replacements; updated *Tank Mutant* and interactive *Miraculous Plague* creature choices to sort by `getCreatureEffectivePower`.

## 4. Verification Gate

1. `node --test "web/src/engine/tests/removalBounceContract.test.mjs"` → **315/315** passed (`153` suites, `0` failed, `0` skipped)
2. `node --test "web/src/**/*.test.mjs"` → **904/904** passed (`330` suites, `0` failed, `0` skipped)
3. `node scripts/audit_card_effects.mjs --strict` → Exit `0` (`890` unique canonical cards / `900` printings, `LIKELY_MISSING: 0`)
4. `npm --prefix web run build` → Exit `0` (`tsc && vite build`, `2096` modules transformed cleanly)
