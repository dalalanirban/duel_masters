import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePullCounts,
  getStarterDeckLabel,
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
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 0 }, baseProfile.lastPackDate), 2);
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 1 }, baseProfile.lastPackDate), 1);
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 2 }, baseProfile.lastPackDate), 0);
    // Server rejects >2/day; guard against a stale profile reporting over-use.
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 5 }, baseProfile.lastPackDate), 0);
  });

  it('resets the daily window when lastPackDate is a previous day', () => {
    // A persisted `dailyPacksUsed` from a prior day must not carry over.
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 2 }, '2026-12-22'), 2);
    assert.equal(computeRemainingDailyPacks({ ...baseProfile, dailyPacksUsed: 0 }, ''), 2);
    assert.equal(isPackOpenDisabled({ ...baseProfile, dailyPacksUsed: 2 }, '2026-12-22'), false);
    // Same day, cap exhausted → still disabled.
    assert.equal(isPackOpenDisabled({ ...baseProfile, dailyPacksUsed: 2 }, baseProfile.lastPackDate), true);
  });

  it('disables the pack opener when no packs remain', () => {
    assert.equal(isPackOpenDisabled({ ...baseProfile, dailyPacksUsed: 0 }, baseProfile.lastPackDate), false);
    assert.equal(isPackOpenDisabled({ ...baseProfile, dailyPacksUsed: 2 }, baseProfile.lastPackDate), true);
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

  it('maps starter deck ids to their canonical display names', () => {
    assert.equal(getStarterDeckLabel('preset-shobu-beatdown'), "Shobu's Fire/Nature Beatdown");
    assert.equal(getStarterDeckLabel('preset-hakuoh-stall'), "Hakuoh's Light/Water Guardian Stall");
    assert.equal(getStarterDeckLabel('preset-soul-phoenix-ramp'), 'Soul Phoenix Fire/Nature Ramp');
    assert.equal(getStarterDeckLabel('preset-custom-alpha'), 'Custom Alpha');
  });

  it('treats a missing pulls array as empty', () => {
    assert.deepEqual(computePullCounts({}), []);
  });
});
