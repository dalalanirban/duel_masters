import type { GameState, PlayerId } from './types.ts';
import { getCardCapabilities, getOpponentId } from './cardUtils.ts';
import { canCreatureAttack, getCreatureEffectivePower } from './continuous.ts';
import { destroyCreature, drawCards } from './zones.ts';
import { autoResolveAiSilentSkillsDetailed, hasSilentSkill } from './advancedMechanics.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';
import { triggerEndTurn } from './triggers.ts';

/**
 * Triggers Evil Incarnate ("At the start of each player's turn, that player chooses one of his creatures and destroys it.")
 * for every Evil Incarnate in either battle zone when `activeId` begins their turn.
 */
function resolveStartOfTurnEvilIncarnate(state: GameState, activeId: PlayerId): GameState {
  const evilIncarnates = [...state.players.player.battleZone, ...state.players.opponent.battleZone].filter((c) => {
    const caps = getCardCapabilities(c.card);
    return (
      caps.nameLower.includes('evil incarnate') ||
      /at the start of each player's turn,\s*that player chooses one of his creatures and destroys it/i.test(
        c.card.rulesText || ''
      )
    );
  });
  if (evilIncarnates.length === 0) return state;

  let nextState = state;
  const oppId = getOpponentId(activeId);
  for (const ei of evilIncarnates) {
    const activeBZ = nextState.players[activeId].battleZone;
    if (activeBZ.length === 0) break;

    if (activeId === 'player' && nextState.interactiveHuman) {
      nextState = enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: ei.card.id,
        sourceCardName: ei.card.name,
        actionKind: 'PLAYER_SACRIFICE_BZ',
        prompt: `${ei.card.name}: Choose 1 of your creatures to destroy.`,
        options: buildZoneOptions(nextState, 'player', ['battleZone']),
        minSelections: 1,
        maxSelections: 1
      });
    } else {
      const weakest = [...activeBZ].sort(
        (a, b) =>
          getCreatureEffectivePower(
            a,
            false,
            nextState.players[activeId],
            nextState.players[oppId],
            false,
            nextState
          ) -
          getCreatureEffectivePower(
            b,
            false,
            nextState.players[activeId],
            nextState.players[oppId],
            false,
            nextState
          )
      )[0];
      if (weakest) {
        nextState = destroyCreature(nextState, weakest.instanceId);
        nextState = {
          ...nextState,
          actionLog: [
            ...nextState.actionLog,
            `${ei.card.name}: ${activeId} chose and destroyed ${weakest.card.name}.`
          ]
        };
      }
    }
  }
  return nextState;
}

function performStartTurnUntapAndDraw(
  preState: GameState,
  keptTappedIds: Set<string>
): GameState {
  const activeId = preState.activePlayer;
  const opponentId: PlayerId = getOpponentId(activeId);
  const curActivePlayer = preState.players[activeId];

  // Check Terradragon Cusdalf ("You can't untap the cards in your mana zone at the start of each of your turns.")
  const hasCusdalf = curActivePlayer.battleZone.some((c) =>
    getCardCapabilities(c.card).nameLower.includes('cusdalf')
  );
  // Check Warped Lunatron ("Creatures in the battle zone don't untap at the start of each player's turn.")
  const hasWarpedLunatron = [
    ...preState.players.player.battleZone,
    ...preState.players.opponent.battleZone
  ].some((c) => getCardCapabilities(c.card).nameLower.includes('warped lunatron'));

  const untappedManaZone = curActivePlayer.manaZone.map((card) =>
    hasCusdalf
      ? { ...card, isStaged: false, isSpent: card.isTapped ? (card.isSpent ?? true) : false }
      : { ...card, isTapped: false, isSpent: false, isStaged: false }
  );

  const untappedBattleZone = curActivePlayer.battleZone.map((creature) => {
    if (keptTappedIds.has(creature.instanceId) || hasWarpedLunatron) {
      return creature;
    }
    return {
      ...creature,
      isTapped: false
    };
  });

  let newPlayerState = {
    ...curActivePlayer,
    manaZone: untappedManaZone,
    battleZone: untappedBattleZone,
    manaChargedThisTurn: false,
    spellsCastThisTurn: 0,
    cardsDrawnThisTurn: 0
  };

  const actionLogs = [...preState.actionLog];
  if (hasCusdalf) {
    actionLogs.push(
      `Turn ${preState.turn}: Terradragon Cusdalf prevented ${activeId}'s mana zone from untapping.`
    );
  } else {
    actionLogs.push(`Turn ${preState.turn}: Start of ${activeId}'s turn. Untapped cards cleanly.`);
  }
  if (hasWarpedLunatron) {
    actionLogs.push(`Warped Lunatron prevented battle zone creatures from untapping.`);
  }

  // 2. Draw step (respecting startingPlayer on Turn 1)
  const startingPlayer = preState.startingPlayer || 'player';
  const isTurn1StartingPlayer = preState.turn === 1 && activeId === startingPlayer;

  if (isTurn1StartingPlayer) {
    actionLogs.push(`Turn 1: ${activeId} skips the draw step.`);
  } else {
    if (newPlayerState.deck.length === 0) {
      actionLogs.push(
        `${activeId} cannot draw from an empty deck! ${opponentId} wins the duel by deck-out.`
      );
      return {
        ...preState,
        phase: 'DRAW',
        winner: opponentId,
        pendingKeptSilentIds: undefined,
        players: {
          ...preState.players,
          [activeId]: newPlayerState
        },
        actionLog: actionLogs
      };
    }

    const [drawnCard, ...remainingDeck] = newPlayerState.deck;
    newPlayerState = {
      ...newPlayerState,
      deck: remainingDeck,
      hand: [...newPlayerState.hand, drawnCard],
      cardsDrawnThisTurn: (newPlayerState.cardsDrawnThisTurn || 0) + 1
    };
    actionLogs.push(`${activeId} drew a card.`);
  }

  // 3. Advance to MANA_CHARGE phase (always spreading preState so Silent Skill changes persist!)
  actionLogs.push(`${activeId} entered MANA_CHARGE phase.`);

  const postState: GameState = {
    ...preState,
    phase: 'MANA_CHARGE',
    pendingKeptSilentIds: undefined,
    players: {
      ...preState.players,
      [activeId]: newPlayerState
    },
    actionLog: actionLogs
  };
  const afterEvilState = resolveStartOfTurnEvilIncarnate(postState, activeId);
  return resolveStartOfTurnDrawAndUntapWatchers(
    afterEvilState,
    activeId,
    !isTurn1StartingPlayer,
    hasWarpedLunatron
  );
}

/**
 * Resolves start-of-turn watchers after untap & draw:
 * - Cosmic Nebula: whenever you draw the card at the start of your turn, may draw an extra card (skipped on Turn 1 starting player).
 * - Wingeye Moth: at the start of your turn, if this creature has more power than each opponent creature in BZ, draw 1.
 * - Warped Lunatron: allows active human player to tap 2 mana cards per creature they wish to untap.
 */
function resolveStartOfTurnDrawAndUntapWatchers(
  state: GameState,
  activeId: PlayerId,
  didNormalTurnDraw: boolean,
  hasWarpedLunatron: boolean
): GameState {
  if (Boolean(state.winner)) return state;
  let nextState = state;
  const oppId = getOpponentId(activeId);

  // 1 & 2. Start-of-turn draw step triggers (Cosmic Nebula, Wingeye Moth) - skipped on Turn 1 starting player
  if (didNormalTurnDraw) {
    const nebulas = nextState.players[activeId].battleZone.filter((c) => {
      const caps = getCardCapabilities(c.card);
      const r = c.card.rulesText || '';
      return (
        caps.nameLower.includes('cosmic nebula') ||
        /whenever you draw the card at the start of your turn,\s*you may draw an extra card/i.test(r)
      );
    });
    for (const neb of nebulas) {
      if (activeId === 'player' && nextState.interactiveHuman && nextState.players[activeId].deck.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: neb.card.id,
          sourceInstanceId: neb.instanceId,
          abilityName: neb.card.name,
          effectType: 'DRAW',
          drawCount: 1,
          prompt: `${neb.card.name}: Draw an extra card?`
        });
      } else {
        nextState = drawCards(nextState, activeId, 1);
      }
    }

    // 2. Wingeye Moth: if ONE of your creatures in BZ has higher power than each opponent creature -> you may draw 1
    const moths = nextState.players[activeId].battleZone.filter((c) => {
      const caps = getCardCapabilities(c.card);
      const r = c.card.rulesText || '';
      return (
        caps.nameLower.includes('wingeye moth') ||
        /whenever you(?:r)? draw the card at the start of your turn,\s*if one of your creatures.*higher power/i.test(
          r
        )
      );
    });
    for (const moth of moths) {
      const pNow = nextState.players[activeId];
      const oNow = nextState.players[oppId];
      const anyStrongerThanAll = pNow.battleZone.some((fc) => {
        const fcPower = getCreatureEffectivePower(fc, false, pNow, oNow, false, nextState);
        return oNow.battleZone.every(
          (oc) => fcPower > getCreatureEffectivePower(oc, false, oNow, pNow, true, nextState)
        );
      });
      if (anyStrongerThanAll && pNow.deck.length > 0) {
        if (activeId === 'player' && nextState.interactiveHuman) {
          nextState = enqueueInteraction(nextState, {
            type: 'OPTIONAL_CHOICE',
            player: 'player',
            sourceCardId: moth.card.id,
            sourceInstanceId: moth.instanceId,
            abilityName: moth.card.name,
            effectType: 'DRAW',
            drawCount: 1,
            prompt: `${moth.card.name}: One of your creatures has higher power than each opponent creature. Draw an extra card?`
          });
        } else {
          nextState = drawCards(nextState, activeId, 1);
        }
      }
    }
  }

  // 3. Warped Lunatron: at the start of each player's turn, may untap any number of BZ creatures by tapping 2 mana each
  if (hasWarpedLunatron) {
    const curS = nextState.players[activeId];
    const tappedBZ = curS.battleZone.filter((c) => c.isTapped);
    const untappedMana = curS.manaZone.filter((m) => !m.isTapped);
    const maxUntaps = Math.min(tappedBZ.length, Math.floor(untappedMana.length / 2));
    if (maxUntaps > 0 && activeId === 'player' && nextState.interactiveHuman) {
      nextState = enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: 'warped-lunatron',
        sourceCardName: 'Warped Lunatron',
        actionKind: 'WARPED_LUNATRON_TAP_MANA',
        prompt: `Warped Lunatron: Tap pairs of untapped mana cards (2 per creature, up to ${
          maxUntaps * 2
        }) to untap that many of your battle zone creatures.`,
        options: buildZoneOptions(nextState, 'player', ['manaZone'], (o) => !o.isTapped),
        minSelections: 0,
        maxSelections: maxUntaps * 2
      });
    } else if (maxUntaps > 0 && activeId === 'opponent') {
      // AI heuristic: tap pairs of untapped mana cards to untap highest-power tapped battle zone creatures
      const manaToTapIds = new Set(untappedMana.slice(0, maxUntaps * 2).map((m) => m.instanceId));
      const oppNow = nextState.players[oppId];
      const toUntapIds = new Set(
        [...tappedBZ]
          .sort(
            (a, b) =>
              getCreatureEffectivePower(b, false, curS, oppNow, false, nextState) -
              getCreatureEffectivePower(a, false, curS, oppNow, false, nextState)
          )
          .slice(0, maxUntaps)
          .map((c) => c.instanceId)
      );
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [activeId]: {
            ...curS,
            manaZone: curS.manaZone.map((m) =>
              manaToTapIds.has(m.instanceId) ? { ...m, isTapped: true } : m
            ),
            battleZone: curS.battleZone.map((c) =>
              toUntapIds.has(c.instanceId) ? { ...c, isTapped: false } : c
            )
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `Warped Lunatron: ${activeId} tapped ${manaToTapIds.size} mana card(s) to untap ${toUntapIds.size} creature(s).`
        ]
      };
    }
  }

  // 4. Spinal Parasite (DM10-057): At the start of each of opponent's turns, opponent chooses 1 creature that can attack ("attacks if able")
  const spinalParasites = nextState.players[oppId].battleZone.filter((c) => {
    const caps = getCardCapabilities(c.card);
    return (
      caps.nameLower.includes('spinal parasite') ||
      /at the start of each of your opponent's turns,\s*your opponent chooses one of his creatures/i.test(
        c.card.rulesText || ''
      )
    );
  });
  for (const sp of spinalParasites) {
    const curS = nextState.players[activeId];
    const oppNow = nextState.players[oppId];
    const readyAttackers = curS.battleZone.filter(
      (c) => canCreatureAttack(nextState, c, undefined, activeId).valid
    );
    if (readyAttackers.length === 0) break;
    if (activeId === 'player' && nextState.interactiveHuman) {
      const validIds = new Set(readyAttackers.map((c) => c.instanceId));
      nextState = enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: sp.card.id,
        sourceCardName: sp.card.name,
        actionKind: 'SPINAL_PARASITE_CHOOSE_ATTACKER',
        prompt: `${sp.card.name}: Choose 1 of your creatures that can attack. This turn, it attacks if able.`,
        options: buildZoneOptions(nextState, 'player', ['battleZone'], (o) => validIds.has(o.instanceId)),
        minSelections: 1,
        maxSelections: 1
      });
    } else {
      const chosen = [...readyAttackers].sort(
        (a, b) =>
          getCreatureEffectivePower(b, false, curS, oppNow, false, nextState) -
          getCreatureEffectivePower(a, false, curS, oppNow, false, nextState)
      )[0];
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [activeId]: {
            ...curS,
            battleZone: curS.battleZone.map((c) =>
              c.instanceId === chosen.instanceId ? { ...c, tempAttacksIfAble: true } : c
            )
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `${sp.card.name}: ${chosen.card.name} must attack this turn if able.`
        ]
      };
    }
  }

  return nextState;
}

/**
 * Completes the human start-of-turn untap and draw steps after all Silent Skill choices are made.
 */
export function completeHumanSilentSkills(
  state: GameState,
  keptTappedIdsList: string[]
): GameState {
  if (Boolean(state.winner)) return state;
  return performStartTurnUntapAndDraw(state, new Set(keptTappedIdsList));
}

/**
 * Handles the start-of-turn procedure for the active player:
 * 1. Expires any "until the start of your next turn" player modifiers cast by this player on their prior turn.
 * 2. Evaluates AI Silent Skills OR prompts human player for Silent Skill choices before untapping.
 * 3. Untaps mana zone (unless Terradragon Cusdalf blocks it) & BZ creatures (unless kept / Warped Lunatron).
 * 4. Advances to DRAW -> MANA_CHARGE phase.
 */
export function startTurn(state: GameState): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const activeId = state.activePlayer;

  const clearTurnPlayerFlags = (p: GameState['players'][PlayerId]) => ({
    ...p,
    tempForceAllAttacksUntilNextTurn:
      p.tempForceAllAttacksGrantedBy === activeId
        ? undefined
        : p.tempForceAllAttacksGrantedBy
        ? p.tempForceAllAttacksUntilNextTurn
        : undefined,
    tempForceAllAttacksGrantedBy:
      p.tempForceAllAttacksGrantedBy === activeId ? undefined : p.tempForceAllAttacksGrantedBy,
    battleZone: p.battleZone.map((c) =>
      c.tempAttacksIfAbleUntilTurnOf === activeId
        ? { ...c, tempAttacksIfAble: undefined, tempAttacksIfAbleUntilTurnOf: undefined }
        : c
    )
  });

  const activeCleared = clearTurnPlayerFlags(state.players[activeId]);
  const oppId = getOpponentId(activeId);
  const oppCleared = clearTurnPlayerFlags(state.players[oppId]);

  // 0. Clear "until the start of your next turn" modifiers created on this player's previous turn
  let preState: GameState = {
    ...state,
    pendingKeptSilentIds: undefined,
    players: {
      ...state.players,
      [activeId]: {
        ...activeCleared,
        tempAllBlockersUntilNextTurn: undefined,
        tempRaceBlockersUntilNextTurn: undefined,
        tempProtectedFromAttackCivs: undefined,
        tempForceAllAttacksUntilNextTurn: activeCleared.tempForceAllAttacksGrantedBy
          ? activeCleared.tempForceAllAttacksUntilNextTurn
          : undefined
      },
      [oppId]: oppCleared
    }
  };

  // 0b. Evaluate Silent Skills before the untap step
  let keptTappedIds = new Set<string>();
  if (activeId === 'opponent') {
    const silentRes = autoResolveAiSilentSkillsDetailed(preState, activeId);
    preState = silentRes.state;
    keptTappedIds = silentRes.keptTappedIds;
    if (Boolean(preState.winner)) {
      return preState;
    }
  } else if (activeId === 'player' && preState.interactiveHuman) {
    const silentCandidates = preState.players.player.battleZone.filter(
      (c) => c.isTapped && hasSilentSkill(c.card)
    );
    if (silentCandidates.length > 0) {
      const [first, ...rest] = silentCandidates;
      return enqueueInteraction(
        {
          ...preState,
          phase: 'START_OF_TURN',
          pendingKeptSilentIds: []
        },
        {
          type: 'SILENT_SKILL_CHOICE',
          player: 'player',
          creatureInstanceId: first.instanceId,
          card: first.card,
          remainingCreatureIds: rest.map((c) => c.instanceId),
          keptTappedIds: []
        }
      );
    }
  }

  return performStartTurnUntapAndDraw(preState, keptTappedIds);
}

/**
 * Transitions phase from MANA_CHARGE to MAIN phase.
 */
export function passToMainPhase(state: GameState): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  return {
    ...state,
    phase: 'MAIN',
    actionLog: [...state.actionLog, `${state.activePlayer} entered MAIN phase.`]
  };
}

/**
 * Completes the turn handoff and calls `startTurn` for the next player after EOT triggers finish.
 */
export function finalizeEndTurn(afterEotState: GameState): GameState {
  if (Boolean(afterEotState.winner)) {
    return afterEotState;
  }

  const activeId = afterEotState.activePlayer;
  const startingPlayer = afterEotState.startingPlayer || 'player';
  const opponentId = getOpponentId(activeId);

  if (afterEotState.loseAtEndOfTurn === activeId) {
    return {
      ...afterEotState,
      combatState: null,
      pendingInteraction: null,
      pendingTriggerQueue: undefined,
      loseAtEndOfTurn: undefined,
      winner: opponentId,
      actionLog: [
        ...afterEotState.actionLog,
        `${activeId} lost the game at the end of the extra turn (Bombazar, Dragon of Destiny).`
      ]
    };
  }

  const grantedExtraTurn = afterEotState.extraTurnPlayer;
  const nextPlayer: PlayerId = grantedExtraTurn || opponentId;
  const nextTurn =
    grantedExtraTurn
      ? afterEotState.turn + 1
      : nextPlayer === startingPlayer
      ? afterEotState.turn + 1
      : afterEotState.turn;
  const nextLoseAtEnd =
    grantedExtraTurn && afterEotState.pendingBombazarLossFor === grantedExtraTurn
      ? grantedExtraTurn
      : undefined;

  const intermediatePlayers = {
    ...afterEotState.players,
    [activeId]: {
      ...afterEotState.players[activeId],
      shieldsBrokenThisTurn: [],
      spellsCastThisTurn: 0,
      cardsDrawnThisTurn: 0
    },
    [opponentId]: {
      ...afterEotState.players[opponentId],
      shieldsBrokenThisTurn: [],
      spellsCastThisTurn: 0,
      cardsDrawnThisTurn: 0
    }
  };

  const extraTurnLogs = grantedExtraTurn
    ? [`${nextPlayer} takes an extra turn!`]
    : [];

  const intermediateState: GameState = {
    ...afterEotState,
    turn: nextTurn,
    activePlayer: nextPlayer,
    phase: 'END_OF_TURN',
    combatState: null,
    pendingInteraction: null,
    pendingTriggerQueue: undefined,
    extraTurnPlayer: undefined,
    pendingBombazarLossFor: nextLoseAtEnd ? undefined : afterEotState.pendingBombazarLossFor,
    loseAtEndOfTurn: nextLoseAtEnd ?? afterEotState.loseAtEndOfTurn,
    players: intermediatePlayers,
    actionLog: [...afterEotState.actionLog, `${activeId} ended their turn.`, ...extraTurnLogs]
  };

  return startTurn(intermediateState);
}

/**
 * Ends the active player's turn:
 * - Fires all end-of-turn triggers & temporary cleanup via `triggers.triggerEndTurn`.
 * - If an interactive EOT Untap choice was raised for player, defers `finalizeEndTurn` until answered.
 */
export function endTurn(state: GameState): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const activeId = state.activePlayer;
  const afterEotState = triggerEndTurn(state, activeId);
  if (Boolean(afterEotState.winner)) {
    return afterEotState;
  }

  if (
    afterEotState.pendingInteraction?.type === 'OPTIONAL_CHOICE' &&
    afterEotState.pendingInteraction.effectType === 'UNTAP_ALL_EOT'
  ) {
    return {
      ...afterEotState,
      pendingInteraction: {
        ...afterEotState.pendingInteraction,
        followUpAction: { kind: 'COMPLETE_END_TURN' }
      }
    };
  }

  return finalizeEndTurn(afterEotState);
}
