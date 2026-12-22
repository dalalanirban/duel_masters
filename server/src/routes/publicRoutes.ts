import type { IncomingMessage, ServerResponse } from 'node:http';
import { playerToDto, profileStatsToDto, type RankingEntryDto } from '../model/types.ts';
import { StatsCalculator } from '../stats/statsCalculator.ts';
import { Validation, ValidationError } from '../security/validation.ts';
import {
  BadJsonError,
  parseStrictInt,
  readJsonBody,
  sendError,
  sendJson,
  type AppServices
} from '../http/httpUtils.ts';
import { serializeDeckData } from '../store/deckStore.ts';

export async function handlePublicRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  searchParams: URLSearchParams,
  services: AppServices
): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';

  if (method === 'GET' && pathname.startsWith('/api/players/')) {
    const usernameSegment = pathname.slice('/api/players/'.length);
    if (!usernameSegment || usernameSegment.includes('/')) {
      return false;
    }
    const username = decodeURIComponent(usernameSegment);
    const player = await services.players.findByUsername(username);
    if (!player) {
      sendError(res, 404, 'not_found', 'player not found');
      return true;
    }
    const stats = StatsCalculator.compute(await services.results.allForPlayer(player.id));
    sendJson(res, 200, {
      player: playerToDto(player),
      stats: profileStatsToDto(stats)
    });
    return true;
  }

  if (method === 'GET' && pathname === '/api/rankings') {
    const limitParam = searchParams.get('limit');
    const parsedLimit = limitParam !== null ? parseStrictInt(limitParam) : 50;
    if (limitParam !== null && parsedLimit === null) {
      sendError(res, 400, 'validation_error', 'limit must be an integer');
      return true;
    }
    const limit = Math.min(100, Math.max(1, parsedLimit ?? 50));
    const candidates = await services.players.rankingCandidates(limit);
    const rankings: RankingEntryDto[] = candidates.map((candidate, index) => ({
      rank: index + 1,
      username: candidate.username,
      displayName: candidate.displayName,
      avatarId: candidate.avatarId,
      games: candidate.games,
      wins: candidate.wins,
      losses: candidate.losses,
      winRate: StatsCalculator.roundRate(candidate.wins, candidate.games)
    }));
    sendJson(res, 200, { rankings });
    return true;
  }

  if (method === 'GET' && pathname === '/api/decks') {
    const shared = await services.presets.list();
    sendJson(res, 200, {
      decks: shared.map((d) => ({
        id: d.id,
        name: d.name,
        data: serializeDeckData(d.data),
        updatedAt: d.updatedAt.toISOString()
      }))
    });
    return true;
  }

  if (method === 'POST' && pathname === '/api/decks') {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req, { allowEmpty: true });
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
    try {
      name = Validation.deckName(body.name);
      data = Validation.deckData(body.data);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const deck = await services.presets.save(name, data);
    sendJson(res, 201, {
      id: deck.id,
      name: deck.name,
      data: serializeDeckData(deck.data),
      updatedAt: deck.updatedAt.toISOString()
    });
    return true;
  }

  return false;
}
