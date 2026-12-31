import React, { useState } from 'react';
import { CardDefinition, Deck, DeckItem } from '../../types/card';
import { DeckCardItem } from './DeckCardItem';
import { ManaCurve } from './ManaCurve';
import { CivBreakdown } from './CivBreakdown';
import { TestDrawModal } from './TestDrawModal';
import { getRegisteredCardCatalog } from '../../data/cardCatalogCore';
import { getCanonicalCardName, type DeckCopyViolation } from '../../utils/deckStorage';
import { Play, RotateCcw, Download, Sparkles, CheckCircle2, AlertTriangle, Layers, Save, Trash2, X, Swords } from 'lucide-react';

interface Props {
  items: DeckItem[];
  deckId: string;
  deckName: string;
  totalCards: number;
  deckStatus: 'building' | 'legal' | 'over';
  overLimitCards?: DeckCopyViolation[];
  savedDecks: Deck[];
  presetDecks?: Deck[];
  onIncrement: (card: CardDefinition) => void;
  onDecrement: (card: CardDefinition) => void;
  onRemoveAll: (card: CardDefinition) => void;
  onClear: () => void;
  onCreateBlank: () => void;
  onLoadDeck: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onSaveClick: () => void;
  onRename: (name: string) => void;
  onInspect: (card: CardDefinition) => void;
  onExportText: () => void;
  canAddCard?: (card: CardDefinition) => boolean;
  onCloseMobile?: () => void;
  onPlayDuel?: () => void;
}

export const DeckPanel: React.FC<Props> = ({
  items,
  deckId,
  deckName,
  totalCards,
  deckStatus,
  overLimitCards = [],
  savedDecks,
  presetDecks,
  onIncrement,
  onDecrement,
  onRemoveAll,
  onClear,
  onCreateBlank,
  onLoadDeck,
  onDeleteDeck,
  onSaveClick,
  onRename,
  onInspect,
  onExportText,
  canAddCard,
  onCloseMobile,
  onPlayDuel
}) => {
  const [isTestDrawOpen, setIsTestDrawOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'cards' | 'stats'>('cards');

  const availablePresets = presetDecks ?? getRegisteredCardCatalog()?.presetDecks ?? [];
  const isSaved = savedDecks.some(d => d.id === deckId);
  const isPreset = availablePresets.some(p => p.id === deckId);
  const hasCopyViolations = overLimitCards.length > 0;
  const isLegalDeck = totalCards >= 40 && !hasCopyViolations;
  const canSaveDraftOrLegal = !hasCopyViolations;

  const canonicalCounts = new Map<string, number>();
  for (const it of items) {
    const k = getCanonicalCardName(it.card.name);
    canonicalCounts.set(k, (canonicalCounts.get(k) || 0) + it.count);
  }

  const fillPercentage = Math.min(100, Math.round((totalCards / 40) * 100));

  return (
    <div className="flex flex-col h-full bg-dark-surface-container-low border border-dark-outline-variant rounded-t-2xl lg:rounded-2xl shadow-2xl overflow-y-auto lg:overflow-hidden touch-scroll-y">
      {/* Top Deck Header */}
      <div className="p-3 lg:p-3.5 border-b border-dark-outline-variant/70 bg-dark-surface-container-lowest/60 space-y-2 lg:space-y-2.5 shrink-0">
        {/* Row 1: Deck Name Input (+ Mobile Close) */}
        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={deckName}
            onChange={e => onRename(e.target.value)}
            className="w-full min-w-0 bg-transparent font-display font-bold text-base text-dark-on-surface border-b border-transparent hover:border-dark-outline-variant focus:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/50 rounded-sm transition-colors px-1 py-1 lg:py-0.5 tracking-tight"
            placeholder="Deck Name..."
          />
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close deck builder"
              className="lg:hidden flex items-center justify-center min-w-[44px] min-h-[44px] rounded-full bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Row 2: Preset / Saved Deck Selector + Delete */}
        <div className="flex items-center gap-1.5">
          <select
            value={deckId}
            onChange={e => {
              const val = e.target.value;
              if (val === '__NEW__') {
                onCreateBlank();
              } else if (val) {
                onLoadDeck(val);
              }
            }}
            className="flex-1 min-w-0 min-h-[44px] lg:min-h-0 text-base lg:text-xs font-body bg-dark-surface-container-lowest border border-dark-outline-variant rounded-xl px-2.5 py-2 lg:py-1.5 text-dark-on-surface hover:border-dark-outline/60 cursor-pointer focus:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 transition-colors truncate"
          >
            <option value="__NEW__">+ New Blank Deck</option>
            {!isSaved && !isPreset && (
              <option value={deckId}>
                {deckName || 'Untitled Deck'} (Unsaved)
              </option>
            )}
            <optgroup label={`My Saved Decks (${savedDecks.length})`}>
              {savedDecks.map(d => {
                const count = d.items.reduce((sum, item) => sum + item.count, 0);
                return (
                  <option key={d.id} value={d.id}>
                    {count < 40 ? `${d.name} (${count} cards · Draft)` : `${d.name} (${count} cards)`}
                  </option>
                );
              })}
            </optgroup>
            <optgroup label="Starter Presets">
              {availablePresets.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </select>

          {isSaved && (
            <button
              type="button"
              onClick={() => onDeleteDeck(deckId)}
              title="Delete this saved deck"
              className="flex items-center justify-center min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 lg:p-1.5 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-error hover:border-dark-error/60 hover:bg-dark-error-container/25 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              aria-label="Delete saved deck"
            >
              <Trash2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
            </button>
          )}
        </div>

        {/* Row 2: Deck Count, Progress Bar & Status Pill */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-arena-mono tabular-nums font-bold text-dark-secondary">
                {totalCards}
              </span>
              <span className="text-dark-on-surface-variant font-arena-mono tabular-nums text-[11px]">/ 40+ Cards</span>
            </div>

            <div className="flex items-center gap-1.5">
              {hasCopyViolations ? (
                <span className="flex items-center gap-1 text-[11px] font-bold text-dark-error bg-dark-error-container/35 border border-dark-error/45 px-2.5 py-0.5 rounded-full">
                  <AlertTriangle className="w-3.5 h-3.5" /> Copy Limit Exceeded
                </span>
              ) : isLegalDeck && deckStatus === 'legal' ? (
                <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-300 bg-civ-nature/25 border border-civ-nature/60 px-2.5 py-0.5 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Tournament Legal
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[11px] font-semibold text-dark-secondary bg-dark-secondary-container/25 border border-dark-secondary/45 px-2.5 py-0.5 rounded-full">
                  Draft (<span className="font-arena-mono tabular-nums">{40 - totalCards}</span> to 40+)
                </span>
              )}
            </div>
          </div>

          {/* Inline Copy-Limit Violation Banner (Preserves legacy localStorage decks) */}
          {hasCopyViolations && (
            <div
              data-testid="deck-copy-limit-warning"
              role="alert"
              className="rounded-xl bg-dark-error-container/35 border border-dark-error/50 px-2.5 py-2 text-[11px] font-body text-dark-on-error-container leading-relaxed"
            >
              <span className="font-bold text-dark-error">Max 4 copies per card name: </span>
              {overLimitCards
                .map(v => `${v.name} (${v.count}/${v.limit} across printings)`)
                .join(', ')}
            </div>
          )}

          {/* Clean Progress Meter */}
          <div className="w-full h-1.5 bg-dark-surface-container-lowest rounded-full overflow-hidden border border-dark-outline-variant/70">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                hasCopyViolations
                  ? 'bg-dark-error'
                  : isLegalDeck && deckStatus === 'legal'
                    ? 'bg-emerald-400'
                    : 'bg-dark-secondary'
              }`}
              style={{ width: `${fillPercentage}%` }}
            />
          </div>
        </div>

        {/* Row 3: Save CTA and Action Buttons */}
        <div className="space-y-1.5 pt-1">
          <div className={onPlayDuel ? 'grid grid-cols-2 lg:grid-cols-1 gap-2' : ''}>
            <button
              type="button"
              onClick={onSaveClick}
              disabled={!canSaveDraftOrLegal}
              title={
                hasCopyViolations
                  ? 'Reduce duplicate card names to at most 4 total copies across printings'
                  : totalCards >= 40
                  ? 'Save custom deck'
                  : `Save draft deck (${totalCards} cards; 40+ cards required to duel)`
              }
              className={`w-full flex items-center justify-center gap-1.5 min-h-[44px] lg:min-h-0 py-2 px-3 rounded-xl font-body font-bold text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                canSaveDraftOrLegal
                  ? 'bg-dark-primary hover:brightness-110 text-dark-on-primary shadow-md cursor-pointer'
                  : 'bg-dark-surface-container-lowest border border-dark-outline-variant/60 text-dark-outline opacity-60 cursor-not-allowed'
              }`}
            >
              <Save className="w-3.5 h-3.5 shrink-0" /> {totalCards < 40 && !hasCopyViolations ? 'Save Draft' : 'Save Deck'}
            </button>

            {onPlayDuel && (
              <button
                type="button"
                onClick={onPlayDuel}
                className="lg:hidden w-full flex items-center justify-center gap-1.5 min-h-[44px] py-2 px-3 rounded-xl bg-dark-secondary-container/30 hover:bg-dark-secondary-container/45 border border-dark-secondary/60 text-dark-secondary font-display font-bold text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <Swords className="w-3.5 h-3.5 shrink-0" /> Play Arena
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIsTestDrawOpen(true)}
              disabled={totalCards === 0}
              className="flex items-center justify-center gap-1.5 min-h-[40px] lg:min-h-0 py-2 lg:py-1.5 px-3 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/80 hover:border-dark-outline/60 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-body font-semibold text-dark-on-surface-variant hover:text-dark-on-surface transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Play className="w-3 h-3 fill-current" /> Test Draw
            </button>

            <button
              type="button"
              onClick={onExportText}
              disabled={totalCards === 0}
              className="flex items-center justify-center gap-1.5 min-h-[40px] lg:min-h-0 py-2 lg:py-1.5 px-3 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/80 hover:border-dark-outline/60 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-body font-semibold text-dark-on-surface-variant hover:text-dark-on-surface transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Download className="w-3 h-3" /> Export Text
            </button>
          </div>
        </div>
      </div>

      {/* Tabs: Cards List vs Stats */}
      <div className="flex shrink-0 border-b border-dark-outline-variant/70 bg-dark-surface-container-lowest/50 px-3">
        <button
          type="button"
          onClick={() => setActiveTab('cards')}
          className={`flex items-center gap-1.5 min-h-[44px] lg:min-h-0 py-2 px-3 text-xs font-body font-bold border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
            activeTab === 'cards'
              ? 'border-dark-primary text-dark-primary'
              : 'border-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
          }`}
        >
          <Layers className="w-3.5 h-3.5" /> Cards (<span className="font-arena-mono tabular-nums">{items.length}</span> unique)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('stats')}
          className={`flex items-center gap-1.5 min-h-[44px] lg:min-h-0 py-2 px-3 text-xs font-body font-bold border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
            activeTab === 'stats'
              ? 'border-dark-primary text-dark-primary'
              : 'border-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" /> Stats &amp; Curve
        </button>
      </div>

      {/* Content Area (Scrollable with min-h-0 on desktop, usable min height in short landscape) */}
      <div className="flex-1 min-h-[180px] lg:min-h-0 overflow-y-auto touch-scroll-y custom-scrollbar p-2.5 space-y-1.5">
        {activeTab === 'cards' ? (
          items.length > 0 ? (
            items.map(({ card, count }) => (
              <DeckCardItem
                key={card.id}
                card={card}
                count={count}
                canonicalCount={canonicalCounts.get(getCanonicalCardName(card.name)) ?? count}
                onIncrement={onIncrement}
                onDecrement={onDecrement}
                onRemoveAll={onRemoveAll}
                onInspect={onInspect}
                canAddCard={canAddCard}
              />
            ))
          ) : (
            <div className="flex flex-col items-center justify-center h-48 text-center p-4">
              <Layers className="w-8 h-8 text-dark-outline mb-2" />
              <p className="text-sm font-display font-semibold text-dark-on-surface-variant">Your deck is empty</p>
              <p className="text-xs font-body text-dark-outline mt-1 max-w-[200px]">
                Browse the catalog and click "+ Add" on cards, or select a preset deck above.
              </p>
            </div>
          )
        ) : (
          <div className="space-y-3 p-1">
            <ManaCurve items={items} />
            <CivBreakdown items={items} />
          </div>
        )}
      </div>

      {/* Footer Clear Control */}
      {items.length > 0 && (
        <div className="shrink-0 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] lg:pb-2 border-t border-dark-outline-variant/70 bg-dark-surface-container-lowest/60 flex items-center justify-between px-3">
          <span className="text-[11px] text-dark-outline font-arena-mono tabular-nums">
            {items.reduce((acc, i) => acc + i.count, 0)} total / {items.length} unique
          </span>
          <button
            type="button"
            onClick={onClear}
            className="flex items-center gap-1 min-h-[38px] lg:min-h-0 text-[11px] font-body text-dark-on-surface-variant hover:text-dark-error transition-colors px-2.5 py-1.5 lg:px-2 lg:py-0.5 rounded hover:bg-dark-error-container/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <RotateCcw className="w-3 h-3" /> Clear Deck
          </button>
        </div>
      )}

      {/* Test Draw Simulator Modal */}
      <TestDrawModal
        items={items}
        isOpen={isTestDrawOpen}
        onClose={() => setIsTestDrawOpen(false)}
      />
    </div>
  );
};
