import type { PlayerId } from './types.ts';

export type CoinTossOutcome = 'heads' | 'tails';

/**
 * Flips a fair coin at the start of a duel to determine turn order.
 * - 'heads': human player chooses whether to go first or let the opponent go first.
 * - 'tails': opponent AI goes first.
 */
export function flipStartingCoin(randomFn: () => number = Math.random): CoinTossOutcome {
  return randomFn() < 0.5 ? 'heads' : 'tails';
}

/**
 * Resolves the starting PlayerId from a coin toss outcome and the human choice when heads.
 */
export function resolveStartingPlayerFromToss(
  outcome: CoinTossOutcome,
  headsChoice?: PlayerId
): PlayerId {
  if (outcome === 'tails') {
    return 'opponent';
  }
  return headsChoice ?? 'player';
}
