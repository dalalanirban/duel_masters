import type { GameState, PlayerId } from '@duel-masters/engine/types';
import type { MatchRecord } from '../../types/match';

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
  localSeat: PlayerId = 'player'
): Omit<MatchRecord, 'id' | 'timestamp'> {
  const remoteSeat: PlayerId = localSeat === 'player' ? 'opponent' : 'player';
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
    result: state.winner === localSeat ? 'win' : 'loss',
    playerDeckName,
    opponentDeckName,
    turns: state.turn,
    playerShieldsLeft: countUnbroken(state.players[localSeat]?.shields),
    opponentShieldsLeft: countUnbroken(state.players[remoteSeat]?.shields),
    log
  };
}
