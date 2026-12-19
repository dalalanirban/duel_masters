import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/app.ts';
import { JwtService } from '../src/security/jwt.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore, InMemoryDeckStore } from '../src/store/memoryStore.ts';
import { InMemoryGachaStore } from '../src/store/gachaStore.ts';
import { OtpStore } from '../src/security/otpStore.ts';
import { NoOpEmailSender } from '../src/mail/emailSender.ts';
import { PvpRoomManager } from '../src/pvp/pvpManager.ts';
import { MemoryPvpRoomStore } from '../src/pvp/roomStore.ts';

async function withTestApp(fn) {
  const results = new InMemoryDuelResultStore();
  const players = new InMemoryPlayerStore(results);
  const jwt = new JwtService('mode-toggle-secret');
  const otpStore = new OtpStore();
  const emailSender = new NoOpEmailSender();
  const decks = new InMemoryDeckStore();
  const pvpManager = new PvpRoomManager(new MemoryPvpRoomStore());
  const server = createAppServer({
    services: { players, results, decks, jwt, emailSender, otpStore, gacha: new InMemoryGachaStore() },
    pvpManager,
    corsAllowedOrigins: ['http://localhost:3000'],
    pbkdf2Iterations: 1000,
    inMemory: true
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function register(username = 'deb', password = 'password123', activeMode) {
    const body = { username, password };
    if (activeMode) body.activeMode = activeMode;
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.status !== 201) {
      console.log('REGISTER_FAIL_BODY', await res.text());
    }
    assert.equal(res.status, 201);
    return (await res.json()).token;
  }

  try {
    await fn({ baseUrl, register });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('Profile mode toggle & deck isolation (issue #87)', () => {
  it('defaults a newly registered player to GACHA mode', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const token = await register('gachadefault');
      const me = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(me.status, 200);
      const meJson = await me.json();
      assert.equal(meJson.player.activeMode, 'GACHA');
    });
  });

  it('persists activeMode toggles across sessions (round-trips through the store)', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const token = await register('toggleuser');

      const toggled = await fetch(`${baseUrl}/api/me/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ activeMode: 'STANDARD' })
      });
      assert.equal(toggled.status, 200);
      assert.equal((await toggled.json()).activeMode, 'STANDARD');

      // A subsequent request reading the persisted profile reflects the toggle.
      const me = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(me.status, 200);
      assert.equal((await me.json()).player.activeMode, 'STANDARD');

      // Toggle back to GACHA.
      const back = await fetch(`${baseUrl}/api/me/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ activeMode: 'GACHA' })
      });
      assert.equal(back.status, 200);
      assert.equal((await back.json()).activeMode, 'GACHA');
    });
  });

  it('rejects an invalid activeMode value with a 400', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const token = await register('badmode');
      const bad = await fetch(`${baseUrl}/api/me/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ activeMode: 'BOGUS' })
      });
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error.code, 'validation_error');
    });
  });

  it('keeps Gacha and Standard decks isolated by mode', async () => {
    await withTestApp(async ({ baseUrl, register }) => {
      const token = await register('isolateuser');

      // Save a deck named "Sword Dragon" in GACHA mode (default).
      const gachaDeck = await fetch(`${baseUrl}/api/me/decks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: 'Sword Dragon', data: { cards: [] } })
      });
      assert.equal(gachaDeck.status, 201);
      const gachaJson = await gachaDeck.json();
      assert.equal(gachaJson.mode, 'GACHA');
      const gachaId = gachaJson.id;

      // Save a deck with the SAME name in STANDARD mode — must not overwrite GACHA.
      const standardDeck = await fetch(`${baseUrl}/api/me/decks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: 'Sword Dragon', data: { cards: ['different'] }, mode: 'STANDARD' })
      });
      assert.equal(standardDeck.status, 201);
      const standardJson = await standardDeck.json();
      assert.equal(standardJson.mode, 'STANDARD');
      assert.notEqual(standardJson.id, gachaId);

      // GACHA listing returns only the GACHA deck.
      const gachaList = await fetch(`${baseUrl}/api/me/decks?mode=GACHA`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(gachaList.status, 200);
      const gachaListJson = await gachaList.json();
      assert.equal(gachaListJson.decks.length, 1);
      assert.equal(gachaListJson.decks[0].mode, 'GACHA');

      // STANDARD listing returns only the STANDARD deck.
      const standardList = await fetch(`${baseUrl}/api/me/decks?mode=STANDARD`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(standardList.status, 200);
      const standardListJson = await standardList.json();
      assert.equal(standardListJson.decks.length, 1);
      assert.equal(standardListJson.decks[0].mode, 'STANDARD');

      // A deck saved after toggling to STANDARD defaults its mode to STANDARD.
      const token2 = await register('defaultmodeuser');
      const defaulted = await fetch(`${baseUrl}/api/me/decks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token2}`
        },
        body: JSON.stringify({ name: 'Default Deck', data: { cards: [] } })
      });
      assert.equal(defaulted.status, 201);
      assert.equal((await defaulted.json()).mode, 'GACHA');
    });
  });
});
