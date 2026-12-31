import React, { useState, useMemo, useEffect } from 'react';
import { Layers, Save, Swords } from 'lucide-react';
import type { CardDefinition, CardFilterOptions, Deck } from '../../types/card';
import { filterCardList, type CardCatalog, type DeckCopyViolation } from '../../data/cardCatalogCore';
import { FilterBar } from './FilterBar';
import { CardGrid } from './CardGrid';
import { DeckPanel } from '../deck/DeckPanel';
import { CardModal } from '../card/CardModal';
import { SaveDeckModal } from '../deck/SaveDeckModal';

export interface ExplorerWorkspaceProps {
  catalog: CardCatalog;
  activeDeck: Deck;
  savedDecks: Deck[];
  totalCards: number;
  deckStatus: 'legal' | 'building' | 'over';
  overLimitCards?: DeckCopyViolation[];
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
  onExportText: () => void;
  onNotify: (message: string) => void;
  onPlayDuel?: () => void;
}

export const ExplorerWorkspace: React.FC<ExplorerWorkspaceProps> = ({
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
  onExportText,
  onNotify,
  onPlayDuel
}) => {
  const [filters, setFilters] = useState<CardFilterOptions>({
    sortBy: 'id-asc'
  });
  const [inspectedCard, setInspectedCard] = useState<CardDefinition | null>(null);
  const [isMobileDeckOpen, setIsMobileDeckOpen] = useState(false);

  const displayedCards = useMemo(() => {
    return filterCardList(catalog.cardList, filters);
  }, [catalog.cardList, filters]);

  const resetFilters = () => {
    setFilters({ sortBy: 'id-asc' });
  };

  useEffect(() => {
    if (!isMobileDeckOpen) return;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 1024;
    const prevOverflow = document.body.style.overflow;
    if (isMobileViewport) {
      document.body.style.overflow = 'hidden';
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inspectedCard || isSaveModalOpen || document.querySelector('[data-testid="test-draw-modal"]')) {
          return;
        }
        setIsMobileDeckOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileDeckOpen, inspectedCard, isSaveModalOpen]);

  const hasCopyViolations = overLimitCards.length > 0;
  const isLegalDeck = totalCards >= 40 && !hasCopyViolations;
  const statusDotClass = hasCopyViolations
    ? 'bg-dark-error'
    : isLegalDeck && deckStatus === 'legal'
      ? 'bg-emerald-400'
      : 'bg-dark-secondary';

  return (
    <>
      <div className="flex flex-col lg:flex-row gap-6 items-start pb-20 lg:pb-0">
        {/* Left Column: Explorer FilterBar + Card Grid */}
        <div className="flex-1 w-full space-y-4 lg:space-y-5">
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
            onAdd={addCard}
            onRemove={removeCard}
            onInspect={setInspectedCard}
            onResetFilters={resetFilters}
          />
        </div>

        {/* Mobile Deck Sheet Backdrop (< lg) */}
        {isMobileDeckOpen && (
          <div
            className="fixed inset-0 z-40 bg-dark-surface-container-lowest/75 backdrop-blur-sm lg:hidden animate-fade-in"
            onClick={() => setIsMobileDeckOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Single DeckPanel: sticky sidebar on lg+, slide-over sheet on < lg */}
        <div
          className={
            isMobileDeckOpen
              ? 'fixed inset-x-0 bottom-0 z-40 h-[min(88dvh,760px)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-0.75rem)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] lg:sticky lg:top-16 lg:bottom-auto lg:inset-x-auto lg:z-auto lg:w-[380px] xl:w-[420px] lg:h-[calc(100vh-5rem)] lg:max-h-none lg:px-0 shrink-0'
              : 'hidden lg:block w-full lg:w-[380px] xl:w-[420px] lg:sticky lg:top-16 shrink-0 lg:h-[calc(100vh-5rem)]'
          }
        >
          <DeckPanel
            items={activeDeck.items}
            deckId={activeDeck.id}
            deckName={activeDeck.name}
            totalCards={totalCards}
            deckStatus={deckStatus}
            overLimitCards={overLimitCards}
            savedDecks={savedDecks}
            presetDecks={catalog.presetDecks}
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
            onCloseMobile={() => setIsMobileDeckOpen(false)}
            onPlayDuel={onPlayDuel}
          />
        </div>
      </div>

      {/* Mobile Floating Deck Bar (< lg) */}
      {!isMobileDeckOpen && (
        <div className="lg:hidden fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:bottom-5 left-[max(0.75rem,env(safe-area-inset-left,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] sm:left-auto sm:right-5 z-30 flex items-center gap-1.5 p-1.5 rounded-2xl bg-dark-surface-container-low/95 backdrop-blur-md border border-dark-outline-variant shadow-2xl">
          <button
            type="button"
            onClick={() => setIsMobileDeckOpen(true)}
            aria-label={`Open deck builder (${totalCards} of 40 cards)`}
            className="flex-1 sm:flex-none flex items-center justify-between sm:justify-start gap-2 min-h-[44px] px-3 rounded-xl bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/70 text-dark-on-surface transition-colors cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-dark-primary shrink-0" />
              <span className="font-display font-bold text-xs truncate max-w-[120px]">
                {activeDeck.name || 'Deck'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/70 font-arena-mono tabular-nums text-xs font-bold text-dark-secondary shrink-0">
              <span className={`w-2 h-2 rounded-full ${statusDotClass}`} aria-hidden="true" />
              {totalCards}/40
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsSaveModalOpen(true)}
            disabled={hasCopyViolations}
            aria-label="Save deck"
            title="Save deck"
            className="flex items-center justify-center min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-dark-primary hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-dark-on-primary transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <Save className="w-4 h-4" />
          </button>

          {onPlayDuel && (
            <button
              type="button"
              onClick={onPlayDuel}
              aria-label="Play duel"
              title="Play duel"
              className="flex items-center justify-center min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-dark-secondary-container/35 hover:bg-dark-secondary-container/50 border border-dark-secondary/60 text-dark-secondary transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Swords className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Inspected Card Detail Modal */}
      <CardModal
        card={inspectedCard}
        sets={catalog.sets}
        deckCount={inspectedCard ? getCardCountInDeck(inspectedCard.id) : 0}
        canonicalCount={inspectedCard ? getCanonicalCardCountInDeck?.(inspectedCard.name) : 0}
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
    </>
  );
};

export default ExplorerWorkspace;
