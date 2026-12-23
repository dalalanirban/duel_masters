import type { Pool } from 'pg';
import { createAppServer } from './app.ts';
import { resolveServerConfig } from './config/env.ts';
import { ensureSchema } from './db/migrations.ts';
import { createPgPool } from './db/pool.ts';
import { PvpRoomManager } from './pvp/pvpManager.ts';
import { MemoryPvpRoomStore, PgPvpRoomStore, type PvpRoomStore } from './pvp/roomStore.ts';
import { JwtService } from './security/jwt.ts';
import { OtpStore } from './security/otpStore.ts';
import { NoOpEmailSender, SmtpEmailSender, type EmailSender } from './mail/emailSender.ts';
import {
  InMemoryDuelResultStore,
  InMemoryDeckStore,
  InMemoryPlayerStore
} from './store/memoryStore.ts';
import {
  PgDuelResultStore,
  PgDeckStore,
  PgPlayerStore
} from './store/pgStore.ts';
import {
  InMemoryGachaStore,
  PgGachaStore,
  type GachaStore
} from './store/gachaStore.ts';
import type { DuelResultStore, PlayerStore } from './store/types.ts';
import type { DeckStore } from './store/deckStore.ts';

async function main(): Promise<void> {
  const config = resolveServerConfig();

  let pool: Pool | null = null;
  let players: PlayerStore;
  let results: DuelResultStore;
  let decks: DeckStore;
  let gachaStore: GachaStore;
  let emailSender: EmailSender;
  let roomStore: PvpRoomStore;

  if (config.inMemoryStore || !config.database) {
    console.info('[server] Running with IN_MEMORY_STORE enabled (no PostgreSQL required).');
    const memResults = new InMemoryDuelResultStore();
    players = new InMemoryPlayerStore(memResults);
    decks = new InMemoryDeckStore();
    results = memResults;
    emailSender = new NoOpEmailSender();
    roomStore = new MemoryPvpRoomStore();
    gachaStore = new InMemoryGachaStore();
  } else {
    pool = createPgPool(config.database);
    await ensureSchema(pool);
    players = new PgPlayerStore(pool);
    decks = new PgDeckStore(pool);
    results = new PgDuelResultStore(pool);
    emailSender = new SmtpEmailSender();
    roomStore = new PgPvpRoomStore(pool);
    gachaStore = new PgGachaStore(pool);
  }

  const jwt = JwtService.fromEnv(config.jwtSecret);
  const otpStore = new OtpStore();
  const pvpManager = new PvpRoomManager(roomStore);

  const server = createAppServer({
    services: { players, results, decks, jwt, emailSender, otpStore, gacha: gachaStore },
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
