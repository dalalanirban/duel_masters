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

  useEffect(() => {
    if (!showProfile) return;
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setShowProfile(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showProfile]);

  return (
    <>
      <div className="rounded-2xl bg-dark-surface-container-low border border-dark-outline-variant p-4 sm:p-5 font-body min-w-0">
      <div className="flex items-center gap-3 mb-4">
        <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 text-dark-secondary shrink-0">
          <Trophy className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="font-display font-bold text-lg tracking-wider text-dark-on-surface">
            Rankings
          </h2>
          <p className="text-xs text-dark-on-surface-variant mt-0.5">Top duelists by wins and win rate.</p>
        </div>
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-dark-error-container/35 border border-dark-error/45">
          <p className="text-sm text-dark-error">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold uppercase tracking-wider text-dark-error border border-dark-error/45 hover:bg-dark-error-container/45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-2 animate-pulse" aria-busy="true">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 px-4 py-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60"
            >
              <div className="h-7 w-7 rounded-full bg-dark-surface-container-high" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-32 rounded bg-dark-surface-container-high" />
                <div className="h-2.5 w-20 rounded bg-dark-surface-container" />
              </div>
              <div className="h-3 w-24 rounded bg-dark-surface-container-high" />
            </div>
          ))}
        </div>
      ) : !rankings || rankings.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center gap-3">
          <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-dark-surface-container border border-dark-outline-variant/60 text-dark-outline">
            <Trophy className="w-7 h-7" />
          </div>
          <p className="font-display font-bold text-sm text-dark-on-surface-variant">No ranked duelists yet.</p>
          <p className="text-xs text-dark-outline">
            Win duels with a registered account to take the top spot.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rankings.map((entry) => (
            <li
              key={entry.username}
              className="flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 gap-y-2 sm:gap-3 px-3 sm:px-4 py-3 min-h-[44px] rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60 hover:border-dark-secondary/45 hover:bg-dark-surface-container-high/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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
                className={`w-6 sm:w-7 shrink-0 text-center font-arena-mono font-bold text-sm tabular-nums ${
                  entry.rank <= 3 ? 'text-dark-secondary' : 'text-dark-outline'
                }`}
              >
                {entry.rank}
              </span>
              <AvatarBadge avatarId={entry.avatarId} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm text-dark-on-surface truncate">{entry.displayName}</p>
                <p className="text-xs text-dark-on-surface-variant truncate">@{entry.username}</p>
              </div>
              <div className="w-full sm:w-auto pl-[3.75rem] sm:pl-0 flex items-center justify-between sm:justify-end gap-3 shrink-0 text-xs font-arena-mono tabular-nums">
                <span className="text-dark-on-surface-variant whitespace-nowrap">
                  {entry.games}
                  <span className="font-body"> games</span>
                </span>
                <span className="whitespace-nowrap">
                  <span className="text-emerald-300 font-bold">{entry.wins}W</span>
                  <span className="text-dark-outline/60"> – </span>
                  <span className="text-dark-error font-bold">{entry.losses}L</span>
                </span>
                <span className="w-14 text-right font-bold text-dark-secondary whitespace-nowrap">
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
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] bg-dark-surface-container-lowest/80 backdrop-blur-md"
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
            <div className="w-full max-h-[92dvh] overflow-y-auto overscroll-contain custom-scrollbar bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl p-6 shadow-2xl flex items-center justify-center">
              <div className="space-y-3 w-full">
                <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-dark-secondary-container/25 border border-dark-secondary/45 text-dark-secondary mx-auto">
                  <User className="w-8 h-8 animate-pulse" />
                </div>
                <p className="text-center text-sm text-dark-on-surface-variant font-body">Loading profile…</p>
              </div>
            </div>
          ) : viewingError ? (
            <div className="w-full max-h-[92dvh] overflow-y-auto overscroll-contain custom-scrollbar bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl p-6 shadow-2xl font-body">
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-dark-error-container/35 border border-dark-error/45 text-dark-error">
                  <User className="w-7 h-7" />
                </div>
                <p className="text-sm text-dark-error">{viewingError}</p>
                <button
                  type="button"
                  onClick={() => setShowProfile(false)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl text-xs font-display font-bold uppercase text-dark-on-surface-variant border border-dark-outline-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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