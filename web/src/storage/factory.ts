import type { Storage } from './interfaces';
import { LocalStorageDriver } from './localStorageDriver.ts';
import { ServerStorageDriver } from './ServerStorageDriver.ts';
import { api } from '../utils/apiClient.ts';

export type StorageKind = 'local' | 'server';

export interface StorageConfig {
  /**
   * Runtime environment variables. Defaults to `import.meta.env` in the browser
   * build; injectable for deterministic tests.
   */
  env?: Record<string, string | undefined>;
}

/**
 * A store is "server-backed" (PostgreSQL via the API) when `APP_ENV=production`
 * or a `DATABASE_URL` is configured; otherwise it falls back to local storage.
 */
export function getStorageKind(env: Record<string, string | undefined> = {}): StorageKind {
  if (env.APP_ENV === 'production' || !!env.DATABASE_URL) return 'server';
  return 'local';
}

/**
 * Builds the active `Storage` implementation for the current environment.
 * Both drivers expose identical `profiles`/`decks`/`matches` repositories.
 */
export function createStorage(config: StorageConfig = {}): Storage {
  const env = config.env ?? (import.meta.env as unknown as Record<string, string | undefined>);
  const kind = getStorageKind(env);
  if (kind === 'server') return new ServerStorageDriver(api, api);
  return new LocalStorageDriver();
}
