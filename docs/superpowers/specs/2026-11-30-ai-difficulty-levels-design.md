# Duel Masters Web — AI Difficulty Levels (Design Doc)

**Date:** 2026-11-30
**Status:** Approved
**Area:** `web/src/engine/ai.ts` + `web/src/components/duel/`

## Intent & The Why

The web Duel Arena currently runs a single, fixed-level AI (`getAiAction`). Every
player — from someone trying the game for the first time to a veteran — plays the
same "optimal" bot. There is no way to tune the challenge. This change adds four
difficulty levels (**Beginner, Easy, Challenging, Insane**) so players can dial the
opponent up or down, and exposes a selector in the battle arena.

## Goals

- Add four distinct, recognizable difficulty levels to the AI.
- Let the player change difficulty at runtime from within the Duel Arena.
- Keep a single, maintainable AI code path (no four separate AI copies).
- Preserve all existing rules legality (the AI must never make an illegal move).

## Non-Goals

- No new card content, rules, or engine changes.
- No changes to the Android app or Ktor backend.
- No matchmaking/ranking or persistent difficulty settings (out of scope).

## Anti-Goals (what would make this a failure)

- The AI ever producing an illegal action (e.g. attacking a legal blocker,
  casting a spell with no valid target). Difficulty must only *degrade* decision
  quality, never break legality.
- Four duplicated AI implementations that drift out of sync.
- Difficulty changes that crash the AI on edge cases (empty hand, no blockers, etc.).

## Constraints

- `getAiAction(state, aiPlayer)` is called from `DuelArena.tsx` (`triggerAiStep`)
  and from ~15 test suites. Its signature must stay backward compatible — the
  difficulty is passed as an **optional third argument** defaulting to the current
  "Challenging" behavior, so no existing caller or test breaks.
- The AI reuses the engine's canonical legality helpers (`canCreatureAttack`,
  `canCastSpell`, `canPayManaCost`, `getSpellTargetRequirement`, …). Difficulty
  must never bypass these helpers.
- The selector must match the existing arena UI language: `font-cinzel` labels,
  `rounded-full` pills, `bg-slate-950/90` background, `lucide-react` icons,
  rose/amber accent (matching the opponent/AI theme).

## Approages (how it's built)

### Approach A — Single AI + per-level config (CHOSEN)

Add a `difficulty` parameter to `getAiAction` and drive behavior from a small
per-level config object. Each decision reads a config:

```ts
interface AiLevelConfig {
  errorRate: number;          // 0..1 — probability a decision is overridden with a naive/random choice
  activateTapAbilities: boolean;
  smartBlocking: boolean;     // use winning/slayer/chump block logic
  castSpells: boolean;        // cast the best spell vs. skip/naive
  combatDepth: 'none' | 'greedy' | 'optimal';
}
```

The four levels:

| Level        | errorRate | activateTapAbilities | smartBlocking | castSpells | combatDepth |
|--------------|-----------|----------------------|---------------|------------|-------------|
| Beginner     | 1.0       | false                | false         | false      | none        |
| Easy         | 0.35      | false                | true          | true       | greedy      |
| Challenging  | 0.0       | true                 | true          | true       | optimal     |
| Insane       | 0.0       | true                 | true          | true       | optimal+lookahead |

`errorRate` is the single knob that makes each level feel distinct: when it fires,
that decision is overridden with a naive/random-but-legal choice. This keeps one
maintainable code path and scales cleanly. "Insane" adds a shallow combat
lookahead (evaluate the best attacker across all legal targets, not just the
first) and perfect mana/resource math.

**Trade-off:** slightly more logic inside `getAiAction` (a config lookup + a
`shouldError()` helper). **Why this wins:** one source of truth, no drift,
trivial to tune, and difficulty is a value not a branch explosion.

### Approach B — Four separate AI functions

Keep `getAiAction` and add `getBeginnerAiAction`, `getEasyAiAction`, etc.
**Rejected:** code duplication, drift risk, and four times the maintenance.

### Approach C — Difficulty as a prop from `App`

`DuelArena` receives a `difficulty` prop set via URL/settings.
**Rejected:** the match starts immediately with no setup screen, so this adds
parent wiring for no benefit. The selector belongs in the arena.

## The Parts (as decided)

### Difficulty profiles (the "what")

- **Beginner** — Random mana/creatures, never blocks sensibly, never taps
  abilities, only attacks into nothing. Purely for trying the game.
- **Easy** — Plays the obvious good move ~65% of the time; the rest of the time
  picks a naive/random legal option; misses slayer/optimization.
- **Challenging** — The current bot: solid optimal play, full block/attack logic,
  uses abilities. This is the default.
- **Insane** — Fully optimal + combat lookahead, perfect resource/mana math,
  evaluates outcomes before committing.

### Selector placement (the "where")

The arena's only non-gameplay control cluster is the **UtilityCornerPill**
(top-right corner of the opponent territory). It already holds Decks, Inspector
toggle, Lite/Drama VFX, Audio, Duel Log, and Restart. The difficulty selector
goes there as a compact dropdown:

```
[ 🤖 Challenging ▾ ]   ← current level; opens Beginner/Easy/Challenging/Insane
```

It highlights with the rose/amber accent and takes effect on the AI's next
action. This is self-contained — no `App.tsx` changes.

### Changeable mid-match (the "when")

Difficulty is **changeable during a match** (not locked at start). It takes effect
on the AI's next action. This is convenient and lets a player raise the difficulty
as they win. Changing it does not reset the match.

## What's Left to the Builder

- Exact `errorRate` values and the naive/random fallbacks per decision (mana
  charge, summon choice, spell choice, block, attack, tap-ability). Tuned so the
  four levels are clearly distinguishable.
- The `shouldError()` RNG helper (seeded via `Math.random()`; no new dependency).
- The dropdown component markup matching the existing pill styling.
- Tests: a new suite asserting each level behaves as specified (Beginner never
  blocks sensibly; Insane beats the strongest target; Challenging == current
  behavior), plus a regression check that `getAiAction` with no difficulty arg is
  unchanged.
