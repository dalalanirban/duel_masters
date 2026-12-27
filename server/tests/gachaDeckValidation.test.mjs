import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  openDailyPack,
  validateGachaDeck,
  validateStandardDeck
} from '../src/model/gachaTypes.ts';

function freshProfile(playerId = 'p1') {
  return {
    playerId,
    activeMode: 'GACHA',
    starterBonusClaimed: false,
    dailyPacksUsed: 0,
    lastPackDate: '2026-12-18'
  };
}

function freshCollection(playerId = 'p1') {
  return { playerId, ownedCards: {} };
}

// A deterministic pack generator: always yields 10 copies of a single known
// card from the chosen set, so tests can assert exact collection deltas.
function deterministicPack(setId) {
  return {
    packId: `pack-${setId}`,
    pulls: [{ cardId: `${setId.replace('-', '')}-001`, quantity: 10, rarity: 'Common' }],
    totalCards: 10,
    openedAt: '2026-12-18T00:00:00.000Z'
  };
}

const cardMap = new Map([
  ['DM01-001', { id: 'DM01-001', name: 'Owned Card' }],
  ['DM01-002', { id: 'DM01-002', name: 'Not Owned' }],
  ['DM01-003', { id: 'DM01-003', name: 'Catalogue Card' }],
  ['DM01-004', { id: 'DM01-004', name: 'Card D' }],
  ['DM01-005', { id: 'DM01-005', name: 'Card E' }],
  ['DM01-006', { id: 'DM01-006', name: 'Card F' }],
  ['DM01-007', { id: 'DM01-007', name: 'Card G' }],
  ['DM06-074', { id: 'DM06-074', name: 'Card H' }],
  ['DM10-074', { id: 'DM10-074', name: 'Card I' }],
  ['DM01-074', { id: 'DM01-074', name: 'Braid Claw' }]
]);

function gachaDeck(items) {
  return {
    kind: 'GACHA',
    id: 'g1',
    name: 'Test Deck',
    updatedAt: 0,
    items: items.map((entry) => ({ card: cardMap.get(entry.cardId), count: entry.count }))
  };
}

describe('openDailyPack', () => {
  it('adds pulled cards to the collection accurately', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = openDailyPack(profile, collection, 'DM-01', '2026-12-18', deterministicPack);

    assert.equal(outcome.collection.ownedCards['DM01-001'], 10);
    assert.equal(outcome.gained['DM01-001'], 10);
    assert.equal(outcome.result.totalCards, 10);
  });

  it('increments the daily-pack counter', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = openDailyPack(profile, collection, 'DM-01', '2026-12-18');

    assert.equal(outcome.dailyPacksUsed, 1);
  });

  it('resets the counter window when the day rolls over', () => {
    const profile = { ...freshProfile(), lastPackDate: '2026-12-17', dailyPacksUsed: 2 };
    const collection = freshCollection();

    const outcome = openDailyPack(profile, collection, 'DM-01', '2026-12-18');

    assert.equal(outcome.dailyPacksUsed, 1);
  });

  it('throws when the daily cap is already used today', () => {
    const profile = { ...freshProfile(), dailyPacksUsed: 2, lastPackDate: '2026-12-18' };
    const collection = freshCollection();

    assert.throws(
      () => openDailyPack(profile, collection, 'DM-01', '2026-12-18'),
      /Daily pack allowance/
    );
  });
});

describe('validateGachaDeck', () => {
  it('passes a deck whose cards are all owned within quantities', () => {
    const collection = {
      playerId: 'p1',
      ownedCards: { 'DM01-001': 20, 'DM01-002': 20 }
    };
    const deck = gachaDeck([
      { cardId: 'DM01-001', count: 20 },
      { cardId: 'DM01-002', count: 20 }
    ]);

    const result = validateGachaDeck(deck, collection);

    assert.equal(result.isValid, true);
    assert.equal(result.violations.length, 0);
  });

  it('hard-fails on an unowned card', () => {
    const collection = { playerId: 'p1', ownedCards: { 'DM01-001': 40 } };
    const deck = gachaDeck([
      { cardId: 'DM01-001', count: 40 },
      { cardId: 'DM01-002', count: 1 }
    ]);

    const result = validateGachaDeck(deck, collection);

    assert.equal(result.isValid, false);
    assert.ok(result.violations.some((v) => v.cardId === 'DM01-002' && /not owned/.test(v.reason)));
  });

  it('hard-fails when a card count exceeds owned quantity', () => {
    const collection = { playerId: 'p1', ownedCards: { 'DM01-001': 4 } };
    const deck = gachaDeck([{ cardId: 'DM01-001', count: 8 }]);

    const result = validateGachaDeck(deck, collection);

    assert.equal(result.isValid, false);
    assert.ok(result.violations.some((v) => v.cardId === 'DM01-001' && /only 4 are owned/.test(v.reason)));
  });
});

describe('validateStandardDeck', () => {
  it('accepts any valid catalogue card at exactly 40 cards', () => {
    const deck = gachaDeck([
      { cardId: 'DM01-074', count: 4 },
      { cardId: 'DM06-074', count: 4 },
      { cardId: 'DM10-074', count: 4 },
      { cardId: 'DM01-001', count: 4 },
      { cardId: 'DM01-002', count: 4 },
      { cardId: 'DM01-003', count: 4 },
      { cardId: 'DM01-004', count: 4 },
      { cardId: 'DM01-005', count: 4 },
      { cardId: 'DM01-006', count: 4 },
      { cardId: 'DM01-007', count: 4 }
    ]);

    const result = validateStandardDeck(deck);

    assert.equal(result.isValid, true);
    assert.equal(result.violations.length, 0);
  });

  it('hard-fails on an unknown cardId', () => {
    const deck = {
      kind: 'STANDARD',
      id: 's1',
      name: 'Bad',
      updatedAt: 0,
      items: [{ card: { id: 'DM99-999', name: 'Ghost' }, count: 40 }]
    };

    const result = validateStandardDeck(deck);

    assert.equal(result.isValid, false);
    assert.ok(result.violations.some((v) => v.cardId === 'DM99-999' && /Unknown cardId/.test(v.reason)));
  });

  it('hard-fails on a non-40-card total', () => {
    const deck = gachaDeck([{ cardId: 'DM01-074', count: 39 }]);

    const result = validateStandardDeck(deck);

    assert.equal(result.isValid, false);
    assert.ok(result.violations.some((v) => v.cardId === '(deck)' && /exactly 40 cards/.test(v.reason)));
  });
});
