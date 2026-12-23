import { api } from './apiClient.ts';
import type { RecordMatchPayload } from '../types/profile.ts';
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
 * Fire-and-forget upload of a finished match to the backend profile history.
 * NEVER throws and never blocks the caller: the local record stays the source of
 * truth, so sync failures are logged and ignored.
 */
export function syncMatchToServer(record: SyncableMatchRecord, primaryCivilization: string | null): void {
  api
    .recordMatch(buildRecordMatchPayload(record, primaryCivilization))
    .catch((err) => console.warn('[profiles] match sync failed', err));
}