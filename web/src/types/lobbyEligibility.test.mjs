import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lobbyDeckEligibility } from './lobbyEligibility.ts';
import { createLobbyConfig } from './lobby.ts';

const gachaDeck = { mode: 'GACHA' };
const standardDeck = { mode: 'STANDARD' };

describe('lobbyDeckEligibility', () => {
  it('allows a Gacha deck in a Gacha lobby', () => {
    const config = createLobbyConfig('GACHA');
    const result = lobbyDeckEligibility(config, gachaDeck);
    assert.equal(result.eligible, true);
  });

  it('blocks a Gacha deck in a Standard lobby without the opt-in', () => {
    const config = createLobbyConfig('STANDARD'); // allowGachaDecksInStandard = false
    const result = lobbyDeckEligibility(config, gachaDeck);
    assert.equal(result.eligible, false);
    assert.match(result.reason, /Gacha deck/i);
  });

  it('allows a Gacha deck in a Standard lobby when the opt-in is true', () => {
    const config = createLobbyConfig('STANDARD');
    config.allowGachaDecksInStandard = true;
    assert.equal(lobbyDeckEligibility(config, gachaDeck).eligible, true);
  });

  it('allows a Standard deck in a Standard lobby and blocks one in a Gacha lobby', () => {
    const std = createLobbyConfig('STANDARD');
    assert.equal(lobbyDeckEligibility(std, standardDeck).eligible, true);
    assert.equal(lobbyDeckEligibility(createLobbyConfig('GACHA'), standardDeck).eligible, false);
  });
});
