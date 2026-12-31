import React, { useState, useEffect, useRef } from 'react';
import { Shield, Swords, ShieldCheck, X, Clock, Eye, Maximize2 } from 'lucide-react';
import type { GameState, BlockerChoiceInteraction } from '../../engine/types';
import { getCreatureEffectivePower } from '../../engine/combat';

interface BlockerModalProps {
  isOpen: boolean;
  interaction: BlockerChoiceInteraction | null;
  state: GameState;
  onStartArenaSelect: () => void;
  onPassBlock: () => void;
  onAutoForceBlock?: (blockerId: string) => void;
}

export const BlockerModal: React.FC<BlockerModalProps> = ({
  isOpen,
  interaction,
  state,
  onStartArenaSelect,
  onPassBlock,
  onAutoForceBlock
}) => {
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [isPeeking, setIsPeeking] = useState<boolean>(false);
  const onPassBlockRef = useRef(onPassBlock);
  onPassBlockRef.current = onPassBlock;
  const onAutoForceBlockRef = useRef(onAutoForceBlock);
  onAutoForceBlockRef.current = onAutoForceBlock;

  // Auto-restore whenever a new blocker interrupt begins
  useEffect(() => {
    setIsPeeking(false);
  }, [isOpen, interaction?.attackerId]);

  // Escape key toggles Peek Board while interrupt is active
  useEffect(() => {
    if (!isOpen || !interaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[data-modal="graveyard"]')) return;
      e.preventDefault();
      e.stopPropagation();
      setIsPeeking((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, interaction]);

  // 20-Second Countdown timer (preserved continuously while peeking)
  useEffect(() => {
    if (!isOpen || !interaction) return;

    setTimeLeft(20);
    const interval = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, interaction?.attackerId]);

  // Handle timeout expiration purely in effect (never pass null if forced blocker is mandatory)
  useEffect(() => {
    if (timeLeft === 0 && isOpen && interaction) {
      if (interaction.isMandatory && interaction.validBlockerIds.length > 0 && onAutoForceBlockRef.current) {
        onAutoForceBlockRef.current(interaction.validBlockerIds[0]);
      } else {
        onPassBlockRef.current();
      }
    }
  }, [timeLeft, isOpen, interaction]);

  if (!isOpen || !interaction) return null;

  if (isPeeking) {
    return (
      <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] lg:top-14 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-1rem)]">
        <button
          type="button"
          data-testid="peek-restore-pill"
          onClick={() => setIsPeeking(false)}
          className="flex items-center gap-2 min-h-[40px] lg:min-h-0 px-3.5 py-1.5 rounded-full bg-dark-surface-container-lowest/95 hover:bg-dark-surface-container-low border border-dark-error/75 text-dark-on-surface shadow-2xl backdrop-blur-md text-xs font-display font-bold whitespace-nowrap cursor-pointer transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <Shield className="w-3.5 h-3.5 text-dark-error shrink-0" />
          <span className="font-arena-mono tabular-nums truncate">Blocker Window ({timeLeft}s) &mdash; Restore</span>
          <Maximize2 className="w-3 h-3 text-dark-secondary shrink-0" />
        </button>
      </div>
    );
  }

  const defendingPlayer = interaction.defendingPlayer;
  const attackingPlayer = defendingPlayer === 'player' ? 'opponent' : 'player';

  const attacker = state.players[attackingPlayer].battleZone.find(
    (c) => c.instanceId === interaction.attackerId
  );
  const attackerPower = attacker
    ? getCreatureEffectivePower(
        attacker,
        true,
        state.players[attackingPlayer],
        state.players[defendingPlayer],
        false,
        state
      )
    : 0;
  const attackerImage = attacker
    ? attacker.card.imageAssetPath
      ? `/${attacker.card.imageAssetPath}`
      : attacker.card.imageUrl
    : '';

  const validBlockers = state.players[defendingPlayer].battleZone.filter((c) =>
    interaction.validBlockerIds.includes(c.instanceId)
  );

  const progressPercent = Math.max(0, Math.min(100, (timeLeft / 20) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="relative max-w-lg w-full max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[92dvh] bg-dark-surface-container-low border-2 border-dark-error/70 rounded-2xl p-3.5 sm:p-5 shadow-2xl shadow-black/70 flex flex-col gap-2.5 sm:gap-3.5 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow corner */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-dark-error/10 rounded-full blur-2xl pointer-events-none" />

        {/* Pinned Header: Countdown + Alert */}
        <div className="shrink-0 flex flex-col gap-2.5 sm:gap-3">
          {/* 20-Second Countdown Progress Bar + Peek Board */}
          <div className="w-full space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-arena-mono font-bold">
              <span className="flex items-center gap-1.5 text-dark-secondary">
                <Clock className="w-3.5 h-3.5 animate-spin shrink-0" style={{ animationDuration: '3s' }} />
                Action Window:
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums whitespace-nowrap border ${
                    timeLeft <= 5
                      ? 'bg-dark-error-container/40 text-dark-error border-dark-error/45 animate-pulse'
                      : 'bg-dark-surface-container-high text-dark-on-surface-variant border-dark-outline-variant/60'
                  }`}
                >
                  {timeLeft}s remaining
                </span>
                <button
                  type="button"
                  data-testid="peek-board-button"
                  onClick={() => setIsPeeking(true)}
                  title="Minimize modal to inspect the battlefield (Esc)"
                  className="flex items-center gap-1 min-h-[36px] lg:min-h-0 px-2.5 py-1 lg:px-2 lg:py-0.5 rounded bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant text-dark-primary hover:text-dark-on-surface text-[10.5px] font-display font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Eye className="w-3 h-3 shrink-0" />
                  <span>Peek Board</span>
                </button>
              </div>
            </div>
            <div className="w-full h-1.5 bg-dark-surface-container-lowest rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-1000 ease-linear rounded-full ${
                  timeLeft <= 5 ? 'bg-dark-error' : timeLeft <= 10 ? 'bg-dark-secondary' : 'bg-dark-primary'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Header Alert */}
          <div className="flex items-center gap-2.5 sm:gap-3 border-b border-dark-error/35 pb-2.5">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-dark-error-container/35 border border-dark-error/60 flex items-center justify-center text-dark-error shadow-md shrink-0">
              <Swords className="w-4 h-4 sm:w-5 sm:h-5 animate-pulse" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="font-display font-extrabold text-sm sm:text-lg text-dark-error tracking-wider leading-tight">
                  INCOMING ATTACK!
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-dark-error text-dark-on-error font-bold text-[9.5px] tracking-wider uppercase font-arena-mono shrink-0">
                  Block Step
                </span>
              </div>
              <p className="font-body text-[11px] sm:text-[11.5px] text-dark-on-surface-variant mt-0.5 leading-snug">
                Opponent declared an attack. Choose whether to intercept with one of your Blockers.
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar flex flex-col gap-2.5 sm:gap-3.5 pr-0.5">
          {/* Incoming Attacker Banner */}
          {attacker && (
            <div className="flex items-center gap-3 bg-dark-surface-container-lowest rounded-xl p-2.5 border border-dark-outline-variant/70">
              <div className="w-12 aspect-[491/682] rounded overflow-hidden shrink-0 border border-dark-outline-variant">
                <img
                  src={attackerImage}
                  alt={attacker.card.name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    if (attacker.card.imageUrl && target.src !== attacker.card.imageUrl) {
                      target.src = attacker.card.imageUrl;
                    }
                  }}
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-display font-bold text-dark-on-surface truncate">
                  {attacker.card.name}
                </div>
                <div className="text-[11px] text-dark-on-surface-variant font-arena-mono tabular-nums mt-0.5">
                  Effective Attacking Power:{' '}
                  <span className="text-dark-error font-bold">{attackerPower}</span>
                </div>
                <div className="text-[10px] font-body text-dark-outline mt-0.5">
                  Target:{' '}
                  <span className="text-dark-on-surface capitalize font-medium">
                    {state.combatState?.target.type === 'shield'
                      ? 'Shield Zone'
                      : state.combatState?.target.type === 'player'
                      ? 'Direct Attack (Player)'
                      : 'Tapped Creature'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Prompt message */}
          <div className="bg-dark-surface-container border border-dark-outline-variant/70 rounded-xl p-3 flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-dark-primary-container/30 border border-dark-primary/45 flex items-center justify-center text-dark-primary shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="font-body text-xs text-dark-on-surface min-w-0">
              {interaction.isMandatory ? (
                <>
                  <span className="text-dark-error font-bold">Forced Block Active:</span> You have{' '}
                  <strong className="text-dark-secondary font-arena-mono tabular-nums">{validBlockers.length} Forced Blocker(s)</strong> that must block if able.
                  <div className="text-[11px] text-dark-on-surface-variant mt-0.5">
                    Choose which forced blocker intercepts this attack.
                  </div>
                </>
              ) : (
                <>
                  You have <strong className="text-dark-secondary font-arena-mono tabular-nums">{validBlockers.length} Blocker(s)</strong> ready on the battlefield.
                  <div className="text-[11px] text-dark-on-surface-variant mt-0.5">
                    Do you want to intercept this attack with a blocker?
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Pinned Action Buttons */}
        <div className={`shrink-0 grid gap-2 sm:gap-3 pt-2 border-t border-dark-outline-variant/50 lg:border-t-0 lg:pt-1 ${interaction.isMandatory ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
          <button
            type="button"
            onClick={onStartArenaSelect}
            className="flex items-center justify-center gap-2 min-h-[44px] lg:min-h-0 py-2.5 px-3 rounded-xl font-display font-bold text-xs sm:text-sm bg-dark-primary hover:bg-dark-primary/90 text-dark-on-primary shadow-lg transition-all border border-dark-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{interaction.isMandatory ? 'Choose Forced Blocker' : 'Yes, Choose Blocker'}</span>
          </button>

          {!interaction.isMandatory && (
            <button
              type="button"
              onClick={onPassBlock}
              className="flex items-center justify-center gap-2 min-h-[44px] lg:min-h-0 py-2.5 px-3 rounded-xl font-display font-bold text-xs sm:text-sm bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface transition-all border border-dark-outline-variant cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>Pass / Do Not Block</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
