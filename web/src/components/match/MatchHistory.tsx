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
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-cinzel font-bold tracking-wider uppercase ${
        isWin
          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
          : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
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
      <div className="relative flex flex-col h-full min-h-0">
      {/* Header + tally */}
      <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5 mb-4 shrink-0">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300">
              <History className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
                Match History
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Your recorded Duel Battle Arena results.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-slate-800/50 border border-slate-700/50 p-3 text-center">
            <p className="text-[10px] font-cinzel tracking-wider text-slate-400 uppercase">
              Played
            </p>
            <p className="font-cinzel font-bold text-xl text-white mt-1 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl bg-slate-800/50 border border-slate-700/50 p-3 text-center">
            <p className="text-[10px] font-cinzel tracking-wider text-emerald-400 uppercase">
              Wins
            </p>
            <p className="font-cinzel font-bold text-xl text-emerald-300 mt-1 tabular-nums">
              {stats.wins}
            </p>
          </div>
          <div className="rounded-xl bg-slate-800/50 border border-slate-700/50 p-3 text-center">
            <p className="text-[10px] font-cinzel tracking-wider text-rose-400 uppercase">
              Losses
            </p>
            <p className="font-cinzel font-bold text-xl text-rose-300 mt-1 tabular-nums">
              {stats.losses}
            </p>
          </div>
        </div>
      </div>

      {/* Filter bar */}
      <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-3 mb-4 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Result toggle */}
          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-slate-800/70 border border-slate-700/60">
            {(['all', 'win', 'loss'] as ResultFilter[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setResultFilter(option)}
                className={`px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold tracking-wider uppercase transition-all ${
                  resultFilter === option
                    ? 'bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 shadow-md'
                    : 'text-slate-400 hover:text-white hover:bg-slate-700/60'
                }`}
              >
                {option === 'all' ? 'All' : option === 'win' ? 'Wins' : 'Losses'}
              </button>
            ))}
          </div>

          {/* Deck filter */}
          <div className="relative flex-1 min-w-[180px]">
            <label className="flex items-center gap-1.5 text-[10px] font-cinzel tracking-wider text-slate-400 uppercase mb-1">
              <Filter className="w-3 h-3" /> Filter by your deck
            </label>
            <input
              type="text"
              value={deckFilter}
              onChange={(e) => setDeckFilter(e.target.value)}
              placeholder="Search deck name…"
              className="w-full px-3 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/60 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
            />
            {deckFilter.length > 0 && activeDeckOptions.length > 0 && (
              <ul className="absolute top-full left-0 right-0 z-10 mt-1 max-h-40 overflow-auto rounded-lg bg-slate-800 border border-slate-700 shadow-xl">
                {activeDeckOptions.map((deck) => (
                  <li key={deck}>
                    <button
                      type="button"
                      onClick={() => {
                        setDeckFilter(deck);
                      }}
                      className="w-full px-3 py-1.5 text-left text-sm text-slate-200 hover:bg-amber-500/20 hover:text-white border-b border-slate-700/50 last:border-0"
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
              className="px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold text-slate-300 hover:text-white hover:bg-slate-700/60 border border-slate-700/60 transition-all"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Body: list or empty state */}
      <div className="flex-1 min-h-0 overflow-auto pr-1 -mr-1">
        {stats.total === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center gap-3">
            <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-slate-800/60 border border-slate-700/50 text-slate-500">
              <Swords className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <p className="font-cinzel font-bold text-sm text-slate-300">
                No matches yet
              </p>
              <p className="text-xs text-slate-500 max-w-xs">
                Finish a duel in the Battle Arena and your result will appear here.
              </p>
            </div>
          </div>
        ) : displayed.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center gap-2">
            <p className="font-cinzel font-bold text-sm text-slate-300">
              No matches match your filters
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold text-amber-300 hover:bg-amber-500/15 transition-all"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {displayed.map((match) => (
              <li
                key={match.id}
                className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-4 hover:border-slate-700/80 transition-colors"
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <ResultBadge result={match.result} />
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      {formatMatchDate(match.timestamp)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-3">
                  <div className="flex-1 min-w-0 rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2">
                    <p className="text-[9px] font-cinzel tracking-wider text-slate-500 uppercase truncate">
                      Your Deck
                    </p>
                    <p className="text-sm font-semibold text-white truncate">
                      {match.playerDeckName}
                    </p>
                  </div>
                  <div className="shrink-0 text-xs font-cinzel font-bold text-slate-500">
                    VS
                  </div>
                  <div className="flex-1 min-w-0 rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2">
                    <p className="text-[9px] font-cinzel tracking-wider text-slate-500 uppercase truncate">
                      Opponent
                    </p>
                    <p className="text-sm font-semibold text-slate-200 truncate">
                      {match.opponentDeckName}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Turns</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {match.turns}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Your Shields</span>
                    <span className="font-mono text-emerald-300 tabular-nums">
                      {match.playerShieldsLeft}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Opp. Shields</span>
                    <span className="font-mono text-rose-300 tabular-nums">
                      {match.opponentShieldsLeft}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-800/70">
                  {match.log && match.log.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setViewingMatch(match)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/60 hover:bg-sky-500/15 border border-slate-700/60 hover:border-sky-500/30 text-slate-300 hover:text-sky-300 text-xs font-cinzel font-bold transition-all"
                    >
                      <ScrollText className="w-3.5 h-3.5" /> View Log
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRematch(match.opponentDeckName)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-cinzel font-bold transition-all"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Rematch
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMatch(match.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/60 hover:bg-rose-500/15 border border-slate-700/60 hover:border-rose-500/30 text-slate-300 hover:text-rose-300 text-xs font-cinzel font-bold transition-all"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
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
