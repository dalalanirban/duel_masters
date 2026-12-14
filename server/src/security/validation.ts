export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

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

const USERNAME_REGEX = /^[A-Za-z0-9_]{3,32}$/;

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
  }
};
