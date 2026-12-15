import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMatchRecord, MAX_MATCH_LOG_LINES } from './matchRecordFactory.ts';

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

  it('captures the play-by-play action log', () => {
    const log = ['Turn 1: charged mana', 'Turn 2: summoned Bramma'];
    const rec = buildMatchRecord(state, 'A', 'B', log);
    assert.deepEqual(rec.log, log);
  });

  it('keeps the log bounded to MAX_MATCH_LOG_LINES, preserving the tail', () => {
    const log = Array.from({ length: MAX_MATCH_LOG_LINES + 40 }, (_, i) => `line ${i}`);
    const rec = buildMatchRecord(state, 'A', 'B', log);
    assert.equal(rec.log?.length, MAX_MATCH_LOG_LINES);
    // Most-recent lines kept (the decisive end-game beats sit at the tail).
    assert.equal(rec.log?.[0], 'line 40');
    assert.equal(rec.log?.[MAX_MATCH_LOG_LINES - 1], `line ${log.length - 1}`);
  });

  it('does not mutate the caller actionLog array', () => {
    const log = ['a', 'b'];
    const before = log.slice();
    buildMatchRecord(state, 'A', 'B', log);
    assert.deepEqual(log, before);
  });

  it('captures profileId, mode, and draw for per-profile scoped history', () => {
    const rec = buildMatchRecord({ ...state, winner: 'opponent' }, 'A', 'B', [], {
      profileId: 'profile-42',
      mode: 'PvP',
      draw: 7
    });
    assert.equal(rec.profileId, 'profile-42');
    assert.equal(rec.mode, 'PvP');
    assert.equal(rec.draw, 7);
  });

  it('defaults mode to AI and draw to 0 when no context is supplied', () => {
    const rec = buildMatchRecord(state, 'A', 'B');
    assert.equal(rec.mode, 'AI');
    assert.equal(rec.draw, 0);
  });
});
