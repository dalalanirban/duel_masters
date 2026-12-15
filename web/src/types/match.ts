/**
 * A compact, persisted record of a finished duel.
 * Deliberately small: it never stores the full GameState.
 */
/** Mode of a finished match. */
export type MatchMode = 'AI' | 'PvP';

export interface MatchRecord {
  /** Owning profile id. Required so match history can be scoped per-profile. */
  profileId: string;
  /** Stable unique id. */
  id: string;
  /** Epoch milliseconds when the match finished. */
  timestamp: number;
  /** Result from the local player's perspective. */
  result: 'win' | 'loss';
  /** 'PvP' against a human, or 'AI' against a difficulty. Defaults to 'AI'. */
  mode: MatchMode;
  /** Number of cards drawn by the local player during the match. */
  draw: number;
  /** Name of the local player's deck. */
  playerDeckName: string;
  /** Name of the opponent's deck. */
  opponentDeckName: string;
  /** Number of turns played. */
  turns: number;
  /** Shields remaining for the local player at game end. */
  playerShieldsLeft: number;
  /** Shields remaining for the opponent at game end. */
  opponentShieldsLeft: number;
  /**
   * Optional play-by-play log for the match (the duel's `actionLog`).
   * Present only for matches recorded after the log-viewer feature landed, so
   * older persisted records may omit it. Kept bounded by MAX_MATCH_LOG_LINES.
   */
  log?: string[];
}
