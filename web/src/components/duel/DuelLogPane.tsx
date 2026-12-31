import React, { useRef, useEffect, useMemo, useState } from 'react';
import { Bot, Flag, History, LogOut, RotateCcw, X } from 'lucide-react';
import type { CardDefinition } from '../../types/card';
import {
  parseLogTextWithCards,
  classifyLogSeverity,
  type LogToken,
  type LogSeverity
} from './duelLogUtils';

export { parseLogTextWithCards, classifyLogSeverity, type LogToken, type LogSeverity };

const SEVERITY_BORDER_CLASSES: Record<LogSeverity, string> = {
  muted: 'border-l-dark-outline-variant text-dark-on-surface-variant',
  mana: 'border-l-civ-nature text-dark-on-surface',
  summon: 'border-l-dark-primary text-dark-on-surface',
  combat: 'border-l-dark-secondary text-dark-on-surface',
  trigger: 'border-l-civ-light text-dark-tertiary',
  critical: 'border-l-dark-error text-dark-error font-semibold'
};

export interface DuelLogPaneProps {
  actionLog: string[];
  activePlayer: 'player' | 'opponent';
  phase: string;
  isAutoPlayOpponent: boolean;
  onToggleAutoPlay: () => void;
  onRestart: () => void;
  onConcede?: () => void;
  onLeavePvpRoom?: () => void;
  onExit?: () => void;
  onInspectCard?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
  onClose?: () => void;
  onCollapse?: () => void;
  isCollapsed?: boolean;
  embedded?: boolean;
  isActive?: boolean;
  className?: string;
}

export const DuelLogPane: React.FC<DuelLogPaneProps> = ({
  actionLog,
  isAutoPlayOpponent,
  onToggleAutoPlay,
  onRestart,
  onConcede,
  onLeavePvpRoom,
  onExit,
  onInspectCard,
  onHoverCard,
  onClose,
  embedded = false,
  isActive = true,
  className = ''
}) => {
  const logContainerRef = useRef<HTMLDivElement>(null);
  const [confirmingConcede, setConfirmingConcede] = useState(false);

  useEffect(() => {
    if (!confirmingConcede) return;
    const timer = setTimeout(() => setConfirmingConcede(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmingConcede]);

  useEffect(() => {
    if (isActive && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [actionLog.length, isActive]);

  const parsedLogs = useMemo(() => {
    return actionLog.map((log) => ({
      severity: classifyLogSeverity(log),
      tokens: parseLogTextWithCards(log)
    }));
  }, [actionLog]);

  const wrapperClass = embedded
    ? `h-full rounded-md bg-dark-surface-container-low p-3 border border-dark-outline-variant/50 flex flex-col gap-2 overflow-hidden ${className}`
    : `h-full flex flex-col bg-dark-surface-container-low border-l border-dark-outline-variant/50 text-dark-on-surface select-none overflow-hidden p-3 gap-2 ${className}`;

  const Wrapper = embedded ? 'div' : 'aside';

  return (
    <Wrapper className={wrapperClass} aria-label="Duel Event Log">
      {/* Header */}
      <header className="shrink-0 flex items-center justify-between gap-2 pb-1.5 border-b border-dark-outline-variant/40">
        <div className="min-w-0">
          <h2 className="font-title text-[15px] font-semibold text-dark-on-surface truncate">
            Turn History
          </h2>
          <span className="font-arena-mono text-[11px] text-dark-on-surface-variant tabular-nums">
            {actionLog.length} events
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!onConcede && (
            <button
              type="button"
              onClick={onToggleAutoPlay}
              className={`inline-flex items-center justify-center gap-1 min-h-[40px] lg:min-h-0 px-2.5 lg:px-2 py-1 rounded text-[11px] font-label font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
                isAutoPlayOpponent
                  ? 'bg-dark-surface-container-high border-dark-primary/50 text-dark-primary'
                  : 'bg-dark-surface-container border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
              title={isAutoPlayOpponent ? 'AI Auto-Play ON' : 'AI Auto-Play OFF'}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{isAutoPlayOpponent ? 'Auto' : 'Step'}</span>
            </button>
          )}

          {onConcede ? (
            <button
              type="button"
              onClick={() => {
                if (!confirmingConcede) {
                  setConfirmingConcede(true);
                  return;
                }
                setConfirmingConcede(false);
                onConcede();
              }}
              className={`inline-flex items-center justify-center gap-1 min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 p-1.5 rounded border text-[11px] font-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-error cursor-pointer ${
                confirmingConcede
                  ? 'bg-dark-error-container border-dark-error text-dark-on-error-container px-2'
                  : 'bg-dark-surface-container hover:bg-dark-error-container text-dark-error border-dark-outline-variant/50'
              }`}
              title={confirmingConcede ? 'Click again to confirm concede' : 'Concede Duel'}
              aria-label={confirmingConcede ? 'Confirm concede duel' : 'Concede Duel'}
            >
              <Flag className="w-3.5 h-3.5" />
              {confirmingConcede && <span>Confirm?</span>}
            </button>
          ) : (
            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 p-1.5 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface border border-dark-outline-variant/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              title="Restart Duel"
              aria-label="Restart Duel"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {!embedded && (onLeavePvpRoom || onExit) && (
            <button
              type="button"
              onClick={onLeavePvpRoom ?? onExit}
              className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 p-1.5 rounded bg-dark-surface-container hover:bg-dark-error-container text-dark-on-surface-variant hover:text-dark-on-error-container border border-dark-outline-variant/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-error cursor-pointer"
              title={onLeavePvpRoom ? 'Leave PvP Room' : 'Leave Duel'}
              aria-label={onLeavePvpRoom ? 'Leave PvP Room' : 'Leave Duel'}
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 p-1.5 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              aria-label="Close Controls & Log"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Scrollable entries */}
      <div
        ref={logContainerRef}
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar space-y-2 pr-0.5"
        role="log"
        aria-live="polite"
      >
        {actionLog.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-4 text-center text-dark-on-surface-variant">
            <History className="w-7 h-7 mb-2 opacity-40 text-dark-primary" />
            <p className="font-title text-sm font-semibold text-dark-on-surface">
              Duel initialized
            </p>
            <p className="font-body text-xs mt-1">
              Turn events will appear here in real time.
            </p>
          </div>
        ) : (
          parsedLogs.map(({ severity, tokens }, logIndex) => (
            <div
              key={logIndex}
              data-log-severity={severity}
              className={`p-2 rounded bg-dark-surface-container border-l-2 leading-relaxed ${SEVERITY_BORDER_CLASSES[severity]}`}
            >
              <span className="block font-arena-mono text-[10px] text-dark-on-surface-variant tabular-nums mb-0.5">
                #{logIndex + 1}
              </span>
              <p className="font-body text-xs text-dark-on-surface break-words">
                {tokens.map((token, tokenIdx) => {
                  if (token.card) {
                    const card = token.card;
                    return (
                      <span
                        key={tokenIdx}
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectCard?.(card);
                          onHoverCard?.(card);
                        }}
                        onMouseEnter={() => onHoverCard?.(card)}
                        onMouseLeave={() => onHoverCard?.(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onInspectCard?.(card);
                            onHoverCard?.(card);
                          }
                        }}
                        className="cursor-pointer underline decoration-dark-primary/60 text-dark-primary hover:text-dark-on-surface font-semibold transition-colors"
                        title={`Inspect ${card.name}`}
                      >
                        {token.text}
                      </span>
                    );
                  }
                  return <span key={tokenIdx}>{token.text}</span>;
                })}
              </p>
            </div>
          ))
        )}
      </div>
    </Wrapper>
  );
};
