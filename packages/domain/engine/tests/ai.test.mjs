import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeGame } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { CARD_LIST } from '../../data/cardLoader.ts';

function findCard(name) {
  const card = CARD_LIST.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (!card) throw new Error(`Card not found in cardLoader: ${name}`);
  return card;
}

function createTestDeck(id, name, card) {
  return {
    id,
    name,
    items: [{ card, count: 40 }],
    updatedAt: Date.now()
  };
}

test('AI Player Step Engine', async (t) => {
  const vorg = findCard('Immortal Baron, Vorg');
  const deck1 = createTestDeck('deck1', 'Fire Beatdown', vorg);
  const deck2 = createTestDeck('deck2', 'Fire Beatdown 2', vorg);

  await t.test('generates valid first turn action (charge mana) for AI', () => {
    const initialState = initializeGame(deck1, deck2, 'opponent', {
      shuffle: false
    });

    assert.equal(initialState.activePlayer, 'opponent');
    assert.equal(initialState.phase, 'MANA_CHARGE');

    const action = getAiAction(initialState, 'opponent');
    assert.ok(action, 'AI should propose an action');
    assert.equal(action.type, 'CHARGE_MANA');

    const nextState = step(initialState, action);
    assert.equal(nextState.players.opponent.manaZone.length, 1);
    assert.equal(nextState.players.opponent.manaChargedThisTurn, true);

    const passAction = getAiAction(nextState, 'opponent');
    assert.ok(passAction);
    assert.equal(passAction.type, 'PASS_PHASE');

    const mainState = step(nextState, passAction);
    assert.equal(mainState.phase, 'MAIN');
  });

  await t.test('can run multiple turns of AI self-play without errors', () => {
    let state = initializeGame(deck1, deck2, 'player', {
      shuffle: false
    });

    let moves = 0;
    while (state.winner === null && moves < 40) {
      const active = state.activePlayer;
      const action = getAiAction(state, active);
      if (!action) {
        break;
      }
      state = step(state, action);
      moves++;
    }

    assert.ok(moves > 5, 'AI should make multiple progressive moves');
  });

  await t.test('AI chooses Slayer blocker to trade with high-threat attacker (>= 4000 power)', () => {
    const gigagriff = findCard('Gigagriff');
    const armoredBlaster = findCard('Armored Blaster Valdios');
    const vorg = findCard('Immortal Baron, Vorg');
    const deck1 = createTestDeck('deck1', 'Fire Beatdown', vorg);
    const deck2 = createTestDeck('deck2', 'Fire Beatdown 2', vorg);

    let state = initializeGame(deck1, deck2, 'player', { shuffle: false });
    state.players.player.battleZone = [
      {
        instanceId: 'att-1',
        card: armoredBlaster,
        owner: 'player',
        isTapped: true,
        summonedTurn: 1,
        powerModifier: 0
      }
    ];
    state.players.opponent.battleZone = [
      {
        instanceId: 'blk-1',
        card: gigagriff,
        owner: 'opponent',
        isTapped: false,
        summonedTurn: 1,
        powerModifier: 0
      }
    ];

    state.phase = 'ATTACK';
    state.combatState = {
      attackerId: 'att-1',
      target: { type: 'shield', index: 0 },
      blockerId: null,
      stage: 'BLOCK'
    };
    state.pendingInteraction = {
      type: 'BLOCK_DECLARATION',
      defendingPlayer: 'opponent',
      attackerId: 'att-1',
      validBlockerIds: ['blk-1']
    };

    const action = getAiAction(state, 'opponent');
    assert.ok(action, 'AI should return an action');
    assert.equal(action.type, 'DECLARE_BLOCK');
    assert.equal(action.blockerId, 'blk-1', 'AI should declare block using Slayer blocker to trade with 6000 threat');
  });

  await t.test('barrel export web/src/engine/index.ts exports effect utilities', async () => {
    const engine = await import('../index.ts');
    assert.equal(typeof engine.triggerAttack, 'function');
    assert.equal(typeof engine.triggerCIP, 'function');
    assert.equal(typeof engine.triggerDestroyed, 'function');
    assert.equal(typeof engine.hasCreatureSlayer, 'function');
    assert.equal(typeof engine.hasCreatureBlocker, 'function');
    assert.equal(typeof engine.getSurvivorSharedAbilities, 'function');
  });

  await t.test('#39 AI does not charge away its last card in hand when passing mana phase is legal', () => {
    const vorgCard = findCard('Immortal Baron, Vorg');
    let state = initializeGame(deck1, deck2, 'opponent', { shuffle: false });
    state.players.opponent.hand = [
      { instanceId: 'opp-only-1', card: vorgCard, owner: 'opponent' }
    ];
    state.players.opponent.manaZone = [
      { instanceId: 'opp-m1', card: vorgCard, isTapped: false },
      { instanceId: 'opp-m2', card: vorgCard, isTapped: false }
    ];

    const action = getAiAction(state, 'opponent');
    assert.equal(action?.type, 'PASS_PHASE', 'AI with 1 card in hand must not throw it into mana');
  });

  await t.test('#39 AI does not suicide non-mandatory Blocker into stronger tapped creature', () => {
    const laUra = findCard('La Ura Giga, Sky Guardian'); // 2000 Blocker, cantAttackPlayers
    const bolshack = findCard('Bolshack Dragon'); // 6000
    const braidClaw = findCard('Deadly Fighter Braid Claw'); // 1000 mandatory attacker
    let state = initializeGame(deck1, deck2, 'opponent', { shuffle: false });
    state.phase = 'ATTACK';
    state.players.opponent.battleZone = [
      {
        instanceId: 'ai-blocker',
        card: laUra,
        owner: 'opponent',
        isTapped: false,
        summonedTurn: 0,
        powerModifier: 0
      }
    ];
    state.players.player.battleZone = [
      {
        instanceId: 'opp-dragon',
        card: bolshack,
        owner: 'player',
        isTapped: true,
        summonedTurn: 0,
        powerModifier: 0
      }
    ];

    const blockerAction = getAiAction(state, 'opponent');
    assert.equal(
      blockerAction?.type,
      'END_TURN',
      'Non-mandatory Blocker must not suicide into stronger tapped creature'
    );

    // Forced blocker (e.g., Slime Veil / Infernal Command) still attacks tapped creature when legally forced
    state.players.opponent.battleZone = [
      {
        instanceId: 'ai-blocker-forced',
        card: laUra,
        owner: 'opponent',
        isTapped: false,
        summonedTurn: 0,
        powerModifier: 0,
        tempAttacksIfAble: true
      }
    ];
    const mandatoryAction = getAiAction(state, 'opponent');
    assert.equal(mandatoryAction?.type, 'DECLARE_ATTACK');
    assert.equal(mandatoryAction?.target?.type, 'creature');
  });
});
