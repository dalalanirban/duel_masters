import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CIVILIZATION_ORDER, getPrimaryCivilization } from './deckStats.ts';

const fireCard = { civilizations: ['Fire'] };
const waterCard = { civilizations: ['Water'] };
const darknessCard = { civilizations: ['Darkness'] };
const bothFireWater = { civilizations: ['Fire', 'Water'] };

// Hand-derived counts for the shared fixture deck:
// civ1 (Fire) x3 + both (Fire+Water) x2  =>  Fire 5, Water 2  => primary Fire.
const fixtureMap = { civ1: fireCard, both: bothFireWater };
const fixtureDeck = { items: [{ card: 'civ1', count: 3 }, { card: 'both', count: 2 }] };

describe('deck stats — primary civilization', () => {
  it('counts each item toward every civilization it lists and picks the max (plain-object cardMap)', () => {
    assert.equal(getPrimaryCivilization(fixtureDeck, fixtureMap), 'Fire');
  });

  it('accepts a Map cardMap as well as a plain object', () => {
    const map = new Map([
      ['civ1', fireCard],
      ['both', bothFireWater]
    ]);
    assert.equal(getPrimaryCivilization(fixtureDeck, map), 'Fire');
  });

  it('a multi-civ card counts toward each civilization; Water wins the 4-4 tie by CIVILIZATION_ORDER', () => {
    // Fire 4, Water 4 -> tie -> Water (index 1) beats Fire (index 3).
    const deck = { items: [{ card: 'both', count: 4 }] };
    assert.equal(getPrimaryCivilization(deck, fixtureMap), 'Water');
    assert.ok(CIVILIZATION_ORDER.indexOf('Water') < CIVILIZATION_ORDER.indexOf('Fire'));
  });

  it('a tie between single-civ cards picks the earlier civilization in CIVILIZATION_ORDER', () => {
    // Fire 1, Darkness 1 -> Darkness (index 2) beats Fire (index 3).
    const deck = { items: [{ card: 'f', count: 1 }, { card: 'd', count: 1 }] };
    const map = { f: fireCard, d: darknessCard };
    assert.equal(getPrimaryCivilization(deck, map), 'Darkness');
  });

  it('works with embedded CardDefinition objects and no cardMap (the real deckStorage shape)', () => {
    const deck = {
      items: [
        { card: { civilizations: ['Nature'] }, count: 2 },
        { card: fireCard, count: 1 }
      ]
    };
    assert.equal(getPrimaryCivilization(deck), 'Nature');
  });

  it('returns null for null or undefined decks', () => {
    assert.equal(getPrimaryCivilization(null, fixtureMap), null);
    assert.equal(getPrimaryCivilization(undefined, fixtureMap), null);
  });

  it('returns null for an empty deck', () => {
    assert.equal(getPrimaryCivilization({ items: [] }, fixtureMap), null);
  });

  it('skips items whose card cannot be resolved without crashing the rest of the deck', () => {
    const deck = {
      items: [
        { card: 'ghost', count: 3 },
        { card: fireCard, count: 1 }
      ]
    };
    assert.equal(getPrimaryCivilization(deck), 'Fire');
    assert.equal(getPrimaryCivilization({ items: [{ card: 'ghost', count: 3 }] }), null);
  });

  it('ignores items with non-positive counts', () => {
    const deck = { items: [{ card: 'civ1', count: 0 }, { card: 'both', count: -2 }] };
    assert.equal(getPrimaryCivilization(deck, fixtureMap), null);
  });
});