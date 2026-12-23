import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  DEFAULT_ALLOWED_ORIGINS,
  parseAllowedOrigins,
  parseDatabaseConfig,
  parseEnvContent,
  resolveServerConfig
} from '../src/config/env.ts';
import { createAppServer } from '../src/app.ts';
import { JwtService } from '../src/security/jwt.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore, InMemoryDeckStore } from '../src/store/memoryStore.ts';
import { InMemoryGachaStore } from '../src/store/gachaStore.ts';
import { OtpStore } from '../src/security/otpStore.ts';
import { NoOpEmailSender } from '../src/mail/emailSender.ts';
import { PvpRoomManager } from '../src/pvp/pvpManager.ts';
import { MemoryPvpRoomStore } from '../src/pvp/roomStore.ts';

async function withServer(corsAllowedOrigins, fn) {
  const results = new InMemoryDuelResultStore();
  const players = new InMemoryPlayerStore(results);
  const jwt = new JwtService('cors-test-secret');
  const decks = new InMemoryDeckStore();
  const emailSender = new NoOpEmailSender();
  const otpStore = new OtpStore();
  const pvpManager = new PvpRoomManager(new MemoryPvpRoomStore());
  const server = createAppServer({
    services: { players, results, decks, jwt, emailSender, otpStore, gacha: new InMemoryGachaStore() },
    pvpManager,
    corsAllowedOrigins,
    pbkdf2Iterations: 1000,
    inMemory: true
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('Env parsing parity', () => {
  it('parses simple key=value pairs', () => {
    assert.deepEqual(parseEnvContent('DATABASE_USER=duelist'), { DATABASE_USER: 'duelist' });
  });

  it('skips comments and blank lines', () => {
    const parsed = parseEnvContent('# comment\n\nKEY=value\n   # indented\nOTHER=two\n');
    assert.deepEqual(parsed, { KEY: 'value', OTHER: 'two' });
  });

  it('strips one layer of matching quotes only', () => {
    const parsed = parseEnvContent('DOUBLE="quoted value"\nSINGLE=\'other value\'\nMIXED="mismatch\'\n');
    assert.equal(parsed.DOUBLE, 'quoted value');
    assert.equal(parsed.SINGLE, 'other value');
    assert.equal(parsed.MIXED, '"mismatch\'');
  });

  it('splits on first = and keeps empty values & inline #', () => {
    const url = 'postgresql://localhost:5432/dm?sslmode=require&x=1';
    const parsed = parseEnvContent(`DATABASE_URL=${url}\nJWT_SECRET=\nNOTE=val # inline`);
    assert.equal(parsed.DATABASE_URL, url);
    assert.equal(parsed.JWT_SECRET, '');
    assert.equal(parsed.NOTE, 'val # inline');
  });

  it('normalizes both jdbc:postgresql:// and postgresql:// URIs', () => {
    const jdbc = parseDatabaseConfig(
      'jdbc:postgresql://db.example.com:5432/duel_masters?sslmode=require',
      'alice',
      'secret'
    );
    assert.ok(jdbc);
    assert.equal(jdbc.connectionString, 'postgresql://db.example.com:5432/duel_masters');
    assert.equal(jdbc.user, 'alice');
    assert.equal(jdbc.password, 'secret');
    assert.deepEqual(jdbc.ssl, { rejectUnauthorized: false });

    const pg = parseDatabaseConfig('postgres://bob:pw@db.example.com:5432/dm?sslmode=require');
    assert.ok(pg);
    assert.equal(pg.connectionString, 'postgres://bob:pw@db.example.com:5432/dm');
    assert.equal(pg.user, undefined);
    assert.equal(pg.password, undefined);
    assert.deepEqual(pg.ssl, { rejectUnauthorized: false });
  });

  it('prefers PORT over SERVER_PORT cleanly', () => {
    const cfg = resolveServerConfig({ PORT: '10000', SERVER_PORT: '8080', IN_MEMORY_STORE: 'true' }, {});
    assert.equal(cfg.port, 10000);
    assert.equal(cfg.inMemoryStore, true);
  });
});

describe('CORS config & integration parity', () => {
  it('defaults blank or null CORS_ALLOWED_ORIGINS', () => {
    assert.deepEqual(parseAllowedOrigins(null), [...DEFAULT_ALLOWED_ORIGINS]);
    assert.deepEqual(parseAllowedOrigins('   '), [...DEFAULT_ALLOWED_ORIGINS]);
    assert.deepEqual(parseAllowedOrigins('http://a.com,, '), ['http://a.com']);
    assert.deepEqual(parseAllowedOrigins(' , '), [...DEFAULT_ALLOWED_ORIGINS]);
  });

  it('sets CORS headers on allowed origin preflight (incl. Last-Event-ID) and blocks disallowed origin', async () => {
    await withServer(['http://localhost:3000'], async (baseUrl) => {
      const okPre = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:3000',
          'Access-Control-Request-Method': 'POST'
        }
      });
      assert.equal(okPre.status, 204);
      assert.equal(okPre.headers.get('access-control-allow-origin'), 'http://localhost:3000');
      assert.match(okPre.headers.get('access-control-allow-headers') || '', /Last-Event-ID/);

      const evilPre = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://evil.com',
          'Access-Control-Request-Method': 'POST'
        }
      });
      assert.equal(evilPre.headers.get('access-control-allow-origin'), null);

      const getHealth = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'http://localhost:3000' }
      });
      assert.equal(getHealth.status, 200);
      assert.equal(getHealth.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    });
  });
});
