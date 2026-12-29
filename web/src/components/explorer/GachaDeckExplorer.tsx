import React, { useMemo, useState } from 'react';
import type { CardDefinition, CardFilterOptions, Deck } from '../../types/card';
import { filterCardList, type CardCatalog } from '../../data/cardCatalogCore.ts';
import { FilterBar } from './FilterBar';
import { CardGrid } from './CardGrid';
import { DeckPanel } from '../deck/DeckPanel';
import { CardModal } from '../card/CardModal';
import { SaveDeckModal } from '../deck/SaveDeckModal';
import { loadClaimedStarterDeck } from '../../utils/deckStorage.ts';

export interface GachaDeckExplorerProps {
  catalog: CardCatalog;
  activeDeck: Deck;
  savedDecks: Deck[];
  totalCards: number;
  deckStatus: 'legal' | 'building' | 'over';
  overLimitCards?: { name: string; canonicalName: string; count: number; limit: 4 }[];
  isSaveModalOpen: boolean;
  setIsSaveModalOpen: (open: boolean) => void;
  addCard: (card: CardDefinition) => void;
  removeCard: (card: CardDefinition) => void;
  removeAllOfCard: (card: CardDefinition) => void;
  clearDeck: () => void;
  createBlankDeck: () => void;
  loadDeck: (deckId: string) => void;
  saveDeck: (name: string) => boolean;
  deleteDeck: (deckId: string) => void;
  setDeckName: (name: string) => void;
  getCardCountInDeck: (cardId: string) => number;
  getCanonicalCardCountInDeck?: (cardName: string) => number;
  getOwnedCount?: (cardId: string) => number;
  onExportText: () => void;
  onNotify: (message: string) => void;
  canAddCard?: (card: CardDefinition) => boolean;
  presetDecks?: Deck[];
}

export const GachaDeckExplorer: React.FC<GachaDeckExplorerProps> = ({
  catalog,
  activeDeck,
  savedDecks,
  totalCards,
  deckStatus,
  overLimitCards = [],
  isSaveModalOpen,
  setIsSaveModalOpen,
  addCard,
  removeCard,
  removeAllOfCard,
  clearDeck,
  createBlankDeck,
  loadDeck,
  saveDeck,
  deleteDeck,
  setDeckName,
  getCardCountInDeck,
  getCanonicalCardCountInDeck,
  getOwnedCount,
  onExportText,
  onNotify,
  canAddCard,
  presetDecks
}) => {
  const [filters, setFilters] = useState<CardFilterOptions>({
    sortBy: 'id-asc'
  });
  const [inspectedCard, setInspectedCard] = useState<CardDefinition | null>(null);

  // In GACHA mode (`canAddCard` provided), surface only cards the player has
  // collected; in STANDARD mode, the full catalogue.
  const displayedCards = useMemo(() => {
    const base = canAddCard
      ? catalog.cardList.filter((c) => canAddCard(c))
      : catalog.cardList;
    return filterCardList(base, filters);
  }, [catalog.cardList, filters, canAddCard]);

  const claimedStarterDeck = useMemo(() => loadClaimedStarterDeck(), []);

  const resetFilters = () => {
    setFilters({ sortBy: 'id-asc' });
  };

  return (
    <>
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Column: Explorer FilterBar + Card Grid */}
        <div className="flex-1 w-full space-y-5">
          <FilterBar
            filters={filters}
            onChange={setFilters}
            onReset={resetFilters}
            totalMatches={displayedCards.length}
            sets={catalog.sets}
            allRaces={catalog.allRaces}
          />

          <CardGrid
            cards={displayedCards}
            getDeckCount={getCardCountInDeck}
            getCanonicalDeckCount={getCanonicalCardCountInDeck}
            getOwnedCount={getOwnedCount}
            onAdd={addCard}
            onRemove={removeCard}
            onInspect={setInspectedCard}
            onResetFilters={resetFilters}
          />
        </div>

        {/* Right Column: Sticky Deck Builder Sidebar */}
        <div className="w-full lg:w-[380px] xl:w-[420px] lg:sticky lg:top-16 shrink-0 h-[65vh] lg:h-[calc(100vh-5rem)]">
          <DeckPanel
            items={activeDeck.items}
            deckId={activeDeck.id}
            deckName={activeDeck.name}
            totalCards={totalCards}
            deckStatus={deckStatus}
            overLimitCards={overLimitCards}
            savedDecks={savedDecks}
            presetDecks={presetDecks}
            onIncrement={addCard}
            onDecrement={removeCard}
            onRemoveAll={removeAllOfCard}
            onClear={clearDeck}
            onCreateBlank={createBlankDeck}
            onLoadDeck={loadDeck}
            onDeleteDeck={deleteDeck}
            onSaveClick={() => setIsSaveModalOpen(true)}
            onRename={setDeckName}
            onInspect={setInspectedCard}
            onExportText={onExportText}
            canAddCard={canAddCard}
          />
        </div>
      </div>

      {/* Inspected Card Detail Modal */}
      <CardModal
        card={inspectedCard}
        sets={catalog.sets}
        deckCount={inspectedCard ? getCardCountInDeck(inspectedCard.id) : 0}
        canonicalCount={inspectedCard ? getCanonicalCardCountInDeck?.(inspectedCard.name) : 0}
        getOwnedCount={getOwnedCount}
        onClose={() => setInspectedCard(null)}
        onAdd={addCard}
        onRemove={removeCard}
      />

      {/* Save Deck Modal */}
      <SaveDeckModal
        isOpen={isSaveModalOpen}
        deckName={activeDeck.name}
        totalCards={totalCards}
        hasCopyViolations={overLimitCards.length > 0}
        onClose={() => setIsSaveModalOpen(false)}
        onSave={(name) => {
          const ok = saveDeck(name);
          if (ok) {
            onNotify(`Deck '${name}' saved successfully!`);
          }
        }}
      />

      {/* Claimed Starter Deck banner */}
      {claimedStarterDeck && (
        <div className="max-w-[1700px] w-full mx-auto px-4 md:p-6 lg:p-8">
          <div className="rounded-2xl border border-dark-secondary/45 bg-dark-secondary-container/20 p-3 flex items-center gap-3">
            <span className="text-xs font-display font-bold text-dark-secondary">
              Claimed Starter Deck: {claimedStarterDeck.name}
            </span>
          </div>
        </div>
      )}
    </>
  );
};

export default GachaDeckExplorer;
