import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getStorageKind, createStorage } from './factory.ts';
import { LocalStorageDriver } from './localStorageDriver.ts';
import { ServerStorageDriver } from './ServerStorageDriver.ts';

describe('getStorageKind', () => {
  it('returns "server" when APP_ENV is production', () => {
    assert.equal(getStorageKind({ APP_ENV: 'production' }), 'server');
  });

  it('returns "server" when DATABASE_URL is set (offline DB configured)', () => {
    assert.equal(getStorageKind({ DATABASE_URL: 'postgres://x/y' }), 'server');
  });

  it('returns "local" for a plain local run without a DB', () => {
    assert.equal(getStorageKind({}), 'local');
    assert.equal(getStorageKind({ APP_ENV: 'development' }), 'local');
  });
});

describe('createStorage', () => {
  it('builds a ServerStorageDriver in server mode', () => {
    const storage = createStorage({ env: { APP_ENV: 'production' } });
    assert.ok(storage instanceof ServerStorageDriver);
  });

  it('builds a LocalStorageDriver in local mode', () => {
    const storage = createStorage({ env: {} });
    assert.ok(storage instanceof LocalStorageDriver);
  });

  it('exposes profiles, decks, and matches repositories on every driver', () => {
    for (const config of [{ env: {} }, { env: { APP_ENV: 'production' } }]) {
      const storage = createStorage(config);
      assert.ok(storage.profiles);
      assert.ok(storage.decks);
      assert.ok(storage.matches);
    }
  });
});
