import type { GameState } from '../../engine/types';
import type { MatchRecord } from '../../types/match';

/**
 * Derives a compact, persistable match record from a finished GameState.
 * Never mutates the state; only reads the winner, turn count and shield counts.
 */
export function buildMatchRecord(
  state: Pick<GameState, 'turn' | 'winner' | 'players'>,
  playerDeckName: string,
  opponentDeckName: string
): Omit<MatchRecord, 'id' | 'timestamp'> {
  const countUnbroken = (shields: { isBroken: boolean }[] | undefined): number => {
    if (!shields) return 0;
    return shields.reduce((count, s) => (s && !s.isBroken ? count + 1 : count), 0);
  };

  return {
    result: state.winner === 'player' ? 'win' : 'loss',
    playerDeckName,
    opponentDeckName,
    turns: state.turn,
    playerShieldsLeft: countUnbroken(state.players.player?.shields),
    opponentShieldsLeft: countUnbroken(state.players.opponent?.shields)
  };
}
