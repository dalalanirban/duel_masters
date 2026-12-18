import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface JwtPrincipal {
  playerId: string;
  username: string;
}

interface JwtClaims {
  sub: string;
  usr: string;
  iat: number;
  exp: number;
}

const HEADER_B64 = Buffer.from('{"alg":"HS256","typ":"JWT"}', 'utf8').toString('base64url');

/**
 * Minimal HS256 JWT issuer/verifier wire-compatible with backend JwtService.kt.
 * Claims: sub (player id), usr (username), iat, exp (iat + 7 days by default).
 */
export class JwtService {
  static readonly DEFAULT_VALIDITY_SECONDS = 7 * 24 * 60 * 60;
  static readonly RESET_TOKEN_SECONDS = 15 * 60;

  private readonly secret: Buffer;
  private readonly validitySeconds: number;

  constructor(
    secret: string | Buffer,
    validitySeconds: number = JwtService.DEFAULT_VALIDITY_SECONDS
  ) {
    this.secret = typeof secret === 'string' ? Buffer.from(secret, 'utf8') : secret;
    this.validitySeconds = validitySeconds;
  }

  /**
   * Issues a short-lived token for password-reset flows, wire-compatible with
   * backend JwtService.resetToken.
   */
  resetToken(playerId: string, username: string, nowEpochSeconds?: number): string {
    return new JwtService(this.secret, JwtService.RESET_TOKEN_SECONDS).issue(
      playerId,
      username,
      nowEpochSeconds
    );
  }

  static fromEnv(
    secretStr: string | null | undefined,
    warn: (msg: string) => void = console.warn
  ): JwtService {
    if (secretStr && secretStr.trim().length > 0) {
      return new JwtService(Buffer.from(secretStr, 'utf8'));
    }
    warn(
      'JWT_SECRET is not set — generating a random secret for this boot. ' +
        'Issued tokens will not survive restarts. Set JWT_SECRET in production.'
    );
    return new JwtService(randomBytes(32));
  }

  issue(playerId: string, username: string, nowEpochSeconds?: number): string {
    const now = nowEpochSeconds ?? Math.floor(Date.now() / 1000);
    const claims: JwtClaims = {
      sub: playerId,
      usr: username,
      iat: now,
      exp: now + this.validitySeconds
    };
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signingInput = `${HEADER_B64}.${payloadB64}`;
    const sig = this.sign(signingInput);
    return `${signingInput}.${sig.toString('base64url')}`;
  }

  verify(token: string, nowEpochSeconds?: number): JwtPrincipal | null {
    try {
      if (!token || typeof token !== 'string') return null;
      const parts = token.split('.');
      if (parts.length !== 3) return null;
      const [headerPart, payloadPart, sigPart] = parts;
      if (!headerPart || !payloadPart || !sigPart) return null;

      const signingInput = `${headerPart}.${payloadPart}`;
      const expectedSig = this.sign(signingInput);
      const actualSig = Buffer.from(sigPart, 'base64url');
      // Guard against non-canonical base64url strings or length mismatch
      if (actualSig.length !== expectedSig.length) return null;
      if (actualSig.toString('base64url') !== sigPart) return null;
      if (!timingSafeEqual(expectedSig, actualSig)) return null;

      const claimsJson = Buffer.from(payloadPart, 'base64url').toString('utf8');
      const claims = JSON.parse(claimsJson) as Partial<JwtClaims>;
      if (
        typeof claims.sub !== 'string' ||
        claims.sub.trim().length === 0 ||
        typeof claims.usr !== 'string' ||
        claims.usr.trim().length === 0 ||
        typeof claims.exp !== 'number'
      ) {
        return null;
      }

      const now = nowEpochSeconds ?? Math.floor(Date.now() / 1000);
      if (claims.exp <= now) return null;

      return {
        playerId: claims.sub,
        username: claims.usr
      };
    } catch {
      return null;
    }
  }

  private sign(data: string): Buffer {
    return createHmac('sha256', this.secret).update(data, 'utf8').digest();
  }
}
