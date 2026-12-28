import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../../engine/state.ts';
import { step } from '../../engine/reducer.ts';
import {
  canActivateTapAbility,
  getAvailableTapAbilities,
  getGrantedTapAbilities
} from '../../engine/tapAbilities.ts';
import {
  canOpponentTapCreature,
  getSpellTargetRequirement
} from '../../engine/targeting.ts';
import {
  canBeBlockedBy,
  canCreatureAttack,
  hasCreatureBlocker,
  isCreatureUnblockable
} from '../../engine/continuous.ts';
import { isCreatureMandatoryAttacker } from '../../engine/cardUtils.ts';
import { hasMandatoryAttackers } from '../../engine/combat.ts';
import { castSpell } from '../../engine/spells.ts';
import { destroyCreature } from '../../engine/boardRemoval.ts';
import {
  DESKTOP_INSPECTOR_COLLAPSED_OFFSET_CLASS,
  DESKTOP_INSPECTOR_EXPANDED_OFFSET_CLASS,
  formatSyntheticOptionLabel,
  getInspectorClearOverlayPositionClass,
  getOptionBadgeText,
  hasCommonRace,
  isCivilizationOption,
  isRacePickerActionKind,
  pickRandomOpponentDeck,
  RANDOM_AI_DECK_OPTION_VALUE,
  resolvePendingInteractionPlayer,
  shouldAiActForState,
  validateZoneSelectionState
} from './interactionUiHelpers.ts';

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

const fireVanilla = findCard('Immortal Baron, Vorg');
const lightVanilla = findCard('Iere, Vizier of Bullets');
const waterVanilla = findCard('Aqua Vehicle');
const darkVanilla = findCard('Writhing Bone Ghoul');
const natureVanilla = findCard('Burning Mane');

function makeBaseState(overrides = {}) {
  const s = initializeGame(
    { id: 'p-deck', name: 'P', items: [{ card: fireVanilla, count: 40 }], updatedAt: 1700000000000 },
    { id: 'o-deck', name: 'O', items: [{ card: darkVanilla, count: 40 }], updatedAt: 1700000000000 },
    'player',
    { shuffle: false }
  );
  const deckFiller = [fireVanilla, natureVanilla, lightVanilla, waterVanilla, darkVanilla].map((c) =>
    createCardInstance(c, 'player')
  );
  return {
    ...s,
    turn: 4,
    activePlayer: 'player',
    phase: 'MAIN',
    interactiveHuman: true,
    combatState: null,
    pendingInteraction: null,
    winner: null,
    players: {
      player: {
        ...s.players.player,
        deck: deckFiller,
        hand: [],
        shields: Array.from({ length: 5 }, (_, i) =>
          createShieldInstance(lightVanilla, 'player', `ps-${i}`)
        ),
        manaZone: [
          { ...createCardInstance(lightVanilla, 'player'), isTapped: false },
          { ...createCardInstance(waterVanilla, 'player'), isTapped: false },
          { ...createCardInstance(darkVanilla, 'player'), isTapped: false },
          { ...createCardInstance(fireVanilla, 'player'), isTapped: false },
          { ...createCardInstance(natureVanilla, 'player'), isTapped: false },
          { ...createCardInstance(natureVanilla, 'player'), isTapped: false },
          { ...createCardInstance(lightVanilla, 'player'), isTapped: false }
        ]
      },
      opponent: {
        ...s.players.opponent,
        deck: [...deckFiller],
        hand: [createCardInstance(darkVanilla, 'opponent')],
        shields: Array.from({ length: 5 }, (_, i) =>
          createShieldInstance(darkVanilla, 'opponent', `os-${i}`)
        ),
        manaZone: [
          { ...createCardInstance(darkVanilla, 'opponent'), isTapped: false },
          { ...createCardInstance(waterVanilla, 'opponent'), isTapped: false }
        ]
      }
    },
    ...overrides
  };
}

describe('UI Interactive Seam Contracts', () => {
  describe('1. Shared $tap Aura Evolutions & Multi-$tap Disambiguation', () => {
    const auras = [
      { cardName: 'Phantasmal Horror Gigazald', allyCard: darkVanilla, expectedSource: 'GIGAZALD' },
      { cardName: 'Fort Megacluster', allyCard: waterVanilla, expectedSource: 'FORT_MEGACLUSTER' },
      { cardName: 'Living Citadel Vosh', allyCard: natureVanilla, expectedSource: 'VOSH' },
      { cardName: 'Arc Bine, the Astounding', allyCard: lightVanilla, expectedSource: 'ARC_BINE' },
      { cardName: 'Lava Walker Executo', allyCard: fireVanilla, expectedSource: 'EXECUTO' }
    ];

    for (const { cardName, allyCard, expectedSource } of auras) {
      it(`exposes and activates ${cardName} ($tap: ${expectedSource}) via getAvailableTapAbilities`, () => {
        const auraCard = findCard(cardName);
        const auraInst = makeInstance(auraCard, 'player', 'aura-1', { summonedTurn: 1 });
        const ally = makeInstance(allyCard, 'player', 'ally-1', { summonedTurn: 1 });
        const bz = [auraInst, ally];

        const granted = getGrantedTapAbilities(bz, ally);
        assert.ok(granted.includes(expectedSource), `${cardName} should grant ${expectedSource}`);

        const options = getAvailableTapAbilities(bz, ally);
        assert.equal(options.length, 1);
        assert.equal(options[0].source, expectedSource);

        let state = makeBaseState();
        state.players.player.battleZone = bz;
        state.players.opponent.battleZone = [makeInstance(darkVanilla, 'opponent', 'opp-1')];

        assert.equal(canActivateTapAbility(state, ally, 'player').valid, true);

        const after = step(state, {
          type: 'ACTIVATE_TAP_ABILITY',
          player: 'player',
          creatureInstanceId: ally.instanceId,
          abilitySource: expectedSource
        });

        const updatedAlly = after.players.player.battleZone.find((c) => c.instanceId === 'ally-1');
        assert.equal(updatedAlly.isTapped, true, `${expectedSource} activation must tap ally`);
      });
    }

    it('isolates multiple shared auras on the same creature without cross-fallthrough (Arc Bine + Fort Megacluster, Vosh non-shadowed)', () => {
      const fort = makeInstance(findCard('Fort Megacluster'), 'player', 'fort-1');
      const arcBine = makeInstance(findCard('Arc Bine, the Astounding'), 'player', 'arc-1');
      const vosh = makeInstance(findCard('Living Citadel Vosh'), 'player', 'vosh-1');
      // Use a Light/Water/Nature multicolor friendly board via dual-civ ally (Gonta or Pale Moon / synthetic or Water+Light ally)
      const lightWaterAllyCard =
        CARD_LIST.find(
          (c) =>
            c.civilizations.includes('Light') &&
            c.civilizations.includes('Water') &&
            !c.isEvolution &&
            c.type === 'Creature'
        ) || findCard('Ra Vu, Seeker of Lightning');

      const ally = makeInstance(lightWaterAllyCard, 'player', 'multi-ally', { summonedTurn: 1 });
      const bz = [fort, arcBine, vosh, ally];

      const options = getAvailableTapAbilities(bz, ally);
      assert.ok(options.some((o) => o.source === 'FORT_MEGACLUSTER'));
      assert.ok(options.some((o) => o.source === 'ARC_BINE'));

      let state = makeBaseState({ phase: 'MAIN' });
      state.players.player.battleZone = [fort, arcBine, ally];
      state.players.opponent.battleZone = [makeInstance(darkVanilla, 'opponent', 'opp-untapped')];
      const handBefore = state.players.player.hand.length;

      // Explicitly invoke ARC_BINE on a Water/Light creature — must NOT trigger FORT_MEGACLUSTER draw!
      const afterArc = step(state, {
        type: 'ACTIVATE_TAP_ABILITY',
        player: 'player',
        creatureInstanceId: 'multi-ally',
        abilitySource: 'ARC_BINE'
      });
      assert.equal(afterArc.players.player.hand.length, handBefore, 'ARC_BINE must not fall through to FORT_MEGACLUSTER draw');
      assert.ok(
        afterArc.pendingInteraction?.actionKind === 'PLAYER_TAP_OPP_BZ' ||
          afterArc.players.opponent.battleZone[0].isTapped,
        'ARC_BINE should prompt/tap opponent creature'
      );

      // Explicitly invoke FORT_MEGACLUSTER on Sopian (native Water $tap) — draws 1 without setting tempUnblockable / GRANT_UNBLOCKABLE prompt
      const sopian = makeInstance(findCard('Sopian'), 'player', 'native-1', { summonedTurn: 1 });
      const fortWater = makeInstance(findCard('Fort Megacluster'), 'player', 'fort-2');
      const bz2 = [fortWater, sopian];
      const opts2 = getAvailableTapAbilities(bz2, sopian);
      assert.ok(opts2.some((o) => o.source === 'NATIVE'));
      assert.ok(opts2.some((o) => o.source === 'FORT_MEGACLUSTER'));

      let state2 = makeBaseState({ phase: 'MAIN' });
      state2.players.player.battleZone = bz2;
      const hand2Before = state2.players.player.hand.length;
      const afterFort = step(state2, {
        type: 'ACTIVATE_TAP_ABILITY',
        player: 'player',
        creatureInstanceId: 'native-1',
        abilitySource: 'FORT_MEGACLUSTER'
      });
      assert.equal(afterFort.players.player.hand.length, hand2Before + 1);
      assert.equal(afterFort.pendingInteraction, null, 'FORT_MEGACLUSTER must not fall through to Sopian prompt');

      // Invoking NATIVE on Sopian does not draw a card
      const sopian2 = makeInstance(findCard('Sopian'), 'player', 'native-2', { summonedTurn: 1 });
      let state3 = makeBaseState({ phase: 'MAIN' });
      state3.players.player.battleZone = [fortWater, sopian2];
      const afterNative = step(state3, {
        type: 'ACTIVATE_TAP_ABILITY',
        player: 'player',
        creatureInstanceId: 'native-2',
        abilitySource: 'NATIVE'
      });
      assert.equal(afterNative.players.player.hand.length, state3.players.player.hand.length, 'NATIVE Sopian must not draw for FORT_MEGACLUSTER');
    });

    it('respects summoning sickness for aura-granted $tap ability', () => {
      let state = makeBaseState({ turn: 4, phase: 'MAIN' });
      const fort = makeInstance(findCard('Fort Megacluster'), 'player', 'fort-1', { summonedTurn: 1 });
      const freshWater = makeInstance(waterVanilla, 'player', 'fresh-1', { summonedTurn: 4 });
      state.players.player.battleZone = [fort, freshWater];

      assert.equal(getAvailableTapAbilities(state.players.player.battleZone, freshWater).length, 1);
      assert.equal(canActivateTapAbility(state, freshWater, 'player').valid, false);
    });
  });

  describe('2. UI Targeting & Ulex Tap Immunity Sync', () => {
    it('excludes opponent Ulex, the Dauntless from tap spell highlights and Jil Warka destruction tap targets', () => {
      const ulexCard = findCard('Ulex, the Dauntless');
      const oppUlex = makeInstance(ulexCard, 'opponent', 'opp-ulex');
      const oppNormal = makeInstance(darkVanilla, 'opponent', 'opp-normal');
      const state = makeBaseState();
      state.players.player.battleZone = [makeInstance(waterVanilla, 'player', 'p-water')];
      state.players.opponent.battleZone = [oppUlex, oppNormal];

      for (const tapSpellName of ['Thunder Net', 'Moonlight Flash', 'Solar Ray', 'Lightning Charger', 'Cloned Deflector']) {
        const req = getSpellTargetRequirement(findCard(tapSpellName), state, 'player');
        assert.ok(!req.validTargetIds.includes('opp-ulex'), `${tapSpellName} must exclude opponent Ulex`);
        assert.ok(req.validTargetIds.includes('opp-normal'), `${tapSpellName} should include normal opponent creature`);
      }

      assert.equal(canOpponentTapCreature(oppUlex, 'player'), false);
      assert.equal(canOpponentTapCreature(oppUlex, 'opponent'), true, 'Owner can still tap own Ulex');

      // Jil Warka destruction tap effect must skip opponent Ulex
      const jilWarka = makeInstance(findCard('Jil Warka, Time Guardian'), 'player', 'p-jil');
      state.players.player.battleZone = [jilWarka];
      const afterDestroy = destroyCreature(state, 'p-jil');
      const tapOptIds = (afterDestroy.pendingInteraction?.options || []).map((o) => o.instanceId);
      assert.ok(!tapOptIds.includes('opp-ulex'), 'Jil Warka prompt must exclude opponent Ulex');
      assert.ok(tapOptIds.includes('opp-normal'), 'Jil Warka prompt must include normal opponent creature');
    });

    it('syncs BattleZoneView attackability & Inspector live keyword helpers (Miracle Portal, Bodacious Giant, Lemik, Unblockable, Spinal Parasite)', () => {
      const state = makeBaseState({ turn: 5, phase: 'ATTACK' });
      // Miracle Portal & Nariel, the Oracle: high-power creature blocked normally, unblocked against shields via tempIgnoreAttackPrevention
      const highAttacker = makeInstance(findCard('Boltail Dragon'), 'player', 'p-att', {
        summonedTurn: 1,
        tempIgnoreAttackPrevention: false
      });
      const nariel = makeInstance(findCard('Nariel, the Oracle'), 'opponent', 'opp-nariel', { isTapped: true });
      state.players.player.battleZone = [highAttacker];
      state.players.opponent.battleZone = [nariel];
      assert.equal(
        canCreatureAttack(state, highAttacker, { type: 'shield', index: 0 }, 'player').valid,
        false,
        'Nariel blocks >= 3000 power creature attack'
      );
      assert.equal(
        canCreatureAttack(
          state,
          { ...highAttacker, tempIgnoreAttackPrevention: true },
          { type: 'shield', index: 0 },
          'player'
        ).valid,
        true,
        'Miracle Portal ignores attack restrictions when attacking opponent'
      );

      // Bodacious Giant tapped on opponent board forces creature attacks toward Bodacious Giant
      const lowAttacker = makeInstance(fireVanilla, 'player', 'p-low', { summonedTurn: 1 });
      const oppBodacious = makeInstance(findCard('Bodacious Giant'), 'opponent', 'opp-bod', { isTapped: true });
      const oppOtherTapped = makeInstance(darkVanilla, 'opponent', 'opp-other', { isTapped: true });
      state.players.player.battleZone = [lowAttacker];
      state.players.opponent.battleZone = [oppBodacious, oppOtherTapped];
      assert.equal(
        canCreatureAttack(state, lowAttacker, { type: 'creature', instanceId: 'opp-bod' }, 'player').valid,
        true,
        'Tapped Bodacious Giant is attackable'
      );
      assert.equal(
        canCreatureAttack(state, lowAttacker, { type: 'creature', instanceId: 'opp-other' }, 'player').valid,
        false,
        'Other opponent creature is NOT attackable while tapped Bodacious Giant must be attacked'
      );

      // Lurking Eel: Fire and nature blocker (blocks Fire/Nature, cannot block Water/Light)
      const lurkingEel = makeInstance(findCard('Lurking Eel'), 'player', 'eel-1');
      assert.equal(hasCreatureBlocker(lurkingEel, [lurkingEel], []), true);
      const eelOppFire = makeInstance(fireVanilla, 'opponent', 'opp-fire');
      const eelOppWater = makeInstance(waterVanilla, 'opponent', 'opp-water');
      const oppAtkState = makeBaseState({ activePlayer: 'opponent' });
      oppAtkState.players.player.battleZone = [lurkingEel];
      oppAtkState.players.opponent.battleZone = [eelOppFire, eelOppWater];
      assert.equal(
        canBeBlockedBy(eelOppFire, lurkingEel, { type: 'player' }, oppAtkState),
        true
      );
      assert.equal(
        canBeBlockedBy(eelOppWater, lurkingEel, { type: 'player' }, oppAtkState),
        false
      );

      // Lemik, Vizier of Thought + Aqua Rider (tempBlocker) sync via hasCreatureBlocker
      const lemik = makeInstance(findCard('Lemik, Vizier of Thought'), 'player', 'lemik-1');
      const waterAlly = makeInstance(waterVanilla, 'player', 'w-ally');
      assert.equal(hasCreatureBlocker(waterAlly, [waterAlly], []), false);
      assert.equal(hasCreatureBlocker(waterAlly, [lemik, waterAlly], []), true);
      const aquaRider = makeInstance(findCard('Aqua Rider'), 'player', 'ar-1');
      assert.equal(hasCreatureBlocker(aquaRider, [aquaRider], []), false);
      assert.equal(hasCreatureBlocker({ ...aquaRider, tempBlocker: true }, [aquaRider], []), true);

      // Fluorogill Manta unblockable grant to Light & Darkness allies
      const manta = makeInstance(findCard('Fluorogill Manta'), 'player', 'manta-1');
      const lightAlly = makeInstance(lightVanilla, 'player', 'l-ally');
      assert.equal(
        isCreatureUnblockable(lightAlly, { type: 'player' }, [], [manta, lightAlly], [], state.players.player, state.players.opponent, state),
        true
      );
      assert.equal(
        isCreatureUnblockable(waterAlly, { type: 'player' }, [], [manta, waterAlly], [], state.players.player, state.players.opponent, state),
        false
      );

      // Saliva Worm Wave Striker grants Darkness Stealth cleanly via canBeBlockedBy
      const salivaWorm = makeInstance(findCard('Saliva Worm'), 'player', 'sw-1');
      const wsAlly1 = makeInstance(findCard('Aqua Trickster'), 'player', 'ws-1');
      const wsAlly2 = makeInstance(findCard('Macho Melon'), 'player', 'ws-2');
      const darkBlocker = makeInstance(findCard('Bloody Squito'), 'opponent', 'opp-db');
      const swSoloState = makeBaseState({ activePlayer: 'player' });
      swSoloState.players.player.battleZone = [salivaWorm];
      swSoloState.players.opponent.battleZone = [darkBlocker];
      assert.equal(
        canBeBlockedBy(salivaWorm, darkBlocker, { type: 'player' }, swSoloState),
        true
      );
      const swWsState = makeBaseState({ activePlayer: 'player' });
      swWsState.players.player.battleZone = [salivaWorm, wsAlly1, wsAlly2];
      swWsState.players.opponent.battleZone = [darkBlocker];
      assert.equal(
        canBeBlockedBy(salivaWorm, darkBlocker, { type: 'player' }, swWsState),
        false,
        'Saliva Worm gains Darkness Stealth when Wave Striker is active'
      );

      // Mandatory attacker UI badges: native Braid Claw + Spinal Parasite chosen attacker (tempAttacksIfAble)
      const braidClaw = makeInstance(findCard('Deadly Fighter Braid Claw'), 'player', 'bc-1', { summonedTurn: 1 });
      assert.equal(isCreatureMandatoryAttacker(braidClaw, [], state, 'player'), true);
      state.players.player.battleZone = [braidClaw];
      assert.equal(hasMandatoryAttackers(state, 'player'), true);

      const spChosen = makeInstance(fireVanilla, 'player', 'p-sp-chosen', { summonedTurn: 1, tempAttacksIfAble: true });
      assert.equal(isCreatureMandatoryAttacker(spChosen, [], state, 'player'), true);
      state.players.player.battleZone = [spChosen];
      assert.equal(hasMandatoryAttackers(state, 'player'), true);
    });
  });

  describe('3. Modal Synthetic Pickers, Validation, Badges, & Laser Wing Non-Reprompt', () => {
    it('formats Mechadragon, Roulette of Ruin, Astral Warper, and Civilization pickers cleanly', () => {
      assert.equal(isRacePickerActionKind('CHOOSE_NUMBER'), true);
      assert.equal(isRacePickerActionKind('SPELL_CHOOSE_RACE'), true);
      assert.equal(isRacePickerActionKind('TAP_CHOOSE_RACE'), true);
      assert.equal(isRacePickerActionKind('CIP_CHOOSE_RACE'), true);
      assert.equal(isCivilizationOption('Darkness'), true);
      assert.equal(isCivilizationOption('Dragon'), false);

      assert.equal(
        formatSyntheticOptionLabel('CHOOSE_NUMBER', '3000', "Mechadragon's Breath"),
        '3,000 Power'
      );
      assert.equal(
        formatSyntheticOptionLabel('CHOOSE_NUMBER', '5', 'Roulette of Ruin'),
        'Cost 5'
      );
      assert.equal(
        formatSyntheticOptionLabel('CHOOSE_NUMBER', '2', 'Astral Warper'),
        'Draw 2 cards'
      );
      assert.equal(
        formatSyntheticOptionLabel(
          'CHOOSE_NUMBER',
          '2',
          'Brain Serum',
          'Brain Serum: Draw up to 2 card(s). Choose how many to draw:'
        ),
        'Draw 2 cards'
      );
      assert.equal(
        formatSyntheticOptionLabel(
          'CHOOSE_NUMBER',
          '1',
          'Brain Serum',
          'Brain Serum: Draw up to 2 card(s). Choose how many to draw:'
        ),
        'Draw 1 card'
      );
      assert.equal(
        formatSyntheticOptionLabel(
          'CHOOSE_NUMBER',
          '0',
          'Brain Serum',
          'Brain Serum: Draw up to 2 card(s). Choose how many to draw:'
        ),
        'Draw 0 cards'
      );
      assert.equal(
        formatSyntheticOptionLabel('SPELL_CHOOSE_RACE', 'Darkness', 'Justice Jamming'),
        'Darkness'
      );
    });

    it('renders order/zone badges for Miraculous Plague mana and Garatyano/Reorder top-N', () => {
      assert.equal(getOptionBadgeText('MIRACULOUS_PLAGUE_OPP_MANA', 0), '1: Hand');
      assert.equal(getOptionBadgeText('MIRACULOUS_PLAGUE_OPP_MANA', 1), '2: GY');
      assert.equal(getOptionBadgeText('GARATYANO_TOP3', 0), '1');
      assert.equal(getOptionBadgeText('REORDER_TOP_N', 2), '3');
      assert.equal(getOptionBadgeText('PLAYER_SALVAGE_GY', 0), null);
    });

    it('enforces Warped Lunatron even-mana pair validation and Zombie Carnival shared-race filter', () => {
      const lunatronInteraction = {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: 'DM10-001',
        sourceCardName: 'Warped Lunatron',
        actionKind: 'WARPED_LUNATRON_TAP_MANA',
        prompt: 'Choose untapped mana in multiples of 2.',
        options: ['m1', 'm2', 'm3', 'm4'].map((id) => ({
          instanceId: id,
          zone: 'manaZone',
          owner: 'player',
          card: waterVanilla
        })),
        minSelections: 0,
        maxSelections: 4
      };
      assert.equal(validateZoneSelectionState(lunatronInteraction, [], null).canConfirm, true);
      const oddCheck = validateZoneSelectionState(lunatronInteraction, ['m1'], null);
      assert.equal(oddCheck.canConfirm, false);
      assert.ok(oddCheck.errorBanner?.includes('even number'));
      const evenCheck = validateZoneSelectionState(lunatronInteraction, ['m1', 'm2'], null);
      assert.equal(evenCheck.canConfirm, true);
      assert.ok(evenCheck.infoHint?.includes('1 creature'));

      // Zombie Carnival shared race
      let zcState = makeBaseState({ interactiveHuman: true });
      const gyGhost = createCardInstance(findCard('Writhing Bone Ghoul'), 'player'); // Living Dead
      const gyHuman1 = createCardInstance(findCard('Immortal Baron, Vorg'), 'player'); // Human
      const gyHuman2 = createCardInstance(findCard('Deadly Fighter Braid Claw'), 'player'); // Dragonoid (not Human!)
      zcState.players.player.graveyard = [gyGhost, gyHuman1, gyHuman2];
      const zcCardInst = createCardInstance(findCard('Zombie Carnival'), 'player');
      zcState.players.player.hand = [zcCardInst];
      const promptedZC = castSpell(zcState, 'player', zcCardInst.instanceId);
      assert.equal(promptedZC.pendingInteraction?.actionKind, 'PLAYER_SALVAGE_GY');
      assert.ok(promptedZC.pendingInteraction?.contextData?.requireSharedRace);
      assert.ok((promptedZC.pendingInteraction?.raceOptions || []).includes('Living Dead'));
      assert.ok((promptedZC.pendingInteraction?.raceOptions || []).includes('Human'));

      assert.equal(hasCommonRace([gyGhost.card, gyHuman1.card]), false);
      assert.equal(
        validateZoneSelectionState(
          promptedZC.pendingInteraction,
          [gyGhost.instanceId, gyHuman1.instanceId],
          null
        ).canConfirm,
        false
      );
      assert.equal(
        validateZoneSelectionState(
          promptedZC.pendingInteraction,
          [gyGhost.instanceId],
          null
        ).canConfirm,
        true
      );
    });

    it('Laser Wing confirms Arena 0-selection without re-prompting while preserving castSpell() prompt', () => {
      let state = makeBaseState({ interactiveHuman: true });
      const c1 = makeInstance(lightVanilla, 'player', 'p-1');
      const lwCard = findCard('Laser Wing');
      const lwInst = createCardInstance(lwCard, 'player');
      state.players.player.battleZone = [c1];
      state.players.player.hand = [lwInst];

      // 1. Omitted targets triggers ZoneSelectionModal
      const prompted = castSpell(state, 'player', lwInst.instanceId);
      assert.equal(prompted.pendingInteraction?.actionKind, 'GRANT_UNBLOCKABLE_BZ');

      // 2. Explicit empty targets array from Arena multi-spell-target-bar resolves immediately with 0 targets
      const confirmedZero = castSpell(state, 'player', lwInst.instanceId, []);
      assert.equal(confirmedZero.pendingInteraction, null);
      assert.equal(Boolean(confirmedZero.players.player.battleZone[0].tempUnblockable), false);

      // 3. Explicit [c1] applies unblockable only to chosen target
      const confirmedOne = castSpell(state, 'player', lwInst.instanceId, ['p-1']);
      assert.equal(confirmedOne.pendingInteraction, null);
      assert.equal(confirmedOne.players.player.battleZone[0].tempUnblockable, true);
    });
  });

  describe('4. Opponent-Turn Human Prompts Pause AI Loop', () => {
    it('pauses shouldAiActForState for every opponent-turn human prompt and resumes for opponent prompts', () => {
      const humanOpponentTurnSamples = [
        { type: 'ZONE_SELECTION', player: 'player', actionKind: 'STATIC_WARP_KEEP' },
        { type: 'ZONE_SELECTION', player: 'player', actionKind: 'SPINAL_PARASITE_CHOOSE_ATTACKER' },
        { type: 'ZONE_SELECTION', player: 'player', actionKind: 'OPPONENT_CHOOSE_SHIELD' }, // Meloppe
        { type: 'ZONE_SELECTION', player: 'player', actionKind: 'PLAYER_DISCARD_FROM_HAND' },
        { type: 'ZONE_SELECTION', player: 'player', actionKind: 'OPP_DESTROY_OWN_BZ' }, // Crisis Boulder / Proc of Death
        { type: 'OPTIONAL_CHOICE', player: 'player', effectType: 'DRAW', abilityName: 'Bubble Scarab' },
        { type: 'OPTIONAL_CHOICE', player: 'player', effectType: 'SHIELD_SACRIFICE_REPLACEMENT', abilityName: 'Glais Mejicula' },
        { type: 'OPTIONAL_CHOICE', player: 'player', effectType: 'SNORK_LA_RETURN', abilityName: 'Snork La' },
        { type: 'OPTIONAL_CHOICE', player: 'player', effectType: 'MANA_RAMP', abilityName: 'Tropic Crawler' },
        { type: 'OPTIONAL_CHOICE', player: 'player', effectType: 'CAST_FREE_SPELL', abilityName: 'Cosmic Darts' },
        { type: 'BLOCKER_CHOICE', defendingPlayer: 'player', attackerId: 'opp-1', validBlockerIds: ['p-1'], isMandatory: true },
        { type: 'BLOCK_DECLARATION', defendingPlayer: 'player', attackerId: 'opp-1', validBlockerIds: ['p-1'] },
        { type: 'SHIELD_TRIGGER_RESOLUTION', player: 'player', shieldCards: [] }
      ];

      for (const pendingInteraction of humanOpponentTurnSamples) {
        const state = {
          ...makeBaseState({ activePlayer: 'opponent' }),
          pendingInteraction
        };
        assert.equal(resolvePendingInteractionPlayer(pendingInteraction), 'player');
        assert.equal(
          shouldAiActForState(state),
          false,
          `AI loop must pause when human prompt (${pendingInteraction.type}) is open on AI turn`
        );
      }

      // Opponent prompt during player turn -> AI MUST act
      const oppBlockState = {
        ...makeBaseState({ activePlayer: 'player' }),
        pendingInteraction: {
          type: 'BLOCK_DECLARATION',
          defendingPlayer: 'opponent',
          attackerId: 'p-1',
          validBlockerIds: ['o-1']
        }
      };
      assert.equal(resolvePendingInteractionPlayer(oppBlockState.pendingInteraction), 'opponent');
      assert.equal(shouldAiActForState(oppBlockState), true);

      // No pending interaction on opponent turn -> AI acts; on winner -> paused
      assert.equal(shouldAiActForState(makeBaseState({ activePlayer: 'opponent' })), true);
      assert.equal(
        shouldAiActForState(makeBaseState({ activePlayer: 'opponent', winner: 'player' })),
        false
      );
    });
  });

  describe('5. Random Default AI Opponent Deck Helper', () => {
    it('selects uniformly across available decks and rotates cleanly on restart without repeating', () => {
      const decks = [
        { id: 'preset-shobu', name: 'Shobu' },
        { id: 'preset-kokujo', name: 'Kokujo' },
        { id: 'preset-hakuoh', name: 'Hakuoh' }
      ];
      assert.equal(RANDOM_AI_DECK_OPTION_VALUE, '__random__');
      assert.equal(pickRandomOpponentDeck([], { rng: () => 0.5 }), undefined);
      assert.equal(pickRandomOpponentDeck([decks[0]], { excludeDeckId: decks[0].id, rng: () => 0.9 })?.id, 'preset-shobu');
      assert.equal(pickRandomOpponentDeck(decks, { rng: () => 0 })?.id, 'preset-shobu');
      assert.equal(pickRandomOpponentDeck(decks, { rng: () => 0.5 })?.id, 'preset-kokujo');
      assert.equal(pickRandomOpponentDeck(decks, { rng: () => 0.99 })?.id, 'preset-hakuoh');
      assert.equal(pickRandomOpponentDeck(decks, { rng: () => Number.NaN })?.id, 'preset-shobu');

      // Excluding current deck ensures Play Again / Restart rotates cleanly among remaining decks
      assert.equal(
        pickRandomOpponentDeck(decks, { excludeDeckId: 'preset-kokujo', rng: () => 0.25 })?.id,
        'preset-shobu'
      );
      assert.equal(
        pickRandomOpponentDeck(decks, { excludeDeckId: 'preset-kokujo', rng: () => 0.75 })?.id,
        'preset-hakuoh'
      );
    });
  });

  describe('6. Retrieval Modal Inspector Clearance Contracts (#63)', () => {
    const duelDir = dirname(fileURLToPath(import.meta.url));
    const readDuelFile = (name) => readFileSync(join(duelDir, name), 'utf8').replace(/\r\n/g, '\n');

    it('computes desktop overlay offsets matching fluid right command rail and collapsed (w-10) rail', () => {
      assert.equal(DESKTOP_INSPECTOR_EXPANDED_OFFSET_CLASS, 'right-0 lg:right-[clamp(260px,22vw,420px)]');
      assert.equal(DESKTOP_INSPECTOR_COLLAPSED_OFFSET_CLASS, 'right-0 lg:right-10');
      assert.equal(
        getInspectorClearOverlayPositionClass(false),
        'fixed inset-y-0 left-0 right-0 lg:right-[clamp(260px,22vw,420px)]'
      );
      assert.equal(getInspectorClearOverlayPositionClass(true), 'fixed inset-y-0 left-0 right-0 lg:right-10');
    });

    it('keeps retrieval modals clear of the desktop CardInspectorPane without the brittle 290px mask', () => {
      for (const file of [
        'DeckSearchModal.tsx',
        'ZoneSelectionModal.tsx',
        'GraveyardModal.tsx',
        'SilentSkillModal.tsx'
      ]) {
        const src = readDuelFile(file);
        assert.ok(
          src.includes('getInspectorClearOverlayPositionClass(isInspectorCollapsed)'),
          `${file} must offset overlay using getInspectorClearOverlayPositionClass(isInspectorCollapsed)`
        );
        assert.ok(
          !src.includes('fixed inset-0 z-50'),
          `${file} must not obscure the desktop CardInspectorPane with fixed inset-0 z-50`
        );
        assert.ok(
          !src.includes('transparent_290px'),
          `${file} must not rely on the hardcoded 290px CSS mask`
        );
      }
    });

    it('wires hidden-safe hover preview in ZoneSelectionModal and layers mobile inspector above modals', () => {
      const zoneSrc = readDuelFile('ZoneSelectionModal.tsx');
      assert.ok(zoneSrc.includes('if (!opt.isHidden) onHoverCard?.(opt.card)'));
      assert.ok(zoneSrc.includes('if (!opt.isHidden) onHoverCard?.(null)'));

      const arenaSrc = readDuelFile('DuelArena.tsx');
      assert.ok(arenaSrc.includes("activeDrawer === 'inspector' ? 'z-[60]' : 'z-50'"));
      assert.ok(arenaSrc.includes('onInspectGraveyardCard={handleModalInspectCard}'));
      assert.ok(arenaSrc.includes('onHoverCard={handleHoverCard}\n        onInspectCard={handleModalInspectCard}'));
    });
  });
});
