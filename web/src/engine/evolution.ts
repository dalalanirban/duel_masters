import type { CardDefinition } from '../types/card.ts';
import type { GameState, PlayerId, CreatureInstance, CardInstance } from './types.ts';
import {
  getCardCapabilities,
  getOpponentId
} from './cardUtils.ts';
import {
  canPayManaCost,
  getManaPaymentFailureReason,
  payManaCost
} from './mana.ts';
import { shuffleCards } from './state.ts';
import { isCreatureSummoningSick } from './continuous.ts';
import { triggerCIP } from './triggers.ts';
import { enforceZeroPowerDestruction, shuffleDeckForPlayer } from './zones.ts';
import { enqueueInteraction } from './interactionHelpers.ts';

import {
  matchesBaitRace,
  isEvolutionCreature,
  isVortexEvolution,
  getVortexEvolutionRequirements,
  getEvolutionBaitRequirements,
  isUniversalEvolutionBait,
  isValidEvolutionBait,
  isValidVortexEvolutionBaits,
  findAllValidVortexBaitPairs,
  findValidVortexBaits,
  canPutHandCreatureIntoBZ,
  normalizeRace
} from './evolutionRules.ts';

export {
  matchesBaitRace,
  isEvolutionCreature,
  isVortexEvolution,
  getVortexEvolutionRequirements,
  getEvolutionBaitRequirements,
  isUniversalEvolutionBait,
  isValidEvolutionBait,
  isValidVortexEvolutionBaits,
  findAllValidVortexBaitPairs,
  findValidVortexBaits,
  canPutHandCreatureIntoBZ,
  normalizeRace
};

/**
 * Checks whether a creature has summoning sickness on a given turn.
 * Delegates to continuous.ts (handles Evolution, Speed Attacker, Survivors, Burnwisp Lizard, Totto Pipicchi, Jagalzor Turbo Rush).
 */
export function isSummoningSick(
  creature: CreatureInstance,
  currentTurn: number,
  friendlyBattleZone?: CreatureInstance[],
  state?: GameState,
  playerId?: PlayerId
): boolean {
  return isCreatureSummoningSick(creature, currentTurn, friendlyBattleZone, state, playerId);
}

/**
 * Checks whether a creature satisfies summon-only preconditions
 * (e.g. Moontear, Spectral Knight / Yuluk, the Oracle requiring a spell cast this turn).
 */
export function canSummonCreature(
  state: GameState,
  player: PlayerId,
  card: CardDefinition
): { allowed: boolean; reason?: string } {
  const n = getCardCapabilities(card).nameLower;
  const rules = card.rulesText || '';
  if (
    n.includes('moontear') ||
    n.includes('yuluk') ||
    /you can summon this creature only if you have cast a spell this turn/i.test(rules)
  ) {
    if ((state.players[player].spellsCastThisTurn || 0) < 1) {
      return {
        allowed: false,
        reason: `${card.name} can only be summoned if you have cast a spell this turn.`
      };
    }
  }
  return { allowed: true };
}

/**
 * Summons a standard creature or evolution creature (single, either-or, or Vortex Evolution) from hand:
 * - Enforces summon preconditions (Moontear / Yuluk), cost modifiers, and multi-civ mana rules.
 * - Preserves bait `summonedTurn` inside `evolvedOn` for accurate Vortex separation rulings.
 */
export function summonCreature(
  state: GameState,
  player: PlayerId,
  cardInstanceId: string,
  baitInstanceId?: string | string[],
  targets?: string[],
  manaInstanceIds?: string[]
): GameState {
  if (Boolean(state.winner)) {
    throw new Error(`Game has already ended. Winner: ${state.winner}`);
  }

  if (state.activePlayer !== player) {
    throw new Error(`Cannot summon creature when it is not ${player}'s turn.`);
  }

  if (state.phase !== 'MAIN' && state.phase !== 'MANA_CHARGE') {
    throw new Error(`Cannot summon creature during ${state.phase} phase.`);
  }

  const playerState = state.players[player];
  const opponentState = state.players[getOpponentId(player)];
  const cardIndex = playerState.hand.findIndex((c) => c.instanceId === cardInstanceId);
  if (cardIndex === -1) {
    throw new Error(`Card ${cardInstanceId} not found in ${player}'s hand.`);
  }

  const handCard = playerState.hand[cardIndex];
  const isEvo = isEvolutionCreature(handCard.card);
  const isVortex = isEvo && isVortexEvolution(handCard.card);
  const isCreature = isEvo || handCard.card.type === 'Creature';

  if (!isCreature) {
    throw new Error(`Card ${handCard.card.name} is not a creature.`);
  }

  const summonPrecondition = canSummonCreature(state, player, handCard.card);
  if (!summonPrecondition.allowed) {
    throw new Error(summonPrecondition.reason || `Cannot summon ${handCard.card.name}.`);
  }

  if (
    !canPayManaCost(
      playerState.manaZone,
      handCard.card,
      playerState.battleZone,
      opponentState.battleZone,
      manaInstanceIds
    )
  ) {
    throw new Error(
      getManaPaymentFailureReason(
        playerState.manaZone,
        handCard.card,
        playerState.battleZone,
        opponentState.battleZone
      )
    );
  }

  const { success, updatedManaZone } = payManaCost(
    playerState.manaZone,
    handCard.card,
    playerState.battleZone,
    opponentState.battleZone,
    manaInstanceIds
  );
  if (!success) {
    throw new Error(`Failed to pay mana cost for ${handCard.card.name}.`);
  }

  let baitCreature1: CreatureInstance | undefined;
  let baitCreature2: CreatureInstance | undefined;

  if (isVortex) {
    let baitIds: string[] = [];
    if (Array.isArray(baitInstanceId)) {
      baitIds = baitInstanceId;
    } else if (typeof baitInstanceId === 'string') {
      baitIds = baitInstanceId.split(/[\s,]+/).filter(Boolean);
    }

    if (baitIds.length !== 2) {
      throw new Error(
        `Vortex Evolution creature ${handCard.card.name} requires two bait creatures in the battle zone.`
      );
    }

    baitCreature1 = playerState.battleZone.find((c) => c.instanceId === baitIds[0]);
    baitCreature2 = playerState.battleZone.find((c) => c.instanceId === baitIds[1]);

    if (!baitCreature1 || !baitCreature2) {
      throw new Error(
        `One or more bait creatures not found in ${player}'s battle zone for Vortex Evolution.`
      );
    }

    if (!isValidVortexEvolutionBaits(handCard.card, baitCreature1, baitCreature2)) {
      throw new Error(
        `Baits ${baitCreature1.card.name} and ${baitCreature2.card.name} are not valid evolution baits for Vortex Evolution ${handCard.card.name}.`
      );
    }
  } else if (isEvo) {
    const singleBaitId = Array.isArray(baitInstanceId) ? baitInstanceId[0] : baitInstanceId;
    if (!singleBaitId) {
      throw new Error(
        `Evolution creature ${handCard.card.name} requires a bait creature in the battle zone.`
      );
    }

    baitCreature1 = playerState.battleZone.find((c) => c.instanceId === singleBaitId);
    if (!baitCreature1) {
      throw new Error(`Bait creature ${singleBaitId} not found in ${player}'s battle zone.`);
    }

    if (!isValidEvolutionBait(handCard.card, baitCreature1)) {
      throw new Error(
        `Bait creature ${baitCreature1.card.name} is not a valid evolution bait for ${handCard.card.name}.`
      );
    }
  } else if (baitInstanceId && (Array.isArray(baitInstanceId) ? baitInstanceId.length > 0 : true)) {
    throw new Error(
      `Cannot provide bait creature for non-evolution creature ${handCard.card.name}.`
    );
  }

  let evolvedOnStack: CardInstance[] | undefined;
  let enterTapped = false;

  const hasMysticMagician = playerState.battleZone.some((c) =>
    getCardCapabilities(c.card).nameLower.includes('mystic magician')
  );
  const silentSkillTapped = hasMysticMagician && getCardCapabilities(handCard.card).hasSilentSkill;

  // Lu Gila, Silver Rift Guardian (DM06-002): "Evolution creatures are put into the battle zone tapped."
  const hasLuGila = [...state.players.player.battleZone, ...state.players.opponent.battleZone].some(
    (c) =>
      getCardCapabilities(c.card).nameLower.includes('lu gila') ||
      /evolution creatures are put into the battle zone tapped/i.test(c.card.rulesText || '')
  );
  const luGilaTapped = (isEvo || isVortex) && hasLuGila;

  if (isVortex && baitCreature1 && baitCreature2) {
    const bait1CardInstance: CardInstance = {
      instanceId: baitCreature1.instanceId,
      card: baitCreature1.card,
      owner: baitCreature1.owner,
      summonedTurn: baitCreature1.summonedTurn,
      ...(baitCreature1.evolvedOn && baitCreature1.evolvedOn.length > 0
        ? { evolvedOn: baitCreature1.evolvedOn }
        : {})
    };
    const bait2CardInstance: CardInstance = {
      instanceId: baitCreature2.instanceId,
      card: baitCreature2.card,
      owner: baitCreature2.owner,
      summonedTurn: baitCreature2.summonedTurn,
      ...(baitCreature2.evolvedOn && baitCreature2.evolvedOn.length > 0
        ? { evolvedOn: baitCreature2.evolvedOn }
        : {})
    };

    evolvedOnStack = [bait1CardInstance, bait2CardInstance];

    enterTapped = baitCreature1.isTapped || baitCreature2.isTapped || silentSkillTapped || luGilaTapped;
  } else if (isEvo && baitCreature1) {
    const baitCardInstance: CardInstance = {
      instanceId: baitCreature1.instanceId,
      card: baitCreature1.card,
      owner: baitCreature1.owner,
      summonedTurn: baitCreature1.summonedTurn,
      ...(baitCreature1.evolvedOn && baitCreature1.evolvedOn.length > 0
        ? { evolvedOn: baitCreature1.evolvedOn }
        : {})
    };

    evolvedOnStack = [baitCardInstance];
    enterTapped = baitCreature1.isTapped || silentSkillTapped || luGilaTapped;
  } else {
    enterTapped = silentSkillTapped;
  }

  const newCreature: CreatureInstance = {
    instanceId: handCard.instanceId,
    card: handCard.card,
    owner: player,
    isTapped: enterTapped,
    summonedTurn: state.turn,
    powerModifier: 0,
    ...(evolvedOnStack ? { evolvedOn: evolvedOnStack } : {})
  };

  const nextHand = playerState.hand.filter((_, idx) => idx !== cardIndex);

  let nextBattleZone: CreatureInstance[];
  let actionMessage: string;

  if (isVortex && baitCreature1 && baitCreature2) {
    const removedIds = new Set([baitCreature1.instanceId, baitCreature2.instanceId]);
    nextBattleZone = [
      ...playerState.battleZone.filter((c) => !removedIds.has(c.instanceId)),
      newCreature
    ];
    actionMessage = `${player} evolved ${handCard.card.name} (Vortex Evolution) on top of ${baitCreature1.card.name} and ${baitCreature2.card.name}.`;
  } else if (isEvo && baitCreature1) {
    nextBattleZone = playerState.battleZone.map((c) =>
      c.instanceId === baitCreature1!.instanceId ? newCreature : c
    );
    actionMessage = `${player} evolved ${handCard.card.name} on top of ${baitCreature1.card.name}.`;
  } else {
    nextBattleZone = [...playerState.battleZone, newCreature];
    actionMessage = `${player} summoned ${handCard.card.name}.`;
  }

  const stateWithSummonedCreature: GameState = {
    ...state,
    phase: 'MAIN',
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        hand: nextHand,
        manaZone: updatedManaZone,
        battleZone: nextBattleZone
      }
    },
    actionLog: [...state.actionLog, actionMessage]
  };

  let postCip = triggerCIP(stateWithSummonedCreature, player, newCreature, targets);

  // Live and Breathe: "Whenever you summon a creature this turn, search your deck. You may take a creature from your deck that has the same name as that creature and put it into the battle zone."
  const liveCount = postCip.players[player].tempLiveAndBreatheCount || 0;
  if (liveCount > 0 && !postCip.winner) {
    const targetNameLower = handCard.card.name.trim().toLowerCase();
    for (let s = 0; s < liveCount; s++) {
      const curP = postCip.players[player];
      const matches = curP.deck.filter(
        (d) =>
          !d.card.isEvolution &&
          d.card.type === 'Creature' &&
          d.card.name.trim().toLowerCase() === targetNameLower
      );
      if (matches.length === 0) {
        postCip = shuffleDeckForPlayer(
          postCip,
          player,
          `Live and Breathe: ${player} searched deck and found no "${handCard.card.name}" (shuffled).`
        );
        break;
      }

      if (player === 'player' && postCip.interactiveHuman) {
        postCip = enqueueInteraction(postCip, {
          type: 'DECK_SEARCH',
          player: 'player',
          sourceCardName: 'Live and Breathe',
          filterDescription: handCard.card.name,
          validCardInstanceIds: matches.map((m) => m.instanceId),
          destination: 'battleZone'
        });
      } else {
        const picked = matches[0];
        const remDeck = shuffleCards(curP.deck.filter((d) => d.instanceId !== picked.instanceId));
        const cloneCreature: CreatureInstance = {
          instanceId: picked.instanceId,
          card: picked.card,
          owner: player,
          isTapped: false,
          summonedTurn: postCip.turn,
          powerModifier: 0
        };
        postCip = {
          ...postCip,
          players: {
            ...postCip.players,
            [player]: {
              ...curP,
              deck: remDeck,
              battleZone: [...curP.battleZone, cloneCreature]
            }
          },
          actionLog: [
            ...postCip.actionLog,
            `Live and Breathe: ${player} put ${picked.card.name} from deck into the battle zone!`
          ]
        };
        postCip = triggerCIP(postCip, player, cloneCreature);
      }
    }
  }

  return enforceZeroPowerDestruction(postCip);
}
