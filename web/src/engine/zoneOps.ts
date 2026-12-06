import type { CardDefinition } from '../types/card.ts';
import type {
  CardInstance,
  CreatureInstance,
  GameState,
  PlayerId,
  ShieldInstance
} from './types.ts';
import {
  getCardCapabilities,
  getCardCivilizations,
  getOpponentId
} from './cardUtils.ts';
import { shuffleCards } from './state.ts';
import { toManaCard } from './mana.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';
import { getSpellCastRestrictionReason } from './continuous.ts';
import {
  collectSpellCastWatcherBuffs,
  commitOrDeferSpellWatcherBuffs,
  incrementSpellsCastCount,
  registerSpellWatcherDiscardHook,
  registerSpellWatcherManaToGyHook
} from './spellWatchers.ts';
import {
  hasShieldBurnReplacement,
  isMadnessDiscardReplacement
} from './replacements.ts';

let shieldBreakFreeCastHook:
  | ((state: GameState, caster: PlayerId, spellCard: CardDefinition) => GameState)
  | null = null;

/**
 * Registers `resolveSpellEffect` from `spells.ts` so `breakOpponentShields` (Bluum Erkis)
 * can cast opponent Shield Trigger spells without circular module imports.
 */
export function registerShieldBreakSpellCastHook(
  fn: (state: GameState, caster: PlayerId, spellCard: CardDefinition) => GameState
): void {
  shieldBreakFreeCastHook = fn;
}

let zoneIdCounter = 0;

/**
 * Generates a collision-free ShieldInstance ID.
 */
export function makeShieldId(player: PlayerId, indexHint: number): string {
  return `shield-${player}-${indexHint}-${(++zoneIdCounter).toString(36)}-${Date.now().toString(36)}`;
}

/**
 * Finds a creature across both players' battle zones.
 */
export function findCreature(
  state: GameState,
  creatureId: string
): { creature: CreatureInstance; owner: PlayerId } | null {
  for (const pid of ['player', 'opponent'] as const) {
    const c = state.players[pid].battleZone.find((x) => x.instanceId === creatureId);
    if (c) {
      return { creature: c, owner: pid };
    }
  }
  return null;
}

/**
 * Draws `count` cards for `player`.
 * Triggers immediate deck-out loss if deck is empty when attempting to draw.
 */
export function drawCards(
  state: GameState,
  player: PlayerId,
  count: number
): GameState {
  if (Boolean(state.winner) || count <= 0) {
    return state;
  }

  const opponent = getOpponentId(player);
  let playerState = state.players[player];
  const actionLogs = [...state.actionLog];

  let drawnCount = 0;
  for (let i = 0; i < count; i++) {
    if (playerState.deck.length === 0) {
      actionLogs.push(
        `${player} cannot draw from an empty deck! ${opponent} wins the duel by deck-out.`
      );
      return {
        ...state,
        winner: opponent,
        players: {
          ...state.players,
          [player]: playerState
        },
        actionLog: actionLogs
      };
    }

    const [card, ...remainingDeck] = playerState.deck;
    playerState = {
      ...playerState,
      deck: remainingDeck,
      hand: [...playerState.hand, card]
    };
    drawnCount++;
  }

  actionLogs.push(`${player} drew ${drawnCount} card(s).`);

  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        cardsDrawnThisTurn: (playerState.cardsDrawnThisTurn || 0) + drawnCount
      }
    },
    actionLog: actionLogs
  };
}

export interface DiscardHandResult {
  state: GameState;
  discardedCount: number;
  madnessCount: number;
}

/**
 * Discards specific cards from `targetPlayer`'s hand (by array index), returning discard/Madness counts.
 * Pass `{ suppressMadness: true }` for replacement-cost discards (e.g. Glais Mejicula) that must not chain into Madness.
 */
export function discardHandCardsWithResult(
  state: GameState,
  targetPlayer: PlayerId,
  indicesToDiscard: number[],
  reasonLabel: string = 'discarded',
  options?: { suppressMadness?: boolean }
): DiscardHandResult {
  if (Boolean(state.winner) || indicesToDiscard.length === 0) {
    return { state, discardedCount: 0, madnessCount: 0 };
  }

  const pState = state.players[targetPlayer];
  const isOpponentTurn = state.activePlayer !== targetPlayer;
  const idxSet = new Set(indicesToDiscard);

  const remainingHand: CardInstance[] = [];
  const discarded: CardInstance[] = [];
  const madnessSummons: CreatureInstance[] = [];

  (pState.hand || []).forEach((card, idx) => {
    if (!idxSet.has(idx)) {
      remainingHand.push(card);
      return;
    }

    if (!options?.suppressMadness && isMadnessDiscardReplacement(card.card, isOpponentTurn)) {
      madnessSummons.push({
        instanceId: card.instanceId,
        card: card.card,
        owner: targetPlayer,
        isTapped: false,
        summonedTurn: (state.turn ?? 1) - 1, // Summoned during opponent's turn -> ready on own upcoming turn
        powerModifier: 0
      });
    } else {
      discarded.push(card);
    }
  });

  const logs: string[] = [];
  if (discarded.length > 0) {
    logs.push(
      `${targetPlayer} ${reasonLabel} ${discarded.map((c) => c.card.name).join(', ')} from hand.`
    );
  }
  if (madnessSummons.length > 0) {
    logs.push(
      `${targetPlayer} put ${madnessSummons.map((c) => c.card.name).join(', ')} into the battle zone via Madness discard replacement!`
    );
  }

  return {
    state: {
      ...state,
      players: {
        ...state.players,
        [targetPlayer]: {
          ...pState,
          hand: remainingHand,
          battleZone: [...(pState.battleZone || []), ...madnessSummons],
          graveyard: [...(pState.graveyard || []), ...discarded]
        }
      },
      actionLog: [...(state.actionLog || []), ...logs]
    },
    discardedCount: discarded.length,
    madnessCount: madnessSummons.length
  };
}

/**
 * Discards specific cards from `targetPlayer`'s hand (by instanceId), honoring Madness replacements unless suppressed.
 */
export function discardHandCardsByIndices(
  state: GameState,
  targetPlayer: PlayerId,
  indicesToDiscard: number[],
  reasonLabel: string = 'discarded',
  options?: { suppressMadness?: boolean }
): GameState {
  return discardHandCardsWithResult(state, targetPlayer, indicesToDiscard, reasonLabel, options).state;
}

/**
 * Randomly removes `count` card(s) from `targetPlayer`'s hand and moves them to graveyard,
 * triggering Madness replacements ("put into battle zone instead") when it is the opponent's turn.
 */
export function discardRandomHandCards(
  state: GameState,
  targetPlayer: PlayerId,
  count: number = 1,
  options?: { suppressMadness?: boolean }
): GameState {
  if (Boolean(state.winner) || count <= 0) {
    return state;
  }

  const pState = state.players[targetPlayer];
  if (!pState.hand || pState.hand.length === 0) {
    return state;
  }

  const availableIndices = pState.hand.map((_, idx) => idx);
  const actualCount = Math.min(count, availableIndices.length);
  const chosenIndices: number[] = [];

  for (let i = 0; i < actualCount; i++) {
    const pickPos = Math.floor(Math.random() * availableIndices.length);
    chosenIndices.push(availableIndices.splice(pickPos, 1)[0]);
  }

  return discardHandCardsByIndices(state, targetPlayer, chosenIndices, 'discarded at random', options);
}

/**
 * Discards all cards from `targetPlayer`'s hand via `discardHandCardsByIndices`
 * so canonical Madness replacement applies. No-ops when `state.winner` is set or hand is empty.
 */
export function discardAllHandCards(
  state: GameState,
  targetPlayer: PlayerId,
  reasonLabel: string = 'discarded entire hand',
  options?: { suppressMadness?: boolean }
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const hand = state.players[targetPlayer].hand || [];
  if (hand.length === 0) {
    return state;
  }

  return discardHandCardsByIndices(
    state,
    targetPlayer,
    hand.map((_, idx) => idx),
    reasonLabel,
    options
  );
}

/**
 * Ramps the top `count` card(s) of `player`'s deck directly into their mana zone:
 * Multi-civ cards enter tapped (or all tapped if `forceTapped` is true, e.g. Mana Bonanza).
 */
export function rampTopDeckToManaZone(
  state: GameState,
  player: PlayerId,
  count: number = 1,
  forceTapped?: boolean
): GameState {
  if (Boolean(state.winner) || count <= 0) {
    return state;
  }

  let playerState = state.players[player];
  const actionLogs = [...(state.actionLog || [])];

  for (let i = 0; i < count; i++) {
    if (!playerState.deck || playerState.deck.length === 0) {
      actionLogs.push(
        `${player}'s deck is empty; no card could be placed in the mana zone.`
      );
      break;
    }

    const [topCard, ...remainingDeck] = playerState.deck;
    const manaCard = toManaCard(topCard, forceTapped);

    playerState = {
      ...playerState,
      deck: remainingDeck,
      manaZone: [...(playerState.manaZone || []), manaCard]
    };

    actionLogs.push(
      `${player} put ${topCard.card.name} from the top of the deck into the mana zone.`
    );
  }

  return {
    ...state,
    players: {
      ...state.players,
      [player]: playerState
    },
    actionLog: actionLogs
  };
}

/**
 * Adds the top `count` card(s) of `player`'s deck to their shields face-down.
 */
export function addShieldFromDeck(
  state: GameState,
  player: PlayerId,
  count: number = 1
): GameState {
  if (Boolean(state.winner) || count <= 0) {
    return state;
  }

  const playerState = state.players[player];
  if (!playerState.deck || playerState.deck.length === 0) {
    return {
      ...state,
      actionLog: [
        ...(state.actionLog || []),
        `${player}'s deck is empty; no shield could be added.`
      ]
    };
  }

  let nextDeck = [...playerState.deck];
  const newShields = [...playerState.shields];
  let addedCount = 0;

  for (let i = 0; i < count; i++) {
    if (nextDeck.length === 0) break;
    const [topCard, ...rest] = nextDeck;
    nextDeck = rest;
    const shieldId = makeShieldId(player, newShields.length);
    newShields.push({
      id: shieldId,
      shieldId,
      card: topCard.card,
      isBroken: false
    });
    addedCount++;
  }

  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        deck: nextDeck,
        shields: newShields
      }
    },
    actionLog: [
      ...state.actionLog,
      `${player} added ${addedCount} card(s) from the top of the deck to shields.`
    ]
  };
}

/**
 * Destroys `count` opponent shield(s) directly into their graveyard without triggering Shield Triggers.
 */
export function destroyOpponentShields(
  state: GameState,
  player: PlayerId,
  count: number = 1,
  targetShieldIds?: string[]
): GameState {
  const opponent = getOpponentId(player);
  const opponentState = state.players[opponent];
  const unbrokenShields = opponentState.shields.filter((s) => !s.isBroken);

  if (unbrokenShields.length === 0 || count <= 0) {
    return state;
  }

  let shieldsToDestroy: ShieldInstance[] = [];
  if (targetShieldIds && targetShieldIds.length > 0) {
    shieldsToDestroy = unbrokenShields
      .filter(
        (s) =>
          targetShieldIds.includes(s.id) ||
          (s.shieldId && targetShieldIds.includes(s.shieldId))
      )
      .slice(0, count);
  }

  if (shieldsToDestroy.length === 0) {
    shieldsToDestroy = unbrokenShields.slice(0, count);
  }

  const destroyIds = new Set(shieldsToDestroy.map((s) => s.id));
  const nextShields = opponentState.shields.filter((s) => !destroyIds.has(s.id));
  const graveCards: CardInstance[] = shieldsToDestroy.map((s) => ({
    instanceId: s.id,
    card: s.card,
    owner: opponent
  }));

  return {
    ...state,
    players: {
      ...state.players,
      [opponent]: {
        ...opponentState,
        shields: nextShields,
        graveyard: [...opponentState.graveyard, ...graveCards]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${player} put ${shieldsToDestroy.length} of ${opponent}'s shield(s) into the graveyard.`
    ]
  };
}

export interface BreakShieldOptions {
  attacker?: CreatureInstance;
  targetIndices?: number[];
  targetShieldIds?: string[];
  suppressTriggers?: boolean;
  trackTurboRushAttackerId?: string;
  bypassKyuroroPrompt?: boolean;
  bypassShieldSacrificePrompt?: boolean;
}

/**
 * Canonical shield-breaking primitive used by combat, Silent Skills (Kejila, Venom Capsule),
 * Turbo Rush (Carbonite Scarab), Blocked triggers (Avalanche Giant, Splinterclaw Wasp, Spinning Totem),
 * and Spells (Miraculous Meltdown):
 * - Honors Shield Burn replacement (Bolmeteus Steel Dragon, Death Phoenix).
 * - Honors Kyuroro (defender chooses shields -> prefers ST shields).
 * - Honors Cryptic Totem (while tapped, opponent can't use Shield Triggers).
 * - Honors Fu Reil (blocks Darkness triggers) and Gigabolver (blocks Light triggers).
 * - Queues Shield Triggers without overwriting existing pending triggers.
 */
export function breakOpponentShields(
  state: GameState,
  player: PlayerId,
  count: number,
  targetShieldIdsOrOptions?: string[] | BreakShieldOptions
): GameState {
  const options: BreakShieldOptions = Array.isArray(targetShieldIdsOrOptions)
    ? { targetShieldIds: targetShieldIdsOrOptions }
    : targetShieldIdsOrOptions || {};

  const opponent = getOpponentId(player);
  const attackerPlayerState = state.players[player];
  const defendingPlayer = state.players[opponent];
  const unbrokenShields = defendingPlayer.shields.filter((s) => !s.isBroken);

  if (unbrokenShields.length === 0 || count <= 0) {
    return state;
  }

  // Pulsar Tree / Nastasha / Glais Mejicula: "When one of your shields would be broken, you may ... instead."
  const isGlais = (c: CreatureInstance): boolean => {
    const r = c.card.rulesText || '';
    const n = getCardCapabilities(c.card).nameLower;
    return n.includes('glais mejicula') || /when(?:ever)? one of your shields would be broken, you may discard 2 cards/i.test(r);
  };
  const isShieldSacrifice = (c: CreatureInstance): boolean => {
    const r = c.card.rulesText || '';
    const n = getCardCapabilities(c.card).nameLower;
    return (
      /when(?:ever)? one of your shields would be broken, you may destroy this creature instead/i.test(r) ||
      n.includes('pulsar tree') ||
      n.includes('nastasha')
    );
  };
  if (!options.bypassShieldSacrificePrompt && opponent === 'player' && state.interactiveHuman && !state.pendingInteraction) {
    const eligibleSavers = (defendingPlayer.battleZone || []).filter(
      (c) => isShieldSacrifice(c) || (isGlais(c) && (defendingPlayer.hand || []).length >= 2)
    );
    const shieldSaver = eligibleSavers[0];
    if (shieldSaver) {
      const glaisMode = isGlais(shieldSaver);
      return enqueueInteraction(state, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: shieldSaver.card.id,
        sourceInstanceId: shieldSaver.instanceId,
        abilityName: shieldSaver.card.name,
        effectType: 'SHIELD_SACRIFICE_REPLACEMENT',
        saverInstanceId: shieldSaver.instanceId,
        attackerId: options.attacker?.instanceId,
        shieldIndicesToBreak:
          options.targetIndices && options.targetIndices.length > 0
            ? options.targetIndices
            : unbrokenShields.slice(0, count).map((_, idx) => idx),
        prompt: glaisMode
          ? `${shieldSaver.card.name}: One of your shields would be broken. Discard 2 cards from your hand instead?`
          : `${shieldSaver.card.name}: One of your shields would be broken. Destroy ${shieldSaver.card.name} instead?`
      });
    }
  }

  let shieldsToBreak: ShieldInstance[] = [];

  // Kyuroro / Meloppe: Defender chooses shields instead of attacker -> interactive UI modal or ST sort for AI
  const defenderHasKyuroroOrMeloppe = (defendingPlayer.battleZone || []).some((c) => {
    const n = getCardCapabilities(c.card).nameLower;
    return n.includes('kyuroro') || n.includes('meloppe');
  });
  const attackerHasMeloppe = (attackerPlayerState.battleZone || []).some((c) =>
    getCardCapabilities(c.card).nameLower.includes('meloppe')
  );
  const defenderChoosesShield = defenderHasKyuroroOrMeloppe || attackerHasMeloppe;

  if (
    defenderChoosesShield &&
    !options.targetShieldIds?.length &&
    !options.bypassKyuroroPrompt &&
    opponent === 'player' &&
    state.interactiveHuman &&
    !state.pendingInteraction
  ) {
    const shieldOpts = buildZoneOptions(state, 'player', ['shields'], undefined, { hideCards: true });
    const pickCount = Math.min(count, shieldOpts.length);
    if (pickCount > 0) {
      return enqueueInteraction(state, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: options.attacker?.card.id || 'kyuroro',
        sourceCardName: defenderHasKyuroroOrMeloppe ? 'Kyuroro / Meloppe' : 'Meloppe',
        actionKind: 'OPPONENT_CHOOSE_SHIELD',
        prompt: `Choose ${pickCount} of your shield(s) to be broken:`,
        options: shieldOpts,
        minSelections: pickCount,
        maxSelections: pickCount,
        contextData: {
          attackerPlayer: player,
          attackerId: options.attacker?.instanceId
        }
      });
    }
  }

  if (defenderChoosesShield && !options.targetShieldIds?.length) {
    const sortedForDefender = [...unbrokenShields].sort(
      (a, b) => (b.card.isShieldTrigger ? 1 : 0) - (a.card.isShieldTrigger ? 1 : 0)
    );
    shieldsToBreak = sortedForDefender.slice(0, count);
  } else {
    if (options.targetShieldIds && options.targetShieldIds.length > 0) {
      shieldsToBreak = unbrokenShields
        .filter(
          (s) =>
            options.targetShieldIds!.includes(s.id) ||
            (s.shieldId && options.targetShieldIds!.includes(s.shieldId))
        )
        .slice(0, count);
    }

    if (options.targetIndices && options.targetIndices.length > 0 && shieldsToBreak.length < count) {
      for (const idx of options.targetIndices) {
        const s = defendingPlayer.shields[idx];
        if (s && !s.isBroken && !shieldsToBreak.some((x) => x.id === s.id)) {
          shieldsToBreak.push(s);
        }
      }
    }

    for (const s of unbrokenShields) {
      if (shieldsToBreak.length >= count) break;
      if (!shieldsToBreak.some((x) => x.id === s.id)) {
        shieldsToBreak.push(s);
      }
    }
  }

  if (shieldsToBreak.length === 0) {
    return state;
  }

  const breakIds = new Set(shieldsToBreak.map((s) => s.id));
  const nextShields = defendingPlayer.shields.filter((s) => !breakIds.has(s.id));
  const brokenCards: CardInstance[] = shieldsToBreak.map((s) => ({
    instanceId: s.id,
    card: s.card,
    owner: opponent
  }));

  let updatedBrokenList = attackerPlayerState.shieldsBrokenThisTurn || [];
  const trackerId = options.trackTurboRushAttackerId ?? options.attacker?.instanceId;
  if (trackerId && !updatedBrokenList.includes(trackerId)) {
    updatedBrokenList = [...updatedBrokenList, trackerId];
  }
  const nextActualBrokenCount =
    (attackerPlayerState.actualShieldsBrokenCountThisTurn || 0) + shieldsToBreak.length;
  const attackerBrokenId = options.attacker?.instanceId;
  const nextBrokenByAttacker = attackerBrokenId
    ? {
        ...(attackerPlayerState.tempShieldsBrokenByAttacker || {}),
        [attackerBrokenId]:
          (attackerPlayerState.tempShieldsBrokenByAttacker?.[attackerBrokenId] || 0) +
          shieldsToBreak.length
      }
    : attackerPlayerState.tempShieldsBrokenByAttacker;

  // Check Bluum Erkis, Flare Guardian: "Whenever this creature would break one of your opponent's shields,
  // your opponent shows that shield to you instead of putting it into his hand. If it's a spell that has
  // 'shield trigger,' you cast it for no cost, then put it into your opponent's graveyard. If it's not, your opponent puts it into his hand."
  const isBluumErkisAttacker =
    Boolean(options.attacker) &&
    (getCardCapabilities(options.attacker!.card).nameLower.includes('bluum erkis') ||
      /would break one of your opponent's shields, your opponent shows that shield to you instead/i.test(
        options.attacker!.card.rulesText || ''
      ));

  if (isBluumErkisAttacker && options.attacker) {
    let curState: GameState = {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...attackerPlayerState,
          shieldsBrokenThisTurn: updatedBrokenList,
          actualShieldsBrokenCountThisTurn: nextActualBrokenCount,
          tempShieldsBrokenByAttacker: nextBrokenByAttacker
        },
        [opponent]: {
          ...defendingPlayer,
          shields: nextShields
        }
      },
      actionLog: [
        ...(state.actionLog || []),
        `${options.attacker.card.name} revealed ${shieldsToBreak.length} shield(s) of ${opponent}: ${shieldsToBreak
          .map((s) => s.card.name)
          .join(', ')}.`
      ]
    };

    const stCreatureShields: ShieldInstance[] = [];
    for (const s of shieldsToBreak) {
      if (s.card.type === 'Spell' && s.card.isShieldTrigger) {
        const curAttState = curState.players[player];
        const curOppState = curState.players[opponent];
        const spellLockReason = getSpellCastRestrictionReason(
          s.card,
          curAttState.battleZone,
          curOppState.battleZone
        );
        if (spellLockReason) {
          curState = {
            ...curState,
            players: {
              ...curState.players,
              [opponent]: {
                ...curOppState,
                hand: [...curOppState.hand, { instanceId: s.id, card: s.card, owner: opponent }]
              }
            },
            actionLog: [
              ...curState.actionLog,
              `${spellLockReason} (${s.card.name} could not be cast by ${options.attacker.card.name}; returned to ${opponent}'s hand.)`
            ]
          };
          continue;
        }

        const beforeCast = incrementSpellsCastCount(
          {
            ...curState,
            actionLog: [
              ...curState.actionLog,
              `${player} cast ${opponent}'s Shield Trigger spell ${s.card.name} for no cost via ${options.attacker.card.name}!`
            ]
          },
          player
        );
        const watchers = collectSpellCastWatcherBuffs(beforeCast, player);
        const afterEffect = shieldBreakFreeCastHook
          ? shieldBreakFreeCastHook(beforeCast, player, s.card)
          : beforeCast;
        const postOpp = afterEffect.players[opponent];
        curState = commitOrDeferSpellWatcherBuffs(
          {
            ...afterEffect,
            players: {
              ...afterEffect.players,
              [opponent]: {
                ...postOpp,
                graveyard: [...postOpp.graveyard, { instanceId: s.id, card: s.card, owner: opponent }]
              }
            }
          },
          watchers
        );
      } else {
        const postOpp = curState.players[opponent];
        curState = {
          ...curState,
          players: {
            ...curState.players,
            [opponent]: {
              ...postOpp,
              hand: [...postOpp.hand, { instanceId: s.id, card: s.card, owner: opponent }]
            }
          }
        };
        if (s.card.isShieldTrigger && s.card.type.includes('Creature')) {
          stCreatureShields.push(s);
        }
      }
    }

    if (!options.suppressTriggers && stCreatureShields.length > 0) {
      curState = enqueueShieldTriggerCheck(
        curState,
        opponent,
        stCreatureShields,
        options.attacker.instanceId
      );
    }
    return curState;
  }

  // Check Shield Burn replacement (Bolmeteus Steel Dragon / Death Phoenix)
  if (options.attacker && hasShieldBurnReplacement(options.attacker)) {
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...attackerPlayerState,
          shieldsBrokenThisTurn: updatedBrokenList
        },
        [opponent]: {
          ...defendingPlayer,
          shields: nextShields,
          graveyard: [...defendingPlayer.graveyard, ...brokenCards]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${options.attacker.card.name} burned ${shieldsToBreak.length} shield(s) into the graveyard: ${shieldsToBreak
          .map((s) => s.card.name)
          .join(', ')}.`
      ]
    };
  }

  const nextHand = [...(defendingPlayer.hand || []), ...brokenCards];

  const stateWithBrokenShields: GameState = {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...attackerPlayerState,
        shieldsBrokenThisTurn: updatedBrokenList,
        actualShieldsBrokenCountThisTurn: nextActualBrokenCount,
        tempShieldsBrokenByAttacker: nextBrokenByAttacker
      },
      [opponent]: {
        ...defendingPlayer,
        shields: nextShields,
        hand: nextHand
      }
    },
    actionLog: [
      ...(state.actionLog || []),
      options.attacker
        ? shieldsToBreak.every((s) => Boolean(s.isFaceUp))
          ? `${options.attacker.card.name} broke ${shieldsToBreak.length} shield(s): ${shieldsToBreak
              .map((s) => s.card.name)
              .join(', ')}.`
          : `${options.attacker.card.name} broke ${shieldsToBreak.length} shield(s) of ${opponent}.`
        : `${player} broke ${shieldsToBreak.length} shield(s) of ${opponent}.`
    ]
  };

  if (options.suppressTriggers) {
    return stateWithBrokenShields;
  }

  return enqueueShieldTriggerCheck(
    stateWithBrokenShields,
    opponent,
    shieldsToBreak,
    options.attacker?.instanceId
  );
}

/**
 * Shared Shield Trigger eligibility + queuing helper used by both `breakOpponentShields` (including Bluum Erkis)
 * and `moveOwnShieldsToHand` (Benzo, Uliya, Necrodragon Bryzenaga):
 * - Enforces Cryptic Totem (while tapped by opponent), Fu Reil, Gigabolver, and Alcadeias restrictions.
 * - Preserves `brokenByInstanceId` for Pokolul watcher attribution.
 */
function enqueueShieldTriggerCheck(
  state: GameState,
  shieldOwner: PlayerId,
  candidateShields: ShieldInstance[],
  brokenByInstanceId?: string
): GameState {
  const opp = getOpponentId(shieldOwner);
  const ownerState = state.players[shieldOwner];
  const oppState = state.players[opp];

  const hasTappedCrypticTotem = (oppState.battleZone || []).some(
    (c) => c.isTapped && getCardCapabilities(c.card).nameLower.includes('cryptic totem')
  );
  if (hasTappedCrypticTotem) {
    if (candidateShields.some((s) => s.card.isShieldTrigger)) {
      return {
        ...state,
        actionLog: [
          ...state.actionLog,
          `Cryptic Totem prevented ${shieldOwner} from using Shield Triggers!`
        ]
      };
    }
    return state;
  }

  const allBZ = [...(oppState.battleZone || []), ...(ownerState.battleZone || [])];
  const blockDarknessST = allBZ.some((c) => getCardCapabilities(c.card).nameLower.includes('fu reil'));
  const blockLightST = allBZ.some((c) => getCardCapabilities(c.card).nameLower.includes('gigabolver'));
  const alcadeiasBlockedNames: string[] = [];

  const triggerShields = candidateShields.filter((s) => {
    if (!s.card.isShieldTrigger) return false;
    const civs = getCardCivilizations(s.card);
    if (blockDarknessST && civs.includes('Darkness')) return false;
    if (blockLightST && civs.includes('Light')) return false;
    if (
      getSpellCastRestrictionReason(
        s.card,
        ownerState.battleZone,
        oppState.battleZone
      )
    ) {
      alcadeiasBlockedNames.push(s.card.name);
      return false;
    }
    return true;
  });

  if (alcadeiasBlockedNames.length > 0 && triggerShields.length === 0) {
    return {
      ...state,
      actionLog: [
        ...state.actionLog,
        `Alcadeias, Lord of Spirits prevented ${alcadeiasBlockedNames.length} non-Light Shield Trigger spell(s).`
      ]
    };
  }

  if (triggerShields.length === 0) {
    return state;
  }

  const newTriggers = triggerShields.map((s) => ({
    shieldId: s.id,
    card: s.card,
    ...(brokenByInstanceId ? { brokenByInstanceId } : {})
  }));
  const newShieldCards: CardInstance[] = triggerShields.map((s) => ({
    instanceId: s.id,
    card: s.card,
    owner: shieldOwner
  }));

  const existing = state.pendingInteraction;
  if (
    existing &&
    (existing.type === 'SHIELD_TRIGGER_RESOLUTION' || existing.type === 'SHIELD_TRIGGER_CHOICE') &&
    existing.player === shieldOwner
  ) {
    return {
      ...state,
      pendingInteraction: {
        ...existing,
        shieldCards: [...existing.shieldCards, ...newShieldCards],
        triggers: [...(existing.triggers || []), ...newTriggers]
      },
      actionLog: [
        ...state.actionLog,
        `${triggerShields.length} Shield Trigger(s) added to ${shieldOwner}'s trigger queue.`
      ]
    };
  }

  return enqueueInteraction(state, {
    type: 'SHIELD_TRIGGER_RESOLUTION',
    player: shieldOwner,
    shieldCards: newShieldCards,
    triggers: newTriggers
  });
}

/**
 * Searches the player's deck for a matching card and moves it to destination (`hand` | `manaZone` | `shields`),
 * optionally shuffling afterwards (default true unless specified).
 */
export function searchDeckForCard(
  state: GameState,
  player: PlayerId,
  filterFn: (c: CardDefinition) => boolean,
  destination: 'hand' | 'manaZone' | 'shields',
  options?: {
    shuffleAfter?: boolean;
    specificInstanceId?: string;
    preferHighestPower?: boolean;
  }
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const playerState = state.players[player];
  let cardIndex = -1;

  if (options?.specificInstanceId) {
    cardIndex = playerState.deck.findIndex(
      (ci) => ci.instanceId === options.specificInstanceId && filterFn(ci.card)
    );
  }

  if (cardIndex === -1 && options?.preferHighestPower) {
    const matches = playerState.deck
      .map((ci, idx) => ({ ci, idx }))
      .filter((x) => filterFn(x.ci.card));
    if (matches.length > 0) {
      matches.sort((a, b) => (b.ci.card.power ?? 0) - (a.ci.card.power ?? 0));
      cardIndex = matches[0].idx;
    }
  }

  if (cardIndex === -1) {
    cardIndex = playerState.deck.findIndex((ci) => filterFn(ci.card));
  }

  if (cardIndex === -1) {
    const shuffledDeck =
      options?.shuffleAfter && playerState.deck.length > 1
        ? shuffleCards(playerState.deck)
        : playerState.deck;
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...playerState,
          deck: shuffledDeck
        }
      },
      actionLog: [
        ...state.actionLog,
        `${player} searched deck but found no matching card.`
      ]
    };
  }

  const targetCard = playerState.deck[cardIndex];
  const remainingDeck = playerState.deck.filter((_, idx) => idx !== cardIndex);
  const nextDeck =
    options?.shuffleAfter && remainingDeck.length > 1
      ? shuffleCards(remainingDeck)
      : remainingDeck;

  if (destination === 'hand') {
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...playerState,
          deck: nextDeck,
          hand: [...playerState.hand, targetCard]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${player} searched deck and put ${targetCard.card.name} into hand.`
      ]
    };
  }

  if (destination === 'manaZone') {
    const manaCard = toManaCard(targetCard);
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...playerState,
          deck: nextDeck,
          manaZone: [...playerState.manaZone, manaCard]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${player} searched deck and put ${targetCard.card.name} into mana zone.`
      ]
    };
  }

  const shieldId = makeShieldId(player, playerState.shields.length);
  const shield: ShieldInstance = {
    id: shieldId,
    shieldId,
    card: targetCard.card,
    isBroken: false
  };

  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        deck: nextDeck,
        shields: [...playerState.shields, shield]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${player} searched deck and added ${targetCard.card.name} to shields.`
    ]
  };
}

/**
 * Shuffles `player`'s deck in-state and appends an optional log line.
 */
export function shuffleDeckForPlayer(
  state: GameState,
  player: PlayerId,
  reasonLog?: string
): GameState {
  const playerState = state.players[player];
  const nextDeck =
    playerState.deck.length > 1 ? shuffleCards(playerState.deck) : playerState.deck;
  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        deck: nextDeck
      }
    },
    ...(reasonLog ? { actionLog: [...(state.actionLog || []), reasonLog] } : {})
  };
}

/**
 * Shared deck-search helper: opens interactive `DECK_SEARCH` prompt for human player when matches exist,
 * shuffles even on zero matches, or executes `searchDeckForCard` synchronously for AI / headless / explicit targets.
 */
export function promptOrSearchDeckForCard(
  state: GameState,
  player: PlayerId,
  sourceCardName: string,
  filterDescription: string,
  filterFn: (c: CardDefinition) => boolean,
  destination: 'hand' | 'manaZone' | 'battleZone',
  options?: {
    targets?: string[];
    preferHighestPower?: boolean;
    interactiveWhenUnset?: boolean;
  }
): GameState {
  if (Boolean(state.winner)) return state;
  const targets = options?.targets;
  const isInteractive = options?.interactiveWhenUnset
    ? state.interactiveHuman !== false
    : Boolean(state.interactiveHuman);
  if (player === 'player' && isInteractive && (!targets || targets.length === 0)) {
    const validIds = state.players.player.deck
      .filter((ci) => filterFn(ci.card))
      .map((ci) => ci.instanceId);
    if (validIds.length === 0) {
      return shuffleDeckForPlayer(
        state,
        player,
        `${player} searched deck (${sourceCardName}) but found no matching card.`
      );
    }
    return enqueueInteraction(state, {
      type: 'DECK_SEARCH',
      player: 'player',
      sourceCardName,
      filterDescription,
      validCardInstanceIds: validIds,
      destination
    });
  }
  const resolvedDest = destination === 'battleZone' ? 'hand' : destination;
  return searchDeckForCard(state, player, filterFn, resolvedDest, {
    shuffleAfter: true,
    specificInstanceId: targets?.[0],
    preferHighestPower: options?.preferHighestPower
  });
}

/**
 * Moves selected mana cards of `targetPlayer` to their graveyard,
 * triggering Snork La, Shrine Guardian when caused by an opponent's card.
 */
export function moveManaCardsToGraveyard(
  state: GameState,
  targetPlayer: PlayerId,
  manaInstanceIds: string[],
  options?: {
    causedByPlayer?: PlayerId;
    sourceCardId?: string;
    sourceCardName?: string;
    reasonLog?: string;
  }
): GameState {
  if (Boolean(state.winner) || manaInstanceIds.length === 0) return state;
  const pState = state.players[targetPlayer];
  const idSet = new Set(manaInstanceIds);
  const lostCards = pState.manaZone.filter((m) => idSet.has(m.instanceId));
  if (lostCards.length === 0) return state;

  let nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [targetPlayer]: {
        ...pState,
        manaZone: pState.manaZone.filter((m) => !idSet.has(m.instanceId)),
        graveyard: [
          ...pState.graveyard,
          ...lostCards.map((m) => ({
            instanceId: m.instanceId,
            card: m.card,
            owner: targetPlayer
          }))
        ]
      }
    },
    actionLog: [
      ...(state.actionLog || []),
      options?.reasonLog ||
        `${targetPlayer} put ${lostCards.map((m) => m.card.name).join(', ')} from mana zone into graveyard${
          options?.sourceCardName ? ` (${options.sourceCardName})` : ''
        }.`
    ]
  };

  if (options?.causedByPlayer && options.causedByPlayer !== targetPlayer) {
    const snork = nextState.players[targetPlayer].battleZone.find((c) => {
      const caps = getCardCapabilities(c.card);
      const r = c.card.rulesText || '';
      return (
        caps.nameLower.includes('snork la') ||
        /put into your graveyard from your mana zone by your opponent/i.test(r)
      );
    });
    if (snork) {
      const movedIds = lostCards.map((m) => m.instanceId);
      if (targetPlayer === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: snork.card.id,
          sourceInstanceId: snork.instanceId,
          abilityName: snork.card.name,
          effectType: 'SNORK_LA_RETURN',
          returnedManaIds: movedIds,
          prompt: `${snork.card.name}: Return ${lostCards
            .map((m) => m.card.name)
            .join(', ')} from your graveyard back into your mana zone?`
        });
      } else {
        const curState = nextState.players[targetPlayer];
        const moveBackSet = new Set(movedIds);
        const returned = curState.graveyard.filter((g) => moveBackSet.has(g.instanceId));
        if (returned.length > 0) {
          nextState = {
            ...nextState,
            players: {
              ...nextState.players,
              [targetPlayer]: {
                ...curState,
                graveyard: curState.graveyard.filter((g) => !moveBackSet.has(g.instanceId)),
                manaZone: [...curState.manaZone, ...returned.map((g) => toManaCard(g))]
              }
            },
            actionLog: [
              ...nextState.actionLog,
              `${snork.card.name}: returned ${returned
                .map((g) => g.card.name)
                .join(', ')} back into ${targetPlayer}'s mana zone.`
            ]
          };
        }
      }
    }
  }

  return nextState;
}

/**
 * Searches the player's graveyard for the matching card and salvages it to `hand`, `battleZone`, or `manaZone`.
 */
export function salvageFromGraveyard(
  state: GameState,
  player: PlayerId,
  filterFn: (c: CardDefinition) => boolean,
  destination: 'hand' | 'battleZone' | 'manaZone',
  options?: {
    specificInstanceId?: string;
    pickMostRecent?: boolean;
    excludeInstanceIds?: string[];
  }
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const playerState = state.players[player];
  const excludeSet = options?.excludeInstanceIds ? new Set(options.excludeInstanceIds) : null;
  const isEligible = (ci: CardInstance) => !excludeSet?.has(ci.instanceId) && filterFn(ci.card);
  let cardIndex = -1;

  if (options?.specificInstanceId) {
    cardIndex = playerState.graveyard.findIndex(
      (ci) => ci.instanceId === options.specificInstanceId && isEligible(ci)
    );
  }

  if (cardIndex === -1 && options?.pickMostRecent) {
    for (let i = playerState.graveyard.length - 1; i >= 0; i--) {
      if (isEligible(playerState.graveyard[i])) {
        cardIndex = i;
        break;
      }
    }
  }

  if (cardIndex === -1) {
    cardIndex = playerState.graveyard.findIndex((ci) => isEligible(ci));
  }

  if (cardIndex === -1) {
    return {
      ...state,
      actionLog: [
        ...state.actionLog,
        `${player} searched graveyard but found no matching card.`
      ]
    };
  }

  const targetCard = playerState.graveyard[cardIndex];
  const nextGraveyard = playerState.graveyard.filter((_, idx) => idx !== cardIndex);

  if (destination === 'hand') {
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...playerState,
          graveyard: nextGraveyard,
          hand: [...playerState.hand, targetCard]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${player} salvaged ${targetCard.card.name} from graveyard to hand.`
      ]
    };
  }

  if (destination === 'manaZone') {
    const manaCard = toManaCard(targetCard);
    return {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...playerState,
          graveyard: nextGraveyard,
          manaZone: [...playerState.manaZone, manaCard]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${player} put ${targetCard.card.name} from graveyard into mana zone.`
      ]
    };
  }

  const creature: CreatureInstance = {
    instanceId: targetCard.instanceId,
    card: targetCard.card,
    owner: player,
    isTapped: false,
    summonedTurn: state.turn,
    powerModifier: 0
  };

  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        graveyard: nextGraveyard,
        battleZone: [...playerState.battleZone, creature]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${player} salvaged ${targetCard.card.name} from graveyard to battle zone.`
    ]
  };
}

/**
 * Moves 1 of `owner`'s unbroken shields directly to their graveyard (no Shield Trigger).
 * Shared by self-shield-burn triggers (General Dark Fiend, Galbazeek, Steam Rumbler Kain, Bruiser Dragon)
 * and self-shield-burn spells (Volcanic Arrows, Searing Wave, Snake Attack).
 */
export function sendOwnShieldToGraveyard(
  state: GameState,
  owner: PlayerId,
  sourceCard: CardDefinition,
  targetShieldIds?: string[]
): GameState {
  const playerState = state.players[owner];
  const unbroken = playerState.shields.filter((s) => !s.isBroken);
  if (unbroken.length === 0) {
    return {
      ...state,
      actionLog: [
        ...(state.actionLog || []),
        `${sourceCard.name}: ${owner} has no shields to put into graveyard.`
      ]
    };
  }

  const explicitShield =
    targetShieldIds && targetShieldIds.length > 0
      ? unbroken.find(
          (s) =>
            targetShieldIds.includes(s.id) ||
            (Boolean(s.shieldId) && targetShieldIds.includes(s.shieldId!))
        )
      : undefined;

  if (owner === 'player' && state.interactiveHuman && unbroken.length > 1 && !explicitShield) {
    const shieldOpts = buildZoneOptions(state, 'player', ['shields'], undefined, { hideCards: true });
    if (shieldOpts.length > 0) {
      return enqueueInteraction(state, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: sourceCard.id,
        sourceCardName: sourceCard.name,
        actionKind: 'PLAYER_SHIELD_TO_GY',
        prompt: `${sourceCard.name}: Choose 1 of your shields to put into your graveyard.`,
        options: shieldOpts,
        minSelections: 1,
        maxSelections: 1
      });
    }
  }

  const lostShield = explicitShield || unbroken[0];
  return {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...playerState,
        shields: playerState.shields.filter((s) => s.id !== lostShield.id),
        graveyard: [
          ...(playerState.graveyard || []),
          { instanceId: lostShield.id, card: lostShield.card, owner }
        ]
      }
    },
    actionLog: [
      ...(state.actionLog || []),
      `${owner} put a shield (${lostShield.card.name}) into graveyard (${sourceCard.name}; no Shield Trigger).`
    ]
  };
}

/**
 * Moves selected unbroken shields of `owner` into their hand, either allowing Shield Triggers
 * (Benzo, Uliya, Necrodragon Bryzenaga) or suppressing them (Baraga, Gigabuster, Ashura Fang, Ghastly Drain, Trenchdive Shark).
 */
export function moveOwnShieldsToHand(
  state: GameState,
  owner: PlayerId,
  shieldIds: string[],
  allowShieldTrigger: boolean,
  sourceCardName: string
): GameState {
  if (shieldIds.length === 0) return state;
  const pState = state.players[owner];
  const pickedSet = new Set(shieldIds);
  const movedShields = pState.shields.filter((s) => !s.isBroken && pickedSet.has(s.id));
  if (movedShields.length === 0) return state;

  const movedCards: CardInstance[] = movedShields.map((s) => ({
    instanceId: s.id,
    card: s.card,
    owner
  }));

  let nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...pState,
        shields: pState.shields.filter((s) => !pickedSet.has(s.id)),
        hand: [...pState.hand, ...movedCards]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${owner} put ${movedShields.length} shield(s) into hand (${sourceCardName}${allowShieldTrigger ? '' : '; no Shield Trigger'}).`
    ]
  };

  if (allowShieldTrigger) {
    nextState = enqueueShieldTriggerCheck(nextState, owner, movedShields);
  }

  return nextState;
}

registerSpellWatcherDiscardHook((state, targetPlayer, indices, reason) =>
  discardHandCardsByIndices(state, targetPlayer, indices, reason)
);
registerSpellWatcherManaToGyHook((state, targetPlayer, manaIds, options) =>
  moveManaCardsToGraveyard(state, targetPlayer, manaIds, options)
);
