import type { ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { pingDatabase } from '../db/pool.ts';
import { sendJson, sendText } from '../http/httpUtils.ts';

export interface HealthContext {
  pool: Pool | null;
  inMemory: boolean;
}

export async function handleHealthText(res: ServerResponse): Promise<void> {
  sendText(res, 200, 'ok');
}

export async function handleHealthJson(
  res: ServerResponse,
  ctx: HealthContext
): Promise<void> {
  const memoryRssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 100) / 100;
  const uptimeSeconds = Math.round(process.uptime() * 100) / 100;
  const db = ctx.pool
    ? await pingDatabase(ctx.pool)
    : { ok: true, latencyMs: 0, mode: ctx.inMemory ? 'in_memory' : 'none' };

  sendJson(res, 200, {
    status: db.ok ? 'ok' : 'degraded',
    runtime: 'node',
    nodeVersion: process.version,
    uptimeSeconds,
    memoryRssMb,
    db
  });
}
