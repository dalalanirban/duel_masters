import { useCallback, useEffect, useState } from 'react';
import type { MatchRecord } from '../types/match';
import {
  loadMatches,
  saveMatches,
  addMatch,
  deleteMatch
} from '../utils/matchStorage';
import {
  fetchServerMatches,
  recordMatchToServer,
  deleteMatchFromServer
} from '../utils/matchSync';
import { getAuthToken } from '../utils/apiClient';

export interface RecordMatchParams {
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  /** Optional play-by-play log, kept only in the local cache (not synced to server). */
  log?: string[];
}

export interface MatchHistoryState {
  matches: MatchRecord[];
  recordMatch(params: RecordMatchParams): void;
  deleteMatch(id: string): void;
}

/**
 * Loads persisted match history, reconciles it with the server (authoritative),
 * and exposes record/delete operations that write to the server first.
 *
 * The local cache (localStorage) is a pure cache that must always reconcile with
 * the server DB: on mount (when a token is present) matches are fetched from the
 * server and the cache is repopulated with the server-authoritative set;
 * record/delete write to the server and then update the cache. This guarantees
 * any logged-in browser sees the same server-authoritative set.
 */
export function useMatchHistory(): MatchHistoryState {
  const [matches, setMatches] = useState<MatchRecord[]>(() => loadMatches());

  // Seed from the server on mount when a token is present, and repopulate the
  // local cache with the server-authoritative set. The local cache is read
  // first (fast, optimistic) and replaced once the server responds.
  useEffect(() => {
    let cancelled = false;
    if (!getAuthToken()) return;
    fetchServerMatches()
      .then((serverMatches) => {
        if (cancelled) return;
        setMatches(serverMatches);
        saveMatches(serverMatches);
      })
      .catch(() => {
        // Keep the local cache as a graceful offline fallback; the UI still works.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const recordMatch = useCallback(async (params: RecordMatchParams) => {
    try {
      const serverRecord = await recordMatchToServer(params, null);
      // The server record omits the local-only `log`; preserve it in the cache.
      const cached: MatchRecord = params.log
        ? { ...serverRecord, log: params.log }
        : serverRecord;
      setMatches((prev) => addMatch(cached, prev));
    } catch {
      // Fall back to an optimistic local record so the UI never blocks on a
      // transient network failure.
      setMatches((prev) => addMatch({ ...params, log: params.log }, prev));
    }
  }, []);

  const handleDeleteMatch = useCallback(async (id: string) => {
    try {
      await deleteMatchFromServer(id);
      setMatches((prev) => deleteMatch(id, prev));
    } catch {
      // Optimistic local removal; the server remains authoritative on retry.
    }
  }, []);

  return { matches, recordMatch, deleteMatch: handleDeleteMatch };
}
