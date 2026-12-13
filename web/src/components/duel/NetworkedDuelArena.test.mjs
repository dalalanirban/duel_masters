import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyNetworkedAction, buildFinishSummary } from './NetworkedDuelArenaLogic.ts';
import { initializeGame } from '../../engine/state.ts';

function makeDeck(id, name) {
  const cards = Array.from({ length: 10 }, (_, i) => ({
    id: id + '-card-' + i,
    name: name + ' Minion ' + i,
    set: 'DM-01',
    collectorNumber: '' + i,
    civilizations: ['Water'],
    type: 'Creature',
    manaCost: 1,
    manaNumber: 1,
    power: 1,
    races: ['Human'],
    isShieldTrigger: false,
    isBlocker: false,
    breakerCount: 0,
    rulesText: '',
    rarity: 'Common',
    imageAssetPath: null,
    imageUrl: undefined
  }));
  return { id, name: name + ' Deck', items: cards.map((c) => ({ card: c, count: 1 })), updatedAt: 0 };
}

const playerDeck = makeDeck('P', 'Player');
const opponentDeck = makeDeck('O', 'Opponent');

describe('buildFinishSummary', () => {
  it('derives result, deck names, turns and shields from a final state', () => {
    const state = {
      turn: 9,
      winner: 'player',
      players: {
        player: { shields: [{ isBroken: false }, { isBroken: true }] },
        opponent: { shields: [{ isBroken: false }, { isBroken: false }] }
      },
      actionLog: []
    };

    const summary = buildFinishSummary(state, playerDeck.name, opponentDeck.name, 'ROOM1');

    assert.equal(summary.code, 'ROOM1');
    assert.equal(summary.result, 'win');
    assert.equal(summary.playerDeckName, playerDeck.name);
    assert.equal(summary.opponentDeckName, opponentDeck.name);
    assert.equal(summary.turns, 9);
    assert.equal(summary.playerShieldsLeft, 1);
    assert.equal(summary.opponentShieldsLeft, 2);
  });

  it('flips the result to loss when the opponent won', () => {
    const state = {
      turn: 4,
      winner: 'opponent',
      players: {
        player: { shields: [{ isBroken: true }] },
        opponent: { shields: [{ isBroken: false }] }
      },
      actionLog: []
    };

    const summary = buildFinishSummary(state, playerDeck.name, opponentDeck.name, 'ROOM2');
    assert.equal(summary.result, 'loss');
  });
});

describe('applyNetworkedAction', () => {
  const state = initializeGame(playerDeck, opponentDeck, 'player', { interactiveHuman: true });

  it('applies a local action to canonical state and relays it', () => {
    const relayed = [];
    const next = applyNetworkedAction(state, { type: 'PASS_PHASE', player: 'player' }, (a) =>
      relayed.push(a)
    );

    assert.notEqual(next, state);
    assert.equal(next.actionLog.length, state.actionLog.length + 1);
    assert.equal(relayed.length, 1);
    assert.equal(relayed[0].type, 'PASS_PHASE');
  });

  it('applies a remote action without relaying it', () => {
    const relayed = [];
    const next = applyNetworkedAction(state, { type: 'PASS_PHASE', player: 'opponent' }, (a) =>
      relayed.push(a)
    );

    assert.notEqual(next, state);
    assert.equal(relayed.length, 0);
  });

  it('is a no-op once a winner is decided', () => {
    const overState = { ...state, winner: 'player', actionLog: [...state.actionLog] };
    const relayed = [];
    const next = applyNetworkedAction(overState, { type: 'PASS_PHASE', player: 'player' }, (a) =>
      relayed.push(a)
    );

    assert.equal(next, overState);
    assert.equal(relayed.length, 0);
  });
});

