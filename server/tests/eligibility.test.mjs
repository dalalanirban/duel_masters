import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '../src/security/validation.ts';
import { checkRoomEligibility } from '../src/pvp/eligibility.ts';

// A minimal deck that resolves to exactly 40 cards across 10 canonical names
// (4 copies each), so structural legality passes.
function compact40Deck() {
  const cards = [
    'DM01-074', 'DM06-074', 'DM10-074', 'DM01-001', 'DM01-002',
    'DM01-003', 'DM01-004', 'DM01-005', 'DM01-006', 'DM01-007'
  ];
  return {
    items: cards.map((id) => ({ card: { id, name: `Card ${id}` }, count: 4 }))
  };
}

function illegalDeck() {
  // 9 cards x 4 + 1 card x 3 = 39 cards (respects the 4-copy rule) -> fails the
  // 40-card total requirement.
  const ids = ['DM01-074', 'DM06-074', 'DM10-074', 'DM01-001', 'DM01-002', 'DM01-003', 'DM01-004', 'DM01-005', 'DM01-006', 'DM01-007'];
  return {
    items: ids.map((id, i) => ({
      card: { id, name: `Card ${id}` },
      count: i === ids.length - 1 ? 3 : 4
    }))
  };
}

const GACHA_LOBBY = { lobbyMode: 'GACHA' };
const STANDARD_LOBBY = { lobbyMode: 'STANDARD', allowGachaDecksInStandard: false };
const STANDARD_GACHA_ALLOWED = {
  lobbyMode: 'STANDARD',
  allowGachaDecksInStandard: true
};

describe('checkRoomEligibility (issue #86)', () => {
  it('accepts a legal deck in a Gacha lobby', () => {
    const result = checkRoomEligibility(GACHA_LOBBY, compact40Deck());
    assert.equal(result.eligible, true);
    assert.equal(result.reason, '');
  });

  it('blocks an illegal deck (wrong size) in a Gacha lobby with a reason', () => {
    assert.throws(
      () => checkRoomEligibility(GACHA_LOBBY, illegalDeck()),
      (err) => err instanceof ValidationError && /gacha lobby deck rejected/i.test(err.message)
    );
  });

  it('accepts a legal deck in a Standard lobby (non-Gacha toggle)', () => {
    const result = checkRoomEligibility(STANDARD_LOBBY, compact40Deck());
    assert.equal(result.eligible, true);
    assert.equal(result.reason, '');
  });

  it('accepts a legal deck in a Standard lobby when Gacha decks are allowed', () => {
    const result = checkRoomEligibility(STANDARD_GACHA_ALLOWED, compact40Deck());
    assert.equal(result.eligible, true);
    assert.equal(result.reason, '');
  });

  it('blocks an illegal deck in a Standard lobby with Gacha allowed', () => {
    assert.throws(
      () => checkRoomEligibility(STANDARD_GACHA_ALLOWED, illegalDeck()),
      (err) => err instanceof ValidationError && /standard lobby deck rejected/i.test(err.message)
    );
  });
});
