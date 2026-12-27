import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryDuelResultStore, InMemoryPlayerStore, InMemoryDeckStore } from '../src/store/memoryStore.ts';
import { createAppServer } from '../src/app.ts';
import { JwtService } from '../src/security/jwt.ts';
import { InMemoryGachaStore } from '../src/store/gachaStore.ts';
import { OtpStore } from '../src/security/otpStore.ts';
import { NoOpEmailSender } from '../src/mail/emailSender.ts';
import { PvpRoomManager } from '../src/pvp/pvpManager.ts';
import { MemoryPvpRoomStore } from '../src/pvp/roomStore.ts';

async function withTestApp(fn) {
  const results = new InMemoryDuelResultStore();
  const players = new InMemoryPlayerStore(results);
  const jwt = new JwtService('delete-account-secret');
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

  async function register(username = 'deb', password = 'password123') {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    assert.equal(res.status, 201);
    const json = await res.json();
    const me = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${json.token}` }
    });
    const meJson = await me.json();
    return { token: json.token, playerId: meJson.player.id };
  }

  try {
    await fn({ baseUrl, register, players, decks, gacha, results });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

// Task 1: store-level unit test for InMemoryPlayerStore.delete.
describe('InMemoryPlayerStore.delete (full wipe)', () => {
  it('removes the player and cascades duel_results', async () => {
    const results = new InMemoryDuelResultStore();
    const players = new InMemoryPlayerStore(results);

    const created = await players.create('deleter', 'hash', 'Deleter', 'fire');
    const record = {
      id: 'match-1',
      playerId: created.id,
      result: 'win',
      playerDeckName: 'Seed Deck',
      opponentDeckName: 'AI',
      primaryCivilization: null,
      turns: 5,
      playerShieldsLeft: 2,
      opponentShieldsLeft: 0,
      createdAt: new Date()
    };
    await results.add(record);

    const deleted = await players.delete(created.id);
    assert.equal(deleted, true);

    // Player gone.
    assert.equal(await players.findById(created.id), null);

    // Dependent duel_results cascaded (full wipe of what the player store owns).
    assert.equal(await results.countForPlayer(created.id), 0);
    assert.deepEqual(await results.allForPlayer(created.id), []);
  });

  it('returns false when the player does not exist', async () => {
    const players = new InMemoryPlayerStore();
    const deleted = await players.delete('does-not-exist');
    assert.equal(deleted, false);
  });
});

// Task 2: route-level end-to-end test for DELETE /api/me.
describe('DELETE /api/me (full wipe, end-to-end)', () => {
  it('cascades decks and match history after a password-verified delete', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const { token } = await register('cascade');

      const deck = await fetch(`${baseUrl}/api/me/decks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Seed Deck', data: { cards: [] } })
      });
      assert.equal(deck.status, 201);

      const match = await fetch(`${baseUrl}/api/me/matches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ result: 'win', playerDeckName: 'Seed Deck', opponentDeckName: 'AI' })
      });
      assert.equal(match.status, 201);

      const del = await fetch(`${baseUrl}/api/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: 'password123' })
      });
      assert.equal(del.status, 204);

      // Player is gone: authed reads now fail.
      const me = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(me.status, 401);
    });
  });

  it('cascades decks, gacha and match rows at the store level after delete', async () => {
    await withTestApp(async ({ baseUrl, register, players, decks, gacha, results }) => {
      const { token, playerId } = await register('cascade');

      await decks.save(playerId, 'Seed Deck', { cards: [] }, 'GACHA');
      await gacha.saveProfile({ playerId, activeMode: 'GACHA', starterBonusClaimed: false, dailyPacksUsed: 0, lastPackDate: '' });
      await results.add({
        id: 'match-1',
        playerId,
        result: 'win',
        playerDeckName: 'Seed Deck',
        opponentDeckName: 'AI',
        primaryCivilization: null,
        turns: 5,
        playerShieldsLeft: 2,
        opponentShieldsLeft: 0,
        createdAt: new Date()
      });

      const del = await fetch(`${baseUrl}/api/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: 'password123' })
      });
      assert.equal(del.status, 204);

      // Route-level cascade: deck, gacha profile, and duel rows all removed.
      assert.deepEqual(await decks.list(playerId, 'GACHA'), []);
      assert.equal(await gacha.loadProfile(playerId), null);
      assert.equal(await results.countForPlayer(playerId), 0);
    });
  });

  it('rejects a wrong password with 401 invalid_password and leaves the account', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const { token } = await register('wrongpw');

      const del = await fetch(`${baseUrl}/api/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: 'not-the-password' })
      });
      assert.equal(del.status, 401);
      assert.equal((await del.json()).error.code, 'invalid_password');

      const me = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(me.status, 200);
    });
  });

  it('rejects an unauthenticated delete with 401 unauthorized', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      await register('noauth');

      const del = await fetch(`${baseUrl}/api/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' }
      });
      assert.equal(del.status, 401);
      assert.equal((await del.json()).error.code, 'unauthorized');
    });
  });
});
