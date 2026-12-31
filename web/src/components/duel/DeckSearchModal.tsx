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
      className={`${getInspectorClearOverlayPositionClass(isInspectorCollapsed)} z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in select-none`}
    >
      <div className="relative w-full max-w-2xl max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[85vh] flex flex-col bg-dark-surface-container-low border border-dark-secondary/45 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-3.5 py-3 sm:px-5 sm:py-4 border-b border-dark-outline-variant/60 bg-dark-surface-container flex items-start sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 flex items-center justify-center text-dark-secondary shrink-0">
              <Search className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 id="deck-search-title" className="font-display font-bold text-sm sm:text-base text-dark-secondary tracking-wide leading-tight break-words">
                  {interaction.sourceCardName}: Search Deck
                </h2>
                <span className="text-[10px] font-arena-mono tabular-nums px-2 py-0.5 rounded-full bg-dark-secondary-container/25 border border-dark-secondary/45 text-dark-secondary font-semibold shrink-0">
                  {matchingDeckCards.length} {interaction.filterDescription}(s) available
                </span>
              </div>
              <p className="text-xs text-dark-on-surface-variant font-body mt-0.5 leading-snug">
                Select 1 {interaction.filterDescription} to take into your <span className="text-dark-primary font-semibold capitalize">{destLabel}</span>. Deck will be shuffled.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            title="Skip without taking a card"
            aria-label="Skip without taking a card"
            className="min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Input */}
        {matchingDeckCards.length > 4 && (
          <div className="shrink-0 px-3.5 py-2 sm:px-5 sm:py-2.5 bg-dark-surface-container-lowest/60 border-b border-dark-outline-variant/60 flex items-center gap-2">
            <Search className="w-4 h-4 text-dark-outline shrink-0" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder={`Filter matching ${interaction.filterDescription.toLowerCase()}s...`}
              className="w-full min-h-[36px] lg:min-h-0 bg-transparent text-base sm:text-sm lg:text-xs text-dark-on-surface placeholder:text-dark-outline outline-none font-body"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                className="min-h-[36px] lg:min-h-0 px-2 text-xs lg:text-[10px] text-dark-on-surface-variant hover:text-dark-on-surface font-arena-mono cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {/* Scrollable Card Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-2 custom-scrollbar">
          {filteredCards.length === 0 ? (
            <div className="py-12 text-center text-dark-outline font-body text-xs">
              No cards matching filter "{searchFilter}".
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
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
                    className="group relative flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 p-2.5 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/70 hover:border-dark-primary/60 hover:bg-dark-surface-container-high/70 transition-all cursor-pointer shadow-sm hover:shadow-md"
                  >
                    <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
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
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-display font-bold text-xs text-dark-on-surface group-hover:text-dark-primary truncate transition-colors">
                            {card.name}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[10px] font-arena-mono tabular-nums text-dark-on-surface-variant">
                          <span className="px-1.5 py-0.5 rounded bg-dark-secondary-container/25 border border-dark-secondary/35 text-dark-secondary font-semibold shrink-0">
                            Cost {card.manaCost}
                          </span>
                          {card.power !== null && card.power !== undefined && (
                            <span className="text-dark-tertiary font-bold shrink-0">
                              {card.power} Power
                            </span>
                          )}
                          <span className="text-dark-on-surface-variant font-body break-words">
                            {card.races?.join('/') || card.type}
                          </span>
                        </div>

                        {card.rulesText && (
                          <p className="text-[10.5px] sm:text-[10px] text-dark-on-surface-variant line-clamp-2 lg:line-clamp-1 mt-1 font-body leading-snug">
                            {card.rulesText}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center justify-end gap-2 sm:gap-1.5 shrink-0 border-t border-dark-outline-variant/40 pt-2 sm:border-t-0 sm:pt-0">
                      {onInspectCard && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectCard(card);
                          }}
                          title="Inspect card details"
                          aria-label={`Inspect ${card.name}`}
                          className="min-h-[40px] lg:min-h-0 px-2.5 sm:px-1.5 lg:p-1 flex items-center justify-center gap-1.5 rounded-lg border border-dark-outline-variant/60 sm:border-transparent bg-dark-surface-container sm:bg-transparent text-dark-on-surface-variant hover:text-dark-primary hover:bg-dark-surface-container-highest transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                        >
                          <Eye className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span className="text-[11px] font-display font-semibold sm:hidden">Details</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelect(instance.instanceId);
                        }}
                        className="flex-1 sm:flex-initial min-h-[40px] lg:min-h-0 px-3 sm:px-2.5 py-1.5 rounded-lg bg-dark-primary-container/30 border border-dark-primary/45 group-hover:bg-dark-primary text-dark-primary group-hover:text-dark-on-primary font-display font-bold text-xs sm:text-[10px] tracking-wider transition-colors flex items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                      >
                        <span>Choose</span>
                        <ChevronRight className="w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-3.5 py-2.5 sm:px-5 sm:py-3 border-t border-dark-outline-variant/60 bg-dark-surface-container flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-arena-mono tabular-nums text-dark-outline">
            Total cards in deck: {deck.length}
          </span>
          <button
            type="button"
            onClick={handleSkip}
            className="min-h-[40px] lg:min-h-0 px-4 sm:px-3.5 py-1.5 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface font-display font-semibold text-xs tracking-wider transition-colors cursor-pointer border border-dark-outline-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            Skip (Take Nothing)
          </button>
        </div>
      </div>
    </div>
  );
};
