import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getCardCapabilities } from '../cardUtils.ts';
import { getCreatureEffectivePower } from '../continuous.ts';
import {
  getSpellTargetRequirement,
  isUntargetableByOpponent
} from '../targeting.ts';
import {
  bounceCreature,
  destroyCreature,
  sendCreatureToManaZone
} from '../boardRemoval.ts';
import { resolveSpellEffect } from '../spells.ts';
import {
  triggerAttack,
  triggerCIP,
  triggerEndTurn,
  triggerUnblocked
} from '../triggers.ts';
import { declareAttack, declareBlock } from '../combat.ts';
import { resolveTapAbility } from '../tapAbilities.ts';
import { resolveSilentSkill } from '../advancedMechanics.ts';
import { startTurn } from '../turn.ts';

const SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/removalAndBounceSpec.json', import.meta.url), 'utf8')
);

function findCard(name) {
  const exact = CARD_LIST.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!exact) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return exact;
}

const fillerCard = findCard('Immortal Baron, Vorg');
const petrovaCard = findCard('Petrova, Channeler of Suns');
const yulianaCard = findCard('Yuliana, Channeler of Suns');
const baitCardA = findCard('Candy Drop');
const baitCardB = findCard('Deadly Fighter Braid Claw');
const wsAlly1 = findCard('Aqua Trickster');
const wsAlly2 = findCard('Macho Melon');
const mihailCard = findCard('Mihail, Celestial Elemental');
const chiliasCard = findCard('Chilias, the Oracle');
const mightyShouterCard = findCard('Mighty Shouter');

function makeDeck(id, card = fillerCard, count = 40) {
  return {
    id,
    name: id,
    items: [{ card, count }],
    updatedAt: 1700000000000
  };
}

function makeSyntheticCard(overrides = {}) {
  return {
    id: `SYNTH-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Synthetic Subject',
    set: 'SYNTH',
    collectorNumber: '999',
    civilizations: ['Fire'],
    type: 'Creature',
    manaCost: 5,
    manaNumber: 1,
    power: 3500,
    races: ['Human'],
    isShieldTrigger: false,
    isBlocker: false,
    isSlayer: false,
    isSpeedAttacker: false,
    powerAttackerBonus: 0,
    breakerCount: 1,
    rulesText: '',
    isEvolution: false,
    isSurvivor: false,
    isCharger: false,
    isMultiCiv: false,
    ...overrides
  };
}

function makeInstance(card, owner, instanceId, opts = {}) {
  return {
    instanceId,
    card,
    owner,
    isTapped: Boolean(opts.isTapped),
    summonedTurn: opts.summonedTurn ?? 1,
    powerModifier: opts.powerModifier ?? 0,
    ...(opts.evolvedOn ? { evolvedOn: opts.evolvedOn } : {}),
    ...(opts.tempPowerAttackerBonus ? { tempPowerAttackerBonus: opts.tempPowerAttackerBonus } : {}),
    ...(opts.chosenRace ? { chosenRace: opts.chosenRace } : {})
  };
}

function createBaseState(overrides = {}) {
  const state = initializeGame(
    makeDeck('p-deck'),
    makeDeck('o-deck'),
    'player',
    { shuffle: false }
  );
  return {
    ...state,
    turn: 3,
    phase: 'MAIN',
    activePlayer: 'player',
    interactiveHuman: false,
    pendingInteraction: null,
    pendingInteractionQueue: [],
    ...overrides
  };
}

/**
 * Builds a clean synthetic creature satisfying every positive filter constraint of `spec`,
 * with optional overrides for negative filter testing or Petrova untargetability.
 */
function buildCardMatchingFilters(spec, opts = {}) {
  const f = spec.filters;
  let civs = ['Fire'];
  if (f.civilizations && f.civilizations.length > 0) {
    civs = [f.civilizations[0]];
  } else if (f.excludeCivilizations && f.excludeCivilizations.length > 0) {
    const all = ['Light', 'Water', 'Darkness', 'Fire', 'Nature'];
    const allowed = all.find((c) => !f.excludeCivilizations.includes(c)) || 'Fire';
    civs = [allowed];
  }

  let power = 2000;
  if (f.exactPower !== null) power = f.exactPower;
  else if (f.maxPower !== null) power = Math.min(power, f.maxPower);
  else if (f.minPower !== null) power = Math.max(power, f.minPower);
  if (spec.canonicalName === 'heavyweight dragon') power = 2000;
  if (spec.canonicalName === "mechadragon's breath") power = 3000;

  let manaCost = 5;
  if (f.maxCost !== null) manaCost = Math.min(manaCost, f.maxCost);
  if (f.minCost !== null) manaCost = Math.max(manaCost, f.minCost);

  const isEvolution = Boolean(f.mustBeEvolution);
  const type = isEvolution ? 'Evolution Creature' : 'Creature';
  const isBlocker = Boolean(f.mustBeBlocker || spec.timing === 'ON_BLOCKED');
  const races = f.races && f.races.length > 0 ? [...f.races] : ['Human'];

  const rulesParts = [];
  if (isBlocker) {
    rulesParts.push('Blocker (When an opponent\'s creature attacks, you may tap this creature to stop the attack. Then the 2 creatures battle.)');
  }
  if (opts.untargetable) {
    rulesParts.push("Whenever your opponent would choose a creature in the battle zone, he can't choose this one.");
  }

  const baseCard = makeSyntheticCard({
    name: opts.name || `Target Dummy (${spec.canonicalName})`,
    civilizations: opts.civilizations || civs,
    type: opts.type ?? type,
    isEvolution: opts.isEvolution ?? isEvolution,
    power: opts.power ?? power,
    manaCost: opts.manaCost ?? manaCost,
    races: opts.races || races,
    isBlocker: opts.isBlocker ?? isBlocker,
    rulesText: opts.rulesText ?? rulesParts.join('\n'),
    isMultiCiv: (opts.civilizations || civs).length > 1
  });
  return baseCard;
}

function zoneContainsCardId(playerState, destAction, cardId) {
  switch (destAction) {
    case 'DESTROY':
      return playerState.graveyard.some((g) => g.instanceId === cardId || g.card?.id === cardId);
    case 'BOUNCE':
      return playerState.hand.some((h) => h.instanceId === cardId || h.card?.id === cardId);
    case 'SEND_TO_MANA':
      return playerState.manaZone.some((m) => m.instanceId === cardId || m.card?.id === cardId);
    case 'SEND_TO_DECK_TOP':
      return playerState.deck.some((d) => d.instanceId === cardId || d.card?.id === cardId);
    case 'SEND_TO_SHIELDS':
      return playerState.shields.some((s) => !s.isBroken && s.card?.id === cardId);
    case 'DE_EVOLVE':
      return true;
    default:
      return false;
  }
}

function getDestinationArray(playerState, spec) {
  switch (spec.action) {
    case 'DESTROY':
      return playerState.graveyard;
    case 'BOUNCE':
      return playerState.hand;
    case 'SEND_TO_MANA':
      return playerState.manaZone;
    case 'SEND_TO_DECK_TOP':
      return playerState.deck.slice(0, 3);
    case 'SEND_TO_SHIELDS':
      return playerState.shields.filter((s) => !s.isBroken);
    case 'DE_EVOLVE':
      return spec.canonicalName === "pangaea's will" ? playerState.manaZone : playerState.graveyard;
    default:
      return [];
  }
}

/**
 * Sets up source player board/deck and target board for any spec entry, executes the exact mechanic timing,
 * and returns `{ beforeState, afterState, sourceId, targetIds }`.
 */
function runSpecScenario(spec, options = {}) {
  const sourceCard = findCard(spec.canonicalName);
  const f = spec.filters;
  const side =
    options.targetSide ||
    (spec.timing === 'ON_BLOCK' && spec.targetOwner === 'OPPONENT'
      ? 'player'
      : spec.canonicalName === 'evil incarnate'
      ? 'player'
      : spec.targetOwner === 'OPPONENT'
      ? 'opponent'
      : spec.targetOwner === 'SELF'
      ? 'player'
      : spec.targetOwner === 'EITHER'
      ? 'opponent'
      : 'opponent');

  const needTwo =
    spec.canonicalName === 'chains of sacrifice' && options.clauseIndex === 1
      ? true
      : spec.canonicalName === 'miraculous plague'
      ? true
      : spec.canonicalName === 'gigaberos'
      ? true
      : false;

  const targetCount =
    options.targetCount !== undefined
      ? options.targetCount
      : spec.canonicalName === 'chains of sacrifice' && options.clauseIndex === 2
      ? 0
      : needTwo
      ? 2
      : 1;
  const targetOwnerPlayer = side;
  const targetIds = [];
  const oppBZ = [];
  const ownBZ = [];

  for (let i = 0; i < targetCount; i++) {
    const tCard =
      options.customTargetCard ||
      buildCardMatchingFilters(spec, {
        untargetable: Boolean(options.makeTargetUntargetable),
        ...options.targetCardOverrides
      });
    const evolvedOn =
      spec.evolutionHandling === 'TOP_CARD_ONLY' || options.attachEvoStack
        ? [createCardInstance(baitCardA, targetOwnerPlayer)]
        : undefined;
    const isTapped =
      options.isTapped !== undefined
        ? options.isTapped
        : f.tappedState === 'TAPPED'
        ? true
        : f.tappedState === 'UNTAPPED'
        ? false
        : false;
    const tid = `target-${i}`;
    targetIds.push(tid);
    const inst = makeInstance(tCard, targetOwnerPlayer, tid, { isTapped, evolvedOn });
    if (targetOwnerPlayer === 'opponent') oppBZ.push(inst);
    else ownBZ.push(inst);
  }

  let sourceId = 'source-1';
  const base = createBaseState({
    phase:
      spec.timing === 'SILENT_SKILL' || spec.timing === 'START_OF_TURN'
        ? 'START_OF_TURN'
        : spec.timing === 'END_OF_TURN'
        ? 'END_OF_TURN'
        : 'MAIN',
    players: {
      player: {
        ...createBaseState().players.player,
        hand: [
          createCardInstance(findCard('Aqua Hulcus'), 'player'),
          createCardInstance(findCard('Bronze-Arm Tribe'), 'player')
        ],
        manaZone: Array.from({ length: 8 }, (_, idx) => ({
          instanceId: `p-mana-${idx}`,
          card: idx % 2 === 0 ? baitCardA : findCard('Bronze-Arm Tribe'),
          isTapped: false
        })),
        battleZone: ownBZ,
        shields: [
          createShieldInstance(fillerCard, 'p-sh-1'),
          createShieldInstance(fillerCard, 'p-sh-2')
        ],
        shieldsBrokenThisTurn:
          spec.timing === 'TURBO_RUSH'
            ? options.conditionMet === false
              ? []
              : ['other-breaker']
            : []
      },
      opponent: {
        ...createBaseState().players.opponent,
        battleZone: oppBZ,
        shields:
          spec.canonicalName === 'explosive trooper zalmez' && options.conditionMet === false
            ? [
                createShieldInstance(fillerCard, 'o-sh-1'),
                createShieldInstance(fillerCard, 'o-sh-2'),
                createShieldInstance(fillerCard, 'o-sh-3')
              ]
            : [
                createShieldInstance(fillerCard, 'o-sh-1'),
                createShieldInstance(fillerCard, 'o-sh-2')
              ]
      }
    }
  });

  // Extra condition / card-specific environment setups
  if (spec.canonicalName === 'hydro hurricane') {
    base.players.player.battleZone.push(
      makeInstance(findCard('Rayla, Truth Enforcer'), 'player', 'hh-light'),
      makeInstance(findCard('Black Feather, Shadow of Rage'), 'player', 'hh-dark')
    );
  }
  if (spec.canonicalName === 'eldritch poison' && !options.skipSourceBoardSetup && side === 'player' && ownBZ.length > 0) {
    // Ensure a creature in mana zone so Eldritch Poison can recover one if resolved
    base.players.player.manaZone.push({
      instanceId: 'ep-mana-creature',
      card: baitCardA,
      isTapped: false
    });
  }
  if (spec.canonicalName === 'shock hurricane' && ownBZ.length === 0) {
    const sb = makeInstance(baitCardA, 'player', 'sh-own');
    base.players.player.battleZone.push(sb);
    if (options.explicitTargets === undefined && options.useOwnForShock !== false) {
      targetIds.unshift('sh-own');
    }
  }
  if (spec.canonicalName === 'chains of sacrifice' && ownBZ.length === 0) {
    base.players.player.battleZone.push(makeInstance(baitCardA, 'player', 'chains-own'));
  }

  let state = base;
  let explicitTargets = options.explicitTargets !== undefined ? options.explicitTargets : targetIds;

  // Execute according to spec.timing
  if (spec.timing === 'SPELL') {
    if (spec.canonicalName === "mechadragon's breath") {
      explicitTargets = [String(options.mechPower ?? 3000)];
    } else if (spec.canonicalName === 'chains of sacrifice' && options.clauseIndex === 2) {
      explicitTargets = options.explicitTargets ?? []; // clause 2 tests own sacrifice ('chains-own')
    } else if (spec.canonicalName === 'miraculous plague' && oppBZ.length === 1) {
      explicitTargets = [oppBZ[0].instanceId];
    }
    const after = resolveSpellEffect(state, 'player', sourceCard, explicitTargets);
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'CIP' || spec.timing === 'WAVE_STRIKER') {
    if (spec.timing === 'WAVE_STRIKER' && options.conditionMet !== false) {
      state.players.player.battleZone.push(
        makeInstance(wsAlly1, 'player', 'ws-ally-1'),
        makeInstance(wsAlly2, 'player', 'ws-ally-2')
      );
    }
    const selfInst = makeInstance(sourceCard, 'player', sourceId, { isTapped: false });
    if (spec.canonicalName === 'gigaberos' && options.conditionMet === false) {
      // Clear other friendly creatures so Gigaberos must destroy itself
      state.players.player.battleZone = [];
    }
    state.players.player.battleZone.push(selfInst);
    if (spec.excludesSelf === false && spec.targetOwner === 'SELF' && !options.skipDefaultSelfTarget && options.targetCount === 0) {
      // leave self only
    }
    if (spec.canonicalName === 'frantic chieftain' && options.selfOnlyMode) {
      state.players.player.battleZone = [selfInst];
    }
    const passTargets =
      options.explicitTargets !== undefined
        ? options.explicitTargets
        : spec.selectionMode === 'CHOOSE' || spec.selectionMode === 'LOWEST_POWER'
        ? targetIds
        : undefined;
    const after = triggerCIP(state, 'player', selfInst, passTargets);
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'ON_ATTACK' || spec.timing === 'TURBO_RUSH') {
    if (spec.canonicalName === 'marrow ooze, the twister') {
      const ooze = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone.push(ooze);
      if (options.attackCreatureInstead) {
        const weakOpp = makeInstance(makeSyntheticCard({ power: 500 }), 'opponent', 'weak-tapped', { isTapped: true });
        state.players.opponent.battleZone = [weakOpp];
        let afterAtk = declareAttack(state, sourceId, { type: 'creature', instanceId: 'weak-tapped' });
        return { beforeState: state, afterState: afterAtk, sourceId, targetIds: [sourceId] };
      }
      state.players.opponent.battleZone = [];
      let afterAtk = declareAttack(state, sourceId, { type: 'shield', index: 0 });
      if (afterAtk.pendingInteraction?.type === 'BLOCK_DECLARATION') {
        afterAtk = declareBlock(afterAtk, null);
      }
      return { beforeState: state, afterState: afterAtk, sourceId, targetIds: [sourceId] };
    }

    if (spec.canonicalName === 'three-eyed dragonfly' && ownBZ.length === 0 && !options.skipDefaultOwnFodder) {
      const fodder = makeInstance(baitCardA, 'player', 'fodder-1');
      state.players.player.battleZone.push(fodder);
      targetIds.push('fodder-1');
    }

    const attacker = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(attacker);
    if (spec.canonicalName === 'gachack, mechanical doll') {
      if (options.conditionMet === false) {
        state.players.player.shieldsBrokenThisTurn = [];
      }
      const after = triggerUnblocked(state, 'player', attacker, { type: 'shield', index: 0 });
      return { beforeState: state, afterState: after, sourceId, targetIds };
    }
    const after = triggerAttack(
      state,
      'player',
      attacker,
      { type: 'shield', index: 0 }
    );
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'ON_UNBLOCKED') {
    const attacker = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(attacker);
    const after = triggerUnblocked(state, 'player', attacker, { type: 'shield', index: 0 });
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'ON_BLOCKED') {
    const attacker = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(attacker);
    const blocker =
      oppBZ[0] ||
      makeInstance(
        buildCardMatchingFilters(spec, { isBlocker: true }),
        'opponent',
        'blk-1',
        { isTapped: false }
      );
    if (oppBZ.length === 0) state.players.opponent.battleZone.push(blocker);
    let s = declareAttack(state, sourceId, { type: 'shield', index: 0 });
    if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') {
      s = declareBlock(s, blocker.instanceId);
    }
    return { beforeState: state, afterState: s, sourceId, targetIds: [blocker.instanceId] };
  }

  if (spec.timing === 'ON_BLOCK') {
    // Player attacks; Opponent blocks with sourceCard (e.g. Tropic Crawler or Jagraveen)
    const oppBlk = makeInstance(sourceCard, 'opponent', sourceId, { isTapped: false });
    state.players.opponent.battleZone.push(oppBlk);
    const pAttacker =
      ownBZ[0] ||
      makeInstance(makeSyntheticCard({ power: 1000, name: 'Weak Attacker' }), 'player', 'p-att-1');
    if (ownBZ.length === 0) state.players.player.battleZone.push(pAttacker);
    let s = declareAttack(state, pAttacker.instanceId, { type: 'shield', index: 0 });
    if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') {
      s = declareBlock(s, oppBlk.instanceId);
    }
    return {
      beforeState: state,
      afterState: s,
      sourceId,
      targetIds: spec.targetOwner === 'SELF' ? [oppBlk.instanceId] : [pAttacker.instanceId]
    };
  }

  if (spec.timing === 'ON_WIN_BATTLE' || spec.timing === 'AFTER_BATTLE') {
    if (spec.canonicalName === 'vile mulder, wing of the void') {
      const mulder = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone.push(mulder);
      const smallBlocker = makeInstance(
        makeSyntheticCard({
          name: 'Weak Blocker',
          power: 1000,
          isBlocker: true,
          rulesText: 'Blocker (When an opponent\'s creature attacks, you may tap this creature to stop the attack. Then the 2 creatures battle.)'
        }),
        'opponent',
        'weak-blk'
      );
      state.players.opponent.battleZone.push(smallBlocker);
      let s = declareAttack(state, sourceId, { type: 'shield', index: 0 });
      if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') {
        s = declareBlock(s, 'weak-blk');
      }
      return { beforeState: state, afterState: s, sourceId, targetIds: [sourceId] };
    }

    // Creature attacks tapped weaker opponent creature OR blocks weaker player attacker
    const p = sourceCard.power ?? 5000;
    const isOpponentDef = getCardCapabilities(sourceCard).cantAttack;
    if (isOpponentDef) {
      const defSelf = makeInstance(sourceCard, 'opponent', sourceId);
      state.players.opponent.battleZone.push(defSelf);
      const smallAtk = makeInstance(
        makeSyntheticCard({ name: 'Small Attacker', power: Math.max(500, p - 1000) }),
        'player',
        'small-atk'
      );
      state.players.player.battleZone.push(smallAtk);
      let s = declareAttack(state, 'small-atk', { type: 'shield', index: 0 });
      if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') {
        s = declareBlock(s, sourceId);
      }
      return { beforeState: state, afterState: s, sourceId, targetIds: [sourceId] };
    }
    const selfAtk = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(selfAtk);
    const tappedFodder = makeInstance(
      makeSyntheticCard({ name: 'Weak Tapped Creature', power: Math.max(500, p - 1000) }),
      'opponent',
      'weak-tapped',
      { isTapped: true }
    );
    state.players.opponent.battleZone.push(tappedFodder);
    let s = declareAttack(state, sourceId, { type: 'creature', instanceId: 'weak-tapped' });
    if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') {
      s = declareBlock(s, null);
    }
    return { beforeState: state, afterState: s, sourceId, targetIds: [sourceId] };
  }

  if (spec.timing === 'TAP_ABILITY') {
    const tapper = makeInstance(sourceCard, 'player', sourceId, { isTapped: false });
    state.players.player.battleZone.push(tapper);
    if (spec.canonicalName === 'kachua, keeper of the icegate') {
      const dragon = findCard('Bolshack Dragon');
      const dInst = createCardInstance(dragon, 'player');
      state.players.player.deck = [dInst, ...state.players.player.deck];
      let s = resolveTapAbility(state, sourceId);
      const entered = s.players.player.battleZone.find((c) => c.instanceId === dInst.instanceId);
      assert.ok(entered, 'Kachua should put a Dragon from deck into battle zone');
      s = triggerEndTurn(s, 'player');
      return { beforeState: state, afterState: s, sourceId, targetIds: [dInst.instanceId] };
    }
    if (spec.canonicalName === 'battleship mutant') {
      const darkAttacker = makeInstance(
        makeSyntheticCard({ name: 'Dark Attacker', civilizations: ['Darkness'], power: 2000 }),
        'player',
        'bm-dark'
      );
      const weakTarget = makeInstance(
        makeSyntheticCard({ name: 'Weak Tapped', power: 1000 }),
        'opponent',
        'bm-opp',
        { isTapped: true }
      );
      state.players.player.battleZone.push(darkAttacker);
      state.players.opponent.battleZone.push(weakTarget);
      let s = resolveTapAbility(state, sourceId);
      s = declareAttack(s, 'bm-dark', { type: 'creature', instanceId: 'bm-opp' });
      if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') s = declareBlock(s, null);
      return { beforeState: state, afterState: s, sourceId, targetIds: ['bm-dark'] };
    }
    const after = resolveTapAbility(
      state,
      sourceId,
      options.explicitTargets !== undefined ? options.explicitTargets : targetIds
    );
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'SILENT_SKILL') {
    const silent = makeInstance(sourceCard, 'player', sourceId, { isTapped: true });
    state.players.player.battleZone.push(silent);
    const after = resolveSilentSkill(
      state,
      sourceId,
      options.explicitTargets !== undefined ? options.explicitTargets : targetIds
    );
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'END_OF_TURN') {
    const eotCreature = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(eotCreature);
    if (spec.canonicalName === 'hazard hopper' || spec.canonicalName === "hearty cap'n polligon") {
      state.players.player.shieldsBrokenThisTurn =
        options.conditionMet === false ? ['other-ally'] : [sourceId];
    }
    if (
      (spec.canonicalName === 'gnarvash, merchant of blood' ||
        spec.canonicalName === 'lone tear, shadow of solitude' ||
        spec.canonicalName === 'skullcutter, swarm leader') &&
      options.conditionMet === false
    ) {
      state.players.player.battleZone.push(makeInstance(baitCardA, 'player', 'extra-ally'));
    }
    const after = triggerEndTurn(state, 'player');
    return { beforeState: state, afterState: after, sourceId, targetIds: [sourceId] };
  }

  if (spec.timing === 'START_OF_TURN') {
    const stCreature = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(stCreature);
    if (options.targetCount === 0) {
      state.players.player.battleZone = [stCreature];
    }
    const after = startTurn(state);
    return { beforeState: state, afterState: after, sourceId, targetIds: ownBZ.map((c) => c.instanceId) };
  }

  if (spec.timing === 'ON_OTHER_SUMMON') {
    const watcher = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(watcher);
    let enteringCard = baitCardA;
    if (spec.canonicalName === 'azaghast, tyrant of shadows') enteringCard = findCard('Black Feather, Shadow of Rage'); // Ghost
    if (spec.canonicalName === 'scream slicer, shadow of fear') enteringCard = findCard('Bolshack Dragon'); // Armored Dragon
    if (spec.canonicalName === 'zaltan') enteringCard = findCard('Aqua Hulcus'); // wait: Zaltan needs Cyber Virus!
    if (spec.canonicalName === 'zaltan') enteringCard = makeSyntheticCard({ name: 'Cyber Virus Test', races: ['Cyber Virus'], civilizations: ['Water'], power: 2000 });
    if (options.conditionMet === false) {
      enteringCard = makeSyntheticCard({ name: 'Mismatch Entry', races: ['Human'], power: 5000 });
    }
    const entering = makeInstance(enteringCard, 'player', 'entering-1');
    if (!(spec.canonicalName === 'emperor maroll' || spec.canonicalName === 'scout cluster' || spec.canonicalName === 'motorcycle mutant' || spec.canonicalName === 'tyrant worm') || options.conditionMet !== false) {
      state.players.player.battleZone.push(entering);
    }
    const after = triggerCIP(state, 'player', entering, options.explicitTargets);
    return { beforeState: state, afterState: after, sourceId, targetIds: spec.targetOwner === 'SELF' ? [sourceId] : targetIds };
  }

  if (spec.timing === 'ON_EVOLVE') {
    const locust = makeInstance(sourceCard, 'player', sourceId);
    const bait = makeInstance(findCard('La Ura Giga, Sky Guardian'), 'player', 'evo-bait');
    state.players.player.battleZone.push(locust, bait);
    const evoCard = options.conditionMet === false ? baitCardA : findCard('Larba Geer, the Immaculate');
    const evoInst = makeInstance(evoCard, 'player', 'evo-1');
    state.players.player.battleZone.push(evoInst);
    const after = triggerCIP(state, 'player', evoInst);
    return { beforeState: state, afterState: after, sourceId, targetIds: [sourceId] };
  }

  if (spec.timing === 'ON_DESTROY') {
    const onDeath = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(onDeath);
    const after = destroyCreature(state, sourceId);
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  if (spec.timing === 'ON_LEAVE_BZ') {
    const leaver = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(leaver);
    const after = options.leaveByBounce ? bounceCreature(state, sourceId) : destroyCreature(state, sourceId);
    return { beforeState: state, afterState: after, sourceId, targetIds };
  }

  throw new Error(`Unhandled timing in contract harness: ${spec.timing}`);
}

describe('Parameterized Removal & Bounce Spec Contracts (DM-01..DM-12)', () => {
  it('loads 100% of removalAndBounceSpec entries with valid matching card definitions', () => {
    assert.ok(SPECS.length >= 151, `Expected >= 151 spec entries, got ${SPECS.length}`);
    for (const s of SPECS) {
      assert.ok(findCard(s.canonicalName), `Card must exist: ${s.canonicalName}`);
    }
  });

  for (let i = 0; i < SPECS.length; i++) {
    const spec = SPECS[i];
    const label = `[${i + 1}/${SPECS.length}] ${spec.id} ${spec.canonicalName} (${spec.timing} / ${spec.action})`;

    describe(label, () => {
      it('Positive Contract: moves legal targets (including evolvedOn stacks or TOP_CARD_ONLY bait)', () => {
        const clauseIndex = spec.canonicalName === 'chains of sacrifice' && spec.targetOwner === 'SELF' ? 2 : 1;
        // Skip self-only setup if spec targets self-only trigger creature directly
        const selfOnly =
          spec.targetOwner === 'SELF' &&
          !spec.excludesSelf &&
          spec.timing !== 'TAP_ABILITY' &&
          (spec.selectionMode === 'ALL' || spec.timing === 'END_OF_TURN' || spec.timing === 'AFTER_BATTLE' || spec.timing === 'ON_WIN_BATTLE' || spec.timing === 'ON_BLOCK' || spec.timing === 'ON_EVOLVE' || spec.timing === 'ON_OTHER_SUMMON' || (spec.timing === 'ON_ATTACK' && spec.canonicalName === 'marrow ooze, the twister'));

        const res = runSpecScenario(spec, {
          clauseIndex,
          attachEvoStack: !selfOnly && spec.filters.mustBeNonEvolution === false,
          targetCount: selfOnly ? 0 : undefined
        });

        const ownerToCheck =
          spec.targetOwner === 'SELF' ||
          spec.canonicalName === 'evil incarnate' ||
          (spec.timing === 'ON_BLOCK' && spec.targetOwner === 'OPPONENT')
            ? 'player'
            : 'opponent';
        const afterOwner = res.afterState.players[ownerToCheck];
        const destArr = getDestinationArray(afterOwner, spec);

        if (selfOnly) {
          const selfSide = spec.timing === 'ON_BLOCK' ? 'opponent' : 'player';
          assert.equal(
            res.afterState.players[selfSide].battleZone.some((c) => c.instanceId === res.sourceId),
            false,
            `${spec.canonicalName} self-only effect should leave battle zone`
          );
          return;
        }

        if (spec.canonicalName === 'chains of sacrifice' && clauseIndex === 2) {
          assert.equal(
            res.afterState.players.player.battleZone.some((c) => c.instanceId === 'chains-own'),
            false,
            'Chains of Sacrifice clause 2 should destroy own creature'
          );
          return;
        }

        if (spec.canonicalName === 'miraculous plague') {
          if (spec.action === 'BOUNCE') {
            assert.equal(afterOwner.hand.some((c) => c.card.name.includes('Target Dummy')), true, 'Miraculous Plague clause 1 should bounce 1 chosen creature');
          } else {
            assert.equal(afterOwner.graveyard.some((c) => c.card.name.includes('Target Dummy')), true, 'Miraculous Plague clause 2 should destroy remaining chosen creature');
          }
          return;
        }

        const primaryId = res.targetIds[0];
        if (spec.canonicalName === 'kachua, keeper of the icegate') {
          assert.equal(
            res.afterState.players.player.battleZone.some((c) => c.instanceId === primaryId),
            false,
            'Kachua Dragon should be destroyed at EOT'
          );
          assert.ok(
            res.afterState.players.player.graveyard.some((g) => g.instanceId === primaryId),
            'Kachua Dragon should move to graveyard'
          );
          return;
        }

        assert.equal(
          afterOwner.battleZone.some((c) => c.instanceId === primaryId),
          false,
          `${spec.canonicalName} (${spec.action}) must remove target from battleZone`
        );

        if (spec.evolutionHandling === 'TOP_CARD_ONLY') {
          assert.ok(
            afterOwner.battleZone.some((c) => c.card.name === baitCardA.name),
            `${spec.canonicalName} TOP_CARD_ONLY must retain underlying bait in battleZone`
          );
          assert.ok(
            destArr.some((x) => x.instanceId === primaryId),
            `${spec.canonicalName} TOP_CARD_ONLY must put top card in destination zone`
          );
        } else {
          if (spec.action === 'SEND_TO_DECK_TOP') {
            assert.equal(afterOwner.deck[0]?.instanceId, primaryId, 'Corile puts top card on top of deck');
          } else {
            assert.ok(destArr.length > 0, `${spec.canonicalName} must deliver card to ${spec.action} destination`);
          }
          if (!spec.filters.mustBeNonEvolution && spec.canonicalName !== 'battleship mutant') {
            // Confirm bait from evolvedOn stack also left BZ and arrived in destination
            assert.equal(
              afterOwner.battleZone.some((c) => c.card.name === baitCardA.name),
              false,
              `${spec.canonicalName} WHOLE_STACK must not leave evolvedOn bait on BZ`
            );
            const destHasBait =
              spec.action === 'SEND_TO_DECK_TOP'
                ? afterOwner.deck.some((d) => d.card.name === baitCardA.name)
                : destArr.some((x) => x.card?.name === baitCardA.name);
            assert.ok(destHasBait, `${spec.canonicalName} WHOLE_STACK must place evolvedOn bait in destination zone`);
          }
        }
      });

      it('Negative / Filter / Untargetable / Condition Contract', () => {
        const f = spec.filters;
        const pCard = buildCardMatchingFilters(spec, { untargetable: true });

        // 1. Test respectsUntargetable on CHOOSE cards vs ALL / OPPONENT_CHOOSES
        const negTargetSide =
          spec.targetOwner === 'SELF' ||
          spec.canonicalName === 'evil incarnate' ||
          (spec.timing === 'ON_BLOCK' && spec.targetOwner === 'OPPONENT')
            ? 'player'
            : 'opponent';
        if (spec.targetOwner === 'OPPONENT' || spec.targetOwner === 'EITHER') {
          if (spec.respectsUntargetable && spec.timing !== 'ON_BLOCKED') {
            const r = runSpecScenario(spec, {
              makeTargetUntargetable: true,
              explicitTargets: []
            });
            assert.equal(
              r.afterState.players[negTargetSide].battleZone.some((c) => c.instanceId === 'target-0'),
              true,
              `${spec.canonicalName} (respectsUntargetable: true) must NOT remove untargetable opponent creature`
            );
            if (spec.optional && spec.targetOwner === 'EITHER' && spec.canonicalName !== 'shock hurricane') {
              assert.equal(
                r.afterState.players.player.battleZone.filter((c) => c.instanceId === 'own-extra').length,
                0,
                `${spec.canonicalName} optional EITHER must not self-bounce`
              );
            }
          } else if (spec.selectionMode !== 'LOWEST_POWER' && spec.timing !== 'ON_BLOCKED') {
            // Mass wipes and OPPONENT_CHOOSES CAN affect Petrova-protected creature
            const r = runSpecScenario(spec, {
              makeTargetUntargetable: true,
              explicitTargets: spec.selectionMode === 'CHOOSE' ? undefined : []
            });
            if (spec.canonicalName !== 'pouch shell') {
              assert.equal(
                r.afterState.players[negTargetSide].battleZone.some((c) => c.instanceId === 'target-0'),
                false,
                `${spec.canonicalName} (respectsUntargetable: false) CAN affect untargetable creature`
              );
            }
          }
        }

        // 2. Test explicit qualifier violations (never remove illegal creature)
        const negOverrides = {};
        let hasFilterToViolate = false;
        if (f.maxPower !== null) {
          negOverrides.power = f.maxPower + 1000;
          hasFilterToViolate = true;
        } else if (f.exactPower !== null) {
          negOverrides.power = f.exactPower + 1000;
          hasFilterToViolate = true;
        } else if (f.mustBeBlocker) {
          negOverrides.isBlocker = false;
          negOverrides.rulesText = '';
          hasFilterToViolate = true;
        } else if (f.mustBeNonEvolution) {
          negOverrides.type = 'Evolution Creature';
          negOverrides.isEvolution = true;
          hasFilterToViolate = true;
        } else if (f.mustBeEvolution) {
          negOverrides.type = 'Creature';
          negOverrides.isEvolution = false;
          hasFilterToViolate = true;
        } else if (f.civilizations && f.civilizations.length > 0) {
          const all = ['Light', 'Water', 'Darkness', 'Fire', 'Nature'];
          const wrong = all.find((c) => !f.civilizations.includes(c));
          negOverrides.civilizations = [wrong];
          hasFilterToViolate = true;
        } else if (f.excludeCivilizations && f.excludeCivilizations.length > 0) {
          negOverrides.civilizations = [f.excludeCivilizations[0]];
          hasFilterToViolate = true;
        } else if (f.tappedState === 'UNTAPPED') {
          hasFilterToViolate = true;
        } else if (f.tappedState === 'TAPPED') {
          hasFilterToViolate = true;
        }

        if (hasFilterToViolate && spec.canonicalName !== 'kachua, keeper of the icegate' && spec.canonicalName !== 'battleship mutant') {
          const rNeg = runSpecScenario(spec, {
            isTapped: f.tappedState === 'UNTAPPED' ? true : f.tappedState === 'TAPPED' ? false : undefined,
            targetCardOverrides: negOverrides,
            explicitTargets: []
          });
          assert.equal(
            rNeg.afterState.players[negTargetSide].battleZone.some((c) => c.instanceId === 'target-0'),
            true,
            `${spec.canonicalName} must NOT remove creature violating printed filter`
          );
        }

        // 3. Test unmet conditionGate (Wave Striker <2, Turbo Rush no shield break, Zalmez >2 shields, solo EOT, etc.)
        if (
          spec.timing === 'WAVE_STRIKER' ||
          spec.timing === 'TURBO_RUSH' ||
          spec.canonicalName === 'explosive trooper zalmez' ||
          spec.canonicalName === 'hazard hopper' ||
          spec.canonicalName === "hearty cap'n polligon" ||
          spec.canonicalName === 'gnarvash, merchant of blood' ||
          spec.canonicalName === 'lone tear, shadow of solitude' ||
          spec.canonicalName === 'skullcutter, swarm leader' ||
          spec.canonicalName === 'azaghast, tyrant of shadows' ||
          spec.canonicalName === 'scream slicer, shadow of fear' ||
          spec.canonicalName === 'copper locust'
        ) {
          const rCond = runSpecScenario(spec, { conditionMet: false, explicitTargets: [] });
          const checkSide =
            spec.targetOwner === 'SELF' || spec.timing === 'END_OF_TURN' || spec.timing === 'ON_EVOLVE'
              ? 'player'
              : 'opponent';
          const trackedId = spec.targetOwner === 'SELF' ? rCond.sourceId : rCond.targetIds[0];
          assert.equal(
            rCond.afterState.players[checkSide].battleZone.some((c) => c.instanceId === trackedId),
            true,
            `${spec.canonicalName} must NOT fire when conditionGate is unmet`
          );
        }
      });
    });
  }
});

describe('Specific Drift, Tie-Break, Scope, Optionality & Replacement Regressions', () => {
  it('excludesSelf contract: Bombazar spares self, Vorgs Engine & Lumez & Frantic Chieftain hit self', () => {
    // Bombazar
    const bombazar = findCard('Bombazar, Dragon of Destiny');
    const bInst = makeInstance(bombazar, 'player', 'bomb-1');
    const opp6k = makeInstance(makeSyntheticCard({ power: 6000 }), 'opponent', 'opp-6k');
    const sBomb = triggerCIP(
      { ...createBaseState(), players: { player: { ...createBaseState().players.player, battleZone: [bInst] }, opponent: { ...createBaseState().players.opponent, battleZone: [opp6k] } } },
      'player',
      bInst
    );
    assert.ok(sBomb.players.player.battleZone.some((c) => c.instanceId === 'bomb-1'), 'Bombazar must spare itself');
    assert.equal(sBomb.players.opponent.battleZone.length, 0, 'Bombazar destroys other 6000 power creatures');

    // Vorg's Engine (2000 power, Silent Skill) destroys itself too
    const vorgEng = findCard("Vorg's Engine");
    const veInst = makeInstance(vorgEng, 'player', 've-1', { isTapped: true });
    const sVe = resolveSilentSkill(
      { ...createBaseState({ phase: 'START_OF_TURN' }), players: { ...createBaseState().players, player: { ...createBaseState().players.player, battleZone: [veInst] } } },
      've-1'
    );
    assert.equal(sVe.players.player.battleZone.length, 0, "Vorg's Engine does not exclude self (2000 <= 2000)");

    // Frantic Chieftain (cost 2 <= 4) bounces itself when no other <=4 cost ally exists
    const fc = findCard('Frantic Chieftain');
    const fcInst = makeInstance(fc, 'player', 'fc-1');
    const bigAlly = makeInstance(makeSyntheticCard({ manaCost: 5 }), 'player', 'big-5');
    const sFc = triggerCIP(
      { ...createBaseState(), players: { ...createBaseState().players, player: { ...createBaseState().players.player, battleZone: [bigAlly, fcInst] } } },
      'player',
      fcInst
    );
    assert.equal(sFc.players.player.battleZone.some((c) => c.instanceId === 'fc-1'), false, 'Frantic Chieftain bounces self if only <=4 target');
    assert.equal(sFc.players.player.battleZone.some((c) => c.instanceId === 'big-5'), true, 'Cost 5 ally untouched');
  });

  it('Scream Slicer & Punch Trooper Bronks destroy solo lowest Petrova, but cannot choose Petrova on tie', () => {
    const bronks = findCard('Punch Trooper Bronks');
    const screamSlicer = findCard('Scream Slicer, Shadow of Fear');
    const dragon = findCard('Bolshack Dragon');
    const pSolo = makeInstance(petrovaCard, 'opponent', 'opp-petrova'); // base power 3500
    const pTie2 = makeInstance(petrovaCard, 'opponent', 'opp-petrova-2'); // base power 3500
    const highOwn = makeInstance(makeSyntheticCard({ power: 5000 }), 'player', 'own-5k');

    // Solo lowest Petrova (3500): Bronks buffed to 5000 -> Petrova (3500) is uniquely lowest!
    const bBuffed = makeInstance(bronks, 'player', 'bronks-1', { powerModifier: 2000 });
    const sSolo = triggerCIP(
      {
        ...createBaseState(),
        players: {
          player: { ...createBaseState().players.player, battleZone: [bBuffed, highOwn] },
          opponent: { ...createBaseState().players.opponent, battleZone: [pSolo] }
        }
      },
      'player',
      bBuffed
    );
    assert.equal(sSolo.players.opponent.battleZone.length, 0, 'Uniquely lowest Petrova is destroyed without choosing');

    // Tie at 3500: Petrova (3500) + another 3500 opponent creature -> must not choose Petrova
    const oppTie = makeInstance(makeSyntheticCard({ power: 3500 }), 'opponent', 'opp-tie-3500');
    const sTie = triggerCIP(
      {
        ...createBaseState(),
        players: {
          player: { ...createBaseState().players.player, battleZone: [bBuffed, highOwn] },
          opponent: { ...createBaseState().players.opponent, battleZone: [pSolo, oppTie] }
        }
      },
      'player',
      bBuffed
    );
    assert.equal(sTie.players.opponent.battleZone.some((c) => c.instanceId === 'opp-petrova'), true, 'Tied Petrova cannot be chosen');
    assert.equal(sTie.players.opponent.battleZone.some((c) => c.instanceId === 'opp-tie-3500'), false, 'Non-protected tied creature must be destroyed');

    // Scream Slicer on tie between two Petrovas: neither can be chosen, so 0 creatures destroyed
    const ssInst = makeInstance(screamSlicer, 'player', 'ss-1'); // 4000
    const dInst = makeInstance(dragon, 'player', 'drg-1'); // 6000
    const sBothPetrova = triggerCIP(
      {
        ...createBaseState(),
        players: {
          player: { ...createBaseState().players.player, battleZone: [ssInst, dInst] },
          opponent: { ...createBaseState().players.opponent, battleZone: [pSolo, pTie2] }
        }
      },
      'player',
      dInst
    );
    assert.equal(sBothPetrova.players.opponent.battleZone.length, 2, 'Tied Petrovas cannot be chosen');
  });

  it('Volcanic Arrows EITHER scope can legally target caster own <= 6000 creature', () => {
    const arrows = findCard('Volcanic Arrows');
    const ownVorg = makeInstance(fillerCard, 'player', 'own-vorg');
    const req = getSpellTargetRequirement(arrows, {
      ...createBaseState(),
      players: { ...createBaseState().players, player: { ...createBaseState().players.player, battleZone: [ownVorg] } }
    }, 'player');
    assert.ok(req.validTargetIds.includes('own-vorg'), 'Volcanic Arrows targets own <=6000 creature');
    const after = resolveSpellEffect(
      { ...createBaseState(), players: { ...createBaseState().players, player: { ...createBaseState().players.player, battleZone: [ownVorg] } } },
      'player',
      arrows,
      ['own-vorg']
    );
    assert.equal(after.players.player.battleZone.length, 0, 'Volcanic Arrows destroys chosen own creature');
  });

  it('Cloned Spiral has getSpellTargetRequirement (1 + GYs) and Cloned Spiral / Cloned Blade reject invalid targets', () => {
    const clonedSpiral = findCard('Cloned Spiral');
    const clonedBlade = findCard('Cloned Blade');
    const oppPetrova = makeInstance(petrovaCard, 'opponent', 'opp-petrova');
    const oppVorg = makeInstance(fillerCard, 'opponent', 'opp-vorg');
    const oppVorg2 = makeInstance(fillerCard, 'opponent', 'opp-vorg-2');
    const base = createBaseState();
    const state = {
      ...base,
      players: {
        player: {
          ...base.players.player,
          graveyard: [createCardInstance(clonedSpiral, 'player'), createCardInstance(clonedBlade, 'player')]
        },
        opponent: {
          ...base.players.opponent,
          battleZone: [oppPetrova, oppVorg, oppVorg2]
        }
      }
    };
    const spiralReq = getSpellTargetRequirement(clonedSpiral, state, 'player');
    assert.equal(spiralReq.requiresTarget, true, 'Cloned Spiral must require targeting');
    assert.equal(spiralReq.minTargets, 1);
    assert.equal(spiralReq.maxTargets, 2, '1 + 1 graveyard copy -> maxTargets 2');
    assert.equal(spiralReq.validTargetIds.includes('opp-petrova'), false, 'Petrova blocked');
    assert.equal(spiralReq.validTargetIds.includes('opp-vorg'), true);
    assert.equal(spiralReq.validTargetIds.includes('opp-vorg-2'), true);

    assert.throws(() => resolveSpellEffect(state, 'player', clonedSpiral, ['opp-petrova']));
    assert.throws(() => resolveSpellEffect(state, 'player', clonedBlade, ['opp-petrova']));
  });

  it('Zaltan EITHER scope works even when opponent BZ is empty (own creature in BZ)', () => {
    const zaltan = findCard('Zaltan');
    const cyberVirus = makeSyntheticCard({ name: 'Cyber Virus Entry', races: ['Cyber Virus'], civilizations: ['Water'], power: 2000 });
    const cvInst = makeInstance(cyberVirus, 'player', 'cv-1');
    const zInst = makeInstance(zaltan, 'player', 'zaltan-1');
    const base = createBaseState({ interactiveHuman: true });
    const state = {
      ...base,
      players: {
        player: {
          ...base.players.player,
          hand: [createCardInstance(fillerCard, 'player')],
          battleZone: [zInst, cvInst]
        },
        opponent: { ...base.players.opponent, battleZone: [] }
      }
    };
    const afterTrigger = triggerCIP(state, 'player', cvInst);
    assert.equal(afterTrigger.pendingInteraction?.actionKind, 'PLAYER_DISCARD_FROM_HAND', 'Zaltan must offer discard-to-bounce even with 0 opponent creatures');
  });

  it('Aqua Bouncer & King Mazelan (optional: true) never self-bounce when opponent has 0 legal targets', () => {
    for (const name of ['Aqua Bouncer', 'King Mazelan']) {
      const card = findCard(name);
      const inst = makeInstance(card, 'player', 'src-1');
      const base = createBaseState();
      const s = triggerCIP(
        {
          ...base,
          players: {
            player: { ...base.players.player, battleZone: [inst] },
            opponent: { ...base.players.opponent, battleZone: [makeInstance(petrovaCard, 'opponent', 'opp-petrova')] }
          }
        },
        'player',
        inst
      );
      assert.equal(s.players.player.battleZone.length, 1, `${name} must NOT self-bounce when opponent only has Petrova`);
    }
  });

  it('Aeropica ($tap non-optional) bounces friendly creature when opponent has no legal targets', () => {
    const aeropica = findCard('Aeropica');
    const aInst = makeInstance(aeropica, 'player', 'aero-1');
    const ally = makeInstance(baitCardA, 'player', 'ally-1');
    const s = resolveTapAbility(
      {
        ...createBaseState(),
        players: {
          player: { ...createBaseState().players.player, battleZone: [aInst, ally] },
          opponent: { ...createBaseState().players.opponent, battleZone: [makeInstance(petrovaCard, 'opponent', 'opp-petrova')] }
        }
      },
      'aero-1'
    );
    assert.equal(s.players.player.battleZone.length, 1, 'Aeropica tap is not optional; bounces a friendly creature if opponent has 0 legal targets');
  });

  it('Miraculous Plague interactive mode handles 1-creature opponent board identically to sync', () => {
    const plague = findCard('Miraculous Plague');
    const oppVorg = makeInstance(fillerCard, 'opponent', 'opp-vorg');
    const base = createBaseState({ interactiveHuman: true });
    const s = resolveSpellEffect(
      {
        ...base,
        players: {
          ...base.players,
          opponent: { ...base.players.opponent, battleZone: [oppVorg] }
        }
      },
      'player',
      plague
    );
    assert.equal(s.players.opponent.battleZone.length, 0, 'Miraculous Plague must bounce opponent single creature even in interactiveHuman mode');

    // When opponent has 1 creature AND >= 2 mana cards, interactive mode must bounce the creature AND prompt mana split
    const sWithMana = resolveSpellEffect(
      {
        ...base,
        players: {
          ...base.players,
          opponent: {
            ...base.players.opponent,
            battleZone: [oppVorg],
            manaZone: [
              { instanceId: 'om-1', card: baitCardA, isTapped: false },
              { instanceId: 'om-2', card: baitCardB, isTapped: false }
            ]
          }
        }
      },
      'player',
      plague
    );
    assert.equal(sWithMana.players.opponent.battleZone.length, 0, 'Miraculous Plague must bounce single BZ creature before prompting mana split');
    assert.equal(sWithMana.pendingInteraction?.actionKind, 'MIRACULOUS_PLAGUE_OPP_MANA');
  });

  it('Follow-up replacement enforcement: Miraculous Rebirth, Eldritch Poison, Rapid Reincarnation, Transmogrify abort follow-up if destruction replaced', () => {
    // 1. Miraculous Rebirth vs Chilias (leaves BZ -> hand instead of GY!)
    const rebirth = findCard('Miraculous Rebirth');
    const chiliasOpp = makeInstance(chiliasCard, 'opponent', 'opp-chilias');
    const sameCostCreature = findCard('Ballus, Dogfight Enforcer Q'); // cost 4 or find cost-4 creature
    const cost4Card = findCard('Bronze-Arm Tribe'); // cost 3
    const chiliasCostMatch = CARD_LIST.find((c) => c.type === 'Creature' && !c.isEvolution && c.manaCost === chiliasCard.manaCost);
    const base1 = createBaseState();
    const sRebirth = resolveSpellEffect(
      {
        ...base1,
        players: {
          player: { ...base1.players.player, deck: [createCardInstance(chiliasCostMatch, 'player')] },
          opponent: { ...base1.players.opponent, battleZone: [chiliasOpp] }
        }
      },
      'player',
      rebirth,
      ['opp-chilias']
    );
    assert.equal(sRebirth.players.player.battleZone.length, 0, 'Miraculous Rebirth must NOT summon when target went to hand (Chilias) instead of graveyard');

    // 2. Eldritch Poison vs Mihail / Mighty Shouter replacement
    const eldritch = findCard('Eldritch Poison');
    const darkShouter = makeInstance(makeSyntheticCard({ name: 'Dark Replacement', civilizations: ['Darkness'], rulesText: 'When this creature would be destroyed, put it into your mana zone instead.' }), 'player', 'dark-repl');
    const base2 = createBaseState();
    const sEldritch = resolveSpellEffect(
      {
        ...base2,
        players: {
          ...base2.players,
          player: {
            ...base2.players.player,
            battleZone: [darkShouter],
            manaZone: [{ instanceId: 'm-1', card: baitCardA, isTapped: false }]
          }
        }
      },
      'player',
      eldritch,
      ['dark-repl']
    );
    assert.equal(sEldritch.players.player.hand.some((h) => h.instanceId === 'm-1'), false, 'Eldritch Poison must NOT recover from mana if destruction was replaced');

    // 3. Rapid Reincarnation vs Chilias replacement
    const rapid = findCard('Rapid Reincarnation');
    const ownChilias = makeInstance(chiliasCard, 'player', 'own-chilias');
    const handCreature = createCardInstance(findCard('Bronze-Arm Tribe'), 'player');
    const sRapid = resolveSpellEffect(
      {
        ...createBaseState(),
        players: {
          ...createBaseState().players,
          player: {
            ...createBaseState().players.player,
            battleZone: [ownChilias],
            hand: [handCreature],
            manaZone: Array.from({ length: 5 }, (_, k) => ({ instanceId: `m-${k}`, card: baitCardA, isTapped: false }))
          }
        }
      },
      'player',
      rapid,
      ['own-chilias', handCreature.instanceId]
    );
    assert.equal(sRapid.players.player.battleZone.some((c) => c.instanceId === handCreature.instanceId), false, 'Rapid Reincarnation must NOT summon if sacrificed creature went to hand instead of graveyard');

    // 4. Transmogrify vs Mighty Shouter replacement
    const transmog = findCard('Transmogrify');
    const ownShouter = makeInstance(mightyShouterCard, 'player', 'own-shouter');
    const sTransmog = resolveSpellEffect(
      {
        ...createBaseState(),
        players: {
          ...createBaseState().players,
          player: {
            ...createBaseState().players.player,
            battleZone: [ownShouter],
            deck: [createCardInstance(findCard('Bronze-Arm Tribe'), 'player')]
          }
        }
      },
      'player',
      transmog,
      ['own-shouter']
    );
    assert.equal(sTransmog.players.player.battleZone.length, 0, 'Transmogrify must NOT reveal/summon if target went to mana zone instead of graveyard');
  });

  it('Optional interactive prompts exist for Tentacle Cluster (EITHER scope), Shock Trooper Mykee, Metalwing Skyterror, Muramasa', () => {
    const base = createBaseState({ interactiveHuman: true });
    const oppVorg = makeInstance(fillerCard, 'opponent', 'opp-vorg');
    const oppBlocker = makeInstance(findCard('La Ura Giga, Sky Guardian'), 'opponent', 'opp-blocker');
    const ownWeak = makeInstance(makeSyntheticCard({ name: 'Own Weak', power: 1500 }), 'player', 'own-weak');

    // Tentacle Cluster unblocked should offer optional EITHER bounce prompt (minSelections: 0)
    const tc = makeInstance(findCard('Tentacle Cluster'), 'player', 'tc-1');
    const sTc = triggerUnblocked(
      {
        ...base,
        players: {
          player: { ...base.players.player, battleZone: [tc, ownWeak] },
          opponent: { ...base.players.opponent, battleZone: [oppVorg] }
        }
      },
      'player',
      tc,
      { type: 'shield', index: 0 }
    );
    assert.equal(sTc.pendingInteraction?.type, 'ZONE_SELECTION', 'Tentacle Cluster should prompt interactive player');
    assert.equal(sTc.pendingInteraction?.minSelections, 0, 'Tentacle Cluster is optional');
    assert.ok(sTc.pendingInteraction?.options.some((o) => o.instanceId === 'own-weak'), 'Tentacle Cluster must allow EITHER player creature');

    // Shock Trooper Mykee unblocked prompt
    const mykee = makeInstance(findCard('Shock Trooper Mykee'), 'player', 'mykee-1');
    const sMykee = triggerUnblocked(
      { ...base, players: { ...base.players, opponent: { ...base.players.opponent, battleZone: [oppVorg] } } },
      'player',
      mykee,
      { type: 'shield', index: 0 }
    );
    assert.equal(sMykee.pendingInteraction?.type, 'ZONE_SELECTION', 'Shock Trooper Mykee should prompt optional destroy');
    assert.equal(sMykee.pendingInteraction?.minSelections, 0);

    // Metalwing Skyterror & Muramasa attack prompts
    const metalwing = makeInstance(findCard('Metalwing Skyterror'), 'player', 'mw-1');
    const sMw = triggerAttack(
      { ...base, players: { ...base.players, opponent: { ...base.players.opponent, battleZone: [oppBlocker] } } },
      'player',
      metalwing,
      { type: 'shield', index: 0 }
    );
    assert.equal(sMw.pendingInteraction?.type, 'ZONE_SELECTION', 'Metalwing Skyterror should prompt optional blocker destroy');
    assert.equal(sMw.pendingInteraction?.minSelections, 0);

    const muramasa = makeInstance(findCard('Muramasa, Duke of Blades'), 'player', 'mura-1');
    const sMura = triggerAttack(
      { ...base, players: { ...base.players, opponent: { ...base.players.opponent, battleZone: [oppVorg] } } },
      'player',
      muramasa,
      { type: 'shield', index: 0 }
    );
    assert.equal(sMura.pendingInteraction?.type, 'ZONE_SELECTION', 'Muramasa should prompt optional <=2000 destroy');
    assert.equal(sMura.pendingInteraction?.minSelections, 0);
  });

  it('Effective power sorting on Tank Mutant & Miraculous Plague AI choices', () => {
    const tankMutant = findCard('Tank Mutant');
    const oppPetrova = makeInstance(petrovaCard, 'opponent', 'opp-petrova'); // chooses Mecha del Sol
    // Give opponent two creatures: a 1000 base creature buffed by +3000 (=4000 effective) and a 2500 base creature
    const buffedWeak = makeInstance(
      makeSyntheticCard({ name: 'Buffed Base 1000', power: 1000, races: ['Guardian'] }),
      'opponent',
      'opp-buffed',
      { powerModifier: 3000 }
    );
    const realWeak = makeInstance(
      makeSyntheticCard({ name: 'Real Weak 2500', power: 2500, races: ['Human'] }),
      'opponent',
      'opp-real-weak'
    );
    const tmInst = makeInstance(tankMutant, 'player', 'tm-1');
    const sTm = resolveTapAbility(
      {
        ...createBaseState(),
        players: {
          player: { ...createBaseState().players.player, battleZone: [tmInst] },
          opponent: { ...createBaseState().players.opponent, battleZone: [buffedWeak, realWeak] }
        }
      },
      'tm-1'
    );
    assert.equal(
      sTm.players.opponent.battleZone.some((c) => c.instanceId === 'opp-buffed'),
      true,
      'Tank Mutant AI should sacrifice 2500 realWeak rather than 4000-effective buffedWeak'
    );

    const plague = findCard('Miraculous Plague');
    const sPlague = resolveSpellEffect(
      {
        ...createBaseState(),
        players: {
          ...createBaseState().players,
          opponent: { ...createBaseState().players.opponent, battleZone: [buffedWeak, realWeak] }
        }
      },
      'player',
      plague,
      ['opp-buffed', 'opp-real-weak']
    );
    assert.ok(
      sPlague.players.opponent.hand.some((c) => c.instanceId === 'opp-buffed'),
      'Miraculous Plague AI should keep 4000-effective buffedWeak in hand and destroy 2500 realWeak'
    );
  });

  it("Hazard Hopper & Hearty Cap'n Polligon track shields broken per creature (ally breaking a shield does NOT bounce them)", () => {
    const hopper = makeInstance(findCard('Hazard Hopper'), 'player', 'hopper-1');
    const polligon = makeInstance(findCard("Hearty Cap'n Polligon"), 'player', 'polligon-1');
    const allyBreaker = makeInstance(fillerCard, 'player', 'ally-breaker');
    const base = createBaseState();
    const state = {
      ...base,
      players: {
        player: {
          ...base.players.player,
          battleZone: [allyBreaker, hopper, polligon],
          shieldsBrokenThisTurn: []
        },
        opponent: {
          ...base.players.opponent,
          battleZone: [],
          shields: [
            createShieldInstance(fillerCard, 'opp-s1'),
            createShieldInstance(fillerCard, 'opp-s2'),
            createShieldInstance(fillerCard, 'opp-s3')
          ]
        }
      }
    };

    // 1. Ally breaks a shield via combat: Hopper & Polligon MUST NOT bounce at EOT
    let afterAllyAtk = declareAttack(state, 'ally-breaker', { type: 'shield', index: 0 });
    if (afterAllyAtk.pendingInteraction?.type === 'BLOCK_DECLARATION') {
      afterAllyAtk = declareBlock(afterAllyAtk, null);
    }
    assert.deepEqual(afterAllyAtk.players.player.shieldsBrokenThisTurn, ['ally-breaker']);
    const afterAllyEot = triggerEndTurn(afterAllyAtk, 'player');
    assert.equal(afterAllyEot.players.player.battleZone.some((c) => c.instanceId === 'hopper-1'), true);
    assert.equal(afterAllyEot.players.player.battleZone.some((c) => c.instanceId === 'polligon-1'), true);

    // 2. Hazard Hopper itself breaks a shield via combat: ONLY Hopper bounces at EOT, Polligon stays
    let afterHopperAtk = declareAttack(afterAllyAtk, 'hopper-1', { type: 'shield', index: 0 });
    if (afterHopperAtk.pendingInteraction?.type === 'BLOCK_DECLARATION') {
      afterHopperAtk = declareBlock(afterHopperAtk, null);
    }
    assert.deepEqual(afterHopperAtk.players.player.shieldsBrokenThisTurn, ['ally-breaker', 'hopper-1']);
    const afterHopperEot = triggerEndTurn(afterHopperAtk, 'player');
    assert.equal(afterHopperEot.players.player.battleZone.some((c) => c.instanceId === 'hopper-1'), false);
    assert.equal(afterHopperEot.players.player.hand.some((c) => c.instanceId === 'hopper-1'), true);
    assert.equal(afterHopperEot.players.player.battleZone.some((c) => c.instanceId === 'polligon-1'), true);
  });
});
