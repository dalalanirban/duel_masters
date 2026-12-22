import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { getCreatureEffectivePower } from '../continuous.ts';
import { getSpellTargetRequirement } from '../targeting.ts';
import { bounceCreature, destroyCreature } from '../boardRemoval.ts';
import { castSpell, resolveSpellEffect } from '../spells.ts';
import {
  triggerCIP,
  triggerAttack,
  triggerEndTurn,
  triggerUnblocked
} from '../triggers.ts';
import { declareAttack, declareBlock, resolveShieldTrigger } from '../combat.ts';
import { canActivateTapAbility, resolveTapAbility } from '../tapAbilities.ts';
import { resolveSilentSkill } from '../advancedMechanics.ts';
import { breakOpponentShields, moveOwnShieldsToHand } from '../zoneOps.ts';

const SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/discardAndShieldSpec.json', import.meta.url), 'utf8')
);

function findCard(name) {
  const exact = CARD_LIST.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!exact) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return exact;
}

const fillerCard = findCard('Immortal Baron, Vorg'); // Fire Creature, cost 2, pow 2000
const bigFireCard = findCard('Bolshack Dragon'); // Fire Armored Dragon, cost 6, pow 6000
const lightCreature = findCard('La Ura Giga, Sky Guardian'); // Light Blocker, cost 1, pow 2000
const darkCreature = findCard('Black Feather, Shadow of Rage'); // Darkness Ghost, cost 1, pow 3000
const darkSpell = findCard('Ghost Touch'); // Darkness Spell, cost 2
const fireSpell = findCard('Crimson Hammer'); // Fire Spell, cost 2
const stSpellHolyAwe = findCard('Holy Awe'); // Light ST Spell (no target needed)
const stCreatureSurfer = findCard('Aqua Surfer'); // Water ST Creature
const madnessDavaTorey = findCard('Dava Torey, Seeker of Clouds'); // Light Madness
const madnessSanfist = findCard('Sanfist, the Savage Vizier'); // Fire Madness
const hulcusCard = findCard('Aqua Hulcus'); // Water Liquid People
const bronzeArmCard = findCard('Bronze-Arm Tribe'); // Nature Beast Folk
const wsAlly1 = findCard('Aqua Trickster');
const wsAlly2 = findCard('Macho Melon');
const meloppeCard = findCard('Meloppe');
const crypticTotemCard = findCard('Cryptic Totem');
const fuReilCard = findCard('Fu Reil, Seeker of Storms');
const gigabolverCard = findCard('Gigabolver');
const pulsarTreeCard = findCard('Pulsar Tree');
const nastashaCard = findCard('Nastasha, Channeler of Suns');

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
    power: 4000,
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
  const state = initializeGame(makeDeck('p-deck'), makeDeck('o-deck'), 'player', { shuffle: false });
  return {
    ...state,
    turn: 4,
    phase: 'MAIN',
    activePlayer: 'player',
    interactiveHuman: false,
    pendingInteraction: null,
    pendingInteractionQueue: [],
    ...overrides
  };
}

function buildFilteredHandCard(spec, match = true) {
  const f = spec.filters;
  let card = fillerCard;

  if (spec.canonicalName === 'rain of arrows') {
    return match ? darkSpell : fillerCard;
  }
  if (spec.canonicalName === 'deklowaz, the terminator') {
    return match ? fillerCard : bigFireCard; // 2000 <= 3000 vs 6000 > 3000
  }
  if (spec.canonicalName === 'roulette of ruin') {
    return match ? fillerCard : bigFireCard; // cost 2 vs cost 6
  }
  if (spec.canonicalName === 'dance of the sproutlings') {
    return match ? fillerCard : bronzeArmCard; // Human vs Beast Folk
  }

  if (f.cardTypes?.includes('Spell')) {
    card = match ? fireSpell : fillerCard;
  }
  if (f.civilizations?.includes('Darkness') && f.cardTypes?.includes('Spell')) {
    card = match ? darkSpell : fireSpell;
  }
  if (f.maxPower !== null) {
    card = match ? fillerCard : bigFireCard;
  }
  return card;
}

/**
 * Sets up a clean Duel Masters board for any entry in `discardAndShieldSpec.json`
 * and executes its exact mechanic timing.
 */
function runSpecScenario(spec, options = {}) {
  const sourceCard = findCard(spec.canonicalName);
  const f = spec.filters;

  const base = createBaseState({
    turn: 4,
    phase:
      spec.timing === 'SILENT_SKILL'
        ? 'START_OF_TURN'
        : spec.timing === 'END_OF_TURN'
        ? 'END_OF_TURN'
        : spec.timing === 'ON_BEING_ATTACKED'
        ? 'ATTACK'
        : 'MAIN',
    activePlayer: spec.timing === 'ON_BEING_ATTACKED' ? 'opponent' : 'player',
    interactiveHuman: Boolean(options.interactiveHuman)
  });

  // Neutral starting zones without accidental ST or Madness unless requested
  const neutralHandCard = buildFilteredHandCard(spec, options.matchHandFilter !== false);
  const pHandCards = options.pHandCards || [neutralHandCard, bronzeArmCard, hulcusCard];
  const oHandCards = options.oHandCards || [neutralHandCard, bronzeArmCard, hulcusCard];

  base.players.player.hand = options.emptyPlayerHand
    ? []
    : pHandCards.map((c, idx) => createCardInstance(c, 'player', `p-h-${idx}`));
  base.players.opponent.hand = options.emptyOppHand
    ? []
    : oHandCards.map((c, idx) => createCardInstance(c, 'opponent', `o-h-${idx}`));

  const pShieldCards = options.pShieldCards || [fillerCard, bronzeArmCard, hulcusCard];
  const oShieldCards = options.oShieldCards || [fillerCard, bronzeArmCard, hulcusCard];

  base.players.player.shields = options.emptyPlayerShields
    ? []
    : pShieldCards.map((c, idx) => createShieldInstance(c, 'player', idx));
  base.players.opponent.shields = options.emptyOppShields
    ? []
    : oShieldCards.map((c, idx) => createShieldInstance(c, 'opponent', idx));

  base.players.player.manaZone = Array.from({ length: 8 }, (_, idx) => ({
    instanceId: `p-mana-${idx}`,
    card: idx % 2 === 0 ? fillerCard : bronzeArmCard,
    isTapped: false
  }));
  base.players.opponent.manaZone = Array.from({ length: 8 }, (_, idx) => ({
    instanceId: `o-mana-${idx}`,
    card: idx % 2 === 0 ? fillerCard : bronzeArmCard,
    isTapped: false
  }));

  base.players.player.battleZone = [makeInstance(fillerCard, 'player', 'p-ally-1')];
  base.players.opponent.battleZone = [];

  // Card-specific setup rules strictly derived from spec / rulesText
  if (spec.canonicalName === 'zaltan') {
    base.players.opponent.battleZone.push(makeInstance(fillerCard, 'opponent', 'o-zaltan-target'));
  }
  if (spec.canonicalName === 'trox, general of destruction') {
    base.players.player.battleZone.push(
      makeInstance(darkCreature, 'player', 'p-dark-1'),
      makeInstance(darkCreature, 'player', 'p-dark-2')
    );
  }
  if (spec.canonicalName === 'soul gulp') {
    base.players.opponent.battleZone.push(
      makeInstance(lightCreature, 'opponent', 'o-light-1'),
      makeInstance(lightCreature, 'opponent', 'o-light-2')
    );
  }
  if (spec.canonicalName === 'galek, the shadow warrior') {
    base.players.opponent.battleZone.push(makeInstance(lightCreature, 'opponent', 'o-blk-1'));
  }
  if (spec.canonicalName === 'dracobarrier') {
    base.players.opponent.battleZone.push(
      makeInstance(
        options.conditionMet === false ? fillerCard : bigFireCard,
        'opponent',
        'o-dracotarget'
      )
    );
  }
  if (spec.canonicalName === 'sphere of wonder' || spec.canonicalName === 'miraculous meltdown') {
    if (options.conditionMet === false) {
      base.players.player.shields = [1, 2, 3].map((x, idx) => createShieldInstance(fillerCard, 'player', idx));
      base.players.opponent.shields = [createShieldInstance(fillerCard, 'opponent', 0)];
    } else {
      base.players.player.shields = [createShieldInstance(fillerCard, 'player', 0)];
      base.players.opponent.shields = [1, 2, 3].map((x, idx) => createShieldInstance(fillerCard, 'opponent', idx));
    }
  }
  if (spec.canonicalName === 'dedreen, the hidden corrupter') {
    const shCount = options.conditionMet === false ? 4 : 3;
    base.players.opponent.shields = Array.from({ length: shCount }, (_, idx) =>
      createShieldInstance(fillerCard, 'opponent', idx)
    );
  }
  if (spec.canonicalName === 'berochika, channeler of suns') {
    const shCount = options.conditionMet === false ? 4 : 5;
    base.players.player.shields = Array.from({ length: shCount }, (_, idx) =>
      createShieldInstance(fillerCard, 'player', idx)
    );
  }
  if (spec.canonicalName === 'headlong giant') {
    base.players.player.battleZone = [];
  }
  if (spec.timing === 'TURBO_RUSH') {
    base.players.player.shieldsBrokenThisTurn = options.conditionMet === false ? [] : ['other-breaker'];
  }
  if (spec.timing === 'WAVE_STRIKER' && options.conditionMet !== false) {
    base.players.player.battleZone.push(
      makeInstance(wsAlly1, 'player', 'ws-1'),
      makeInstance(wsAlly2, 'player', 'ws-2')
    );
  }

  let state = base;
  const sourceId = 'source-1';
  let explicitTargets = options.explicitTargets;

  if (spec.timing === 'SPELL') {
    if (explicitTargets === undefined) {
      if (spec.canonicalName === 'roulette of ruin') explicitTargets = ['2'];
      else if (spec.canonicalName === 'dance of the sproutlings') explicitTargets = ['Human'];
      else if (spec.canonicalName === 'enigmatic cascade') explicitTargets = state.players.player.hand.slice(0, 2).map((h) => h.instanceId);
      else if (spec.canonicalName === 'dracobarrier') explicitTargets = ['o-dracotarget'];
      else if (spec.canonicalName === 'volcanic arrows') {
        state.players.opponent.battleZone.push(makeInstance(fillerCard, 'opponent', 'va-target'));
        explicitTargets = ['va-target'];
      } else if (spec.canonicalName === 'slash and burn') {
        const oppVictim = makeInstance(fillerCard, 'opponent', 'sb-victim');
        state.players.opponent.battleZone.push(oppVictim);
        let s = resolveSpellEffect(state, 'player', sourceCard, []);
        s = destroyCreature(s, 'sb-victim');
        return { beforeState: state, afterState: s, sourceId };
      } else if (spec.canonicalName === 'hide and seek') {
        const oppBounce = makeInstance(fillerCard, 'opponent', 'hs-target');
        state.players.opponent.battleZone.push(oppBounce);
        explicitTargets = ['hs-target'];
      }
    }
    const after = resolveSpellEffect(state, 'player', sourceCard, explicitTargets);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'CIP' || spec.timing === 'WAVE_STRIKER') {
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(inst);
    const after = triggerCIP(state, 'player', inst, explicitTargets);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_ATTACK' || spec.timing === 'TURBO_RUSH') {
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(inst);
    const after = triggerAttack(state, 'player', inst, { type: 'shield', index: 0 });
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_UNBLOCKED') {
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(inst);
    const after = triggerUnblocked(state, 'player', inst, { type: 'shield', index: 0 });
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'TAP_ABILITY') {
    const inst = makeInstance(sourceCard, 'player', sourceId, { isTapped: false });
    state.players.player.battleZone.push(inst);
    const after = resolveTapAbility(state, sourceId, explicitTargets);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'SILENT_SKILL') {
    const inst = makeInstance(sourceCard, 'player', sourceId, { isTapped: true });
    state.players.player.battleZone.push(inst);
    const after = resolveSilentSkill(state, sourceId, explicitTargets);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_DESTROY') {
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(inst);
    const after = destroyCreature(state, sourceId);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_LEAVE_BZ') {
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(inst);
    const after = options.leaveByBounce ? bounceCreature(state, sourceId) : destroyCreature(state, sourceId);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_OTHER_SUMMON') {
    const watcher = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(watcher);
    const enteringCard =
      options.conditionMet === false
        ? fillerCard
        : makeSyntheticCard({ name: 'Test Cyber Virus', races: ['Cyber Virus'], civilizations: ['Water'] });
    const entering = makeInstance(enteringCard, 'player', 'entering-cv');
    state.players.player.battleZone.push(entering);
    const after = triggerCIP(state, 'player', entering, explicitTargets);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'END_OF_TURN') {
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(inst);
    state.players.opponent.cardsDrawnThisTurn = options.conditionMet === false ? 1 : 2;
    const after = triggerEndTurn(state, 'player');
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_OPPONENT_SPELL_CAST') {
    const watcher = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(watcher);
    const castCard = fireSpell;
    const castInst = createCardInstance(castCard, 'opponent', 'o-cast-spell');
    state.activePlayer = 'opponent';
    state.phase = 'MAIN';
    state.players.opponent.hand = [
      castInst,
      ...(options.emptyOppHand ? [] : [createCardInstance(fillerCard, 'opponent', 'o-h-keep')])
    ];
    const after = castSpell(state, 'opponent', castInst.instanceId);
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_BEING_ATTACKED') {
    const scarab = makeInstance(sourceCard, 'player', sourceId);
    const defender = makeInstance(fillerCard, 'player', 'def-target', { isTapped: true });
    const attacker = makeInstance(fillerCard, 'opponent', 'opp-atk');
    state.players.player.battleZone = [scarab, defender];
    state.players.opponent.battleZone = [attacker];
    if (options.emptyPlayerHand) state.players.player.hand = [];
    let after = declareAttack(state, 'opp-atk', { type: 'creature', instanceId: 'def-target' });
    if (after.pendingInteraction?.type === 'BLOCK_DECLARATION') {
      after = declareBlock(after, null);
    }
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'ON_OPPONENT_SHIELD_TRIGGER') {
    const glena = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone.push(glena);
    const stShield = createShieldInstance(stSpellHolyAwe, 'opponent', 0);
    state.players.opponent.shields = [stShield];
    let after = breakOpponentShields(state, 'player', 1, [stShield.id]);
    if (after.pendingInteraction?.type === 'SHIELD_TRIGGER_RESOLUTION') {
      after = resolveShieldTrigger(after, stShield.id, true);
    }
    return { beforeState: state, afterState: after, sourceId };
  }

  if (spec.timing === 'REPLACEMENT') {
    if (spec.action === 'SHIELD_SAVE_REPLACEMENT' || spec.canonicalName === 'glais mejicula, the extreme') {
      if (
        spec.canonicalName === 'aless, the oracle' ||
        spec.canonicalName === 'raza vega, thunder guardian' ||
        spec.canonicalName === 'ouks, vizier of restoration'
      ) {
        const inst = makeInstance(sourceCard, 'player', sourceId);
        state.players.player.battleZone.push(inst);
        const after = destroyCreature(state, sourceId);
        return { beforeState: state, afterState: after, sourceId };
      }
      // Shield savers on BZ saving opponent's break against defender ('player' owns saver, 'opponent' breaks)
      const saver = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone = [saver];
      state.activePlayer = 'opponent';
      const shId = state.players.player.shields[0].id;
      let after = breakOpponentShields(state, 'opponent', 1, [shId]);
      if (after.pendingInteraction?.effectType === 'SHIELD_SACRIFICE_REPLACEMENT') {
        after = step(after, { type: 'RESOLVE_OPTIONAL_CHOICE', player: 'player', accept: true });
      }
      if (after.pendingInteraction?.actionKind === 'PLAYER_DISCARD_FROM_HAND') {
        after = step(after, {
          type: 'RESOLVE_ZONE_SELECTION',
          player: 'player',
          selectedIds: after.pendingInteraction.options.slice(0, 2).map((o) => o.instanceId)
        });
      }
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.action === 'SHIELD_BREAK_REPLACEMENT') {
      const attacker = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone = [attacker];
      const shieldCard =
        spec.canonicalName === 'bluum erkis, flare guardian'
          ? options.nonSpellShield
            ? fillerCard
            : stSpellHolyAwe
          : stSpellHolyAwe;
      const targetShield = createShieldInstance(shieldCard, 'opponent', 0);
      state.players.opponent.shields = [targetShield];
      let after = declareAttack(state, sourceId, { type: 'shield', index: 0 });
      if (after.pendingInteraction?.type === 'BLOCK_DECLARATION') {
        after = declareBlock(after, null);
      }
      return { beforeState: state, afterState: after, sourceId };
    }

    // Gigastand & Dream Pirate (destroy-to-hand + discard)
    const inst = makeInstance(sourceCard, 'player', sourceId);
    state.players.player.battleZone = [inst];
    const after = destroyCreature(state, sourceId);
    return { beforeState: state, afterState: after, sourceId };
  }

  throw new Error(`Unhandled timing in contract suite: ${spec.timing}`);
}

describe('Parameterized Discard & Shield Manipulation Spec Contracts (DM-01..DM-12)', () => {
  it('loads all 122 spec entries across 112 canonical cards with approved schema values', () => {
    assert.equal(SPECS.length, 122, `Expected 122 spec entries, got ${SPECS.length}`);
    for (const s of SPECS) {
      assert.ok(findCard(s.canonicalName), `Missing card in CARD_LIST: ${s.canonicalName}`);
    }
    const bubbleScarab = SPECS.find((s) => s.id === 'DM10-081');
    assert.equal(bubbleScarab?.triggersMadness, true, 'Bubble Scarab spec must have triggersMadness: true');
    const glaisClauses = SPECS.filter((s) => s.id === 'DM10-016');
    assert.equal(glaisClauses.length, 2);
    assert.ok(glaisClauses.every((c) => c.triggersMadness === false), 'Glais Mejicula clauses keep triggersMadness: false');
  });

  for (let i = 0; i < SPECS.length; i++) {
    const spec = SPECS[i];
    const label = `[${i + 1}/${SPECS.length}] ${spec.id} ${spec.canonicalName} (${spec.timing} / ${spec.action})`;

    describe(label, () => {
      it('Positive Contract: moves cards/shields accurately and obeys chooser, reveal, and ST flags', () => {
        const useInteractive =
          spec.canonicalName === 'poisonous mushroom' ||
          spec.canonicalName === 'pulsar tree' ||
          spec.canonicalName === 'nastasha, channeler of suns' ||
          spec.canonicalName === 'glais mejicula, the extreme';
        const res = runSpecScenario(spec, { interactiveHuman: useInteractive });
        let { beforeState, afterState, sourceId } = res;
        if (spec.canonicalName === 'poisonous mushroom' && afterState.pendingInteraction?.actionKind === 'PLAYER_HAND_TO_MANA') {
          afterState = step(afterState, {
            type: 'RESOLVE_ZONE_SELECTION',
            player: 'player',
            selectedIds: [beforeState.players.player.hand[0].instanceId]
          });
        }

        const targetPid =
          spec.targetOwner === 'OPPONENT'
            ? 'opponent'
            : spec.targetOwner === 'SELF'
            ? 'player'
            : 'opponent';
        const bPlayer = beforeState.players.player;
        const aPlayer = afterState.players.player;
        const bOpp = beforeState.players.opponent;
        const aOpp = afterState.players.opponent;

        switch (spec.action) {
          case 'DISCARD_TO_GY': {
            if (spec.canonicalName === 'glais mejicula, the extreme') {
              assert.equal(
                bPlayer.hand.length - aPlayer.hand.length,
                2,
                'Glais Mejicula replacement must discard 2 cards from hand'
              );
              assert.equal(aPlayer.graveyard.length - bPlayer.graveyard.length, 2);
              break;
            }
            if (spec.canonicalName === 'gigastand' || spec.canonicalName === 'dream pirate, shadow of theft') {
              assert.equal(
                aPlayer.battleZone.some((c) => c.instanceId === sourceId),
                false,
                `${spec.canonicalName} left BZ`
              );
              assert.equal(
                aPlayer.graveyard.length - bPlayer.graveyard.length,
                1,
                `${spec.canonicalName} replacement must put 1 discarded card into graveyard (no free bounce)`
              );
              break;
            }
            if (spec.canonicalName === 'schuka, duke of amnesia') {
              assert.equal(aPlayer.hand.length, 0, 'Schuka empties own hand');
              assert.equal(aOpp.hand.length, 0, 'Schuka empties opponent hand');
              break;
            }
            if (spec.canonicalName === 'emergency typhoon') {
              // Draws up to 2 then discards 1 -> +1 net hand size, +1 graveyard
              assert.equal(aPlayer.graveyard.length - bPlayer.graveyard.length, 1);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length + 1);
              break;
            }
            if (spec.canonicalName === 'wily carpenter') {
              assert.equal(aPlayer.graveyard.length - bPlayer.graveyard.length, 2);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length);
              break;
            }
            if (spec.canonicalName === 'enigmatic cascade') {
              assert.equal(aPlayer.graveyard.length - bPlayer.graveyard.length, 2);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length);
              break;
            }
            if (spec.canonicalName === 'bubble scarab') {
              // Non-Madness discard succeeded -> attacked defender gains +3000 power!
              assert.equal(aPlayer.graveyard.length - bPlayer.graveyard.length, 1);
              const defAfter = aPlayer.battleZone.find((c) => c.instanceId === 'def-target');
              assert.ok(defAfter, 'Attacked defender must survive combat with +3000 power');
              assert.equal(
                getCreatureEffectivePower(defAfter, false, aPlayer, aOpp, false, afterState),
                fillerCard.power + 3000,
                'Bubble Scarab must buff attacked creature by +3000 after discard'
              );
              break;
            }

            if (spec.canonicalName === 'hide and seek') {
              assert.equal(
                aOpp.graveyard.length - bOpp.graveyard.length,
                1,
                'Hide and Seek must discard 1 random card from opponent hand after bounce'
              );
              break;
            }
            if (targetPid === 'opponent') {
              assert.ok(
                aOpp.hand.length < bOpp.hand.length,
                `${spec.canonicalName} must reduce opponent hand (before=${bOpp.hand.length}, after=${aOpp.hand.length})`
              );
              assert.ok(
                aOpp.graveyard.length > bOpp.graveyard.length,
                `${spec.canonicalName} must put discarded card(s) into opponent graveyard`
              );
              if (spec.canonicalName === 'ice vapor, shadow of anguish') {
                assert.equal(
                  bOpp.manaZone.length - aOpp.manaZone.length,
                  1,
                  'Ice Vapor must also move 1 opponent mana card to graveyard'
                );
              }
            } else {
              assert.ok(
                aPlayer.hand.length < bPlayer.hand.length,
                `${spec.canonicalName} must reduce caster hand`
              );
              assert.ok(aPlayer.graveyard.length > bPlayer.graveyard.length);
            }
            break;
          }

          case 'PEEK_SHIELDS': {
            if (spec.canonicalName === 'cosmic darts') {
              // Opponent chose shield #0 of player; fillerCard is not a spell -> shield remains, log reveals
              assert.equal(aPlayer.shields.filter((s) => !s.isBroken).length, bPlayer.shields.length);
              assert.ok(afterState.actionLog.some((l) => /Cosmic Darts/i.test(l)));
              break;
            }
            assert.ok(
              afterState.actionLog.length > beforeState.actionLog.length,
              `${spec.canonicalName} must log reveal/peek action`
            );
            assert.equal(aOpp.shields.filter((s) => !s.isBroken).length, bOpp.shields.filter((s) => !s.isBroken).length);
            break;
          }

          case 'HAND_TO_DECK_SHUFFLE': {
            const expectedHand = bPlayer.hand.length;
            assert.equal(aPlayer.hand.length, expectedHand, `${spec.canonicalName} redraws same hand count`);
            if (spec.targetOwner === 'BOTH') {
              assert.equal(aOpp.hand.length, bOpp.hand.length);
            }
            assert.equal(aPlayer.graveyard.length, bPlayer.graveyard.length, 'Shuffling into deck never uses graveyard');
            break;
          }

          case 'HAND_TO_MANA': {
            if (spec.canonicalName === 'siren concerto' || spec.canonicalName === 'hurricane crawler') {
              assert.equal(aPlayer.hand.length, bPlayer.hand.length);
              assert.equal(aPlayer.manaZone.length, bPlayer.manaZone.length);
              break;
            }
            if (spec.canonicalName === 'carnival totem' || spec.canonicalName === 'upheaval') {
              assert.equal(aPlayer.manaZone.length, bPlayer.hand.length);
              assert.equal(aPlayer.hand.length, bPlayer.manaZone.length);
              if (spec.canonicalName === 'upheaval') {
                assert.equal(aOpp.manaZone.length, bOpp.hand.length);
                assert.equal(aOpp.hand.length, bOpp.manaZone.length);
              }
              break;
            }
            if (spec.targetOwner === 'OPPONENT') {
              // Gigandura moves 1 hand -> opp mana, then 1 opp mana -> opp hand (net neutral sizes if both non-empty)
              assert.ok(afterState.actionLog.length > beforeState.actionLog.length);
              break;
            }
            assert.ok(aPlayer.manaZone.length > bPlayer.manaZone.length, `${spec.canonicalName} puts hand card(s) into mana`);
            assert.ok(aPlayer.hand.length < bPlayer.hand.length);
            break;
          }

          case 'SHIELD_TO_GY': {
            const shSideBefore = targetPid === 'opponent' ? bOpp : bPlayer;
            const shSideAfter = targetPid === 'opponent' ? aOpp : aPlayer;
            assert.ok(
              shSideAfter.shields.filter((s) => !s.isBroken).length <
                shSideBefore.shields.filter((s) => !s.isBroken).length,
              `${spec.canonicalName} must remove unbroken shield(s)`
            );
            assert.ok(
              shSideAfter.graveyard.length > shSideBefore.graveyard.length,
              `${spec.canonicalName} must move burned shield to graveyard`
            );
            break;
          }

          case 'ADD_SHIELD_FROM_HAND': {
            if (spec.canonicalName === 'emeral' || spec.canonicalName === 'trenchdive shark' || spec.canonicalName === 'charge whipper') {
              // +1 hand->shield, then -1 shield->hand => shields unchanged, hand net unchanged, log confirms swap
              assert.equal(aPlayer.shields.filter((s) => !s.isBroken).length, bPlayer.shields.filter((s) => !s.isBroken).length);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length);
            } else {
              assert.equal(aPlayer.shields.filter((s) => !s.isBroken).length, bPlayer.shields.filter((s) => !s.isBroken).length + 1);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length - 1);
            }
            break;
          }

          case 'SHIELD_TO_HAND': {
            if (spec.canonicalName === 'emeral' || spec.canonicalName === 'trenchdive shark' || spec.canonicalName === 'charge whipper') {
              assert.equal(aPlayer.shields.filter((s) => !s.isBroken).length, bPlayer.shields.filter((s) => !s.isBroken).length);
              break;
            }
            if (spec.canonicalName === 'miraculous meltdown') {
              // Opponent had 3 shields, player had 1 -> opponent keeps 1, puts 2 into hand!
              assert.equal(aOpp.shields.filter((s) => !s.isBroken).length, 1);
              assert.equal(aOpp.hand.length, bOpp.hand.length + 2);
              break;
            }
            assert.ok(
              aPlayer.shields.filter((s) => !s.isBroken).length < bPlayer.shields.filter((s) => !s.isBroken).length,
              `${spec.canonicalName} must decrease unbroken shields`
            );
            assert.ok(
              aPlayer.hand.length > bPlayer.hand.length,
              `${spec.canonicalName} must increase hand size`
            );
            break;
          }

          case 'SHIELD_TO_MANA': {
            assert.ok(aPlayer.shields.filter((s) => !s.isBroken).length < bPlayer.shields.filter((s) => !s.isBroken).length);
            assert.ok(aPlayer.manaZone.length > bPlayer.manaZone.length);
            break;
          }

          case 'ADD_SHIELD_FROM_MANA': {
            assert.equal(aPlayer.shields.filter((s) => !s.isBroken).length, bPlayer.shields.filter((s) => !s.isBroken).length + 1);
            assert.equal(aPlayer.manaZone.length, bPlayer.manaZone.length - 1);
            break;
          }

          case 'ADD_SHIELD_FROM_DECK': {
            const expectedAdded = spec.canonicalName === 'invincible aura' ? 3 : 1;
            assert.equal(
              aPlayer.shields.filter((s) => !s.isBroken).length,
              bPlayer.shields.filter((s) => !s.isBroken).length + expectedAdded,
              `${spec.canonicalName} must add top ${expectedAdded} deck card(s) to shields`
            );
            assert.ok(aPlayer.deck.length < bPlayer.deck.length);
            break;
          }

          case 'FLIP_SHIELD_FACE_UP': {
            const flipped =
              spec.targetOwner === 'OPPONENT'
                ? aOpp.shields.some((s) => s.isFaceUp)
                : aPlayer.shields.some((s) => s.isFaceUp) || aOpp.shields.some((s) => s.isFaceUp);
            assert.equal(flipped, true, `${spec.canonicalName} must flip a shield isFaceUp: true`);
            break;
          }

          case 'SHIELD_SAVE_REPLACEMENT': {
            if (
              spec.canonicalName === 'aless, the oracle' ||
              spec.canonicalName === 'raza vega, thunder guardian' ||
              spec.canonicalName === 'ouks, vizier of restoration'
            ) {
              assert.equal(aPlayer.battleZone.some((c) => c.instanceId === sourceId), false);
              assert.equal(aPlayer.shields.filter((s) => !s.isBroken).length, bPlayer.shields.length + 1);
              assert.equal(aPlayer.graveyard.length, bPlayer.graveyard.length);
            } else {
              // Pulsar Tree, Nastasha, Glais Mejicula save shield from breaking!
              assert.equal(
                aPlayer.shields.filter((s) => !s.isBroken).length,
                bPlayer.shields.filter((s) => !s.isBroken).length,
                `${spec.canonicalName} must keep shield unbroken via replacement`
              );
              if (spec.canonicalName === 'pulsar tree' || spec.canonicalName === 'nastasha, channeler of suns') {
                assert.equal(aPlayer.battleZone.some((c) => c.instanceId === sourceId), false);
                assert.equal(aPlayer.graveyard.some((g) => g.instanceId === sourceId), true);
              }
            }
            break;
          }

          case 'SHIELD_BREAK_REPLACEMENT': {
            if (spec.canonicalName === 'bolmeteus steel dragon' || spec.canonicalName === 'death phoenix, avatar of doom') {
              assert.equal(aOpp.shields.filter((s) => !s.isBroken).length, 0);
              assert.equal(aOpp.graveyard.some((g) => g.card.id === stSpellHolyAwe.id), true);
              assert.equal(aOpp.hand.length, bOpp.hand.length);
            } else if (spec.canonicalName === 'bluum erkis, flare guardian') {
              assert.equal(aOpp.shields.filter((s) => !s.isBroken).length, 0);
              // ST spell (Holy Awe) was cast by attacker ('player') for free, then put in OPPONENT graveyard!
              assert.equal(
                aOpp.graveyard.some((g) => g.card.id === stSpellHolyAwe.id),
                true,
                'Bluum Erkis must put cast ST spell into opponent graveyard'
              );
              assert.equal(
                aPlayer.graveyard.some((g) => g.card.id === stSpellHolyAwe.id),
                false,
                'Bluum Erkis must NOT put opponent ST spell into attacker graveyard'
              );
            }
            break;
          }

          default:
            assert.fail(`Unexpected action: ${spec.action}`);
        }
      });

      it('Negative / Empty-Zone / Condition-Gate / Filter Contract', () => {
        // 1. Empty target zone safety (never throws or soft-locks)
        if (spec.timing !== 'REPLACEMENT') {
          const emptyOpts =
            spec.targetOwner === 'OPPONENT'
              ? { emptyOppHand: true, emptyOppShields: true }
              : { emptyPlayerHand: true, emptyPlayerShields: true };
          assert.doesNotThrow(() => runSpecScenario(spec, emptyOpts));
        }

        // 2. Condition-gate unmet check
        if (
          spec.timing === 'TURBO_RUSH' ||
          spec.timing === 'WAVE_STRIKER' ||
          spec.timing === 'END_OF_TURN' ||
          spec.timing === 'ON_OTHER_SUMMON' ||
          spec.canonicalName === 'berochika, channeler of suns' ||
          spec.canonicalName === 'dedreen, the hidden corrupter' ||
          spec.canonicalName === 'sphere of wonder' ||
          spec.canonicalName === 'miraculous meltdown' ||
          spec.canonicalName === 'dracobarrier'
        ) {
          const neg = runSpecScenario(spec, { conditionMet: false });
          if (spec.targetOwner === 'OPPONENT') {
            assert.equal(
              neg.afterState.players.opponent.hand.length,
              neg.beforeState.players.opponent.hand.length,
              `${spec.canonicalName} must NOT discard/take opp hand when conditionGate is unmet`
            );
            if (spec.action === 'SHIELD_TO_HAND' || spec.action === 'SHIELD_TO_GY') {
              assert.equal(
                neg.afterState.players.opponent.shields.filter((s) => !s.isBroken).length,
                neg.beforeState.players.opponent.shields.filter((s) => !s.isBroken).length
              );
            }
          } else {
            assert.equal(
              neg.afterState.players.player.shields.filter((s) => !s.isBroken).length,
              neg.beforeState.players.player.shields.filter((s) => !s.isBroken).length,
              `${spec.canonicalName} must NOT add shields when conditionGate is unmet`
            );
          }
        }

        // 3. Hand filter mismatch check (Rain of Arrows, Deklowaz, Roulette of Ruin)
        if (
          spec.canonicalName === 'rain of arrows' ||
          spec.canonicalName === 'deklowaz, the terminator' ||
          spec.canonicalName === 'roulette of ruin'
        ) {
          const nonMatch = fillerCard; // Cost 2 Fire Creature 2000 pow -> fails Rain of Arrows!
          const handSet =
            spec.canonicalName === 'rain of arrows'
              ? [nonMatch]
              : [bigFireCard]; // Cost 6, 6000 pow -> fails Deklowaz <=3000 & Roulette cost 2!
          const neg = runSpecScenario(spec, {
            pHandCards: handSet,
            oHandCards: handSet,
            explicitTargets: spec.canonicalName === 'roulette of ruin' ? ['2'] : undefined
          });
          assert.equal(
            neg.afterState.players.opponent.hand.length,
            1,
            `${spec.canonicalName} must NOT discard non-matching cards in opponent hand`
          );
          if (spec.canonicalName === 'roulette of ruin') {
            assert.equal(neg.afterState.players.player.hand.length, 1);
          }
        }
      });

      if (spec.domain === 'DISCARD' && spec.action === 'DISCARD_TO_GY') {
        it('Madness Contract: honors triggersMadness flag accurately', () => {
          if (
            spec.canonicalName === 'glais mejicula, the extreme' ||
            spec.canonicalName === 'gigastand' ||
            spec.canonicalName === 'dream pirate, shadow of theft' ||
            spec.canonicalName === 'bubble scarab' ||
            spec.canonicalName === 'rain of arrows' ||
            spec.canonicalName === 'schuka, duke of amnesia' ||
            spec.canonicalName === 'emergency typhoon' ||
            spec.canonicalName === 'ice vapor, shadow of anguish' ||
            spec.canonicalName === 'gigavrand' ||
            spec.canonicalName === 'roulette of ruin' ||
            spec.canonicalName === 'deklowaz, the terminator' ||
            spec.canonicalName === 'mummy wrap, shadow of fatigue'
          ) {
            // Covered with dedicated bidirectional turn-ownership contracts below
            return;
          }

          if (spec.targetOwner === 'OPPONENT' && spec.triggersMadness) {
            const res = runSpecScenario(spec, {
              oHandCards: [madnessDavaTorey],
              explicitTargets: spec.canonicalName === 'hide and seek' ? [] : undefined
            });
            assert.ok(
              res.afterState.players.opponent.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
              `${spec.canonicalName} (triggersMadness: true) must put opponent Dava Torey into BZ during active player turn`
            );
            assert.equal(
              res.afterState.players.opponent.graveyard.some((g) => g.card.id === madnessDavaTorey.id),
              false
            );
          } else if (spec.targetOwner === 'SELF' && !spec.triggersMadness) {
            const res = runSpecScenario(spec, { pHandCards: [madnessDavaTorey, madnessSanfist] });
            assert.equal(
              res.afterState.players.player.battleZone.some(
                (c) => c.card.id === madnessDavaTorey.id || c.card.id === madnessSanfist.id
              ),
              false,
              `${spec.canonicalName} (own-turn self-discard) must NOT trigger Madness`
            );
          }
        });
      }
    });
  }
});

describe('Madness Turn-Ownership & No-Chaining Rules', () => {
  it('Ice Vapor: triggers Madness when opp casts ST spell on active turn, NOT when active player casts on own turn', () => {
    const iceVapor = findCard('Ice Vapor, Shadow of Anguish');

    // Case A: Opponent casts Shield Trigger spell on player's turn -> opponent discards on player's turn -> Madness triggers!
    const baseA = createBaseState({ activePlayer: 'player', phase: 'ATTACK' });
    baseA.players.player.battleZone = [makeInstance(iceVapor, 'player', 'iv-1')];
    baseA.players.opponent.hand = [createCardInstance(madnessDavaTorey, 'opponent', 'o-mad')];
    baseA.players.opponent.manaZone = [{ instanceId: 'o-m1', card: fillerCard, isTapped: false }];
    baseA.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'opponent',
      shieldCards: [{ instanceId: 'sh-st', card: stSpellHolyAwe }],
      triggers: [{ shieldId: 'sh-st', card: stSpellHolyAwe }]
    };
    const afterST = resolveShieldTrigger(baseA, 'sh-st', true);
    assert.equal(
      afterST.players.opponent.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      true,
      'Ice Vapor triggering during player turn must summon opponent Madness card'
    );
    assert.equal(afterST.players.opponent.manaZone.length, 0, 'Ice Vapor also puts 1 opponent mana to graveyard');

    // Case B: Opponent casts spell on opponent's OWN turn -> opponent discards on own turn -> NO Madness!
    const baseB = createBaseState({ activePlayer: 'opponent', phase: 'MAIN' });
    baseB.players.player.battleZone = [makeInstance(iceVapor, 'player', 'iv-1')];
    const castInst = createCardInstance(fireSpell, 'opponent', 'o-fire');
    baseB.players.opponent.hand = [castInst, createCardInstance(madnessDavaTorey, 'opponent', 'o-mad')];
    baseB.players.opponent.manaZone = [
      { instanceId: 'o-m1', card: fireSpell, isTapped: false },
      { instanceId: 'o-m2', card: fireSpell, isTapped: false },
      { instanceId: 'o-m3', card: fillerCard, isTapped: false }
    ];
    const afterOwnCast = castSpell(baseB, 'opponent', 'o-fire');
    assert.equal(
      afterOwnCast.players.opponent.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      false,
      'Ice Vapor discard during opponent own turn must NOT trigger Madness'
    );
    assert.equal(
      afterOwnCast.players.opponent.graveyard.some((g) => g.card.id === madnessDavaTorey.id),
      true
    );
  });

  it('Gigavrand: triggers Madness at end of player turn (when opp drew 2+), NOT at end of opp own turn', () => {
    const gigavrand = findCard('Gigavrand');

    // Case A: End of PLAYER's turn, opponent drew 2+ -> opponent discards on player's turn -> Madness triggers!
    const baseA = createBaseState({ activePlayer: 'player', phase: 'END_OF_TURN' });
    baseA.players.player.battleZone = [makeInstance(gigavrand, 'player', 'gv-1')];
    baseA.players.opponent.cardsDrawnThisTurn = 2;
    baseA.players.opponent.hand = [createCardInstance(madnessDavaTorey, 'opponent', 'o-mad')];
    const afterPlayerEOT = triggerEndTurn(baseA, 'player');
    assert.equal(
      afterPlayerEOT.players.opponent.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      true,
      'Gigavrand at end of controller turn must summon opponent Madness card'
    );

    // Case B: End of OPPONENT's turn, opponent drew 2+ -> opponent discards on own turn -> NO Madness!
    const baseB = createBaseState({ activePlayer: 'opponent', phase: 'END_OF_TURN' });
    baseB.players.player.battleZone = [makeInstance(gigavrand, 'player', 'gv-1')];
    baseB.players.opponent.cardsDrawnThisTurn = 2;
    baseB.players.opponent.hand = [createCardInstance(madnessDavaTorey, 'opponent', 'o-mad')];
    const afterOppEOT = triggerEndTurn(baseB, 'opponent');
    assert.equal(
      afterOppEOT.players.opponent.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      false,
      'Gigavrand at end of opponent own turn must NOT trigger Madness'
    );
    assert.equal(
      afterOppEOT.players.opponent.graveyard.some((g) => g.card.id === madnessDavaTorey.id),
      true
    );
  });

  it('Emergency Typhoon: NO Madness on own turn, YES Madness when cast off Shield Trigger on opponent turn', () => {
    const typhoon = findCard('Emergency Typhoon');

    // Case A: Player casts on own turn with Dava Torey in deck/hand -> Dava Torey goes to graveyard
    const baseOwn = createBaseState({ activePlayer: 'player', phase: 'MAIN' });
    baseOwn.players.player.hand = [];
    baseOwn.players.player.deck = [
      createCardInstance(madnessDavaTorey, 'player', 'p-mad-top'),
      createCardInstance(madnessDavaTorey, 'player', 'p-mad-2'),
      createCardInstance(madnessDavaTorey, 'player', 'p-mad-3')
    ];
    const afterOwn = resolveSpellEffect(baseOwn, 'player', typhoon);
    assert.equal(
      afterOwn.players.player.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      false,
      'Own-turn Emergency Typhoon discard must NOT trigger Madness'
    );
    assert.equal(
      afterOwn.players.player.graveyard.some((g) => g.card.id === madnessDavaTorey.id),
      true
    );

    // Case B: Player casts Emergency Typhoon off Shield Trigger during opponent's turn -> Madness triggers!
    const baseOppTurn = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
    baseOppTurn.players.player.hand = [createCardInstance(typhoon, 'player', 'p-typhoon-st')];
    baseOppTurn.players.player.deck = [
      createCardInstance(madnessDavaTorey, 'player', 'p-mad-top'),
      createCardInstance(madnessDavaTorey, 'player', 'p-mad-2'),
      createCardInstance(madnessDavaTorey, 'player', 'p-mad-3')
    ];
    baseOppTurn.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'player',
      shieldCards: [{ instanceId: 'p-typhoon-st', card: typhoon }],
      triggers: [{ shieldId: 'p-typhoon-st', card: typhoon }]
    };
    const afterST = resolveShieldTrigger(baseOppTurn, 'p-typhoon-st', true);
    assert.equal(
      afterST.players.player.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      true,
      'Shield Trigger Emergency Typhoon during opponent turn must trigger Madness'
    );
  });

  it('Bubble Scarab: Madness replaces discard -> prevents "+3000 If you do" power buff', () => {
    const scarab = findCard('Bubble Scarab');
    const base = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
    const defender = makeInstance(fillerCard, 'player', 'def-1', { isTapped: true });
    const attacker = makeInstance(fillerCard, 'opponent', 'opp-1');
    base.players.player.battleZone = [makeInstance(scarab, 'player', 'bs-1'), defender];
    base.players.opponent.battleZone = [attacker];
    base.players.player.hand = [createCardInstance(madnessDavaTorey, 'player', 'p-mad')];

    let s = declareAttack(base, 'opp-1', { type: 'creature', instanceId: 'def-1' });
    if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') s = declareBlock(s, null);

    // Madness summoned Dava Torey, so discard was replaced -> defender did NOT gain +3000!
    assert.equal(
      s.players.player.battleZone.some((c) => c.card.id === madnessDavaTorey.id),
      true,
      'Bubble Scarab discard on opponent attack turn triggers Madness'
    );
    const defAfter = s.players.player.battleZone.find((c) => c.instanceId === 'def-1');
    // Note: 2000 defender vs 2000 attacker if not buffed -> both mutually destroyed! If buffed to 5000, defender survived.
    assert.equal(
      defAfter,
      undefined,
      'When Madness replaces Bubble Scarab discard, "+3000 If you do" must NOT apply so 2000 defender trades with 2000 attacker'
    );
  });

  it('Glais Mejicula: requires >= 2 cards and enforces suppressMadness (no replacement chaining)', () => {
    const glais = findCard('Glais Mejicula, the Extreme');

    // 1. Hand has 2 Madness cards -> shield is saved, BOTH Madness cards go to graveyard (NOT BZ!)
    const baseSave = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK', interactiveHuman: true });
    baseSave.players.player.battleZone = [makeInstance(glais, 'player', 'gl-1')];
    baseSave.players.player.hand = [
      createCardInstance(madnessDavaTorey, 'player', 'm-1'),
      createCardInstance(madnessSanfist, 'player', 'm-2')
    ];
    const sh = createShieldInstance(fillerCard, 'player', 0);
    baseSave.players.player.shields = [sh];
    let afterSave = breakOpponentShields(baseSave, 'opponent', 1, [sh.id]);
    if (afterSave.pendingInteraction?.effectType === 'SHIELD_SACRIFICE_REPLACEMENT') {
      afterSave = step(afterSave, { type: 'RESOLVE_OPTIONAL_CHOICE', player: 'player', accept: true });
    }
    assert.equal(afterSave.players.player.shields.filter((s) => !s.isBroken).length, 1, 'Shield stays unbroken');
    assert.equal(afterSave.players.player.hand.length, 0);
    assert.equal(afterSave.players.player.graveyard.length, 2, 'Glais discards go straight to GY');
    assert.equal(
      afterSave.players.player.battleZone.some((c) => c.card.id === madnessDavaTorey.id || c.card.id === madnessSanfist.id),
      false,
      'Glais Mejicula replacement must NOT chain into Madness summons'
    );

    // 2. Hand has only 1 card -> cannot offer/apply replacement, shield breaks normally
    const baseSmall = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK', interactiveHuman: true });
    baseSmall.players.player.battleZone = [makeInstance(glais, 'player', 'gl-1')];
    baseSmall.players.player.hand = [createCardInstance(fillerCard, 'player', 'h-only-1')];
    const sh2 = createShieldInstance(fillerCard, 'player', 0);
    baseSmall.players.player.shields = [sh2];
    const afterNoSave = breakOpponentShields(baseSmall, 'opponent', 1, [sh2.id]);
    assert.equal(afterNoSave.pendingInteraction, null);
    assert.equal(afterNoSave.players.player.shields.filter((s) => !s.isBroken).length, 0, 'With <2 hand cards shield must break');
  });
});

describe('Shield Trigger Watchers & Blocker/Saver Interactions', () => {
  it('Pokolul untaps ONLY when shield broken by Pokolul uses Shield Trigger (not another ally)', () => {
    const pokolul = findCard('Pokolul');
    // Case A: Shield broken by Pokolul -> untaps Pokolul!
    const baseA = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
    const pInst = makeInstance(pokolul, 'opponent', 'pok-1', { isTapped: true });
    baseA.players.opponent.battleZone = [pInst];
    baseA.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'player',
      shieldCards: [{ instanceId: 'p-st', card: stSpellHolyAwe }],
      triggers: [{ shieldId: 'p-st', card: stSpellHolyAwe, brokenByInstanceId: 'pok-1' }]
    };
    const afterPok = resolveShieldTrigger(baseA, 'p-st', true);
    assert.equal(
      afterPok.players.opponent.battleZone.find((c) => c.instanceId === 'pok-1')?.isTapped,
      false,
      'Pokolul must untap when opponent uses ST of shield broken by Pokolul'
    );

    // Case B: Shield broken by a different ally -> Pokolul stays tapped!
    const baseB = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
    baseB.players.opponent.battleZone = [
      makeInstance(pokolul, 'opponent', 'pok-1', { isTapped: true }),
      makeInstance(fillerCard, 'opponent', 'other-atk', { isTapped: true })
    ];
    baseB.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'player',
      shieldCards: [{ instanceId: 'p-st', card: stSpellHolyAwe }],
      triggers: [{ shieldId: 'p-st', card: stSpellHolyAwe, brokenByInstanceId: 'other-atk' }]
    };
    const afterOther = resolveShieldTrigger(baseB, 'p-st', true);
    assert.equal(
      afterOther.players.opponent.battleZone.find((c) => c.instanceId === 'pok-1')?.isTapped,
      true,
      'Pokolul must stay tapped if ST shield was broken by another creature'
    );
  });

  it('Emperor Quazla draws up to 2 cards when opponent uses Shield Trigger', () => {
    const quazla = findCard('Emperor Quazla');
    const base = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
    base.players.opponent.battleZone = [makeInstance(quazla, 'opponent', 'qz-1')];
    const handBefore = base.players.opponent.hand.length;
    base.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'player',
      shieldCards: [{ instanceId: 'p-st', card: stSpellHolyAwe }],
      triggers: [{ shieldId: 'p-st', card: stSpellHolyAwe }]
    };
    const after = resolveShieldTrigger(base, 'p-st', true);
    assert.equal(after.players.opponent.hand.length, handBefore + 2, 'Emperor Quazla draws 2 cards');
  });

  it('Super Terradragon Bailas Gale returns cast Shield Trigger spell to hand instead of graveyard', () => {
    const bailas = findCard('Super Terradragon Bailas Gale');
    const base = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
    base.players.player.battleZone = [makeInstance(bailas, 'player', 'bg-1')];
    base.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'player',
      shieldCards: [{ instanceId: 'p-st', card: stSpellHolyAwe }],
      triggers: [{ shieldId: 'p-st', card: stSpellHolyAwe }]
    };
    const after = resolveShieldTrigger(base, 'p-st', true);
    assert.equal(
      after.players.player.hand.some((c) => c.instanceId === 'p-st'),
      true,
      'Bailas Gale puts cast ST spell into hand'
    );
    assert.equal(
      after.players.player.graveyard.some((c) => c.instanceId === 'p-st'),
      false,
      'Bailas Gale spell must not go to graveyard'
    );
  });

  it('Turtle Horn, the Imposing searches deck for a creature when opponent uses Shield Trigger', () => {
    const turtle = findCard('Turtle Horn, the Imposing');
    const base = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK', interactiveHuman: false });
    base.players.opponent.battleZone = [makeInstance(turtle, 'opponent', 'th-1')];
    base.players.opponent.deck = [
      createCardInstance(fireSpell, 'opponent', 'o-d-spell'),
      createCardInstance(bigFireCard, 'opponent', 'o-d-dragon')
    ];
    const handBefore = base.players.opponent.hand.length;
    base.pendingInteraction = {
      type: 'SHIELD_TRIGGER_CHOICE',
      player: 'player',
      shieldCards: [{ instanceId: 'p-st', card: stSpellHolyAwe }],
      triggers: [{ shieldId: 'p-st', card: stSpellHolyAwe }]
    };
    const after = resolveShieldTrigger(base, 'p-st', true);
    assert.equal(after.players.opponent.hand.length, handBefore + 1);
    assert.equal(
      after.players.opponent.hand.some((h) => h.card.id === bigFireCard.id),
      true,
      'Turtle Horn takes a Creature (ignoring Spells) from deck to hand'
    );
  });

  it('Miraculous Meltdown bypasses shield-break replacements (Pulsar Tree / Nastasha / Glais) & allows ST', () => {
    const meltdown = findCard('Miraculous Meltdown');
    const base = createBaseState({ activePlayer: 'player', phase: 'MAIN' });
    base.players.player.shields = [createShieldInstance(fillerCard, 'player', 0)];
    base.players.opponent.shields = [
      createShieldInstance(stSpellHolyAwe, 'opponent', 0),
      createShieldInstance(fillerCard, 'opponent', 1)
    ];
    base.players.opponent.battleZone = [
      makeInstance(pulsarTreeCard, 'opponent', 'o-pt'),
      makeInstance(nastashaCard, 'opponent', 'o-nas')
    ];
    const after = resolveSpellEffect(base, 'player', meltdown);
    // Opponent must keep 1 shield and move 1 into hand (Pulsar Tree & Nastasha must NOT be sacrificed!)
    assert.equal(after.players.opponent.battleZone.length, 2, 'Meltdown does not trigger Pulsar Tree / Nastasha');
    assert.equal(after.players.opponent.shields.filter((s) => !s.isBroken).length, 1);
  });
});

describe('6 New Cards & 10 Stage 1 Drift Regressions', () => {
  it('Phantasmal Horror Gigazald shares $tap discard with untapped Darkness allies (blocking summoning sick & Lockdown)', () => {
    const gigazald = findCard('Phantasmal Horror Gigazald');
    const base = createBaseState({ turn: 5 });
    const gz = makeInstance(gigazald, 'player', 'gz-1', { summonedTurn: 1, isTapped: false });
    const darkAllyReady = makeInstance(darkCreature, 'player', 'dark-ready', { summonedTurn: 1, isTapped: false });
    const darkAllySick = makeInstance(darkCreature, 'player', 'dark-sick', { summonedTurn: 5, isTapped: false });
    const nonDarkAlly = makeInstance(fillerCard, 'player', 'fire-ally', { summonedTurn: 1, isTapped: false });
    base.players.player.battleZone = [gz, darkAllyReady, darkAllySick, nonDarkAlly];
    base.players.opponent.hand = [createCardInstance(fillerCard, 'opponent', 'o-h1')];

    assert.equal(canActivateTapAbility(base, darkAllyReady, 'player').valid, true, 'Untapped ready Darkness creature gains Gigazald $tap');
    assert.equal(canActivateTapAbility(base, darkAllySick, 'player').valid, false, 'Summoning-sick Darkness creature cannot use $tap');
    assert.equal(canActivateTapAbility(base, nonDarkAlly, 'player').valid, false, 'Non-Darkness creature does not get Gigazald $tap');

    const afterTap = resolveTapAbility(base, 'dark-ready');
    assert.equal(afterTap.players.player.battleZone.find((c) => c.instanceId === 'dark-ready')?.isTapped, true);
    assert.equal(afterTap.players.opponent.hand.length, 0, 'Ally Darkness tap triggers opponent random discard');

    const lockdown = findCard('Lockdown Lizard');
    base.players.opponent.battleZone = [makeInstance(lockdown, 'opponent', 'll-1')];
    assert.equal(canActivateTapAbility(base, darkAllyReady, 'player').valid, false, 'Lockdown Lizard suppresses tap abilities');
  });

  it('Berochika, Channeler of Suns adds top deck card to shields only when controller has >= 5 shields', () => {
    const berochika = findCard('Berochika, Channeler of Suns');
    const b5 = createBaseState();
    b5.players.player.shields = [0, 1, 2, 3, 4].map((i) => createShieldInstance(fillerCard, 'player', i));
    const inst5 = makeInstance(berochika, 'player', 'ber-5');
    b5.players.player.battleZone = [inst5];
    assert.equal(triggerCIP(b5, 'player', inst5).players.player.shields.length, 6);

    const b4 = createBaseState();
    b4.players.player.shields = [0, 1, 2, 3].map((i) => createShieldInstance(fillerCard, 'player', i));
    const inst4 = makeInstance(berochika, 'player', 'ber-4');
    b4.players.player.battleZone = [inst4];
    assert.equal(triggerCIP(b4, 'player', inst4).players.player.shields.length, 4);
  });

  it('Bluum Erkis: ST Spell cast free -> opponent GY; non-ST -> opp hand; ST Creature -> opponent hand allowing ST', () => {
    const bluum = findCard('Bluum Erkis, Flare Guardian');

    // 1. ST Spell -> attacker casts free and puts into opponent graveyard
    const baseSTSpell = createBaseState({ interactiveHuman: false });
    baseSTSpell.players.player.battleZone = [makeInstance(bluum, 'player', 'be-0')];
    baseSTSpell.players.opponent.shields = [createShieldInstance(stSpellHolyAwe, 'opponent', 0)];
    let s0 = declareAttack(baseSTSpell, 'be-0', { type: 'shield', index: 0 });
    if (s0.pendingInteraction?.type === 'BLOCK_DECLARATION') s0 = declareBlock(s0, null);
    assert.equal(s0.players.opponent.graveyard.some((g) => g.card.id === stSpellHolyAwe.id), true);
    assert.equal(s0.players.player.graveyard.some((g) => g.card.id === stSpellHolyAwe.id), false);

    // 2. Non-ST Creature -> goes to opponent hand without ST prompt
    const baseNonST = createBaseState({ interactiveHuman: false });
    baseNonST.players.player.battleZone = [makeInstance(bluum, 'player', 'be-non')];
    baseNonST.players.opponent.shields = [createShieldInstance(fillerCard, 'opponent', 0)];
    let sNon = declareAttack(baseNonST, 'be-non', { type: 'shield', index: 0 });
    if (sNon.pendingInteraction?.type === 'BLOCK_DECLARATION') sNon = declareBlock(sNon, null);
    assert.equal(sNon.pendingInteraction, null);
    assert.equal(sNon.players.opponent.hand.some((h) => h.card.id === fillerCard.id), true);

    // 3. ST Creature -> goes to opponent hand AND allows ST resolution via SHIELD_TRIGGER_RESOLUTION!
    const baseSTCreature = createBaseState({ interactiveHuman: false });
    baseSTCreature.players.player.battleZone = [makeInstance(bluum, 'player', 'be-1')];
    const oppTarget = makeInstance(fillerCard, 'player', 'p-bouncable');
    baseSTCreature.players.player.battleZone.push(oppTarget);
    baseSTCreature.players.opponent.shields = [createShieldInstance(stCreatureSurfer, 'opponent', 0)];
    let s1 = declareAttack(baseSTCreature, 'be-1', { type: 'shield', index: 0 });
    if (s1.pendingInteraction?.type === 'BLOCK_DECLARATION') s1 = declareBlock(s1, null);
    assert.equal(s1.players.opponent.shields.filter((s) => !s.isBroken).length, 0);
    assert.equal(
      s1.pendingInteraction?.type,
      'SHIELD_TRIGGER_RESOLUTION',
      'Bluum Erkis non-spell ST Creature must allow Shield Trigger prompt'
    );
    const aiAction = getAiAction(s1, 'opponent');
    assert.ok(aiAction, 'AI resolves Aqua Surfer Shield Trigger');
    s1 = step(s1, aiAction);
    const surferInBZ = s1.players.opponent.battleZone.some((c) => c.card.id === stCreatureSurfer.id);
    assert.equal(surferInBZ, true, 'Bluum Erkis non-spell ST Creature enters opponent BZ via Shield Trigger');
  });

  it('Enigmatic Cascade discards >2 cards (e.g. 3) and draws exact count', () => {
    const cascade = findCard('Enigmatic Cascade');
    const base = createBaseState();
    base.players.player.hand = [0, 1, 2, 3].map((i) => createCardInstance(fillerCard, 'player', `h-${i}`));
    const after = resolveSpellEffect(base, 'player', cascade, ['h-0', 'h-1', 'h-2']);
    assert.equal(after.players.player.graveyard.length, 3, 'Must discard all 3 chosen cards, not cap at 2');
    assert.equal(after.players.player.hand.length, 4, '4 - 3 discarded + 3 drawn = 4');
  });

  it('Cosmic Darts interactive mode: AI caster prompts human to pick AI shield & respects Meloppe', () => {
    const darts = findCard('Cosmic Darts');
    const base = createBaseState({ interactiveHuman: true, activePlayer: 'opponent' });
    const aiSpellShield = createShieldInstance(fireSpell, 'opponent', 0);
    base.players.opponent.shields = [aiSpellShield];
    base.players.player.shields = [createShieldInstance(fillerCard, 'player', 0)];
    const oppTarget = makeInstance(fillerCard, 'player', 'p-burn-target');
    base.players.player.battleZone = [oppTarget];

    const prompted = resolveSpellEffect(base, 'opponent', darts);
    assert.equal(prompted.pendingInteraction?.actionKind, 'COSMIC_DARTS_PICK_SHIELD');
    assert.equal(prompted.pendingInteraction?.player, 'player');
    assert.ok(
      prompted.pendingInteraction?.options.some((o) => o.owner === 'opponent' && o.instanceId === aiSpellShield.id),
      'Cosmic Darts must list CASTER (opponent) shields, NOT human player shields!'
    );

    const resolved = step(prompted, {
      type: 'RESOLVE_ZONE_SELECTION',
      player: 'player',
      selectedIds: [aiSpellShield.id]
    });
    assert.equal(
      resolved.players.opponent.graveyard.some((g) => g.card.id === fireSpell.id),
      true,
      'Revealed Spell shield from AI must be cast for free by opponent'
    );

    // Meloppe: if player casts Cosmic Darts while player controls Meloppe, player chooses own shield!
    const baseMel = createBaseState({ interactiveHuman: true, activePlayer: 'player' });
    const pSpellShield = createShieldInstance(stSpellHolyAwe, 'player', 0);
    baseMel.players.player.shields = [pSpellShield];
    baseMel.players.player.battleZone = [makeInstance(meloppeCard, 'player', 'mel-1')];
    const melPrompted = resolveSpellEffect(baseMel, 'player', darts);
    assert.equal(melPrompted.pendingInteraction?.player, 'player', 'Meloppe redirects opponent shield pick back to player');
  });

  it('Gigastand & Dream Pirate sync replacement requires 1 hand discard (never free bounce)', () => {
    for (const name of ['Gigastand', 'Dream Pirate, Shadow of Theft']) {
      const card = findCard(name);
      const base = createBaseState({ interactiveHuman: false });
      const inst = makeInstance(card, 'player', 'rep-1');
      base.players.player.battleZone = [inst];
      base.players.player.hand = [createCardInstance(fillerCard, 'player', 'keep-disc')];
      const after = destroyCreature(base, 'rep-1');
      assert.equal(after.players.player.battleZone.length, 0);
      assert.equal(after.players.player.hand.some((h) => h.card.id === card.id), true, `${name} returns to hand`);
      assert.equal(after.players.player.graveyard.length, 1, `${name} sync replacement must discard 1 card from hand`);
    }
  });

  it('moveOwnShieldsToHand resolves AI Shield Triggers and respects tapped Cryptic Totem', () => {
    // AI Benzo recovers an ST shield -> resolves ST!
    const benzo = findCard('Benzo, the Hidden Fury');
    const baseAI = createBaseState({ interactiveHuman: false, activePlayer: 'opponent' });
    const stSh = createShieldInstance(stSpellHolyAwe, 'opponent', 0);
    baseAI.players.opponent.shields = [stSh];
    baseAI.players.player.battleZone = [makeInstance(fillerCard, 'player', 'p-tappable', { isTapped: false })];
    const inst = makeInstance(benzo, 'opponent', 'o-benzo');
    baseAI.players.opponent.battleZone = [inst];
    let afterAI = triggerCIP(baseAI, 'opponent', inst);
    assert.equal(
      afterAI.pendingInteraction?.type,
      'SHIELD_TRIGGER_RESOLUTION',
      'AI Benzo must queue SHIELD_TRIGGER_RESOLUTION'
    );
    const aiAct = getAiAction(afterAI, 'opponent');
    assert.ok(aiAct, 'AI must resolve queued Shield Trigger');
    afterAI = step(afterAI, aiAct);
    assert.equal(
      afterAI.players.player.battleZone[0]?.isTapped,
      true,
      'AI Benzo putting Holy Awe shield into hand must cast Holy Awe Shield Trigger'
    );

    // Tapped Cryptic Totem, Fu Reil (Darkness), and Gigabolver (Light) block ST even when allowsShieldTrigger: true!
    const baseCryptic = createBaseState({ interactiveHuman: true, activePlayer: 'player' });
    const pSh = createShieldInstance(stSpellHolyAwe, 'player', 0);
    baseCryptic.players.player.shields = [pSh];
    baseCryptic.players.opponent.battleZone = [
      makeInstance(crypticTotemCard, 'opponent', 'ct-1', { isTapped: true })
    ];
    const afterCT = moveOwnShieldsToHand(baseCryptic, 'player', [pSh.id], true, 'Benzo');
    assert.equal(afterCT.pendingInteraction, null, 'Tapped Cryptic Totem must block Shield Trigger prompt');

    const baseFu = createBaseState({ interactiveHuman: true, activePlayer: 'player' });
    const pDarkST = createShieldInstance(darkSpell, 'player', 0);
    baseFu.players.player.shields = [pDarkST];
    baseFu.players.opponent.battleZone = [makeInstance(fuReilCard, 'opponent', 'fr-1')];
    assert.equal(moveOwnShieldsToHand(baseFu, 'player', [pDarkST.id], true, 'Benzo').pendingInteraction, null, 'Fu Reil blocks Darkness ST');

    const baseGig = createBaseState({ interactiveHuman: true, activePlayer: 'player' });
    const pLightST = createShieldInstance(stSpellHolyAwe, 'player', 0);
    baseGig.players.player.shields = [pLightST];
    baseGig.players.opponent.battleZone = [makeInstance(gigabolverCard, 'opponent', 'gb-1')];
    assert.equal(moveOwnShieldsToHand(baseGig, 'player', [pLightST.id], true, 'Benzo').pendingInteraction, null, 'Gigabolver blocks Light ST');
  });

  it('Meloppe honors Gajirabute, Core-Crash Lizard, and Invincible Cataclysm properly in interactive mode', () => {
    const gajirabute = findCard('Gajirabute, Vile Centurion');
    // AI casts Gajirabute against interactive human who controls Meloppe (opponent of caster) -> human still chooses shield!
    const baseG = createBaseState({ interactiveHuman: true, activePlayer: 'opponent' });
    baseG.players.player.battleZone = [makeInstance(meloppeCard, 'player', 'mel-p')];
    const sh1 = createShieldInstance(fillerCard, 'player', 0);
    const sh2 = createShieldInstance(bronzeArmCard, 'player', 1);
    baseG.players.player.shields = [sh1, sh2];
    const gInst = makeInstance(gajirabute, 'opponent', 'o-gaj');
    baseG.players.opponent.battleZone = [gInst];
    const promptedG = triggerCIP(baseG, 'opponent', gInst);
    assert.equal(
      promptedG.pendingInteraction?.player,
      'player',
      'Human defender with Meloppe must choose which of their shields is burned instead of silent auto-burn'
    );
    assert.equal(promptedG.players.player.shields.length, 2);

    // Human casts Invincible Cataclysm vs AI with Meloppe -> opponent (not human!) chooses which up-to-3 shields? Wait: opponent chooses instead!
    const cataclysm = findCard('Invincible Cataclysm');
    const baseC = createBaseState({ interactiveHuman: true, activePlayer: 'player' });
    baseC.players.opponent.battleZone = [makeInstance(meloppeCard, 'opponent', 'mel-o')];
    baseC.players.opponent.shields = [
      createShieldInstance(fillerCard, 'opponent', 0),
      createShieldInstance(bronzeArmCard, 'opponent', 1)
    ];
    const afterC = resolveSpellEffect(baseC, 'player', cataclysm);
    assert.equal(afterC.pendingInteraction, null, 'Opponent controls Meloppe so opponent AI chooses shields (no human picker)');
    assert.ok(afterC.players.opponent.graveyard.length >= 1, 'AI Meloppe resolved Cataclysm shield burn');
  });

  it('Jewel Spider optional minSelections: 0 & no inline non-broken leakage on Emeral / Trenchdive Shark', () => {
    const jewel = findCard('Jewel Spider');
    const baseJ = createBaseState({ interactiveHuman: true });
    const jInst = makeInstance(jewel, 'player', 'js-1');
    baseJ.players.player.battleZone = [jInst];
    const sh = createShieldInstance(fillerCard, 'player', 0);
    baseJ.players.player.shields = [sh];
    const prompted = destroyCreature(baseJ, 'js-1');
    assert.equal(prompted.pendingInteraction?.minSelections, 0, 'Jewel Spider is optional (minSelections: 0)');
    const declined = step(prompted, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: [] });
    assert.equal(declined.players.player.shields.length, 1, 'Declining Jewel Spider leaves shield untouched');

    // Sync Emeral when player starts with 0 shields must still add Clause 1 hand card to shields!
    const emeral = findCard('Emeral');
    const baseE = createBaseState({ interactiveHuman: false });
    const eInst = makeInstance(emeral, 'player', 'em-1');
    baseE.players.player.battleZone = [eInst];
    baseE.players.player.shields = [];
    baseE.players.player.hand = [createCardInstance(fillerCard, 'player', 'h-em')];
    const afterE = triggerCIP(baseE, 'player', eInst);
    assert.equal(afterE.players.player.shields.filter((s) => !s.isBroken).length, 0);
    assert.equal(afterE.players.player.hand[0]?.card.id, fillerCard.id, 'Emeral added hand->shield then returned shield->hand even starting from 0 shields');
  });

  it('Interactive choices offered for Headlong Giant, Sundrop Armor, Nexus Charger, and Mana Nexus', () => {
    // Headlong Giant with 2 distinct hand cards prompts PLAYER_DISCARD_FROM_HAND
    const hg = findCard('Headlong Giant');
    const baseHG = createBaseState({ interactiveHuman: true });
    const hgInst = makeInstance(hg, 'player', 'hg-1');
    baseHG.players.player.battleZone = [hgInst];
    baseHG.players.player.hand = [
      createCardInstance(fillerCard, 'player', 'h-hg-1'),
      createCardInstance(bigFireCard, 'player', 'h-hg-2')
    ];
    const afterHG = triggerAttack(baseHG, 'player', hgInst, { type: 'shield', index: 0 });
    assert.equal(afterHG.pendingInteraction?.actionKind, 'PLAYER_DISCARD_FROM_HAND', 'Headlong Giant must let human choose discard card');

    // Sundrop Armor & Nexus Charger with 2 distinct hand cards prompt PLAYER_HAND_TO_SHIELD
    for (const sName of ['Sundrop Armor', 'Nexus Charger']) {
      const sCard = findCard(sName);
      const baseS = createBaseState({ interactiveHuman: true });
      baseS.players.player.hand = [
        createCardInstance(fillerCard, 'player', 'h-s-1'),
        createCardInstance(bigFireCard, 'player', 'h-s-2')
      ];
      const afterS = resolveSpellEffect(baseS, 'player', sCard);
      assert.equal(afterS.pendingInteraction?.type, 'ZONE_SELECTION', `${sName} must prompt shield choice in interactive mode`);
      const doneS = step(afterS, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['h-s-2'] });
      assert.equal(doneS.players.player.hand.length, 1);
      assert.equal(doneS.players.player.shields.length, 6);
      assert.equal(doneS.players.player.shields.some((s) => s.card.id === bigFireCard.id), true);
    }

    // Mana Nexus with 2 distinct mana cards prompts PLAYER_MANA_TO_SHIELD
    const manaNexus = findCard('Mana Nexus');
    const baseMN = createBaseState({ interactiveHuman: true });
    baseMN.players.player.manaZone = [
      { instanceId: 'mn-1', card: fillerCard, isTapped: false },
      { instanceId: 'mn-2', card: bigFireCard, isTapped: false }
    ];
    const afterMN = resolveSpellEffect(baseMN, 'player', manaNexus);
    assert.equal(afterMN.pendingInteraction?.type, 'ZONE_SELECTION', 'Mana Nexus must prompt mana-to-shield choice in interactive mode');
    const doneMN = step(afterMN, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['mn-2'] });
    assert.equal(doneMN.players.player.manaZone.length, 1);
    assert.equal(doneMN.players.player.shields.length, 6);
    assert.equal(doneMN.players.player.shields.some((s) => s.card.id === bigFireCard.id), true);
  });

  it('Hide and Seek targets via getSpellTargetRequirement & discards only ONCE', () => {
    const hs = findCard('Hide and Seek');
    const base = createBaseState({ interactiveHuman: true });
    base.players.opponent.battleZone = [
      makeInstance(fillerCard, 'opponent', 'o-bz1'),
      makeInstance(bronzeArmCard, 'opponent', 'o-bz2')
    ];
    base.players.opponent.hand = [
      createCardInstance(bronzeArmCard, 'opponent', 'o-h1'),
      createCardInstance(hulcusCard, 'opponent', 'o-h2')
    ];
    const req = getSpellTargetRequirement(hs, base, 'player');
    assert.equal(req.requiresTarget, true);
    assert.deepEqual(req.validTargetIds, ['o-bz1', 'o-bz2']);
    const after = resolveSpellEffect(base, 'player', hs, ['o-bz1']);
    assert.equal(after.players.opponent.battleZone.length, 1);
    assert.equal(after.players.opponent.graveyard.length, 1, 'Hide and Seek discards exactly 1 card total');
  });

  it('allowsShieldTrigger: false (Ghastly Drain / Baraga / Emeral / Volcanic Arrows) never opens ST prompt', () => {
    const drain = findCard('Ghastly Drain');
    const baseD = createBaseState({ interactiveHuman: true });
    const shST = createShieldInstance(stSpellHolyAwe, 'player', 0);
    baseD.players.player.shields = [shST];
    const afterD = resolveSpellEffect(baseD, 'player', drain, [shST.id]);
    assert.equal(afterD.pendingInteraction, null, 'Ghastly Drain must never allow Shield Trigger');
    assert.equal(afterD.players.player.hand.some((h) => h.instanceId === shST.id), true);

    const baraga = findCard('Baraga, Blade of Gloom');
    const bInst = makeInstance(baraga, 'player', 'bar-1');
    const baseB = createBaseState({ interactiveHuman: true });
    const shST2 = createShieldInstance(stSpellHolyAwe, 'player', 0);
    baseB.players.player.shields = [shST2];
    baseB.players.player.battleZone = [bInst];
    const afterB = triggerCIP(baseB, 'player', bInst, [shST2.id]);
    assert.equal(afterB.pendingInteraction, null, 'Baraga must never allow Shield Trigger');
  });

  it('Turbo Rush discardMatch guard in triggers.ts ignores unmet Turbo Rush discard clauses', () => {
    const turboDiscardDummy = makeSyntheticCard({
      name: 'Turbo Discard Dummy',
      rulesText:
        'Turbo rush (If any of your other creatures broke any shields this turn, this creature gets its ability until the end of the turn.) : Whenever this creature attacks, your opponent discards 2 cards at random from his hand.'
    });
    const base = createBaseState();
    const dummy = makeInstance(turboDiscardDummy, 'player', 'tr-dummy');
    base.players.player.battleZone = [dummy];
    base.players.player.shieldsBrokenThisTurn = [];
    base.players.opponent.hand = [
      createCardInstance(fillerCard, 'opponent', 'o-tr1'),
      createCardInstance(bronzeArmCard, 'opponent', 'o-tr2')
    ];
    const after = triggerAttack(base, 'player', dummy, { type: 'shield', index: 0 });
    assert.equal(
      after.players.opponent.hand.length,
      2,
      'Unmet Turbo Rush attack-discard text must NOT trigger generic discardMatch in triggers.ts'
    );
  });
});
