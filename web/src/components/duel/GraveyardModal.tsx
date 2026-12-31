import React, { useEffect } from 'react';
import { Skull, X, Sparkles, Zap, Shield, Check } from 'lucide-react';
import type { CardInstance, PlayerId } from '../../engine/types';
import type { CardDefinition, Civilization } from '../../types/card';
import { CivilizationIcon } from '../card/CivilizationIcon';
import { getInspectorClearOverlayPositionClass } from './interactionUiHelpers';

export interface GraveyardModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardInstance[];
  owner: PlayerId;
  localSeat?: PlayerId;
  title?: string;
  isInspectorCollapsed?: boolean;
  onHoverCard?: (card: CardDefinition | null) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onSelectCard?: (card: CardInstance) => void;
  selectableCardIds?: string[];
  selectedCardIds?: string[];
}

const getCivBorderColor = (civs: Civilization[]): string => {
  if (!civs || civs.length === 0) return 'border-dark-outline-variant';
  if (civs.length > 1) return 'border-dark-secondary/80 hover:border-dark-secondary';
  switch (civs[0]) {
    case 'Light':
      return 'border-civ-light/70 hover:border-civ-light';
    case 'Water':
      return 'border-civ-water/70 hover:border-civ-water';
    case 'Darkness':
      return 'border-civ-darkness/70 hover:border-civ-darkness';
    case 'Fire':
      return 'border-civ-fire/70 hover:border-civ-fire';
    case 'Nature':
      return 'border-civ-nature/70 hover:border-civ-nature';
    default:
      return 'border-dark-outline-variant hover:border-dark-outline';
  }
};

export const GraveyardModal: React.FC<GraveyardModalProps> = ({
  isOpen,
  onClose,
  cards,
  owner,
  localSeat = 'player',
  title,
  isInspectorCollapsed = false,
  onHoverCard,
  onInspectCard,
  onSelectCard,
  selectableCardIds,
  selectedCardIds = []
}) => {
  // Listen for Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      onHoverCard?.(null);
    }
    return () => {
      onHoverCard?.(null);
    };
  }, [isOpen, onHoverCard]);

  if (!isOpen) return null;

  const isOpponent = owner !== localSeat;
  const modalTitle =
    title ||
    `${isOpponent ? "Opponent's" : "Your"} Graveyard (${cards.length} ${
      cards.length === 1 ? 'card' : 'cards'
    })`;

  return (
    <div
      data-modal="graveyard"
      className={`${getInspectorClearOverlayPositionClass(isInspectorCollapsed)} z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
    >
      <div
        className="bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl shadow-2xl shadow-black/80 w-full max-w-4xl max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[85vh] flex flex-col overflow-hidden text-dark-on-surface"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 sm:px-6 py-2.5 sm:py-3.5 border-b border-dark-outline-variant/60 bg-dark-surface-container">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-lg bg-civ-darkness/25 border border-civ-darkness/55 flex items-center justify-center text-dark-on-surface shadow-inner shrink-0">
              <Skull className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-lg font-display font-bold text-dark-on-surface truncate">
                {modalTitle}
              </h2>
              <p className="text-[10.5px] sm:text-[11px] text-dark-on-surface-variant font-body truncate sm:whitespace-normal">
                Destroyed creatures and cast spells sent to the graveyard
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high border border-transparent hover:border-dark-outline-variant transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            title="Close Graveyard"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Cards Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-6 custom-scrollbar">
          {cards.length === 0 ? (
            <div className="py-12 sm:py-16 flex flex-col items-center justify-center text-center text-dark-outline">
              <div className="w-16 h-16 rounded-full bg-dark-surface-container border border-dark-outline-variant/60 flex items-center justify-center mb-3 text-dark-outline">
                <Skull className="w-8 h-8" />
              </div>
              <h3 className="font-display font-bold text-dark-on-surface-variant text-sm sm:text-base">
                Graveyard is Empty
              </h3>
              <p className="text-xs text-dark-outline font-body mt-1 max-w-xs">
                No cards have been discarded, destroyed, or cast into this graveyard yet.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
              {cards.map((item, idx) => {
                const card = item.card;
                const isSelected = selectedCardIds.includes(item.instanceId);
                const isSelectable = selectableCardIds
                  ? selectableCardIds.includes(item.instanceId)
                  : Boolean(onSelectCard);
                const imageSrc = card.imageAssetPath
                  ? `/${card.imageAssetPath}`
                  : card.imageUrl;
                const borderStyle = getCivBorderColor(card.civilizations);

                return (
                  <div
                    key={item.instanceId || `gy-${idx}`}
                    onMouseEnter={() => onHoverCard?.(card)}
                    onMouseLeave={() => onHoverCard?.(null)}
                    onClick={() => {
                      if (onSelectCard && isSelectable) {
                        onSelectCard(item);
                      }
                      onInspectCard?.(card);
                    }}
                    className={`group relative rounded-xl border-2 bg-dark-surface-container-lowest overflow-hidden cursor-pointer transition-all duration-200 hover:scale-[1.03] hover:shadow-xl hover:shadow-black/60 flex flex-col ${borderStyle} ${
                      isSelected
                        ? 'ring-2 ring-dark-primary border-dark-primary shadow-lg'
                        : ''
                    }`}
                  >
                    {/* Card Image Aspect Container (approx 2.5:3.5) */}
                    <div className="relative aspect-[5/7] w-full bg-dark-surface-container overflow-hidden">
                      <img
                        src={imageSrc}
                        alt={card.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          if (card.imageUrl && target.src !== card.imageUrl) {
                            target.src = card.imageUrl;
                          }
                        }}
                      />

                      {/* Top Overlay Badges */}
                      <div className="absolute top-1.5 inset-x-1.5 flex items-center justify-between pointer-events-none">
                        {/* Mana Cost */}
                        <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-dark-surface-container-lowest/90 backdrop-blur-sm border border-dark-secondary/50 text-dark-secondary font-arena-mono tabular-nums font-bold text-xs shadow-md">
                          <Sparkles className="w-2.5 h-2.5 text-dark-secondary" />
                          <span>{card.manaCost}</span>
                        </div>

                        {/* Civ Icons */}
                        <div className="flex items-center gap-1 px-1 py-0.5 rounded-full bg-dark-surface-container-lowest/90 backdrop-blur-sm border border-dark-outline-variant shadow-md">
                          {card.civilizations.map((civ) => (
                            <CivilizationIcon
                              key={civ}
                              civilization={civ}
                              className="w-3.5 h-3.5"
                            />
                          ))}
                        </div>
                      </div>

                      {/* Shield Trigger Indicator */}
                      {card.isShieldTrigger && (
                        <div className="absolute top-8 left-1.5 px-1 py-0.5 rounded bg-dark-secondary text-dark-on-secondary font-arena-mono font-bold text-[9px] flex items-center gap-0.5 shadow-md">
                          <Shield className="w-2.5 h-2.5 fill-current" />
                          <span>ST</span>
                        </div>
                      )}

                      {/* Selected Checkmark Badge */}
                      {isSelected && (
                        <div className="absolute inset-0 bg-dark-primary/20 backdrop-blur-[1px] flex items-center justify-center">
                          <div className="w-9 h-9 rounded-full bg-dark-primary text-dark-on-primary flex items-center justify-center shadow-lg font-bold">
                            <Check className="w-5 h-5 stroke-[3]" />
                          </div>
                        </div>
                      )}

                      {/* Power Badge if creature */}
                      {card.power !== null && (
                        <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-dark-surface-container-lowest/90 backdrop-blur-sm border border-dark-tertiary/50 text-dark-tertiary font-arena-mono tabular-nums font-bold text-[11px] flex items-center gap-1 shadow-md">
                          <Zap className="w-2.5 h-2.5 text-dark-tertiary fill-current" />
                          <span>{card.power.toLocaleString()}</span>
                        </div>
                      )}
                    </div>

                    {/* Bottom Info Strip */}
                    <div className="p-2 bg-dark-surface-container-low border-t border-dark-outline-variant/60 flex flex-col justify-between flex-1">
                      <div>
                        <div className="font-display font-bold text-xs text-dark-on-surface truncate group-hover:text-dark-secondary transition-colors" title={card.name}>
                          {card.name}
                        </div>
                        <div className="text-[10px] text-dark-on-surface-variant font-body truncate mt-0.5">
                          {card.type}
                          {card.races && card.races.length > 0 && ` • ${card.races.join('/')}`}
                        </div>
                      </div>

                      {/* Action Prompt */}
                      <div className="mt-1.5 pt-1 border-t border-dark-outline-variant/50 flex items-center justify-between text-[10px] text-dark-outline font-body">
                        <span className="text-dark-secondary/90 group-hover:text-dark-secondary transition-colors">
                          <span className="lg:hidden">{isSelectable ? 'Tap to select' : 'Tap to inspect'}</span>
                          <span className="hidden lg:inline">{isSelectable ? 'Click to select' : 'Click to inspect'}</span>
                        </span>
                        <span className="font-arena-mono tabular-nums text-dark-outline">#{idx + 1}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-6 py-2.5 border-t border-dark-outline-variant/60 bg-dark-surface-container text-xs">
          <div className="text-dark-on-surface-variant font-body flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-dark-secondary inline-block animate-pulse shrink-0" />
            <span className="lg:hidden">Tap a card to inspect or select.</span>
            <span className="hidden lg:inline">Hover card to preview in right pane inspector. Click to view or select.</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] lg:min-h-0 px-4 py-1.5 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface font-body font-semibold text-xs transition-colors border border-dark-outline-variant cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
