import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  getActiveDeckStorageKey,
  getSavedDecksStorageKey,
  normalizeMode
} from './deckStorage.ts';

// Same mock pattern as deckSync.test.mjs: node has no localStorage by default.
function withMockStorage(fn) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
  try {
    return fn(store);
  } finally {
    delete globalThis.localStorage;
  }
}

describe('mode-scoped storage keys', () => {
  it('GACHA reuses the legacy active-deck key', () => {
    assert.equal(getActiveDeckStorageKey('GACHA'), 'dm_active_deck_v1');
  });

  it('STANDARD uses a distinct active-deck key', () => {
    assert.equal(getActiveDeckStorageKey('STANDARD'), 'dm_active_deck_standard_v1');
  });

  it('GACHA reuses the legacy saved-decks key', () => {
    assert.equal(getSavedDecksStorageKey('GACHA'), 'dm_saved_decks_v1');
  });

  it('STANDARD uses a distinct saved-decks key', () => {
    assert.equal(getSavedDecksStorageKey('STANDARD'), 'dm_saved_decks_standard_v1');
  });

  it('keeps GACHA and STANDARD storage keys fully disjoint', () => {
    assert.notEqual(getActiveDeckStorageKey('GACHA'), getActiveDeckStorageKey('STANDARD'));
    assert.notEqual(getSavedDecksStorageKey('GACHA'), getSavedDecksStorageKey('STANDARD'));
  });

  it('mode-scoped keys isolate persisted data across modes', () => {
    withMockStorage((store) => {
      const gachaKey = getActiveDeckStorageKey('GACHA');
      const standardKey = getActiveDeckStorageKey('STANDARD');

      // Persist a GACHA deck under the GACHA key.
      store.set(gachaKey, JSON.stringify({ id: 'g1', name: 'Gacha Deck', mode: 'GACHA' }));
      // Persist a Standard deck under the Standard key.
      store.set(standardKey, JSON.stringify({ id: 's1', name: 'Standard Deck', mode: 'STANDARD' }));

      // Reading each mode's key returns only that mode's deck.
      assert.deepEqual(JSON.parse(store.get(gachaKey)), { id: 'g1', name: 'Gacha Deck', mode: 'GACHA' });
      assert.deepEqual(JSON.parse(store.get(standardKey)), { id: 's1', name: 'Standard Deck', mode: 'STANDARD' });

      // The keys never collide.
      assert.notEqual(store.get(gachaKey), store.get(standardKey));
    });
  });
});

describe('normalizeMode', () => {
  it('accepts the two valid modes', () => {
    assert.equal(normalizeMode('GACHA'), 'GACHA');
    assert.equal(normalizeMode('STANDARD'), 'STANDARD');
  });

  it('falls back to GACHA for anything unexpected (null, undefined, unknown)', () => {
    assert.equal(normalizeMode(null), 'GACHA');
    assert.equal(normalizeMode(undefined), 'GACHA');
    assert.equal(normalizeMode('BOGUS'), 'GACHA');
    assert.equal(normalizeMode('gacha'), 'GACHA');
  });
});
