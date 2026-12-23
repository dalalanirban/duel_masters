import { useState, useEffect, useCallback, useMemo } from 'react';
import type { CardDefinition, Deck, DeckItem } from '../types/card.ts';
import type { ActiveMode } from '../types/profile.ts';
import { getRegisteredCardCatalog, type CardCatalog } from '../data/cardCatalogCore.ts';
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
  MODE_STORAGE_KEY,
  getActiveDeckStorageKey,
  getSavedDecksStorageKey,
  normalizeMode,
  type DeckLegalityResult
} from '../utils/deckStorage.ts';
import { persistDeckToServer, deleteDeckFromServer } from '../utils/deckSync.ts';

/**
 * Rehydrates a deck object loaded from JSON / localStorage, ensuring that all
 * card definitions are authoritative instances from the card map without silently
 * deleting cards when an older deck exceeds the cross-set 4-copy limit.
 */
export function hydrateDeck(
  raw: any,
  cardMap: Map<string, CardDefinition> | undefined = getRegisteredCardCatalog()?.cardMap,
  fallbackId: string = 'custom-deck-1',
  fallbackName: string = 'Custom Deck',
  fallbackMode: ActiveMode = 'GACHA'
): Deck {
  if (!raw || typeof raw !== 'object') {
    return createEmptyDeck(fallbackName, fallbackMode);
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
    mode: normalizeMode(raw.mode),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  };
}

export function useDeckBuilder(catalog: CardCatalog) {
  const { cardMap, presetDecks } = catalog;

  const [activeMode, setActiveMode] = useState<ActiveMode>(() => {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(MODE_STORAGE_KEY);
      if (raw) return normalizeMode(raw);
    }
    return 'GACHA';
  });

  const [activeDeck, setActiveDeck] = useState<Deck>(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(getActiveDeckStorageKey(activeMode));
        if (saved) {
          const parsed = JSON.parse(saved);
          const deck = hydrateDeck(parsed, cardMap);
          return { ...deck, mode: deck.mode ?? activeMode };
        }
      }
    } catch (e) {
      console.error('Failed to load active deck from localStorage', e);
    }
    // Default to Shobu's Beatdown starter
    const starter = presetDecks[0];
    return { ...starter, mode: activeMode };
  });

  const [savedDecks, setSavedDecks] = useState<Deck[]>(() => {
    try {
      const loaded = loadSavedDecks(activeMode);
      return loaded.map(d => hydrateDeck(d, cardMap)).map(d => ({ ...d, mode: d.mode ?? activeMode }));
    } catch (e) {
      console.error('Failed to load saved decks', e);
      return [];
    }
  });

  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

  // Persist the active mode whenever it changes.
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MODE_STORAGE_KEY, activeMode);
      }
    } catch (e) {
      console.error('Failed to persist active mode', e);
    }
  }, [activeMode]);

  // Sync activeDeck to localStorage on change (mode-scoped key).
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(getActiveDeckStorageKey(activeMode), JSON.stringify(activeDeck));
      }
    } catch (e) {
      console.error('Failed to save active deck to localStorage', e);
    }
  }, [activeDeck, activeMode]);

  // Sync savedDecks to localStorage on change (mode-scoped key).
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(getSavedDecksStorageKey(activeMode), JSON.stringify(savedDecks));
      }
    } catch (e) {
      console.error('Failed to save saved decks to localStorage', e);
    }
  }, [savedDecks, activeMode]);

  /**
   * Switches the active deck mode (GACHA <-> STANDARD). The active deck and its
   * saved decks are scoped by mode in both storage and server persistence, so
   * switching never mixes or overwrites data across modes.
   */
  const switchMode = useCallback((nextMode: ActiveMode): void => {
    setActiveMode(nextMode);
  }, []);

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
    const blank = createEmptyDeck('New Custom Deck', activeMode);
    setActiveDeck(blank);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(getActiveDeckStorageKey(activeMode), JSON.stringify(blank));
      }
    } catch (e) {
      console.error('Failed to persist blank deck to localStorage', e);
    }
  }, [activeMode]);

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
          localStorage.setItem(getSavedDecksStorageKey(activeMode), JSON.stringify(newSavedDecks));
          localStorage.setItem(getActiveDeckStorageKey(activeMode), JSON.stringify(updatedDeck));
        }
      } catch (e) {
        console.error('Failed to persist deck during saveDeck', e);
      }
      persistDeckToServer(updatedDeck);
      return true;
    },
    [activeDeck, savedDecks, activeMode]
  );

  const loadDeck = useCallback(
    (deckId: string) => {
      // Searches savedDecks first, then presetDecks
      const foundSaved = savedDecks.find(d => d.id === deckId);
      if (foundSaved) {
        setActiveDeck(foundSaved);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(getActiveDeckStorageKey(activeMode), JSON.stringify(foundSaved));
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
            localStorage.setItem(getActiveDeckStorageKey(activeMode), JSON.stringify(foundPreset));
          }
        } catch (e) {
          console.error('Failed to persist activeDeck on loadPreset', e);
        }
      }
    },
    [savedDecks, presetDecks, activeMode]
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
          localStorage.setItem(getSavedDecksStorageKey(activeMode), JSON.stringify(newSavedDecks));
        }
      } catch (e) {
        console.error('Failed to persist saved decks on deletion', e);
      }
      deleteDeckFromServer(deckId);

      if (activeDeck.id === deckId) {
        const fallbackDeck = presetDecks[0];
        setActiveDeck({ ...fallbackDeck, mode: activeMode });
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(getActiveDeckStorageKey(activeMode), JSON.stringify(fallbackDeck));
          }
        } catch (e) {
          console.error('Failed to persist fallback deck on deletion', e);
        }
      }
    },
    [savedDecks, activeDeck.id, presetDecks, activeMode]
  );

  const setDeckName = useCallback((name: string) => {
    setActiveDeck(prev => ({ ...prev, name, updatedAt: Date.now() }));
  }, []);

  const setActiveDeckHook = useCallback((deck: Deck): void => {
    setActiveDeck(deck);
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
    activeMode,
    setActiveMode: switchMode,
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
    setActiveDeck: setActiveDeckHook,
    getCardCountInDeck,
    getCanonicalCardCountInDeck,
    presetDecks,
    exportAsJson,
    exportAsText
  };
}
