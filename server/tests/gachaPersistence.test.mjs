import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/app.ts';
import { JwtService } from '../src/security/jwt.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore } from '../src/store/memoryStore.ts';
import { InMemoryDeckStore } from '../src/store/memoryStore.ts';
import { InMemoryGachaStore } from '../src/store/gachaStore.ts';
import { OtpStore } from '../src/security/otpStore.ts';
import { NoOpEmailSender } from '../src/mail/emailSender.ts';
import { PvpRoomManager } from '../src/pvp/pvpManager.ts';
import { MemoryPvpRoomStore } from '../src/pvp/roomStore.ts';

/**
 * Integration tests for issue #88: "Wire Starter Claim & Pack Opening
 * Persistence Flow". Exercises the real routes over the real pure model
 * functions through the in-memory gacha store, so a storage-backed
 * implementation can be dropped in later without touching these assertions.
 */

async function withTestApp(fn) {
  const results = new InMemoryDuelResultStore();
  const players = new InMemoryPlayerStore(results);
  const jwt = new JwtService('gacha-persistence-test-secret');
  const otpStore = new OtpStore();
  const emailSender = new NoOpEmailSender();
  const decks = new InMemoryDeckStore();
  const gacha = new InMemoryGachaStore();
  const pvpManager = new PvpRoomManager(new MemoryPvpRoomStore());
  const server = createAppServer({
    services: { players, results, decks, jwt, emailSender, otpStore, gacha },
    pvpManager,
    corsAllowedOrigins: ['http://localhost:3000'],
    pbkdf2Iterations: 1000,
    inMemory: true
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function register(username = 'deb') {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'password123' })
    });
    assert.equal(res.status, 201);
    return (await res.json()).token;
  }

  async function postGacha(token, path, body) {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(body)
    });
  }

  try {
    await fn({ baseUrl, register, postGacha });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('Gacha persistence — starter bonus (issue #88)', () => {
  it('PACKS choice persists claimed state + rewards without touching daily pack count', async () => {
    await withTestApp(async ({ register, postGacha }) => {
      const token = await register();

      const res = await postGacha(token, '/api/me/gacha/starter', { kind: 'PACKS', setId: 'DM-01' });
      assert.equal(res.status, 200);
      const body = await res.json();

      assert.equal(body.profile.starterBonusClaimed, true);
      // Starter claim must NOT consume the 2/day free-pack allowance.
      assert.equal(body.profile.dailyPacksUsed, 0);
      assert.equal(body.profile.lastPackDate, '');
      // Ten starter packs opened → 100 cards total across packResults.
      assert.equal(body.packResults.length, 10);
      const totalCards = body.packResults.reduce(
        (sum, p) => sum + p.totalCards,
        0
      );
      assert.equal(totalCards, 100);
      // Collection reflects the granted cards.
      const grantedTotal = Object.values(body.collection.ownedCards).reduce(
        (sum, n) => sum + n,
        0
      );
      assert.equal(grantedTotal, 100);

      // A second claim must be rejected (one-time flag persisted).
      const again = await postGacha(token, '/api/me/gacha/starter', {
        kind: 'PACKS',
        setId: 'DM-02'
      });
      assert.equal(again.status, 400);
      assert.equal((await again.json()).error.code, 'starter_error');
    });
  });

  it('DECK choice persists claimed state + granted deck cards', async () => {
    await withTestApp(async ({ register, postGacha }) => {
      const token = await register();

      const res = await postGacha(token, '/api/me/gacha/starter', { kind: 'DECK', deckId: 'preset-hakuoh-stall' });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.profile.starterBonusClaimed, true);
      assert.equal(body.profile.dailyPacksUsed, 0);
      assert.ok(body.deck, 'DECK choice returns a deck');
      assert.equal(body.deck.kind, 'GACHA');
    });
  });

  it('rejects unknown starter deck id', async () => {
    await withTestApp(async ({ register, postGacha }) => {
      const token = await register();
      const res = await postGacha(token, '/api/me/gacha/starter', { kind: 'DECK', deckId: 'nope' });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'starter_error');
    });
  });

  it('rejects malformed starter choice', async () => {
    await withTestApp(async ({ register, postGacha }) => {
      const token = await register();
      const res = await postGacha(token, '/api/me/gacha/starter', { kind: 'WAT', setId: 'DM-01' });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'validation_error');
    });
  });
});

describe('Gacha persistence — daily pack opening (issue #88)', () => {
  it('opening a valid pack persists updated daily count + added collection cards', async () => {
    await withTestApp(async ({ baseUrl, register, postGacha }) => {
      const token = await register();

      const res = await postGacha(token, '/api/me/gacha/packs', { setId: 'DM-01' });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.dailyPacksUsed, 1);
      assert.ok(body.packId);
      assert.equal(body.result.totalCards, 10);
      // Gained cards are reflected in the returned collection.
      const gainedTotal = Object.values(body.gained).reduce((s, n) => s + n, 0);
      assert.equal(gainedTotal, 10);
      const collTotal = Object.values(body.collection.ownedCards).reduce((s, n) => s + n, 0);
      assert.equal(collTotal, gainedTotal);

      // Second pack today → dailyPacksUsed becomes 2.
      const res2 = await postGacha(token, '/api/me/gacha/packs', { setId: 'DM-02' });
      assert.equal(res2.status, 200);
      const body2 = await res2.json();
      assert.equal(body2.dailyPacksUsed, 2);

      // Third pack today exceeds the 2/day cap → no collection/pack mutation.
      const res3 = await postGacha(token, '/api/me/gacha/packs', { setId: 'DM-03' });
      assert.equal(res3.status, 400);
      assert.equal((await res3.json()).error.code, 'pack_error');

      // A fresh pull is still rejected on the 3rd attempt (cap holds), and the
      // persisted state is unchanged: exactly 2 packs used, 20 cards owned.
      const stateRes = await fetch(`${baseUrl}/api/me/gacha/state`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(stateRes.status, 200);
      const state = await stateRes.json();
      assert.equal(state.profile.dailyPacksUsed, 2);
      const ownedTotal = Object.values(state.collection.ownedCards).reduce((s, n) => s + n, 0);
      assert.equal(ownedTotal, 20);
    });
  });

  it('rejects unknown setId', async () => {
    await withTestApp(async ({ register, postGacha }) => {
      const token = await register();
      const res = await postGacha(token, '/api/me/gacha/packs', { setId: 'DM-99' });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'validation_error');
    });
  });

  it('rejects missing setId', async () => {
    await withTestApp(async ({ register, postGacha }) => {
      const token = await register();
      const res = await postGacha(token, '/api/me/gacha/packs', {});
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'validation_error');
    });
  });

  it('rejects unauthenticated requests', async () => {
    await withTestApp(async ({ baseUrl }) => {
      const res = await fetch(`${baseUrl}/api/me/gacha/packs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setId: 'DM-01' })
      });
      assert.equal(res.status, 401);
    });
  });
});
