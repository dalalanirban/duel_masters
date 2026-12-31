import React, { useEffect, useState } from 'react';
import type { CardInstance, PlayerId } from '../../engine/types';
import { CardBack } from './CardBack.tsx';

export interface DeckPileProps {
  deck: CardInstance[];
  owner?: PlayerId;
  localSeat?: PlayerId;
  onTapDeck?: () => void;
  className?: string;
}

export const DeckPile: React.FC<DeckPileProps> = ({
  deck,
  owner = 'player',
  localSeat = 'player',
  onTapDeck,
  className = ''
}) => {
  const isOpponent = owner !== localSeat;
  const [showCountHint, setShowCountHint] = useState(false);

  useEffect(() => {
    if (!showCountHint) return;
    const timer = setTimeout(() => setShowCountHint(false), 2000);
    return () => clearTimeout(timer);
  }, [showCountHint]);

  const pileHeightClass = isOpponent
    ? 'h-[clamp(52px,8dvh,72px)] sm:h-[var(--arena-opp-pile-h,clamp(62px,10.6dvh,134px))]'
    : 'h-[clamp(52px,8dvh,72px)] sm:h-[var(--arena-player-pile-h,clamp(66px,11.4dvh,144px))]';

  const labelText = `${isOpponent ? "Opponent's" : 'Your'} Deck (${deck.length} card${deck.length === 1 ? '' : 's'} remaining)`;

  const handleClick = () => {
    if (onTapDeck) {
      onTapDeck();
    } else {
      setShowCountHint(true);
    }
  };

  return (
    <div className="relative flex flex-col items-center gap-0.5 shrink-0">
      <button
        type="button"
        onClick={handleClick}
        aria-label={labelText}
        title={labelText}
        className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer transition-transform duration-150 hover:scale-105 active:scale-95"
      >
        <CardBack
          data-vfx-id={`deck-${owner}`}
          rotate={isOpponent}
          className={`${pileHeightClass} aspect-[5/7] rounded-md border-dark-outline-variant/60 shadow-sm ${className}`}
        />
      </button>
      <span className="font-arena-mono text-[clamp(9px,0.75vw,12px)] text-dark-on-surface tabular-nums whitespace-nowrap leading-tight">
        {deck.length} Deck
      </span>
      {showCountHint && (
        <span
          role="status"
          className="absolute -top-7 right-0 z-30 px-2 py-0.5 rounded bg-dark-surface-container-lowest/95 border border-dark-primary/60 text-dark-primary font-arena-mono text-[10px] whitespace-nowrap shadow-lg pointer-events-none"
        >
          {deck.length} left
        </span>
      )}
    </div>
  );
};
