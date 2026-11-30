import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeGame } from '../state.ts';
import { getAiAction } from '../ai.ts';
import { buildOpponentModel } from '../opponentModel.ts';
import { CARD_LIST } from '../../data/cardLoader.ts';

function findCard(name) {
  const card = CARD_LIST.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (!card) throw new Error(`Card not found in cardLoader: ${name}`);
  return card;
}

function createTestDeck(id, name, card) {
  return { id, name, items: [{ card, count: 40 }], updatedAt: Date.now() };
}

function creature(instanceId, card, owner, opts = {}) {
  return {
    instanceId,
    card,
    owner,
    isTapped: opts.isTapped ?? false,
    summonedTurn: opts.summonedTurn ?? 1,
    powerModifier: 0
  };
}

function manaInstance(card) {
  return {
    instanceId: 'm-' + Math.random().toString(36).slice(2),
    card,
    isTapped: false,
    isSpent: false
  };
}

function shields(unbrokenCount) {
  const placeholder = findCard('Immortal Baron, Vorg');
  const out = [];
  for (let i = 0; i < 5; i++) {
    out.push({ id: 'sh' + i, shieldId: 'sh' + i, card: placeholder, isBroken: i >= unbrokenCount });
  }
  return out;
}

test('AI difficulty behavior', async (t) => {
  const lok = findCard('Lok, Vizier of Hunting'); // 4000
  const miele = findCard('Miele, Vizier of Lightning'); // 1000
  const emerald = findCard('Emerald Grass'); // 3000
  const deck = createTestDeck('d', 'D', lok);

  await t.test('no-arg getAiAction equals Challenging (regression)', () => {
    let state = initializeGame(deck, deck, 'opponent', { shuffle: false });
    state.turn = 10;
    const noArg = getAiAction(state, 'opponent');
    const challenging = getAiAction(state, 'opponent', 'challenging');
    assert.deepEqual(noArg, challenging, 'default difficulty must be Challenging');
  });

  await t.test('Beginner declines a winning block', () => {
    let state = initializeGame(deck, deck, 'player', { shuffle: false });
    state.turn = 10;
    state.players.opponent.battleZone = [creature('blk', lok, 'opponent')];
    state.players.player.battleZone = [creature('att', miele, 'player')];
    state.phase = 'ATTACK';
    state.activePlayer = 'player';
    state.pendingInteraction = {
      type: 'BLOCK_DECLARATION',
      defendingPlayer: 'opponent',
      attackerId: 'att',
      validBlockerIds: ['blk']
    };

    // Challenging/Insane block with the winning blocker.
    const smart = getAiAction(state, 'opponent', 'challenging');
    assert.equal(smart.type, 'DECLARE_BLOCK');
    assert.equal(smart.blockerId, 'blk');
    const insane = getAiAction(state, 'opponent', 'insane');
    assert.equal(insane.blockerId, 'blk');

    // Beginner (smartBlocking=false) declines even a winning block.
    const beginner = getAiAction(state, 'opponent', 'beginner');
    assert.equal(beginner.type, 'DECLARE_BLOCK');
    assert.equal(beginner.blockerId, null);
  });

  await t.test('Insane attacks the highest-power beatable creature', () => {
    let state = initializeGame(deck, deck, 'player', { shuffle: false });
    state.turn = 10;
    state.activePlayer = 'opponent';
    state.phase = 'ATTACK';
    state.players.opponent.battleZone = [creature('lok', lok, 'opponent')];
    // Two beatable (tapped) creatures of different power; opponent is NOT a hoarder (2 creatures).
    state.players.player.battleZone = [
      creature('miele', miele, 'player', { isTapped: true }),
      creature('emerald', emerald, 'player', { isTapped: true })
    ];
    state.players.player.shields = shields(1);
    state.players.player.manaZone = [];

    const insane = getAiAction(state, 'opponent', 'insane');
    assert.equal(insane.type, 'DECLARE_ATTACK');
    assert.equal(insane.attackerInstanceId, 'lok');
    assert.equal(insane.target.type, 'creature');
    assert.equal(insane.target.instanceId, 'emerald', 'Insane should pick the highest-power (3000) target');
  });

  await t.test('opponent model infers hoarder and aggressive profiles', () => {
    // Hoarder: lots of unspent mana, few creatures.
    let hoarder = initializeGame(deck, deck, 'player', { shuffle: false });
    hoarder.turn = 10;
    hoarder.players.player.battleZone = [creature('one', miele, 'player')];
    hoarder.players.player.manaZone = [
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok)
    ];
    const hModel = buildOpponentModel(hoarder, 'opponent');
    assert.equal(hModel.removalThreat, true, 'high unspent mana + 1 creature => removal threat');

    // Aggressive: few shields, big board.
    let aggressive = initializeGame(deck, deck, 'player', { shuffle: false });
    aggressive.turn = 10;
    aggressive.players.player.battleZone = [
      creature('a', lok, 'player'),
      creature('b', emerald, 'player')
    ];
    aggressive.players.player.shields = shields(2);
    aggressive.players.player.manaZone = [];
    const aModel = buildOpponentModel(aggressive, 'opponent');
    assert.equal(aModel.aggressive, true, 'low shields + big board => aggressive');
  });

  await t.test('Insane adapts: prefers shields over over-extending into a hoarder', () => {
    let state = initializeGame(deck, deck, 'player', { shuffle: false });
    state.turn = 10;
    state.activePlayer = 'opponent';
    state.phase = 'ATTACK';
    state.players.opponent.battleZone = [creature('lok', lok, 'opponent')];
    // One beatable (tapped) creature + one unbroken shield; defender hoards mana (removal threat).
    state.players.player.battleZone = [creature('miele', miele, 'player', { isTapped: true })];
    state.players.player.shields = shields(1);
    state.players.player.manaZone = [
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok),
      manaInstance(lok)
    ];

    // Non-adaptive (Challenging) attacks the beatable creature.
    const challenging = getAiAction(state, 'opponent', 'challenging');
    assert.equal(challenging.target.type, 'creature', 'Challenging takes the clean creature kill');

    // Adaptive (Insane) conserves board by hitting the shield instead.
    const insane = getAiAction(state, 'opponent', 'insane');
    assert.equal(insane.target.type, 'shield', 'Insane avoids over-extending into a hoarder');
  });
});
