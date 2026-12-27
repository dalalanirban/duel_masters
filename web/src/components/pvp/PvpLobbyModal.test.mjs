import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lobbyDeckEligibility } from '../../types/lobbyEligibility.ts';
import { createLobbyConfig, isStandardLobby } from '../../types/lobby.ts';

const gachaDeck = { mode: 'GACHA' };
const standardDeck = { mode: 'STANDARD' };

describe('PvpLobbyModal #92 gating logic', () => {
  it('the allow-Gacha toggle is shown only for a Standard lobby', () => {
    assert.equal(isStandardLobby(createLobbyConfig('STANDARD')), true);
    assert.equal(isStandardLobby(createLobbyConfig('GACHA')), false);
  });

  it('a Gacha deck is ineligible in a Standard lobby unless allowGachaDecksInStandard is true', () => {
    const deny = createLobbyConfig('STANDARD');
    assert.equal(lobbyDeckEligibility(deny, gachaDeck).eligible, false);

    const allow = createLobbyConfig('STANDARD');
    allow.allowGachaDecksInStandard = true;
    assert.equal(lobbyDeckEligibility(allow, gachaDeck).eligible, true);
  });

  it('a Gacha deck is eligible in a Gacha lobby', () => {
    assert.equal(lobbyDeckEligibility(createLobbyConfig('GACHA'), gachaDeck).eligible, true);
  });

  it('a Standard deck is ineligible in a Gacha lobby with a reason', () => {
    const res = lobbyDeckEligibility(createLobbyConfig('GACHA'), standardDeck);
    assert.equal(res.eligible, false);
    assert.match(res.reason, /Standard deck/i);
  });
});
