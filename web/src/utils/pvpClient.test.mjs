import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import allCardsData from '../data/all_cards.json' with { type: 'json' };
import setsData from '../data/sets.json' with { type: 'json' };
import { buildCardCatalog } from '../data/cardCatalogCore.ts';
import {
  clearStoredPvpSession,
  createSseMatchTransport,
  loadStoredPvpSession,
  PVP_SESSION_STORAGE_KEY,
  pvpApi,
  saveStoredPvpSession,
  serializeDeckForPvp,
  StalePvpStateError
} from './pvpClient.ts';
import { createLobbyConfig } from '../types/lobby.ts';

const CATALOG = buildCardCatalog(allCardsData, setsData);
const SAMPLE_DECK = CATALOG.presetDecks[0];

function withMockSessionStorage(fn) {
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  try {
    return fn(store);
  } finally {
    delete globalThis.sessionStorage;
  }
}

function createFakeEventSourceFactory() {
  const instances = [];
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.onopen = null;
      this.onerror = null;
      this.onmessage = null;
      this.listeners = new Map();
      this.closed = false;
      instances.push(this);
    }
    addEventListener(type, listener) {
      const list = this.listeners.get(type) ?? [];
      list.push(listener);
      this.listeners.set(type, list);
    }
    close() {
      this.closed = true;
      this.readyState = 2;
    }
    emitOpen() {
      this.readyState = 1;
      this.onopen?.({});
    }
    emitEvent(type, payload) {
      const ev = { data: JSON.stringify(payload) };
      for (const listener of this.listeners.get(type) ?? []) {
        listener(ev);
      }
    }
    emitError() {
      this.onerror?.({});
    }
  }
  return { FakeEventSource, instances };
}

function createFakeDocument() {
  const listeners = new Map();
  return {
    visibilityState: 'hidden',
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    triggerVisibility(state) {
      this.visibilityState = state;
      for (const fn of listeners.get('visibilitychange') ?? []) {
        fn();
      }
    }
  };
}

function makeRoomPayload(seq, status = 'IN_PROGRESS', turn = 1) {
  return {
    roomCode: 'AB12CD',
    seat: 'player',
    seq,
    status,
    room: {
      code: 'AB12CD',
      status,
      seq,
      viewerSeat: 'player',
      coinToss: { outcome: 'heads', winnerSeat: 'player', startingPlayer: 'player' },
      seats: {
        player: { joined: true, ready: true, displayName: 'Shobu', deckName: SAMPLE_DECK.name },
        opponent: { joined: true, ready: true, displayName: 'Kokujo', deckName: 'Foe Deck' }
      },
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z'
    },
    state: {
      turn,
      activePlayer: 'player',
      phase: 'MANA_CHARGE',
      players: {
        player: { deck: [], hand: [], shields: [], manaZone: [], battleZone: [], graveyard: [], manaChargedThisTurn: false },
        opponent: { deck: [], hand: [], shields: [], manaZone: [], battleZone: [], graveyard: [], manaChargedThisTurn: false }
      },
      combatState: null,
      pendingInteraction: null,
      seatControl: { player: 'human', opponent: 'human' },
      winner: null,
      actionLog: [`Turn ${turn}`]
    }
  };
}

describe('pvpClient utilities & session persistence', () => {
  it('saves, loads, and clears StoredPvpSession in sessionStorage', () => {
    withMockSessionStorage(() => {
      assert.equal(loadStoredPvpSession(), null);
      saveStoredPvpSession({
        roomCode: 'ab12cd',
        seat: 'opponent',
        seatToken: 'tok-xyz',
        displayName: 'Kokujo',
        deckId: SAMPLE_DECK.id,
        deckName: SAMPLE_DECK.name
      });
      const loaded = loadStoredPvpSession();
      assert.equal(loaded.roomCode, 'AB12CD');
      assert.equal(loaded.seat, 'opponent');
      assert.equal(loaded.seatToken, 'tok-xyz');
      clearStoredPvpSession();
      assert.equal(globalThis.sessionStorage.getItem(PVP_SESSION_STORAGE_KEY), null);
      assert.equal(loadStoredPvpSession(), null);
    });
  });

  it('serializes decks into compact cardId + count payloads without full CardDefinitions', () => {
    const serialized = serializeDeckForPvp(SAMPLE_DECK);
    assert.equal(serialized.deckName, SAMPLE_DECK.name);
    assert.ok(serialized.cards.length > 0);
    assert.equal('card' in serialized.cards[0], false);
    assert.equal(typeof serialized.cards[0].cardId, 'string');
    assert.equal(typeof serialized.cards[0].count, 'number');
  });

  it('throws StalePvpStateError carrying server seq/state on 409 stale_state', async () => {
    const latest = makeRoomPayload(5, 'IN_PROGRESS', 2);
    const mockFetch = async () => ({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: 'stale_state', message: 'out of date' },
        ...latest
      })
    });
    await assert.rejects(
      () =>
        pvpApi.dispatchAction(
          'AB12CD',
          'tok-1',
          { type: 'PASS_PHASE' },
          4,
          { baseUrl: '/api', fetchImpl: mockFetch }
        ),
      (err) => {
        assert.ok(err instanceof StalePvpStateError);
        assert.equal(err.latestPayload.seq, 5);
        assert.equal(err.latestPayload.state.turn, 2);
        return true;
      }
    );
  });
});

describe('SseMatchTransport lifecycle', () => {
  it('connects SSE with query token, ignores out-of-order seq, recovers from 409 stale_state, and resyncs on visibilitychange', async () => {
    const { FakeEventSource, instances } = createFakeEventSourceFactory();
    const doc = createFakeDocument();
    const initial = makeRoomPayload(1, 'IN_PROGRESS', 1);
    const resyncPayload = makeRoomPayload(4, 'IN_PROGRESS', 3);
    const actionErrors = [];
    const fetchCalls = [];

    const mockFetch = async (url, init) => {
      fetchCalls.push({ url, init });
      if (url.endsWith('/action')) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: { code: 'stale_state', message: 'stale' },
            ...makeRoomPayload(3, 'IN_PROGRESS', 2)
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => resyncPayload
      };
    };

    const transport = createSseMatchTransport({
      roomCode: 'AB12CD',
      seat: 'player',
      seatToken: 'secret+tok',
      initialPayload: initial,
      baseUrl: 'https://api.example.com/api',
      fetchImpl: mockFetch,
      EventSourceImpl: FakeEventSource,
      documentRef: doc,
      onActionError: (msg) => actionErrors.push(msg)
    });

    try {
      assert.equal(instances.length, 1);
      assert.equal(
        instances[0].url,
        'https://api.example.com/api/pvp/rooms/AB12CD/stream?token=secret%2Btok'
      );
      instances[0].emitOpen();
      assert.equal(transport.connectionStatus, 'connected');

      // Ignore stale SSE seq 0
      instances[0].emitEvent('room_state', makeRoomPayload(0, 'IN_PROGRESS', 99));
      assert.equal(transport.getState().turn, 1);

      // Apply newer SSE seq 2
      instances[0].emitEvent('room_state', makeRoomPayload(2, 'IN_PROGRESS', 2));
      assert.equal(transport.getState().turn, 2);

      // Dispatch hitting 409 stale_state syncs to seq 3 cleanly without rejecting
      await transport.dispatch({ type: 'PASS_PHASE', player: 'player' });
      assert.equal(transport.getRoomPayload().seq, 3);
      assert.equal(actionErrors.length, 1);

      // visibilitychange -> visible triggers GET /state resync to seq 4
      doc.triggerVisibility('visible');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(transport.getRoomPayload().seq, 4);
      assert.equal(transport.getState().turn, 3);
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/state')));
    } finally {
      transport.destroy();
      assert.equal(transport.connectionStatus, 'disconnected');
      assert.equal(instances[0].closed, true);
    }
  });
});

describe('pvpApi.createRoom lobbyConfig threading', () => {
  async function captureCreateRoom(opts) {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          roomCode: 'AB12CD',
          seat: 'player',
          seatToken: 'tok',
          seq: 1,
          room: {
            code: 'AB12CD',
            status: 'WAITING',
            seq: 1,
            viewerSeat: 'player',
            coinToss: null,
            seats: {},
            createdAt: '2026-12-14T00:00:00.000Z',
            updatedAt: '2026-12-14T00:00:00.000Z'
          }
        })
      };
    };
    await pvpApi.createRoom('X', { baseUrl: '/api', fetchImpl: mockFetch, ...opts });
    return calls[0]?.body;
  }

  it('posts { displayName, lobbyConfig } when lobbyConfig is provided', async () => {
    const body = await captureCreateRoom({
      lobbyConfig: createLobbyConfig('STANDARD')
    });
    assert.deepEqual(body, {
      displayName: 'X',
      lobbyConfig: { lobbyMode: 'STANDARD', allowGachaDecksInStandard: false }
    });
  });

  it('posts only { displayName } when lobbyConfig is absent', async () => {
    const body = await captureCreateRoom({});
    assert.deepEqual(body, { displayName: 'X' });
  });
});
