import type { CardDefinition } from '../types/card.ts';
import type {
  CreatureInstance,
  GameState,
  PlayerId
} from './types.ts';
import {
  collectSelectableRaces,
  getCardCapabilities,
  getCardCivilizations,
  getCreatureRaces,
  getOpponentId,
  normalizeRace
} from './cardUtils.ts';
import {
  getCreatureEffectivePower,
  hasCreatureBlocker,
  hasCreatureSpeedAttacker
} from './continuous.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';
import {
  canOpponentTapCreature,
  getChoosableOpponentCreatures,
  pickExplicitOrFirstTarget,
  tapCreaturesInZone
} from './targeting.ts';
import { toManaCard } from './mana.ts';
import { canPutHandCreatureIntoBZ } from './evolutionRules.ts';
import { putCardFromZoneIntoBZWithBait } from './cardEffectRegistry.ts';
import {
  bounceCreature,
  destroyCreature,
  destroyCreaturesBatch,
  discardHandCardsByIndices,
  discardRandomHandCards,
  drawCards,
  findCreature,
  moveManaCardsToGraveyard,
  promptOrSearchDeckForCard,
  rampTopDeckToManaZone,
  salvageFromGraveyard,
  sendCreatureToShields,
  shuffleDeckForPlayer
} from './zones.ts';

function isPhantasmalHorrorGigazald(card: CardDefinition): boolean {
  const nameLower = getCardCapabilities(card).nameLower;
  return (
    nameLower.includes('phantasmal horror gigazald') ||
    /each of your darkness creatures may tap instead of attacking to use this creature's ability/i.test(
      card.rulesText || ''
    )
  );
}

function isFortMegacluster(card: CardDefinition): boolean {
  const nameLower = getCardCapabilities(card).nameLower;
  return (
    nameLower.includes('fort megacluster') ||
    /each of your water creatures may tap instead of attacking to use this creature's ability/i.test(
      card.rulesText || ''
    )
  );
}

function isLivingCitadelVosh(card: CardDefinition): boolean {
  const nameLower = getCardCapabilities(card).nameLower;
  return (
    nameLower.includes('living citadel vosh') ||
    /each of your nature creatures may tap instead of attacking to use this creature's ability/i.test(
      card.rulesText || ''
    )
  );
}

function isArcBine(card: CardDefinition): boolean {
  const nameLower = getCardCapabilities(card).nameLower;
  return (
    nameLower.includes('arc bine') ||
    /each of your light creatures in the battle zone may tap instead of attacking to use this creature's tap ability/i.test(
      card.rulesText || ''
    )
  );
}

function isLavaWalkerExecuto(card: CardDefinition): boolean {
  const nameLower = getCardCapabilities(card).nameLower;
  return (
    nameLower.includes('lava walker executo') ||
    /each of your fire creatures may tap instead of attacking to use this creature's ability/i.test(
      card.rulesText || ''
    )
  );
}

/**
 * Returns true if `card` is one of the 5 civilization shared-`$tap` aura evolutions
 * (Arc Bine, Fort Megacluster, Phantasmal Horror Gigazald, Lava Walker Executo, Living Citadel Vosh).
 */
export function isSharedTapAuraCard(card: CardDefinition): boolean {
  return (
    isPhantasmalHorrorGigazald(card) ||
    isFortMegacluster(card) ||
    isLivingCitadelVosh(card) ||
    isArcBine(card) ||
    isLavaWalkerExecuto(card)
  );
}

export type GrantedTapSource =
  | 'GIGAZALD'
  | 'FORT_MEGACLUSTER'
  | 'VOSH'
  | 'ARC_BINE'
  | 'EXECUTO';

export type TapAbilitySource = 'NATIVE' | GrantedTapSource;

export interface TapAbilityOption {
  source: TapAbilitySource;
  sourceCardName: string;
  label: string;
  description: string;
}

const GRANTED_TAP_META: Record<
  GrantedTapSource,
  { sourceCardName: string; label: string; description: string }
> = {
  ARC_BINE: {
    sourceCardName: 'Arc Bine, the Astounding',
    label: 'Tap Opp Creature (Arc Bine)',
    description: "Choose 1 of opponent's creatures and tap it."
  },
  FORT_MEGACLUSTER: {
    sourceCardName: 'Fort Megacluster',
    label: 'Draw 1 Card (Fort Megacluster)',
    description: 'Draw a card.'
  },
  GIGAZALD: {
    sourceCardName: 'Phantasmal Horror Gigazald',
    label: 'Opp Discards 1 (Gigazald)',
    description: 'Opponent discards a card at random.'
  },
  EXECUTO: {
    sourceCardName: 'Lava Walker Executo',
    label: '+3000 Fire Power (Executo)',
    description: 'Friendly Fire creatures get +3000 power until end of turn.'
  },
  VOSH: {
    sourceCardName: 'Living Citadel Vosh',
    label: 'Ramp Top Card (Vosh)',
    description: 'Put the top card of your deck into your mana zone.'
  }
};

export function getGrantedTapAbilities(
  battleZone: CreatureInstance[],
  creature: CreatureInstance
): GrantedTapSource[] {
  const civs = getCardCivilizations(creature.card);
  const granted: GrantedTapSource[] = [];
  if (civs.includes('Light') && battleZone.some((c) => isArcBine(c.card))) {
    granted.push('ARC_BINE');
  }
  if (civs.includes('Water') && battleZone.some((c) => isFortMegacluster(c.card))) {
    granted.push('FORT_MEGACLUSTER');
  }
  if (civs.includes('Darkness') && battleZone.some((c) => isPhantasmalHorrorGigazald(c.card))) {
    granted.push('GIGAZALD');
  }
  if (civs.includes('Fire') && battleZone.some((c) => isLavaWalkerExecuto(c.card))) {
    granted.push('EXECUTO');
  }
  if (civs.includes('Nature') && battleZone.some((c) => isLivingCitadelVosh(c.card))) {
    granted.push('VOSH');
  }
  return granted;
}

function summarizeNativeTapAbility(card: CardDefinition): string {
  const rules = card.rulesText || '';
  const match = rules.match(/(?:\$tap|\btap\s*[:\u2014-])\s*([^\n]+)/i);
  if (match?.[1]) {
    return match[1].trim();
  }
  return 'Activate creature $tap ability.';
}

/**
 * Returns every distinct `$tap` ability `creature` can invoke in `battleZone`
 * (combining its native non-aura `$tap` ability, if any, plus all active shared-`$tap`
 * evolution auras matching its civilizations without duplicating an aura on its own source).
 */
export function getAvailableTapAbilities(
  battleZone: CreatureInstance[],
  creature: CreatureInstance
): TapAbilityOption[] {
  const options: TapAbilityOption[] = [];
  const hasNativeNonAura = hasTapAbility(creature.card) && !isSharedTapAuraCard(creature.card);
  if (hasNativeNonAura) {
    options.push({
      source: 'NATIVE',
      sourceCardName: creature.card.name,
      label: `Use ${creature.card.name} ($tap)`,
      description: summarizeNativeTapAbility(creature.card)
    });
  }
  for (const granted of getGrantedTapAbilities(battleZone, creature)) {
    const meta = GRANTED_TAP_META[granted];
    options.push({
      source: granted,
      sourceCardName: meta.sourceCardName,
      label: meta.label,
      description: meta.description
    });
  }
  return options;
}

/**
 * Returns true when `card` possesses a `$tap` ability ("Instead of having this creature attack...").
 */
export function hasTapAbility(card: CardDefinition): boolean {
  return getCardCapabilities(card).hasTapAbility;
}

/**
 * Validates whether `creature` can legally tap right now to activate its `$tap` ability.
 */
export function canActivateTapAbility(
  state: GameState,
  creature: CreatureInstance,
  playerId?: PlayerId,
  options?: { ignorePhase?: boolean }
): { valid: boolean; reason?: string } {
  if (state.winner) {
    return { valid: false, reason: 'Game is already over.' };
  }
  const owner = playerId || creature.owner;
  if (state.activePlayer !== owner) {
    return { valid: false, reason: 'You can only use tap abilities on your own turn.' };
  }
  if (!options?.ignorePhase && state.phase !== 'ATTACK' && state.phase !== 'MAIN') {
    return { valid: false, reason: 'Tap abilities can only be used during the Main or Attack phase.' };
  }
  if (state.pendingInteraction) {
    return { valid: false, reason: 'Resolve pending interaction before using a tap ability.' };
  }
  const ownerState = state.players[owner];
  if (!hasTapAbility(creature.card) && getGrantedTapAbilities(ownerState.battleZone, creature).length === 0) {
    return { valid: false, reason: `${creature.card.name} does not have a tap ability.` };
  }
  if (creature.isTapped) {
    return { valid: false, reason: `${creature.card.name} is already tapped.` };
  }

  const caps = getCardCapabilities(creature.card);

  if (caps.cantAttack || creature.tempCantAttack) {
    return { valid: false, reason: `${creature.card.name} cannot attack, so it cannot use its tap ability.` };
  }

  // Lockdown Lizard: "Players can't use the Tap abilities of their creatures."
  const allBZ = [...state.players.player.battleZone, ...state.players.opponent.battleZone];
  if (
    allBZ.some(
      (c) =>
        getCardCapabilities(c.card).nameLower.includes('lockdown lizard') ||
        /players can't use the\s*(?:\$tap)?\s*abilities of their creatures/i.test(c.card.rulesText || '')
    )
  ) {
    return { valid: false, reason: 'Lockdown Lizard prevents players from using tap abilities.' };
  }

  const isEvolution = creature.card.isEvolution || creature.card.type === 'Evolution Creature';
  const hasSA = hasCreatureSpeedAttacker(
    creature,
    ownerState.battleZone,
    state,
    owner
  );
  if (creature.summonedTurn >= state.turn && !isEvolution && !hasSA) {
    return { valid: false, reason: `${creature.card.name} has summoning sickness.` };
  }

  return { valid: true };
}

function collectAvailableRaces(state: GameState, preferOwner: PlayerId): string[] {
  return collectSelectableRaces(state, preferOwner);
}

function pickBestDefaultRace(state: GameState, player: PlayerId): string {
  const counts = new Map<string, { display: string; count: number }>();
  for (const c of state.players[player].battleZone) {
    for (const r of getCreatureRaces(c)) {
      const norm = normalizeRace(r);
      if (!norm) continue;
      const cur = counts.get(norm) || { display: r, count: 0 };
      counts.set(norm, { display: cur.display, count: cur.count + 1 });
    }
  }
  const sorted = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  return sorted[0]?.display || 'Liquid People';
}

/**
 * Executes a single shared-`$tap` aura ability (`ARC_BINE`, `FORT_MEGACLUSTER`, `VOSH`,
 * `GIGAZALD`, or `EXECUTO`) without falling through into unrelated co-existing auras.
 */
function executeGrantedTapAbility(
  stateAfterTap: GameState,
  owner: PlayerId,
  opponent: PlayerId,
  creature: CreatureInstance,
  source: GrantedTapSource,
  targets?: string[]
): GameState {
  const pState = stateAfterTap.players[owner];
  switch (source) {
    case 'GIGAZALD':
      return discardRandomHandCards(stateAfterTap, opponent, 1);

    case 'FORT_MEGACLUSTER':
      return drawCards(stateAfterTap, owner, 1);

    case 'VOSH':
      return rampTopDeckToManaZone(stateAfterTap, owner, 1);

    case 'EXECUTO':
      return {
        ...stateAfterTap,
        players: {
          ...stateAfterTap.players,
          [owner]: {
            ...pState,
            battleZone: pState.battleZone.map((c) =>
              getCardCivilizations(c.card).includes('Fire')
                ? { ...c, powerModifier: c.powerModifier + 3000 }
                : c
            )
          }
        },
        actionLog: [
          ...stateAfterTap.actionLog,
          `${creature.card.name} gave all friendly Fire creatures +3000 power until the end of the turn (Lava Walker Executo).`
        ]
      };

    case 'ARC_BINE': {
      const choosableOpp = getChoosableOpponentCreatures(stateAfterTap, owner, (c) =>
        canOpponentTapCreature(c, owner)
      );
      if (choosableOpp.length === 0) return stateAfterTap;
      if (owner === 'player' && stateAfterTap.interactiveHuman && !targets?.length) {
        const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
        return enqueueInteraction(stateAfterTap, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: 'Arc Bine, the Astounding',
          actionKind: 'PLAYER_TAP_OPP_BZ',
          prompt: `${creature.card.name} (Arc Bine): Choose 1 opponent creature to tap.`,
          options: buildZoneOptions(stateAfterTap, opponent, ['battleZone'], (o) =>
            oppIds.has(o.instanceId)
          ),
          minSelections: 1,
          maxSelections: 1
        });
      }
      const prioritized = [...choosableOpp].sort(
        (a, b) => Number(Boolean(a.isTapped)) - Number(Boolean(b.isTapped))
      );
      const tid = pickExplicitOrFirstTarget(prioritized, targets)?.instanceId;
      if (!tid) return stateAfterTap;
      const curOpp = stateAfterTap.players[opponent];
      return {
        ...stateAfterTap,
        players: {
          ...stateAfterTap.players,
          [opponent]: {
            ...curOpp,
            battleZone: tapCreaturesInZone(curOpp.battleZone, owner, (c) => c.instanceId === tid)
          }
        },
        actionLog: [
          ...stateAfterTap.actionLog,
          `${creature.card.name} tapped an opponent creature (Arc Bine).`
        ]
      };
    }
  }
}

/**
 * Taps `creatureInstanceId` and resolves its chosen (or primary) `$tap` ability, emitting
 * ZONE_SELECTION / DECK_SEARCH prompts for interactive human decisions when no explicit targets were supplied.
 */
export function resolveTapAbility(
  state: GameState,
  creatureInstanceId: string,
  targets?: string[],
  selectedRace?: string,
  abilitySource?: TapAbilitySource
): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) {
    throw new Error(`Creature ${creatureInstanceId} not found in battle zone.`);
  }
  const { creature, owner } = found;
  const check = canActivateTapAbility(state, creature, owner);
  if (!check.valid) {
    throw new Error(check.reason || 'Cannot activate tap ability.');
  }

  const opponent = getOpponentId(owner);
  const nameLower = getCardCapabilities(creature.card).nameLower;
  const grantedTaps = getGrantedTapAbilities(state.players[owner].battleZone, creature);
  const ownAuraSource: GrantedTapSource | null = isArcBine(creature.card)
    ? 'ARC_BINE'
    : isFortMegacluster(creature.card)
    ? 'FORT_MEGACLUSTER'
    : isPhantasmalHorrorGigazald(creature.card)
    ? 'GIGAZALD'
    : isLavaWalkerExecuto(creature.card)
    ? 'EXECUTO'
    : isLivingCitadelVosh(creature.card)
    ? 'VOSH'
    : null;

  if (abilitySource) {
    if (abilitySource === 'NATIVE') {
      if (!hasTapAbility(creature.card)) {
        throw new Error(`${creature.card.name} does not have a native $tap ability.`);
      }
    } else if (!grantedTaps.includes(abilitySource)) {
      throw new Error(`${creature.card.name} does not currently have ${abilitySource} $tap aura.`);
    }
  }

  // Step 1: Transition to ATTACK phase (using a $tap ability occurs in the attack step) & tap the creature immediately
  let nextState: GameState = {
    ...state,
    phase: 'ATTACK',
    players: {
      ...state.players,
      [owner]: {
        ...state.players[owner],
        battleZone: state.players[owner].battleZone.map((c) =>
          c.instanceId === creatureInstanceId ? { ...c, isTapped: true } : c
        )
      }
    },
    actionLog: [...state.actionLog, `${owner} tapped ${creature.card.name} to activate its $tap ability.`]
  };

  if (abilitySource && abilitySource !== 'NATIVE') {
    return executeGrantedTapAbility(nextState, owner, opponent, creature, abilitySource, targets);
  }

  if (abilitySource === 'NATIVE' && ownAuraSource) {
    return executeGrantedTapAbility(nextState, owner, opponent, creature, ownAuraSource, targets);
  }

  if (!abilitySource && isSharedTapAuraCard(creature.card) && ownAuraSource) {
    return executeGrantedTapAbility(nextState, owner, opponent, creature, ownAuraSource, targets);
  }

  const pState = nextState.players[owner];
  const oppState = nextState.players[opponent];

  // --- Choose-a-race $tap abilities (5 cards) ---
  if (
    nameLower.includes('tra rion') ||
    nameLower.includes('hokira') ||
    nameLower.includes('venom worm') ||
    nameLower.includes("gigio's hammer") ||
    nameLower.includes('silvermoon trailblazer')
  ) {
    if (owner === 'player' && nextState.interactiveHuman && !selectedRace && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'TAP_CHOOSE_RACE',
        prompt: `${creature.card.name}: Choose a race.`,
        options: [],
        raceOptions: collectAvailableRaces(nextState, owner),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const chosenRace = selectedRace || targets?.[0] || pickBestDefaultRace(nextState, owner);
    const norm = normalizeRace(chosenRace);
    if (nameLower.includes('tra rion')) {
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: { ...pState, tempEndTurnUntapRaces: [...(pState.tempEndTurnUntapRaces || []), norm] }
        }
      };
    }
    if (nameLower.includes('hokira')) {
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: {
            ...pState,
            tempRaceBounceOnDestroyThisTurn: [...(pState.tempRaceBounceOnDestroyThisTurn || []), norm]
          }
        }
      };
    }
    if (nameLower.includes('venom worm')) {
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: { ...pState, tempSlayerRacesThisTurn: [...(pState.tempSlayerRacesThisTurn || []), norm] }
        }
      };
    }
    if (nameLower.includes("gigio's hammer")) {
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: {
            ...pState,
            battleZone: pState.battleZone.map((c) =>
              getCreatureRaces(c).some((r) => normalizeRace(r) === norm)
                ? { ...c, tempAttacksIfAble: true, tempPowerAttackerBonus: (c.tempPowerAttackerBonus || 0) + 4000 }
                : c
            ),
            tempAttacksIfAbleRacesThisTurn: [...(pState.tempAttacksIfAbleRacesThisTurn || []), norm]
          }
        }
      };
    }
    if (nameLower.includes('silvermoon trailblazer')) {
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: {
            ...pState,
            tempUnblockableMaxPowerByRace: [
              ...(pState.tempUnblockableMaxPowerByRace || []),
              { race: norm, maxPower: 3000 }
            ]
          }
        }
      };
    }
  }

  // --- Friendly single-creature buff $tap abilities (6 cards) ---
  if (
    nameLower.includes('sopian') ||
    nameLower.includes('biancus') ||
    nameLower.includes('lupa') ||
    nameLower.includes('legionnaire lizard') ||
    nameLower.includes('migasa') ||
    nameLower.includes('mighty bandit')
  ) {
    const isMigasa = nameLower.includes('migasa');
    const candidates = pState.battleZone.filter(
      (c) => !isMigasa || getCardCivilizations(c.card).includes('Fire')
    );
    if (candidates.length === 0) return nextState;

    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      const opts = buildZoneOptions(nextState, 'player', ['battleZone'], (o) =>
        candidates.some((c) => c.instanceId === o.instanceId)
      );
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'TAP_BUFF_FRIENDLY_BZ',
        prompt: `${creature.card.name}: Choose a creature in your battle zone to buff.`,
        options: opts,
        minSelections: 1,
        maxSelections: 1,
        contextData: { tapBuffSource: nameLower }
      });
    }

    const chosenId =
      targets?.find((tid) => candidates.some((c) => c.instanceId === tid)) || candidates[0].instanceId;
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          battleZone: pState.battleZone.map((c) => {
            if (c.instanceId !== chosenId) return c;
            if (nameLower.includes('sopian') || nameLower.includes('biancus')) return { ...c, tempUnblockable: true };
            if (nameLower.includes('lupa')) return { ...c, tempSlayer: true };
            if (nameLower.includes('legionnaire lizard')) return { ...c, tempSpeedAttacker: true };
            if (nameLower.includes('migasa')) return { ...c, tempDoubleBreaker: true };
            return { ...c, powerModifier: c.powerModifier + 5000 };
          })
        }
      }
    };
  }

  // --- Immediate board-wide / direct-draw / ramp / hand-discard $tap abilities ---
  if (nameLower.includes('neon cluster')) {
    return drawCards(nextState, owner, 2);
  }
  if (nameLower.includes('popple')) {
    return rampTopDeckToManaZone(nextState, owner, 1);
  }
  if (nameLower.includes('crath lade')) {
    return discardRandomHandCards(nextState, opponent, 2);
  }
  if (nameLower.includes('mummy wrap')) {
    nextState = discardRandomHandCards(nextState, owner, 1);
    return discardRandomHandCards(nextState, opponent, 1);
  }
  if (nameLower.includes('gandar')) {
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: { ...pState, tempUntapLightAtEndTurn: true }
      }
    };
  }
  if (nameLower.includes('king benthos')) {
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          battleZone: pState.battleZone.map((c) =>
            getCardCivilizations(c.card).includes('Water') ? { ...c, tempUnblockable: true } : c
          )
        }
      }
    };
  }
  if (nameLower.includes('battleship mutant')) {
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          battleZone: pState.battleZone.map((c) =>
            getCardCivilizations(c.card).includes('Darkness')
              ? {
                  ...c,
                  powerModifier: c.powerModifier + 4000,
                  tempDoubleBreaker: true,
                  tempDestroyAfterBattle: true
                }
              : c
          )
        }
      }
    };
  }
  if (nameLower.includes('galiacruse')) {
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          battleZone: pState.battleZone.map((c) =>
            getCardCivilizations(c.card).includes('Fire') ? { ...c, tempCanAttackUntapped: true } : c
          )
        }
      }
    };
  }
  if (nameLower.includes('spinning totem')) {
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: { ...pState, tempNatureShieldBreakOnBlockedThisTurn: true }
      }
    };
  }
  if (nameLower.includes('deklowaz')) {
    const allIds = [...pState.battleZone, ...oppState.battleZone]
      .filter(
        (c) =>
          getCreatureEffectivePower(
            c,
            false,
            nextState.players[c.owner],
            nextState.players[getOpponentId(c.owner)],
            nextState.activePlayer !== c.owner,
            nextState
          ) <= 3000
      )
      .map((c) => c.instanceId);
    nextState = destroyCreaturesBatch(nextState, allIds);
    const oppNow = nextState.players[opponent];
    const smallHandIdx: number[] = [];
    oppNow.hand.forEach((h, idx) => {
      if (h.card.type.includes('Creature') && (h.card.power ?? 0) <= 3000) {
        smallHandIdx.push(idx);
      }
    });
    if (smallHandIdx.length > 0) {
      nextState = discardHandCardsByIndices(
        nextState,
        opponent,
        smallHandIdx,
        'discarded by Deklowaz <=3000 filter'
      );
    }
    return nextState;
  }

  // --- Targeted / Zone Selection $tap abilities ---
  if (nameLower.includes('aeropica')) {
    const choosableOpp = getChoosableOpponentCreatures(nextState, owner);
    const legalAll = [...choosableOpp, ...pState.battleZone];
    if (legalAll.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_BOUNCE_BZ',
        prompt: 'Aeropica: Choose a creature in the battle zone to return to its owner\'s hand.',
        options: [
          ...buildZoneOptions(nextState, opponent, ['battleZone'], (o) => oppIds.has(o.instanceId)),
          ...buildZoneOptions(nextState, owner, ['battleZone'])
        ],
        minSelections: 1,
        maxSelections: 1
      });
    }
    const tid =
      targets && targets.length > 0
        ? targets.find((id) => legalAll.some((c) => c.instanceId === id))
        : (
            [...choosableOpp].sort(
              (a, b) =>
                getCreatureEffectivePower(b, false, oppState, pState, nextState.activePlayer !== opponent, nextState) -
                getCreatureEffectivePower(a, false, oppState, pState, nextState.activePlayer !== opponent, nextState)
            )[0] ||
            [...pState.battleZone].sort(
              (a, b) =>
                getCreatureEffectivePower(a, false, pState, oppState, nextState.activePlayer !== owner, nextState) -
                getCreatureEffectivePower(b, false, pState, oppState, nextState.activePlayer !== owner, nextState)
            )[0]
          )?.instanceId;
    if (!tid) return nextState;
    return bounceCreature(nextState, tid);
  }

  if (nameLower.includes('tank mutant')) {
    if (oppState.battleZone.length === 0) return nextState;
    if (opponent === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: 'Tank Mutant: Choose 1 of your creatures in the battle zone to destroy.',
        options: buildZoneOptions(nextState, 'player', ['battleZone']),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const lowest = [...oppState.battleZone].sort(
      (a, b) =>
        getCreatureEffectivePower(a, false, oppState, pState, nextState.activePlayer !== opponent, nextState) -
        getCreatureEffectivePower(b, false, oppState, pState, nextState.activePlayer !== opponent, nextState)
    )[0];
    return destroyCreature(nextState, lowest.instanceId);
  }

  if (nameLower.includes('chen treg') || nameLower.includes('techno totem')) {
    const choosableOpp = getChoosableOpponentCreatures(nextState, owner, (c) =>
      canOpponentTapCreature(c, owner)
    );
    if (choosableOpp.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_TAP_OPP_BZ',
        prompt: `${creature.card.name}: Choose 1 opponent creature to tap.`,
        options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
          oppIds.has(o.instanceId)
        ),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const prioritized = [...choosableOpp].sort(
      (a, b) => Number(Boolean(a.isTapped)) - Number(Boolean(b.isTapped))
    );
    const tid = pickExplicitOrFirstTarget(prioritized, targets)?.instanceId;
    if (!tid) return nextState;
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [opponent]: {
          ...oppState,
          battleZone: tapCreaturesInZone(oppState.battleZone, owner, (c) => c.instanceId === tid)
        }
      }
    };
  }

  if (nameLower.includes("rikabu's screwdriver")) {
    const oppBlockers = getChoosableOpponentCreatures(nextState, owner, (c) =>
      hasCreatureBlocker(c, oppState.battleZone, pState.battleZone, oppState)
    );
    if (oppBlockers.length === 0) {
      return {
        ...nextState,
        actionLog: [
          ...nextState.actionLog,
          "Rikabu's Screwdriver found no opponent creatures with Blocker to destroy."
        ]
      };
    }
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: "Rikabu's Screwdriver: Choose 1 opponent creature with Blocker to destroy.",
        options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
          oppBlockers.some((b) => b.instanceId === o.instanceId)
        ),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const tid = pickExplicitOrFirstTarget(oppBlockers, targets)?.instanceId;
    if (!tid) return nextState;
    return destroyCreature(nextState, tid);
  }

  if (nameLower.includes("kipo's contraption")) {
    const smallOpp = getChoosableOpponentCreatures(
      nextState,
      owner,
      (c) =>
        getCreatureEffectivePower(
          c,
          false,
          oppState,
          pState,
          nextState.activePlayer !== c.owner,
          nextState
        ) <= 2000
    );
    if (smallOpp.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: "Kipo's Contraption: Choose 1 opponent creature with power 2000 or less to destroy.",
        options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
          smallOpp.some((b) => b.instanceId === o.instanceId)
        ),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const tid = pickExplicitOrFirstTarget(smallOpp, targets)?.instanceId;
    if (!tid) return nextState;
    return destroyCreature(nextState, tid);
  }

  if (nameLower.includes('heavyweight dragon')) {
    const myPower = getCreatureEffectivePower(creature, false, pState, oppState, nextState.activePlayer !== creature.owner, nextState);
    const tappedOpp = getChoosableOpponentCreatures(
      nextState,
      owner,
      (c) =>
        c.isTapped &&
        getCreatureEffectivePower(
          c,
          false,
          oppState,
          pState,
          nextState.activePlayer !== c.owner,
          nextState
        ) < myPower
    );
    if (tappedOpp.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: `Heavyweight Dragon: Choose up to 2 tapped opponent creatures with total power less than ${myPower}.`,
        options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
          tappedOpp.some((b) => b.instanceId === o.instanceId)
        ),
        minSelections: 0,
        maxSelections: Math.min(2, tappedOpp.length),
        contextData: { maxTotalPower: myPower - 1 }
      });
    }
    const chosen: CreatureInstance[] = [];
    let sum = 0;
    const pool = targets?.length
      ? tappedOpp.filter((c) => targets.includes(c.instanceId))
      : [...tappedOpp].sort(
          (a, b) =>
            getCreatureEffectivePower(b, false, oppState, pState, nextState.activePlayer !== b.owner, nextState) -
            getCreatureEffectivePower(a, false, oppState, pState, nextState.activePlayer !== a.owner, nextState)
        );
    for (const c of pool) {
      if (chosen.length >= 2) break;
      const pwr = getCreatureEffectivePower(c, false, oppState, pState, nextState.activePlayer !== c.owner, nextState);
      if (sum + pwr < myPower) {
        chosen.push(c);
        sum += pwr;
      }
    }
    if (chosen.length === 0) return nextState;
    return destroyCreaturesBatch(nextState, chosen.map((c) => c.instanceId));
  }

  if (nameLower.includes('aqua fencer')) {
    if (oppState.manaZone.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_MANA_TO_HAND',
        prompt: "Aqua Fencer: Choose 1 card in opponent's mana zone to return to their hand.",
        options: buildZoneOptions(nextState, opponent, ['manaZone']),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const tid = targets?.[0] || oppState.manaZone[0].instanceId;
    const cardM = oppState.manaZone.find((m) => m.instanceId === tid) || oppState.manaZone[0];
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [opponent]: {
          ...oppState,
          manaZone: oppState.manaZone.filter((m) => m.instanceId !== cardM.instanceId),
          hand: [...oppState.hand, { instanceId: cardM.instanceId, card: cardM.card, owner: opponent }]
        }
      }
    };
  }

  if (nameLower.includes('adomis')) {
    const allShields = [
      ...buildZoneOptions(nextState, opponent, ['shields'], undefined, { hideCards: true }),
      ...buildZoneOptions(nextState, owner, ['shields'], undefined, { hideCards: true })
    ];
    if (allShields.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_SHIELD_PEEK',
        prompt: 'Adomis, the Oracle: Choose 1 shield to look at.',
        options: allShields,
        minSelections: 1,
        maxSelections: 1
      });
    }
    const peeked = allShields.find((s) => targets?.includes(s.instanceId)) || allShields[0];
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `${owner} looked at a shield of ${peeked.owner} (${peeked.card.name}) using ${creature.card.name}.`
      ]
    };
  }

  if (nameLower.includes('garatyano')) {
    if (pState.deck.length === 0) return nextState;
    const top3 = pState.deck.slice(0, 3);
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'GARATYANO_TOP3',
        prompt: 'Garatyano: Select which of your top 3 deck cards should go FIRST on top (in priority order).',
        options: top3.map((d, idx) => ({
          instanceId: d.instanceId,
          zone: 'deck' as const,
          owner,
          card: d.card,
          label: `#${idx + 1}: ${d.card.name}`
        })),
        minSelections: 1,
        maxSelections: top3.length
      });
    }
    if (targets?.length) {
      const reordered = [
        ...targets.map((id) => top3.find((c) => c.instanceId === id)).filter((x): x is typeof top3[number] => Boolean(x)),
        ...top3.filter((c) => !targets.includes(c.instanceId))
      ];
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: { ...pState, deck: [...reordered, ...pState.deck.slice(top3.length)] }
        },
        actionLog: [
          ...nextState.actionLog,
          `${owner} looked at and reordered the top ${top3.length} cards of deck using Garatyano.`
        ]
      };
    }
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `${owner} looked at the top ${top3.length} cards of deck (${top3.map((c) => c.card.name).join(', ')}) using Garatyano.`
      ]
    };
  }

  if (nameLower.includes('cosmogold')) {
    const spellMana = pState.manaZone.filter((m) => m.card.type === 'Spell');
    if (spellMana.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_MANA_RECOVERY',
        prompt: 'Cosmogold: Return 1 spell from your mana zone to your hand.',
        options: buildZoneOptions(nextState, owner, ['manaZone'], (o) => o.card.type === 'Spell'),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const chosen = spellMana.find((m) => targets?.includes(m.instanceId)) || spellMana[0];
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          manaZone: pState.manaZone.filter((m) => m.instanceId !== chosen.instanceId),
          hand: [...pState.hand, { instanceId: chosen.instanceId, card: chosen.card, owner }]
        }
      }
    };
  }

  if (nameLower.includes('brood shell')) {
    const crMana = pState.manaZone.filter((m) => m.card.type.includes('Creature'));
    if (crMana.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_MANA_RECOVERY',
        prompt: 'Brood Shell: Return 1 creature from your mana zone to your hand.',
        options: buildZoneOptions(nextState, owner, ['manaZone'], (o) => o.card.type.includes('Creature')),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const chosen = crMana.find((m) => targets?.includes(m.instanceId)) || crMana[0];
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          manaZone: pState.manaZone.filter((m) => m.instanceId !== chosen.instanceId),
          hand: [...pState.hand, { instanceId: chosen.instanceId, card: chosen.card, owner }]
        }
      }
    };
  }

  if (nameLower.includes('grim soul')) {
    const darkCr = pState.graveyard.filter(
      (g) => g.card.type.includes('Creature') && getCardCivilizations(g.card).includes('Darkness')
    );
    if (darkCr.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_SALVAGE_GY',
        prompt: 'Grim Soul: Choose a Darkness creature from your graveyard to return to your hand.',
        options: buildZoneOptions(
          nextState,
          owner,
          ['graveyard'],
          (o) => o.card.type.includes('Creature') && getCardCivilizations(o.card).includes('Darkness')
        ),
        minSelections: 1,
        maxSelections: 1
      });
    }
    return salvageFromGraveyard(
      nextState,
      owner,
      (c) => c.type.includes('Creature') && getCardCivilizations(c).includes('Darkness'),
      'hand',
      { specificInstanceId: targets?.[0] }
    );
  }

  if (nameLower.includes('tanzanyte')) {
    const crGy = pState.graveyard.filter((g) => g.card.type.includes('Creature'));
    if (crGy.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_SALVAGE_ALL_BY_NAME',
        prompt: 'Tanzanyte: Choose a creature in your graveyard (all copies of that name return to hand).',
        options: buildZoneOptions(nextState, owner, ['graveyard'], (o) => o.card.type.includes('Creature')),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const chosen = crGy.find((g) => targets?.includes(g.instanceId)) || crGy[0];
    const ret = pState.graveyard.filter((g) => g.card.name === chosen.card.name);
    const retIds = new Set(ret.map((r) => r.instanceId));
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          graveyard: pState.graveyard.filter((g) => !retIds.has(g.instanceId)),
          hand: [...pState.hand, ...ret]
        }
      }
    };
  }

  if (nameLower.includes('bliss totem')) {
    if (pState.graveyard.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_GRAVEYARD_TO_MANA',
        prompt: 'Bliss Totem: Put up to 3 cards from your graveyard into your mana zone.',
        options: buildZoneOptions(nextState, owner, ['graveyard']),
        minSelections: 0,
        maxSelections: Math.min(3, pState.graveyard.length)
      });
    }
    const chosen = (targets?.length ? pState.graveyard.filter((g) => targets.includes(g.instanceId)) : pState.graveyard).slice(0, 3);
    const chosenIds = new Set(chosen.map((g) => g.instanceId));
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          graveyard: pState.graveyard.filter((g) => !chosenIds.has(g.instanceId)),
          manaZone: [...pState.manaZone, ...chosen.map((g) => toManaCard(g))]
        }
      }
    };
  }

  if (nameLower.includes('rondobil')) {
    if (pState.battleZone.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'RONDOBIL_CREATURE_TO_SHIELD',
        prompt: 'Rondobil: Choose 1 of your creatures in the battle zone to add to your shields.',
        options: buildZoneOptions(nextState, owner, ['battleZone']),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const tid = targets?.[0] || creatureInstanceId;
    return sendCreatureToShields(nextState, tid);
  }

  if (nameLower.includes('tangle fist')) {
    if (pState.hand.length === 0) return nextState;
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'PLAYER_HAND_TO_MANA',
        prompt: 'Tangle Fist: Put up to 3 cards from your hand into your mana zone.',
        options: buildZoneOptions(nextState, owner, ['hand']),
        minSelections: 0,
        maxSelections: Math.min(3, pState.hand.length)
      });
    }
    const chosen = (targets?.length ? pState.hand.filter((h) => targets.includes(h.instanceId)) : pState.hand).slice(0, 3);
    if (chosen.length === 0) return nextState;
    const chosenIds = new Set(chosen.map((h) => h.instanceId));
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [owner]: {
          ...pState,
          hand: pState.hand.filter((h) => !chosenIds.has(h.instanceId)),
          manaZone: [...pState.manaZone, ...chosen.map((h) => toManaCard(h))]
        }
      }
    };
  }

  if (nameLower.includes('sky crusher')) {
    for (const pid of [owner, opponent]) {
      const ps = nextState.players[pid];
      if (ps.manaZone.length === 0) continue;
      if (pid === 'player' && nextState.interactiveHuman && !targets?.length) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_MANA_TO_GY',
          prompt: 'Sky Crusher: Choose 1 card in your mana zone to put into your graveyard.',
          options: buildZoneOptions(nextState, 'player', ['manaZone']),
          minSelections: 1,
          maxSelections: 1,
          contextData: { causedByPlayer: owner }
        });
      } else {
        const pickedMana =
          (targets?.[0] && ps.manaZone.find((m) => m.instanceId === targets[0])) || ps.manaZone[0];
        nextState = moveManaCardsToGraveyard(nextState, pid, [pickedMana.instanceId], {
          causedByPlayer: owner,
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name
        });
      }
    }
    return nextState;
  }

  if (nameLower.includes('charmilia')) {
    return promptOrSearchDeckForCard(
      nextState,
      owner,
      creature.card.name,
      'Creature',
      (c) => c.type.includes('Creature'),
      'hand',
      { targets }
    );
  }

  if (nameLower.includes('kachua')) {
    const isPlayableDragon = (c: CardDefinition) =>
      (c.races || []).some((r) => {
        const nr = normalizeRace(r);
        return nr.includes('dragon') && !nr.includes('dragonoid');
      }) && canPutHandCreatureIntoBZ(c, nextState.players[owner].battleZone);
    if (owner === 'player' && nextState.interactiveHuman && !targets?.length) {
      const validIds = pState.deck.filter((ci) => isPlayableDragon(ci.card)).map((ci) => ci.instanceId);
      if (validIds.length > 0) {
        return enqueueInteraction(nextState, {
          type: 'DECK_SEARCH',
          player: 'player',
          sourceCardName: 'Kachua, Keeper of the Icegate',
          filterDescription: 'Dragon',
          validCardInstanceIds: validIds,
          destination: 'battleZone'
        });
      }
      return shuffleDeckForPlayer(
        nextState,
        owner,
        `Kachua: ${owner} searched deck and found no playable Dragon (shuffled).`
      );
    }
    const picked =
      (targets?.[0] && pState.deck.find((d) => d.instanceId === targets[0] && isPlayableDragon(d.card))) ||
      [...pState.deck]
        .filter((d) => isPlayableDragon(d.card))
        .sort((a, b) => (b.card.power ?? 0) - (a.card.power ?? 0))[0];
    if (!picked) {
      return shuffleDeckForPlayer(
        nextState,
        owner,
        `Kachua: ${owner} searched deck and found no playable Dragon (shuffled).`
      );
    }
    return putCardFromZoneIntoBZWithBait(
      nextState,
      owner,
      picked,
      'deck',
      creature.card.id,
      creature.card.name,
      undefined,
      {
        shuffleDeckAfter: true,
        extraCreatureFields: {
          tempSpeedAttacker: true,
          tempDestroyAtEndTurn: true
        }
      }
    );
  }

  // Granted aura tap abilities (single selected aura; never falls through across multiple auras)
  if (grantedTaps.length > 0 && abilitySource !== 'NATIVE') {
    return executeGrantedTapAbility(nextState, owner, opponent, creature, grantedTaps[0], targets);
  }

  return nextState;
}
