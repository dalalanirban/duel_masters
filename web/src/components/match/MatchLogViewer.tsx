import React from 'react';
import { ScrollText, X } from 'lucide-react';
import type { MatchRecord } from '../../types/match';
import {
  parseLogTextWithCards,
  classifyLogSeverity,
  type LogSeverity
} from '../duel/duelLogUtils';
import type { CardDefinition } from '@duel-masters/types/card';

/**
 * Severity row styling mirrored from the live Duel Log rail so a historical
 * match log reads identically to the in-game event log.
 */
const SEVERITY_ROW_CLASSES: Record<LogSeverity, string> = {
  muted: 'p-1.5 rounded-md bg-slate-950/35 border border-slate-800/45 text-slate-500 text-[11px]',
  mana: 'p-2 rounded-lg bg-emerald-950/20 border border-emerald-500/25 border-l-2 border-l-emerald-400/80 text-emerald-100/90',
  summon: 'p-2 rounded-lg bg-sky-950/25 border border-sky-500/30 border-l-2 border-l-sky-400 text-slate-200',
  combat: 'p-2 rounded-lg bg-rose-950/30 border border-rose-500/35 border-l-2 border-l-rose-400 text-rose-100',
  trigger: 'p-2 rounded-lg bg-amber-950/35 border border-amber-500/45 border-l-2 border-l-amber-400 text-amber-100 shadow-sm shadow-amber-950/25',
  critical: 'p-2 rounded-lg bg-red-950/50 border border-red-500/60 border-l-2 border-l-red-400 text-white font-semibold shadow-md shadow-red-950/35'
};

const SEVERITY_INDEX_CLASSES: Record<LogSeverity, string> = {
  muted: 'text-slate-600',
  mana: 'text-emerald-400/90',
  summon: 'text-sky-400',
  combat: 'text-rose-400',
  trigger: 'text-amber-400',
  critical: 'text-red-400'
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

  const renderedLogs = React.useMemo(() => {
    const log = match.log ?? [];
    return log.map((entry) => ({
      severity: classifyLogSeverity(entry),
      tokens: parseLogTextWithCards(entry)
    }));
  }, [match.log]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Match log — ${match.playerDeckName} vs ${match.opponentDeckName}`}
      onClick={onClose}
    >
      <div
        className="flex max-w-3xl w-full h-full max-h-[90vh] flex-col overflow-hidden rounded-2xl bg-slate-900/95 border border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="shrink-0 bg-slate-950/80 border-b border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs font-cinzel font-bold text-slate-200 tracking-wide truncate">
                Match Log
              </h2>
              <p className="text-[10px] font-mono text-slate-400 tabular-nums">
                {renderedLogs.length} entries
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close match log"
            className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Summary strip */}
        <div className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-slate-800/70 text-xs">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-cinzel font-bold tracking-wider uppercase ${
              isWin
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
            }`}
          >
            {isWin ? 'Victory' : 'Defeat'}
          </span>
          <span className="text-slate-400">
            <span className="font-semibold text-white">{match.playerDeckName}</span>
            <span className="text-slate-500"> vs </span>
            <span className="text-slate-200">{match.opponentDeckName}</span>
          </span>
          <span className="text-slate-500">
            {match.turns} turns · {match.playerShieldsLeft}–{match.opponentShieldsLeft} shields
          </span>
        </div>

        {/* Scrollable log */}
        <div
          className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 space-y-1.5 font-mono text-xs"
          role="log"
          aria-live="polite"
        >
          {renderedLogs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center py-12 text-center text-slate-500 font-mono text-xs gap-1">
              <ScrollText className="w-8 h-8 opacity-30 text-amber-500 mb-1" />
              <p className="font-semibold text-slate-400">No log available.</p>
              <p className="text-[11px] text-slate-600">
                This match was recorded before match logs were saved.
              </p>
            </div>
          ) : (
            renderedLogs.map(({ severity, tokens }, logIndex) => (
              <div
                key={logIndex}
                data-log-severity={severity}
                className={`${SEVERITY_ROW_CLASSES[severity]} leading-relaxed`}
              >
                <span
                  className={`${SEVERITY_INDEX_CLASSES[severity]} font-bold mr-1.5 select-none text-[10px]`}
                >
                  #{logIndex + 1}
                </span>
                {tokens.map((token, tokenIdx) => {
                  const card = token.card as CardDefinition | undefined;
                  if (card) {
                    return (
                      <span
                        key={tokenIdx}
                        className="font-semibold text-amber-300"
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
