import type { Pool } from 'pg';
import { createAppServer } from './app.ts';
import { resolveServerConfig } from './config/env.ts';
import { ensureSchema } from './db/migrations.ts';
import { createPgPool } from './db/pool.ts';
import { PvpRoomManager } from './pvp/pvpManager.ts';
import { MemoryPvpRoomStore, PgPvpRoomStore, type PvpRoomStore } from './pvp/roomStore.ts';
import { JwtService } from './security/jwt.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore } from './store/memoryStore.ts';
import { PgDuelResultStore, PgPlayerStore } from './store/pgStore.ts';
import type { DuelResultStore, PlayerStore } from './store/types.ts';

async function main(): Promise<void> {
  const config = resolveServerConfig();

  let pool: Pool | null = null;
  let players: PlayerStore;
  let results: DuelResultStore;
  let roomStore: PvpRoomStore;

  if (config.inMemoryStore || !config.database) {
    console.info('[server] Running with IN_MEMORY_STORE enabled (no PostgreSQL required).');
    const memResults = new InMemoryDuelResultStore();
    players = new InMemoryPlayerStore(memResults);
    results = memResults;
    roomStore = new MemoryPvpRoomStore();
  } else {
    pool = createPgPool(config.database);
    await ensureSchema(pool);
    players = new PgPlayerStore(pool);
    results = new PgDuelResultStore(pool);
    roomStore = new PgPvpRoomStore(pool);
  }

  const jwt = JwtService.fromEnv(config.jwtSecret);
  const pvpManager = new PvpRoomManager(roomStore);

  const server = createAppServer({
    services: { players, results, jwt },
    pvpManager,
    corsAllowedOrigins: config.corsAllowedOrigins,
    pbkdf2Iterations: config.pbkdf2Iterations,
    pool,
    inMemory: config.inMemoryStore
  });

  // Disable Node's default 5m requestTimeout for long-lived SSE streams
  server.requestTimeout = 0;

  await new Promise<void>((resolve) => {
    server.listen(config.port, config.host, () => {
      console.info(
        `[server] Duel Masters Node.js backend listening on http://${config.host}:${config.port}`
      );
      resolve();
    });
  });

  const shutdown = async (signal: string) => {
    console.info(`[server] Received ${signal}, shutting down cleanly...`);
    server.close();
    if (pool) {
      await pool.end().catch(() => undefined);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
