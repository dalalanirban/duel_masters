import React from 'react';
import { Trophy, Skull, RotateCcw, Swords, Shield, Layers, Eye, History, LogOut } from 'lucide-react';
import type { GameState, PlayerId } from '../../engine/types';

interface GameOverModalProps {
  isOpen: boolean;
  winner: PlayerId | null;
  state: GameState;
  localSeat?: PlayerId;
  isPvpMode?: boolean;
  onRestart: () => void;
  onLeavePvpRoom?: () => void;
  onChangeDecks?: () => void;
  onSeeBoard?: () => void;
  onViewMatchHistory?: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  isOpen,
  winner,
  state,
  localSeat = 'player',
  isPvpMode = false,
  onRestart,
  onLeavePvpRoom,
  onChangeDecks,
  onSeeBoard,
  onViewMatchHistory
}) => {
  if (!isOpen || !winner) return null;

  const remoteSeat: PlayerId = localSeat === 'player' ? 'opponent' : 'player';
  const isPlayerWinner = winner === localSeat;
  const playerShields = state.players[localSeat].shields.filter((s) => !s.isBroken).length;
  const oppShields = state.players[remoteSeat].shields.filter((s) => !s.isBroken).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`relative max-w-lg w-full max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[92dvh] bg-dark-surface-container-low border-2 rounded-2xl p-4 sm:p-6 lg:p-8 [@media(max-height:500px)]:p-3.5 shadow-2xl shadow-black/80 flex flex-col items-center text-center gap-3 sm:gap-4 lg:gap-6 [@media(max-height:500px)]:gap-2.5 overflow-hidden ${
          isPlayerWinner
            ? 'border-dark-secondary/85'
            : 'border-dark-error/85'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow ambient background */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl flex justify-center">
          <div
            className={`absolute -top-20 w-64 h-64 rounded-full blur-3xl ${
              isPlayerWinner ? 'bg-dark-secondary/25' : 'bg-dark-error/20'
            }`}
          />
        </div>

        {/* Scrollable Summary Content */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar w-full flex flex-col items-center gap-3 sm:gap-4 lg:gap-6 py-0.5">
          {/* Icon Emblem */}
          <div
            className={`w-14 h-14 sm:w-16 sm:h-16 lg:w-20 lg:h-20 [@media(max-height:500px)]:w-12 [@media(max-height:500px)]:h-12 rounded-2xl border-2 shrink-0 flex items-center justify-center shadow-2xl ${
              isPlayerWinner
                ? 'border-dark-secondary bg-dark-secondary-container/30 text-dark-secondary'
                : 'border-dark-error bg-dark-error-container/35 text-dark-error'
            }`}
          >
            {isPlayerWinner ? (
              <Trophy className="w-7 h-7 sm:w-8 sm:h-8 lg:w-10 lg:h-10 [@media(max-height:500px)]:w-6 [@media(max-height:500px)]:h-6 animate-bounce" />
            ) : (
              <Skull className="w-7 h-7 sm:w-8 sm:h-8 lg:w-10 lg:h-10 [@media(max-height:500px)]:w-6 [@media(max-height:500px)]:h-6 animate-pulse" />
            )}
          </div>

          {/* Title & Headline */}
          <div className="space-y-1 sm:space-y-1.5">
            <h2
              className={`font-display font-black text-xl sm:text-2xl lg:text-3xl tracking-wider ${
                isPlayerWinner ? 'text-dark-secondary' : 'text-dark-error'
              }`}
            >
              {isPlayerWinner ? 'DUEL VICTORY!' : 'DUEL DEFEAT'}
            </h2>
            <p className="font-body text-xs sm:text-sm text-dark-on-surface-variant max-w-sm mx-auto leading-relaxed">
              {isPlayerWinner
                ? 'Congratulations Duelist! You pierced through the opponent’s shields and delivered the final blow.'
                : 'Your shields have shattered and your defenses were breached. Regroup and duel again!'}
            </p>
          </div>

          {/* Match Statistics Grid */}
          <div className="w-full grid grid-cols-3 gap-1.5 sm:gap-2.5 bg-dark-surface-container-lowest rounded-xl p-2.5 sm:p-4 border border-dark-outline-variant/70">
            <div className="flex flex-col items-center justify-center min-w-0">
              <span className="text-[9.5px] sm:text-[10px] text-dark-on-surface-variant font-body uppercase tracking-wider">
                Turns
              </span>
              <span className="text-base sm:text-lg font-arena-mono tabular-nums font-bold text-dark-on-surface mt-0.5">
                {state.turn}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center border-x border-dark-outline-variant/60 px-1 min-w-0">
              <span className="text-[9.5px] sm:text-[10px] text-dark-on-surface-variant font-body uppercase tracking-wider flex flex-wrap items-center justify-center gap-1 leading-tight">
                <Shield className="w-3 h-3 text-dark-secondary shrink-0" />
                <span>Shields</span>
              </span>
              <span className="text-base sm:text-lg font-arena-mono tabular-nums font-bold text-dark-secondary mt-0.5 whitespace-nowrap">
                {playerShields} vs {oppShields}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center min-w-0">
              <span className="text-[9.5px] sm:text-[10px] text-dark-on-surface-variant font-body uppercase tracking-wider flex flex-wrap items-center justify-center gap-1 leading-tight">
                <Swords className="w-3 h-3 text-dark-primary shrink-0" />
                <span>Creatures</span>
              </span>
              <span className="text-base sm:text-lg font-arena-mono tabular-nums font-bold text-dark-on-surface mt-0.5">
                {state.players[localSeat].battleZone.length}
              </span>
            </div>
          </div>
        </div>

        {/* Pinned Action Buttons Footer */}
        <div className="shrink-0 w-full flex flex-col gap-2 sm:gap-3 pt-2 border-t border-dark-outline-variant/50 lg:border-t-0 lg:pt-0">
          {/* Utility Secondary Actions: Inspect Board / Match History (#44, #47) */}
          {(onSeeBoard || onViewMatchHistory) && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full">
              {onSeeBoard && (
                <button
                  type="button"
                  onClick={onSeeBoard}
                  className={`w-full min-h-[40px] lg:min-h-0 ${
                    onViewMatchHistory ? 'sm:flex-1 sm:min-w-[140px]' : ''
                  } flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-body font-semibold text-dark-on-surface bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70`}
                >
                  <Eye className="w-4 h-4 text-dark-primary shrink-0" />
                  <span>See Board</span>
                </button>
              )}
              {onViewMatchHistory && (
                <button
                  type="button"
                  onClick={onViewMatchHistory}
                  className={`w-full min-h-[40px] lg:min-h-0 ${
                    onSeeBoard ? 'sm:flex-1 sm:min-w-[140px]' : ''
                  } flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-body font-semibold text-dark-on-surface bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70`}
                >
                  <History className="w-4 h-4 text-dark-tertiary shrink-0" />
                  <span>Match History</span>
                </button>
              )}
            </div>
          )}

          {/* Primary Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-center gap-2 sm:gap-3 w-full">
            {isPvpMode && onLeavePvpRoom ? (
              <button
                type="button"
                onClick={onLeavePvpRoom}
                className="w-full sm:flex-1 sm:min-w-[140px] min-h-[44px] lg:min-h-0 flex items-center justify-center gap-2 py-2.5 lg:py-3 px-4 rounded-xl text-xs font-body font-bold text-dark-on-surface bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <LogOut className="w-4 h-4 text-dark-error shrink-0" />
                <span>Leave Room</span>
              </button>
            ) : (
              onChangeDecks && (
                <button
                  type="button"
                  onClick={onChangeDecks}
                  className="w-full sm:flex-1 sm:min-w-[140px] min-h-[44px] lg:min-h-0 flex items-center justify-center gap-2 py-2.5 lg:py-3 px-4 rounded-xl text-xs font-body font-bold text-dark-on-surface bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Layers className="w-4 h-4 text-dark-secondary shrink-0" />
                  <span>Change Decks</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={onRestart}
              className={`w-full min-h-[44px] lg:min-h-0 ${
                (isPvpMode && onLeavePvpRoom) || (!isPvpMode && onChangeDecks) ? 'sm:flex-1 sm:min-w-[140px]' : ''
              } flex items-center justify-center gap-2 py-2.5 lg:py-3 px-4 rounded-xl text-xs font-bold font-display tracking-wider shadow-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                isPlayerWinner
                  ? 'bg-dark-secondary hover:bg-dark-secondary/90 text-dark-on-secondary'
                  : 'bg-dark-error hover:bg-dark-error/90 text-dark-on-error'
              }`}
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>{isPvpMode ? 'Rematch' : 'Play Again'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
