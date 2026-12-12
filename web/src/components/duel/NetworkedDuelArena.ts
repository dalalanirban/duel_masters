import type { GameAction, GameState } from '../../engine/types.ts';
import { step } from '../../engine/reducer.ts';
import { initializeGame } from '../../engine/state.ts';
import { buildMatchRecord } from './matchRecordFactory.ts';

/**
 * Seeds the local player's canonical state from a socket `INIT` payload,
 * falling back to a freshly initialized game when the server has not yet
 * sent one (the initiator builds the board locally). Pure: no side effects.
 */
export function seedInitialState(
  playerDeck: import('../../types/card').Deck,
  opponentDeck: import('../../types/card').Deck,
  initState: unknown
): GameState {
  if (initState && typeof initState === 'object') {
    return initState as GameState;
  }
  return initializeGame(playerDeck, opponentDeck, 'player', { interactiveHuman: true });
}

/**
 * Applies a single action to canonical state, relaying local-player actions to
 * the peer without double-applying them (the peer applies its own local
 * actions). No-op once a winner is decided. Pure: testable without a socket.
 */
export function applyNetworkedAction(
  state: GameState,
  action: GameAction,
  relay: (a: GameAction) => void
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }
  if (action.player === 'player') {
    relay(action);
  }
  return step(state, action);
}

/**
 * Builds the persisted `FinishMatchPayload` for a finished game from canonical
 * state, deck names, the room code, the local player id and the primary
 * civilization of the local deck.
 */
export function buildFinishSummary(
  state: Pick<GameState, 'turn' | 'winner' | 'players' | 'actionLog'>,
  playerDeckName: string,
  opponentDeckName: string,
  code: string,
  playerId: string | null,
  primaryCivilization: string | null
): import('../../types/profile').FinishMatchPayload & { code: string } {
  const record = buildMatchRecord(state, playerDeckName, opponentDeckName, state.actionLog ?? []);
  return {
    code,
    playerId: playerId ?? '',
    result: record.result,
    playerDeckName: record.playerDeckName,
    opponentDeckName: record.opponentDeckName,
    turns: record.turns,
    playerShieldsLeft: record.playerShieldsLeft,
    opponentShieldsLeft: record.opponentShieldsLeft,
    primaryCivilization: primaryCivilization ?? null
  };
}
