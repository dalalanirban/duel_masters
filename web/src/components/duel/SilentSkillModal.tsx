import React, { useEffect } from 'react';
import { Eye, Moon, RefreshCw, Sparkles } from 'lucide-react';
import type { CardDefinition } from '../../types/card';
import type { SilentSkillChoiceInteraction } from '../../engine/types';
import { getInspectorClearOverlayPositionClass } from './interactionUiHelpers';

interface SilentSkillModalProps {
  isOpen: boolean;
  interaction: SilentSkillChoiceInteraction | null;
  isInspectorCollapsed?: boolean;
  onResolve: (activate: boolean) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
}

export const SilentSkillModal: React.FC<SilentSkillModalProps> = ({
  isOpen,
  interaction,
  isInspectorCollapsed = false,
  onResolve,
  onInspectCard,
  onHoverCard
}) => {
  useEffect(() => {
    if (!isOpen) {
      onHoverCard?.(null);
    }
    return () => {
      onHoverCard?.(null);
    };
  }, [isOpen, interaction, onHoverCard]);

  if (!isOpen || !interaction) return null;

  const { card, remainingCreatureIds } = interaction;
  const imgSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;

  const handleResolve = (activate: boolean) => {
    onHoverCard?.(null);
    onResolve(activate);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className={`${getInspectorClearOverlayPositionClass(isInspectorCollapsed)} z-50 flex items-center justify-center bg-dark-surface-container-lowest/80 backdrop-blur-md pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-3`}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[92dvh] flex flex-col rounded-2xl bg-dark-surface-container-low border border-civ-darkness/60 shadow-2xl shadow-black/70 overflow-hidden">
        <div className="shrink-0 px-3.5 py-3 sm:px-5 sm:py-4 border-b border-dark-outline-variant/60 bg-dark-surface-container flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-civ-darkness/30 border border-civ-darkness/60 shrink-0">
              <Moon className="w-4 h-4 text-dark-on-surface" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm sm:text-base text-dark-on-surface tracking-wide leading-tight">
                Silent Skill Activation
              </h3>
              <p className="font-body text-[11px] text-dark-on-surface-variant">
                Start of Turn &bull; Before Untap &amp; Draw
              </p>
            </div>
          </div>
          {remainingCreatureIds.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-arena-mono tabular-nums bg-dark-surface-container-lowest text-dark-on-surface-variant border border-dark-outline-variant shrink-0">
              +{remainingCreatureIds.length} queued
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar p-3.5 sm:p-5 flex flex-col sm:flex-row gap-3 sm:gap-4 items-center sm:items-start">
          <div
            onMouseEnter={() => onHoverCard?.(card)}
            onMouseLeave={() => onHoverCard?.(null)}
            className="relative w-24 sm:w-28 [@media(max-height:500px)]:w-20 shrink-0 rounded-xl overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest shadow-lg"
          >
            {imgSrc ? (
              <img src={imgSrc} alt={card.name} className="w-full h-auto object-cover" />
            ) : (
              <div className="aspect-[5/7] flex items-center justify-center p-2 text-center font-body text-xs text-dark-on-surface-variant">
                {card.name}
              </div>
            )}
            {onInspectCard && (
              <button
                type="button"
                onClick={() => onInspectCard(card)}
                className="absolute bottom-1.5 right-1.5 min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 flex items-center justify-center p-1 rounded bg-dark-surface-container-lowest/90 hover:bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                title="Inspect card"
                aria-label={`Inspect ${card.name}`}
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-full flex-1 min-w-0 text-left">
            <h4 className="font-display text-sm font-bold text-dark-on-surface break-words">{card.name}</h4>
            <p className="font-body text-xs text-dark-on-surface-variant mt-1.5 leading-relaxed">
              This creature is tapped at the start of your turn. Instead of untapping it, you may keep it tapped to activate its Silent Skill:
            </p>
            <div className="mt-2.5 p-2.5 rounded-lg bg-dark-surface-container-lowest border border-civ-darkness/45 font-body text-xs text-dark-on-surface whitespace-pre-line break-words">
              {card.rulesText}
            </div>
          </div>
        </div>

        <div className="shrink-0 px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-t border-dark-outline-variant/60 bg-dark-surface-container flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => handleResolve(false)}
            className="w-full sm:w-auto min-h-[44px] lg:min-h-0 px-4 py-2 rounded-lg text-xs font-body font-semibold bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface border border-dark-outline-variant flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <RefreshCw className="w-3.5 h-3.5 text-dark-primary shrink-0" />
            <span>Untap Normally</span>
          </button>

          <button
            type="button"
            onClick={() => handleResolve(true)}
            className="w-full sm:w-auto min-h-[44px] lg:min-h-0 px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider bg-dark-primary hover:bg-dark-primary/90 text-dark-on-primary flex items-center justify-center gap-1.5 shadow-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Keep Tapped &amp; Activate</span>
          </button>
        </div>
      </div>
    </div>
  );
};
