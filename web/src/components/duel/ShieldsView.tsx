import React from 'react';
import { Crosshair, Eye, Skull } from 'lucide-react';
import { m } from 'motion/react';
import type { ShieldInstance, AttackTarget, PlayerId } from '@duel-masters/engine/types';
import type { CardDefinition } from '@duel-masters/types/card';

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
  const cardDimensions = 'w-8 h-11 sm:w-10 sm:h-14 md:w-11 md:h-[62px] aspect-[491/682]';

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
          className="relative w-full max-w-md h-11 sm:h-14 md:h-[62px] rounded-lg border-2 border-red-500/90 bg-gradient-to-r from-red-950/90 via-slate-950/95 to-red-950/90 shadow-[0_0_20px_rgba(239,68,68,0.5)] ring-2 ring-red-400/80 flex items-center justify-center gap-2.5 px-4 cursor-pointer hover:scale-103 active:scale-97 transition-all animate-pulse"
        >
          <Crosshair className="w-5 h-5 text-red-400 animate-spin-slow" />
          <div className="flex flex-col items-center">
            <span className="font-cinzel font-black text-xs sm:text-sm text-red-100 tracking-widest uppercase">
              FINAL BLOW &bull; DIRECT ATTACK
            </span>
            <span className="text-[9px] font-mono text-red-400 font-semibold">
              Click to strike player directly
            </span>
          </div>
          <Skull className="w-5 h-5 text-red-400" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-vfx-id={`shields-zone-${owner}`}
      className={`flex flex-wrap items-center justify-center gap-1 sm:gap-2 max-w-full select-none min-h-11 sm:min-h-14 md:min-h-[62px] ${className}`}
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
              className={`${cardDimensions} rounded-md border border-dashed border-cyan-900/30 bg-cyan-950/10 flex items-center justify-center p-0.5 transition-opacity opacity-25`}
              title="Shattered Shield"
            >
              <svg
                viewBox="0 0 24 28"
                className="w-3.5 h-[18px] sm:w-4 sm:h-5 text-cyan-900/50 stroke-current fill-none stroke-[1.2]"
              >
                <path d="M12 2 L21 5 L21 13 C21 20 12 26 12 26 C12 26 3 20 3 13 L3 5 Z" strokeDasharray="2 2" />
              </svg>
            </div>
          );
        }

        const shieldVisual = isFaceUp ? (
          <>
            <img
              src={faceUpImg}
              alt={shield.card.name}
              className="absolute inset-0 w-full h-full object-cover rounded-[5px]"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                if (shield.card.imageUrl && target.src !== shield.card.imageUrl) {
                  target.src = shield.card.imageUrl;
                }
              }}
            />
            <span
              className="absolute top-0.5 right-0.5 z-10 inline-flex items-center justify-center p-0.5 rounded bg-slate-950/90 border border-amber-400/75 text-amber-300 shadow-sm pointer-events-none"
              title="Face-up Shield"
            >
              <Eye className="w-2.5 h-2.5 shrink-0" />
            </span>
            {isSelectedInMulti && (
              <span className="relative z-10 self-start flex items-center justify-center w-3.5 h-3.5 rounded-full bg-red-600 text-white font-mono font-black text-[8px] shadow-sm shadow-red-500 ring-1 ring-red-300 animate-pulse">
                #{selectionOrder + 1}
              </span>
            )}
            {isClickable && !isSelectedInMulti && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-red-950/35 pointer-events-none">
                <Crosshair className="w-4 h-4 text-red-400 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)] animate-spin-slow" />
              </div>
            )}
          </>
        ) : (
          <>
            <div className="w-full flex items-center justify-between px-0.5">
              <div
                className={`h-[1.5px] rounded-full transition-all ${
                  isSelectedInMulti
                    ? 'w-1/2 bg-red-400 shadow-[0_0_6px_rgba(239,68,68,0.9)]'
                    : isClickable
                    ? 'w-3/4 bg-red-400/80 shadow-[0_0_6px_rgba(239,68,68,0.9)]'
                    : isOpponent
                    ? 'w-3/4 bg-cyan-300 shadow-[0_0_4px_rgba(103,232,249,0.8)]'
                    : 'w-3/4 bg-amber-300/90 shadow-[0_0_4px_rgba(251,191,36,0.7)]'
                }`}
              />
              {isSelectedInMulti && (
                <span className="flex items-center justify-center w-3.5 h-3.5 rounded-full bg-red-600 text-white font-mono font-black text-[8px] shadow-sm shadow-red-500 ring-1 ring-red-300 animate-pulse">
                  #{selectionOrder + 1}
                </span>
              )}
            </div>

            <div className="relative my-auto flex items-center justify-center">
              <svg
                viewBox="0 0 24 28"
                className={`w-[18px] h-[22px] sm:w-[22px] sm:h-[26px] transition-transform duration-200 ${
                  isSelectedInMulti
                    ? 'text-red-400 drop-shadow-[0_0_12px_rgba(239,68,68,0.9)] scale-115'
                    : isClickable
                    ? 'text-red-400 drop-shadow-[0_0_8px_rgba(239,68,68,0.8)] scale-110'
                    : isTargeted
                    ? 'text-red-300 drop-shadow-[0_0_10px_rgba(248,113,113,0.9)]'
                    : isOpponent
                    ? 'text-cyan-300 drop-shadow-[0_0_8px_rgba(6,182,212,0.6)]'
                    : 'text-amber-300 drop-shadow-[0_0_8px_rgba(245,158,11,0.55)]'
                }`}
                fill="currentColor"
              >
                <path
                  d="M12 2 L21 5 L21 13 C21 19.5 12 25.5 12 25.5 C12 25.5 3 19.5 3 13 L3 5 Z"
                  className={
                    isSelectedInMulti || isClickable
                      ? 'fill-red-950/70 stroke-red-400 stroke-[1.5]'
                      : isOpponent
                      ? 'fill-cyan-950/50 stroke-cyan-400/90 stroke-[1.3]'
                      : 'fill-amber-950/45 stroke-amber-400/85 stroke-[1.3]'
                  }
                />
                <path
                  d="M12 6 L17 8 L17 13 C17 17 12 21 12 21 C12 21 7 17 7 13 L7 8 Z"
                  className={
                    isSelectedInMulti || isClickable
                      ? 'fill-red-500/40'
                      : isOpponent
                      ? 'fill-cyan-400/25'
                      : 'fill-amber-400/25'
                  }
                />
                <circle
                  cx="12"
                  cy="13"
                  r="1.8"
                  className={
                    isSelectedInMulti || isClickable
                      ? 'fill-red-200'
                      : isOpponent
                      ? 'fill-cyan-200'
                      : 'fill-amber-200'
                  }
                />
              </svg>

              {isClickable && !isSelectedInMulti && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <Crosshair className="w-3.5 h-3.5 text-red-400 animate-spin-slow" />
                </div>
              )}
            </div>

            <div
              className={`w-1/2 h-[1px] rounded-full mx-auto mb-0.5 ${
                isSelectedInMulti || isClickable
                  ? 'bg-red-400/80 shadow-[0_0_4px_rgba(239,68,68,0.8)]'
                  : isOpponent
                  ? 'bg-cyan-400/60 shadow-[0_0_3px_rgba(103,232,249,0.7)]'
                  : 'bg-amber-400/60 shadow-[0_0_3px_rgba(245,158,11,0.7)]'
              }`}
            />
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
              className={`relative overflow-hidden ${cardDimensions} rounded-md p-0.5 sm:p-1 transition-colors duration-150 flex flex-col items-center justify-between border cursor-pointer ${
                isSelectedInMulti
                  ? 'border-red-400 ring-2 ring-red-400/90 bg-gradient-to-b from-red-950/90 via-slate-950 to-red-950/90 shadow-xl shadow-red-500/50 scale-108'
                  : 'border-red-500/90 bg-gradient-to-b from-red-950/70 via-slate-950 to-red-950/70 shadow-lg shadow-red-500/30 ring-1 ring-red-400 hover:scale-108 active:scale-95 animate-pulse'
              } focus-visible:ring-2 focus-visible:ring-red-400 outline-none`}
            >
              {shieldVisual}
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
            onClick={() => {
              if (isFaceUp) onInspectCard?.(shield.card);
            }}
            onMouseEnter={() => {
              if (isFaceUp) onHoverCard?.(shield.card);
            }}
            onMouseLeave={() => {
              if (isFaceUp) onHoverCard?.(null);
            }}
            title={isFaceUp ? `${shield.card.name} (Face-up Shield)` : 'Intact Shield'}
            className={`relative overflow-hidden ${cardDimensions} rounded-md p-0.5 sm:p-1 transition-colors duration-150 flex flex-col items-center justify-between border ${
              isFaceUp ? 'cursor-pointer hover:scale-105' : ''
            } ${
              isTargeted
                ? 'ring-2 ring-red-400 border-red-500 scale-108 bg-slate-900 shadow-md shadow-red-500/40'
                : isFaceUp
                ? 'border-amber-400/85 ring-1 ring-amber-400/60 bg-slate-950 shadow-[0_0_12px_rgba(251,191,36,0.3)]'
                : isOpponent
                ? 'border-cyan-400/50 bg-gradient-to-b from-cyan-950/40 via-slate-950/90 to-cyan-950/40 shadow-[0_0_10px_rgba(6,182,212,0.22)] backdrop-blur-xs'
                : 'border-amber-400/45 bg-gradient-to-b from-amber-950/30 via-slate-950/90 to-cyan-950/35 shadow-[0_0_10px_rgba(245,158,11,0.18)] backdrop-blur-xs'
            }`}
          >
            {shieldVisual}
          </m.div>
        );
      })}
    </div>
  );
};
