import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { addMatch, saveMatches, MATCH_HISTORY_STORAGE_KEY } from '../utils/matchStorage.ts';

// Hook logic is tiny; test the pure behavior it wraps.
describe('Match History hook behavior', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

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

  it('recordMatch appends and persists', () => {
    withMockStorage(() => {
      const recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 10, playerShieldsLeft: 2, opponentShieldsLeft: 0 }, []);
      saveMatches(recs);
      const loaded = JSON.parse(globalThis.localStorage.getItem(MATCH_HISTORY_STORAGE_KEY));
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0].result, 'win');
    });
  });
});
