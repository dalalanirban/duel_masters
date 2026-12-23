import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canAddCardForMode } from '../../hooks/useModeAwareDeckBuilder.ts';

const cardA = { id: 'card-a', name: 'Card A', civilizations: ['Fire'] };
const cardB = { id: 'card-b', name: 'Card B', civilizations: ['Water'] };

describe('GachaDeckManager ownership gating (delegate: canAddCardForMode)', () => {
  it('disables adds for a GACHA card not in ownedCards', () => {
    assert.equal(canAddCardForMode('GACHA', {}, cardA), false);
  });

  it('allows adds for a GACHA card present in ownedCards', () => {
    assert.equal(canAddCardForMode('GACHA', { 'card-a': 1 }, cardA), true);
  });

  it('allows any card in STANDARD regardless of ownedCards', () => {
    assert.equal(canAddCardForMode('STANDARD', {}, cardA), true);
    assert.equal(canAddCardForMode('STANDARD', {}, cardB), true);
  });

  it('keeps GACHA and STANDARD isolation (different modes, independent gating)', () => {
    // A card owned only via STANDARD is still gated out in GACHA.
    assert.equal(canAddCardForMode('GACHA', {}, cardA), false);
    assert.equal(canAddCardForMode('STANDARD', {}, cardA), true);
  });
});
