import React from 'react';
import { Heart, Trophy, Skull, Flame, TrendingUp } from 'lucide-react';
import type { Player, PlayerStats } from '../../types/profile.ts';
import { AvatarBadge } from './AvatarBadge.tsx';

const LABEL_CLASS = 'block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1';

function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/** Stat tile mirroring ProfilePage's visual language. */
const StatTile: React.FC<{
  label: string;
  value: string;
  labelClass?: string;
  valueClass?: string;
}> = ({ label, value, labelClass = 'text-dark-on-surface-variant', valueClass = 'text-dark-on-surface text-xl' }) => (
  <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60 p-2.5 sm:p-3 text-center min-w-0">
    <p className={`text-[10px] font-display font-semibold tracking-wider uppercase ${labelClass}`}>{label}</p>
    <p className={`font-arena-mono font-bold mt-1 tabular-nums truncate ${valueClass}`} title={value}>
      {value}
    </p>
  </div>
);

/**
 * Read-only mirror of the authenticated profile page. Renders another
 * player's identity, server stats, and favourites without any edit form,
 * deck-mode switcher, or danger zone — safe to show for any account.
 */
export const ReadOnlyProfile: React.FC<{
  player: Player;
  stats: PlayerStats;
  onClose: () => void;
}> = ({ player, stats, onClose }) => {
  const memberYear = React.useMemo(() => {
    if (!player.createdAt) return null;
    const date = new Date(player.createdAt);
    return Number.isNaN(date.getTime()) ? null : date.getFullYear();
  }, [player.createdAt]);

  return (
    <div className="w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl shadow-2xl font-body">
      {/* Header */}
      <div className="shrink-0 flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-6 sm:pb-4 border-b border-dark-outline-variant/60">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <AvatarBadge avatarId={player.avatarId} size="lg" />
          <div className="min-w-0">
            <h2 id="view-profile-title" className="font-display font-bold text-xl tracking-wider text-dark-on-surface truncate">
              {player.displayName}
            </h2>
            <p className="text-sm text-dark-on-surface-variant truncate">@{player.username}</p>
            {player.email !== '' && <p className="text-xs text-dark-outline truncate">{player.email}</p>}
            {memberYear !== null && (
              <p className="text-xs text-dark-outline mt-0.5 tabular-nums">Duelist since {memberYear}</p>
            )}
            <p className="text-[10px] font-display font-semibold tracking-wider uppercase text-dark-secondary mt-1">
              Mode: {player.activeMode}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-4 py-4 sm:px-6 sm:py-5">
      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 mb-5">
        <StatTile label="Games" value={String(stats.games)} />
        <StatTile
          label="Wins"
          value={String(stats.wins)}
          labelClass="text-emerald-400"
          valueClass="text-emerald-300 text-xl"
        />
        <StatTile
          label="Losses"
          value={String(stats.losses)}
          labelClass="text-dark-error"
          valueClass="text-dark-error text-xl"
        />
        <StatTile
          label="Win Rate"
          value={formatPercent(stats.winRate)}
          labelClass="text-dark-secondary"
          valueClass="text-dark-secondary text-xl"
        />
        <StatTile
          label="Win Streak"
          value={String(stats.currentStreak)}
          labelClass="text-dark-tertiary"
          valueClass="text-dark-tertiary text-xl"
        />
        <StatTile
          label="Favorite Civ"
          value={stats.favoriteCivilization ?? '—'}
          labelClass="text-dark-primary"
          valueClass="text-dark-primary text-base font-display"
        />
      </div>

      {/* Favourites */}
      <div className="space-y-3 border-t border-dark-outline-variant/60 pt-4">
        <div className="flex items-center gap-2">
          <Heart className="w-4 h-4 text-rose-400" />
          <p className={LABEL_CLASS}>Favourite Card</p>
        </div>
        <p className="text-sm text-dark-on-surface-variant">
          {stats.favoriteDeck || <span className="text-dark-outline">Not set yet</span>}
        </p>

        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-dark-secondary" />
          <p className={LABEL_CLASS}>Match Record</p>
        </div>
        <p className="text-sm text-dark-on-surface-variant">
          {stats.games > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 font-arena-mono tabular-nums">
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Trophy className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> {stats.wins}W
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Skull className="w-3.5 h-3.5 text-dark-error shrink-0" /> {stats.losses}L
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <TrendingUp className="w-3.5 h-3.5 text-dark-tertiary shrink-0" /> {stats.currentStreak} streak
              </span>
            </span>
          ) : (
            <span className="text-dark-outline">No recorded duels yet</span>
          )}
        </p>

        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-dark-primary" />
          <p className={LABEL_CLASS}>Favorite Civilization</p>
        </div>
        <p className="text-sm text-dark-on-surface-variant">
          {stats.favoriteCivilization || <span className="text-dark-outline">Not set yet</span>}
        </p>
      </div>

      <p className="mt-4 text-[10px] font-display font-semibold tracking-wider uppercase text-dark-outline text-center">
        Public profile · read-only
      </p>
      </div>
    </div>
  );
};

export default ReadOnlyProfile;
