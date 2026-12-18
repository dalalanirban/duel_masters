import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:4173'
] as const;

export interface ParsedDatabaseConfig {
  connectionString: string;
  user?: string;
  password?: string;
  ssl: false | { rejectUnauthorized: boolean };
}

export interface ServerConfig {
  host: string;
  port: number;
  inMemoryStore: boolean;
  database: ParsedDatabaseConfig | null;
  jwtSecret: string | null;
  pbkdf2Iterations: number;
  corsAllowedOrigins: string[];
}

/**
 * Parses `.env` file content: skips blank lines and whole-line `#` comments,
 * splits on first `=`, trims key and value, strips one layer of matching quotes,
 * and allows later duplicate keys to win (matching backend Env.kt behavior).
 */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (!key) continue;
    let value = line.slice(separator + 1).trim();
    const quoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")));
    if (quoted) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function loadFirstEnvFile(
  candidates: readonly string[] = [resolve('.env'), resolve('server/.env')]
): Record<string, string> {
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const content = readFileSync(candidate, 'utf8');
      return parseEnvContent(content);
    } catch {
      return {};
    }
  }
  return {};
}

export function parseAllowedOrigins(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) {
    return [...DEFAULT_ALLOWED_ORIGINS];
  }
  const parsed = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parsed.length > 0 ? parsed : [...DEFAULT_ALLOWED_ORIGINS];
}

/**
 * Normalizes either standard `postgresql://` / `postgres://` URIs or Kotlin-style
 * `jdbc:postgresql://...` + separate `DATABASE_USER` / `DATABASE_PASSWORD`.
 */
export function parseDatabaseConfig(
  rawUrl: string | undefined,
  envUser?: string,
  envPassword?: string,
  sslFlag?: string
): ParsedDatabaseConfig | null {
  const trimmedUrl = rawUrl?.trim();
  if (!trimmedUrl) return null;

  const normalized = trimmedUrl.startsWith('jdbc:postgresql://')
    ? trimmedUrl.slice('jdbc:'.length)
    : trimmedUrl;

  let ssl: false | { rejectUnauthorized: boolean } = false;
  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(normalized);
  } catch {
    parsedUrl = null;
  }

  const sslMode = parsedUrl?.searchParams.get('sslmode')?.toLowerCase();
  if (
    sslMode === 'require' ||
    sslMode === 'verify-ca' ||
    sslMode === 'verify-full' ||
    sslFlag?.trim().toLowerCase() === 'true'
  ) {
    ssl = { rejectUnauthorized: false };
  } else if (sslMode === 'disable') {
    ssl = false;
  }

  // Strip libpq-only sslmode params when handing to node-postgres if ssl is handled via object,
  // preserving standard host/port/pathname/credentials cleanly.
  if (parsedUrl && parsedUrl.searchParams.has('sslmode')) {
    parsedUrl.searchParams.delete('sslmode');
  }

  const finalUser = parsedUrl?.username ? undefined : envUser?.trim() || undefined;
  const finalPassword = parsedUrl?.password ? undefined : envPassword?.trim() || undefined;

  return {
    connectionString: parsedUrl ? parsedUrl.toString() : normalized,
    ...(finalUser ? { user: finalUser } : {}),
    ...(finalPassword ? { password: finalPassword } : {}),
    ssl
  };
}

export function resolveServerConfig(
  osEnv: Record<string, string | undefined> = process.env,
  fileEnv: Record<string, string> = loadFirstEnvFile()
): ServerConfig {
  const getEnv = (key: string): string | undefined => {
    const val = osEnv[key] ?? fileEnv[key];
    return val;
  };
  const getInt = (key: string, fallback: number): number => {
    const raw = getEnv(key)?.trim();
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  const port = getInt('PORT', getInt('SERVER_PORT', 8080));
  const host = getEnv('SERVER_HOST')?.trim() || '0.0.0.0';
  const inMemoryEnv = getEnv('IN_MEMORY_STORE')?.trim().toLowerCase() === 'true';

  const rawDbUrl = getEnv('DATABASE_URL');
  const database = inMemoryEnv
    ? null
    : parseDatabaseConfig(
        rawDbUrl || 'postgresql://postgres:postgres@localhost:5432/duel_masters',
        getEnv('DATABASE_USER') ?? 'postgres',
        getEnv('DATABASE_PASSWORD') ?? 'postgres',
        getEnv('DATABASE_SSL')
      );

  const jwtSecret = getEnv('JWT_SECRET')?.trim() || null;
  const pbkdf2Iterations = getInt('PBKDF2_ITERATIONS', 310_000);
  const corsAllowedOrigins = parseAllowedOrigins(getEnv('CORS_ALLOWED_ORIGINS'));

  return {
    host,
    port,
    inMemoryStore: inMemoryEnv,
    database,
    jwtSecret,
    pbkdf2Iterations,
    corsAllowedOrigins
  };
}
