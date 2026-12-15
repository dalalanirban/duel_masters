import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeProfileStats } from './profileStats.ts';

describe('computeProfileStats', () => {
  it('derives total matches, W/L/D, win rate, and AI vs PvP breakdown from match history', () => {
    const history = [
      { profileId: 'u1', result: 'win', mode: 'AI', aiDifficulty: 'normal', turns: 8 },
      { profileId: 'u1', result: 'loss', mode: 'AI', aiDifficulty: 'master', turns: 12 },
      { profileId: 'u1', result: 'win', mode: 'PvP', aiDifficulty: null, turns: 6 },
      { profileId: 'u1', result: 'loss', mode: 'PvP', aiDifficulty: null, turns: 15 },
    ];
    const stats = computeProfileStats('u1', history);
    assert.equal(stats.totalMatches, 4);
    assert.equal(stats.wins, 2);
    assert.equal(stats.losses, 2);
    assert.equal(stats.draws, 0);
    assert.ok(Math.abs(stats.winRate - 0.5) < 1e-9);

    assert.equal(stats.ai.totalMatches, 2);
    assert.equal(stats.ai.wins, 1);
    assert.equal(stats.ai.losses, 1);
    assert.equal(stats.ai.draws, 0);

    assert.equal(stats.pvp.totalMatches, 2);
    assert.equal(stats.pvp.wins, 1);
    assert.equal(stats.pvp.losses, 1);
    assert.equal(stats.pvp.draws, 0);
  });

  it('returns a zeroed, safe profile when there is no match history', () => {
    const stats = computeProfileStats('u9', []);
    assert.equal(stats.totalMatches, 0);
    assert.equal(stats.wins, 0);
    assert.equal(stats.losses, 0);
    assert.equal(stats.draws, 0);
    assert.ok(Number.isFinite(stats.winRate));
    assert.equal(stats.ai.totalMatches, 0);
    assert.equal(stats.pvp.totalMatches, 0);
  });

  it('counts draws and guards the win rate division', () => {
    const history = [
      { profileId: 'u1', result: 'draw', mode: 'PvP', aiDifficulty: null, turns: 3 },
    ];
    const stats = computeProfileStats('u1', history);
    assert.equal(stats.draws, 1);
    assert.equal(stats.winRate, 0);
    assert.ok(Number.isFinite(stats.winRate));
  });
});
