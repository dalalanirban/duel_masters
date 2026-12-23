import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { GameAction } from '../../../web/src/engine/types.ts';
import {
  BadJsonError,
  extractBearerToken,
  readJsonBody,
  sendError,
  sendJson
} from '../http/httpUtils.ts';
import { ValidationError } from '../security/validation.ts';
import { PvpHttpError, type PvpRoomManager } from '../pvp/pvpManager.ts';

function formatSseEvent(eventName: string, seq: number, payload: unknown): string {
  return `id: ${seq}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function handlePvpError(res: ServerResponse, err: unknown): void {
  if (err instanceof PvpHttpError) {
    sendError(res, err.status, err.code, err.message, err.extraPayload);
    return;
  }
  if (err instanceof ValidationError) {
    sendError(res, 400, 'validation_error', err.message);
    return;
  }
  if (err instanceof BadJsonError) {
    sendError(res, 400, 'validation_error', err.message);
    return;
  }
  throw err;
}

export async function handlePvpRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  searchParams: URLSearchParams,
  manager: PvpRoomManager
): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';

  if (method === 'POST' && pathname === '/api/pvp/rooms') {
    try {
      const body = await readJsonBody<{ displayName?: unknown; lobbyConfig?: unknown }>(req, {
        allowEmpty: true
      });
      const created = await manager.createRoom(body.displayName, body.lobbyConfig);
      sendJson(res, 201, created);
    } catch (err) {
      handlePvpError(res, err);
    }
    return true;
  }

  const roomMatch = /^\/api\/pvp\/rooms\/([^/]+)(?:\/(join|ready|state|stream|action|rematch))?$/.exec(
    pathname
  );
  if (!roomMatch) {
    return false;
  }

  const roomCode = decodeURIComponent(roomMatch[1]);
  const subRoute = roomMatch[2] ?? '';

  try {
    if (method === 'POST' && subRoute === 'join') {
      const body = await readJsonBody<{ displayName?: unknown }>(req, { allowEmpty: true });
      const joined = await manager.joinRoom(roomCode, body.displayName);
      sendJson(res, 200, joined);
      return true;
    }

    const token = extractBearerToken(req, searchParams, true);

    if (method === 'POST' && subRoute === 'ready') {
      const body = await readJsonBody<{ deck?: unknown; ready?: unknown }>(req);
      const updated = await manager.setReady(roomCode, token, body);
      sendJson(res, 200, updated);
      return true;
    }

    if (method === 'GET' && subRoute === 'state') {
      const statePayload = await manager.getState(roomCode, token);
      sendJson(res, 200, statePayload);
      return true;
    }

    if (method === 'GET' && subRoute === 'stream') {
      const subscriberId = randomUUID();
      let closed = false;

      const { initialPayload, unsubscribe } = await manager.subscribeStream(roomCode, token, {
        id: subscriberId,
        push: (eventName, seq, payload) => {
          if (closed || res.writableEnded) return;
          res.write(formatSseEvent(eventName, seq, payload));
        }
      });

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      // Emit current masked room snapshot immediately on connect
      res.write(formatSseEvent('room_state', initialPayload.seq, initialPayload));

      const keepaliveTimer = setInterval(() => {
        if (closed || res.writableEnded) return;
        res.write(': keepalive\n\n');
      }, 20_000);
      keepaliveTimer.unref();

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepaliveTimer);
        unsubscribe();
      };

      req.on('close', cleanup);
      res.on('close', cleanup);
      return true;
    }

    if (method === 'POST' && subRoute === 'action') {
      const body = await readJsonBody<{ action?: GameAction; expectedSeq?: unknown }>(req);
      if (
        body.expectedSeq !== undefined &&
        (typeof body.expectedSeq !== 'number' || !Number.isInteger(body.expectedSeq))
      ) {
        throw new ValidationError('expectedSeq must be an integer.');
      }
      const nextPayload = await manager.dispatchAction(
        roomCode,
        token,
        body.action,
        body.expectedSeq as number | undefined
      );
      sendJson(res, 200, nextPayload);
      return true;
    }

    if (method === 'POST' && subRoute === 'rematch') {
      await readJsonBody(req, { allowEmpty: true });
      const rematchPayload = await manager.requestRematch(roomCode, token);
      sendJson(res, 200, rematchPayload);
      return true;
    }
  } catch (err) {
    handlePvpError(res, err);
    return true;
  }

  return false;
}
