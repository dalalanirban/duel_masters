import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { canActivateTapAbility, resolveTapAbility } from '../tapAbilities.ts';
import { resolveSilentSkill } from '../advancedMechanics.ts';
import { bounceCreature, destroyCreature } from '../boardRemoval.ts';
import { castSpell, resolveSpellEffect } from '../spells.ts';
import {
  triggerCIP,
  triggerAttack,
  triggerBlocked,
  triggerUnblocked,
  triggerEndTurn
} from '../triggers.ts';
import { declareAttack, declareBlock, resolveCombat, resolveShieldTrigger } from '../combat.ts';
import { startTurn, endTurn, passToMainPhase } from '../turn.ts';

const SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/drawSearchManaGySpec.json', import.meta.url), 'utf8')
);

function findCard(name) {
  const exact = CARD_LIST.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!exact) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return exact;
}

const fillerFireCreature = findCard('Immortal Baron, Vorg'); // Fire Human, cost 2, 2000
const dragonFireCreature = findCard('Bolshack Dragon'); // Fire Armored Dragon, cost 6, 6000
const dragonoidCreature = findCard('Deadly Fighter Braid Claw'); // Fire Dragonoid, cost 1, 1000
const evoDragonCreature = findCard('Überdragon Jabaha'); // Fire Evolution Armored Dragon, cost 7, 11000
const lightBlocker = findCard('La Ura Giga, Sky Guardian'); // Light Guardian Blocker, cost 1, 2000
const darkCreature = findCard('Black Feather, Shadow of Rage'); // Darkness Ghost, cost 1, 3000
const darkSpell = findCard('Ghost Touch'); // Darkness Spell, cost 2
const fireSpell = findCard('Crimson Hammer'); // Fire Spell, cost 2
const lightSpell = findCard('Holy Awe'); // Light Spell ST, cost 6
const natureCreature = findCard('Bronze-Arm Tribe'); // Nature Beast Folk, cost 3, 1000
const waterCreature = findCard('Aqua Hulcus'); // Water Liquid People, cost 3, 2000
const cyberLordCard = findCard('Corile'); // Water Cyber Lord, cost 5, 2000
const giantInsectCard = findCard('Scissor Scarab'); // Nature Giant Insect
const livingDeadCard = findCard('Skeleton Thief, the Revealer'); // Darkness Living Dead
const angelCommandCard = findCard('Urth, Purifying Elemental'); // Light Angel Command
const demonCommandCard = findCard('Vampire Silphy'); // Darkness Demon Command
const snowFaerieCard = findCard('Diamondia, the Blizzard Rider'); // Nature/Water Evo Snow Faerie
const gladiatorCard = findCard('Warlord Ailzonius'); // Light/Water Gladiator
const multiColorNatureFire = findCard('Gonta, the Warrior Savage'); // Fire/Nature multi-civ creature
const multiColorLightWater = findCard('Electro Explorer Syrion'); // Light/Water multi-civ creature
const multiColorDarkFire = findCard('Galek, the Shadow Warrior'); // Darkness/Fire multi-civ creature
const wsAlly1 = findCard('Aqua Trickster');
const wsAlly2 = findCard('Macho Melon');
const survivorCard = findCard('Ballus, Dogfight Enforcer Q');
const giantNatureCard = findCard('Dawn Giant'); // Nature cost 7
const lockdownLizard = findCard('Lockdown Lizard');
const bolmeteusDragon = findCard('Bolmeteus Steel Dragon');
const avalancheGiant = findCard('Avalanche Giant');
const gigavrandCard = findCard('Gigavrand');
const armorloidCard = findCard('Armored Walker Urherion'); // Fire Human? Wait check Armorloid below
const realArmorloid = CARD_LIST.find((c) => (c.races || []).includes('Armorloid') && !c.isEvolution) || fillerFireCreature;

function makeSyntheticCard(overrides = {}) {
  return {
    id: `SYNTH-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Synthetic Subject',
    set: 'SYNTH',
    collectorNumber: '999',
    civilizations: ['Fire'],
    type: 'Creature',
    manaCost: 4,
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
    ...(opts.tempPowerAttackerBonus ? { tempPowerAttackerBonus: opts.tempPowerAttackerBonus } : {})
  };
}

function makeDeck(id, card = fillerFireCreature, count = 40) {
  return {
    id,
    name: id,
    items: [{ card, count }],
    updatedAt: 1700000000000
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

function withDeterministicShuffle(fn) {
  const origRandom = Math.random;
  Math.random = () => 0.42;
  try {
    return fn();
  } finally {
    Math.random = origRandom;
  }
}

function pickCardMatchingSpecFilter(spec, match = true) {
  const name = spec.canonicalName;
  if (name === 'armored warrior quelos') {
    return match ? lightBlocker : multiColorDarkFire; // Light matches non-Fire; Dark/Fire must be excluded!
  }
  if (name === 'mystic treasure chest') {
    return match ? fireSpell : multiColorNatureFire; // Fire matches non-Nature; Fire/Nature must be excluded!
  }
  if (name === 'rainbow gate') {
    return match ? multiColorLightWater : waterCreature; // Multi-civ Creature vs mono Creature
  }
  if (name === 'factory shell q') {
    return match ? survivorCard : natureCreature;
  }
  if (name === 'grave worm q') {
    return match ? survivorCard : darkCreature;
  }
  if (name === 'miraculous rebirth') {
    // Opponent victim costs 4 -> match costs 4 non-evo; mismatch costs 2
    return match ? makeSyntheticCard({ name: 'Cost4 Ally', manaCost: 4, power: 4000 }) : fillerFireCreature;
  }
  if (name === 'soulswap') {
    // Mana count around 6, cost 4 non-evo matches; evo or cost 9 mismatches
    return match ? makeSyntheticCard({ name: 'ManaSwap 4', manaCost: 4, power: 4000 }) : makeSyntheticCard({ name: 'Cost9 Giant', manaCost: 9, power: 9000 });
  }
  if (name === 'roar of the earth') {
    return match ? dragonFireCreature : fillerFireCreature; // cost 6 vs cost 2
  }
  if (name === 'rise and shine') {
    return match ? lightBlocker : fillerFireCreature; // Blocker vs non-Blocker
  }
  if (name === 'obsidian scarab') {
    return match ? findCard('Obsidian Scarab') : natureCreature;
  }
  if (name === 'ambush scorpion') {
    return match ? findCard('Ambush Scorpion') : natureCreature;
  }
  if (name === 'whispering totem') {
    return match ? findCard('Whispering Totem') : natureCreature;
  }
  if (name === 'zombie carnival') {
    return match ? fillerFireCreature : fireSpell;
  }
  if (name === 'tanzanyte, the awakener') {
    return match ? fillerFireCreature : fireSpell;
  }
  if (name === 'live and breathe') {
    return match ? fillerFireCreature : darkCreature; // must match summoned Immortal Baron, Vorg
  }

  const f = spec.filters || {};
  if (f.sameNameOnly) {
    return match ? findCard(name) : fillerFireCreature;
  }
  if (f.raceContains === 'Dragon') {
    return match ? dragonFireCreature : dragonoidCreature; // Dragon vs Dragonoid!
  }
  if (f.races?.includes('Giant Insect')) {
    return match ? giantInsectCard : natureCreature;
  }
  if (f.races?.includes('Living Dead')) {
    return match ? livingDeadCard : darkCreature;
  }
  if (f.races?.includes('Snow Faerie')) {
    return match ? snowFaerieCard : waterCreature;
  }
  if (f.races?.includes('Angel Command')) {
    return match ? angelCommandCard : lightBlocker;
  }
  if (f.civilizations?.includes('Water') && f.civilizations?.includes('Fire')) {
    return match ? waterCreature : lightBlocker;
  }
  if (f.civilizations?.includes('Light') && f.civilizations?.includes('Darkness')) {
    return match ? lightBlocker : fireSpell;
  }
  if (f.civilizations?.includes('Light') && f.cardTypes?.includes('Spell')) {
    return match ? lightSpell : darkSpell;
  }
  if (f.civilizations?.includes('Darkness') && f.cardTypes?.includes('Creature')) {
    return match ? darkCreature : fillerFireCreature;
  }
  if (f.civilizations?.includes('Water')) {
    return match ? waterCreature : fillerFireCreature;
  }
  if (f.civilizations?.includes('Nature')) {
    return match ? natureCreature : fillerFireCreature;
  }
  if (f.mustBeNonEvolution && f.cardTypes?.includes('Creature')) {
    return match ? fillerFireCreature : evoDragonCreature;
  }
  if (f.cardTypes?.includes('Spell') && !f.cardTypes?.includes('Creature')) {
    return match ? fireSpell : fillerFireCreature;
  }
  if (f.cardTypes?.includes('Creature') && !f.cardTypes?.includes('Spell')) {
    return match ? fillerFireCreature : fireSpell;
  }
  return match ? fillerFireCreature : fireSpell;
}

function buildScenario(spec, options = {}) {
  const sourceCard = findCard(spec.canonicalName);
  const name = spec.canonicalName;
  const f = spec.filters || {};
  const match = options.matchFilter !== false;
  const condMet = options.conditionMet !== false;
  const targetCard = pickCardMatchingSpecFilter(spec, match);

  const base = createBaseState({
    turn: options.turn ?? 4,
    phase:
      spec.timing === 'SILENT_SKILL' || spec.timing === 'START_OF_TURN'
        ? 'START_OF_TURN'
        : spec.timing === 'END_OF_TURN'
        ? 'END_OF_TURN'
        : spec.timing === 'ON_ATTACK' ||
          spec.timing === 'ON_BLOCK' ||
          spec.timing === 'ON_BLOCKED' ||
          spec.timing === 'ON_UNBLOCKED' ||
          spec.timing === 'TURBO_RUSH'
        ? 'ATTACK'
        : 'MAIN',
    activePlayer: spec.timing === 'ON_BLOCK' ? 'opponent' : 'player',
    interactiveHuman: Boolean(options.interactiveHuman)
  });

  // Neutral deck with distinct IDs so shuffle checks are clean
  const fillerDeckList = (owner) => {
    if (options.emptyDeck) return [];
    const baseCards = match
      ? [
          targetCard,
          makeSyntheticCard({ name: `Deck Filler A`, civilizations: ['Fire'], races: ['Human'], manaCost: 2, isBlocker: false }),
          makeSyntheticCard({ name: `Deck Filler B`, civilizations: ['Fire'], races: ['Human'], manaCost: 3, isBlocker: false }),
          makeSyntheticCard({ name: `Deck Filler C`, civilizations: ['Fire'], races: ['Human'], manaCost: 5, isBlocker: false }),
          targetCard,
          makeSyntheticCard({ name: `Deck Filler D`, civilizations: ['Fire'], races: ['Human'], manaCost: 1, isBlocker: false }),
          makeSyntheticCard({ name: `Deck Filler E`, civilizations: ['Fire'], races: ['Human'], manaCost: 7, isBlocker: false }),
          makeSyntheticCard({ name: `Deck Filler F`, civilizations: ['Fire'], races: ['Human'], manaCost: 8, isBlocker: false })
        ]
      : Array.from({ length: 8 }, (_, idx) => ({
          ...targetCard,
          name: `${targetCard.name} #${idx + 1}`
        }));

    // Ensure multi-civ testing or pure non-match
    if (name === 'psychic shaper' && !match) {
      return baseCards.map((c, idx) =>
        createCardInstance(makeSyntheticCard({ name: `FireOnly ${idx}`, civilizations: ['Fire'] }), owner, `${owner}-d-${idx}`)
      );
    }
    if (name === 'marinomancer' && !match) {
      return baseCards.map((c, idx) =>
        createCardInstance(makeSyntheticCard({ name: `NatureOnly ${idx}`, civilizations: ['Nature'] }), owner, `${owner}-d-${idx}`)
      );
    }
    if ((name === 'transmogrify' || name === 'aura pegasus, avatar of life') && !match) {
      // Non-matching -> only Evolution Creature / Spell on top
      return [
        createCardInstance(evoDragonCreature, owner, `${owner}-d-0`),
        createCardInstance(fireSpell, owner, `${owner}-d-1`)
      ];
    }
    return baseCards.map((c, idx) => createCardInstance(c, owner, `${owner}-d-${idx}`));
  };

  base.players.player.deck = fillerDeckList('player');
  base.players.opponent.deck = fillerDeckList('opponent');

  // Setup Graveyards
  const gyCard = targetCard;
  base.players.player.graveyard = options.emptyGY
    ? []
    : [
        createCardInstance(gyCard, 'player', 'p-gy-0'),
        createCardInstance(gyCard, 'player', 'p-gy-1'),
        createCardInstance(gyCard, 'player', 'p-gy-2')
      ];
  base.players.opponent.graveyard = options.emptyGY
    ? []
    : [createCardInstance(gyCard, 'opponent', 'o-gy-0')];

  // Setup Mana Zones
  const mkMana = (owner, card, idx, tapped = false) => ({
    instanceId: `${owner}-m-${idx}`,
    card,
    isTapped: tapped
  });
  const manaCard =
    f.mustBeTapped && name === 'earth ripper, talon of rage'
      ? fillerFireCreature
      : name === 'obsidian scarab' || name === 'ambush scorpion' || name === 'roar of the earth' || name === 'diamondia, the blizzard rider' || name === 'dracodance totem'
      ? (match ? targetCard : dragonoidCreature)
      : targetCard;

  if (options.emptyMana) {
    base.players.player.manaZone = [];
    base.players.opponent.manaZone = [];
  } else {
    const pManaCount = name === 'ancient horn, the watcher' ? 4 : 6;
    const shouldTapMana = f.mustBeTapped ? (match ? true : false) : false;
    base.players.player.manaZone = Array.from({ length: pManaCount }, (_, idx) =>
      mkMana('player', idx === 0 ? manaCard : match ? targetCard : manaCard, idx, shouldTapMana)
    );
    base.players.opponent.manaZone = Array.from({ length: 6 }, (_, idx) =>
      mkMana('opponent', match ? targetCard : manaCard, idx, false)
    );
  }

  // Setup Hands
  base.players.player.hand = options.emptyHand
    ? []
    : [
        createCardInstance(fillerFireCreature, 'player', 'p-h-0'),
        createCardInstance(waterCreature, 'player', 'p-h-1'),
        createCardInstance(fireSpell, 'player', 'p-h-2')
      ];
  base.players.opponent.hand = options.emptyHand
    ? []
    : [createCardInstance(fillerFireCreature, 'opponent', 'o-h-0')];

  base.players.player.shields = Array.from({ length: 5 }, (_, idx) =>
    createShieldInstance(fillerFireCreature, 'player', idx)
  );
  base.players.opponent.shields = Array.from({ length: 5 }, (_, idx) =>
    createShieldInstance(fillerFireCreature, 'opponent', idx)
  );

  // Specific condition gates & board setup
  if (name === 'illusionary merfolk') {
    base.players.player.battleZone = condMet
      ? [makeInstance(cyberLordCard, 'player', 'p-cyberlord-1')]
      : [];
  }
  if (name === 'chaos fish') {
    base.players.player.battleZone =
      condMet && match
        ? [
            makeInstance(waterCreature, 'player', 'p-water-1'),
            makeInstance(waterCreature, 'player', 'p-water-2')
          ]
        : [
            makeInstance(fillerFireCreature, 'player', 'p-fire-1'),
            makeInstance(fillerFireCreature, 'player', 'p-fire-2')
          ];
  }
  if (name === 'aqua grappler') {
    base.players.player.battleZone =
      condMet && match
        ? [
            makeInstance(fillerFireCreature, 'player', 'p-tap-1', { isTapped: true }),
            makeInstance(fillerFireCreature, 'player', 'p-tap-2', { isTapped: true })
          ]
        : [
            makeInstance(fillerFireCreature, 'player', 'p-untapped-1', { isTapped: false }),
            makeInstance(fillerFireCreature, 'player', 'p-untapped-2', { isTapped: false })
          ];
  }
  if (name === 'plasma chaser' || name === 'thought probe') {
    base.players.opponent.battleZone = condMet
      ? [
          makeInstance(fillerFireCreature, 'opponent', 'o-c-1'),
          makeInstance(fillerFireCreature, 'opponent', 'o-c-2'),
          makeInstance(fillerFireCreature, 'opponent', 'o-c-3')
        ]
      : name === 'thought probe'
      ? [makeInstance(fillerFireCreature, 'opponent', 'o-c-1'), makeInstance(fillerFireCreature, 'opponent', 'o-c-2')]
      : [];
  }
  if (name === 'ancient horn, the watcher') {
    const sCount = condMet ? 5 : 4;
    base.players.player.shields = Array.from({ length: sCount }, (_, idx) =>
      createShieldInstance(fillerFireCreature, 'player', idx)
    );
    base.players.player.manaZone = base.players.player.manaZone.map((m) => ({ ...m, isTapped: true }));
  }
  if (name === 'lucky ball') {
    const sCount = condMet ? 3 : 4;
    base.players.opponent.shields = Array.from({ length: sCount }, (_, idx) =>
      createShieldInstance(fillerFireCreature, 'opponent', idx)
    );
  }
  if (name === 'glory snow' || name === 'kulus, soulshine enforcer') {
    base.players.player.manaZone = [mkMana('player', fillerFireCreature, 0)];
    base.players.opponent.manaZone = condMet
      ? [mkMana('opponent', fillerFireCreature, 0), mkMana('opponent', fillerFireCreature, 1)]
      : [mkMana('opponent', fillerFireCreature, 0)];
  }
  if (name === 'hydro hurricane') {
    base.players.player.battleZone = condMet
      ? [makeInstance(lightBlocker, 'player', 'p-light-1'), makeInstance(lightBlocker, 'player', 'p-light-2')]
      : [];
  }
  if (name === 'cataclysmic eruption') {
    base.players.player.battleZone = condMet
      ? [makeInstance(natureCreature, 'player', 'p-nat-1'), makeInstance(natureCreature, 'player', 'p-nat-2')]
      : [];
  }
  if (name === 'rollicking totem' || name === 'royal durian' || name === 'dracodance totem') {
    base.players.player.manaZone = [mkMana('player', match ? dragonFireCreature : dragonoidCreature, 0)];
    if (name === 'dracodance totem' && !condMet) {
      base.players.player.manaZone = [mkMana('player', dragonoidCreature, 0)];
    }
  }
  if (name === 'miraculous plague') {
    base.players.opponent.battleZone = [
      makeInstance(fillerFireCreature, 'opponent', 'o-mp-1'),
      makeInstance(fillerFireCreature, 'opponent', 'o-mp-2')
    ];
  }
  if (name === 'soulswap') {
    base.players.player.battleZone = [makeInstance(fillerFireCreature, 'player', 'p-ss-1')];
    base.players.player.manaZone = [
      mkMana('player', targetCard, 0),
      mkMana('player', fillerFireCreature, 1),
      mkMana('player', fillerFireCreature, 2),
      mkMana('player', fillerFireCreature, 3),
      mkMana('player', fillerFireCreature, 4)
    ];
  }
  if (name === 'miraculous rebirth') {
    const oppVictim = makeInstance(
      makeSyntheticCard({ name: 'Cost4 Victim', manaCost: 4, power: 3000 }),
      'opponent',
      'o-mr-target'
    );
    base.players.opponent.battleZone = [oppVictim];
  }
  if (name === 'transmogrify') {
    base.players.opponent.battleZone = [
      makeInstance(fillerFireCreature, 'opponent', 'o-tm-target')
    ];
  }
  if (name === 'eldritch poison') {
    base.players.player.battleZone = condMet ? [makeInstance(darkCreature, 'player', 'p-ep-sac')] : [];
  }
  if (name === 'wave lance') {
    base.players.opponent.battleZone = [
      makeInstance(condMet ? dragonFireCreature : dragonoidCreature, 'opponent', 'o-wl-target')
    ];
  }
  if (name === 'intense evil') {
    base.players.player.battleZone = [
      makeInstance(fillerFireCreature, 'player', 'p-ie-1'),
      makeInstance(fillerFireCreature, 'player', 'p-ie-2')
    ];
  }
  if (name === 'q-tronic hypermind') {
    base.players.player.battleZone = [makeInstance(survivorCard, 'player', 'p-surv-1')];
  }
  if (spec.timing === 'TURBO_RUSH') {
    base.players.player.shieldsBrokenThisTurn = condMet ? ['ally-breaker'] : [];
  }
  if (spec.timing === 'WAVE_STRIKER') {
    if (condMet) {
      base.players.player.battleZone.push(
        makeInstance(wsAlly1, 'player', 'ws-1'),
        makeInstance(wsAlly2, 'player', 'ws-2')
      );
      base.players.opponent.battleZone.push(makeInstance(wsAlly1, 'opponent', 'o-ws-1'));
    }
  }
  if (name === 'bat doctor, shadow of undeath') {
    // Only test another creature in GY when !options.onlySelfInGy
    if (options.onlySelfInGy) {
      base.players.player.graveyard = [];
    }
  }
  if (name === 'zombie carnival' && !match) {
    // Mixed single-race creatures -> Zombie Carnival only salvages 1 race, never non-matching races or spells
    base.players.player.graveyard = [
      createCardInstance(fillerFireCreature, 'player', 'p-gy-0'),
      createCardInstance(darkCreature, 'player', 'p-gy-1'),
      createCardInstance(natureCreature, 'player', 'p-gy-2')
    ];
  }
  if (name === 'darkpact' && !condMet) {
    options = { ...options, explicitTargets: [] };
  }

  let state = base;
  const sourceId = 'source-1';
  let explicitTargets = options.explicitTargets;

  return withDeterministicShuffle(() => {
    if (spec.timing === 'SPELL' || spec.canonicalName === 'brutal charge' || spec.canonicalName === 'slash and burn') {
      if (name === 'brutal charge') {
        let s = resolveSpellEffect(state, 'player', sourceCard, []);
        if (condMet) {
          s.phase = 'ATTACK';
          const att = makeInstance(fillerFireCreature, 'player', 'bc-atk');
          s.players.player.battleZone.push(att);
          s.players.opponent.shields = [
            createShieldInstance(fillerFireCreature, 'opponent', 0),
            createShieldInstance(fillerFireCreature, 'opponent', 1)
          ];
          s = declareAttack(s, 'bc-atk', { type: 'shield', index: 0 });
          if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') s = declareBlock(s, null);
        }
        s.phase = 'END_OF_TURN';
        s = triggerEndTurn(s, 'player');
        return { beforeState: state, afterState: s, sourceId };
      }

      if (name === 'miracle quest') {
        let s = resolveSpellEffect(state, 'player', sourceCard, []);
        const att = makeInstance(fillerFireCreature, 'player', 'mq-atk');
        s.players.player.battleZone.push(att);
        s.players.opponent.shields = [
          createShieldInstance(fillerFireCreature, 'opponent', 0),
          createShieldInstance(fillerFireCreature, 'opponent', 1)
        ];
        if (condMet) {
          s = declareAttack(s, 'mq-atk', { type: 'shield', index: 0 });
          if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') s = declareBlock(s, null);
        }
        return { beforeState: state, afterState: s, sourceId };
      }

      if (name === 'slash and burn') {
        let s = resolveSpellEffect(state, 'player', sourceCard, []);
        s.players.opponent.battleZone.push(makeInstance(fillerFireCreature, 'opponent', 'o-sb-victim'));
        if (condMet) s = destroyCreature(s, 'o-sb-victim');
        return { beforeState: state, afterState: s, sourceId };
      }

      if (name === 'enigmatic cascade') {
        const chosen = explicitTargets ?? state.players.player.hand.slice(0, 2).map((h) => h.instanceId);
        const s = resolveSpellEffect(state, 'player', sourceCard, chosen);
        return { beforeState: state, afterState: s, sourceId };
      }

      if (name === 'crisis boulder') {
        // Test mana path when opponent has 0 BZ creatures (opponent chooses mana card)
        state.players.opponent.battleZone = [];
        const s = resolveSpellEffect(state, 'player', sourceCard, explicitTargets);
        return { beforeState: state, afterState: s, sourceId };
      }

      if (explicitTargets === undefined) {
        if (name === 'transmogrify') explicitTargets = ['o-tm-target'];
        else if (name === 'miraculous rebirth') explicitTargets = ['o-mr-target'];
        else if (name === 'wave lance') explicitTargets = ['o-wl-target'];
        else if (name === 'eldritch poison') explicitTargets = condMet ? ['p-ep-sac'] : [];
        else if (name === 'soulswap') explicitTargets = ['p-ss-1'];
        else if (name === 'zombie carnival') explicitTargets = [state.players.player.graveyard[0]?.instanceId].filter(Boolean);
        else if (name === 'invincible technology') explicitTargets = [state.players.player.deck[0]?.instanceId].filter(Boolean);
        else if (name === 'intense evil') explicitTargets = ['p-ie-1', 'p-ie-2'];
      }
      const after = resolveSpellEffect(state, 'player', sourceCard, explicitTargets);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'CIP' || spec.timing === 'WAVE_STRIKER') {
      if (name === 'lamiel, destiny enforcer') {
        const inst = makeInstance(sourceCard, 'player', sourceId);
        state.activePlayer = 'opponent';
        state.players.player.battleZone.push(inst);
        if (condMet) {
          state.players.player.battleZone.push(
            makeInstance(wsAlly1, 'player', 'ws-1'),
            makeInstance(wsAlly2, 'player', 'ws-2')
          );
        }
        state.players.player.battleZone.push(makeInstance(fillerFireCreature, 'player', 'p-lam-victim'));
        const after = destroyCreature(state, 'p-lam-victim');
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'klujadras') {
        const inst = makeInstance(sourceCard, 'player', sourceId);
        state.players.player.battleZone.push(inst);
        const after = triggerCIP(state, 'player', inst, explicitTargets);
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'hurricane crawler' || name === 'whispering totem') {
        // Already placed card on deck / hand in buildScenario
      }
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

    if (spec.timing === 'ON_BLOCKED') {
      const att = makeInstance(sourceCard, 'player', sourceId);
      const blk = makeInstance(lightBlocker, 'opponent', 'o-blk');
      state.players.player.battleZone.push(att);
      state.players.opponent.battleZone.push(blk);
      const after = triggerBlocked(state, 'player', att, blk);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'ON_BLOCK') {
      const att = makeInstance(fillerFireCreature, 'opponent', 'o-atk');
      const blk = makeInstance(condMet ? sourceCard : lightBlocker, 'player', condMet ? sourceId : 'other-blk');
      state.players.opponent.battleZone.push(att);
      if (!condMet) {
        state.players.player.battleZone.push(makeInstance(sourceCard, 'player', sourceId));
      }
      state.players.player.battleZone.push(blk);
      const after = triggerBlocked(state, 'opponent', att, blk);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'TAP_ABILITY') {
      if (name === 'fort megacluster') {
        const evo = makeInstance(sourceCard, 'player', sourceId, { isTapped: true });
        const tapper = makeInstance(waterCreature, 'player', 'p-water-tapper', { isTapped: false });
        state.players.player.battleZone.push(evo, tapper);
        const after = resolveTapAbility(state, 'p-water-tapper', explicitTargets);
        return { beforeState: state, afterState: after, sourceId: 'p-water-tapper' };
      }
      if (name === 'living citadel vosh') {
        const evo = makeInstance(sourceCard, 'player', sourceId, { isTapped: true });
        const tapper = makeInstance(natureCreature, 'player', 'p-nature-tapper', { isTapped: false });
        state.players.player.battleZone.push(evo, tapper);
        const after = resolveTapAbility(state, 'p-nature-tapper', explicitTargets);
        return { beforeState: state, afterState: after, sourceId: 'p-nature-tapper' };
      }
      const inst = makeInstance(sourceCard, 'player', sourceId, { isTapped: false });
      state.players.player.battleZone.push(inst);
      if (name === 'garatyano' && explicitTargets === undefined && state.players.player.deck.length >= 3) {
        explicitTargets = [
          state.players.player.deck[2].instanceId,
          state.players.player.deck[0].instanceId,
          state.players.player.deck[1].instanceId
        ];
      }
      const after = resolveTapAbility(state, sourceId, explicitTargets);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'SILENT_SKILL') {
      const inst = makeInstance(sourceCard, 'player', sourceId, { isTapped: true });
      state.players.player.battleZone.push(inst);
      if (name === 'pinpoint lunatron' && explicitTargets === undefined && !options.emptyMana) {
        explicitTargets = [state.players.opponent.manaZone[0]?.instanceId].filter(Boolean);
      }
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
      const after = bounceCreature(state, sourceId);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'ON_OTHER_SUMMON') {
      if (name === 'live and breathe') {
        let s = resolveSpellEffect(state, 'player', sourceCard, []);
        const summon = makeInstance(fillerFireCreature, 'player', 'p-lab-summon');
        const hCard = createCardInstance(fillerFireCreature, 'player', 'p-lab-hand');
        s.players.player.hand = [hCard];
        s = step(s, { type: 'SUMMON_CREATURE', player: 'player', cardInstanceId: 'p-lab-hand' });
        return { beforeState: state, afterState: s, sourceId: summon.instanceId };
      }
      const watcher = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone.push(watcher);
      if (name === 'mist rias, sonic guardian' && !condMet) {
        // Triggering CIP on Mist Rias itself ("another creature") must NOT draw
        const after = triggerCIP(state, 'player', watcher);
        return { beforeState: state, afterState: after, sourceId };
      }
      const enteringCard =
        name === 'marching motherboard'
          ? cyberLordCard
          : name === 'bakkra horn, the silent'
          ? (condMet ? dragonFireCreature : fillerFireCreature)
          : fillerFireCreature;
      const entering = makeInstance(enteringCard, 'player', 'p-enter-1');
      state.players.player.battleZone.push(entering);
      const after = triggerCIP(state, 'player', entering);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'START_OF_TURN') {
      const inst = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone = [inst];
      if (name === 'wingeye moth') {
        state.players.opponent.battleZone = condMet
          ? [makeInstance(makeSyntheticCard({ name: 'Small Opp', power: 500 }), 'opponent', 'o-small')]
          : [makeInstance(dragonFireCreature, 'opponent', 'o-big')];
      }
      const after = startTurn(state);
      return { beforeState: state, afterState: after, sourceId };
    }

    if (spec.timing === 'WATCHER') {
      const inst = makeInstance(sourceCard, 'player', sourceId);
      state.players.player.battleZone.push(inst);
      if (name === 'mongrel man') {
        const victim = makeInstance(fillerFireCreature, 'opponent', 'o-mm-victim');
        state.players.opponent.battleZone.push(victim);
        const after = destroyCreature(state, 'o-mm-victim');
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'lamiel, destiny enforcer') {
        state.activePlayer = 'opponent';
        state.players.player.battleZone.push(
          makeInstance(wsAlly1, 'player', 'ws-1'),
          makeInstance(wsAlly2, 'player', 'ws-2'),
          makeInstance(fillerFireCreature, 'player', 'p-lam-victim')
        );
        const after = destroyCreature(state, 'p-lam-victim');
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'emperor quazla' || name === 'turtle horn, the imposing') {
        const stShield = createShieldInstance(lightSpell, 'opponent', 0);
        state.players.opponent.shields = [stShield];
        let s = declareAttack(state, sourceId, { type: 'shield', index: 0 });
        if (s.pendingInteraction?.type === 'BLOCK_DECLARATION') s = declareBlock(s, null);
        if (s.pendingInteraction?.type === 'SHIELD_TRIGGER_RESOLUTION') {
          s = resolveShieldTrigger(s, stShield.id, true);
        }
        return { beforeState: state, afterState: s, sourceId };
      }
      if (name === 'agira, the warlord crawler') {
        const blk = makeInstance(condMet ? gladiatorCard : fillerFireCreature, 'player', 'p-glad-blk');
        const att = makeInstance(fillerFireCreature, 'opponent', 'o-atk');
        state.players.player.battleZone.push(blk);
        state.players.opponent.battleZone.push(att);
        const after = triggerBlocked(state, 'opponent', att, blk);
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'snork la, shrine guardian') {
        state.activePlayer = 'opponent';
        const after = resolveSpellEffect(state, 'opponent', findCard('Mana Crisis'), []);
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'ice vapor, shadow of anguish') {
        state.activePlayer = 'opponent';
        const stSpell = findCard('Terror Pit');
        if (options.emptyMana) {
          const stShield = createShieldInstance(stSpell, 'opponent', 0);
          state.players.opponent.shields = [stShield];
          state.pendingInteraction = {
            type: 'SHIELD_TRIGGER_RESOLUTION',
            player: 'opponent',
            shieldCards: [createCardInstance(stSpell, 'opponent', stShield.id)],
            triggers: [{ shieldId: stShield.id, card: stSpell }]
          };
          state.players.opponent.hand.push(createCardInstance(stSpell, 'opponent', stShield.id));
          const after = resolveShieldTrigger(state, stShield.id, true);
          return { beforeState: state, afterState: after, sourceId };
        }
        const sCard = fireSpell;
        const sInst = createCardInstance(sCard, 'opponent', 'o-iv-spell');
        state.players.opponent.hand.push(sInst);
        const after = castSpell(state, 'opponent', 'o-iv-spell');
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === 'simian warrior grash') {
        const arm = makeInstance(realArmorloid, 'player', 'p-arm-victim');
        state.players.player.battleZone.push(arm);
        const after = destroyCreature(state, 'p-arm-victim');
        return { beforeState: state, afterState: after, sourceId };
      }
      if (name === "nemonex, bajula's robomantis") {
        const att = makeInstance(giantInsectCard, 'player', 'p-nem-atk');
        state.players.player.battleZone.push(att);
        const after = triggerUnblocked(state, 'player', att, { type: 'shield', index: 0 });
        return { beforeState: state, afterState: after, sourceId };
      }
    }

    throw new Error(`Unhandled timing in contract runner: ${spec.timing} (${spec.canonicalName})`);
  });
}

describe('Parameterized Draw, Deck Search, Top-Deck, Mana & Graveyard Spec Contracts (DM-01..DM-12)', () => {
  it('loads all 193 spec entries across 183 unique canonical cards matching all_cards.json verbatim', () => {
    assert.equal(SPECS.length, 193);
    const unique = new Set(SPECS.map((s) => s.canonicalName));
    assert.equal(unique.size, 183);
    for (const s of SPECS) {
      const card = findCard(s.canonicalName);
      assert.equal(s.id, card.id);
      assert.equal(s.set, card.set);
      assert.equal(s.rulesText, card.rulesText);
    }
    assert.equal(SPECS.find((s) => s.canonicalName === 'kelp candle')?.timing, 'ON_BLOCK');
    assert.equal(SPECS.find((s) => s.canonicalName === 'zeppelin crawler')?.timing, 'ON_BLOCK');
    assert.equal(SPECS.find((s) => s.canonicalName === 'cosmic nebula')?.timing, 'START_OF_TURN');
    assert.equal(SPECS.find((s) => s.canonicalName === 'wingeye moth')?.timing, 'START_OF_TURN');
  });

  for (let i = 0; i < SPECS.length; i++) {
    const spec = SPECS[i];
    const label = `[${i + 1}/${SPECS.length}] ${spec.id} ${spec.canonicalName} (${spec.timing} / ${spec.action})`;

    describe(label, () => {
      it('Positive Contract: moves cards accurately, obeys chooser, shuffle, restDestination, entersTappedMode & countsAsDraw', () => {
        const { beforeState, afterState } = buildScenario(spec);
        const bPlayer = beforeState.players.player;
        const aPlayer = afterState.players.player;
        const bOpp = beforeState.players.opponent;
        const aOpp = afterState.players.opponent;

        // Determine acting/affected side cleanly
        const sideBefore =
          spec.targetOwner === 'OPPONENT' ? bOpp : bPlayer;
        const sideAfter =
          spec.targetOwner === 'OPPONENT' ? aOpp : aPlayer;

        // Verify countsAsDraw invariant for non-draw reveal/search cards
        if (!spec.countsAsDraw && spec.canonicalName !== 'enigmatic cascade' && spec.canonicalName !== 'emergency typhoon' && spec.canonicalName !== 'wily carpenter') {
          const checkSide = spec.targetOwner === 'OPPONENT' ? aOpp : aPlayer;
          const expectedDraws =
            spec.timing === 'START_OF_TURN'
              ? 1
              : spec.canonicalName === 'darkpact'
              ? 1
              : 0;
          assert.equal(
            checkSide.cardsDrawnThisTurn || 0,
            expectedDraws,
            `${spec.canonicalName} must NOT increment cardsDrawnThisTurn`
          );
        }

        switch (spec.action) {
          case 'DRAW_CARDS': {
            if (spec.canonicalName === 'funky wizard') {
              assert.ok(aPlayer.hand.length >= bPlayer.hand.length + 1);
              assert.ok(aOpp.hand.length >= bOpp.hand.length + 1);
            } else if (spec.canonicalName === 'klujadras') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 3);
              assert.equal(aOpp.hand.length - bOpp.hand.length, 1);
            } else if (spec.canonicalName === 'darkpact') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 1);
            } else if (spec.canonicalName === 'intense evil') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 2);
            } else if (spec.canonicalName === 'enigmatic cascade') {
              assert.equal(aPlayer.hand.length, bPlayer.hand.length); // -2 discarded +2 drawn
            } else if (spec.canonicalName === 'emergency typhoon') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 1); // +2 drawn -1 discarded
            } else if (spec.canonicalName === 'wily carpenter') {
              assert.equal(aPlayer.hand.length, bPlayer.hand.length); // +2 drawn -2 discarded
            } else if (spec.timing === 'START_OF_TURN') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 2, 'normal turn draw + extra draw');
              assert.equal(aPlayer.cardsDrawnThisTurn, 2);
            } else {
              const drawn = sideAfter.hand.length - sideBefore.hand.length;
              assert.ok(drawn >= Math.max(1, spec.count.min || 1), `${spec.canonicalName} drew ${drawn}`);
              assert.ok((sideAfter.cardsDrawnThisTurn || 0) >= 1, `${spec.canonicalName} increments cardsDrawnThisTurn`);
            }
            break;
          }

          case 'SEARCH_DECK_TO_HAND': {
            if (spec.canonicalName === 'brutal charge') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 1);
            } else {
              assert.ok(sideAfter.hand.length > sideBefore.hand.length);
            }
            if (spec.shufflesDeck) {
              assert.equal(sideAfter.deck.length, sideBefore.deck.length - 1);
            }
            break;
          }

          case 'SEARCH_DECK_TO_MANA': {
            assert.equal(aPlayer.manaZone.length - bPlayer.manaZone.length, 1);
            assert.equal(aPlayer.deck.length, bPlayer.deck.length - 1);
            break;
          }

          case 'SEARCH_DECK_TO_GY': {
            const gyTarget =
              spec.canonicalName === 'slash charger'
                ? { before: bOpp, after: aOpp }
                : { before: sideBefore, after: sideAfter };
            assert.ok(gyTarget.after.graveyard.length > gyTarget.before.graveyard.length);
            assert.ok(gyTarget.after.deck.length < gyTarget.before.deck.length);
            break;
          }

          case 'SEARCH_DECK_TO_BZ': {
            assert.ok(aPlayer.battleZone.length > bPlayer.battleZone.length);
            break;
          }

          case 'REVEAL_TOP_TO_HAND': {
            assert.ok(aPlayer.hand.length > bPlayer.hand.length);
            if (spec.restDestination === 'BOTTOM_OF_DECK') {
              assert.equal(aPlayer.deck.length, bPlayer.deck.length - 1);
              const origTopIds = new Set(bPlayer.deck.slice(0, 4).map((d) => d.instanceId));
              const tailIds = aPlayer.deck.slice(-3).map((d) => d.instanceId);
              assert.ok(tailIds.every((id) => origTopIds.has(id)), 'Rest of top 4 must go to bottom of deck');
            } else if (spec.restDestination === 'GRAVEYARD') {
              assert.ok(aPlayer.graveyard.length > bPlayer.graveyard.length || aPlayer.hand.length - bPlayer.hand.length === 4);
            }
            assert.equal(aPlayer.cardsDrawnThisTurn || 0, 0, `${spec.canonicalName} must NOT count as draw`);
            break;
          }

          case 'REVEAL_TOP_TO_BZ': {
            const destPlayer = spec.canonicalName === 'transmogrify' ? aOpp : aPlayer;
            const srcBefore = spec.canonicalName === 'transmogrify' ? bOpp : bPlayer;
            assert.ok(destPlayer.battleZone.length >= srcBefore.battleZone.length);
            assert.ok(destPlayer.deck.length < srcBefore.deck.length);
            break;
          }

          case 'REORDER_TOP_DECK': {
            assert.equal(aPlayer.deck.length, bPlayer.deck.length);
            assert.ok(afterState.actionLog.length > beforeState.actionLog.length);
            if (spec.canonicalName === 'garatyano') {
              assert.equal(aPlayer.deck[0].instanceId, bPlayer.deck[2].instanceId);
            }
            break;
          }

          case 'PEEK_TOP_DECK': {
            assert.equal(aOpp.deck.length, bOpp.deck.length);
            assert.equal(aOpp.deck[0]?.instanceId, bOpp.deck[0]?.instanceId);
            assert.ok(afterState.actionLog.length > beforeState.actionLog.length);
            break;
          }

          case 'DECK_TO_MANA': {
            const delta = aPlayer.manaZone.length - bPlayer.manaZone.length;
            if (spec.canonicalName === 'uncanny turnip') {
              // Ramps 1 from deck to mana (+1), then returns 1 creature from mana to hand (-1) -> net mana 0, deck -1, hand +1
              assert.equal(delta, 0);
              assert.equal(aPlayer.deck.length, bPlayer.deck.length - 1);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length + 1);
            } else if (spec.count.mode === 'PER_BOARD_COUNT') {
              assert.equal(delta, bPlayer.manaZone.length);
              assert.ok(aPlayer.manaZone.slice(bPlayer.manaZone.length).every((m) => m.isTapped), 'Mana Bonanza enters tapped');
            } else {
              assert.equal(delta, spec.count.max || 1);
            }
            break;
          }

          case 'MANA_TO_GY': {
            if (spec.canonicalName === 'darkpact') {
              assert.equal(aPlayer.graveyard.length - bPlayer.graveyard.length, 1);
            } else if (spec.canonicalName === 'slash and burn') {
              // Spell was also cast onto opponent's BZ sacrifice; opponent loses 1 mana card and 1 shield to GY
              assert.equal(aOpp.manaZone.length, bOpp.manaZone.length - 1);
              assert.equal(aOpp.shields.length, bOpp.shields.length - 1);
            } else if (spec.targetOwner === 'BOTH' || spec.canonicalName === 'armored warrior quelos' || spec.canonicalName === 'dolmarks, the shadow warrior') {
              assert.ok(aPlayer.manaZone.length < bPlayer.manaZone.length || spec.targetOwner === 'OPPONENT');
              assert.ok(aOpp.manaZone.length < bOpp.manaZone.length);
            } else {
              assert.ok(sideAfter.manaZone.length < sideBefore.manaZone.length);
              assert.ok(sideAfter.graveyard.length > sideBefore.graveyard.length);
            }
            break;
          }

          case 'MANA_TO_HAND': {
            if (spec.canonicalName === 'siren concerto' || spec.canonicalName === 'hurricane crawler') {
              assert.equal(aPlayer.manaZone.length, bPlayer.manaZone.length);
              assert.equal(aPlayer.hand.length, bPlayer.hand.length);
            } else if (spec.canonicalName === 'uncanny turnip') {
              assert.equal(aPlayer.hand.length, bPlayer.hand.length + 1);
              assert.equal(aPlayer.manaZone.length, bPlayer.manaZone.length);
            } else if (spec.canonicalName === 'pinpoint lunatron') {
              assert.equal(aOpp.hand.length, bOpp.hand.length + 1);
              assert.equal(aOpp.manaZone.length, bOpp.manaZone.length - 1);
            } else if (spec.canonicalName === 'dracodance totem') {
              assert.equal(aPlayer.hand.length - bPlayer.hand.length, 1);
              assert.ok(aPlayer.battleZone.every((c) => c.card.name !== 'Dracodance Totem'));
            } else if (spec.canonicalName === 'divine riptide') {
              assert.equal(aPlayer.manaZone.length, 0);
              assert.equal(aOpp.manaZone.length, 0);
            } else if (spec.canonicalName === 'diamondia, the blizzard rider') {
              assert.ok(aPlayer.hand.length > bPlayer.hand.length);
            } else {
              assert.ok(sideAfter.hand.length > sideBefore.hand.length);
              assert.ok(sideAfter.manaZone.length < sideBefore.manaZone.length);
            }
            break;
          }

          case 'MANA_TO_BZ': {
            if (
              spec.canonicalName === 'obsidian scarab' ||
              spec.canonicalName === 'ambush scorpion' ||
              spec.canonicalName === 'soulswap'
            ) {
              // Sacrificed/moved 1 creature out of BZ (-1), then put 1 creature from mana into BZ (+1) -> mana decreased
              assert.equal(aPlayer.manaZone.length, bPlayer.manaZone.length - (spec.canonicalName === 'soulswap' ? 0 : 1));
              assert.ok(aPlayer.battleZone.length >= bPlayer.battleZone.length);
            } else {
              assert.ok(aPlayer.battleZone.length > bPlayer.battleZone.length);
            }
            break;
          }

          case 'UNTAP_MANA': {
            assert.ok(aPlayer.manaZone.every((m) => !m.isTapped));
            break;
          }

          case 'GY_TO_HAND': {
            assert.ok(aPlayer.hand.length > bPlayer.hand.length);
            if (
              spec.canonicalName === 'bat doctor, shadow of undeath' ||
              spec.canonicalName === 'pharzi, the oracle'
            ) {
              // Self enters GY (+1) and salvages another card (-1) -> net GY count stays equal
              assert.equal(aPlayer.graveyard.length, bPlayer.graveyard.length);
            } else {
              assert.ok(aPlayer.graveyard.length < bPlayer.graveyard.length);
            }
            break;
          }

          case 'GY_TO_MANA': {
            if (spec.canonicalName === 'snork la, shrine guardian') {
              assert.equal(aPlayer.manaZone.length, bPlayer.manaZone.length, 'Snork La returns card to mana zone');
            } else {
              assert.ok(aPlayer.manaZone.length > bPlayer.manaZone.length);
              assert.ok(aPlayer.graveyard.length < bPlayer.graveyard.length);
            }
            break;
          }

          default:
            throw new Error(`Unsupported action in suite: ${spec.action}`);
        }
      });

      it('Negative / Boundary Contract: unmet gates, non-matching filters, optional empty targets, and empty zones resolve cleanly', () => {
        // 1. Test unmet conditionGate
        if (spec.conditionGate && ![
          'whenever another creature is destroyed',
          'another creature put into either battle zone',
          'this turn after casting Slash and Burn whenever any opponent creature is destroyed',
          'whenever your opponent casts a spell',
          'whenever one of your Armorloids is destroyed',
          'whenever any of your Xeno Parts or Giant Insects attacks opponent and is not blocked',
          'whenever your opponent uses the Shield Trigger ability of one of his shields',
          'only if destroyed creature actually reaches its owner graveyard',
          'only if Clause 1 moved a BZ creature to mana; non-evolution creature in that player mana zone with manaCost <= mana count',
          'only if destroyed opponent creature actually enters opponent graveyard; searched creature must have exact same mana cost',
          'active for the rest of the turn after casting Live and Breathe whenever you summon a creature',
          'number of creatures opponent has in battle zone'
        ].includes(spec.conditionGate) &&
          !/non-Fire|non-Nature|Dragon race excluding|multi-colored|Survivor shared|revealed card put into hand must have Blocker|must return another creature|caster chooses a race|for each card currently in your mana|returns exact number|draws 1 card for each|this turn whenever any of your creatures|whenever you put another creature that has Cyber|whenever one of your Gladiators/i.test(spec.conditionGate)
        ) {
          const { beforeState, afterState } = buildScenario(spec, { conditionMet: false });
          if (spec.canonicalName === 'wave lance') {
            // Still bounces, must NOT draw card
            assert.equal(afterState.players.player.hand.length, beforeState.players.player.hand.length);
          } else if (spec.canonicalName === 'cosmic nebula') {
            // Turn 1 starting player skips draw step -> Cosmic Nebula does NOT fire
            const turn1State = createBaseState({
              turn: 1,
              phase: 'START_OF_TURN',
              activePlayer: 'player',
              startingPlayer: 'player'
            });
            turn1State.players.player.battleZone = [makeInstance(findCard('Cosmic Nebula'), 'player', 'cn-1')];
            const afterT1 = startTurn(turn1State);
            assert.equal(afterT1.players.player.hand.length, turn1State.players.player.hand.length);
          } else if (spec.timing === 'START_OF_TURN') {
            // Wingeye Moth unmet -> draws only normal turn draw (1, not 2)
            assert.equal(afterState.players.player.hand.length - beforeState.players.player.hand.length, 1);
          } else if (spec.canonicalName === 'fort megacluster' || spec.canonicalName === 'living citadel vosh') {
            // Blocked by Lockdown Lizard!
            const lockedState = createBaseState({ phase: 'ATTACK', activePlayer: 'player' });
            lockedState.players.player.battleZone = [
              makeInstance(findCard(spec.canonicalName), 'player', 'src'),
              makeInstance(spec.canonicalName === 'fort megacluster' ? waterCreature : natureCreature, 'player', 'tapper'),
              makeInstance(lockdownLizard, 'opponent', 'll')
            ];
            assert.equal(canActivateTapAbility(lockedState, lockedState.players.player.battleZone[1], 'player').valid, false);
          } else if (spec.canonicalName === 'dracodance totem') {
            assert.equal(afterState.players.player.hand.length, beforeState.players.player.hand.length);
          } else if (spec.canonicalName === 'brutal charge') {
            assert.equal(afterState.players.player.hand.length, beforeState.players.player.hand.length);
          } else {
            assert.equal(afterState.players.player.hand.length, beforeState.players.player.hand.length, `${spec.canonicalName} unmet gate hand delta`);
            if (spec.action === 'DECK_TO_MANA') {
              assert.equal(afterState.players.player.manaZone.length, beforeState.players.player.manaZone.length);
            }
          }
        }

        // 2. Test Filter Exclusions & Non-Matching Zones
        const hasFilter =
          spec.filters.cardTypes !== null ||
          spec.filters.civilizations !== null ||
          spec.filters.races !== null ||
          spec.filters.raceContains !== null ||
          spec.filters.minCost !== null ||
          spec.filters.mustBeTapped ||
          spec.filters.mustBeNonEvolution ||
          spec.filters.sameNameOnly ||
          spec.canonicalName === 'armored warrior quelos' ||
          spec.canonicalName === 'mystic treasure chest' ||
          spec.canonicalName === 'rainbow gate' ||
          spec.canonicalName === 'rise and shine' ||
          spec.canonicalName === 'psychic shaper' ||
          spec.canonicalName === 'marinomancer';

        if (hasFilter && spec.timing !== 'ON_OTHER_SUMMON') {
          const { beforeState, afterState } = buildScenario(spec, { matchFilter: false });
          const bSide = spec.targetOwner === 'OPPONENT' ? beforeState.players.opponent : beforeState.players.player;
          const aSide = spec.targetOwner === 'OPPONENT' ? afterState.players.opponent : afterState.players.player;
          if (spec.action === 'DRAW_CARDS') {
            // Fort Megacluster / Vosh non-water/non-nature check or Chaos Fish / Aqua Grappler filter
            if (spec.canonicalName === 'chaos fish' || spec.canonicalName === 'aqua grappler') {
              assert.equal(aSide.hand.length, bSide.hand.length);
            }
          } else if (spec.action.startsWith('SEARCH_DECK') || spec.action.startsWith('REVEAL_TOP')) {
            if (spec.canonicalName === 'transmogrify') {
              assert.equal(afterState.players.opponent.battleZone.length, beforeState.players.opponent.battleZone.length - 1, 'Transmogrify target destroyed, non-match Evo does not enter BZ');
            } else if (spec.canonicalName === 'aura pegasus, avatar of life') {
              const expectedHandDelta = spec.timing === 'ON_LEAVE_BZ' ? 2 : 1;
              assert.equal(
                aSide.hand.length,
                bSide.hand.length + expectedHandDelta,
                'Aura Pegasus non-creature/Evo goes to hand (+1, plus bounced Pegasus when leaving BZ)'
              );
            } else if (spec.canonicalName === 'live and breathe') {
              // On other summon tested below
            } else {
              assert.equal(aSide.hand.length, bSide.hand.length, `${spec.canonicalName} must not move non-matching card to hand`);
              if (spec.action === 'SEARCH_DECK_TO_MANA') {
                assert.equal(aSide.manaZone.length, bSide.manaZone.length, `${spec.canonicalName} must not put non-matching card to mana`);
              }
              if (spec.action === 'SEARCH_DECK_TO_BZ') {
                assert.equal(aSide.battleZone.length, bSide.battleZone.length);
              }
            }
          } else if (spec.action === 'MANA_TO_GY') {
            if (spec.canonicalName === 'armored warrior quelos') {
              assert.equal(aSide.graveyard.length, bSide.graveyard.length, 'Quelos must exclude Fire multi-civ card from non-Fire mana sacrifice');
            }
          } else if (spec.action === 'MANA_TO_HAND' || spec.action === 'MANA_TO_BZ') {
            if (spec.canonicalName === 'uncanny turnip') {
              assert.equal(aSide.hand.length, bSide.hand.length, 'uncanny turnip must not pull non-creature from mana to hand');
              assert.equal(aSide.manaZone.length, bSide.manaZone.length + 1, 'uncanny turnip ramps 1 and leaves non-matching mana untouched');
            } else if (spec.canonicalName !== 'dracodance totem') {
              assert.equal(aSide.hand.length, bSide.hand.length, `${spec.canonicalName} must not move non-matching mana card`);
              assert.equal(aSide.manaZone.length, bSide.manaZone.length, `${spec.canonicalName} must not pull non-matching mana card out of mana zone`);
            }
          } else if (spec.action === 'GY_TO_HAND' || spec.action === 'GY_TO_MANA') {
            if (spec.canonicalName === 'zombie carnival') {
              assert.ok(aSide.hand.length - bSide.hand.length <= 1, 'Zombie Carnival must only salvage 1 race at a time');
            } else {
              assert.equal(aSide.hand.length, bSide.hand.length, `${spec.canonicalName} must not salvage non-matching GY card`);
              assert.equal(aSide.manaZone.length, bSide.manaZone.length);
            }
          }
        }

        // 3. Test Empty Zones (emptyDeck / emptyGY / emptyMana) do not throw or false-lose when not forced draw
        const { afterState: emptyRes } = buildScenario(spec, {
          emptyDeck: spec.action !== 'DRAW_CARDS',
          emptyGY: true,
          emptyMana: true
        });
        assert.ok(emptyRes, `${spec.canonicalName} must not throw on empty zones`);
        assert.equal(emptyRes.winner, null, `${spec.canonicalName} empty zone must not cause accidental loss`);
      });
    });
  }

  describe('Dedicated Edge, Shuffle, Interactive, Warped Lunatron, Miracle Quest & AI Contracts', () => {
    it('Warped Lunatron (DM11-023): prevents BZ untap at start of turn & lets active player tap 2 mana per BZ creature untapped', () => {
      const lunatron = findCard('Warped Lunatron');
      const base = createBaseState({ phase: 'START_OF_TURN', activePlayer: 'player', interactiveHuman: true });
      base.players.player.battleZone = [
        makeInstance(lunatron, 'player', 'wl-1', { isTapped: true }),
        makeInstance(fillerFireCreature, 'player', 'p-tapped-1', { isTapped: true }),
        makeInstance(dragonFireCreature, 'player', 'p-tapped-2', { isTapped: true })
      ];
      base.players.player.manaZone = Array.from({ length: 5 }, (_, idx) => ({
        instanceId: `p-m-${idx}`,
        card: fillerFireCreature,
        isTapped: false
      }));

      // Start turn: BZ creatures stay tapped (not auto-untapped), and interactive mana-tap prompt appears
      let s = startTurn(base);
      assert.ok(s.players.player.battleZone.every((c) => c.isTapped), 'Warped Lunatron prevents automatic creature untapping');
      assert.equal(s.pendingInteraction?.type, 'ZONE_SELECTION');

      // Tap 4 mana -> untap up to 2 creatures cleanly
      const mana4 = s.players.player.manaZone.slice(0, 4).map((m) => m.instanceId);
      s = step(s, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: mana4 });
      if (s.pendingInteraction?.type === 'ZONE_SELECTION') {
        s = step(s, {
          type: 'RESOLVE_ZONE_SELECTION',
          player: 'player',
          selectedIds: ['p-tapped-1', 'p-tapped-2']
        });
      }
      assert.equal(s.players.player.manaZone.filter((m) => m.isTapped).length, 4);
      assert.equal(s.players.player.battleZone.find((c) => c.instanceId === 'p-tapped-1')?.isTapped, false);
      assert.equal(s.players.player.battleZone.find((c) => c.instanceId === 'p-tapped-2')?.isTapped, false);
      assert.equal(s.players.player.battleZone.find((c) => c.instanceId === 'wl-1')?.isTapped, true);
    });

    it('Deck-Search Fail-to-Find & Decline Shuffle Contract: all tutors shuffle even when 0 matches or search is declined', () => {
      withDeterministicShuffle(() => {
        // 1. RESOLVE_DECK_SEARCH decline (selectedCardInstanceId: null) still shuffles deck
        const s0 = createBaseState({ interactiveHuman: true });
        s0.players.player.deck = Array.from({ length: 8 }, (_, idx) =>
          createCardInstance(makeSyntheticCard({ name: `S-${idx}` }), 'player', `s-${idx}`)
        );
        const beforeOrder = s0.players.player.deck.map((c) => c.instanceId).join(',');
        let s = resolveSpellEffect(s0, 'player', findCard('Crystal Memory'), []);
        assert.equal(s.pendingInteraction?.type, 'DECK_SEARCH');
        s = step(s, { type: 'RESOLVE_DECK_SEARCH', player: 'player', selectedCardInstanceId: null });
        assert.notEqual(s.players.player.deck.map((c) => c.instanceId).join(','), beforeOrder);

        // 2. Zero-match Interactive tutor spells still shuffle deck
        const sNoSpell = createBaseState({ interactiveHuman: true });
        sNoSpell.players.player.deck = Array.from({ length: 8 }, (_, idx) =>
          createCardInstance(makeSyntheticCard({ name: `Cr-${idx}`, type: 'Creature' }), 'player', `cr-${idx}`)
        );
        const beforeNoMatch = sNoSpell.players.player.deck.map((c) => c.instanceId).join(',');
        const afterLogicCube = resolveSpellEffect(sNoSpell, 'player', findCard('Logic Cube'), []);
        assert.equal(afterLogicCube.pendingInteraction, null);
        assert.notEqual(afterLogicCube.players.player.deck.map((c) => c.instanceId).join(','), beforeNoMatch);

        // 3. Slash Charger decline (selectedIds: []) still shuffles searched deck
        const sSlash = createBaseState({ interactiveHuman: true });
        sSlash.players.opponent.deck = Array.from({ length: 8 }, (_, idx) =>
          createCardInstance(makeSyntheticCard({ name: `O-${idx}` }), 'opponent', `o-${idx}`)
        );
        const beforeSlash = sSlash.players.opponent.deck.map((c) => c.instanceId).join(',');
        let afterSlash = resolveSpellEffect(sSlash, 'player', findCard('Slash Charger'), []);
        assert.equal(afterSlash.pendingInteraction?.actionKind, 'SEARCH_DECK_TO_GY');
        afterSlash = step(afterSlash, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: [] });
        assert.notEqual(afterSlash.players.opponent.deck.map((c) => c.instanceId).join(','), beforeSlash);
      });
    });

    it('Boomerang Comet (DM03-003): puts itself into mana zone instead of graveyard on normal cast AND Shield Trigger cast', () => {
      const comet = findCard('Boomerang Comet');
      const s = createBaseState({ phase: 'MAIN', activePlayer: 'player' });
      const cHand = createCardInstance(comet, 'player', 'bc-hand');
      s.players.player.hand = [cHand];
      s.players.player.manaZone = Array.from({ length: 7 }, (_, i) => ({
        instanceId: `m-${i}`,
        card: i === 6 ? lightBlocker : waterCreature,
        isTapped: false
      }));
      const afterNormal = castSpell(s, 'player', 'bc-hand');
      assert.ok(afterNormal.players.player.manaZone.some((m) => m.instanceId === 'bc-hand'));
      assert.ok(!afterNormal.players.player.graveyard.some((g) => g.instanceId === 'bc-hand'));

      // Shield Trigger cast
      const stState = createBaseState({ activePlayer: 'opponent', phase: 'ATTACK' });
      const stComet = createShieldInstance(comet, 'player', 0);
      stState.players.player.shields = [stComet];
      stState.players.player.hand = [];
      stState.players.player.manaZone = [{ instanceId: 'pm-0', card: natureCreature, isTapped: false }];
      stState.pendingInteraction = {
        type: 'SHIELD_TRIGGER_RESOLUTION',
        player: 'player',
        shieldCards: [createCardInstance(comet, 'player', stComet.id)],
        triggers: [{ shieldId: stComet.id, card: comet }]
      };
      stState.players.player.hand.push(createCardInstance(comet, 'player', stComet.id));
      const afterST = resolveShieldTrigger(stState, stComet.id, true);
      assert.ok(afterST.players.player.manaZone.some((m) => m.instanceId === stComet.id));
      assert.ok(!afterST.players.player.graveyard.some((g) => g.instanceId === stComet.id));
    });

    it('Miracle Quest (DM05-019): draws on blocked combat breaks (Avalanche Giant), ignores Bolmeteus burns, and does not throw', () => {
      // A: Bolmeteus Steel Dragon burn must NOT draw via Miracle Quest
      let s1 = createBaseState({ phase: 'MAIN', activePlayer: 'player' });
      s1.players.player.hand = [];
      s1 = resolveSpellEffect(s1, 'player', findCard('Miracle Quest'), []);
      s1.players.player.battleZone = [makeInstance(bolmeteusDragon, 'player', 'bol-1')];
      s1.players.opponent.shields = [
        createShieldInstance(fillerFireCreature, 'opponent', 0),
        createShieldInstance(fillerFireCreature, 'opponent', 1)
      ];
      s1.phase = 'ATTACK';
      s1 = declareAttack(s1, 'bol-1', { type: 'shield', index: 0 });
      if (s1.pendingInteraction?.type === 'BLOCK_DECLARATION') s1 = declareBlock(s1, null);
      assert.equal(s1.players.player.hand.length, 0, 'Bolmeteus burns shields instead of breaking -> 0 Miracle Quest draw');

      // B: Avalanche Giant blocked breaks 1 shield -> Miracle Quest draws 2!
      let s2 = createBaseState({ phase: 'MAIN', activePlayer: 'player' });
      s2.players.player.hand = [];
      s2 = resolveSpellEffect(s2, 'player', findCard('Miracle Quest'), []);
      s2.players.player.battleZone = [makeInstance(avalancheGiant, 'player', 'ava-1')];
      s2.players.opponent.battleZone = [makeInstance(lightBlocker, 'opponent', 'o-blk')];
      s2.players.opponent.shields = [createShieldInstance(fillerFireCreature, 'opponent', 0)];
      s2.phase = 'ATTACK';
      s2 = declareAttack(s2, 'ava-1', { type: 'shield', index: 0 });
      assert.equal(s2.pendingInteraction?.type, 'BLOCK_DECLARATION');
      s2 = declareBlock(s2, 'o-blk');
      assert.equal(s2.players.player.hand.length, 2, 'Blocked Avalanche Giant broke 1 shield -> Miracle Quest draws 2');
    });

    it('Aura Pegasus (DM12-S05): fires CIP and summon watchers (Mist Rias / Aqua Hulcus) when revealing non-evo creature to BZ', () => {
      const s = createBaseState({ phase: 'MAIN', activePlayer: 'player' });
      s.players.player.hand = [];
      s.players.player.battleZone = [
        makeInstance(findCard('Aura Pegasus, Avatar of Life'), 'player', 'ap-1'),
        makeInstance(findCard('Mist Rias, Sonic Guardian'), 'player', 'mr-1')
      ];
      s.players.player.deck = [
        createCardInstance(waterCreature, 'player', 'top-hulcus'),
        createCardInstance(fillerFireCreature, 'player', 'd-2'),
        createCardInstance(fillerFireCreature, 'player', 'd-3')
      ];
      const after = bounceCreature(s, 'ap-1');
      // 1 draw from Aqua Hulcus CIP + 1 draw from Mist Rias watcher = 2 cards drawn!
      assert.equal(after.players.player.hand.length, 3); // bounced Aura Pegasus + 2 drawn
      assert.ok(after.players.player.battleZone.some((c) => c.card.name === 'Aqua Hulcus'));
    });

    it('Rollicking Totem / Royal Durian Evolution Dragon Bait Contract', () => {
      // With valid Armored Dragon bait in BZ -> Evolution Dragon enters onto bait
      const sWithBait = createBaseState({ phase: 'START_OF_TURN', activePlayer: 'player' });
      sWithBait.players.player.battleZone = [
        makeInstance(findCard('Rollicking Totem'), 'player', 'rt-1', { isTapped: true }),
        makeInstance(dragonFireCreature, 'player', 'bait-dragon')
      ];
      sWithBait.players.player.manaZone = [
        { instanceId: 'm-evo-d', card: evoDragonCreature, isTapped: false }
      ];
      const afterBait = resolveSilentSkill(sWithBait, 'rt-1', ['m-evo-d']);
      const evoOnBoard = afterBait.players.player.battleZone.find((c) => c.instanceId === 'm-evo-d');
      assert.ok(evoOnBoard, 'Evolution Dragon must be allowed into BZ when valid Dragon bait exists');
      assert.equal(evoOnBoard.evolvedOn?.length, 1);

      // Without valid bait in BZ -> Evolution Dragon cannot enter bare into BZ
      const sNoBait = createBaseState({ phase: 'START_OF_TURN', activePlayer: 'player' });
      sNoBait.players.player.battleZone = [
        makeInstance(findCard('Rollicking Totem'), 'player', 'rt-1', { isTapped: true })
      ];
      sNoBait.players.player.manaZone = [
        { instanceId: 'm-evo-d', card: evoDragonCreature, isTapped: false }
      ];
      const afterNoBait = resolveSilentSkill(sNoBait, 'rt-1', ['m-evo-d']);
      assert.ok(!afterNoBait.players.player.battleZone.some((c) => c.instanceId === 'm-evo-d'));
      assert.equal(afterNoBait.players.player.manaZone.length, 1);
    });

    it('Darkpact, Invincible Technology, Illusionary Merfolk, Bat Doctor & Snork La negative/optional contracts', () => {
      // Darkpact explicit targets=[] draws 0
      const dp = createBaseState();
      const afterDp = resolveSpellEffect(dp, 'player', findCard('Darkpact'), []);
      assert.equal(afterDp.players.player.manaZone.length, dp.players.player.manaZone.length);
      assert.equal(afterDp.players.player.hand.length, dp.players.player.hand.length);

      // Invincible Technology explicit targets=[] takes 0 & shuffles
      const itState = createBaseState();
      const afterIt = resolveSpellEffect(itState, 'player', findCard('Invincible Technology'), []);
      assert.equal(afterIt.players.player.hand.length, itState.players.player.hand.length);

      // Illusionary Merfolk without Cyber Lord draws 0 (not 1!)
      const mer = createBaseState();
      const mInst = makeInstance(findCard('Illusionary Merfolk'), 'player', 'im-1');
      mer.players.player.battleZone = [mInst];
      const afterMer = triggerCIP(mer, 'player', mInst);
      assert.equal(afterMer.players.player.hand.length, mer.players.player.hand.length);

      // Bat Doctor in non-interactive mode cannot return itself from GY
      const bdState = createBaseState({ interactiveHuman: false });
      const bdInst = makeInstance(findCard('Bat Doctor, Shadow of Undeath'), 'player', 'bd-1');
      bdState.players.player.battleZone = [bdInst];
      bdState.players.player.graveyard = [];
      const afterBd = destroyCreature(bdState, 'bd-1');
      assert.equal(afterBd.players.player.hand.length, bdState.players.player.hand.length);
      assert.ok(afterBd.players.player.graveyard.some((g) => g.instanceId === 'bd-1'));

      // Snork La must NOT trigger on self-inflicted mana destruction (e.g., Artisan Picora)
      const slState = createBaseState({ activePlayer: 'player' });
      const picora = makeInstance(findCard('Artisan Picora'), 'player', 'pic-1');
      slState.players.player.battleZone = [
        makeInstance(findCard('Snork La, Shrine Guardian'), 'player', 'sl-1'),
        picora
      ];
      slState.players.player.manaZone = [{ instanceId: 'pm-0', card: fillerFireCreature, isTapped: false }];
      const afterPic = triggerCIP(slState, 'player', picora);
      assert.equal(afterPic.players.player.manaZone.length, 0);
      assert.equal(afterPic.players.player.graveyard.length, 1);
    });

    it('Sync vs Interactive Safety & AI shouldAiSkipSpell: non-interactive never stalls, interactive prompts cleanly, AI casts resource spells', () => {
      // Forbos / Factory Shell Q / Split-Head Hydroturtle Q with interactiveHuman: false never stall for player
      const nonInt = createBaseState({ interactiveHuman: false });
      const forbos = makeInstance(findCard('Forbos, Sanctum Guardian Q'), 'player', 'fb-1');
      nonInt.players.player.battleZone = [forbos];
      nonInt.players.player.deck.push(createCardInstance(fireSpell, 'player', 'sp-1'));
      const afterForbos = triggerCIP(nonInt, 'player', forbos);
      assert.equal(afterForbos.pendingInteraction, null);

      // AI casts Boomerang Comet, Mana Crisis, Submarine Project instead of skipping
      for (const spellName of ['Boomerang Comet', 'Mana Crisis', 'Submarine Project']) {
        const aiState = createBaseState({ phase: 'MAIN', activePlayer: 'opponent' });
        const spell = findCard(spellName);
        const hInst = createCardInstance(spell, 'opponent', 'ai-spell');
        aiState.players.opponent.hand = [hInst];
        aiState.players.opponent.graveyard = [createCardInstance(fillerFireCreature, 'opponent', 'o-gy')];
        aiState.players.opponent.manaZone = Array.from({ length: 8 }, (_, idx) => ({
          instanceId: `om-${idx}`,
          card: idx < 4 ? waterCreature : natureCreature,
          isTapped: false
        }));
        aiState.players.opponent.manaZone.push(
          { instanceId: 'om-l', card: lightBlocker, isTapped: false },
          { instanceId: 'om-d', card: darkCreature, isTapped: false }
        );
        aiState.players.player.manaZone = [{ instanceId: 'pm-0', card: fillerFireCreature, isTapped: false }];
        const act = getAiAction(aiState, 'opponent');
        assert.equal(act?.type, 'CAST_SPELL', `AI must cast ${spellName} instead of skipping`);
      }

      // Enchanted Soil: Master AI casts when ramping from 4 mana with 2 GY creatures, and holds at 10 mana with 1 GY creature
      {
        const enchantedSoil = findCard('Enchanted Soil');
        const soilRampState = createBaseState({ phase: 'MAIN', activePlayer: 'opponent' });
        soilRampState.players.opponent.hand = [createCardInstance(enchantedSoil, 'opponent', 'ai-soil')];
        soilRampState.players.opponent.graveyard = [
          createCardInstance(fillerFireCreature, 'opponent', 'o-gy-1'),
          createCardInstance(lightBlocker, 'opponent', 'o-gy-2')
        ];
        soilRampState.players.opponent.manaZone = Array.from({ length: 4 }, (_, idx) => ({
          instanceId: `om-${idx}`,
          card: natureCreature,
          isTapped: false
        }));
        assert.equal(
          getAiAction(soilRampState, 'opponent')?.type,
          'CAST_SPELL',
          'AI must cast Enchanted Soil at 4 mana with 2 GY creatures to ramp'
        );

        const soilLateState = {
          ...soilRampState,
          players: {
            ...soilRampState.players,
            opponent: {
              ...soilRampState.players.opponent,
              graveyard: [createCardInstance(fillerFireCreature, 'opponent', 'o-gy-1')],
              manaZone: Array.from({ length: 10 }, (_, idx) => ({
                instanceId: `om-${idx}`,
                card: natureCreature,
                isTapped: false
              }))
            }
          }
        };
        assert.equal(
          getAiAction(soilLateState, 'opponent')?.type,
          'PASS_PHASE',
          'Master AI holds Enchanted Soil at 10 mana with only 1 GY creature instead of wasting card advantage'
        );
      }

      // Divine Riptide: Master AI holds when throwing away a 10-vs-1 mana lead, yet casts at 10-vs-10 mana when opponent already holds a full hand
      {
        const divineRiptide = findCard('Divine Riptide');
        const ripLeadState = createBaseState({ phase: 'MAIN', activePlayer: 'opponent' });
        ripLeadState.players.opponent.hand = [createCardInstance(divineRiptide, 'opponent', 'ai-rip')];
        ripLeadState.players.opponent.manaZone = Array.from({ length: 10 }, (_, idx) => ({
          instanceId: `om-${idx}`,
          card: waterCreature,
          isTapped: false
        }));
        ripLeadState.players.player.manaZone = [{ instanceId: 'pm-0', card: fillerFireCreature, isTapped: false }];
        assert.equal(
          getAiAction(ripLeadState, 'opponent')?.type,
          'PASS_PHASE',
          'Master AI holds Divine Riptide when ahead 10 mana to 1'
        );

        const ripParityState = {
          ...ripLeadState,
          players: {
            ...ripLeadState.players,
            player: {
              ...ripLeadState.players.player,
              hand: Array.from({ length: 6 }, (_, idx) => createCardInstance(fillerFireCreature, 'player', `ph-${idx}`)),
              manaZone: Array.from({ length: 12 }, (_, idx) => ({
                instanceId: `pm-${idx}`,
                card: fillerFireCreature,
                isTapped: false
              }))
            }
          }
        };
        assert.equal(
          getAiAction(ripParityState, 'opponent')?.type,
          'CAST_SPELL',
          'Master AI casts Divine Riptide when erasing opponent 12-mana & 6-card lead'
        );
      }

      // Rise and Shine: Master AI skips when deck has 0 blockers, yet casts when deck contains blockers
      {
        const riseAndShine = findCard('Rise and Shine');
        const riseZeroState = createBaseState({ phase: 'MAIN', activePlayer: 'opponent' });
        riseZeroState.players.opponent.hand = [createCardInstance(riseAndShine, 'opponent', 'ai-rise')];
        riseZeroState.players.opponent.manaZone = Array.from({ length: 4 }, (_, idx) => ({
          instanceId: `om-${idx}`,
          card: idx < 2 ? lightBlocker : waterCreature,
          isTapped: false
        }));
        assert.equal(
          getAiAction(riseZeroState, 'opponent')?.type,
          'PASS_PHASE',
          'Master AI holds Rise and Shine when deck contains 0 blockers'
        );

        const riseBlockerState = {
          ...riseZeroState,
          players: {
            ...riseZeroState.players,
            opponent: {
              ...riseZeroState.players.opponent,
              deck: Array.from({ length: 12 }, (_, idx) => createCardInstance(lightBlocker, 'opponent', `od-${idx}`))
            }
          }
        };
        assert.equal(
          getAiAction(riseBlockerState, 'opponent')?.type,
          'CAST_SPELL',
          'Master AI casts Rise and Shine when deck contains blockers'
        );
      }

      // Psychic Shaper: Master AI skips on 0-Water deck, casts when deck contains Water cards
      {
        const psychicShaper = findCard('Psychic Shaper');
        const shaperZeroState = createBaseState({ phase: 'MAIN', activePlayer: 'opponent' });
        shaperZeroState.players.opponent.hand = [createCardInstance(psychicShaper, 'opponent', 'ai-ps')];
        shaperZeroState.players.opponent.manaZone = Array.from({ length: 6 }, (_, idx) => ({
          instanceId: `om-${idx}`,
          card: waterCreature,
          isTapped: false
        }));
        assert.equal(
          getAiAction(shaperZeroState, 'opponent')?.type,
          'PASS_PHASE',
          'Master AI holds Psychic Shaper when deck contains 0 Water cards'
        );

        const shaperWaterState = {
          ...shaperZeroState,
          players: {
            ...shaperZeroState.players,
            opponent: {
              ...shaperZeroState.players.opponent,
              deck: Array.from({ length: 16 }, (_, idx) => createCardInstance(waterCreature, 'opponent', `ow-${idx}`))
            }
          }
        };
        assert.equal(
          getAiAction(shaperWaterState, 'opponent')?.type,
          'CAST_SPELL',
          'Master AI casts Psychic Shaper when deck contains Water cards'
        );
      }

      // Counts as draw -> Gigavrand triggers when Cosmic Nebula + Turn Draw >= 2, does NOT trigger on Psychic Shaper
      const gState = createBaseState({ phase: 'START_OF_TURN', activePlayer: 'player' });
      gState.players.opponent.battleZone = [makeInstance(gigavrandCard, 'opponent', 'gv-1')];
      gState.players.player.battleZone = [makeInstance(findCard('Cosmic Nebula'), 'player', 'cn-1')];
      let gAfter = startTurn(gState);
      assert.equal(gAfter.players.player.cardsDrawnThisTurn, 2);
      gAfter = endTurn(gAfter);
      assert.equal(gAfter.players.player.hand.length, 0, 'Gigavrand must discard hand after 2+ draws');
    });
  });
});
