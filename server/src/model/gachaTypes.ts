import type { DeckItem, Rarity } from '../../../web/src/types/card.ts';

/**
 * Backend domain models for the player-mode / gacha subsystem.
 *
 * These mirror the client catalogue types in `web/src/types/catalogue.ts`
 * (`GameMode`) and `web/src/types/card.ts` (`Rarity`, `DeckItem`) but are
 * persisted server state, so they live here alongside the other backend model
 * types in `server/src/model/types.ts`.
 *
 * See issue #81: "Define Player Profile, Collection, Pack & Deck Schemas".
 */

/**
 * The two supported game modes, kept as a strict string-literal union so
 * callers cannot invent arbitrary modes. Mirrors `web/src/types/catalogue.ts`.
 */
export type ActiveMode = 'GACHA' | 'STANDARD';

/**
 * How many free packs a player may pull per calendar day. Mirrors the
 * "up to 2/day" rule in issue #81.
 */
export const MAX_DAILY_PACKS = 2;

/**
 * A player's profile in the mode/gacha subsystem: which game mode is active,
 * whether the one-time starter bonus has already been claimed, and how many
 * free packs have been used today (capped at `MAX_DAILY_PACKS`).
 *
 * Acceptance criteria (issue #81):
 * - tracks whether the one-time starter bonus has been claimed
 * - tracks how many daily packs (out of 2) have been used today
 */
export interface PlayerProfile {
  /** Owning player id. */
  playerId: string;
  /** Active game mode for this profile. */
  activeMode: ActiveMode;
  /**
   * Whether the one-time starter bonus has been claimed. Once `true`, it stays
   * `true` forever (a one-time flag, not a daily counter).
   */
  starterBonusClaimed: boolean;
  /**
   * Number of free packs used in the current `lastPackDate` window. Capped at
   * `MAX_DAILY_PACKS` (2); callers must reject pulls beyond this.
   */
  dailyPacksUsed: number;
  /**
   * The calendar day (ISO `YYYY-MM-DD`) that the `dailyPacksUsed` counter is
   * scoped to. It resets to `0` when `lastPackDate` rolls over to a new day.
   */
  lastPackDate: string;
}

/**
 * A player's owned gacha cards: quantities of each card id in the catalogue.
 *
 * Acceptance criteria (issue #81): supports storing owned card counts per card.
 */
export interface GachaCollection {
  /** Owning player id. */
  playerId: string;
  /**
   * Map of canonical card id to owned quantity. Absent keys mean 0 owned.
   */
  ownedCards: Record<string, number>;
}

/**
 * A single line of a pack-opening output: a card id, how many copies of it
 * landed, and its rarity tier.
 */
export interface PackCardDrop {
  /** Canonical card id resolved against the catalogue. */
  cardId: string;
  /** Number of copies of this card in the pack. */
  quantity: number;
  /** Rarity tier of the dropped card. */
  rarity: Rarity;
}

/**
 * The result of opening a single pack: a 10-card output.
 *
 * Invariant: the pulls' quantities must sum to exactly 10.
 */
export interface PackResult {
  /** Unique id for this pack-open event. */
  packId: string;
  /** The cards that landed in this pack (quantities sum to 10). */
  pulls: PackCardDrop[];
  /** Total cards pulled; must equal 10 for a standard pack. */
  totalCards: number;
  /** ISO-8601 timestamp of when the pack was opened. */
  openedAt: string;
}

/**
 * Discriminated union marker so a `GachaDeck` and a `StandardDeck` can never be
 * confused at the type level. See issue #81: "distinct GachaDeck and
 * StandardDeck structures so they cannot be confused at the type level".
 */
export type DeckKind = 'GACHA' | 'STANDARD';

/**
 * A deck built from gacha-obtained cards. Distinct from `StandardDeck` via the
 * `kind` discriminator.
 */
export interface GachaDeck {
  kind: 'GACHA';
  id: string;
  name: string;
  items: DeckItem[];
  updatedAt: number;
}

/**
 * A standard (tournament) deck. Distinct from `GachaDeck` via the `kind`
 * discriminator.
 */
export interface StandardDeck {
  kind: 'STANDARD';
  id: string;
  name: string;
  items: DeckItem[];
  updatedAt: number;
}

/**
 * The union of all deck kinds, distinguished by `kind`.
 */
export type Deck = GachaDeck | StandardDeck;

/**
 * A pack-open output, including the resulting collection deltas and the
 * profile's updated daily-pack usage.
 */
export interface PackOpenOutcome {
  packId: string;
  result: PackResult;
  /** Newly added card quantities from this pack (cardId -> count). */
  gained: Record<string, number>;
  /** Daily packs used after this pull, still capped at `MAX_DAILY_PACKS`. */
  dailyPacksUsed: number;
  /** Whether the one-time starter bonus was claimed as part of this outcome. */
  starterBonusClaimed: boolean;
}

/**
 * Normalizes a `PlayerProfile` after a pack pull, resetting the daily counter
 * when the pack date rolls over to a new day.
 *
 * @param dailyPacksUsed the raw count the caller attempted to use
 * @param packDate the ISO `YYYY-MM-DD` date of the pull
 * @returns a fresh profile with `dailyPacksUsed` clamped and reset-window updated
 */
export function newProfileAfterPull(
  profile: PlayerProfile,
  dailyPacksUsed: number,
  packDate: string
): PlayerProfile {
  const clamped = Math.min(Math.max(0, Math.floor(dailyPacksUsed)), MAX_DAILY_PACKS);
  return {
    ...profile,
    dailyPacksUsed: clamped,
    lastPackDate: packDate
  };
}

/**
 * Whether a profile can take another free pack today without exceeding the
 * `MAX_DAILY_PACKS` limit.
 */
export function canPullToday(profile: PlayerProfile): boolean {
  return profile.dailyPacksUsed < MAX_DAILY_PACKS;
}

/**
 * Sums the quantities across a `PackResult`'s pulls. Used to assert the
 * "10-card pack" invariant.
 */
export function packTotal(result: PackResult): number {
  return result.pulls.reduce((sum, drop) => sum + drop.quantity, 0);
}
