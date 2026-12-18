import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { JwtService } from '../src/security/jwt.ts';
import { hashPassword, verifyPassword } from '../src/security/passwordHasher.ts';
import { Validation, ValidationError } from '../src/security/validation.ts';
import { StatsCalculator } from '../src/stats/statsCalculator.ts';
import { DuplicateUsernameError } from '../src/store/types.ts';
import { InMemoryDuelResultStore, InMemoryPlayerStore } from '../src/store/memoryStore.ts';

describe('JwtService parity', () => {
  const svc = new JwtService('test-secret-bytes');

  it('issue then verify round trips with 3 segments', () => {
    const token = svc.issue('player-1', 'deb');
    assert.equal(token.split('.').length, 3);
    assert.deepEqual(svc.verify(token), { playerId: 'player-1', username: 'deb' });
  });

  it('rejects tampered signature, wrong secret, expired tokens, and garbage', () => {
    const token = svc.issue('player-1', 'deb');
    const parts = token.split('.');
    const bad = `${parts[0]}.${parts[1]}.AAAA${parts[2].slice(4)}`;
    assert.equal(svc.verify(bad), null);
    assert.equal(svc.verify(`${token} x`), null);
    assert.equal(svc.verify(token.replaceAll('.', 'x')), null);

    const other = new JwtService('other-secret-bytes');
    assert.equal(other.verify(token), null);

    const expired = new JwtService('test-secret-bytes', -1);
    assert.equal(expired.verify(expired.issue('player-1', 'deb')), null);

    assert.equal(svc.verify(''), null);
    assert.equal(svc.verify('not.a.token'), null);
    assert.equal(svc.verify('a.b'), null);
    assert.equal(svc.verify('....'), null);
  });

  it('fromEnv generates working ephemeral secret when unset', () => {
    const svcFromEnv = JwtService.fromEnv(null, () => {});
    const tok = svcFromEnv.issue('x', 'y');
    assert.deepEqual(svcFromEnv.verify(tok), { playerId: 'x', username: 'y' });
  });
});

describe('PasswordHasher parity', () => {
  it('produces pbkdf2$sha256$<iter>$<salt>$<hash> format and verifies salted hashes', async () => {
    const hash = await hashPassword('s3cret-pass', 1000);
    const parts = hash.split('$');
    assert.equal(parts.length, 5);
    assert.equal(parts[0], 'pbkdf2');
    assert.equal(parts[1], 'sha256');
    assert.equal(parts[2], '1000');
    assert.ok(await verifyPassword('s3cret-pass', hash));
    assert.equal(await verifyPassword('S3cret-pass', hash), false);
    assert.equal(await verifyPassword('', hash), false);

    const hash2 = await hashPassword('s3cret-pass', 1000);
    assert.notEqual(hash, hash2);
  });

  it('verifies hashes produced by Kotlin PBKDF2WithHmacSHA256 format and rejects malformed hashes', async () => {
    const salt = Buffer.from('fixed-kotlin-salt');
    const digest = pbkdf2Sync('kotlin-pass-1', salt, 1000, 32, 'sha256');
    const kotlinFormat = `pbkdf2$sha256$1000$${salt.toString('base64')}$${digest.toString('base64')}`;
    assert.equal(await verifyPassword('kotlin-pass-1', kotlinFormat), true);
    assert.equal(await verifyPassword('wrong', kotlinFormat), false);

    assert.equal(await verifyPassword('x', 'garbage'), false);
    assert.equal(await verifyPassword('x', ''), false);
    assert.equal(await verifyPassword('x', 'pbkdf2$sha256$notanumber$c2FsdA==$aGFzaA=='), false);
    assert.equal(await verifyPassword('x', 'pbkdf2$md5$1000$c2FsdA==$aGFzaA=='), false);
  });
});

describe('Validation parity', () => {
  it('enforces username, password, displayName, avatarId, matchResult', () => {
    assert.equal(Validation.username('DeB'), 'deb');
    assert.equal(Validation.username('ABC_123'), 'abc_123');
    assert.throws(() => Validation.username('ab'), ValidationError);
    assert.throws(() => Validation.username('a'.repeat(33)), ValidationError);
    assert.throws(() => Validation.username('has space'), ValidationError);
    assert.throws(() => Validation.username('ünicode'), ValidationError);

    assert.equal(Validation.password('12345678'), '12345678');
    assert.throws(() => Validation.password('short1!'), ValidationError);
    assert.throws(() => Validation.password('a'.repeat(129)), ValidationError);

    assert.equal(Validation.displayName('  My Name  ', 'fallback'), 'My Name');
    assert.equal(Validation.displayName(null, 'fallback'), 'fallback');
    assert.equal(Validation.displayName('   ', 'fallback'), 'fallback');
    assert.throws(() => Validation.displayName('a'.repeat(33), 'fallback'), ValidationError);

    assert.equal(Validation.avatarId(null), 'duelist');
    assert.equal(Validation.avatarId(''), 'duelist');
    assert.equal(Validation.avatarId('crown'), 'crown');
    assert.throws(() => Validation.avatarId('nope'), ValidationError);

    assert.equal(Validation.matchResult('win'), 'win');
    assert.equal(Validation.matchResult('loss'), 'loss');
    assert.throws(() => Validation.matchResult('draw'), ValidationError);
  });
});

describe('StatsCalculator & InMemoryStore parity', () => {
  const base = Date.parse('2026-01-01T00:00:00Z');
  const rec = (playerId, result, civ, minutesAgo) => ({
    id: `r-${playerId}-${minutesAgo}-${result}-${Math.random()}`,
    playerId,
    result,
    playerDeckName: 'Deck A',
    opponentDeckName: 'Deck B',
    primaryCivilization: civ,
    turns: 3,
    playerShieldsLeft: 2,
    opponentShieldsLeft: 1,
    createdAt: new Date(base - minutesAgo * 60_000)
  });

  it('computes stats, tie-breaks favoriteCivilization lexicographically, and calculates streak', () => {
    assert.deepEqual(StatsCalculator.compute([]), {
      games: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      favoriteCivilization: null,
      favoriteDeck: null,
      currentStreak: 0
    });

    const stats = StatsCalculator.compute([
      rec('p1', 'win', 'Fire', 0),
      rec('p1', 'loss', 'Water', 1),
      rec('p1', 'win', 'Fire', 2)
    ]);
    assert.equal(stats.games, 3);
    assert.equal(stats.wins, 2);
    assert.equal(stats.losses, 1);
    assert.equal(stats.winRate, 0.667);
    assert.equal(stats.favoriteCivilization, 'Fire');
    assert.equal(stats.currentStreak, 1);

    const tie = StatsCalculator.compute([rec('p1', 'win', 'Fire', 0), rec('p1', 'win', 'Darkness', 1)]);
    assert.equal(tie.favoriteCivilization, 'Darkness');
    assert.equal(tie.currentStreak, 2);
  });

  it('enforces store uniqueness, ordering, deletion ownership, and rankings tie-breaks', async () => {
    const results = new InMemoryDuelResultStore();
    const players = new InMemoryPlayerStore(results);

    const p1 = await players.create('Deb', 'h1', 'Deb', 'duelist');
    assert.equal(p1.username, 'deb');
    assert.ok(await players.findByUsername('DEB'));
    await assert.rejects(() => players.create('DEB', 'h2', 'Other', 'fire'), DuplicateUsernameError);

    const p2 = await players.create('Rival', 'h1', 'Rival', 'fire');
    await players.create('Zero', 'h1', 'Zero', 'water');

    const newest = rec(p1.id, 'win', 'Fire', 0);
    const oldest = rec(p1.id, 'loss', 'Water', 10);
    await results.add(oldest);
    await results.add(newest);
    await results.add(rec(p2.id, 'win', 'Light', 1));
    await results.add(rec(p2.id, 'loss', 'Light', 2));

    const list = await results.allForPlayer(p1.id);
    assert.equal(list[0].id, newest.id);
    assert.equal(list[1].id, oldest.id);
    assert.equal(await results.delete(newest.id, p2.id), false);
    assert.equal(await results.delete(newest.id, p1.id), true);

    await results.add(rec(p1.id, 'win', 'Fire', 0));
    await results.add(rec(p1.id, 'win', 'Fire', 1));

    const rankings = await players.rankingCandidates(10);
    assert.deepEqual(
      rankings.map((r) => r.username),
      ['deb', 'rival']
    );
  });
});
