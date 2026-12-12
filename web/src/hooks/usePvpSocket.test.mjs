import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPvpActionMessage,
  handlePvpMessage,
  buildPvpSocketUrl,
} from './usePvpSocket.ts';
import { api, setAuthToken } from '../utils/apiClient.ts';

// Same mock pattern as apiClient.test.mjs: node has no localStorage by default.
function withMockStorage(fn) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
  try { return fn(); } finally { delete globalThis.localStorage; }
}

// Two macrotask ticks guarantee every pending microtask has settled.
const flush = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

describe('buildPvpSocketUrl', () => {
  it('builds a bearer-authenticated WebSocket URL for the room', () => {
    const url = buildPvpSocketUrl('ABC');
    assert.equal(url, '/pvp/rooms/ABC/ws?code=ABC');
  });
});

describe('buildPvpActionMessage', () => {
  it('wraps a game action in a correctly-shaped ACTION message', () => {
    const action = { type: 'CHARGE_MANA', player: 'p1', cardInstanceId: 'c9' };
    assert.deepEqual(buildPvpActionMessage(action), { type: 'ACTION', action });
  });
});

describe('handlePvpMessage dispatch contract', () => {
  it('routes ACTION to onAction with the action', () => {
    let received;
    handlePvpMessage(
      { type: 'ACTION', action: { type: 'PASS_PHASE', player: 'p2' } },
      { onAction: (a) => { received = a; } }
    );
    assert.equal(received.type, 'PASS_PHASE');
  });

  it('routes INIT to onInit with the state', () => {
    let state;
    handlePvpMessage(
      { type: 'INIT', state: { players: 2 } },
      { onInit: (s) => { state = s; } }
    );
    assert.equal(state.players, 2);
  });

  it('routes FORFEIT to onForfeit with the reason', () => {
    let reason;
    handlePvpMessage(
      { type: 'FORFEIT', reason: 'opponent_disconnected' },
      { onForfeit: (r) => { reason = r; } }
    );
    assert.equal(reason, 'opponent_disconnected');
  });

  it('routes ROOM_CLOSED to onRoomClosed', () => {
    let closed = false;
    handlePvpMessage({ type: 'ROOM_CLOSED' }, { onRoomClosed: () => { closed = true; } });
    assert.equal(closed, true);
  });

  it('ignores unknown message types without throwing', () => {
    let threw = false;
    try {
      handlePvpMessage({ type: 'PING' }, {});
    } catch { threw = true; }
    assert.equal(threw, false);
  });
});

describe('usePvpSocket api wrappers', () => {
  it('createRoom POSTs the deck to /pvp/rooms', async () => {
    const originalFetch = globalThis.fetch;
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ code: 'ABC' }) };
    };
    try {
      withMockStorage(() => {
        setAuthToken('test-token');
        api.createRoom({ deck: { name: 'Fire', items: [] }, deckSizeRule: 'RANGE_40_60', allowRainbow: false });
      });
      await flush();
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/pvp/rooms');
      assert.equal(captured[0].init.method, 'POST');
      assert.match(captured[0].init.headers.Authorization, /^Bearer /);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('finishRoom POSTs the record to /pvp/rooms/{code}/finish', async () => {
    const originalFetch = globalThis.fetch;
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 200, json: async () => ({}) };
    };
    try {
      withMockStorage(() => {
        api.finishRoom('ABC', {
          playerId: 'p1', result: 'win', playerDeckName: 'Fire',
          opponentDeckName: 'Water', turns: 7, playerShieldsLeft: 2,
          opponentShieldsLeft: 5, primaryCivilization: 'Fire',
        });
      });
      await flush();
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/pvp/rooms/ABC/finish');
      assert.equal(captured[0].init.method, 'POST');
      assert.deepEqual(JSON.parse(captured[0].init.body), {
          playerId: 'p1', result: 'win', playerDeckName: 'Fire',
          opponentDeckName: 'Water', turns: 7, playerShieldsLeft: 2,
          opponentShieldsLeft: 5, primaryCivilization: 'Fire',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
