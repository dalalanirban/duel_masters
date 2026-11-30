import type { GameState, PlayerId, PlayerState } from './types.ts';

/**
 * A lightweight, in-game model of the opponent, derived purely from the current
 * structured board state. `getAiAction` is stateless between calls, so the game
 * board (`GameState`) is the only memory available — this module turns that board
 * into signals the Insane AI can react to (within-game adaptation, no persistence).
 */
export interface OpponentModel {
  /** Opponent's current unspent (untapped, unspent) mana — a spending signal. */
  manaAvailable: number;
  /** Approximate total power on the opponent's board. */
  boardPower: number;
  /** Shields remaining (unbroken). */
  shieldsRemaining: number;
  /** Cards left in the opponent's deck. */
  deckSize: number;
  /**
   * Inferred: the opponent is likely holding removal/burn. Signal = lots of
   * unspent mana with few creatures on the board (nothing to spend it on yet).
   */
  removalThreat: boolean;
  /** Inferred: the opponent is aggressive — few shields left and a big board. */
  aggressive: boolean;
  /** Inferred: the opponent is controlling — a big board and deck, hoarding resources. */
  controlling: boolean;
}

/**
 * Build an opponent model from the current board state.
 * @param state  current game state
 * @param aiPlayer the AI's own player id (the model is always of the *other* player)
 */
export function buildOpponentModel(state: GameState, aiPlayer: PlayerId): OpponentModel {
  const oppId: PlayerId = aiPlayer === 'player' ? 'opponent' : 'player';
  const opp: PlayerState = state.players[oppId];

  const manaAvailable = opp.manaZone.reduce(
    (n, m) => (m.isTapped || m.isSpent ? n : n + 1),
    0
  );
  const boardPower = opp.battleZone.reduce(
    (sum, c) => sum + (c.card.power ?? 0) + (c.powerModifier ?? 0),
    0
  );
  const shieldsRemaining = opp.shields.filter((s) => !s.isBroken).length;
  const deckSize = opp.deck.length;

  return {
    manaAvailable,
    boardPower,
    shieldsRemaining,
    deckSize,
    // Hoarding removal: plenty of unspent mana but little on the board to spend it on.
    removalThreat: manaAvailable >= 4 && opp.battleZone.length <= 1,
    // Aggressive: few shields left and enough board presence to push.
    aggressive: shieldsRemaining <= 2 && boardPower >= 5000,
    // Controlling: big board, still has deck, and hoarding resources.
    controlling: boardPower >= 10000 && deckSize >= 10 && manaAvailable >= 3
  };
}
