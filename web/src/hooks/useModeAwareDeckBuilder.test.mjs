import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAddCardForMode,
  ownedQuantity,
  isModeIsolated
} from './useModeAwareDeckBuilder.ts';

const cardA = { id: 'card-a', name: 'Card A' };
const cardB = { id: 'card-b', name: 'Card B' };

describe('canAddCardForMode', () => {
  it('allows any card in a STANDARD deck', () => {
    assert.equal(canAddCardForMode('STANDARD', {}, cardA), true);
    assert.equal(canAddCardForMode('STANDARD', {}, cardB), true);
  });

  it('rejects a card absent from ownedCards in a GACHA deck', () => {
    assert.equal(canAddCardForMode('GACHA', {}, cardA), false);
  });

  it('allows a card present in ownedCards in a GACHA deck', () => {
    assert.equal(canAddCardForMode('GACHA', { 'card-a': 3 }, cardA), true);
    assert.equal(canAddCardForMode('GACHA', { 'card-a': 3 }, cardB), false);
  });
});

describe('ownedQuantity', () => {
  it('reflects ownedCards, defaulting missing keys to 0', () => {
    assert.equal(ownedQuantity({ 'card-a': 2 }, 'card-a'), 2);
    assert.equal(ownedQuantity({ 'card-a': 2 }, 'card-x'), 0);
  });
});

describe('isModeIsolated', () => {
  it('is true for different modes, false for the same', () => {
    assert.equal(isModeIsolated('GACHA', 'STANDARD'), true);
    assert.equal(isModeIsolated('GACHA', 'GACHA'), false);
  });
});
