import React from 'react';
import { ScrollText, X } from 'lucide-react';
import type { MatchRecord } from '../../types/match';
import {
  parseLogTextWithCards,
  classifyLogSeverity,
  type LogSeverity
} from '../duel/duelLogUtils';
import type { CardDefinition } from '../../types/card';

/**
 * Severity row styling mirrored from the live Duel Log rail so a historical
 * match log reads identically to the in-game event log.
 */
const SEVERITY_ROW_CLASSES: Record<LogSeverity, string> = {
  muted: 'p-1.5 rounded-md bg-dark-surface-container-lowest/60 border border-dark-outline-variant/50 text-dark-outline text-[11px]',
  mana: 'p-2 rounded-lg bg-emerald-950/25 border border-emerald-500/30 border-l-2 border-l-emerald-400/80 text-emerald-100/90',
  summon: 'p-2 rounded-lg bg-dark-primary-container/20 border border-dark-primary/30 border-l-2 border-l-dark-primary text-dark-on-surface',
  combat: 'p-2 rounded-lg bg-dark-error-container/30 border border-dark-error/35 border-l-2 border-l-dark-error text-dark-on-error-container',
  trigger: 'p-2 rounded-lg bg-dark-secondary-container/25 border border-dark-secondary/45 border-l-2 border-l-dark-secondary text-dark-on-secondary-container shadow-sm',
  critical: 'p-2 rounded-lg bg-dark-error-container/50 border border-dark-error/60 border-l-2 border-l-dark-error text-dark-on-surface font-semibold shadow-md'
};

const SEVERITY_INDEX_CLASSES: Record<LogSeverity, string> = {
  muted: 'text-dark-outline/70',
  mana: 'text-emerald-400/90',
  summon: 'text-dark-primary',
  combat: 'text-dark-error',
  trigger: 'text-dark-secondary',
  critical: 'text-dark-error'
};

export interface MatchLogViewerProps {
  match: MatchRecord;
  onClose: () => void;
}

/**
 * Full-screen modal that renders the play-by-play log of a single past match.
 * Reuses the live Duel Log's severity classification and card-token parsing so
 * the historical log is visually identical to the in-game event rail.
 */
export const MatchLogViewer: React.FC<MatchLogViewerProps> = ({ match, onClose }) => {
  const isWin = match.result === 'win';

  React.useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const renderedLogs = React.useMemo(() => {
    const log = match.log ?? [];
    return log.map((entry) => ({
      severity: classifyLogSeverity(entry),
      tokens: parseLogTextWithCards(entry)
    }));
  }, [match.log]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-dark-surface-container-lowest/80 p-2 sm:p-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] backdrop-blur-md font-body"
      role="dialog"
      aria-modal="true"
      aria-label={`Match log — ${match.playerDeckName} vs ${match.opponentDeckName}`}
      onClick={onClose}
    >
      <div
        className="flex max-w-3xl w-full h-full max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:max-h-[90dvh] flex-col overflow-hidden rounded-2xl bg-dark-surface-container-low border border-dark-outline-variant shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="shrink-0 bg-dark-surface-container-lowest border-b border-dark-outline-variant px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-dark-secondary-container/25 border border-dark-secondary/45 flex items-center justify-center text-dark-secondary shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs font-display font-bold text-dark-on-surface tracking-wide truncate">
                Match Log
              </h2>
              <p className="text-[10px] font-arena-mono text-dark-on-surface-variant tabular-nums">
                {renderedLogs.length} entries
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close match log"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center p-2 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface-variant hover:text-dark-on-surface border border-dark-outline-variant transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Summary strip */}
        <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 border-b border-dark-outline-variant/60 text-xs min-w-0">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-display font-bold tracking-wider uppercase shrink-0 ${
              isWin
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-dark-error-container/35 text-dark-error border border-dark-error/45'
            }`}
          >
            {isWin ? 'Victory' : 'Defeat'}
          </span>
          <span className="text-dark-on-surface-variant break-words min-w-0">
            <span className="font-semibold text-dark-on-surface">{match.playerDeckName}</span>
            <span className="text-dark-outline"> vs </span>
            <span className="text-dark-on-surface-variant">{match.opponentDeckName}</span>
          </span>
          <span className="font-arena-mono text-dark-outline tabular-nums whitespace-nowrap">
            {match.turns} turns · {match.playerShieldsLeft}–{match.opponentShieldsLeft} shields
          </span>
        </div>

        {/* Scrollable log */}
        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-3 space-y-1.5 font-arena-mono text-xs"
          role="log"
          aria-live="polite"
        >
          {renderedLogs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center py-12 text-center text-dark-outline font-arena-mono text-xs gap-1">
              <ScrollText className="w-8 h-8 opacity-40 text-dark-secondary mb-1" />
              <p className="font-semibold text-dark-on-surface-variant">No log available.</p>
              <p className="text-[11px] text-dark-outline">
                This match was recorded before match logs were saved.
              </p>
            </div>
          ) : (
            renderedLogs.map(({ severity, tokens }, logIndex) => (
              <div
                key={logIndex}
                data-log-severity={severity}
                className={`${SEVERITY_ROW_CLASSES[severity]} leading-relaxed break-words [overflow-wrap:anywhere]`}
              >
                <span
                  className={`${SEVERITY_INDEX_CLASSES[severity]} font-bold mr-1.5 select-none text-[10px] tabular-nums`}
                >
                  #{logIndex + 1}
                </span>
                {tokens.map((token, tokenIdx) => {
                  const card = token.card as CardDefinition | undefined;
                  if (card) {
                    return (
                      <span
                        key={tokenIdx}
                        className="font-semibold text-dark-secondary"
                        title={`Inspect ${card.name}`}
                      >
                        {token.text}
                      </span>
                    );
                  }
                  return <span key={tokenIdx}>{token.text}</span>;
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default MatchLogViewer;
