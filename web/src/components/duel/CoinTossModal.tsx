import React from 'react';
import { m } from 'motion/react';
import { Coins, Sparkles, User, Bot, Globe } from 'lucide-react';
import type { CoinTossOutcome } from '../../engine/coinToss';
import type { PlayerId } from '../../engine/types';

interface CoinTossModalProps {
  isOpen: boolean;
  outcome: CoinTossOutcome | null;
  isFlipping: boolean;
  onResolve: (headsChoice?: PlayerId) => void;
  onOpenPvpLobby?: () => void;
}

export const CoinTossModal: React.FC<CoinTossModalProps> = ({
  isOpen,
  outcome,
  isFlipping,
  onResolve,
  onOpenPvpLobby
}) => {
  if (!isOpen || !outcome) return null;

  const isHeads = outcome === 'heads';

  return (
    <div
      data-testid="coin-toss-modal"
      data-toss-outcome={outcome}
      data-toss-flipping={isFlipping ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="coin-toss-title"
      className="fixed inset-0 z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="relative w-full max-w-md max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[92dvh] bg-dark-surface-container-low border border-dark-secondary/45 rounded-2xl p-4 sm:p-6 [@media(max-height:500px)]:p-3.5 shadow-2xl shadow-black/70 overflow-hidden flex flex-col items-center text-center gap-3 sm:gap-4 [@media(max-height:500px)]:gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
          <div className="absolute -top-16 -right-16 w-36 h-36 bg-dark-secondary/10 rounded-full blur-2xl" />
        </div>

        <div className="shrink-0 flex flex-col items-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-2 text-[10px] font-body font-bold uppercase tracking-[0.2em] text-dark-secondary">
            <Coins className="w-3.5 h-3.5 shrink-0" />
            <span>Opening Coin Toss</span>
          </div>

          <h2
            id="coin-toss-title"
            className="font-display text-base sm:text-xl font-bold text-dark-on-surface tracking-wide leading-tight"
          >
            {isFlipping
              ? 'Tossing Coin...'
              : isHeads
              ? 'Heads! You Won the Toss'
              : 'Tails! Opponent Goes First'}
          </h2>
        </div>

        {/* Scrollable Medallion & Copy */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar w-full flex flex-col items-center gap-3 sm:gap-4 py-1">
          {/* Animated Medallion Coin */}
          <m.div
            key={isFlipping ? 'flipping' : outcome}
            initial={isFlipping ? { rotateY: 0, scale: 0.9 } : { scale: 1.08 }}
            animate={
              isFlipping
                ? { rotateY: 720, scale: [0.95, 1.12, 1] }
                : { rotateY: 0, scale: 1 }
            }
            transition={{ duration: isFlipping ? 0.45 : 0.2, ease: 'easeOut' }}
            className={`w-20 h-20 sm:w-24 sm:h-24 [@media(max-height:500px)]:w-16 [@media(max-height:500px)]:h-16 rounded-full shrink-0 flex flex-col items-center justify-center border-4 shadow-xl select-none ${
              isFlipping
                ? 'bg-dark-secondary-container/30 border-dark-secondary/70 text-dark-secondary'
                : isHeads
                ? 'bg-gradient-to-br from-dark-on-secondary-container via-dark-secondary to-dark-tertiary border-dark-secondary text-dark-on-secondary shadow-xl'
                : 'bg-gradient-to-br from-dark-error-container via-dark-surface-container-highest to-dark-surface-container-lowest border-dark-error/70 text-dark-on-error-container'
            }`}
          >
            {isFlipping ? (
              <Coins className="w-7 h-7 sm:w-9 sm:h-9 [@media(max-height:500px)]:w-6 [@media(max-height:500px)]:h-6 text-dark-secondary" />
            ) : isHeads ? (
              <>
                <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 mb-0.5 [@media(max-height:500px)]:w-4 [@media(max-height:500px)]:h-4" />
                <span className="font-display font-black text-[10px] sm:text-xs tracking-wider uppercase">
                  HEADS
                </span>
              </>
            ) : (
              <>
                <Bot className="w-5 h-5 sm:w-6 sm:h-6 mb-0.5 [@media(max-height:500px)]:w-4 [@media(max-height:500px)]:h-4" />
                <span className="font-display font-black text-[10px] sm:text-xs tracking-wider uppercase">
                  TAILS
                </span>
              </>
            )}
          </m.div>

          <p className="font-body text-xs text-dark-on-surface-variant leading-relaxed max-w-xs sm:min-h-[2.25rem]">
            {isFlipping
              ? 'Determining who takes the opening turn (the first player skips Turn 1 draw)...'
              : isHeads
              ? 'Select whether you want to go first or let your Opponent AI go first.'
              : 'Coin landed on Tails. Opponent AI will take Turn 1 first (skipping its Turn 1 draw).'}
          </p>
        </div>

        {/* Pinned Action Footer */}
        <div className="shrink-0 w-full flex flex-col gap-2.5">
          {!isFlipping && (
            <div className="w-full flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-2.5 pt-1">
              {isHeads ? (
                <>
                  <button
                    type="button"
                    data-testid="toss-go-first-player"
                    onClick={() => onResolve('player')}
                    className="flex-1 min-w-[140px] min-h-[44px] lg:min-h-0 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-dark-secondary hover:bg-dark-secondary/90 text-dark-on-secondary font-display font-bold text-xs shadow-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  >
                    <User className="w-4 h-4 shrink-0" />
                    <span>I Go First</span>
                  </button>
                  <button
                    type="button"
                    data-testid="toss-go-first-opponent"
                    onClick={() => onResolve('opponent')}
                    className="flex-1 min-w-[140px] min-h-[44px] lg:min-h-0 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface border border-dark-outline-variant font-display font-bold text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  >
                    <Bot className="w-4 h-4 text-dark-error shrink-0" />
                    <span>Opponent Goes First</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="toss-continue-tails"
                  onClick={() => onResolve('opponent')}
                  className="w-full min-h-[44px] lg:min-h-0 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-dark-error hover:bg-dark-error/90 text-dark-on-error font-display font-bold text-xs shadow-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>Start Duel (Opponent First)</span>
                </button>
              )}
            </div>
          )}

          {onOpenPvpLobby && (
            <button
              type="button"
              data-testid="coin-toss-pvp-btn"
              onClick={onOpenPvpLobby}
              className="w-full min-h-[40px] lg:min-h-0 pt-2 border-t border-dark-outline-variant/60 flex items-center justify-center gap-1.5 text-[11px] font-display font-bold text-dark-primary hover:text-dark-on-primary-container transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span>Or Play Online PvP Room</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
