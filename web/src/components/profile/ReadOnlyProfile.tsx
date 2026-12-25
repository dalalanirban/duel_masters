import React from 'react';
import { Heart, Trophy, Skull, Flame, TrendingUp } from 'lucide-react';
import type { Player, PlayerStats } from '../../types/profile.ts';
import { AvatarBadge } from './AvatarBadge.tsx';

const LABEL_CLASS = 'block text-[10px] font-cinzel tracking-wider text-slate-400 uppercase mb-1';

function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/** Stat tile mirroring ProfilePage's visual language. */
const StatTile: React.FC<{
  label: string;
  value: string;
  labelClass?: string;
  valueClass?: string;
}> = ({ label, value, labelClass = 'text-slate-400', valueClass = 'text-white text-xl' }) => (
  <div className="rounded-xl bg-slate-800/50 border border-slate-700/50 p-3 text-center">
    <p className={`text-[10px] font-cinzel tracking-wider uppercase ${labelClass}`}>{label}</p>
    <p className={`font-cinzel font-bold mt-1 tabular-nums truncate ${valueClass}`} title={value}>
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
    <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div className="flex items-center gap-4 min-w-0">
          <AvatarBadge avatarId={player.avatarId} size="lg" />
          <div className="min-w-0">
            <h2 className="font-cinzel font-extrabold text-xl tracking-wider text-white truncate">
              {player.displayName}
            </h2>
            <p className="text-sm text-slate-400 truncate">@{player.username}</p>
            {player.email !== '' && <p className="text-xs text-slate-500 truncate">{player.email}</p>}
            {memberYear !== null && (
              <p className="text-xs text-slate-500 mt-0.5">Duelist since {memberYear}</p>
            )}
            <p className="text-[10px] font-cinzel tracking-wider uppercase text-amber-400 mt-1">
              Mode: {player.activeMode}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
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
          labelClass="text-rose-400"
          valueClass="text-rose-300 text-xl"
        />
        <StatTile
          label="Win Rate"
          value={formatPercent(stats.winRate)}
          labelClass="text-amber-400"
          valueClass="text-amber-300 text-xl"
        />
        <StatTile
          label="Win Streak"
          value={String(stats.currentStreak)}
          labelClass="text-orange-400"
          valueClass="text-orange-300 text-xl"
        />
        <StatTile
          label="Favorite Civ"
          value={stats.favoriteCivilization ?? '—'}
          labelClass="text-sky-400"
          valueClass="text-sky-300 text-base"
        />
      </div>

      {/* Favourites */}
      <div className="space-y-3 border-t border-slate-800 pt-4">
        <div className="flex items-center gap-2">
          <Heart className="w-4 h-4 text-rose-400" />
          <p className={LABEL_CLASS}>Favourite Card</p>
        </div>
        <p className="text-sm text-slate-300">
          {stats.favoriteDeck || <span className="text-slate-500">Not set yet</span>}
        </p>

        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-400" />
          <p className={LABEL_CLASS}>Match Record</p>
        </div>
        <p className="text-sm text-slate-300">
          {stats.games > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-emerald-400" /> {stats.wins}W
              <Skull className="w-3.5 h-3.5 text-rose-400" /> {stats.losses}L
              <TrendingUp className="w-3.5 h-3.5 text-orange-400" /> {stats.currentStreak} streak
            </span>
          ) : (
            <span className="text-slate-500">No recorded duels yet</span>
          )}
        </p>

        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-sky-400" />
          <p className={LABEL_CLASS}>Favorite Civilization</p>
        </div>
        <p className="text-sm text-slate-300">
          {stats.favoriteCivilization || <span className="text-slate-500">Not set yet</span>}
        </p>
      </div>

      <p className="mt-4 text-[10px] font-cinzel tracking-wider uppercase text-slate-500 text-center">
        Public profile · read-only
      </p>
    </div>
  );
};

export default ReadOnlyProfile;
