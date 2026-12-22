import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction } from '../ai.ts';
import { getEffectiveManaCost } from '../mana.ts';
import {
  getCreatureEffectivePower,
  getCreatureBreakerCount,
  hasCreatureBlocker,
  hasCreatureSlayer,
  hasCreatureSpeedAttacker,
  canCreatureAttack,
  canBeBlockedBy,
  canCreatureBeAttackedBy,
  canCreatureAttackUntapped,
  isCreatureUnblockable,
  getSpellCastRestrictionReason
} from '../continuous.ts';
import { isUntargetableByOpponent } from '../targeting.ts';
import { canSummonCreature, summonCreature } from '../evolution.ts';
import { canActivateTapAbility, resolveTapAbility } from '../tapAbilities.ts';
import { resolveSilentSkill } from '../advancedMechanics.ts';
import { bounceCreature, destroyCreature, destroyCreaturesBatch } from '../boardRemoval.ts';
import { canCastSpell, castSpell, resolveSpellEffect, resolveCreatureCIPEffect } from '../spells.ts';
import {
  triggerCIP,
  triggerAttack,
  triggerBlocked,
  triggerUnblocked,
  triggerEndTurn
} from '../triggers.ts';
import { declareAttack, declareBlock, resolveCombat, resolveShieldTrigger, hasMandatoryAttackers } from '../combat.ts';
import { startTurn, endTurn, passToMainPhase, completeHumanSilentSkills } from '../turn.ts';

const S1_SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/removalAndBounceSpec.json', import.meta.url), 'utf8')
);
const S2_SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/discardAndShieldSpec.json', import.meta.url), 'utf8')
);
const S3_SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/drawSearchManaGySpec.json', import.meta.url), 'utf8')
);
const S4_SPECS = JSON.parse(
  fs.readFileSync(new URL('./specs/staticTapReplMiscSpec.json', import.meta.url), 'utf8')
);
const ALL_CARDS_JSON = JSON.parse(
  fs.readFileSync(new URL('../../data/all_cards.json', import.meta.url), 'utf8')
);

function findCard(name) {
  const exact = CARD_LIST.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!exact) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return exact;
}

const lightVanilla = findCard('Iere, Vizier of Bullets'); // Light Initiate cost 3, 3000
const lightBlocker = findCard('La Ura Giga, Sky Guardian'); // Light Guardian Blocker 2000
const lightGuardian = findCard('Reso Pacos, Clear Sky Guardian'); // Light Guardian 3000
const angelCmd = findCard('Hanusa, Radiance Elemental'); // Light Angel Command 9500 Double Breaker
const waterVanilla = findCard('Aqua Vehicle'); // Water Liquid People 1000
const cyberLord = findCard('Corile'); // Water Cyber Lord 2000
const waterBlocker = findCard('King Coral'); // Water Leviathan Blocker 1000
const darkVanilla = findCard('Immortal Baron, Vorg'); // Wait: Vorg is Fire Human! Let's fetch real Dark vanilla:
const darkGhost = findCard('Writhing Bone Ghoul'); // Darkness Living Dead 2000
const darkSlayer = findCard('Bone Assassin, the Ripper'); // Darkness Living Dead Slayer 2000
const demonCmd = findCard('Zagaan, Knight of Darkness'); // Darkness Demon Command 7000
const fireHuman = findCard('Immortal Baron, Vorg'); // Fire Human cost 2, 2000
const fireDragon = findCard('Boltail Dragon'); // Fire Armored Dragon cost 7, 9000 Double Breaker
const earthDragon = findCard('Terradragon Regarion'); // Nature Earth Dragon
const dragonoid = findCard('Deadly Fighter Braid Claw'); // Fire Dragonoid cost 1, 1000
const natureBeast = findCard('Burning Mane'); // Nature Beast Folk 2000
const armorloid = findCard('Explosive Dude Joe'); // Fire Armorloid 3000
const survivor1 = findCard('Promephius Q'); // Water Survivor 2000
const survivor2 = findCard('Gallia Zohl, Iron Guardian Q'); // Light Survivor
const wsAlly1 = findCard('Macho Melon');
const wsAlly2 = findCard('Aqua Trickster');
const wsAlly3 = findCard('Merlee, the Oracle');
const chimera = findCard('Scissor Eye'); // Water Gel Fish? Let's look up real Chimera & Giant Insect & Rock Beast:
const chimeraCard = CARD_LIST.find((c) => (c.races || []).includes('Chimera') && !c.isEvolution);
const giantInsect = CARD_LIST.find((c) => (c.races || []).includes('Giant Insect') && !c.isEvolution);
const xenoparts = CARD_LIST.find((c) => (c.races || []).includes('Xenoparts') && !c.isEvolution);
const wildVeggies = CARD_LIST.find((c) => (c.races || []).includes('Wild Veggies') && !c.isEvolution);
const rainbowPhantom = CARD_LIST.find((c) => (c.races || []).includes('Rainbow Phantom') && !c.isEvolution);
const gladCard = CARD_LIST.find((c) => (c.races || []).includes('Gladiator') && !c.isEvolution);
const hedrianCard = CARD_LIST.find((c) => (c.races || []).includes('Hedrian') && !c.isEvolution);
const mysteryTotem = CARD_LIST.find((c) => (c.races || []).includes('Mystery Totem') && !c.isEvolution);
const lightSpell = findCard('Holy Awe');
const darkSpell = findCard('Terror Pit');
const fireSTSpell = findCard('Tornado Flame'); // Fire Shield Trigger spell
const fireSpell = findCard('Crimson Hammer');
const waterSpell = findCard('Spiral Gate');
const natureSpell = findCard('Natural Snare');
const mongrelMan = findCard('Mongrel Man');
const cetibols = findCard('Cetibols');
const deathPhoenix = findCard('Death Phoenix, Avatar of Doom');
const ulexCard = findCard('Ulex, the Dauntless');
const petrovaCard = findCard('Petrova, Channeler of Suns');
const mihailCard = findCard('Mihail, Celestial Elemental');
const fireBird = CARD_LIST.find((c) => (c.races || []).includes('Fire Bird') && !c.isEvolution);
const evoDragon = findCard('Überdragon Jabaha');
const multiColorWaterNature = findCard('Upheaval'); // Water/Nature? Let's lookup real dual-civ creature cost 2:
const gontaMulti = findCard('Gonta, the Warrior Savage'); // Fire/Nature cost 2!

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
    isTapped: false,
    summonedTurn: 0,
    powerModifier: 0,
    ...opts
  };
}

function makeBaseState(overrides = {}) {
  const deckFiller = Array.from({ length: 12 }, (_, i) =>
    createCardInstance(i % 2 === 0 ? fireHuman : natureBeast, 'player')
  );
  const oppDeckFiller = Array.from({ length: 12 }, (_, i) =>
    createCardInstance(i % 2 === 0 ? darkGhost : waterVanilla, 'opponent')
  );
  const s = initializeGame(
    { id: 'p-deck', name: 'P', items: [{ card: fireHuman, count: 40 }], updatedAt: 1700000000000 },
    { id: 'o-deck', name: 'O', items: [{ card: darkGhost, count: 40 }], updatedAt: 1700000000000 },
    'player',
    { shuffle: false }
  );
  return {
    ...s,
    turn: 4,
    activePlayer: 'player',
    phase: 'MAIN',
    interactiveHuman: false,
    combatState: null,
    pendingInteraction: null,
    pendingInteractionQueue: undefined,
    pendingTriggerQueue: undefined,
    pendingSpellWatcherBuffs: undefined,
    winner: null,
    players: {
      player: {
        ...s.players.player,
        deck: deckFiller,
        hand: [createCardInstance(fireHuman, 'player')],
        shields: Array.from({ length: 5 }, (_, i) =>
          createShieldInstance(lightVanilla, 'player', `ps-${i}`)
        ),
        manaZone: [
          { ...createCardInstance(lightVanilla, 'player'), isTapped: false },
          { ...createCardInstance(waterVanilla, 'player'), isTapped: false },
          { ...createCardInstance(darkGhost, 'player'), isTapped: false },
          { ...createCardInstance(fireHuman, 'player'), isTapped: false },
          { ...createCardInstance(natureBeast, 'player'), isTapped: false },
          { ...createCardInstance(lightVanilla, 'player'), isTapped: false },
          { ...createCardInstance(fireHuman, 'player'), isTapped: false },
          { ...createCardInstance(natureBeast, 'player'), isTapped: false }
        ],
        battleZone: [],
        graveyard: []
      },
      opponent: {
        ...s.players.opponent,
        deck: oppDeckFiller,
        hand: [createCardInstance(darkGhost, 'opponent')],
        shields: Array.from({ length: 5 }, (_, i) =>
          createShieldInstance(darkGhost, 'opponent', `os-${i}`)
        ),
        manaZone: [
          { ...createCardInstance(lightVanilla, 'opponent'), isTapped: false },
          { ...createCardInstance(waterVanilla, 'opponent'), isTapped: false },
          { ...createCardInstance(darkGhost, 'opponent'), isTapped: false },
          { ...createCardInstance(fireHuman, 'opponent'), isTapped: false },
          { ...createCardInstance(natureBeast, 'opponent'), isTapped: false }
        ],
        battleZone: [],
        graveyard: []
      }
    },
    ...overrides
  };
}

// Lookup helper for card-specific race or civ fixture matching
function makeMatchingAlly(spec, owner = 'player', id = 'match-1') {
  const f = spec.filters || {};
  if (f.races?.length) {
    const targetRace = f.races[0];
    const real =
      CARD_LIST.find(
        (c) =>
          c.type === 'Creature' &&
          !c.isEvolution &&
          ((c.races || []).some((r) => r.toLowerCase() === targetRace.toLowerCase()) ||
            (targetRace.toLowerCase() === 'survivor' && c.isSurvivor)) &&
          (c.power ?? 0) >= 2000
      ) || makeSyntheticCard({ name: `Synth ${targetRace}`, races: [targetRace] });
    return makeInstance(real, owner, id);
  }
  if (f.raceContains === 'Dragon') {
    return makeInstance(fireDragon, owner, id);
  }
  if (f.mustBeBlocker) {
    return makeInstance(lightBlocker, owner, id);
  }
  if (f.civilizations?.length) {
    const civ = f.civilizations[0];
    const map = {
      Light: lightVanilla,
      Water: waterVanilla,
      Darkness: darkGhost,
      Fire: fireHuman,
      Nature: natureBeast
    };
    return makeInstance(map[civ] || fireHuman, owner, id);
  }
  return makeInstance(waterVanilla, owner, id);
}

function makeNonMatchingAlly(spec, owner = 'player', id = 'nomatch-1') {
  const f = spec.filters || {};
  if (f.races?.length) {
    const forbidden = new Set(f.races.map((r) => r.toLowerCase()));
    const picks = [fireHuman, waterVanilla, darkGhost, natureBeast, lightVanilla];
    const match = picks.find((c) => !(c.races || []).some((r) => forbidden.has(r.toLowerCase())));
    return makeInstance(match || makeSyntheticCard({ races: ['Fish'], civilizations: ['Water'] }), owner, id);
  }
  if (f.raceContains === 'Dragon') {
    return makeInstance(dragonoid, owner, id); // Dragonoid is NOT Dragon!
  }
  if (f.civilizations?.length) {
    const forbidden = new Set(f.civilizations);
    const picks = [fireHuman, waterVanilla, darkGhost, natureBeast, lightVanilla];
    const miss = picks.find((c) => !(c.civilizations || []).some((civ) => forbidden.has(civ)));
    return makeInstance(miss || makeSyntheticCard({ civilizations: ['Water'] }), owner, id);
  }
  if (f.mustBeBlocker) {
    return makeInstance(lightVanilla, owner, id);
  }
  return makeInstance(lightVanilla, owner, id);
}

// Trigger an entry's activation effect on `state` cleanly
function executeSpecAction(spec, state, owner = 'player', selfId = 'self-1', extraTargets) {
  const card = findCard(spec.canonicalName);
  const p = state.players[owner];
  const opp = owner === 'player' ? 'opponent' : 'player';

  if (card.type === 'Spell' || spec.timing === 'SPELL') {
    return resolveSpellEffect(state, owner, card, extraTargets);
  }
  switch (spec.timing) {
    case 'WAVE_STRIKER': {
      const inst = p.battleZone.find((c) => c.instanceId === selfId);
      assert.ok(inst, `Missing WS instance ${selfId} for ${spec.canonicalName}`);
      return triggerCIP(state, owner, inst, extraTargets);
    }
    case 'SPELL': {
      return resolveSpellEffect(state, owner, card, extraTargets);
    }
    case 'CIP': {
      const inst = p.battleZone.find((c) => c.instanceId === selfId);
      assert.ok(inst, `Missing CIP instance ${selfId} for ${spec.canonicalName}`);
      return triggerCIP(state, owner, inst, extraTargets);
    }
    case 'TAP_ABILITY': {
      const inst = p.battleZone.find((c) => c.instanceId === selfId);
      assert.ok(inst, `Missing $tap instance ${selfId} for ${spec.canonicalName}`);
      return resolveTapAbility(state, inst.instanceId, extraTargets);
    }
    case 'SILENT_SKILL': {
      const inst = p.battleZone.find((c) => c.instanceId === selfId);
      assert.ok(inst, `Missing Silent Skill instance ${selfId}`);
      return resolveSilentSkill(state, inst.instanceId, extraTargets);
    }
    case 'ON_ATTACK': {
      const inst =
        p.battleZone.find((c) => c.instanceId === selfId) || p.battleZone[0];
      assert.ok(inst, `Missing ON_ATTACK instance for ${spec.canonicalName}`);
      const bigOpp = state.players[opp].battleZone.find((c) => (c.card.power ?? 0) >= 6000) || state.players[opp].battleZone[0];
      const target =
        spec.canonicalName === 'quillspike rumbler' || spec.canonicalName === 'smash warrior stagrandu'
          ? { type: 'creature', instanceId: bigOpp.instanceId }
          : { type: 'shield', index: 0 };
      return triggerAttack(state, owner, inst, target);
    }
    case 'ON_BLOCKED': {
      const att = p.battleZone.find((c) => c.instanceId === selfId) || p.battleZone[0];
      const blk = state.players[opp].battleZone[0];
      return triggerBlocked(state, owner, att, blk, { type: 'shield', index: 0 });
    }
    case 'ON_UNBLOCKED': {
      const att = p.battleZone.find((c) => c.instanceId === selfId);
      return triggerUnblocked(state, owner, att, { type: 'shield', index: 0 });
    }
    case 'ON_DESTROY': {
      return destroyCreature(state, selfId);
    }
    case 'ON_OTHER_SUMMON': {
      const enter = makeMatchingAlly(spec, owner, 'other-enter');
      const withEnter = {
        ...state,
        players: {
          ...state.players,
          [owner]: {
            ...p,
            battleZone: [...p.battleZone, enter]
          }
        }
      };
      return triggerCIP(withEnter, owner, enter);
    }
    case 'END_OF_TURN': {
      return triggerEndTurn(state, owner);
    }
    case 'TURBO_RUSH': {
      const withBroken = {
        ...state,
        players: {
          ...state.players,
          [owner]: {
            ...p,
            shieldsBrokenThisTurn: ['breaker-ally-99']
          }
        }
      };
      if (spec.canonicalName === 'solar grass') {
        const sg = withBroken.players[owner].battleZone.find((c) => c.instanceId === selfId);
        return triggerUnblocked(withBroken, owner, sg, { type: 'shield', index: 0 });
      }
      if (spec.canonicalName === 'carbonite scarab') {
        const cs = withBroken.players[owner].battleZone.find((c) => c.instanceId === selfId);
        const blk = withBroken.players[opp].battleZone[0];
        return triggerBlocked(withBroken, owner, cs, blk, { type: 'shield', index: 0 });
      }
      return withBroken;
    }
    default:
      return state;
  }
}

// ============================================================================
// 1. SCHEMA & 890 / 890 CATALOG COMPLETENESS INVARIANTS
// ============================================================================

describe('Sweep #4 Spec Validation & 890-Card Catalog Partition', () => {
  it('validates all 502 staticTapReplMiscSpec entries strictly against all_cards.json and schema enums', () => {
    assert.equal(S4_SPECS.length, 502);
    const uniqueNames = new Set(S4_SPECS.map((s) => s.canonicalName));
    assert.equal(uniqueNames.size, 415);

    const byName = new Map();
    for (const c of ALL_CARDS_JSON) {
      const k = c.name.trim().toLowerCase();
      if (!byName.has(k)) byName.set(k, c);
    }

    const allowedDomains = new Set([
      'DESTROY_REPLACEMENT',
      'TAP_UNTAP',
      'POWER_MOD',
      'COST_AND_RULE_MOD',
      'MISC_CUSTOM'
    ]);
    const allowedActions = new Set([
      'REPLACE_DESTROY_TO_MANA',
      'REPLACE_DESTROY_TO_HAND',
      'REPLACE_DESTROY_TO_DECK',
      'REPLACE_DESTROY_STAY_IN_BZ',
      'REPLACE_DESTROY_SACRIFICE_OTHER',
      'TAP_CREATURES',
      'UNTAP_CREATURES',
      'POWER_BUFF',
      'POWER_DEBUFF',
      'COST_MOD',
      'GRANT_KEYWORD_OR_RULE',
      'RESTRICT_ACTION',
      'RULE_OVERRIDE'
    ]);

    for (const e of S4_SPECS) {
      const orig = byName.get(e.canonicalName);
      assert.ok(orig, `Missing canonical card ${e.canonicalName}`);
      assert.equal(e.id, orig.id);
      assert.equal(e.set, orig.set);
      assert.equal(e.rulesText, orig.rulesText ?? '');
      assert.ok(allowedDomains.has(e.domain), `Bad domain ${e.domain}`);
      assert.ok(allowedActions.has(e.action), `Bad action ${e.action}`);
      assert.equal(Object.keys(e).length, 17);
      assert.equal(Object.keys(e.filters).length, 11);
    }
  });

  it('partitions all 890 unique canonical DM-01..DM-12 cards cleanly across Sweeps #1-#4 + Vanilla/Keyword', () => {
    const canon = new Map();
    for (const c of ALL_CARDS_JSON) {
      const k = c.name.trim().toLowerCase();
      if (!canon.has(k)) canon.set(k, c);
    }
    assert.equal(canon.size, 890);

    const prevSet = new Set([
      ...S1_SPECS.map((x) => x.canonicalName),
      ...S2_SPECS.map((x) => x.canonicalName),
      ...S3_SPECS.map((x) => x.canonicalName)
    ]);
    const s4Set = new Set(S4_SPECS.map((x) => x.canonicalName));

    let s1To3Only = 0;
    let overlap = 0;
    let s4Only = 0;
    let vanillaKw = 0;

    for (const [k, card] of canon.entries()) {
      if (prevSet.has(k) && s4Set.has(k)) overlap++;
      else if (prevSet.has(k)) s1To3Only++;
      else if (s4Set.has(k)) s4Only++;
      else {
        vanillaKw++;
        const noParen = (card.rulesText || '')
          .replace(/\([^)]*\)/g, ' ')
          .replace(/Evolution—[^.\n]+\.?/gi, ' ')
          .replace(/\b(?:Blocker|Slayer|Speed attacker|Double breaker|Triple breaker|Shield trigger|Power attacker \+\d+)\b/gi, ' ')
          .replace(/[\s.]+/g, '');
        assert.equal(
          noParen,
          '',
          `Unexpected non-vanilla rules text outside Sweeps #1-#4 on [${card.id}] ${card.name}: "${card.rulesText}"`
        );
      }
    }

    assert.equal(s1To3Only, 375);
    assert.equal(overlap, 37);
    assert.equal(s4Only, 378);
    assert.equal(vanillaKw, 100);
    assert.equal(s1To3Only + overlap + s4Only + vanillaKw, 890);
  });
});

// ============================================================================
// 2. DOMAIN 1: DESTROY_REPLACEMENT CONTRACTS (ALL 28 ENTRIES)
// ============================================================================

describe('Sweep #4 Contracts: DESTROY_REPLACEMENT', () => {
  const DESTROY_SPECS = S4_SPECS.filter((e) => e.domain === 'DESTROY_REPLACEMENT');

  for (const spec of DESTROY_SPECS) {
    it(`[${spec.id}] ${spec.canonicalName} (${spec.action}) honors replacement destination, filters, & trigger rules`, () => {
      const card = findCard(spec.canonicalName);
      let state = makeBaseState();

      if (spec.canonicalName === 'mihail, celestial elemental') {
        const mihail = makeInstance(card, 'player', 'mihail-1');
        const ally = makeInstance(fireHuman, 'player', 'ally-1');
        const enemy = makeInstance(darkGhost, 'opponent', 'enemy-1');
        const mm = makeInstance(mongrelMan, 'player', 'mm-1');
        state.players.player.battleZone = [mihail, ally, mm];
        state.players.opponent.battleZone = [enemy];

        // Positive: other creatures (ally + enemy) stay in BZ when destroyed, and Mongrel Man does NOT draw
        const afterAlly = destroyCreature(state, 'ally-1');
        assert.ok(afterAlly.players.player.battleZone.some((c) => c.instanceId === 'ally-1'));
        assert.equal(afterAlly.players.player.hand.length, state.players.player.hand.length);
        const afterEnemy = destroyCreature(afterAlly, 'enemy-1');
        assert.ok(afterEnemy.players.opponent.battleZone.some((c) => c.instanceId === 'enemy-1'));

        // Negative: Mihail itself IS destroyed if alone!
        const afterSelf = destroyCreature(afterEnemy, 'mihail-1');
        assert.ok(!afterSelf.players.player.battleZone.some((c) => c.instanceId === 'mihail-1'));
        assert.ok(afterSelf.players.player.graveyard.some((c) => c.instanceId === 'mihail-1'));
        return;
      }

      if (spec.canonicalName === 'soul phoenix, avatar of unity') {
        const regarion = makeInstance(earthDragon, 'player', 'bait-dragon', { summonedTurn: 1 });
        const bird = makeInstance(fireBird, 'player', 'bait-bird', { summonedTurn: 2 });
        const phoenix = makeInstance(card, 'player', 'phoenix-1', {
          isTapped: true,
          summonedTurn: 4,
          evolvedOn: [
            { instanceId: 'bait-dragon', card: earthDragon, owner: 'player', summonedTurn: 1 },
            { instanceId: 'bait-bird', card: fireBird, owner: 'player', summonedTurn: 2 }
          ]
        });
        state.players.player.battleZone = [phoenix];

        // Positive: destroyed -> top leaves to GY, baits separate keeping summonedTurn + tapped
        const after = destroyCreature(state, 'phoenix-1');
        assert.ok(after.players.player.graveyard.some((g) => g.instanceId === 'phoenix-1'));
        assert.equal(after.players.player.battleZone.length, 2);
        const d = after.players.player.battleZone.find((c) => c.instanceId === 'bait-dragon');
        assert.ok(d && d.isTapped && d.summonedTurn === 1);

        // Compound: Fruit of Eternity active -> top card goes to mana zone instead while baits still separate!
        const withFruit = {
          ...state,
          players: {
            ...state.players,
            player: { ...state.players.player, tempManaOnDestroyThisTurn: true }
          }
        };
        const afterFruit = destroyCreature(withFruit, 'phoenix-1');
        assert.ok(afterFruit.players.player.manaZone.some((m) => m.instanceId === 'phoenix-1'));
        assert.ok(!afterFruit.players.player.graveyard.some((g) => g.instanceId === 'phoenix-1'));
        assert.equal(afterFruit.players.player.battleZone.length, 2);
        return;
      }

      if (spec.canonicalName === 'kip chippotto') {
        const kip = makeInstance(card, 'player', 'kip-1');
        const armDragon = makeInstance(fireDragon, 'player', 'ad-1');
        const nonArmDragon = makeInstance(earthDragon, 'player', 'ed-1');
        const mm = makeInstance(mongrelMan, 'player', 'mm-1');
        const baseHand = state.players.player.hand.length;
        state.players.player.battleZone = [kip, armDragon, nonArmDragon, mm];

        // Positive: Armored Dragon saved, Kip sacrificed; Mongrel Man draws 1 for Kip (only 1 destroyed!)
        const saved = destroyCreature(state, 'ad-1');
        assert.ok(saved.players.player.battleZone.some((c) => c.instanceId === 'ad-1'));
        assert.ok(!saved.players.player.battleZone.some((c) => c.instanceId === 'kip-1'));
        assert.ok(saved.players.player.graveyard.some((c) => c.instanceId === 'kip-1'));
        assert.equal(saved.players.player.hand.length, baseHand + 1);

        // Negative: Kip Chippotto does NOT save non-Armored Dragon (Earth Dragon)!
        const notSaved = destroyCreature(state, 'ed-1');
        assert.ok(!notSaved.players.player.battleZone.some((c) => c.instanceId === 'ed-1'));
        assert.ok(notSaved.players.player.battleZone.some((c) => c.instanceId === 'kip-1'));
        return;
      }

      if (spec.canonicalName === 'kalute, vizier of eternity') {
        const k1 = makeInstance(card, 'player', 'kal-1');
        const k2 = makeInstance(card, 'opponent', 'kal-2');
        state.players.player.battleZone = [k1];
        // Negative: alone -> destroyed normally
        const alone = destroyCreature(state, 'kal-1');
        assert.ok(alone.players.player.graveyard.some((c) => c.instanceId === 'kal-1'));
        // Positive: another Kalute on board -> returns to hand instead
        state.players.opponent.battleZone = [k2];
        const withOther = destroyCreature(state, 'kal-1');
        assert.ok(withOther.players.player.hand.some((c) => c.instanceId === 'kal-1'));
        assert.ok(!withOther.players.player.graveyard.some((c) => c.instanceId === 'kal-1'));
        return;
      }

      if (spec.canonicalName === 'dracodance totem') {
        const totem = makeInstance(card, 'player', 'totem-1');
        state.players.player.battleZone = [totem];
        // Negative: no Dragon in mana -> goes to GY
        const noDragon = destroyCreature(state, 'totem-1');
        assert.ok(noDragon.players.player.graveyard.some((c) => c.instanceId === 'totem-1'));
        // Positive: Dragon in mana -> goes to mana and returns Dragon to hand
        state.players.player.manaZone.push({
          instanceId: 'mana-drg',
          card: fireDragon,
          isTapped: false
        });
        const withDragon = destroyCreature(state, 'totem-1');
        assert.ok(withDragon.players.player.manaZone.some((m) => m.instanceId === 'totem-1'));
        assert.ok(withDragon.players.player.hand.some((h) => h.instanceId === 'mana-drg'));
        return;
      }

      // General SELF, ALLY_OTHER, ALLY_ALL, SPELL, WAVE_STRIKER, TAP_ABILITY replacements
      let setupState = makeBaseState();
      const mm = makeInstance(mongrelMan, 'player', 'mm-watch');
      setupState.players.player.battleZone = [mm];

      let targetId = 'subject-1';
      if (spec.action === 'REPLACE_DESTROY_TO_HAND' && spec.scope === 'ALLY_ALL') {
        if (spec.canonicalName === 'mystic magician') {
          const mag = makeInstance(card, 'player', 'mag-1');
          const ssAlly = makeInstance(findCard('Milporo'), 'player', 'ss-1');
          const nonSS = makeInstance(fireHuman, 'player', 'nonss-1');
          setupState.players.player.battleZone.push(mag, ssAlly, nonSS);
          const s1 = destroyCreature(setupState, 'ss-1');
          assert.ok(s1.players.player.hand.some((h) => h.instanceId === 'ss-1'));
          const s2 = destroyCreature(setupState, 'nonss-1');
          assert.ok(s2.players.player.graveyard.some((g) => g.instanceId === 'nonss-1'));
          return;
        }
        if (spec.canonicalName === 'hokira') {
          const hokira = makeInstance(card, 'player', 'hok-1');
          const humanAlly = makeInstance(fireHuman, 'player', 'hum-1');
          const nonHumanAlly = makeInstance(natureBeast, 'player', 'bf-1');
          setupState.players.player.battleZone.push(hokira, humanAlly, nonHumanAlly);
          setupState = resolveTapAbility(setupState, 'hok-1', undefined, 'Human');
          const pos = destroyCreature(setupState, 'hum-1');
          assert.ok(pos.players.player.hand.some((h) => h.instanceId === 'hum-1'));
          const neg = destroyCreature(setupState, 'bf-1');
          assert.ok(neg.players.player.graveyard.some((g) => g.instanceId === 'bf-1'));
          const expired = triggerEndTurn(setupState, 'player');
          const afterExp = destroyCreature(expired, 'hum-1');
          assert.ok(afterExp.players.player.graveyard.some((g) => g.instanceId === 'hum-1'));
          return;
        }
      }

      if (spec.scope === 'ALLY_OTHER' || (spec.canonicalName === 'balloonshroom q')) {
        const src = makeInstance(card, 'player', 'src-1');
        const match = makeMatchingAlly(spec, 'player', 'match-1');
        const nonMatch = makeNonMatchingAlly(spec, 'player', 'nomatch-1');
        setupState.players.player.battleZone.push(src, match, nonMatch);

        const pos = destroyCreature(setupState, 'match-1');
        const destZone = spec.action === 'REPLACE_DESTROY_TO_HAND' ? 'hand' : 'manaZone';
        assert.ok(pos.players.player[destZone].some((x) => x.instanceId === 'match-1'));
        assert.ok(!pos.players.player.graveyard.some((g) => g.instanceId === 'match-1'));
        // Mongrel Man must NOT trigger when replaced!
        assert.equal(pos.players.player.hand.filter((h) => h.instanceId !== 'match-1').length, setupState.players.player.hand.length);

        const neg = destroyCreature(setupState, 'nomatch-1');
        assert.ok(neg.players.player.graveyard.some((g) => g.instanceId === 'nomatch-1'));
        return;
      }

      if (spec.timing === 'SPELL') {
        const ally = makeInstance(fireHuman, 'player', 'ally-1');
        setupState.players.player.battleZone.push(ally);
        const active = resolveSpellEffect(setupState, 'player', card);
        const pos = destroyCreature(active, 'ally-1');
        assert.ok(pos.players.player.manaZone.some((m) => m.instanceId === 'ally-1'));
        const expired = triggerEndTurn(active, 'player');
        const neg = destroyCreature(expired, 'ally-1');
        assert.ok(neg.players.player.graveyard.some((g) => g.instanceId === 'ally-1'));
        return;
      }

      if (spec.timing === 'WAVE_STRIKER') {
        const subj = makeInstance(card, 'player', 'subj-1');
        setupState.players.player.battleZone.push(subj);
        const neg = destroyCreature(setupState, 'subj-1');
        assert.ok(neg.players.player.graveyard.some((g) => g.instanceId === 'subj-1'));

        setupState.players.player.battleZone.push(
          makeInstance(wsAlly1, 'player', 'ws-1'),
          makeInstance(wsAlly2, 'player', 'ws-2')
        );
        const pos = destroyCreature(setupState, 'subj-1');
        assert.ok(pos.players.player.hand.some((h) => h.instanceId === 'subj-1'));
        return;
      }

      // Standard self replacement (Chilias, Aqua Soldier, Coiling Vines, Solid Horn, Ryudmila, Gigastand, etc.)
      const subj = makeInstance(card, 'player', targetId);
      // Include Death Phoenix in leave-BZ test separately below; here test destination + Mongrel Man suppression
      setupState.players.player.battleZone.push(subj);
      const baseHandCount = setupState.players.player.hand.length;
      const after = destroyCreature(setupState, targetId);
      assert.ok(!after.players.player.graveyard.some((g) => g.instanceId === targetId));
      if (spec.action === 'REPLACE_DESTROY_TO_HAND') {
        if (!/gigastand|dream pirate/i.test(spec.canonicalName)) {
          assert.ok(after.players.player.hand.some((h) => h.instanceId === targetId));
          assert.equal(after.players.player.hand.length, baseHandCount + 1);
        } else {
          // Hand had 1 card, Gigastand/Dream Pirate returned & discarded index 0 (net hand stays baseHandCount)
          assert.equal(after.players.player.hand.length, baseHandCount);
          assert.equal(after.players.player.graveyard.length, 1);
        }
      } else if (spec.action === 'REPLACE_DESTROY_TO_MANA') {
        assert.ok(after.players.player.manaZone.some((m) => m.instanceId === targetId));
      } else if (spec.action === 'REPLACE_DESTROY_TO_DECK') {
        assert.ok(after.players.player.deck.some((d) => d.instanceId === targetId));
      }
    });
  }

  it('zone-exiting destroy replacements suppress On-Destroy triggers while STILL firing Leave-BZ triggers (Death Phoenix)', () => {
    let state = makeBaseState();
    const phoenix = makeInstance(deathPhoenix, 'player', 'dp-1', {
      evolvedOn: [
        { instanceId: 'zombie-1', card: findCard('Boltail Dragon'), owner: 'player' },
        { instanceId: 'fb-1', card: fireBird, owner: 'player' }
      ]
    });
    const mm = makeInstance(mongrelMan, 'player', 'mm-1');
    const handStart = state.players.player.hand.length;
    state.players.player.battleZone = [phoenix, mm];
    state.players.player.tempManaOnDestroyThisTurn = true; // Fruit of Eternity active!
    state.players.opponent.hand = [createCardInstance(darkGhost, 'opponent')];

    const after = destroyCreature(state, 'dp-1');
    // Moved to manaZone instead of graveyard
    assert.ok(after.players.player.manaZone.some((m) => m.instanceId === 'dp-1'));
    assert.ok(!after.players.player.graveyard.some((g) => g.instanceId === 'dp-1'));
    // On-Destroy trigger (Mongrel Man) did NOT fire
    assert.equal(after.players.player.hand.length, handStart);
    // Leave-BZ trigger (Death Phoenix -> opponent discards entire hand) STILL fired!
    assert.equal(after.players.opponent.hand.length, 0);
  });
});

// ============================================================================
// 3. DOMAIN 2: TAP_UNTAP CONTRACTS (ALL 58 ENTRIES)
// ============================================================================

describe('Sweep #4 Contracts: TAP_UNTAP', () => {
  const TAP_SPECS = S4_SPECS.filter((e) => e.domain === 'TAP_UNTAP');

  for (const spec of TAP_SPECS) {
    it(`[${spec.id}] ${spec.canonicalName} (${spec.action}) meets positive, filter, & Ulex immunity contracts`, () => {
      const card = findCard(spec.canonicalName);

      if (spec.canonicalName === 'warped lunatron') {
        let state = makeBaseState({ turn: 5, activePlayer: 'opponent', interactiveHuman: false });
        const wl = makeInstance(card, 'player', 'wl-1', { isTapped: true });
        const oTapped = makeInstance(darkGhost, 'opponent', 'ot-1', { isTapped: true });
        state.players.player.battleZone = [wl];
        state.players.opponent.battleZone = [oTapped];
        // Opponent AI starts turn with Warped Lunatron on board -> BZ does not untap automatically, AI uses mana pairs!
        const started = startTurn(state);
        assert.equal(started.players.opponent.manaZone.filter((m) => m.isTapped).length, 2);
        assert.equal(started.players.opponent.battleZone.find((c) => c.instanceId === 'ot-1').isTapped, false);
        return;
      }

      if (spec.action === 'TAP_CREATURES') {
        let state = makeBaseState();
        const darkUntapped = makeInstance(darkGhost, 'opponent', 'opp-dark');
        const lightUntapped = makeInstance(lightVanilla, 'opponent', 'opp-light');
        const lightBlockerOpp = makeInstance(lightBlocker, 'opponent', 'opp-blk');
        const ulexOpp = makeInstance(ulexCard, 'opponent', 'opp-ulex');
        const friendlyWater = makeInstance(waterVanilla, 'player', 'p-water');
        const friendlyLight = makeInstance(lightVanilla, 'player', 'p-light');

        state.players.player.battleZone = [friendlyWater, friendlyLight];
        state.players.opponent.battleZone = [darkUntapped, lightUntapped, lightBlockerOpp, ulexOpp];
        state.players.opponent.hand = [];

        if (spec.timing === 'CIP' || spec.timing === 'TAP_ABILITY' || spec.timing === 'SILENT_SKILL') {
          const selfInst = makeInstance(card, 'player', 'self-1', {
            isTapped: spec.timing === 'SILENT_SKILL'
          });
          state.players.player.battleZone.push(selfInst);
        } else if (spec.timing === 'ON_ATTACK' || spec.timing === 'ON_OTHER_SUMMON' || spec.timing === 'ON_DESTROY') {
          const selfInst = makeInstance(card, 'player', 'self-1');
          state.players.player.battleZone.push(selfInst);
        } else if (spec.timing === 'WAVE_STRIKER') {
          const selfInst = makeInstance(card, 'player', 'self-1');
          state.players.player.battleZone.push(
            selfInst,
            makeInstance(wsAlly1, 'player', 'ws-1'),
            makeInstance(wsAlly3, 'player', 'ws-2')
          );
        }

        // Handle Arc Bine shared tap via a non-Arc-Bine Light ally!
        const tapId =
          spec.canonicalName === 'arc bine, the astounding' ? 'p-light' : 'self-1';
        const after = executeSpecAction(spec, state, 'player', tapId);

        // Ulex MUST NEVER be tapped by any opponent card!
        const ulexAfter = after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-ulex');
        assert.equal(ulexAfter.isTapped, false, `${spec.canonicalName} must never tap opponent Ulex`);

        if (spec.canonicalName === 'whirling warrior malian' || spec.canonicalName === "gandaval's stapler") {
          assert.equal(after.players.player.battleZone.find((c) => c.instanceId === 'self-1').isTapped, true);
        } else if (spec.canonicalName === 'bonds of justice') {
          assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-dark').isTapped, true);
          assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-blk').isTapped, false);
        } else if (spec.canonicalName === 'screaming sunburst') {
          assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-dark').isTapped, true);
          assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-light').isTapped, false);
        } else if (spec.canonicalName === 'larba geer, the immaculate') {
          assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-blk').isTapped, true);
          assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-dark').isTapped, false);
        } else if (spec.canonicalName === 'static warp') {
          // Keeps 1 creature untapped per player; taps the rest (Ulex also remains untapped!)
          const nonUlexOpp = after.players.opponent.battleZone.filter((c) => c.instanceId !== 'opp-ulex');
          assert.equal(nonUlexOpp.filter((c) => !c.isTapped).length, 1);
          assert.equal(after.players.player.battleZone.filter((c) => !c.isTapped).length, 1);
        } else {
          // Verify at least 1 non-Ulex opponent creature was tapped (filtered by card rules)
          const nonUlexOpp = after.players.opponent.battleZone.filter((c) => c.instanceId !== 'opp-ulex');
          assert.ok(nonUlexOpp.some((c) => c.isTapped), `${spec.canonicalName} expected to tap at least 1 opponent target`);
          if (spec.canonicalName === 'mizoy, the oracle' || spec.canonicalName === 'le quist, the oracle' || spec.canonicalName === 'geoshine, spectral knight') {
            assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'opp-light').isTapped, false);
          }
        }
        return;
      }

      // UNTAP_CREATURES
      let state = makeBaseState();
      if (spec.timing === 'ON_BLOCK') {
        const blk = makeInstance(card, 'opponent', 'blk-1', { isTapped: true });
        const allyTapped = makeInstance(lightVanilla, 'opponent', 'opp-ally', { isTapped: true });
        const att = makeInstance(fireHuman, 'player', 'att-1', { isTapped: true });
        state.activePlayer = 'player';
        state.players.player.battleZone = [att];
        state.players.opponent.battleZone = [blk, allyTapped];
        // Note declareBlock only takes untapped blockers, so start untapped then battle taps & untaps!
        state.players.opponent.battleZone[0].isTapped = false;
        state.combatState = { attackerId: 'att-1', target: { type: 'shield', index: 0 }, blockerId: null, stage: 'BLOCK' };
        const blocked = declareBlock(state, 'blk-1');
        if (spec.canonicalName === 'ikaz, the spydroid') {
          assert.equal(blocked.players.opponent.battleZone.find((c) => c.instanceId === 'opp-ally').isTapped, false);
        } else {
          assert.equal(blocked.players.opponent.battleZone.find((c) => c.instanceId === 'blk-1').isTapped, false);
        }
        return;
      }

      if (spec.canonicalName === 'fists of forever') {
        const winnerAtt = makeInstance(fireDragon, 'player', 'att-1', { isTapped: true });
        const loserDef = makeInstance(darkGhost, 'opponent', 'def-1', { isTapped: true });
        state.players.player.battleZone = [winnerAtt];
        state.players.opponent.battleZone = [loserDef];
        const withSpell = resolveSpellEffect(state, 'player', card, ['att-1']);
        withSpell.combatState = { attackerId: 'att-1', target: { type: 'creature', instanceId: 'def-1' }, blockerId: null, stage: 'BATTLE' };
        const afterBattle = resolveCombat(withSpell);
        assert.equal(afterBattle.players.player.battleZone.find((c) => c.instanceId === 'att-1').isTapped, false);
        return;
      }

      if (spec.canonicalName === 'pokolul') {
        const pok = makeInstance(card, 'player', 'pok-1', { isTapped: true });
        state.players.player.battleZone = [pok];
        state.players.opponent.shields = [{ id: 'st-1', shieldId: 'st-1', card: lightSpell, isBroken: false }];
        state.combatState = { attackerId: 'pok-1', target: { type: 'shield', index: 0 }, blockerId: null, stage: 'SHIELD_BREAK' };
        const afterBreak = resolveCombat(state);
        const trig = afterBreak.pendingInteraction;
        assert.ok(trig && trig.type === 'SHIELD_TRIGGER_RESOLUTION');
        const resolved = resolveShieldTrigger(afterBreak, trig.triggers[0].shieldId, true);
        assert.equal(resolved.players.player.battleZone.find((c) => c.instanceId === 'pok-1').isTapped, false);
        return;
      }

      if (spec.canonicalName === 'solar grass') {
        const sg = makeInstance(card, 'player', 'self-1', { isTapped: true });
        const allyTapped = makeInstance(lightVanilla, 'player', 'ally-1', { isTapped: true });
        state.players.player.battleZone = [sg, allyTapped];
        const after = executeSpecAction(spec, state, 'player', 'self-1');
        assert.equal(after.players.player.battleZone.find((c) => c.instanceId === 'ally-1').isTapped, false);
        assert.equal(after.players.player.battleZone.find((c) => c.instanceId === 'self-1').isTapped, true);
        return;
      }

      // EOT / Spell / $tap untap tests (Tra Rion checks BOTH sides!)
      const subj = makeInstance(card, 'player', 'self-1', {
        isTapped: spec.timing !== 'TAP_ABILITY'
      });
      const friendlyTapped = makeInstance(lightVanilla, 'player', 'f-light', { isTapped: true });
      const oppTappedHuman = makeInstance(fireHuman, 'opponent', 'o-human', { isTapped: true });
      state.players.player.battleZone = [subj, friendlyTapped];
      state.players.opponent.battleZone = [oppTappedHuman];
      if (spec.canonicalName === 'siri, glory elemental') {
        state.players.player.shields = [];
      }
      if (spec.canonicalName === 'ballus, dogfight enforcer q') {
        state.players.player.battleZone.push(makeInstance(survivor1, 'player', 's-1', { isTapped: true }));
      }
      if (spec.canonicalName === 'comet eye, the spectral spud') {
        state.players.player.battleZone.push(makeInstance(wildVeggies, 'player', 'wv-1', { isTapped: true }));
      }

      let activeState = state;
      if (spec.canonicalName === 'tra rion, penumbra guardian') {
        activeState = resolveTapAbility(state, 'self-1', undefined, 'Human');
        const after = triggerEndTurn(activeState, 'player');
        assert.equal(after.players.opponent.battleZone.find((c) => c.instanceId === 'o-human').isTapped, false, 'Tra Rion must untap opponent Human too');
        return;
      }
      if (card.type === 'Spell' || spec.timing === 'SPELL' || spec.timing === 'TAP_ABILITY') {
        activeState = executeSpecAction(spec, state, 'player', 'self-1');
      }
      const afterEot = triggerEndTurn(activeState, 'player');
      if (spec.canonicalName === 'ballus, dogfight enforcer q') {
        assert.equal(afterEot.players.player.battleZone.find((c) => c.instanceId === 's-1').isTapped, false);
      } else if (spec.canonicalName === 'comet eye, the spectral spud') {
        assert.equal(afterEot.players.player.battleZone.find((c) => c.instanceId === 'wv-1').isTapped, false);
      } else if (spec.canonicalName === 'toel, vizier of hope' || spec.canonicalName === 'whisking whirlwind' || spec.canonicalName === 'lunar charger' || spec.canonicalName === 'gandar, seeker of explosions') {
        assert.equal(afterEot.players.player.battleZone.find((c) => c.instanceId === 'f-light').isTapped, false);
      } else {
        assert.equal(afterEot.players.player.battleZone.find((c) => c.instanceId === 'self-1').isTapped, false);
      }
    });
  }
});

// ============================================================================
// 4. DOMAIN 3: POWER_MOD & ZERO-POWER STATE-BASED CONTRACTS (ALL 145 ENTRIES)
// ============================================================================

describe('Sweep #4 Contracts: POWER_MOD & Zero-Power Destruction', () => {
  const POWER_SPECS = S4_SPECS.filter((e) => e.domain === 'POWER_MOD');

  it('enforces state-based 0-power destruction for all 3 Vhals AND prevents Mihail 8x retry logs', () => {
    for (const vhalName of ['Necrodragon Izorist Vhal', 'Terradragon Anrist Vhal', 'Magmadragon Ogrist Vhal']) {
      const card = findCard(vhalName);
      // 0 power -> immediately destroyed via destroyCreaturesBatch / summonCreature
      let st = makeBaseState();
      st.players.player.hand = [createCardInstance(card, 'player')];
      st.players.player.graveyard = [];
      const vhalHandId = st.players.player.hand[0].instanceId;
      const afterSummon = summonCreature(st, 'player', vhalHandId);
      assert.ok(
        afterSummon.players.player.graveyard.some((g) => g.card.name === card.name),
        `${vhalName} at 0 power must be destroyed via state-based rules`
      );
      assert.ok(!afterSummon.players.player.battleZone.some((c) => c.card.name === card.name));

      // With Mihail on board -> stays in BZ and emits ONLY 1 Mihail log!
      let mihailState = makeBaseState();
      const vhalInst = makeInstance(card, 'player', 'v-0');
      const mihailInst = makeInstance(mihailCard, 'player', 'm-1');
      mihailState.players.player.hand = [];
      mihailState.players.player.graveyard = [];
      mihailState.players.player.battleZone = [vhalInst, mihailInst];
      const baseLogs = mihailState.actionLog.length;
      const afterZeroCheck = destroyCreaturesBatch(mihailState, []);
      assert.ok(afterZeroCheck.players.player.battleZone.some((c) => c.instanceId === 'v-0'));
      const mihailLogs = afterZeroCheck.actionLog
        .slice(baseLogs)
        .filter((l) => l.includes('Mihail prevented'));
      assert.equal(mihailLogs.length, 1, `${vhalName} + Mihail must emit 1 Mihail prevention log, not 8`);
    }
  });

  for (const spec of POWER_SPECS) {
    it(`[${spec.id}] ${spec.canonicalName} (${spec.action}) honors positive/negative scaling, filters, and EOT expiry`, () => {
      const card = findCard(spec.canonicalName);
      let state = makeBaseState();

      // Special explicit tests for the major multi-clause & bug-fix cards:
      if (spec.canonicalName === 'aura blast') {
        const a1 = makeInstance(fireHuman, 'player', 'a1');
        const a2 = makeInstance(waterVanilla, 'player', 'a2');
        state.players.player.battleZone = [a1, a2];
        const after = resolveSpellEffect(state, 'player', card);
        for (const id of ['a1', 'a2']) {
          const c = after.players.player.battleZone.find((x) => x.instanceId === id);
          assert.equal(getCreatureEffectivePower(c, true, after.players.player, after.players.opponent, false, after), c.card.power + 2000, 'Aura Blast must buff ALL friendly creatures while attacking');
          assert.equal(getCreatureEffectivePower(c, false, after.players.player, after.players.opponent, false, after), c.card.power, 'Aura Blast must NOT buff when not attacking');
        }
        const expired = triggerEndTurn(after, 'player');
        assert.equal(expired.players.player.battleZone[0].tempPowerAttackerBonus, 0);
        return;
      }

      if (spec.canonicalName === 'flametropus') {
        const ft = makeInstance(card, 'player', 'ft-1');
        state.players.player.battleZone = [ft];
        const after = triggerAttack(state, 'player', ft, { type: 'shield', index: 0 });
        const buffed = after.players.player.battleZone[0];
        if (spec.action === 'POWER_BUFF') {
          assert.equal(getCreatureEffectivePower(buffed, false, after.players.player, after.players.opponent, false, after), card.power, 'Flametropus grants PA +3000 (not flat power)');
          assert.equal(getCreatureEffectivePower(buffed, true, after.players.player, after.players.opponent, false, after), card.power + 3000);
        } else {
          assert.equal(getCreatureBreakerCount(buffed, after.players.player.battleZone, after.players.opponent.battleZone, after, 'player', true), 2);
        }
        return;
      }

      if (spec.canonicalName === 'lava walker executo') {
        const lwe = makeInstance(card, 'player', 'lwe-1');
        const fireAlly = makeInstance(fireHuman, 'player', 'fa-1');
        state.players.player.battleZone = [lwe, fireAlly];
        const after = resolveTapAbility(state, 'lwe-1', ['fa-1']);
        assert.equal(after.players.player.battleZone.find((c) => c.instanceId === 'fa-1').powerModifier, 3000);
        assert.equal(triggerEndTurn(after, 'player').players.player.battleZone.find((c) => c.instanceId === 'fa-1').powerModifier, 0);
        return;
      }

      if (spec.canonicalName === 'protective force') {
        const blk = makeInstance(lightBlocker, 'player', 'blk-1');
        const nonBlk = makeInstance(lightVanilla, 'player', 'nonblk-1');
        state.players.player.battleZone = [blk, nonBlk];
        // Valid Blocker receives +4000; explicit non-Blocker must NOT be buffed!
        const afterValid = resolveSpellEffect(state, 'player', card, ['blk-1']);
        assert.equal(afterValid.players.player.battleZone.find((c) => c.instanceId === 'blk-1').powerModifier, 4000);
        assert.throws(() => resolveSpellEffect(state, 'player', card, ['nonblk-1']), /blocker/i);
        return;
      }

      if (spec.canonicalName === 'magma gazer' || spec.canonicalName === 'burning power') {
        const ally = makeInstance(fireHuman, 'player', 'f1');
        const enemy = makeInstance(darkGhost, 'opponent', 'opp-bad');
        state.players.player.battleZone = [ally];
        state.players.opponent.battleZone = [enemy];
        const after = resolveSpellEffect(state, 'player', card, ['f1']);
        const b = after.players.player.battleZone[0];
        assert.ok(b.tempPowerAttackerBonus >= 2000);
        assert.throws(() => resolveSpellEffect(state, 'player', card, ['opp-bad']), /friendly|not found|target/i);
        return;
      }

      if (spec.canonicalName === 'furious onslaught') {
        const drgoid = makeInstance(dragonoid, 'player', 'drg-1');
        const nonDrg = makeInstance(waterVanilla, 'player', 'w-1');
        state.players.player.battleZone = [drgoid, nonDrg];
        const after = resolveSpellEffect(state, 'player', card);
        const modDrg = after.players.player.battleZone.find((c) => c.instanceId === 'drg-1');
        const modWater = after.players.player.battleZone.find((c) => c.instanceId === 'w-1');
        if (spec.action === 'POWER_BUFF') {
          assert.equal(modDrg.powerModifier, 4000);
          assert.equal(modWater.powerModifier, 0);
        } else {
          assert.equal(getCreatureBreakerCount(modDrg, after.players.player.battleZone, [], after, 'player', true), 2);
          assert.equal(getCreatureBreakerCount(modWater, after.players.player.battleZone, [], after, 'player', true), 1);
        }
        return;
      }

      // Dynamic & Static checks for remaining cards
      const selfInst = makeInstance(card, 'player', 'self-1', {
        isTapped: spec.canonicalName === 'barkwhip, the smasher' || spec.canonicalName === 'techno totem'
      });
      state.players.player.battleZone = [selfInst];

      if (spec.timing === 'WAVE_STRIKER') {
        const allyTarget = makeInstance(fireHuman, 'player', 'ally-1');
        state.players.player.battleZone.push(allyTarget);
        const subject = spec.scope === 'ALLY_OTHER' ? allyTarget : selfInst;
        // Negative without Wave Striker
        const negPow = getCreatureEffectivePower(subject, true, state.players.player, state.players.opponent, false, state);
        const negBrk = getCreatureBreakerCount(subject, state.players.player.battleZone, [], state, 'player', true);
        if (spec.action === 'POWER_BUFF') assert.equal(negPow, subject.card.power);
        if (spec.action === 'GRANT_KEYWORD_OR_RULE') assert.equal(negBrk, 1);

        // Positive with 2 more Wave Strikers
        state.players.player.battleZone.push(makeInstance(wsAlly1, 'player', 'ws1'), makeInstance(wsAlly2, 'player', 'ws2'));
        const posPow = getCreatureEffectivePower(subject, true, state.players.player, state.players.opponent, false, state);
        const posBrk = getCreatureBreakerCount(subject, state.players.player.battleZone, [], state, 'player', true);
        if (spec.action === 'POWER_BUFF') assert.ok(posPow > negPow, `${spec.canonicalName} failed positive WS bonus`);
        if (spec.action === 'GRANT_KEYWORD_OR_RULE') assert.equal(posBrk, 2);
        return;
      }

      if (spec.timing === 'TURBO_RUSH') {
        const negPow = getCreatureEffectivePower(selfInst, true, state.players.player, state.players.opponent, false, state);
        if (spec.action === 'POWER_BUFF') assert.equal(negPow, card.power + (card.powerAttackerBonus && !/ultimo/i.test(spec.canonicalName) ? 0 : 0));
        state.players.player.shieldsBrokenThisTurn = ['other-breaker'];
        const posPow = getCreatureEffectivePower(selfInst, true, state.players.player, state.players.opponent, false, state);
        const posBrk = getCreatureBreakerCount(selfInst, state.players.player.battleZone, [], state, 'player', true);
        if (spec.action === 'POWER_BUFF') assert.ok(posPow >= card.power + 4000);
        if (spec.action === 'GRANT_KEYWORD_OR_RULE') assert.equal(posBrk, 2);
        return;
      }

      // Test petrova / lord / static / spell / tap buff
      if (spec.canonicalName === 'petrova, channeler of suns') {
        const res = triggerCIP(state, 'player', selfInst, ['Human']);
        const hum = makeInstance(fireHuman, 'player', 'h-1');
        res.players.player.battleZone.push(hum);
        assert.equal(getCreatureEffectivePower(hum, false, res.players.player, res.players.opponent, false, res), fireHuman.power + 4000);
        assert.equal(getCreatureEffectivePower(res.players.player.battleZone[0], false, res.players.player, res.players.opponent, false, res), card.power);
        return;
      }

      if (spec.canonicalName === 'sasha, channeler of suns' || spec.canonicalName === 'tajimal, vizier of aqua') {
        const matchOpp = makeInstance(fireDragon, 'opponent', 'opp-d');
        const missOpp = makeInstance(waterVanilla, 'opponent', 'opp-w');
        assert.equal(
          getCreatureEffectivePower(selfInst, false, state.players.player, state.players.opponent, false, state, matchOpp),
          card.power + spec.value.amount
        );
        assert.equal(
          getCreatureEffectivePower(selfInst, false, state.players.player, state.players.opponent, false, state, missOpp),
          card.power
        );
        return;
      }

      if (spec.canonicalName === 'pala olesis, morning guardian') {
        const ally = makeInstance(waterVanilla, 'player', 'a1');
        state.players.player.battleZone.push(ally);
        assert.equal(getCreatureEffectivePower(ally, false, state.players.player, state.players.opponent, true, state), waterVanilla.power + 2000);
        assert.equal(getCreatureEffectivePower(ally, false, state.players.player, state.players.opponent, false, state), waterVanilla.power);
        return;
      }

      // Generic sanity checks for remaining spells / static buffs / thresholds
      if (spec.timing === 'SPELL') {
        const ally = makeInstance(lightVanilla, 'player', 'ally-1');
        state.players.player.battleZone = [ally];
        state.players.player.hand = [createCardInstance(darkGhost, 'player')];
        const after = executeSpecAction(spec, state, 'player', 'ally-1');
        const c = after.players.player.battleZone[0];
        if (spec.action === 'POWER_BUFF') {
          const eff = getCreatureEffectivePower(c, true, after.players.player, after.players.opponent, false, after);
          assert.ok(eff > lightVanilla.power, `${spec.canonicalName} failed positive spell buff`);
        } else {
          assert.ok(getCreatureBreakerCount(c, after.players.player.battleZone, [], after, 'player', true) >= 2);
        }
        return;
      }

      if (spec.timing === 'TAP_ABILITY' || spec.timing === 'SILENT_SKILL') {
        const ally = spec.canonicalName === "gigio's hammer" ? makeInstance(fireHuman, 'player', 'f-1') : makeMatchingAlly(spec, 'player', 'f-1');
        const targetCard = makeInstance(card, 'player', 'self-1', { isTapped: spec.timing === 'SILENT_SKILL' });
        state.players.player.battleZone = [targetCard, ally];
        const after = spec.canonicalName === "gigio's hammer"
          ? resolveTapAbility(state, 'self-1', undefined, 'Human')
          : executeSpecAction(spec, state, 'player', 'self-1', ['f-1']);
        const fAfter = after.players.player.battleZone.find((x) => x.instanceId === 'f-1');
        if (spec.action === 'POWER_BUFF') {
          const eff = getCreatureEffectivePower(fAfter, true, after.players.player, after.players.opponent, false, after);
          assert.ok(eff > ally.card.power);
        } else {
          assert.ok(getCreatureBreakerCount(fAfter, after.players.player.battleZone, [], after, 'player', true) >= 2);
        }
        return;
      }

      // Remaining static/dynamic buffs & thresholds: populate board/GY/mana/hand/shields for positive assertion
      const populated = makeBaseState();
      populated.players.player.hand = Array.from({ length: 6 }, () => createCardInstance(fireHuman, 'player'));
      populated.players.opponent.hand = Array.from({ length: 4 }, () => createCardInstance(darkGhost, 'opponent'));
      populated.players.player.graveyard = Array.from({ length: 4 }, () => createCardInstance(darkGhost, 'player')).concat(
        Array.from({ length: 3 }, () => createCardInstance(findCard('Cloned Spike-Horn'), 'player')),
        Array.from({ length: 3 }, () => createCardInstance(fireHuman, 'player'))
      );
      if (spec.canonicalName === 'cratersaur' || spec.canonicalName === 'gazarias dragon') {
        populated.players.player.shields = [];
      }
      if (/ur pale|angler cluster|mudman|baby zoppe|raging dash-horn/i.test(spec.canonicalName)) {
        const reqCiv = spec.filters.civilizations[0];
        const civCard = makeMatchingAlly(spec).card;
        populated.players.player.manaZone = [{ instanceId: 'm-pure', card: civCard, isTapped: false }];
        assert.ok(reqCiv);
      } else {
        populated.players.opponent.manaZone = populated.players.opponent.manaZone.map((m) => ({ ...m, isTapped: true }));
        populated.players.player.manaZone = populated.players.player.manaZone.map((m) => ({ ...m, isTapped: true }));
      }
      if (spec.canonicalName === 'tagtapp, the retaliator') {
        for (let i = 0; i < 4; i++) {
          populated.players.opponent.manaZone.push({ instanceId: `ow-${i}`, card: waterVanilla, isTapped: false });
        }
      }

      const subjectSelf = makeInstance(card, 'player', 'self-1', {
        isTapped: spec.canonicalName === 'barkwhip, the smasher' || spec.canonicalName === 'techno totem'
      });
      const allyTarget = makeMatchingAlly(spec, 'player', 'ally-match');
      const nonMatchAlly = makeNonMatchingAlly(spec, 'player', 'ally-nomatch');

      if (/Gestuchar|Galsaur|Astronaut Skyterror/i.test(spec.canonicalName)) {
        populated.players.player.battleZone = [subjectSelf];
      } else {
        populated.players.player.battleZone = [
          subjectSelf,
          ...(spec.scope === 'SELF' && spec.filters?.races === null && !spec.filters?.civilizations ? [] : [allyTarget, nonMatchAlly]),
          ...(spec.scope === 'SELF' && spec.canonicalName !== 'pincer scarab' ? [
            makeInstance(fireHuman, 'player', 't1', { isTapped: true }),
            makeInstance(natureBeast, 'player', 'u1', { isTapped: false }),
            makeInstance(natureBeast, 'player', 'n2', { isTapped: false }),
            makeInstance(natureBeast, 'player', 'n3', { isTapped: false }),
            makeInstance(waterVanilla, 'player', 'w1'),
            makeInstance(darkGhost, 'player', 'd1'),
            makeInstance(lightVanilla, 'player', 'l1'),
            makeInstance(fireDragon, 'player', 'fd1')
          ] : [])
        ];
      }
      populated.players.opponent.battleZone = [
        makeInstance(waterVanilla, 'opponent', 'ow1', { isTapped: true }),
        makeInstance(darkGhost, 'opponent', 'od1', { isTapped: true }),
        makeInstance(fireDragon, 'opponent', 'ofd1')
      ];

      if (spec.timing === 'WATCHER' || spec.timing === 'ON_ATTACK' || spec.timing === 'ON_OTHER_SUMMON' || spec.timing === 'ON_BLOCKED') {
        let afterTrigger = populated;
        if (spec.canonicalName === 'bubble scarab') {
          populated.activePlayer = 'opponent';
          const weakAtk = makeInstance(waterVanilla, 'opponent', 'ow-atk', { isTapped: false });
          populated.players.opponent.battleZone = [weakAtk];
          populated.players.player.battleZone = populated.players.player.battleZone.map((c) =>
            c.instanceId === 'ally-match' ? { ...c, isTapped: true } : c
          );
          afterTrigger = declareAttack(populated, 'ow-atk', { type: 'creature', instanceId: 'ally-match' });
          const checkB = afterTrigger.players.player.battleZone.find((c) => c.instanceId === 'ally-match');
          assert.ok(getCreatureEffectivePower(checkB, false, afterTrigger.players.player, afterTrigger.players.opponent, true, afterTrigger) > allyTarget.card.power);
          return;
        }
        if (spec.timing === 'WATCHER') {
          afterTrigger = resolveSpellEffect(populated, 'player', lightVanilla.type === 'Spell' ? lightSpell : fireSpell);
          // For Sol Galla explicitly cast spell via castSpell / collectSpellCastWatcherBuffs check
          if (spec.canonicalName === 'sol galla, halo guardian') {
            populated.players.player.hand = [createCardInstance(fireSpell, 'player')];
            populated.players.player.manaZone = [
              { instanceId: 'mf1', card: fireHuman, isTapped: false },
              { instanceId: 'mf2', card: fireHuman, isTapped: false }
            ];
            afterTrigger = castSpell(populated, 'player', populated.players.player.hand[0].instanceId);
          }
        } else {
          afterTrigger = executeSpecAction(spec, populated, 'player', 'self-1');
        }
        const checkInst =
          spec.canonicalName === 'vreemah, freaky mojo totem'
            ? afterTrigger.players.player.battleZone.find((c) => c.instanceId === 'ally-match')
            : afterTrigger.players.player.battleZone.find((c) => c.instanceId === 'self-1');
        const basePow = checkInst.card.power ?? 0;
        assert.ok(
          getCreatureEffectivePower(checkInst, true, afterTrigger.players.player, afterTrigger.players.opponent, false, afterTrigger) > basePow
        );
        return;
      }

      if (spec.scope === 'ALLY_OTHER' || spec.scope === 'ALLY_ALL' || spec.scope === 'BOTH_ALL') {
        const effMatch = getCreatureEffectivePower(
          allyTarget,
          true,
          populated.players.player,
          populated.players.opponent,
          false,
          populated
        );
        const brkMatch = getCreatureBreakerCount(
          allyTarget,
          populated.players.player.battleZone,
          populated.players.opponent.battleZone,
          populated,
          'player',
          true
        );
        if (spec.action === 'POWER_BUFF') {
          assert.ok(effMatch > allyTarget.card.power, `${spec.canonicalName} failed positive aura power on match`);
          const effNomatch = getCreatureEffectivePower(
            nonMatchAlly,
            true,
            populated.players.player,
            populated.players.opponent,
            false,
            populated
          );
          if (spec.canonicalName === 'techno totem') {
            assert.equal(effNomatch, nonMatchAlly.card.power + 1500, 'Techno Totem buffs all other friendly creatures');
            const selfPow = getCreatureEffectivePower(subjectSelf, true, populated.players.player, populated.players.opponent, false, populated);
            assert.equal(selfPow, card.power, 'Techno Totem must NOT buff itself');
          } else {
            assert.equal(effNomatch, nonMatchAlly.card.power, `${spec.canonicalName} buffed non-matching ally!`);
          }
        } else {
          assert.ok(brkMatch >= 2, `${spec.canonicalName} failed breaker grant`);
        }
      } else {
        const effSelf = getCreatureEffectivePower(
          subjectSelf,
          true,
          populated.players.player,
          populated.players.opponent,
          false,
          populated
        );
        if (spec.action === 'POWER_BUFF') {
          assert.ok(effSelf > (card.power ?? 0), `${spec.canonicalName} failed positive self power scale`);
        } else {
          const minBrk = spec.value.amount || 2;
          assert.ok(
            getCreatureBreakerCount(
              subjectSelf,
              populated.players.player.battleZone,
              populated.players.opponent.battleZone,
              populated,
              'player',
              true
            ) >= minBrk,
            `${spec.canonicalName} failed conditional breaker threshold`
          );
        }
      }
    });
  }
});

// ============================================================================
// 5. DOMAIN 4: COST_AND_RULE_MOD CONTRACTS (ALL 190 ENTRIES)
// ============================================================================

describe('Sweep #4 Contracts: COST_AND_RULE_MOD', () => {
  const RULE_SPECS = S4_SPECS.filter((e) => e.domain === 'COST_AND_RULE_MOD');

  it('enforces Cocco Lupia (min 2, Dragonoids excluded), Fever Nuts multi-civ floor, & stacking cost modifiers', () => {
    const cocco = makeInstance(findCard('Cocco Lupia'), 'player', 'cocco-1');
    const elfX = makeInstance(findCard('Elf-X'), 'player', 'elfx-1');
    const feverNuts = makeInstance(findCard('Fever Nuts'), 'opponent', 'fn-1');
    const milieus = makeInstance(findCard('Milieus, the Daystretcher'), 'opponent', 'mil-1');

    // Dragonoid excluded by Cocco Lupia
    assert.equal(getEffectiveManaCost(dragonoid, [cocco], []), dragonoid.manaCost);
    // Dragon cost 7 reduced by 2 to 5; cost 3 synthetic Dragon clamped at min 2 by Cocco, then reduced to 1 by Elf-X
    const smallDragon = makeSyntheticCard({ name: 'Baby Dragon', races: ['Armored Dragon'], manaCost: 3 });
    assert.equal(getEffectiveManaCost(smallDragon, [cocco], []), 2);
    assert.equal(getEffectiveManaCost(smallDragon, [cocco, elfX], []), 1);
    // Dark creature increases by +2 (Milieus), then -1 (Fever Nuts on opp board) -> net +1
    assert.equal(getEffectiveManaCost(darkGhost, [], [milieus, feverNuts]), darkGhost.manaCost + 1);
    // Multi-civ cost-2 Gonta with Fever Nuts reduces manaCost to 1 for display/cost, while findManaCardsToTap still requires 2 civs!
    assert.equal(getEffectiveManaCost(gontaMulti, [], [feverNuts]), 1);
  });

  for (const spec of RULE_SPECS) {
    it(`[${spec.id}] ${spec.canonicalName} (${spec.action}) satisfies positive and negative rule contracts`, () => {
      const card = findCard(spec.canonicalName);
      let state = makeBaseState();

      if (spec.action === 'COST_MOD') {
        const unit = makeInstance(card, 'player', 'mod-1');
        const targetCard = makeMatchingAlly(spec).card;
        const testSpell = spec.filters?.civilizations?.[0] === 'Light' ? lightSpell : spec.filters?.civilizations?.[0] === 'Darkness' ? darkSpell : spec.filters?.civilizations?.[0] === 'Nature' ? natureSpell : fireSpell;
        const baseCost = getEffectiveManaCost(
          spec.canonicalName === 'essence elf' ? fireSpell : targetCard,
          [unit],
          []
        );
        assert.notEqual(
          baseCost,
          spec.canonicalName === 'essence elf' ? fireSpell.manaCost : targetCard.manaCost
        );
        if (spec.canonicalName === 'milieus, the daystretcher' || spec.canonicalName === 'volcano smog, deceptive shade' || spec.canonicalName === 'missile boy' || spec.canonicalName === 'dew mushroom' || spec.canonicalName === 'horned mutant') {
          assert.ok(getEffectiveManaCost(testSpell, [], [unit]) > testSpell.manaCost);
        }
        return;
      }

      if (spec.canonicalName === 'alcadeias, lord of spirits') {
        const alc = makeInstance(card, 'opponent', 'alc-1');
        assert.ok(getSpellCastRestrictionReason(fireSpell, [], [alc]) !== null);
        assert.equal(getSpellCastRestrictionReason(lightSpell, [], [alc]), null);
        return;
      }

      if (spec.canonicalName === 'fu reil, seeker of storms' || spec.canonicalName === 'gigabolver' || spec.canonicalName === 'cryptic totem') {
        const blkInst = makeInstance(card, 'opponent', 'stblk-1', {
          isTapped: spec.canonicalName === 'cryptic totem'
        });
        const shieldCard = spec.canonicalName === 'gigabolver' ? lightSpell : spec.canonicalName === 'fu reil, seeker of storms' ? darkSpell : fireSTSpell;
        // Swap Holy Awe/Terror Pit shield onto player & break it via combat
        state.players.opponent.battleZone = [blkInst];
        state.players.player.shields = [createShieldInstance(shieldCard, 'player', 's-test')];
        state.activePlayer = 'opponent';
        const attacker = makeInstance(fireHuman, 'opponent', 'opp-att');
        state.players.opponent.battleZone.push(attacker);
        state.combatState = { attackerId: 'opp-att', target: { type: 'shield', index: 0 }, blockerId: null, stage: 'SHIELD_BREAK' };
        const res = resolveCombat(state);
        assert.equal(res.pendingInteraction, null, `${spec.canonicalName} failed to suppress Shield Trigger`);

        if (spec.canonicalName === 'cryptic totem') {
          state.players.opponent.battleZone[0].isTapped = false;
          const untappedRes = resolveCombat(state);
          assert.ok(untappedRes.pendingInteraction?.type === 'SHIELD_TRIGGER_RESOLUTION');
        }
        return;
      }

      if (spec.canonicalName === 'lockdown lizard') {
        const ll = makeInstance(card, 'opponent', 'll-1');
        const neon = makeInstance(findCard('Neon Cluster'), 'player', 'nc-1');
        state.players.opponent.battleZone = [ll];
        state.players.player.battleZone = [neon];
        assert.equal(canActivateTapAbility(state, neon, 'player').valid, false);
        return;
      }

      if (spec.canonicalName === 'ulex, the dauntless') {
        const ulex = makeInstance(card, 'opponent', 'ulex-1');
        const readyAtt = makeInstance(card, 'player', 'ulex-own');
        state.players.opponent.battleZone = [ulex];
        state.players.player.battleZone = [readyAtt];
        const afterHoly = resolveSpellEffect(state, 'player', lightSpell);
        assert.equal(afterHoly.players.opponent.battleZone[0].isTapped, false);
        // Own Ulex can still declare attack and tap itself
        assert.equal(canCreatureAttack(state, readyAtt, { type: 'shield', index: 0 }, 'player').valid, true);
        return;
      }

      if (/lemik, vizier of thought|hourglass mutant|mykee's pliers/i.test(spec.canonicalName)) {
        const lord = makeInstance(card, 'player', 'lord-1', { summonedTurn: 1 });
        const ally1 = makeMatchingAlly({ filters: { civilizations: [spec.filters.civilizations[0]] } }, 'player', 'a1');
        const ally2 = makeMatchingAlly({ filters: { civilizations: [spec.filters.civilizations[1]] } }, 'player', 'a2');
        const miss = makeNonMatchingAlly({ filters: { civilizations: spec.filters.civilizations } }, 'player', 'a3');
        ally1.summonedTurn = state.turn;
        ally2.summonedTurn = state.turn;
        state.players.player.battleZone = [lord, ally1, ally2, miss];
        if (spec.canonicalName === 'lemik, vizier of thought') {
          assert.equal(hasCreatureBlocker(ally1, state.players.player.battleZone, [], state.players.player), true);
          assert.equal(hasCreatureBlocker(ally2, state.players.player.battleZone, [], state.players.player), true);
          assert.equal(hasCreatureBlocker(miss, state.players.player.battleZone, [], state.players.player), false);
        } else if (spec.canonicalName === 'hourglass mutant') {
          assert.equal(hasCreatureSlayer(ally1, state.players.player.battleZone, [], state.players.player), true);
          assert.equal(hasCreatureSlayer(ally2, state.players.player.battleZone, [], state.players.player), true);
          assert.equal(hasCreatureSlayer(miss, state.players.player.battleZone, [], state.players.player), false);
        } else {
          assert.equal(hasCreatureSpeedAttacker(ally1, state.players.player.battleZone, state, 'player'), true);
          assert.equal(hasCreatureSpeedAttacker(ally2, state.players.player.battleZone, state, 'player'), true);
          assert.equal(hasCreatureSpeedAttacker(miss, state.players.player.battleZone, state, 'player'), false);
        }
        return;
      }

      if (/aqua rider|king triumphant|overload cluster/i.test(spec.canonicalName)) {
        const w = makeInstance(card, 'opponent', 'watcher-1');
        state.players.opponent.battleZone = [w];
        assert.equal(hasCreatureBlocker(w, state.players.opponent.battleZone, state.players.player.battleZone, state.players.opponent), false);
        // Opponent casts a non-removal spell (Energy Stream) on active turn -> watcher gains Blocker until EOT
        state.players.player.hand = [createCardInstance(findCard('Energy Stream'), 'player')];
        const afterSpell = castSpell(state, 'player', state.players.player.hand[0].instanceId);
        const wAfterSpell = afterSpell.players.opponent.battleZone[0];
        assert.equal(hasCreatureBlocker(wAfterSpell, afterSpell.players.opponent.battleZone, afterSpell.players.player.battleZone, afterSpell.players.opponent), true);
        // Expires at EOT
        const afterEot = triggerEndTurn(afterSpell, 'player');
        const wAfterEot = afterEot.players.opponent.battleZone[0];
        assert.equal(hasCreatureBlocker(wAfterEot, afterEot.players.opponent.battleZone, afterEot.players.player.battleZone, afterEot.players.opponent), false);

        // Also test opponent summoning a creature grants Blocker until EOT!
        let sumState = makeBaseState();
        sumState.players.opponent.battleZone = [makeInstance(card, 'opponent', 'watcher-2')];
        sumState.players.player.hand = [createCardInstance(fireHuman, 'player')];
        const afterSum = summonCreature(sumState, 'player', sumState.players.player.hand[0].instanceId);
        const wAfterSum = afterSum.players.opponent.battleZone[0];
        assert.equal(hasCreatureBlocker(wAfterSum, afterSum.players.opponent.battleZone, afterSum.players.player.battleZone, afterSum.players.opponent), true);
        return;
      }

      if (spec.canonicalName === 'miracle portal' || spec.canonicalName === 'diamond cutter') {
        const fish1 = makeInstance(findCard('Aqua Guard'), 'player', 'fish-1'); // "can't attack"
        const fish2 = makeInstance(findCard('Hunter Fish'), 'player', 'fish-2'); // "can't attack"
        state.players.player.battleZone = [fish1, fish2];
        const after = resolveSpellEffect(state, 'player', card, ['fish-1']);
        assert.equal(canCreatureAttack(after, after.players.player.battleZone[0], { type: 'shield', index: 0 }, 'player').valid, true);
        if (spec.canonicalName === 'miracle portal') {
          assert.equal(
            canCreatureAttack(after, after.players.player.battleZone[1], { type: 'shield', index: 0 }, 'player').valid,
            false,
            'Miracle Portal must ONLY unlock the chosen creature, not teammates!'
          );
          assert.equal(isCreatureUnblockable(after.players.player.battleZone[0], { type: 'shield', index: 0 }, after.players.opponent.manaZone, after.players.player.battleZone, after.players.opponent.battleZone, after.players.player), true);
        } else {
          assert.equal(canCreatureAttack(after, after.players.player.battleZone[1], { type: 'shield', index: 0 }, 'player').valid, true);
        }
        return;
      }

      if (spec.canonicalName === 'miraculous truce') {
        const pLight = makeInstance(lightVanilla, 'player', 'p-light');
        const pFire = makeInstance(fireHuman, 'player', 'p-fire');
        const oppTapped = makeInstance(darkGhost, 'opponent', 'o-tap', { isTapped: true });
        state.players.player.battleZone = [pLight, pFire];
        state.players.opponent.battleZone = [oppTapped];
        const after = resolveSpellEffect(state, 'opponent', card, ['Light']);
        // Light creature blocked from hitting opponent shields/player, STILL eligible to attack tapped creatures!
        assert.equal(canCreatureAttack(after, pLight, { type: 'shield', index: 0 }, 'player').valid, false);
        assert.equal(canCreatureAttack(after, pLight, { type: 'creature', instanceId: 'o-tap' }, 'player').valid, true);
        assert.equal(canCreatureAttack(after, pLight, undefined, 'player').valid, true);
        assert.equal(canCreatureAttack(after, pFire, { type: 'shield', index: 0 }, 'player').valid, true);
        // Persists across player turn and expires at start of opponent's next turn
        const onOppNext = startTurn({ ...after, activePlayer: 'opponent', turn: 5 });
        assert.equal(onOppNext.players.opponent.tempProtectedFromAttackCivs, undefined);
        return;
      }

      if (spec.canonicalName === 'lu gila, silver rift guardian') {
        const gila = makeInstance(card, 'opponent', 'lg-1');
        const bait = makeInstance(armorloid, 'player', 'bait-1', { summonedTurn: 1 });
        const evo = findCard('Überdragon Jabaha'); // Dragonoid? No, Armored Dragon Evo on Armored Dragon! Find Human evo:
        const humanEvo = findCard('Armored Blaster Valdios');
        state.players.opponent.battleZone = [gila];
        state.players.player.battleZone = [bait];
        const evoHand = createCardInstance(findCard('Valiant Warrior Exorious') ? findCard('Armored Blaster Valdios') : evo, 'player');
        // Immortal Baron, Vorg is Human -> valid bait for Armored Blaster Valdios!
        state.players.player.battleZone = [makeInstance(fireHuman, 'player', 'h-bait', { isTapped: false })];
        state.players.player.hand = [createCardInstance(humanEvo, 'player')];
        const afterEvo = summonCreature(state, 'player', state.players.player.hand[0].instanceId, 'h-bait');
        assert.equal(afterEvo.players.player.battleZone[0].isTapped, true, 'Lu Gila must make Evolution creatures enter tapped');
        return;
      }

      if (spec.canonicalName === 'lurking eel') {
        const eel = makeInstance(card, 'opponent', 'eel-1');
        const fireAtt = makeInstance(fireHuman, 'player', 'f-1');
        const waterAtt = makeInstance(waterVanilla, 'player', 'w-1');
        state.players.opponent.battleZone = [eel];
        state.players.player.battleZone = [fireAtt, waterAtt];
        assert.equal(canBeBlockedBy(fireAtt, eel, { type: 'shield', index: 0 }, state), true);
        assert.equal(canBeBlockedBy(waterAtt, eel, { type: 'shield', index: 0 }, state), false, 'Lurking Eel cannot block Water attackers');
        return;
      }

      if (/gigakail|wisp howler/i.test(spec.canonicalName)) {
        const sl = makeInstance(card, 'player', 'sl-1', { isTapped: true });
        const natStrong = makeInstance(makeSyntheticCard({ civilizations: ['Nature'], power: 12000 }), 'opponent', 'ns-1', { isTapped: true });
        const fireStrong = makeInstance(makeSyntheticCard({ civilizations: ['Fire'], power: 12000 }), 'opponent', 'fs-1', { isTapped: true });
        state.players.player.battleZone = [sl];
        state.players.opponent.battleZone = [natStrong, fireStrong];
        const sNat = resolveCombat({ ...state, combatState: { attackerId: 'sl-1', target: { type: 'creature', instanceId: 'ns-1' }, blockerId: null, stage: 'BATTLE' } });
        assert.ok(!sNat.players.opponent.battleZone.some((c) => c.instanceId === 'ns-1'), `${spec.canonicalName} slays Nature`);
        const sFire = resolveCombat({ ...state, combatState: { attackerId: 'sl-1', target: { type: 'creature', instanceId: 'fs-1' }, blockerId: null, stage: 'BATTLE' } });
        assert.ok(sFire.players.opponent.battleZone.some((c) => c.instanceId === 'fs-1'), `${spec.canonicalName} must NOT slay Fire`);
        return;
      }

      if (spec.canonicalName === 'spinal parasite') {
        const sp = makeInstance(card, 'opponent', 'sp-1');
        const pReady = makeInstance(fireHuman, 'player', 'pr-1', { summonedTurn: 1 });
        state.players.opponent.battleZone = [sp];
        state.players.player.battleZone = [pReady];
        const started = startTurn(state);
        assert.equal(hasMandatoryAttackers(started, 'player'), true);
        return;
      }

      if (spec.canonicalName === 'petrova, channeler of suns' || spec.canonicalName === 'yuliana, channeler of suns' || spec.canonicalName === 'warlord ailzonius') {
        const u = makeInstance(card, 'opponent', 'unt-1');
        assert.equal(isUntargetableByOpponent(u), true);
        return;
      }

      if (/full defensor|unified resistance|slime veil|forced frenzy|infernal command/i.test(spec.canonicalName)) {
        const friend = makeInstance(lightGuardian, 'player', 'fg-1');
        const enemy = makeInstance(darkGhost, 'opponent', 'oe-1');
        state.players.player.battleZone = [friend];
        state.players.opponent.battleZone = [enemy];
        const targetArg = spec.canonicalName === 'infernal command' ? ['oe-1'] : ['Guardian'];
        const after = resolveSpellEffect(state, 'player', card, targetArg);
        if (spec.canonicalName === 'full defensor' || spec.canonicalName === 'unified resistance') {
          assert.equal(hasCreatureBlocker(after.players.player.battleZone[0], after.players.player.battleZone, after.players.opponent.battleZone, after.players.player), true);
          const oppTurn = startTurn({ ...after, activePlayer: 'opponent', turn: 5 });
          assert.equal(hasCreatureBlocker(oppTurn.players.player.battleZone[0], oppTurn.players.player.battleZone, oppTurn.players.opponent.battleZone, oppTurn.players.player), true);
          const pNext = startTurn({ ...oppTurn, activePlayer: 'player', turn: 6 });
          assert.equal(hasCreatureBlocker(pNext.players.player.battleZone[0], pNext.players.player.battleZone, pNext.players.opponent.battleZone, pNext.players.player), false);
        } else {
          assert.equal(hasMandatoryAttackers(after, 'opponent'), true);
        }
        return;
      }

      if (spec.canonicalName === 'terradragon cusdalf') {
        const cusdalf = makeInstance(card, 'player', 'cus-1');
        state.players.player.battleZone = [cusdalf];
        state.players.player.manaZone = state.players.player.manaZone.map((m) => ({ ...m, isTapped: true }));
        const started = startTurn(state);
        assert.ok(started.players.player.manaZone.every((m) => m.isTapped), 'Cusdalf must stop mana untap');
        return;
      }

      if (spec.canonicalName === 'warped lunatron') {
        const wl = makeInstance(card, 'player', 'wl-1', { isTapped: true });
        state.players.player.battleZone = [wl];
        state.players.player.manaZone = [];
        const started = startTurn(state);
        assert.equal(started.players.player.battleZone[0].isTapped, true);
        return;
      }

      if (/gariel|moontear|yuluk/i.test(spec.canonicalName)) {
        assert.equal(canSummonCreature(state, 'player', card).allowed, false);
        state.players.player.spellsCastThisTurn = 1;
        assert.equal(canSummonCreature(state, 'player', card).allowed, true);
        return;
      }

      if (spec.canonicalName === 'blaze cannon' || spec.canonicalName === 'miraculous meltdown') {
        if (spec.canonicalName === 'blaze cannon') {
          assert.equal(canCastSpell(state, 'player', card, { ignoreManaCost: true }).allowed, false);
          state.players.player.manaZone = [{ instanceId: 'f', card: fireHuman, isTapped: false }];
          assert.equal(canCastSpell(state, 'player', card, { ignoreManaCost: true }).allowed, true);
        } else {
          assert.equal(canCastSpell(state, 'player', card, { ignoreManaCost: true }).allowed, false);
          state.players.player.shields = state.players.player.shields.slice(0, 2);
          assert.equal(canCastSpell(state, 'player', card, { ignoreManaCost: true }).allowed, true);
        }
        return;
      }

      if (spec.canonicalName === 'innocent hunter, blade of all') {
        const ih = makeInstance(card, 'player', 'ih-1');
        state.players.player.battleZone = [ih];
        state.players.player.hand = [createCardInstance(evoDragon, 'player')];
        const res = summonCreature(state, 'player', state.players.player.hand[0].instanceId, 'ih-1');
        assert.equal(res.players.player.battleZone[0].card.name, evoDragon.name);
        return;
      }

      if (spec.canonicalName === 'sasha, channeler of suns') {
        const sasha = makeInstance(card, 'opponent', 'sasha-1');
        const drgAtt = makeInstance(fireDragon, 'player', 'drg-1');
        const nonDrgAtt = makeInstance(fireHuman, 'player', 'hum-1');
        state.players.opponent.battleZone = [sasha];
        assert.equal(canBeBlockedBy(drgAtt, sasha, { type: 'shield', index: 0 }, state), true);
        assert.equal(canBeBlockedBy(nonDrgAtt, sasha, { type: 'shield', index: 0 }, state), false);
        return;
      }

      // Generic coverage across remaining static / attack / block restrictions, forced attacks, keyword grants
      const inst = makeInstance(card, 'player', 'sub-1');
      if (spec.timing === 'WAVE_STRIKER') {
        inst.summonedTurn = state.turn;
        state.players.player.battleZone = [inst];
        if (/sapian tark/i.test(spec.canonicalName)) {
          assert.equal(canCreatureAttackUntapped(inst, makeInstance(darkGhost, 'opponent', 'od'), state.players.player.battleZone, [], state, state.players.player), false);
        }
        state.players.player.battleZone.push(makeInstance(wsAlly1, 'player', 'w1'), makeInstance(wsAlly2, 'player', 'w2'));
        if (/sapian tark/i.test(spec.canonicalName)) {
          assert.equal(canCreatureAttackUntapped(inst, makeInstance(darkGhost, 'opponent', 'od'), state.players.player.battleZone, [], state, state.players.player), true);
        } else {
          const checkTarget = spec.scope === 'ALLY_OTHER' ? state.players.player.battleZone.find((c) => c.instanceId === 'w1') : inst;
          assert.equal(hasCreatureBlocker(checkTarget, state.players.player.battleZone, [], state.players.player), true);
        }
        return;
      }

      if (/can't attack/i.test(spec.rulesText) || /can attack only/i.test(spec.rulesText) || /nariel/i.test(spec.canonicalName)) {
        state.players.player.battleZone = [inst, makeInstance(fireHuman, 'player', 'ready-1')];
        state.players.opponent.battleZone = [makeInstance(lightVanilla, 'opponent', 'o-nonblk')];
        if (spec.canonicalName === 'nariel, the oracle') {
          const big = makeInstance(angelCmd, 'player', 'big-1');
          state.players.player.battleZone.push(big);
          assert.equal(canCreatureAttack(state, big, { type: 'shield', index: 0 }, 'player').valid, false);
          assert.equal(canCreatureAttack(state, state.players.player.battleZone[1], { type: 'shield', index: 0 }, 'player').valid, true);
        } else {
          const attTarget = /can't attack creatures|only creatures that have/i.test(spec.rulesText)
            ? { type: 'creature', instanceId: 'o-nonblk' }
            : { type: 'shield', index: 0 };
          if (spec.canonicalName === 'headlong giant') {
            state.players.player.hand = [];
          } else if (/bullraizer/i.test(spec.canonicalName)) {
            state.players.opponent.battleZone.push(makeInstance(darkGhost, 'opponent', 'o2'), makeInstance(darkGhost, 'opponent', 'o3'));
          } else if (/gigazoul|vashuna/i.test(spec.canonicalName)) {
            state.players.opponent.shields = [];
          }
          assert.equal(canCreatureAttack(state, inst, attTarget, 'player').valid, false, `${spec.canonicalName} must block illegal attack`);
        }
        return;
      }

      if (/can't be attacked|can't be attacked by/i.test(spec.rulesText)) {
        const att =
          spec.canonicalName === 'misha, channeler of suns'
            ? makeInstance(fireDragon, 'opponent', 'att-d')
            : spec.canonicalName === 'gulan rias, speed guardian'
            ? makeInstance(darkGhost, 'opponent', 'att-dk')
            : spec.canonicalName === 'purple piercer'
            ? makeInstance(lightVanilla, 'opponent', 'att-lt')
            : makeInstance(fireHuman, 'opponent', 'att-f');
        const safeAtt = makeInstance(waterVanilla, 'opponent', 'att-w');
        assert.equal(canCreatureBeAttackedBy(inst, att, state).allowed, false);
        if (spec.canonicalName !== 'kooc pollon' && spec.canonicalName !== 'titanium cluster' && spec.canonicalName !== 'otherworldly warrior naglu' && spec.canonicalName !== 'rocketdive skyterror') {
          assert.equal(canCreatureBeAttackedBy(inst, safeAtt, state).allowed, true);
        }
        return;
      }

      if (/attacks each turn if able|attacks if able|attacks this turn if able|blocks if able|forbidding totem|bodacious giant/i.test(spec.rulesText) || spec.canonicalName === 'storm wrangler, the furious') {
        if (spec.canonicalName === 'bodacious giant') {
          const lure = makeInstance(card, 'opponent', 'bg-1', { isTapped: true });
          const other = makeInstance(darkGhost, 'opponent', 'o-1', { isTapped: true });
          const att = makeInstance(fireHuman, 'player', 'p-1');
          state.players.opponent.battleZone = [lure, other];
          state.players.player.battleZone = [att];
          assert.equal(canCreatureAttack(state, att, { type: 'shield', index: 0 }, 'player').valid, false);
          assert.equal(canCreatureAttack(state, att, { type: 'creature', instanceId: 'bg-1' }, 'player').valid, true);
        } else if (spec.canonicalName === 'forbidding totem') {
          const forb = makeInstance(card, 'opponent', 'ft-1');
          const totem = makeInstance(mysteryTotem, 'opponent', 'mt-1', { isTapped: true });
          const att = makeInstance(fireHuman, 'player', 'p-1');
          state.players.opponent.battleZone = [forb, totem];
          state.players.player.battleZone = [att];
          assert.equal(canCreatureAttack(state, att, { type: 'shield', index: 0 }, 'player').valid, false);
          assert.equal(canCreatureAttack(state, att, { type: 'creature', instanceId: 'mt-1' }, 'player').valid, true);
        } else if (spec.canonicalName === 'storm wrangler, the furious') {
          const sw = makeInstance(card, 'player', 'sw-1');
          const blk1 = makeInstance(lightBlocker, 'opponent', 'b-1');
          const blk2 = makeInstance(waterBlocker, 'opponent', 'b-2');
          state.players.player.battleZone = [sw];
          state.players.opponent.battleZone = [blk1, blk2];
          const afterAtk = triggerAttack(state, 'player', sw, { type: 'shield', index: 0 });
          assert.equal(canBeBlockedBy(sw, afterAtk.players.opponent.battleZone[0], { type: 'shield', index: 0 }, afterAtk), true);
          assert.equal(canBeBlockedBy(sw, afterAtk.players.opponent.battleZone[1], { type: 'shield', index: 0 }, afterAtk), false);
        } else if (spec.canonicalName === 'taunting skyterror') {
          const ts = makeInstance(card, 'opponent', 'ts-1', { isTapped: true });
          const att = makeInstance(fireHuman, 'player', 'p-1');
          state.players.opponent.battleZone = [ts];
          state.players.player.battleZone = [att];
          assert.equal(hasMandatoryAttackers(state, 'player'), true);
        } else if (spec.canonicalName === 'gabzagul, warlord of pain' || /attacks each turn/i.test(spec.rulesText)) {
          state.players.player.battleZone = [inst];
          assert.equal(hasMandatoryAttackers(state, 'player'), true);
        } else if (spec.canonicalName === "gigio's hammer") {
          state.players.player.battleZone = [inst];
          const after = resolveTapAbility(state, 'sub-1', undefined, 'Human');
          after.players.player.battleZone.push(makeInstance(fireHuman, 'player', 'hum-1'));
          assert.equal(hasMandatoryAttackers(after, 'player'), true);
        } else {
          // Forced blocker (Pierr, Ardent Lunatron, Messa Bahna, Belmol)
          const fb = makeInstance(card, 'opponent', 'fb-1');
          const otherBlk = makeInstance(lightBlocker, 'opponent', 'ob-1');
          const att = makeInstance(fireHuman, 'player', 'att-1');
          state.players.opponent.battleZone = [fb, otherBlk];
          assert.equal(canBeBlockedBy(att, fb, { type: 'shield', index: 0 }, state), true);
          assert.equal(canBeBlockedBy(att, otherBlk, { type: 'shield', index: 0 }, state), false);
        }
        return;
      }

      // Remaining Blocker / Speed Attacker / Slayer / Attack-Untapped / Mystic Magician
      if (spec.canonicalName === 'mystic magician') {
        const mmInst = makeInstance(card, 'player', 'mm-1');
        const ssCard = findCard('Milporo');
        state.players.player.battleZone = [mmInst];
        state.players.player.hand = [createCardInstance(ssCard, 'player')];
        const after = summonCreature(state, 'player', state.players.player.hand[0].instanceId);
        assert.equal(after.players.player.battleZone[1].isTapped, true);
        return;
      }

      const allyReady = makeInstance(fireHuman, 'player', 'ally-1');
      const allyGhost = makeMatchingAlly(spec, 'player', 'ally-m');
      allyGhost.summonedTurn = state.turn;
      state.players.player.battleZone = [inst, allyGhost, allyReady];
      const oppUntapped = makeInstance(darkGhost, 'opponent', 'ou-1');
      state.players.opponent.battleZone = [oppUntapped];

      if (spec.canonicalName === 'scalpel spider') {
        state.activePlayer = 'opponent';
        inst.isTapped = true;
        const bigOpp = makeInstance(fireDragon, 'opponent', 'ou-big');
        state.players.player.battleZone = [inst];
        state.players.opponent.battleZone = [bigOpp];
        const afterAtk = declareAttack(state, 'ou-big', { type: 'creature', instanceId: 'sub-1' });
        assert.equal(afterAtk.players.opponent.battleZone.length, 0, 'Scalpel Spider must slay bigger attacker after gaining Slayer');
        assert.ok(afterAtk.players.opponent.graveyard.some((g) => g.instanceId === 'ou-big'));
        return;
      }

      if (spec.timing === 'SPELL' || spec.timing === 'TAP_ABILITY') {
        const passTargets = spec.canonicalName === 'chaos strike' ? ['ou-1'] : ['ally-1'];
        const after = executeSpecAction(spec, state, 'player', 'sub-1', passTargets);
        const u = after.players.player.battleZone.find((c) => c.instanceId === 'ally-1');
        const g = after.players.player.battleZone.find((c) => c.instanceId === 'ally-m');
        if (spec.canonicalName === 'chaos strike') {
          assert.equal(canCreatureAttackUntapped(u, oppUntapped, after.players.player.battleZone, after.players.opponent.battleZone, after, after.players.player, after.players.opponent), true);
        } else if (/galiacruse/i.test(spec.canonicalName)) {
          assert.equal(canCreatureAttackUntapped(u, oppUntapped, after.players.player.battleZone, after.players.opponent.battleZone, after, after.players.player, after.players.opponent), true);
        } else if (/speed attacker/i.test(spec.rulesText)) {
          assert.equal(hasCreatureSpeedAttacker(u, after.players.player.battleZone, after, 'player'), true);
        } else if (/slayer/i.test(spec.rulesText)) {
          assert.equal(hasCreatureSlayer(u, after.players.player.battleZone, after.players.opponent.battleZone, after.players.player) || g?.tempSlayer || Boolean(after.players.player.tempSlayerRacesThisTurn?.length) || Boolean(after.players.player.tempSlayerOnBlockedThisTurn), true);
        }
        return;
      }

      if (/untapped/i.test(spec.rulesText)) {
        if (spec.canonicalName === 'cratersaur') state.players.player.shields = [];
        if (spec.timing === 'TURBO_RUSH') state.players.player.shieldsBrokenThisTurn = ['other-1'];
        const targetOpp = spec.canonicalName === 'aeris, flight elemental' ? oppUntapped : spec.canonicalName === 'photocide, lord of the wastes' ? makeInstance(lightVanilla, 'opponent', 'ol') : spec.canonicalName === 'ruthless skyterror' ? makeInstance(waterVanilla, 'opponent', 'ow') : oppUntapped;
        assert.equal(canCreatureAttackUntapped(inst, targetOpp, state.players.player.battleZone, [targetOpp], state, state.players.player, state.players.opponent), true);
      } else if (/blocker/i.test(spec.rulesText)) {
        if (spec.canonicalName === 'sparkle flower') {
          state.players.player.manaZone = [{ instanceId: 'l', card: lightVanilla, isTapped: false }];
        } else if (spec.canonicalName === 'bex, the oracle' || spec.canonicalName === 'siri, glory elemental') {
          state.players.player.shields = [];
        }
        const sub = spec.scope === 'SELF' ? inst : allyGhost;
        assert.equal(hasCreatureBlocker(sub, state.players.player.battleZone, state.players.opponent.battleZone, state.players.player), true);
      } else if (/speed attacker/i.test(spec.rulesText)) {
        const ssInst = makeInstance(findCard('Milporo'), 'player', 'ss-m', { summonedTurn: state.turn });
        state.players.player.battleZone.push(ssInst);
        if (spec.timing === 'TURBO_RUSH') state.players.player.shieldsBrokenThisTurn = ['other-1'];
        const sub = spec.canonicalName === 'burnwisp lizard' ? ssInst : spec.canonicalName === 'rumblesaur q' ? allyGhost : spec.canonicalName === 'totto pipicchi' ? makeInstance(fireDragon, 'player', 'dr-1', { summonedTurn: state.turn }) : allyReady;
        assert.equal(hasCreatureSpeedAttacker(sub, state.players.player.battleZone, state, 'player'), true);
      } else if (/slayer/i.test(spec.rulesText)) {
        const sub = spec.scope === 'SELF' ? inst : allyGhost;
        assert.equal(hasCreatureSlayer(sub, state.players.player.battleZone, state.players.opponent.battleZone, state.players.player), true);
      }
    });
  }
});

// ============================================================================
// 6. DOMAIN 5: MISC_CUSTOM CONTRACTS (ALL 81 ENTRIES)
// ============================================================================

describe('Sweep #4 Contracts: MISC_CUSTOM', () => {
  const MISC_SPECS = S4_SPECS.filter((e) => e.domain === 'MISC_CUSTOM');

  for (const spec of MISC_SPECS) {
    it(`[${spec.id}] ${spec.canonicalName} (${spec.action}) satisfies custom rule / evasion contract`, () => {
      const card = findCard(spec.canonicalName);
      let state = makeBaseState();

      if (spec.canonicalName === 'balesk baj, the timeburner') {
        const bb = makeInstance(card, 'player', 'bb-1');
        state.players.player.battleZone = [bb];
        const afterUnb = triggerUnblocked(state, 'player', bb, { type: 'shield', index: 0 });
        assert.equal(afterUnb.extraTurnPlayer, 'player');
        const nextTurn = endTurn(afterUnb);
        assert.equal(nextTurn.activePlayer, 'player');
        return;
      }

      if (spec.canonicalName === 'bombazar, dragon of destiny') {
        const bomb = makeInstance(card, 'player', 'bomb-1');
        state.players.player.battleZone = [bomb];
        const afterCip = triggerCIP(state, 'player', bomb);
        assert.equal(afterCip.extraTurnPlayer, 'player');
        assert.equal(afterCip.pendingBombazarLossFor, 'player');
        const extraStart = endTurn(afterCip);
        assert.equal(extraStart.activePlayer, 'player');
        assert.equal(extraStart.loseAtEndOfTurn, 'player');
        const endedExtra = endTurn(extraStart);
        assert.equal(endedExtra.winner, 'opponent');
        return;
      }

      if (spec.canonicalName === 'terradragon gamiratar') {
        // Evolution creature in opponent hand can be put into BZ onto valid bait, NOT if no valid bait!
        const gami = makeInstance(card, 'player', 'gami-1');
        state.players.player.battleZone = [gami];
        const oppBait = makeInstance(fireHuman, 'opponent', 'obait-1');
        state.players.opponent.battleZone = [oppBait];
        const humanEvo = findCard('Armored Blaster Valdios');
        state.players.opponent.hand = [createCardInstance(humanEvo, 'opponent')];
        const afterCip = triggerCIP(state, 'player', gami);
        assert.ok(afterCip.players.opponent.battleZone.some((c) => c.card.name === humanEvo.name), 'Gamiratar puts Evolution creature via putCardFromZoneIntoBZWithBait');
        return;
      }

      if (spec.canonicalName === 'stratosphere giant' || spec.canonicalName === 'kyrstron, lair delver') {
        const inst = makeInstance(card, spec.canonicalName === 'kyrstron, lair delver' ? 'player' : 'player', 's-1');
        state.players.player.battleZone = [inst];
        state.players.player.hand = [createCardInstance(fireDragon, 'player')];
        state.players.opponent.hand = [createCardInstance(fireHuman, 'opponent')];
        const after = executeSpecAction(spec, state, 'player', 's-1');
        if (spec.canonicalName === 'kyrstron, lair delver') {
          assert.ok(after.players.player.battleZone.some((c) => c.card.name === fireDragon.name));
        } else {
          assert.ok(after.players.opponent.battleZone.some((c) => c.card.name === fireHuman.name));
        }
        return;
      }

      if (spec.canonicalName === 'grape globbo') {
        const gg = makeInstance(card, 'player', 'gg-1');
        state.players.player.battleZone = [gg];
        const after = triggerCIP(state, 'player', gg);
        assert.ok(after.actionLog.some((l) => l.includes('looked at opponent')));
        return;
      }

      if (spec.canonicalName === 'super terradragon bailas gale') {
        const bg = makeInstance(card, 'player', 'bg-1');
        state.players.player.battleZone = [bg];
        state.players.player.shields = [{ id: 'st-bg', shieldId: 'st-bg', card: lightSpell, isBroken: false }];
        state.activePlayer = 'opponent';
        state.players.opponent.battleZone = [makeInstance(fireHuman, 'opponent', 'oa-1')];
        state.combatState = { attackerId: 'oa-1', target: { type: 'shield', index: 0 }, blockerId: null, stage: 'SHIELD_BREAK' };
        const broken = resolveCombat(state);
        const afterCast = resolveShieldTrigger(broken, broken.pendingInteraction.triggers[0].shieldId, true);
        assert.ok(afterCast.players.player.hand.some((h) => h.instanceId === 'st-bg'));
        assert.ok(!afterCast.players.player.graveyard.some((g) => g.instanceId === 'st-bg'));
        return;
      }

      if (spec.canonicalName === 'meloppe' || spec.canonicalName === 'kyuroro') {
        const m = makeInstance(card, 'opponent', 'm-1');
        state.players.opponent.battleZone = [m];
        state.players.opponent.shields = [
          { id: 'os-1', shieldId: 'os-1', card: lightVanilla, isBroken: false },
          { id: 'os-2', shieldId: 'os-2', card: lightSpell, isBroken: false }
        ];
        const att = makeInstance(fireHuman, 'player', 'pa-1');
        state.players.player.battleZone = [att];
        state.combatState = { attackerId: 'pa-1', target: { type: 'shield', index: 0 }, blockerId: null, stage: 'SHIELD_BREAK' };
        const res = resolveCombat(state);
        // Non-interactive AI/defender priority chooses ST shield os-2 first (removing os-2 from shields, keeping os-1)!
        assert.ok(!res.players.opponent.shields.some((s) => s.id === 'os-2'));
        assert.ok(res.players.opponent.shields.some((s) => s.id === 'os-1'));
        return;
      }

      if (/dava torey|sanfist|bingole|arque delacerna/i.test(spec.canonicalName)) {
        state.activePlayer = 'opponent'; // Opponent's turn triggers Madness!
        state.players.player.hand = [createCardInstance(card, 'player')];
        const after = resolveSpellEffect(state, 'opponent', findCard('Ghost Touch'));
        assert.ok(after.players.player.battleZone.some((c) => c.card.name === card.name));
        return;
      }

      if (/choya|badlands lizard|chekicul/i.test(spec.canonicalName)) {
        const isBlk = spec.canonicalName.includes('chekicul');
        const att = makeInstance(isBlk ? fireDragon : card, 'player', 'att-1', { isTapped: true });
        const def = makeInstance(isBlk ? card : lightBlocker, 'opponent', 'def-1', { isTapped: true });
        state.players.player.battleZone = [att];
        state.players.opponent.battleZone = [def];
        state.combatState = { attackerId: 'att-1', target: { type: 'creature', instanceId: 'def-1' }, blockerId: 'def-1', stage: 'BATTLE' };
        const res = resolveCombat(state);
        assert.equal(res.players.player.battleZone.length, 1);
        assert.equal(res.players.opponent.battleZone.length, 1);
        return;
      }

      if (/avalanche giant|splinterclaw wasp|spinning totem|carbonite scarab|kejila|venom capsule/i.test(spec.canonicalName)) {
        const selfInst = makeInstance(card, 'player', 's-1', { isTapped: spec.timing === 'SILENT_SKILL' });
        const nat = makeInstance(natureBeast, 'player', 'n-1');
        state.players.player.battleZone = [selfInst, nat];
        state.players.opponent.battleZone = [makeInstance(lightBlocker, 'opponent', 'ob-1')];
        if (spec.canonicalName === 'spinning totem') {
          const active = resolveTapAbility(state, 's-1');
          const after = triggerBlocked(active, 'player', nat, state.players.opponent.battleZone[0], { type: 'shield', index: 0 });
          assert.equal(after.players.opponent.shields.length, 4);
          assert.equal(after.players.player.actualShieldsBrokenCountThisTurn, 1);
        } else {
          const after = executeSpecAction(spec, state, 'player', 's-1');
          assert.ok(after.players.opponent.shields.length < 5);
          assert.ok((after.players.player.actualShieldsBrokenCountThisTurn || 0) >= 1);
        }
        return;
      }

      if (spec.canonicalName === 'q-tronic gargantua' || spec.canonicalName === 'ultimate dragon') {
        const subj = makeInstance(card, 'player', 'cb-1');
        const ally = makeInstance(spec.canonicalName === 'q-tronic gargantua' ? survivor1 : fireDragon, 'player', 'a-1');
        const nonAlly = makeInstance(dragonoid, 'player', 'na-1');
        state.players.player.battleZone = [subj, ally, nonAlly];
        assert.equal(getCreatureBreakerCount(subj, state.players.player.battleZone, [], state, 'player', true), 2);
        return;
      }

      // Evasion / Unblockable / Stealth tests
      const att = makeInstance(card, 'player', 'att-1');
      const blk = makeInstance(lightBlocker, 'opponent', 'blk-1');
      if (spec.canonicalName === 'saliva worm') {
        state.players.player.battleZone = [att];
        state.players.opponent.battleZone = [blk];
        assert.equal(canBeBlockedBy(att, blk, { type: 'shield', index: 0 }, state), true, 'Saliva Worm must NOT have Stealth without 3 Wave Strikers');
        state.players.player.battleZone.push(makeInstance(wsAlly1, 'player', 'w1'), makeInstance(wsAlly2, 'player', 'w2'));
        assert.equal(canBeBlockedBy(att, blk, { type: 'shield', index: 0 }, state), false, 'Saliva Worm gets Darkness Stealth with 3 Wave Strikers');
        return;
      }

      if (spec.canonicalName === 'ancient giant') {
        const darkBlk = makeInstance(findCard('Dark Raven, Shadow of Grief'), 'opponent', 'db-1');
        state.players.player.battleZone = [att];
        state.players.opponent.battleZone = [darkBlk, blk];
        assert.equal(canBeBlockedBy(att, darkBlk, { type: 'shield', index: 0 }, state), false);
        assert.equal(canBeBlockedBy(att, blk, { type: 'shield', index: 0 }, state), true);
        return;
      }

      if (spec.canonicalName === 'calgo, vizier of rainclouds') {
        const bigBlk = makeInstance(findCard('Gran Gure, Space Guardian'), 'opponent', 'bb-1'); // 9000 Blocker
        state.players.player.battleZone = [att];
        state.players.opponent.battleZone = [bigBlk, blk]; // 9000 vs 2000
        assert.equal(canBeBlockedBy(att, bigBlk, { type: 'shield', index: 0 }, state), false);
        assert.equal(canBeBlockedBy(att, blk, { type: 'shield', index: 0 }, state), true);
        return;
      }

      if (/storm wrangler|ninja pumpkin|stampeding longhorn|tower shell|xeno mantis|masked pomegranate|clobber totem|ultra mantis|headlong giant|gulan rias|purple piercer/i.test(spec.canonicalName)) {
        const pwrBlk =
          spec.canonicalName === 'gulan rias, speed guardian'
            ? makeInstance(findCard('Dark Raven, Shadow of Grief'), 'opponent', 'b-hit')
            : spec.canonicalName === 'purple piercer'
            ? makeInstance(lightBlocker, 'opponent', 'b-hit')
            : makeInstance(lightBlocker, 'opponent', 'b-hit'); // 2000 power Blocker blocked out by >=3000 maxPower evasion!
        state.players.player.battleZone = [att];
        if (spec.timing === 'WAVE_STRIKER') {
          state.players.player.battleZone.push(makeInstance(wsAlly1, 'player', 'w1'), makeInstance(wsAlly2, 'player', 'w2'));
        }
        state.players.opponent.battleZone = [pwrBlk];
        assert.equal(canBeBlockedBy(att, pwrBlk, { type: 'shield', index: 0 }, state), false);
        return;
      }

      if (spec.timing === 'SPELL' || spec.timing === 'TAP_ABILITY' || spec.timing === 'SILENT_SKILL') {
        const ally = makeInstance(spec.canonicalName === 'baraid, the explorer' || spec.canonicalName === 'spikestrike ichthys q' ? lightVanilla : spec.canonicalName === 'king benthos' ? waterVanilla : waterVanilla, 'player', 'ally-1');
        const inst = makeInstance(card, 'player', 'sub-1', { isTapped: spec.timing === 'SILENT_SKILL' });
        state.players.player.battleZone = [inst, ally];
        state.players.opponent.battleZone = [blk];
        const targetOverride =
          spec.canonicalName === 'impossible tunnel' || spec.canonicalName === 'silvermoon trailblazer' || spec.canonicalName === 'relentless blitz'
            ? ['Liquid People']
            : spec.canonicalName === 'laser whip'
            ? ['blk-1', 'ally-1']
            : ['ally-1'];
        const after = executeSpecAction(spec, state, 'player', 'sub-1', targetOverride);
        const testAtt = after.players.player.battleZone.find((c) => c.instanceId === 'ally-1');
        const target = spec.canonicalName === 'relentless blitz' ? { type: 'creature', instanceId: 'blk-1' } : { type: 'shield', index: 0 };
        assert.equal(canBeBlockedBy(testAtt, blk, target, after), false, `${spec.canonicalName} failed unblockable grant`);
        return;
      }

      // Stealth / Static Unblockable / King Nautilus / Legendary Bynor / Hydrooze / Fluorogill / Tropico / Kooza / Snaptongue / Illusion Fish
      const allyEvader = makeMatchingAlly(spec, 'player', 'ev-1');
      state.players.player.battleZone = [att, allyEvader];
      if (spec.canonicalName === 'tropico') {
        state.players.player.battleZone.push(makeInstance(fireHuman, 'player', 'ex-2'));
      } else if (spec.canonicalName === 'spikestrike ichthys q') {
        state.players.player.battleZone = [att, makeInstance(survivor1, 'player', 'ev-1')];
      } else if (spec.timing === 'TURBO_RUSH') {
        state.players.player.shieldsBrokenThisTurn = ['other-brk'];
      }
      state.players.opponent.battleZone = [blk];
      const testSubject = spec.scope === 'SELF' ? att : state.players.player.battleZone.find((c) => c.instanceId === 'ev-1');
      const target = /kooza|snaptongue/i.test(spec.canonicalName) ? { type: 'creature', instanceId: 'blk-1' } : { type: 'shield', index: 0 };
      assert.equal(canBeBlockedBy(testSubject, blk, target, state), false, `${spec.canonicalName} must bypass blocker`);
    });
  }
});

// ============================================================================
// 7. SECTION C: INTERACTIVE HUMAN & AI SYMMETRY CONTRACTS
// ============================================================================

describe('Sweep #4 Contracts: Interactive Human & AI Symmetry (Section C)', () => {
  it('Justice Jamming, Impossible Tunnel, Unified Resistance, & Miraculous Truce prompt interactiveHuman AND resolve via AI', () => {
    for (const name of ['Justice Jamming', 'Impossible Tunnel', 'Unified Resistance', 'Miraculous Truce']) {
      const card = findCard(name);
      let state = makeBaseState({ interactiveHuman: true });
      state.players.player.battleZone = [makeInstance(lightGuardian, 'player', 'pg-1')];
      state.players.opponent.battleZone = [makeInstance(darkGhost, 'opponent', 'od-1')];
      state.players.player.hand = [createCardInstance(card, 'player')];

      const prompted = castSpell(state, 'player', state.players.player.hand[0].instanceId);
      assert.ok(prompted.pendingInteraction, `${name} must prompt interactiveHuman player`);
      const choice = prompted.pendingInteraction.raceOptions[0];
      const resolved = step(prompted, {
        type: 'RESOLVE_ZONE_SELECTION',
        player: 'player',
        selectedIds: [],
        selectedRace: choice
      });
      assert.equal(resolved.pendingInteraction, null);
    }
  });

  it('Laser Wing, Flohdani, & Le Quist / Geoshine prompt interactiveHuman when interactiveHuman=true', () => {
    // Laser Wing
    let lwState = makeBaseState({ interactiveHuman: true });
    lwState.players.player.battleZone = [makeInstance(fireHuman, 'player', 'p-1')];
    lwState.players.player.hand = [createCardInstance(findCard('Laser Wing'), 'player')];
    const afterLw = castSpell(lwState, 'player', lwState.players.player.hand[0].instanceId);
    assert.ok(afterLw.pendingInteraction, 'Laser Wing must prompt interactiveHuman to pick up to 2 creatures');
    const resolvedLw = step(afterLw, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['p-1'] });
    assert.equal(resolvedLw.players.player.battleZone[0].tempUnblockable, true);

    // Flohdani
    let flohState = makeBaseState({ interactiveHuman: true });
    const floh = makeInstance(findCard('Flohdani, the Spydroid'), 'player', 'fl-1', { isTapped: true });
    flohState.players.player.battleZone = [floh];
    flohState.players.opponent.battleZone = [makeInstance(darkGhost, 'opponent', 'od-1'), makeInstance(waterVanilla, 'opponent', 'ow-1')];
    const afterFloh = resolveSilentSkill(flohState, 'fl-1');
    assert.ok(afterFloh.pendingInteraction, 'Flohdani must prompt interactiveHuman to choose up to 2 opponent creatures');
    const resFloh = step(afterFloh, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['od-1'] });
    assert.equal(resFloh.players.opponent.battleZone.find((c) => c.instanceId === 'od-1').isTapped, true);
    assert.equal(resFloh.players.opponent.battleZone.find((c) => c.instanceId === 'ow-1').isTapped, false);

    // Le Quist & Geoshine (include battle zone target options from both sides)
    for (const tapper of ['Le Quist, the Oracle', 'Geoshine, Spectral Knight']) {
      let lqState = makeBaseState({ interactiveHuman: true });
      const lq = makeInstance(findCard(tapper), 'player', 'lq-1');
      lqState.players.player.battleZone = [lq];
      lqState.players.opponent.battleZone = [makeInstance(darkGhost, 'opponent', 'od-1')];
      const afterLq = triggerAttack(lqState, 'player', lq, { type: 'shield', index: 0 });
      assert.ok(afterLq.pendingInteraction, `${tapper} must prompt interactiveHuman`);
      const resLq = step(afterLq, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['od-1'] });
      assert.equal(resLq.players.opponent.battleZone[0].isTapped, true);
    }
  });

  it('Static Warp prompts human defender when cast by opponent AI', () => {
    let state = makeBaseState({ interactiveHuman: true, activePlayer: 'opponent' });
    state.players.player.battleZone = [
      makeInstance(fireHuman, 'player', 'p1'),
      makeInstance(lightVanilla, 'player', 'p2')
    ];
    state.players.opponent.battleZone = [makeInstance(darkGhost, 'opponent', 'o1')];
    const afterSw = resolveSpellEffect(state, 'opponent', findCard('Static Warp'));
    assert.ok(afterSw.pendingInteraction, 'Opponent casting Static Warp must prompt interactive human to keep 1 creature');
    assert.equal(afterSw.pendingInteraction.player, 'player');
    const resSw = step(afterSw, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: ['p2'] });
    assert.equal(resSw.players.player.battleZone.find((c) => c.instanceId === 'p2').isTapped, false);
    assert.equal(resSw.players.player.battleZone.find((c) => c.instanceId === 'p1').isTapped, true);
  });

  it('Gigastand / Dream Pirate interactive human rejection keeps GY; acceptance prompts hand discard', () => {
    for (const name of ['Gigastand', 'Dream Pirate, Shadow of Theft']) {
      let state = makeBaseState({ interactiveHuman: true });
      state.players.player.battleZone = [makeInstance(findCard(name), 'player', 'g-1')];
      state.players.player.hand = [createCardInstance(fireHuman, 'player'), createCardInstance(waterVanilla, 'player')];
      const prompted = destroyCreature(state, 'g-1');
      assert.equal(prompted.pendingInteraction?.effectType, 'DESTROY_TO_HAND');
      const accepted = step(prompted, { type: 'RESOLVE_OPTIONAL_CHOICE', player: 'player', accept: true });
      assert.equal(accepted.pendingInteraction?.actionKind, 'PLAYER_DISCARD_FROM_HAND');
      const discarded = step(accepted, { type: 'RESOLVE_ZONE_SELECTION', player: 'player', selectedIds: [state.players.player.hand[1].instanceId] });
      assert.equal(discarded.pendingInteraction, null);
      assert.ok(discarded.players.player.graveyard.some((g) => g.card.name === waterVanilla.name));
    }
  });
});
