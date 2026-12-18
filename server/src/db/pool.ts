import { Pool } from 'pg';
import type { ParsedDatabaseConfig } from '../config/env.ts';

export function createPgPool(config: ParsedDatabaseConfig): Pool {
  return new Pool({
    connectionString: config.connectionString,
    ...(config.user ? { user: config.user } : {}),
    ...(config.password ? { password: config.password } : {}),
    ...(config.ssl ? { ssl: config.ssl } : {}),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000
  });
}

export async function pingDatabase(pool: Pool): Promise<{ ok: boolean; latencyMs: number }> {
  const start = performance.now();
  try {
    await pool.query('SELECT 1');
    return {
      ok: true,
      latencyMs: Math.round((performance.now() - start) * 100) / 100
    };
  } catch {
    return {
      ok: false,
      latencyMs: Math.round((performance.now() - start) * 100) / 100
    };
  }
}
