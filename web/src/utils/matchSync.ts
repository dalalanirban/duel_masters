import { api } from './apiClient.ts';
import type { RecordMatchPayload, ServerMatch } from '../types/profile.ts';
import type { MatchRecord } from '../types/match.ts';

/**
 * Match fields shared by persisted records and the server upload — the
 * local-only `id`/`timestamp` are deliberately excluded (the server assigns
 * its own). Structurally identical to `RecordMatchParams` and to what
 * `buildMatchRecord` produces.
 */
export type SyncableMatchRecord = Omit<MatchRecord, 'id' | 'timestamp'>;

/** Maps a match record to the server's `RecordMatchPayload`. */
export function buildRecordMatchPayload(
  record: SyncableMatchRecord,
  primaryCivilization: string | null
): RecordMatchPayload {
  return {
    result: record.result,
    playerDeckName: record.playerDeckName,
    opponentDeckName: record.opponentDeckName,
    turns: record.turns,
    playerShieldsLeft: record.playerShieldsLeft,
    opponentShieldsLeft: record.opponentShieldsLeft,
    primaryCivilization
  };
}

/**
 * Maps a server-returned match DTO to a local cache record. The server assigns
 * its own `id` and `createdAt`; the local cache stores `timestamp` (epoch ms).
 * The play-by-play `log` is a local-only convenience and is not persisted.
 */
export function mapServerMatchToCache(match: ServerMatch): MatchRecord {
  const timestamp = match.createdAt ? new Date(match.createdAt).getTime() : Date.now();
  return {
    id: match.id,
    timestamp,
    result: match.result,
    playerDeckName: match.playerDeckName,
    opponentDeckName: match.opponentDeckName,
    turns: match.turns,
    playerShieldsLeft: match.playerShieldsLeft,
    opponentShieldsLeft: match.opponentShieldsLeft
  };
}

/**
 * Fetches the server's match history and maps it to local cache records.
 * `limit` defaults to the server's page size; fetch enough to cover the cache
 * cap (MAX_MATCH_RECORDS).
 */
export async function fetchServerMatches(limit = 100): Promise<MatchRecord[]> {
  const response = await api.fetchMatches(limit);
  return response.matches.map(mapServerMatchToCache);
}

/**
 * Records a finished match to the server. Resolves with the server-assigned
 * cache record (authoritative `id` + `createdAt`); rejects on network/HTTP
 * failure so the caller can fall back to an optimistic local record.
 */
export async function recordMatchToServer(
  record: SyncableMatchRecord,
  primaryCivilization: string | null
): Promise<MatchRecord> {
  const serverMatch = await api.recordMatch(buildRecordMatchPayload(record, primaryCivilization));
  return mapServerMatchToCache(serverMatch);
}

/** Deletes a match from the server by its server-assigned id. */
export async function deleteMatchFromServer(id: string): Promise<void> {
  await api.deleteMatch(id);
}
