import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  MATCH_HISTORY_STORAGE_KEY,
  MAX_MATCH_RECORDS,
  loadMatches,
  saveMatches,
  addMatch,
  deleteMatch
} from './matchStorage.ts';

// Provide a temporary mock localStorage on globalThis (node has none by default).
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

describe('Match Storage', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

  it('exports the expected storage key and cap', () => {
    assert.equal(MATCH_HISTORY_STORAGE_KEY, 'dm_match_history_v1');
    assert.equal(MAX_MATCH_RECORDS, 200);
  });

  it('returns [] when storage is unavailable or empty', () => {
    assert.deepEqual(loadMatches(), []);
  });

  it('returns [] on corrupt JSON', () => {
    withMockStorage(() => {
      globalThis.localStorage.setItem(MATCH_HISTORY_STORAGE_KEY, '{bad');
      assert.deepEqual(loadMatches(), []);
    });
  });

  it('round-trips records through save and load', () => {
    withMockStorage(() => {
      const recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 12, playerShieldsLeft: 2, opponentShieldsLeft: 0 }, []);
      saveMatches(recs);
      assert.deepEqual(loadMatches(), recs);
    });
  });

  it('round-trips a record that carries a match log', () => {
    withMockStorage(() => {
      const recs = addMatch({
        result: 'win',
        playerDeckName: 'A',
        opponentDeckName: 'B',
        turns: 9,
        playerShieldsLeft: 1,
        opponentShieldsLeft: 0,
        log: ['charged mana', ' summoned Bramma']
      }, []);
      saveMatches(recs);
      const loaded = loadMatches();
      assert.deepEqual(loaded[0].log, ['charged mana', ' summoned Bramma']);
    });
  });

  it('assigns id and timestamp to a new record', () => {
    const recs = addMatch({ result: 'loss', playerDeckName: 'A', opponentDeckName: 'B', turns: 5, playerShieldsLeft: 1, opponentShieldsLeft: 3 }, []);
    assert.equal(typeof recs[0].id, 'string');
    assert.ok(recs[0].id.length > 0);
    assert.equal(typeof recs[0].timestamp, 'number');
  });

  it('caps the list at MAX_MATCH_RECORDS, dropping oldest', () => {
    let recs = [];
    for (let i = 0; i < MAX_MATCH_RECORDS + 10; i++) {
      recs = addMatch({ result: 'win', playerDeckName: `D${i}`, opponentDeckName: 'O', turns: 1, playerShieldsLeft: 0, opponentShieldsLeft: 0 }, recs);
    }
    assert.equal(recs.length, MAX_MATCH_RECORDS);
    // Oldest (D0) dropped, newest (D9) kept at the front.
    assert.equal(recs[0].playerDeckName, `D${MAX_MATCH_RECORDS + 9}`);
    assert.ok(!recs.some(r => r.playerDeckName === 'D0'));
  });

  it('removes a record by id', () => {
    let recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 1, playerShieldsLeft: 0, opponentShieldsLeft: 0 }, []);
    const id = recs[0].id;
    recs = deleteMatch(id, recs);
    assert.equal(recs.length, 0);
  });

  it('returns the same list when deleting a missing id', () => {
    const recs = addMatch({ result: 'win', playerDeckName: 'A', opponentDeckName: 'B', turns: 1, playerShieldsLeft: 0, opponentShieldsLeft: 0 }, []);
    assert.deepEqual(deleteMatch('nope', recs), recs);
  });
});
