import type { Deck } from '../types/card';
import type { ActiveMode } from '../types/profile';

export const SAVED_DECKS_STORAGE_KEY = 'dm_saved_decks_v1';
export const ACTIVE_DECK_STORAGE_KEY = 'dm_active_deck_v1';
export const MODE_STORAGE_KEY = 'dm_active_mode_v1';
export const CLAIMED_STARTER_DECK_STORAGE_KEY = 'dm_claimed_starter_deck_v1';
export const LEGAL_DECK_SIZE = 40;
export const MAX_COPIES_PER_CANONICAL_NAME = 4;

/**
 * Mode-scoped localStorage key for the active deck. GACHA reuses the legacy
 * key name for backward compatibility; STANDARD gets a distinct key so the two
 * modes never share or overwrite storage.
 */
export function getActiveDeckStorageKey(mode: ActiveMode): string {
  return mode === 'STANDARD' ? 'dm_active_deck_standard_v1' : ACTIVE_DECK_STORAGE_KEY;
}

/**
 * Mode-scoped localStorage key for saved decks. GACHA reuses the legacy key
 * name for backward compatibility; STANDARD gets a distinct key.
 */
export function getSavedDecksStorageKey(mode: ActiveMode): string {
  return mode === 'STANDARD' ? 'dm_saved_decks_standard_v1' : SAVED_DECKS_STORAGE_KEY;
}

/**
 * Validates a mode string, falling back to GACHA for anything unexpected.
 * Used to normalize legacy / partial payloads loaded from storage.
 */
export function normalizeMode(value: unknown): ActiveMode {
  return value === 'STANDARD' ? 'STANDARD' : 'GACHA';
}

/**
 * Toggles an active mode between GACHA and STANDARD. Used by the Profile
 * mode-switcher UI; the display flips to the new mode regardless of input.
 */
export function switchMode(current: ActiveMode): ActiveMode {
  return current === 'STANDARD' ? 'GACHA' : 'STANDARD';
}

export interface DeckCopyViolation {
  name: string;
  canonicalName: string;
  count: number;
  limit: 4;
}

export interface DeckLegalityResult {
  isLegal: boolean;
  totalCards: number;
  overLimitCards: DeckCopyViolation[];
}

export function getCanonicalCardName(name: string): string {
  return (name || '').trim().toLowerCase();
}

export function validateDeckLegality(
  deck: Pick<Deck, 'items'>,
  options: { requiredTotalCards?: number | null } = {}
): DeckLegalityResult {
  const requiredTotal =
    options.requiredTotalCards === undefined ? LEGAL_DECK_SIZE : options.requiredTotalCards;

  const byCanonical = new Map<string, { name: string; count: number }>();
  let totalCards = 0;

  for (const item of deck.items || []) {
    if (!item || !item.card || typeof item.count !== 'number' || item.count <= 0) {
      continue;
    }
    totalCards += item.count;
    const canonicalName = getCanonicalCardName(item.card.name);
    const existing = byCanonical.get(canonicalName);
    if (existing) {
      existing.count += item.count;
    } else {
      byCanonical.set(canonicalName, { name: item.card.name.trim(), count: item.count });
    }
  }

  const overLimitCards: DeckCopyViolation[] = [];
  for (const [canonicalName, entry] of byCanonical.entries()) {
    if (entry.count > MAX_COPIES_PER_CANONICAL_NAME) {
      overLimitCards.push({
        name: entry.name,
        canonicalName,
        count: entry.count,
        limit: 4
      });
    }
  }

  const sizeValid =
    requiredTotal === null
      ? true
      : typeof options.requiredTotalCards === 'number'
      ? totalCards === options.requiredTotalCards
      : totalCards >= LEGAL_DECK_SIZE;
  return {
    isLegal: sizeValid && overLimitCards.length === 0,
    totalCards,
    overLimitCards
  };
}

/**
 * Checks whether a deck can be saved cleanly (drafts of any card count are allowed,
 * provided no canonical card name exceeds the 4-copy limit across set printings).
 */
export function canSaveDeck(deck: Pick<Deck, 'items'>): boolean {
  return validateDeckLegality(deck, { requiredTotalCards: null }).overLimitCards.length === 0;
}

function generateDeckId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `deck-${crypto.randomUUID()}`;
  }
  return `deck-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Checks whether a deck meets the official English TCG tournament legality size (40 or more cards).
 */
export function isDeckLegal(totalCards: number): boolean {
  return totalCards >= LEGAL_DECK_SIZE;
}

/**
 * Creates a new blank deck with 0 items, a unique ID, a mode, and current timestamp.
 */
export function createEmptyDeck(name: string = 'Untitled Deck', mode: ActiveMode = 'GACHA'): Deck {
  const trimmedName = name.trim();
  return {
    id: generateDeckId(),
    name: trimmedName.length > 0 ? trimmedName : 'Untitled Deck',
    items: [],
    mode,
    updatedAt: Date.now()
  };
}

/**
 * Safely loads user saved decks from localStorage for a specific mode.
 * Returns empty array if localStorage is unavailable or if stored data is corrupted.
 */
export function loadSavedDecks(mode: ActiveMode = 'GACHA'): Deck[] {
  if (typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(getSavedDecksStorageKey(mode));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch (err) {
    console.error('Failed to load saved decks from localStorage', err);
    return [];
  }
}

/**
 * Pure helper to update or insert a deck into the list of saved decks.
 * If the deck already exists (by ID), it updates that entry.
 * If it does not exist (or has a preset ID), it adds a new entry with a custom ID.
 */
export function saveDeckToList(
  currentDeck: Deck,
  newName: string,
  existingDecks: Deck[]
): { updatedDeck: Deck; savedDecks: Deck[] } {
  const trimmedName = newName.trim() || currentDeck.name.trim() || 'Untitled Deck';
  const existingIndex = existingDecks.findIndex(d => d.id === currentDeck.id);

  if (existingIndex >= 0) {
    const updatedDeck: Deck = {
      ...currentDeck,
      name: trimmedName,
      updatedAt: Date.now()
    };
    const savedDecks = [...existingDecks];
    savedDecks[existingIndex] = updatedDeck;
    return { updatedDeck, savedDecks };
  }

  // If the deck is new or was derived from a preset deck, ensure it has a unique custom ID
  const targetId = currentDeck.id && !currentDeck.id.startsWith('preset-')
    ? currentDeck.id
    : generateDeckId();

  const updatedDeck: Deck = {
    ...currentDeck,
    id: targetId,
    name: trimmedName,
    updatedAt: Date.now()
  };

  return {
    updatedDeck,
    savedDecks: [...existingDecks, updatedDeck]
  };
}

/**
 * Pure helper to remove a deck by its ID from a list of saved decks.
 */
export function deleteDeckFromList(deckId: string, existingDecks: Deck[]): Deck[] {
  return existingDecks.filter(deck => deck.id !== deckId);
}

/**
 * Persists a claimed one-time starter deck so the Gacha deck explorer can
 * surface it in a separate "Claimed Starter Deck" section. Mode-scoped to the
 * GACHA key so it never mixes with saved decks or STANDARD state.
 */
export function persistClaimedStarterDeck(deck: Deck): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CLAIMED_STARTER_DECK_STORAGE_KEY, JSON.stringify(deck));
  } catch (err) {
    console.error('Failed to persist claimed starter deck', err);
  }
}

/**
 * Loads the claimed one-time starter deck, or `null` when none was claimed.
 */
export function loadClaimedStarterDeck(): Deck | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CLAIMED_STARTER_DECK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Deck;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch (err) {
    console.error('Failed to load claimed starter deck', err);
    return null;
  }
}
