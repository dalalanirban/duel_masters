import React, { useState, useEffect, useRef } from 'react';
import { Zap, ShieldAlert, ArrowRight, Clock, X, Eye, Maximize2 } from 'lucide-react';
import type { GameState, ShieldTriggerChoiceInteraction, CreatureInstance, PlayerId } from '../../engine/types';
import type { CardDefinition } from '../../types/card';
import { CivilizationIcon } from '../card/CivilizationIcon';
import { getSpellTargetRequirement } from '../../engine/targeting';

interface TriggerModalProps {
  isOpen: boolean;
  interaction: ShieldTriggerChoiceInteraction | null;
  state: GameState;
  onResolve: (shieldId: string, activate: boolean, targets?: string[]) => void;
  onStartArenaTargetSelect: (shieldId: string, card: CardDefinition, validTargetIds: string[]) => void;
}

/**
 * Helper to determine valid target creatures on the battlefield for a Shield Trigger card.
 * Delegates to the engine's canonical `getSpellTargetRequirement` (respecting Petrova, effective power, blockers, etc.).
 */
export function getTriggerTargetCandidates(
  card: CardDefinition,
  state: GameState,
  defendingPlayer: PlayerId
): CreatureInstance[] {
  const req = getSpellTargetRequirement(card, state, defendingPlayer);
  if (!req.requiresTarget || req.validTargetIds.length === 0) {
    return [];
  }
  const idSet = new Set(req.validTargetIds);
  return [
    ...state.players.player.battleZone,
    ...state.players.opponent.battleZone
  ].filter((c) => idSet.has(c.instanceId));
}

export const TriggerModal: React.FC<TriggerModalProps> = ({
  isOpen,
  interaction,
  state,
  onResolve,
  onStartArenaTargetSelect
}) => {
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [isPeeking, setIsPeeking] = useState<boolean>(false);
  const onResolveRef = useRef(onResolve);
  onResolveRef.current = onResolve;

  const triggers = interaction?.triggers || [];
  const currentTrigger = triggers[0];
  const currentShieldId = currentTrigger?.shieldId;

  // Auto-restore whenever a chained or new Shield Trigger begins
  useEffect(() => {
    setIsPeeking(false);
  }, [isOpen, currentShieldId]);

  // Escape key toggles Peek Board while interrupt is active
  useEffect(() => {
    if (!isOpen || !interaction || !currentShieldId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[data-modal="graveyard"]')) return;
      e.preventDefault();
      e.stopPropagation();
      setIsPeeking((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, interaction, currentShieldId]);

  // 20-Second Countdown Timer (preserved continuously while peeking)
  useEffect(() => {
    if (!isOpen || !interaction || !currentShieldId) return;

    setTimeLeft(20);
    const interval = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, currentShieldId]);

  // Handle timeout expiration purely in effect
  useEffect(() => {
    if (timeLeft === 0 && isOpen && interaction && currentShieldId) {
      onResolveRef.current(currentShieldId, false);
    }
  }, [timeLeft, isOpen, interaction, currentShieldId]);

  if (!isOpen || !interaction || !currentTrigger) return null;

  if (isPeeking) {
    return (
      <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] lg:top-14 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-1rem)]">
        <button
          type="button"
          data-testid="peek-restore-pill"
          onClick={() => setIsPeeking(false)}
          className="flex items-center gap-2 min-h-[40px] lg:min-h-0 px-3.5 py-1.5 rounded-full bg-dark-surface-container-lowest/95 hover:bg-dark-surface-container-low border border-dark-secondary/75 text-dark-on-surface shadow-2xl backdrop-blur-md text-xs font-display font-bold whitespace-nowrap cursor-pointer transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <Zap className="w-3.5 h-3.5 text-dark-secondary fill-current shrink-0" />
          <span className="font-arena-mono tabular-nums truncate">Shield Trigger ({timeLeft}s) &mdash; Restore</span>
          <Maximize2 className="w-3 h-3 text-dark-primary shrink-0" />
        </button>
      </div>
    );
  }

  const card = currentTrigger.card;
  const isCreature = card.type.includes('Creature');
  const imageSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;
  const defendingPlayer = interaction.player;

  const candidateTargets = getTriggerTargetCandidates(card, state, defendingPlayer);
  const needsTargetOnArena = candidateTargets.length > 0;

  const handleUseTrigger = () => {
    if (needsTargetOnArena) {
      // Transition to Battle Arena target selection so user can see all tapped/untapped cards and battlefield
      onStartArenaTargetSelect(currentTrigger.shieldId, card, candidateTargets.map((c) => c.instanceId));
    } else {
      // Resolves immediately for non-targeted triggers
      onResolve(currentTrigger.shieldId, true);
    }
  };

  const handleSkip = () => {
    onResolve(currentTrigger.shieldId, false);
  };

  const progressPercent = Math.max(0, Math.min(100, (timeLeft / 20) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="relative max-w-lg w-full max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[92dvh] bg-dark-surface-container-low border-2 border-dark-secondary/75 rounded-2xl p-3.5 sm:p-5 shadow-2xl shadow-black/70 flex flex-col gap-2.5 sm:gap-3.5 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow corner element */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-dark-secondary/10 rounded-full blur-2xl pointer-events-none" />

        {/* Pinned Header: Countdown + Alert */}
        <div className="shrink-0 flex flex-col gap-2.5 sm:gap-3">
          {/* 20-Second Countdown Progress Bar + Peek Board */}
          <div className="w-full space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-arena-mono font-bold">
              <span className="flex items-center gap-1.5 text-dark-secondary">
                <Clock className="w-3.5 h-3.5 animate-spin shrink-0" style={{ animationDuration: '3s' }} />
                Shield Trigger Window:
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

          {/* Header Alert Banner */}
          <div className="flex items-center gap-2.5 sm:gap-3 border-b border-dark-secondary/35 pb-2.5">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-dark-secondary-container/30 border border-dark-secondary/60 flex items-center justify-center text-dark-secondary shadow-md shrink-0">
              <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5 animate-pulse" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="font-display font-extrabold text-sm sm:text-lg text-dark-secondary tracking-wider leading-tight">
                  SHIELD TRIGGER ACTIVATED!
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-dark-secondary text-dark-on-secondary font-bold text-[9.5px] tracking-wider uppercase font-arena-mono shrink-0">
                  Free Cast (0 Mana)
                </span>
              </div>
              <p className="font-body text-[11px] sm:text-[11.5px] text-dark-on-surface-variant mt-0.5 leading-snug">
                A broken shield revealed a Shield Trigger! You can cast or summon it immediately for no cost.
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Trigger Card Display */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-3.5 items-center bg-dark-surface-container-lowest rounded-xl p-3 border border-dark-outline-variant/70">
            <div className="w-20 sm:w-24 [@media(max-height:500px)]:w-16 aspect-[491/682] rounded-lg overflow-hidden shrink-0 border border-dark-secondary/70 shadow-lg">
              <img
                src={imageSrc}
                alt={card.name}
                className="w-full h-full object-cover"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  if (card.imageUrl && target.src !== card.imageUrl) {
                    target.src = card.imageUrl;
                  }
                }}
              />
            </div>

            <div className="w-full flex-1 space-y-1.5 text-left min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <CivilizationIcon civilization={card.civilizations[0]} className="w-3.5 h-3.5 shrink-0" />
                <h4 className="font-display font-bold text-sm text-dark-on-surface truncate">{card.name}</h4>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[10px] text-dark-on-surface-variant font-arena-mono tabular-nums">
                <span className="px-1.5 py-0.5 rounded bg-dark-surface-container-high text-dark-on-surface">
                  {card.type}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-dark-secondary-container/25 border border-dark-secondary/40 text-dark-secondary font-bold">
                  Cost: 0 (Normal: {card.manaCost})
                </span>
                {card.power && (
                  <span className="px-1.5 py-0.5 rounded bg-dark-tertiary-container/30 border border-dark-tertiary/40 text-dark-tertiary font-bold">
                    Power: {card.power}
                  </span>
                )}
              </div>

              <p className="font-body text-[11px] text-dark-on-surface-variant bg-dark-surface-container p-2 rounded-lg border border-dark-outline-variant/60 sm:line-clamp-3 break-words leading-relaxed">
                {card.rulesText || 'No effect text.'}
              </p>
            </div>
          </div>
        </div>

        {/* Pinned Action Buttons */}
        <div className="shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-2.5 border-t border-dark-outline-variant/60 pt-2.5">
          <span className="font-body text-[10.5px] text-dark-on-surface-variant">
            Skipping will put this card into your hand.
          </span>

          <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap items-stretch sm:items-center sm:justify-end gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={handleSkip}
              className="min-h-[44px] lg:min-h-0 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-body text-xs font-semibold text-dark-on-surface-variant hover:text-dark-on-surface bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant transition-colors cursor-pointer sm:whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>Skip (Keep in Hand)</span>
            </button>

            <button
              type="button"
              onClick={handleUseTrigger}
              className="min-h-[44px] lg:min-h-0 flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold font-display tracking-wider text-center bg-dark-secondary hover:bg-dark-secondary/90 text-dark-on-secondary shadow-lg transition-all cursor-pointer sm:whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Zap className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>
                {needsTargetOnArena
                  ? 'Yes, Choose Target on Arena'
                  : isCreature
                  ? 'Yes, Summon Creature'
                  : 'Yes, Cast Spell'}
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
