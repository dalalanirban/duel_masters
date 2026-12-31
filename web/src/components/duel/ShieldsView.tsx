import React from 'react';
import { Crosshair, Eye, Shield, Skull, X } from 'lucide-react';
import { m } from 'motion/react';
import type { ShieldInstance, AttackTarget, PlayerId } from '../../engine/types';
import type { CardDefinition } from '../../types/card';

export interface ShieldsViewProps {
  shields: ShieldInstance[];
  owner: PlayerId;
  localSeat?: PlayerId;
  canTargetShields?: boolean;
  canDirectAttack?: boolean;
  onDirectAttack?: () => void;
  selectedTarget?: AttackTarget | null;
  selectedShieldIndices?: number[];
  requiredSelectionCount?: number;
  onSelectShield?: (index: number) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
  onInspectCard?: (card: CardDefinition) => void;
  compact?: boolean;
  className?: string;
}

export const ShieldsView: React.FC<ShieldsViewProps> = ({
  shields,
  owner,
  localSeat = 'player',
  canTargetShields = false,
  canDirectAttack = false,
  onDirectAttack,
  selectedTarget = null,
  selectedShieldIndices = [],
  requiredSelectionCount = 1,
  onSelectShield,
  onHoverCard,
  onInspectCard,
  className = ''
}) => {
  const isOpponent = owner !== localSeat;
  const cardDimensions =
    'h-[clamp(38px,5.8dvh,56px)] sm:h-[var(--arena-shield-h,clamp(36px,6.8dvh,86px))] aspect-[5/7] shrink-0';

  // Direct Attack target when opponent has 0 unbroken shields
  if (canDirectAttack) {
    return (
      <div
        data-vfx-id={`direct-target-${owner}`}
        className={`flex items-center justify-center w-full select-none ${className}`}
      >
        <button
          type="button"
          onClick={onDirectAttack}
          aria-label="Direct Attack Opponent"
          title="Direct Attack! Click here to land the final blow and win the duel!"
          className="relative w-full max-w-md h-12 sm:h-14 xl:h-[68px] rounded-md border-2 border-dark-error bg-dark-error-container/70 shadow-lg flex items-center justify-center gap-2.5 px-4 cursor-pointer hover:brightness-110 active:scale-95 transition-all animate-pulse"
        >
          <Crosshair className="w-5 h-5 text-dark-error shrink-0" />
          <div className="flex flex-col items-center">
            <span className="font-headline font-bold text-xs sm:text-sm text-dark-on-error-container tracking-wider uppercase">
              Direct Attack
            </span>
            <span className="text-[10px] font-arena-mono text-dark-error">
              Strike player to win
            </span>
          </div>
          <Skull className="w-5 h-5 text-dark-error shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-vfx-id={`shields-zone-${owner}`}
      style={{ WebkitOverflowScrolling: 'touch' }}
      className={`flex flex-nowrap sm:flex-wrap items-center justify-start sm:justify-center gap-1 sm:gap-2 max-w-full overflow-x-auto sm:overflow-visible touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden select-none ${className}`}
    >
      {shields.map((shield, index) => {
        const isBroken = shield.isBroken;
        const isFaceUp = Boolean(shield.isFaceUp);
        const isTargeted =
          selectedTarget?.type === 'shield' &&
          (selectedTarget.indices?.includes(index) || selectedTarget.index === index);
        const selectionOrder = selectedShieldIndices.indexOf(index);
        const isSelectedInMulti = selectionOrder >= 0;
        const isClickable = canTargetShields && isOpponent && !isBroken;
        const vfxId = `shield-${owner}-${shield.id || index}`;
        const faceUpImg = shield.card.imageAssetPath
          ? `/${shield.card.imageAssetPath}`
          : shield.card.imageUrl;

        if (isBroken) {
          return (
            <div
              key={shield.id || `empty-${index}`}
              data-vfx-id={vfxId}
              className={`${cardDimensions} first:ml-auto last:mr-auto rounded border border-dashed border-dark-outline-variant/60 flex items-center justify-center text-dark-on-surface-variant/40`}
              title="Broken shield slot"
              aria-label="Broken shield slot"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </div>
          );
        }

        const shieldInner = isFaceUp ? (
          <>
            <img
              src={faceUpImg}
              alt={shield.card.name}
              className="absolute inset-0 w-full h-full object-cover rounded-[3px]"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                if (shield.card.imageUrl && target.src !== shield.card.imageUrl) {
                  target.src = shield.card.imageUrl;
                }
              }}
            />
            <span
              className="absolute top-0.5 right-0.5 z-10 inline-flex items-center justify-center p-0.5 rounded bg-dark-surface-container-lowest/90 border border-dark-secondary/70 text-dark-secondary pointer-events-none"
              title="Face-up Shield"
            >
              <Eye className="w-2.5 h-2.5 shrink-0" />
            </span>
            {isSelectedInMulti && (
              <span className="absolute top-0.5 left-0.5 z-10 flex items-center justify-center w-4 h-4 rounded-full bg-dark-error text-dark-on-error font-arena-mono font-bold text-[9px] shadow">
                {selectionOrder + 1}
              </span>
            )}
            {isClickable && !isSelectedInMulti && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-dark-error-container/45 pointer-events-none">
                <Crosshair className="w-4 h-4 text-dark-error" />
              </div>
            )}
          </>
        ) : (
          <>
            <Shield
              className={`w-4 h-4 sm:w-5 sm:h-5 ${
                isSelectedInMulti || isClickable || isTargeted
                  ? 'text-dark-error'
                  : isOpponent
                  ? 'text-dark-primary'
                  : 'text-dark-secondary'
              }`}
              aria-hidden="true"
            />
            {isSelectedInMulti && (
              <span className="absolute top-0.5 right-0.5 z-10 flex items-center justify-center w-4 h-4 rounded-full bg-dark-error text-dark-on-error font-arena-mono font-bold text-[9px]">
                {selectionOrder + 1}
              </span>
            )}
            {isClickable && !isSelectedInMulti && (
              <Crosshair className="absolute bottom-1 right-1 w-3 h-3 text-dark-error animate-pulse pointer-events-none" />
            )}
          </>
        );

        if (isClickable) {
          return (
            <m.button
              key={shield.id || `shield-${index}`}
              layout="position"
              layoutId={shield.id ? `card-${shield.id}` : undefined}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              data-vfx-id={vfxId}
              data-shield-face-up={isFaceUp ? 'true' : undefined}
              type="button"
              onClick={() => onSelectShield?.(index)}
              onMouseEnter={() => {
                if (isFaceUp) onHoverCard?.(shield.card);
              }}
              onMouseLeave={() => {
                if (isFaceUp) onHoverCard?.(null);
              }}
              aria-label={isFaceUp ? `Target Face-up Shield ${shield.card.name}` : `Target Shield #${index + 1}`}
              title={
                isSelectedInMulti
                  ? `Selected Target #${selectionOrder + 1}`
                  : requiredSelectionCount > 1
                  ? `Select Shield (${selectedShieldIndices.length}/${requiredSelectionCount})`
                  : isFaceUp
                  ? `Strike Face-up Shield: ${shield.card.name}`
                  : 'Strike Shield'
              }
              className={`relative overflow-hidden ${cardDimensions} first:ml-auto last:mr-auto rounded flex items-center justify-center border cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
                isSelectedInMulti
                  ? 'border-2 border-dark-error bg-dark-error-container/70 scale-105'
                  : 'border-dark-error/90 bg-dark-surface-container-lowest animate-pulse'
              } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-error`}
            >
              {shieldInner}
            </m.button>
          );
        }

        return (
          <m.div
            key={shield.id || `shield-${index}`}
            layout="position"
            layoutId={shield.id ? `card-${shield.id}` : undefined}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            data-vfx-id={vfxId}
            data-shield-face-up={isFaceUp ? 'true' : undefined}
            role={isFaceUp ? 'button' : undefined}
            tabIndex={isFaceUp ? 0 : undefined}
            aria-label={isFaceUp ? `Inspect face-up shield ${shield.card.name}` : undefined}
            onClick={() => {
              if (isFaceUp) onInspectCard?.(shield.card);
            }}
            onKeyDown={(e) => {
              if (isFaceUp && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onInspectCard?.(shield.card);
              }
            }}
            onMouseEnter={() => {
              if (isFaceUp) onHoverCard?.(shield.card);
            }}
            onMouseLeave={() => {
              if (isFaceUp) onHoverCard?.(null);
            }}
            title={isFaceUp ? `${shield.card.name} (Face-up Shield)` : 'Intact Shield'}
            className={`relative overflow-hidden ${cardDimensions} first:ml-auto last:mr-auto rounded flex items-center justify-center border bg-dark-surface-container-lowest ${
              isFaceUp ? 'cursor-pointer hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary' : ''
            } ${
              isTargeted
                ? 'border-2 border-dark-error scale-105'
                : isFaceUp
                ? 'border-dark-secondary'
                : isOpponent
                ? 'border-dark-primary/60'
                : 'border-dark-secondary/60'
            }`}
          >
            {shieldInner}
          </m.div>
        );
      })}
    </div>
  );
};
