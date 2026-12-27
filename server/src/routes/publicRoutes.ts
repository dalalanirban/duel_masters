import type { IncomingMessage, ServerResponse } from 'node:http';
import { playerToDto, profileStatsToDto, type RankingEntryDto } from '../model/types.ts';
import { StatsCalculator } from '../stats/statsCalculator.ts';
import { parseStrictInt, sendError, sendJson, type AppServices } from '../http/httpUtils.ts';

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

  return false;
}
