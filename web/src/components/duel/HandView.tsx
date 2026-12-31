import React, { useState, useEffect } from 'react';
import { Sparkles, Swords, Wand2, Eye, X } from 'lucide-react';
import { m, AnimatePresence } from 'motion/react';
import type { CardInstance, CreatureInstance, ManaCardInstance, Phase, PlayerId } from '../../engine/types';
import type { CardDefinition } from '../../types/card';
import { canPayManaCost, getEffectiveManaCost } from '../../engine/mana';
import { getSpellCastRestrictionReason } from '../../engine/continuous';
import { getCardCapabilities } from '../../engine/cardUtils';
import { CardBack } from './CardBack.tsx';

interface HandViewProps {
  hand: CardInstance[];
  owner: PlayerId;
  localSeat?: PlayerId;
  manaZone: ManaCardInstance[];
  battleZone?: CreatureInstance[];
  opponentBattleZone?: CreatureInstance[];
  spellsCastThisTurn?: number;
  isPlayerTurn: boolean;
  phase: Phase;
  manaChargedThisTurn: boolean;
  disableActions?: boolean;
  pendingManaCardInstanceId?: string | null;
  paymentProgressLabel?: string;
  onChargeMana?: (cardInstanceId: string) => void;
  onSummonCreature?: (cardInstanceId: string) => void;
  onCastSpell?: (cardInstanceId: string) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onOpenInspector?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
}

export const HandView: React.FC<HandViewProps> = ({
  hand,
  owner,
  localSeat = 'player',
  manaZone,
  battleZone = [],
  opponentBattleZone = [],
  spellsCastThisTurn = 0,
  isPlayerTurn,
  phase,
  manaChargedThisTurn,
  disableActions = false,
  pendingManaCardInstanceId = null,
  paymentProgressLabel,
  onChargeMana,
  onSummonCreature,
  onCastSpell,
  onInspectCard,
  onOpenInspector,
  onHoverCard
}) => {
  const isOpponent = owner !== localSeat;
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedCardId && !hand.some((c) => c.instanceId === selectedCardId)) {
      setSelectedCardId(null);
    }
  }, [hand, selectedCardId]);

  useEffect(() => {
    setSelectedCardId(null);
  }, [phase, isPlayerTurn]);

  // Opponent Hand: compact right-aligned card backs + mono count matching Stitch
  if (isOpponent) {
    return (
      <div
        role="region"
        data-vfx-id={`hand-${owner}`}
        aria-label={`Opponent hand: ${hand.length} cards`}
        title={`Opponent Hand: ${hand.length} cards`}
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="flex items-center justify-end gap-1 sm:gap-1.5 max-w-full overflow-x-auto touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shrink-0 select-none"
      >
        {hand.slice(0, 10).map((item, idx) => (
          <m.div
            key={item.instanceId || idx}
            layout="position"
            layoutId={item.instanceId ? `card-${item.instanceId}` : undefined}
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="shrink-0"
          >
            <CardBack
              data-vfx-id={`hand-card-${item.instanceId || idx}`}
              variant="compact"
              rotate={false}
              className="h-[var(--arena-opp-hand-h,clamp(24px,3.6dvh,44px))] aspect-[5/7] rounded-sm border-dark-outline-variant/60 shadow-sm"
            />
          </m.div>
        ))}
        {hand.length > 10 && (
          <span className="font-arena-mono text-[10px] text-dark-on-surface-variant">
            +{hand.length - 10}
          </span>
        )}
        <span className="ml-1 font-arena-mono text-[11px] sm:text-xs text-dark-on-surface-variant tabular-nums whitespace-nowrap">
          {hand.length} Hand
        </span>
      </div>
    );
  }

  const hasSpellGateMet = (card: CardDefinition): boolean => {
    const n = getCardCapabilities(card).nameLower;
    if (
      n.includes('moontear') ||
      n.includes('yuluk') ||
      /you can summon this creature only if you have cast a spell this turn/i.test(card.rulesText || '')
    ) {
      return spellsCastThisTurn >= 1;
    }
    return true;
  };

  const selectedItem = selectedCardId ? hand.find((c) => c.instanceId === selectedCardId) ?? null : null;
  const selectedCanPlay = Boolean(
    selectedItem &&
      !disableActions &&
      isPlayerTurn &&
      (phase === 'MAIN' || phase === 'MANA_CHARGE') &&
      hasSpellGateMet(selectedItem.card) &&
      getSpellCastRestrictionReason(selectedItem.card, battleZone, opponentBattleZone) === null &&
      canPayManaCost(manaZone, selectedItem.card, battleZone, opponentBattleZone)
  );
  const selectedCanCharge = Boolean(
    selectedItem && !disableActions && isPlayerTurn && !manaChargedThisTurn && phase === 'MANA_CHARGE'
  );
  const selectedIsCreature = Boolean(selectedItem?.card.type.includes('Creature'));
  const selectedIsSpell = Boolean(selectedItem?.card.type.includes('Spell'));

  // Player Hand: Clean full 5:7 card images centered in the hand dock
  return (
    <div
      data-vfx-id={`hand-${owner}`}
      title={`Your Hand: ${hand.length} cards`}
      className="relative select-none w-full shrink-0 flex flex-col items-center gap-1"
    >
      <m.div
        layoutScroll
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="w-full relative pt-2 pb-1 px-1 overflow-x-auto touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {hand.length === 0 ? (
          <div className="h-[var(--arena-hand-h,clamp(74px,13.4dvh,174px))] flex items-center justify-center text-xs text-dark-on-surface-variant/60 font-arena-mono italic pointer-events-none">
            Hand empty
          </div>
        ) : (
          <div className="mx-auto flex w-max items-end justify-center gap-[clamp(6px,0.7vw,14px)] px-1">
            {hand.map((item) => {
              const card = item.card;
              const isCreature = card.type.includes('Creature');
              const isSpell = card.type.includes('Spell');
              const effectiveCost = getEffectiveManaCost(card, battleZone, opponentBattleZone);
              const affordable = canPayManaCost(manaZone, card, battleZone, opponentBattleZone);
              const canCharge =
                !disableActions &&
                isPlayerTurn &&
                !manaChargedThisTurn &&
                phase === 'MANA_CHARGE';
              const canPlay =
                !disableActions &&
                isPlayerTurn &&
                (phase === 'MAIN' || phase === 'MANA_CHARGE') &&
                hasSpellGateMet(card) &&
                getSpellCastRestrictionReason(card, battleZone, opponentBattleZone) === null &&
                affordable;

              const isPendingPay = pendingManaCardInstanceId === item.instanceId;
              const isSelected = selectedCardId === item.instanceId;
              const imageSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;

              return (
                <m.div
                  key={item.instanceId}
                  layout="position"
                  layoutId={`card-${item.instanceId}`}
                  initial={{ opacity: 0, y: 12, scale: 0.92 }}
                  animate={{ opacity: 1, y: isSelected ? -6 : 0, scale: 1 }}
                  whileHover={{ y: -6 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                  data-vfx-id={`hand-card-${item.instanceId}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${card.name}, cost ${effectiveCost}${canPlay ? ', playable' : canCharge ? ', chargeable as mana' : ''}`}
                  className={`relative flex flex-col items-center shrink-0 group cursor-pointer z-10 hover:z-30 focus-within:z-30 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                    isSelected ? 'z-30' : ''
                  }`}
                  onMouseEnter={() => onHoverCard?.(card)}
                  onMouseLeave={() => onHoverCard?.(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedCardId((prev) => (prev === item.instanceId ? null : item.instanceId));
                      onInspectCard?.(card);
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedCardId((prev) => (prev === item.instanceId ? null : item.instanceId));
                    onInspectCard?.(card);
                  }}
                >
                  {/* Reduced-cost indicator inside top-left corner so it never clips */}
                  {effectiveCost < card.manaCost && (
                    <div
                      className="absolute top-1 left-1 px-1 py-0.5 rounded bg-dark-surface-container-lowest/95 border border-dark-primary text-dark-primary font-arena-mono text-[8px] leading-none shadow z-30 pointer-events-none"
                      title={`Reduced cost ${effectiveCost} (base ${card.manaCost})`}
                    >
                      Cost {effectiveCost}
                    </div>
                  )}

                  {/* Full 5:7 Card Frame scaled fluidly to viewport height (zero permanent digital text clutter) */}
                  <div
                    className={`relative h-[var(--arena-hand-h,clamp(74px,13.4dvh,174px))] aspect-[5/7] rounded-md overflow-hidden shadow-sm transition-colors duration-150 ${
                      isPendingPay
                        ? 'border-2 border-dark-secondary shadow-md animate-pulse'
                        : isSelected
                        ? 'border-2 border-dark-primary shadow-md'
                        : canPlay
                        ? 'border-2 border-dark-primary/80 hover:border-dark-primary shadow-md'
                        : canCharge
                        ? 'border border-dark-secondary/70 hover:border-dark-secondary'
                        : 'border border-dark-outline-variant/60 opacity-90'
                    }`}
                  >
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

                    {/* Paying progress pill when manual mana selection is active */}
                    {isPendingPay && (
                      <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-dark-secondary text-dark-on-secondary font-arena-mono font-semibold text-[8px] shadow z-10 pointer-events-none">
                        {paymentProgressLabel ? `PAY ${paymentProgressLabel}` : 'PAYING'}
                      </div>
                    )}

                    {/* Desktop Hover / Keyboard Focus Quick Actions */}
                    {(canPlay || canCharge) && (
                      <div className="hidden lg:flex absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-dark-surface-container-lowest via-dark-surface-container-lowest/95 to-transparent flex-col gap-1 items-stretch justify-end opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto transition-opacity duration-150 z-20">
                        {canPlay && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isCreature) onSummonCreature?.(item.instanceId);
                              else if (isSpell) onCastSpell?.(item.instanceId);
                            }}
                            className="w-full flex items-center justify-center gap-1 py-1 px-1.5 rounded bg-dark-primary text-dark-on-primary font-label font-semibold text-[10px] shadow transition-opacity hover:opacity-90 cursor-pointer"
                            title={isCreature ? `Summon ${card.name}` : `Cast ${card.name}`}
                          >
                            {isCreature ? <Swords className="w-3 h-3" /> : <Wand2 className="w-3 h-3" />}
                            <span>{isCreature ? 'Summon' : 'Cast'}</span>
                          </button>
                        )}

                        {canCharge && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onChargeMana?.(item.instanceId);
                            }}
                            className="w-full flex items-center justify-center gap-1 py-1 px-1.5 rounded bg-dark-secondary text-dark-on-secondary font-label font-semibold text-[10px] shadow transition-opacity hover:opacity-90 cursor-pointer"
                            title={`Charge ${card.name} into Mana Zone`}
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>+1 Mana</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </m.div>
              );
            })}
          </div>
        )}
      </m.div>

      {/* Mobile / Touch Tap-to-Select Action Bar (always shown when a hand card is tapped so Inspect & status stay reachable) */}
      <AnimatePresence>
        {selectedItem && (
          <m.div
            key="hand-selected-action-bar"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.14 }}
            data-testid="hand-selected-action-bar"
            onClick={(e) => e.stopPropagation()}
            className="lg:hidden w-full max-w-md mx-auto px-2 py-1.5 rounded-md bg-dark-surface-container-low border border-dark-primary/50 shadow-lg flex flex-wrap items-center justify-between gap-1.5 text-xs z-30"
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="font-title font-semibold text-dark-on-surface truncate">
                {selectedItem.card.name}
              </span>
              <span className="font-arena-mono text-[10px] px-1.5 py-0.5 rounded bg-dark-surface-container text-dark-secondary shrink-0 tabular-nums">
                {getEffectiveManaCost(selectedItem.card, battleZone, opponentBattleZone)}
              </span>
              {!selectedCanPlay && !selectedCanCharge && (
                <span className="font-label text-[10px] text-dark-on-surface-variant whitespace-nowrap shrink-0">
                  {!isPlayerTurn
                    ? 'Opp turn'
                    : phase === 'ATTACK'
                    ? 'Attack phase'
                    : manaChargedThisTurn
                    ? 'Need mana'
                    : ''}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {selectedCanPlay && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIsCreature) onSummonCreature?.(selectedItem.instanceId);
                    else if (selectedIsSpell) onCastSpell?.(selectedItem.instanceId);
                  }}
                  className="flex items-center justify-center gap-1 min-h-[40px] px-3 rounded bg-dark-primary text-dark-on-primary font-label font-semibold text-[11px] cursor-pointer"
                >
                  {selectedIsCreature ? <Swords className="w-3.5 h-3.5" /> : <Wand2 className="w-3.5 h-3.5" />}
                  <span>{selectedIsCreature ? 'Summon' : 'Cast'}</span>
                </button>
              )}

              {selectedCanCharge && (
                <button
                  type="button"
                  onClick={() => {
                    onChargeMana?.(selectedItem.instanceId);
                    setSelectedCardId(null);
                  }}
                  className="flex items-center justify-center gap-1 min-h-[40px] px-3 rounded bg-dark-secondary text-dark-on-secondary font-label font-semibold text-[11px] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>+1 Mana</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => (onOpenInspector ?? onInspectCard)?.(selectedItem.card)}
                className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded bg-dark-surface-container text-dark-primary border border-dark-outline-variant/60 cursor-pointer"
                title="Inspect Card"
                aria-label="Inspect Card"
              >
                <Eye className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setSelectedCardId(null)}
                className="inline-flex items-center justify-center min-w-[36px] min-h-[40px] rounded bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/40 cursor-pointer"
                title="Dismiss"
                aria-label="Dismiss card actions"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
};
