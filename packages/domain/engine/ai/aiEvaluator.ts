import type { Civilization } from '../../types/card.ts';
import type { CreatureInstance, GameState, PlayerId, PlayerState } from '../types.ts';
import {
  getCardCapabilities,
  getCardCivilizations,
  getCreatureRaces,
  getOpponentId,
  hasDragonRace,
  isCreatureMandatoryAttacker,
  isMultiCivilization
} from '../cardUtils.ts';
import {
  canCreatureAttack,
  canCreatureBeAttackedBy,
  checkStealth,
  getCreatureBreakerCount,
  getCreatureEffectivePower,
  hasActiveAlcadeiasSpellLock,
  hasCreatureBlocker,
  hasCreatureSlayer,
  hasCreatureSpeedAttacker,
  isCreatureUnblockable,
  isSurvivor,
  isWaveStrikerConditionMet
} from '../continuous.ts';
import { canPayManaCost, getEffectiveManaCost } from '../mana.ts';
import { getGrantedTapAbilities, hasTapAbility, isSharedTapAuraCard } from '../tapAbilities.ts';
import { isUntargetableByOpponent } from '../targeting.ts';
import { isMaskedDummyCard } from './maskHiddenInfo.ts';

export type AiDifficulty = 'master' | 'tactical' | 'casual';

const SHIELD_TIER_VALUES = [4400, 3100, 2300, 1850, 1600];

function scoreShieldCount(unbrokenCount: number): number {
  let sum = 0;
  for (let i = 0; i < unbrokenCount; i++) {
    sum += i < SHIELD_TIER_VALUES.length ? SHIELD_TIER_VALUES[i] : 1600;
  }
  return sum;
}

function countAttackCapableEnemies(
  enemyState: PlayerState,
  defState: PlayerState,
  state: GameState,
  enemyId: PlayerId
): { shieldAttackers: number; totalBreakCapacity: number; unblockableBreakCapacity: number } {
  let shieldAttackers = 0;
  let totalBreakCapacity = 0;
  let unblockableBreakCapacity = 0;

  // Clone enemy creatures as untapped on enemy's upcoming turn (summoning sickness clears on enemy's next turn)
  const simEnemyTurn = state.turn + (enemyId === state.activePlayer ? 0 : 1);
  const blockProtectedCivs =
    defState.tempProtectedFromAttackCivs && defState.tempProtectedFromAttackCivs.length > 0
      ? new Set(defState.tempProtectedFromAttackCivs)
      : null;

  for (const c of enemyState.battleZone) {
    const caps = getCardCapabilities(c.card);
    if (caps.cantAttack || c.tempCantAttack || caps.cantAttackPlayers || c.tempCantAttackPlayers || caps.onlyAttackBlockers) {
      continue;
    }
    if (blockProtectedCivs && getCardCivilizations(c.card).some((civ) => blockProtectedCivs.has(civ))) {
      continue;
    }
    if (caps.cantAttackWithEmptyHand && enemyState.hand.length === 0) continue;
    if (caps.cantAttackWhenNoOppShields && defState.shields.filter((s) => !s.isBroken).length === 0) continue;

    // Nariel continuous lock affects both sides if Nariel stays in play
    const allBZ = [...enemyState.battleZone, ...defState.battleZone];
    const hasNariel = allBZ.some((x) => getCardCapabilities(x.card).nameLower.includes('nariel'));
    const pwr = getCreatureEffectivePower(c, true, enemyState, defState, false, state);
    if (hasNariel && pwr >= 3000) continue;

    const breakers = Math.max(
      1,
      getCreatureBreakerCount(c, enemyState.battleZone, defState.battleZone, state, enemyId, true)
    );
    shieldAttackers += 1;
    totalBreakCapacity += breakers;

    const pseudoAttacker: CreatureInstance = {
      ...c,
      isTapped: false,
      summonedTurn: simEnemyTurn - 1
    };
    const shieldTarget = { type: 'shield' as const, index: 0 };
    const isUnblockableNow =
      isCreatureUnblockable(
        pseudoAttacker,
        shieldTarget,
        defState.manaZone,
        enemyState.battleZone,
        defState.battleZone,
        enemyState,
        defState,
        state
      ) ||
      checkStealth(pseudoAttacker, defState.manaZone, enemyState.battleZone, defState.battleZone);
    if (isUnblockableNow) {
      unblockableBreakCapacity += breakers;
    }
  }

  return { shieldAttackers, totalBreakCapacity, unblockableBreakCapacity };
}

function getUntappedBlockerCapacity(
  defState: PlayerState,
  attState: PlayerState
): number {
  let capacity = 0;
  for (const b of defState.battleZone) {
    if (b.isTapped) continue;
    if (!hasCreatureBlocker(b, defState.battleZone, attState.battleZone, defState)) continue;
    const rules = b.card.rulesText || '';
    // Creatures that untap after blocking (Spiral Grass, La Byle, Kuukai) can stop multiple attacks
    if (/whenever this creature blocks,\s*untap it after it battles/i.test(rules)) {
      capacity += 2;
    } else {
      capacity += 1;
    }
  }
  return capacity;
}

/**
 * Estimates whether `threatenerId` currently threatens lethal on board (or next turn crack-back) against `defenderId`.
 */
export function estimateCrackBackLethalRisk(
  state: GameState,
  defenderId: PlayerId,
  threatenerId: PlayerId
): { isLethalThreat: boolean; margin: number; untappedBlockers: number } {
  const defState = state.players[defenderId];
  const attState = state.players[threatenerId];
  const unbrokenShields = defState.shields.filter((s) => !s.isBroken).length;
  const { shieldAttackers, totalBreakCapacity, unblockableBreakCapacity } = countAttackCapableEnemies(
    attState,
    defState,
    state,
    threatenerId
  );

  if (shieldAttackers === 0) {
    return { isLethalThreat: false, margin: -99, untappedBlockers: getUntappedBlockerCapacity(defState, attState) };
  }

  const untappedBlockers = getUntappedBlockerCapacity(defState, attState);
  const unblockableHitsNeeded = unbrokenShields + 1;

  // Compute concrete worst-case unblocked capacity accounting for unblockable vs blockable attackers
  const blockableAttackers = Math.max(0, shieldAttackers - (unblockableBreakCapacity > 0 ? 1 : 0));
  const excessAttackers = Math.max(0, blockableAttackers - untappedBlockers);
  const avgBreakPerAttacker = shieldAttackers > 0 ? totalBreakCapacity / shieldAttackers : 1;
  const expectedHits =
    unblockableBreakCapacity + Math.round(excessAttackers * avgBreakPerAttacker);

  // Also check if unblockables alone break all shields and leave 1 attacker for direct finish
  const maxBreakIfFewBlocked = totalBreakCapacity - Math.min(totalBreakCapacity, untappedBlockers);
  const worstCaseHits =
    shieldAttackers > untappedBlockers
      ? Math.max(expectedHits, maxBreakIfFewBlocked)
      : unblockableBreakCapacity > unbrokenShields
      ? unblockableBreakCapacity
      : 0;

  const isLethalThreat =
    shieldAttackers > untappedBlockers && worstCaseHits >= unblockableHitsNeeded;

  return {
    isLethalThreat,
    margin: worstCaseHits - unblockableHitsNeeded,
    untappedBlockers
  };
}

function getBestOppCounterPower(
  target: CreatureInstance,
  oppState: PlayerState,
  ownerState: PlayerState,
  state: GameState
): { canBeKilledCleanly: boolean; canBeTraded: boolean } {
  let canBeKilledCleanly = false;
  let canBeTraded = false;
  const targetPower = getCreatureEffectivePower(target, false, ownerState, oppState, true, state);
  const targetSlayer = hasCreatureSlayer(target, ownerState.battleZone, oppState.battleZone, ownerState);

  for (const oppC of oppState.battleZone) {
    const caps = getCardCapabilities(oppC.card);
    if (caps.cantAttack || oppC.tempCantAttack || caps.cantAttackCreatures) continue;
    if (!canCreatureBeAttackedBy(target, oppC, state).allowed) continue;

    const oppPower = getCreatureEffectivePower(oppC, true, oppState, ownerState, false, state, target);
    const oppSlayer = hasCreatureSlayer(oppC, oppState.battleZone, ownerState.battleZone, oppState, target);
    if (oppPower > targetPower) {
      if (!targetSlayer) canBeKilledCleanly = true;
      canBeTraded = true;
    } else if (oppPower === targetPower || oppSlayer) {
      canBeTraded = true;
    }
  }

  return { canBeKilledCleanly, canBeTraded };
}

function scoreCreatureInstance(
  c: CreatureInstance,
  ownerId: PlayerId,
  state: GameState,
  ownerShields: number,
  oppShields: number,
  ownerHasUntappedManaOrHandNeeds: { dragonsInHand: number; creaturesInHand: number; spellsInHand: number }
): number {
  const oppId = getOpponentId(ownerId);
  const ownerState = state.players[ownerId];
  const oppState = state.players[oppId];
  const caps = getCardCapabilities(c.card);
  const nameLower = caps.nameLower;
  const isOppsTurn = state.activePlayer !== ownerId;

  const effPower = getCreatureEffectivePower(c, false, ownerState, oppState, isOppsTurn, state);
  const atkPower = getCreatureEffectivePower(c, true, ownerState, oppState, isOppsTurn, state);
  const combatPower = Math.max(effPower, Math.round((effPower + atkPower) * 0.5));

  let val = 1400 + Math.min(combatPower, 16000) * 0.44;

  // Outclassed summoning-sick non-blocker/non-slayer penalty when opponent already controls larger threats
  const isBlocker = hasCreatureBlocker(c, ownerState.battleZone, oppState.battleZone, ownerState);
  const isSlayer = hasCreatureSlayer(c, ownerState.battleZone, oppState.battleZone, ownerState);
  const hasSickness =
    c.summonedTurn >= state.turn &&
    !caps.isEvolution &&
    !hasCreatureSpeedAttacker(c, ownerState.battleZone, state, ownerId);
  if (hasSickness && !isBlocker && !isSlayer && oppState.battleZone.length > 0) {
    const oppMaxPower = Math.max(
      0,
      ...oppState.battleZone.map((o) =>
        getCreatureEffectivePower(o, false, oppState, ownerState, false, state)
      )
    );
    if (oppMaxPower > combatPower && oppState.battleZone.length >= ownerState.battleZone.length) {
      val *= oppState.battleZone.length >= 2 ? 0.48 : 0.52;
    }
  }

  // Evolution investment protection bonus
  if (c.evolvedOn && c.evolvedOn.length > 0) {
    val += 220;
  }

  const breakers = getCreatureBreakerCount(c, ownerState.battleZone, oppState.battleZone, state, ownerId, false);
  if (breakers >= 3) val += 1350;
  else if (breakers === 2) val += 720;

  if (isBlocker) {
    val += ownerShields <= 1 ? 1150 : ownerShields === 2 ? 800 : 480;
    if (caps.cantAttackPlayers) val -= 120;
    if (caps.cantAttack) val -= 140;
  }

  if (isSlayer) {
    val += isBlocker ? 920 : 680;
  }

  if (
    isCreatureUnblockable(
      c,
      { type: 'shield', index: 0 },
      oppState.manaZone,
      ownerState.battleZone,
      oppState.battleZone,
      ownerState,
      oppState,
      state
    ) ||
    checkStealth(c, oppState.manaZone, ownerState.battleZone, oppState.battleZone)
  ) {
    val += oppShields <= 2 ? 1050 : 620;
  }

  if (hasTapAbility(c.card) || getGrantedTapAbilities(ownerState.battleZone, c).length > 0) {
    val += 320;
  }

  // Lords, locks, & engine pieces
  if (nameLower.includes('alcadeias')) {
    val += 2400;
  }
  if (isUntargetableByOpponent(c)) {
    val += 750;
  }
  if (nameLower.includes('mist rias') || nameLower.includes('cosmic nebula')) {
    val += 900;
  }
  if (nameLower.includes('cocco lupia') || nameLower.includes('pippie kuppie')) {
    val += 550 + ownerHasUntappedManaOrHandNeeds.dragonsInHand * 420;
  }
  if (nameLower.includes('elf-x')) {
    val += 400 + ownerHasUntappedManaOrHandNeeds.creaturesInHand * 260;
  }
  if (nameLower.includes('essence elf')) {
    val += 400 + ownerHasUntappedManaOrHandNeeds.spellsInHand * 260;
  }
  if (nameLower.includes('lockdown lizard') || nameLower.includes('nariel')) {
    val += 550;
  }
  if (
    nameLower.includes('cryptic totem') ||
    nameLower.includes('fu reil') ||
    nameLower.includes('gigabolver')
  ) {
    val += 620;
  }
  if (isSharedTapAuraCard(c.card)) {
    val += 520;
  }
  if (caps.hasShieldBurn) {
    val += 900;
  }

  // Self-destruct / drawback penalties
  if (caps.destroyOnWinBattle || caps.destroyAfterBattle) {
    val -= 350;
  }
  if (
    isCreatureMandatoryAttacker(c, ownerState.tempAttacksIfAbleRacesThisTurn || [], state, ownerId)
  ) {
    const oppStrongest = Math.max(
      0,
      ...oppState.battleZone.map((o) =>
        getCreatureEffectivePower(o, false, oppState, ownerState, false, state)
      )
    );
    if (oppStrongest > effPower) val -= 300;
  }

  // Active readiness vs tapped counter-kill vulnerability
  const canActNow =
    !c.isTapped &&
    (ownerId === state.activePlayer
      ? canCreatureAttack(state, c, undefined, ownerId).valid
      : !caps.cantAttack && !c.tempCantAttack);

  if (c.isTapped) {
    if (ownerId === state.activePlayer) {
      const { canBeKilledCleanly, canBeTraded } = getBestOppCounterPower(c, oppState, ownerState, state);
      if (canBeKilledCleanly) {
        const isCriticalLord =
          nameLower.includes('alcadeias') ||
          nameLower.includes('cocco lupia') ||
          nameLower.includes('mist rias') ||
          isUntargetableByOpponent(c);
        val -= Math.min(isCriticalLord ? 950 : 480, Math.round(combatPower * 0.16 + 180));
      } else if (canBeTraded) {
        val -= Math.min(300, Math.round(combatPower * 0.1 + 90));
      } else {
        val -= 60;
      }
    } else {
      // Inactive opponent creatures untap at start of their upcoming turn, so only small tempo value applies
      val -= 45;
    }
  } else if (canActNow && ownerId === state.activePlayer) {
    val += 180;
    if (hasCreatureSpeedAttacker(c, ownerState.battleZone, state, ownerId) && c.summonedTurn === state.turn) {
      val += 220;
    }
  }

  return val;
}

function scorePlayerSide(
  state: GameState,
  sideId: PlayerId,
  oppId: PlayerId,
  difficulty: AiDifficulty
): number {
  const p = state.players[sideId];
  const opp = state.players[oppId];

  const myShields = p.shields.filter((s) => !s.isBroken).length;
  const oppShields = opp.shields.filter((s) => !s.isBroken).length;

  let score = 0;

  // 1. Deck-out survival
  if (p.deck.length === 0) score -= 85000;
  else if (p.deck.length === 1) score -= 14000;
  else if (p.deck.length === 2) score -= 4200;

  // 2. Shields
  score += scoreShieldCount(myShields);

  // 3. Battle Zone presence & synergies
  const handStats = {
    dragonsInHand: p.hand.filter((h) => !isMaskedDummyCard(h.card) && hasDragonRace(h.card.races || [])).length,
    creaturesInHand: p.hand.filter((h) => !isMaskedDummyCard(h.card) && h.card.type.includes('Creature')).length,
    spellsInHand: p.hand.filter((h) => !isMaskedDummyCard(h.card) && h.card.type === 'Spell').length
  };

  for (const c of p.battleZone) {
    score += scoreCreatureInstance(c, sideId, state, myShields, oppShields, handStats);
  }

  // Wave Striker & Survivor critical-mass bonuses
  if (isWaveStrikerConditionMet([p.battleZone, opp.battleZone])) {
    score += p.battleZone.filter((c) => getCardCapabilities(c.card).isWaveStriker).length * 450;
  }
  const mySurvivors = p.battleZone.filter((c) => isSurvivor(c.card)).length;
  if (mySurvivors >= 2) {
    score += mySurvivors * 240;
  }

  // Continuous spells / turn locks
  if (p.tempAllBlockersUntilNextTurn) {
    score += p.battleZone.filter((c) => !c.isTapped).length * 380;
  }
  if (p.tempProtectedFromAttackCivs && p.tempProtectedFromAttackCivs.length > 0) {
    const protSet = new Set(p.tempProtectedFromAttackCivs);
    const stalledEnemies = opp.battleZone.filter((c) =>
      getCardCivilizations(c.card).some((civ) => protSet.has(civ))
    ).length;
    score += stalledEnemies * 950;
  }
  if (hasActiveAlcadeiasSpellLock(p.battleZone, [])) {
    score += 1200;
  }

  // 4. Hand advantage & card quality
  const knownHandCards = p.hand.filter((h) => !isMaskedDummyCard(h.card));
  const ownMaskedHandCardsCount = p.hand.filter((h) => h.card.id === '__ai_masked_own_deck__').length;
  const maskedHandCardsCount = p.hand.length - knownHandCards.length;
  const maxHandCost = knownHandCards.reduce((mx, h) => Math.max(mx, h.card.manaCost || 0), 0);

  for (const h of knownHandCards) {
    const effCost = getEffectiveManaCost(h.card, p.battleZone, opp.battleZone);
    const canPay = canPayManaCost(p.manaZone, h.card, p.battleZone, opp.battleZone);
    let cardScore = 680;
    if (canPay) cardScore += effCost <= 3 && h.card.type.includes('Creature') ? 160 : 80;
    else if (effCost <= p.manaZone.length + 1) cardScore += 35;
    else if (effCost >= p.manaZone.length + 4) cardScore -= 80;
    score += cardScore;
  }
  score += maskedHandCardsCount * 780 + (ownMaskedHandCardsCount > 0 ? 10 : 0);
  if (p.manaZone.length === 0 && p.hand.length > 6) {
    score -= (p.hand.length - 6) * 520;
  }

  if (p.hand.length === 0) score -= 75;
  else if (p.hand.length === 1) score -= 25;

  // 5. Diminishing mana curve utility & color fixing
  const manaLen = p.manaZone.length;
  const curveCap = Math.max(6, Math.min(8, maxHandCost));
  for (let i = 1; i <= manaLen; i++) {
    if (i <= 5) score += 900;
    else if (i <= curveCap) score += 620;
    else if (i === 7) score += 260;
    else if (i === 8) score += 120;
    else score += 60;
  }

  // Civilization color coverage (monotonic — encourages holding multi-civ hand flexibility)
  const manaCivs = new Set<Civilization>();
  for (const m of p.manaZone) {
    for (const civ of getCardCivilizations(m.card)) manaCivs.add(civ);
  }
  score += manaCivs.size * 180;
  if (knownHandCards.length > 0 || ownMaskedHandCardsCount > 0) {
    const neededCivs = new Set<Civilization>();
    for (const h of knownHandCards) {
      for (const civ of getCardCivilizations(h.card)) neededCivs.add(civ);
    }
    let satisfied = 0;
    for (const civ of neededCivs) {
      if (manaCivs.has(civ)) satisfied += 1;
    }
    if (ownMaskedHandCardsCount > 0 && satisfied < manaCivs.size) {
      satisfied = Math.min(manaCivs.size, satisfied + ownMaskedHandCardsCount);
    }
    score += satisfied * 210;
  }
  const untappedMana = p.manaZone.filter((m) => !m.isTapped || (Boolean(m.isStaged) && !m.isSpent)).length;
  score += untappedMana * 18;

  // Penalize multi-civ mana entering tapped unnecessarily when identical mono-civ existed
  if (state.phase === 'MANA_CHARGE' || state.phase === 'MAIN') {
    const tappedFreeMana = p.manaZone.filter((m) => m.isTapped && isMultiCivilization(m.card)).length;
    score -= tappedFreeMana * 15;
  }

  // 6. Crack-back lethal defense awareness (Master & Tactical)
  if (difficulty !== 'casual') {
    const risk = estimateCrackBackLethalRisk(state, sideId, oppId);
    if (risk.isLethalThreat) {
      score -= 18000 + Math.max(0, risk.margin) * 2000;
    }
  }

  // 7. Graveyard synergy (e.g. Bolshack Dragon / Abzo Dolba / Cloned spells)
  const gyCount = p.graveyard.length;
  if (gyCount > 0) {
    score += Math.min(gyCount, 10) * 35;
  }

  return score;
}

/**
 * Evaluates a `GameState` from `aiPlayer`'s perspective (always zero-sum symmetric on known/masked info).
 */
export function evaluateGameState(
  state: GameState,
  aiPlayer: PlayerId,
  difficulty: AiDifficulty = 'master'
): number {
  const oppId = getOpponentId(aiPlayer);

  if (state.winner === aiPlayer) return 1_000_000 - (state.turn || 1) * 10;
  if (state.winner === oppId) return -1_000_000 + (state.turn || 1) * 10;

  let bonus = 0;
  if (state.loseAtEndOfTurn === oppId) bonus += 900_000;
  if (state.loseAtEndOfTurn === aiPlayer) bonus -= 900_000;
  if (state.extraTurnPlayer === aiPlayer) bonus += 14_000;
  if (state.extraTurnPlayer === oppId) bonus -= 14_000;

  // Immediate guaranteed lethal detection for active AI in MAIN / ATTACK (Master difficulty)
  const aiScore = scorePlayerSide(state, aiPlayer, oppId, difficulty);
  const oppScore = scorePlayerSide(state, oppId, aiPlayer, difficulty);

  return Math.round(aiScore - oppScore + bonus);
}

/**
 * Computes candidate creature races sorted by utility on the current board (used by race-picker choices).
 */
export function rankRacesForAi(state: GameState, aiPlayer: PlayerId, allowed?: string[]): string[] {
  const aiBZ = state.players[aiPlayer].battleZone;
  const counts = new Map<string, { raw: string; score: number }>();
  const allowedLower = allowed?.length ? new Set(allowed.map((r) => r.trim().toLowerCase())) : null;

  for (const c of aiBZ) {
    for (const r of getCreatureRaces(c)) {
      const k = r.trim().toLowerCase();
      if (allowedLower && !allowedLower.has(k)) continue;
      const cur = counts.get(k) || { raw: r, score: 0 };
      cur.score += 1000 + (c.card.power || 0) * 0.1;
      counts.set(k, cur);
    }
  }

  const ranked = Array.from(counts.values())
    .sort((a, b) => b.score - a.score)
    .map((x) => x.raw);

  if (allowed?.length) {
    for (const r of allowed) {
      if (!ranked.some((x) => x.toLowerCase() === r.toLowerCase())) {
        ranked.push(r);
      }
    }
  }
  return ranked;
}
