import { randomInt } from 'node:crypto';
import type { SetId } from '../../../web/src/types/catalogue.ts';
import type { CardDefinition, Rarity } from '../../../web/src/types/card.ts';
import allCardsData from '../../../web/src/data/all_cards.json' with { type: 'json' };
import {
  type PackResult,
  type PackCardDrop
} from './gachaTypes.ts';

/**
 * Backend pack generator for issue #84: "Implement Daily Pack Allowance & Set
 * RNG Generator".
 *
 * This module provides the concrete rarity-weighted `PackGenerator` that the
 * injected seam in `server/src/model/gachaTypes.ts` (issue #83) delegates to.
 * It is pure and unit-testable: no database or UI calls.
 */

/**
 * How many cards a standard pack yields. Mirrors the "10-card pack" invariant
 * used throughout the gacha subsystem.
 */
export const PACK_CARD_COUNT = 10;

/**
 * The twelve physical sets a pack may be drawn from. Mirrors `web/src/types/catalogue.ts`.
 */
export const SET_IDS: readonly SetId[] = [
  'DM-01', 'DM-02', 'DM-03', 'DM-04', 'DM-05', 'DM-06',
  'DM-07', 'DM-08', 'DM-09', 'DM-10', 'DM-11', 'DM-12'
];

/**
 * Rarity tier weights for a single pack pull, expressed as the ratio of each
 * rarity to the full distribution. Values must sum to 100 (percent).
 *
 * Distribution (issue #84, confirmed 2026-12-18):
 * Common 52 / Uncommon 24 / Rare 12 / Very Rare 8 / Super Rare 4.
 */
export const RARITY_RATES: Readonly<Record<Rarity, number>> = {
  Common: 52,
  Uncommon: 24,
  Rare: 12,
  'Very Rare': 8,
  'Super Rare': 4
};

/**
 * Total of the `RARITY_RATES` values. Used as the sampling range for
 * `randomInt`; kept in sync with the distribution above.
 */
const RARITY_WEIGHT_TOTAL = Object.values(RARITY_RATES).reduce(
  (sum, weight) => sum + weight,
  0
);

/**
 * A single card's rarity weight, used for weighted sampling.
 */
interface RarityBucket {
  rarity: Rarity;
  /** Inclusive lower bound (0-based) within the `RARITY_WEIGHT_TOTAL` range. */
  from: number;
  /** Exclusive upper bound within the `RARITY_WEIGHT_TOTAL` range. */
  to: number;
}

const RARITY_BUCKETS: ReadonlyArray<RarityBucket> = (
  Object.keys(RARITY_RATES) as Rarity[]
).reduce<Array<RarityBucket>>(
  (acc, rarity) => {
    const from = acc.length ? acc[acc.length - 1].to : 0;
    const to = from + RARITY_RATES[rarity];
    acc.push({ rarity, from, to });
    return acc;
  },
  []
);

/**
 * Samples a single card from a chosen set, weighted by `RARITY_RATES`.
 *
 * Falls back to the full set pool if a chosen rarity has no cards, so a roll on
 * an empty rarity never throws.
 *
 * @param setId the set to draw from
 * @param pick a deterministic RNG (defaults to `crypto.randomInt`)
 */
function sampleCardFromSet(
  setId: SetId,
  pick: (min: number, max: number) => number
): CardDefinition {
  const candidates = allCardsData.filter(
    (c) => c.set === setId
  ) as CardDefinition[];

  if (candidates.length === 0) {
    throw new Error(`No cards found for set ${setId}`);
  }

  // Weighted pick: choose a rarity bucket by its cumulative weight, then a
  // random card of that rarity within the set. Rolls span [0, weightTotal-1]
  // (inclusive) to match the exclusive `to` bounds on each bucket.
  const roll = pick(0, RARITY_WEIGHT_TOTAL - 1);
  const bucket = RARITY_BUCKETS.find((b) => roll >= b.from && roll < b.to);
  if (!bucket) {
    throw new Error(`Rarity roll ${roll} fell outside the configured distribution`);
  }

  const cardsOfRarity = candidates.filter((c) => c.rarity === bucket.rarity);
  const pool = cardsOfRarity.length > 0 ? cardsOfRarity : candidates;
  const chosen = pool[pick(0, Math.max(0, pool.length - 1))];
  if (!chosen) {
    throw new Error(`Could not resolve a card for set ${setId}, rarity ${bucket.rarity}`);
  }
  return chosen;
}

/**
 * Generates a single 10-card pack from the chosen set, weighted by
 * `RARITY_RATES`. Each pull is independent and may repeat.
 *
 * Acceptance criteria (issue #84):
 * - The pack contains exactly 10 cards from the selected set.
 * - The pulls follow the configured rarity distribution.
 *
 * @param setId the set to draw from (`DM-01`–`DM-12`)
 * @param now a timestamp source (defaults to `Date`)
 * @param pick a deterministic RNG for reproducibility (defaults to `crypto.randomInt`)
 */
export function generatePack(
  setId: SetId,
  options: {
    now?: () => string;
    pick?: (min: number, max: number) => number;
  } = {}
): PackResult {
  const { now = () => new Date().toISOString(), pick = (min, max) => randomInt(min, max + 1) } =
    options;

  const pulls: PackCardDrop[] = [];
  for (let i = 0; i < PACK_CARD_COUNT; i += 1) {
    const card = sampleCardFromSet(setId, pick);
    const existing = pulls.find((p) => p.cardId === card.id);
    if (existing) {
      existing.quantity += 1;
    } else {
      pulls.push({ cardId: card.id, quantity: 1, rarity: card.rarity });
    }
  }

  const totalCards = pulls.reduce((sum, drop) => sum + drop.quantity, 0);
  return {
    packId: crypto.randomUUID(),
    pulls,
    totalCards,
    openedAt: now()
  };
}

/**
 * Whether a player may open another free pack on the given calendar day.
 *
 * Mirrors the existing `canPullToday` semantics in `gachaTypes.ts`: a profile
 * may open up to `MAX_DAILY_PACKS` packs per `lastPackDate` window.
 *
 * @param profile the player's profile
 * @param today the ISO `YYYY-MM-DD` calendar day
 */
export function canOpenPackToday(profile: { dailyPacksUsed: number; lastPackDate: string }, today: string): boolean {
  const dailyPacksUsed = profile.lastPackDate === today ? profile.dailyPacksUsed : 0;
  return dailyPacksUsed < 2;
}
