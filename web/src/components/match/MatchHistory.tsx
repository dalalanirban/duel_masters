import React, { useMemo, useState } from 'react';
import {
  Trophy,
  Skull,
  RotateCcw,
  Trash2,
  Swords,
  History,
  Filter,
  ScrollText
} from 'lucide-react';
import type { ResultFilter } from './matchFilters';
import { filterMatches, uniquePlayerDecks } from './matchFilters';
import { useMatchHistory } from '../../hooks/useMatchHistory';
import type { MatchRecord } from '../../types/match';
import { MatchLogViewer } from './MatchLogViewer';

const RESULT_LABELS: Record<MatchRecord['result'], string> = {
  win: 'Victory',
  loss: 'Defeat'
};

function formatMatchDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export interface MatchHistoryProps {
  /** Called when the player chooses to rematch a past opponent deck. */
  onRematch: (opponentDeckName: string) => void;
}

const ResultBadge: React.FC<{ result: MatchRecord['result'] }> = ({ result }) => {
  const isWin = result === 'win';
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-display font-bold tracking-wider uppercase ${
        isWin
          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
          : 'bg-dark-error-container/35 text-dark-error border border-dark-error/45'
      }`}
    >
      {isWin ? (
        <Trophy className="w-3 h-3" />
      ) : (
        <Skull className="w-3 h-3" />
      )}
      {RESULT_LABELS[result]}
    </span>
  );
};

export const MatchHistory: React.FC<MatchHistoryProps> = ({ onRematch }) => {
  const { matches, deleteMatch } = useMatchHistory();

  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');
  const [deckFilter, setDeckFilter] = useState<string>('');
  const [viewingMatch, setViewingMatch] = useState<MatchRecord | null>(null);

  const decks = useMemo(() => uniquePlayerDecks(matches), [matches]);

  const displayed = useMemo(
    () => filterMatches(matches, resultFilter, deckFilter),
    [matches, resultFilter, deckFilter]
  );

  const stats = useMemo(() => {
    const wins = matches.filter((m) => m.result === 'win').length;
    const losses = matches.length - wins;
    return { total: matches.length, wins, losses };
  }, [matches]);

  const activeDeckOptions = useMemo(() => {
    if (!deckFilter) return [];
    return decks.filter((d) => d.toLowerCase().includes(deckFilter.toLowerCase()));
  }, [deckFilter, decks]);

  const clearFilters = () => {
    setResultFilter('all');
    setDeckFilter('');
  };

  const hasActiveFilters = resultFilter !== 'all' || deckFilter.length > 0;

  return (
    <>
      <div className="relative flex flex-col h-full min-h-0 min-w-0 w-full font-body">
      {/* Header + tally */}
      <div className="rounded-2xl bg-dark-surface-container-low border border-dark-outline-variant p-4 sm:p-5 mb-3 sm:mb-4 shrink-0">
        <div className="flex items-start justify-between gap-3 sm:gap-4 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 text-dark-secondary shrink-0">
              <History className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-lg tracking-wider text-dark-on-surface">
                Match History
              </h2>
              <p className="text-xs text-dark-on-surface-variant mt-0.5">
                Your recorded Duel Battle Arena results.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60 p-2.5 sm:p-3 text-center">
            <p className="text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase">
              Played
            </p>
            <p className="font-arena-mono font-bold text-xl text-dark-on-surface mt-1 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60 p-2.5 sm:p-3 text-center">
            <p className="text-[10px] font-display font-semibold tracking-wider text-emerald-400 uppercase">
              Wins
            </p>
            <p className="font-arena-mono font-bold text-xl text-emerald-300 mt-1 tabular-nums">
              {stats.wins}
            </p>
          </div>
          <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60 p-2.5 sm:p-3 text-center">
            <p className="text-[10px] font-display font-semibold tracking-wider text-dark-error uppercase">
              Losses
            </p>
            <p className="font-arena-mono font-bold text-xl text-dark-error mt-1 tabular-nums">
              {stats.losses}
            </p>
          </div>
        </div>
      </div>

      {/* Filter bar */}
      <div className="rounded-2xl bg-dark-surface-container-low border border-dark-outline-variant p-3 mb-3 sm:mb-4 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Result toggle */}
          <div className="w-full sm:w-auto flex items-center gap-1 p-0.5 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60">
            {(['all', 'win', 'loss'] as ResultFilter[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setResultFilter(option)}
                className={`flex-1 sm:flex-none min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-display font-bold tracking-wider uppercase transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                  resultFilter === option
                    ? 'bg-dark-primary text-dark-on-primary shadow-md'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
                }`}
              >
                {option === 'all' ? 'All' : option === 'win' ? 'Wins' : 'Losses'}
              </button>
            ))}
          </div>

          {/* Deck filter */}
          <div className="relative w-full sm:flex-1 sm:min-w-[180px] min-w-0">
            <label className="flex items-center gap-1.5 text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1">
              <Filter className="w-3 h-3" /> Filter by your deck
            </label>
            <input
              type="text"
              value={deckFilter}
              onChange={(e) => setDeckFilter(e.target.value)}
              placeholder="Search deck name…"
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            />
            {deckFilter.length > 0 && activeDeckOptions.length > 0 && (
              <ul className="absolute top-full left-0 right-0 z-10 mt-1 max-h-40 overflow-auto custom-scrollbar rounded-lg bg-dark-surface-container-high border border-dark-outline-variant shadow-xl">
                {activeDeckOptions.map((deck) => (
                  <li key={deck}>
                    <button
                      type="button"
                      onClick={() => {
                        setDeckFilter(deck);
                      }}
                      className="w-full min-h-[44px] sm:min-h-0 flex items-center px-3 py-2 sm:py-1.5 text-left text-sm text-dark-on-surface hover:bg-dark-primary-container/30 hover:text-dark-on-primary-container border-b border-dark-outline-variant/60 last:border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dark-primary/70"
                    >
                      {deck}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-display font-bold text-dark-on-surface-variant hover:text-dark-on-surface bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Body: list or empty state */}
      <div className="flex-1 min-h-0 overflow-auto custom-scrollbar pr-1 -mr-1">
        {stats.total === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center gap-3">
            <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-dark-surface-container border border-dark-outline-variant/60 text-dark-outline">
              <Swords className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <p className="font-display font-bold text-sm text-dark-on-surface-variant">
                No matches yet
              </p>
              <p className="text-xs text-dark-outline max-w-xs">
                Finish a duel in the Battle Arena and your result will appear here.
              </p>
            </div>
          </div>
        ) : displayed.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center gap-2">
            <p className="font-display font-bold text-sm text-dark-on-surface-variant">
              No matches match your filters
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="px-3 py-1.5 rounded-lg text-xs font-display font-bold text-dark-primary hover:bg-dark-primary-container/30 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {displayed.map((match) => (
              <li
                key={match.id}
                className="rounded-2xl bg-dark-surface-container-low border border-dark-outline-variant p-4 hover:border-dark-outline/60 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <ResultBadge result={match.result} />
                    <span className="text-[10px] font-arena-mono text-dark-outline tabular-nums">
                      {formatMatchDate(match.timestamp)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 mb-3">
                  <div className="flex-1 min-w-0 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/60 px-3 py-2">
                    <p className="text-[9px] font-display font-semibold tracking-wider text-dark-outline uppercase truncate">
                      Your Deck
                    </p>
                    <p className="text-sm font-semibold text-dark-on-surface break-words sm:truncate">
                      {match.playerDeckName}
                    </p>
                  </div>
                  <div className="shrink-0 text-center text-[10px] sm:text-xs font-display font-bold tracking-widest sm:tracking-normal text-dark-outline">
                    VS
                  </div>
                  <div className="flex-1 min-w-0 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/60 px-3 py-2">
                    <p className="text-[9px] font-display font-semibold tracking-wider text-dark-outline uppercase truncate">
                      Opponent
                    </p>
                    <p className="text-sm font-semibold text-dark-on-surface-variant break-words sm:truncate">
                      {match.opponentDeckName}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-dark-outline">Turns</span>
                    <span className="font-arena-mono text-dark-on-surface tabular-nums">
                      {match.turns}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-dark-outline">Your Shields</span>
                    <span className="font-arena-mono text-emerald-300 tabular-nums">
                      {match.playerShieldsLeft}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-dark-outline">Opp. Shields</span>
                    <span className="font-arena-mono text-dark-error tabular-nums">
                      {match.opponentShieldsLeft}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-dark-outline-variant/60">
                  {match.log && match.log.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setViewingMatch(match)}
                      className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-surface-container-high hover:bg-dark-primary-container/30 border border-dark-outline-variant hover:border-dark-primary/45 text-dark-on-surface-variant hover:text-dark-primary text-xs font-display font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                    >
                      <ScrollText className="w-3.5 h-3.5 shrink-0" /> View Log
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRematch(match.opponentDeckName)}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-secondary-container/25 hover:bg-dark-secondary-container/40 border border-dark-secondary/45 text-dark-secondary text-xs font-display font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" /> Rematch
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMatch(match.id)}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-surface-container-high hover:bg-dark-error-container/35 border border-dark-outline-variant hover:border-dark-error/45 text-dark-on-surface-variant hover:text-dark-error text-xs font-display font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>

    {viewingMatch && (
      <MatchLogViewer match={viewingMatch} onClose={() => setViewingMatch(null)} />
    )}
  </>
  );
};

export default MatchHistory;
