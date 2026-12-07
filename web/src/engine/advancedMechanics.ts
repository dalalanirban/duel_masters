import type {
  GameState,
  PlayerId,
  CreatureInstance
} from './types.ts';
import type { CardDefinition } from '../types/card.ts';
import {
  getCardCapabilities,
  getCardCivilizations,
  getCardRaces,
  getOpponentId,
  hasDragonRace
} from './cardUtils.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';
import {
  canOpponentTapCreature,
  getChoosableOpponentCreatures,
  pickExplicitOrFirstTarget,
  tapCreaturesInZone
} from './targeting.ts';
import { canPutHandCreatureIntoBZ } from './evolutionRules.ts';
import { putCardFromZoneIntoBZWithBait } from './cardEffectRegistry.ts';
import {
  isWaveStriker,
  isWaveStrikerConditionMet,
  getWaveStrikerPowerBonus,
  getWaveStrikerPowerAttackerBonus,
  hasWaveStrikerBlocker,
  getWaveStrikerBreakerCount,
  hasWaveStrikerUntappedAttack,
  isWaveStrikerUnblockable,
  isTurboRushCard,
  isTurboRushActive,
  getTurboRushPowerBonus,
  getTurboRushPowerAttackerBonus,
  getTurboRushBreakerCount,
  isTurboRushSpeedAttacker,
  hasTurboRushUntappedAttack,
  isTurboRushUnblockable,
  hasCreatureBlocker,
  getCreatureEffectivePower
} from './continuous.ts';
import {
  destroyCreature,
  destroyCreaturesBatch,
  bounceCreature,
  sendCreatureToManaZone,
  drawCards,
  salvageFromGraveyard,
  rampTopDeckToManaZone,
  breakOpponentShields,
  addShieldFromDeck,
  discardAllHandCards,
  discardHandCardsByIndices,
  discardRandomHandCards,
  makeShieldId,
  moveOwnShieldsToHand,
  promptOrSearchDeckForCard
} from './zones.ts';

function effBzPower(state: GameState, c: CreatureInstance): number {
  const opp = getOpponentId(c.owner);
  return getCreatureEffectivePower(
    c,
    false,
    state.players[c.owner],
    state.players[opp],
    state.activePlayer !== c.owner,
    state
  );
}

// Re-export query primitives from continuous.ts so existing callers continue working with zero duplication
export {
  isWaveStriker,
  isWaveStrikerConditionMet,
  getWaveStrikerPowerBonus,
  getWaveStrikerPowerAttackerBonus,
  hasWaveStrikerBlocker,
  getWaveStrikerBreakerCount,
  hasWaveStrikerUntappedAttack,
  isWaveStrikerUnblockable,
  isTurboRushCard,
  isTurboRushActive,
  getTurboRushPowerBonus,
  getTurboRushPowerAttackerBonus,
  getTurboRushBreakerCount,
  isTurboRushSpeedAttacker,
  hasTurboRushUntappedAttack,
  isTurboRushUnblockable
};

// ============================================================================
// 1. WAVE STRIKER CIP ENGINE (DM-10 / DM-11 / DM-12)
// ============================================================================

/**
 * Resolves Come-Into-Play (CIP) triggers for Wave Striker creatures when 3+ Wave Strikers are on the battlefield.
 */
export function resolveWaveStrikerCIP(
  state: GameState,
  player: PlayerId,
  creature: CreatureInstance,
  targets?: string[]
): GameState | null {
  const opponent = getOpponentId(player);
  const friendlyBZ = state.players[player].battleZone;
  const oppBZ = state.players[opponent].battleZone;

  if (!isWaveStrikerConditionMet([friendlyBZ, oppBZ])) {
    return null;
  }

  const nameLower = getCardCapabilities(creature.card).nameLower;

  // 1. Aqua Trickster: tap 1 opponent creature
  if (nameLower.includes('aqua trickster')) {
    const choosableOpp = getChoosableOpponentCreatures(state, player, (c) =>
      canOpponentTapCreature(c, player)
    );
    if (choosableOpp.length === 0) return state;
    const prioritized = [...choosableOpp].sort(
      (a, b) => Number(Boolean(a.isTapped)) - Number(Boolean(b.isTapped))
    );
    const targetId = pickExplicitOrFirstTarget(prioritized, targets)?.instanceId;
    if (!targetId) return state;
    const updatedOppBZ = tapCreaturesInZone(oppBZ, player, (c) => c.instanceId === targetId);
    return {
      ...state,
      players: {
        ...state.players,
        [opponent]: {
          ...state.players[opponent],
          battleZone: updatedOppBZ
        }
      },
      actionLog: [
        ...state.actionLog,
        `Wave Striker: Aqua Trickster tapped an opponent creature.`
      ]
    };
  }

  // 2. Hazaria, Duke of Thorns: opponent destroys 1 of their creatures
  if (nameLower.includes('hazaria')) {
    if (oppBZ.length === 0) return state;
    if (opponent === 'player' && state.interactiveHuman && !targets?.length) {
      const opts = buildZoneOptions(state, 'player', ['battleZone']);
      return enqueueInteraction(state, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: `${creature.card.name}: Choose 1 of your creatures to destroy.`,
        options: opts,
        minSelections: 1,
        maxSelections: 1
      });
    }
    const targetId = targets?.[0] || oppBZ[0].instanceId;
    const nextState = destroyCreature(state, targetId);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Hazaria forced opponent to destroy a creature.`
      ]
    };
  }

  // 3. Jagila, the Hidden Pillager: opponent discards 3 cards at random from hand
  if (nameLower.includes('jagila')) {
    const nextState = discardRandomHandCards(state, opponent, 3);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Jagila triggered opponent hand discard.`
      ]
    };
  }

  // 4. Bonfire Lizard: destroy up to 2 opponent creatures that have Blocker
  if (nameLower.includes('bonfire lizard')) {
    const oppBlockers = getChoosableOpponentCreatures(state, player, (c) =>
      hasCreatureBlocker(c, oppBZ, friendlyBZ, state.players[opponent])
    );
    if (oppBlockers.length === 0) return state;
    const targetIds =
      targets && targets.length > 0
        ? targets.filter((id) => oppBlockers.some((b) => b.instanceId === id)).slice(0, 2)
        : oppBlockers.slice(0, 2).map((c) => c.instanceId);
    if (targetIds.length === 0) return state;
    const nextState = destroyCreaturesBatch(state, targetIds);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Bonfire Lizard destroyed ${targetIds.length} opponent blocker(s).`
      ]
    };
  }

  // 5. Eviscerating Warrior Lumez: destroy all creatures that have power 2000 or less
  if (nameLower.includes('eviscerating warrior lumez')) {
    const ids = [...friendlyBZ, ...oppBZ]
      .filter((c) => getCreatureEffectivePower(c, false, state.players[c.owner], state.players[getOpponentId(c.owner)], state.activePlayer !== c.owner, state) <= 2000)
      .map((c) => c.instanceId);
    const nextState = destroyCreaturesBatch(state, ids);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Eviscerating Warrior Lumez destroyed ${ids.length} creature(s) with power <= 2000.`
      ]
    };
  }

  // 6. Skyscraper Shell: opponent puts a creature into mana zone
  if (nameLower.includes('skyscraper shell')) {
    if (oppBZ.length === 0) return state;
    if (opponent === 'player' && state.interactiveHuman && !targets?.length) {
      const opts = buildZoneOptions(state, 'player', ['battleZone']);
      return enqueueInteraction(state, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceCardName: creature.card.name,
        actionKind: 'OPPONENT_MANA_SEND_BZ',
        prompt: `${creature.card.name}: Choose 1 of your creatures to put into your mana zone.`,
        options: opts,
        minSelections: 1,
        maxSelections: 1
      });
    }
    const targetId = targets?.[0] || oppBZ[0].instanceId;
    return sendCreatureToManaZone(state, targetId);
  }

  // 7. Klujadras: each player draws a card for each Wave Striker they control
  if (nameLower.includes('klujadras')) {
    const playerWSCount = friendlyBZ.filter((c) => isWaveStriker(c.card)).length;
    const oppWSCount = oppBZ.filter((c) => isWaveStriker(c.card)).length;
    let nextState = drawCards(state, player, playerWSCount);
    nextState = drawCards(nextState, opponent, oppWSCount);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Klujadras drew ${playerWSCount} card(s) for ${player} and ${oppWSCount} card(s) for ${opponent}.`
      ]
    };
  }

  // 8. Steamroller Mutant: destroy all creatures
  if (nameLower.includes('steamroller mutant')) {
    const allIds = [...friendlyBZ, ...oppBZ].map((c) => c.instanceId);
    const nextState = destroyCreaturesBatch(state, allIds);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Steamroller Mutant destroyed ALL creatures on the battlefield!`
      ]
    };
  }

  // 9. Flame Trooper Goliac: destroy 1 opponent creature with power <= 5000
  if (nameLower.includes('flame trooper goliac')) {
    const validTargets = getChoosableOpponentCreatures(
      state,
      player,
      (c) =>
        getCreatureEffectivePower(
          c,
          false,
          state.players[opponent],
          state.players[player],
          state.activePlayer !== c.owner,
          state
        ) <= 5000
    );
    if (validTargets.length === 0) return state;
    const targetId = pickExplicitOrFirstTarget(validTargets, targets)?.instanceId;
    if (!targetId) return state;
    const nextState = destroyCreature(state, targetId);
    return {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        `Wave Striker: Flame Trooper Goliac destroyed an opponent creature with power <= 5000.`
      ]
    };
  }

  // 10. Uncanny Turnip: ramp top of deck to mana, return creature from mana to hand
  if (nameLower.includes('uncanny turnip')) {
    let nextState = rampTopDeckToManaZone(state, player, 1);
    const pMana = nextState.players[player].manaZone;
    const creatureInMana = pMana.find((c) => c.card.type.includes('Creature'));
    if (creatureInMana) {
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [player]: {
            ...nextState.players[player],
            manaZone: pMana.filter((c) => c.instanceId !== creatureInMana.instanceId),
            hand: [
              ...nextState.players[player].hand,
              { instanceId: creatureInMana.instanceId, card: creatureInMana.card, owner: player }
            ]
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `Wave Striker: Uncanny Turnip returned ${creatureInMana.card.name} from mana zone to hand.`
        ]
      };
    }
    return nextState;
  }

  return null;
}

// ============================================================================
// 2. TURBO RUSH TRIGGERED ENGINE (DM-08)
// ============================================================================

/**
 * Resolves on-attack effects for Turbo Rush creatures (Gigaclaws, Slaphappy Soldier Galback, Vikorakys).
 */
export function resolveTurboRushOnAttack(
  state: GameState,
  player: PlayerId,
  attacker: CreatureInstance,
  targets?: string[]
): GameState {
  if (!isTurboRushActive(state, player, attacker)) {
    return state;
  }

  const opponent = getOpponentId(player);
  const nameLower = getCardCapabilities(attacker.card).nameLower;

  if (nameLower.includes('gigaclaws')) {
    return discardAllHandCards(state, opponent, 'discarded entire hand (Gigaclaws)');
  }

  if (nameLower.includes('slaphappy soldier galback')) {
    const validTargets = getChoosableOpponentCreatures(
      state,
      player,
      (c) => effBzPower(state, c) <= 4000
    );
    if (validTargets.length > 0) {
      if (targets && targets.length > 0) {
        const targetId = pickExplicitOrFirstTarget(validTargets, targets)?.instanceId;
        if (targetId) {
          const nextState = destroyCreature(state, targetId);
          return {
            ...nextState,
            actionLog: [
              ...nextState.actionLog,
              `Turbo Rush: Slaphappy Soldier Galback destroyed an opponent creature with power <= 4000.`
            ]
          };
        }
        return state;
      }
      if (player === 'player' && state.interactiveHuman) {
        const idSet = new Set(validTargets.map((c) => c.instanceId));
        return enqueueInteraction(state, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_DESTROY_BZ',
          prompt: `${attacker.card.name} (Turbo Rush): You may destroy 1 of your opponent's creatures with power 4000 or less.`,
          options: buildZoneOptions(state, opponent, ['battleZone'], (o) => idSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1
        });
      }
      const targetId = pickExplicitOrFirstTarget(validTargets, targets)?.instanceId;
      if (targetId) {
        const nextState = destroyCreature(state, targetId);
        return {
          ...nextState,
          actionLog: [
            ...nextState.actionLog,
            `Turbo Rush: Slaphappy Soldier Galback destroyed an opponent creature with power <= 4000.`
          ]
        };
      }
    }
  }

  if (nameLower.includes('vikorakys')) {
    return promptOrSearchDeckForCard(
      state,
      player,
      attacker.card.name,
      'Any card',
      () => true,
      'hand'
    );
  }

  if (nameLower.includes('migalo')) {
    const oppShieldOpts = buildZoneOptions(state, opponent, ['shields'], undefined, { hideCards: true });
    if (oppShieldOpts.length > 0) {
      const maxCount = Math.min(2, oppShieldOpts.length);
      if (player === 'player' && state.interactiveHuman) {
        return enqueueInteraction(state, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SHIELD_PEEK',
          prompt: `${attacker.card.name} (Turbo Rush): Look at up to ${maxCount} of your opponent's shields?`,
          options: oppShieldOpts,
          minSelections: 0,
          maxSelections: maxCount
        });
      }
      return {
        ...state,
        actionLog: [
          ...state.actionLog,
          `Turbo Rush: ${player} peeked at ${maxCount} of ${opponent}'s shield(s) with ${attacker.card.name}.`
        ]
      };
    }
  }

  return state;
}

/**
 * Resolves on-unblocked attack effects for Turbo Rush creatures (Solar Grass, Gachack).
 */
export function resolveTurboRushOnUnblocked(
  state: GameState,
  player: PlayerId,
  attacker: CreatureInstance,
  targets?: string[]
): GameState {
  if (!isTurboRushActive(state, player, attacker)) {
    return state;
  }

  const nameLower = getCardCapabilities(attacker.card).nameLower;

  if (nameLower.includes('solar grass')) {
    const updatedBZ = state.players[player].battleZone.map((c) =>
      !getCardCapabilities(c.card).nameLower.includes('solar grass') ? { ...c, isTapped: false } : c
    );
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...state.players[player],
          battleZone: updatedBZ
        }
      },
      actionLog: [
        ...state.actionLog,
        `Turbo Rush: Solar Grass untapped all other friendly creatures!`
      ]
    };
  }

  if (nameLower.includes('gachack')) {
    const choosableOpp = getChoosableOpponentCreatures(state, player);
    const ownBZ = state.players[player].battleZone;
    if (targets && targets.length > 0) {
      const legalAll = [...choosableOpp, ...ownBZ];
      const targetId = pickExplicitOrFirstTarget(legalAll, targets)?.instanceId;
      if (targetId) {
        return destroyCreature(state, targetId);
      }
      return state;
    }
    if (player === 'player' && state.interactiveHuman && (choosableOpp.length > 0 || ownBZ.length > 0)) {
      const opp = getOpponentId(player);
      const oppIdSet = new Set(choosableOpp.map((c) => c.instanceId));
      return enqueueInteraction(state, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceCardName: attacker.card.name,
        actionKind: 'OPPONENT_DESTROY_BZ',
        prompt: `${attacker.card.name} (Turbo Rush): You may choose a creature to destroy.`,
        options: [
          ...buildZoneOptions(state, opp, ['battleZone'], (o) => oppIdSet.has(o.instanceId)),
          ...buildZoneOptions(state, player, ['battleZone'])
        ],
        minSelections: 0,
        maxSelections: 1
      });
    }
    if (choosableOpp.length > 0) {
      const sorted = [...choosableOpp].sort((a, b) => effBzPower(state, b) - effBzPower(state, a));
      return destroyCreature(state, sorted[0].instanceId);
    }
  }

  return state;
}

/**
 * Resolves on-blocked attack effects for Turbo Rush creatures (Carbonite Scarab breaks 1 opponent shield).
 */
export function resolveTurboRushOnBlocked(
  state: GameState,
  player: PlayerId,
  attacker: CreatureInstance
): GameState {
  if (!isTurboRushActive(state, player, attacker)) {
    return state;
  }

  if (getCardCapabilities(attacker.card).nameLower.includes('carbonite scarab')) {
    return breakOpponentShields(state, player, 1, {
      attacker,
      trackTurboRushAttackerId: attacker.instanceId
    });
  }

  return state;
}

// ============================================================================
// 3. SILENT SKILL ENGINE (DM-10 / DM-11)
// ============================================================================

export function hasSilentSkill(card?: CardDefinition | null): boolean {
  if (!card) return false;
  return getCardCapabilities(card).hasSilentSkill;
}

export function canActivateSilentSkill(creature: CreatureInstance): boolean {
  return creature.isTapped && hasSilentSkill(creature.card);
}

/**
 * Resolves the Silent Skill ability for a specific tapped creature.
 */
export function resolveSilentSkill(
  state: GameState,
  creatureInstanceId: string,
  targets?: string[]
): GameState {
  let foundOwner: PlayerId | null = null;
  let targetCreature: CreatureInstance | null = null;

  for (const pid of ['player', 'opponent'] as const) {
    const c = state.players[pid].battleZone.find((x) => x.instanceId === creatureInstanceId);
    if (c) {
      foundOwner = pid;
      targetCreature = c;
      break;
    }
  }

  if (!foundOwner || !targetCreature || !canActivateSilentSkill(targetCreature)) {
    return state;
  }

  const player = foundOwner;
  const opponent = getOpponentId(player);
  const nameLower = getCardCapabilities(targetCreature.card).nameLower;

  const updatedBZ = state.players[player].battleZone.map((c) =>
    c.instanceId === creatureInstanceId ? { ...c, isTapped: true } : c
  );

  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...state.players[player],
        battleZone: updatedBZ
      }
    },
    actionLog: [
      ...state.actionLog,
      `${targetCreature.card.name} kept tapped to activate Silent Skill!`
    ]
  };

  if (nameLower.includes('milporo')) {
    return drawCards(nextState, player, 1);
  }

  if (nameLower.includes('bulgluf') || nameLower.includes('kaemira')) {
    return addShieldFromDeck(nextState, player, 1);
  }

  if (nameLower.includes('kejila')) {
    return breakOpponentShields(nextState, player, 2);
  }

  if (nameLower.includes('venom capsule')) {
    return breakOpponentShields(nextState, player, 1);
  }

  if (nameLower.includes('brad')) {
    const oppBZ = nextState.players[opponent].battleZone;
    const oppBlockers = getChoosableOpponentCreatures(nextState, player, (c) =>
      hasCreatureBlocker(c, oppBZ, updatedBZ, nextState.players[opponent])
    );
    if (oppBlockers.length > 0) {
      const targetId = pickExplicitOrFirstTarget(oppBlockers, targets)?.instanceId;
      if (targetId) {
        return destroyCreature(nextState, targetId);
      }
    }
    return nextState;
  }

  if (nameLower.includes('minelord skyterror')) {
    const ids = [...nextState.players.player.battleZone, ...nextState.players.opponent.battleZone]
      .filter((c) => effBzPower(nextState, c) <= 3000)
      .map((c) => c.instanceId);
    return destroyCreaturesBatch(nextState, ids);
  }

  if (nameLower.includes("vorg's engine")) {
    const ids = [...nextState.players.player.battleZone, ...nextState.players.opponent.battleZone]
      .filter((c) => effBzPower(nextState, c) <= 2000)
      .map((c) => c.instanceId);
    return destroyCreaturesBatch(nextState, ids);
  }

  if (nameLower.includes('hustle berry')) {
    return rampTopDeckToManaZone(nextState, player, 1);
  }

  if (nameLower.includes('sporeblast erengi')) {
    return promptOrSearchDeckForCard(
      nextState,
      player,
      targetCreature.card.name,
      'Creature',
      (c) => c.type.includes('Creature'),
      'hand',
      { targets }
    );
  }

  if (nameLower.includes('soderlight')) {
    const oppBZ = nextState.players[opponent].battleZone;
    if (oppBZ.length > 0) {
      const targetId = targets?.[0] || oppBZ[0].instanceId;
      return destroyCreature(nextState, targetId);
    }
    return nextState;
  }

  if (nameLower.includes('flohdani')) {
    const oppBZ = nextState.players[opponent].battleZone;
    const choosableOpp = getChoosableOpponentCreatures(nextState, player, (c) =>
      canOpponentTapCreature(c, player)
    );
    if (choosableOpp.length > 0) {
      if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
        const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: targetCreature.card.id,
          sourceCardName: targetCreature.card.name,
          actionKind: 'PLAYER_TAP_OPP_BZ',
          prompt: `${targetCreature.card.name}: Choose up to 2 opponent creatures to tap.`,
          options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) => oppIds.has(o.instanceId)),
          minSelections: 0,
          maxSelections: Math.min(2, choosableOpp.length)
        });
      }
      const targetsToTap =
        targets && targets.length > 0
          ? targets.filter((id) => choosableOpp.some((c) => c.instanceId === id)).slice(0, 2)
          : choosableOpp.filter((c) => !c.isTapped).slice(0, 2).map((c) => c.instanceId);
      if (targetsToTap.length === 0) return nextState;
      const tapSet = new Set(targetsToTap);
      const updatedOppBZ = tapCreaturesInZone(oppBZ, player, (c) => tapSet.has(c.instanceId));
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [opponent]: {
            ...nextState.players[opponent],
            battleZone: updatedOppBZ
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `Silent Skill: Flohdani tapped ${targetsToTap.length} opponent creature(s).`
        ]
      };
    }
    return nextState;
  }

  if (nameLower.includes('gigamente')) {
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      const gyOpts = buildZoneOptions(nextState, 'player', ['graveyard'], (o) =>
        o.card.type.includes('Creature')
      );
      if (gyOpts.length > 0) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: targetCreature.card.id,
          sourceCardName: targetCreature.card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${targetCreature.card.name}: Return a creature from your graveyard to your hand?`,
          options: gyOpts,
          minSelections: 1,
          maxSelections: 1
        });
      }
    }
    return salvageFromGraveyard(nextState, player, (c) => c.type.includes('Creature'), 'hand', {
      pickMostRecent: true,
      specificInstanceId: targets?.[0]
    });
  }

  if (nameLower.includes('pinpoint lunatron')) {
    const choosableOpp = getChoosableOpponentCreatures(nextState, player);
    const oppMana = nextState.players[opponent].manaZone;
    const ownMana = nextState.players[player].manaZone;

    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
      const allOpts = [
        ...buildZoneOptions(nextState, opponent, ['battleZone'], (o) => oppIds.has(o.instanceId)),
        ...buildZoneOptions(nextState, opponent, ['manaZone']),
        ...buildZoneOptions(nextState, 'player', ['battleZone']),
        ...buildZoneOptions(nextState, 'player', ['manaZone'])
      ];
      if (allOpts.length > 0) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: targetCreature.card.id,
          sourceCardName: targetCreature.card.name,
          actionKind: 'OPPONENT_MANA_TO_HAND',
          prompt: `${targetCreature.card.name}: Choose a creature in the battle zone or a card in either player's mana zone to return to its owner's hand.`,
          options: allOpts,
          minSelections: 1,
          maxSelections: 1
        });
      }
      return nextState;
    }

    if (targets && targets.length > 0) {
      const legalBZ = [...choosableOpp, ...nextState.players[player].battleZone];
      const exactBZ = legalBZ.find((c) => targets.includes(c.instanceId));
      if (exactBZ) {
        return bounceCreature(nextState, exactBZ.instanceId);
      }
      const exactOppMana = oppMana.find((m) => targets.includes(m.instanceId));
      if (exactOppMana) {
        return {
          ...nextState,
          players: {
            ...nextState.players,
            [opponent]: {
              ...nextState.players[opponent],
              manaZone: oppMana.filter((m) => m.instanceId !== exactOppMana.instanceId),
              hand: [
                ...nextState.players[opponent].hand,
                { instanceId: exactOppMana.instanceId, card: exactOppMana.card, owner: opponent }
              ]
            }
          }
        };
      }
      const exactOwnMana = ownMana.find((m) => targets.includes(m.instanceId));
      if (exactOwnMana) {
        return {
          ...nextState,
          players: {
            ...nextState.players,
            [player]: {
              ...nextState.players[player],
              manaZone: ownMana.filter((m) => m.instanceId !== exactOwnMana.instanceId),
              hand: [
                ...nextState.players[player].hand,
                { instanceId: exactOwnMana.instanceId, card: exactOwnMana.card, owner: player }
              ]
            }
          }
        };
      }
      return nextState;
    }

    if (choosableOpp.length > 0) {
      return bounceCreature(nextState, choosableOpp[0].instanceId);
    }

    const chosenMana = oppMana[0];
    if (chosenMana) {
      return {
        ...nextState,
        players: {
          ...nextState.players,
          [opponent]: {
            ...nextState.players[opponent],
            manaZone: oppMana.filter((m) => m.instanceId !== chosenMana.instanceId),
            hand: [
              ...nextState.players[opponent].hand,
              { instanceId: chosenMana.instanceId, card: chosenMana.card, owner: opponent }
            ]
          }
        }
      };
    }
    return nextState;
  }

  if (nameLower.includes('gankloak')) {
    const updatedFireBZ = nextState.players[player].battleZone.map((c) =>
      c.card.civilizations?.includes('Fire') ? { ...c, tempDoubleBreaker: true } : c
    );
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [player]: {
          ...nextState.players[player],
          battleZone: updatedFireBZ
        }
      },
      actionLog: [
        ...nextState.actionLog,
        `Silent Skill: Gankloak gave Fire creatures Double Breaker until end of turn.`
      ]
    };
  }

  // DM10-032 Charge Whipper: add a card from hand to shields face down; if you do, return a shield to hand (no ST)
  if (nameLower.includes('charge whipper')) {
    const pS = nextState.players[player];
    if (pS.hand.length === 0) return nextState;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: targetCreature.card.id,
        sourceCardName: targetCreature.card.name,
        actionKind: 'CHARGE_WHIPPER_HAND_TO_SHIELD',
        prompt: `${targetCreature.card.name}: Add 1 card from your hand to your shields face down? (Then put a shield into hand without Shield Trigger.)`,
        options: buildZoneOptions(nextState, 'player', ['hand']),
        minSelections: 0,
        maxSelections: 1
      });
    }
    const chosenHand =
      (targets?.[0] && pS.hand.find((h) => h.instanceId === targets[0])) || pS.hand[0];
    const sid = makeShieldId(player, pS.shields.length);
    const afterAdd: GameState = {
      ...nextState,
      players: {
        ...nextState.players,
        [player]: {
          ...pS,
          hand: pS.hand.filter((h) => h.instanceId !== chosenHand.instanceId),
          shields: [
            ...pS.shields,
            { id: sid, shieldId: sid, card: chosenHand.card, isBroken: false }
          ]
        }
      },
      actionLog: [
        ...nextState.actionLog,
        `${targetCreature.card.name}: ${player} added a card from hand to shields face down.`
      ]
    };
    const pAfterAdd = afterAdd.players[player];
    const shieldToPick =
      (targets?.[1] && pAfterAdd.shields.find((s) => s.id === targets[1] && !s.isBroken)) ||
      pAfterAdd.shields.find((s) => !s.isBroken && s.id !== sid) ||
      pAfterAdd.shields.find((s) => !s.isBroken);
    if (!shieldToPick) return afterAdd;
    return moveOwnShieldsToHand(afterAdd, player, [shieldToPick.id], false, targetCreature.card.name);
  }

  // DM11-007 Baraid, the Explorer: Your Light creatures can't be blocked this turn
  if (nameLower.includes('baraid')) {
    const pS = nextState.players[player];
    const existing = pS.tempUnblockableCivsThisTurn || [];
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [player]: {
          ...pS,
          tempUnblockableCivsThisTurn: existing.includes('Light') ? existing : [...existing, 'Light']
        }
      },
      actionLog: [
        ...nextState.actionLog,
        `Silent Skill: Baraid, the Explorer made ${player}'s Light creatures unblockable this turn!`
      ]
    };
  }

  // DM11-021 Squawking Lunatron: Return up to 3 cards from mana zone to hand
  if (nameLower.includes('squawking lunatron')) {
    const pS = nextState.players[player];
    if (pS.manaZone.length === 0) return nextState;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: targetCreature.card.id,
        sourceCardName: targetCreature.card.name,
        actionKind: 'PLAYER_MANA_RECOVERY',
        prompt: `${targetCreature.card.name}: Return up to 3 cards from your mana zone to your hand.`,
        options: buildZoneOptions(nextState, 'player', ['manaZone']),
        minSelections: 0,
        maxSelections: Math.min(3, pS.manaZone.length)
      });
    }
    const chosen = (
      targets?.length ? pS.manaZone.filter((m) => targets.includes(m.instanceId)) : pS.manaZone
    ).slice(0, 3);
    if (chosen.length === 0) return nextState;
    const chosenIds = new Set(chosen.map((m) => m.instanceId));
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [player]: {
          ...pS,
          manaZone: pS.manaZone.filter((m) => !chosenIds.has(m.instanceId)),
          hand: [
            ...pS.hand,
            ...chosen.map((m) => ({ instanceId: m.instanceId, card: m.card, owner: player }))
          ]
        }
      },
      actionLog: [
        ...nextState.actionLog,
        `Silent Skill: Squawking Lunatron returned ${chosen.map((c) => c.card.name).join(', ')} from mana zone to hand.`
      ]
    };
  }

  // DM11-026 Gazer Eyes, Shadow of Secrets: Look at opponent's hand and choose 1 card to discard
  if (nameLower.includes('gazer eyes')) {
    const oppS = nextState.players[opponent];
    if (oppS.hand.length === 0) return nextState;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: targetCreature.card.id,
        sourceCardName: targetCreature.card.name,
        actionKind: 'OPPONENT_DISCARD_HAND',
        prompt: `${targetCreature.card.name}: Look at opponent's hand and choose 1 card to discard.`,
        options: buildZoneOptions(nextState, opponent, ['hand']),
        minSelections: 1,
        maxSelections: 1
      });
    }
    let pickIdx = targets?.[0] ? oppS.hand.findIndex((h) => h.instanceId === targets[0]) : -1;
    if (pickIdx === -1) {
      pickIdx = 0;
      let bestCost = -1;
      oppS.hand.forEach((h, i) => {
        if ((h.card.manaCost ?? 0) > bestCost) {
          bestCost = h.card.manaCost ?? 0;
          pickIdx = i;
        }
      });
    }
    return discardHandCardsByIndices(nextState, opponent, [pickIdx], `discarded by ${targetCreature.card.name}`);
  }

  // DM11-048 Rollicking Totem & DM11-049 Royal Durian: Put a Dragon creature from mana zone into battle zone
  if (nameLower.includes('rollicking totem') || nameLower.includes('royal durian')) {
    const pS = nextState.players[player];
    const dragons = pS.manaZone.filter(
      (m) =>
        hasDragonRace(getCardRaces(m.card)) && canPutHandCreatureIntoBZ(m.card, pS.battleZone)
    );
    if (dragons.length === 0) return nextState;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      const dSet = new Set(dragons.map((d) => d.instanceId));
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: targetCreature.card.id,
        sourceCardName: targetCreature.card.name,
        actionKind: 'PUT_MANA_CREATURE_TO_BZ',
        prompt: `${targetCreature.card.name}: Put a Dragon creature from your mana zone into the battle zone.`,
        options: buildZoneOptions(nextState, 'player', ['manaZone'], (o) => dSet.has(o.instanceId)),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const picked =
      (targets?.[0] && dragons.find((d) => d.instanceId === targets[0])) ||
      [...dragons].sort((a, b) => (b.card.power ?? 0) - (a.card.power ?? 0))[0];
    return putCardFromZoneIntoBZWithBait(
      nextState,
      player,
      picked,
      'manaZone',
      targetCreature.card.id,
      targetCreature.card.name
    );
  }

  return nextState;
}

/**
 * Evaluates whether AI wants to keep a creature tapped for its Silent Skill instead of untapping it.
 */
export function shouldAiActivateSilentSkill(
  state: GameState,
  playerId: PlayerId,
  creature: CreatureInstance
): boolean {
  const oppId = getOpponentId(playerId);
  const p = state.players[playerId];
  const opp = state.players[oppId];
  const n = getCardCapabilities(creature.card).nameLower;

  if (n.includes('milporo')) return p.deck.length > 2;
  if (n.includes('bulgluf') || n.includes('kaemira') || n.includes('hustle berry')) {
    return p.deck.length > 2;
  }
  if (n.includes('kejila') || n.includes('venom capsule')) {
    return opp.shields.some((s) => !s.isBroken);
  }
  if (n.includes('brad')) {
    return (
      getChoosableOpponentCreatures(state, playerId, (c) =>
        hasCreatureBlocker(c, opp.battleZone, p.battleZone, opp)
      ).length > 0
    );
  }
  if (n.includes('flohdani')) {
    return getChoosableOpponentCreatures(state, playerId, (c) => !c.isTapped).length > 0;
  }
  if (n.includes('soderlight')) {
    return opp.battleZone.length > 0;
  }
  if (n.includes('pinpoint lunatron')) {
    return getChoosableOpponentCreatures(state, playerId).length > 0 || opp.manaZone.length > 0;
  }
  if (n.includes('minelord skyterror')) {
    const oppKill = opp.battleZone.filter((c) => effBzPower(state, c) <= 3000).length;
    const ownKill = p.battleZone.filter((c) => effBzPower(state, c) <= 3000).length;
    return oppKill > ownKill;
  }
  if (n.includes("vorg's engine")) {
    const oppKill = opp.battleZone.filter((c) => effBzPower(state, c) <= 2000).length;
    const ownKill = p.battleZone.filter((c) => effBzPower(state, c) <= 2000).length;
    return oppKill > ownKill;
  }
  if (n.includes('sporeblast erengi')) {
    return p.deck.some((d) => d.card.type.includes('Creature'));
  }
  if (n.includes('gigamente')) {
    return p.graveyard.some((g) => g.card.type.includes('Creature'));
  }
  if (n.includes('charge whipper')) {
    return p.hand.length > 0 && p.shields.some((s) => !s.isBroken);
  }
  if (n.includes('baraid')) {
    return p.battleZone.some((c) => getCardCivilizations(c.card).includes('Light'));
  }
  if (n.includes('squawking lunatron')) {
    return p.manaZone.length >= 6 && p.hand.length <= 3;
  }
  if (n.includes('gazer eyes')) {
    return opp.hand.length > 0;
  }
  if (n.includes('rollicking totem') || n.includes('royal durian')) {
    return p.manaZone.some(
      (m) => hasDragonRace(getCardRaces(m.card)) && canPutHandCreatureIntoBZ(m.card, p.battleZone)
    );
  }
  return true;
}

/**
 * Automatically evaluates & triggers worthwhile Silent Skills for AI at start of turn.
 * Returns updated state plus the set of creature instanceIds that deliberately stayed tapped.
 */
export function autoResolveAiSilentSkillsDetailed(
  state: GameState,
  playerId: PlayerId
): { state: GameState; keptTappedIds: Set<string> } {
  let s = state;
  const keptTappedIds = new Set<string>();
  const candidates = [...s.players[playerId].battleZone];

  for (const c of candidates) {
    if (s.winner !== null) break;
    if (canActivateSilentSkill(c) && shouldAiActivateSilentSkill(s, playerId, c)) {
      keptTappedIds.add(c.instanceId);
      s = resolveSilentSkill(s, c.instanceId);
    }
  }

  return { state: s, keptTappedIds };
}

/**
 * Legacy-compatible wrapper returning updated GameState after AI Silent Skills.
 */
export function autoResolveAiSilentSkills(state: GameState, playerId: PlayerId): GameState {
  return autoResolveAiSilentSkillsDetailed(state, playerId).state;
}
