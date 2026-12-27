import type { DeckItem, Rarity, CardDefinition } from '../../../web/src/types/card.ts';
import type { SetId } from '../../../web/src/types/catalogue.ts';
import { buildCardMap } from '../../../web/src/data/cardCatalogCore.ts';
import { PRESET_DECK_RECIPES } from '../../../web/src/data/presetRecipes.ts';
import { getCanonicalCardName, LEGAL_DECK_SIZE, MAX_COPIES_PER_CANONICAL_NAME } from '../../../web/src/utils/deckStorage.ts';
import { generatePack } from './packGenerator.ts';
import allCardsData from '../../../web/src/data/all_cards.json' with { type: 'json' };

/**
 * Authoritative catalogue keyed by canonical card id, used by `validateStandardDeck`
 * to reject tampered or unknown cards. Built once at module load (mirrors the
 * server catalog in `server/src/pvp/deckValidator.ts`).
 */
const SERVER_CARD_MAP = buildCardMap(allCardsData as unknown as CardDefinition[]);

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
 * How many starter packs a new Gacha player receives when claiming the
 * one-time starter bonus via the `PACKS` choice. Each pack yields 10 cards
 * from a chosen set (see issue #83). Mirrors the "10 starter packs" option.
 */
export const STARTER_PACK_COUNT = 10;

/**
 * A pack generator for a chosen set, producing a single 10-card `PackResult`.
 *
 * Decoupled from issue #84's concrete rarity-weighted generator so the
 * starter-bonus logic in this module stays pure and unit-testable: callers
 * (and tests) inject any generator matching this signature.
 */
export type PackGenerator = (setId: SetId) => PackResult;

/**
 * The two mutually exclusive one-time starter-bonus choices a new Gacha player
 * may claim (see issue #83). Exactly one variant is active per call.
 */
export type StarterBonusChoice =
  | { kind: 'PACKS'; setId: SetId }
  | { kind: 'DECK'; deckId: string };

/**
 * The result of claiming the one-time starter bonus: the updated profile and
 * collection, plus, depending on the chosen branch, the opened `packResults`
 * (PACKS) or the granted `deck` (DECK).
 */
export interface StarterBonusOutcome {
  /** Updated profile with `starterBonusClaimed` set to `true`. */
  profile: PlayerProfile;
  /** Updated collection with the granted cards added to `ownedCards`. */
  collection: GachaCollection;
  /** The pre-constructed starter deck, present only for the `DECK` choice. */
  deck?: GachaDeck;
  /** The opened starter packs, present only for the `PACKS` choice. */
  packResults?: PackResult[];
}

/**
 * A player's multi-set starter-pack selection: which sets to draw starter
 * packs from and how many of each. Kept as a plain `setId -> count` map so the
 * client can let a player split the 10 starter packs across sets.
 */
export interface MultiSetPackSelection {
  [setId: string]: number;
}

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
  /** Updated collection with the pulled cards added to `ownedCards`. */
  collection: GachaCollection;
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

/**
 * Builds a `GachaDeck` from a preset recipe's `cardCounts` (cardId -> quantity)
 * by resolving each card id against the authoritative catalogue. Cards that
 * resolve to nothing are skipped, so a recipe with a missing id degrades
 * gracefully rather than throwing.
 *
 * @param cardCounts map of canonical card id to owned quantity
 * @param cardMap authoritative catalogue keyed by card id
 * @param id deck id (e.g. the preset recipe id)
 * @param name deck name
 */
export function buildDeckFromCardCounts(
  cardCounts: Record<string, number>,
  cardMap: Map<string, CardDefinition>,
  id: string,
  name: string
): GachaDeck {
  const items: DeckItem[] = [];
  for (const [cardId, count] of Object.entries(cardCounts)) {
    const card = cardMap.get(cardId);
    if (card && Number.isInteger(count) && count > 0) {
      items.push({ card, count });
    }
  }
  return { kind: 'GACHA', id, name, items, updatedAt: Date.now() };
}

/**
 * Resolves the preset recipes referenced by the starter-bonus DECK choice into
 * a lookup keyed by recipe id, so callers can fetch a starter deck by id.
 */
export function buildPresetDeckMap(): Map<string, GachaDeck> {
  const cardMap = buildCardMap(allCardsData as unknown as CardDefinition[]);
  const map = new Map<string, GachaDeck>();
  for (const recipe of PRESET_DECK_RECIPES) {
    map.set(recipe.id, buildDeckFromCardCounts(recipe.cardCounts, cardMap, recipe.id, recipe.name));
  }
  return map;
}

/**
 * Adds a set of newly-gained card quantities into a collection, returning a
 * fresh `GachaCollection` with `ownedCards` mutated in place.
 */
function addGainedCards(collection: GachaCollection, gained: Record<string, number>): GachaCollection {
  const ownedCards = { ...collection.ownedCards };
  for (const [cardId, count] of Object.entries(gained)) {
    if (count > 0) {
      ownedCards[cardId] = (ownedCards[cardId] ?? 0) + count;
    }
  }
  return { ...collection, ownedCards };
}

/**
 * Claims the one-time Gacha starter bonus for a player, satisfying issue #83.
 *
 * The function is pure and unit-testable: it performs no UI or database calls
 * and delegates pack generation to an injected `PackGenerator` (issue #84's
 * concrete rarity-weighted generator lives behind this seam).
 *
 * Acceptance criteria:
 * - First-time Gacha claim supports choosing either 10 starter packs or 1
 *   pre-constructed starter deck (`choice.kind` selects the branch).
 * - Claiming marks `starterBonusClaimed` `true` and blocks subsequent starter
 *   claims (a caller must reject a second claim when the flag is already set).
 * - Neither choice alters or consumes the player's 2-packs-per-day allowance:
 *   `dailyPacksUsed` and `lastPackDate` are left untouched.
 * - The granted cards are added to the player's `GachaCollection`.
 *
 * @param profile the player's profile (must have `starterBonusClaimed === false`)
 * @param collection the player's collection (starts at 0 for a new Gacha player)
 * @param choice the one-time choice: `PACKS` (a chosen set) or `DECK` (a preset id)
 * @param packGenerator injects pack generation; required for the `PACKS` branch
 * @throws if the starter bonus was already claimed
 */
export function claimStarterBonus(
  profile: PlayerProfile,
  collection: GachaCollection,
  choice: StarterBonusChoice,
  packGenerator: PackGenerator
): StarterBonusOutcome {
  if (profile.starterBonusClaimed) {
    throw new Error('Starter bonus has already been claimed.');
  }

  const granted: Record<string, number> = {};

  if (choice.kind === 'PACKS') {
    const packResults: PackResult[] = [];
    for (let i = 0; i < STARTER_PACK_COUNT; i += 1) {
      const result = packGenerator(choice.setId);
      packResults.push(result);
      for (const drop of result.pulls) {
        granted[drop.cardId] = (granted[drop.cardId] ?? 0) + drop.quantity;
      }
    }
    return {
      profile: { ...profile, starterBonusClaimed: true },
      collection: addGainedCards(collection, granted),
      packResults
    };
  }

  const presetMap = buildPresetDeckMap();
  const deck = presetMap.get(choice.deckId);
  if (!deck) {
    throw new Error(`Unknown starter deck id: ${choice.deckId}`);
  }
  for (const item of deck.items) {
    granted[item.card.id] = (granted[item.card.id] ?? 0) + item.count;
  }
  return {
    profile: { ...profile, starterBonusClaimed: true },
    collection: addGainedCards(collection, granted),
    deck
  };
}

/**
 * Claims the one-time Gacha starter bonus as **multi-set** starter packs,
 * letting a player split the `STARTER_PACK_COUNT` (10) packs across any
 * combination of sets (`setId -> count`).
 *
 * The function is pure and unit-testable: it delegates pack generation to an
 * injected `PackGenerator` (issue #84's concrete generator lives behind this
 * seam), mirroring `claimStarterBonus`.
 *
 * Acceptance criteria:
 * - The sum of all per-set counts must equal `STARTER_PACK_COUNT` (10); a
 *   mismatch throws so the client cannot grant an arbitrary number of packs.
 * - Claiming marks `starterBonusClaimed` `true` and blocks subsequent starter
 *   claims (a caller must reject a second claim when the flag is already set).
 * - The granted cards are added to the player's `GachaCollection`.
 * - Neither choice alters or consumes the player's 2-packs-per-day allowance:
 *   `dailyPacksUsed` and `lastPackDate` are left untouched.
 *
 * @param profile the player's profile (must have `starterBonusClaimed === false`)
 * @param collection the player's collection (starts at 0 for a new Gacha player)
 * @param selection the multi-set selection: `setId -> count` (sums to 10)
 * @param packGenerator injects pack generation; required for the `PACKS` branch
 * @throws if the starter bonus was already claimed or counts do not sum to 10
 */
export function claimStarterMultiSetPacks(
  profile: PlayerProfile,
  collection: GachaCollection,
  selection: MultiSetPackSelection,
  packGenerator: PackGenerator
): StarterBonusOutcome {
  if (profile.starterBonusClaimed) {
    throw new Error('Starter bonus has already been claimed.');
  }

  const total = Object.values(selection).reduce((sum, count) => sum + (Number.isInteger(count) ? count : 0), 0);
  if (total !== STARTER_PACK_COUNT) {
    throw new Error(`Multi-set starter packs must total ${STARTER_PACK_COUNT}; received ${total}.`);
  }

  const granted: Record<string, number> = {};
  const packResults: PackResult[] = [];
  for (const [setId, count] of Object.entries(selection)) {
    for (let i = 0; i < count; i += 1) {
      const result = packGenerator(setId as SetId);
      packResults.push(result);
      for (const drop of result.pulls) {
        granted[drop.cardId] = (granted[drop.cardId] ?? 0) + drop.quantity;
      }
    }
  }
  return {
    profile: { ...profile, starterBonusClaimed: true },
    collection: addGainedCards(collection, granted),
    packResults
  };
}

/**
 * A single validation failure against a `GachaCollection`.
 */
export interface GachaDeckViolation {
  /** Canonical card id that violated the rule. */
  cardId: string;
  /** Human-readable reason. */
  reason: string;
}

/**
 * Result of validating a deck against a collection or catalogue.
 */
export interface DeckValidationResult {
  /** `true` only when there are no violations. */
  isValid: boolean;
  /** All violations found, empty when the deck is valid. */
  violations: GachaDeckViolation[];
}

/**
 * Opens a single free daily pack for a player, satisfying issue #85's
 * "pulled cards update `GachaCollection` accurately" criterion.
 *
 * Enforces the 2-free-packs-per-day cap (`canOpenPackToday` semantics), then
 * opens the pack via the injected `PackGenerator` seam (issue #84's concrete
 * generator lives behind this seam) and permanently adds the pulled cards to
 * the player's `GachaCollection`. The function is pure and unit-testable.
 *
 * @param profile the player's profile (must have room under the daily cap)
 * @param collection the player's collection (accumulates the pulled cards)
 * @param setId the set to draw from (`DM-01`–`DM-12`)
 * @param today the ISO `YYYY-MM-DD` calendar day the daily cap is scoped to
 * @param packGenerator injects pack generation; defaults to the real generator
 * @throws if the daily pack cap has already been used today
 */
export function openDailyPack(
  profile: PlayerProfile,
  collection: GachaCollection,
  setId: SetId,
  today: string,
  packGenerator: PackGenerator = generatePack
): PackOpenOutcome {
  const usedToday = profile.lastPackDate === today ? profile.dailyPacksUsed : 0;
  if (usedToday >= MAX_DAILY_PACKS) {
    throw new Error('Daily pack allowance (2/day) has been used.');
  }

  const result = packGenerator(setId);
  const gained: Record<string, number> = {};
  for (const drop of result.pulls) {
    gained[drop.cardId] = (gained[drop.cardId] ?? 0) + drop.quantity;
  }
  const dailyPacksUsed = usedToday + 1;
  return {
    packId: result.packId,
    result,
    gained,
    dailyPacksUsed,
    starterBonusClaimed: profile.starterBonusClaimed,
    collection: addGainedCards(collection, gained)
  };
}

/**
 * Validates a `GachaDeck` against a player's `GachaCollection`.
 *
 * Acceptance criteria (issue #85): a `GachaDeck` is invalid if it includes any
 * card the player does not own, or any card whose count exceeds the owned
 * quantity. Both are hard failures.
 *
 * @param deck the deck to validate
 * @param collection the player's owned collection
 */
export function validateGachaDeck(deck: GachaDeck, collection: GachaCollection): DeckValidationResult {
  const violations: GachaDeckViolation[] = [];
  const owned = collection.ownedCards;

  for (const item of deck.items) {
    const cardId = item.card.id;
    const ownedQty = owned[cardId] ?? 0;
    if (ownedQty === 0) {
      violations.push({ cardId, reason: `Card ${cardId} is not owned.` });
      continue;
    }
    if (item.count > ownedQty) {
      violations.push({
        cardId,
        reason: `Deck has ${item.count} copies of ${cardId}, but only ${ownedQty} are owned.`
      });
    }
  }

  return { isValid: violations.length === 0, violations };
}

/**
 * Validates a `StandardDeck` against the authoritative catalogue.
 *
 * Acceptance criteria (issue #85): a `StandardDeck` accepts any valid card from
 * the full catalogue. Each submitted card must exist in the catalogue, the
 * aggregated per-card-name copy counts must stay within the 4-copy limit, and
 * the deck must total exactly `LEGAL_DECK_SIZE` (40) cards.
 *
 * @param deck the deck to validate
 */
export function validateStandardDeck(deck: StandardDeck): DeckValidationResult {
  const violations: GachaDeckViolation[] = [];

  // Rehydrate each item against the authoritative catalogue so tampered card
  // definitions and unknown ids are rejected, mirroring the server deck
  // validator. Aggregate counts by canonical card name for the 4-copy rule.
  const byCanonical = new Map<string, { name: string; count: number }>();
  let totalCards = 0;

  for (const item of deck.items || []) {
    const cardId = item.card?.id;
    if (!cardId || typeof cardId !== 'string') {
      violations.push({ cardId: '(deck)', reason: 'Each deck item must specify a cardId.' });
      continue;
    }
    const authoritative = SERVER_CARD_MAP.get(cardId);
    if (!authoritative) {
      violations.push({ cardId, reason: `Unknown cardId: ${cardId}.` });
      continue;
    }
    if (!Number.isInteger(item.count) || item.count <= 0) {
      violations.push({ cardId, reason: `Invalid copy count for ${cardId}: ${item.count}.` });
      continue;
    }

    const canonicalName = getCanonicalCardName(authoritative.name);
    const existing = byCanonical.get(canonicalName);
    if (existing) {
      existing.count += item.count;
    } else {
      byCanonical.set(canonicalName, { name: authoritative.name.trim(), count: item.count });
    }
    totalCards += item.count;
  }

  for (const [canonicalName, entry] of byCanonical.entries()) {
    if (entry.count > MAX_COPIES_PER_CANONICAL_NAME) {
      violations.push({
        cardId: canonicalName,
        reason: `Deck exceeds ${MAX_COPIES_PER_CANONICAL_NAME}-copy limit for "${entry.name}" (${entry.count}/${MAX_COPIES_PER_CANONICAL_NAME}).`
      });
    }
  }

  if (totalCards !== LEGAL_DECK_SIZE) {
    violations.push({
      cardId: '(deck)',
      reason: `Standard deck must contain exactly ${LEGAL_DECK_SIZE} cards (received ${totalCards}).`
    });
  }

  return { isValid: violations.length === 0, violations };
}
