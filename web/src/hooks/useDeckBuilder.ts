import { useState, useEffect, useCallback, useMemo } from 'react';
import type { CardDefinition, Deck, DeckItem } from '@duel-masters/types/card';
import { getRegisteredCardCatalog, type CardCatalog } from '@duel-masters/data/cardCatalogCore';
import {
  loadSavedDecks,
  saveDeckToList,
  deleteDeckFromList,
  createEmptyDeck,
  canSaveDeck,
  validateDeckLegality,
  getCanonicalCardName,
  LEGAL_DECK_SIZE,
  MAX_COPIES_PER_CANONICAL_NAME,
  SAVED_DECKS_STORAGE_KEY,
  ACTIVE_DECK_STORAGE_KEY,
  type DeckLegalityResult
} from '@duel-masters/deckStorage';
import { saveDeckToServer, discardDeckFromServer } from '../utils/deckSync';
import { api } from '../utils/apiClient';

/**
 * Rehydrates a deck object loaded from JSON / localStorage, ensuring that all
 * card definitions are authoritative instances from the card map without silently
 * deleting cards when an older deck exceeds the cross-set 4-copy limit.
 */
export function hydrateDeck(
  raw: any,
  cardMap: Map<string, CardDefinition> | undefined = getRegisteredCardCatalog()?.cardMap,
  fallbackId: string = 'custom-deck-1',
  fallbackName: string = 'Custom Deck'
): Deck {
  if (!raw || typeof raw !== 'object') {
    return createEmptyDeck(fallbackName);
  }

  const hydratedItems: DeckItem[] = [];
  if (Array.isArray(raw.items) && cardMap) {
    for (const it of raw.items) {
      if (!it) continue;
      const cardId = it.card?.id || it.cardId;
      if (!cardId || typeof cardId !== 'string') continue;
      const card = cardMap.get(cardId);
      if (card && typeof it.count === 'number' && it.count > 0) {
        hydratedItems.push({ card, count: Math.floor(it.count) });
      }
    }
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId,
    name: typeof raw.name === 'string' && raw.name ? raw.name : fallbackName,
    items: hydratedItems,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  };
}

export function useDeckBuilder(catalog: CardCatalog) {
  const { cardMap, presetDecks } = catalog;

  const [activeDeck, setActiveDeck] = useState<Deck>(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(ACTIVE_DECK_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          return hydrateDeck(parsed, cardMap);
        }
      }
    } catch (e) {
      console.error('Failed to load active deck from localStorage', e);
    }
    // Default to Shobu's Beatdown starter
    return presetDecks[0];
  });

  const [savedDecks, setSavedDecks] = useState<Deck[]>(() => {
    try {
      const loaded = loadSavedDecks();
      return loaded.map(d => hydrateDeck(d, cardMap));
    } catch (e) {
      console.error('Failed to load saved decks', e);
      return [];
    }
  });

  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

  // Seed saved decks from the server (authoritative) on first mount. Custom
  // decks are profile-scoped on the backend, so this replaces the stale
  // localStorage list with the profile's real deck set. Presets are merged in
  // locally. Any server read failure falls back to the localStorage list.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const shared = await api.fetchSharedDecks();
        if (cancelled) return;
        const serverDecks = (shared.decks ?? [])
          .map((d: { id: string; name: string; data: string }) =>
            hydrateDeck(JSON.parse(d.data ?? '{}'), cardMap, d.id, d.name)
          )
          .filter(Boolean) as Deck[];

        // Server-saved decks are authoritative for "My Saved Decks". Presets are
        // a separate local catalog and are NOT folded into savedDecks, so the
        // same five starter decks are not shown in both the Saved Decks and
        // Starter Presets sections.
        setSavedDecks(serverDecks);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(SAVED_DECKS_STORAGE_KEY, JSON.stringify(serverDecks));
          }
        } catch (e) {
          console.error('Failed to persist loaded decks to localStorage', e);
        }
      } catch (e) {
        console.error('Failed to load decks from server', e);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardMap, presetDecks]);

  // Sync activeDeck to localStorage on change
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, JSON.stringify(activeDeck));
      }
    } catch (e) {
      console.error('Failed to save active deck to localStorage', e);
    }
  }, [activeDeck]);

  // Sync savedDecks to localStorage on change
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SAVED_DECKS_STORAGE_KEY, JSON.stringify(savedDecks));
      }
    } catch (e) {
      console.error('Failed to save saved decks to localStorage', e);
    }
  }, [savedDecks]);

  const addCard = useCallback((card: CardDefinition) => {
    setActiveDeck(prev => {
      const targetCanonical = getCanonicalCardName(card.name);
      const canonicalCount = prev.items.reduce(
        (sum, i) =>
          getCanonicalCardName(i.card.name) === targetCanonical ? sum + i.count : sum,
        0
      );
      if (canonicalCount >= MAX_COPIES_PER_CANONICAL_NAME) {
        return prev; // max 4 copies per canonical card name across all set printings
      }

      const existing = prev.items.find(i => i.card.id === card.id);
      if (existing) {
        return {
          ...prev,
          updatedAt: Date.now(),
          items: prev.items.map(i =>
            i.card.id === card.id ? { ...i, count: i.count + 1 } : i
          )
        };
      } else {
        return {
          ...prev,
          updatedAt: Date.now(),
          items: [...prev.items, { card, count: 1 }].sort(
            (a, b) => a.card.manaCost - b.card.manaCost || a.card.name.localeCompare(b.card.name)
          )
        };
      }
    });
  }, []);

  const removeCard = useCallback((card: CardDefinition) => {
    setActiveDeck(prev => {
      const existing = prev.items.find(i => i.card.id === card.id);
      if (!existing) return prev;
      if (existing.count <= 1) {
        return {
          ...prev,
          updatedAt: Date.now(),
          items: prev.items.filter(i => i.card.id !== card.id)
        };
      } else {
        return {
          ...prev,
          updatedAt: Date.now(),
          items: prev.items.map(i =>
            i.card.id === card.id ? { ...i, count: i.count - 1 } : i
          )
        };
      }
    });
  }, []);

  const removeAllOfCard = useCallback((card: CardDefinition) => {
    setActiveDeck(prev => ({
      ...prev,
      updatedAt: Date.now(),
      items: prev.items.filter(i => i.card.id !== card.id)
    }));
  }, []);

  const clearDeck = useCallback(() => {
    setActiveDeck(prev => ({
      ...prev,
      name: 'Untitled Deck',
      items: [],
      updatedAt: Date.now()
    }));
  }, []);

  const createBlankDeck = useCallback(() => {
    const blank = createEmptyDeck('New Custom Deck');
    setActiveDeck(blank);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, JSON.stringify(blank));
      }
    } catch (e) {
      console.error('Failed to persist blank deck to localStorage', e);
    }
  }, []);

  const deckLegality: DeckLegalityResult = useMemo(
    () => validateDeckLegality(activeDeck),
    [activeDeck]
  );

  const totalCards = deckLegality.totalCards;

  const saveDeck = useCallback(
    (name: string): boolean => {
      if (!canSaveDeck(activeDeck)) {
        return false;
      }
      const { updatedDeck, savedDecks: newSavedDecks } = saveDeckToList(
        activeDeck,
        name,
        savedDecks
      );
      setActiveDeck(updatedDeck);
      setSavedDecks(newSavedDecks);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SAVED_DECKS_STORAGE_KEY, JSON.stringify(newSavedDecks));
          localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, JSON.stringify(updatedDeck));
        }
      } catch (e) {
        console.error('Failed to persist deck during saveDeck', e);
      }
      void saveDeckToServer(updatedDeck).catch((err) =>
        console.warn('[profiles] deck persist failed', err)
      );
      return true;
    },
    [activeDeck, savedDecks]
  );

  const loadDeck = useCallback(
    (deckId: string) => {
      // Searches savedDecks first, then presetDecks
      const foundSaved = savedDecks.find(d => d.id === deckId);
      if (foundSaved) {
        setActiveDeck(foundSaved);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, JSON.stringify(foundSaved));
          }
        } catch (e) {
          console.error('Failed to persist activeDeck on loadDeck', e);
        }
        return;
      }

      const foundPreset = presetDecks.find(p => p.id === deckId);
      if (foundPreset) {
        setActiveDeck(foundPreset);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, JSON.stringify(foundPreset));
          }
        } catch (e) {
          console.error('Failed to persist activeDeck on loadPreset', e);
        }
      }
    },
    [savedDecks, presetDecks]
  );

  const loadPreset = useCallback(
    (presetId: string) => {
      loadDeck(presetId);
    },
    [loadDeck]
  );

  const deleteDeck = useCallback(
    (deckId: string) => {
      const newSavedDecks = deleteDeckFromList(deckId, savedDecks);
      setSavedDecks(newSavedDecks);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SAVED_DECKS_STORAGE_KEY, JSON.stringify(newSavedDecks));
        }
      } catch (e) {
        console.error('Failed to persist saved decks on deletion', e);
      }
      void discardDeckFromServer(deckId).catch((err) =>
        console.warn('[profiles] deck delete persist failed', err)
      );

      if (activeDeck.id === deckId) {
        const fallbackDeck = presetDecks[0];
        setActiveDeck(fallbackDeck);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, JSON.stringify(fallbackDeck));
          }
        } catch (e) {
          console.error('Failed to persist fallback deck on deletion', e);
        }
      }
    },
    [savedDecks, activeDeck.id, presetDecks]
  );

  const setDeckName = useCallback((name: string) => {
    setActiveDeck(prev => ({ ...prev, name, updatedAt: Date.now() }));
  }, []);

  const canonicalNameCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of activeDeck.items) {
      const canonical = getCanonicalCardName(item.card.name);
      map.set(canonical, (map.get(canonical) || 0) + item.count);
    }
    return map;
  }, [activeDeck.items]);

  const getCardCountInDeck = useCallback(
    (cardId: string) => {
      const item = activeDeck.items.find(i => i.card.id === cardId);
      return item ? item.count : 0;
    },
    [activeDeck.items]
  );

  const getCanonicalCardCountInDeck = useCallback(
    (cardName: string) => canonicalNameCounts.get(getCanonicalCardName(cardName)) || 0,
    [canonicalNameCounts]
  );

  // Deck status: building/draft (<40), legal (>=40 per English TCG rule), over (>4 copies per canonical name)
  const deckStatus: 'legal' | 'building' | 'over' =
    deckLegality.overLimitCards.length > 0
      ? 'over'
      : totalCards >= LEGAL_DECK_SIZE
      ? 'legal'
      : 'building';

  // Export JSON or Text
  const exportAsJson = useCallback(() => {
    const exportData = {
      id: activeDeck.id,
      name: activeDeck.name,
      cards: activeDeck.items.map(i => ({
        id: i.card.id,
        name: i.card.name,
        count: i.count
      }))
    };
    return JSON.stringify(exportData, null, 2);
  }, [activeDeck]);

  const exportAsText = useCallback(() => {
    return activeDeck.items
      .map(i => `${i.count}x ${i.card.name} (${i.card.id})`)
      .join('\n');
  }, [activeDeck]);

  return {
    activeDeck,
    savedDecks,
    totalCards,
    deckStatus,
    deckLegality,
    isSaveModalOpen,
    setIsSaveModalOpen,
    addCard,
    removeCard,
    removeAllOfCard,
    clearDeck,
    createBlankDeck,
    loadDeck,
    loadPreset,
    saveDeck,
    deleteDeck,
    setDeckName,
    getCardCountInDeck,
    getCanonicalCardCountInDeck,
    exportAsJson,
    exportAsText
  };
}
