import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeckInput, validateDeck, resolveLaunchParams } from './pvpLobbyLogic.ts';

function makeDeck(id, name, total, rainbow) {
  const civs = rainbow
    ? [['Light'], ['Water'], ['Darkness'], ['Fire'], ['Nature']]
    : [['Water'], ['Water'], ['Water']];
  const items = Array.from({ length: total }, (_, i) => ({
    card: {
      id: `${id}-card-${i}`,
      name: `${name} Minion ${i}`,
      set: 'DM-01',
      collectorNumber: '' + i,
      civilizations: civs[i % civs.length],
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
      imageUrl: undefined,
    },
    count: 1,
  }));
  return { id, name: name + ' Deck', items, updatedAt: 0 };
}

describe('buildDeckInput', () => {
  it('sums card counts and detects a five-civilization deck', () => {
    const deck = makeDeck('D', 'Rainbow', 40, true);
    const input = buildDeckInput(deck);
    assert.equal(input.name, 'Rainbow Deck');
    assert.equal(input.totalCards, 40);
    assert.equal(input.hasRainbow, true);
  });

  it('reports hasRainbow false for a single-civilization deck', () => {
    const deck = makeDeck('D', 'Mono', 40, false);
    const input = buildDeckInput(deck);
    assert.equal(input.totalCards, 40);
    assert.equal(input.hasRainbow, false);
  });
});

describe('validateDeck', () => {
  it('rejects a 38-card deck under EXACT_40', () => {
    const deck = makeDeck('D', 'Short', 38, false);
    const result = validateDeck(deck, 'EXACT_40', false);
    assert.equal(result.isValid, false);
    assert.match(result.reason ?? '', /exactly 40/);
  });

  it('accepts a 40-card deck under EXACT_40', () => {
    const deck = makeDeck('D', 'Ok', 40, false);
    const result = validateDeck(deck, 'EXACT_40', false);
    assert.equal(result.isValid, true);
    assert.equal(result.reason, undefined);
  });

  it('accepts a 55-card deck under RANGE_40_60 but rejects 61', () => {
    const mid = makeDeck('D', 'Mid', 55, false);
    const long = makeDeck('D', 'Long', 61, false);
    assert.equal(validateDeck(mid, 'RANGE_40_60', false).isValid, true);
    assert.equal(validateDeck(long, 'RANGE_40_60', false).isValid, false);
  });

  it('rejects a rainbow deck when allowRainbow is false', () => {
    const deck = makeDeck('D', 'Rainbow', 40, true);
    const result = validateDeck(deck, 'EXACT_40', false);
    assert.equal(result.isValid, false);
    assert.match(result.reason ?? '', /rainbow/i);
  });

  it('accepts a rainbow deck when allowRainbow is true', () => {
    const deck = makeDeck('D', 'Rainbow', 40, true);
    const result = validateDeck(deck, 'EXACT_40', true);
    assert.equal(result.isValid, true);
  });
});

describe('launchParams', () => {
  const player = makeDeck('P', 'Player', 40, false);
  const opponent = makeDeck('O', 'Opponent', 40, false);

  it('returns null until the opposing party has readied', () => {
    const params = resolveLaunchParams({
      code: 'ABC',
      isHost: false,
      isChallenger: true,
      hostReady: false,
      challengerReady: true,
      myDeck: player,
      opponentDeck: opponent,
    });
    assert.equal(params, null);
  });

  it('launches with resolved decks once both parties are ready', () => {
    const params = resolveLaunchParams({
      code: 'ABC',
      isHost: false,
      isChallenger: true,
      hostReady: true,
      challengerReady: true,
      myDeck: player,
      opponentDeck: opponent,
    });
    assert.deepEqual(params, {
      code: 'ABC',
      playerDeck: player,
      opponentDeck: opponent,
    });
  });

  it('requires a known opponent deck to launch', () => {
    const params = resolveLaunchParams({
      code: 'ABC',
      isHost: true,
      isChallenger: false,
      hostReady: true,
      challengerReady: true,
      myDeck: player,
      opponentDeck: null,
    });
    assert.equal(params, null);
  });
});
