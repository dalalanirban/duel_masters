import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { LocalStorageDriver } from './localStorageDriver.ts';

// Installs a synchronous mock on globalThis.localStorage and returns a
// cleanup fn. Tests manage their own async body + try/finally so the mock is
// deleted only after every storage write has settled.
function installMockStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
  return () => { delete globalThis.localStorage; };
}

function fresh() {
  return new LocalStorageDriver();
}

describe('LocalStorageDriver — profiles', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

  it('create initializes a profile with generated id, default bio, and createdAt', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p = await driver.profiles.create({ username: 'alice', displayName: 'Ace', avatarId: 'fire', bio: 'Hi' });
      assert.equal(p.username, 'alice');
      assert.equal(p.displayName, 'Ace');
      assert.equal(p.avatarId, 'fire');
      assert.equal(p.bio, 'Hi');
      assert.ok(typeof p.id === 'string' && p.id.length > 0);
      assert.ok(typeof p.createdAt === 'string' && p.createdAt.length > 0);
    } finally { restore(); }
  });

  it('create defaults bio to empty string when omitted', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p = await driver.profiles.create({ username: 'bob' });
      assert.equal(p.bio, '');
    } finally { restore(); }
  });

  it('update mutates only the provided metadata fields', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const created = await driver.profiles.create({ username: 'carol', bio: 'old' });
      const updated = await driver.profiles.update(created.id, { displayName: 'C', bio: 'new' });
      assert.equal(updated.displayName, 'C');
      assert.equal(updated.bio, 'new');
      assert.equal(updated.avatarId, 'duelist');
      assert.equal(updated.username, 'carol');
    } finally { restore(); }
  });

  it('get resolves null for an unknown id', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      assert.equal(await driver.profiles.get('nope'), null);
    } finally { restore(); }
  });

  it('list returns every created profile', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const a = await driver.profiles.create({ username: 'a' });
      const b = await driver.profiles.create({ username: 'b' });
      const list = await driver.profiles.list();
      assert.equal(list.length, 2);
      assert.deepEqual(list.map((p) => p.id).sort(), [a.id, b.id].sort());
    } finally { restore(); }
  });
});

describe('LocalStorageDriver — decks (profile isolation)', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

  it('creates decks scoped to a profile and hides them from other profiles', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p1 = await driver.profiles.create({ username: 'p1' });
      const p2 = await driver.profiles.create({ username: 'p2' });

      const d1 = await driver.decks.create(p1.id, { name: 'Deck A', items: [], canonicallyUnique: true });
      await driver.decks.create(p2.id, { name: 'Deck B', items: [], canonicallyUnique: true });

      const aDecks = await driver.decks.list(p1.id);
      const bDecks = await driver.decks.list(p2.id);
      assert.equal(aDecks.length, 1);
      assert.equal(aDecks[0].name, 'Deck A');
      assert.equal(bDecks.length, 1);
      assert.equal(bDecks[0].name, 'Deck B');
      assert.ok(!bDecks.some((d) => d.id === d1.id));
    } finally { restore(); }
  });

  it('updates and deletes only the target profile\'s deck', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p1 = await driver.profiles.create({ username: 'p1' });
      const p2 = await driver.profiles.create({ username: 'p2' });
      const d1 = await driver.decks.create(p1.id, { name: 'Old', items: [], canonicallyUnique: true });
      await driver.decks.create(p2.id, { name: 'Keep', items: [], canonicallyUnique: true });

      const updated = await driver.decks.update(p1.id, d1.id, { name: 'Renamed' });
      assert.equal(updated.name, 'Renamed');
      assert.equal(updated.id, d1.id);

      await driver.decks.delete(p1.id, d1.id);
      const remaining = await driver.decks.list(p1.id);
      assert.equal(remaining.length, 0);
      // Profile 2's deck is untouched by profile 1's delete.
      const p2Decks = await driver.decks.list(p2.id);
      assert.equal(p2Decks.length, 1);
    } finally { restore(); }
  });
});

describe('LocalStorageDriver — match history (profile isolation)', () => {
  beforeEach(() => { if (globalThis.localStorage) globalThis.localStorage.clear(); });

  it('records an immutable match entry tied to profile_id', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p1 = await driver.profiles.create({ username: 'p1' });
      const entry = await driver.matches.create(p1.id, {
        result: 'win',
        playerDeckName: 'X',
        opponentDeckName: 'Y',
        mode: 'AI',
        aiDifficulty: 'master',
        turns: 10,
        playerShieldsLeft: 3,
        opponentShieldsLeft: 0,
      });
      assert.equal(typeof entry.id === 'string' && entry.id.length > 0, true);
      assert.ok(typeof entry.timestamp === 'number');
      assert.equal(entry.profileId, p1.id);
    } finally { restore(); }
  });

  it('keeps match history isolated by profile', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p1 = await driver.profiles.create({ username: 'p1' });
      const p2 = await driver.profiles.create({ username: 'p2' });
      await driver.matches.create(p1.id, {
        result: 'win', playerDeckName: 'X', opponentDeckName: 'Y', mode: 'AI', aiDifficulty: 'normal',
        turns: 5, playerShieldsLeft: 1, opponentShieldsLeft: 2,
      });
      await driver.matches.create(p2.id, {
        result: 'loss', playerDeckName: 'Z', opponentDeckName: 'W', mode: 'PvP', aiDifficulty: null,
        turns: 7, playerShieldsLeft: 0, opponentShieldsLeft: 4,
      });

      const p1History = await driver.matches.list(p1.id);
      const p2History = await driver.matches.list(p2.id);
      assert.equal(p1History.length, 1);
      assert.equal(p2History.length, 1);
      assert.equal(p1History[0].result, 'win');
      assert.equal(p2History[0].result, 'loss');
    } finally { restore(); }
  });

  it('deletes a match entry by id for a profile', async () => {
    const restore = installMockStorage();
    try {
      const driver = fresh();
      const p1 = await driver.profiles.create({ username: 'p1' });
      const created = await driver.matches.create(p1.id, {
        result: 'win', playerDeckName: 'X', opponentDeckName: 'Y', mode: 'AI', aiDifficulty: 'normal',
        turns: 5, playerShieldsLeft: 1, opponentShieldsLeft: 2,
      });
      await driver.matches.delete(p1.id, created.id);
      const remaining = await driver.matches.list(p1.id);
      assert.equal(remaining.length, 0);
    } finally { restore(); }
  });
});
