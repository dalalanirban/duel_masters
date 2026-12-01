import type {
  GameState,
  PlayerId,
  CreatureInstance,
  AttackTarget,
  CombatState,
  BlockerChoiceInteraction,
  ShieldTriggerChoiceInteraction,
  PlayerState
} from './types.ts';
import {
  getActiveForcedLureTargets,
  getCardCapabilities,
  getOpponentId,
  isCreatureForcedBlocker,
  isCreatureMandatoryAttacker
} from './cardUtils.ts';
import {
  checkStealth,
  isSurvivor,
  getSurvivorSharedAbilities,
  hasCreatureBlocker,
  hasCreatureSlayer,
  hasCreatureSpeedAttacker,
  isCreatureUnblockable,
  getCreatureBreakerCount,
  calculateContinuousAuraPower,
  getCreatureEffectivePower,
  getSpellCastRestrictionReason,
  canCreatureAttackUntapped,
  canBeBlockedBy,
  canCreatureBeAttackedBy,
  isCreatureSummoningSick,
  canCreatureAttack
} from './continuous.ts';
import {
  addShieldFromDeck,
  breakOpponentShields,
  destroyCreature,
  destroyCreaturesBatch,
  drawCards,
  enforceZeroPowerDestruction
} from './zones.ts';
import { enqueueInteraction } from './interactionHelpers.ts';
import {
  collectSpellCastWatcherBuffs,
  commitOrDeferSpellWatcherBuffs,
  incrementSpellsCastCount
} from './spellWatchers.ts';
import { triggerAttack, triggerBlocked, triggerUnblocked } from './triggers.ts';
import { resolveSpellEffect, isChargerSpell, resolveCreatureCIPEffect } from './spells.ts';

export {
  checkStealth,
  isSurvivor,
  getSurvivorSharedAbilities,
  hasCreatureBlocker,
  hasCreatureSlayer,
  hasCreatureSpeedAttacker,
  isCreatureUnblockable,
  getCreatureBreakerCount,
  calculateContinuousAuraPower,
  getCreatureEffectivePower,
  getSpellCastRestrictionReason,
  canCreatureAttackUntapped,
  canBeBlockedBy,
  canCreatureBeAttackedBy,
  isCreatureSummoningSick,
  canCreatureAttack
};

/**
 * Validates whether the active player can declare an attack with the given creature on target.
 * Delegates all card-specific summoning-sickness, tap, protection, and restriction rules to `continuous.canCreatureAttack`.
 */
export function canDeclareAttack(
  state: GameState,
  attackerId: string,
  target: AttackTarget
): { valid: boolean; reason?: string } {
  if (Boolean(state.winner)) {
    return { valid: false, reason: `Game has already ended. Winner: ${state.winner}` };
  }

  if (state.combatState !== null && state.combatState !== undefined) {
    return { valid: false, reason: 'Combat is already in progress.' };
  }

  if (state.pendingInteraction !== null && state.pendingInteraction !== undefined) {
    return { valid: false, reason: 'A pending interaction must be resolved first.' };
  }

  if (state.phase !== 'MAIN' && state.phase !== 'ATTACK') {
    return { valid: false, reason: `Cannot declare attack during ${state.phase} phase.` };
  }

  const activeId = state.activePlayer;
  const activePlayer = state.players[activeId];
  const attacker = activePlayer.battleZone.find((c) => c.instanceId === attackerId);
  if (!attacker) {
    return { valid: false, reason: `Attacker creature ${attackerId} not found in battle zone.` };
  }

  return canCreatureAttack(state, attacker, target, activeId);
}

/**
 * Checks whether any untapped blocker available to the defending player has a forced-block rule
 * against this attacker (e.g. Storm Wrangler or `blocksIfAble` blockers like Pierr / Belmol).
 */
function hasForcedBlocker(
  state: GameState,
  attackerId: string,
  validBlockerIds: string[]
): boolean {
  if (
    state.pendingInteraction?.type === 'BLOCK_DECLARATION' &&
    state.pendingInteraction.isMandatory &&
    state.pendingInteraction.validBlockerIds.length > 0
  ) {
    return true;
  }
  const defendingId = getOpponentId(state.activePlayer);
  return state.players[defendingId].battleZone.some(
    (b) => validBlockerIds.includes(b.instanceId) && isCreatureForcedBlocker(b, attackerId)
  );
}

/**
 * Shared blocker resolution core used by both automatic 1-blocker forced-blocks and manual `declareBlock`.
 * Taps the chosen blocker (plus any additional forced blockers per multi-forced-blocker rulings),
 * fires `triggerBlocked`, and resolves combat.
 */
function executeDeclaredBlock(
  state: GameState,
  activeId: PlayerId,
  defendingId: PlayerId,
  attacker: CreatureInstance,
  blocker: CreatureInstance,
  extraForcedIds: string[],
  isAutoForced: boolean
): GameState {
  const defendingPlayer = state.players[defendingId];
  const tapIds = new Set<string>([blocker.instanceId, ...extraForcedIds]);
  const updatedBZ = defendingPlayer.battleZone.map((c) =>
    tapIds.has(c.instanceId) ? { ...c, isTapped: true } : c
  );
  const tappedBlocker = updatedBZ.find((c) => c.instanceId === blocker.instanceId)!;

  const extraNames = defendingPlayer.battleZone
    .filter((c) => c.instanceId !== blocker.instanceId && extraForcedIds.includes(c.instanceId))
    .map((c) => c.card.name);

  const logs = [
    ...state.actionLog,
    isAutoForced
      ? `${defendingId} forced-blocked with ${blocker.card.name}.`
      : `${defendingId} blocked with ${blocker.card.name}.`
  ];
  if (extraNames.length > 0) {
    logs.push(`${extraNames.join(', ')} also tapped due to forced-block effect.`);
  }

  const stateWithTappedBlocker: GameState = {
    ...state,
    pendingInteraction: null,
    combatState: {
      attackerId: attacker.instanceId,
      blockerId: blocker.instanceId,
      target: { type: 'creature', instanceId: blocker.instanceId },
      stage: 'BATTLE'
    },
    players: {
      ...state.players,
      [defendingId]: {
        ...defendingPlayer,
        battleZone: updatedBZ
      }
    },
    actionLog: logs
  };

  const stateAfterBlocked = triggerBlocked(
    stateWithTappedBlocker,
    activeId,
    attacker,
    tappedBlocker
  );

  return resolveCombat(stateAfterBlocked);
}

/**
 * Enters either BLOCK stage (auto-blocking immediately when 1 forced blocker exists)
 * or runs on-unblocked triggers and combat resolution.
 */
function continueAfterAttackTriggers(
  stateAfterAttackTrigger: GameState,
  attackerId: string,
  target: AttackTarget
): GameState {
  if (Boolean(stateAfterAttackTrigger.winner)) {
    return { ...stateAfterAttackTrigger, combatState: null };
  }

  const activeId = stateAfterAttackTrigger.activePlayer;
  const defendingId = getOpponentId(activeId);
  const curActivePlayer = stateAfterAttackTrigger.players[activeId];
  const curDefendingPlayer = stateAfterAttackTrigger.players[defendingId];
  const curAttacker = curActivePlayer.battleZone.find((c) => c.instanceId === attackerId);

  // If attacker was destroyed or removed during attack trigger (e.g. Daidalos self-sacrifice), combat ends cleanly
  if (!curAttacker) {
    return {
      ...stateAfterAttackTrigger,
      combatState: null
    };
  }

  // If attack triggers opened a pending interaction (e.g. Aura Pegasus / Daidalos / Bolzard / etc.),
  // hold combat at ATTACK stage so the reducer resumes blocker checks once that interaction clears.
  if (stateAfterAttackTrigger.pendingInteraction) {
    return {
      ...stateAfterAttackTrigger,
      combatState: {
        attackerId,
        target,
        blockerId: null,
        stage: 'ATTACK'
      }
    };
  }

  // Compute per-blocker legal blockers via Single Source of Truth (`canBeBlockedBy`)
  const validBlockers = curDefendingPlayer.battleZone.filter((c) =>
    canBeBlockedBy(curAttacker, c, target, stateAfterAttackTrigger)
  );
  const forcedBlockers = validBlockers.filter((b) => isCreatureForcedBlocker(b, attackerId));

  // 1 legal native forced blocker (`blocksIfAble` e.g. Pierr, Ardent Lunatron, Messa Bahna, Belmol):
  // auto-block immediately with zero modal prompt (Storm Wrangler's tempMustBlockTargetId still flows through BLOCK_DECLARATION)
  if (
    validBlockers.length === 1 &&
    forcedBlockers.length === 1 &&
    getCardCapabilities(forcedBlockers[0].card).blocksIfAble &&
    !forcedBlockers[0].tempMustBlockTargetId
  ) {
    return executeDeclaredBlock(
      stateAfterAttackTrigger,
      activeId,
      defendingId,
      curAttacker,
      forcedBlockers[0],
      [],
      true
    );
  }

  if (validBlockers.length > 0) {
    const isMandatory = forcedBlockers.length > 0;
    const combatState: CombatState = {
      attackerId,
      target,
      blockerId: null,
      stage: 'BLOCK'
    };

    const pendingInteraction: BlockerChoiceInteraction = {
      type: 'BLOCK_DECLARATION',
      defendingPlayer: defendingId,
      attackerId,
      validBlockerIds: validBlockers.map((b) => b.instanceId),
      isMandatory
    };

    return {
      ...stateAfterAttackTrigger,
      combatState,
      pendingInteraction,
      actionLog: [
        ...stateAfterAttackTrigger.actionLog,
        isMandatory
          ? `${defendingId} must block with a forced blocker (${validBlockers.length} available).`
          : `${defendingId} has ${validBlockers.length} blocker(s) available.`
      ]
    };
  }

  // No legal blockers: fire "is attacking ... and isn't blocked" abilities first
  const stateAfterUnblocked = triggerUnblocked(
    stateAfterAttackTrigger,
    activeId,
    curAttacker,
    target
  );

  const stage: CombatState['stage'] =
    target.type === 'shield' ? 'SHIELD_BREAK' : 'BATTLE';

  return resolveCombat({
    ...stateAfterUnblocked,
    combatState: {
      attackerId,
      target,
      blockerId: null,
      stage
    }
  });
}

/**
 * Declares an attack with the specified creature on the chosen target:
 * 1. Validates attack declaration.
 * 2. Taps the attacker and sets phase to ATTACK.
 * 3. Fires `triggerAttack` abilities.
 * 4. Checks legal blockers with `canBeBlockedBy` (per-blocker rules + Stealth + Ninja Pumpkin + Storm Wrangler).
 * 5. Enters BLOCK_DECLARATION or runs `triggerUnblocked` and `resolveCombat`.
 */
export function declareAttack(
  state: GameState,
  attackerId: string,
  target: AttackTarget
): GameState {
  const check = canDeclareAttack(state, attackerId, target);
  if (!check.valid) {
    throw new Error(check.reason || 'Invalid attack declaration.');
  }

  const activeId = state.activePlayer;
  const defendingId = getOpponentId(activeId);
  const activePlayer = state.players[activeId];
  const defendingPlayer = state.players[defendingId];
  const attacker = activePlayer.battleZone.find((c) => c.instanceId === attackerId)!;

  const updatedBattleZone = activePlayer.battleZone.map((c) =>
    c.instanceId === attackerId ? { ...c, isTapped: true } : c
  );

  // Bodacious Giant tracking: record creature-targeted attack on defending creature immediately
  const updatedDefBattleZone =
    target.type === 'creature'
      ? defendingPlayer.battleZone.map((c) =>
          c.instanceId === target.instanceId ? { ...c, wasAttackedThisTurn: true } : c
        )
      : defendingPlayer.battleZone;

  const stateWithTappedAttacker: GameState = {
    ...state,
    phase: 'ATTACK',
    players: {
      ...state.players,
      [activeId]: {
        ...activePlayer,
        battleZone: updatedBattleZone
      },
      ...(target.type === 'creature'
        ? {
            [defendingId]: {
              ...defendingPlayer,
              battleZone: updatedDefBattleZone
            }
          }
        : {})
    },
    actionLog: [
      ...state.actionLog,
      `${activeId} declared attack with ${attacker.card.name}.`
    ]
  };

  const stateAfterAttackTrigger = triggerAttack(
    stateWithTappedAttacker,
    activeId,
    attacker,
    target
  );

  return continueAfterAttackTriggers(stateAfterAttackTrigger, attackerId, target);
}

/**
 * Resumes an attack paused during attack triggers once its pending interaction has cleared.
 */
export function resumeCombatAfterInteraction(state: GameState): GameState {
  if (!state.combatState || state.pendingInteraction) {
    return state;
  }
  if (state.combatState.stage === 'ATTACK') {
    return continueAfterAttackTriggers(
      state,
      state.combatState.attackerId,
      state.combatState.target
    );
  }
  if (state.combatState.stage === 'BATTLE' || state.combatState.stage === 'SHIELD_BREAK') {
    return resolveCombat(state);
  }
  return state;
}

/**
 * Handles blocker declaration during the BLOCK stage:
 * - If blockerId is null: fires `triggerUnblocked` and resolves the original target.
 * - If blockerId is provided: validates via `canBeBlockedBy`, taps blocker, fires `triggerBlocked`,
 *   redirects attack to blocker, and resolves battle.
 */
export function declareBlock(
  state: GameState,
  blockerId: string | null
): GameState {
  if (!state.combatState || state.combatState.stage !== 'BLOCK') {
    throw new Error('No attack currently in blocking step.');
  }

  const activeId = state.activePlayer;
  const defendingId = getOpponentId(activeId);
  const attackerId = state.combatState.attackerId;
  const attacker = state.players[activeId].battleZone.find((c) => c.instanceId === attackerId);
  const origTarget = state.combatState.target;

  if (blockerId === null) {
    // Enforce Storm Wrangler forced block if the forced blocker is still legal
    if (
      state.pendingInteraction?.type === 'BLOCK_DECLARATION' &&
      hasForcedBlocker(state, attackerId, state.pendingInteraction.validBlockerIds)
    ) {
      throw new Error('You must block with the forced blocker.');
    }

    const baseAfterPass: GameState = {
      ...state,
      pendingInteraction: null,
      actionLog: [...state.actionLog, `${defendingId} chose not to block.`]
    };

    const stateAfterUnblocked = attacker
      ? triggerUnblocked(baseAfterPass, activeId, attacker, origTarget)
      : baseAfterPass;

    const nextStage: CombatState['stage'] =
      origTarget.type === 'shield' ? 'SHIELD_BREAK' : 'BATTLE';

    return resolveCombat({
      ...stateAfterUnblocked,
      combatState: {
        ...state.combatState,
        stage: nextStage
      }
    });
  }

  const blocker = state.players[defendingId].battleZone.find((c) => c.instanceId === blockerId);
  if (
    !blocker ||
    !attacker ||
    !canBeBlockedBy(attacker, blocker, origTarget, state)
  ) {
    throw new Error(`Invalid blocker ${blockerId}.`);
  }

  // Official multi-forced-blocker ruling: tap any other legal forced blockers alongside the chosen defender
  const otherForcedIds = state.players[defendingId].battleZone
    .filter(
      (c) =>
        c.instanceId !== blockerId &&
        isCreatureForcedBlocker(c, attackerId) &&
        canBeBlockedBy(attacker, c, origTarget, state)
    )
    .map((c) => c.instanceId);

  return executeDeclaredBlock(
    state,
    activeId,
    defendingId,
    attacker,
    blocker,
    otherForcedIds,
    false
  );
}

/**
 * Resolves active combat once blocking is settled:
 * 1. Direct Attack -> immediate win if 0 unbroken shields.
 * 2. Creature vs Creature Battle -> Chekicul/Badlands Lizard/Choya skip-battle check,
 *    power comparison + Slayer, simultaneous destruction, post-battle self-destruct (Bloody Squito,
 *    Dark Clown, Vile Mulder), post-battle untap (Spiral Grass, La Byle, Kuukai, Fists of Forever).
 * 3. Shield Break -> `breakOpponentShields` (Shield Burn, Kyuroro, Cryptic Totem, Fu Reil, Gigabolver,
 *    Turbo Rush tracking, ST queueing) + Miracle Quest draw.
 */
export function resolveCombat(state: GameState): GameState {
  if (!state.combatState) {
    return state;
  }

  if (
    state.pendingInteraction ||
    state.combatState.stage === 'BLOCK' ||
    state.combatState.stage === 'ATTACK'
  ) {
    return state;
  }

  const activeId = state.activePlayer;
  const defendingId = getOpponentId(activeId);
  const attacker = state.players[activeId].battleZone.find(
    (c) => c.instanceId === state.combatState!.attackerId
  );

  if (!attacker) {
    return { ...state, combatState: null };
  }

  const target = state.combatState.target;

  // Case 1: Direct Attack on player
  if (target.type === 'player') {
    const defendingPlayer = state.players[defendingId];
    const unbrokenShields = defendingPlayer.shields.filter((s) => !s.isBroken);

    if (unbrokenShields.length === 0) {
      return {
        ...state,
        winner: activeId,
        combatState: null,
        actionLog: [
          ...state.actionLog,
          `${attacker.card.name} attacked ${defendingId} directly! ${activeId} wins the duel!`
        ]
      };
    }

    let directResolved: GameState = { ...state, combatState: null };
    if (
      attacker.tempDestroyAfterAttack &&
      directResolved.players[activeId].battleZone.some((c) => c.instanceId === attacker.instanceId)
    ) {
      directResolved = destroyCreature(directResolved, attacker.instanceId);
    }
    return directResolved;
  }

  // Case 2: Creature vs Creature Battle
  if (target.type === 'creature') {
    const defendingPlayer = state.players[defendingId];
    const defender = defendingPlayer.battleZone.find(
      (c) => c.instanceId === target.instanceId
    );

    if (!defender) {
      return { ...state, combatState: null };
    }

    const attCaps = getCardCapabilities(attacker.card);
    const defCaps = getCardCapabilities(defender.card);
    const wasBlocked = Boolean(state.combatState.blockerId === defender.instanceId);

    // Badlands Lizard / Choya / Chekicul: "Whenever this creature becomes blocked / blocks, no battle happens."
    if (
      wasBlocked &&
      (attCaps.noBattleWhenBlocked ||
        attCaps.noBattleOnBlock ||
        defCaps.noBattleOnBlock ||
        defCaps.noBattleWhenBlocked)
    ) {
      return {
        ...state,
        combatState: null,
        actionLog: [
          ...state.actionLog,
          `${attacker.card.name} vs ${defender.card.name}: no battle happens.`
        ]
      };
    }

    const attPower = getCreatureEffectivePower(
      attacker,
      true,
      state.players[activeId],
      state.players[defendingId],
      state.activePlayer !== attacker.owner,
      state,
      defender
    );
    const defPower = getCreatureEffectivePower(
      defender,
      false,
      state.players[defendingId],
      state.players[activeId],
      state.activePlayer !== defender.owner,
      state,
      attacker
    );

    const attackerWon = attPower > defPower;
    const defenderWon = defPower > attPower;
    const isTie = attPower === defPower;

    const attHasSlayer = hasCreatureSlayer(
      attacker,
      state.players[activeId].battleZone,
      state.players[defendingId].battleZone,
      state.players[activeId]
    );
    const defHasSlayer = hasCreatureSlayer(
      defender,
      defendingPlayer.battleZone,
      state.players[activeId].battleZone,
      defendingPlayer
    );

    const destroyDefenderFromBattle = attackerWon || isTie || (defenderWon && attHasSlayer);
    const destroyAttackerFromBattle = defenderWon || isTie || (attackerWon && defHasSlayer);

    let nextState: GameState = {
      ...state,
      combatState: null,
      actionLog: [
        ...state.actionLog,
        `Battle: ${attacker.card.name} (${attPower}) vs ${defender.card.name} (${defPower}).`
      ]
    };

    const simultaneousIds: string[] = [];
    if (destroyDefenderFromBattle) simultaneousIds.push(defender.instanceId);
    if (destroyAttackerFromBattle) simultaneousIds.push(attacker.instanceId);

    if (simultaneousIds.length > 0) {
      nextState = destroyCreaturesBatch(nextState, simultaneousIds);
    }

    // Post-battle self-destruction:
    // - Bloody Squito / Dark Clown: "When this creature wins a battle, destroy it."
    // - Vile Mulder: "When this creature battles, destroy it after the battle."
    const postDestroyIds: string[] = [];
    if (
      attackerWon &&
      /when this creature wins a battle,\s*destroy it/i.test(attacker.card.rulesText || '') &&
      nextState.players[activeId].battleZone.some((c) => c.instanceId === attacker.instanceId)
    ) {
      postDestroyIds.push(attacker.instanceId);
    }
    if (
      defenderWon &&
      /when this creature wins a battle,\s*destroy it/i.test(defender.card.rulesText || '') &&
      nextState.players[defendingId].battleZone.some((c) => c.instanceId === defender.instanceId)
    ) {
      postDestroyIds.push(defender.instanceId);
    }
    if (
      (attacker.tempDestroyAfterBattle ||
        attacker.tempDestroyAfterAttack ||
        /when this creature battles,\s*destroy it after the battle/i.test(attacker.card.rulesText || '')) &&
      nextState.players[activeId].battleZone.some((c) => c.instanceId === attacker.instanceId) &&
      !postDestroyIds.includes(attacker.instanceId)
    ) {
      postDestroyIds.push(attacker.instanceId);
    }
    if (
      (defender.tempDestroyAfterBattle ||
        /when this creature battles,\s*destroy it after the battle/i.test(defender.card.rulesText || '')) &&
      nextState.players[defendingId].battleZone.some((c) => c.instanceId === defender.instanceId) &&
      !postDestroyIds.includes(defender.instanceId)
    ) {
      postDestroyIds.push(defender.instanceId);
    }

    if (postDestroyIds.length > 0) {
      nextState = destroyCreaturesBatch(nextState, postDestroyIds);
    }

    // Post-battle untap abilities:
    // - Spiral Grass / La Byle / Kuukai: "Whenever this creature blocks, untap it after it battles."
    if (
      wasBlocked &&
      /whenever this creature blocks,\s*untap it after it battles/i.test(defender.card.rulesText || '')
    ) {
      const defStillInBZ = nextState.players[defendingId].battleZone.some(
        (c) => c.instanceId === defender.instanceId && c.isTapped
      );
      if (defStillInBZ) {
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [defendingId]: {
              ...nextState.players[defendingId],
              battleZone: nextState.players[defendingId].battleZone.map((c) =>
                c.instanceId === defender.instanceId ? { ...c, isTapped: false } : c
              )
            }
          },
          actionLog: [...nextState.actionLog, `${defender.card.name} untapped after battling.`]
        };
      }
    }

    // - Ikaz, the Spydroid: untap chosen friendly creature after battle
    const untapAfterBattleIds = nextState.players[defendingId].battleZone
      .filter((c) => c.tempUntapAfterBattle)
      .map((c) => c.instanceId);
    if (untapAfterBattleIds.length > 0) {
      const idSet = new Set(untapAfterBattleIds);
      const untappedNames: string[] = [];
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [defendingId]: {
            ...nextState.players[defendingId],
            battleZone: nextState.players[defendingId].battleZone.map((c) => {
              if (!idSet.has(c.instanceId)) return c;
              untappedNames.push(c.card.name);
              return { ...c, isTapped: false, tempUntapAfterBattle: undefined };
            })
          }
        },
        actionLog: [
          ...nextState.actionLog,
          ...(untappedNames.length > 0
            ? [`Ikaz, the Spydroid untapped ${untappedNames.join(', ')} after the battle.`]
            : [])
        ]
      };
    }

    // - Fists of Forever: untap winning creature if marked with tempUntapOnWinBattle
    if (attackerWon && attacker.tempUntapOnWinBattle) {
      const attStillTapped = nextState.players[activeId].battleZone.some(
        (c) => c.instanceId === attacker.instanceId && c.isTapped
      );
      if (attStillTapped) {
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [activeId]: {
              ...nextState.players[activeId],
              battleZone: nextState.players[activeId].battleZone.map((c) =>
                c.instanceId === attacker.instanceId ? { ...c, isTapped: false } : c
              )
            }
          },
          actionLog: [...nextState.actionLog, `Fists of Forever untapped ${attacker.card.name}!`]
        };
      }
    }
    if (defenderWon && defender.tempUntapOnWinBattle) {
      const defStillTapped = nextState.players[defendingId].battleZone.some(
        (c) => c.instanceId === defender.instanceId && c.isTapped
      );
      if (defStillTapped) {
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [defendingId]: {
              ...nextState.players[defendingId],
              battleZone: nextState.players[defendingId].battleZone.map((c) =>
                c.instanceId === defender.instanceId ? { ...c, isTapped: false } : c
              )
            }
          },
          actionLog: [...nextState.actionLog, `Fists of Forever untapped ${defender.card.name}!`]
        };
      }
    }

    return enforceZeroPowerDestruction(nextState);
  }

  // Case 3: Shield Break
  if (target.type === 'shield') {
    const defendingPlayer = state.players[defendingId];
    const shieldsBefore = defendingPlayer.shields.filter((s) => !s.isBroken).length;

    if (shieldsBefore === 0) {
      return { ...state, combatState: null };
    }

    const breakerCount = getCreatureBreakerCount(
      attacker,
      state.players[activeId].battleZone,
      defendingPlayer.battleZone,
      state,
      activeId,
      true
    );
    const targetIndices: number[] =
      target.indices && target.indices.length > 0
        ? target.indices
        : target.index !== undefined
        ? [target.index]
        : [];

    let nextState = breakOpponentShields(
      { ...state, combatState: null },
      activeId,
      breakerCount,
      {
        attacker,
        targetIndices,
        trackTurboRushAttackerId: attacker.instanceId
      }
    );

    const shieldsAfter = nextState.players[defendingId].shields.filter((s) => !s.isBroken).length;
    const brokenCount = shieldsBefore - shieldsAfter;

    // Miracle Quest: draw N cards per shield broken when creature finishes attacking
    const drawPerShield = nextState.players[activeId].tempDrawPerShieldBrokenOnAttack || 0;
    if (brokenCount > 0 && drawPerShield > 0) {
      nextState = drawCards(nextState, activeId, brokenCount * drawPerShield);
    }

    // Marrow Ooze, the Twister: "When this creature attacks a player, destroy it after the attack."
    if (
      attacker.tempDestroyAfterAttack &&
      !nextState.winner &&
      nextState.players[activeId].battleZone.some((c) => c.instanceId === attacker.instanceId)
    ) {
      nextState = destroyCreature(nextState, attacker.instanceId);
    }

    return nextState;
  }

  return { ...state, combatState: null };
}

function applyOpponentShieldTriggerWatchers(
  state: GameState,
  triggerUser: PlayerId
): GameState {
  if (Boolean(state.winner)) return state;
  const watcherOwner = getOpponentId(triggerUser);
  const glenas = state.players[watcherOwner].battleZone.filter((c) => {
    const caps = getCardCapabilities(c.card);
    return (
      caps.nameLower.includes('glena vuele') ||
      /whenever your opponent uses the "?shield trigger"? ability.*add the top card of your deck to your shields/i.test(
        c.card.rulesText || ''
      )
    );
  });

  if (glenas.length === 0) return state;

  let nextState = state;
  for (const g of glenas) {
    if (nextState.players[watcherOwner].deck.length === 0) break;
    if (watcherOwner === 'player' && nextState.interactiveHuman) {
      nextState = enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: g.card.id,
        sourceInstanceId: g.instanceId,
        abilityName: g.card.name,
        effectType: 'MANA_ADD_SHIELD_DECK',
        prompt: `${g.card.name}: Opponent used a Shield Trigger! Add the top card of your deck to your shields face down?`
      });
    } else {
      nextState = addShieldFromDeck(nextState, watcherOwner, 1);
    }
  }
  return nextState;
}

/**
 * Resolves a queued shield trigger card without clobbering follow-up Shield Triggers
 * when the first Shield Trigger opens a TARGET_SELECTION, DECK_SEARCH, or OPTIONAL_CHOICE interaction.
 */
export function resolveShieldTrigger(
  state: GameState,
  shieldCardId: string,
  playTrigger: boolean,
  targets?: string[]
): GameState {
  if (
    !state.pendingInteraction ||
    (state.pendingInteraction.type !== 'SHIELD_TRIGGER_RESOLUTION' &&
      state.pendingInteraction.type !== 'SHIELD_TRIGGER_CHOICE')
  ) {
    throw new Error('No shield trigger currently pending resolution.');
  }

  const trigger = state.pendingInteraction.triggers?.find(
    (t) => t.shieldId === shieldCardId || t.card.id === shieldCardId
  );

  if (!trigger) {
    throw new Error(`Trigger for shield card ${shieldCardId} not found in pending triggers.`);
  }

  const player = state.pendingInteraction.player;
  const playerState = state.players[player];

  const remainingTriggers = (state.pendingInteraction.triggers || []).filter(
    (t) => t.shieldId !== trigger.shieldId
  );

  const nextPending: ShieldTriggerChoiceInteraction | null =
    remainingTriggers.length > 0
      ? {
          type: 'SHIELD_TRIGGER_RESOLUTION',
          player,
          shieldCards: (state.pendingInteraction.shieldCards || []).filter(
            (c) => c.instanceId !== trigger.shieldId
          ),
          triggers: remainingTriggers
        }
      : null;

  // Case A: Player chooses not to use shield trigger
  if (!playTrigger) {
    return {
      ...state,
      pendingInteraction: nextPending,
      actionLog: [
        ...state.actionLog,
        `${player} chose not to use Shield Trigger for ${trigger.card.name}.`
      ]
    };
  }

  // Case B: Player uses shield trigger: play for FREE (0 mana)
  let handCardIndex = playerState.hand.findIndex((c) => c.instanceId === trigger.shieldId);
  if (handCardIndex === -1) {
    handCardIndex = playerState.hand.findIndex((c) => c.card.id === trigger.card.id);
  }

  const nextHand =
    handCardIndex !== -1
      ? playerState.hand.filter((_, idx) => idx !== handCardIndex)
      : playerState.hand;

  const queuedWithRemaining = nextPending
    ? [nextPending, ...(state.pendingTriggerQueue || [])]
    : state.pendingTriggerQueue;

  const stateWithCardRemovedFromHand: GameState = {
    ...state,
    pendingInteraction: null,
    pendingTriggerQueue: queuedWithRemaining,
    players: {
      ...state.players,
      [player]: {
        ...playerState,
        hand: nextHand
      }
    }
  };

  // Spell Shield Trigger
  if (trigger.card.type === 'Spell') {
    const opp = getOpponentId(player);
    const spellLockReason = getSpellCastRestrictionReason(
      trigger.card,
      stateWithCardRemovedFromHand.players[player].battleZone,
      stateWithCardRemovedFromHand.players[opp].battleZone
    );
    if (spellLockReason) {
      let finalPending = nextPending;
      let finalQueue = state.pendingTriggerQueue;
      if (!finalPending && finalQueue && finalQueue.length > 0) {
        const [head, ...rest] = finalQueue;
        finalPending = head;
        finalQueue = rest.length > 0 ? rest : undefined;
      }
      return {
        ...state,
        pendingInteraction: finalPending,
        pendingTriggerQueue: finalQueue,
        actionLog: [
          ...state.actionLog,
          `${spellLockReason} (${trigger.card.name} could not be cast as a Shield Trigger.)`
        ]
      };
    }

    const stateBeforeSpellEffect: GameState = incrementSpellsCastCount(
      {
        ...stateWithCardRemovedFromHand,
        actionLog: [
          ...stateWithCardRemovedFromHand.actionLog,
          `${player} activated Shield Trigger spell: ${trigger.card.name}!`
        ]
      },
      player
    );

    const spellWatchers = collectSpellCastWatcherBuffs(stateBeforeSpellEffect);

    const stateAfterEffect = resolveSpellEffect(
      stateBeforeSpellEffect,
      player,
      trigger.card,
      targets
    );

    const isCharger = isChargerSpell(trigger.card);
    const curPlayerState = stateAfterEffect.players[player];

    const nextPlayerState: PlayerState = isCharger
      ? {
          ...curPlayerState,
          manaZone: [
            ...curPlayerState.manaZone,
            {
              instanceId: trigger.shieldId,
              card: trigger.card,
              isTapped: false
            }
          ]
        }
      : {
          ...curPlayerState,
          graveyard: [
            ...curPlayerState.graveyard,
            {
              instanceId: trigger.shieldId,
              card: trigger.card,
              owner: player
            }
          ]
        };

    let afterSpellWatchers = commitOrDeferSpellWatcherBuffs(
      {
        ...stateAfterEffect,
        players: {
          ...stateAfterEffect.players,
          [player]: nextPlayerState
        }
      },
      spellWatchers
    );
    afterSpellWatchers = applyOpponentShieldTriggerWatchers(afterSpellWatchers, player);

    // If spell/watchers didn't open a new sub-interaction, pop next Shield Trigger batch right back into pendingInteraction
    let finalPending = afterSpellWatchers.pendingInteraction;
    let finalQueue = afterSpellWatchers.pendingTriggerQueue;
    if (!finalPending && (!afterSpellWatchers.pendingInteractionQueue || afterSpellWatchers.pendingInteractionQueue.length === 0) && finalQueue && finalQueue.length > 0) {
      const [head, ...rest] = finalQueue;
      finalPending = head;
      finalQueue = rest.length > 0 ? rest : undefined;
    }

    return {
      ...afterSpellWatchers,
      pendingInteraction: finalPending,
      pendingTriggerQueue: finalQueue
    };
  }

  // Creature Shield Trigger: summoned on opponent's turn can attack on this player's next turn
  const summonedTurn = player === state.activePlayer ? state.turn : state.turn - 1;
  const newCreature: CreatureInstance = {
    instanceId: trigger.shieldId,
    card: trigger.card,
    owner: player,
    isTapped: false,
    summonedTurn,
    powerModifier: 0
  };

  const stateWithCreature: GameState = {
    ...stateWithCardRemovedFromHand,
    players: {
      ...stateWithCardRemovedFromHand.players,
      [player]: {
        ...stateWithCardRemovedFromHand.players[player],
        battleZone: [
          ...stateWithCardRemovedFromHand.players[player].battleZone,
          newCreature
        ]
      }
    },
    actionLog: [
      ...stateWithCardRemovedFromHand.actionLog,
      `${player} summoned Shield Trigger creature: ${trigger.card.name}!`
    ]
  };

  let stateAfterCIP = resolveCreatureCIPEffect(stateWithCreature, player, newCreature, targets);
  stateAfterCIP = applyOpponentShieldTriggerWatchers(stateAfterCIP, player);

  // If CIP/watchers opened no sub-interaction, immediately surface the queued follow-up Shield Trigger
  if (
    !stateAfterCIP.pendingInteraction &&
    (!stateAfterCIP.pendingInteractionQueue || stateAfterCIP.pendingInteractionQueue.length === 0) &&
    stateAfterCIP.pendingTriggerQueue &&
    stateAfterCIP.pendingTriggerQueue.length > 0
  ) {
    const [head, ...rest] = stateAfterCIP.pendingTriggerQueue;
    return {
      ...stateAfterCIP,
      pendingInteraction: head,
      pendingTriggerQueue: rest.length > 0 ? rest : undefined
    };
  }

  return stateAfterCIP;
}

/**
 * Checks whether any creature controlled by playerId is required to attack this turn if able
 * (e.g. Deadly Fighter Braid Claw / "attacks each turn if able").
 */
export function hasMandatoryAttackers(state: GameState, playerId: PlayerId): boolean {
  const player = state.players[playerId];
  const forcedRaces = player.tempAttacksIfAbleRacesThisTurn || [];
  const activeGiants = getActiveForcedLureTargets(state, playerId);

  return player.battleZone.some((creature) => {
    const isLured = activeGiants.some(
      (g) => canCreatureAttack(state, creature, { type: 'creature', instanceId: g.instanceId }, playerId).valid
    );
    const isMandatory = isCreatureMandatoryAttacker(creature, forcedRaces, state, playerId) || isLured;
    return isMandatory && canCreatureAttack(state, creature, undefined, playerId).valid;
  });
}
