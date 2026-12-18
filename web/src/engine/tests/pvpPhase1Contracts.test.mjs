import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import {
  buildCardCatalog,
  registerCardCatalog,
  clearRegisteredCardCatalogForTest
} from '../../data/cardCatalogCore.ts';
import allCardsData from '../../data/all_cards.json' with { type: 'json' };
import setsData from '../../data/sets.json' with { type: 'json' };
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import {
  resolveSeatControl,
  isSeatHuman,
  resolvePendingInteractionPlayer,
  canSeatDispatchAction
} from '../interactionHelpers.ts';
import {
  MASKED_HAND_CARD,
  MASKED_SHIELD_CARD,
  MASKED_DECK_CARD,
  isNetworkMaskedCard,
  maskActionLogForSeat,
  maskStateForSeat
} from '../networkMask.ts';
import {
  createLocalAiTransport,
  createLocalHotseatTransport
} from '../transport.ts';
import { makeShieldId } from '../zoneOps.ts';
import { resolveSpellEffect } from '../spells.ts';
import { triggerCIP } from '../triggers.ts';
import { shouldAiActForState } from '../../components/duel/interactionUiHelpers.ts';
import {
  classifyLogSeverity,
  parseLogTextWithCards
} from '../../components/duel/duelLogUtils.ts';
import { buildMatchRecord } from '../../components/duel/matchRecordFactory.ts';
import { compilePresentationBeats } from '../../presentation/compilePresentationBeats.ts';

function findCard(name) {
  const exact = CARD_LIST.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!exact) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return exact;
}

function makeInstance(card, owner, instanceId, opts = {}) {
  return {
    instanceId,
    card,
    owner,
    isTapped: false,
    summonedTurn: 0,
    powerModifier: 0,
    ...opts
  };
}

function makeDeckFrom(card, count = 40, prefix = 'd') {
  return {
    id: `deck-${prefix}-${card.id}`,
    name: `Deck ${card.name}`,
    items: [{ card, count }]
  };
}

const lightVanilla = findCard('Iere, Vizier of Bullets');
const waterVanilla = findCard('Aqua Vehicle');
const darkVanilla = findCard('Writhing Bone Ghoul');
const fireVanilla = findCard('Immortal Baron, Vorg');
const natureVanilla = findCard('Burning Mane');
const laUraGiga = findCard('La Ura Giga, Sky Guardian');
const holyAwe = findCard('Holy Awe');
const spiralGate = findCard('Spiral Gate');
const terrorPit = findCard('Terror Pit');
const crystalMemory = findCard('Crystal Memory');
const dimensionGate = findCard('Dimension Gate');
const emeralCard = findCard('Emeral');
const cosmicDarts = findCard('Cosmic Darts');
const zombieCarnival = findCard('Zombie Carnival');
const warpedLunatron = findCard('Warped Lunatron');
const arcBine = findCard('Arc Bine, the Astounding');
const bulgluf = findCard('Bulgluf, the Spydroid');
const staticWarp = findCard('Static Warp');
const schemingHands = findCard('Scheming Hands');
const tekorax = findCard('Tekorax');
const liquidScope = findCard('Liquid Scope');
const timeScout = findCard('Time Scout');
const adomis = findCard('Adomis, the Oracle');
const lalicious = findCard('Lalicious');
const kulus = findCard('Kulus, Soulshine Enforcer');
const aquaMaster = findCard('Aqua Master');
const aquaSoldier = findCard('Aqua Soldier');

function createDualHumanState(activePlayer = 'opponent', overrides = {}) {
  const base = initializeGame(
    makeDeckFrom(waterVanilla, 40, 'p'),
    makeDeckFrom(fireVanilla, 40, 'o'),
    activePlayer,
    { shuffle: false, seatControl: { player: 'human', opponent: 'human' } }
  );
  return {
    ...base,
    turn: 5,
    phase: 'MAIN',
    players: {
      player: {
        ...base.players.player,
        ...(overrides.player || {})
      },
      opponent: {
        ...base.players.opponent,
        ...(overrides.opponent || {})
      }
    },
    ...(overrides.root || {})
  };
}

describe('PvP Phase 1 Contracts', () => {
  describe('1. Dual-Human Engine Symmetry (seatControl: human/human)', () => {
    it('initializes dual-human seatControl cleanly without AI hijacking', () => {
      const state = createDualHumanState('opponent');
      assert.deepEqual(resolveSeatControl(state), { player: 'human', opponent: 'human' });
      assert.equal(isSeatHuman(state, 'player'), true);
      assert.equal(isSeatHuman(state, 'opponent'), true);
      assert.equal(shouldAiActForState(state), false);

      // Legacy interactiveHuman defaults remain intact
      const legacyTrue = initializeGame(makeDeckFrom(fireVanilla), makeDeckFrom(waterVanilla), 'player', {
        shuffle: false,
        interactiveHuman: true
      });
      assert.deepEqual(resolveSeatControl(legacyTrue), { player: 'human', opponent: 'ai' });

      const legacyFalse = initializeGame(makeDeckFrom(fireVanilla), makeDeckFrom(waterVanilla), 'player', {
        shuffle: false,
        interactiveHuman: false
      });
      assert.deepEqual(resolveSeatControl(legacyFalse), { player: 'ai', opponent: 'ai' });
    });

    it('lets opponent act as human through CHARGE_MANA, SUMMON_CREATURE, and CAST_SPELL', () => {
      let state = createDualHumanState('opponent', {
        opponent: {
          hand: [
            createCardInstance(fireVanilla, 'opponent', 'o-charge'),
            createCardInstance(fireVanilla, 'opponent', 'o-summon'),
            createCardInstance(spiralGate, 'opponent', 'o-spell')
          ],
          manaZone: [
            makeInstance(fireVanilla, 'opponent', 'o-m1'),
            makeInstance(waterVanilla, 'opponent', 'o-m2'),
            makeInstance(waterVanilla, 'opponent', 'o-m3'),
            makeInstance(waterVanilla, 'opponent', 'o-m4')
          ]
        },
        player: {
          battleZone: [makeInstance(lightVanilla, 'player', 'p-target')]
        },
        root: { phase: 'MANA_CHARGE' }
      });

      state = step(state, { type: 'CHARGE_MANA', player: 'opponent', cardInstanceId: 'o-charge' });
      assert.equal(state.players.opponent.manaZone.length, 5);

      state = step(state, { type: 'PASS_PHASE', player: 'opponent' });
      assert.equal(state.phase, 'MAIN');

      state = step(state, { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: 'o-summon' });
      assert.equal(state.players.opponent.battleZone.some((c) => c.instanceId === 'o-summon'), true);

      state = step(state, {
        type: 'CAST_SPELL',
        player: 'opponent',
        cardInstanceId: 'o-spell',
        targets: ['p-target']
      });
      assert.equal(state.players.player.battleZone.length, 0);
      assert.equal(state.players.player.hand.some((c) => c.instanceId === 'p-target'), true);
    });

    it('prompts human opponent interactively for Emeral shield swap', () => {
      let state = createDualHumanState('opponent', {
        opponent: {
          hand: [
            createCardInstance(emeralCard, 'opponent', 'o-emeral'),
            createCardInstance(waterVanilla, 'opponent', 'o-shield-add')
          ],
          manaZone: [
            makeInstance(waterVanilla, 'opponent', 'om1'),
            makeInstance(waterVanilla, 'opponent', 'om2')
          ],
          shields: [createShieldInstance(fireVanilla, 'opponent', 0)]
        }
      });

      state = step(state, { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: 'o-emeral' });
      assert.equal(state.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'opponent');
      assert.equal(shouldAiActForState(state), false);

      state = step(state, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: ['o-shield-add']
      });
      assert.equal(state.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'opponent');
      const shieldId = state.players.opponent.shields[0].id;

      state = step(state, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: [shieldId]
      });
      assert.equal(state.pendingInteraction, null);
      assert.equal(state.players.opponent.shields.length, 1);
      assert.equal(state.players.opponent.hand.some((c) => c.card.id === fireVanilla.id), true);
    });

    it('prompts defending human player for Cosmic Darts then caster opponent to free-cast', () => {
      const oppSpellShield = createShieldInstance(spiralGate, 'opponent', 0);
      let state = createDualHumanState('opponent', {
        opponent: {
          hand: [createCardInstance(cosmicDarts, 'opponent', 'o-darts')],
          manaZone: [makeInstance(lightVanilla, 'opponent', 'om1')],
          shields: [oppSpellShield]
        },
        player: {
          battleZone: [makeInstance(fireVanilla, 'player', 'p-bounce')]
        }
      });

      state = step(state, { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: 'o-darts' });
      assert.equal(state.pendingInteraction?.actionKind, 'COSMIC_DARTS_PICK_SHIELD');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'player');
      assert.equal(shouldAiActForState(state), false);

      state = step(state, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [oppSpellShield.id]
      });
      assert.equal(state.pendingInteraction?.type, 'OPTIONAL_CHOICE');
      assert.equal(state.pendingInteraction?.effectType, 'CAST_FREE_SPELL');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'opponent');

      state = step(state, {
        type: 'RESOLVE_OPTIONAL_CHOICE',
        player: 'opponent',
        accept: true,
        selectedTargetId: 'p-bounce'
      });
      assert.equal(state.pendingInteraction, null);
      assert.equal(state.players.opponent.graveyard.some((g) => g.card.id === spiralGate.id), true);
      assert.equal(state.players.player.battleZone.length, 0);
    });

    it('prompts human opponent interactively for Zombie Carnival, Warped Lunatron, and Silent Skill', () => {
      // Zombie Carnival
      let zc = createDualHumanState('opponent', {
        opponent: {
          hand: [createCardInstance(zombieCarnival, 'opponent', 'o-zc')],
          manaZone: Array.from({ length: 5 }, (_, i) => makeInstance(darkVanilla, 'opponent', `dm-${i}`)),
          graveyard: [
            createCardInstance(darkVanilla, 'opponent', 'gy-1'),
            createCardInstance(fireVanilla, 'opponent', 'gy-2')
          ]
        }
      });
      zc = step(zc, { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: 'o-zc' });
      assert.equal(zc.pendingInteraction?.actionKind, 'PLAYER_SALVAGE_GY');
      assert.equal(resolvePendingInteractionPlayer(zc.pendingInteraction), 'opponent');
      zc = step(zc, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: ['gy-1']
      });
      assert.equal(zc.pendingInteraction, null);
      assert.equal(zc.players.opponent.hand.some((c) => c.instanceId === 'gy-1'), true);

      // Silent Skill + Warped Lunatron at start of opponent's turn
      let turnStart = createDualHumanState('player', {
        root: { phase: 'END' },
        player: {
          battleZone: [makeInstance(warpedLunatron, 'player', 'p-luna')]
        },
        opponent: {
          battleZone: [
            makeInstance(bulgluf, 'opponent', 'o-bulgluf', { isTapped: true, summonedTurn: 2 }),
            makeInstance(fireVanilla, 'opponent', 'o-tapped-2', { isTapped: true, summonedTurn: 2 })
          ],
          manaZone: [
            makeInstance(lightVanilla, 'opponent', 'om-1'),
            makeInstance(lightVanilla, 'opponent', 'om-2')
          ]
        }
      });
      turnStart = step(turnStart, { type: 'END_TURN', player: 'player' });
      assert.equal(turnStart.activePlayer, 'opponent');
      assert.equal(turnStart.pendingInteraction?.type, 'SILENT_SKILL_CHOICE');
      assert.equal(resolvePendingInteractionPlayer(turnStart.pendingInteraction), 'opponent');

      const beforeShields = turnStart.players.opponent.shields.length;
      turnStart = step(turnStart, {
        type: 'RESOLVE_SILENT_SKILL_CHOICE',
        player: 'opponent',
        activate: true
      });
      assert.equal(turnStart.players.opponent.shields.length, beforeShields + 1);
      assert.equal(turnStart.pendingInteraction?.actionKind, 'WARPED_LUNATRON_TAP_MANA');
      assert.equal(resolvePendingInteractionPlayer(turnStart.pendingInteraction), 'opponent');

      turnStart = step(turnStart, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: ['om-1', 'om-2']
      });
      assert.equal(turnStart.pendingInteraction?.actionKind, 'WARPED_LUNATRON_UNTAP_BZ');
      assert.equal(resolvePendingInteractionPlayer(turnStart.pendingInteraction), 'opponent');

      turnStart = step(turnStart, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: ['o-tapped-2']
      });
      assert.equal(turnStart.pendingInteraction, null);
      assert.equal(turnStart.players.opponent.battleZone.find((c) => c.instanceId === 'o-bulgluf').isTapped, true);
      assert.equal(turnStart.players.opponent.battleZone.find((c) => c.instanceId === 'o-tapped-2').isTapped, false);
    });

    it('lets human opponent use Arc Bine shared $tap, Blocker, Shield Trigger, and Deck Search', () => {
      // Arc Bine shared $tap on Light ally
      let state = createDualHumanState('opponent', {
        opponent: {
          battleZone: [
            makeInstance(arcBine, 'opponent', 'o-arcbine', { summonedTurn: 1 }),
            makeInstance(lightVanilla, 'opponent', 'o-light', { summonedTurn: 1 })
          ],
          hand: [createCardInstance(crystalMemory, 'opponent', 'o-cm')],
          manaZone: Array.from({ length: 4 }, (_, i) => makeInstance(waterVanilla, 'opponent', `wm-${i}`)),
          deck: [
            createCardInstance(fireVanilla, 'opponent', 'o-d1'),
            createCardInstance(holyAwe, 'opponent', 'o-d2')
          ]
        },
        player: {
          battleZone: [makeInstance(natureVanilla, 'player', 'p-target')]
        }
      });

      // Deck search via Crystal Memory as human opponent
      state = step(state, { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: 'o-cm' });
      assert.equal(state.pendingInteraction?.type, 'DECK_SEARCH');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'opponent');
      state = step(state, {
        type: 'RESOLVE_DECK_SEARCH',
        player: 'opponent',
        selectedCardInstanceId: 'o-d2'
      });
      assert.equal(state.players.opponent.hand.some((c) => c.instanceId === 'o-d2'), true);

      // Arc Bine shared $tap ability targeting p-target
      state = step(state, {
        type: 'ACTIVATE_TAP_ABILITY',
        player: 'opponent',
        creatureInstanceId: 'o-light',
        abilitySource: 'ARC_BINE'
      });
      assert.equal(state.pendingInteraction?.type, 'ZONE_SELECTION');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'opponent');
      state = step(state, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: ['p-target']
      });
      assert.equal(state.players.player.battleZone.find((c) => c.instanceId === 'p-target').isTapped, true);
      assert.equal(state.players.opponent.battleZone.find((c) => c.instanceId === 'o-light').isTapped, true);

      // Human Blocker (opponent defending) + Human Shield Trigger (opponent activating Holy Awe)
      let combatState = createDualHumanState('player', {
        root: { phase: 'ATTACK' },
        player: {
          battleZone: [makeInstance(fireVanilla, 'player', 'p-atk', { summonedTurn: 1 })]
        },
        opponent: {
          battleZone: [makeInstance(laUraGiga, 'opponent', 'o-blk', { summonedTurn: 1 })],
          shields: [createShieldInstance(holyAwe, 'opponent', 0)]
        }
      });

      combatState = step(combatState, {
        type: 'DECLARE_ATTACK',
        player: 'player',
        attackerInstanceId: 'p-atk',
        target: { type: 'shield', index: 0, indices: [0] }
      });
      assert.equal(combatState.pendingInteraction?.type, 'BLOCK_DECLARATION');
      assert.equal(resolvePendingInteractionPlayer(combatState.pendingInteraction), 'opponent');

      // Opponent passes block so shield breaks and Shield Trigger prompts human opponent
      combatState = step(combatState, {
        type: 'DECLARE_BLOCK',
        player: 'opponent',
        blockerId: null
      });
      assert.equal(combatState.pendingInteraction?.type, 'SHIELD_TRIGGER_RESOLUTION');
      assert.equal(resolvePendingInteractionPlayer(combatState.pendingInteraction), 'opponent');
      const trigShieldId = combatState.pendingInteraction.triggers[0].shieldId;

      combatState = step(combatState, {
        type: 'RESOLVE_SHIELD_TRIGGER',
        player: 'opponent',
        shieldId: trigShieldId,
        activate: true
      });
      assert.equal(combatState.pendingInteraction, null);
      // Player also still blocked cleanly on reverse turn
      const braidClaw = findCard('Deadly Fighter Braid Claw');
      let reverseCombat = createDualHumanState('opponent', {
        root: { phase: 'ATTACK' },
        opponent: {
          battleZone: [makeInstance(braidClaw, 'opponent', 'o-atk', { summonedTurn: 1 })]
        },
        player: {
          battleZone: [makeInstance(laUraGiga, 'player', 'p-blk', { summonedTurn: 1 })],
          shields: []
        }
      });
      reverseCombat = step(reverseCombat, {
        type: 'DECLARE_ATTACK',
        player: 'opponent',
        attackerInstanceId: 'o-atk',
        target: { type: 'player' }
      });
      assert.equal(reverseCombat.pendingInteraction?.type, 'BLOCK_DECLARATION');
      assert.equal(resolvePendingInteractionPlayer(reverseCombat.pendingInteraction), 'player');
      reverseCombat = step(reverseCombat, {
        type: 'DECLARE_BLOCK',
        player: 'player',
        blockerId: 'p-blk'
      });
      assert.equal(reverseCombat.pendingInteraction, null);
      assert.equal(reverseCombat.players.player.battleZone[0].isTapped, true);
    });

    it('chains Static Warp human caster then human defender before tapping all others', () => {
      let state = createDualHumanState('player', {
        player: {
          hand: [createCardInstance(staticWarp, 'player', 'p-sw')],
          manaZone: [
            makeInstance(lightVanilla, 'player', 'pm1'),
            makeInstance(lightVanilla, 'player', 'pm2')
          ],
          battleZone: [
            makeInstance(lightVanilla, 'player', 'p-keep'),
            makeInstance(waterVanilla, 'player', 'p-tap')
          ]
        },
        opponent: {
          battleZone: [
            makeInstance(fireVanilla, 'opponent', 'o-keep'),
            makeInstance(natureVanilla, 'opponent', 'o-tap')
          ]
        }
      });

      state = step(state, { type: 'CAST_SPELL', player: 'player', cardInstanceId: 'p-sw' });
      assert.equal(state.pendingInteraction?.actionKind, 'STATIC_WARP_KEEP');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'player');

      state = step(state, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: ['p-keep']
      });
      assert.equal(state.pendingInteraction?.actionKind, 'STATIC_WARP_KEEP');
      assert.equal(resolvePendingInteractionPlayer(state.pendingInteraction), 'opponent');

      state = step(state, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'opponent',
        selectedIds: ['o-keep']
      });
      assert.equal(state.pendingInteraction, null);
      assert.equal(state.players.player.battleZone.find((c) => c.instanceId === 'p-keep').isTapped, false);
      assert.equal(state.players.player.battleZone.find((c) => c.instanceId === 'p-tap').isTapped, true);
      assert.equal(state.players.opponent.battleZone.find((c) => c.instanceId === 'o-keep').isTapped, false);
      assert.equal(state.players.opponent.battleZone.find((c) => c.instanceId === 'o-tap').isTapped, true);
    });

    it('supports CONCEDE from either seat anytime winner === null including mid-interrupt', () => {
      // Pre-win mid-turn concession by player
      const s1 = createDualHumanState('opponent');
      const conceded1 = step(s1, { type: 'CONCEDE', player: 'player' });
      assert.equal(conceded1.winner, 'opponent');
      assert.equal(conceded1.pendingInteraction, null);

      // Mid-interrupt concession by opponent while player owns pendingInteraction
      const midInterrupt = createDualHumanState('player', {
        root: {
          pendingInteraction: {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: emeralCard.id,
            sourceCardName: emeralCard.name,
            actionKind: 'EMERAL_PUT_SHIELD',
            prompt: 'Choose a card',
            options: [],
            minSelections: 0,
            maxSelections: 1
          },
          pendingInteractionQueue: [{ type: 'OPTIONAL_CHOICE', player: 'player', prompt: 'x', effectType: 'DRAW', abilityName: 'x' }]
        }
      });
      const conceded2 = step(midInterrupt, { type: 'CONCEDE', player: 'opponent' });
      assert.equal(conceded2.winner, 'player');
      assert.equal(conceded2.pendingInteraction, null);
      assert.equal(conceded2.pendingInteractionQueue, undefined);
    });
  });

  describe('2. Action Ownership Security (canSeatDispatchAction & step)', () => {
    it('rejects out-of-turn actions, spoofed action.player, interrupt bypasses, and invalid IDs', () => {
      const base = createDualHumanState('player', {
        root: { phase: 'MANA_CHARGE' },
        player: {
          hand: [
            createCardInstance(waterVanilla, 'player', 'p-h1'),
            createCardInstance(waterVanilla, 'player', 'p-h2'),
            createCardInstance(spiralGate, 'player', 'p-sg')
          ],
          manaZone: [
            makeInstance(waterVanilla, 'player', 'pm1'),
            makeInstance(waterVanilla, 'player', 'pm2')
          ],
          battleZone: [makeInstance(waterVanilla, 'player', 'p-bz', { summonedTurn: 1 })]
        },
        opponent: {
          hand: [createCardInstance(fireVanilla, 'opponent', 'o-h1')],
          manaZone: [makeInstance(fireVanilla, 'opponent', 'om1')],
          battleZone: [makeInstance(fireVanilla, 'opponent', 'o-bz', { summonedTurn: 1 })]
        }
      });

      // Out-of-turn rejections
      assert.equal(
        canSeatDispatchAction(base, 'opponent', { type: 'CHARGE_MANA', player: 'opponent', cardInstanceId: 'o-h1' }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(base, 'opponent', { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: 'o-h1' }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(base, 'opponent', {
          type: 'DECLARE_ATTACK',
          player: 'opponent',
          attackerInstanceId: 'o-bz',
          target: { type: 'player' }
        }).valid,
        false
      );
      assert.equal(canSeatDispatchAction(base, 'opponent', { type: 'PASS_PHASE', player: 'opponent' }).valid, false);
      assert.equal(canSeatDispatchAction(base, 'opponent', { type: 'END_TURN', player: 'opponent' }).valid, false);

      // Spoofed action.player rejected cleanly by canSeatDispatchAction and safely rejected by step()
      const spoofedCharge = { type: 'CHARGE_MANA', player: 'opponent', cardInstanceId: 'o-h1' };
      assert.equal(canSeatDispatchAction(base, 'player', spoofedCharge).valid, false);
      const afterSpoof = step(base, spoofedCharge);
      assert.deepEqual(afterSpoof.players, base.players);
      assert.match(afterSpoof.actionLog.at(-1) || '', /Action error \(CHARGE_MANA\)/);

      // Spoofed CONCEDE rejected; genuine CONCEDE accepted; post-winner CONCEDE rejected
      assert.equal(canSeatDispatchAction(base, 'player', { type: 'CONCEDE', player: 'opponent' }).valid, false);
      assert.equal(canSeatDispatchAction(base, 'opponent', { type: 'CONCEDE', player: 'opponent' }).valid, true);
      const ended = step(base, { type: 'CONCEDE', player: 'opponent' });
      assert.equal(canSeatDispatchAction(ended, 'player', { type: 'CONCEDE', player: 'player' }).valid, false);

      // Open pendingInteraction rejects PASS_PHASE / END_TURN and opposing seat replies
      const deckSearchState = {
        ...base,
        phase: 'MAIN',
        players: {
          ...base.players,
          player: {
            ...base.players.player,
            deck: [createCardInstance(waterVanilla, 'player', 'p-deck-1')]
          }
        },
        pendingInteraction: {
          type: 'DECK_SEARCH',
          player: 'player',
          sourceCardName: 'Crystal Memory',
          filterDescription: 'Any card',
          validCardInstanceIds: ['p-deck-1'],
          destination: 'hand'
        }
      };
      assert.equal(canSeatDispatchAction(deckSearchState, 'player', { type: 'PASS_PHASE', player: 'player' }).valid, false);
      assert.equal(canSeatDispatchAction(deckSearchState, 'player', { type: 'END_TURN', player: 'player' }).valid, false);
      assert.equal(
        canSeatDispatchAction(deckSearchState, 'opponent', {
          type: 'RESOLVE_DECK_SEARCH',
          player: 'opponent',
          selectedCardInstanceId: 'p-deck-1'
        }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(deckSearchState, 'player', {
          type: 'RESOLVE_DECK_SEARCH',
          player: 'player',
          selectedCardInstanceId: 'non-existent-id'
        }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(deckSearchState, 'player', {
          type: 'RESOLVE_DECK_SEARCH',
          player: 'player',
          selectedCardInstanceId: 'p-deck-1'
        }).valid,
        true
      );

      // Blocker & Shield Trigger ownership + invalid IDs
      const preBlockAttack = {
        ...base,
        phase: 'ATTACK',
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [makeInstance(laUraGiga, 'opponent', 'o-bz', { summonedTurn: 1 })],
            shields: []
          }
        }
      };
      const blockState = step(preBlockAttack, {
        type: 'DECLARE_ATTACK',
        player: 'player',
        attackerInstanceId: 'p-bz',
        target: { type: 'player' }
      });
      assert.equal(blockState.pendingInteraction?.type, 'BLOCK_DECLARATION');
      assert.equal(
        canSeatDispatchAction(blockState, 'player', { type: 'DECLARE_BLOCK', player: 'player', blockerId: 'o-bz' }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(blockState, 'opponent', { type: 'DECLARE_BLOCK', player: 'opponent', blockerId: 'bad-blk' }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(blockState, 'opponent', { type: 'DECLARE_BLOCK', player: 'opponent', blockerId: 'o-bz' }).valid,
        true
      );

      const stState = {
        ...base,
        phase: 'ATTACK',
        pendingInteraction: {
          type: 'SHIELD_TRIGGER_CHOICE',
          player: 'opponent',
          triggers: [{ shieldId: 'sh-valid', card: createCardInstance(holyAwe, 'opponent', 'sh-c') }]
        }
      };
      assert.equal(
        canSeatDispatchAction(stState, 'player', {
          type: 'RESOLVE_SHIELD_TRIGGER',
          player: 'player',
          shieldId: 'sh-valid',
          activate: true
        }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(stState, 'opponent', {
          type: 'RESOLVE_SHIELD_TRIGGER',
          player: 'opponent',
          shieldId: 'sh-wrong',
          activate: true
        }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(stState, 'opponent', {
          type: 'RESOLVE_SHIELD_TRIGGER',
          player: 'opponent',
          shieldId: 'sh-valid',
          activate: true
        }).valid,
        true
      );

      // Invalid target IDs on spell / ZONE_SELECTION / OPTIONAL_CHOICE
      const targetState = {
        ...base,
        phase: 'MAIN',
        pendingInteraction: {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: spiralGate.id,
          sourceCardName: spiralGate.name,
          actionKind: 'BOUNCE_BZ',
          prompt: 'Choose',
          options: [{ instanceId: 'o-bz', zone: 'battleZone', owner: 'opponent', card: fireVanilla }],
          minSelections: 1,
          maxSelections: 1
        }
      };
      assert.equal(
        canSeatDispatchAction(targetState, 'opponent', {
          type: 'RESOLVE_ZONE_SELECTION',
          player: 'opponent',
          selectedIds: ['o-bz']
        }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(targetState, 'player', {
          type: 'RESOLVE_ZONE_SELECTION',
          player: 'player',
          selectedIds: ['invalid-opt']
        }).valid,
        false
      );
      assert.equal(
        canSeatDispatchAction(targetState, 'player', {
          type: 'RESOLVE_ZONE_SELECTION',
          player: 'player',
          selectedIds: ['o-bz']
        }).valid,
        true
      );
    });
  });

  describe('3. Recursive Zero-Leak Network Masking & Opaque Shield IDs', () => {
    it('guarantees zero opaque shield ID leakage across shield creation paths', () => {
      const sh1 = createShieldInstance(holyAwe, 'player', 0);
      assert.equal(sh1.id.includes(holyAwe.id), false);
      assert.equal(sh1.id.includes(holyAwe.name), false);
      const sid = makeShieldId('opponent', 3);
      assert.equal(sid.startsWith('shield-opponent-3'), true);
      assert.equal(sid.includes(holyAwe.id), false);
    });

    it('eliminates 100% of hidden sentinel names/IDs across decks, hands, shields, queues, foreign interrupts, and secret logs', () => {
      const makeSentinel = (tag) => ({
        ...fireVanilla,
        id: `SENTINEL_ID_${tag}`,
        name: `SENTINEL_NAME_${tag}`,
        rulesText: ''
      });

      const sOppHand = makeSentinel('OPP_HAND');
      const sOppDeck = makeSentinel('OPP_DECK');
      const sOwnDeckNonMatch = {
        ...fireVanilla,
        id: 'SENTINEL_ID_OWN_DECK_NONMATCH',
        name: 'SENTINEL_NAME_OWN_DECK_NONMATCH',
        rulesText: ''
      };
      const sOppFdShield = makeSentinel('OPP_FD_SHIELD');
      const sOwnFdShield = makeSentinel('OWN_FD_SHIELD');
      const sOppBrokenFdShield = makeSentinel('OPP_BROKEN_FD_SHIELD');
      const sOwnBrokenFdShield = makeSentinel('OWN_BROKEN_FD_SHIELD');
      const sQueueSecret = makeSentinel('INT_QUEUE');
      const sTrigQueueSecret = makeSentinel('TRIG_QUEUE');
      const sForeignInter = makeSentinel('FOREIGN_INTER');
      const sOppPeekedTarget = makeSentinel('OPP_PEEKED_SHIELD_DECK');

      const matchingDeckCard = {
        ...holyAwe,
        id: 'LEGAL_SEARCH_LIGHT_CARD',
        name: 'Zebra Legal Match'
      };
      const matchingDeckCardA = {
        ...crystalMemory,
        id: 'LEGAL_SEARCH_WATER_CARD',
        name: 'Alpha Legal Match'
      };

      // Generate real engine peek logs from helper effects
      let peekLogSource = createDualHumanState('opponent', {
        opponent: {
          shields: [createShieldInstance(sOppFdShield, 'opponent', 0)],
          battleZone: [makeInstance(adomis, 'opponent', 'o-adomis')],
          hand: [createCardInstance(liquidScope, 'opponent', 'o-ls')]
        },
        player: {
          shields: [createShieldInstance(sOppPeekedTarget, 'player', 0)],
          hand: [createCardInstance(fireVanilla, 'player', 'p-h-secret')],
          deck: [createCardInstance(sOppPeekedTarget, 'player', 'p-d-top')]
        }
      });
      peekLogSource = triggerCIP(peekLogSource, 'opponent', makeInstance(tekorax, 'opponent', 'o-tk'));
      peekLogSource = resolveSpellEffect(peekLogSource, 'opponent', liquidScope);
      peekLogSource = triggerCIP(peekLogSource, 'opponent', makeInstance(timeScout, 'opponent', 'o-ts'));
      peekLogSource = triggerCIP(peekLogSource, 'opponent', makeInstance(kulus, 'opponent', 'o-kl'));

      const hiddenSentinels = [
        sOppHand,
        sOppDeck,
        sOwnDeckNonMatch,
        sOppFdShield,
        sOwnFdShield,
        sOppBrokenFdShield,
        sOwnBrokenFdShield,
        sQueueSecret,
        sTrigQueueSecret,
        sForeignInter,
        sOppPeekedTarget
      ];

      // Case A: viewerSeat = 'player' (opponent has foreign pendingInteraction + secret queues)
      const statePlayerViews = createDualHumanState('opponent', {
        player: {
          hand: [createCardInstance(fireVanilla, 'player', 'p-visible-hand')],
          deck: [
            createCardInstance(matchingDeckCard, 'player', 'p-d-match-z'),
            createCardInstance(sOwnDeckNonMatch, 'player', 'p-d-secret-nm'),
            createCardInstance(matchingDeckCardA, 'player', 'p-d-match-a')
          ],
          shields: [
            { ...createShieldInstance(sOwnFdShield, 'player', 0), isBroken: false, isFaceUp: false },
            { ...createShieldInstance(sOwnBrokenFdShield, 'player', 1), isBroken: true, isFaceUp: false },
            { ...createShieldInstance(aquaMaster, 'player', 2), isBroken: false, isFaceUp: true }
          ],
          battleZone: [makeInstance(aquaSoldier, 'player', 'p-bz-pub')],
          manaZone: [makeInstance(waterVanilla, 'player', 'p-mz-pub')],
          graveyard: [createCardInstance(lightVanilla, 'player', 'p-gy-pub')]
        },
        opponent: {
          hand: [createCardInstance(sOppHand, 'opponent', 'o-h-secret')],
          deck: [createCardInstance(sOppDeck, 'opponent', 'o-d-secret')],
          shields: [
            { ...createShieldInstance(sOppFdShield, 'opponent', 0), isBroken: false, isFaceUp: false },
            { ...createShieldInstance(sOppBrokenFdShield, 'opponent', 1), isBroken: true, isFaceUp: false },
            { ...createShieldInstance(aquaMaster, 'opponent', 2), isBroken: false, isFaceUp: true }
          ]
        },
        root: {
          pendingInteraction: {
            type: 'ZONE_SELECTION',
            player: 'opponent',
            sourceCardId: sForeignInter.id,
            sourceCardName: sForeignInter.name,
            actionKind: 'PLAYER_DISCARD_FROM_HAND',
            prompt: `Pick ${sForeignInter.name}`,
            options: [{ instanceId: 'x', zone: 'hand', owner: 'opponent', card: sForeignInter }],
            minSelections: 1,
            maxSelections: 1
          },
          pendingInteractionQueue: [
            {
              type: 'SHIELD_TRIGGER_CHOICE',
              player: 'opponent',
              triggers: [{ shieldId: 'sh-q', card: createCardInstance(sQueueSecret, 'opponent', 'sq-1') }]
            }
          ],
          pendingTriggerQueue: [
            {
              type: 'SHIELD_TRIGGER_CHOICE',
              player: 'player',
              triggers: [{ shieldId: 'sh-tq', card: createCardInstance(sTrigQueueSecret, 'player', 'stq-1') }]
            }
          ],
          actionLog: [
            ...peekLogSource.actionLog,
            `opponent searched deck (Crystal Memory) and put ${sOppDeck.name} into hand.`,
            `${fireVanilla.name} revealed 1 shield(s) of opponent: ${sOppFdShield.name}.`,
            `Live and Breathe: opponent searched deck and found no "${sOppHand.name}" (shuffled).`
          ]
        }
      });

      const maskedForPlayer = maskStateForSeat(statePlayerViews, 'player');
      const jsonForPlayer = JSON.stringify(maskedForPlayer);

      for (const secret of hiddenSentinels) {
        assert.equal(jsonForPlayer.includes(secret.id), false, `masked state leaked secret ID ${secret.id}`);
        assert.equal(jsonForPlayer.includes(secret.name), false, `masked state leaked secret name ${secret.name}`);
      }

      // Foreign pendingInteraction replaced by WAITING_FOR_OPPONENT; queues stripped; face-up Aqua Master kept; viewer hand kept
      assert.equal(maskedForPlayer.pendingInteraction?.type, 'WAITING_FOR_OPPONENT');
      assert.equal(maskedForPlayer.pendingInteraction?.player, 'opponent');
      assert.equal(maskedForPlayer.pendingInteractionQueue, undefined);
      assert.equal(maskedForPlayer.pendingTriggerQueue, undefined);
      assert.equal(isNetworkMaskedCard(maskedForPlayer.players.opponent.hand[0].card), true);
      assert.equal(maskedForPlayer.players.player.hand[0].card.id, fireVanilla.id);
      assert.equal(maskedForPlayer.players.player.shields[2].card.id, aquaMaster.id);
      assert.equal(maskedForPlayer.players.opponent.shields[2].card.id, aquaMaster.id);
      assert.equal(isNetworkMaskedCard(maskedForPlayer.players.player.shields[0].card), true);
      assert.equal(isNetworkMaskedCard(maskedForPlayer.players.player.shields[1].card), true);
      assert.equal(isNetworkMaskedCard(maskedForPlayer.players.opponent.shields[0].card), true);
      assert.equal(isNetworkMaskedCard(maskedForPlayer.players.opponent.shields[1].card), true);

      // Case B: player owns DECK_SEARCH + owns Scheming Hands hand peek while opponent hand/decks/shields still masked
      const stateWithOwnPrompts = {
        ...statePlayerViews,
        activePlayer: 'player',
        actionLog: [],
        players: {
          ...statePlayerViews.players,
          opponent: {
            ...statePlayerViews.players.opponent,
            hand: [createCardInstance(sOppHand, 'opponent', 'o-h-secret')]
          }
        },
        pendingInteraction: {
          type: 'DECK_SEARCH',
          player: 'player',
          sourceCardName: 'Crystal Memory',
          filterDescription: 'Any spell',
          validCardInstanceIds: ['p-d-match-z', 'p-d-match-a'],
          destination: 'hand'
        }
      };
      const maskedSearch = maskStateForSeat(stateWithOwnPrompts, 'player');
      // Own deck zone remains masked, while candidateCards contains ONLY valid matching cards canonically sorted
      assert.equal(maskedSearch.players.player.deck.every((c) => isNetworkMaskedCard(c.card)), true);
      assert.deepEqual(
        maskedSearch.pendingInteraction?.candidateCards?.map((c) => c.card.name),
        ['Alpha Legal Match', 'Zebra Legal Match']
      );
      assert.equal(JSON.stringify(maskedSearch).includes(sOwnDeckNonMatch.id), false);
      assert.equal(JSON.stringify(maskedSearch).includes(sOppHand.id), false);
      assert.equal(JSON.stringify(maskedSearch).includes(sOppDeck.id), false);

      // Reverse perspective viewerSeat = 'opponent' sees its own hand & hides player's hand/shields/decks
      const maskedForOpp = maskStateForSeat(stateWithOwnPrompts, 'opponent');
      const jsonForOpp = JSON.stringify(maskedForOpp);
      assert.equal(maskedForOpp.players.opponent.hand[0].card.id, sOppHand.id);
      assert.equal(maskedForOpp.pendingInteraction?.type, 'WAITING_FOR_OPPONENT');
      assert.equal(maskedForOpp.pendingInteraction?.player, 'player');
      assert.equal(jsonForOpp.includes(sOwnFdShield.name), false);
      assert.equal(jsonForOpp.includes(sOwnBrokenFdShield.name), false);
      assert.equal(jsonForOpp.includes(sOppFdShield.name), false);
      assert.equal(jsonForOpp.includes(sOppBrokenFdShield.name), false);
      assert.equal(jsonForOpp.includes(sOppDeck.name), false);
      assert.equal(jsonForOpp.includes(sOwnDeckNonMatch.name), false);
      assert.equal(jsonForOpp.includes('Alpha Legal Match'), false);
      assert.equal(jsonForOpp.includes('Zebra Legal Match'), false);

      // Scheming Hands peek keeps viewer's own opponent-hand-peek options intact while still masking opponent.hand zone
      const schemingState = createDualHumanState('player', {
        opponent: {
          hand: [createCardInstance(sOppHand, 'opponent', 'o-sh-target')]
        },
        root: {
          pendingInteraction: {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: schemingHands.id,
            sourceCardName: schemingHands.name,
            actionKind: 'OPP_DISCARD_FROM_HAND',
            prompt: "Choose a card from your opponent's hand to discard.",
            options: [{ instanceId: 'o-sh-target', zone: 'hand', owner: 'opponent', card: sOppHand }],
            minSelections: 1,
            maxSelections: 1
          }
        }
      });
      const maskedScheming = maskStateForSeat(schemingState, 'player');
      assert.equal(isNetworkMaskedCard(maskedScheming.players.opponent.hand[0].card), true);
      assert.equal(maskedScheming.pendingInteraction?.options[0].card.id, sOppHand.id);

      // Redacted logs remain compatible with duelLogUtils parsers and respect victim vs attacker shield break rules
      registerCardCatalog(buildCardCatalog(allCardsData, setsData));
      try {
        const logsInput = [
          `${tekorax.name}: opponent looked at player's shields [${sOwnFdShield.name}].`,
          `opponent searched deck (Crystal Memory) and put ${sOppDeck.name} into hand.`,
          `${fireVanilla.name} revealed 1 shield(s) of opponent: ${sOppFdShield.name}.`,
          `${fireVanilla.name} revealed 1 shield(s) of player: ${sOwnFdShield.name}.`,
          `Live and Breathe: opponent searched deck and found no "${sOppHand.name}" (shuffled).`,
          'player summoned Bolshack Dragon.'
        ];
        const redactedForPlayer = maskActionLogForSeat(logsInput, 'player');
        assert.equal(redactedForPlayer[2].includes(sOppFdShield.name), false);
        assert.equal(redactedForPlayer[3].includes(sOwnFdShield.name), true, 'Victim seat keeps broken own shield in log');
        const redactedForOpp = maskActionLogForSeat(logsInput, 'opponent');
        assert.equal(redactedForOpp[3].includes(sOwnFdShield.name), false, 'Attacker seat must NOT see broken player shield');
        for (const line of [...redactedForPlayer, ...redactedForOpp]) {
          assert.doesNotThrow(() => classifyLogSeverity(line));
          assert.doesNotThrow(() => parseLogTextWithCards(line));
        }
        assert.equal(redactedForPlayer[5], 'player summoned Bolshack Dragon.');
      } finally {
        clearRegisteredCardCatalogForTest();
      }
    });
  });

  describe('4. Transport & Perspective Parity', () => {
    it('executes a multi-turn 2-human duel cleanly over createLocalHotseatTransport with masking', () => {
      const init = createDualHumanState('player', {
        root: { turn: 2, phase: 'MANA_CHARGE' },
        player: {
          hand: [
            createCardInstance(lightVanilla, 'player', 'p-h1'),
            createCardInstance(laUraGiga, 'player', 'p-h2'),
            createCardInstance(waterVanilla, 'player', 'p-h3')
          ]
        },
        opponent: {
          hand: [
            createCardInstance(fireVanilla, 'opponent', 'o-h1'),
            createCardInstance(fireVanilla, 'opponent', 'o-h2')
          ]
        }
      });

      const transport = createLocalHotseatTransport(init, { maskForViewer: true });
      let notifications = 0;
      const unsub = transport.subscribe(() => {
        notifications += 1;
      });

      assert.equal(transport.localSeat, 'player');
      assert.equal(transport.connectionStatus, 'connected');
      assert.equal(isNetworkMaskedCard(transport.getState().players.opponent.hand[0].card), true);

      transport.dispatch({ type: 'CHARGE_MANA', player: 'player', cardInstanceId: 'p-h1' });
      transport.dispatch({ type: 'PASS_PHASE', player: 'player' });
      transport.dispatch({ type: 'SUMMON_CREATURE', player: 'player', cardInstanceId: 'p-h2' });
      transport.dispatch({ type: 'END_TURN', player: 'player' });

      // After END_TURN, active seat flips to 'opponent' so hotseat localSeat follows opponent!
      assert.equal(transport.localSeat, 'opponent');
      assert.equal(transport.getState().players.opponent.hand[0].card.id, fireVanilla.id);
      assert.equal(isNetworkMaskedCard(transport.getState().players.player.hand[0].card), true);
      assert.equal(transport.getAuthoritativeState().players.player.battleZone.length, 1);

      transport.dispatch({ type: 'CHARGE_MANA', player: 'opponent', cardInstanceId: 'o-h1' });
      transport.dispatch({ type: 'CONCEDE', player: 'opponent' });

      assert.equal(transport.getAuthoritativeState().winner, 'player');
      assert.ok(notifications >= 6);
      unsub();
      transport.destroy();

      // Local AI transport defaults
      const aiTransport = createLocalAiTransport(init);
      assert.equal(aiTransport.localSeat, 'player');
      assert.equal(aiTransport.connectionStatus, 'connected');
      aiTransport.destroy();
    });

    it('flips compilePresentationBeats titles, victory, masked DRAW, Shield Trigger visibility, and buildMatchRecord for opponent perspective', () => {
      // 1. Creature summon + spell cast labels flip when localSeat === 'opponent'
      const prev = createDualHumanState('opponent', {
        opponent: {
          hand: [
            createCardInstance(fireVanilla, 'opponent', 'o-sum'),
            createCardInstance(spiralGate, 'opponent', 'o-sp')
          ],
          manaZone: Array.from({ length: 4 }, (_, i) => makeInstance(fireVanilla, 'opponent', `om-${i}`))
        },
        player: {
          battleZone: [makeInstance(waterVanilla, 'player', 'p-tgt')]
        }
      });

      const afterSummon = step(prev, { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: 'o-sum' });
      const summonBeats = compilePresentationBeats(prev, { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: 'o-sum' }, afterSummon, {
        localSeat: 'opponent'
      });
      assert.equal(summonBeats[0].cutIn?.title, 'CREATURE SUMMONED');

      const summonBeatsPlayerView = compilePresentationBeats(prev, { type: 'SUMMON_CREATURE', player: 'opponent', cardInstanceId: 'o-sum' }, afterSummon, {
        localSeat: 'player'
      });
      assert.equal(summonBeatsPlayerView[0].cutIn?.title, 'OPPONENT SUMMONS');

      const afterSpell = step(afterSummon, {
        type: 'CAST_SPELL',
        player: 'opponent',
        cardInstanceId: 'o-sp',
        targets: ['p-tgt']
      });
      const spellBeats = compilePresentationBeats(
        afterSummon,
        { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: 'o-sp', targets: ['p-tgt'] },
        afterSpell,
        { localSeat: 'opponent' }
      );
      assert.equal(spellBeats[0].cutIn?.title, 'SPELL CAST!');

      // 2. Masked remote DRAW beat still emits DRAW beat
      const preDrawRaw = createDualHumanState('opponent', { root: { turn: 2, phase: 'END' } });
      const postDrawRaw = step(preDrawRaw, { type: 'END_TURN', player: 'opponent' });
      const preDraw = maskStateForSeat(preDrawRaw, 'opponent');
      const postDraw = maskStateForSeat(postDrawRaw, 'opponent');
      const drawBeats = compilePresentationBeats(preDraw, { type: 'END_TURN', player: 'opponent' }, postDraw, {
        localSeat: 'opponent'
      });
      assert.equal(drawBeats.some((b) => b.event.type === 'DRAW' && b.event.actor === 'player'), true);

      // 3. Shield Trigger visibility respects viewer perspective
      const oppStPrompt = createDualHumanState('player', {
        root: {
          phase: 'ATTACK',
          pendingInteraction: {
            type: 'SHIELD_TRIGGER_CHOICE',
            player: 'opponent',
            triggers: [{ shieldId: 'sh-o-1', card: createCardInstance(holyAwe, 'opponent', 'o-ha-c') }]
          }
        }
      });
      const prevAttack = createDualHumanState('player', { root: { phase: 'ATTACK' } });
      const oppViewingOwnTrigger = compilePresentationBeats(
        prevAttack,
        { type: 'DECLARE_ATTACK', player: 'player', attackerInstanceId: 'x', target: { type: 'shield', index: 0 } },
        oppStPrompt,
        { localSeat: 'opponent' }
      );
      const playerViewingOppTrigger = compilePresentationBeats(
        prevAttack,
        { type: 'DECLARE_ATTACK', player: 'player', attackerInstanceId: 'x', target: { type: 'shield', index: 0 } },
        oppStPrompt,
        { localSeat: 'player' }
      );
      assert.equal(oppViewingOwnTrigger.some((b) => b.cutIn?.title === 'SHIELD TRIGGER!'), true);
      assert.equal(playerViewingOppTrigger.some((b) => b.cutIn?.title === 'SHIELD TRIGGER!'), false);

      // 4. Victory title flips properly for localSeat === 'opponent'
      const preWin = createDualHumanState('opponent', {
        root: { phase: 'ATTACK' },
        opponent: {
          battleZone: [makeInstance(fireVanilla, 'opponent', 'o-fin', { summonedTurn: 1 })]
        },
        player: { shields: [] }
      });
      const postWin = step(preWin, {
        type: 'DECLARE_ATTACK',
        player: 'opponent',
        attackerInstanceId: 'o-fin',
        target: { type: 'player' }
      });
      const oppWinBeats = compilePresentationBeats(
        preWin,
        { type: 'DECLARE_ATTACK', player: 'opponent', attackerInstanceId: 'o-fin', target: { type: 'player' } },
        postWin,
        { localSeat: 'opponent' }
      );
      assert.equal(oppWinBeats.some((b) => b.cutIn?.title === 'DUEL VICTORY!'), true);

      const playerLossBeats = compilePresentationBeats(
        preWin,
        { type: 'DECLARE_ATTACK', player: 'opponent', attackerInstanceId: 'o-fin', target: { type: 'player' } },
        postWin,
        { localSeat: 'player' }
      );
      assert.equal(playerLossBeats.some((b) => b.cutIn?.title === 'FINAL BLOW!'), true);

      // 5. buildMatchRecord maps win/loss and shield counts from localSeat === 'opponent'
      const rec = buildMatchRecord(
        {
          turn: 9,
          winner: 'opponent',
          players: {
            player: { shields: [{ isBroken: false }, { isBroken: false }, { isBroken: true }] },
            opponent: { shields: [{ isBroken: false }] }
          }
        },
        'Opponent Self Deck',
        'Remote Player Deck',
        ['log 1'],
        'opponent'
      );
      assert.equal(rec.result, 'win');
      assert.equal(rec.playerShieldsLeft, 1);
      assert.equal(rec.opponentShieldsLeft, 2);
      assert.equal(rec.playerDeckName, 'Opponent Self Deck');
      assert.equal(rec.opponentDeckName, 'Remote Player Deck');
    });
  });
});
