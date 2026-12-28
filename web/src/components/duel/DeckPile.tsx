import React from 'react';
import type { CardInstance, PlayerId } from '../../engine/types';
import { CardBack } from './CardBack.tsx';

export interface DeckPileProps {
  deck: CardInstance[];
  owner?: PlayerId;
  localSeat?: PlayerId;
  className?: string;
}

export const DeckPile: React.FC<DeckPileProps> = ({
  deck,
  owner = 'player',
  localSeat = 'player',
  className = ''
}) => {
  const isOpponent = owner !== localSeat;

  const pileHeightClass = isOpponent
    ? 'h-[var(--arena-opp-pile-h,clamp(62px,10.6dvh,134px))]'
    : 'h-[var(--arena-player-pile-h,clamp(66px,11.4dvh,144px))]';

  return (
    <div className="flex flex-col items-center gap-0.5 shrink-0">
      <CardBack
        data-vfx-id={`deck-${owner}`}
        rotate={isOpponent}
        title={`${isOpponent ? "Opponent's" : 'Your'} Deck (${deck.length} cards remaining)`}
        className={`${pileHeightClass} aspect-[5/7] rounded-md border-dark-outline-variant/60 shadow-sm transition-transform duration-150 hover:scale-105 cursor-help ${className}`}
      />
      <span className="font-arena-mono text-[clamp(9px,0.75vw,12px)] text-dark-on-surface tabular-nums whitespace-nowrap leading-tight">
        {deck.length} Deck
      </span>
    </div>
  );
};
