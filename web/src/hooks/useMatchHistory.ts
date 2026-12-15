import { useCallback, useEffect, useState } from 'react';
import type { MatchRecord } from '../types/match';
import {
  loadMatches,
  saveMatches,
  addMatch,
  deleteMatch
} from '../utils/matchStorage';

export interface RecordMatchParams {
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
}

export interface MatchHistoryState {
  matches: MatchRecord[];
  recordMatch(params: RecordMatchParams): void;
  deleteMatch(id: string): void;
}

/**
 * Loads persisted match history, keeps it in sync with localStorage, and
 * exposes record/delete operations.
 */
export function useMatchHistory(): MatchHistoryState {
  const [matches, setMatches] = useState<MatchRecord[]>(() => loadMatches());

  // Persist whenever the in-memory list changes.
  useEffect(() => {
    saveMatches(matches);
  }, [matches]);

  const recordMatch = useCallback((params: RecordMatchParams) => {
    setMatches(prev => addMatch({ ...params, profileId: 'local', mode: 'AI', draw: 0 }, prev));
  }, []);

  const handleDeleteMatch = useCallback((id: string) => {
    setMatches(prev => deleteMatch(id, prev));
  }, []);

  return { matches, recordMatch, deleteMatch: handleDeleteMatch };
}
