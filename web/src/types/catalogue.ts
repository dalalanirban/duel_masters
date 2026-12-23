import type { Rarity } from './card';

/**
 * Core domain types for the card catalogue: which game modes exist, which
 * physical sets are in play, and the minimal contract every card satisfies.
 *
 * Deliberately zero runtime / business-logic dependencies: this module only
 * exports type declarations, so it is safe to import from both the web app and
 * the Node backend.
 */

/**
 * The two supported game modes. Kept as a strict string-literal union so
 * callers cannot invent arbitrary modes.
 */
export type GameMode = 'GACHA' | 'STANDARD';

/**
 * The twelve physical sets currently in the catalogue. The `DM-NN` codes must
 * stay in lock-step with `web/src/data/sets.json`.
 */
export type SetId =
  | 'DM-01'
  | 'DM-02'
  | 'DM-03'
  | 'DM-04'
  | 'DM-05'
  | 'DM-06'
  | 'DM-07'
  | 'DM-08'
  | 'DM-09'
  | 'DM-10'
  | 'DM-11'
  | 'DM-12';

/**
 * Minimal base contract shared by every card: a stable id, the set it belongs
 * to, and its rarity tier. Broader, game-specific card schemas (stats,
 * abilities, etc.) extend this interface.
 */
export interface Card {
  /** Stable unique card id. */
  id: string;
  /** Set this card belongs to; a member of `SetId`. */
  setId: SetId | 'SYNTH';
  /** Rarity tier of the card. */
  rarity: Rarity;
}
