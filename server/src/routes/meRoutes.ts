import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  duelResultToDto,
  playerToDto,
  profileStatsToDto,
  type DuelResultRecord
} from '../model/types.ts';
import { Validation, ValidationError } from '../security/validation.ts';
import { hashPassword, verifyPassword } from '../security/passwordHasher.ts';
import { StatsCalculator } from '../stats/statsCalculator.ts';
import {
  BadJsonError,
  parseStrictInt,
  readJsonBody,
  requireAuthenticatedPlayer,
  sendError,
  sendJson,
  sendNoContent,
  type AppServices
} from '../http/httpUtils.ts';

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export async function handleMeRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  searchParams: URLSearchParams,
  services: AppServices,
  options: { pbkdf2Iterations: number }
): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';

  if (method === 'DELETE' && pathname === '/api/me') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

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

    if (typeof body.password !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    const validPassword = await verifyPassword(body.password, player.passwordHash ?? '');
    if (!validPassword) {
      sendError(res, 401, 'invalid_password', 'the password does not match');
      return true;
    }

    const deleted = await services.players.delete(player.id);
    if (!deleted) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }

    // Cascade dependent rows the player store does not own.
    await Promise.all([
      services.decks.deleteAllForPlayer(player.id),
      services.gacha.deletePlayer(player.id),
      services.results.deleteAllForPlayer(player.id),
    ]);

    sendNoContent(res);
    return true;
  }

  if (method === 'PUT' && pathname === '/api/me/profile') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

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

    let displayName: string;
    let avatarId: string;
    let email: string;
    let favoriteCivilization: string | null;
    let favoriteCard: string | null;
    let activeMode: import('../model/gachaTypes.ts').ActiveMode;
    try {
      const trimmedDisplay = typeof body.displayName === 'string' ? body.displayName.trim() : '';
      if (body.displayName !== undefined && body.displayName !== null && typeof body.displayName !== 'string') {
        throw new ValidationError('malformed request body');
      }
      displayName = !trimmedDisplay
        ? player.displayName
        : Validation.displayName(trimmedDisplay, player.displayName);

      const trimmedAvatar = typeof body.avatarId === 'string' ? body.avatarId.trim() : '';
      if (body.avatarId !== undefined && body.avatarId !== null && typeof body.avatarId !== 'string') {
        throw new ValidationError('malformed request body');
      }
      avatarId = !trimmedAvatar ? player.avatarId : Validation.avatarId(trimmedAvatar);

      email = Validation.email(body.email);
      favoriteCivilization = Validation.primaryCivilization(
        body.favoriteCivilization === undefined || body.favoriteCivilization === null || body.favoriteCivilization === ''
          ? null
          : body.favoriteCivilization
      );
      favoriteCard =
        body.favoriteCard === undefined || body.favoriteCard === null || body.favoriteCard === ''
          ? null
          : Validation.deckName(body.favoriteCard);

      activeMode =
        body.activeMode === undefined || body.activeMode === null
          ? player.activeMode
          : Validation.activeMode(body.activeMode);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const updated = await services.players.updateProfile(
      player.id,
      displayName,
      avatarId,
      favoriteCivilization,
      favoriteCard,
      email,
      activeMode
    );
    if (!updated) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }
    sendJson(res, 200, playerToDto(updated));
    return true;
  }

  if (method === 'POST' && pathname === '/api/me/password') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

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

    let passwordHash: string;
    if (body.currentPassword === undefined || body.currentPassword === null) {
      passwordHash = await hashPassword(newPassword, options.pbkdf2Iterations);
    } else {
      if (typeof body.currentPassword !== 'string') {
        sendError(res, 400, 'validation_error', 'malformed request body');
        return true;
      }
      const currentPasswordHash = player.passwordHash;
      const validCurrent =
        currentPasswordHash !== null && currentPasswordHash !== undefined && (await verifyPassword(body.currentPassword, currentPasswordHash));
      if (!validCurrent) {
        sendError(res, 401, 'invalid_current_password', 'the current password does not match');
        return true;
      }
      passwordHash = await hashPassword(newPassword, options.pbkdf2Iterations);
    }

    const updated = await services.players.updatePassword(player.id, passwordHash);
    if (!updated) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === 'GET' && pathname === '/api/me/decks') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;
    const mode = Validation.activeMode(searchParams.get('mode'));
    const decks = await services.decks.list(player.id, mode);
    sendJson(res, 200, { decks: decks.map((d) => ({ id: d.id, name: d.name, data: d.data, mode: d.mode, updatedAt: d.updatedAt.toISOString() })) });
    return true;
  }

  if (method === 'POST' && pathname === '/api/me/decks') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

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

    if (body.name === undefined || body.data === undefined) {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    let name: string;
    let data: unknown;
    let mode: import('../model/gachaTypes.ts').ActiveMode;
    try {
      name = Validation.deckName(body.name);
      data = Validation.deckData(body.data);
      mode = body.mode === undefined || body.mode === null
        ? player.activeMode
        : Validation.activeMode(body.mode);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const deck = await services.decks.save(player.id, name, data, mode);
    sendJson(res, 201, { id: deck.id, name: deck.name, data: deck.data, mode: deck.mode, updatedAt: deck.updatedAt.toISOString() });
    return true;
  }

  if (method === 'DELETE' && pathname.startsWith('/api/me/decks/')) {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

    const idSegment = pathname.slice('/api/me/decks/'.length);
    if (!idSegment || idSegment.includes('/')) {
      return false;
    }
    const id = decodeURIComponent(idSegment);
    const deleted = await services.decks.delete(player.id, id);
    if (!deleted) {
      sendError(res, 404, 'not_found', 'deck not found');
      return true;
    }
    sendNoContent(res);
    return true;
  }

  if (method === 'GET' && pathname === '/api/me/stats') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;
    const stats = StatsCalculator.compute(await services.results.allForPlayer(player.id));
    sendJson(res, 200, profileStatsToDto(stats));
    return true;
  }

  if (method === 'GET' && pathname === '/api/me/matches') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

    const limitParam = searchParams.get('limit');
    const offsetParam = searchParams.get('offset');
    const parsedLimit = limitParam !== null ? parseStrictInt(limitParam) : 20;
    const parsedOffset = offsetParam !== null ? parseStrictInt(offsetParam) : 0;

    if ((limitParam !== null && parsedLimit === null) || (offsetParam !== null && parsedOffset === null)) {
      sendError(res, 400, 'validation_error', 'limit and offset must be integers');
      return true;
    }

    const limit = clampInt(parsedLimit ?? 20, 1, 100);
    const offset = Math.max(0, parsedOffset ?? 0);
    const matches = await services.results.listForPlayer(player.id, limit, offset);
    const total = await services.results.countForPlayer(player.id);
    sendJson(res, 200, {
      matches: matches.map(duelResultToDto),
      total
    });
    return true;
  }

  if (method === 'POST' && pathname === '/api/me/matches') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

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

    if (typeof body.result !== 'string') {
      sendError(res, 400, 'validation_error', 'malformed request body');
      return true;
    }

    let result: 'win' | 'loss';
    let civilization: string | null;
    try {
      result = Validation.matchResult(body.result);
      civilization = Validation.primaryCivilization(body.primaryCivilization);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const playerDeckName = typeof body.playerDeckName === 'string' ? body.playerDeckName : '';
    const opponentDeckName = typeof body.opponentDeckName === 'string' ? body.opponentDeckName : '';
    const turns = typeof body.turns === 'number' && Number.isFinite(body.turns) ? Math.trunc(body.turns) : 0;
    const playerShieldsLeft =
      typeof body.playerShieldsLeft === 'number' && Number.isFinite(body.playerShieldsLeft)
        ? Math.trunc(body.playerShieldsLeft)
        : 0;
    const opponentShieldsLeft =
      typeof body.opponentShieldsLeft === 'number' && Number.isFinite(body.opponentShieldsLeft)
        ? Math.trunc(body.opponentShieldsLeft)
        : 0;

    const record: DuelResultRecord = {
      id: randomUUID(),
      playerId: player.id,
      result,
      playerDeckName,
      opponentDeckName,
      primaryCivilization: civilization,
      turns,
      playerShieldsLeft,
      opponentShieldsLeft,
      createdAt: new Date()
    };

    await services.results.add(record);
    sendJson(res, 201, duelResultToDto(record));
    return true;
  }

  if (method === 'DELETE' && pathname.startsWith('/api/me/matches/')) {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

    const idSegment = pathname.slice('/api/me/matches/'.length);
    if (!idSegment || idSegment.includes('/')) {
      return false;
    }
    const id = decodeURIComponent(idSegment);
    const deleted = await services.results.delete(id, player.id);
    if (!deleted) {
      sendError(res, 404, 'not_found', 'match not found');
      return true;
    }
    sendNoContent(res);
    return true;
  }

  return false;
}
