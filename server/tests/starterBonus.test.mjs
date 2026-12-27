import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  claimStarterBonus,
  buildPresetDeckMap,
  buildDeckFromCardCounts,
  STARTER_PACK_COUNT,
  MAX_DAILY_PACKS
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

describe('claimStarterBonus — PACKS choice', () => {
  it('grants exactly STARTER_PACK_COUNT packs and marks the bonus claimed', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = claimStarterBonus(profile, collection, { kind: 'PACKS', setId: 'DM-01' }, deterministicPack);

    assert.equal(outcome.profile.starterBonusClaimed, true);
    assert.equal(outcome.packResults.length, STARTER_PACK_COUNT);
    assert.equal(outcome.profile.dailyPacksUsed, 0);
    assert.equal(outcome.profile.lastPackDate, '2026-12-18');
  });

  it('accumulates granted cards into the collection without touching the daily allowance', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = claimStarterBonus(profile, collection, { kind: 'PACKS', setId: 'DM-01' }, deterministicPack);

    assert.equal(outcome.collection.ownedCards['DM01-001'], STARTER_PACK_COUNT * 10);
    assert.equal(outcome.collection.ownedCards['DM01-S01'], undefined);
    assert.equal(profile.dailyPacksUsed, 0);
    assert.ok(profile.dailyPacksUsed <= MAX_DAILY_PACKS);
  });

  it('does not consume or replace the 2-packs-per-day allowance', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = claimStarterBonus(profile, collection, { kind: 'PACKS', setId: 'DM-02' }, deterministicPack);

    assert.equal(outcome.profile.dailyPacksUsed, 0);
    assert.equal(outcome.profile.lastPackDate, '2026-12-18');
  });
});

describe('claimStarterBonus — DECK choice', () => {
  it('grants a pre-constructed starter deck and its cards', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = claimStarterBonus(profile, collection, { kind: 'DECK', deckId: 'preset-shobu-beatdown' }, deterministicPack);

    assert.equal(outcome.profile.starterBonusClaimed, true);
    assert.ok(outcome.deck);
    assert.equal(outcome.deck.kind, 'GACHA');
    assert.equal(outcome.deck.id, 'preset-shobu-beatdown');
    assert.equal(outcome.packResults?.length ?? 0, 0);
    assert.equal(outcome.profile.dailyPacksUsed, 0);
  });

  it('adds the deck cards to the collection', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const outcome = claimStarterBonus(profile, collection, { kind: 'DECK', deckId: 'preset-shobu-beatdown' }, deterministicPack);

    // The recipe sums to 40 cards across its lines.
    const total = Object.values(outcome.collection.ownedCards).reduce((a, b) => a + b, 0);
    assert.equal(total, 40);
  });

  it('throws for an unknown deck id', () => {
    const profile = freshProfile();
    const collection = freshCollection();
    assert.throws(
      () => claimStarterBonus(profile, collection, { kind: 'DECK', deckId: 'nope' }, deterministicPack),
      /Unknown starter deck id/
    );
  });
});

describe('claimStarterBonus — one-time enforcement', () => {
  it('blocks a subsequent claim once the flag is set', () => {
    const profile = freshProfile();
    const collection = freshCollection();

    const claimed = claimStarterBonus(profile, collection, { kind: 'PACKS', setId: 'DM-01' }, deterministicPack);

    assert.throws(
      () => claimStarterBonus(claimed.profile, claimed.collection, { kind: 'PACKS', setId: 'DM-01' }, deterministicPack),
      /already been claimed/
    );
  });
});

describe('buildPresetDeckMap / buildDeckFromCardCounts', () => {
  it('resolves every preset recipe into a deck', () => {
    const map = buildPresetDeckMap();
    assert.ok(map.get('preset-shobu-beatdown'));
    assert.ok(map.get('preset-kokujo-control'));
    assert.ok(map.get('preset-hakuoh-stall'));
    assert.ok(map.get('preset-hydrooze-control'));
    assert.ok(map.get('preset-soul-phoenix-ramp'));
  });

  it('builds a deck from a card-count map', () => {
    const cardMap = new Map([['DM01-074', { id: 'DM01-074', name: 'Braid Claw' }]]);
    const deck = buildDeckFromCardCounts({ 'DM01-074': 4 }, cardMap, 'd', 'Deck');
    assert.equal(deck.items.length, 1);
    assert.equal(deck.items[0].count, 4);
  });

  it('skips missing cards and invalid counts', () => {
    const cardMap = new Map([['DM01-074', { id: 'DM01-074', name: 'Braid Claw' }]]);
    const deck = buildDeckFromCardCounts({ 'DM01-074': 4, 'MISSING': 4, 'DM01-080': -2 }, cardMap, 'd', 'Deck');
    assert.equal(deck.items.length, 1);
  });
});
