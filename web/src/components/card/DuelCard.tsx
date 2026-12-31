import React from 'react';
import { CardDefinition } from '../../types/card';
import { Plus, Minus } from 'lucide-react';

interface Props {
  card: CardDefinition;
  deckCount?: number;
  canonicalCount?: number;
  /**
   * Returns the player's owned copy quantity for this card id. In STANDARD mode
   * the caller passes a function returning `Number.MAX_SAFE_INTEGER` (unlimited)
   * so the card renders and behaves byte-for-byte as before; in GACHA mode it
   * returns the player's owned quantity, surfacing an "owned" badge beside the
   * Add button and blocking adds beyond what the player owns.
   */
  getOwnedCount?: (cardId: string) => number;
  onAdd?: (card: CardDefinition) => void;
  onRemove?: (card: CardDefinition) => void;
  onClick?: (card: CardDefinition) => void;
  compact?: boolean;
}

export const DuelCard: React.FC<Props> = ({
  card,
  deckCount = 0,
  canonicalCount,
  getOwnedCount,
  onAdd,
  onRemove,
  onClick,
  compact = false
}) => {
  const effectiveCanonicalCount = canonicalCount ?? deckCount;
  const isMaxCopies = effectiveCanonicalCount >= 4;
  const hasMixedPrintings = effectiveCanonicalCount > deckCount;
  // Resolve owned quantity per card. STANDARD mode passes `Number.MAX_SAFE_INTEGER`
  // (unlimited); GACHA mode passes the player's owned count. An add is blocked
  // once the player would exceed what they own (in addition to the 4-copy limit).
  const ownedCount = getOwnedCount ? getOwnedCount(card.id) : 0;
  const isUnlimitedOwned = ownedCount >= Number.MAX_SAFE_INTEGER;
  const canAdd = effectiveCanonicalCount < 4 && (isUnlimitedOwned || ownedCount > deckCount);
  const showsOwnedCount = !isUnlimitedOwned && ownedCount > 0;
  const imageSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;
  const isMultiCiv = Boolean(card.isMultiCiv || card.civilizations.length > 1);
  const isEvolution = Boolean(card.isEvolution || card.type === 'Evolution Creature');

  return (
    <div
      className={`group relative flex flex-col items-center justify-between transition-all duration-200 select-none ${
        compact ? 'w-full max-w-[144px]' : 'w-full max-w-[192px] sm:w-52 sm:max-w-none'
      }`}
    >
      {/* Authentic Physical Card Image */}
      <button
        type="button"
        onClick={() => onClick?.(card)}
        aria-label={`Inspect ${card.name}`}
        className={`relative block w-full text-left aspect-[491/682] rounded-xl overflow-hidden shadow-lg shadow-dark-surface-container-lowest/80 group-hover:shadow-xl group-hover:-translate-y-1 transition-all duration-200 bg-dark-surface-container-lowest cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/80 ${
          deckCount > 0
            ? 'ring-1 ring-dark-secondary/70 border border-dark-secondary/50'
            : isMultiCiv
              ? 'p-[2px] bg-gradient-to-br from-civ-light via-civ-nature to-civ-water'
              : 'border border-dark-outline-variant/80 group-hover:border-dark-primary/70'
        }`}
      >
        <div className="relative w-full h-full rounded-[10px] overflow-hidden bg-dark-surface-container-lowest">
          <img
            src={imageSrc}
            alt={card.name}
            loading="lazy"
            className="w-full h-full object-contain"
            onError={(e) => {
              const target = e.target as HTMLImageElement;
              if (card.imageUrl && target.src !== card.imageUrl) {
                target.src = card.imageUrl;
              }
            }}
          />

          {/* Evolution Badge in Top-Left */}
          {isEvolution && (
            <div
              className="absolute top-2 left-2 z-10 bg-dark-secondary text-dark-on-secondary font-display font-bold text-[10px] tracking-wider px-1.5 py-0.5 rounded shadow-md border border-dark-on-secondary-container/40"
              title="Evolution Creature"
            >
              EVO
            </div>
          )}

          {/* In-Deck Count Overlay Badge in Top-Right */}
          {(deckCount > 0 || hasMixedPrintings) && (
            <div
              className={`absolute top-2 right-2 z-10 font-arena-mono tabular-nums font-bold text-xs px-2 py-0.5 rounded shadow-md backdrop-blur-md ${
                effectiveCanonicalCount > 4
                  ? 'bg-dark-error-container/90 text-dark-error border border-dark-error'
                  : isMaxCopies
                    ? 'bg-dark-secondary-container/90 text-dark-on-secondary-container border border-dark-secondary'
                    : 'bg-dark-surface-container-lowest/90 text-dark-primary border border-dark-primary/80'
              }`}
              title={
                hasMixedPrintings
                  ? `${deckCount} of this printing (${effectiveCanonicalCount}/4 total across printings)`
                  : `${deckCount} in deck`
              }
            >
              {hasMixedPrintings ? `x${deckCount} · ${effectiveCanonicalCount}/4` : `x${deckCount}`}
            </div>
          )}

          {/* Card Set Badge in Bottom-Right */}
          {card.set && (
            <div className="absolute bottom-2 right-2 z-10 bg-dark-surface-container-lowest/90 backdrop-blur-sm border border-dark-outline-variant/80 text-dark-on-surface-variant font-arena-mono tabular-nums text-[9px] px-1.5 py-0.5 rounded shadow-sm">
              {card.set}
            </div>
          )}
        </div>
      </button>

      {/* Sleek Deck Controls Underneath Card */}
      {!compact && (
        <div className="w-full mt-2" onClick={(e) => e.stopPropagation()}>
          {deckCount === 0 && isMaxCopies ? (
            /* Cap reached via other set printing(s) */
            <button
              type="button"
              disabled
              aria-label={`Max 4 copies of ${card.name} already in deck`}
              className={`w-full flex items-center justify-center min-h-[40px] sm:min-h-0 py-2 sm:py-1 px-2 sm:px-3 rounded-lg font-arena-mono tabular-nums font-bold text-xs border shadow-sm select-none cursor-not-allowed opacity-85 ${
                effectiveCanonicalCount > 4
                  ? 'bg-dark-error-container/45 border-dark-error/60 text-dark-error'
                  : 'bg-dark-surface-container-low border-dark-secondary/45 text-dark-secondary'
              }`}
              title={`0 of this printing, ${effectiveCanonicalCount}/4 copies of ${card.name} in deck`}
            >
              MAX ({effectiveCanonicalCount}/4 Name)
            </button>
          ) : deckCount === 0 ? (
            /* 1. Not in deck yet (or partial copies in other printings): '+ Add to Deck' */
            showsOwnedCount ? (
              /* GACHA mode: stack on narrow mobile so button & owned badge never crowd */
              <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-1.5">
                {showsOwnedCount && (
                  <span
                    className="self-center sm:self-auto text-[11px] font-arena-mono tabular-nums font-bold text-dark-on-surface-variant bg-dark-surface-container-low border border-dark-outline-variant/70 px-1.5 py-0.5 rounded shrink-0"
                    title={`You own ${ownedCount} copies of ${card.name}`}
                  >
                    {ownedCount} owned
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onAdd?.(card)}
                  disabled={!canAdd}
                  className={`w-full flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 py-2 sm:py-1 px-2.5 sm:px-3 rounded-lg font-body font-semibold text-xs bg-dark-surface-container-low text-dark-on-surface-variant border border-dark-outline-variant/80 shadow-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                    canAdd
                      ? 'hover:bg-dark-primary hover:text-dark-on-primary hover:border-dark-primary'
                      : 'opacity-50 cursor-not-allowed'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  {hasMixedPrintings ? `Add (${effectiveCanonicalCount}/4)` : 'Add to Deck'}
                </button>
              </div>
            ) : (
              /* STANDARD mode: bare button with comfortable mobile touch target */
              <button
                type="button"
                onClick={() => onAdd?.(card)}
                className="w-full flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 py-2 sm:py-1 px-2.5 sm:px-3 rounded-lg font-body font-semibold text-xs bg-dark-surface-container-low hover:bg-dark-primary hover:text-dark-on-primary text-dark-on-surface-variant border border-dark-outline-variant/80 hover:border-dark-primary transition-all shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                {hasMixedPrintings ? `Add (${effectiveCanonicalCount}/4)` : 'Add to Deck'}
              </button>
            )
          ) : isMaxCopies ? (
            /* 2. Reached MAX permitted copies (4 across printings): Sleek brass/error controller */
            <div
              className={`flex items-center justify-between w-full bg-dark-surface-container-low border rounded-lg p-0.5 shadow-sm ${
                effectiveCanonicalCount > 4 ? 'border-dark-error/60' : 'border-dark-secondary/45'
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove?.(card);
                }}
                aria-label={`Remove 1 copy of ${card.name}`}
                className="flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 sm:p-1 rounded bg-dark-surface-container-high hover:bg-dark-error-container/50 hover:text-dark-error text-dark-on-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                title="Remove 1 copy"
              >
                <Minus className="w-4 h-4 sm:w-3 sm:h-3" />
              </button>
              <span
                className={`font-arena-mono tabular-nums font-bold text-xs px-2 flex-1 text-center select-none ${
                  effectiveCanonicalCount > 4 ? 'text-dark-error' : 'text-dark-secondary'
                }`}
                title={
                  hasMixedPrintings
                    ? `${deckCount} of this printing (${effectiveCanonicalCount}/4 total across printings)`
                    : 'Max 4 copies reached'
                }
              >
                {hasMixedPrintings
                  ? `${deckCount} (${effectiveCanonicalCount}/4)`
                  : `MAX (${effectiveCanonicalCount})`}
              </span>
            </div>
          ) : (
            /* 3. Already added (1 to 3 canonical copies): Sleek segmented Obsidian controller */
            <div className="space-y-1 sm:space-y-0">
              {showsOwnedCount && (
                <div className="flex sm:hidden justify-center">
                  <span
                    className="text-[10px] font-arena-mono tabular-nums font-bold text-dark-on-surface-variant bg-dark-surface-container border border-dark-outline-variant/70 px-1.5 py-0.5 rounded"
                    title={`You own ${ownedCount} copies of ${card.name}`}
                  >
                    {ownedCount} owned
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between w-full bg-dark-surface-container-low border border-dark-primary/45 rounded-lg p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove?.(card);
                  }}
                  aria-label={`Remove 1 copy of ${card.name}`}
                  className="flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 sm:p-1 rounded bg-dark-surface-container-high hover:bg-dark-error-container/50 hover:text-dark-error text-dark-on-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  title="Remove 1 copy"
                >
                  <Minus className="w-4 h-4 sm:w-3 sm:h-3" />
                </button>

                <span
                  onClick={() => onAdd?.(card)}
                  className="font-arena-mono tabular-nums font-bold text-xs text-dark-primary hover:text-dark-on-primary-container px-1 sm:px-2 flex-1 text-center select-none cursor-pointer transition-colors"
                  title="Click to add copy"
                >
                  <span className="sm:hidden">
                    {hasMixedPrintings ? `${deckCount} (${effectiveCanonicalCount}/4)` : `${deckCount}/4`}
                  </span>
                  <span className="hidden sm:inline">
                    {hasMixedPrintings ? `${deckCount} (${effectiveCanonicalCount}/4)` : `${deckCount} in deck`}
                  </span>
                </span>

                {showsOwnedCount && (
                  <span
                    className="hidden sm:inline text-[11px] font-arena-mono tabular-nums font-bold text-dark-on-surface-variant bg-dark-surface-container border border-dark-outline-variant/70 px-1.5 py-0.5 rounded shrink-0"
                    title={`You own ${ownedCount} copies of ${card.name}`}
                  >
                    {ownedCount} owned
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdd?.(card);
                  }}
                  disabled={!canAdd}
                  aria-label={`Add another copy of ${card.name}`}
                  className={`flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 sm:p-1 rounded bg-dark-primary hover:brightness-110 text-dark-on-primary transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                    showsOwnedCount && !canAdd ? 'opacity-40 cursor-not-allowed' : ''
                  }`}
                  title={canAdd ? 'Add another copy' : `Cannot add: you only own ${ownedCount} of ${card.name}`}
                >
                  <Plus className="w-4 h-4 sm:w-3 sm:h-3" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
