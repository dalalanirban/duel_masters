import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { canCastSpell, resolveSpellEffect } from '../spells.ts';
import {
  getCreatureBreakerCount,
  getCreatureEffectivePower,
  hasCreatureBlocker,
  hasCreatureSlayer,
  hasCreatureSpeedAttacker,
  isCreatureSummoningSick,
  isCreatureUnblockable
} from '../continuous.ts';
import { canDeclareAttack } from '../combat.ts';
import { getSpellTargetRequirement } from '../targeting.ts';
import { breakOpponentShields, destroyCreature } from '../zones.ts';
import { triggerCIP, triggerEndTurn } from '../triggers.ts';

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

  it('#40 multi-forced-blocker defense taps only the chosen blocker and leaves other forced blockers untapped', () => {
    const belmol = findCard('Belmol, the Explorer');
    const lunatron = findCard('Ardent Lunatron');
    const striker = findCard('Rothus, the Traveler');

    const pBelmol = makeCreature(belmol, 'player', 'p-belmol');
    const pLuna = makeCreature(lunatron, 'player', 'p-luna');
    const oAtk = makeCreature(striker, 'opponent', 'o-atk', { summonedTurn: 1 });

    const base = makeBaseState(true);
    const state = {
      ...base,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pBelmol, pLuna] },
        opponent: { ...base.players.opponent, battleZone: [oAtk] }
      }
    };

    const afterAtk = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'opponent',
      attackerId: 'o-atk',
      target: { type: 'shield', index: 0 }
    });
    assert.equal(afterAtk.pendingInteraction?.type, 'BLOCK_DECLARATION');
    assert.equal(afterAtk.pendingInteraction?.isMandatory, true);

    const afterBlock = step(afterAtk, {
      type: 'DECLARE_BLOCK',
      player: 'player',
      blockerId: 'p-luna'
    });
    const belmolAfter = afterBlock.players.player.battleZone.find((c) => c.instanceId === 'p-belmol');
    const lunaAfter = afterBlock.players.player.battleZone.find((c) => c.instanceId === 'p-luna');
    assert.equal(belmolAfter?.isTapped, false, 'Unchosen Belmol must stay untapped');
    assert.equal(lunaAfter?.isTapped, true, 'Chosen Ardent Lunatron taps to block');
    assert.equal(afterBlock.players.opponent.battleZone.length, 0, 'Rothus loses battle to Ardent Lunatron (5500 > 4000)');
  });

  it('#52 tied combat with Mongrel Man prompt destroys BOTH tied creatures whether draw is accepted or declined', () => {
    const bronze = findCard('Bronze-Arm Tribe'); // 1000
    const hulcus = findCard('Aqua Hulcus'); // 2000
    const mongrel = findCard('Mongrel Man'); // 2000

    const pAtt = makeCreature(hulcus, 'player', 'p-att', { summonedTurn: 1 });
    const pMongrel = makeCreature(mongrel, 'player', 'p-mongrel', { summonedTurn: 1 });
    const oppDef = makeCreature(hulcus, 'opponent', 'opp-def', { isTapped: true, summonedTurn: 1 });

    const base = makeBaseState(true);
    const handBefore = base.players.player.hand.length;
    const state = {
      ...base,
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pAtt, pMongrel] },
        opponent: { ...base.players.opponent, battleZone: [oppDef, makeCreature(bronze, 'opponent', 'opp-other')] }
      }
    };

    const afterAtk = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerId: 'p-att',
      target: { type: 'creature', instanceId: 'opp-def' }
    });

    // Defender dies first, triggering Mongrel Man prompt
    assert.equal(afterAtk.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterAtk.pendingInteraction?.abilityName, 'Mongrel Man');

    // Accept Mongrel Man draw -> attacker ALSO completes destruction & Mongrel Man prompts a 2nd time for attacker
    const afterAccept1 = step(afterAtk, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: true
    });
    assert.equal(afterAccept1.players.player.battleZone.some((c) => c.instanceId === 'p-att'), false, 'Tied attacker must be destroyed after Mongrel Man draw');
    assert.equal(afterAccept1.players.opponent.battleZone.some((c) => c.instanceId === 'opp-def'), false, 'Tied defender must be destroyed');
    assert.equal(afterAccept1.players.player.hand.length, handBefore + 1);
    assert.equal(afterAccept1.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterAccept1.pendingInteraction?.abilityName, 'Mongrel Man');

    const afterAccept2 = step(afterAccept1, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: true
    });
    assert.equal(afterAccept2.pendingInteraction, null);
    assert.equal(afterAccept2.players.player.hand.length, handBefore + 2);

    // Also verify declining Mongrel Man STILL destroys the tied attacker
    const afterDecline1 = step(afterAtk, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: false
    });
    assert.equal(afterDecline1.players.player.battleZone.some((c) => c.instanceId === 'p-att'), false, 'Tied attacker must be destroyed even if draw declined');
    assert.equal(afterDecline1.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    const afterDecline2 = step(afterDecline1, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: false
    });
    assert.equal(afterDecline2.pendingInteraction, null);
    assert.equal(afterDecline2.players.player.hand.length, handBefore);
  });

  it('#46 Gachack, Mechanical Doll Turbo Rush prompts interactive human instead of auto-destroying opponent creature', () => {
    const gachack = findCard('Gachack, Mechanical Doll');
    const rothus = findCard('Rothus, the Traveler');
    const bronze = findCard('Bronze-Arm Tribe');

    const pGachack = makeCreature(gachack, 'player', 'p-gachack', { summonedTurn: 1 });
    const oppTargetA = makeCreature(rothus, 'opponent', 'opp-a', { isTapped: true });
    const oppTargetB = makeCreature(bronze, 'opponent', 'opp-b', { isTapped: true });

    const base = makeBaseState(true);
    const state = {
      ...base,
      phase: 'ATTACK',
      players: {
        player: {
          ...base.players.player,
          battleZone: [pGachack],
          shieldsBrokenThisTurn: ['other-ally']
        },
        opponent: {
          ...base.players.opponent,
          battleZone: [oppTargetA, oppTargetB]
        }
      }
    };

    const afterAtk = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerId: 'p-gachack',
      target: { type: 'shield', index: 0 }
    });

    assert.equal(afterAtk.pendingInteraction?.type, 'ZONE_SELECTION', 'Gachack Turbo Rush must prompt in interactiveHuman mode');
    assert.equal(afterAtk.pendingInteraction?.minSelections, 0);
    assert.equal(afterAtk.pendingInteraction?.maxSelections, 1);
    assert.equal(afterAtk.players.opponent.battleZone.length, 2, 'Must NOT auto-destroy before human chooses');
    assert.equal(afterAtk.players.opponent.shields.filter((s) => !s.isBroken).length, 5, 'Shield break waits until Gachack choice resolves');

    const afterPick = step(afterAtk, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: ['opp-b']
    });
    assert.equal(afterPick.players.opponent.battleZone.map((c) => c.instanceId).join(','), 'opp-a');
    assert.equal(afterPick.players.opponent.graveyard.some((g) => g.instanceId === 'opp-b'), true);
    assert.equal(afterPick.players.opponent.shields.filter((s) => !s.isBroken).length, 4, 'Combat resumes to break target shield');
  });

  it('#43 Petrova race selection covers non-board races (mana/graveyard/shields/deck/all DM races) and excludes Mecha del Sol', () => {
    const petrova = findCard('Petrova, Channeler of Suns');
    const snowFaerie = findCard('Milieus, the Daystretcher'); // Light/Snow Faerie? Let's pick an actual Snow Faerie or Mystery Totem
    const mysteryTotem = findCard('Whispering Totem'); // Mystery Totem
    const wildVeggies = findCard('Macho Melon'); // Wild Veggies
    const earthEater = findCard('Spiral Grass'); // Earth Eater? Let's verify in data via filter

    const pPetrova = makeCreature(petrova, 'player', 'p-petrova');
    const base = makeBaseState(true);
    const state = {
      ...base,
      players: {
        player: {
          ...base.players.player,
          battleZone: [pPetrova],
          manaZone: [{ instanceId: 'm-totem', card: mysteryTotem, isTapped: false }],
          graveyard: [createCardInstance(wildVeggies, 'player', 'gy-veggie')],
          deck: [createCardInstance(earthEater, 'player', 'dk-ee')]
        },
        opponent: {
          ...base.players.opponent,
          battleZone: []
        }
      }
    };

    const prompt = triggerCIP(state, 'player', pPetrova);
    assert.equal(prompt.pendingInteraction?.actionKind, 'CIP_CHOOSE_RACE');
    const opts = prompt.pendingInteraction?.raceOptions || [];
    assert.equal(opts.some((r) => /mecha del sol/i.test(r)), false, 'Must exclude Mecha del Sol');
    assert.equal(opts.includes('Mystery Totem'), true, 'Must include Mystery Totem from mana/DM catalog');
    assert.equal(opts.includes('Wild Veggies'), true, 'Must include Wild Veggies from graveyard/DM catalog');
    assert.equal(opts.includes('Snow Faerie'), true, 'Must include non-default DM races like Snow Faerie');
    assert.equal(opts.includes('Xenoparts'), true, 'Must include non-default DM races like Xenoparts');
    assert.ok(opts.length >= 60, `Expected full DM race catalog (got ${opts.length})`);
  });

  it('#55 broken face-down shields, un-activated Shield Triggers, and declined STs must not leak card names in actionLog', () => {
    const holyAwe = findCard('Holy Awe');
    const spiralGate = findCard('Spiral Gate');
    const alcadeias = findCard('Alcadeias, Lord of Spirits');
    const bronze = findCard('Bronze-Arm Tribe');

    const base = makeBaseState(true);
    const pAtt = makeCreature(bronze, 'player', 'p-att', { summonedTurn: 1 });
    const state = {
      ...base,
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pAtt] },
        opponent: {
          ...base.players.opponent,
          shields: [
            { id: 'opp-sh-0', shieldId: 'opp-sh-0', card: holyAwe, isBroken: false },
            { id: 'opp-sh-1', shieldId: 'opp-sh-1', card: spiralGate, isBroken: false }
          ]
        }
      }
    };

    const afterAttack = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerId: 'p-att',
      target: { type: 'shield', index: 0 }
    });
    assert.equal(afterAttack.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
    assert.equal(
      afterAttack.actionLog.some((l) => l.includes('Holy Awe')),
      false,
      'Normal shield break & queued ST must NOT leak Holy Awe before opponent activates it'
    );

    const afterDecline = step(afterAttack, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-0',
      activate: false
    });
    assert.equal(
      afterDecline.actionLog.some((l) => l.includes('Holy Awe')),
      false,
      'Declined opponent Shield Trigger must NOT reveal Holy Awe in actionLog'
    );

    // Also verify Alcadeias blocking non-Light ST doesn't reveal the hidden spell name
    const withAlcadeias = {
      ...state,
      players: {
        ...state.players,
        player: {
          ...state.players.player,
          battleZone: [makeCreature(alcadeias, 'player', 'p-alc', { summonedTurn: 1 })]
        }
      }
    };
    const afterBlockedBreak = breakOpponentShields(withAlcadeias, 'player', 1, {
      targetIndices: [1]
    });
    assert.equal(
      afterBlockedBreak.actionLog.some((l) => l.includes('Spiral Gate')),
      false,
      'Alcadeias ST block log must NOT leak hidden Spiral Gate name'
    );
  });

  it('#41 DM02-017 King Nautilus makes all Liquid People unblockable while non-Liquid-People remain blockable', () => {
    const nautilus = findCard('King Nautilus');
    const hulcus = findCard('Aqua Hulcus'); // Liquid People
    const vorg = findCard('Immortal Baron, Vorg'); // Human
    const base = makeBaseState(false);

    const pNaut = makeCreature(nautilus, 'player', 'p-naut');
    const pHulcus = makeCreature(hulcus, 'player', 'p-hulcus');
    const pVorg = makeCreature(vorg, 'player', 'p-vorg');
    const oppHulcus = makeCreature(hulcus, 'opponent', 'o-hulcus');

    assert.equal(
      isCreatureUnblockable(pHulcus, { type: 'shield', index: 0 }, [], [pNaut, pHulcus], [], base.players.player, base.players.opponent, base),
      true,
      'Friendly Liquid People cannot be blocked with King Nautilus'
    );
    assert.equal(
      isCreatureUnblockable(oppHulcus, { type: 'shield', index: 0 }, [], [oppHulcus], [pNaut], base.players.opponent, base.players.player, base),
      true,
      'Opponent Liquid People cannot be blocked either under King Nautilus ("Liquid People can\'t be blocked")'
    );
    assert.equal(
      isCreatureUnblockable(pVorg, { type: 'shield', index: 0 }, [], [pNaut, pVorg], [], base.players.player, base.players.opponent, base),
      false,
      'Non-Liquid People remain blockable'
    );
  });

  it('#41 DM03-008 Sieg Balicula grants Blocker to your other Light creatures only', () => {
    const sieg = findCard('Sieg Balicula, the Intense');
    const urth = findCard('Urth, Purifying Elemental'); // Light, no base Blocker
    const vorg = findCard('Immortal Baron, Vorg'); // Fire
    const base = makeBaseState(false);

    const pSieg = makeCreature(sieg, 'player', 'p-sieg');
    const pUrth = makeCreature(urth, 'player', 'p-urth');
    const pVorg = makeCreature(vorg, 'player', 'p-vorg');
    const oppUrth = makeCreature(urth, 'opponent', 'o-urth');
    const bz = [pSieg, pUrth, pVorg];

    assert.equal(hasCreatureBlocker(pUrth, bz, [], base.players.player), true, 'Other Light creature gains Blocker');
    assert.equal(hasCreatureBlocker(pSieg, bz, [], base.players.player), false, 'Sieg Balicula itself does NOT gain Blocker');
    assert.equal(hasCreatureBlocker(pVorg, bz, [], base.players.player), false, 'Non-Light creature does NOT gain Blocker');
    assert.equal(hasCreatureBlocker(oppUrth, [oppUrth], bz, base.players.opponent), false, 'Opponent Light creature does NOT gain Blocker');
  });

  it('#41 DM03-018 Legendary Bynor makes your other Water creatures unblockable (but not Bynor or opponent Water)', () => {
    const bynor = findCard('Legendary Bynor');
    const hulcus = findCard('Aqua Hulcus');
    const vorg = findCard('Immortal Baron, Vorg');
    const base = makeBaseState(false);

    const pBynor = makeCreature(bynor, 'player', 'p-bynor');
    const pHulcus = makeCreature(hulcus, 'player', 'p-hulcus');
    const pVorg = makeCreature(vorg, 'player', 'p-vorg');
    const oppHulcus = makeCreature(hulcus, 'opponent', 'o-hulcus');
    const bz = [pBynor, pHulcus, pVorg];

    assert.equal(isCreatureUnblockable(pHulcus, { type: 'shield', index: 0 }, [], bz, [], base.players.player, base.players.opponent, base), true);
    assert.equal(isCreatureUnblockable(pBynor, { type: 'shield', index: 0 }, [], bz, [], base.players.player, base.players.opponent, base), false, 'Bynor itself does NOT become unblockable');
    assert.equal(isCreatureUnblockable(pVorg, { type: 'shield', index: 0 }, [], bz, [], base.players.player, base.players.opponent, base), false);
    assert.equal(isCreatureUnblockable(oppHulcus, { type: 'shield', index: 0 }, [], [oppHulcus], bz, base.players.opponent, base.players.player, base), false);
  });

  it('#41 DM03-009 Sparkle Flower has Blocker only while mana zone is non-empty and all Light cards', () => {
    const sparkle = findCard('Sparkle Flower');
    const holyAwe = findCard('Holy Awe');
    const vorg = findCard('Immortal Baron, Vorg');
    const pSparkle = makeCreature(sparkle, 'player', 'p-sparkle');
    const base = makeBaseState(false);

    const emptyManaState = { ...base.players.player, manaZone: [] };
    assert.equal(hasCreatureBlocker(pSparkle, [pSparkle], [], emptyManaState), false, 'Empty mana zone must NOT grant Sparkle Flower Blocker');

    const mixedManaState = {
      ...base.players.player,
      manaZone: [
        { instanceId: 'm1', card: holyAwe, isTapped: false },
        { instanceId: 'm2', card: vorg, isTapped: false }
      ]
    };
    assert.equal(hasCreatureBlocker(pSparkle, [pSparkle], [], mixedManaState), false, 'Non-Light mana disables Sparkle Flower Blocker');

    const allLightState = {
      ...base.players.player,
      manaZone: [
        { instanceId: 'm1', card: holyAwe, isTapped: false },
        { instanceId: 'm2', card: sparkle, isTapped: false }
      ]
    };
    assert.equal(hasCreatureBlocker(pSparkle, [pSparkle], [], allLightState), true, 'All-Light mana grants Sparkle Flower Blocker');
  });

  it('#41 DM05-015 Thunder Net taps up to N opponent creatures matching friendly Water creature count', () => {
    const thunderNet = findCard('Thunder Net');
    const hulcus = findCard('Aqua Hulcus');
    const vorg = findCard('Immortal Baron, Vorg');
    const base = makeBaseState(false);

    const o1 = makeCreature(vorg, 'opponent', 'o-1');
    const o2 = makeCreature(vorg, 'opponent', 'o-2');
    const o3 = makeCreature(vorg, 'opponent', 'o-3');

    // 0 Water creatures -> 0 targets, taps nothing
    const zeroWaterState = {
      ...base,
      players: {
        player: { ...base.players.player, battleZone: [makeCreature(vorg, 'player', 'p-vorg')] },
        opponent: { ...base.players.opponent, battleZone: [o1, o2, o3] }
      }
    };
    const req0 = getSpellTargetRequirement(thunderNet, zeroWaterState, 'player');
    assert.equal(req0.maxTargets, 0);
    const after0 = resolveSpellEffect(zeroWaterState, 'player', thunderNet);
    assert.equal(after0.players.opponent.battleZone.some((c) => c.isTapped), false);

    // 2 Water creatures -> up to 2 opponent creatures tapped
    const twoWaterState = {
      ...base,
      players: {
        player: {
          ...base.players.player,
          battleZone: [makeCreature(hulcus, 'player', 'pw-1'), makeCreature(hulcus, 'player', 'pw-2')]
        },
        opponent: { ...base.players.opponent, battleZone: [o1, o2, o3] }
      }
    };
    const req2 = getSpellTargetRequirement(thunderNet, twoWaterState, 'player');
    assert.equal(req2.minTargets, 0);
    assert.equal(req2.maxTargets, 2);
    const after2 = resolveSpellEffect(twoWaterState, 'player', thunderNet, ['o-1', 'o-3']);
    assert.deepEqual(
      after2.players.opponent.battleZone.filter((c) => c.isTapped).map((c) => c.instanceId),
      ['o-1', 'o-3']
    );
  });

  it('#41 DM04-002 Astral Warper lets interactive human choose up to 3 cards to draw', () => {
    const warper = findCard('Astral Warper');
    const base = makeBaseState(true);
    const handBefore = base.players.player.hand.length;
    const pWarper = makeCreature(warper, 'player', 'p-warper');
    const state = {
      ...base,
      players: {
        ...base.players,
        player: { ...base.players.player, battleZone: [pWarper] }
      }
    };

    const prompt = triggerCIP(state, 'player', pWarper);
    assert.equal(prompt.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(prompt.pendingInteraction?.actionKind, 'CHOOSE_NUMBER');
    assert.deepEqual(prompt.pendingInteraction?.raceOptions, ['3', '2', '1', '0']);

    const afterDraw2 = step(prompt, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [],
      selectedRace: '2'
    });
    assert.equal(afterDraw2.pendingInteraction, null);
    assert.equal(afterDraw2.players.player.hand.length, handBefore + 2);
  });

  it('#51 DM07-032 Scalpel Spider gains Slayer until EOT when attacked and destroys stronger attacker', () => {
    const spider = findCard('Scalpel Spider');
    const dragon = findCard('Bolshack Dragon'); // 6000
    const pSpider = makeCreature(spider, 'player', 'p-spider', { isTapped: true, summonedTurn: 1 });
    const oppDragon = makeCreature(dragon, 'opponent', 'o-dragon', { summonedTurn: 1 });
    const base = makeBaseState(false);

    const state = {
      ...base,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pSpider] },
        opponent: { ...base.players.opponent, battleZone: [oppDragon] }
      }
    };

    assert.equal(hasCreatureSlayer(pSpider, [pSpider], [oppDragon], state.players.player), false, 'Scalpel Spider does NOT have Slayer before being attacked');

    const afterAttack = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'opponent',
      attackerId: 'o-dragon',
      target: { type: 'creature', instanceId: 'p-spider' }
    });
    assert.equal(afterAttack.players.player.battleZone.length, 0, 'Spider loses battle to 6000 Dragon');
    assert.equal(afterAttack.players.opponent.battleZone.length, 0, 'Spider gained Slayer on attack & destroyed 6000 Dragon');

    // Also verify EOT clears tempSlayer if another blocker intercepted so Spider survived
    const diaNork = findCard('Dia Nork, Moonlight Guardian');
    const bigBlocker = makeCreature(findCard('Gran Gure, Space Guardian'), 'player', 'p-gg', { summonedTurn: 1 }); // 9000 Blocker!
    const safeSpider = makeCreature(spider, 'player', 'p-spider2', { isTapped: true, summonedTurn: 1 });
    const stateIntercept = {
      ...base,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [safeSpider, bigBlocker] },
        opponent: { ...base.players.opponent, battleZone: [oppDragon] }
      }
    };
    const mid = step(stateIntercept, {
      type: 'DECLARE_ATTACK',
      player: 'opponent',
      attackerId: 'o-dragon',
      target: { type: 'creature', instanceId: 'p-spider2' }
    });
    const spiderAfterDeclared = mid.players.player.battleZone.find((c) => c.instanceId === 'p-spider2');
    assert.equal(hasCreatureSlayer(spiderAfterDeclared, mid.players.player.battleZone, mid.players.opponent.battleZone, mid.players.player), true, 'Gained Slayer immediately upon being attacked');
    const afterIntercept = step(mid, { type: 'DECLARE_BLOCK', player: 'player', blockerId: 'p-gg' });
    const afterEot = triggerEndTurn(afterIntercept, 'opponent');
    const spiderAfterEot = afterEot.players.player.battleZone.find((c) => c.instanceId === 'p-spider2');
    assert.equal(hasCreatureSlayer(spiderAfterEot, afterEot.players.player.battleZone, afterEot.players.opponent.battleZone, afterEot.players.player), false, 'Slayer clears at EOT');
  });

  it('#53 DM08-051 Quixotic Hero Swine Snout gets +3000 until EOT per other creature entering BZ', () => {
    const snout = findCard('Quixotic Hero Swine Snout');
    const bronze = findCard('Bronze-Arm Tribe');
    const vorg = findCard('Immortal Baron, Vorg');
    const pSnout = makeCreature(snout, 'player', 'p-snout');
    const base = makeBaseState(false);

    // Self CIP does NOT trigger own +3000
    let state = triggerCIP(
      {
        ...base,
        players: {
          player: { ...base.players.player, battleZone: [pSnout] },
          opponent: base.players.opponent
        }
      },
      'player',
      pSnout
    );
    assert.equal(getCreatureEffectivePower(state.players.player.battleZone[0], false, state.players.player, state.players.opponent, false, state), snout.power);

    // Another friendly creature enters BZ -> +3000
    const pVorg = makeCreature(vorg, 'player', 'p-vorg');
    state = {
      ...state,
      players: {
        ...state.players,
        player: { ...state.players.player, battleZone: [...state.players.player.battleZone, pVorg] }
      }
    };
    state = triggerCIP(state, 'player', pVorg);
    assert.equal(getCreatureEffectivePower(state.players.player.battleZone[0], false, state.players.player, state.players.opponent, false, state), snout.power + 3000);

    // Opponent creature enters BZ -> another +3000
    const oBronze = makeCreature(bronze, 'opponent', 'o-bronze');
    state = {
      ...state,
      players: {
        ...state.players,
        opponent: { ...state.players.opponent, battleZone: [...state.players.opponent.battleZone, oBronze] }
      }
    };
    state = triggerCIP(state, 'opponent', oBronze);
    assert.equal(getCreatureEffectivePower(state.players.player.battleZone[0], false, state.players.player, state.players.opponent, false, state), snout.power + 6000);

    // Resets cleanly at End of Turn
    const afterEot = triggerEndTurn(state, 'player');
    assert.equal(getCreatureEffectivePower(afterEot.players.player.battleZone[0], false, afterEot.players.player, afterEot.players.opponent, false, afterEot), snout.power);
  });

  it('#53 DM08-044 Totto Pipicchi grants Speed Attacker to BOTH friendly and opponent Dragons', () => {
    const pipicchi = findCard('Totto Pipicchi');
    const bolshack = findCard('Bolshack Dragon');
    const bronze = findCard('Bronze-Arm Tribe');
    const base = makeBaseState(false);

    const pPip = makeCreature(pipicchi, 'player', 'p-pip', { summonedTurn: base.turn });
    const pDragon = makeCreature(bolshack, 'player', 'p-dragon', { summonedTurn: base.turn });
    const oppDragon = makeCreature(bolshack, 'opponent', 'o-dragon', { summonedTurn: base.turn });
    const oppNonDragon = makeCreature(bronze, 'opponent', 'o-bronze', { summonedTurn: base.turn });

    const state = {
      ...base,
      players: {
        player: { ...base.players.player, battleZone: [pPip, pDragon] },
        opponent: { ...base.players.opponent, battleZone: [oppDragon, oppNonDragon] }
      }
    };

    assert.equal(isCreatureSummoningSick(pDragon, base.turn, state.players.player.battleZone, state, 'player'), false, 'Friendly Dragon gets Speed Attacker');
    assert.equal(isCreatureSummoningSick(oppDragon, base.turn, state.players.opponent.battleZone, state, 'opponent'), false, 'Opponent Dragon ALSO gets Speed Attacker from Totto Pipicchi');
    assert.equal(isCreatureSummoningSick(oppNonDragon, base.turn, state.players.opponent.battleZone, state, 'opponent'), true, 'Non-Dragon stays summoning sick');
  });

  it('#53 DM08-053 Senia does NOT get Double Breaker while Turbo Rush is inactive', () => {
    const senia = findCard('Senia, Orchard Avenger');
    const pSenia = makeCreature(senia, 'player', 'p-senia');
    const base = makeBaseState(false);

    const inactiveState = {
      ...base,
      players: {
        ...base.players,
        player: { ...base.players.player, battleZone: [pSenia], shieldsBrokenThisTurn: [] }
      }
    };
    assert.equal(getCreatureBreakerCount(pSenia, [pSenia], [], inactiveState, 'player', true), 1, 'Senia must have 1 breaker without Turbo Rush');

    const activeState = {
      ...inactiveState,
      players: {
        ...inactiveState.players,
        player: { ...inactiveState.players.player, shieldsBrokenThisTurn: ['other-ally'] }
      }
    };
    assert.equal(getCreatureBreakerCount(pSenia, [pSenia], [], activeState, 'player', true), 2, 'Senia gains Double Breaker once Turbo Rush is active');
  });

  it('#53 DM08-028 Dimension Splitter salvages ALL Dragons (excluding Dragonoid) in non-interactive mode', () => {
    const splitter = findCard('Dimension Splitter');
    const bolshack = findCard('Bolshack Dragon');
    const earthDragon = findCard('Terradragon Gamiratar');
    const dragonoid = findCard('Deadly Fighter Braid Claw');
    const pSplit = makeCreature(splitter, 'player', 'p-split');
    const base = makeBaseState(false);

    const state = {
      ...base,
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          battleZone: [pSplit],
          hand: [],
          graveyard: [
            createCardInstance(bolshack, 'player', 'gy-d1'),
            createCardInstance(dragonoid, 'player', 'gy-noid'),
            createCardInstance(earthDragon, 'player', 'gy-d2')
          ]
        }
      }
    };
    const afterCip = triggerCIP(state, 'player', pSplit);
    assert.deepEqual(
      afterCip.players.player.hand.map((h) => h.instanceId).sort(),
      ['gy-d1', 'gy-d2'],
      'Must return BOTH Dragons and keep Dragonoid in graveyard'
    );
    assert.deepEqual(afterCip.players.player.graveyard.map((g) => g.instanceId), ['gy-noid']);
  });

  it('#53 DM08-007 Laser Whip prompts interactive human to optionally choose friendly creature for unblockable', () => {
    const laserWhip = findCard('Laser Whip');
    const vorg = findCard('Immortal Baron, Vorg');
    const hulcus = findCard('Aqua Hulcus');
    const holyAwe = findCard('Holy Awe');
    const base = makeBaseState(true);

    const lwHand = createCardInstance(laserWhip, 'player', 'h-lw');
    const state = {
      ...base,
      phase: 'MAIN',
      players: {
        player: {
          ...base.players.player,
          hand: [lwHand],
          battleZone: [makeCreature(vorg, 'player', 'p-v1'), makeCreature(hulcus, 'player', 'p-h1')],
          manaZone: Array.from({ length: 4 }, (_, i) => ({ instanceId: `lm-${i}`, card: holyAwe, isTapped: false }))
        },
        opponent: {
          ...base.players.opponent,
          battleZone: [makeCreature(vorg, 'opponent', 'o-v1')]
        }
      }
    };

    const afterCast = step(state, { type: 'CAST_SPELL', player: 'player', cardInstanceId: 'h-lw', targets: ['o-v1'] });
    assert.equal(afterCast.players.opponent.battleZone[0].isTapped, true);
    assert.equal(afterCast.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(afterCast.pendingInteraction?.minSelections, 0);
    assert.equal(afterCast.pendingInteraction?.maxSelections, 1);

    const afterChoose = step(afterCast, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: ['p-h1']
    });
    assert.equal(afterChoose.players.player.battleZone.find((c) => c.instanceId === 'p-h1')?.tempUnblockable, true);
    assert.equal(Boolean(afterChoose.players.player.battleZone.find((c) => c.instanceId === 'p-v1')?.tempUnblockable), false);
  });

  it('#53 Kuukai (DM08-001), Ultimo (DM08-040), and Terradragon Gamiratar (DM08-054) fulfill dedicated contracts', () => {
    const kuukai = findCard('Kuukai, Finder of Karma');
    const ultimo = findCard('Missile Soldier Ultimo');
    const gamiratar = findCard('Terradragon Gamiratar');
    const vorg = findCard('Immortal Baron, Vorg');
    const rothus = findCard('Rothus, the Traveler');
    const base = makeBaseState(false);

    // 1. Kuukai blocks & untaps after battle, cannot attack players
    const pKuukai = makeCreature(kuukai, 'player', 'p-kuukai', { summonedTurn: 1 });
    const oVorg = makeCreature(vorg, 'opponent', 'o-vorg', { summonedTurn: 1 });
    assert.equal(canDeclareAttack({ ...base, players: { ...base.players, player: { ...base.players.player, battleZone: [pKuukai] } } }, 'p-kuukai', { type: 'shield', index: 0 }).valid, false, 'Kuukai cannot attack players');
    const kState = {
      ...base,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pKuukai] },
        opponent: { ...base.players.opponent, battleZone: [oVorg] }
      }
    };
    const kAtk = step(kState, { type: 'DECLARE_ATTACK', player: 'opponent', attackerId: 'o-vorg', target: { type: 'shield', index: 0 } });
    const kBlk = step(kAtk, { type: 'DECLARE_BLOCK', player: 'player', blockerId: 'p-kuukai' });
    assert.equal(kBlk.players.player.battleZone[0]?.isTapped, false, 'Kuukai untaps after blocking and surviving');

    // 2. Missile Soldier Ultimo gates untapped attack & +4000 behind Turbo Rush
    const pUltimo = makeCreature(ultimo, 'player', 'p-ultimo', { summonedTurn: 1 });
    const oppUntapped = makeCreature(rothus, 'opponent', 'o-rothus', { isTapped: false });
    const uInactive = {
      ...base,
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pUltimo], shieldsBrokenThisTurn: [] },
        opponent: { ...base.players.opponent, battleZone: [oppUntapped] }
      }
    };
    assert.equal(canDeclareAttack(uInactive, 'p-ultimo', { type: 'creature', instanceId: 'o-rothus' }).valid, false, 'Ultimo cannot attack untapped without Turbo Rush');
    const uActive = {
      ...uInactive,
      players: { ...uInactive.players, player: { ...uInactive.players.player, shieldsBrokenThisTurn: ['other-ally'] } }
    };
    assert.equal(canDeclareAttack(uActive, 'p-ultimo', { type: 'creature', instanceId: 'o-rothus' }).valid, true, 'Ultimo attacks untapped with Turbo Rush');
    assert.equal(getCreatureEffectivePower(pUltimo, true, uActive.players.player, uActive.players.opponent, false, uActive), ultimo.power + 4000, 'Ultimo gets +4000 while attacking with Turbo Rush');

    // 3. Terradragon Gamiratar drops opponent creature with normal summoning sickness in AI/non-interactive mode
    const hulcus = findCard('Aqua Hulcus');
    const pGami = makeCreature(gamiratar, 'player', 'p-gami');
    const gState = {
      ...base,
      turn: 3,
      players: {
        player: { ...base.players.player, battleZone: [pGami] },
        opponent: { ...base.players.opponent, hand: [createCardInstance(hulcus, 'opponent', 'oh-hulcus')], battleZone: [] }
      }
    };
    const afterGami = triggerCIP(gState, 'player', pGami);
    assert.equal(afterGami.players.opponent.battleZone.length, 1);
    assert.equal(afterGami.players.opponent.battleZone[0].summonedTurn, 3, 'Gamiratar dropped creature must have current turn summoning sickness');
  });

  it('#49 Gigazoul can declare attacks while opponent has unbroken shields and cannot attack when opponent has 0 shields', () => {
    const gigazoul = findCard('Gigazoul');
    const pGiga = makeCreature(gigazoul, 'player', 'p-giga', { summonedTurn: 1 });
    const base = makeBaseState(false);

    const withShields = {
      ...base,
      turn: 3,
      phase: 'ATTACK',
      players: {
        player: { ...base.players.player, battleZone: [pGiga] },
        opponent: base.players.opponent
      }
    };
    assert.equal(
      canDeclareAttack(withShields, 'p-giga', { type: 'shield', index: 0 }).valid,
      true,
      'Gigazoul must be allowed to attack while opponent has shields'
    );

    const noShields = {
      ...withShields,
      players: {
        ...withShields.players,
        opponent: { ...withShields.players.opponent, shields: [] }
      }
    };
    assert.equal(
      canDeclareAttack(noShields, 'p-giga', { type: 'player' }).valid,
      false,
      'Gigazoul cannot attack once opponent has 0 shields'
    );
  });
});

describe('GitHub Issue #72 — Opponent Shield Trigger Watchers Trigger Before ST Resolution', () => {
  it('#72 Glena Vuele still fires when Terror Pit destroys it (direct targets and AI controller)', () => {
    const glena = findCard('Glena Vuele, the Hypnotic');
    const terrorPit = findCard('Terror Pit');
    const filler = findCard('La Ura Giga, Sky Guardian');

    // Human controls Glena; opponent uses Terror Pit ST targeting Glena directly
    const state = makeBaseState(true);
    state.players.player.battleZone = [makeCreature(glena, 'player', 'p-glena')];
    state.players.player.deck = [createCardInstance(filler, 'player', 'p-top-1')];
    state.players.opponent.shields = [
      { id: 'opp-sh-tp', shieldId: 'opp-sh-tp', card: terrorPit, isBroken: false }
    ];

    const broken = breakOpponentShields(state, 'player', 1, { targetIndices: [0] });
    const afterTP = step(broken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-tp',
      activate: true,
      targets: ['p-glena']
    });

    assert.equal(afterTP.players.player.battleZone.length, 0, 'Terror Pit destroys Glena Vuele first');
    assert.equal(afterTP.players.player.graveyard.some((c) => c.instanceId === 'p-glena'), true);
    assert.equal(afterTP.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterTP.pendingInteraction?.player, 'player');
    assert.equal(afterTP.pendingInteraction?.effectType, 'MANA_ADD_SHIELD_DECK');

    const shieldsBefore = afterTP.players.player.shields.length;
    const accepted = step(afterTP, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: true
    });
    assert.equal(accepted.players.player.shields.length, shieldsBefore + 1);
    assert.equal(accepted.players.player.deck.length, 0);

    // AI controls Glena; human player uses Terror Pit ST destroying AI Glena
    const aiState = makeBaseState(true);
    aiState.activePlayer = 'opponent';
    aiState.players.opponent.battleZone = [makeCreature(glena, 'opponent', 'ai-glena')];
    aiState.players.opponent.deck = [createCardInstance(filler, 'opponent', 'ai-top-1')];
    aiState.players.player.shields = [
      { id: 'p-sh-tp', shieldId: 'p-sh-tp', card: terrorPit, isBroken: false }
    ];
    const aiBroken = breakOpponentShields(aiState, 'opponent', 1, { targetIndices: [0] });
    const aiShieldsBefore = aiBroken.players.opponent.shields.length;
    const afterAiTP = step(aiBroken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'player',
      shieldId: 'p-sh-tp',
      activate: true,
      targets: ['ai-glena']
    });
    assert.equal(afterAiTP.players.opponent.battleZone.length, 0);
    assert.equal(afterAiTP.players.opponent.shields.length, aiShieldsBefore + 1);
    assert.equal(afterAiTP.players.opponent.deck.length, 0);
  });

  it('#72 Glena Vuele still fires when Spiral Gate or Aqua Surfer bounces it', () => {
    const glena = findCard('Glena Vuele, the Hypnotic');
    const spiralGate = findCard('Spiral Gate');
    const aquaSurfer = findCard('Aqua Surfer');
    const filler = findCard('La Ura Giga, Sky Guardian');

    // Spell bounce: Spiral Gate
    const sGate = makeBaseState(true);
    sGate.players.player.battleZone = [makeCreature(glena, 'player', 'p-glena')];
    sGate.players.player.deck = [createCardInstance(filler, 'player', 'p-top-1')];
    sGate.players.opponent.shields = [
      { id: 'opp-sh-sg', shieldId: 'opp-sh-sg', card: spiralGate, isBroken: false }
    ];
    const brokenSG = breakOpponentShields(sGate, 'player', 1, { targetIndices: [0] });
    const afterSG = step(brokenSG, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-sg',
      activate: true,
      targets: ['p-glena']
    });
    assert.equal(afterSG.players.player.battleZone.length, 0, 'Spiral Gate bounces Glena Vuele first');
    assert.equal(afterSG.players.player.hand.some((c) => c.instanceId === 'p-glena'), true);
    assert.equal(afterSG.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterSG.pendingInteraction?.effectType, 'MANA_ADD_SHIELD_DECK');

    // Creature bounce: Aqua Surfer
    const sSurfer = makeBaseState(true);
    sSurfer.players.player.battleZone = [makeCreature(glena, 'player', 'p-glena')];
    sSurfer.players.player.deck = [createCardInstance(filler, 'player', 'p-top-1')];
    sSurfer.players.opponent.shields = [
      { id: 'opp-sh-as', shieldId: 'opp-sh-as', card: aquaSurfer, isBroken: false }
    ];
    const brokenAS = breakOpponentShields(sSurfer, 'player', 1, { targetIndices: [0] });
    const afterAS = step(brokenAS, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-as',
      activate: true,
      targets: ['p-glena']
    });
    assert.equal(afterAS.players.player.battleZone.length, 0, 'Aqua Surfer bounces Glena Vuele first');
    assert.equal(afterAS.players.player.hand.some((c) => c.instanceId === 'p-glena'), true);
    assert.equal(afterAS.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterAS.pendingInteraction?.effectType, 'MANA_ADD_SHIELD_DECK');
  });

  it('#72 Glena Vuele resolves after interactive ZONE_SELECTION ST (Aqua Surfer, PvP) completes and does not re-fire on a 2nd ST', () => {
    const glena = findCard('Glena Vuele, the Hypnotic');
    const aquaSurfer = findCard('Aqua Surfer');
    const holyAwe = findCard('Holy Awe');
    const filler = findCard('La Ura Giga, Sky Guardian');

    const base = makeBaseState(true);
    base.seatControl = { player: 'human', opponent: 'human' };
    base.players.player.battleZone = [
      makeCreature(glena, 'player', 'p-glena'),
      makeCreature(filler, 'player', 'p-other')
    ];
    base.players.player.deck = [
      createCardInstance(filler, 'player', 'p-top-1'),
      createCardInstance(filler, 'player', 'p-top-2')
    ];
    base.players.opponent.shields = [
      { id: 'opp-sh-as', shieldId: 'opp-sh-as', card: aquaSurfer, isBroken: false },
      { id: 'opp-sh-ha', shieldId: 'opp-sh-ha', card: holyAwe, isBroken: false }
    ];

    const broken = breakOpponentShields(base, 'player', 2, { targetIndices: [0, 1] });
    assert.equal(broken.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');

    // Opponent activates Aqua Surfer WITHOUT targets -> opens ZONE_SELECTION first (deferred Glena watcher)
    const selectingTarget = step(broken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-as',
      activate: true
    });
    assert.equal(selectingTarget.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(selectingTarget.pendingInteraction?.player, 'opponent');

    // Opponent chooses Glena Vuele -> bounces Glena, then Glena's OPTIONAL_CHOICE pops BEFORE Holy Awe
    const afterTarget = step(selectingTarget, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'opponent',
      selectedIds: ['p-glena']
    });
    assert.equal(afterTarget.players.player.battleZone.some((c) => c.instanceId === 'p-glena'), false);
    assert.equal(afterTarget.players.player.hand.some((c) => c.instanceId === 'p-glena'), true);
    assert.equal(afterTarget.players.player.battleZone.some((c) => c.instanceId === 'p-other'), true);
    assert.equal(afterTarget.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterTarget.pendingInteraction?.player, 'player');
    assert.equal(afterTarget.pendingInteraction?.effectType, 'MANA_ADD_SHIELD_DECK');

    const shieldsBefore = afterTarget.players.player.shields.length;
    const afterAccept = step(afterTarget, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: true
    });
    assert.equal(afterAccept.players.player.shields.length, shieldsBefore + 1);
    assert.equal(afterAccept.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
    assert.equal(afterAccept.pendingInteraction?.triggers?.[0]?.shieldId, 'opp-sh-ha');

    // Opponent activates 2nd ST (Holy Awe) -> Glena is already gone, so must NOT trigger again
    const afterSecondST = step(afterAccept, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-ha',
      activate: true
    });
    assert.equal(afterSecondST.pendingInteraction, null);
    assert.equal(afterSecondST.players.player.shields.length, shieldsBefore + 1);
  });

  it('#72 Quazla/Turtle Horn still fire when destroyed, Pokolul skips dead untap, and spell-locked ST does not trigger Glena', () => {
    const terrorPit = findCard('Terror Pit');
    const quazla = findCard('Emperor Quazla');
    const turtleHorn = findCard('Turtle Horn, the Imposing');
    const pokolul = findCard('Pokolul');
    const glena = findCard('Glena Vuele, the Hypnotic');
    const alcadeias = findCard('Alcadeias, Lord of Spirits');
    const filler = findCard('La Ura Giga, Sky Guardian');

    // Emperor Quazla destroyed by Terror Pit -> still offers DRAW
    const sQuazla = makeBaseState(true);
    sQuazla.players.player.battleZone = [makeCreature(quazla, 'player', 'p-quazla')];
    sQuazla.players.player.deck = [
      createCardInstance(filler, 'player', 'p-d1'),
      createCardInstance(filler, 'player', 'p-d2')
    ];
    sQuazla.players.opponent.shields = [
      { id: 'opp-sh-q', shieldId: 'opp-sh-q', card: terrorPit, isBroken: false }
    ];
    const bQuazla = breakOpponentShields(sQuazla, 'player', 1, { targetIndices: [0] });
    const afterQuazla = step(bQuazla, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-q',
      activate: true,
      targets: ['p-quazla']
    });
    assert.equal(afterQuazla.players.player.battleZone.length, 0);
    assert.equal(afterQuazla.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(afterQuazla.pendingInteraction?.effectType, 'DRAW');

    // Turtle Horn destroyed by Terror Pit -> still offers DECK_SEARCH
    const sTurtle = makeBaseState(true);
    sTurtle.players.player.battleZone = [makeCreature(turtleHorn, 'player', 'p-turtle')];
    sTurtle.players.player.deck = [createCardInstance(filler, 'player', 'p-d1')];
    sTurtle.players.opponent.shields = [
      { id: 'opp-sh-th', shieldId: 'opp-sh-th', card: terrorPit, isBroken: false }
    ];
    const bTurtle = breakOpponentShields(sTurtle, 'player', 1, { targetIndices: [0] });
    const afterTurtle = step(bTurtle, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-th',
      activate: true,
      targets: ['p-turtle']
    });
    assert.equal(afterTurtle.players.player.battleZone.length, 0);
    assert.equal(afterTurtle.pendingInteraction?.type, 'DECK_SEARCH');

    // Pokolul destroyed by Terror Pit -> must NOT enqueue dead UNTAP_CREATURE prompt
    const sPokolul = makeBaseState(true);
    sPokolul.players.player.battleZone = [makeCreature(pokolul, 'player', 'p-pokolul', { isTapped: true })];
    sPokolul.players.opponent.hand = [createCardInstance(terrorPit, 'opponent', 'opp-sh-pk')];
    sPokolul.pendingInteraction = {
      type: 'SHIELD_TRIGGER_RESOLUTION',
      player: 'opponent',
      shieldCards: [{ instanceId: 'opp-sh-pk', card: terrorPit, owner: 'opponent' }],
      triggers: [{ shieldId: 'opp-sh-pk', card: terrorPit, brokenByInstanceId: 'p-pokolul' }]
    };
    const afterPokolul = step(sPokolul, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-pk',
      activate: true,
      targets: ['p-pokolul']
    });
    assert.equal(afterPokolul.players.player.battleZone.length, 0);
    assert.equal(afterPokolul.pendingInteraction, null);

    // Spell-locked ST (Alcadeias blocks Terror Pit) -> Glena must NOT trigger
    const sLocked = makeBaseState(true);
    sLocked.players.player.battleZone = [
      makeCreature(glena, 'player', 'p-glena'),
      makeCreature(alcadeias, 'player', 'p-alca')
    ];
    sLocked.players.player.deck = [createCardInstance(filler, 'player', 'p-d1')];
    sLocked.players.opponent.shields = [
      { id: 'opp-sh-lk', shieldId: 'opp-sh-lk', card: terrorPit, isBroken: false }
    ];
    const bLocked = breakOpponentShields(sLocked, 'player', 1, { targetIndices: [0] });
    const afterLocked = step(bLocked, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-lk',
      activate: true,
      targets: ['p-glena']
    });
    assert.equal(afterLocked.pendingInteraction, null);
    assert.equal(afterLocked.players.player.battleZone.some((c) => c.instanceId === 'p-glena'), true);
    assert.equal(afterLocked.players.player.deck.length, 1);
  });
});

describe('GitHub Issue #110 — Brain Serum draws up to 2 cards', () => {
  const brainSerum = findCard('Brain Serum');
  const spiralGate = findCard('Spiral Gate');
  const glena = findCard('Glena Vuele, the Hypnotic');
  const filler = findCard('Immortal Baron, Vorg');

  it('prompts interactive human to choose 2, 1, or 0 draws when cast in main phase', () => {
    for (const chosen of ['2', '1', '0']) {
      const s = makeBaseState(true);
      s.players.player.hand = [createCardInstance(brainSerum, 'player', 'p-brain')];
      s.players.player.manaZone = [0, 1, 2, 3].map((i) => ({
        instanceId: `p-mana-${i}`,
        card: spiralGate,
        isTapped: false
      }));
      const deckBefore = s.players.player.deck.length;

      const prompted = step(s, {
        type: 'CAST_SPELL',
        player: 'player',
        cardInstanceId: 'p-brain'
      });

      assert.equal(prompted.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(prompted.pendingInteraction?.actionKind, 'CHOOSE_NUMBER');
      assert.equal(prompted.pendingInteraction?.sourceCardName, 'Brain Serum');
      assert.deepEqual(prompted.pendingInteraction?.raceOptions, ['2', '1', '0']);
      assert.equal(
        prompted.players.player.graveyard.some((c) => c.instanceId === 'p-brain'),
        true,
        'Brain Serum should be moved to graveyard once cast'
      );

      const resolved = step(prompted, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [],
        selectedRace: chosen
      });

      const expected = Number(chosen);
      assert.equal(resolved.pendingInteraction, null);
      assert.equal(resolved.players.player.hand.length, expected);
      assert.equal(resolved.players.player.deck.length, deckBefore - expected);
      assert.equal(resolved.winner, null);
    }
  });

  it('caps options to remaining deck size and avoids deck-out when deck has 1 or 0 cards', () => {
    // 1 card left in deck -> offers ['1', '0']; choosing '0' keeps player alive
    const s1 = makeBaseState(true);
    s1.players.player.hand = [createCardInstance(brainSerum, 'player', 'p-brain')];
    s1.players.player.manaZone = [0, 1, 2, 3].map((i) => ({
      instanceId: `p-mana-${i}`,
      card: spiralGate,
      isTapped: false
    }));
    s1.players.player.deck = [createCardInstance(filler, 'player', 'p-last-card')];

    const prompted1 = step(s1, {
      type: 'CAST_SPELL',
      player: 'player',
      cardInstanceId: 'p-brain'
    });
    assert.equal(prompted1.pendingInteraction?.actionKind, 'CHOOSE_NUMBER');
    assert.deepEqual(prompted1.pendingInteraction?.raceOptions, ['1', '0']);

    const choseZero = step(prompted1, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [],
      selectedRace: '0'
    });
    assert.equal(choseZero.players.player.deck.length, 1);
    assert.equal(choseZero.players.player.hand.length, 0);
    assert.equal(choseZero.winner, null);

    // 0 cards left in deck -> skips prompt and does NOT lose by deck-out
    const s0 = makeBaseState(true);
    s0.players.player.hand = [createCardInstance(brainSerum, 'player', 'p-brain')];
    s0.players.player.manaZone = [0, 1, 2, 3].map((i) => ({
      instanceId: `p-mana-${i}`,
      card: spiralGate,
      isTapped: false
    }));
    s0.players.player.deck = [];

    const resolved0 = step(s0, {
      type: 'CAST_SPELL',
      player: 'player',
      cardInstanceId: 'p-brain'
    });
    assert.equal(resolved0.pendingInteraction, null);
    assert.equal(resolved0.players.player.hand.length, 0);
    assert.equal(resolved0.winner, null);
  });

  it('honors explicit target count and auto-draws up to 2 for non-interactive/AI seats', () => {
    const sHuman = makeBaseState(true);
    const deckBefore = sHuman.players.player.deck.length;
    const drawOne = resolveSpellEffect(sHuman, 'player', brainSerum, ['1']);
    assert.equal(drawOne.pendingInteraction, null);
    assert.equal(drawOne.players.player.hand.length, 1);
    assert.equal(drawOne.players.player.deck.length, deckBefore - 1);

    const drawZero = resolveSpellEffect(sHuman, 'player', brainSerum, ['0']);
    assert.equal(drawZero.pendingInteraction, null);
    assert.equal(drawZero.players.player.hand.length, 0);
    assert.equal(drawZero.players.player.deck.length, deckBefore);

    const sAi = makeBaseState(true);
    const aiDeckBefore = sAi.players.opponent.deck.length;
    const aiDrawn = resolveSpellEffect(sAi, 'opponent', brainSerum);
    assert.equal(aiDrawn.pendingInteraction, null);
    assert.equal(aiDrawn.players.opponent.hand.length, 2);
    assert.equal(aiDrawn.players.opponent.deck.length, aiDeckBefore - 2);
  });

  it('prompts draw choice when cast as a Shield Trigger and defers opponent Glena Vuele watcher until resolved', () => {
    const s = makeBaseState(true);
    s.players.opponent.battleZone = [makeCreature(glena, 'opponent', 'o-glena')];
    s.players.opponent.deck = [createCardInstance(filler, 'opponent', 'o-d1')];
    s.players.player.deck = [
      createCardInstance(filler, 'player', 'p-d1'),
      createCardInstance(filler, 'player', 'p-d2'),
      createCardInstance(filler, 'player', 'p-d3')
    ];
    s.players.player.shields = [
      { id: 'p-sh-bs', shieldId: 'p-sh-bs', card: brainSerum, isBroken: false }
    ];
    const oppShieldsBefore = s.players.opponent.shields.length;

    const afterBreak = breakOpponentShields(s, 'opponent', 1, { targetIndices: [0] });
    assert.equal(afterBreak.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');

    const afterActivate = step(afterBreak, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'player',
      shieldId: 'p-sh-bs',
      activate: true
    });
    assert.equal(afterActivate.pendingInteraction?.type, 'ZONE_SELECTION');
    assert.equal(afterActivate.pendingInteraction?.actionKind, 'CHOOSE_NUMBER');
    assert.deepEqual(afterActivate.pendingInteraction?.raceOptions, ['2', '1', '0']);
    assert.equal(afterActivate.players.opponent.shields.length, oppShieldsBefore);

    const afterDrawChoice = step(afterActivate, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [],
      selectedRace: '1'
    });
    assert.equal(afterDrawChoice.pendingInteraction, null);
    assert.equal(afterDrawChoice.players.player.hand.length, 1);
    assert.equal(afterDrawChoice.players.player.deck.length, 2);
    assert.equal(afterDrawChoice.players.opponent.shields.length, oppShieldsBefore + 1);
  });
});
