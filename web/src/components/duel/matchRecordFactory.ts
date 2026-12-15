import type { GameState } from '../../engine/types';
import type { MatchMode, MatchRecord } from '../../types/match';

/**
 * Match-level metadata captured alongside the durable game state. `profileId`
 * scopes the record to an owner; `mode` records whether it was a human or AI
 * match; `draw` tallies cards drawn by the local player.
 */
export interface MatchRecordContext {
  /** Owning profile id. */
  profileId: string;
  /** 'PvP' against a human, or 'AI' against a difficulty. Defaults to 'AI'. */
  mode?: MatchMode;
  /** Number of cards drawn by the local player during the match. */
  draw?: number;
}

/**
 * Default match context: solo vs AI with no draws recorded.
 */
const DEFAULT_MATCH_CONTEXT: MatchRecordContext = {
  profileId: 'local',
  mode: 'AI',
  draw: 0
};

/**
 * Maximum number of play-by-play log lines retained per match record. The live
 * duel log can grow long; we keep only the most-recent N lines so a match record
 * stays bounded without discarding the decisive end-game beats.
 */
export const MAX_MATCH_LOG_LINES = 150;

/**
 * Derives a compact, persistable match record from a finished GameState.
 * Never mutates the state; only reads the winner, turn count and shield counts.
 */
export function buildMatchRecord(
  state: Pick<GameState, 'turn' | 'winner' | 'players'>,
  playerDeckName: string,
  opponentDeckName: string,
  actionLog: string[] = [],
  maybeContext: MatchRecordContext = DEFAULT_MATCH_CONTEXT
): Omit<MatchRecord, 'id' | 'timestamp'> {
  const profileId = maybeContext.profileId;
  const mode = maybeContext.mode ?? 'AI';
  const draw = maybeContext.draw ?? 0;
  const countUnbroken = (shields: { isBroken: boolean }[] | undefined): number => {
    if (!shields) return 0;
    return shields.reduce((count, s) => (s && !s.isBroken ? count + 1 : count), 0);
  };

  // Keep only the most-recent log lines; the decisive end-game beats are at the
  // tail, so slicing from the end preserves them.
  const log = actionLog.length > MAX_MATCH_LOG_LINES
    ? actionLog.slice(actionLog.length - MAX_MATCH_LOG_LINES)
    : [...actionLog];

  return {
    result: state.winner === 'player' ? 'win' : 'loss',
    playerDeckName,
    opponentDeckName,
    turns: state.turn,
    playerShieldsLeft: countUnbroken(state.players.player?.shields),
    opponentShieldsLeft: countUnbroken(state.players.opponent?.shields),
    log,
    profileId,
    mode,
    draw
  };
}
