import type { CreatureInstance, GameAction, GameState, PlayerId } from './types.ts';
import type { AiDifficulty } from './ai/aiEvaluator.ts';
import { computePlannedAiAction } from './ai/aiPlanner.ts';
import { shouldUseTapAbilitySim } from './ai/aiCombat.ts';

export type { AiDifficulty } from './ai/aiEvaluator.ts';
export { evaluateGameState, estimateCrackBackLethalRisk } from './ai/aiEvaluator.ts';
export {
  maskHiddenInfo,
  getPublicStateFingerprint,
  computePublicStateSeed,
  isMaskedDummyCard
} from './ai/maskHiddenInfo.ts';
export {
  hasGuaranteedLethalThisTurn,
  findBestLethalAttackAction,
  chooseBlockAction,
  chooseAttackAction,
  getBestTapAbilityActionForCreature
} from './ai/aiCombat.ts';
export { simulateActionToSettled, clearAiPlanCache } from './ai/aiPlanner.ts';

/**
 * Evaluates whether the AI should activate a creature's `$tap` ability (covering both
 * native `$tap` abilities and all 5 shared `$tap` evolution auras via simulation),
 * skipping targeted tap abilities when opponent only controls untargetable/tap-immune creatures.
 */
export function shouldUseTapAbility(
  state: GameState,
  creature: CreatureInstance,
  aiPlayer: PlayerId
): boolean {
  return shouldUseTapAbilitySim(state, creature, aiPlayer);
}

/**
 * Simulation-backed tactical AI player step generator (defaults to `'master'` difficulty).
 * Masks hidden opponent zones & unpeeked topdecks (`maskHiddenInfo`), then executes
 * joint Charge-to-Main beam search and simulation-backed combat/lethal solving.
 */
export function getAiAction(
  state: GameState,
  aiPlayer: PlayerId = 'opponent',
  difficulty: AiDifficulty = 'master'
): GameAction | null {
  return computePlannedAiAction(state, aiPlayer, difficulty);
}
