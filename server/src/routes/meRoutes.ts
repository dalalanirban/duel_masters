import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  duelResultToDto,
  playerToDto,
  profileStatsToDto,
  type DuelResultRecord
} from '../model/types.ts';
import { Validation, ValidationError } from '../security/validation.ts';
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
  services: AppServices
): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';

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
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const updated = await services.players.updateProfile(player.id, displayName, avatarId);
    if (!updated) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }
    sendJson(res, 200, playerToDto(updated));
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
