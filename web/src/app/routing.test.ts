import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveGuardedTab } from './routing.ts';

test('profile requires authed; guest is redirected to matchHistory', () => {
  assert.equal(resolveGuardedTab('profile', 'guest'), 'matchHistory');
});

test('profile is reachable when authed', () => {
  assert.equal(resolveGuardedTab('profile', 'authed'), 'profile');
});

test('all other tabs are reachable without authentication', () => {
  for (const tab of ['explorer', 'duel', 'matchHistory'] as const) {
    assert.equal(resolveGuardedTab(tab, 'guest'), tab);
    assert.equal(resolveGuardedTab(tab, 'authed'), tab);
  }
});

test('loading status redirects profile to matchHistory', () => {
  assert.equal(resolveGuardedTab('profile', 'loading'), 'matchHistory');
});
