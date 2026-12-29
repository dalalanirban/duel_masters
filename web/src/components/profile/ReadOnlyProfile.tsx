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
  <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60 p-3 text-center">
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
    <div className="w-full max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl p-6 shadow-2xl font-body">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div className="flex items-center gap-4 min-w-0">
          <AvatarBadge avatarId={player.avatarId} size="lg" />
          <div className="min-w-0">
            <h2 className="font-display font-bold text-xl tracking-wider text-dark-on-surface truncate">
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
          className="p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-3 mb-5">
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
            <span className="inline-flex items-center gap-1.5 font-arena-mono tabular-nums">
              <Trophy className="w-3.5 h-3.5 text-emerald-400" /> {stats.wins}W
              <Skull className="w-3.5 h-3.5 text-dark-error" /> {stats.losses}L
              <TrendingUp className="w-3.5 h-3.5 text-dark-tertiary" /> {stats.currentStreak} streak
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
  );
};

export default ReadOnlyProfile;
