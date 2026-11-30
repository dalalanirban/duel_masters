import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_DIFFICULTIES,
  getAiLevelConfig,
  shouldAiError
} from '../aiDifficulty.ts';

test('AI difficulty config', async (t) => {
  await t.test('Beginner has errorRate 1.0', () => {
    assert.equal(getAiLevelConfig('beginner').errorRate, 1.0);
  });

  await t.test('Challenging has errorRate 0.0', () => {
    assert.equal(getAiLevelConfig('challenging').errorRate, 0.0);
  });

  await t.test('Insane uses optimal combat depth', () => {
    assert.equal(getAiLevelConfig('insane').combatDepth, 'optimal');
  });

  await t.test('Easy does not activate tap abilities', () => {
    assert.equal(getAiLevelConfig('easy').activateTapAbilities, false);
  });

  await t.test('AI_DIFFICULTIES lists the four levels in order', () => {
    assert.equal(AI_DIFFICULTIES.length, 4);
    assert.deepEqual(
      AI_DIFFICULTIES.map((d) => d.id),
      ['beginner', 'easy', 'challenging', 'insane']
    );
    for (const level of AI_DIFFICULTIES) {
      assert.equal(typeof level.label, 'string');
      assert.equal(level.label.length > 0, true);
      assert.equal(typeof level.icon, 'string');
      assert.equal(level.icon.length > 0, true);
    }
  });

  await t.test('shouldAiError is deterministic at the extremes', () => {
    // Beginner always errors (errorRate 1.0).
    for (let i = 0; i < 50; i++) {
      assert.equal(shouldAiError('beginner'), true);
    }
    // Challenging never errors (errorRate 0.0).
    for (let i = 0; i < 50; i++) {
      assert.equal(shouldAiError('challenging'), false);
    }
  });
});
