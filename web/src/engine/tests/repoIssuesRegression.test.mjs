import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { canCastSpell } from '../spells.ts';
import { getCreatureEffectivePower } from '../continuous.ts';
import { breakOpponentShields, destroyCreature } from '../zones.ts';
import { triggerCIP } from '../triggers.ts';

function findCard(name) {
  const found = CARD_LIST.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new Error(`Card not found: ${name}`);
  return found;
}

function buildTestDeck(id, cards) {
  return {
    id,
    name: id,
    items: cards.slice(0, 10).map((card) => ({ card, count: 4 })),
    updatedAt: 1
  };
}

function makeCreature(card, owner, id, opts = {}) {
  return {
    ...createCardInstance(card, owner, id),
    isTapped: Boolean(opts.isTapped),
    summonedTurn: opts.summonedTurn ?? 1,
    powerModifier: opts.powerModifier ?? 0,
    evolvedOn: opts.evolvedOn
  };
}

function makeBaseState(interactiveHuman = true) {
  const deck = buildTestDeck('issues-deck', CARD_LIST.slice(0, 10));
  const state = initializeGame(deck, deck, 'player', { interactiveHuman, shuffle: false });
  return {
    ...state,
    turn: 5,
    phase: 'MAIN',
    players: {
      player: {
        ...state.players.player,
        battleZone: [],
        manaZone: [],
        hand: [],
        graveyard: []
      },
      opponent: {
        ...state.players.opponent,
        battleZone: [],
        manaZone: [],
        hand: [],
        graveyard: []
      }
    }
  };
}

describe('GitHub Issues Regression Suite (#18, #24, #25, #26, #27)', () => {
  it('#27 Iocant, the Oracle gains +2000 power while you control an Angel Command', () => {
    const iocant = findCard('Iocant, the Oracle');
    const urth = findCard('Urth, Purifying Elemental');
    const laUra = findCard('La Ura Giga, Sky Guardian');

    const s0 = makeBaseState(false);
    const iocantInst = makeCreature(iocant, 'player', 'p-iocant');
    const basePower = getCreatureEffectivePower(
      iocantInst,
      false,
      { ...s0.players.player, battleZone: [iocantInst] },
      s0.players.opponent,
      false,
      s0
    );
    assert.equal(basePower, 2000);

    // Non-Angel-Command Light Guardian should not grant bonus
    const withGuardian = makeCreature(laUra, 'player', 'p-giga');
    const guardianPower = getCreatureEffectivePower(
      iocantInst,
      false,
      { ...s0.players.player, battleZone: [iocantInst, withGuardian] },
      s0.players.opponent,
      false,
      s0
    );
    assert.equal(guardianPower, 2000);

    // Opponent Angel Command should not boost player's Iocant
    const oppAngel = makeCreature(urth, 'opponent', 'o-urth');
    const oppAngelPower = getCreatureEffectivePower(
      iocantInst,
      false,
      { ...s0.players.player, battleZone: [iocantInst] },
      { ...s0.players.opponent, battleZone: [oppAngel] },
      false,
      s0
    );
    assert.equal(oppAngelPower, 2000);

    // Friendly Angel Command boosts Iocant by +2000 (2000 -> 4000)
    const friendlyAngel = makeCreature(urth, 'player', 'p-urth');
    const boostedPower = getCreatureEffectivePower(
      iocantInst,
      false,
      { ...s0.players.player, battleZone: [iocantInst, friendlyAngel] },
      s0.players.opponent,
      false,
      s0
    );
    assert.equal(boostedPower, 4000);
  });

  it('#26 Alcadeias, Lord of Spirits blocks non-Light spells including Shield Trigger Spiral Gate', () => {
    const alcadeias = findCard('Alcadeias, Lord of Spirits');
    const spiralGate = findCard('Spiral Gate');
    const holyAwe = findCard('Holy Awe');
    const miraculousSnare = findCard('Miraculous Snare');
    const cosmicDarts = findCard('Cosmic Darts');
    const aquaHulcus = findCard('Aqua Hulcus');
    const aquaSurfer = findCard('Aqua Surfer');
    const base = makeBaseState(true);

    const alcadeiasInst = makeCreature(alcadeias, 'player', 'p-alcadeias');
    const waterMana = Array.from({ length: 6 }, (_, i) => ({
      instanceId: `w-mana-${i}`,
      card: aquaHulcus,
      isTapped: false
    }));
    const lightMana = Array.from({ length: 6 }, (_, i) => ({
      instanceId: `l-mana-${i}`,
      card: holyAwe,
      isTapped: false
    }));

    const state = {
      ...base,
      players: {
        player: {
          ...base.players.player,
          battleZone: [alcadeiasInst],
          manaZone: [...waterMana, ...lightMana]
        },
        opponent: {
          ...base.players.opponent,
          manaZone: [...waterMana, ...lightMana],
          shields: [
            { id: 'opp-sh-0', shieldId: 'opp-sh-0', card: spiralGate, isBroken: false },
            { id: 'opp-sh-1', shieldId: 'opp-sh-1', card: aquaSurfer, isBroken: false },
            { id: 'opp-sh-2', shieldId: 'opp-sh-2', card: holyAwe, isBroken: false }
          ]
        }
      }
    };

    // Main-phase hand spell checks (non-Light blocked; mono-Light and multi-civ Light allowed)
    assert.equal(canCastSpell(state, 'player', spiralGate).allowed, false);
    assert.equal(canCastSpell(state, 'opponent', spiralGate).allowed, false);
    assert.equal(canCastSpell(state, 'player', holyAwe).allowed, true);
    assert.equal(canCastSpell(state, 'opponent', holyAwe).allowed, true);
    assert.equal(canCastSpell(state, 'player', miraculousSnare).allowed, true);

    // AI breaking opponent's Spiral Gate shield while Alcadeias is in play must NOT allow Shield Trigger cast
    const afterSpiralBreak = breakOpponentShields(state, 'player', 1, {
      targetIndices: [0]
    });
    assert.equal(afterSpiralBreak.pendingInteraction, null);
    assert.ok(afterSpiralBreak.players.opponent.hand.some((c) => c.card.name === 'Spiral Gate'));
    assert.equal(alcadeiasInst.instanceId, afterSpiralBreak.players.player.battleZone[0].instanceId);

    // Creature Shield Triggers (Aqua Surfer) and Light Spell Shield Triggers (Holy Awe) STILL work!
    const afterSurferBreak = breakOpponentShields(state, 'player', 1, {
      targetIndices: [1]
    });
    assert.equal(afterSurferBreak.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
    assert.equal(afterSurferBreak.pendingInteraction?.triggers?.[0]?.card.name, 'Aqua Surfer');

    const afterHolyAweBreak = breakOpponentShields(state, 'player', 1, {
      targetIndices: [2]
    });
    assert.equal(afterHolyAweBreak.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
    assert.equal(afterHolyAweBreak.pendingInteraction?.triggers?.[0]?.card.name, 'Holy Awe');

    // Even if a queued SHIELD_TRIGGER_RESOLUTION already holds Spiral Gate while Alcadeias is present, AI declines & direct activation is refused cleanly
    const queuedState = {
      ...state,
      pendingInteraction: {
        type: 'SHIELD_TRIGGER_RESOLUTION',
        player: 'opponent',
        shieldCards: [{ instanceId: 'opp-sh-0', card: spiralGate, owner: 'opponent' }],
        triggers: [{ shieldId: 'opp-sh-0', card: spiralGate }]
      }
    };
    const aiResp = getAiAction(queuedState, 'opponent');
    assert.equal(aiResp?.type, 'RESOLVE_SHIELD_TRIGGER');
    assert.equal(aiResp?.activate, false);

    const forcedTrigger = step(queuedState, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-0',
      activate: true
    });
    assert.equal(forcedTrigger.players.player.battleZone.length, 1);
    assert.equal(forcedTrigger.pendingInteraction, null);

    // Free spell cast effect (Cosmic Darts) also refuses non-Light spells while Alcadeias is active
    const dartsState = {
      ...state,
      players: {
        ...state.players,
        opponent: {
          ...state.players.opponent,
          hand: [{ instanceId: 'op-darts', card: cosmicDarts, owner: 'opponent' }],
          shields: [{ id: 'op-dart-sh', shieldId: 'op-dart-sh', card: spiralGate, isBroken: false }]
        }
      }
    };
    const afterDarts = triggerCIP(dartsState, 'opponent', makeCreature(alcadeias, 'opponent', 'dummy'));
    void afterDarts;
    const freeCastBlocked = step(
      {
        ...dartsState,
        pendingInteraction: {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: spiralGate.id,
          abilityName: cosmicDarts.name,
          effectType: 'CAST_FREE_SPELL',
          freeSpellCard: spiralGate,
          freeSpellShieldId: 'op-dart-sh',
          prompt: 'Cast Spiral Gate?'
        }
      },
      { type: 'RESOLVE_OPTIONAL_CHOICE', player: 'player', accept: true }
    );
    assert.equal(freeCastBlocked.players.opponent.shields.length, 1);
  });

  it('#25 Jil Warka, Time Guardian prompts human player to choose up to 2 opponent creatures on death instead of auto-tapping', () => {
    const jilWarka = findCard('Jil Warka, Time Guardian');
    const hulcus = findCard('Aqua Hulcus');
    const giga = findCard('La Ura Giga, Sky Guardian');
    const urth = findCard('Urth, Purifying Elemental');

    const base = makeBaseState(true);
    const playerJil = makeCreature(jilWarka, 'player', 'p-jil');
    const oppA = makeCreature(hulcus, 'opponent', 'o-a', { isTapped: false });
    const oppB = makeCreature(giga, 'opponent', 'o-b', { isTapped: false });
    const oppC = makeCreature(urth, 'opponent', 'o-c', { isTapped: false });

    const state = {
      ...base,
      players: {
        player: { ...base.players.player, battleZone: [playerJil] },
        opponent: { ...base.players.opponent, battleZone: [oppA, oppB, oppC] }
      }
    };

    const afterDestroy = destroyCreature(state, playerJil.instanceId);
    assert.equal(afterDestroy.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(afterDestroy.pendingInteraction?.player, 'player');
    assert.equal(afterDestroy.pendingInteraction?.actionKind, 'PLAYER_TAP_OPP_BZ');
    assert.equal(afterDestroy.pendingInteraction?.minSelections, 0);
    assert.equal(afterDestroy.pendingInteraction?.maxSelections, 2);
    // Must not have auto-tapped anything before selection
    assert.equal(afterDestroy.players.opponent.battleZone.every((c) => !c.isTapped), true);

    // Player deliberately picks oppB and oppC (leaving oppA untouched)
    const afterChoice = step(afterDestroy, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: ['o-b', 'o-c']
    });
    assert.equal(afterChoice.pendingInteraction, null);
    assert.equal(afterChoice.players.opponent.battleZone.find((c) => c.instanceId === 'o-a')?.isTapped, false);
    assert.equal(afterChoice.players.opponent.battleZone.find((c) => c.instanceId === 'o-b')?.isTapped, true);
    assert.equal(afterChoice.players.opponent.battleZone.find((c) => c.instanceId === 'o-c')?.isTapped, true);

    // Also verify when Jil Warka blocks an opponent attacker on AI's turn and dies in battle
    const bolshack = findCard('Bolshack Dragon');
    const oppAtk = makeCreature(bolshack, 'opponent', 'o-atk', { summonedTurn: 1 });
    const combatState = {
      ...base,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [playerJil] },
        opponent: { ...base.players.opponent, battleZone: [oppAtk, oppA, oppB] }
      }
    };
    const afterAtk = step(combatState, {
      type: 'DECLARE_ATTACK',
      player: 'opponent',
      attackerId: 'o-atk',
      target: { type: 'shield', index: 0 }
    });
    const afterBlock = step(afterAtk, {
      type: 'DECLARE_BLOCK',
      player: 'player',
      blockerId: 'p-jil'
    });
    assert.equal(afterBlock.combatState, null);
    assert.equal(afterBlock.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(afterBlock.pendingInteraction?.player, 'player');
    assert.equal(afterBlock.pendingInteraction?.actionKind, 'PLAYER_TAP_OPP_BZ');
    assert.equal(afterBlock.players.opponent.battleZone.find((c) => c.instanceId === 'o-a')?.isTapped, false);
    const afterCombatChoice = step(afterBlock, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: ['o-a']
    });
    assert.equal(afterCombatChoice.pendingInteraction, null);
    assert.equal(afterCombatChoice.players.opponent.battleZone.find((c) => c.instanceId === 'o-a')?.isTapped, true);
    assert.equal(afterCombatChoice.players.opponent.battleZone.find((c) => c.instanceId === 'o-b')?.isTapped, false);
  });

  it('#18 Überdragon Bajula prompts human player to choose up to 2 opponent mana cards like Bolzard Dragon and resumes combat', () => {
    const bajula = findCard('Überdragon Bajula');
    const hulcus = findCard('Aqua Hulcus');
    const holyAwe = findCard('Holy Awe');
    const terrorPit = findCard('Terror Pit');

    const base = makeBaseState(true);
    const pBajula = makeCreature(bajula, 'player', 'p-bajula', { summonedTurn: 1 });
    const m1 = { instanceId: 'om-1', card: hulcus, isTapped: false };
    const m2 = { instanceId: 'om-2', card: holyAwe, isTapped: false };
    const m3 = { instanceId: 'om-3', card: terrorPit, isTapped: false };

    const state = {
      ...base,
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pBajula] },
        opponent: { ...base.players.opponent, manaZone: [m1, m2, m3] }
      }
    };

    const afterAttack = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerId: 'p-bajula',
      target: { type: 'shield', indices: [0, 1, 2] }
    });

    assert.equal(afterAttack.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(afterAttack.pendingInteraction?.player, 'player');
    assert.equal(afterAttack.pendingInteraction?.actionKind, 'OPPONENT_MANA_TO_GY');
    assert.equal(afterAttack.pendingInteraction?.minSelections, 0);
    assert.equal(afterAttack.pendingInteraction?.maxSelections, 2);
    // Opponent mana must still be intact prior to choice
    assert.equal(afterAttack.players.opponent.manaZone.length, 3);

    // Player picks om-2 and om-3 (NOT auto-discarding om-1!)
    const afterChoice = step(afterAttack, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: ['om-2', 'om-3']
    });
    assert.deepEqual(
      afterChoice.players.opponent.manaZone.map((m) => m.instanceId),
      ['om-1']
    );
    assert.deepEqual(
      afterChoice.players.opponent.graveyard.map((g) => g.instanceId),
      ['om-2', 'om-3']
    );
    // Triple breaker shield break resumed seamlessly after selection
    assert.equal(afterChoice.players.opponent.shields.length, 2);
  });

  it('#24 Ularus, Punishment Elemental marks chosen shields isFaceUp true in interactive mode', () => {
    const ularus = findCard('Ularus, Punishment Elemental');
    const holyAwe = findCard('Holy Awe');
    const base = makeBaseState(true);
    const lightMana = Array.from({ length: 6 }, (_, i) => ({
      instanceId: `ul-m-${i}`,
      card: holyAwe,
      isTapped: false
    }));
    const ularusHand = createCardInstance(ularus, 'player', 'h-ularus');

    const state = {
      ...base,
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          hand: [ularusHand],
          manaZone: lightMana
        }
      }
    };

    const afterSummon = step(state, {
      type: 'SUMMON_CREATURE',
      player: 'player',
      cardInstanceId: 'h-ularus'
    });
    assert.equal(afterSummon.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(afterSummon.pendingInteraction?.actionKind, 'TURN_SHIELD_FACE_UP');

    const targetShieldId = afterSummon.players.opponent.shields[1].id;
    const afterPick = step(afterSummon, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [targetShieldId]
    });
    assert.equal(afterPick.pendingInteraction, null);
    assert.equal(afterPick.players.opponent.shields[1].isFaceUp, true);
    assert.equal(Boolean(afterPick.players.opponent.shields[0].isFaceUp), false);
  });
});
