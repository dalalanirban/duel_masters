import React from 'react';
import { CardDefinition } from '../../types/card';
import { DuelCard } from '../card/DuelCard';
import { SearchX } from 'lucide-react';

interface Props {
  cards: CardDefinition[];
  getDeckCount: (cardId: string) => number;
  getCanonicalDeckCount?: (cardName: string) => number;
  /**
   * Returns the player's owned copy quantity for a card id. In STANDARD mode
   * the caller passes a function returning `Number.MAX_SAFE_INTEGER` so the
   * grid renders and behaves byte-for-byte as before; in GACHA mode it returns
   * the owned quantity, which gates how many copies may be added.
   */
  getOwnedCount?: (cardId: string) => number;
  onAdd: (card: CardDefinition) => void;
  onRemove: (card: CardDefinition) => void;
  onInspect: (card: CardDefinition) => void;
  onResetFilters: () => void;
}

export const CardGrid: React.FC<Props> = ({
  cards,
  getDeckCount,
  getCanonicalDeckCount,
  getOwnedCount,
  onAdd,
  onRemove,
  onInspect,
  onResetFilters
}) => {
  if (cards.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-14 sm:py-20 px-4 bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl text-center">
        <SearchX className="w-12 h-12 text-dark-outline mb-3" />
        <h3 className="text-lg font-display font-bold text-dark-on-surface">No cards matched your filters</h3>
        <p className="text-xs font-body text-dark-on-surface-variant mt-1 max-w-sm">
          Try clearing some filter criteria, searching for different keywords, or resetting the search.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl bg-dark-primary hover:brightness-110 text-dark-on-primary text-xs font-body font-bold transition-all shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          Reset All Filters
        </button>
      </div>
    );
  }

  return (
    <div className="relative z-10 grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-3 sm:gap-5 justify-items-center">
      {cards.map(card => (
        <DuelCard
          key={card.id}
          card={card}
          deckCount={getDeckCount(card.id)}
          canonicalCount={getCanonicalDeckCount?.(card.name)}
          getOwnedCount={getOwnedCount}
          onAdd={onAdd}
          onRemove={onRemove}
          onClick={onInspect}
        />
      ))}
    </div>
  );
};
