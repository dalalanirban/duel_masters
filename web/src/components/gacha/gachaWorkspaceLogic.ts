import type { GachaProfile } from '../../types/profile';

/**
 * Pure decision helpers for GachaWorkspace. Kept side-effect free and
 * framework-agnostic so they can be unit-tested with `node --test`.
 *
 * Issue #90.
 */

/** Server cap on daily pack opens; mirror gachaTypes MAX_DAILY_PACKS. */
export const MAX_DAILY_PACKS = 2;

/** Packs granted by the one-time starter `PACKS` bonus. */
export const STARTER_PACK_COUNT = 10;

/**
 * Preset deck ids offered as the `DECK` starter choice. Kept in the logic
 * module (pure TS, no JSX) so the UI and tests read the same source of truth.
 */
export const STARTER_DECK_IDS = [
  'preset-shobu-beatdown',
  'preset-kokujo-control',
  'preset-hakuoh-stall',
  'preset-hydrooze-control',
  'preset-soul-phoenix-ramp'
];

/**
 * True when the one-time starter prompt should be shown: only before the
 * starter bonus has been claimed.
 */
export function isStarterPromptVisible(profile: GachaProfile): boolean {
  return !profile.starterBonusClaimed;
}

/**
 * Packs remaining today: `MAX_DAILY_PACKS - profile.dailyPacksUsed`.
 * Negative values are clamped to 0 (server rejects >2/day).
 */
export function computeRemainingDailyPacks(profile: GachaProfile): number {
  return Math.max(0, MAX_DAILY_PACKS - profile.dailyPacksUsed);
}

/**
 * True when the daily pack opener must be disabled: no packs left today.
 */
export function isPackOpenDisabled(profile: GachaProfile): boolean {
  return computeRemainingDailyPacks(profile) <= 0;
}

/**
 * Map a pack-open result to per-card owned quantities, preserving the pull
 * order. Returns an array of `{ cardId, quantity }` for the pull grid.
 */
export function computePullCounts(result: {
  pulls: { cardId: string; quantity: number }[];
}): { cardId: string; quantity: number }[] {
  return (result.pulls ?? []).map((p) => ({
    cardId: p.cardId,
    quantity: p.quantity
  }));
}
