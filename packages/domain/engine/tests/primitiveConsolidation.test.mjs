import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import {
  isLegalOpponentTarget,
  getChoosableOpponentCreatures,
  getSpellTargetRequirement,
  pickExplicitOrFirstTarget
} from '../targeting.ts';
import {
  breakOpponentShields,
  destroyCreature,
  destroyOpponentCreaturesByMaxPower,
  discardAllHandCards,
  sendOwnShieldToGraveyard
} from '../zones.ts';
import { triggerAttack, triggerCIP, triggerUnblocked } from '../triggers.ts';
import { resolveSpellEffect } from '../spells.ts';
import { resolveTapAbility } from '../tapAbilities.ts';
import {
  resolveWaveStrikerCIP,
  resolveTurboRushOnAttack,
  resolveTurboRushOnUnblocked,
  resolveSilentSkill,
  shouldAiActivateSilentSkill
} from '../advancedMechanics.ts';
import { getAiAction } from '../ai.ts';
import { buildZoneOptions } from '../interactionHelpers.ts';
import { toManaCard } from '../mana.ts';

function findCard(name) {
  const card = CARD_LIST.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (!card) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return card;
}

function makeDeck(id, name, card) {
  return {
    id,
    name,
    items: [{ card, count: 40 }],
    updatedAt: Date.now()
  };
}

function makeCreature(card, owner, instanceId, isTapped = false) {
  return {
    instanceId,
    card,
    owner,
    isTapped,
    summonedTurn: 1,
    powerModifier: 0
  };
}

describe('Task 1: Core Targeting & ZoneOps Helpers', () => {
  const petrova = findCard('Petrova, Channeler of Suns');
  const yuliana = findCard('Yuliana, Channeler of Suns');
  const ailzonius = findCard('Warlord Ailzonius');
  const vorg = findCard('Immortal Baron, Vorg');
  const bolshack = findCard('Bolshack Dragon');
  const koocPollon = findCard('Kooc Pollon');
  const chainsOfSacrifice = findCard('Chains of Sacrifice');
  const davaTorey = findCard('Dava Torey, Seeker of Clouds');
  const volcanicArrows = findCard('Volcanic Arrows');
  const terrorPit = findCard('Terror Pit');

  function createBaseState() {
    const state = initializeGame(
      makeDeck('p-deck', 'Player Deck', vorg),
      makeDeck('o-deck', 'Opponent Deck', vorg),
      'player',
      { shuffle: false }
    );
    return {
      ...state,
      turn: 1,
      activePlayer: 'player',
      interactiveHuman: true,
      pendingInteraction: null,
      pendingInteractionQueue: []
    };
  }

  describe('targeting.ts: isLegalOpponentTarget & getChoosableOpponentCreatures', () => {
    it('isLegalOpponentTarget blocks opponent Petrova, allows own Petrova and non-protected opponent creatures', () => {
      const oppPetrova = makeCreature(petrova, 'opponent', 'opp-petrova');
      const ownPetrova = makeCreature(petrova, 'player', 'own-petrova');
      const oppVorg = makeCreature(vorg, 'opponent', 'opp-vorg');
      const oppBolshack = makeCreature(bolshack, 'opponent', 'opp-bolshack');
      const oppKooc = makeCreature(koocPollon, 'opponent', 'opp-kooc');

      assert.equal(isLegalOpponentTarget(oppPetrova, 'player'), false);
      assert.equal(isLegalOpponentTarget(ownPetrova, 'player'), true);
      assert.equal(isLegalOpponentTarget(oppVorg, 'player'), true);
      assert.equal(isLegalOpponentTarget(oppBolshack, 'player'), true);
      assert.equal(isLegalOpponentTarget(oppKooc, 'player'), true);
    });

    it('getChoosableOpponentCreatures filters out Petrova, Yuliana, and Warlord Ailzonius while honoring predicate', () => {
      const base = createBaseState();
      const state = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(yuliana, 'opponent', 'opp-yuliana', false),
              makeCreature(ailzonius, 'opponent', 'opp-ailzonius', false),
              makeCreature(vorg, 'opponent', 'opp-vorg-untapped', false),
              makeCreature(bolshack, 'opponent', 'opp-bolshack-tapped', true),
              makeCreature(koocPollon, 'opponent', 'opp-kooc-untapped', false)
            ]
          }
        }
      };

      const allChoosable = getChoosableOpponentCreatures(state, 'player');
      assert.deepEqual(
        allChoosable.map((c) => c.instanceId),
        ['opp-vorg-untapped', 'opp-bolshack-tapped', 'opp-kooc-untapped']
      );

      const untappedChoosable = getChoosableOpponentCreatures(
        state,
        'player',
        (c) => !c.isTapped
      );
      assert.deepEqual(
        untappedChoosable.map((c) => c.instanceId),
        ['opp-vorg-untapped', 'opp-kooc-untapped']
      );
    });

    it('getSpellTargetRequirement handles Chains of Sacrifice with maxTargets 2, minTargets 0, and untargetability filtering', () => {
      const base = createBaseState();
      const mixedState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg'),
              makeCreature(koocPollon, 'opponent', 'opp-kooc')
            ]
          }
        }
      };

      const reqMixed = getSpellTargetRequirement(chainsOfSacrifice, mixedState, 'player');
      assert.equal(reqMixed.maxTargets, 2);
      assert.equal(reqMixed.minTargets, 0);
      assert.equal(reqMixed.requiresTarget, true);
      assert.deepEqual(reqMixed.validTargetIds, ['opp-vorg', 'opp-kooc']);

      const petrovaOnlyState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };

      const reqPetrovaOnly = getSpellTargetRequirement(chainsOfSacrifice, petrovaOnlyState, 'player');
      assert.equal(reqPetrovaOnly.maxTargets, 2);
      assert.equal(reqPetrovaOnly.minTargets, 0);
      assert.equal(reqPetrovaOnly.requiresTarget, false);
      assert.deepEqual(reqPetrovaOnly.validTargetIds, []);
    });

    it('pickExplicitOrFirstTarget matches first valid ID in targets order, returns undefined on explicit miss, and returns candidates[0] when omitted', () => {
      const c1 = makeCreature(vorg, 'opponent', 'opp-vorg');
      const c2 = makeCreature(bolshack, 'opponent', 'opp-bolshack');

      assert.equal(pickExplicitOrFirstTarget([c1, c2])?.instanceId, 'opp-vorg');
      assert.equal(pickExplicitOrFirstTarget([c1, c2], [])?.instanceId, 'opp-vorg');
      assert.equal(
        pickExplicitOrFirstTarget([c1, c2], ['opp-petrova', 'opp-bolshack'])?.instanceId,
        'opp-bolshack'
      );
      assert.equal(pickExplicitOrFirstTarget([c1, c2], ['opp-petrova']), undefined);
      assert.equal(pickExplicitOrFirstTarget([], ['opp-vorg']), undefined);
    });
  });

  describe('boardRemoval.ts (via zones.ts): destroyOpponentCreaturesByMaxPower', () => {
    it('destroys only opponent creatures with effective power <= maxPower and logs exact count', () => {
      const base = createBaseState();
      const weakOwn = makeCreature(vorg, 'player', 'own-vorg'); // 2000
      const oppSmall = makeCreature(vorg, 'opponent', 'opp-vorg'); // 2000 <= 3000
      const oppWeakened = {
        ...makeCreature(bolshack, 'opponent', 'opp-weak-bolshack'),
        powerModifier: -3000
      }; // 6000 - 3000 = 3000 <= 3000
      const oppBig = makeCreature(bolshack, 'opponent', 'opp-big-bolshack'); // 6000 > 3000

      const state = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [weakOwn], graveyard: [] },
          opponent: {
            ...base.players.opponent,
            battleZone: [oppSmall, oppWeakened, oppBig],
            graveyard: []
          }
        }
      };

      const after = destroyOpponentCreaturesByMaxPower(state, 'player', 3000, 'Searing Wave');
      assert.deepEqual(after.players.player.battleZone.map((c) => c.instanceId), ['own-vorg']);
      assert.deepEqual(
        after.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-big-bolshack']
      );
      assert.deepEqual(
        after.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-vorg', 'opp-weak-bolshack']
      );
      assert.equal(
        after.actionLog[after.actionLog.length - 1],
        'player destroyed 2 opponent creature(s) with power 3000 or less with Searing Wave.'
      );
    });
  });

  describe('zoneOps.ts: discardAllHandCards', () => {
    it('discards opponent hand on turn 1, puts Madness card into opponent battleZone with summonedTurn 0, and empties hand', () => {
      const base = createBaseState();
      const madnessCard = createCardInstance(davaTorey, 'opponent', 'opp-dava-1');
      const normalCard = createCardInstance(vorg, 'opponent', 'opp-vorg-1');
      const state = {
        ...base,
        turn: 1,
        activePlayer: 'player',
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            hand: [madnessCard, normalCard],
            battleZone: [],
            graveyard: []
          }
        }
      };

      const nextState = discardAllHandCards(state, 'opponent', 'discarded entire hand');
      assert.equal(nextState.players.opponent.hand.length, 0);
      assert.equal(nextState.players.opponent.battleZone.length, 1);
      assert.equal(nextState.players.opponent.battleZone[0].instanceId, 'opp-dava-1');
      assert.equal(nextState.players.opponent.battleZone[0].summonedTurn, 0);
      assert.equal(nextState.players.opponent.graveyard.length, 1);
      assert.equal(nextState.players.opponent.graveyard[0].instanceId, 'opp-vorg-1');
    });

    it('returns unchanged state cleanly when hand is empty or state.winner is set', () => {
      const base = createBaseState();
      const emptyHandState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            hand: []
          }
        }
      };
      assert.equal(discardAllHandCards(emptyHandState, 'opponent'), emptyHandState);

      const wonState = {
        ...base,
        winner: 'player',
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            hand: [createCardInstance(vorg, 'opponent', 'opp-vorg-1')]
          }
        }
      };
      assert.equal(discardAllHandCards(wonState, 'opponent'), wonState);
    });
  });

  describe('zoneOps.ts: sendOwnShieldToGraveyard', () => {
    it('burns explicit matching shield.id (and shieldId) synchronously without enqueuing PLAYER_SHIELD_TO_GY or triggering Shield Trigger', () => {
      const base = createBaseState();
      const s1 = createShieldInstance(vorg, 'player', 0);
      const s2 = {
        ...createShieldInstance(terrorPit, 'player', 1), // Shield Trigger card
        id: 'shield-p-2',
        shieldId: 'shield-alias-2'
      };
      const state = {
        ...base,
        interactiveHuman: true,
        pendingInteraction: null,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [s1, s2],
            graveyard: []
          }
        }
      };

      const nextById = sendOwnShieldToGraveyard(state, 'player', volcanicArrows, [s2.id]);
      assert.equal(nextById.pendingInteraction, null);
      assert.equal(nextById.players.player.shields.length, 1);
      assert.equal(nextById.players.player.shields[0].id, s1.id);
      assert.equal(nextById.players.player.graveyard.length, 1);
      assert.equal(nextById.players.player.graveyard[0].card.name, 'Terror Pit');

      const nextByShieldId = sendOwnShieldToGraveyard(state, 'player', volcanicArrows, ['shield-alias-2']);
      assert.equal(nextByShieldId.pendingInteraction, null);
      assert.equal(nextByShieldId.players.player.shields.length, 1);
      assert.equal(nextByShieldId.players.player.graveyard.length, 1);
      assert.equal(nextByShieldId.players.player.graveyard[0].card.name, 'Terror Pit');
    });

    it('enqueues ZONE_SELECTION PLAYER_SHIELD_TO_GY with hideCards: true when interactive player has >1 shields and targetShieldIds has unrelated creature ID', () => {
      const base = createBaseState();
      const s1 = createShieldInstance(vorg, 'player', 0);
      const s2 = createShieldInstance(bolshack, 'player', 1);
      const state = {
        ...base,
        interactiveHuman: true,
        pendingInteraction: null,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [s1, s2],
            graveyard: []
          }
        }
      };

      const nextState = sendOwnShieldToGraveyard(state, 'player', volcanicArrows, ['opp-creature-1']);
      assert.equal(nextState.players.player.shields.length, 2);
      assert.equal(nextState.players.player.graveyard.length, 0);
      assert.ok(nextState.pendingInteraction, 'Should enqueue pendingInteraction');
      assert.equal(nextState.pendingInteraction.type, 'ZONE_SELECTION');
      assert.equal(nextState.pendingInteraction.actionKind, 'PLAYER_SHIELD_TO_GY');
      assert.equal(nextState.pendingInteraction.options.length, 2);
      assert.ok(
        nextState.pendingInteraction.options.every((opt) => opt.isHidden === true),
        'Shield options must have hideCards: true (isHidden: true)'
      );
    });

    it('burns unbroken[0] synchronously without Shield Trigger when player has 1 shield, owner is opponent, or interactiveHuman is false', () => {
      const base = createBaseState();
      const singleShield = createShieldInstance(terrorPit, 'player', 0);
      const oneShieldState = {
        ...base,
        interactiveHuman: true,
        pendingInteraction: null,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [singleShield],
            graveyard: []
          }
        }
      };

      const afterSingle = sendOwnShieldToGraveyard(oneShieldState, 'player', volcanicArrows);
      assert.equal(afterSingle.pendingInteraction, null);
      assert.equal(afterSingle.players.player.shields.length, 0);
      assert.equal(afterSingle.players.player.graveyard.length, 1);
      assert.equal(afterSingle.players.player.graveyard[0].card.name, 'Terror Pit');

      const oppS1 = createShieldInstance(terrorPit, 'opponent', 0);
      const oppS2 = createShieldInstance(vorg, 'opponent', 1);
      const oppMultiState = {
        ...base,
        interactiveHuman: true,
        pendingInteraction: null,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            shields: [oppS1, oppS2],
            graveyard: []
          }
        }
      };

      const afterOpp = sendOwnShieldToGraveyard(oppMultiState, 'opponent', volcanicArrows);
      assert.equal(afterOpp.pendingInteraction, null);
      assert.equal(afterOpp.players.opponent.shields.length, 1);
      assert.equal(afterOpp.players.opponent.shields[0].id, oppS2.id);
      assert.equal(afterOpp.players.opponent.graveyard.length, 1);
      assert.equal(afterOpp.players.opponent.graveyard[0].card.name, 'Terror Pit');

      const nonInteractiveState = {
        ...base,
        interactiveHuman: false,
        pendingInteraction: null,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [
              createShieldInstance(terrorPit, 'player', 0),
              createShieldInstance(vorg, 'player', 1)
            ],
            graveyard: []
          }
        }
      };

      const afterNonInteractive = sendOwnShieldToGraveyard(
        nonInteractiveState,
        'player',
        volcanicArrows
      );
      assert.equal(afterNonInteractive.pendingInteraction, null);
      assert.equal(afterNonInteractive.players.player.shields.length, 1);
      assert.equal(afterNonInteractive.players.player.graveyard.length, 1);
      assert.equal(afterNonInteractive.players.player.graveyard[0].card.name, 'Terror Pit');
    });
  });
});

describe('Task 2: Madness Discard, Shield Burn, Multicolor Charger ST & AI CIP Consolidation', () => {
  const gigaclaws = findCard('Gigaclaws');
  const deathPhoenix = findCard('Death Phoenix, Avatar of Doom');
  const davaTorey = findCard('Dava Torey, Seeker of Clouds');
  const vorg = findCard('Immortal Baron, Vorg');
  const terrorPit = findCard('Terror Pit');
  const muscleCharger = findCard('Muscle Charger');
  const stratosphereGiant = findCard('Stratosphere Giant');
  const ucarn = findCard('Explosive Fighter Ucarn');
  const galklifeDragon = findCard('Galklife Dragon');
  const laUraGiga = findCard('La Ura Giga, Sky Guardian');

  function createTask2BaseState() {
    const state = initializeGame(
      makeDeck('p-deck', 'Player Deck', vorg),
      makeDeck('o-deck', 'Opponent Deck', vorg),
      'player',
      { shuffle: false }
    );
    return {
      ...state,
      turn: 1,
      activePlayer: 'player',
      phase: 'MAIN',
      interactiveHuman: true,
      pendingInteraction: null,
      pendingInteractionQueue: []
    };
  }

  it('Gigaclaws Turbo Rush attack trigger discards opponent Madness creature into battleZone with summonedTurn 0 on Turn 1', () => {
    const base = createTask2BaseState();
    const attacker = makeCreature(gigaclaws, 'player', 'p-gigaclaws-1');
    const madnessCard = createCardInstance(davaTorey, 'opponent', 'opp-dava-giga');
    const normalCard = createCardInstance(vorg, 'opponent', 'opp-vorg-giga');
    const state = {
      ...base,
      turn: 1,
      activePlayer: 'player',
      phase: 'ATTACK',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          battleZone: [attacker],
          shieldsBrokenThisTurn: ['other-ally-1']
        },
        opponent: {
          ...base.players.opponent,
          hand: [madnessCard, normalCard],
          battleZone: [],
          graveyard: []
        }
      }
    };

    const nextState = triggerAttack(state, 'player', attacker);
    assert.equal(nextState.players.opponent.hand.length, 0);
    assert.equal(nextState.players.opponent.battleZone.length, 1);
    assert.equal(nextState.players.opponent.battleZone[0].instanceId, 'opp-dava-giga');
    assert.equal(nextState.players.opponent.battleZone[0].summonedTurn, 0);
    assert.equal(nextState.players.opponent.graveyard.length, 1);
    assert.equal(nextState.players.opponent.graveyard[0].instanceId, 'opp-vorg-giga');
  });

  it('Death Phoenix leaves-BZ trigger routes opponent hand discard through canonical Madness replacement', () => {
    const base = createTask2BaseState();
    const dp = makeCreature(deathPhoenix, 'player', 'p-dp-1');
    const madnessCard = createCardInstance(davaTorey, 'opponent', 'opp-dava-dp');
    const normalCard = createCardInstance(vorg, 'opponent', 'opp-vorg-dp');
    const state = {
      ...base,
      turn: 1,
      activePlayer: 'player',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          battleZone: [dp],
          graveyard: []
        },
        opponent: {
          ...base.players.opponent,
          hand: [madnessCard, normalCard],
          battleZone: [],
          graveyard: []
        }
      }
    };

    const nextState = destroyCreature(state, 'p-dp-1');
    assert.equal(nextState.players.opponent.hand.length, 0);
    assert.equal(nextState.players.opponent.battleZone.length, 1);
    assert.equal(nextState.players.opponent.battleZone[0].instanceId, 'opp-dava-dp');
    assert.equal(nextState.players.opponent.battleZone[0].summonedTurn, 0);
    assert.equal(nextState.players.opponent.graveyard.length, 1);
    assert.equal(nextState.players.opponent.graveyard[0].instanceId, 'opp-vorg-dp');
  });

  it('ZONE_SELECTION OPPONENT_DISCARD_HAND on Turn 1 sets Madness summonedTurn 0 and preserves contextData counts, while own-turn PLAYER_DISCARD_FROM_HAND sends Madness to graveyard', () => {
    const base = createTask2BaseState();
    const oppDava = createCardInstance(davaTorey, 'opponent', 'opp-dava-zs');
    const oppVorg = createCardInstance(vorg, 'opponent', 'opp-vorg-zs');
    const oppStateBase = {
      ...base,
      turn: 1,
      activePlayer: 'player',
      players: {
        ...base.players,
        opponent: {
          ...base.players.opponent,
          hand: [oppDava, oppVorg],
          battleZone: [],
          graveyard: []
        }
      }
    };
    const oppOpts = buildZoneOptions(oppStateBase, 'opponent', ['hand']);

    // 1. OPPONENT_DISCARD_HAND with drawPerDiscard
    const drawState = {
      ...oppStateBase,
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'opponent',
        sourceCardId: 'test-discard',
        sourceCardName: 'Cranium Clamp',
        actionKind: 'OPPONENT_DISCARD_HAND',
        prompt: 'Choose 2 cards to discard.',
        options: oppOpts,
        minSelections: 2,
        maxSelections: 2,
        contextData: { drawPerDiscard: true }
      }
    };
    const afterOppDiscard = step(drawState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'opponent',
      selectedIds: ['opp-dava-zs', 'opp-vorg-zs']
    });
    assert.equal(afterOppDiscard.players.opponent.battleZone.length, 1);
    assert.equal(afterOppDiscard.players.opponent.battleZone[0].instanceId, 'opp-dava-zs');
    assert.equal(
      afterOppDiscard.players.opponent.battleZone[0].summonedTurn,
      0,
      'Opponent-turn Madness creature must have summonedTurn === (turn - 1) === 0, not 1'
    );
    assert.equal(afterOppDiscard.players.opponent.graveyard.length, 1);
    assert.equal(afterOppDiscard.players.opponent.graveyard[0].instanceId, 'opp-vorg-zs');
    assert.equal(
      afterOppDiscard.players.opponent.hand.length,
      2,
      'drawPerDiscard should still draw 2 cards for the 2 discarded cards'
    );

    // 2. thenGrantDoubleBreaker and thenBounceSameCount respect discardedCount
    const dbState = {
      ...oppStateBase,
      players: {
        ...oppStateBase.players,
        opponent: {
          ...oppStateBase.players.opponent,
          battleZone: [makeCreature(vorg, 'opponent', 'opp-bz-1')]
        }
      },
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'opponent',
        sourceCardId: 'test-db',
        sourceCardName: 'Test DB Discard',
        actionKind: 'OPPONENT_DISCARD_HAND',
        prompt: 'Discard up to 2 cards.',
        options: oppOpts,
        minSelections: 0,
        maxSelections: 2,
        contextData: { thenGrantDoubleBreaker: true }
      }
    };
    const afterDb = step(dbState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'opponent',
      selectedIds: ['opp-dava-zs', 'opp-vorg-zs']
    });
    assert.equal(afterDb.pendingInteraction?.actionKind, 'GRANT_DOUBLE_BREAKER_BZ');
    assert.equal(afterDb.pendingInteraction?.maxSelections, 2);

    const bounceState = {
      ...oppStateBase,
      players: {
        ...oppStateBase.players,
        player: {
          ...oppStateBase.players.player,
          battleZone: [makeCreature(vorg, 'player', 'p-bz-1'), makeCreature(vorg, 'player', 'p-bz-2')]
        }
      },
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'opponent',
        sourceCardId: 'test-bounce',
        sourceCardName: 'Test Bounce Discard',
        actionKind: 'OPPONENT_DISCARD_HAND',
        prompt: 'Discard up to 2 cards.',
        options: oppOpts,
        minSelections: 0,
        maxSelections: 2,
        contextData: { thenBounceSameCount: true }
      }
    };
    const afterBounce = step(bounceState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'opponent',
      selectedIds: ['opp-vorg-zs']
    });
    assert.equal(afterBounce.pendingInteraction?.actionKind, 'OPPONENT_BOUNCE_BZ');
    assert.equal(afterBounce.pendingInteraction?.maxSelections, 1);

    // 3. PLAYER_DISCARD_FROM_HAND on own turn sends Madness card to graveyard
    const selfDava = createCardInstance(davaTorey, 'player', 'p-dava-self');
    const selfBase = {
      ...base,
      turn: 1,
      activePlayer: 'player',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          hand: [selfDava],
          battleZone: [],
          graveyard: []
        }
      }
    };
    const selfDiscardState = {
      ...selfBase,
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: 'test-self-discard',
        sourceCardName: 'Emergency Typhoon',
        actionKind: 'PLAYER_DISCARD_FROM_HAND',
        prompt: 'Choose 1 card to discard.',
        options: buildZoneOptions(selfBase, 'player', ['hand']),
        minSelections: 1,
        maxSelections: 1
      }
    };
    const afterSelfDiscard = step(selfDiscardState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: ['p-dava-self']
    });
    assert.equal(afterSelfDiscard.players.player.hand.length, 0);
    assert.equal(afterSelfDiscard.players.player.battleZone.length, 0);
    assert.equal(afterSelfDiscard.players.player.graveyard.length, 1);
    assert.equal(afterSelfDiscard.players.player.graveyard[0].instanceId, 'p-dava-self');
  });

  it('ZONE_SELECTION PLAYER_BURN_OPP_SHIELD routes through destroyOpponentShields without triggering Shield Trigger and handles empty/zero shields safely', () => {
    const base = createTask2BaseState();
    const s1 = createShieldInstance(terrorPit, 'opponent', 0);
    const s2 = createShieldInstance(vorg, 'opponent', 1);
    const state = {
      ...base,
      players: {
        ...base.players,
        opponent: {
          ...base.players.opponent,
          shields: [s1, s2],
          hand: [],
          graveyard: []
        }
      }
    };
    const shieldOpts = buildZoneOptions(state, 'opponent', ['shields'], undefined, { hideCards: true });

    const burnState = {
      ...state,
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: 'test-burn',
        sourceCardName: 'Bolmeteus Test',
        actionKind: 'PLAYER_BURN_OPP_SHIELD',
        prompt: 'Choose 1 opponent shield to burn.',
        options: shieldOpts,
        minSelections: 0,
        maxSelections: 1
      }
    };

    const afterBurn = step(burnState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [s1.id]
    });
    assert.equal(afterBurn.pendingInteraction, null);
    assert.equal(afterBurn.players.opponent.shields.length, 1);
    assert.equal(afterBurn.players.opponent.shields[0].id, s2.id);
    assert.equal(afterBurn.players.opponent.graveyard.length, 1);
    assert.equal(afterBurn.players.opponent.graveyard[0].card.name, 'Terror Pit');
    assert.equal(afterBurn.players.opponent.hand.length, 0);

    // Empty selectedIds is a safe no-op
    const afterEmpty = step(burnState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: []
    });
    assert.equal(afterEmpty.pendingInteraction, null);
    assert.equal(afterEmpty.players.opponent.shields.length, 2);
    assert.equal(afterEmpty.players.opponent.graveyard.length, 0);

    // 0 unbroken shields (e.g. broken shield or 0 shields) safely does not burn
    const brokenShield = { ...s1, isBroken: true };
    const zeroUnbrokenState = {
      ...state,
      players: {
        ...state.players,
        opponent: {
          ...state.players.opponent,
          shields: [brokenShield],
          graveyard: []
        }
      },
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: 'test-burn',
        sourceCardName: 'Bolmeteus Test',
        actionKind: 'PLAYER_BURN_OPP_SHIELD',
        prompt: 'Choose 1 opponent shield to burn.',
        options: [shieldOpts[0]],
        minSelections: 0,
        maxSelections: 1
      }
    };
    const afterZeroUnbroken = step(zeroUnbrokenState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [brokenShield.id]
    });
    assert.equal(afterZeroUnbroken.pendingInteraction, null);
    assert.equal(afterZeroUnbroken.players.opponent.shields.length, 1);
    assert.equal(afterZeroUnbroken.players.opponent.graveyard.length, 0);

    // 0 shields with empty selectedIds resolves cleanly
    const zeroShieldsState = {
      ...state,
      players: {
        ...state.players,
        opponent: {
          ...state.players.opponent,
          shields: [],
          graveyard: []
        }
      },
      pendingInteraction: {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: 'test-burn',
        sourceCardName: 'Bolmeteus Test',
        actionKind: 'PLAYER_BURN_OPP_SHIELD',
        prompt: 'Choose 1 opponent shield to burn.',
        options: [],
        minSelections: 0,
        maxSelections: 0
      }
    };
    const afterZeroShields = step(zeroShieldsState, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: []
    });
    assert.equal(afterZeroShields.pendingInteraction, null);
    assert.equal(afterZeroShields.players.opponent.shields.length, 0);
    assert.equal(afterZeroShields.players.opponent.graveyard.length, 0);
  });

  it('RESOLVE_SHIELD_TRIGGER Charger routes through toManaCard: multicolor enters tapped while monocolor enters untapped', () => {
    const base = createTask2BaseState();
    const multiChargerCard = {
      ...muscleCharger,
      id: 'TEST-MC-CHARGER',
      civilizations: ['Light', 'Darkness'],
      isMultiCiv: true,
      isShieldTrigger: true
    };
    const monoChargerCard = {
      ...muscleCharger,
      id: 'TEST-MONO-CHARGER',
      isShieldTrigger: true
    };

    const multiShield = createShieldInstance(multiChargerCard, 'player', 0);
    const multiState = {
      ...base,
      turn: 2,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          shields: [multiShield],
          hand: [],
          manaZone: [],
          graveyard: []
        }
      }
    };
    const multiBroken = breakOpponentShields(multiState, 'opponent', 1);
    assert.equal(multiBroken.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');

    const afterMultiTrigger = step(multiBroken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      shieldId: multiShield.id,
      activate: true
    });
    assert.equal(afterMultiTrigger.players.player.hand.length, 0);
    assert.equal(afterMultiTrigger.players.player.graveyard.length, 0);
    assert.equal(afterMultiTrigger.players.player.manaZone.length, 1);
    assert.equal(afterMultiTrigger.players.player.manaZone[0].instanceId, multiShield.id);
    assert.equal(afterMultiTrigger.players.player.manaZone[0].isTapped, true);

    const monoShield = createShieldInstance(monoChargerCard, 'player', 0);
    const monoState = {
      ...base,
      turn: 2,
      activePlayer: 'opponent',
      phase: 'ATTACK',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          shields: [monoShield],
          hand: [],
          manaZone: [],
          graveyard: []
        }
      }
    };
    const monoBroken = breakOpponentShields(monoState, 'opponent', 1);
    const afterMonoTrigger = step(monoBroken, {
      type: 'RESOLVE_SHIELD_TRIGGER',
      shieldId: monoShield.id,
      activate: true
    });
    assert.equal(afterMonoTrigger.players.player.hand.length, 0);
    assert.equal(afterMonoTrigger.players.player.graveyard.length, 0);
    assert.equal(afterMonoTrigger.players.player.manaZone.length, 1);
    assert.equal(afterMonoTrigger.players.player.manaZone[0].instanceId, monoShield.id);
    assert.equal(afterMonoTrigger.players.player.manaZone[0].isTapped, false);
  });

  it('Stratosphere Giant AI branch summons up to 2 Dragons from opponent hand and fires triggerCIP for each summoned Dragon', () => {
    const base = createTask2BaseState();
    const giant = makeCreature(stratosphereGiant, 'player', 'p-giant-1');
    const pLightTarget = makeCreature(laUraGiga, 'player', 'p-laura-1');
    const oppUcarn = createCardInstance(ucarn, 'opponent', 'opp-ucarn-1');
    const oppGalklife = createCardInstance(galklifeDragon, 'opponent', 'opp-galklife-1');
    const oppVorg = createCardInstance(vorg, 'opponent', 'opp-vorg-keep');
    const oppMana1 = toManaCard(createCardInstance(vorg, 'opponent', 'opp-mana-1'));
    const oppMana2 = toManaCard(createCardInstance(vorg, 'opponent', 'opp-mana-2'));

    const state = {
      ...base,
      turn: 5,
      activePlayer: 'player',
      players: {
        ...base.players,
        player: {
          ...base.players.player,
          battleZone: [giant, pLightTarget],
          graveyard: []
        },
        opponent: {
          ...base.players.opponent,
          hand: [oppUcarn, oppGalklife, oppVorg],
          manaZone: [oppMana1, oppMana2],
          battleZone: [],
          graveyard: []
        }
      }
    };

    const nextState = triggerCIP(state, 'player', giant);
    assert.deepEqual(
      nextState.players.opponent.battleZone.map((c) => c.instanceId),
      ['opp-ucarn-1', 'opp-galklife-1']
    );
    assert.deepEqual(
      nextState.players.opponent.hand.map((c) => c.instanceId),
      ['opp-vorg-keep']
    );
    // Ucarn CIP put 2 opponent mana cards into opponent graveyard
    assert.equal(nextState.players.opponent.manaZone.length, 0);
    assert.equal(nextState.players.opponent.graveyard.length, 2);
    // Galklife Dragon CIP destroyed player's <=4000 Light creature (La Ura Giga)
    assert.equal(
      nextState.players.player.battleZone.some((c) => c.instanceId === 'p-laura-1'),
      false
    );
    assert.equal(
      nextState.players.player.graveyard.some((c) => c.instanceId === 'p-laura-1'),
      true
    );
  });
});

describe('Task 3: Spell Untargetability & Self-Shield Burn Consolidation', () => {
  const petrova = findCard('Petrova, Channeler of Suns');
  const yuliana = findCard('Yuliana, Channeler of Suns');
  const ailzonius = findCard('Warlord Ailzonius');
  const vorg = findCard('Immortal Baron, Vorg');
  const aquaHulcus = findCard('Aqua Hulcus');
  const rothus = findCard('Rothus, the Traveler');
  const bolshack = findCard('Bolshack Dragon');
  const bloodySquito = findCard('Bloody Squito');
  const laUraGiga = findCard('La Ura Giga, Sky Guardian');
  const terrorPit = findCard('Terror Pit');

  const moonlightFlash = findCard('Moonlight Flash');
  const laserWhip = findCard('Laser Whip');
  const apocalypseVise = findCard('Apocalypse Vise');
  const chainsOfSacrifice = findCard('Chains of Sacrifice');
  const miraculousRebirth = findCard('Miraculous Rebirth');
  const hydroHurricane = findCard('Hydro Hurricane');
  const teleportation = findCard('Teleportation');
  const volcanicArrows = findCard('Volcanic Arrows');
  const searingWave = findCard('Searing Wave');
  const snakeAttack = findCard('Snake Attack');

  function createTask3BaseState(interactiveHuman = false) {
    const state = initializeGame(
      makeDeck('p-deck', 'Player Deck', vorg),
      makeDeck('o-deck', 'Opponent Deck', vorg),
      'player',
      { shuffle: false, interactiveHuman }
    );
    return {
      ...state,
      turn: 3,
      activePlayer: 'player',
      phase: 'MAIN',
      interactiveHuman,
      pendingInteraction: null,
      pendingInteractionQueue: []
    };
  }

  describe('Untargetable opponent creatures (Petrova / Yuliana / Warlord Ailzonius) across targeted spells', () => {
    it('auto-selection skips opponent Petrova when legal targets exist and never throws on Petrova-only boards while preserving friendly sub-effects', () => {
      const base = createTask3BaseState(false);

      // 1. Moonlight Flash: skips Petrova, taps legal creatures; no-ops cleanly on Petrova-only
      const mfMixed = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(vorg, 'opponent', 'opp-vorg', false)
            ]
          }
        }
      };
      const afterMfMixed = resolveSpellEffect(mfMixed, 'player', moonlightFlash);
      assert.equal(afterMfMixed.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterMfMixed.players.opponent.battleZone[1].isTapped, true);

      const mfPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', false)]
          }
        }
      };
      const afterMfOnly = resolveSpellEffect(mfPetrovaOnly, 'player', moonlightFlash);
      assert.equal(afterMfOnly.players.opponent.battleZone[0].isTapped, false);

      // 2. Laser Whip: skips Petrova when tapping, and still grants friendly unblockable when Petrova-only
      const lwMixed = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(vorg, 'player', 'own-vorg', false)]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(aquaHulcus, 'opponent', 'opp-hulcus', false)
            ]
          }
        }
      };
      const afterLwMixed = resolveSpellEffect(lwMixed, 'player', laserWhip);
      assert.equal(afterLwMixed.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterLwMixed.players.opponent.battleZone[1].isTapped, true);
      assert.equal(afterLwMixed.players.player.battleZone[0].tempUnblockable, true);

      const lwPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(vorg, 'player', 'own-vorg', false)]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', false)]
          }
        }
      };
      const afterLwOnly = resolveSpellEffect(lwPetrovaOnly, 'player', laserWhip);
      assert.equal(afterLwOnly.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterLwOnly.players.player.battleZone[0].tempUnblockable, true);

      // 3. Apocalypse Vise: greedy auto-selection skips Petrova, no-ops on Petrova-only
      const avMixed = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(rothus, 'opponent', 'opp-roth')
            ]
          }
        }
      };
      const afterAvMixed = resolveSpellEffect(avMixed, 'player', apocalypseVise);
      assert.deepEqual(
        afterAvMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      const avPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      const afterAvOnly = resolveSpellEffect(avPetrovaOnly, 'player', apocalypseVise);
      assert.equal(afterAvOnly.players.opponent.battleZone.length, 1);

      // 4. Chains of Sacrifice: auto-selection skips Petrova (and still sacrifices own lowest creature!)
      const cosMixed = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(vorg, 'player', 'own-vorg')]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'), // 3500
              makeCreature(vorg, 'opponent', 'opp-vorg') // 2000
            ]
          }
        }
      };
      const afterCosMixed = resolveSpellEffect(cosMixed, 'player', chainsOfSacrifice);
      assert.deepEqual(
        afterCosMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.equal(afterCosMixed.players.player.battleZone.length, 0);

      const cosPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(vorg, 'player', 'own-vorg')]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      const afterCosOnly = resolveSpellEffect(cosPetrovaOnly, 'player', chainsOfSacrifice);
      assert.deepEqual(
        afterCosOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.equal(afterCosOnly.players.player.battleZone.length, 0);

      // 5. Miraculous Rebirth: auto-selection skips Petrova (3500 <= 5000), pulls same cost as legal target; no-ops on Petrova-only
      const mrMixed = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            deck: [createCardInstance(vorg, 'player', 'deck-vorg-2')],
            battleZone: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'), // 3500 <= 5000
              makeCreature(vorg, 'opponent', 'opp-vorg') // 2000 <= 5000, cost 2
            ]
          }
        }
      };
      const afterMrMixed = resolveSpellEffect(mrMixed, 'player', miraculousRebirth);
      assert.deepEqual(
        afterMrMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.deepEqual(
        afterMrMixed.players.player.battleZone.map((c) => c.instanceId),
        ['deck-vorg-2']
      );

      const mrPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            deck: [createCardInstance(petrova, 'player', 'deck-petrova-5')],
            battleZone: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      const afterMrOnly = resolveSpellEffect(mrPetrovaOnly, 'player', miraculousRebirth);
      assert.equal(afterMrOnly.players.opponent.battleZone.length, 1);
      assert.equal(afterMrOnly.players.player.battleZone.length, 0);

      // 6. Hydro Hurricane: auto-selection skips Petrova, and interactive OPPONENT_BOUNCE_BZ filters Petrova out
      const hhMixed = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(bloodySquito, 'player', 'own-dark')]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'), // 3500
              makeCreature(vorg, 'opponent', 'opp-vorg') // 2000
            ]
          }
        }
      };
      const afterHhMixed = resolveSpellEffect(hhMixed, 'player', hydroHurricane);
      assert.deepEqual(
        afterHhMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      const hhPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(bloodySquito, 'player', 'own-dark')]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      const afterHhOnly = resolveSpellEffect(hhPetrovaOnly, 'player', hydroHurricane);
      assert.deepEqual(
        afterHhOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      const hhInteractive = {
        ...hhMixed,
        interactiveHuman: true,
        players: {
          ...hhMixed.players,
          opponent: {
            ...hhMixed.players.opponent,
            manaZone: []
          }
        }
      };
      const afterHhInteractive = resolveSpellEffect(hhInteractive, 'player', hydroHurricane);
      assert.equal(afterHhInteractive.pendingInteraction?.actionKind, 'OPPONENT_BOUNCE_BZ');
      assert.deepEqual(
        afterHhInteractive.pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-vorg']
      );

      const hhInteractiveOnlyPetrova = {
        ...hhPetrovaOnly,
        interactiveHuman: true,
        players: {
          ...hhPetrovaOnly.players,
          opponent: {
            ...hhPetrovaOnly.players.opponent,
            manaZone: []
          }
        }
      };
      const afterHhIntOnly = resolveSpellEffect(hhInteractiveOnlyPetrova, 'player', hydroHurricane);
      assert.equal(afterHhIntOnly.pendingInteraction, null);

      // 7. Teleportation: auto-selection skips Petrova, no-ops on Petrova-only
      const tpMixed = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      const afterTpMixed = resolveSpellEffect(tpMixed, 'player', teleportation);
      assert.deepEqual(
        afterTpMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      const tpPetrovaOnly = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      const afterTpOnly = resolveSpellEffect(tpPetrovaOnly, 'player', teleportation);
      assert.deepEqual(
        afterTpOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
    });

    it('throws /cannot be chosen/i when explicitly targeting opponent Petrova (or Yuliana/Ailzonius), while Teleportation allows targeting own Petrova', () => {
      const base = createTask3BaseState(false);
      const state = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [
              makeCreature(petrova, 'player', 'own-petrova'),
              makeCreature(bloodySquito, 'player', 'own-dark'),
              makeCreature(laUraGiga, 'player', 'own-light')
            ]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(ailzonius, 'opponent', 'opp-ailzonius')
            ]
          }
        }
      };

      assert.throws(
        () => resolveSpellEffect(state, 'player', moonlightFlash, ['opp-petrova']),
        /cannot be chosen/i
      );
      assert.throws(
        () => resolveSpellEffect(state, 'player', laserWhip, ['opp-petrova', 'own-dark']),
        /cannot be chosen/i
      );
      assert.throws(
        () => resolveSpellEffect(state, 'player', apocalypseVise, ['opp-petrova']),
        /cannot be chosen/i
      );
      assert.throws(
        () => resolveSpellEffect(state, 'player', chainsOfSacrifice, ['opp-yuliana']),
        /cannot be chosen/i
      );
      assert.throws(
        () => resolveSpellEffect(state, 'player', miraculousRebirth, ['opp-petrova']),
        /cannot be chosen/i
      );
      assert.throws(
        () => resolveSpellEffect(state, 'player', hydroHurricane, ['opp-ailzonius']),
        /cannot be chosen/i
      );
      assert.throws(
        () => resolveSpellEffect(state, 'player', teleportation, ['opp-petrova']),
        /cannot be chosen/i
      );

      // Targeting your OWN Petrova with Teleportation succeeds!
      const afterOwnBounce = resolveSpellEffect(state, 'player', teleportation, ['own-petrova']);
      assert.equal(
        afterOwnBounce.players.player.battleZone.some((c) => c.instanceId === 'own-petrova'),
        false
      );
      assert.equal(
        afterOwnBounce.players.player.hand.some((c) => c.instanceId === 'own-petrova'),
        true
      );
    });
  });

  describe('Self-shield burn consolidation (Volcanic Arrows, Snake Attack, Searing Wave)', () => {
    it('Volcanic Arrows rejects opponent Petrova, destroys legal target <= 6000, and routes shield burn via sendOwnShieldToGraveyard', () => {
      const base = createTask3BaseState(true);
      const s1 = createShieldInstance(terrorPit, 'player', 0);
      const s2 = {
        ...createShieldInstance(vorg, 'player', 1),
        id: 'p-shield-2',
        shieldId: 'p-shield-alias-2'
      };
      const interactiveMulti = {
        ...base,
        interactiveHuman: true,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [s1, s2],
            graveyard: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(bolshack, 'opponent', 'opp-bolshack') // 6000
            ],
            graveyard: []
          }
        }
      };

      assert.throws(
        () => resolveSpellEffect(interactiveMulti, 'player', volcanicArrows, ['opp-petrova']),
        /cannot be chosen/i
      );

      // Interactive player with 2 shields and creature target destroys creature and enqueues PLAYER_SHIELD_TO_GY
      const afterInteractive = resolveSpellEffect(interactiveMulti, 'player', volcanicArrows, ['opp-bolshack']);
      assert.equal(afterInteractive.players.opponent.battleZone.length, 1);
      assert.equal(afterInteractive.players.opponent.battleZone[0].instanceId, 'opp-petrova');
      assert.equal(afterInteractive.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(afterInteractive.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_GY');
      assert.ok(afterInteractive.pendingInteraction?.options.every((o) => o.isHidden === true));

      const afterPick = step(afterInteractive, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [s1.id]
      });
      assert.equal(afterPick.pendingInteraction, null);
      assert.equal(afterPick.players.player.shields.length, 1);
      assert.equal(afterPick.players.player.graveyard.some((c) => c.instanceId === s1.id), true);

      // Explicit shieldId in targets burns synchronously without ST
      const afterExplicit = resolveSpellEffect(interactiveMulti, 'player', volcanicArrows, [
        'opp-bolshack',
        s1.id
      ]);
      assert.equal(afterExplicit.pendingInteraction, null);
      assert.equal(afterExplicit.players.player.shields.length, 1);
      assert.equal(afterExplicit.players.player.graveyard[0].card.name, 'Terror Pit');

      // Single shield (interactive) and non-interactive multi-shield both burn synchronously without ST
      const singleShieldState = {
        ...interactiveMulti,
        players: {
          ...interactiveMulti.players,
          player: { ...interactiveMulti.players.player, shields: [s1] }
        }
      };
      const afterSingle = resolveSpellEffect(singleShieldState, 'player', volcanicArrows, ['opp-bolshack']);
      assert.equal(afterSingle.pendingInteraction, null);
      assert.equal(afterSingle.players.player.shields.length, 0);
      assert.equal(afterSingle.players.player.graveyard[0].card.name, 'Terror Pit');

      const nonInteractive = { ...interactiveMulti, interactiveHuman: false };
      const afterNonInt = resolveSpellEffect(nonInteractive, 'player', volcanicArrows, ['opp-bolshack']);
      assert.equal(afterNonInt.pendingInteraction, null);
      assert.equal(afterNonInt.players.player.shields.length, 1);
      assert.equal(afterNonInt.players.player.graveyard[0].card.name, 'Terror Pit');
    });

    it('Snake Attack grants Double Breaker to friendly creatures and routes shield burn through sendOwnShieldToGraveyard', () => {
      const base = createTask3BaseState(true);
      const s1 = createShieldInstance(terrorPit, 'player', 0);
      const s2 = createShieldInstance(vorg, 'player', 1);
      const multiInteractive = {
        ...base,
        interactiveHuman: true,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(vorg, 'player', 'own-vorg')],
            shields: [s1, s2],
            graveyard: []
          }
        }
      };

      const afterInteractive = resolveSpellEffect(multiInteractive, 'player', snakeAttack);
      assert.equal(afterInteractive.players.player.battleZone[0].tempDoubleBreaker, true);
      assert.equal(afterInteractive.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_GY');
      assert.ok(afterInteractive.pendingInteraction?.options.every((o) => o.isHidden === true));

      // Single shield / opponent / non-interactive resolve synchronously without ST
      const singleState = {
        ...multiInteractive,
        players: {
          ...multiInteractive.players,
          player: { ...multiInteractive.players.player, shields: [s1] }
        }
      };
      const afterSingle = resolveSpellEffect(singleState, 'player', snakeAttack);
      assert.equal(afterSingle.pendingInteraction, null);
      assert.equal(afterSingle.players.player.battleZone[0].tempDoubleBreaker, true);
      assert.equal(afterSingle.players.player.shields.length, 0);
      assert.equal(afterSingle.players.player.graveyard[0].card.name, 'Terror Pit');

      const oppMulti = {
        ...base,
        interactiveHuman: true,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(vorg, 'opponent', 'opp-vorg')],
            shields: [createShieldInstance(terrorPit, 'opponent', 0), createShieldInstance(vorg, 'opponent', 1)],
            graveyard: []
          }
        }
      };
      const afterOpp = resolveSpellEffect(oppMulti, 'opponent', snakeAttack);
      assert.equal(afterOpp.pendingInteraction, null);
      assert.equal(afterOpp.players.opponent.battleZone[0].tempDoubleBreaker, true);
      assert.equal(afterOpp.players.opponent.shields.length, 1);
      assert.equal(afterOpp.players.opponent.graveyard[0].card.name, 'Terror Pit');

      const nonInteractive = { ...multiInteractive, interactiveHuman: false };
      const afterNonInt = resolveSpellEffect(nonInteractive, 'player', snakeAttack);
      assert.equal(afterNonInt.pendingInteraction, null);
      assert.equal(afterNonInt.players.player.shields.length, 1);
      assert.equal(afterNonInt.players.player.graveyard[0].card.name, 'Terror Pit');
    });

    it('Searing Wave resolves synchronously on 1 shield / explicit shield / AI / non-interactive, and defers wipe cleanly through PLAYER_SHIELD_TO_GY on multi-shield interactive player', () => {
      const base = createTask3BaseState(true);
      const s1 = createShieldInstance(terrorPit, 'player', 0);
      const s2 = createShieldInstance(vorg, 'player', 1);

      const multiInteractive = {
        ...base,
        interactiveHuman: true,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(vorg, 'player', 'own-vorg')], // 2000, must survive
            shields: [s1, s2],
            graveyard: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(aquaHulcus, 'opponent', 'opp-hulcus'), // 2000, destroyed
              makeCreature(rothus, 'opponent', 'opp-rothus') // 4000, survives
            ],
            graveyard: []
          }
        }
      };

      // Interactive player with >1 shields and no explicit shield ID enqueues PLAYER_SHIELD_TO_GY
      const afterCast = resolveSpellEffect(multiInteractive, 'player', searingWave);
      assert.equal(afterCast.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(afterCast.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_GY');
      assert.ok(afterCast.pendingInteraction?.options.every((o) => o.isHidden === true));

      const afterResolve = step(afterCast, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [s1.id]
      });
      assert.equal(afterResolve.pendingInteraction, null);
      assert.equal(afterResolve.players.player.shields.length, 1);
      assert.equal(afterResolve.players.player.shields[0].id, s2.id);
      assert.equal(afterResolve.players.player.graveyard[0].card.name, 'Terror Pit');
      assert.deepEqual(
        afterResolve.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-rothus']
      );
      assert.equal(
        afterResolve.players.opponent.graveyard.some((c) => c.instanceId === 'opp-hulcus'),
        true
      );
      assert.equal(afterResolve.players.player.battleZone.length, 1);

      // Single shield with interactiveHuman: true resolves synchronously
      const singleInteractive = {
        ...multiInteractive,
        players: {
          ...multiInteractive.players,
          player: { ...multiInteractive.players.player, shields: [s1] }
        }
      };
      const afterSingle = resolveSpellEffect(singleInteractive, 'player', searingWave);
      assert.equal(afterSingle.pendingInteraction, null);
      assert.equal(afterSingle.players.player.shields.length, 0);
      assert.equal(afterSingle.players.player.graveyard[0].card.name, 'Terror Pit');
      assert.deepEqual(
        afterSingle.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-rothus']
      );

      // Explicit shieldId with interactiveHuman: true and >1 shields resolves synchronously
      const afterExplicit = resolveSpellEffect(multiInteractive, 'player', searingWave, [s2.id]);
      assert.equal(afterExplicit.pendingInteraction, null);
      assert.deepEqual(
        afterExplicit.players.player.shields.map((s) => s.id),
        [s1.id]
      );
      assert.equal(afterExplicit.players.player.graveyard[0].instanceId, s2.id);
      assert.deepEqual(
        afterExplicit.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-rothus']
      );

      // Opponent (AI) with >1 shields resolves synchronously
      const oppMulti = {
        ...base,
        interactiveHuman: true,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [
              makeCreature(aquaHulcus, 'player', 'p-hulcus'), // 2000, destroyed
              makeCreature(rothus, 'player', 'p-rothus') // 4000, survives
            ]
          },
          opponent: {
            ...base.players.opponent,
            shields: [createShieldInstance(terrorPit, 'opponent', 0), createShieldInstance(vorg, 'opponent', 1)],
            graveyard: []
          }
        }
      };
      const afterOpp = resolveSpellEffect(oppMulti, 'opponent', searingWave);
      assert.equal(afterOpp.pendingInteraction, null);
      assert.equal(afterOpp.players.opponent.shields.length, 1);
      assert.equal(afterOpp.players.opponent.graveyard[0].card.name, 'Terror Pit');
      assert.deepEqual(
        afterOpp.players.player.battleZone.map((c) => c.instanceId),
        ['p-rothus']
      );

      // interactiveHuman: false resolves synchronously
      const nonInteractive = { ...multiInteractive, interactiveHuman: false };
      const afterNonInt = resolveSpellEffect(nonInteractive, 'player', searingWave);
      assert.equal(afterNonInt.pendingInteraction, null);
      assert.equal(afterNonInt.players.player.shields.length, 1);
      assert.equal(afterNonInt.players.player.graveyard[0].card.name, 'Terror Pit');
      assert.deepEqual(
        afterNonInt.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-rothus']
      );
    });
  });
});

describe('Task 4: Batched Untargetability Guard Consolidation', () => {
  const petrova = findCard('Petrova, Channeler of Suns');
  const yuliana = findCard('Yuliana, Channeler of Suns');
  const ailzonius = findCard('Warlord Ailzonius');
  const vorg = findCard('Immortal Baron, Vorg');
  const laUraGiga = findCard('La Ura Giga, Sky Guardian');
  const bolshack = findCard('Bolshack Dragon');

  const corile = findCard('Corile');
  const aquaSurfer = findCard('Aqua Surfer');
  const aquaSniper = findCard('Aqua Sniper');
  const unicornFish = findCard('Unicorn Fish');
  const miele = findCard('Miele, Vizier of Lightning');
  const kolon = findCard('Kolon, the Oracle');
  const rippleLotus = findCard('Ripple Lotus Q');
  const smashHorn = findCard('Smash Horn Q');
  const windAxe = findCard('Wind Axe, the Warrior Savage');
  const stormWrangler = findCard('Storm Wrangler, the Furious');
  const tentacleCluster = findCard('Tentacle Cluster');
  const shockTrooperMykee = findCard('Shock Trooper Mykee');
  const metalwingSkyterror = findCard('Metalwing Skyterror');
  const muramasa = findCard('Muramasa, Duke of Blades');
  const leQuist = findCard('Le Quist, the Oracle');

  const aeropica = findCard('Aeropica');
  const chenTreg = findCard('Chen Treg, Vizier of Blades');
  const technoTotem = findCard('Techno Totem');
  const rikabuScrewdriver = findCard("Rikabu's Screwdriver");
  const kipoContraption = findCard("Kipo's Contraption");
  const heavyweightDragon = findCard('Heavyweight Dragon');
  const tankMutant = findCard('Tank Mutant');

  const aquaTrickster = findCard('Aqua Trickster');
  const bonfireLizard = findCard('Bonfire Lizard');
  const flameTrooperGoliac = findCard('Flame Trooper Goliac');
  const merlee = findCard('Merlee, the Oracle');
  const asra = findCard('Asra, Vizier of Safety');
  const slaphappyGalback = findCard('Slaphappy Soldier Galback');
  const gachack = findCard('Gachack, Mechanical Doll');
  const brad = findCard("Brad, Super Kickin' Dynamo");
  const flohdani = findCard('Flohdani, the Spydroid');
  const pinpointLunatron = findCard('Pinpoint Lunatron');
  const soderlight = findCard('Soderlight, the Cold Blade');

  function createTask4BaseState(interactiveHuman = false) {
    const state = initializeGame(
      makeDeck('p-deck', 'Player Deck', vorg),
      makeDeck('o-deck', 'Opponent Deck', vorg),
      'player',
      { shuffle: false, interactiveHuman }
    );
    return {
      ...state,
      turn: 4,
      activePlayer: 'player',
      phase: 'MAIN',
      interactiveHuman,
      pendingInteraction: null,
      pendingInteractionQueue: []
    };
  }

  describe('1. CIP triggers (triggers.ts) & AI Creature Shield Trigger (ai.ts)', () => {
    it('Corile never selects or bottom-decks opponent Petrova, skips on Petrova-only, and picks legal sibling', () => {
      const corileInst = makeCreature(corile, 'player', 'p-corile');
      const petrovaOnlyInteractive = {
        ...createTask4BaseState(true),
        players: {
          ...createTask4BaseState(true).players,
          player: { ...createTask4BaseState(true).players.player, battleZone: [corileInst] },
          opponent: {
            ...createTask4BaseState(true).players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')],
            deck: [createCardInstance(vorg, 'opponent', 'opp-deck-1')]
          }
        }
      };
      const afterInteractiveOnly = triggerCIP(petrovaOnlyInteractive, 'player', corileInst);
      assert.equal(afterInteractiveOnly.pendingInteraction, null);
      assert.equal(afterInteractiveOnly.players.opponent.battleZone.length, 1);

      const mixedInteractive = {
        ...petrovaOnlyInteractive,
        players: {
          ...petrovaOnlyInteractive.players,
          opponent: {
            ...petrovaOnlyInteractive.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      const afterInteractiveMixed = triggerCIP(mixedInteractive, 'player', corileInst);
      assert.equal(afterInteractiveMixed.pendingInteraction?.actionKind, 'PLAYER_SEND_TOP_DECK');
      assert.deepEqual(
        afterInteractiveMixed.pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-vorg']
      );

      const nonIntOnly = { ...petrovaOnlyInteractive, interactiveHuman: false };
      const afterNonIntOnly = triggerCIP(nonIntOnly, 'player', corileInst);
      assert.deepEqual(
        afterNonIntOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      const nonIntMixed = { ...mixedInteractive, interactiveHuman: false };
      const afterNonIntMixed = triggerCIP(nonIntMixed, 'player', corileInst);
      assert.deepEqual(
        afterNonIntMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.equal(afterNonIntMixed.players.opponent.deck[0].instanceId, 'opp-vorg');

      // Explicit untargetable target is ignored safely
      const afterExplicit = triggerCIP(nonIntMixed, 'player', corileInst, ['opp-petrova']);
      assert.deepEqual(
        afterExplicit.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova', 'opp-vorg']
      );
    });

    it('Aqua Surfer / Aqua Sniper / Unicorn Fish ignore opponent Petrova, never self-bounce, and AI ST avoids Petrova', () => {
      const base = createTask4BaseState(false);
      const surferInst = makeCreature(aquaSurfer, 'player', 'p-surfer');
      const sniperInst = makeCreature(aquaSniper, 'player', 'p-sniper');
      const unicornInst = makeCreature(unicornFish, 'player', 'p-unicorn');

      const petrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [surferInst, makeCreature(vorg, 'player', 'own-vorg')],
            hand: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')],
            hand: []
          }
        }
      };

      const afterSurferAutoOnly = triggerCIP(petrovaOnly, 'player', surferInst);
      assert.deepEqual(
        afterSurferAutoOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.equal(afterSurferAutoOnly.players.player.battleZone.length, 2);

      const afterUnicornAutoOnly = triggerCIP(petrovaOnly, 'player', unicornInst);
      assert.equal(afterUnicornAutoOnly.players.opponent.battleZone.length, 1);
      assert.equal(afterUnicornAutoOnly.players.player.battleZone.length, 2);

      const mixed = {
        ...petrovaOnly,
        players: {
          ...petrovaOnly.players,
          opponent: {
            ...petrovaOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };

      // Explicit target of Petrova is ignored cleanly
      const afterExplicitPetrova = triggerCIP(mixed, 'player', surferInst, ['opp-petrova']);
      assert.deepEqual(
        afterExplicitPetrova.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova', 'opp-vorg']
      );

      // Interactive options filter out opp-petrova while retaining opp-vorg & own creatures
      const interactiveMixed = { ...mixed, interactiveHuman: true };
      const afterInteractive = triggerCIP(interactiveMixed, 'player', surferInst);
      const optIds = afterInteractive.pendingInteraction?.options.map((o) => o.instanceId) || [];
      assert.equal(optIds.includes('opp-petrova'), false);
      assert.equal(optIds.includes('opp-vorg'), true);

      // Auto-fallback bounces legal opp-vorg
      const afterSurferAutoMixed = triggerCIP(mixed, 'player', surferInst);
      assert.deepEqual(
        afterSurferAutoMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.deepEqual(
        afterSurferAutoMixed.players.opponent.hand.map((c) => c.instanceId),
        ['opp-vorg']
      );

      // Aqua Sniper skips opp-petrova in explicit mixed array and auto mode
      const afterSniperExplicit = triggerCIP(mixed, 'player', sniperInst, ['opp-petrova', 'opp-vorg']);
      assert.deepEqual(
        afterSniperExplicit.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      // AI Creature Shield Trigger pre-selection (ai.ts)
      const stTrigger = {
        shieldId: 'opp-st-surfer',
        card: aquaSurfer,
        owner: 'opponent'
      };
      const aiStMixedState = {
        ...base,
        turn: 5,
        activePlayer: 'player',
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [
              makeCreature(petrova, 'player', 'p-petrova'), // 3500
              makeCreature(vorg, 'player', 'p-vorg') // 2000
            ]
          },
          opponent: {
            ...base.players.opponent,
            shields: [createShieldInstance(aquaSurfer, 'opponent', 0)],
            battleZone: []
          }
        },
        pendingInteraction: {
          type: 'SHIELD_TRIGGER_RESOLUTION',
          player: 'opponent',
          triggers: [stTrigger]
        }
      };
      const aiMixedAction = getAiAction(aiStMixedState, 'opponent');
      assert.equal(aiMixedAction?.type, 'RESOLVE_SHIELD_TRIGGER');
      assert.equal(aiMixedAction?.activate, true);
      assert.deepEqual(aiMixedAction?.targets, ['p-vorg']);

      const aiStPetrovaOnlyState = {
        ...aiStMixedState,
        players: {
          ...aiStMixedState.players,
          player: {
            ...aiStMixedState.players.player,
            battleZone: [makeCreature(petrova, 'player', 'p-petrova')]
          },
          opponent: {
            ...aiStMixedState.players.opponent,
            battleZone: [makeCreature(vorg, 'opponent', 'ai-vorg')]
          }
        }
      };
      const aiOnlyAction = getAiAction(aiStPetrovaOnlyState, 'opponent');
      assert.equal(aiOnlyAction?.type, 'RESOLVE_SHIELD_TRIGGER');
      assert.equal(aiOnlyAction?.activate, true);
      assert.equal(aiOnlyAction?.targets, undefined);

      const afterAiOnlyStep = step(aiStPetrovaOnlyState, aiOnlyAction);
      assert.deepEqual(
        afterAiOnlyStep.players.player.battleZone.map((c) => c.instanceId),
        ['p-petrova']
      );
      // AI's existing creature + newly summoned Aqua Surfer stay in AI BZ (no self-bounce!)
      assert.equal(afterAiOnlyStep.players.opponent.battleZone.length, 2);
    });

    it('Miele, Kolon, and Ripple Lotus Q (Survivor) never tap opponent Petrova', () => {
      const base = createTask4BaseState(false);
      const mieleInst = makeCreature(miele, 'player', 'p-miele');
      const kolonInst = makeCreature(kolon, 'player', 'p-kolon');
      const lotusInst = makeCreature(rippleLotus, 'player', 'p-lotus');
      const hornInst = makeCreature(smashHorn, 'player', 'p-horn');

      const petrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [lotusInst, hornInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', false)]
          }
        }
      };

      const afterMieleOnly = triggerCIP(petrovaOnly, 'player', mieleInst);
      assert.equal(afterMieleOnly.players.opponent.battleZone[0].isTapped, false);

      const afterLotusOnly = triggerCIP(petrovaOnly, 'player', lotusInst);
      assert.equal(afterLotusOnly.players.opponent.battleZone[0].isTapped, false);

      const afterLotusInteractiveOnly = triggerCIP({ ...petrovaOnly, interactiveHuman: true }, 'player', hornInst);
      assert.equal(afterLotusInteractiveOnly.pendingInteraction, null);

      const mixed = {
        ...petrovaOnly,
        players: {
          ...petrovaOnly.players,
          opponent: {
            ...petrovaOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(vorg, 'opponent', 'opp-vorg', false)
            ]
          }
        }
      };

      const afterMieleInteractive = triggerCIP({ ...mixed, interactiveHuman: true }, 'player', mieleInst);
      assert.deepEqual(
        afterMieleInteractive.pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-vorg']
      );

      const afterMieleExplicit = triggerCIP(mixed, 'player', mieleInst, ['opp-petrova']);
      assert.equal(afterMieleExplicit.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterMieleExplicit.players.opponent.battleZone[1].isTapped, false);

      const afterKolonAuto = triggerCIP(mixed, 'player', kolonInst);
      assert.equal(afterKolonAuto.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterKolonAuto.players.opponent.battleZone[1].isTapped, true);

      const afterLotusMixed = triggerCIP(mixed, 'player', lotusInst);
      assert.equal(afterLotusMixed.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterLotusMixed.players.opponent.battleZone[1].isTapped, true);

      const afterLotusExplicit = triggerCIP(mixed, 'player', lotusInst, ['opp-petrova']);
      assert.equal(afterLotusExplicit.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterLotusExplicit.players.opponent.battleZone[1].isTapped, false);
    });
  });

  describe('2. Attack & Unblocked triggers (triggers.ts)', () => {
    it('Wind Axe excludes untargetable Blocker Yuliana while still ramping top deck to mana', () => {
      const base = createTask4BaseState(false);
      const axeInst = makeCreature(windAxe, 'player', 'p-wind-axe');
      const yulianaOnly = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [axeInst],
            deck: [createCardInstance(vorg, 'player', 'p-deck-1')],
            manaZone: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana')]
          }
        }
      };

      const afterOnly = triggerCIP(yulianaOnly, 'player', axeInst);
      assert.deepEqual(
        afterOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );
      assert.equal(afterOnly.players.player.manaZone.length, 1);

      const afterInteractiveOnly = triggerCIP({ ...yulianaOnly, interactiveHuman: true }, 'player', axeInst);
      assert.equal(afterInteractiveOnly.pendingInteraction, null);
      assert.equal(afterInteractiveOnly.players.player.manaZone.length, 1);

      const mixed = {
        ...yulianaOnly,
        players: {
          ...yulianaOnly.players,
          opponent: {
            ...yulianaOnly.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(laUraGiga, 'opponent', 'opp-laura')
            ]
          }
        }
      };

      const afterInteractiveMixed = triggerCIP({ ...mixed, interactiveHuman: true }, 'player', axeInst);
      assert.deepEqual(
        afterInteractiveMixed.pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-laura']
      );

      const afterAutoMixed = triggerCIP(mixed, 'player', axeInst);
      assert.deepEqual(
        afterAutoMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );

      const afterExplicit = triggerCIP(mixed, 'player', axeInst, ['opp-yuliana']);
      assert.deepEqual(
        afterExplicit.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana', 'opp-laura']
      );
    });

    it('Corile and Wind Axe with multi-ID targets: ["opp-petrova", "opp-vorg"] skip untargetable opp-petrova and target opp-vorg cleanly', () => {
      const base = createTask4BaseState(false);

      // Corile: targets ['opp-petrova', 'opp-vorg'] skips untargetable Petrova and top-decks Vorg
      const corileInst = makeCreature(corile, 'player', 'p-corile');
      const corileState = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [corileInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ],
            deck: [createCardInstance(vorg, 'opponent', 'opp-deck-1')]
          }
        }
      };
      const afterCorile = triggerCIP(corileState, 'player', corileInst, ['opp-petrova', 'opp-vorg']);
      assert.deepEqual(
        afterCorile.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.equal(afterCorile.players.opponent.deck[0].instanceId, 'opp-vorg');

      // Wind Axe: targets ['opp-petrova', 'opp-vorg'] skips untargetable Petrova/Yuliana and destroys blocker opp-vorg
      const axeInst = makeCreature(windAxe, 'player', 'p-wind-axe');
      const windAxeState = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [axeInst],
            deck: [createCardInstance(vorg, 'player', 'p-deck-1')],
            manaZone: []
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-petrova'),
              makeCreature(laUraGiga, 'opponent', 'opp-vorg')
            ],
            graveyard: []
          }
        }
      };
      const afterWindAxe = triggerCIP(windAxeState, 'player', axeInst, ['opp-petrova', 'opp-vorg']);
      assert.deepEqual(
        afterWindAxe.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.deepEqual(
        afterWindAxe.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-vorg']
      );
      assert.equal(afterWindAxe.players.player.manaZone.length, 1);

      // Miele, Kolon, and Ripple Lotus Q also skip 'opp-petrova' and tap 'opp-vorg' with multi-ID targets
      for (const tapperCard of [miele, kolon, rippleLotus]) {
        const tapperInst = makeCreature(tapperCard, 'player', `p-${tapperCard.id}`);
        const tapState = {
          ...base,
          players: {
            ...base.players,
            player: { ...base.players.player, battleZone: [tapperInst] },
            opponent: {
              ...base.players.opponent,
              battleZone: [
                makeCreature(petrova, 'opponent', 'opp-petrova', false),
                makeCreature(vorg, 'opponent', 'opp-vorg', false)
              ]
            }
          }
        };
        const afterTap = triggerCIP(tapState, 'player', tapperInst, ['opp-petrova', 'opp-vorg']);
        assert.equal(afterTap.players.opponent.battleZone[0].isTapped, false);
        assert.equal(afterTap.players.opponent.battleZone[1].isTapped, true);
      }
    });

    it('Storm Wrangler, Tentacle Cluster, Shock Trooper Mykee, and generic attack triggers exclude untargetable opponent creatures', () => {
      const base = createTask4BaseState(false);

      // Storm Wrangler vs Yuliana (3000 untapped Blocker) & La Ura Giga (2000 untapped Blocker)
      const wranglerInst = makeCreature(stormWrangler, 'player', 'p-wrangler');
      const swYulianaOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [wranglerInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana', false)]
          }
        }
      };
      const afterSwOnly = triggerAttack(swYulianaOnly, 'player', wranglerInst, { type: 'player' });
      assert.equal(afterSwOnly.players.opponent.battleZone[0].tempMustBlockTargetId, undefined);

      const afterSwIntOnly = triggerAttack({ ...swYulianaOnly, interactiveHuman: true }, 'player', wranglerInst, { type: 'player' });
      assert.equal(afterSwIntOnly.pendingInteraction, null);

      const swMixed = {
        ...swYulianaOnly,
        players: {
          ...swYulianaOnly.players,
          opponent: {
            ...swYulianaOnly.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-yuliana', false),
              makeCreature(laUraGiga, 'opponent', 'opp-laura', false)
            ]
          }
        }
      };
      const afterSwIntMixed = triggerAttack({ ...swMixed, interactiveHuman: true }, 'player', wranglerInst, { type: 'player' });
      assert.deepEqual(
        afterSwIntMixed.pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-laura']
      );

      const afterSwAutoMixed = triggerAttack(swMixed, 'player', wranglerInst, { type: 'player' });
      assert.equal(afterSwAutoMixed.players.opponent.battleZone[0].tempMustBlockTargetId, undefined);
      assert.equal(afterSwAutoMixed.players.opponent.battleZone[1].tempMustBlockTargetId, 'p-wrangler');

      // Tentacle Cluster: must NEVER bounce Petrova OR self-bounce own creatures on Petrova-only board
      const tentacleInst = makeCreature(tentacleCluster, 'player', 'p-tentacle');
      const tcOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [tentacleInst], hand: [] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')],
            hand: []
          }
        }
      };
      const afterTcOnly = triggerUnblocked(tcOnly, 'player', tentacleInst, { type: 'player' });
      assert.deepEqual(
        afterTcOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.deepEqual(
        afterTcOnly.players.player.battleZone.map((c) => c.instanceId),
        ['p-tentacle']
      );

      const tcMixed = {
        ...tcOnly,
        players: {
          ...tcOnly.players,
          opponent: {
            ...tcOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      const afterTcMixed = triggerUnblocked(tcMixed, 'player', tentacleInst, { type: 'player' });
      assert.deepEqual(
        afterTcMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.deepEqual(
        afterTcMixed.players.opponent.hand.map((c) => c.instanceId),
        ['opp-vorg']
      );

      // Shock Trooper Mykee: excludes Yuliana (3000 <= 3000)
      const mykeeInst = makeCreature(shockTrooperMykee, 'player', 'p-mykee');
      const mykeeOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [mykeeInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana')]
          }
        }
      };
      const afterMykeeOnly = triggerUnblocked(mykeeOnly, 'player', mykeeInst, { type: 'player' });
      assert.deepEqual(
        afterMykeeOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );

      const mykeeMixed = {
        ...mykeeOnly,
        players: {
          ...mykeeOnly.players,
          opponent: {
            ...mykeeOnly.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      const afterMykeeMixed = triggerUnblocked(mykeeMixed, 'player', mykeeInst, { type: 'player' });
      assert.deepEqual(
        afterMykeeMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );

      // Generic on-attack Blocker destroy (Metalwing Skyterror)
      const metalwingInst = makeCreature(metalwingSkyterror, 'player', 'p-metalwing');
      const mwOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [metalwingInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana')]
          }
        }
      };
      assert.equal(
        triggerAttack(mwOnly, 'player', metalwingInst, { type: 'player' }).players.opponent.battleZone.length,
        1
      );

      // Generic on-attack Power <= 2000 destroy (Muramasa)
      const muramasaInst = makeCreature(muramasa, 'player', 'p-muramasa');
      const weakPetrova = { ...makeCreature(petrova, 'opponent', 'opp-weak-petrova'), powerModifier: -2000 }; // 1500
      const muramasaOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [muramasaInst] },
          opponent: { ...base.players.opponent, battleZone: [weakPetrova] }
        }
      };
      assert.equal(
        triggerAttack(muramasaOnly, 'player', muramasaInst, { type: 'player' }).players.opponent.battleZone.length,
        1
      );

      // Generic on-attack Tap (Le Quist: Fire/Darkness creature)
      const leQuistInst = makeCreature(leQuist, 'player', 'p-lequist');
      const fireAilzonius = {
        ...makeCreature(ailzonius, 'opponent', 'opp-fire-ailzonius', false),
        card: { ...ailzonius, civilizations: ['Fire'] }
      };
      const lqOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [leQuistInst] },
          opponent: { ...base.players.opponent, battleZone: [fireAilzonius] }
        }
      };
      assert.equal(
        triggerAttack(lqOnly, 'player', leQuistInst, { type: 'player' }).players.opponent.battleZone[0].isTapped,
        false
      );
    });
  });

  describe('3. Tap abilities (tapAbilities.ts) & AI shouldUseTapAbility (ai.ts)', () => {
    it('Aeropica excludes opponent Petrova across interactive, explicit, and fallback (mandatory $tap bounces friendly if 0 legal opp targets)', () => {
      const base = createTask4BaseState(false);
      const aeroInst = makeCreature(aeropica, 'player', 'p-aeropica');
      aeroInst.summonedTurn = 1;

      const petrovaOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [aeroInst], hand: [] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')],
            hand: []
          }
        }
      };

      // Aeropica $tap ("Choose a creature in the battle zone...") is mandatory: never bounces Petrova, so falls back to friendly creature
      const afterOnly = resolveTapAbility(petrovaOnly, 'p-aeropica');
      assert.deepEqual(
        afterOnly.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.deepEqual(
        afterOnly.players.player.battleZone.map((c) => c.instanceId),
        []
      );

      const mixed = {
        ...petrovaOnly,
        players: {
          ...petrovaOnly.players,
          opponent: {
            ...petrovaOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };

      const afterInteractiveMixed = resolveTapAbility({ ...mixed, interactiveHuman: true }, 'p-aeropica');
      const optIds = afterInteractiveMixed.pendingInteraction?.options.map((o) => o.instanceId) || [];
      assert.equal(optIds.includes('opp-petrova'), false);
      assert.equal(optIds.includes('opp-vorg'), true);

      const afterExplicitPetrova = resolveTapAbility(mixed, 'p-aeropica', ['opp-petrova']);
      assert.deepEqual(
        afterExplicitPetrova.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova', 'opp-vorg']
      );

      const afterAutoMixed = resolveTapAbility(mixed, 'p-aeropica');
      assert.deepEqual(
        afterAutoMixed.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
    });

    it('Chen Treg, Techno Totem, Rikabu Screwdriver, Kipo Contraption, and Heavyweight Dragon exclude untargetable opponent creatures', () => {
      const base = createTask4BaseState(false);

      // Chen Treg & Techno Totem
      for (const [label, cardDef] of [
        ['chen', chenTreg],
        ['totem', technoTotem]
      ]) {
        const tapper = makeCreature(cardDef, 'player', `p-${label}`);
        tapper.summonedTurn = 1;
        const onlyState = {
          ...base,
          players: {
            ...base.players,
            player: { ...base.players.player, battleZone: [tapper] },
            opponent: {
              ...base.players.opponent,
              battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', false)]
            }
          }
        };
        assert.equal(resolveTapAbility({ ...onlyState, interactiveHuman: true }, tapper.instanceId).pendingInteraction, null);
        assert.equal(resolveTapAbility(onlyState, tapper.instanceId).players.opponent.battleZone[0].isTapped, false);

        const mixedState = {
          ...onlyState,
          players: {
            ...onlyState.players,
            opponent: {
              ...onlyState.players.opponent,
              battleZone: [
                makeCreature(petrova, 'opponent', 'opp-petrova', false),
                makeCreature(vorg, 'opponent', 'opp-vorg', false)
              ]
            }
          }
        };
        assert.deepEqual(
          resolveTapAbility({ ...mixedState, interactiveHuman: true }, tapper.instanceId).pendingInteraction?.options.map((o) => o.instanceId),
          ['opp-vorg']
        );
        const afterExplicit = resolveTapAbility(mixedState, tapper.instanceId, ['opp-petrova']);
        assert.equal(afterExplicit.players.opponent.battleZone[0].isTapped, false);
        assert.equal(afterExplicit.players.opponent.battleZone[1].isTapped, false);

        const afterAuto = resolveTapAbility(mixedState, tapper.instanceId);
        assert.equal(afterAuto.players.opponent.battleZone[0].isTapped, false);
        assert.equal(afterAuto.players.opponent.battleZone[1].isTapped, true);
      }

      // Rikabu's Screwdriver vs Yuliana (Blocker)
      const rikabuInst = makeCreature(rikabuScrewdriver, 'player', 'p-rikabu');
      rikabuInst.summonedTurn = 1;
      const rikabuOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [rikabuInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana')]
          }
        }
      };
      assert.equal(resolveTapAbility({ ...rikabuOnly, interactiveHuman: true }, 'p-rikabu').pendingInteraction, null);
      assert.equal(resolveTapAbility(rikabuOnly, 'p-rikabu').players.opponent.battleZone.length, 1);

      const rikabuMixed = {
        ...rikabuOnly,
        players: {
          ...rikabuOnly.players,
          opponent: {
            ...rikabuOnly.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(laUraGiga, 'opponent', 'opp-laura')
            ]
          }
        }
      };
      assert.equal(resolveTapAbility(rikabuMixed, 'p-rikabu', ['opp-yuliana']).players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveTapAbility(rikabuMixed, 'p-rikabu').players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );

      // Kipo's Contraption vs weakened Petrova (1500 <= 2000)
      const kipoInst = makeCreature(kipoContraption, 'player', 'p-kipo');
      kipoInst.summonedTurn = 1;
      const weakPetrova = { ...makeCreature(petrova, 'opponent', 'opp-petrova'), powerModifier: -2000 };
      const kipoOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [kipoInst] },
          opponent: { ...base.players.opponent, battleZone: [weakPetrova] }
        }
      };
      assert.equal(resolveTapAbility({ ...kipoOnly, interactiveHuman: true }, 'p-kipo').pendingInteraction, null);
      assert.equal(resolveTapAbility(kipoOnly, 'p-kipo').players.opponent.battleZone.length, 1);

      const kipoMixed = {
        ...kipoOnly,
        players: {
          ...kipoOnly.players,
          opponent: {
            ...kipoOnly.players.opponent,
            battleZone: [weakPetrova, makeCreature(miele, 'opponent', 'opp-miele')]
          }
        }
      };
      assert.equal(resolveTapAbility(kipoMixed, 'p-kipo', ['opp-petrova']).players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveTapAbility(kipoMixed, 'p-kipo').players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      // Heavyweight Dragon (9000) vs tapped Petrova (3500) & tapped Vorg (2000)
      const hwInst = makeCreature(heavyweightDragon, 'player', 'p-hw');
      hwInst.summonedTurn = 1;
      const hwOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [hwInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', true)]
          }
        }
      };
      assert.equal(resolveTapAbility({ ...hwOnly, interactiveHuman: true }, 'p-hw').pendingInteraction, null);
      assert.equal(resolveTapAbility(hwOnly, 'p-hw').players.opponent.battleZone.length, 1);

      const hwMixed = {
        ...hwOnly,
        players: {
          ...hwOnly.players,
          opponent: {
            ...hwOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', true),
              makeCreature(vorg, 'opponent', 'opp-vorg', true)
            ]
          }
        }
      };
      assert.deepEqual(
        resolveTapAbility({ ...hwMixed, interactiveHuman: true }, 'p-hw').pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-vorg']
      );
      assert.equal(resolveTapAbility(hwMixed, 'p-hw', ['opp-petrova']).players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveTapAbility(hwMixed, 'p-hw').players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
    });

    it('AI does not activate Aeropica, Kipo, or Rikabu tap abilities when opponent only has untargetable creatures (Tank Mutant still activates)', () => {
      const base = createTask4BaseState(false);

      for (const [id, cardDef, oppCreatures] of [
        ['ai-aero', aeropica, [makeCreature(petrova, 'player', 'p-petrova')]],
        ['ai-kipo', kipoContraption, [{ ...makeCreature(petrova, 'player', 'p-petrova'), powerModifier: -2000 }]],
        ['ai-rikabu', rikabuScrewdriver, [makeCreature(yuliana, 'player', 'p-yuliana')]]
      ]) {
        const aiCreature = makeCreature(cardDef, 'opponent', id, false);
        aiCreature.summonedTurn = 1;
        const onlyState = {
          ...base,
          turn: 4,
          activePlayer: 'opponent',
          phase: 'ATTACK',
          players: {
            ...base.players,
            player: { ...base.players.player, battleZone: oppCreatures },
            opponent: { ...base.players.opponent, battleZone: [aiCreature] }
          }
        };
        const actionOnly = getAiAction(onlyState, 'opponent');
        assert.notEqual(actionOnly?.type, 'ACTIVATE_TAP_ABILITY', `${cardDef.name} should not tap against untargetable-only board`);

        const withLegalState = {
          ...onlyState,
          players: {
            ...onlyState.players,
            player: {
              ...onlyState.players.player,
              battleZone: [...oppCreatures, makeCreature(laUraGiga, 'player', 'p-laura')]
            }
          }
        };
        const actionWithLegal = getAiAction(withLegalState, 'opponent');
        assert.equal(actionWithLegal?.type, 'ACTIVATE_TAP_ABILITY', `${cardDef.name} should tap when legal target exists`);
      }

      // Intentional exception: Tank Mutant ("opponent chooses") still activates against Petrova-only board
      const tm = makeCreature(tankMutant, 'opponent', 'ai-tm', false);
      tm.summonedTurn = 1;
      const tmState = {
        ...base,
        turn: 4,
        activePlayer: 'opponent',
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [makeCreature(petrova, 'player', 'p-petrova')] },
          opponent: { ...base.players.opponent, battleZone: [tm] }
        }
      };
      assert.equal(getAiAction(tmState, 'opponent')?.type, 'ACTIVATE_TAP_ABILITY');
    });
  });

  describe('4. Wave Striker, Turbo Rush, and Silent Skill (advancedMechanics.ts)', () => {
    it('Wave Striker CIPs (Aqua Trickster, Bonfire Lizard, Flame Trooper Goliac) exclude untargetable opponent creatures', () => {
      const base = createTask4BaseState(false);
      const ws2 = makeCreature(merlee, 'player', 'p-merlee');
      const ws3 = makeCreature(asra, 'player', 'p-asra');

      // Aqua Trickster
      const tricksterInst = makeCreature(aquaTrickster, 'player', 'p-trickster');
      const trickOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [tricksterInst, ws2, ws3] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', false)]
          }
        }
      };
      assert.equal(resolveWaveStrikerCIP(trickOnly, 'player', tricksterInst)?.players.opponent.battleZone[0].isTapped, false);

      const trickMixed = {
        ...trickOnly,
        players: {
          ...trickOnly.players,
          opponent: {
            ...trickOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(vorg, 'opponent', 'opp-vorg', false)
            ]
          }
        }
      };
      assert.equal(resolveWaveStrikerCIP(trickMixed, 'player', tricksterInst, ['opp-petrova'])?.players.opponent.battleZone[0].isTapped, false);
      const afterTrickAuto = resolveWaveStrikerCIP(trickMixed, 'player', tricksterInst);
      assert.equal(afterTrickAuto?.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterTrickAuto?.players.opponent.battleZone[1].isTapped, true);

      // Bonfire Lizard vs Yuliana (Blocker)
      const bonfireInst = makeCreature(bonfireLizard, 'player', 'p-bonfire');
      const bonfireOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [bonfireInst, ws2, ws3] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana')]
          }
        }
      };
      assert.equal(resolveWaveStrikerCIP(bonfireOnly, 'player', bonfireInst)?.players.opponent.battleZone.length, 1);

      const bonfireMixed = {
        ...bonfireOnly,
        players: {
          ...bonfireOnly.players,
          opponent: {
            ...bonfireOnly.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(laUraGiga, 'opponent', 'opp-laura')
            ]
          }
        }
      };
      assert.deepEqual(
        resolveWaveStrikerCIP(bonfireMixed, 'player', bonfireInst, ['opp-yuliana', 'opp-laura'])?.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );

      // Flame Trooper Goliac (<= 5000) vs Petrova (3500)
      const goliacInst = makeCreature(flameTrooperGoliac, 'player', 'p-goliac');
      const goliacOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [goliacInst, ws2, ws3] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      assert.equal(resolveWaveStrikerCIP(goliacOnly, 'player', goliacInst)?.players.opponent.battleZone.length, 1);

      const goliacMixed = {
        ...goliacOnly,
        players: {
          ...goliacOnly.players,
          opponent: {
            ...goliacOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      assert.equal(resolveWaveStrikerCIP(goliacMixed, 'player', goliacInst, ['opp-petrova'])?.players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveWaveStrikerCIP(goliacMixed, 'player', goliacInst)?.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
    });

    it('Turbo Rush (Slaphappy Soldier Galback & Gachack) exclude opponent Petrova', () => {
      const base = createTask4BaseState(false);

      // Galback (<= 4000) vs Petrova (3500)
      const galbackInst = makeCreature(slaphappyGalback, 'player', 'p-galback');
      const galbackOnly = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [galbackInst],
            shieldsBrokenThisTurn: ['other-ally']
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')]
          }
        }
      };
      assert.equal(resolveTurboRushOnAttack(galbackOnly, 'player', galbackInst).players.opponent.battleZone.length, 1);

      const galbackMixed = {
        ...galbackOnly,
        players: {
          ...galbackOnly.players,
          opponent: {
            ...galbackOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      assert.equal(resolveTurboRushOnAttack(galbackMixed, 'player', galbackInst, ['opp-petrova']).players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveTurboRushOnAttack(galbackMixed, 'player', galbackInst).players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );

      // Gachack unblocked vs Petrova-only & mixed
      const gachackInst = makeCreature(gachack, 'player', 'p-gachack');
      const gachackOnly = {
        ...galbackOnly,
        players: {
          ...galbackOnly.players,
          player: {
            ...galbackOnly.players.player,
            battleZone: [gachackInst],
            shieldsBrokenThisTurn: ['other-ally']
          }
        }
      };
      const afterGachackOnly = resolveTurboRushOnUnblocked(gachackOnly, 'player', gachackInst);
      assert.equal(afterGachackOnly.players.opponent.battleZone.length, 1);
      assert.equal(afterGachackOnly.players.player.battleZone.length, 1);

      const gachackMixed = {
        ...gachackOnly,
        players: {
          ...gachackOnly.players,
          opponent: {
            ...gachackOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(vorg, 'opponent', 'opp-vorg')
            ]
          }
        }
      };
      assert.equal(resolveTurboRushOnUnblocked(gachackMixed, 'player', gachackInst, ['opp-petrova']).players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveTurboRushOnUnblocked(gachackMixed, 'player', gachackInst).players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
    });

    it('Silent Skill (Brad, Flohdani, Pinpoint Lunatron) exclude opponent untargetables & Pinpoint Lunatron falls back to opp mana (Soderlight unchanged)', () => {
      const base = createTask4BaseState(false);

      // Brad vs Yuliana (Blocker)
      const bradInst = makeCreature(brad, 'player', 'p-brad', true);
      const bradOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [bradInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(yuliana, 'opponent', 'opp-yuliana')]
          }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(bradOnly, 'player', bradInst), false);
      assert.equal(resolveSilentSkill(bradOnly, 'p-brad').players.opponent.battleZone.length, 1);

      const bradMixed = {
        ...bradOnly,
        players: {
          ...bradOnly.players,
          opponent: {
            ...bradOnly.players.opponent,
            battleZone: [
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(laUraGiga, 'opponent', 'opp-laura')
            ]
          }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(bradMixed, 'player', bradInst), true);
      assert.equal(resolveSilentSkill(bradMixed, 'p-brad', ['opp-yuliana']).players.opponent.battleZone.length, 2);
      assert.deepEqual(
        resolveSilentSkill(bradMixed, 'p-brad').players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-yuliana']
      );

      // Flohdani vs Petrova
      const flohdaniInst = makeCreature(flohdani, 'player', 'p-flohdani', true);
      const flohOnly = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [flohdaniInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova', false)]
          }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(flohOnly, 'player', flohdaniInst), false);
      assert.equal(resolveSilentSkill(flohOnly, 'p-flohdani').players.opponent.battleZone[0].isTapped, false);

      const flohMixed = {
        ...flohOnly,
        players: {
          ...flohOnly.players,
          opponent: {
            ...flohOnly.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(vorg, 'opponent', 'opp-vorg', false)
            ]
          }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(flohMixed, 'player', flohdaniInst), true);
      assert.equal(resolveSilentSkill(flohMixed, 'p-flohdani', ['opp-petrova']).players.opponent.battleZone[0].isTapped, false);
      const afterFlohAuto = resolveSilentSkill(flohMixed, 'p-flohdani');
      assert.equal(afterFlohAuto.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterFlohAuto.players.opponent.battleZone[1].isTapped, true);

      // Pinpoint Lunatron: skips Petrova and falls back cleanly to opponent mana zone
      const pinpointInst = makeCreature(pinpointLunatron, 'player', 'p-pinpoint', true);
      const oppMana1 = toManaCard(createCardInstance(vorg, 'opponent', 'opp-mana-1'));
      const pinpointOnlyNoMana = {
        ...base,
        players: {
          ...base.players,
          player: { ...base.players.player, battleZone: [pinpointInst] },
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')],
            manaZone: [],
            hand: []
          }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(pinpointOnlyNoMana, 'player', pinpointInst), false);
      assert.equal(resolveSilentSkill(pinpointOnlyNoMana, 'p-pinpoint').players.opponent.battleZone.length, 1);

      const pinpointOnlyWithMana = {
        ...pinpointOnlyNoMana,
        players: {
          ...pinpointOnlyNoMana.players,
          opponent: {
            ...pinpointOnlyNoMana.players.opponent,
            manaZone: [oppMana1]
          }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(pinpointOnlyWithMana, 'player', pinpointInst), true);
      const afterPinpointManaFallback = resolveSilentSkill(pinpointOnlyWithMana, 'p-pinpoint');
      assert.deepEqual(
        afterPinpointManaFallback.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-petrova']
      );
      assert.equal(afterPinpointManaFallback.players.opponent.manaZone.length, 0);
      assert.deepEqual(
        afterPinpointManaFallback.players.opponent.hand.map((c) => c.instanceId),
        ['opp-mana-1']
      );

      // Explicit target of Petrova is ignored without touching Petrova or opp mana
      const afterPinpointExplicit = resolveSilentSkill(pinpointOnlyWithMana, 'p-pinpoint', ['opp-petrova']);
      assert.equal(afterPinpointExplicit.players.opponent.battleZone.length, 1);
      assert.equal(afterPinpointExplicit.players.opponent.manaZone.length, 1);

      // Soderlight intentional exception ("opponent chooses") stays true on Petrova-only board
      const soderInst = makeCreature(soderlight, 'player', 'p-soder', true);
      const soderOnly = {
        ...pinpointOnlyNoMana,
        players: {
          ...pinpointOnlyNoMana.players,
          player: { ...pinpointOnlyNoMana.players.player, battleZone: [soderInst] }
        }
      };
      assert.equal(shouldAiActivateSilentSkill(soderOnly, 'player', soderInst), true);
    });
  });

  describe('5. reducer.ts EFFECT_TARGET opponent creature guard', () => {
    it('does not tap or affect opponent Petrova when EFFECT_TARGET dispatches Petrova instanceId, while legal target resolves normally', () => {
      const base = createTask4BaseState(true);
      const stateWithTargetInteraction = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(vorg, 'opponent', 'opp-vorg', false)
            ]
          }
        },
        pendingInteraction: {
          type: 'TARGET_SELECTION',
          player: 'player',
          sourceCardId: miele.id,
          sourceCardName: miele.name,
          actionType: 'EFFECT_TARGET',
          minTargets: 0,
          maxTargets: 1,
          validTargetIds: ['opp-petrova', 'opp-vorg'],
          prompt: 'Choose 1 opponent creature.'
        }
      };

      const afterPetrovaTarget = step(stateWithTargetInteraction, {
        type: 'SELECT_TARGETS',
        player: 'player',
        selectedIds: ['opp-petrova']
      });
      assert.equal(afterPetrovaTarget.pendingInteraction, null);
      assert.equal(afterPetrovaTarget.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterPetrovaTarget.players.opponent.battleZone[1].isTapped, false);

      const afterLegalTarget = step(stateWithTargetInteraction, {
        type: 'SELECT_TARGETS',
        player: 'player',
        selectedIds: ['opp-vorg']
      });
      assert.equal(afterLegalTarget.pendingInteraction, null);
      assert.equal(afterLegalTarget.players.opponent.battleZone[0].isTapped, false);
      assert.equal(afterLegalTarget.players.opponent.battleZone[1].isTapped, true);
    });
  });
});

describe('Task 5: Guardrail & Intentional Exception Negative Regression Suite', () => {
  const petrova = findCard('Petrova, Channeler of Suns');
  const yuliana = findCard('Yuliana, Channeler of Suns');
  const ailzonius = findCard('Warlord Ailzonius');
  const koocPollon = findCard('Kooc Pollon');
  const vorg = findCard('Immortal Baron, Vorg');
  const laUraGiga = findCard('La Ura Giga, Sky Guardian');
  const crystalLancer = findCard('Crystal Lancer');
  const aquaHulcus = findCard('Aqua Hulcus');

  const terrorPit = findCard('Terror Pit');
  const aquaSurfer = findCard('Aqua Surfer');
  const miele = findCard('Miele, Vizier of Lightning');

  const proclamationOfDeath = findCard('Proclamation of Death');
  const swampWorm = findCard('Swamp Worm');
  const crisisBoulder = findCard('Crisis Boulder');
  const rothus = findCard('Rothus, the Traveler');
  const miraculousPlague = findCard('Miraculous Plague');

  const holyAwe = findCard('Holy Awe');
  const burstShot = findCard('Burst Shot');
  const ballom = findCard('Ballom, Master of Death');
  const kingTsunami = findCard('King Tsunami');

  const pangaeasWill = findCard("Pangaea's Will");
  const pouchShell = findCard('Pouch Shell');

  const benzo = findCard('Benzo, the Hidden Fury');
  const uliya = findCard('Uliya, the Entrancer');
  const bryzenaga = findCard('Necrodragon Bryzenaga');
  const ghastlyDrain = findCard('Ghastly Drain');
  const baraga = findCard('Baraga, Blade of Gloom');

  const volcanicArrows = findCard('Volcanic Arrows');
  const searingWave = findCard('Searing Wave');
  const snakeAttack = findCard('Snake Attack');

  function createTask5BaseState(interactiveHuman = false) {
    const state = initializeGame(
      makeDeck('p5-deck', 'Player Deck', vorg),
      makeDeck('o5-deck', 'Opponent Deck', vorg),
      'player',
      { shuffle: false }
    );
    return {
      ...state,
      turn: 5,
      activePlayer: 'player',
      phase: 'MAIN',
      interactiveHuman,
      pendingInteraction: null,
      pendingInteractionQueue: []
    };
  }

  describe('Guardrail 2: Attack-only restriction (Kooc Pollon) vs Choose immunity (Petrova, Yuliana, Warlord Ailzonius)', () => {
    it('Kooc Pollon is targetable and resolved against Terror Pit, Aqua Surfer, and Miele', () => {
      const base = createTask5BaseState(false);
      const kooc = makeCreature(koocPollon, 'opponent', 'opp-kooc', false);
      const oppState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [kooc],
            hand: [],
            graveyard: []
          }
        }
      };

      assert.equal(isLegalOpponentTarget(kooc, 'player'), true);
      assert.deepEqual(
        getChoosableOpponentCreatures(oppState, 'player').map((c) => c.instanceId),
        ['opp-kooc']
      );

      // Terror Pit destroys Kooc Pollon (explicit & auto-target)
      const afterPitExplicit = resolveSpellEffect(oppState, 'player', terrorPit, ['opp-kooc']);
      assert.equal(afterPitExplicit.players.opponent.battleZone.length, 0);
      assert.deepEqual(
        afterPitExplicit.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-kooc']
      );
      const afterPitAuto = resolveSpellEffect(oppState, 'player', terrorPit);
      assert.equal(afterPitAuto.players.opponent.battleZone.length, 0);
      assert.deepEqual(
        afterPitAuto.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-kooc']
      );

      // Aqua Surfer bounces Kooc Pollon (explicit & auto-target)
      const surferInst = makeCreature(aquaSurfer, 'player', 'p-surfer');
      const afterSurferExplicit = triggerCIP(oppState, 'player', surferInst, ['opp-kooc']);
      assert.equal(afterSurferExplicit.players.opponent.battleZone.length, 0);
      assert.deepEqual(
        afterSurferExplicit.players.opponent.hand.map((c) => c.instanceId),
        ['opp-kooc']
      );
      const afterSurferAuto = triggerCIP(oppState, 'player', surferInst);
      assert.equal(afterSurferAuto.players.opponent.battleZone.length, 0);
      assert.deepEqual(
        afterSurferAuto.players.opponent.hand.map((c) => c.instanceId),
        ['opp-kooc']
      );

      // Miele taps Kooc Pollon (explicit & auto-target)
      const mieleInst = makeCreature(miele, 'player', 'p-miele');
      const afterMieleExplicit = triggerCIP(oppState, 'player', mieleInst, ['opp-kooc']);
      assert.equal(afterMieleExplicit.players.opponent.battleZone[0].isTapped, true);
      const afterMieleAuto = triggerCIP(oppState, 'player', mieleInst);
      assert.equal(afterMieleAuto.players.opponent.battleZone[0].isTapped, true);
    });

    it('Petrova, Yuliana, and Warlord Ailzonius are immune to Terror Pit, Aqua Surfer, and Miele', () => {
      const base = createTask5BaseState(false);
      const immuneDefs = [
        ['opp-petrova', petrova],
        ['opp-yuliana', yuliana],
        ['opp-ailzonius', ailzonius]
      ];
      const surferInst = makeCreature(aquaSurfer, 'player', 'p-surfer');
      const mieleInst = makeCreature(miele, 'player', 'p-miele');

      for (const [id, cardDef] of immuneDefs) {
        const immuneCreature = makeCreature(cardDef, 'opponent', id, false);
        assert.equal(isLegalOpponentTarget(immuneCreature, 'player'), false);

        const state = {
          ...base,
          players: {
            ...base.players,
            opponent: {
              ...base.players.opponent,
              battleZone: [immuneCreature],
              hand: [],
              graveyard: []
            }
          }
        };

        assert.deepEqual(getChoosableOpponentCreatures(state, 'player'), []);

        // Terror Pit: explicit throws; auto-pick no-ops safely
        assert.throws(() => resolveSpellEffect(state, 'player', terrorPit, [id]), /cannot be chosen|untargetable|not/i);
        const afterPitAuto = resolveSpellEffect(state, 'player', terrorPit);
        assert.deepEqual(
          afterPitAuto.players.opponent.battleZone.map((c) => c.instanceId),
          [id]
        );
        assert.equal(afterPitAuto.players.opponent.graveyard.length, 0);

        // Aqua Surfer: explicit & auto leave immune creature in battleZone; interactive enqueues no target prompt
        const afterSurferExplicit = triggerCIP(state, 'player', surferInst, [id]);
        assert.deepEqual(
          afterSurferExplicit.players.opponent.battleZone.map((c) => c.instanceId),
          [id]
        );
        const afterSurferAuto = triggerCIP(state, 'player', surferInst);
        assert.deepEqual(
          afterSurferAuto.players.opponent.battleZone.map((c) => c.instanceId),
          [id]
        );
        const afterSurferInteractive = triggerCIP({ ...state, interactiveHuman: true }, 'player', surferInst);
        assert.equal(afterSurferInteractive.pendingInteraction, null);

        // Miele: explicit & auto leave immune creature untapped; interactive enqueues no target prompt
        const afterMieleExplicit = triggerCIP(state, 'player', mieleInst, [id]);
        assert.equal(afterMieleExplicit.players.opponent.battleZone[0].isTapped, false);
        const afterMieleAuto = triggerCIP(state, 'player', mieleInst);
        assert.equal(afterMieleAuto.players.opponent.battleZone[0].isTapped, false);
        const afterMieleInteractive = triggerCIP({ ...state, interactiveHuman: true }, 'player', mieleInst);
        assert.equal(afterMieleInteractive.pendingInteraction, null);
      }
    });
  });

  describe('Guardrail 1: "Opponent chooses" effects still affect Petrova', () => {
    it('Proclamation of Death, Swamp Worm, Crisis Boulder, and Rothus still destroy Petrova when she is the only/chosen candidate', () => {
      const base = createTask5BaseState(false);

      // 1. Proclamation of Death (player casts on opponent Petrova-only board, and opponent casts on interactive human Petrova-only board)
      const oppPetrovaState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-petrova')],
            graveyard: []
          }
        }
      };
      const afterProcAI = resolveSpellEffect(oppPetrovaState, 'player', proclamationOfDeath);
      assert.equal(afterProcAI.players.opponent.battleZone.length, 0);
      assert.deepEqual(afterProcAI.players.opponent.graveyard.map((c) => c.instanceId), ['opp-petrova']);

      const playerPetrovaInteractive = {
        ...base,
        interactiveHuman: true,
        activePlayer: 'opponent',
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [makeCreature(petrova, 'player', 'p-petrova')],
            graveyard: []
          }
        }
      };
      const procPrompt = resolveSpellEffect(playerPetrovaInteractive, 'opponent', proclamationOfDeath);
      assert.equal(procPrompt.pendingInteraction?.actionKind, 'OPPONENT_SACRIFICE_BZ');
      assert.deepEqual(
        procPrompt.pendingInteraction?.options.map((o) => o.instanceId),
        ['p-petrova']
      );
      const afterProcHuman = step(procPrompt, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: ['p-petrova']
      });
      assert.equal(afterProcHuman.players.player.battleZone.length, 0);
      assert.deepEqual(afterProcHuman.players.player.graveyard.map((c) => c.instanceId), ['p-petrova']);

      // 2. Swamp Worm CIP
      const wormInst = makeCreature(swampWorm, 'player', 'p-worm');
      const afterWormAI = triggerCIP(oppPetrovaState, 'player', wormInst);
      assert.equal(afterWormAI.players.opponent.battleZone.length, 0);
      assert.deepEqual(afterWormAI.players.opponent.graveyard.map((c) => c.instanceId), ['opp-petrova']);

      const oppWormInst = makeCreature(swampWorm, 'opponent', 'opp-worm');
      const wormPrompt = triggerCIP(playerPetrovaInteractive, 'opponent', oppWormInst);
      assert.equal(wormPrompt.pendingInteraction?.actionKind, 'OPPONENT_SACRIFICE_BZ');
      assert.deepEqual(
        wormPrompt.pendingInteraction?.options.map((o) => o.instanceId),
        ['p-petrova']
      );

      // 3. Crisis Boulder
      const afterBoulderAI = resolveSpellEffect(oppPetrovaState, 'player', crisisBoulder);
      assert.equal(afterBoulderAI.players.opponent.battleZone.length, 0);
      assert.deepEqual(afterBoulderAI.players.opponent.graveyard.map((c) => c.instanceId), ['opp-petrova']);

      const boulderPrompt = resolveSpellEffect(playerPetrovaInteractive, 'opponent', crisisBoulder);
      assert.equal(boulderPrompt.pendingInteraction?.actionKind, 'OPPONENT_CRISIS_BOULDER');
      assert.ok(
        boulderPrompt.pendingInteraction?.options.some((o) => o.instanceId === 'p-petrova'),
        'Crisis Boulder options must include player Petrova'
      );
      const afterBoulderHuman = step(boulderPrompt, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: ['p-petrova']
      });
      assert.equal(afterBoulderHuman.players.player.battleZone.length, 0);
      assert.deepEqual(afterBoulderHuman.players.player.graveyard.map((c) => c.instanceId), ['p-petrova']);

      // 4. Rothus, the Traveler
      const rothusInst = makeCreature(rothus, 'player', 'p-rothus');
      const rothusState = {
        ...oppPetrovaState,
        players: {
          ...oppPetrovaState.players,
          player: {
            ...oppPetrovaState.players.player,
            battleZone: [rothusInst],
            graveyard: []
          }
        }
      };
      const afterRothusAI = triggerCIP(rothusState, 'player', rothusInst);
      assert.equal(afterRothusAI.players.player.battleZone.length, 0);
      assert.equal(afterRothusAI.players.opponent.battleZone.length, 0);
      assert.deepEqual(afterRothusAI.players.opponent.graveyard.map((c) => c.instanceId), ['opp-petrova']);
    });

    it('Miraculous Plague leaves Petrova untouched in BZ while still resolving opponent mana burn sub-choice', () => {
      const base = createTask5BaseState(true);
      const manaPetrova = toManaCard(createCardInstance(petrova, 'opponent', 'opp-mana-petrova'));
      const manaVorg = toManaCard(createCardInstance(vorg, 'opponent', 'opp-mana-vorg'));
      const state = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeCreature(petrova, 'opponent', 'opp-bz-petrova')],
            manaZone: [manaPetrova, manaVorg],
            hand: [],
            graveyard: []
          }
        }
      };

      // Interactive: oppBZ has only Petrova (0 choosable), so Miraculous Plague jumps straight to MIRACULOUS_PLAGUE_OPP_MANA
      const afterCast = resolveSpellEffect(state, 'player', miraculousPlague);
      assert.equal(afterCast.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(afterCast.pendingInteraction?.actionKind, 'MIRACULOUS_PLAGUE_OPP_MANA');
      assert.deepEqual(
        afterCast.pendingInteraction?.options.map((o) => o.instanceId),
        ['opp-mana-petrova', 'opp-mana-vorg']
      );

      const afterManaChoice = step(afterCast, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: ['opp-mana-vorg', 'opp-mana-petrova']
      });
      assert.equal(afterManaChoice.pendingInteraction, null);
      assert.deepEqual(
        afterManaChoice.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-bz-petrova']
      );
      assert.equal(afterManaChoice.players.opponent.manaZone.length, 0);
      assert.deepEqual(afterManaChoice.players.opponent.hand.map((c) => c.instanceId), ['opp-mana-vorg']);
      assert.deepEqual(afterManaChoice.players.opponent.graveyard.map((c) => c.instanceId), ['opp-mana-petrova']);

      // Non-interactive resolution also keeps Petrova in BZ and resolves the 2-card mana sub-choice
      const afterNonInteractive = resolveSpellEffect({ ...state, interactiveHuman: false }, 'player', miraculousPlague);
      assert.deepEqual(
        afterNonInteractive.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-bz-petrova']
      );
      assert.equal(afterNonInteractive.players.opponent.manaZone.length, 0);
      assert.equal(afterNonInteractive.players.opponent.hand.length, 1);
      assert.equal(afterNonInteractive.players.opponent.graveyard.length, 1);
    });
  });

  describe('Guardrail 1: Non-targeting mass wipes affect Petrova, Yuliana, and Warlord Ailzonius', () => {
    it('Holy Awe taps Petrova/Yuliana/Ailzonius, Burst Shot destroys <=2000 Petrova, Ballom destroys non-Darkness, and King Tsunami bounces all', () => {
      const base = createTask5BaseState(false);

      // 1. Holy Awe taps all opponent creatures including untargetable ones
      const holyState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova', false),
              makeCreature(yuliana, 'opponent', 'opp-yuliana', false),
              makeCreature(ailzonius, 'opponent', 'opp-ailzonius', false)
            ]
          }
        }
      };
      const afterHolyAwe = resolveSpellEffect(holyState, 'player', holyAwe);
      assert.ok(afterHolyAwe.players.opponent.battleZone.every((c) => c.isTapped === true));

      // 2. Burst Shot destroys weakened Petrova (3500 - 1500 = 2000 <= 2000) while leaving full-power Yuliana (3000) intact
      const weakPetrova = { ...makeCreature(petrova, 'opponent', 'opp-weak-petrova'), powerModifier: -1500 };
      const fullYuliana = makeCreature(yuliana, 'opponent', 'opp-full-yuliana'); // 3000 > 2000
      const burstState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [weakPetrova, fullYuliana],
            graveyard: []
          }
        }
      };
      const afterBurst = resolveSpellEffect(burstState, 'player', burstShot);
      assert.deepEqual(
        afterBurst.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-full-yuliana']
      );
      assert.deepEqual(
        afterBurst.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-weak-petrova']
      );

      // 3. Ballom, Master of Death destroys all non-Darkness (including Petrova, Yuliana, Ailzonius) while sparing Darkness
      const ballomInst = makeCreature(ballom, 'player', 'p-ballom');
      const oppDark = makeCreature(swampWorm, 'opponent', 'opp-dark');
      const ballomState = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [ballomInst]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(ailzonius, 'opponent', 'opp-ailzonius'),
              oppDark
            ],
            graveyard: []
          }
        }
      };
      const afterBallom = triggerCIP(ballomState, 'player', ballomInst);
      assert.deepEqual(
        afterBallom.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-dark']
      );
      assert.deepEqual(
        afterBallom.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-petrova', 'opp-yuliana', 'opp-ailzonius']
      );

      // 4. King Tsunami bounces all other creatures including Petrova, Yuliana, and Warlord Ailzonius
      const tsunamiInst = makeCreature(kingTsunami, 'player', 'p-tsunami');
      const tsunamiState = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            battleZone: [tsunamiInst]
          },
          opponent: {
            ...base.players.opponent,
            battleZone: [
              makeCreature(petrova, 'opponent', 'opp-petrova'),
              makeCreature(yuliana, 'opponent', 'opp-yuliana'),
              makeCreature(ailzonius, 'opponent', 'opp-ailzonius')
            ],
            hand: []
          }
        }
      };
      const afterTsunami = triggerCIP(tsunamiState, 'player', tsunamiInst);
      assert.deepEqual(
        afterTsunami.players.player.battleZone.map((c) => c.instanceId),
        ['p-tsunami']
      );
      assert.equal(afterTsunami.players.opponent.battleZone.length, 0);
      assert.deepEqual(
        afterTsunami.players.opponent.hand.map((c) => c.instanceId),
        ['opp-petrova', 'opp-yuliana', 'opp-ailzonius']
      );
    });
  });

  describe('Guardrail 1: Top-card de-evolution (Pangaea\'s Will & Pouch Shell)', () => {
    it('Pangaea\'s Will and Pouch Shell remove only the top Evolution card and leave evolvedOn base creature(s) in battleZone', () => {
      const base = createTask5BaseState(false);
      const baitBase = makeCreature(aquaHulcus, 'opponent', 'opp-base-hulcus');
      const topEvo = {
        ...makeCreature(crystalLancer, 'opponent', 'opp-evo-lancer', true),
        evolvedOn: [baitBase]
      };
      const evoState = {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [topEvo],
            manaZone: [],
            graveyard: []
          }
        }
      };

      // Pangaea's Will (non-interactive + interactive DE_EVOLVE_TO_MANA)
      const afterPangaeaAuto = resolveSpellEffect(evoState, 'player', pangaeasWill);
      assert.deepEqual(
        afterPangaeaAuto.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-base-hulcus']
      );
      assert.deepEqual(
        afterPangaeaAuto.players.opponent.manaZone.map((c) => c.instanceId),
        ['opp-evo-lancer']
      );
      assert.equal(afterPangaeaAuto.players.opponent.graveyard.length, 0);

      const pangaeaPrompt = resolveSpellEffect({ ...evoState, interactiveHuman: true }, 'player', pangaeasWill);
      assert.equal(pangaeaPrompt.pendingInteraction?.actionKind, 'DE_EVOLVE_TO_MANA');
      const afterPangaeaStep = step(pangaeaPrompt, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: ['opp-evo-lancer']
      });
      assert.deepEqual(
        afterPangaeaStep.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-base-hulcus']
      );
      assert.deepEqual(
        afterPangaeaStep.players.opponent.manaZone.map((c) => c.instanceId),
        ['opp-evo-lancer']
      );

      // Pouch Shell (non-interactive + interactive DE_EVOLVE_TO_GY)
      const pouchInst = makeCreature(pouchShell, 'player', 'p-pouch');
      const afterPouchAuto = triggerCIP(evoState, 'player', pouchInst);
      assert.deepEqual(
        afterPouchAuto.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-base-hulcus']
      );
      assert.deepEqual(
        afterPouchAuto.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-evo-lancer']
      );
      assert.equal(afterPouchAuto.players.opponent.manaZone.length, 0);

      const pouchPrompt = triggerCIP({ ...evoState, interactiveHuman: true }, 'player', pouchInst);
      assert.equal(pouchPrompt.pendingInteraction?.actionKind, 'DE_EVOLVE_TO_GY');
      const afterPouchStep = step(pouchPrompt, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: ['opp-evo-lancer']
      });
      assert.deepEqual(
        afterPouchStep.players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-base-hulcus']
      );
      assert.deepEqual(
        afterPouchStep.players.opponent.graveyard.map((c) => c.instanceId),
        ['opp-evo-lancer']
      );

      // Untargetable Warlord Ailzonius is not de-evolved by Pangaea's Will or Pouch Shell
      const ailBait = makeCreature(laUraGiga, 'opponent', 'opp-laura-bait');
      const ailTop = {
        ...makeCreature(ailzonius, 'opponent', 'opp-ailzonius'),
        evolvedOn: [ailBait]
      };
      const ailState = {
        ...evoState,
        players: {
          ...evoState.players,
          opponent: {
            ...evoState.players.opponent,
            battleZone: [ailTop]
          }
        }
      };
      assert.deepEqual(
        resolveSpellEffect(ailState, 'player', pangaeasWill).players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-ailzonius']
      );
      assert.deepEqual(
        triggerCIP(ailState, 'player', pouchInst).players.opponent.battleZone.map((c) => c.instanceId),
        ['opp-ailzonius']
      );
    });
  });

  describe('Guardrail 1: Shield-to-hand Shield Trigger eligibility', () => {
    it('Benzo, Uliya, and Necrodragon Bryzenaga preserve Shield Trigger eligibility while Ghastly Drain and Baraga forbid it', () => {
      const base = createTask5BaseState(true);
      const stShield1 = createShieldInstance(terrorPit, 'player', 0);
      const stShield2 = createShieldInstance(holyAwe, 'player', 1);
      const shieldState = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [stShield1, stShield2],
            hand: []
          }
        }
      };

      // Benzo & Uliya (single shield pick with ST enabled)
      for (const [id, cardDef] of [
        ['p-benzo', benzo],
        ['p-uliya', uliya]
      ]) {
        const inst = makeCreature(cardDef, 'player', id);
        const promptState = triggerCIP(shieldState, 'player', inst);
        assert.equal(promptState.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_HAND');
        assert.equal(promptState.pendingInteraction?.contextData?.allowShieldTrigger, true);

        const afterPick = step(promptState, {
          type: 'RESOLVE_ZONE_SELECTION',
          player: 'player',
          selectedIds: [stShield1.id]
        });
        assert.equal(afterPick.players.player.shields.length, 1);
        assert.equal(afterPick.players.player.hand.length, 1);
        assert.equal(afterPick.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
        assert.deepEqual(
          afterPick.pendingInteraction?.triggers.map((t) => t.shieldId),
          [stShield1.id]
        );
      }

      // Necrodragon Bryzenaga (all shields to hand with ST enabled)
      const bryzInst = makeCreature(bryzenaga, 'player', 'p-bryz');
      const afterBryz = triggerCIP(shieldState, 'player', bryzInst);
      assert.equal(afterBryz.players.player.shields.length, 0);
      assert.equal(afterBryz.players.player.hand.length, 2);
      assert.equal(afterBryz.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
      assert.deepEqual(
        afterBryz.pendingInteraction?.triggers.map((t) => t.shieldId),
        [stShield1.id, stShield2.id]
      );

      // Ghastly Drain (spell, no ST)
      const drainPrompt = resolveSpellEffect(shieldState, 'player', ghastlyDrain);
      assert.equal(drainPrompt.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_HAND');
      assert.equal(drainPrompt.pendingInteraction?.contextData?.allowShieldTrigger, false);
      const afterDrain = step(drainPrompt, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [stShield1.id, stShield2.id]
      });
      assert.equal(afterDrain.players.player.shields.length, 0);
      assert.equal(afterDrain.players.player.hand.length, 2);
      assert.equal(afterDrain.pendingInteraction, null);

      // Baraga, Blade of Gloom (CIP, no ST)
      const baragaInst = makeCreature(baraga, 'player', 'p-baraga');
      const baragaPrompt = triggerCIP(shieldState, 'player', baragaInst);
      assert.equal(baragaPrompt.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_HAND');
      assert.equal(baragaPrompt.pendingInteraction?.contextData?.allowShieldTrigger, false);
      const afterBaraga = step(baragaPrompt, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [stShield1.id]
      });
      assert.equal(afterBaraga.players.player.shields.length, 1);
      assert.equal(afterBaraga.players.player.hand.length, 1);
      assert.equal(afterBaraga.pendingInteraction, null);
    });
  });

  describe('Guardrail 3: Interactive & AI PLAYER_SHIELD_TO_GY handling (Volcanic Arrows, Searing Wave, Snake Attack)', () => {
    it('getAiAction and step handle PLAYER_SHIELD_TO_GY for Volcanic Arrows, Searing Wave, and Snake Attack without throwing or picking illegally', () => {
      const base = createTask5BaseState(true);
      const pS1 = createShieldInstance(terrorPit, 'player', 0);
      const pS2 = createShieldInstance(vorg, 'player', 1);
      const oS1 = createShieldInstance(terrorPit, 'opponent', 0);
      const oS2 = createShieldInstance(vorg, 'opponent', 1);

      const multiShieldState = {
        ...base,
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            shields: [pS1, pS2],
            battleZone: [makeCreature(vorg, 'player', 'p-vorg')],
            graveyard: []
          },
          opponent: {
            ...base.players.opponent,
            shields: [oS1, oS2],
            battleZone: [makeCreature(vorg, 'opponent', 'opp-vorg')],
            graveyard: []
          }
        }
      };

      // 1. Interactive 'player' casts Volcanic Arrows, Searing Wave, Snake Attack -> enqueues PLAYER_SHIELD_TO_GY -> getAiAction picks legally -> step resolves cleanly
      for (const spellCard of [volcanicArrows, searingWave, snakeAttack]) {
        const afterCast = resolveSpellEffect(multiShieldState, 'player', spellCard);
        assert.equal(afterCast.pendingInteraction?.type, 'ZONE_SELECTION');
        assert.equal(afterCast.pendingInteraction?.actionKind, 'PLAYER_SHIELD_TO_GY');
        assert.equal(afterCast.pendingInteraction?.options.length, 2);

        const aiDecision = getAiAction(afterCast, 'player');
        assert.equal(aiDecision?.type, 'RESOLVE_ZONE_SELECTION');
        assert.equal(aiDecision?.player, 'player');
        assert.equal(aiDecision?.selectedIds.length, 1);
        const validOptionIds = new Set(afterCast.pendingInteraction.options.map((o) => o.instanceId));
        assert.ok(
          validOptionIds.has(aiDecision.selectedIds[0]),
          `${spellCard.name}: AI picked invalid shield ID ${aiDecision.selectedIds[0]}`
        );

        const resolved = step(afterCast, aiDecision);
        assert.equal(resolved.pendingInteraction, null);
        assert.equal(resolved.players.player.shields.length, 1);
        assert.ok(
          resolved.players.player.graveyard.some((g) => g.instanceId === aiDecision.selectedIds[0]),
          `${spellCard.name}: burned shield must land in player graveyard without Shield Trigger`
        );

        if (spellCard.name === 'Searing Wave') {
          assert.equal(
            resolved.players.opponent.battleZone.length,
            0,
            'Searing Wave deferred <=3000 wipe must execute after PLAYER_SHIELD_TO_GY resolves'
          );
        }
      }

      // 2. AI ('opponent') casting Volcanic Arrows, Searing Wave, Snake Attack resolves shield burn synchronously
      for (const spellCard of [volcanicArrows, searingWave, snakeAttack]) {
        const aiCast = resolveSpellEffect(multiShieldState, 'opponent', spellCard);
        assert.equal(aiCast.pendingInteraction, null);
        assert.equal(aiCast.players.opponent.shields.length, 1);
        assert.equal(aiCast.players.opponent.graveyard.length, 1);
      }

      // 3. Explicit pending PLAYER_SHIELD_TO_GY assigned to AI 'opponent' is handled by getAiAction + step without throwing or picking illegally
      const oppPendingShieldState = {
        ...multiShieldState,
        activePlayer: 'opponent',
        pendingInteraction: {
          type: 'ZONE_SELECTION',
          player: 'opponent',
          sourceCardId: volcanicArrows.id,
          sourceCardName: volcanicArrows.name,
          actionKind: 'PLAYER_SHIELD_TO_GY',
          prompt: 'Choose 1 of your shields to put into your graveyard.',
          options: buildZoneOptions(multiShieldState, 'opponent', ['shields'], undefined, { hideCards: true }),
          minSelections: 1,
          maxSelections: 1
        }
      };
      const oppAiDecision = getAiAction(oppPendingShieldState, 'opponent');
      assert.equal(oppAiDecision?.type, 'RESOLVE_ZONE_SELECTION');
      assert.equal(oppAiDecision?.player, 'opponent');
      assert.equal(oppAiDecision?.selectedIds.length, 1);
      assert.ok([oS1.id, oS2.id].includes(oppAiDecision.selectedIds[0]));

      const afterOppStep = step(oppPendingShieldState, oppAiDecision);
      assert.equal(afterOppStep.pendingInteraction, null);
      assert.equal(afterOppStep.players.opponent.shields.length, 1);
      assert.equal(afterOppStep.players.opponent.graveyard.length, 1);
      assert.equal(afterOppStep.players.opponent.graveyard[0].instanceId, oppAiDecision.selectedIds[0]);
    });
  });
});
