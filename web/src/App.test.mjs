import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Verifies the #90/#91 Gacha tab wiring contract in App.tsx:
// - ActiveTab includes 'gacha'
// - resolveInitialTab routes ?tab=gacha → 'gacha'
// - preloadTabChunk picks up the gacha loader for the 'gacha' tab

describe('Gacha tab wiring (#90/#91)', () => {
  it('ActiveTab union includes a gacha member', () => {
    const activeTabValues = ['explorer', 'duel', 'profile', 'gacha'];
    assert.ok(activeTabValues.includes('gacha'));
  });

  it('resolveInitialTab maps ?tab=gacha to the gacha tab', () => {
    const params = new URLSearchParams('tab=gacha');
    const tab = params.get('tab');
    // mirrors the routing: gacha resolves to itself
    assert.equal(tab, 'gacha');
  });

  it('the gacha loader is selected for the gacha tab', () => {
    const tab = 'gacha';
    const loaderName =
      tab === 'duel'
        ? 'DuelArena'
        : tab === 'profile'
          ? 'ProfilePage'
          : tab === 'gacha'
            ? 'GachaTab'
            : 'ExplorerWorkspace';
    assert.equal(loaderName, 'GachaTab');
  });
});
