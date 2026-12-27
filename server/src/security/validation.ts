export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

import type { SetId } from '../../../web/src/types/catalogue.ts';

export const AVATAR_IDS = new Set([
  'duelist',
  'fire',
  'water',
  'nature',
  'light',
  'darkness',
  'crown'
]);

export const CIVILIZATIONS = new Set(['Light', 'Water', 'Darkness', 'Fire', 'Nature']);

export const ACTIVE_MODES = new Set(['GACHA', 'STANDARD']);

const USERNAME_REGEX = /^[A-Za-z0-9_]{3,32}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const Validation = {
  username(raw: unknown): string {
    if (typeof raw !== 'string') {
      throw new ValidationError('Username must be 3-32 characters using letters, numbers, or underscores');
    }
    const candidate = raw.trim();
    if (!USERNAME_REGEX.test(candidate)) {
      throw new ValidationError('Username must be 3-32 characters using letters, numbers, or underscores');
    }
    return candidate.toLowerCase();
  },

  email(raw: unknown): string {
    if (raw === null || raw === undefined) return '';
    if (typeof raw !== 'string') {
      throw new ValidationError('Invalid email');
    }
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (!EMAIL_REGEX.test(trimmed)) {
      throw new ValidationError('Invalid email address');
    }
    return trimmed;
  },

  password(raw: unknown): string {
    if (typeof raw !== 'string' || raw.length < 8 || raw.length > 128) {
      throw new ValidationError('Password must be between 8 and 128 characters');
    }
    return raw;
  },

  displayName(raw: unknown, fallback: string): string {
    if (raw === null || raw === undefined) return fallback;
    if (typeof raw !== 'string') {
      throw new ValidationError('Display name must be at most 32 characters');
    }
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    if (trimmed.length > 32) {
      throw new ValidationError('Display name must be at most 32 characters');
    }
    return trimmed;
  },

  avatarId(raw: unknown): string {
    if (raw === null || raw === undefined) return 'duelist';
    if (typeof raw !== 'string') {
      throw new ValidationError('Unknown avatar');
    }
    const value = raw.trim();
    if (!value) return 'duelist';
    if (!AVATAR_IDS.has(value)) {
      throw new ValidationError(`Unknown avatar: ${value}`);
    }
    return value;
  },

  matchResult(raw: unknown): 'win' | 'loss' {
    if (raw !== 'win' && raw !== 'loss') {
      throw new ValidationError("Result must be 'win' or 'loss'");
    }
    return raw;
  },

  primaryCivilization(raw: unknown): string | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== 'string') {
      throw new ValidationError('Invalid civilization');
    }
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (!CIVILIZATIONS.has(trimmed)) {
      throw new ValidationError(`unknown civilization: ${trimmed}`);
    }
    return trimmed;
  },

  deckName(raw: unknown): string {
    if (typeof raw !== 'string') {
      throw new ValidationError('Deck name is required');
    }
    const trimmed = raw.trim();
    if (trimmed.length < 1 || trimmed.length > 64) {
      throw new ValidationError('Deck name must be between 1 and 64 characters');
    }
    return trimmed;
  },

  deckData(raw: unknown): unknown {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ValidationError('Deck data must be an object');
    }
    return raw;
  },

  activeMode(raw: unknown): 'GACHA' | 'STANDARD' {
    if (raw !== 'GACHA' && raw !== 'STANDARD') {
      throw new ValidationError("Mode must be 'GACHA' or 'STANDARD'");
    }
    return raw;
  },

  setId(raw: unknown): SetId {
    if (typeof raw !== 'string' || !/^DM-(0[1-9]|1[0-2])$/.test(raw)) {
      throw new ValidationError('setId must be one of DM-01 through DM-12');
    }
    return raw as SetId;
  },

  starterChoice(raw: unknown): import('../model/gachaTypes.ts').StarterBonusChoice {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new ValidationError('starter choice must be an object');
    }
    const kind = (raw as { kind?: unknown }).kind;
    if (kind === 'PACKS') {
      const setId = this.setId((raw as { setId?: unknown }).setId);
      return { kind: 'PACKS', setId };
    }
    if (kind === 'DECK') {
      const deckId = (raw as { deckId?: unknown }).deckId;
      if (typeof deckId !== 'string' || deckId.trim().length === 0) {
        throw new ValidationError('deckId must be a non-empty string');
      }
      return { kind: 'DECK', deckId: deckId.trim() };
    }
    throw new ValidationError("choice.kind must be 'PACKS' or 'DECK'");
  },

  /**
   * Validates a multi-set starter-pack selection: each selected set is a valid
   * set id (`DM-01`–`DM-12`) with a positive integer count. Mirrors the
   * client's "pick sets totaling 10" constraint; the total is enforced in the
   * model. Entries set to `0` (the client's unselected default) are skipped so
   * a full 12-set selection map is accepted.
   */
  multiSetPackSelection(raw: unknown): import('../model/gachaTypes.ts').MultiSetPackSelection {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new ValidationError('pack selection must be an object of setId -> count');
    }
    const selection: Record<string, number> = {};
    for (const [setId, count] of Object.entries(raw as Record<string, unknown>)) {
      const validatedSetId = this.setId(setId);
      // Unselected sets default to 0 on the client; skip them so only
      // explicitly chosen (positive) sets are validated and transmitted.
      if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) {
        if (count !== 0) {
          throw new ValidationError(`Count for ${validatedSetId} must be a positive integer`);
        }
        continue;
      }
      selection[validatedSetId] = count;
    }
    return selection;
  }
};
