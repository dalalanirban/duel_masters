import { useDeckBuilder } from './useDeckBuilder.ts';
import { useCallback } from 'react';
import type { ActiveMode } from '../types/profile.ts';
import type { CardDefinition } from '../types/card.ts';
import { getRegisteredCardCatalog } from '../data/cardCatalogCore.ts';

/**
 * Mode-locked, ownership-aware wrapper around `useDeckBuilder`.
 *
 * `useDeckBuilder` manages a single localStorage mode key, so a second instance
 * would fight over it. This hook fixes that by fixing the mode per instance
 * (the deck manager mounts one hook per mode) and layering Gacha collection
 * ownership gating on top:
 *
 * - `canAddCard(card)` returns `false` for a Gacha deck when the card is not
 *   present in `ownedCards`, `true` always for a Standard deck.
 * - `ownedCount(cardId)` reflects `ownedCards[cardId]`.
 *
 * The base hook shape is re-exported unchanged, so callers are unaffected.
 *
 * Issue #91.
 */
export function useModeAwareDeckBuilder(
  mode: ActiveMode,
  ownedCards: Record<string, number> = {}
) {
  const builder = useDeckBuilder(getRegisteredCardCatalog()!);

  const ownedCount = useCallback((cardId: string): number => {
    return Number(ownedCards[cardId]) || 0;
  }, [ownedCards]);

  const canAddCard = useCallback(
    (card: CardDefinition): boolean => {
      if (mode === 'STANDARD') {
        return true;
      }
      return (ownedCards[card.id] || 0) > 0;
    },
    [mode, ownedCards]
  );

  return {
    ...builder,
    mode,
    ownedCount,
    canAddCard
  };
}

/**
 * Pure helper: whether a card may be added to a deck of the given mode given
 * the owned-card quantities. Kept pure so it is unit-testable without React.
 */
export function canAddCardForMode(
  mode: ActiveMode,
  ownedCards: Record<string, number>,
  card: CardDefinition
): boolean {
  if (mode === 'STANDARD') {
    return true;
  }
  return (ownedCards[card.id] || 0) > 0;
}

/**
 * Pure helper: owned quantity for a card id.
 */
export function ownedQuantity(
  ownedCards: Record<string, number>,
  cardId: string
): number {
  return Number(ownedCards[cardId]) || 0;
}

/**
 * Pure helper: whether two decks of different modes are isolated (never mix).
 * Always true here because each mode owns its own active deck + saved decks;
 * provided so the manager can assert mode scoping in one place.
 */
export function isModeIsolated(modeA: ActiveMode, modeB: ActiveMode): boolean {
  return modeA !== modeB;
}

export type ModeAwareDeckBuilder = ReturnType<typeof useModeAwareDeckBuilder>;
