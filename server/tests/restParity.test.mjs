import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/app.ts';
import { JwtService } from '../src/security/jwt.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore } from '../src/store/memoryStore.ts';
import { InMemoryDeckStore, InMemoryPresetDeckStore } from '../src/store/memoryStore.ts';
import { OtpStore } from '../src/security/otpStore.ts';
import { NoOpEmailSender } from '../src/mail/emailSender.ts';
import { PvpRoomManager } from '../src/pvp/pvpManager.ts';
import { MemoryPvpRoomStore } from '../src/pvp/roomStore.ts';

async function withTestApp(fn) {
  const results = new InMemoryDuelResultStore();
  const players = new InMemoryPlayerStore(results);
  const jwt = new JwtService('routes-test-secret');
  const otpStore = new OtpStore();
  const emailSender = new NoOpEmailSender();
  const decks = new InMemoryDeckStore();
  const presets = new InMemoryPresetDeckStore();
  const pvpManager = new PvpRoomManager(new MemoryPvpRoomStore());
  const server = createAppServer({
    services: { players, results, decks, presets, jwt, emailSender, otpStore },
    pvpManager,
    corsAllowedOrigins: ['http://localhost:3000'],
    pbkdf2Iterations: 1000,
    inMemory: true
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function register(username = 'deb', password = 'password123') {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    return data.token;
  }

  async function recordMatch(token, result, civ = 'Fire') {
    const res = await fetch(`${baseUrl}/api/me/matches`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        result,
        playerDeckName: 'My Deck',
        opponentDeckName: 'Foe Deck',
        turns: 4,
        playerShieldsLeft: 2,
        opponentShieldsLeft: 1,
        primaryCivilization: civ
      })
    });
    assert.equal(res.status, 201);
    return res.json();
  }

  try {
    await fn({ baseUrl, register, recordMatch });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('REST endpoint parity with Kotlin backend (RoutesTest.kt)', () => {
  it('registerReturnsTokenAndPlayer & duplicateUsernameConflicts & invalidInputIsBadRequest', async () => {
    await withTestApp(async ({ baseUrl }) => {
      const reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Deb', password: 'password123' })
      });
      assert.equal(reg.status, 201);
      const regJson = await reg.json();
      assert.equal(regJson.token.split('.').length, 3);
      assert.equal(regJson.player.username, 'deb');
      assert.equal(regJson.player.displayName, 'deb');
      assert.equal(regJson.player.avatarId, 'duelist');
      assert.ok(regJson.player.id);
      assert.ok(regJson.player.createdAt);

      const dup = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'DEB', password: 'anotherpass1' })
      });
      assert.equal(dup.status, 409);
      assert.equal((await dup.json()).error.code, 'username_taken');

      const shortUser = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'ab', password: 'password123' })
      });
      assert.equal(shortUser.status, 400);
      assert.equal((await shortUser.json()).error.code, 'validation_error');

      const badAvatar = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'valid', password: 'password123', avatarId: 'space-ghost' })
      });
      assert.equal(badAvatar.status, 400);
      assert.equal((await badAvatar.json()).error.code, 'validation_error');
    });
  });

  it('loginIsCaseInsensitiveAndRejectsWrongPassword & meRequiresValidToken', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      await register('Deb');

      const ok = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'DEB', password: 'password123' })
      });
      assert.equal(ok.status, 200);
      assert.ok((await ok.json()).token);

      const wrong = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'deb', password: 'wrongpass1' })
      });
      assert.equal(wrong.status, 401);
      const wrongBody = await wrong.json();
      assert.equal(wrongBody.error.code, 'invalid_credentials');

      const ghost = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'ghost', password: 'password123' })
      });
      assert.equal(ghost.status, 401);
      const ghostBody = await ghost.json();
      assert.equal(ghostBody.error.code, 'invalid_credentials');
      assert.equal(wrongBody.error.message, ghostBody.error.message);

      const noAuth = await fetch(`${baseUrl}/api/auth/me`);
      assert.equal(noAuth.status, 401);

      const token = await register('deb2');
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(meRes.status, 200);
      const meJson = await meRes.json();
      assert.equal(meJson.player.username, 'deb2');
      assert.equal(meJson.stats.games, 0);
    });
  });

  it('profileUpdateRoundTrips, recordMatchUpdatesStats, matchListPagingAndDeleteOwnership, rankings', async () => {
    await withTestApp(async ({ baseUrl, register, recordMatch }) => {
      const aliceToken = await register('alice');
      const bobToken = await register('bob');
      await register('carol');

      const upd = await fetch(`${baseUrl}/api/me/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`
        },
        body: JSON.stringify({ displayName: 'Royal Flush', avatarId: 'fire' })
      });
      assert.equal(upd.status, 200);
      const updJson = await upd.json();
      assert.equal(updJson.displayName, 'Royal Flush');
      assert.equal(updJson.avatarId, 'fire');

      await recordMatch(aliceToken, 'win', 'Fire');
      await recordMatch(aliceToken, 'win', 'Fire');
      await recordMatch(bobToken, 'win', 'Water');
      await recordMatch(bobToken, 'loss', 'Water');

      const stats = await fetch(`${baseUrl}/api/me/stats`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.equal(stats.status, 200);
      const statsJson = await stats.json();
      assert.equal(statsJson.games, 2);
      assert.equal(statsJson.wins, 2);
      assert.equal(statsJson.winRate, 1);
      assert.equal(statsJson.favoriteCivilization, 'Fire');
      assert.equal(statsJson.currentStreak, 2);

      const page = await fetch(`${baseUrl}/api/me/matches?limit=1`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.equal(page.status, 200);
      const pageJson = await page.json();
      assert.equal(pageJson.matches.length, 1);
      assert.equal(pageJson.total, 2);

      const matchId = pageJson.matches[0].id;
      const foreignDel = await fetch(`${baseUrl}/api/me/matches/${matchId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      assert.equal(foreignDel.status, 404);

      const ownDel = await fetch(`${baseUrl}/api/me/matches/${matchId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.equal(ownDel.status, 204);

      const badLimit = await fetch(`${baseUrl}/api/me/matches?limit=abc`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.equal(badLimit.status, 400);

      const pub = await fetch(`${baseUrl}/api/players/alice`);
      assert.equal(pub.status, 200);
      assert.equal((await pub.json()).player.displayName, 'Royal Flush');

      const ghostPub = await fetch(`${baseUrl}/api/players/ghost`);
      assert.equal(ghostPub.status, 404);

      const rankings = await fetch(`${baseUrl}/api/rankings`);
      assert.equal(rankings.status, 200);
      const rJson = await rankings.json();
      assert.equal(rJson.rankings.length, 2);
      assert.equal(rJson.rankings[0].username, 'alice');
      assert.equal(rJson.rankings[1].username, 'bob');
    });
  });

  it('shared decks are global while custom decks stay profile-scoped', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const aliceToken = await register('alice');
      const bobToken = await register('bob');

      // Alice saves a custom deck (profile-scoped).
      await fetch(`${baseUrl}/api/me/decks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ name: 'Alice Custom', data: JSON.stringify({ cards: ['a'] }) })
      });

      // Bob saves a different custom deck (profile-scoped).
      await fetch(`${baseUrl}/api/me/decks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
        body: JSON.stringify({ name: 'Bob Custom', data: JSON.stringify({ cards: ['b'] }) })
      });

      // A shared deck is written via the shared catalog endpoint (no auth).
      await fetch(`${baseUrl}/api/decks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Global Preset', data: JSON.stringify({ cards: ['shared'] }) })
      });

      // GET /api/decks returns shared decks to everyone.
      const aliceShared = await fetch(`${baseUrl}/api/decks`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      const aliceSharedJson = await aliceShared.json();
      assert.equal(aliceSharedJson.decks.length, 1);
      assert.equal(aliceSharedJson.decks[0].name, 'Global Preset');

      // Alice's list() only sees her own custom deck, not Bob's.
      const aliceList = await fetch(`${baseUrl}/api/me/decks`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      const aliceListJson = await aliceList.json();
      assert.equal(aliceListJson.decks.length, 1);
      assert.equal(aliceListJson.decks[0].name, 'Alice Custom');

      // Bob's list() only sees his own custom deck.
      const bobList = await fetch(`${baseUrl}/api/me/decks`, {
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      const bobListJson = await bobList.json();
      assert.equal(bobListJson.decks.length, 1);
      assert.equal(bobListJson.decks[0].name, 'Bob Custom');

      // Deleting Bob's custom deck by Alice returns 404 (not her deck).
      const bobId = bobListJson.decks[0].id;
      const aliceDelete = await fetch(`${baseUrl}/api/me/decks/${bobId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.equal(aliceDelete.status, 404);
    });
  });

  it('supports both GET /health ("ok") and GET /api/health benchmark telemetry', async () => {
    await withTestApp(async ({ baseUrl }) => {
      const healthText = await fetch(`${baseUrl}/health`);
      assert.equal(healthText.status, 200);
      assert.equal(await healthText.text(), 'ok');

      const healthJson = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthJson.status, 200);
      const body = await healthJson.json();
      assert.equal(body.status, 'ok');
      assert.equal(body.runtime, 'node');
      assert.ok(typeof body.nodeVersion === 'string');
      assert.ok(typeof body.uptimeSeconds === 'number');
      assert.ok(typeof body.memoryRssMb === 'number');
      assert.equal(body.db.ok, true);
    });
  });
});
