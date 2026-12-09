import { api } from './apiClient.ts';
import type { RecordMatchPayload } from '../types/profile.ts';
import type { MatchRecord } from '../types/match.ts';

/** Maps a locally persisted `MatchRecord` to the server's `RecordMatchPayload`. */
export function buildRecordMatchPayload(
  record: MatchRecord,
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
export function syncMatchToServer(record: MatchRecord, primaryCivilization: string | null): void {
  api
    .recordMatch(buildRecordMatchPayload(record, primaryCivilization))
    .catch((err) => console.warn('[profiles] match sync failed', err));
}