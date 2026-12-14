import { pbkdf2 as pbkdf2Callback, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2Callback);

const FORMAT_LABEL = 'sha256';
const SALT_BYTES = 16;
const KEY_BYTES = 32;

export const DEFAULT_PBKDF2_ITERATIONS = 310_000;

/**
 * PBKDF2-HMAC-SHA256 password hashing matching Kotlin PasswordHasher.kt byte-for-byte.
 * Stored format: pbkdf2$sha256$<iterations>$<base64-salt>$<base64-hash>
 */
export async function hashPassword(
  password: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await pbkdf2Async(password, salt, iterations, KEY_BYTES, FORMAT_LABEL);
  return ['pbkdf2', FORMAT_LABEL, String(iterations), salt.toString('base64'), derived.toString('base64')].join(
    '$'
  );
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    if (typeof password !== 'string' || typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 5) return false;
    if (parts[0] !== 'pbkdf2' || parts[1] !== FORMAT_LABEL) return false;

    const iterRaw = parts[2];
    if (!/^\d+$/.test(iterRaw)) return false;
    const iterations = Number.parseInt(iterRaw, 10);
    if (!Number.isFinite(iterations) || iterations <= 0 || iterations > 5_000_000) return false;

    const salt = Buffer.from(parts[3], 'base64');
    const expected = Buffer.from(parts[4], 'base64');
    if (salt.length === 0 || expected.length === 0) return false;

    const actual = await pbkdf2Async(password, salt, iterations, expected.length, FORMAT_LABEL);
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
