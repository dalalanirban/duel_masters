import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { ApiError, api, getAuthToken, setAuthToken } from '../utils/apiClient.ts';
import type { Player, PlayerStats } from '../types/profile.ts';

export type AuthStatus = 'loading' | 'authed' | 'guest';

export interface AuthContextValue {
  status: AuthStatus;
  user: Player | null;
  stats: PlayerStats | null;
  login(username: string, password: string): Promise<void>;
  register(
    username: string,
    password: string,
    displayName?: string,
    avatarId?: string,
    email?: string
  ): Promise<void>;
  logout(): void;
  updateProfile(
    displayName: string,
    avatarId: string,
    favoriteCard?: string | null,
    email?: string,
    activeMode?: 'GACHA' | 'STANDARD',
  ): Promise<void>;
  updatePassword(currentPassword: string, newPassword: string): Promise<void>;
  forgotPassword(email: string): Promise<void>;
  resetPassword(token: string, newPassword: string): Promise<void>;
  deleteAccount(password: string): Promise<void>;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }): JSX.Element {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<Player | null>(null);
  const [stats, setStats] = useState<PlayerStats | null>(null);

  /**
   * Re-fetches the authenticated player + stats. A 401 means the token is dead:
   * clear everything and fall back to guest. Any other error (network, 5xx) is
   * rethrown so callers can decide; state is left untouched.
   */
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const me = await api.fetchMe();
      setUser(me.player);
      setStats(me.stats);
      setStatus('authed');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthToken(null);
        setUser(null);
        setStats(null);
        setStatus('guest');
        return;
      }
      throw err;
    }
  }, []);

  // Hydrate the session on mount. No token → guest immediately; token present →
  // refresh(), falling back to guest on any failure (token kept for non-401s so
  // the next app load can retry).
  useEffect(() => {
    let cancelled = false;
    if (!getAuthToken()) {
      setStatus('guest');
      return;
    }
    refresh().catch(() => {
      if (!cancelled) {
        setUser(null);
        setStats(null);
        setStatus('guest');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const login = useCallback(
    async (username: string, password: string): Promise<void> => {
      const res = await api.login({ username, password });
      setAuthToken(res.token);
      setUser(res.player);
      setStatus('authed');
      // Best-effort stats hydration; credentials already succeeded, so a stats
      // failure must not surface as a login error.
      await refresh().catch(() => undefined);
    },
    [refresh]
  );

  const register = useCallback(
    async (
      username: string,
      password: string,
      displayName?: string,
      avatarId?: string,
      email?: string
    ): Promise<void> => {
      const res = await api.register({ username, password, displayName, avatarId, email });
      setAuthToken(res.token);
      setUser(res.player);
      setStatus('authed');
      await refresh().catch(() => undefined);
    },
    [refresh]
  );

  const logout = useCallback((): void => {
    setAuthToken(null);
    setUser(null);
    setStats(null);
    setStatus('guest');
  }, []);

  const updateProfile = useCallback(
    async (
      displayName: string,
      avatarId: string,
      favoriteCard?: string | null,
      email?: string,
      activeMode?: 'GACHA' | 'STANDARD',
    ): Promise<void> => {
      const updated = await api.updateProfile({
        displayName,
        avatarId,
        favoriteCard,
        email,
        ...(activeMode !== undefined ? { activeMode } : {}),
      });
      setUser(updated);
      await refresh();
    },
    [refresh],
  );

  const updatePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      // Token is unchanged; only the stored hash rotates, so a refresh rehydrates
      // the player + stats from the server.
      await api.updatePassword({ currentPassword, newPassword });
      await refresh();
    },
    [refresh],
  );

  const forgotPassword = useCallback(
    async (email: string): Promise<void> => {
      await api.forgotPassword(email);
    },
    [],
  );

  const resetPassword = useCallback(
    async (token: string, newPassword: string): Promise<void> => {
      // The reset token is ephemeral and single-use; it is consumed by this call,
      // so it must not be persisted via setAuthToken.
      await api.resetPassword(token, newPassword);
    },
    [],
  );

  const deleteAccount = useCallback(
    async (password: string): Promise<void> => {
      // The account is gone server-side, so the stored token is dead; clear the
      // session and fall back to guest on success. A failure (e.g. wrong password)
      // is rethrown so the caller can surface the error.
      await api.deleteAccount(password);
      setAuthToken(null);
      setUser(null);
      setStats(null);
      setStatus('guest');
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      stats,
      login,
      register,
      logout,
      updateProfile,
      updatePassword,
      forgotPassword,
      resetPassword,
      deleteAccount,
      refresh,
    }),
    [status, user, stats, login, register, logout, updateProfile, updatePassword, forgotPassword, resetPassword, deleteAccount, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}