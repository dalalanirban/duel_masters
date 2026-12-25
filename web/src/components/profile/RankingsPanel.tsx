import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Trophy, User } from 'lucide-react';
import { api } from '../../utils/apiClient.ts';
import type { PublicProfileResponse, RankingEntry } from '../../types/profile.ts';
import { AvatarBadge } from './AvatarBadge.tsx';
import { ReadOnlyProfile } from './ReadOnlyProfile.tsx';

const RANKINGS_LIMIT = 50;

function formatWinRate(winRate: number): string {
  return `${(winRate * 100).toFixed(1)}%`;
}

/**
 * Top-50 rankings list. Loads on mount, re-loads via the retry button after a
 * failure, and never crashes the page — every failure renders an inline notice.
 */
export const RankingsPanel: React.FC = () => {
  const [rankings, setRankings] = useState<RankingEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [showProfile, setShowProfile] = useState(false);
  const [viewingProfile, setViewingProfile] = useState<PublicProfileResponse | null>(null);
  const [viewingLoading, setViewingLoading] = useState(false);
  const [viewingError, setViewingError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .fetchRankings(RANKINGS_LIMIT)
      .then((res) => {
        if (!cancelled) setRankings(res.rankings);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load rankings.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const handleViewPlayer = useCallback(async (entry: RankingEntry): Promise<void> => {
    setShowProfile(true);
    setViewingProfile(null);
    setViewingError(null);
    setViewingLoading(true);
    try {
      const res = await api.fetchPublicProfile(entry.username);
      setViewingProfile(res);
    } catch (err) {
      setViewingError(err instanceof Error ? err.message : 'Failed to load this profile.');
    } finally {
      setViewingLoading(false);
    }
  }, []);

  return (
    <>
      <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5">
      <div className="flex items-center gap-3 mb-4">
        <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300">
          <Trophy className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
            Rankings
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">Top duelists by wins and win rate.</p>
        </div>
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
          <p className="text-sm text-rose-200">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold uppercase tracking-wider text-rose-200 border border-rose-500/40 hover:bg-rose-500/10 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-2 animate-pulse" aria-busy="true">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-800/40 border border-slate-700/40"
            >
              <div className="h-7 w-7 rounded-full bg-slate-700/60" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-32 rounded bg-slate-700/60" />
                <div className="h-2.5 w-20 rounded bg-slate-700/40" />
              </div>
              <div className="h-3 w-24 rounded bg-slate-700/50" />
            </div>
          ))}
        </div>
      ) : !rankings || rankings.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center gap-3">
          <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-slate-800/60 border border-slate-700/50 text-slate-500">
            <Trophy className="w-7 h-7" />
          </div>
          <p className="font-cinzel font-bold text-sm text-slate-300">No ranked duelists yet.</p>
          <p className="text-xs text-slate-500">
            Win duels with a registered account to take the top spot.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rankings.map((entry) => (
            <li
              key={entry.username}
              className="flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-800/40 border border-slate-700/40 hover:border-amber-500/30 transition-colors cursor-pointer"
              onClick={() => void handleViewPlayer(entry)}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  void handleViewPlayer(entry);
                }
              }}
              aria-label={`View profile of ${entry.displayName}`}
              title="View profile"
            >
              <span
                className={`w-7 shrink-0 text-center font-cinzel font-bold text-sm tabular-nums ${
                  entry.rank <= 3 ? 'text-amber-400' : 'text-slate-500'
                }`}
              >
                {entry.rank}
              </span>
              <AvatarBadge avatarId={entry.avatarId} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm text-white truncate">{entry.displayName}</p>
                <p className="text-xs text-slate-400 truncate">@{entry.username}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0 text-xs tabular-nums">
                <span className="text-slate-400">
                  {entry.games}
                  <span className="hidden sm:inline"> games</span>
                </span>
                <span>
                  <span className="text-emerald-300 font-bold">{entry.wins}W</span>
                  <span className="text-slate-600"> – </span>
                  <span className="text-rose-300 font-bold">{entry.losses}L</span>
                </span>
                <span className="w-14 text-right font-cinzel font-bold text-amber-300">
                  {formatWinRate(entry.winRate)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
    {showProfile && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
        onClick={() => setShowProfile(false)}
        role="presentation"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-profile-title"
          onClick={(event) => event.stopPropagation()}
          className="w-full max-w-md"
        >
          {viewingLoading ? (
            <div className="w-full max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl flex items-center justify-center">
              <div className="space-y-3 w-full">
                <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-300 mx-auto">
                  <User className="w-8 h-8 animate-pulse" />
                </div>
                <p className="text-center text-sm text-slate-400">Loading profile…</p>
              </div>
            </div>
          ) : viewingError ? (
            <div className="w-full max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl">
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300">
                  <User className="w-7 h-7" />
                </div>
                <p className="text-sm text-rose-200">{viewingError}</p>
                <button
                  type="button"
                  onClick={() => setShowProfile(false)}
                  className="px-4 py-2 rounded-xl text-xs font-cinzel font-bold uppercase text-slate-300 border border-slate-700/60 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          ) : viewingProfile ? (
            <ReadOnlyProfile
              player={viewingProfile.player}
              stats={viewingProfile.stats}
              onClose={() => setShowProfile(false)}
            />
          ) : null}
        </div>
      </div>
    )}
    </>
  );
};