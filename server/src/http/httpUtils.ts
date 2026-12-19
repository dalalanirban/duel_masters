import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Player } from '../model/types.ts';
import type { JwtService } from '../security/jwt.ts';
import type { EmailSender } from '../mail/emailSender.ts';
import type { OtpStore } from '../security/otpStore.ts';
import type { DuelResultStore, PlayerStore } from '../store/types.ts';
import type { DeckStore } from '../store/deckStore.ts';
import type { GachaStore } from '../store/gachaStore.ts';

export class BadJsonError extends Error {
  constructor(message: string = 'malformed request body') {
    super(message);
    this.name = 'BadJsonError';
  }
}

export interface AppServices {
  players: PlayerStore;
  results: DuelResultStore;
  decks: DeckStore;
  jwt: JwtService;
  emailSender: EmailSender;
  otpStore: OtpStore;
  gacha: GachaStore;
}

export function applyCorsHeaders(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigins: ReadonlySet<string>
): void {
  const rawOrigin = req.headers.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'OPTIONS, GET, POST, PUT, DELETE');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, Last-Event-ID'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(body);
}

export function sendText(res: ServerResponse, status: number, text: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(text);
}

export function sendNoContent(res: ServerResponse): void {
  res.statusCode = 204;
  res.end();
}

export function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>
): void {
  sendJson(res, status, {
    error: { code, message },
    ...(extra ?? {})
  });
}

export function extractBearerToken(
  req: IncomingMessage,
  queryParams?: URLSearchParams,
  allowQueryToken: boolean = false
): string | null {
  const headerRaw = req.headers.authorization;
  const header = Array.isArray(headerRaw) ? headerRaw[0] : headerRaw;
  if (header) {
    const spaceIdx = header.indexOf(' ');
    if (spaceIdx > 0) {
      const scheme = header.slice(0, spaceIdx);
      const token = header.slice(spaceIdx + 1).trim();
      if (scheme.toLowerCase() === 'bearer' && token.length > 0) {
        return token;
      }
    }
  }
  if (allowQueryToken && queryParams) {
    const queryToken = queryParams.get('token')?.trim();
    if (queryToken && queryToken.length > 0) {
      return queryToken;
    }
  }
  return null;
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: IncomingMessage,
  options: { allowEmpty?: boolean; maxBytes?: number } = {}
): Promise<T> {
  const maxBytes = options.maxBytes ?? 512 * 1024;
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
    total += buf.length;
    if (total > maxBytes) {
      throw new BadJsonError('request body too large');
    }
    chunks.push(buf);
  }

  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    if (options.allowEmpty) {
      return {} as T;
    }
    throw new BadJsonError('malformed request body');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BadJsonError('malformed request body');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BadJsonError('malformed request body');
  }
  return parsed as T;
}

export async function requireAuthenticatedPlayer(
  req: IncomingMessage,
  res: ServerResponse,
  services: AppServices
): Promise<Player | null> {
  const token = extractBearerToken(req);
  const principal = token ? services.jwt.verify(token) : null;
  const player = principal ? await services.players.findById(principal.playerId) : null;
  if (!player) {
    sendError(res, 401, 'unauthorized', 'a valid bearer token is required');
    return null;
  }
  return player;
}

export function parseStrictInt(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(num) ? num : null;
}
