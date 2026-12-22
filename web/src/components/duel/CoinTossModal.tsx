import React from 'react';
import { m } from 'motion/react';
import { Coins, Sparkles, User, Bot, Globe } from 'lucide-react';
import type { CoinTossOutcome } from '@duel-masters/engine/coinToss';
import type { PlayerId } from '@duel-masters/engine/types';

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="relative w-full max-w-md bg-slate-900 border border-amber-500/45 rounded-2xl p-6 shadow-2xl shadow-black overflow-hidden flex flex-col items-center text-center gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute -top-16 -right-16 w-36 h-36 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-400">
          <Coins className="w-3.5 h-3.5" />
          <span>Opening Coin Toss</span>
        </div>

        <h2
          id="coin-toss-title"
          className="font-cinzel text-lg sm:text-xl font-bold text-white tracking-wide"
        >
          {isFlipping
            ? 'Tossing Coin...'
            : isHeads
            ? 'Heads! You Won the Toss'
            : 'Tails! Opponent Goes First'}
        </h2>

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
          className={`w-24 h-24 rounded-full flex flex-col items-center justify-center border-4 shadow-xl select-none ${
            isFlipping
              ? 'bg-gradient-to-br from-amber-500/30 to-slate-800 border-amber-400/70 text-amber-200'
              : isHeads
              ? 'bg-gradient-to-br from-amber-400 via-yellow-500 to-amber-700 border-amber-200 text-slate-950 shadow-amber-500/30'
              : 'bg-gradient-to-br from-rose-500 via-rose-700 to-slate-900 border-rose-300/80 text-white shadow-rose-500/25'
          }`}
        >
          {isFlipping ? (
            <Coins className="w-9 h-9 text-amber-300" />
          ) : isHeads ? (
            <>
              <Sparkles className="w-6 h-6 mb-0.5" />
              <span className="font-cinzel font-black text-xs tracking-wider uppercase">
                HEADS
              </span>
            </>
          ) : (
            <>
              <Bot className="w-6 h-6 mb-0.5" />
              <span className="font-cinzel font-black text-xs tracking-wider uppercase">
                TAILS
              </span>
            </>
          )}
        </m.div>

        <p className="text-xs text-slate-300 leading-relaxed max-w-xs min-h-[2.25rem]">
          {isFlipping
            ? 'Determining who takes the opening turn (the first player skips Turn 1 draw)...'
            : isHeads
            ? 'Select whether you want to go first or let your Opponent AI go first.'
            : 'Coin landed on Tails. Opponent AI will take Turn 1 first (skipping its Turn 1 draw).'}
        </p>

        {!isFlipping && (
          <div className="w-full flex flex-col sm:flex-row gap-2.5 pt-1">
            {isHeads ? (
              <>
                <button
                  type="button"
                  data-testid="toss-go-first-player"
                  onClick={() => onResolve('player')}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-cinzel font-bold text-xs shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
                >
                  <User className="w-4 h-4" />
                  <span>I Go First</span>
                </button>
                <button
                  type="button"
                  data-testid="toss-go-first-opponent"
                  onClick={() => onResolve('opponent')}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 font-cinzel font-bold text-xs transition-all cursor-pointer"
                >
                  <Bot className="w-4 h-4 text-rose-400" />
                  <span>Opponent Goes First</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="toss-continue-tails"
                onClick={() => onResolve('opponent')}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white font-cinzel font-bold text-xs shadow-lg shadow-rose-950/40 transition-all cursor-pointer"
              >
                <Bot className="w-4 h-4" />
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
            className="w-full pt-2 border-t border-slate-800/90 flex items-center justify-center gap-1.5 text-[11px] font-cinzel font-bold text-sky-300 hover:text-sky-200 transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Or Play Online PvP Room</span>
          </button>
        )}
      </div>
    </div>
  );
};
