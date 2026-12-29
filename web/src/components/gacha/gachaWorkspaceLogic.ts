import type { GachaProfile } from '../../types/profile';
import { PRESET_DECK_RECIPES } from '../../data/presetRecipes.ts';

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

const STARTER_DECK_LABELS: Record<string, string> = Object.fromEntries(
  PRESET_DECK_RECIPES.map((recipe) => [recipe.id, recipe.name])
);

/**
 * Resolves a human-readable deck name for a starter preset id, falling back
 * to a space-separated title-cased label if an id is not in PRESET_DECK_RECIPES.
 */
export function getStarterDeckLabel(deckId: string): string {
  const known = STARTER_DECK_LABELS[deckId];
  if (known) return known;
  return deckId
    .replace(/^preset-/, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * True when the one-time starter prompt should be shown: only before the
 * starter bonus has been claimed.
 */
export function isStarterPromptVisible(profile: GachaProfile): boolean {
  return !profile.starterBonusClaimed;
}

/**
 * Packs remaining today: `MAX_DAILY_PACKS - usedToday`.
 *
 * `usedToday` is scoped to the `lastPackDate` window: when the persisted date
 * is empty (never opened) or stale (a previous day), the counter is treated as
 * a fresh `0`, so the daily window resets on a new calendar day. Negative
 * values are clamped to 0 (server rejects >2/day).
 *
 * @param profile the player's profile (carries `dailyPacksUsed` + `lastPackDate`)
 * @param today the ISO `YYYY-MM-DD` calendar day the cap is scoped to (defaults to the real today)
 */
export function computeRemainingDailyPacks(
  profile: GachaProfile,
  today: string = ''
): number {
  const usedToday =
    profile.lastPackDate && profile.lastPackDate === today ? profile.dailyPacksUsed : 0;
  return Math.max(0, MAX_DAILY_PACKS - usedToday);
}

/**
 * True when the daily pack opener must be disabled: no packs left today.
 *
 * Mirrors the same day-rollover reset as `computeRemainingDailyPacks`, so the
 * opener re-enables automatically once `lastPackDate` is a previous day.
 *
 * @param profile the player's profile (carries `dailyPacksUsed` + `lastPackDate`)
 * @param today the ISO `YYYY-MM-DD` calendar day the cap is scoped to (defaults to the real today)
 */
export function isPackOpenDisabled(profile: GachaProfile, today: string = ''): boolean {
  return computeRemainingDailyPacks(profile, today) <= 0;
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
