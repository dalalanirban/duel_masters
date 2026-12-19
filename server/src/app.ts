import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import {
  applyCorsHeaders,
  sendError,
  sendNoContent,
  type AppServices
} from './http/httpUtils.ts';
import type { PvpRoomManager } from './pvp/pvpManager.ts';
import { handleAuthRoutes } from './routes/authRoutes.ts';
import { handleHealthJson, handleHealthText } from './routes/healthRoutes.ts';
import { handleMeRoutes } from './routes/meRoutes.ts';
import { handlePublicRoutes } from './routes/publicRoutes.ts';
import { handlePvpRoutes } from './routes/pvpRoutes.ts';
import { handleGachaRoutes } from './routes/gachaRoutes.ts';

export interface CreateAppOptions {
  services: AppServices;
  pvpManager: PvpRoomManager;
  corsAllowedOrigins: readonly string[];
  pbkdf2Iterations?: number;
  pool?: Pool | null;
  inMemory?: boolean;
}

export function createAppHandler(options: CreateAppOptions) {
  const allowedOrigins = new Set(options.corsAllowedOrigins);
  const pbkdf2Iterations = options.pbkdf2Iterations ?? 310_000;

  return async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    applyCorsHeaders(req, res, allowedOrigins);

    const method = req.method?.toUpperCase() ?? 'GET';
    if (method === 'OPTIONS') {
      sendNoContent(res);
      return;
    }

    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;
    const searchParams = url.searchParams;

    try {
      if (method === 'GET' && pathname === '/health') {
        await handleHealthText(res);
        return;
      }

      if (method === 'GET' && pathname === '/api/health') {
        await handleHealthJson(res, {
          pool: options.pool ?? null,
          inMemory: Boolean(options.inMemory)
        });
        return;
      }

      if (
        await handleAuthRoutes(req, res, pathname, options.services, {
          pbkdf2Iterations
        })
      ) {
        return;
      }

      if (await handleMeRoutes(req, res, pathname, searchParams, options.services, {
        pbkdf2Iterations
      })) {
        return;
      }

      if (await handleGachaRoutes(req, res, pathname, searchParams, options.services)) {
        return;
      }

      if (await handlePublicRoutes(req, res, pathname, searchParams, options.services)) {
        return;
      }

      if (await handlePvpRoutes(req, res, pathname, searchParams, options.pvpManager)) {
        return;
      }

      sendError(res, 404, 'not_found', 'route not found');
    } catch (err) {
      console.error('[server] unhandled request error:', err);
      if (!res.headersSent) {
        sendError(res, 500, 'internal_error', 'internal server error');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };
}

export function createAppServer(options: CreateAppOptions): Server {
  return createServer((req, res) => {
    void createAppHandler(options)(req, res);
  });
}
