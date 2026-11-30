/**
 * AI difficulty profiles for the Duel Arena.
 *
 * A single AI code path (`getAiAction`) gains an optional `difficulty`
 * parameter. Each level is described by a small config object that drives an
 * `errorRate` knob and per-decision toggles. When `errorRate` fires, that
 * decision is overridden with a naive/random-but-legal choice, so difficulty
 * only ever *degrades* decision quality — it never produces an illegal action.
 *
 * This module is engine-only: it holds no React/UI code. `icon` values are
 * lucide-react icon *names* (identifiers) that the arena's selector maps to
 * actual components, keeping this module free of UI dependencies.
 */

export type AiDifficulty = 'beginner' | 'easy' | 'challenging' | 'insane';

export interface AiLevelConfig {
  /** 0..1 — probability that a decision is overridden with a naive/random choice. */
  errorRate: number;
  /** Whether the AI taps/activates tap abilities. */
  activateTapAbilities: boolean;
  /** Whether the AI uses winning/slayer/chump block logic. */
  smartBlocking: boolean;
  /** Whether the AI casts spells. */
  castSpells: boolean;
  /** How deeply the AI evaluates combat. */
  combatDepth: 'none' | 'greedy' | 'optimal';
  /**
   * Whether the AI builds and reacts to an in-game opponent model (within-game
   * adaptation). Insane-only: it reads the opponent's board/mana each turn and
   * adjusts its posture. Challenging stays byte-identical to the current bot.
   */
  adaptive: boolean;
}

/**
 * The four difficulty levels in order, with UI labels and lucide-react icon names.
 */
export const AI_DIFFICULTIES: { id: AiDifficulty; label: string; icon: string }[] = [
  { id: 'beginner', label: 'Beginner', icon: 'GraduationCap' },
  { id: 'easy', label: 'Easy', icon: 'Sword' },
  { id: 'challenging', label: 'Challenging', icon: 'Skull' },
  { id: 'insane', label: 'Insane', icon: 'Zap' }
];

/**
 * The four levels in order — handy for iteration/validation in tests and UI.
 */
export const AI_DIFFICULTY_IDS: AiDifficulty[] = AI_DIFFICULTIES.map((d) => d.id);

/**
 * The per-level config table. Difficulty is a value, not a branch explosion.
 */
const CONFIG_TABLE: Record<AiDifficulty, AiLevelConfig> = {
  beginner: {
    errorRate: 1.0,
    activateTapAbilities: false,
    smartBlocking: false,
    castSpells: false,
    combatDepth: 'none',
    adaptive: false
  },
  easy: {
    errorRate: 0.35,
    activateTapAbilities: false,
    smartBlocking: true,
    castSpells: true,
    combatDepth: 'greedy',
    adaptive: false
  },
  challenging: {
    errorRate: 0.0,
    activateTapAbilities: true,
    smartBlocking: true,
    castSpells: true,
    combatDepth: 'optimal',
    adaptive: false
  },
  insane: {
    errorRate: 0.0,
    activateTapAbilities: true,
    smartBlocking: true,
    castSpells: true,
    combatDepth: 'optimal',
    adaptive: true
  }
};

/**
 * Returns the config for a difficulty level.
 * @throws if given an unknown difficulty (guards against typos / bad UI state).
 */
export function getAiLevelConfig(difficulty: AiDifficulty): AiLevelConfig {
  const config = CONFIG_TABLE[difficulty];
  if (!config) {
    throw new Error(`Unknown AI difficulty: ${difficulty}`);
  }
  return config;
}

/**
 * Whether the AI should override its current decision with a naive/random-but-legal choice.
 * Driven purely by the level's `errorRate`.
 */
export function shouldAiError(difficulty: AiDifficulty): boolean {
  return Math.random() < getAiLevelConfig(difficulty).errorRate;
}
