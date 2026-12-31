import React from 'react';
import { CardDefinition } from '../../types/card';
import { CivilizationIcon } from '../card/CivilizationIcon';
import { Plus, Minus, Trash2 } from 'lucide-react';

interface Props {
  card: CardDefinition;
  count: number;
  canonicalCount?: number;
  onIncrement: (card: CardDefinition) => void;
  onDecrement: (card: CardDefinition) => void;
  onRemoveAll: (card: CardDefinition) => void;
  onInspect: (card: CardDefinition) => void;
  canAddCard?: (card: CardDefinition) => boolean;
}

const CIV_BORDER: Record<string, string> = {
  Light: 'border-l-civ-light bg-civ-light/10 hover:bg-civ-light/20 border-l-[3px]',
  Water: 'border-l-civ-water bg-civ-water/10 hover:bg-civ-water/20 border-l-[3px]',
  Darkness: 'border-l-civ-darkness bg-civ-darkness/15 hover:bg-civ-darkness/25 border-l-[3px]',
  Fire: 'border-l-civ-fire bg-civ-fire/15 hover:bg-civ-fire/25 border-l-[3px]',
  Nature: 'border-l-civ-nature bg-civ-nature/15 hover:bg-civ-nature/25 border-l-[3px]'
};

export const DeckCardItem: React.FC<Props> = ({
  card,
  count,
  canonicalCount,
  onIncrement,
  onDecrement,
  onRemoveAll,
  onInspect,
  canAddCard
}) => {
  const effectiveCanonicalCount = canonicalCount ?? count;
  const hasMixedPrintings = effectiveCanonicalCount > count;
  const isOverLimit = effectiveCanonicalCount > 4;
  const isAddDisabled = canAddCard ? !canAddCard(card) : false;
  const primaryCiv = card.civilizations[0] || 'Fire';
  const borderClass = CIV_BORDER[primaryCiv] || CIV_BORDER.Fire;

  return (
    <div
      onClick={() => onInspect(card)}
      className={`group flex items-center justify-between py-1.5 px-2.5 rounded-lg border-y border-r border-dark-outline-variant/80 ${borderClass} transition-all cursor-pointer select-none hover:border-dark-outline/60`}
    >
      {/* Left: Mana orb, Civ Icon, Name & Badges */}
      <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
        {/* Mana Cost Orb */}
        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-dark-surface-container-lowest border border-dark-outline-variant font-arena-mono tabular-nums font-bold text-[11px] text-dark-primary shrink-0 shadow-sm">
          {card.manaCost}
        </div>

        <CivilizationIcon civilization={primaryCiv} className="w-3.5 h-3.5 shrink-0" />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-display text-xs font-semibold text-dark-on-surface truncate group-hover:text-dark-primary transition-colors">
              {card.name}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-body text-dark-on-surface-variant">
            <span>{card.type}</span>
            {card.power !== null && (
              <span className="text-dark-secondary font-arena-mono tabular-nums font-medium">{card.power}</span>
            )}
            {card.isShieldTrigger && (
              <span className="text-amber-300 font-bold uppercase text-[9px] bg-civ-light/15 border border-civ-light/45 px-1 rounded">
                ST
              </span>
            )}
            {card.isBlocker && (
              <span className="text-sky-300 font-bold uppercase text-[9px] bg-civ-water/15 border border-civ-water/45 px-1 rounded">
                Blocker
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Quantity controls */}
      <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
        <span
          className={`text-xs font-arena-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-dark-surface-container-lowest border mr-0.5 ${
            isOverLimit
              ? 'text-dark-error border-dark-error/60'
              : 'text-dark-secondary border-dark-outline-variant/80'
          }`}
          title={
            hasMixedPrintings
              ? `${count}x ${card.set} (${effectiveCanonicalCount}/4 across printings)`
              : `${count}x in deck`
          }
        >
          {hasMixedPrintings ? `x${count} (${effectiveCanonicalCount}/4)` : `x${count}`}
        </span>

        <button
          type="button"
          onClick={() => onDecrement(card)}
          aria-label={`Remove 1 copy of ${card.name}`}
          className="flex items-center justify-center min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 lg:p-1 rounded bg-dark-surface-container-high hover:bg-dark-surface-container-highest hover:text-dark-on-surface text-dark-on-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          title="Remove 1 copy"
        >
          <Minus className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
        </button>

        <button
          type="button"
          onClick={() => onIncrement(card)}
          disabled={effectiveCanonicalCount >= 4 || isAddDisabled}
          aria-label={`Add 1 copy of ${card.name}`}
          className="flex items-center justify-center min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 lg:p-1 rounded bg-dark-surface-container-high hover:bg-dark-primary hover:text-dark-on-primary disabled:opacity-30 disabled:cursor-not-allowed text-dark-on-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          title={
            isAddDisabled
              ? 'Card not in your Gacha collection'
              : effectiveCanonicalCount >= 4
                ? `Max 4 copies per card name allowed (${effectiveCanonicalCount}/4 across printings)`
                : 'Add 1 copy'
          }
        >
          <Plus className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
        </button>

        <button
          type="button"
          onClick={() => onRemoveAll(card)}
          aria-label={`Remove all copies of ${card.name}`}
          className="flex items-center justify-center min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 lg:p-1 rounded hover:bg-dark-error-container/35 text-dark-outline hover:text-dark-error transition-colors lg:ml-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          title="Remove all copies from deck"
        >
          <Trash2 className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
        </button>
      </div>
    </div>
  );
};
