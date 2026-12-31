import React, { useRef, useEffect, useState } from 'react';
import { Undo2, ChevronDown, ChevronUp } from 'lucide-react';
import { m } from 'motion/react';
import type { ManaCardInstance, Phase, PlayerId } from '../../engine/types';
import type { CardDefinition } from '../../types/card';
import { getCivBorderClass } from './AbilityBadges.tsx';

export interface ManaZoneViewProps {
  manaZone: ManaCardInstance[];
  owner: PlayerId;
  localSeat?: PlayerId;
  phase?: Phase;
  isPlayerTurn?: boolean;
  manaChargedThisTurn?: boolean;
  onInspectCard?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
  onToggleManaTap?: (cardInstanceId: string, forceTapped?: boolean) => void;
  manaPaymentMode?: boolean;
  selectedPaymentManaIds?: string[];
  onTogglePaymentMana?: (cardInstanceId: string, forceSelected?: boolean) => void;
  canUndoMana?: boolean;
  onUndoMana?: () => void;
  compact?: boolean;
  className?: string;
}

export const ManaZoneView: React.FC<ManaZoneViewProps> = ({
  manaZone,
  owner,
  localSeat = 'player',
  phase = 'MANA_CHARGE',
  isPlayerTurn = true,
  manaChargedThisTurn = false,
  onInspectCard,
  onHoverCard,
  onToggleManaTap,
  manaPaymentMode = false,
  selectedPaymentManaIds = [],
  onTogglePaymentMana,
  canUndoMana = false,
  onUndoMana,
  className = ''
}) => {
  const isOpponent = owner !== localSeat;
  const selectedPaymentSet = new Set(selectedPaymentManaIds);
  const untappedMana = manaZone.filter((mCard) =>
    manaPaymentMode && !isOpponent
      ? !mCard.isSpent && !selectedPaymentSet.has(mCard.instanceId)
      : !mCard.isTapped
  );
  const untappedCount = untappedMana.length;
  const totalCount = manaZone.length;

  const shouldAutoExpandMobile =
    !isOpponent &&
    (manaPaymentMode || (isPlayerTurn && phase === 'MANA_CHARGE' && !manaChargedThisTurn));

  const [manualMobileToggle, setManualMobileToggle] = useState<boolean | null>(null);

  useEffect(() => {
    setManualMobileToggle(null);
  }, [phase, isPlayerTurn, manaPaymentMode, manaChargedThisTurn]);

  const isMobileExpanded = manualMobileToggle !== null ? manualMobileToggle : shouldAutoExpandMobile;

  const isDraggingRef = useRef(false);
  const targetTapRef = useRef<boolean>(true);
  const dragVisitedRef = useRef<Set<string>>(new Set());
  const touchStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const handleGlobalPointerUp = () => {
      isDraggingRef.current = false;
      dragVisitedRef.current.clear();
    };
    window.addEventListener('pointerup', handleGlobalPointerUp);
    window.addEventListener('pointercancel', handleGlobalPointerUp);
    window.addEventListener('mouseup', handleGlobalPointerUp);
    window.addEventListener('blur', handleGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      window.removeEventListener('pointercancel', handleGlobalPointerUp);
      window.removeEventListener('mouseup', handleGlobalPointerUp);
      window.removeEventListener('blur', handleGlobalPointerUp);
    };
  }, []);

  // Fluid mana card dimensions derived from viewport height (larger minimum on touch viewports)
  const cardSizeClass = isOpponent
    ? 'h-[max(34px,var(--arena-opp-mana-h,34px))] lg:h-[var(--arena-opp-mana-h,clamp(26px,4.4dvh,54px))] aspect-[5/7]'
    : 'h-[max(44px,var(--arena-player-mana-h,44px))] lg:h-[var(--arena-player-mana-h,clamp(38px,6.2dvh,80px))] aspect-[5/7]';
  const slotSizeClass = isOpponent
    ? 'h-[max(34px,var(--arena-opp-mana-h,34px))] min-w-[calc(max(34px,var(--arena-opp-mana-h,34px))*0.72)] lg:h-[var(--arena-opp-mana-h,clamp(26px,4.4dvh,54px))] lg:min-w-[calc(var(--arena-opp-mana-h,40px)*0.72)]'
    : 'h-[max(44px,var(--arena-player-mana-h,44px))] min-w-[calc(max(44px,var(--arena-player-mana-h,44px))*0.72)] lg:h-[var(--arena-player-mana-h,clamp(38px,6.2dvh,80px))] lg:min-w-[calc(var(--arena-player-mana-h,56px)*0.72)]';

  if (totalCount === 0) {
    return (
      <div
        data-vfx-id={`mana-zone-${owner}`}
        title={`${isOpponent ? "Opponent's" : 'Your'} Mana: 0/0`}
        className={`relative h-8 px-3 bg-dark-surface-container/60 flex items-center justify-between select-none shrink-0 ${className}`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 h-[1.5px] bg-gradient-to-r from-transparent via-dark-outline to-transparent ${
            isOpponent ? 'bottom-0' : 'top-0'
          }`}
        />
        <span className="font-label text-[10px] tracking-wider uppercase text-dark-on-surface-variant/60">
          {isOpponent ? 'Opponent Mana' : 'Mana Zone'}
        </span>
        <span className="font-arena-mono text-[11px] text-dark-on-surface-variant tabular-nums">
          {isOpponent ? '0/0 Mana' : '0/0 Ready'}
        </span>
      </div>
    );
  }

  const isPlayerPaymentMode = manaPaymentMode && !isOpponent;
  const activeToggleHandler = isPlayerPaymentMode ? onTogglePaymentMana : onToggleManaTap;

  const applyDragToggleIfUnvisited = (instanceId: string) => {
    if (isOpponent || !activeToggleHandler || !isDraggingRef.current) return;
    if (dragVisitedRef.current.has(instanceId)) return;
    const targetCard = manaZone.find((c) => c.instanceId === instanceId);
    if (!targetCard || Boolean(targetCard.isSpent)) return;
    dragVisitedRef.current.add(instanceId);
    activeToggleHandler(instanceId, targetTapRef.current);
  };

  return (
    <div
      data-vfx-id={`mana-zone-${owner}`}
      data-mana-expanded={isMobileExpanded ? 'true' : 'false'}
      title={`${isOpponent ? "Opponent's" : 'Your'} Mana: ${untappedCount}/${totalCount}`}
      onDragStart={(e) => e.preventDefault()}
      className={`relative bg-dark-surface-container/60 flex flex-col select-none shrink-0 transition-colors ${
        isPlayerPaymentMode ? 'ring-1 ring-dark-secondary bg-dark-secondary-container/20' : ''
      } ${className}`}
    >
      {/* Fading Horizontal Gradient Divider (bottom for opponent, top for player) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 h-[1.5px] bg-gradient-to-r from-transparent via-dark-outline to-transparent ${
          isOpponent ? 'bottom-0' : 'top-0'
        }`}
      />

      {/* Mobile Summary & Toggle */}
      <div className="lg:hidden flex items-center justify-between gap-2 px-2 py-0.5 min-h-[38px]">
        <button
          type="button"
          onClick={() => setManualMobileToggle((prev) => (prev !== null ? !prev : !isMobileExpanded))}
          data-testid={`mana-collapse-toggle-${owner}`}
          className="flex items-center gap-1.5 min-h-[36px] px-1.5 rounded text-[11px] font-arena-mono text-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
        >
          <span className="font-label text-[10px] uppercase text-dark-on-surface-variant">
            {isOpponent ? 'Opp Mana' : 'Mana'}
          </span>
          <span className="tabular-nums">
            {untappedCount}/{totalCount}
          </span>
          {isMobileExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {canUndoMana && !isOpponent && (
          <button
            type="button"
            onClick={onUndoMana}
            title="Undo mana charge"
            className="flex items-center gap-1 min-h-[34px] px-2.5 rounded bg-dark-surface-container-high border border-dark-secondary/50 text-dark-secondary font-arena-mono text-[10px] cursor-pointer"
          >
            <Undo2 className="w-3 h-3" />
            <span>Undo</span>
          </button>
        )}
      </div>

      {/* Mana Cards Row */}
      <div
        className={`${
          isMobileExpanded ? 'flex' : 'hidden lg:flex'
        } ${isOpponent ? 'items-start pt-0.5 pb-1.5 lg:pt-0' : 'items-end pt-1.5 pb-1.5 lg:pb-0'} justify-between gap-2 px-2.5`}
      >
        <m.div
          layoutScroll
          data-mana-strip={owner}
          style={{ WebkitOverflowScrolling: 'touch' }}
          onPointerMove={(e) => {
            if (e.pointerType === 'touch' || isOpponent || !isDraggingRef.current || !activeToggleHandler) return;
            const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
            const cardEl = el?.closest<HTMLElement>('[data-mana-id]');
            const hoveredId = cardEl?.dataset.manaId;
            if (hoveredId) {
              applyDragToggleIfUnvisited(hoveredId);
            }
          }}
          className={`flex ${isOpponent ? 'items-start' : 'items-end'} gap-2 overflow-x-auto touch-pan-x min-w-0 flex-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
        >
          {manaZone.map((manaCard) => {
            const card = manaCard.card;
            const isPlayer = owner === localSeat;
            const isSpent = Boolean(manaCard.isSpent);
            const isSelectedForPay = isPlayerPaymentMode && selectedPaymentSet.has(manaCard.instanceId);
            const isTapped = isPlayerPaymentMode ? isSpent || isSelectedForPay : manaCard.isTapped;
            const isLockedSpent = isPlayer && isSpent;
            const imageSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;
            const civBorder = getCivBorderClass(card.civilizations[0]);

            return (
              <m.div
                key={manaCard.instanceId}
                layout="position"
                layoutId={`card-${manaCard.instanceId}`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                data-mana-id={isPlayer ? manaCard.instanceId : undefined}
                data-vfx-id={`mana-${manaCard.instanceId}`}
                role="button"
                tabIndex={0}
                aria-label={`${card.name} mana (${card.civilizations.join('/')}), ${
                  isLockedSpent ? 'spent' : isSelectedForPay ? 'selected for payment' : isTapped ? 'tapped' : 'ready'
                }`}
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                onMouseEnter={() => onHoverCard?.(card)}
                onMouseLeave={() => onHoverCard?.(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onInspectCard?.(card);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (isOpponent || !activeToggleHandler) {
                      onInspectCard?.(card);
                    } else if (isLockedSpent) {
                      activeToggleHandler(manaCard.instanceId, false);
                    } else {
                      const nextState = isPlayerPaymentMode ? !isSelectedForPay : !manaCard.isTapped;
                      activeToggleHandler(manaCard.instanceId, nextState);
                    }
                  }
                }}
                onPointerDown={(e) => {
                  if (e.pointerType === 'touch') {
                    // Defer touch handling to click so horizontal swipes scroll smoothly without accidental taps
                    touchStartRef.current = { id: manaCard.instanceId, x: e.clientX, y: e.clientY };
                    return;
                  }
                  if (e.button !== 0) return;
                  suppressNextClickRef.current = true;
                  if (isOpponent || !activeToggleHandler) {
                    onInspectCard?.(card);
                    return;
                  }
                  if (isLockedSpent) {
                    activeToggleHandler(manaCard.instanceId, false);
                    return;
                  }
                  e.preventDefault();
                  isDraggingRef.current = true;
                  dragVisitedRef.current = new Set([manaCard.instanceId]);
                  const nextState = isPlayerPaymentMode ? !isSelectedForPay : !manaCard.isTapped;
                  targetTapRef.current = nextState;
                  activeToggleHandler(manaCard.instanceId, nextState);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  const start = touchStartRef.current;
                  touchStartRef.current = null;
                  if (start && start.id === manaCard.instanceId) {
                    const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
                    if (dist > 8) return;
                  }
                  onInspectCard?.(card);
                  if (isOpponent || !activeToggleHandler) return;
                  if (isLockedSpent) {
                    activeToggleHandler(manaCard.instanceId, false);
                    return;
                  }
                  const nextState = isPlayerPaymentMode ? !isSelectedForPay : !manaCard.isTapped;
                  activeToggleHandler(manaCard.instanceId, nextState);
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'touch') return;
                  onHoverCard?.(card);
                  applyDragToggleIfUnvisited(manaCard.instanceId);
                }}
                className={`relative shrink-0 ${slotSizeClass} flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                  isTapped ? 'items-center mx-[clamp(4px,0.8dvh,10px)]' : isOpponent ? 'items-start' : 'items-end'
                } justify-center touch-pan-x ${
                  isLockedSpent ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
                title={`${card.name} (${card.civilizations.join('/')}) — ${
                  isLockedSpent
                    ? 'Spent this turn'
                    : isSelectedForPay
                    ? 'Selected for payment'
                    : isTapped
                    ? 'Tapped'
                    : 'Ready'
                }`}
              >
                <m.div
                  initial={false}
                  animate={{
                    rotate: isTapped ? 90 : 180,
                    scale: isSelectedForPay ? 0.92 : isTapped ? 0.9 : 1
                  }}
                  transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                  className={`relative ${cardSizeClass} overflow-hidden border shadow-sm transition-opacity ${
                    isTapped
                      ? isSelectedForPay
                        ? 'rounded-sm border-2 border-dark-primary opacity-90'
                        : 'rounded-sm border-dark-outline-variant opacity-50'
                      : isOpponent
                      ? `rounded-t-sm border-b-0 ${civBorder}`
                      : `rounded-b-sm border-t-0 ${civBorder}`
                  }`}
                >
                  <img
                    src={imageSrc}
                    alt={card.name}
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none select-none"
                    onError={(e) => {
                      const target = e.target as HTMLImageElement;
                      if (card.imageUrl && target.src !== card.imageUrl) {
                        target.src = card.imageUrl;
                      }
                    }}
                  />
                </m.div>

                {isPlayer && isTapped && (
                  <span
                    className={`absolute bottom-0.5 inset-x-0 mx-auto w-fit px-1 rounded text-[8px] font-arena-mono leading-tight pointer-events-none ${
                      isSpent
                        ? 'bg-dark-surface-container-lowest/95 text-dark-on-surface-variant'
                        : isSelectedForPay
                        ? 'bg-dark-primary text-dark-on-primary'
                        : 'bg-dark-secondary-container/90 text-dark-on-secondary-container'
                    }`}
                  >
                    {isSpent ? 'LOCK' : isSelectedForPay ? 'PAY' : 'TAP'}
                  </span>
                )}
              </m.div>
            );
          })}
        </m.div>

        {/* Right Summary & Undo */}
        <div className="hidden lg:flex items-center gap-2 self-center shrink-0">
          {canUndoMana && !isOpponent && (
            <button
              type="button"
              onClick={onUndoMana}
              title="Undo mana charge"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-secondary/50 text-dark-secondary font-arena-mono text-[10px] cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              <span>Undo</span>
            </button>
          )}
          <span
            className={`font-arena-mono text-xs tabular-nums whitespace-nowrap ${
              isOpponent ? 'text-dark-on-surface-variant' : 'text-dark-primary'
            }`}
          >
            {isOpponent ? `${untappedCount}/${totalCount} Mana` : `${untappedCount}/${totalCount} Ready`}
          </span>
        </div>
      </div>
    </div>
  );
};
