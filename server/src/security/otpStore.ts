import { randomInt } from 'node:crypto';

/**
 * In-memory single-use OTP store, wire-compatible with backend OtpStore.kt.
 * Issues zero-padded numeric codes that expire after a fixed TTL and can be
 * consumed exactly once.
 */
export class OtpStore {
  static readonly DEFAULT_DIGITS = 6;
  static readonly DEFAULT_VALIDITY_MS = 600 * 1000;

  private readonly digits: number;
  private readonly validityMs: number;
  private readonly now: () => number;

  private readonly entries = new Map<string, { otp: string; expiresAt: number }>();

  constructor(
    digits = OtpStore.DEFAULT_DIGITS,
    validityMs = OtpStore.DEFAULT_VALIDITY_MS,
    now: () => number = () => Date.now()
  ) {
    this.digits = digits;
    this.validityMs = validityMs;
    this.now = now;
  }

  /**
   * Issues a fresh OTP for `userId`, replacing any prior entry. Returns the code.
   */
  issue(userId: string, digits: number = this.digits): string {
    const otp = generateOtp(digits);
    this.entries.set(userId, { otp, expiresAt: this.now() + this.validityMs });
    return otp;
  }

  /**
   * Consumes the OTP for `userId`. Returns true only for a matching, unexpired,
   * not-yet-used code. Single-use: a successful consume deletes the entry.
   */
  consume(userId: string, otp: string): boolean {
    const entry = this.entries.get(userId);
    if (!entry) return false;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(userId);
      return false;
    }
    if (!constantTimeEqual(entry.otp, otp)) return false;
    this.entries.delete(userId);
    return true;
  }

  /** Clears all entries (used in tests). */
  clearForTest(): void {
    this.entries.clear();
  }
}

function generateOtp(digits: number): string {
  let otp = '';
  for (let i = 0; i < digits; i++) {
    otp += randomInt(0, 10).toString();
  }
  return otp;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}
