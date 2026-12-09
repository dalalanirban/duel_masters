import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecordMatchPayload, syncMatchToServer } from './matchSync.ts';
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

describe('syncMatchToServer', () => {
  it('swallows network failures: returns undefined, never throws, warns once', async () => {
    const originalFetch = globalThis.fetch;
    const originalWarn = console.warn;
    const warnings = [];
    globalThis.fetch = async () => {
      throw new Error('offline');
    };
    console.warn = (...args) => warnings.push(args);
    try {
      const result = withMockStorage(() => {
        setAuthToken('tok-1');
        return syncMatchToServer(record, 'Fire');
      });
      assert.equal(result, undefined);
      await flush();
      assert.equal(warnings.length, 1);
      assert.match(String(warnings[0][0]), /\[profiles\] match sync failed/);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });

  it('POSTs the payload to /api/me/matches with the bearer token and does not throw on 201', async () => {
    const originalFetch = globalThis.fetch;
    const originalWarn = console.warn;
    const warnings = [];
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 201, json: async () => ({ id: 'm-1', result: 'win' }) };
    };
    console.warn = (...args) => warnings.push(args);
    try {
      const result = withMockStorage(() => {
        setAuthToken('tok-2');
        return syncMatchToServer(record, 'Nature');
      });
      assert.equal(result, undefined);
      await flush();
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/me/matches');
      assert.equal(captured[0].init.method, 'POST');
      assert.equal(captured[0].init.headers.Authorization, 'Bearer tok-2');
      assert.deepEqual(JSON.parse(captured[0].init.body), {
        result: 'win',
        playerDeckName: 'Fire Deck',
        opponentDeckName: 'Water Deck',
        turns: 7,
        playerShieldsLeft: 3,
        opponentShieldsLeft: 0,
        primaryCivilization: 'Nature'
      });
      assert.equal(warnings.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });
});