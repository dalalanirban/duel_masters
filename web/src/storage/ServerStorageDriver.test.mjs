import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ServerStorageDriver } from './serverStorageDriver.ts';

// A minimal in-memory stand-in for the HTTP-backed profile/match API.
function makeFakeApi() {
  const players = new Map();
  const matches = [];
  const decksByProfile = {};

  return {
    kind: 'server',
    profileApi: {
      fetchPublicProfile: async (username) => {
        const p = players.get(username);
        return p ? { player: p, stats: { games: 0, wins: 0, losses: 0, winRate: 0, favoriteCivilization: null, currentStreak: 0 } } : null;
      },
      register: async (input) => {
        const player = { id: `id-${input.username}`, username: input.username, displayName: input.displayName ?? input.username, avatarId: input.avatarId ?? 'duelist', bio: '', createdAt: '2026-01-01T00:00:00.000Z' };
        players.set(input.username, player);
        return { token: 'fake-token', player };
      },
      updateProfile: async (patch) => {
        const existing = [...players.values()].find((p) => p.displayName === patch.__for);
        return existing;
      },
      fetchRankings: async (limit = 50) => ({ rankings: [...players.values()].slice(0, limit) }),
    },
    matchApi: {
      recordMatch: async (payload) => {
        const entry = { ...payload, id: `server-match-${matches.length + 1}`, createdAt: Date.now() };
        matches.push(entry);
        return entry;
      },
      fetchMatches: async () => ({ matches, total: matches.length }),
      deleteMatch: async (id) => {
        const idx = matches.findIndex((m) => m.id === id);
        if (idx >= 0) matches.splice(idx, 1);
      },
    },
    _decksByProfile: decksByProfile,
  };
}

describe('ServerStorageDriver — profiles', () => {
  it('create delegates to the API register and returns the player', async () => {
    const api = makeFakeApi();
    const driver = new ServerStorageDriver(api.profileApi, api.matchApi);
    const p = await driver.profiles.create({ username: 'dane' });
    assert.equal(p.username, 'dane');
    assert.equal(p.id, 'id-dane');
  });

  it('get delegates to the API fetchPublicProfile', async () => {
    const api = makeFakeApi();
    const driver = new ServerStorageDriver(api.profileApi, api.matchApi);
    await driver.profiles.create({ username: 'erin' });
    const found = await driver.profiles.get('erin');
    assert.equal(found?.username, 'erin');
  });

  it('list delegates to the API rankings', async () => {
    const api = makeFakeApi();
    const driver = new ServerStorageDriver(api.profileApi, api.matchApi);
    await driver.profiles.create({ username: 'a' });
    await driver.profiles.create({ username: 'b' });
    const list = await driver.profiles.list();
    assert.equal(list.length, 2);
  });
});

describe('ServerStorageDriver — matches', () => {
  it('create delegates to the API recordMatch', async () => {
    const api = makeFakeApi();
    const driver = new ServerStorageDriver(api.profileApi, api.matchApi);
    const entry = await driver.matches.create('d1', {
      result: 'win', playerDeckName: 'X', opponentDeckName: 'Y', mode: 'AI', aiDifficulty: 'normal',
      turns: 4, playerShieldsLeft: 2, opponentShieldsLeft: 1,
    });
    assert.equal(entry.id, 'server-match-1');
    assert.equal(entry.profileId, 'd1');
  });

  it('list delegates to the API fetchMatches', async () => {
    const api = makeFakeApi();
    const driver = new ServerStorageDriver(api.profileApi, api.matchApi);
    await driver.matches.create('d1', {
      result: 'loss', playerDeckName: 'X', opponentDeckName: 'Y', mode: 'PvP', aiDifficulty: null,
      turns: 4, playerShieldsLeft: 0, opponentShieldsLeft: 3,
    });
    const history = await driver.matches.list('d1');
    assert.equal(history.length, 1);
    assert.equal(history[0].result, 'loss');
  });

  it('delegates deleteMatch to the API', async () => {
    const api = makeFakeApi();
    const driver = new ServerStorageDriver(api.profileApi, api.matchApi);
    const created = await driver.matches.create('d1', {
      result: 'win', playerDeckName: 'X', opponentDeckName: 'Y', mode: 'AI', aiDifficulty: 'normal',
      turns: 4, playerShieldsLeft: 2, opponentShieldsLeft: 1,
    });
    await driver.matches.delete('d1', created.id);
    const history = await driver.matches.list('d1');
    assert.equal(history.length, 0);
  });
});
