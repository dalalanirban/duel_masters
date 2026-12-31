import React, { useEffect } from 'react';
import type { CardDefinition, SetDefinition } from '../../types/card';
import { getRegisteredCardCatalog } from '../../data/cardCatalogCore';
import { X, Plus, Minus, Info, Sparkles } from 'lucide-react';

interface Props {
  card: CardDefinition | null;
  deckCount: number;
  canonicalCount?: number;
  /**
   * Returns the player's owned copy quantity for a card id. In STANDARD mode
   * the caller passes a function returning `Number.MAX_SAFE_INTEGER` (unlimited)
   * so the modal renders and behaves byte-for-byte as before; in GACHA mode it
   * reflects the player's collection, gating how many copies may be added.
   */
  getOwnedCount?: (cardId: string) => number;
  sets?: SetDefinition[];
  onClose: () => void;
  onAdd: (card: CardDefinition) => void;
  onRemove: (card: CardDefinition) => void;
}

export const CardModal: React.FC<Props> = ({
  card,
  deckCount,
  canonicalCount,
  getOwnedCount,
  sets,
  onClose,
  onAdd,
  onRemove
}) => {
  useEffect(() => {
    if (!card) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [card, onClose]);

  if (!card) return null;

  const effectiveCanonicalCount = canonicalCount ?? deckCount;
  // Resolve owned quantity once per modal render. STANDARD mode passes
  // `Number.MAX_SAFE_INTEGER` (unlimited); GACHA mode passes the owned count.
  const ownedCount = getOwnedCount ? getOwnedCount(card.id) : 0;
  const isUnlimitedOwned = ownedCount >= Number.MAX_SAFE_INTEGER;
  const canAdd = effectiveCanonicalCount < 4 && (isUnlimitedOwned || ownedCount > deckCount);
  const showsOwnedCount = !isUnlimitedOwned && ownedCount > 0;

  const availableSets = sets ?? getRegisteredCardCatalog()?.sets ?? [];
  const imageSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;
  const setDef = availableSets.find(s => s.code === card.set || s.id === card.set);
  const isEvolution = Boolean(card.isEvolution || card.type === 'Evolution Creature');
  const isMultiCiv = Boolean(card.isMultiCiv || card.civilizations.length > 1);

  // Determine evolution requirement text
  const evoMatch = card.rulesText.match(/Evolution[—\-]([^\n\.]+)/i);
  const evoRequirement = (card.evolutionRaces && card.evolutionRaces.length > 0)
    ? `Put on one of your ${card.evolutionRaces.join(' or ')}.`
    : evoMatch
      ? `${evoMatch[1].trim()}.`
      : (card.races && card.races.length > 0)
        ? `Put on one of your ${card.races.join(' or ')}.`
        : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center safe-p-modal sm:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="card-modal-title"
        className="relative flex flex-col max-w-3xl w-full max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] md:max-h-[90vh] bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl shadow-2xl overflow-hidden md:p-6 md:flex-row md:gap-6 md:overflow-y-auto custom-scrollbar"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Sticky Header */}
        <div className="md:hidden shrink-0 flex items-center justify-between gap-2 px-4 py-2 border-b border-dark-outline-variant/70 bg-dark-surface-container-low">
          <div className="min-w-0">
            <span className="block font-arena-mono text-[10px] text-dark-secondary font-bold">
              {card.id} · {card.set}
            </span>
            <h2 className="font-display font-bold text-sm text-dark-on-surface truncate">
              {card.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close card details"
            className="flex items-center justify-center min-w-[44px] min-h-[44px] rounded-full bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Desktop Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close card details"
          className="hidden md:flex absolute top-4 right-4 p-1.5 rounded-full bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors z-10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Scrollable Content Wrapper (stacks cleanly on mobile, dissolves via md:contents on desktop) */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 md:p-0 flex flex-col gap-4 md:contents">
          {/* Full Physical Card Image Scan */}
          <div className="flex justify-center items-center shrink-0">
            <div className="w-44 sm:w-56 md:w-72 aspect-[491/682] rounded-xl overflow-hidden shadow-2xl border-2 border-dark-outline-variant bg-dark-surface-container-lowest">
              <img
                src={imageSrc}
                alt={card.name}
                className="w-full h-full object-contain"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  if (card.imageUrl && target.src !== card.imageUrl) {
                    target.src = card.imageUrl;
                  }
                }}
              />
            </div>
          </div>

          {/* Extended Details & Lore Panel */}
          <div className="flex-1 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="text-xs font-arena-mono tabular-nums px-2 py-0.5 rounded bg-dark-surface-container-lowest text-dark-secondary border border-dark-outline-variant font-bold">
                  {card.id}
                </span>
                <span className="text-xs text-dark-on-surface-variant font-body font-medium bg-dark-surface-container px-2 py-0.5 rounded border border-dark-outline-variant/70">
                  Set: <strong className="text-dark-secondary font-arena-mono">{card.set}</strong>{setDef ? ` (${setDef.name})` : ''} · <span className="font-arena-mono tabular-nums">#{card.collectorNumber}</span>
                </span>
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/70">
                  {card.rarity}
                </span>
              </div>

              <h2 id="card-modal-title" className="text-xl md:text-2xl font-display font-bold text-dark-on-surface tracking-tight">
                {card.name}
              </h2>

            <div className="flex flex-wrap gap-2 mt-2.5 text-xs font-body">
              <span className="px-2.5 py-1 rounded-lg bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/70">
                Type: <strong className="text-dark-on-surface">{card.type}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/70">
                Civilization: <strong className="text-dark-secondary">{card.civilizations.join(', ')}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/70">
                Mana Cost: <strong className="text-dark-primary font-arena-mono tabular-nums">{card.manaCost}</strong>
              </span>
              {card.power !== null && (
                <span className="px-2.5 py-1 rounded-lg bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/70">
                  Power: <strong className="text-dark-secondary font-arena-mono tabular-nums">{card.power}</strong>
                  {card.powerAttackerBonus > 0 && (
                    <span className="text-dark-tertiary font-arena-mono tabular-nums font-semibold ml-1">+{card.powerAttackerBonus}</span>
                  )}
                </span>
              )}
              {card.races.length > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/70 italic">
                  {card.races.join(' / ')}
                </span>
              )}
            </div>

            {/* Mechanic Badges */}
            {(isEvolution || card.isSurvivor || card.isCharger || isMultiCiv || card.isShieldTrigger || card.isBlocker || card.isSlayer || card.isSpeedAttacker || card.breakerCount >= 2) && (
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {isEvolution && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-dark-secondary-container/25 text-dark-secondary border border-dark-secondary/45">
                    ⚡ Evolution Creature
                  </span>
                )}
                {card.isSurvivor && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-civ-nature/20 text-emerald-300 border border-civ-nature/50">
                    👥 Survivor
                  </span>
                )}
                {card.isCharger && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-dark-primary-container/30 text-dark-primary border border-dark-primary/45">
                    🔋 Charger
                  </span>
                )}
                {isMultiCiv && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-gradient-to-r from-civ-light/20 to-civ-water/20 text-dark-on-surface border border-dark-secondary/45">
                    🌐 Multi-Civilization
                  </span>
                )}
                {card.isShieldTrigger && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-civ-light/15 text-amber-300 border border-civ-light/45">
                    ⚡ Shield Trigger
                  </span>
                )}
                {card.isBlocker && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-civ-water/15 text-sky-300 border border-civ-water/45">
                    🛡 Blocker
                  </span>
                )}
                {card.isSlayer && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-civ-darkness/20 text-violet-300 border border-civ-darkness/50">
                    ☠ Slayer
                  </span>
                )}
                {card.isSpeedAttacker && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-civ-fire/20 text-orange-300 border border-civ-fire/50">
                    💨 Speed Attacker
                  </span>
                )}
                {card.breakerCount >= 2 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-dark-error-container/35 text-dark-error border border-dark-error/45">
                    ⚔ {card.breakerCount}x Breaker
                  </span>
                )}
              </div>
            )}

            {/* Evolution Requirement Callout */}
            {isEvolution && evoRequirement && (
              <div className="mt-2.5 flex items-center gap-2 p-2.5 rounded-xl bg-dark-secondary-container/20 border border-dark-secondary/40 text-xs text-dark-on-secondary-container">
                <span className="font-bold uppercase tracking-wider text-[10px] px-1.5 py-0.5 rounded bg-dark-secondary-container/35 border border-dark-secondary/45 text-dark-secondary whitespace-nowrap">
                  Evolution Requirement
                </span>
                <span>{evoRequirement}</span>
              </div>
            )}
          </div>

          {/* Rules & Effects */}
          <div className="p-3.5 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/70 text-sm font-body leading-relaxed text-dark-on-surface">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-dark-on-surface-variant mb-1.5">
              <Info className="w-3.5 h-3.5 text-dark-primary" /> Rules & Abilities
            </h4>
            <p className="whitespace-pre-line">{card.rulesText || 'None (Vanilla creature).'}</p>
          </div>

          {/* Flavor Text / Lore */}
          {card.flavorText && (
            <div className="p-3 rounded-xl bg-dark-surface-container-lowest/70 border border-dark-outline-variant/50 text-xs italic font-body text-dark-on-surface-variant leading-relaxed">
              <span className="flex items-center gap-1 not-italic font-bold text-[10px] uppercase text-dark-outline mb-1">
                <Sparkles className="w-3 h-3 text-dark-secondary" /> Flavor Quote
              </span>
              "{card.flavorText.trim().replace(/^"+|"+$/g, '')}"
            </div>
          )}

          {/* Illustrator */}
          {card.illustrator && (
            <p className="text-[11px] font-body text-dark-outline">
              Illustrator: <span className="text-dark-on-surface-variant">{card.illustrator}</span>
            </p>
          )}

            {/* Desktop Deck Builder Controls in Modal */}
            <div className="hidden md:flex pt-3 border-t border-dark-outline-variant/70 flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-body text-dark-on-surface-variant shrink-0">In Active Deck:</span>
                <span
                  className={`text-sm font-bold font-arena-mono tabular-nums ${
                    effectiveCanonicalCount > 4 ? 'text-dark-error' : 'text-dark-secondary'
                  }`}
                >
                  {effectiveCanonicalCount > deckCount
                    ? `${deckCount} (${effectiveCanonicalCount} / 4 across printings)`
                    : `${deckCount} / 4`}
                </span>
                {showsOwnedCount && (
                  <span
                    className="text-xs font-arena-mono tabular-nums font-bold text-dark-on-surface-variant bg-dark-surface-container px-2 py-0.5 rounded border border-dark-outline-variant/70 shrink-0"
                    title={`You own ${ownedCount} copies of ${card.name}`}
                  >
                    {ownedCount} owned
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onRemove(card)}
                  disabled={deckCount <= 0}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/70 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-dark-on-surface transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Minus className="w-3.5 h-3.5 shrink-0" /> Remove
                </button>

                <button
                  type="button"
                  onClick={() => onAdd(card)}
                  disabled={!canAdd}
                  className="flex items-center gap-1 px-4 py-1.5 rounded-lg bg-dark-primary hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-dark-on-primary transition-all shadow-md cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" /> Add to Deck
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Sticky Action Footer */}
        <div className="md:hidden shrink-0 border-t border-dark-outline-variant/70 bg-dark-surface-container-low px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-body text-dark-on-surface-variant shrink-0">In Active Deck:</span>
              <span
                className={`font-bold font-arena-mono tabular-nums truncate ${
                  effectiveCanonicalCount > 4 ? 'text-dark-error' : 'text-dark-secondary'
                }`}
              >
                {effectiveCanonicalCount > deckCount
                  ? `${deckCount} (${effectiveCanonicalCount}/4)`
                  : `${deckCount} / 4`}
              </span>
            </div>
            {showsOwnedCount && (
              <span className="text-[11px] font-arena-mono tabular-nums font-bold text-dark-on-surface-variant bg-dark-surface-container px-2 py-0.5 rounded border border-dark-outline-variant/70 shrink-0">
                {ownedCount} owned
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onRemove(card)}
              disabled={deckCount <= 0}
              className="flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/70 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-dark-on-surface transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Minus className="w-4 h-4 shrink-0" /> Remove
            </button>
            <button
              type="button"
              onClick={() => onAdd(card)}
              disabled={!canAdd}
              className="flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-dark-primary hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-dark-on-primary transition-all shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Plus className="w-4 h-4 shrink-0" /> Add to Deck
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
