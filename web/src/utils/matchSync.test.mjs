import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecordMatchPayload, mapServerMatchToCache, fetchServerMatches, recordMatchToServer, deleteMatchFromServer } from './matchSync.ts';
import { setAuthToken } from './apiClient.ts';

// Same mock pattern as apiClient.test.mjs: node has no localStorage by default.
function withMockStorage(fn) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
  try {
    return fn();
  } finally {
    delete globalThis.localStorage;
  }
}

// Two macrotask ticks guarantee every pending microtask of a fire-and-forget
// promise chain has settled before we assert.
const flush = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

const record = {
  id: 'm-1',
  timestamp: 1733731200000,
  result: 'win',
  playerDeckName: 'Fire Deck',
  opponentDeckName: 'Water Deck',
  turns: 7,
  playerShieldsLeft: 3,
  opponentShieldsLeft: 0
};

describe('buildRecordMatchPayload', () => {
  it('maps every MatchRecord field to the server payload and passes the civilization through', () => {
    const payload = buildRecordMatchPayload(record, 'Fire');
    assert.deepEqual(payload, {
      result: 'win',
      playerDeckName: 'Fire Deck',
      opponentDeckName: 'Water Deck',
      turns: 7,
      playerShieldsLeft: 3,
      opponentShieldsLeft: 0,
      primaryCivilization: 'Fire'
    });
  });

  it('does not leak the local id or timestamp into the payload', () => {
    const payload = buildRecordMatchPayload(record, null);
    assert.equal('id' in payload, false);
    assert.equal('timestamp' in payload, false);
  });

  it('passes a null civilization through', () => {
    assert.equal(buildRecordMatchPayload(record, null).primaryCivilization, null);
  });
});

describe('mapServerMatchToCache', () => {
  it('maps a server DTO to a cache record, converting createdAt to an epoch-ms timestamp', () => {
    const match = {
      id: 'srv-1',
      result: 'win',
      playerDeckName: 'Fire Deck',
      opponentDeckName: 'Water Deck',
      turns: 7,
      playerShieldsLeft: 3,
      opponentShieldsLeft: 0,
      primaryCivilization: 'Fire',
      createdAt: '2024-12-08T16:00:00.000Z'
    };
    const cached = mapServerMatchToCache(match);
    assert.deepEqual(cached, {
      id: 'srv-1',
      timestamp: 1733673600000,
      result: 'win',
      playerDeckName: 'Fire Deck',
      opponentDeckName: 'Water Deck',
      turns: 7,
      playerShieldsLeft: 3,
      opponentShieldsLeft: 0
    });
  });

  it('defaults the timestamp to now when createdAt is missing', () => {
    const before = Date.now();
    const cached = mapServerMatchToCache({
      id: 'srv-2',
      result: 'loss',
      playerDeckName: 'A',
      opponentDeckName: 'B',
      turns: 1,
      playerShieldsLeft: 0,
      opponentShieldsLeft: 0
    });
    assert.ok(cached.timestamp >= before);
  });
});

describe('fetchServerMatches', () => {
  it('maps the server match list to cache records', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, '/api/me/matches?limit=100');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          matches: [
            {
              id: 'srv-1',
              result: 'win',
              playerDeckName: 'Fire Deck',
              opponentDeckName: 'Water Deck',
              turns: 7,
              playerShieldsLeft: 3,
              opponentShieldsLeft: 0,
              primaryCivilization: 'Fire',
              createdAt: '2024-12-08T16:00:00.000Z'
            }
          ],
          total: 1
        })
      };
    };
    try {
      const matches = await fetchServerMatches(100);
      assert.equal(matches.length, 1);
      assert.equal(matches[0].id, 'srv-1');
      assert.equal(matches[0].timestamp, 1733673600000);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('recordMatchToServer', () => {
  it('POSTs the payload and resolves with the server-assigned cache record', async () => {
    const originalFetch = globalThis.fetch;
    const originalWarn = console.warn;
    const warnings = [];
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 201, json: async () => ({
        id: 'srv-9',
        result: 'win',
        playerDeckName: 'Fire Deck',
        opponentDeckName: 'Water Deck',
        turns: 7,
        playerShieldsLeft: 3,
        opponentShieldsLeft: 0,
        primaryCivilization: 'Fire',
        createdAt: '2024-12-08T16:00:00.000Z'
      }) };
    };
    console.warn = (...args) => warnings.push(args);
    try {
      const result = await withMockStorage(() => {
        setAuthToken('tok-9');
        return recordMatchToServer(record, 'Fire');
      });
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/me/matches');
      assert.equal(captured[0].init.method, 'POST');
      assert.equal(captured[0].init.headers.Authorization, 'Bearer tok-9');
      assert.deepEqual(JSON.parse(captured[0].init.body), {
        result: 'win',
        playerDeckName: 'Fire Deck',
        opponentDeckName: 'Water Deck',
        turns: 7,
        playerShieldsLeft: 3,
        opponentShieldsLeft: 0,
        primaryCivilization: 'Fire'
      });
      assert.deepEqual(result, {
        id: 'srv-9',
        timestamp: 1733673600000,
        result: 'win',
        playerDeckName: 'Fire Deck',
        opponentDeckName: 'Water Deck',
        turns: 7,
        playerShieldsLeft: 3,
        opponentShieldsLeft: 0
      });
      assert.equal(warnings.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });

  it('rejects on network failure', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('offline'); };
    try {
      await assert.rejects(() => recordMatchToServer(record, 'Fire'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('deleteMatchFromServer', () => {
  it('DELETEs the server-assigned id', async () => {
    const originalFetch = globalThis.fetch;
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 204 };
    };
    try {
      await deleteMatchFromServer('srv-1');
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/me/matches/srv-1');
      assert.equal(captured[0].init.method, 'DELETE');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
