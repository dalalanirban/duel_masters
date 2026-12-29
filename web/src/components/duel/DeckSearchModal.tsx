import React, { useEffect, useState } from 'react';
import { Search, X, ChevronRight, Eye } from 'lucide-react';
import type { CardDefinition } from '../../types/card';
import type { DeckSearchInteraction, CardInstance } from '../../engine/types';
import { CivilizationIcon } from '../card/CivilizationIcon';
import { getInspectorClearOverlayPositionClass } from './interactionUiHelpers';

export interface DeckSearchModalProps {
  isOpen: boolean;
  interaction: DeckSearchInteraction | null;
  deck: CardInstance[];
  isInspectorCollapsed?: boolean;
  onSelectCard: (cardInstanceId: string) => void;
  onSkip: () => void;
  onInspectCard?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
}

export const DeckSearchModal: React.FC<DeckSearchModalProps> = ({
  isOpen,
  interaction,
  deck,
  isInspectorCollapsed = false,
  onSelectCard,
  onSkip,
  onInspectCard,
  onHoverCard
}) => {
  const [searchFilter, setSearchFilter] = useState('');

  useEffect(() => {
    setSearchFilter('');
    if (!isOpen) {
      onHoverCard?.(null);
    }
    return () => {
      onHoverCard?.(null);
    };
  }, [isOpen, interaction, onHoverCard]);

  if (!isOpen || !interaction) return null;

  const validIds = new Set(interaction.validCardInstanceIds);
  const matchingDeckCards =
    interaction.candidateCards !== undefined
      ? interaction.candidateCards.filter((c) => validIds.has(c.instanceId))
      : deck.filter((c) => validIds.has(c.instanceId));

  const filteredCards = matchingDeckCards.filter((c) => {
    if (!searchFilter.trim()) return true;
    const term = searchFilter.toLowerCase();
    return (
      c.card.name.toLowerCase().includes(term) ||
      (c.card.races && c.card.races.some((r) => r.toLowerCase().includes(term))) ||
      c.card.civilizations.some((civ) => civ.toLowerCase().includes(term))
    );
  });

  const destLabel =
    interaction.destination === 'manaZone'
      ? 'mana zone'
      : interaction.destination === 'battleZone'
      ? 'battle zone'
      : 'hand';

  const handleSelect = (cardInstanceId: string) => {
    onHoverCard?.(null);
    onSelectCard(cardInstanceId);
  };

  const handleSkip = () => {
    onHoverCard?.(null);
    onSkip();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="deck-search-title"
      className={`${getInspectorClearOverlayPositionClass(isInspectorCollapsed)} z-50 flex items-center justify-center p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in select-none`}
    >
      <div className="relative w-full max-w-2xl max-h-[85vh] flex flex-col bg-dark-surface-container-low border border-dark-secondary/45 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-dark-outline-variant/60 bg-dark-surface-container flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 flex items-center justify-center text-dark-secondary">
              <Search className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="deck-search-title" className="font-display font-bold text-base text-dark-secondary tracking-wide">
                  {interaction.sourceCardName}: Search Deck
                </h2>
                <span className="text-[10px] font-arena-mono tabular-nums px-2 py-0.5 rounded-full bg-dark-secondary-container/25 border border-dark-secondary/45 text-dark-secondary font-semibold">
                  {matchingDeckCards.length} {interaction.filterDescription}(s) available
                </span>
              </div>
              <p className="text-xs text-dark-on-surface-variant font-body mt-0.5">
                Select 1 {interaction.filterDescription} to take into your <span className="text-dark-primary font-semibold capitalize">{destLabel}</span>. Deck will be shuffled.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            title="Skip without taking a card"
            className="p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Input */}
        {matchingDeckCards.length > 4 && (
          <div className="px-5 py-2.5 bg-dark-surface-container-lowest/60 border-b border-dark-outline-variant/60 flex items-center gap-2">
            <Search className="w-4 h-4 text-dark-outline" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder={`Filter matching ${interaction.filterDescription.toLowerCase()}s...`}
              className="w-full bg-transparent text-xs text-dark-on-surface placeholder:text-dark-outline outline-none font-body"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                className="text-[10px] text-dark-on-surface-variant hover:text-dark-on-surface font-arena-mono cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {/* Scrollable Card Grid */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2 [scrollbar-width:thin] max-h-[50vh]">
          {filteredCards.length === 0 ? (
            <div className="py-12 text-center text-dark-outline font-body text-xs">
              No cards matching filter "{searchFilter}".
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredCards.map((instance) => {
                const card = instance.card;
                const imageSrc = card.imageAssetPath
                  ? `/${card.imageAssetPath}`
                  : card.imageUrl;

                return (
                  <div
                    key={instance.instanceId}
                    onMouseEnter={() => onHoverCard?.(card)}
                    onMouseLeave={() => onHoverCard?.(null)}
                    onClick={() => handleSelect(instance.instanceId)}
                    className="group relative flex items-center gap-3 p-2.5 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/70 hover:border-dark-primary/60 hover:bg-dark-surface-container-high/70 transition-all cursor-pointer shadow-sm hover:shadow-md"
                  >
                    {/* Card Thumbnail */}
                    <div className="relative w-12 h-16 shrink-0 rounded-md overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest group-hover:scale-105 transition-transform">
                      <img
                        src={imageSrc}
                        alt={card.name}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          if (card.imageUrl && target.src !== card.imageUrl) {
                            target.src = card.imageUrl;
                          }
                        }}
                      />
                      <div className="absolute top-0.5 left-0.5 p-0.5 rounded bg-dark-surface-container-lowest/90">
                        <CivilizationIcon civilization={card.civilizations[0]} className="w-2.5 h-2.5" />
                      </div>
                    </div>

                    {/* Card Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-display font-bold text-xs text-dark-on-surface group-hover:text-dark-primary truncate transition-colors">
                          {card.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 mt-1 text-[10px] font-arena-mono tabular-nums text-dark-on-surface-variant">
                        <span className="px-1.5 py-0.5 rounded bg-dark-secondary-container/25 border border-dark-secondary/35 text-dark-secondary font-semibold">
                          Cost {card.manaCost}
                        </span>
                        {card.power !== null && card.power !== undefined && (
                          <span className="text-dark-tertiary font-bold">
                            {card.power} Power
                          </span>
                        )}
                        <span className="text-dark-on-surface-variant font-body truncate">
                          {card.races?.join('/') || card.type}
                        </span>
                      </div>

                      {card.rulesText && (
                        <p className="text-[10px] text-dark-on-surface-variant line-clamp-1 mt-1 font-body">
                          {card.rulesText}
                        </p>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onInspectCard && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectCard(card);
                          }}
                          title="Inspect card details"
                          className="p-1 rounded-lg text-dark-on-surface-variant hover:text-dark-primary hover:bg-dark-surface-container-highest transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelect(instance.instanceId);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-dark-primary-container/30 border border-dark-primary/45 group-hover:bg-dark-primary text-dark-primary group-hover:text-dark-on-primary font-display font-bold text-[10px] tracking-wider transition-colors flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                      >
                        <span>Choose</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-dark-outline-variant/60 bg-dark-surface-container flex items-center justify-between">
          <span className="text-[11px] font-arena-mono tabular-nums text-dark-outline">
            Total cards in deck: {deck.length}
          </span>
          <button
            type="button"
            onClick={handleSkip}
            className="px-3.5 py-1.5 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface font-display font-semibold text-xs tracking-wider transition-colors cursor-pointer border border-dark-outline-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            Skip (Take Nothing)
          </button>
        </div>
      </div>
    </div>
  );
};
