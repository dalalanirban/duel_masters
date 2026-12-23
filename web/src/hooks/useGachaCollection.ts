import { useCallback, useEffect, useState } from 'react';
import type { CardDefinition } from '../types/card.ts';
import type { ActiveMode, GachaCollection } from '../types/profile.ts';
import { api } from '../utils/apiClient.ts';
import { useAuth } from '../hooks/useAuth';
import { canAddCardForMode } from './useModeAwareDeckBuilder.ts';

/**
 * Loads the player's Gacha state once (active mode + owned collection) and
 * re-syncs whenever the player's active mode changes. Feeds the mode-aware
 * Gacha deck explorer: in GACHA mode card adds are gated to owned cards; in
 * STANDARD mode the full catalogue is available.
 *
 * Falls back to guest (`null`) when the state cannot be loaded.
 */
export function useGachaState(): {
  activeMode: ActiveMode | null;
  collection: GachaCollection | null;
} {
  const { user } = useAuth();
  const [activeMode, setActiveMode] = useState<ActiveMode | null>(null);
  const [collection, setCollection] = useState<GachaCollection | null>(null);

  // Re-fetch whenever the active mode changes so the Explorer's mode gate and
  // the preset/saved-deck surface update immediately after a profile mode
  // switch, without requiring a manual page reload.
  useEffect(() => {
    let cancelled = false;
    api
      .fetchGachaState()
      .then((state) => {
        if (!cancelled) {
          setActiveMode(state.profile.activeMode);
          setCollection(state.collection);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActiveMode(null);
          setCollection(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.activeMode]);

  return { activeMode, collection };
}

/**
 * Derives the Gacha-mode card-add gate from the player's active mode + owned
 * collection: gated to owned cards in GACHA mode, always-true in STANDARD mode.
 */
export function useGachaCardGate(
  activeMode: ActiveMode | null,
  collection: GachaCollection | null
): (card: CardDefinition) => boolean {
  return useCallback(
    (card: CardDefinition): boolean => {
      if (activeMode === 'GACHA' && collection) {
        return canAddCardForMode('GACHA', collection.ownedCards, card);
      }
      return true;
    },
    [activeMode, collection]
  );
}
