# Daily Pack Allowance & Set RNG Generator — Design Doc

**Issue:** #84 "Implement Daily Pack Allowance & Set RNG Generator"
**Date:** 2026-12-18

## Intent
Give the backend a real, rarity-weighted pack generator and a clean daily-allowance
check, so Gacha players open 10-card packs from a chosen set (`DM-01`–`DM-12`) and the
2-packs-per-day limit is enforced consistently.

## Goals
- Generate a 10-card pack from a chosen set, weighted by rarity rates.
- Enforce a max of 2 free packs per calendar day, resetting on day rollover.

## Non-goals
- No HTTP endpoint (planned in a separate issue).
- No UI / starter-bonus plumbing changes (issue #83 already covers that seam).

## Anti-goals
- A generator that ignores rarity weights or produces packs that don't sum to 10 cards.
- A daily check that doesn't reset when the day rolls over.

## Constraints
- Must be pure and unit-testable (no DB/UI), matching the existing `tests/*.test.mjs` pattern.
- Reuse the existing `PackGenerator` seam in `server/src/model/gachaTypes.ts`.
- Reuse the existing `newProfileAfterPull()` / `canPullToday()` helpers for the daily logic.

## The parts
- **Rarity rates:** Common 52% / Uncommon 24% / Rare 12% / Very Rare 8% / Super Rare 4% (52:24:12:8:4).
- **Module:** `server/src/model/packGenerator.ts` — `RARITY_RATES` config + `generatePack(setId): PackResult`, resolving each pick against the catalogue in `web/src/data/all_cards.json`.
- **Daily check:** existing `canPullToday(profile)` + `newProfileAfterPull(profile, used, today)` already implement the reset+clamp semantics; issue #84 documents/enforces them via the generator flow.
- **Tests:** `tests/packGenerator.test.mjs` — distribution sums to 10, only cards from the chosen set, rarity distribution approximates the weights over many draws.

## How it gets made
- Node `node --test` (no new deps); `crypto.randomInt` for sampling.
