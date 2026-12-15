import { useState, useEffect } from 'react';

/**
 * Auth-aware route guard.
 *
 * `profile` is a server-backed route that requires an authenticated session.
 * Guests are redirected to `matchHistory`, which works entirely from local
 * device data. This module exposes a pure resolver plus a reactive hook.
 */

export type ActiveTab = 'explorer' | 'duel' | 'matchHistory' | 'profile';

export type AuthStatus = 'loading' | 'authed' | 'guest';

/**
 * Resolves the effective tab after applying the auth-aware route guard.
 *
 * Rules:
 * - `profile` requires `authStatus === 'authed'`; a guest is redirected to
 *   `matchHistory`.
 * - All other tabs are reachable without authentication.
 *
 * Pure so it can be unit-tested in isolation.
 */
export function resolveGuardedTab(tab: ActiveTab, authStatus: AuthStatus): ActiveTab {
  if (tab === 'profile' && authStatus !== 'authed') {
    return 'matchHistory';
  }
  return tab;
}

/**
 * Reactive wrapper around `resolveGuardedTab`. Returns the guarded tab and
 * redirects whenever the underlying tab or auth status changes.
 */
export function useGuardedTab(initialTab: ActiveTab, authStatus: AuthStatus): ActiveTab {
  const [tab, setTab] = useState<ActiveTab>(initialTab);

  useEffect(() => {
    setTab(resolveGuardedTab(initialTab, authStatus));
  }, [initialTab, authStatus]);

  return tab;
}
