import React, { useState, useEffect, useRef } from 'react';
import { X, Save, CheckCircle2, AlertTriangle } from 'lucide-react';

interface Props {
  isOpen: boolean;
  deckName: string;
  totalCards: number;
  hasCopyViolations?: boolean;
  onClose: () => void;
  onSave: (name: string) => void;
}

export const SaveDeckModal: React.FC<Props> = ({
  isOpen,
  deckName,
  totalCards,
  hasCopyViolations = false,
  onClose,
  onSave
}) => {
  const [name, setName] = useState(deckName);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync internal name state and select input when modal opens
  useEffect(() => {
    if (isOpen) {
      setName(deckName);
      const timer = setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, deckName]);

  // Listen to Escape key to close modal
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const trimmedName = name.trim();
  const isNameValid = trimmedName.length > 0;
  const isLegalSize = totalCards >= 40 && !hasCopyViolations;
  const isDraft = totalCards < 40 && !hasCopyViolations;
  const canSave = isNameValid && !hasCopyViolations;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    onSave(trimmedName);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center safe-p-modal sm:p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-deck-title"
        className="relative flex flex-col max-w-md w-full max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-dark-outline-variant/70 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-dark-secondary-container/25 border border-dark-secondary/45 flex items-center justify-center text-dark-secondary shrink-0">
              <Save className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="save-deck-title" className="text-base sm:text-lg font-display font-bold text-dark-on-surface tracking-tight truncate">
                Save Custom Deck
              </h3>
              <p className="text-xs font-body text-dark-on-surface-variant truncate">
                Save your deck build to local browser storage
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 rounded-full bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form with Scrollable Body & Pinned Footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto touch-scroll-y custom-scrollbar px-4 sm:px-6 py-4 space-y-4">
            {/* Status Badge */}
            {hasCopyViolations ? (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-dark-error-container/35 border border-dark-error/45 text-dark-on-error-container text-xs font-body font-semibold">
                <AlertTriangle className="w-4 h-4 text-dark-error shrink-0" />
                <span>
                  Exceeds 4 copies per canonical card name &mdash; trim duplicates before saving.
                </span>
              </div>
            ) : isLegalSize ? (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-civ-nature/20 border border-civ-nature/50 text-emerald-300 text-xs font-body font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span><span className="font-arena-mono tabular-nums">{totalCards}</span> Cards (40+ Legal) - Ready to save</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 text-dark-on-secondary-container text-xs font-body font-semibold">
                <AlertTriangle className="w-4 h-4 text-dark-secondary shrink-0" />
                <span>
                  <span className="font-arena-mono tabular-nums">{totalCards}</span> Cards (Draft Deck) - Saving draft allowed (<span className="font-arena-mono tabular-nums">{40 - totalCards}</span> more card{40 - totalCards === 1 ? '' : 's'} needed for 40+ duel legality)
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="save-deck-name-input"
                className="block text-xs font-body font-bold uppercase tracking-wider text-dark-on-surface-variant mb-1.5"
              >
                Deck Name
              </label>
              <input
                id="save-deck-name-input"
                ref={inputRef}
                type="text"
                autoFocus
                value={name}
                onChange={e => setName(e.target.value)}
                onFocus={e => e.target.select()}
                placeholder="Enter deck name..."
                maxLength={60}
                className={`w-full min-h-[44px] sm:min-h-0 px-3.5 py-2.5 rounded-xl bg-dark-surface-container-lowest border text-base sm:text-sm font-body text-dark-on-surface placeholder:text-dark-outline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 transition-colors ${
                  !isNameValid
                    ? 'border-dark-error/70 focus:border-dark-error'
                    : 'border-dark-outline-variant focus:border-dark-primary'
                }`}
              />
              {!isNameValid && (
                <p className="text-xs font-body text-dark-error flex items-center gap-1 mt-1.5 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Deck name cannot be empty
                </p>
              )}
            </div>
          </div>

          {/* Action Buttons in Pinned Footer */}
          <div className="shrink-0 px-4 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:pb-5 border-t border-dark-outline-variant/70 flex items-center justify-end gap-2.5 bg-dark-surface-container-low">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none flex items-center justify-center min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/70 text-dark-on-surface-variant hover:text-dark-on-surface text-xs font-body font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={!canSave}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl bg-dark-primary hover:brightness-110 text-dark-on-primary font-body font-bold shadow-md text-xs transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Save className="w-3.5 h-3.5" />
              {isDraft ? 'Save Draft' : 'Save Deck'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
