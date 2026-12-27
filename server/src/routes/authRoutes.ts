import type { IncomingMessage, ServerResponse } from 'node:http';
import { playerToDto, profileStatsToDto } from '../model/types.ts';
import { hashPassword, verifyPassword } from '../security/passwordHasher.ts';
import { Validation, ValidationError } from '../security/validation.ts';
import { StatsCalculator } from '../stats/statsCalculator.ts';
import { DuplicateUsernameError } from '../store/types.ts';
import {
  BadJsonError,
  extractBearerToken,
  readJsonBody,
  requireAuthenticatedPlayer,
  sendError,
  sendJson,
  type AppServices
} from '../http/httpUtils.ts';

interface AuthRouteOptions {
  pbkdf2Iterations: number;
}

export async function handleAuthRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  services: AppServices,
  options: AuthRouteOptions
): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';

  if (method === 'POST' && pathname === '/api/auth/register') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    if (typeof body.username !== 'string' || typeof body.password !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    let username: string;
    let password: string;
    let displayName: string;
    let avatarId: string;
    let email: string;
    let activeMode: import('../model/gachaTypes.ts').ActiveMode = 'GACHA';
    try {
      username = Validation.username(body.username);
      password = Validation.password(body.password);
      displayName = Validation.displayName(body.displayName, username);
      avatarId = Validation.avatarId(body.avatarId);
      email = Validation.email(body.email);
      if (body.activeMode !== undefined && body.activeMode !== null) {
        activeMode = Validation.activeMode(body.activeMode);
      }
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const passwordHash = await hashPassword(password, options.pbkdf2Iterations);
    let player;
    try {
      player = await services.players.create(username, passwordHash, displayName, avatarId, email, activeMode);
    } catch (err) {
      if (err instanceof DuplicateUsernameError) {
        sendError(res, 409, 'username_taken', 'that username is already taken');
        return true;
      }
      throw err;
    }

    const token = services.jwt.issue(player.id, player.username);
    sendJson(res, 201, { token, player: playerToDto(player) });
    return true;
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    if (typeof body.username !== 'string' || typeof body.password !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    let username: string;
    try {
      username = Validation.username(body.username);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const player = await services.players.findByUsername(username);
    const storedHash = player?.passwordHash ?? null;
    const validPassword =
      player !== null && storedHash !== null && (await verifyPassword(body.password, storedHash));
    if (!validPassword || !player) {
      sendError(res, 401, 'invalid_credentials', 'incorrect username or password');
      return true;
    }

    const token = services.jwt.issue(player.id, player.username);
    sendJson(res, 200, { token, player: playerToDto(player) });
    return true;
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;
    const stats = StatsCalculator.compute(await services.results.allForPlayer(player.id));
    sendJson(res, 200, { player: playerToDto(player), stats: profileStatsToDto(stats) });
    return true;
  }

  if (method === 'POST' && pathname === '/api/auth/forgot-password') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    if (typeof body.email !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    let email: string;
    try {
      email = Validation.email(body.email);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    // Best-effort: issue an OTP and email it. Transport failures must NOT 500.
    const player = await services.players.findByEmail(email);
    if (player) {
      const otp = services.otpStore.issue(player.id);
      const subject = 'Your Duel Masters reset code';
      const message = `Your password reset code is: ${otp}`;
      try {
        await services.emailSender.send(player.email || email, subject, message);
      } catch (err) {
        console.error('[server] failed to send reset email:', err);
      }
    }

    sendJson(res, 200, { sent: true });
    return true;
  }

  if (method === 'POST' && pathname === '/api/auth/verify-otp') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    if (typeof body.userId !== 'string' || typeof body.otp !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    const player = await services.players.findById(body.userId);
    if (!player) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }

    const valid = services.otpStore.consume(body.userId, body.otp);
    if (!valid) {
      sendError(res, 400, 'invalid_otp', 'the provided OTP is invalid');
      return true;
    }

    const token = services.jwt.resetToken(player.id, player.username);
    sendJson(res, 200, { token });
    return true;
  }

  if (method === 'POST' && pathname === '/api/auth/reset-password') {
    const token = extractBearerToken(req);
    const principal = token ? services.jwt.verify(token) : null;
    if (!principal) {
      sendError(res, 401, 'unauthorized', 'a valid bearer token is required');
      return true;
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    if (typeof body.newPassword !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    let newPassword: string;
    try {
      newPassword = Validation.password(body.newPassword);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const passwordHash = await hashPassword(newPassword, options.pbkdf2Iterations);
    const updated = await services.players.updatePassword(principal.playerId, passwordHash);
    if (!updated) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}
