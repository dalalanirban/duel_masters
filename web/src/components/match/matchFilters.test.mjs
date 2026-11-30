import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterMatches, uniquePlayerDecks } from './matchFilters.ts';

const sample = [
  { id: '1', timestamp: 1, result: 'win', playerDeckName: 'A', opponentDeckName: 'X', turns: 10, playerShieldsLeft: 1, opponentShieldsLeft: 0 },
  { id: '2', timestamp: 2, result: 'loss', playerDeckName: 'B', opponentDeckName: 'Y', turns: 8, playerShieldsLeft: 0, opponentShieldsLeft: 2 },
  { id: '3', timestamp: 3, result: 'win', playerDeckName: 'A', opponentDeckName: 'Z', turns: 12, playerShieldsLeft: 3, opponentShieldsLeft: 0 }
];

describe('filterMatches', () => {
  it('returns all for filter all', () => {
    assert.equal(filterMatches(sample, 'all').length, 3);
  });
  it('filters by result', () => {
    assert.equal(filterMatches(sample, 'win').length, 2);
    assert.equal(filterMatches(sample, 'loss')[0].id, '2');
  });
  it('filters by deck name (player deck)', () => {
    const a = filterMatches(sample, 'all', 'A');
    assert.equal(a.length, 2);
    assert.ok(a.every(r => r.playerDeckName === 'A'));
  });
  it('combines result and deck filters', () => {
    const a = filterMatches(sample, 'win', 'A');
    assert.equal(a.length, 2);
  });
  it('is case-insensitive for deck filter', () => {
    assert.equal(filterMatches(sample, 'all', 'a').length, 2);
  });
});

describe('uniquePlayerDecks', () => {
  it('returns unique player deck names preserving first-seen order', () => {
    const decks = uniquePlayerDecks(sample);
    assert.deepEqual(decks, ['A', 'B']);
  });
  it('returns empty for no matches', () => {
    assert.deepEqual(uniquePlayerDecks([]), []);
  });
});
