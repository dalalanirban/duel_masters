import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { getCreatureEffectivePower } from '../continuous.ts';
import { breakOpponentShields } from '../zones.ts';
import { flipStartingCoin, resolveStartingPlayerFromToss } from '../coinToss.ts';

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

function makeBaseState(interactiveHuman = true, startingPlayer = 'player') {
  const deck = buildTestDeck('issues-31-35', CARD_LIST.slice(0, 10));
  const state = initializeGame(deck, deck, startingPlayer, { interactiveHuman, shuffle: false });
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

describe('GitHub Issues #31-#35 Regression Suite', () => {
  it('#31 Glena Vuele lets player add top of deck to shields when opponent activates a Shield Trigger spell or creature', () => {
    const glena = findCard('Glena Vuele, the Hypnotic');
    const holyAwe = findCard('Holy Awe');
    const filler = findCard('La Ura Giga, Sky Guardian');
    const triggerCreature = CARD_LIST.find(
      (c) => c.type === 'Creature' && c.isShieldTrigger && !/destroy/i.test(c.rulesText || '')
    );
    assert.ok(triggerCreature, 'Should find a Shield Trigger creature in catalog');

    // Spell Shield Trigger case
    const state = makeBaseState(true);
    state.players.player.battleZone = [makeCreature(glena, 'player', 'p-glena')];
    state.players.player.deck = [
      createCardInstance(filler, 'player', 'p-top-1'),
      createCardInstance(filler, 'player', 'p-top-2')
    ];
    state.players.opponent.shields = [
      { id: 'opp-sh-1', shieldId: 'opp-sh-1', card: holyAwe, isBroken: false },
      { id: 'opp-sh-2', shieldId: 'opp-sh-2', card: triggerCreature, isBroken: false }
    ];
    state.players.opponent.battleZone = [makeCreature(filler, 'opponent', 'o-blocker')];

    const broken1 = breakOpponentShields(state, 'player', 1, { targetIndices: [0] });
    assert.equal(broken1.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');

    const oppUsesSpellST = step(broken1, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-1',
      activate: true
    });
    assert.equal(
      oppUsesSpellST.pendingInteraction?.type,
      'OPTIONAL_CHOICE',
      'Glena Vuele should offer OPTIONAL_CHOICE when opponent uses Shield Trigger'
    );
    assert.equal(oppUsesSpellST.pendingInteraction?.effectType, 'MANA_ADD_SHIELD_DECK');

    const beforeShields = oppUsesSpellST.players.player.shields.length;
    const beforeDeck = oppUsesSpellST.players.player.deck.length;
    const accepted = step(oppUsesSpellST, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: true
    });
    assert.equal(accepted.players.player.shields.length, beforeShields + 1);
    assert.equal(accepted.players.player.deck.length, beforeDeck - 1);

    // Creature Shield Trigger + decline case
    const broken2 = breakOpponentShields(accepted, 'player', 1);
    const oppUsesCreatureST = step(broken2, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-2',
      activate: true
    });
    assert.equal(oppUsesCreatureST.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    const declined = step(oppUsesCreatureST, {
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: 'player',
      accept: false
    });
    assert.equal(declined.players.player.shields.length, beforeShields + 1);
    assert.equal(declined.players.player.deck.length, beforeDeck - 1);
  });

  it('#31 Glena Vuele does NOT trigger when opponent declines Shield Trigger, and auto-adds when controlled by AI', () => {
    const glena = findCard('Glena Vuele, the Hypnotic');
    const holyAwe = findCard('Holy Awe');
    const filler = findCard('La Ura Giga, Sky Guardian');

    const stateDecline = makeBaseState(true);
    stateDecline.players.player.battleZone = [makeCreature(glena, 'player', 'p-glena')];
    stateDecline.players.opponent.shields = [
      { id: 'opp-sh-1', shieldId: 'opp-sh-1', card: holyAwe, isBroken: false }
    ];
    const broken = breakOpponentShields(stateDecline, 'player', 1);
    const oppDeclined = step(broken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'opponent',
      shieldId: 'opp-sh-1',
      activate: false
    });
    assert.equal(oppDeclined.pendingInteraction, null);

    // AI controls Glena Vuele and player activates a Shield Trigger
    const aiState = makeBaseState(true);
    aiState.activePlayer = 'opponent';
    aiState.players.opponent.battleZone = [makeCreature(glena, 'opponent', 'ai-glena')];
    aiState.players.opponent.deck = [createCardInstance(filler, 'opponent', 'ai-top-1')];
    aiState.players.player.shields = [
      { id: 'p-sh-1', shieldId: 'p-sh-1', card: holyAwe, isBroken: false }
    ];
    const aiBroken = breakOpponentShields(aiState, 'opponent', 1);
    const aiBeforeShields = aiBroken.players.opponent.shields.length;
    const playerActivated = step(aiBroken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'player',
      shieldId: 'p-sh-1',
      activate: true
    });
    assert.equal(playerActivated.players.opponent.shields.length, aiBeforeShields + 1);
    assert.equal(playerActivated.players.opponent.deck.length, 0);
  });

  it('#32 Sol Galla gains +3000 power after spell resolves until end of turn, and dies first if spell destroys it', () => {
    const solGalla = findCard('Sol Galla, Halo Guardian');
    const faerieLife = findCard('Faerie Life');
    const crimsonHammer = findCard('Crimson Hammer');
    const holyAwe = findCard('Holy Awe');
    const filler = findCard('Bronze-Arm Tribe');

    const state = makeBaseState(true);
    state.players.player.battleZone = [makeCreature(solGalla, 'player', 'p-sol')];
    state.players.player.manaZone = Array.from({ length: 8 }, (_, i) => ({
      instanceId: `pm-${i}`,
      card: i % 2 === 0 ? filler : holyAwe,
      isTapped: false
    }));
    state.players.player.hand = [
      createCardInstance(faerieLife, 'player', 'h-fl'),
      createCardInstance(holyAwe, 'player', 'h-ha')
    ];
    state.players.player.deck = [createCardInstance(filler, 'player', 'd-1')];

    // Cast Faerie Life -> Sol Galla gets +3000 -> 4000
    const s1 = step(state, { type: 'CAST_SPELL', player: 'player', cardInstanceId: 'h-fl' });
    const solAfter1 = s1.players.player.battleZone.find((c) => c.instanceId === 'p-sol');
    assert.equal(
      getCreatureEffectivePower(solAfter1, false, s1.players.player, s1.players.opponent, false, s1),
      4000
    );

    // Opponent casts Holy Awe -> stacks another +3000 -> 7000
    s1.activePlayer = 'opponent';
    s1.players.opponent.manaZone = Array.from({ length: 6 }, (_, i) => ({
      instanceId: `om-${i}`,
      card: holyAwe,
      isTapped: false
    }));
    s1.players.opponent.hand = [createCardInstance(holyAwe, 'opponent', 'oh-ha')];
    const s2 = step(s1, { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: 'oh-ha' });
    const solAfter2 = s2.players.player.battleZone.find((c) => c.instanceId === 'p-sol');
    assert.equal(
      getCreatureEffectivePower(solAfter2, false, s2.players.player, s2.players.opponent, true, s2),
      7000
    );

    // End turn resets temporary +3000 boosts back to base 1000
    const sEot = step(s2, { type: 'END_TURN', player: 'opponent' });
    const solAfterEot = sEot.players.player.battleZone.find((c) => c.instanceId === 'p-sol');
    assert.equal(
      getCreatureEffectivePower(solAfterEot, false, sEot.players.player, sEot.players.opponent, false, sEot),
      1000
    );

    // Reminder text: "Do what the spell says before this creature gets the extra power."
    // Fire spell (Crimson Hammer, <= 2000 power) kills 1000-power Sol Galla BEFORE +3000 applies
    const burnState = makeBaseState(true);
    burnState.players.player.battleZone = [makeCreature(solGalla, 'player', 'p-sol-burn')];
    burnState.players.opponent.battleZone = [];
    burnState.activePlayer = 'opponent';
    burnState.players.opponent.manaZone = Array.from({ length: 4 }, (_, i) => ({
      instanceId: `fm-${i}`,
      card: crimsonHammer,
      isTapped: false
    }));
    burnState.players.opponent.hand = [createCardInstance(crimsonHammer, 'opponent', 'oh-ch')];
    const afterBurn = step(burnState, {
      type: 'CAST_SPELL',
      player: 'opponent',
      cardInstanceId: 'oh-ch',
      targets: ['p-sol-burn']
    });
    assert.equal(afterBurn.players.player.battleZone.length, 0, 'Sol Galla (1000) should die to Crimson Hammer before +3000 applies');
    assert.equal(afterBurn.players.player.graveyard.length, 1);
  });

  it('#33 Pala Olesis grants +2000 during opponent turn across spell checks and AI combat evaluation', () => {
    const pala = findCard('Pala Olesis, Morning Guardian');
    const vorg = findCard('Immortal Baron, Vorg'); // 2000 base power
    const crimsonHammer = findCard('Crimson Hammer'); // destroys <= 2000
    const marauder = findCard('Super Explosive Volcanodon'); // or any 3000+ creature
    const att3000 =
      CARD_LIST.find(
        (c) =>
          c.type === 'Creature' &&
          c.power === 3000 &&
          (c.powerAttackerBonus || 0) === 0 &&
          !/can't attack|slayer|blocker/i.test(c.rulesText || '')
      ) || marauder;

    const state = makeBaseState(true);
    state.players.player.battleZone = [
      makeCreature(pala, 'player', 'p-pala'),
      makeCreature(vorg, 'player', 'p-vorg', { isTapped: true })
    ];
    state.players.opponent.battleZone = [
      makeCreature(att3000, 'opponent', 'o-att', { summonedTurn: 1, isTapped: false })
    ];
    state.players.opponent.manaZone = Array.from({ length: 4 }, (_, i) => ({
      instanceId: `om-${i}`,
      card: crimsonHammer,
      isTapped: false
    }));
    state.players.opponent.hand = [createCardInstance(crimsonHammer, 'opponent', 'oh-ch')];

    // Transition from player's turn into opponent's turn
    const oppTurn = step(state, { type: 'END_TURN', player: 'player' });
    assert.equal(oppTurn.activePlayer, 'opponent');

    // During opponent's turn, Vorg must be 4000, so Crimson Hammer (<=2000) cannot destroy Vorg
    const afterHammer = step(
      { ...oppTurn, phase: 'MAIN' },
      {
        type: 'CAST_SPELL',
        player: 'opponent',
        cardInstanceId: 'oh-ch',
        targets: ['p-vorg']
      }
    );
    assert.ok(
      afterHammer.players.player.battleZone.some((c) => c.instanceId === 'p-vorg'),
      'Vorg has 4000 power via Pala Olesis during opponent turn so Crimson Hammer (<=2000) must not destroy it'
    );

    // AI in ATTACK phase must recognize tapped Vorg has 4000 > 3000 and attack a shield instead of suiciding
    const aiAtkState = { ...afterHammer, phase: 'ATTACK' };
    const aiMove = getAiAction(aiAtkState, 'opponent');
    assert.equal(aiMove?.type, 'DECLARE_ATTACK');
    assert.equal(
      aiMove?.target?.type,
      'shield',
      'AI must evaluate tapped Vorg as 4000 during opponent turn and not attack into it with 3000 power'
    );
  });

  it('#34 Rapid Reincarnation handles interactive sacrifice, replacement decline, Evolution creatures in hand, and ST timing', () => {
    const rapid = findCard('Rapid Reincarnation');
    const laUra = findCard('La Ura Giga, Sky Guardian'); // Cost 1 Light Guardian
    const glena = findCard('Glena Vuele, the Hypnotic'); // Cost 5 Evolution Guardian
    const vorg = findCard('Immortal Baron, Vorg');
    const hulcus = findCard('Aqua Hulcus'); // Cost 3, CIP draw 1
    const aquaGuard = findCard('Aqua Guard');
    // Creature with optional destroy-to-hand replacement (e.g. Gigastand)
    const gigastand = findCard('Gigastand');

    // 1. Replacement declined -> sacrificed creature STILL destroyed -> summoning prompt MUST still appear
    const repState = makeBaseState(true);
    repState.players.player.manaZone = Array.from({ length: 5 }, (_, i) => ({
      instanceId: `rm-${i}`,
      card: laUra,
      isTapped: false
    }));
    repState.players.player.battleZone = [
      makeCreature(gigastand, 'player', 'p-giga'),
      makeCreature(laUra, 'player', 'p-bait')
    ];
    repState.players.player.hand = [
      createCardInstance(rapid, 'player', 'h-rapid'),
      createCardInstance(glena, 'player', 'h-glena'),
      createCardInstance(hulcus, 'player', 'h-hulcus')
    ];
    repState.players.player.deck = [createCardInstance(vorg, 'player', 'p-deck-1')];

    const r1 = step(repState, { type: 'CAST_SPELL', player: 'player', cardInstanceId: 'h-rapid' });
    assert.equal(r1.pendingInteraction?.actionKind, 'RAPID_REINCARNATION_SACRIFICE');

    const r2 = step(r1, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['p-giga'] });
    assert.equal(r2.pendingInteraction?.type, 'OPTIONAL_CHOICE');
    assert.equal(r2.pendingInteraction?.effectType, 'DESTROY_TO_HAND');

    const r3 = step(r2, { type: 'RESOLVE_OPTIONAL_CHOICE', player: 'player', accept: false });
    assert.equal(
      r3.pendingInteraction?.actionKind,
      'RAPID_REINCARNATION_HAND_TO_BZ',
      'Rapid Reincarnation must still open hand summon prompt after sacrifice replacement is declined'
    );

    // 2. Evolution creature (Glena Vuele, cost 5 <= 5 mana, with Guardian bait p-bait) must appear in options!
    const optNames = r3.pendingInteraction.options.map((o) => o.card.name);
    assert.ok(optNames.includes('Glena Vuele, the Hypnotic'), 'Evolution creature with valid bait must be selectable');
    assert.ok(optNames.includes('Aqua Hulcus'));

    const r4 = step(r3, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['h-glena'] });
    assert.equal(r4.pendingInteraction, null);
    assert.ok(
      r4.players.player.battleZone.some((c) => c.card.name === 'Glena Vuele, the Hypnotic'),
      'Glena Vuele should evolve onto La Ura Giga into the battle zone'
    );

    // 3. Shield Trigger cast on opponent's Turn 1 when opponent went first -> summoned creature has no sickness on player's Turn 1
    const stState = makeBaseState(true, 'opponent');
    stState.turn = 1;
    stState.activePlayer = 'opponent';
    stState.phase = 'ATTACK';
    stState.players.opponent.shields = [];
    stState.players.player.manaZone = Array.from({ length: 3 }, (_, i) => ({
      instanceId: `stm-${i}`,
      card: laUra,
      isTapped: false
    }));
    stState.players.player.battleZone = [makeCreature(aquaGuard, 'player', 'p-sac')];
    stState.players.player.hand = [createCardInstance(vorg, 'player', 'h-vorg')];
    stState.players.player.shields = [
      { id: 'p-sh-rapid', shieldId: 'p-sh-rapid', card: rapid, isBroken: false }
    ];
    const stBroken = breakOpponentShields(stState, 'opponent', 1);
    const st1 = step(stBroken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: 'player',
      shieldId: 'p-sh-rapid',
      activate: true
    });
    const st2 = step(st1, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['p-sac'] });
    const st3 = step(st2, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['h-vorg'] });
    const stEnded = step(st3, { type: 'END_TURN', player: 'opponent' });
    assert.equal(stEnded.activePlayer, 'player');
    assert.equal(stEnded.turn, 1);
    const atkState = { ...stEnded, phase: 'ATTACK' };
    const attackAttempt = step(atkState, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerInstanceId: 'h-vorg',
      target: { type: 'player' }
    });
    assert.equal(attackAttempt.winner, 'player', 'Creature put via ST Rapid Reincarnation must attack on player next turn');
  });

  it('#35 Coin Toss determines starting player cleanly and respects Turn-1 draw rules', () => {
    assert.equal(flipStartingCoin(() => 0.1), 'heads');
    assert.equal(flipStartingCoin(() => 0.9), 'tails');
    assert.equal(resolveStartingPlayerFromToss('heads', 'player'), 'player');
    assert.equal(resolveStartingPlayerFromToss('heads', 'opponent'), 'opponent');
    assert.equal(resolveStartingPlayerFromToss('tails', 'player'), 'opponent');

    const deck = buildTestDeck('toss-deck', CARD_LIST.slice(0, 10));
    const oppFirst = initializeGame(deck, deck, resolveStartingPlayerFromToss('tails'), { interactiveHuman: true });
    assert.equal(oppFirst.activePlayer, 'opponent');
    assert.equal(oppFirst.turn, 1);
    assert.equal(oppFirst.players.opponent.hand.length, 5);
    assert.equal(oppFirst.players.player.hand.length, 5);
  });
});
