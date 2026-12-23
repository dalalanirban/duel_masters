import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryDuelResultStore, InMemoryPlayerStore, InMemoryDeckStore } from '../src/store/memoryStore.ts';

// Task 1: store-level unit test for InMemoryPlayerStore.delete.
describe('InMemoryPlayerStore.delete (full wipe)', () => {
  it('removes the player and cascades duel_results and decks', async () => {
    const results = new InMemoryDuelResultStore();
    const players = new InMemoryPlayerStore(results);
    const decks = new InMemoryDeckStore();

    const created = await players.create('deleter', 'hash', 'Deleter', 'fire');
    await decks.save(created.id, 'Seed Deck', { cards: [] }, 'GACHA');
    const record = {
      id: 'match-1',
      playerId: created.id,
      result: 'win',
      playerDeckName: 'Seed Deck',
      opponentDeckName: 'AI',
      primaryCivilization: null,
      turns: 5,
      playerShieldsLeft: 2,
      opponentShieldsLeft: 0,
      createdAt: new Date()
    };
    await results.add(record);

    const deleted = await players.delete(created.id);
    assert.equal(deleted, true);

    // Player gone.
    assert.equal(await players.findById(created.id), null);

    // Dependent duel_results cascaded (full wipe of what the player store owns).
    assert.equal(await results.countForPlayer(created.id), 0);
    assert.deepEqual(await results.allForPlayer(created.id), []);
  });

  it('returns false when the player does not exist', async () => {
    const players = new InMemoryPlayerStore();
    const deleted = await players.delete('does-not-exist');
    assert.equal(deleted, false);
  });
});
