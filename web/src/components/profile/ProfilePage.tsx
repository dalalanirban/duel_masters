import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Heart,
  History,
  Loader2,
  LogOut,
  Pencil,
  RotateCcw,
  Skull,
  Swords,
  Trash2,
  Trophy,
  User,
  X
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.tsx';
import { useMatchHistory } from '../../hooks/useMatchHistory.ts';
import { api } from '../../utils/apiClient.ts';
import { AVATAR_PRESETS } from '../../utils/avatarPresets.ts';
import type { AvatarId, ServerMatch } from '../../types/profile.ts';
import { AvatarBadge } from './AvatarBadge.tsx';
import { AuthModal } from './AuthModal.tsx';
import { RankingsPanel } from './RankingsPanel.tsx';
import { createDeleteAccountFlow } from './deleteAccountFlow.ts';

type ProfileView = 'profile' | 'rankings';

const LABEL_CLASS = 'block text-[10px] font-cinzel tracking-wider text-slate-400 uppercase mb-1';

const INPUT_CLASS =
  'w-full px-3 py-2 rounded-lg bg-slate-800/70 border border-slate-700/60 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60';

function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function formatServerDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/** W/L chip mirroring MatchHistory's ResultBadge visual language. */
const ResultChip: React.FC<{ result: 'win' | 'loss' }> = ({ result }) => {
  const isWin = result === 'win';
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-cinzel font-bold tracking-wider uppercase shrink-0 ${
        isWin
          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
          : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
      }`}
    >
      {isWin ? <Trophy className="w-3 h-3" /> : <Skull className="w-3 h-3" />}
      {isWin ? 'W' : 'L'}
    </span>
  );
};

interface StatTileProps {
  label: string;
  value: string;
  labelClass?: string;
  valueClass?: string;
}

/** Stat tile in the MatchHistory stats-grid style. */
const StatTile: React.FC<StatTileProps> = ({
  label,
  value,
  labelClass = 'text-slate-400',
  valueClass = 'text-white text-xl'
}) => (
  <div className="rounded-xl bg-slate-800/50 border border-slate-700/50 p-3 text-center">
    <p className={`text-[10px] font-cinzel tracking-wider uppercase ${labelClass}`}>{label}</p>
    <p
      className={`font-cinzel font-bold mt-1 tabular-nums truncate ${valueClass}`}
      title={value}
    >
      {value}
    </p>
  </div>
);

const LoadingView: React.FC = () => (
  <div className="flex items-center justify-center py-24" aria-busy="true">
    <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
  </div>
);

/**
 * Profile tab: guest hero + local device stats, or the full authenticated
 * profile (header, stats grid, inline edit form, server duel history) with a
 * My Profile / Rankings sub-navigation. Fetch failures render inline notices
 * with retry and never crash the page.
 */
export const ProfilePage: React.FC<{
  onRematch?: (opponentDeckName: string) => void;
}> = ({ onRematch }) => {
  const {
    status,
    user,
    stats,
    logout,
    updateProfile,
    updatePassword,
    refresh,
    deleteAccount
  } = useAuth();
  const { matches: localMatches } = useMatchHistory();

  // Delete-account flow (Danger Zone). Created once per mount; the auth
  // hook's deleteAccount is stable, so this never remounts.
  const deleteFlow = useMemo(
    () => createDeleteAccountFlow({ deleteAccount }),
    [deleteAccount]
  );
  const [deletePassword, setDeletePassword] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [view, setView] = useState<ProfileView>('profile');

  // Server match history (authed only).
  const [serverMatches, setServerMatches] = useState<ServerMatch[] | null>(null);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [matchesReloadKey, setMatchesReloadKey] = useState(0);
  const [deletingMatchId, setDeletingMatchId] = useState<string | null>(null);

  // Inline profile edit form.
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editAvatar, setEditAvatar] = useState<AvatarId>('duelist');
  const [editEmail, setEditEmail] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Inline mode edit (GACHA <-> STANDARD).
  const [editActiveMode, setActiveModeState] = useState<'GACHA' | 'STANDARD'>('GACHA');

  // Favourites card edit (free-text, no dropdown).
  const [favCard, setFavCard] = useState('');
  const [savingFavCard, setSavingFavCard] = useState(false);
  const [favCardError, setFavCardError] = useState<string | null>(null);

  // Password change fields (part of the inline edit form).
  const [editOldPassword, setEditOldPassword] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editConfirmPassword, setEditConfirmPassword] = useState('');

  // Server-duel history collapse state.
  const [historyCollapsed, setHistoryCollapsed] = useState(false);

  // Standalone Deck Mode switcher state (issue #89).
  const [switchingMode, setSwitchingMode] = useState(false);
  const [modeError, setModeError] = useState<string | null>(null);

  // Load server duels whenever the session is authed (and after mutations).
  useEffect(() => {
    if (status !== 'authed') return;
    let cancelled = false;
    setMatchesLoading(true);
    setMatchesError(null);
    api
      .fetchMatches()
      .then((res) => {
        if (!cancelled) setServerMatches(res.matches);
      })
      .catch((err) => {
        if (!cancelled) {
          setMatchesError(err instanceof Error ? err.message : 'Failed to load your duels.');
        }
      })
      .finally(() => {
        if (!cancelled) setMatchesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status, matchesReloadKey]);

  const handleDeleteMatch = useCallback(
    async (id: string): Promise<void> => {
      setDeletingMatchId(id);
      try {
        await api.deleteMatch(id);
        setMatchesReloadKey((key) => key + 1);
        // Keep the header stats in sync; a stats failure must not block the UI.
        await refresh().catch(() => undefined);
      } catch (err) {
        setMatchesError(err instanceof Error ? err.message : 'Failed to delete that duel.');
      } finally {
        setDeletingMatchId(null);
      }
    },
    [refresh]
  );

  const startEditing = useCallback((): void => {
    if (!user) return;
    setEditName(user.displayName);
    setEditAvatar(user.avatarId);
    setEditEmail(user.email);
    setActiveModeState(user.activeMode ?? 'GACHA');
    setEditError(null);
    setEditOldPassword('');
    setEditNewPassword('');
    setEditConfirmPassword('');
    setEditing(true);
  }, [user]);

  const cancelEditing = useCallback((): void => {
    setEditing(false);
    setEditError(null);
    setEditOldPassword('');
    setEditNewPassword('');
    setEditConfirmPassword('');
  }, []);

  const handleSaveProfile = useCallback(async (): Promise<void> => {
    setSavingProfile(true);
    setEditError(null);
    try {
      await updateProfile(editName.trim(), editAvatar, favCard.trim() || null, editEmail.trim(), editActiveMode);
      const newPassword = editNewPassword.trim();
      if (newPassword !== '') {
        const confirm = editConfirmPassword.trim();
        if (confirm !== newPassword) {
          setEditError('New passwords do not match.');
          return;
        }
        await updatePassword(editOldPassword.trim(), newPassword);
      }
      setEditing(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to save your profile.');
    } finally {
      setSavingProfile(false);
    }
  }, [
    updateProfile,
    updatePassword,
    editName,
    editAvatar,
    editNewPassword,
    editConfirmPassword,
    editOldPassword,
  ]);

  const saveFavouriteCard = useCallback(async (): Promise<void> => {
    if (!user) return;
    setSavingFavCard(true);
    setFavCardError(null);
    try {
      await updateProfile(user.displayName, user.avatarId, favCard.trim() || null);
    } catch (err) {
      setFavCardError(err instanceof Error ? err.message : 'Failed to save your favourite card.');
    } finally {
      setSavingFavCard(false);
    }
  }, [updateProfile, favCard, user]);

  // Keep the favourite card in sync with the profile.
  useEffect(() => {
    setFavCard(user?.favoriteCard ?? '');
    setFavCardError(null);
  }, [user]);

  // Standalone Deck Mode switcher (issue #89): toggles GACHA <-> STANDARD,
  // persists to the server via updateProfile(), and refreshes so the display
  // updates in place.
  const handleSwitchMode = useCallback(
    async (nextMode: 'GACHA' | 'STANDARD'): Promise<void> => {
      if (!user) return;
      setSwitchingMode(true);
      setModeError(null);
      try {
        await updateProfile(user.displayName, user.avatarId, user.favoriteCard, user.email, nextMode);
      } catch (err) {
        setModeError(err instanceof Error ? err.message : 'Failed to switch your deck mode.');
      } finally {
        setSwitchingMode(false);
      }
    },
    [updateProfile, user]
  );

    const localStats = useMemo(() => {
      const games = localMatches.length;
      const wins = localMatches.filter((match) => match.result === 'win').length;
      const losses = games - wins;
      return { games, wins, losses, winRate: games > 0 ? wins / games : 0 };
    }, [localMatches]);

  const handleDeleteSubmit = async (): Promise<void> => {
    await deleteFlow.submit(deletePassword);
    setDeletePassword('');
  };

  const handleDeleteCancel = (): void => {
    setDeletePassword('');
    deleteFlow.close();
  };

  const memberYear = useMemo(() => {
    if (!user) return null;
    const date = new Date(user.createdAt);
    return Number.isNaN(date.getTime()) ? null : date.getFullYear();
  }, [user]);

  if (status === 'loading' || !user) {
    return <LoadingView />;
  }

  if (status === 'guest') {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Hero */}
        <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-10 text-center space-y-5">
          <div className="mx-auto flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-300">
            <Swords className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h1 className="font-cinzel font-extrabold text-2xl tracking-wider text-white">
              Duel Masters Profile
            </h1>
            <p className="text-sm text-slate-400">
              Sign in to track your win/loss record, pick an avatar, and climb the global
              rankings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 font-cinzel font-bold tracking-wider uppercase text-sm shadow-md shadow-amber-500/20 hover:brightness-110 transition-all"
          >
            <User className="w-4 h-4" /> Sign in / Register
          </button>
        </div>

        {/* Local device stats */}
        <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5">
          <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white mb-1">
            Local Stats
          </h2>
          <p className="text-xs text-amber-300/90 mb-4">
            Local device stats — sign in to sync across devices.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatTile label="Games" value={String(localStats.games)} />
            <StatTile
              label="Wins"
              value={String(localStats.wins)}
              labelClass="text-emerald-400"
              valueClass="text-emerald-300 text-xl"
            />
            <StatTile
              label="Losses"
              value={String(localStats.losses)}
              labelClass="text-rose-400"
              valueClass="text-rose-300 text-xl"
            />
            <StatTile
              label="Win Rate"
              value={formatPercent(localStats.winRate)}
              labelClass="text-amber-400"
              valueClass="text-amber-300 text-xl"
            />
          </div>
        </div>

        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Sub-navigation + sign out */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-0.5 rounded-xl bg-slate-800/70 border border-slate-700/60">
          {(
            [
              { id: 'profile' as ProfileView, label: 'My Profile', icon: User },
              { id: 'rankings' as ProfileView, label: 'Rankings', icon: Trophy }
            ]
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setView(option.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold tracking-wider uppercase transition-all ${
                view === option.id
                  ? 'bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <option.icon className="w-3.5 h-3.5" />
              {option.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-cinzel font-bold uppercase tracking-wider text-rose-300 border border-rose-500/40 hover:bg-rose-500/10 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign out
        </button>
      </div>

      {view === 'rankings' ? (
        <RankingsPanel />
      ) : (
        <>
          {/* Header card: avatar, identity, stats grid, edit form */}
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5">
            <div className="flex items-center gap-4">
              <AvatarBadge avatarId={user.avatarId} size="lg" />
              <div className="min-w-0">
                <h1 className="font-cinzel font-extrabold text-xl tracking-wider text-white truncate">
                  {user.displayName}
                </h1>
                <p className="text-sm text-slate-400 truncate">@{user.username}</p>
                {user.email !== '' && (
                  <p className="text-xs text-slate-500 mt-0.5 truncate">{user.email}</p>
                )}
                {memberYear !== null && (
                  <p className="text-xs text-slate-500 mt-0.5">Duelist since {memberYear}</p>
                )}
              </div>
            </div>

            {stats ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5">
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
                  label="Win streak"
                  value={String(stats.currentStreak)}
                  labelClass="text-orange-400"
                  valueClass="text-orange-300 text-xl"
                />
                <StatTile
                  label="Favorite Civilization"
                  value={stats.favoriteCivilization ?? '—'}
                  labelClass="text-sky-400"
                  valueClass="text-sky-300 text-base"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5 animate-pulse" aria-busy="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-[74px] rounded-xl bg-slate-800/50 border border-slate-700/50"
                  />
                ))}
              </div>
            )}

            {/* Edit profile: inline form or toggle button */}
            <div className="mt-5 border-t border-slate-800 pt-4">
              {editing ? (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="profile-display-name" className={LABEL_CLASS}>
                      Display name
                    </label>
                    <input
                      id="profile-display-name"
                      type="text"
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                      maxLength={32}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-email" className={LABEL_CLASS}>
                      Email
                    </label>
                    <input
                      id="profile-email"
                      type="email"
                      value={editEmail}
                      onChange={(event) => setEditEmail(event.target.value)}
                      autoComplete="email"
                      placeholder="you@example.com"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <p className={LABEL_CLASS}>Avatar</p>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                      {AVATAR_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setEditAvatar(preset.id)}
                          title={preset.label}
                          aria-pressed={editAvatar === preset.id}
                          className={`flex items-center justify-center p-2 rounded-xl border transition-all ${
                            editAvatar === preset.id
                              ? 'border-amber-500/70 bg-amber-500/10'
                              : 'border-slate-700/60 bg-slate-800/40 hover:border-slate-600'
                          }`}
                        >
                          <AvatarBadge avatarId={preset.id} size="sm" />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className={LABEL_CLASS}>Deck Mode</p>
                    <p className="text-xs text-slate-500 mb-2">
                      Gacha and Standard decks are stored separately. Switching modes never overwrites or mixes your decks.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        { id: 'GACHA' as const, label: 'Gacha', desc: 'Pull & build' },
                        { id: 'STANDARD' as const, label: 'Standard', desc: 'Fixed decks' }
                      ]).map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setActiveModeState(option.id)}
                          aria-pressed={editActiveMode === option.id}
                          className={`flex flex-col items-start gap-0.5 px-3 py-2 rounded-xl border text-left transition-all ${
                            editActiveMode === option.id
                              ? 'border-amber-500/70 bg-amber-500/10'
                              : 'border-slate-700/60 bg-slate-800/40 hover:border-slate-600'
                          }`}
                        >
                          <span className="text-xs font-cinzel font-bold tracking-wider uppercase text-white">
                            {option.label}
                          </span>
                          <span className="text-[10px] text-slate-400">{option.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-slate-800 pt-4 space-y-3">
                    <p className="text-[10px] font-cinzel tracking-wider text-slate-400 uppercase">
                      Change password
                    </p>
                    <div>
                      <label htmlFor="profile-old-password" className={LABEL_CLASS}>
                        Current password
                      </label>
                      <input
                        id="profile-old-password"
                        type="password"
                        value={editOldPassword}
                        onChange={(event) => setEditOldPassword(event.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor="profile-new-password" className={LABEL_CLASS}>
                        New password
                      </label>
                      <input
                        id="profile-new-password"
                        type="password"
                        value={editNewPassword}
                        onChange={(event) => setEditNewPassword(event.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor="profile-confirm-password" className={LABEL_CLASS}>
                        Confirm new password
                      </label>
                      <input
                        id="profile-confirm-password"
                        type="password"
                        value={editConfirmPassword}
                        onChange={(event) => setEditConfirmPassword(event.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>
                  {editError && (
                    <p className="text-xs text-rose-400" role="alert">
                      {editError}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveProfile()}
                      disabled={savingProfile}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 font-cinzel font-bold tracking-wider uppercase text-xs shadow-md shadow-amber-500/20 hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {savingProfile ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEditing}
                      disabled={savingProfile}
                      className="px-4 py-2 rounded-xl text-xs font-cinzel font-bold tracking-wider uppercase text-slate-300 border border-slate-700/60 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startEditing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-cinzel font-bold uppercase tracking-wider text-amber-300 border border-amber-500/40 hover:bg-amber-500/10 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit profile
                </button>
              )}
            </div>
          </div>

          {/* Standalone Deck Mode switcher (issue #89): visible after login,
              shows the active mode and toggles GACHA <-> STANDARD, persisting
              to the server and updating the display in place. */}
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
                    Deck Mode
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Active mode: <span className="font-cinzel font-bold text-amber-300">{user.activeMode}</span>
                  </p>
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-500 -mt-3 mb-4 px-1">
              Gacha and Standard decks are stored separately. Switching modes never overwrites or mixes your decks.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {([
                { id: 'GACHA' as const, label: 'Gacha', desc: 'Pull & build' },
                { id: 'STANDARD' as const, label: 'Standard', desc: 'Fixed decks' }
              ]).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={user.activeMode === option.id}
                  onClick={() => void handleSwitchMode(option.id)}
                  disabled={switchingMode}
                  className={`flex flex-col items-start gap-0.5 px-3 py-3 rounded-xl border text-left transition-all ${
                    user.activeMode === option.id
                      ? 'border-amber-500/70 bg-amber-500/10'
                      : 'border-slate-700/60 bg-slate-800/40 hover:border-slate-600'
                  } disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  <span className="text-xs font-cinzel font-bold tracking-wider uppercase text-white">
                    {option.label}
                  </span>
                  <span className="text-[10px] text-slate-400">{option.desc}</span>
                </button>
              ))}
            </div>
            {modeError && (
              <p className="mt-3 text-xs text-rose-400" role="alert">
                {modeError}
              </p>
            )}
          </div>

          {/* Favourites */}
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5">
            <div className="flex items-center gap-2 mb-4">
              <Heart className="w-5 h-5 text-rose-400" />
              <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
                Favourites
              </h2>
            </div>

            <div className="space-y-4">
              {/* Favourite Card — editable free-text, no dropdown */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className={LABEL_CLASS}>Favourite Card</p>
                  <p className="text-sm text-white">
                    {favCard || <span className="text-slate-500">Not set yet</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={favCard}
                    onChange={(event) => setFavCard(event.target.value)}
                    maxLength={40}
                    placeholder="e.g. Thunder Kaiser"
                    className={`min-w-[13rem] ${INPUT_CLASS}`}
                  />
                  <button
                    type="button"
                    onClick={() => void saveFavouriteCard()}
                    disabled={savingFavCard}
                    className="shrink-0 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 font-cinzel font-bold tracking-wider uppercase text-xs shadow-md shadow-amber-500/20 hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {savingFavCard ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>

              {/* Favourite Deck — auto */}
              <div className="rounded-xl bg-slate-800/40 border border-slate-800/60 p-3">
                <p className={LABEL_CLASS}>Favourite Deck</p>
                <p className="text-sm text-slate-300">
                  {stats?.favoriteDeck || <span className="text-slate-500">Not set yet</span>}
                </p>
              </div>

              {/* Favourite Civilization — auto */}
              <div className="rounded-xl bg-slate-800/40 border border-slate-800/60 p-3">
                <p className={LABEL_CLASS}>Favourite Civilization</p>
                <p className="text-sm text-slate-300">
                  {stats?.favoriteCivilization || <span className="text-slate-500">Not set yet</span>}
                </p>
              </div>
            </div>

            {favCardError && (
              <p className="mt-3 text-xs text-rose-400" role="alert">
                {favCardError}
              </p>
            )}
          </div>
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
                    Server Duels History
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Duels synced from your account.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setHistoryCollapsed((c) => !c)}
                  title={historyCollapsed ? 'Expand history' : 'Collapse history'}
                  aria-label={historyCollapsed ? 'Expand history' : 'Collapse history'}
                  aria-expanded={!historyCollapsed}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent hover:border-slate-700 transition-colors"
                >
                  {historyCollapsed ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronUp className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMatchesReloadKey((key) => key + 1)}
                  disabled={matchesLoading}
                  title="Refresh"
                  aria-label="Refresh duel history"
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent hover:border-slate-700 transition-colors disabled:opacity-40"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {!historyCollapsed && (
              <div>
                {matchesError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <p className="text-sm text-rose-200">{matchesError}</p>
                <button
                  type="button"
                  onClick={() => setMatchesReloadKey((key) => key + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold uppercase tracking-wider text-rose-200 border border-rose-500/40 hover:bg-rose-500/10 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            ) : matchesLoading ? (
              <div className="space-y-2 animate-pulse" aria-busy="true">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-16 rounded-xl bg-slate-800/40 border border-slate-700/40"
                  />
                ))}
              </div>
            ) : serverMatches && serverMatches.length > 0 ? (
              <ul className="space-y-2">
                {serverMatches.map((match) => (
                  <li
                    key={match.id}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-800/40 border border-slate-700/40"
                  >
                    <ResultChip result={match.result} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-300 truncate">
                        <span className="font-medium text-white">{match.playerDeckName}</span>
                        <span className="text-slate-500"> vs </span>
                        {match.opponentDeckName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {match.turns} turns · {formatServerDate(match.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRematch?.(match.opponentDeckName)}
                      aria-label={`Rematch against ${match.opponentDeckName}`}
                      title="Rematch"
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-cinzel font-bold uppercase tracking-wider text-rose-300 border border-rose-500/40 hover:bg-rose-500/10 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Rematch
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMatch(match.id)}
                      disabled={deletingMatchId === match.id}
                      aria-label={`Delete duel against ${match.opponentDeckName}`}
                      title="Delete"
                      className="shrink-0 p-2 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/30 transition-colors disabled:opacity-40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center gap-3">
                <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-slate-800/60 border border-slate-700/50 text-slate-500">
                  <Swords className="w-7 h-7" />
                </div>
                <p className="font-cinzel font-bold text-sm text-slate-300">
                  No duels recorded yet.
                </p>
                <p className="text-xs text-slate-500">
                  Play a duel in the Battle Arena — results sync here automatically.
                </p>
              </div>
              )}
              </div>
            )}
          </div>

           {/* Danger Zone: password-gated account deletion. Renders only in the
               authed branch. The password prompt reuses AuthModal styling; on
               success the flow flips to 'confirmed' (brief "Account deleted"),
               the auth hook clears the session, and the guest hero renders. */}
           <div className="rounded-2xl bg-slate-900/60 border border-rose-500/30 p-5">
             <div className="flex items-center gap-3 mb-1">
               <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300">
                 <Trash2 className="w-5 h-5" />
               </div>
               <div>
                 <h2 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
                   Danger Zone
                 </h2>
                 <p className="text-xs text-slate-400 mt-0.5">
                   Permanently delete your account, all decks, gacha collection, and duel history.
                 </p>
               </div>
             </div>

             {deleteFlow.state === 'confirmed' ? (
               <div className="flex flex-col items-center gap-3 py-4 text-center">
                 <div className="flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                   <Swords className="w-6 h-6" />
                 </div>
                 <p className="font-cinzel font-bold text-sm text-white">
                   Account deleted
                 </p>
                 <p className="text-xs text-slate-400">
                   Your session has been cleared.
                 </p>
               </div>
             ) : (
               <div className="space-y-3">
                 <p className="text-xs text-slate-400">
                   Enter your password to confirm. This action cannot be undone.
                 </p>
                 <button
                   type="button"
                   onClick={() => {
                     setDeletePassword('');
                     deleteFlow.open();
                   }}
                   className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-cinzel font-bold uppercase tracking-wider text-rose-200 border border-rose-500/40 hover:bg-rose-500/10 transition-colors"
                 >
                   <Trash2 className="w-3.5 h-3.5" /> Delete Account
                 </button>

                 {deleteFlow.state === 'error' && (
                   <p className="text-xs text-rose-400" role="alert">
                     {deleteFlow.error}
                   </p>
                 )}
               </div>
             )}
           </div>

           {/* Password confirmation modal. Reuses AuthModal styling; opens only
               while the flow is in the 'prompt' state. */}
            {(deleteFlow.state === 'prompt' || deleteFlow.state === 'deleting' || deleteFlow.state === 'error') && (
             <div
               className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
               onClick={handleDeleteCancel}
               role="presentation"
             >
               <div
                 role="dialog"
                 aria-modal="true"
                 aria-labelledby="delete-account-modal-title"
                 onClick={(event) => event.stopPropagation()}
                 className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl"
               >
                 <div className="flex items-start justify-between gap-4 mb-5">
                   <div>
                     <h2
                       id="delete-account-modal-title"
                       className="font-cinzel font-extrabold text-lg tracking-wider text-white"
                     >
                       Delete Account
                     </h2>
                     <p className="text-xs text-slate-400 mt-0.5">
                       Enter your password to confirm.
                     </p>
                   </div>
                   <button
                     type="button"
                     onClick={handleDeleteCancel}
                     aria-label="Close"
                     className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                   >
                     <X className="w-4 h-4" />
                   </button>
                 </div>

                 <form
                   onSubmit={(event) => {
                     event.preventDefault();
                     if (deleteFlow.state === 'deleting') return;
                     void handleDeleteSubmit();
                   }}
                   className="space-y-4"
                 >
                   <div>
                     <label htmlFor="delete-account-password" className={LABEL_CLASS}>
                       Password
                     </label>
                     <input
                       id="delete-account-password"
                       type="password"
                       value={deletePassword}
                       onChange={(event) => setDeletePassword(event.target.value)}
                       autoComplete="current-password"
                       className={INPUT_CLASS}
                       autoFocus
                     />
                   </div>

                   {deleteFlow.state === 'error' && (
                     <p className="text-xs text-rose-400" role="alert">
                       {deleteFlow.error}
                     </p>
                   )}

                   <div className="flex items-center gap-2">
                     <button
                       type="submit"
                       disabled={deleteFlow.state === 'deleting'}
                       className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 text-white font-cinzel font-bold tracking-wider uppercase text-sm shadow-md hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                     >
                       {deleteFlow.state === 'deleting' ? 'Deleting…' : 'Confirm Delete'}
                     </button>
                     <button
                       type="button"
                       onClick={handleDeleteCancel}
                       className="px-4 py-2.5 rounded-xl text-xs font-cinzel font-bold tracking-wider uppercase text-slate-300 border border-slate-700/60 hover:text-white hover:bg-slate-800 transition-colors"
                     >
                       Cancel
                     </button>
                   </div>
                 </form>
               </div>
             </div>
           )}

         </>
      )}
    </div>
  );
};

export default ProfilePage;
