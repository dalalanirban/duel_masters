import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { switchMode } from './deckStorage.ts';

describe('switchMode', () => {
  it('flips GACHA to STANDARD', () => {
    assert.equal(switchMode('GACHA'), 'STANDARD');
  });

  it('flips STANDARD to GACHA', () => {
    assert.equal(switchMode('STANDARD'), 'GACHA');
  });

  it('is idempotent across two toggles', () => {
    assert.equal(switchMode(switchMode('GACHA')), 'GACHA');
    assert.equal(switchMode(switchMode('STANDARD')), 'STANDARD');
  });

  it('does not mutate the input mode', () => {
    const original = 'GACHA';
    switchMode(original);
    assert.equal(original, 'GACHA');
  });
});
