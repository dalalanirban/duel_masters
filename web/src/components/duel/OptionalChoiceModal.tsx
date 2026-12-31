import React, { useEffect, useState } from 'react';
import { Sparkles, Check, X, HelpCircle, Eye, Maximize2 } from 'lucide-react';
import type { CardDefinition } from '../../types/card';

interface OptionalChoiceModalProps {
  isOpen: boolean;
  abilityName: string;
  prompt: string;
  sourceCard?: CardDefinition | null;
  onAccept: () => void;
  onDecline: () => void;
}

export const OptionalChoiceModal: React.FC<OptionalChoiceModalProps> = ({
  isOpen,
  abilityName,
  prompt,
  sourceCard,
  onAccept,
  onDecline
}) => {
  const [isPeeking, setIsPeeking] = useState<boolean>(false);

  useEffect(() => {
    setIsPeeking(false);
  }, [isOpen, abilityName, prompt]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[data-modal="graveyard"]')) return;
      e.preventDefault();
      e.stopPropagation();
      setIsPeeking((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  if (isPeeking) {
    return (
      <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] lg:top-14 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-1rem)]">
        <button
          type="button"
          data-testid="peek-restore-pill"
          onClick={() => setIsPeeking(false)}
          className="flex items-center gap-2 min-h-[40px] lg:min-h-0 px-3.5 py-1.5 rounded-full bg-dark-surface-container-lowest/95 hover:bg-dark-surface-container-low border border-dark-secondary/70 text-dark-on-surface shadow-2xl backdrop-blur-md text-xs font-display font-bold whitespace-nowrap cursor-pointer transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <Sparkles className="w-3.5 h-3.5 text-dark-secondary shrink-0" />
          <span className="truncate max-w-[220px] sm:max-w-xs">
            {abilityName} &mdash; Restore
          </span>
          <Maximize2 className="w-3 h-3 text-dark-primary shrink-0" />
        </button>
      </div>
    );
  }

  const imageSrc = sourceCard
    ? (sourceCard.imageAssetPath ? `/${sourceCard.imageAssetPath}` : sourceCard.imageUrl)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="optional-modal-title"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="relative w-full max-w-md max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[92dvh] bg-dark-surface-container-low border border-dark-secondary/45 rounded-2xl p-3.5 sm:p-5 shadow-2xl shadow-black/70 overflow-hidden flex flex-col gap-3 sm:gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle decorative glow */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
          <div className="absolute -top-16 -right-16 w-32 h-32 bg-dark-secondary/10 rounded-full blur-2xl" />
        </div>

        {/* Pinned Header + Peek Board */}
        <div className="shrink-0 flex items-center justify-between gap-2.5 border-b border-dark-outline-variant/60 pb-2.5 sm:pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 flex items-center justify-center text-dark-secondary shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-body font-bold uppercase tracking-wider text-dark-secondary">
                Optional Ability Trigger
              </div>
              <h3
                id="optional-modal-title"
                className="text-sm font-display font-bold text-dark-on-surface tracking-wide truncate"
              >
                {abilityName}
              </h3>
            </div>
          </div>

          <button
            type="button"
            data-testid="peek-board-button"
            onClick={() => setIsPeeking(true)}
            title="Minimize modal to inspect the battlefield (Esc)"
            className="flex items-center gap-1 min-h-[36px] lg:min-h-0 px-2.5 py-1 lg:px-2 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant text-dark-primary hover:text-dark-on-surface text-[10.5px] font-display font-bold transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>Peek Board</span>
          </button>
        </div>

        {/* Scrollable Body content with card thumbnail & prompt */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
          <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 bg-dark-surface-container-lowest border border-dark-outline-variant/70 rounded-xl p-3">
            {imageSrc && (
              <div className="w-12 sm:w-14 aspect-[491/682] rounded-md overflow-hidden border border-dark-outline-variant shrink-0 shadow-md">
                <img
                  src={imageSrc}
                  alt={sourceCard?.name || 'Card'}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-start gap-1.5 text-xs text-dark-on-surface leading-relaxed font-body break-words">
                <HelpCircle className="w-3.5 h-3.5 text-dark-secondary shrink-0 mt-0.5" />
                <span>{prompt}</span>
              </div>
              <p className="text-[10px] font-body text-dark-on-surface-variant mt-1 italic">
                This ability is optional (&quot;may&quot;). You can choose whether to activate it now.
              </p>
            </div>
          </div>
        </div>

        {/* Pinned Action Buttons */}
        <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2 sm:gap-2.5 pt-2 border-t border-dark-outline-variant/50 lg:border-t-0 lg:pt-1">
          <button
            type="button"
            onClick={onDecline}
            className="w-full sm:flex-1 sm:min-w-[140px] min-h-[44px] lg:min-h-0 flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-dark-outline-variant bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface font-display font-bold text-xs transition-colors cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-3.5 h-3.5 text-dark-on-surface-variant shrink-0" />
            <span>Skip / Don&apos;t Use</span>
          </button>

          <button
            type="button"
            onClick={onAccept}
            className="w-full sm:flex-1 sm:min-w-[140px] min-h-[44px] lg:min-h-0 flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-dark-secondary hover:bg-dark-secondary/90 text-dark-on-secondary font-display font-bold text-xs transition-all shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <Check className="w-3.5 h-3.5 text-dark-on-secondary shrink-0" />
            <span>Use Ability</span>
          </button>
        </div>
      </div>
    </div>
  );
};
