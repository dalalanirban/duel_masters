import React, { useState } from 'react';
import { Skull, Crosshair } from 'lucide-react';
import type { ShieldInstance, CardInstance, ManaCardInstance, AttackTarget, PlayerId, Phase } from '../../engine/types';
import type { CardDefinition } from '../../types/card';
import { ShieldsView } from './ShieldsView.tsx';
import { ManaZoneView } from './ManaZoneView.tsx';
import { GraveyardModal } from './GraveyardModal.tsx';
import { DeckPile } from './DeckPile.tsx';

export interface ShieldsRowProps {
  owner: PlayerId;
  localSeat?: PlayerId;
  shields: ShieldInstance[];
  manaZone?: ManaCardInstance[];
  graveyard: CardInstance[];
  deck?: CardInstance[];
  phase?: Phase;
  isPlayerTurn?: boolean;
  manaChargedThisTurn?: boolean;
  showDeck?: boolean;
  canTargetShields?: boolean;
  canDirectAttack?: boolean;
  onDirectAttack?: () => void;
  canUndoMana?: boolean;
  onUndoMana?: () => void;
  onToggleManaTap?: (cardInstanceId: string, forceTapped?: boolean) => void;
  manaPaymentMode?: boolean;
  selectedPaymentManaIds?: string[];
  onTogglePaymentMana?: (cardInstanceId: string, forceSelected?: boolean) => void;
  selectedTarget?: AttackTarget | null;
  selectedShieldIndices?: number[];
  requiredSelectionCount?: number;
  onSelectShield?: (index: number) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onInspectGraveyardCard?: (card: CardDefinition) => void;
  onSelectGraveyardCard?: (card: CardInstance) => void;
  isInspectorCollapsed?: boolean;
  className?: string;
}

export const ShieldsRow: React.FC<ShieldsRowProps> = ({
  owner,
  localSeat = 'player',
  shields,
  manaZone,
  graveyard,
  deck,
  phase = 'MANA_CHARGE',
  isPlayerTurn = true,
  manaChargedThisTurn = false,
  showDeck = true,
  canTargetShields = false,
  canDirectAttack = false,
  onDirectAttack,
  canUndoMana = false,
  onUndoMana,
  onToggleManaTap,
  manaPaymentMode = false,
  selectedPaymentManaIds = [],
  onTogglePaymentMana,
  selectedTarget = null,
  selectedShieldIndices = [],
  requiredSelectionCount = 1,
  onSelectShield,
  onHoverCard,
  onInspectCard,
  onInspectGraveyardCard,
  onSelectGraveyardCard,
  isInspectorCollapsed = false,
  className = ''
}) => {
  const [isGraveyardOpen, setIsGraveyardOpen] = useState(false);
  const isOpponent = owner !== localSeat;

  const topGraveyardCard =
    graveyard.length > 0 ? graveyard[graveyard.length - 1].card : null;
  const topGraveyardImg = topGraveyardCard
    ? topGraveyardCard.imageAssetPath
      ? `/${topGraveyardCard.imageAssetPath}`
      : topGraveyardCard.imageUrl
    : null;

  return (
    <div
      className={`relative grid grid-cols-[auto_1fr_auto] items-center gap-2 sm:gap-3 w-full select-none shrink-0 ${className}`}
    >
      {/* Strike alert overlay */}
      {canTargetShields && isOpponent && (
        <div className="absolute -top-2 right-24 z-20 px-2 py-0.5 rounded-full bg-dark-error-container/90 border border-dark-error/60 text-[10px] font-arena-mono font-semibold text-dark-error animate-pulse pointer-events-none flex items-center gap-1 shadow-md">
          <Crosshair className="w-3 h-3" />
          <span>STRIKE TARGET</span>
        </div>
      )}

      {/* 1. LEFT FLANK: GRAVEYARD (Fluid 5:7 stack scaled to screen height) */}
      <div className="flex flex-col items-center gap-0.5 shrink-0">
        <button
          type="button"
          data-vfx-id={`gy-${owner}`}
          onClick={() => setIsGraveyardOpen(true)}
          onMouseEnter={() => {
            if (topGraveyardCard) onHoverCard?.(topGraveyardCard);
          }}
          onMouseLeave={() => onHoverCard?.(null)}
          aria-label={`${isOpponent ? "Opponent's" : 'Your'} Graveyard, ${graveyard.length} cards. Click to view`}
          title={`Graveyard (${graveyard.length} cards) - Click to view`}
          className={`relative ${
            isOpponent
              ? 'h-[var(--arena-opp-pile-h,clamp(62px,10.6dvh,134px))]'
              : 'h-[var(--arena-player-pile-h,clamp(66px,11.4dvh,144px))]'
          } aspect-[5/7] rounded-md bg-dark-surface-container border border-dark-outline-variant/50 hover:border-civ-darkness/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary overflow-hidden cursor-pointer shadow-sm transition-transform duration-150 hover:scale-105 flex flex-col items-center justify-center gap-1 group`}
        >
          {topGraveyardImg ? (
            <>
              <img
                src={topGraveyardImg}
                alt={topGraveyardCard?.name || 'Graveyard Top Card'}
                className="absolute inset-0 w-full h-full object-cover opacity-35 group-hover:opacity-55 transition-opacity"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  if (topGraveyardCard?.imageUrl && target.src !== topGraveyardCard.imageUrl) {
                    target.src = topGraveyardCard.imageUrl;
                  }
                }}
              />
              <div className="relative z-10 flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded bg-dark-surface-container-lowest/75">
                <Skull className="w-5 h-5 text-dark-on-surface-variant" aria-hidden="true" />
                <span className="font-arena-mono text-xs sm:text-sm text-dark-on-surface tabular-nums">
                  {graveyard.length}
                </span>
              </div>
            </>
          ) : (
            <>
              <Skull className="w-5 h-5 sm:w-6 sm:h-6 text-dark-on-surface-variant" aria-hidden="true" />
              <span className="font-arena-mono text-xs sm:text-sm text-dark-on-surface tabular-nums">
                0
              </span>
            </>
          )}
        </button>
        <span className="font-label text-[clamp(9px,0.75vw,12px)] font-semibold text-dark-on-surface-variant whitespace-nowrap leading-tight">
          Graveyard
        </span>
      </div>

      {/* 2. CENTER: MANA + SHIELDS */}
      <div className="min-w-0 flex flex-col gap-1.5 sm:gap-2 justify-center">
        {isOpponent ? (
          <>
            {manaZone && (
              <ManaZoneView
                manaZone={manaZone}
                owner={owner}
                localSeat={localSeat}
                phase={phase}
                isPlayerTurn={isPlayerTurn}
                manaChargedThisTurn={manaChargedThisTurn}
                onHoverCard={onHoverCard}
                onInspectCard={onInspectCard}
              />
            )}
            <ShieldsView
              shields={shields}
              owner={owner}
              localSeat={localSeat}
              canTargetShields={canTargetShields}
              canDirectAttack={canDirectAttack}
              onDirectAttack={onDirectAttack}
              selectedTarget={selectedTarget}
              selectedShieldIndices={selectedShieldIndices}
              requiredSelectionCount={requiredSelectionCount}
              onSelectShield={onSelectShield}
              onHoverCard={onHoverCard}
              onInspectCard={onInspectCard}
            />
          </>
        ) : (
          <>
            <ShieldsView
              shields={shields}
              owner={owner}
              localSeat={localSeat}
              canTargetShields={canTargetShields}
              canDirectAttack={canDirectAttack}
              onDirectAttack={onDirectAttack}
              selectedTarget={selectedTarget}
              selectedShieldIndices={selectedShieldIndices}
              requiredSelectionCount={requiredSelectionCount}
              onSelectShield={onSelectShield}
              onHoverCard={onHoverCard}
              onInspectCard={onInspectCard}
            />
            {manaZone && (
              <ManaZoneView
                manaZone={manaZone}
                owner={owner}
                localSeat={localSeat}
                phase={phase}
                isPlayerTurn={isPlayerTurn}
                manaChargedThisTurn={manaChargedThisTurn}
                canUndoMana={canUndoMana}
                onUndoMana={onUndoMana}
                onToggleManaTap={onToggleManaTap}
                manaPaymentMode={manaPaymentMode}
                selectedPaymentManaIds={selectedPaymentManaIds}
                onTogglePaymentMana={onTogglePaymentMana}
                onHoverCard={onHoverCard}
                onInspectCard={onInspectCard}
              />
            )}
          </>
        )}
      </div>

      {/* 3. RIGHT FLANK: DECK PILE */}
      {showDeck && deck ? (
        <DeckPile deck={deck} owner={owner} localSeat={localSeat} />
      ) : (
        <div
          aria-hidden="true"
          className={`${
            isOpponent
              ? 'h-[var(--arena-opp-pile-h,clamp(62px,10.6dvh,134px))]'
              : 'h-[var(--arena-player-pile-h,clamp(66px,11.4dvh,144px))]'
          } aspect-[5/7] shrink-0 opacity-0 pointer-events-none`}
        />
      )}

      {/* GRAVEYARD MODAL */}
      <GraveyardModal
        isOpen={isGraveyardOpen}
        onClose={() => setIsGraveyardOpen(false)}
        cards={graveyard}
        owner={owner}
        localSeat={localSeat}
        isInspectorCollapsed={isInspectorCollapsed}
        onHoverCard={onHoverCard}
        onInspectCard={onInspectGraveyardCard ?? onInspectCard}
        onSelectCard={onSelectGraveyardCard}
      />
    </div>
  );
};
