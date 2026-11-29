import type { MatchRecord } from '../types/match';

export const MATCH_HISTORY_STORAGE_KEY = 'dm_match_history_v1';
export const MAX_MATCH_RECORDS = 200;

/**
 * Safely loads match history records from localStorage.
 * Returns an empty array when localStorage is unavailable or the stored data
 * is missing / corrupted / not an array.
 */
export function loadMatches(): MatchRecord[] {
  if (typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(MATCH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as MatchRecord[];
  } catch (err) {
    console.error('Failed to load match history from localStorage', err);
    return [];
  }
}

/**
 * Persists the given match records to localStorage.
 * Never throws: a serialization failure is logged and swallowed.
 */
export function saveMatches(records: MatchRecord[]): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(MATCH_HISTORY_STORAGE_KEY, JSON.stringify(records));
  } catch (err) {
    console.error('Failed to save match history to localStorage', err);
  }
}

function generateMatchId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Prepends a new match record to the existing list, assigns an id and a
 * timestamp, and caps the list at MAX_MATCH_RECORDS by dropping the oldest
 * entries. Returns the new list.
 */
export function addMatch(
  record: Omit<MatchRecord, 'id' | 'timestamp'>,
  existing: MatchRecord[]
): MatchRecord[] {
  const next: MatchRecord = {
    ...record,
    id: generateMatchId(),
    timestamp: Date.now()
  };

  const withNewestFirst = [next, ...existing];
  if (withNewestFirst.length > MAX_MATCH_RECORDS) {
    return withNewestFirst.slice(0, MAX_MATCH_RECORDS);
  }
  return withNewestFirst;
}

/**
 * Removes a match record by id. Returns the same list reference when the id
 * is not present.
 */
export function deleteMatch(id: string, existing: MatchRecord[]): MatchRecord[] {
  if (!existing.some(r => r.id === id)) {
    return existing;
  }
  return existing.filter(r => r.id !== id);
}
