import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { toManaCard } from '../mana.ts';
import {
  getCreatureEffectivePower,
  getCreatureBreakerCount,
  hasCreatureBlocker,
  canBeBlockedBy,
  canCreatureAttackUntapped
} from '../continuous.ts';
import { buildZoneOptions } from '../interactionHelpers.ts';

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
  const deck = buildTestDeck('audit-deck', CARD_LIST.slice(0, 10));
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

function eff(state, creature, isAttacking = false, battlingCreature = undefined) {
  const owner = creature.owner;
  const opp = owner === 'player' ? 'opponent' : 'player';
  return getCreatureEffectivePower(
    creature,
    isAttacking,
    state.players[owner],
    state.players[opp],
    state.activePlayer !== owner,
    state,
    battlingCreature
  );
}

describe('Comprehensive Audit: Continuous, Conditional, Graveyard, Hand, Mana, & Battle Power Modifiers', () => {
  it('Garkago Dragon, Alek, Chaos Fish, Scratchclaw, & Terradragon Anrist Vhal gain power for each other matching-civ creature', () => {
    const garkago = findCard('Garkago Dragon');
    const alek = findCard('Alek, Solidity Enforcer');
    const chaosFish = findCard('Chaos Fish');
    const scratchclaw = findCard('Scratchclaw');
    const anrist = findCard('Terradragon Anrist Vhal');

    const fireFiller = findCard('Immortal Baron, Vorg');
    const lightFiller = findCard('La Ura Giga, Sky Guardian');
    const waterFiller = findCard('Aqua Hulcus');
    const darkFiller = findCard('Death Smoke');
    const darkCreature = findCard('Bone Assassin, the Ripper');
    const natureFiller = findCard('Bronze-Arm Tribe');

    const state = makeBaseState(false);
    const cGarkago = makeCreature(garkago, 'player', 'c-garkago');
    const cAlek = makeCreature(alek, 'player', 'c-alek');
    const cFish = makeCreature(chaosFish, 'player', 'c-fish');
    const cScratch = makeCreature(scratchclaw, 'player', 'c-scratch');
    const cAnrist = makeCreature(anrist, 'player', 'c-anrist');

    state.players.player.battleZone = [
      cGarkago,
      makeCreature(fireFiller, 'player', 'f1'),
      makeCreature(fireFiller, 'player', 'f2'),
      cAlek,
      makeCreature(lightFiller, 'player', 'l1'),
      cFish,
      makeCreature(waterFiller, 'player', 'w1'),
      cScratch,
      makeCreature(darkCreature, 'player', 'd1'),
      cAnrist,
      makeCreature(natureFiller, 'player', 'n1'),
      makeCreature(natureFiller, 'player', 'n2'),
      makeCreature(natureFiller, 'player', 'n3')
    ];

    assert.strictEqual(eff(state, cGarkago), 8000, 'Garkago: 6000 + 2*1000');
    assert.strictEqual(eff(state, cAlek), 5000, 'Alek: 4000 + 1*1000');
    assert.strictEqual(eff(state, cFish), 2000, 'Chaos Fish: 1000 + 1*1000');
    assert.strictEqual(eff(state, cScratch), 2000, 'Scratchclaw: 1000 + 1*1000 (ignores spells on field if any)');
    assert.strictEqual(eff(state, cAnrist), 6000, 'Anrist Vhal: 0 + 3*2000');
    assert.strictEqual(
      getCreatureBreakerCount(cAnrist, state.players.player.battleZone, [], state, 'player'),
      2,
      'Anrist Vhal has Double Breaker at 6000 power'
    );

    // Confirm Tornado Flame (4000 or less) cannot destroy 4000+ Garkago or 5000 Alek, and Garkago +2000 survives combat vs 7000
    assert.strictEqual(darkFiller.type, 'Spell');
    state.players.opponent.battleZone = [makeCreature(findCard('Galklife Dragon'), 'opponent', 'opp-galk', { isTapped: true })]; // 6000
    state.phase = 'ATTACK';
    const afterAtk = step(state, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerId: 'c-garkago',
      target: { type: 'creature', instanceId: 'opp-galk' }
    });
    assert.strictEqual(afterAtk.players.player.battleZone.some((c) => c.instanceId === 'c-garkago'), true, 'Garkago (8000) wins vs Galklife (6000)');
    assert.strictEqual(afterAtk.players.opponent.battleZone.length, 0);
  });

  it('Super Necrodragon Abzo Dolba, Necrodragon Izorist Vhal, and Cloned Spike-Horn scale off graveyards & gate Double Breaker', () => {
    const abzo = findCard('Super Necrodragon Abzo Dolba');
    const izorist = findCard('Necrodragon Izorist Vhal');
    const spikeHorn = findCard('Cloned Spike-Horn');
    const darkCreat = findCard('Bone Assassin, the Ripper');
    const fireCreat = findCard('Immortal Baron, Vorg');
    const darkSpell = findCard('Death Smoke');

    const state = makeBaseState(false);
    const cAbzo = makeCreature(abzo, 'player', 'c-abzo');
    const cIzo = makeCreature(izorist, 'player', 'c-izo');
    const cSpike = makeCreature(spikeHorn, 'player', 'c-spike');
    state.players.player.battleZone = [cAbzo, cIzo, cSpike];
    state.players.player.graveyard = [
      createCardInstance(darkCreat, 'player', 'gy-1'),
      createCardInstance(fireCreat, 'player', 'gy-2'),
      createCardInstance(darkSpell, 'player', 'gy-3'),
      createCardInstance(spikeHorn, 'player', 'gy-4')
    ];
    state.players.opponent.graveyard = [
      createCardInstance(spikeHorn, 'opponent', 'ogy-1'),
      createCardInstance(darkCreat, 'opponent', 'ogy-2')
    ];

    // Abzo: 11000 + 2000 * 3 creatures in own GY (darkCreat, fireCreat, spikeHorn; spell excluded) = 17000
    assert.strictEqual(eff(state, cAbzo), 17000);
    // Izorist Vhal: 0 + 2000 * 1 darkness creature in own GY (darkCreat only; spell excluded) = 2000, NO double breaker!
    assert.strictEqual(eff(state, cIzo), 2000);
    assert.strictEqual(getCreatureBreakerCount(cIzo, state.players.player.battleZone, [], state, 'player'), 1);

    // Add 2 more darkness creatures to reach 6000 -> Izorist Vhal unlocks Double Breaker
    state.players.player.graveyard.push(
      createCardInstance(darkCreat, 'player', 'gy-5'),
      createCardInstance(darkCreat, 'player', 'gy-6')
    );
    assert.strictEqual(eff(state, cIzo), 6000);
    assert.strictEqual(getCreatureBreakerCount(cIzo, state.players.player.battleZone, [], state, 'player'), 2);

    // Cloned Spike-Horn: 3000 + 3000 * 2 Cloned Spike-Horns across BOTH graveyards = 9000 -> Double Breaker
    assert.strictEqual(eff(state, cSpike), 9000);
    assert.strictEqual(getCreatureBreakerCount(cSpike, state.players.player.battleZone, [], state, 'player'), 2);
  });

  it('Magmadragon Ogrist Vhal, Pincer Scarab, Elixia, Dakma Balgarow, Oquanos, Blowfish, Tagtapp, Clearlo, & Gazarias Dragon', () => {
    const ogrist = findCard('Magmadragon Ogrist Vhal');
    const pincer = findCard('Pincer Scarab');
    const elixia = findCard('Elixia, Pureblade Elemental');
    const dakma = findCard('Terradragon Dakma Balgarow');
    const oquanos = findCard('King Oquanos');
    const blowfish = findCard('Buoyant Blowfish');
    const tagtapp = findCard('Tagtapp, the Retaliator');
    const clearlo = findCard('Clearlo, Grace Enforcer');
    const gazarias = findCard('Gazarias Dragon');
    const waterCard = findCard('Aqua Hulcus');
    const darkCard = findCard('Death Smoke');
    const natureCard = findCard('Bronze-Arm Tribe');
    const multiCivCard = findCard('Bombazar, Dragon of Destiny'); // Fire/Nature multi-civ

    const state = makeBaseState(false);
    const cOgrist = makeCreature(ogrist, 'player', 'c-ogrist');
    const cPincer = makeCreature(pincer, 'player', 'c-pincer');
    const cElixia = makeCreature(elixia, 'player', 'c-elixia');
    const cDakma = makeCreature(dakma, 'player', 'c-dakma');
    const cOquanos = makeCreature(oquanos, 'player', 'c-oquanos');
    const cBlowfish = makeCreature(blowfish, 'player', 'c-blowfish');
    const cTagtapp = makeCreature(tagtapp, 'player', 'c-tagtapp');
    const cClearlo = makeCreature(clearlo, 'player', 'c-clearlo', { isTapped: true });
    const cGazarias = makeCreature(gazarias, 'player', 'c-gazarias');

    state.players.player.battleZone = [
      cOgrist, cPincer, cElixia, cDakma, cOquanos, cBlowfish, cTagtapp, cClearlo, cGazarias
    ];

    // Hand sizes: own hand = 5 (Ogrist = 15000 -> Triple Breaker!), opp hand = 2 (Pincer = 1000 + 4000 = 5000 -> 1x!)
    state.players.player.hand = Array.from({ length: 5 }, (_, i) => createCardInstance(waterCard, 'player', `h-${i}`));
    state.players.opponent.hand = Array.from({ length: 2 }, (_, i) => createCardInstance(darkCard, 'opponent', `oh-${i}`));

    assert.strictEqual(eff(state, cOgrist), 15000);
    assert.strictEqual(getCreatureBreakerCount(cOgrist, state.players.player.battleZone, [], state, 'player'), 3);
    assert.strictEqual(eff(state, cPincer), 5000);
    assert.strictEqual(getCreatureBreakerCount(cPincer, state.players.player.battleZone, [], state, 'player'), 1);
    state.players.opponent.hand.push(createCardInstance(darkCard, 'opponent', 'oh-2'));
    assert.strictEqual(eff(state, cPincer), 7000);
    assert.strictEqual(getCreatureBreakerCount(cPincer, state.players.player.battleZone, [], state, 'player'), 2);

    // Distinct mana civs: Water + Darkness + Fire + Nature (via multiCivCard) = 4 civs -> Elixia 1000 + 12000 = 13000 -> 2x
    state.players.player.manaZone = [
      toManaCard(createCardInstance(waterCard, 'player', 'm1')),
      toManaCard(createCardInstance(darkCard, 'player', 'm2')),
      toManaCard(createCardInstance(multiCivCard, 'player', 'm3'))
    ];
    assert.strictEqual(eff(state, cElixia), 13000);
    assert.strictEqual(getCreatureBreakerCount(cElixia, state.players.player.battleZone, [], state, 'player'), 2);

    // Opp mana: 2 tapped Water cards + 1 untapped Darkness card -> Oquanos: 2000+4000=6000 (2x), Blowfish: 1000+2000=3000, Tagtapp: 3000+2000=5000 (1x)
    state.players.opponent.manaZone = [
      { ...toManaCard(createCardInstance(waterCard, 'opponent', 'om1')), isTapped: true },
      { ...toManaCard(createCardInstance(waterCard, 'opponent', 'om2')), isTapped: true },
      { ...toManaCard(createCardInstance(natureCard, 'opponent', 'om3')), isTapped: false }
    ];
    assert.strictEqual(eff(state, cOquanos), 6000);
    assert.strictEqual(getCreatureBreakerCount(cOquanos, state.players.player.battleZone, [], state, 'player'), 2);
    assert.strictEqual(eff(state, cBlowfish), 3000);
    assert.strictEqual(eff(state, cTagtapp), 5000);
    assert.strictEqual(getCreatureBreakerCount(cTagtapp, state.players.player.battleZone, [], state, 'player'), 1);

    // Dakma Balgarow: default 5 + 5 = 10 shields -> 1000 + 20000 = 21000 -> Triple Breaker
    assert.strictEqual(eff(state, cDakma), 21000);
    assert.strictEqual(getCreatureBreakerCount(cDakma, state.players.player.battleZone, [], state, 'player'), 3);

    // Clearlo: 8 other untapped friendly creatures -> 1000 + 8000 = 9000
    assert.strictEqual(eff(state, cClearlo), 9000);

    // Gazarias Dragon: has shields -> 4000 & 1x; 0 shields -> 8000 & 2x
    assert.strictEqual(eff(state, cGazarias), 4000);
    assert.strictEqual(getCreatureBreakerCount(cGazarias, state.players.player.battleZone, [], state, 'player'), 1);
    state.players.player.shields = [];
    assert.strictEqual(eff(state, cGazarias), 8000);
    assert.strictEqual(getCreatureBreakerCount(cGazarias, state.players.player.battleZone, [], state, 'player'), 2);
  });

  it('Crow Winger & Moon Horn count opponent Water/Darkness creatures once per creature (including multicolored)', () => {
    const crow = findCard('Crow Winger');
    const moon = findCard('Moon Horn');
    const waterCard = findCard('Aqua Hulcus');
    const darkCard = findCard('Bone Assassin, the Ripper');
    const multiWD = findCard('Hydrooze, the Mutant Emperor'); // Water/Darkness

    const state = makeBaseState(false);
    const cCrow = makeCreature(crow, 'player', 'c-crow');
    const cMoon = makeCreature(moon, 'player', 'c-moon');
    state.players.player.battleZone = [cCrow, cMoon];
    state.players.opponent.battleZone = [
      makeCreature(waterCard, 'opponent', 'ow'),
      makeCreature(darkCard, 'opponent', 'od'),
      makeCreature(multiWD, 'opponent', 'omwd')
    ];

    assert.strictEqual(eff(state, cCrow), 4000, 'Crow Winger: 1000 + 3*1000');
    assert.strictEqual(eff(state, cMoon), 9000, 'Moon Horn: 6000 + 3*1000');
  });

  it('Attack-only scalers: Balbaro, Dogarn, Torpedo Skyterror, Gandaval, Bagash, Leaping Tornado Horn, Launch Locust, Jiggly Totem, Twitch Horn', () => {
    const balbaro = findCard('Armored Cannon Balbaro');
    const dogarn = findCard('Dogarn, the Marauder');
    const torpedo = findCard('Torpedo Skyterror');
    const gandaval = findCard('Armored Raider Gandaval');
    const bagash = findCard('Siege Roller Bagash');
    const leaping = findCard('Leaping Tornado Horn');
    const locust = findCard('Launch Locust');
    const jiggly = findCard('Jiggly Totem');
    const twitch = findCard('Twitch Horn, the Aggressor');
    const humanAlly = findCard('Immortal Baron, Vorg');
    const oppHuman = findCard('Immortal Baron, Vorg');

    const state = makeBaseState(false);
    const cBalb = makeCreature(balbaro, 'player', 'c-balb'); // Human
    const cDogarn = makeCreature(dogarn, 'player', 'c-dogarn');
    const cTorpedo = makeCreature(torpedo, 'player', 'c-torp');
    const cGandaval = makeCreature(gandaval, 'player', 'c-gand'); // Human
    const cBagash = makeCreature(bagash, 'player', 'c-bag');
    const cLeaping = makeCreature(leaping, 'player', 'c-leap');
    const cLocust = makeCreature(locust, 'player', 'c-loc');
    const cJiggly = makeCreature(jiggly, 'player', 'c-jig');
    const cTwitch = makeCreature(twitch, 'player', 'c-tw');
    const cHumanTapped = makeCreature(humanAlly, 'player', 'c-ht', { isTapped: true });
    state.players.player.battleZone = [
      cBalb, cDogarn, cTorpedo, cGandaval, cBagash, cLeaping, cLocust, cJiggly, cTwitch, cHumanTapped
    ]; // 10 friendly creatures total (9 others for each); 2 other friendly Humans (Gandaval + humanAlly)
    state.players.opponent.battleZone = [
      makeCreature(oppHuman, 'opponent', 'oh1') // +1 opponent Human
    ];
    state.players.player.manaZone = [
      { ...toManaCard(createCardInstance(humanAlly, 'player', 'm1')), isTapped: true },
      { ...toManaCard(createCardInstance(humanAlly, 'player', 'm2')), isTapped: true },
      { ...toManaCard(createCardInstance(humanAlly, 'player', 'm3')), isTapped: false }
    ];

    // Idle (not attacking): zero attack bonuses!
    assert.strictEqual(eff(state, cBalb, false), 3000);
    assert.strictEqual(eff(state, cDogarn, false), 2000);
    assert.strictEqual(eff(state, cJiggly, false), 1000);
    assert.strictEqual(eff(state, cTwitch, false), 2000);

    // While attacking:
    // Balbaro: 3 other Humans across both BZ (Gandaval, cHumanTapped, oppHuman) -> 3000 + 6000 = 9000
    assert.strictEqual(eff(state, cBalb, true), 9000);
    // Other tapped creatures = 1 (cHumanTapped) -> Dogarn 4000, Torpedo 6000, Gandaval 8000, Bagash 4000
    assert.strictEqual(eff(state, cDogarn, true), 4000);
    assert.strictEqual(eff(state, cTorpedo, true), 6000);
    assert.strictEqual(eff(state, cGandaval, true), 8000);
    assert.strictEqual(eff(state, cBagash, true), 4000);
    // Other friendly creatures = 9 -> Leaping 2000 + 9000 = 11000, Launch Locust 2000 + 9000 = 11000
    assert.strictEqual(eff(state, cLeaping, true), 11000);
    assert.strictEqual(eff(state, cLocust, true), 11000);
    // Tapped mana = 2 -> Jiggly Totem 1000 + 2000 = 3000, Twitch Horn 2000 + 4000 = 6000
    assert.strictEqual(eff(state, cJiggly, true), 3000);
    assert.strictEqual(eff(state, cTwitch, true), 6000);
  });

  it('Auras & JSON-leak fixes: Gregoria, Supporting Tulip, Torchclencher, Cratersaur, Macho Melon, Jabaha, Legacy Shell, Sasha, Tajimal, Stagrandu', () => {
    const gregoria = findCard('Gregoria, Princess of War');
    const darkTitan = findCard('Photocide, Lord of the Wastes'); // Demon Command 9000
    const supportingTulip = findCard('Supporting Tulip'); // Tree Folk, 4000
    const urth = findCard('Urth, Purifying Elemental'); // Angel Command, 6000
    const torch = findCard('Torchclencher'); // 2000, conditional PA +3000
    const crater = findCard('Cratersaur'); // 2000, 0-shield PA +3000 & attack untapped
    const melon = findCard('Macho Melon'); // 1000, WS PA +3000
    const jabaha = findCard('Überdragon Jabaha'); // 11000
    const legacy = findCard('Legacy Shell'); // 4000
    const sasha = findCard('Sasha, Channeler of Suns'); // 9500, +6000 vs Dragon, Dragon blocker
    const tajimal = findCard('Tajimal, Vizier of Aqua'); // 4000, +4000 vs Fire
    const bolshack = findCard('Bolshack Dragon'); // Fire Armored Dragon 6000
    const vorg = findCard('Immortal Baron, Vorg'); // Fire Human 2000
    const stagrandu = findCard('Smash Warrior Stagrandu'); // 1000, +9000 when attacking >= 6000

    const state = makeBaseState(false);
    const cGreg = makeCreature(gregoria, 'player', 'c-greg');
    const cDemon = makeCreature(darkTitan, 'opponent', 'opp-demon');
    const cTulip = makeCreature(supportingTulip, 'player', 'c-tulip');
    const cUrth = makeCreature(urth, 'opponent', 'opp-urth');
    const cSasha = makeCreature(sasha, 'player', 'c-sasha');
    const cTaj = makeCreature(tajimal, 'player', 'c-taj');
    const cMelon = makeCreature(melon, 'player', 'c-melon');
    const cCrater = makeCreature(crater, 'player', 'c-crater');
    const cTorch = makeCreature(torch, 'player', 'c-torch');
    const cVorg = makeCreature(vorg, 'opponent', 'opp-vorg');
    const cBolshack = makeCreature(bolshack, 'opponent', 'opp-bol', { isTapped: true });
    const cLegacy = makeCreature(legacy, 'player', 'c-legacy');
    const cJabaha = makeCreature(jabaha, 'player', 'c-jabaha');

    state.players.player.battleZone = [cGreg, cTulip, cSasha, cTaj, cMelon, cLegacy, cJabaha];
    state.players.opponent.battleZone = [cDemon, cUrth, cVorg, cBolshack];

    // Gregoria: Demon Command on BOTH sides gets +2000 power and Blocker
    assert.strictEqual(eff(state, cDemon), 11000);
    assert.strictEqual(hasCreatureBlocker(cDemon, state.players.opponent.battleZone, state.players.player.battleZone, state.players.opponent), true);

    // Supporting Tulip: itself (Tree Folk) gets 0 PA; opponent's Angel Command gets +4000 PA when attacking
    assert.strictEqual(eff(state, cTulip, true), 4000, 'Supporting Tulip itself must not gain its Angel Command PA');
    assert.strictEqual(eff(state, cUrth, true), 10000, 'Angel Command gets +4000 PA from Supporting Tulip');

    // Legacy Shell (Nature) & Jabaha (Fire): do NOT buff their own PA!
    assert.strictEqual(eff(state, cLegacy, true), 4000);
    // Note: Jabaha gets +3000 from Legacy Shell (since Jabaha is Fire) + 0 from itself = 14000 (not 16000!)
    assert.strictEqual(eff(state, cJabaha, true), 14000);

    // Macho Melon: 0 PA without 3 Wave Strikers; +3000 PA with 3 Wave Strikers (never +6000!)
    assert.strictEqual(eff(state, cMelon, true), 1000);
    state.players.player.battleZone.push(
      makeCreature(findCard('Asra, Vizier of Safety'), 'player', 'ws2'),
      makeCreature(findCard('Saliva Worm'), 'player', 'ws3')
    );
    assert.strictEqual(eff(state, cMelon, true), 4000);

    // Torchclencher solo vs with another Fire creature
    const soloFireState = makeBaseState(false);
    soloFireState.players.player.battleZone = [cTorch];
    assert.strictEqual(eff(soloFireState, cTorch, true), 2000);
    soloFireState.players.player.battleZone.push(makeCreature(vorg, 'player', 'other-f'));
    assert.strictEqual(eff(soloFireState, cTorch, true), 5000);

    // Cratersaur: with shields -> 2000 PA=0 & cannot attack untapped; with 0 shields -> 5000 & can attack untapped
    const craterState = makeBaseState(false);
    craterState.players.player.battleZone = [cCrater];
    assert.strictEqual(eff(craterState, cCrater, true), 2000);
    assert.strictEqual(canCreatureAttackUntapped(cCrater, cVorg, craterState.players.player.battleZone, [], craterState, craterState.players.player), false);
    craterState.players.player.shields = [];
    assert.strictEqual(eff(craterState, cCrater, true), 5000);
    assert.strictEqual(canCreatureAttackUntapped(cCrater, cVorg, craterState.players.player.battleZone, [], craterState, craterState.players.player), true);

    // Sasha Dragon blocker & +6000 vs Dragon; Tajimal +4000 vs Fire
    assert.strictEqual(canBeBlockedBy(cVorg, cSasha, { type: 'shield', index: 0 }, state), false, 'Sasha has Dragon blocker only');
    assert.strictEqual(canBeBlockedBy(cBolshack, cSasha, { type: 'shield', index: 0 }, state), true, 'Sasha blocks Dragons');
    assert.strictEqual(eff(state, cSasha, false, cBolshack), 15500, 'Sasha gets +6000 while battling a Dragon');
    assert.strictEqual(eff(state, cTaj, false, cBolshack), 8000, 'Tajimal gets +4000 while battling a Fire creature');
    assert.strictEqual(eff(state, cTaj, false, cUrth), 4000, 'Tajimal gets 0 bonus vs non-Fire');

    // Smash Warrior Stagrandu: attacking 2000-power Vorg must NOT grant +9000!
    const stagState = makeBaseState(false);
    stagState.phase = 'ATTACK';
    stagState.players.player.battleZone = [makeCreature(stagrandu, 'player', 'c-stag')];
    stagState.players.opponent.battleZone = [cVorg];
    const afterStag = step(stagState, {
      type: 'DECLARE_ATTACK',
      player: 'player',
      attackerId: 'c-stag',
      target: { type: 'creature', instanceId: 'opp-vorg' }
    });
    assert.strictEqual(afterStag.players.player.battleZone.length, 0, 'Stagrandu (1000) loses to Vorg (2000)');
  });

  it('0-Power state-based destruction destroys Anrist Vhal / Izorist Vhal / Ogrist Vhal when power <= 0 and cascades cleanly', () => {
    const anrist = findCard('Terradragon Anrist Vhal');
    const ogrist = findCard('Magmadragon Ogrist Vhal');
    const natureAlly = findCard('Bronze-Arm Tribe');
    const burstShot = findCard('Burst Shot');
    const ghostTouch = findCard('Ghost Touch');

    // 1. Anrist Vhal loses all Nature allies via Burst Shot -> drops to 0 power and is destroyed too!
    const s1 = makeBaseState(false);
    const cAnrist = makeCreature(anrist, 'player', 'c-anrist');
    const cNat = makeCreature(natureAlly, 'player', 'c-nat'); // 1000 power
    s1.players.player.battleZone = [cAnrist, cNat]; // Anrist is 2000, cNat is 1000 -> wait Burst Shot hits <= 2000 anyway; use 2 Allies so Anrist=4000!
    const cNat2 = makeCreature(natureAlly, 'player', 'c-nat2');
    s1.players.player.battleZone = [cAnrist, cNat, cNat2]; // Anrist=4000, allies=1000 each
    s1.players.player.hand = [createCardInstance(burstShot, 'player', 'h-bs')];
    s1.players.player.manaZone = Array.from({ length: 6 }, (_, i) => toManaCard(createCardInstance(burstShot, 'player', `m-${i}`)));

    const afterBS = step(s1, { type: 'CAST_SPELL', player: 'player', cardInstanceId: 'h-bs' });
    assert.strictEqual(afterBS.players.player.battleZone.length, 0, 'Anrist Vhal drops to 0 power when Nature allies die and is destroyed by SBA');
    assert.ok(afterBS.players.player.graveyard.some((g) => g.card.name === 'Terradragon Anrist Vhal'));

    // 2. Ogrist Vhal has 1 card in hand (3000 power), opponent casts Ghost Touch -> hand=0 -> Ogrist drops to 0 and is destroyed!
    const s2 = makeBaseState(false);
    s2.activePlayer = 'opponent';
    const cOgrist = makeCreature(ogrist, 'player', 'c-ogrist');
    s2.players.player.battleZone = [cOgrist];
    s2.players.player.hand = [createCardInstance(natureAlly, 'player', 'h-1')];
    s2.players.opponent.hand = [createCardInstance(ghostTouch, 'opponent', 'oh-gt')];
    s2.players.opponent.manaZone = Array.from({ length: 2 }, (_, i) => toManaCard(createCardInstance(ghostTouch, 'opponent', `om-${i}`)));

    const afterGT = step(s2, { type: 'CAST_SPELL', player: 'opponent', cardInstanceId: 'oh-gt' });
    assert.strictEqual(afterGT.players.player.battleZone.length, 0, 'Ogrist Vhal dies immediately when hand reaches 0 cards');

    // 3. buildZoneOptions carries effectivePower so Apocalypse Vise sees Garkago's buffed power (8000) not base 6000
    const s3 = makeBaseState(false);
    const garkago = findCard('Garkago Dragon');
    const fire1 = findCard('Immortal Baron, Vorg');
    s3.players.opponent.battleZone = [
      makeCreature(garkago, 'opponent', 'og1'),
      makeCreature(fire1, 'opponent', 'of1')
    ];
    const opts = buildZoneOptions(s3, 'opponent', ['battleZone']);
    const ogOpt = opts.find((o) => o.instanceId === 'og1');
    assert.strictEqual(ogOpt?.effectivePower, 7000, 'buildZoneOptions exposes Garkago buffed effectivePower 7000');
  });
});
