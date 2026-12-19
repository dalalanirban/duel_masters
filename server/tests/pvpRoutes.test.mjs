import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import allCardsData from '../../web/src/data/all_cards.json' with { type: 'json' };
import { buildCardCatalog } from '../../web/src/data/cardCatalogCore.ts';
import setsData from '../../web/src/data/sets.json' with { type: 'json' };
import { isNetworkMaskedCard } from '../../web/src/engine/networkMask.ts';
import { createAppServer } from '../src/app.ts';
import { JwtService } from '../src/security/jwt.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore, InMemoryDeckStore } from '../src/store/memoryStore.ts';
import { InMemoryGachaStore } from '../src/store/gachaStore.ts';
import { OtpStore } from '../src/security/otpStore.ts';
import { NoOpEmailSender } from '../src/mail/emailSender.ts';
import { PvpRoomManager } from '../src/pvp/pvpManager.ts';
import { MemoryPvpRoomStore } from '../src/pvp/roomStore.ts';

const CATALOG = buildCardCatalog(allCardsData, setsData);
const PRESET_A = CATALOG.presetDecks[0];
const PRESET_B = CATALOG.presetDecks[1];

function toCompactDeckPayload(deck) {
  return {
    deckName: deck.name,
    cards: deck.items.map((item) => ({
      cardId: item.card.id,
      count: item.count
    }))
  };
}

/** Reads an open SSE stream and collects parsed `room_state` frames incrementally. */
async function openSseReader(url, headers = {}) {
  const controller = new AbortController();
  const res = await fetch(url, { headers, signal: controller.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/event-stream/);
  assert.match(res.headers.get('cache-control') || '', /no-cache/);
  assert.equal(res.headers.get('x-accel-buffering'), 'no');

  const events = [];
  const waiters = [];
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const pump = (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sepIndex;
        while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, sepIndex);
          buffer = buffer.slice(sepIndex + 2);
          if (!frame || frame.startsWith(':')) continue;
          let eventName = 'message';
          let id = null;
          let dataStr = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('id:')) id = line.slice(3).trim();
            else if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (dataStr) {
            const evt = { id, eventName, data: JSON.parse(dataStr) };
            events.push(evt);
            while (waiters.length > 0) {
              waiters.shift()();
            }
          }
        }
      }
    } catch {
      // Closed intentionally on abort
    }
  })();

  return {
    events,
    async waitForCount(minCount, timeoutMs = 3000) {
      const deadline = Date.now() + timeoutMs;
      while (events.length < minCount) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(`Timed out waiting for ${minCount} SSE events (got ${events.length})`);
        }
        await Promise.race([
          new Promise((resolve) => waiters.push(resolve)),
          new Promise((resolve) => setTimeout(resolve, remaining))
        ]);
      }
      return events;
    },
    async close() {
      controller.abort();
      await reader.cancel().catch(() => undefined);
      await pump.catch(() => undefined);
    }
  };
}

async function withPvpServer(fn) {
  const results = new InMemoryDuelResultStore();
  const players = new InMemoryPlayerStore(results);
  const jwt = new JwtService('pvp-test-secret');
  const decks = new InMemoryDeckStore();
  const emailSender = new NoOpEmailSender();
  const otpStore = new OtpStore();
  const roomStore = new MemoryPvpRoomStore();
  const pvpManager = new PvpRoomManager(roomStore);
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
  try {
    await fn({ baseUrl, pvpManager, roomStore });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('PvP Room Protocol (HTTP POST + SSE)', () => {
  it('supports create, join, 409 room_full, and strict 40-card / 4-copy / tampered deck rejection', async () => {
    await withPvpServer(async ({ baseUrl }) => {
      const createRes = await fetch(`${baseUrl}/api/pvp/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Shobu' })
      });
      assert.equal(createRes.status, 201);
      const seatA = await createRes.json();
      assert.equal(seatA.roomCode.length, 6);
      assert.equal(seatA.seat, 'player');
      assert.ok(seatA.seatToken);

      const joinRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Kokujo' })
      });
      assert.equal(joinRes.status, 200);
      const seatB = await joinRes.json();
      assert.equal(seatB.seat, 'opponent');

      const thirdJoin = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/join`, {
        method: 'POST'
      });
      assert.equal(thirdJoin.status, 409);
      assert.equal((await thirdJoin.json()).error.code, 'room_full');

      // 39-card deck must fail with 400 validation_error
      const under40 = toCompactDeckPayload(PRESET_A);
      under40.cards[0].count -= 1;
      const underRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/ready`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${seatA.seatToken}`
        },
        body: JSON.stringify({ deck: under40 })
      });
      assert.equal(underRes.status, 400);
      assert.equal((await underRes.json()).error.code, 'validation_error');

      // Unknown card ID must fail
      const unknown = toCompactDeckPayload(PRESET_A);
      unknown.cards[0].cardId = 'FAKE-999';
      const unknownRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/ready`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${seatA.seatToken}`
        },
        body: JSON.stringify({ deck: unknown })
      });
      assert.equal(unknownRes.status, 400);
      assert.equal((await unknownRes.json()).error.code, 'validation_error');

      // 5 copies of "Dimension Gate" across DM-01 (2) + DM-06 (3) in an exact 40-card deck must fail 4-copy limit
      const overCopy40 = {
        deckName: 'Illegal 5x Dimension Gate',
        cards: [
          { cardId: 'DM01-074', count: 4 },
          { cardId: 'DM01-080', count: 4 },
          { cardId: 'DM01-091', count: 4 },
          { cardId: 'DM01-070', count: 3 },
          { cardId: 'DM01-090', count: 4 },
          { cardId: 'DM01-073', count: 4 },
          { cardId: 'DM01-093', count: 2 },
          { cardId: 'DM06-096', count: 3 },
          { cardId: 'DM01-099', count: 4 },
          { cardId: 'DM01-088', count: 4 },
          { cardId: 'DM01-069', count: 4 }
        ]
      };
      const overRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/ready`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${seatA.seatToken}`
        },
        body: JSON.stringify({ deck: overCopy40 })
      });
      assert.equal(overRes.status, 400);
      const overBody = await overRes.json();
      assert.equal(overBody.error.code, 'validation_error');
      assert.match(overBody.error.message, /4-copy limit/i);
    });
  });

  it('streams masked state over SSE with zero secret leaks, expectedSeq stale guard, concede, rematch & store rehydration', async () => {
    await withPvpServer(async ({ baseUrl, pvpManager, roomStore }) => {
      const seatA = await (
        await fetch(`${baseUrl}/api/pvp/rooms`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: 'Player One' })
        })
      ).json();

      // Open SSE stream for Seat A via ?token= query param
      const streamA = await openSseReader(
        `${baseUrl}/api/pvp/rooms/${seatA.roomCode}/stream?token=${encodeURIComponent(seatA.seatToken)}`
      );
      let streamB = null;
      try {
        await streamA.waitForCount(1);
        assert.equal(streamA.events[0].data.status, 'WAITING_FOR_PLAYER');

        const seatB = await (
          await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: 'Player Two' })
          })
        ).json();

        // Seat B opens SSE via Bearer header
        streamB = await openSseReader(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/stream`, {
          Authorization: `Bearer ${seatB.seatToken}`
        });
        await streamB.waitForCount(1);

        // Ready both decks
        await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/ready`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${seatA.seatToken}`
          },
          body: JSON.stringify({ deck: toCompactDeckPayload(PRESET_A) })
        });
        const readyBRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/ready`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${seatB.seatToken}`
          },
          body: JSON.stringify({ deck: toCompactDeckPayload(PRESET_B) })
        });
        assert.equal(readyBRes.status, 200);
        const started = await readyBRes.json();
        assert.equal(started.status, 'IN_PROGRESS');
        assert.ok(started.state);

        // Both SSE streams must receive IN_PROGRESS state updates
        await streamA.waitForCount(4); // initial + join + readyA + readyB
        await streamB.waitForCount(3); // initial + readyA + readyB
        const latestA = streamA.events[streamA.events.length - 1].data;
        const latestB = streamB.events[streamB.events.length - 1].data;
        assert.equal(latestA.seat, 'player');
        assert.equal(latestB.seat, 'opponent');

        // Zero-leak assertion against authoritative stored room state
        const rawRoom = await roomStore.get(seatA.roomCode);
        const authState = rawRoom.state;
        assert.ok(authState);

        const bSecrets = [
          ...authState.players.opponent.hand.map((c) => c.card.name),
          ...authState.players.opponent.shields.map((s) => s.card.name),
          ...authState.players.opponent.deck.map((c) => c.card.name)
        ].filter((name) => !PRESET_A.items.some((i) => i.card.name === name));

        const jsonA = JSON.stringify(latestA.state);
        for (const secretName of bSecrets) {
          assert.equal(jsonA.includes(secretName), false, `Seat A SSE leaked Seat B card "${secretName}"`);
        }
        assert.ok(latestA.state.players.opponent.hand.every((c) => isNetworkMaskedCard(c.card)));
        assert.ok(latestA.state.players.opponent.shields.every((s) => isNetworkMaskedCard(s.card)));
        assert.ok(latestA.state.players.player.deck.every((c) => isNetworkMaskedCard(c.card)));
        assert.ok(latestB.state.players.player.hand.every((c) => isNetworkMaskedCard(c.card)));

        // Unauthorized token -> 401
        const badTokenRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/state?token=wrong`);
        assert.equal(badTokenRes.status, 401);

        // Determine active turn holder vs inactive player
        const activeSeat = authState.activePlayer;
        const activeToken = activeSeat === 'player' ? seatA.seatToken : seatB.seatToken;
        const inactiveToken = activeSeat === 'player' ? seatB.seatToken : seatA.seatToken;
        const activeHandCard = authState.players[activeSeat].hand[0];

        // Out-of-turn action by inactive seat rejected 400
        const wrongTurnRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${inactiveToken}`
          },
          body: JSON.stringify({
            action: { type: 'PASS_PHASE' },
            expectedSeq: latestA.seq
          })
        });
        assert.equal(wrongTurnRes.status, 400);
        assert.equal((await wrongTurnRes.json()).error.code, 'action_rejected');

        // Stale expectedSeq guard -> 409 stale_state without mutating room state
        const staleRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`
          },
          body: JSON.stringify({
            action: { type: 'CHARGE_MANA', cardInstanceId: activeHandCard.instanceId },
            expectedSeq: latestA.seq - 1
          })
        });
        assert.equal(staleRes.status, 409);
        const staleJson = await staleRes.json();
        assert.equal(staleJson.error.code, 'stale_state');
        assert.equal(staleJson.seq, latestA.seq);

        // Valid active seat charges mana, then cache is cleared to verify store rehydration!
        const chargeRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`
          },
          body: JSON.stringify({
            action: { type: 'CHARGE_MANA', cardInstanceId: activeHandCard.instanceId },
            expectedSeq: latestA.seq
          })
        });
        assert.equal(chargeRes.status, 200);
        const afterCharge = await chargeRes.json();
        assert.equal(afterCharge.seq, latestA.seq + 1);
        assert.equal(afterCharge.state.players[activeSeat].manaZone.length, 1);

        // Clear manager cache to simulate server restart / cold instance & dispatch CONCEDE
        pvpManager.clearCacheForTest();
        const stateAfterClear = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/state`, {
          headers: { Authorization: `Bearer ${seatB.seatToken}` }
        });
        assert.equal(stateAfterClear.status, 200);
        assert.equal((await stateAfterClear.json()).seq, afterCharge.seq);

        const concedeRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${seatA.seatToken}`
          },
          body: JSON.stringify({
            action: { type: 'CONCEDE', player: 'player' },
            expectedSeq: afterCharge.seq
          })
        });
        assert.equal(concedeRes.status, 200);
        const afterConcede = await concedeRes.json();
        assert.equal(afterConcede.status, 'FINISHED');
        assert.equal(afterConcede.state.winner, 'opponent');

        // Rematch resets cleanly back to DECK_SELECT
        const rematchRes = await fetch(`${baseUrl}/api/pvp/rooms/${seatA.roomCode}/rematch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${seatA.seatToken}`
          }
        });
        assert.equal(rematchRes.status, 200);
        const rematchJson = await rematchRes.json();
        assert.equal(rematchJson.status, 'DECK_SELECT');
        assert.equal(rematchJson.state, null);
      } finally {
        await streamA.close();
        if (streamB) {
          await streamB.close();
        }
      }
    });
  });
});
