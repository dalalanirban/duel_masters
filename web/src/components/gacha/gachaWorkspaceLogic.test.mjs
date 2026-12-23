import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePullCounts,
  isPackOpenDisabled,
  isStarterPromptVisible,
  computeRemainingDailyPacks,
  MAX_DAILY_PACKS,
  STARTER_PACK_COUNT
} from './gachaWorkspaceLogic.ts';

const baseProfile = {
  activeMode: 'GACHA',
  starterBonusClaimed: false,
  dailyPacksUsed: 0,
  lastPackDate: '2026-12-21'
};

describe('gachaWorkspaceLogic', () => {
  it('exposes the server daily cap and starter pack count', () => {
    assert.equal(MAX_DAILY_PACKS, 2);
    assert.equal(STARTER_PACK_COUNT, 10);
  });

  it('shows the starter prompt only before the bonus is claimed', () => {
    assert.equal(isStarterPromptVisible({ ...baseProfile, starterBonusClaimed: false }), true);
    assert.equal(isStarterPromptVisible({ ...baseProfile, starterBonusClaimed: true }), false);
  });

  it('computes remaining daily packs, clamped at 0', () => {
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 0 }), 2);
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 1 }), 1);
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 2 }), 0);
    // Server rejects >2/day; guard against a stale profile reporting over-use.
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 5 }), 0);
  });

  it('disables the pack opener when no packs remain', () => {
    assert.equal(isPackOpenDisabled({ ...baseProfile, dailyPacksUsed: 0 }), false);
    assert.equal(isPackOpenDisabled({ ...baseProfile, dailyPacksUsed: 2 }), true);
  });

  it('maps a pack result to pull counts, preserving order', () => {
    const result = {
      pulls: [
        { cardId: 'DM-01-001', quantity: 1 },
        { cardId: 'DM-01-002', quantity: 3 }
      ]
    };
    assert.deepEqual(computePullCounts(result), [
      { cardId: 'DM-01-001', quantity: 1 },
      { cardId: 'DM-01-002', quantity: 3 }
    ]);
  });

  it('treats a missing pulls array as empty', () => {
    assert.deepEqual(computePullCounts({}), []);
  });
});
