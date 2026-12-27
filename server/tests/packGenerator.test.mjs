import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generatePack,
  RARITY_RATES,
  SET_IDS,
  PACK_CARD_COUNT,
  canOpenPackToday
} from '../src/model/packGenerator.ts';
import { MAX_DAILY_PACKS } from '../src/model/gachaTypes.ts';

// A deterministic RNG that cycles through 0..n-1 so tests can assert exact
// distribution and selection without randomness.
function cycle(min, max) {
  return min;
}

describe('generatePack — structure', () => {
  it('produces exactly PACK_CARD_COUNT cards', () => {
    const pack = generatePack('DM-01', { pick: cycle, now: () => '2026-12-18T00:00:00.000Z' });
    assert.equal(pack.totalCards, PACK_CARD_COUNT);
    assert.equal(pack.pulls.reduce((s, d) => s + d.quantity, 0), PACK_CARD_COUNT);
    assert.ok(pack.openedAt);
    assert.ok(pack.packId);
  });

  it('only contains cards from the chosen set', () => {
    const pack = generatePack('DM-07', { pick: cycle });
    for (const pull of pack.pulls) {
      assert.ok(pull.cardId.startsWith('DM07'));
    }
  });

  it('accepts every set id DM-01..DM-12', () => {
    for (const setId of SET_IDS) {
      const pack = generatePack(setId, { pick: cycle });
      assert.equal(pack.totalCards, PACK_CARD_COUNT);
    }
  });
});

describe('generatePack — rarity distribution', () => {
  it('weights pulls according to RARITY_RATES over many draws', () => {
    const counts = {
      Common: 0,
      Uncommon: 0,
      Rare: 0,
      'Very Rare': 0,
      'Super Rare': 0
    };
    const draws = 20000;
    // Deterministic pseudo-random spread across the weight total.
    let seed = 1;
    const pick = (_min, max) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % (max + 1);
    };

    for (let i = 0; i < draws; i += 1) {
      const pack = generatePack('DM-01', { pick });
      for (const drop of pack.pulls) {
        counts[drop.rarity] += drop.quantity;
      }
    }

    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    assert.equal(total, draws * PACK_CARD_COUNT);

    const pct = (n) => (n / total) * 100;
    // Allow generous tolerance for a weighted sample.
    assert.ok(Math.abs(pct(counts.Common) - RARITY_RATES.Common) < 2, `Common ${pct(counts.Common)}`);
    assert.ok(Math.abs(pct(counts.Uncommon) - RARITY_RATES.Uncommon) < 2, `Uncommon ${pct(counts.Uncommon)}`);
    assert.ok(Math.abs(pct(counts.Rare) - RARITY_RATES.Rare) < 2, `Rare ${pct(counts.Rare)}`);
    assert.ok(Math.abs(pct(counts['Very Rare']) - RARITY_RATES['Very Rare']) < 2, `Very Rare ${pct(counts['Very Rare'])}`);
    assert.ok(Math.abs(pct(counts['Super Rare']) - RARITY_RATES['Super Rare']) < 2, `Super Rare ${pct(counts['Super Rare'])}`);
  });

  it('RARITY_RATES sum to 100', () => {
    const total = Object.values(RARITY_RATES).reduce((a, b) => a + b, 0);
    assert.equal(total, 100);
  });
});

describe('canOpenPackToday — daily allowance', () => {
  it('allows opening when under the daily cap for the current day', () => {
    assert.equal(canOpenPackToday({ dailyPacksUsed: 0, lastPackDate: '2026-12-18' }, '2026-12-18'), true);
    assert.equal(canOpenPackToday({ dailyPacksUsed: 1, lastPackDate: '2026-12-18' }, '2026-12-18'), true);
  });

  it('blocks opening once the daily cap is reached', () => {
    assert.equal(
      canOpenPackToday({ dailyPacksUsed: MAX_DAILY_PACKS, lastPackDate: '2026-12-18' }, '2026-12-18'),
      false
    );
  });

  it('resets the counter when the day rolls over', () => {
    assert.equal(canOpenPackToday({ dailyPacksUsed: 2, lastPackDate: '2026-12-17' }, '2026-12-18'), true);
  });
});
