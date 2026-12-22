import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { step } from '../../../../packages/domain/engine/reducer.ts';
import { initializeGame, createCardInstance } from '../../../../packages/domain/engine/state.ts';
import { CARD_MAP } from '../../../../packages/domain/data/cardLoader.ts';
import { compilePresentationBeats } from '../compilePresentationBeats.ts';

function createDeckFromCard(cardId, count = 40) {
  const card = CARD_MAP.get(cardId);
  assert.ok(card, `Card ${cardId} should exist`);
  return {
    id: `deck-${cardId}`,
    name: `Test ${card.name}`,
    items: [{ card, count }]
  };
}

function makeBaseState() {
  const d1 = createDeckFromCard('DM01-091'); // Burning Mane (Nature 2-drop, 2000)
  const d2 = createDeckFromCard('DM01-009'); // La Ura Giga, Sky Guardian (Light 1-drop, 2000 Blocker)
  return initializeGame(d1, d2, 'player', { shuffle: false, interactiveHuman: true });
}

describe('Async Presentation Beat Compiler', () => {
  it('returns 0 blocking beats for TOGGLE_MANA_TAP and UNDO_CHARGE_MANA (0ms latency)', () => {
    let state = makeBaseState();
    const manaTarget = state.players.player.hand[0];
    state = step(state, { type: 'CHARGE_MANA', player: 'player', cardInstanceId: manaTarget.instanceId });

    const toggleAction = { type: 'TOGGLE_MANA_TAP', player: 'player', cardInstanceId: manaTarget.instanceId, forceTapped: true };
    const afterToggle = step(state, toggleAction);
    assert.equal(compilePresentationBeats(state, toggleAction, afterToggle).length, 0);

    const undoAction = { type: 'UNDO_CHARGE_MANA', player: 'player' };
    const afterUndo = step(afterToggle, undoAction);
    assert.equal(compilePresentationBeats(afterToggle, undoAction, afterUndo).length, 0);
  });

  it('compiles CHARGE_MANA beat cleanly with card civilizations', () => {
    const state = makeBaseState();
    const cardInst = state.players.player.hand[0];
    const action = { type: 'CHARGE_MANA', player: 'player', cardInstanceId: cardInst.instanceId };
    const next = step(state, action);

    const beats = compilePresentationBeats(state, action, next);
    assert.equal(beats.length, 1);
    assert.equal(beats[0].event.type, 'CHARGE_MANA');
    assert.deepEqual(beats[0].event.civilizations, cardInst.card.civilizations);
    assert.equal(beats[0].displayState.players.player.manaZone.length, 1);
  });

  it('compiles first-class CAST_SPELL -> CREATURE_DESTROYED holding targets visible during CAST_SPELL beat', () => {
    const base = makeBaseState();
    const terrorPit = CARD_MAP.get('DM01-088'); // Terror Pit (Darkness Spell: Destroy 1 creature)
    const darkMana = CARD_MAP.get('DM01-074');
    const blocker = createCardInstance(CARD_MAP.get('DM01-009'), 'opponent', 'opp-blocker-1');
    const pitInst = createCardInstance(terrorPit, 'player', 'p-pit-1');

    const prev = {
      ...base,
      phase: 'MAIN',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          hand: [pitInst],
          manaZone: Array.from({ length: 6 }, (_, i) => ({
            instanceId: `p-mana-${i}`,
            card: darkMana,
            isTapped: false
          }))
        },
        opponent: {
          ...base.players.opponent,
          battleZone: [blocker]
        }
      }
    };

    const action = {
      type: 'CAST_SPELL',
      player: 'player',
      cardInstanceId: pitInst.instanceId,
      targets: [blocker.instanceId]
    };
    const next = step(prev, action);
    assert.equal(next.players.opponent.battleZone.length, 0);

    const beats = compilePresentationBeats(prev, action, next);
    assert.equal(beats[0].event.type, 'CAST_SPELL');
    // Crucial: opponent creature is STILL visible in BattleZone during the CAST_SPELL beat!
    assert.equal(beats[0].displayState.players.opponent.battleZone.length, 1);

    const destroyBeat = beats.find((b) => b.event.type === 'CREATURE_DESTROYED');
    assert.ok(destroyBeat, 'Expected a follow-up CREATURE_DESTROYED beat');
    // Still kept on board during dissolve animation beat, moves on next frame settlement
    assert.equal(destroyBeat.displayState.players.opponent.battleZone.length, 1);
  });

  it('splits 2-step combat cleanly: DECLARE_ATTACK stops at BLOCK without shield break, and DECLARE_BLOCK(null) breaks shields without duplicating DECLARE_ATTACK', () => {
    const base = makeBaseState();
    const attacker = { ...createCardInstance(CARD_MAP.get('DM01-091'), 'player', 'p-atk-1'), isTapped: false, summonedTurn: 0, powerModifier: 0 };
    const blocker = { ...createCardInstance(CARD_MAP.get('DM01-009'), 'opponent', 'o-blk-1'), isTapped: false, summonedTurn: 0, powerModifier: 0 };

    const prev = {
      ...base,
      phase: 'ATTACK',
      players: {
        ...base.players,
        player: { ...base.players.player, battleZone: [attacker] },
        opponent: { ...base.players.opponent, battleZone: [blocker] }
      }
    };

    const atkAction = { type: 'DECLARE_ATTACK', player: 'player', attackerInstanceId: attacker.instanceId, target: { type: 'shield', index: 0 } };
    const mid = step(prev, atkAction);
    assert.equal(mid.pendingInteraction?.type, 'BLOCK_DECLARATION');

    // Step 1: Attack declared while blocker exists -> ONLY DECLARE_ATTACK, pendingInteraction held null during beat
    const step1Beats = compilePresentationBeats(prev, atkAction, mid);
    assert.equal(step1Beats.length, 1);
    assert.equal(step1Beats[0].event.type, 'DECLARE_ATTACK');
    assert.equal(step1Beats[0].displayState.pendingInteraction, null);
    assert.equal(step1Beats[0].displayState.players.opponent.shields.length, 5);

    // Step 2: Opponent passes block -> MUST emit SHIELD_BROKEN WITHOUT repeating DECLARE_ATTACK
    const passBlockAction = { type: 'DECLARE_BLOCK', player: 'opponent', blockerId: null };
    const afterPass = step(mid, passBlockAction);
    const step2Beats = compilePresentationBeats(mid, passBlockAction, afterPass);

    assert.equal(step2Beats.some((b) => b.event.type === 'DECLARE_ATTACK'), false);
    assert.equal(step2Beats[0].event.type, 'SHIELD_BROKEN');
    // Intact shields still held in SHIELD_BROKEN beat snapshot so WebGL shatter plays over unbroken slot!
    assert.equal(step2Beats[0].displayState.players.opponent.shields.length, 5);
  });

  it('keeps opponent SHIELD_TRIGGER secret on DECLARE_ATTACK and reveals it only when activated; emits SHIELD_TRIGGER for player own shield (#55)', () => {
    const base = makeBaseState();
    const attacker = { ...createCardInstance(CARD_MAP.get('DM01-091'), 'player', 'p-atk-st'), isTapped: false, summonedTurn: 0, powerModifier: 0 };
    const holyAwe = CARD_MAP.get('DM01-006'); // Shield Trigger spell

    // 1. Player attacks opponent's face-down Shield Trigger -> NO cutIn/SHIELD_TRIGGER beat leaked before opponent activates!
    const prevOppShield = {
      ...base,
      phase: 'ATTACK',
      players: {
        ...base.players,
        player: { ...base.players.player, battleZone: [attacker] },
        opponent: {
          ...base.players.opponent,
          battleZone: [],
          shields: [
            { id: 'shield-st-0', shieldId: 'shield-st-0', card: holyAwe, isBroken: false }
          ]
        }
      }
    };

    const action = { type: 'DECLARE_ATTACK', player: 'player', attackerInstanceId: attacker.instanceId, target: { type: 'shield', index: 0 } };
    const next = step(prevOppShield, action);
    assert.equal(next.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');

    const beats = compilePresentationBeats(prevOppShield, action, next);
    assert.deepEqual(
      beats.map((b) => b.event.type),
      ['DECLARE_ATTACK', 'SHIELD_BROKEN']
    );
    assert.equal(beats[0].displayState.pendingInteraction, null);
    assert.equal(beats[1].displayState.pendingInteraction, null);

    // Declining opponent Shield Trigger leaks nothing
    const declineAction = { type: 'RESOLVE_SHIELD_TRIGGER', player: 'opponent', shieldId: 'shield-st-0', activate: false };
    const afterDecline = step(next, declineAction);
    const declineBeats = compilePresentationBeats(next, declineAction, afterDecline);
    assert.equal(declineBeats.some((b) => b.cutIn?.kind === 'SHIELD_TRIGGER'), false);

    // Activating opponent Shield Trigger reveals cutIn
    const activateAction = { type: 'RESOLVE_SHIELD_TRIGGER', player: 'opponent', shieldId: 'shield-st-0', activate: true };
    const afterActivate = step(next, activateAction);
    const activateBeats = compilePresentationBeats(next, activateAction, afterActivate);
    assert.equal(activateBeats[0].cutIn?.kind, 'SHIELD_TRIGGER');

    // 2. Opponent attacks player's own shield -> player sees their own SHIELD_TRIGGER immediately
    const oppAttacker = { ...createCardInstance(CARD_MAP.get('DM01-091'), 'opponent', 'o-atk-st'), isTapped: false, summonedTurn: 0, powerModifier: 0 };
    const prevPlayerShield = {
      ...base,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        ...base.players,
        opponent: { ...base.players.opponent, battleZone: [oppAttacker] },
        player: {
          ...base.players.player,
          battleZone: [],
          shields: [
            { id: 'p-shield-st-0', shieldId: 'p-shield-st-0', card: holyAwe, isBroken: false }
          ]
        }
      }
    };
    const oppAtkAction = { type: 'DECLARE_ATTACK', player: 'opponent', attackerInstanceId: oppAttacker.instanceId, target: { type: 'shield', index: 0 } };
    const nextPlayerShield = step(prevPlayerShield, oppAtkAction);
    const playerShieldBeats = compilePresentationBeats(prevPlayerShield, oppAtkAction, nextPlayerShield);
    assert.deepEqual(
      playerShieldBeats.map((b) => b.event.type),
      ['DECLARE_ATTACK', 'SHIELD_BROKEN', 'SHIELD_TRIGGER']
    );
    assert.equal(playerShieldBeats[2].cutIn?.kind, 'SHIELD_TRIGGER');
  });

  it('compiles EVOLVE beat holding bait visible and triggers BOSS_SUMMON cutIn for >= 6000 power summons', () => {
    const base = makeBaseState();
    const bossCard = [...CARD_MAP.values()].find((c) => c.type === 'Creature' && !c.isEvolution && (c.power ?? 0) >= 6000);
    assert.ok(bossCard, 'Need >= 6000 creature');
    const bossInst = createCardInstance(bossCard, 'player', 'p-boss');

    const prevBoss = {
      ...base,
      phase: 'MAIN',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          hand: [bossInst],
          manaZone: Array.from({ length: 10 }, (_, i) => ({
            instanceId: `mana-b-${i}`,
            card: bossCard,
            isTapped: false
          }))
        }
      }
    };
    const summonAction = { type: 'SUMMON_CREATURE', player: 'player', cardInstanceId: bossInst.instanceId };
    const nextBoss = step(prevBoss, summonAction);
    const bossBeats = compilePresentationBeats(prevBoss, summonAction, nextBoss);
    assert.equal(bossBeats[0].event.type, 'SUMMON_CREATURE');
    assert.equal(bossBeats[0].cutIn?.kind, 'BOSS_SUMMON');

    // Test Evolution creature keeping bait visible during EVOLVE beat
    const evoDef = [...CARD_MAP.values()].find(
      (c) => c.type === 'Evolution Creature' && !c.rulesText?.toLowerCase().includes('vortex evolution') && c.races?.length
    );
    assert.ok(evoDef, 'Need standard Evolution Creature');
    const validBaitCard = [...CARD_MAP.values()].find(
      (c) => c.type === 'Creature' && c.races?.some((r) => evoDef.races.includes(r))
    );
    assert.ok(validBaitCard, 'Need matching bait creature');
    const baitInst = { ...createCardInstance(validBaitCard, 'player', 'bait-evo'), isTapped: false, summonedTurn: 1, powerModifier: 0 };
    const evoInst = createCardInstance(evoDef, 'player', 'evo-card');

    const prevEvo = {
      ...base,
      phase: 'MAIN',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          hand: [evoInst],
          battleZone: [baitInst],
          manaZone: Array.from({ length: 10 }, (_, i) => ({
            instanceId: `mana-e-${i}`,
            card: evoDef,
            isTapped: false
          }))
        }
      }
    };
    const evoAction = { type: 'SUMMON_CREATURE', player: 'player', cardInstanceId: evoInst.instanceId, baitInstanceId: baitInst.instanceId };
    const nextEvo = step(prevEvo, evoAction);
    const evoBeats = compilePresentationBeats(prevEvo, evoAction, nextEvo);
    assert.equal(evoBeats[0].event.type, 'EVOLVE');
    assert.equal(evoBeats[0].cutIn?.kind, 'EVOLUTION');
    assert.equal(evoBeats[0].displayState.players.player.battleZone[0].instanceId, baitInst.instanceId);
  });

  it('#42 #54 emits SUMMON cutIn for non-boss creatures (<6000 power) and SPELL_CAST cutIn for spells on both sides', () => {
    const base = makeBaseState();
    const hulcus = CARD_MAP.get('DM01-023'); // Aqua Hulcus (2000 power Water creature)
    const spiralGate = CARD_MAP.get('DM01-040'); // Spiral Gate (Spell)
    const waterMana = CARD_MAP.get('DM01-023');

    // 1. Opponent summons non-boss (<6000 power) creature -> emits SUMMON cutIn with actor: 'opponent'
    const hulcusInst = createCardInstance(hulcus, 'opponent', 'o-hulcus');
    const oppPrev = {
      ...base,
      activePlayer: 'opponent',
      phase: 'MAIN',
      players: {
        ...base.players,
        opponent: {
          ...base.players.opponent,
          hand: [hulcusInst],
          manaZone: Array.from({ length: 4 }, (_, i) => ({
            instanceId: `om-${i}`,
            card: waterMana,
            isTapped: false
          }))
        }
      }
    };
    const summonAction = { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: hulcusInst.instanceId };
    const oppNext = step(oppPrev, summonAction);
    const summonBeats = compilePresentationBeats(oppPrev, summonAction, oppNext);
    assert.equal(summonBeats[0].event.type, 'SUMMON_CREATURE');
    assert.equal(summonBeats[0].cutIn?.kind, 'SUMMON');
    assert.equal(summonBeats[0].cutIn?.actor, 'opponent');
    assert.equal(summonBeats[0].cutIn?.card.id, hulcus.id);

    // 2. Opponent casts Spell -> emits SPELL_CAST cutIn with actor: 'opponent'
    const sgInst = createCardInstance(spiralGate, 'opponent', 'o-sg');
    const dummy = { ...createCardInstance(CARD_MAP.get('DM01-091'), 'player', 'p-dummy'), isTapped: false, summonedTurn: 0, powerModifier: 0 };
    const spellPrev = {
      ...base,
      activePlayer: 'opponent',
      phase: 'MAIN',
      players: {
        ...base.players,
        player: { ...base.players.player, battleZone: [dummy] },
        opponent: {
          ...base.players.opponent,
          hand: [sgInst],
          manaZone: Array.from({ length: 4 }, (_, i) => ({
            instanceId: `oms-${i}`,
            card: waterMana,
            isTapped: false
          }))
        }
      }
    };
    const castAction = { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: sgInst.instanceId, targets: [dummy.instanceId] };
    const spellNext = step(spellPrev, castAction);
    const spellBeats = compilePresentationBeats(spellPrev, castAction, spellNext);
    assert.equal(spellBeats[0].event.type, 'CAST_SPELL');
    assert.equal(spellBeats[0].cutIn?.kind, 'SPELL_CAST');
    assert.equal(spellBeats[0].cutIn?.actor, 'opponent');
    assert.equal(spellBeats[0].cutIn?.card.id, spiralGate.id);
  });
});
