import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AVATAR_PRESETS, getAvatarPreset } from './avatarPresets.ts';

const EXPECTED_IDS = ['duelist', 'fire', 'water', 'nature', 'light', 'darkness', 'crown'];

describe('avatar presets', () => {
  it('exports exactly the seven presets in spec order', () => {
    assert.deepEqual(
      AVATAR_PRESETS.map((p) => p.id),
      EXPECTED_IDS
    );
  });

  it('every preset carries a label, an icon, and non-empty class strings', () => {
    for (const preset of AVATAR_PRESETS) {
      assert.equal(typeof preset.label, 'string');
      assert.ok(preset.label.length > 0, `preset ${preset.id} needs a label`);
      assert.ok(preset.icon != null, `preset ${preset.id} needs an icon`);
      assert.equal(typeof preset.circleClasses, 'string');
      assert.ok(preset.circleClasses.length > 0, `preset ${preset.id} needs circleClasses`);
      assert.equal(typeof preset.ringClasses, 'string');
      assert.ok(preset.ringClasses.length > 0, `preset ${preset.id} needs ringClasses`);
    }
  });

  it('getAvatarPreset resolves every known id to itself', () => {
    for (const id of EXPECTED_IDS) {
      assert.equal(getAvatarPreset(id).id, id);
    }
  });

  it('getAvatarPreset falls back to duelist for unknown, null, and undefined ids', () => {
    assert.equal(getAvatarPreset('nope').id, 'duelist');
    assert.equal(getAvatarPreset('').id, 'duelist');
    assert.equal(getAvatarPreset(null).id, 'duelist');
    assert.equal(getAvatarPreset(undefined).id, 'duelist');
  });
});