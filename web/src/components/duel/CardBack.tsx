import React from 'react';

export interface CardBackProps {
  variant?: 'default' | 'shield' | 'compact';
  className?: string;
  title?: string;
  'data-vfx-id'?: string;
  children?: React.ReactNode;
  /** Flip the artwork 180° so it reads from the owner's perspective (opponent cards). */
  rotate?: boolean;
}

/**
 * Duel Masters card back used wherever cards are face-down (deck, opponent's
 * hand, shield-row deck pile, zone-selection). Backs the bespoke ornate artwork
 * stored at /cards/card-back.jpg so the same face-down art is reused everywhere.
 * Renders across the full deck-to-hand scale range.
 */
export const CardBack: React.FC<CardBackProps> = ({
  className = '',
  title,
  'data-vfx-id': vfxId,
  children,
  rotate = false
}) => {
  return (
    <div
      data-vfx-id={vfxId}
      title={title}
      className={`relative aspect-[491/682] rounded-md overflow-hidden bg-gradient-to-br border shadow-md select-none flex items-center justify-center ${className}`}
    >
      {/* Ornate Card Back Artwork */}
      <img
        src="/cards/card-back.jpg"
        alt=""
        className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${rotate ? 'rotate-180' : ''}`}
        aria-hidden="true"
      />

      {children}
    </div>
  );
};
