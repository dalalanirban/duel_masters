import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMatchRecord } from './matchRecordFactory.ts';

describe('buildMatchRecord', () => {
  const state = {
    turn: 14,
    winner: 'player',
    players: {
      player: { shields: [{ isBroken: false }, { isBroken: true }] },
      opponent: { shields: [{ isBroken: true }, { isBroken: true }] }
    }
  };

  it('maps player win and counts unbroken shields', () => {
    const rec = buildMatchRecord(state, 'Deck A', 'Deck B');
    assert.equal(rec.result, 'win');
    assert.equal(rec.turns, 14);
    assert.equal(rec.playerShieldsLeft, 1);
    assert.equal(rec.opponentShieldsLeft, 0);
    assert.equal(rec.playerDeckName, 'Deck A');
    assert.equal(rec.opponentDeckName, 'Deck B');
  });

  it('maps opponent loss', () => {
    const rec = buildMatchRecord({ ...state, winner: 'opponent' }, 'A', 'B');
    assert.equal(rec.result, 'loss');
  });

  it('counts shields defensively (no mutation, handles empty shields)', () => {
    const rec = buildMatchRecord({
      turn: 3,
      winner: 'player',
      players: {
        player: { shields: [] },
        opponent: { shields: [{ isBroken: false }] }
      }
    }, 'P', 'O');
    assert.equal(rec.playerShieldsLeft, 0);
    assert.equal(rec.opponentShieldsLeft, 1);
  });
});
