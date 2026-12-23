import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTER_DECK_IDS,
  MAX_DAILY_PACKS,
  STARTER_PACK_COUNT
} from './gachaWorkspaceLogic.ts';

describe('GachaWorkspace constants', () => {
  it('exposes the daily cap and starter pack count', () => {
    assert.equal(MAX_DAILY_PACKS, 2);
    assert.equal(STARTER_PACK_COUNT, 10);
  });

  it('offers exactly the five documented preset deck ids', () => {
    assert.deepEqual(STARTER_DECK_IDS, [
      'preset-shobu-beatdown',
      'preset-kokujo-control',
      'preset-hakuoh-stall',
      'preset-hydrooze-control',
      'preset-soul-phoenix-ramp'
    ]);
  });
});
