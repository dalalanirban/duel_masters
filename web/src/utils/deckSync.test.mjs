import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { persistDeckToServer, deleteDeckFromServer } from './deckSync.ts';
import { setAuthToken } from './apiClient.ts';

// Same mock pattern as matchSync.test.mjs: node has no localStorage by default.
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

const deck = {
  id: 'd-1',
  name: 'Aggro Deck',
  items: [{ card: { id: 'c-1', name: 'Test' }, count: 4 }],
  updatedAt: 1733731200000
};

describe('persistDeckToServer', () => {
  it('POSTs the deck payload to /api/me/decks with the bearer token and does not throw on 201', async () => {
    const originalFetch = globalThis.fetch;
    const originalWarn = console.warn;
    const warnings = [];
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 201, json: async () => ({ id: 'd-1', name: deck.name }) };
    };
    console.warn = (...args) => warnings.push(args);
    try {
      const result = withMockStorage(() => {
        setAuthToken('tok-9');
        return persistDeckToServer(deck);
      });
      assert.equal(result, undefined);
      await flush();
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/me/decks');
      assert.equal(captured[0].init.method, 'POST');
      assert.equal(captured[0].init.headers.Authorization, 'Bearer tok-9');
      assert.deepEqual(JSON.parse(captured[0].init.body), {
        name: deck.name,
        data: JSON.stringify(deck)
      });
      assert.equal(warnings.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });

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
        setAuthToken('tok-9');
        return persistDeckToServer(deck);
      });
      assert.equal(result, undefined);
      await flush();
      assert.equal(warnings.length, 1);
      assert.match(String(warnings[0][0]), /\[profiles\] deck sync failed/);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });
});

describe('deleteDeckFromServer', () => {
  it('DELETEs /api/me/decks/{id} with the bearer token and does not throw on 204', async () => {
    const originalFetch = globalThis.fetch;
    const originalWarn = console.warn;
    const warnings = [];
    const captured = [];
    globalThis.fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 204 };
    };
    console.warn = (...args) => warnings.push(args);
    try {
      const result = withMockStorage(() => {
        setAuthToken('tok-7');
        return deleteDeckFromServer('d-42');
      });
      assert.equal(result, undefined);
      await flush();
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, '/api/me/decks/d-42');
      assert.equal(captured[0].init.method, 'DELETE');
      assert.equal(captured[0].init.headers.Authorization, 'Bearer tok-7');
      assert.equal(warnings.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });
});
