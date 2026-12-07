import type {
  AttackTarget,
  CardInstance,
  CreatureInstance,
  GameState,
  PlayerId
} from './types.ts';
import {
  getCardCapabilities,
  getCardCivilizations,
  getCreatureRaces,
  getOpponentId,
  isSurvivorCard,
  normalizeRace,
  stripTurboRushAbilityText
} from './cardUtils.ts';
import {
  getCreatureEffectivePower,
  getSurvivorSharedAbilities,
  hasCreatureBlocker,
  isWaveStriker
} from './continuous.ts';
import {
  addShieldFromDeck,
  bounceCreature,
  breakOpponentShields,
  destroyCreature,
  destroyCreaturesBatch,
  destroyOpponentShields,
  discardHandCardsByIndices,
  discardRandomHandCards,
  drawCards,
  makeShieldId,
  moveManaCardsToGraveyard,
  moveOwnShieldsToHand,
  promptOrSearchDeckForCard,
  rampTopDeckToManaZone,
  salvageFromGraveyard,
  searchDeckForCard,
  sendCreatureToManaZone,
  sendCreatureToTopOfDeck,
  sendOwnShieldToGraveyard,
  shuffleDeckForPlayer,
  wasCreatureDestroyedToGraveyard
} from './zones.ts';
import {
  canOpponentTapCreature,
  getChoosableOpponentCreatures,
  isUntargetableByOpponent,
  pickExplicitOrFirstTarget,
  tapCreaturesInZone
} from './targeting.ts';
import { toManaCard } from './mana.ts';
import { canPutHandCreatureIntoBZ } from './evolutionRules.ts';
import {
  resolveWaveStrikerCIP,
  resolveTurboRushOnAttack,
  resolveTurboRushOnUnblocked,
  resolveTurboRushOnBlocked
} from './advancedMechanics.ts';
import {
  resolveAuraPegasusTopDeckReveal
} from './boardRemoval.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';
import {
  dispatchRegisteredAttack,
  dispatchRegisteredCIP,
  putCardFromZoneIntoBZWithBait,
  registerEngineDispatchHooks,
  resolveSummonWatchersInTriggers
} from './cardEffectRegistry.ts';

function effPowerOf(state: GameState, c: CreatureInstance): number {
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

/**
 * Helper: resolves explicit target IDs against `candidates` (skipping invalid/untargetable IDs),
 * or picks the highest-effective-power candidate when no explicit `targets` were supplied.
 */
function pickTargetByIdOrFallback(
  state: GameState,
  candidates: CreatureInstance[],
  targets?: string[]
): CreatureInstance | undefined {
  if (candidates.length === 0) return undefined;
  const sorted = [...candidates].sort((a, b) => effPowerOf(state, b) - effPowerOf(state, a));
  return pickExplicitOrFirstTarget(sorted, targets);
}

/**
 * Resolves a "choose 1 opponent creature and tap it" trigger while excluding untargetable opponent creatures.
 */
function tapChoosableOpponentCreature(
  state: GameState,
  player: PlayerId,
  sourceCardId: string,
  sourceCardName: string,
  prompt: string,
  logSuffix: string,
  targets?: string[]
): GameState {
  const opponent = getOpponentId(player);
  const choosableOpp = getChoosableOpponentCreatures(state, player, (c) =>
    canOpponentTapCreature(c, player)
  );
  if (choosableOpp.length === 0) return state;

  if (player === 'player' && state.interactiveHuman && !targets?.length) {
    const validIds = new Set(choosableOpp.map((c) => c.instanceId));
    const opts = buildZoneOptions(state, opponent, ['battleZone'], (o) => validIds.has(o.instanceId));
    return enqueueInteraction(state, {
      type: 'ZONE_SELECTION',
      player: 'player',
      sourceCardId,
      sourceCardName,
      actionKind: 'PLAYER_TAP_OPP_BZ',
      prompt,
      options: opts,
      minSelections: 0,
      maxSelections: 1
    });
  }

  const prioritized = [...choosableOpp].sort(
    (a, b) => Number(Boolean(a.isTapped)) - Number(Boolean(b.isTapped))
  );
  const targetCreature = pickExplicitOrFirstTarget(prioritized, targets);
  if (!targetCreature) return state;
  const targetId = targetCreature.instanceId;

  const oppBZ = state.players[opponent].battleZone;
  return {
    ...state,
    players: {
      ...state.players,
      [opponent]: {
        ...state.players[opponent],
        battleZone: tapCreaturesInZone(oppBZ, player, (c) => c.instanceId === targetId)
      }
    },
    actionLog: [
      ...state.actionLog,
      `${player} tapped ${targetCreature?.card.name ?? 'opponent creature'} ${logSuffix}`
    ]
  };
}

// ============================================================================
// 1. COME-INTO-PLAY (CIP) TRIGGERS
// ============================================================================

/**
 * Dispatches Come-Into-Play (CIP) creature effects when a creature enters the battle zone.
 */
export function triggerCIP(
  state: GameState,
  player: PlayerId,
  creature: CreatureInstance,
  targets?: string[]
): GameState {
  if (Boolean(state.winner)) return state;

  const card = creature.card;
  const cardName = getCardCapabilities(card).nameLower.trim();
  const rules = card.rulesText || '';
  const opponent = getOpponentId(player);
  let nextState = state;

  // Global summon watchers (Emperor Maroll, Vreemah, Scout Cluster, Marching Motherboard, Scream Slicer, Azaghast, Bakkra Horn, Micute, Zaltan)
  nextState = resolveSummonWatchersInTriggers(nextState, player, creature);

  // 0. Survivor Come-Into-Play Abilities
  if (isSurvivorCard(card)) {
    let survivorState = nextState;
    const friendlyBZ = survivorState.players[player].battleZone;

    // Q-tronic Hypermind: draw 1 card for each Survivor in battle zone
    if (cardName.includes('q-tronic hypermind')) {
      const allSurvivors = [
        ...survivorState.players.player.battleZone,
        ...survivorState.players.opponent.battleZone
      ].filter((c) => isSurvivorCard(c.card));
      if (allSurvivors.length > 0) {
        survivorState = drawCards(survivorState, player, allSurvivors.length);
      }
    }

    // Ripple Lotus Q: tap an opponent creature
    const hasRippleLotus = friendlyBZ.some(
      (c) =>
        getCardCapabilities(c.card).nameLower.includes('ripple lotus') ||
        (isSurvivorCard(c.card) && /tap it/i.test(c.card.rulesText || ''))
    );
    if (hasRippleLotus) {
      survivorState = tapChoosableOpponentCreature(
        survivorState,
        player,
        card.id,
        'Ripple Lotus Q',
        'Ripple Lotus Q: Choose an opponent creature to tap (or Skip).',
        'with Survivor ability.',
        targets
      );
    }

    // Forbos, Sanctum Guardian Q: search deck for a spell to hand
    const hasForbos = friendlyBZ.some(
      (c) =>
        getCardCapabilities(c.card).nameLower.includes('forbos') ||
        (isSurvivorCard(c.card) && /take a spell from your deck/i.test(c.card.rulesText || ''))
    );
    if (hasForbos) {
      survivorState = promptOrSearchDeckForCard(
        survivorState,
        player,
        'Forbos, Sanctum Guardian Q',
        'Spell',
        (c) => c.type === 'Spell',
        'hand',
        { interactiveWhenUnset: true }
      );
    }

    // Grave Worm Q: salvage a Survivor from graveyard to hand
    const hasGraveWorm = friendlyBZ.some(
      (c) =>
        getCardCapabilities(c.card).nameLower.includes('grave worm') ||
        (isSurvivorCard(c.card) && /return a survivor from your graveyard/i.test(c.card.rulesText || ''))
    );
    if (hasGraveWorm) {
      if (player === 'player' && survivorState.interactiveHuman) {
        const gyOpts = buildZoneOptions(survivorState, 'player', ['graveyard'], (o) => isSurvivorCard(o.card));
        if (gyOpts.length > 0) {
          survivorState = enqueueInteraction(survivorState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: card.id,
            sourceCardName: 'Grave Worm Q',
            actionKind: 'PLAYER_SALVAGE_GY',
            prompt: 'Grave Worm Q: Return a Survivor from your graveyard to your hand? (Optional)',
            options: gyOpts,
            minSelections: 0,
            maxSelections: 1
          });
        }
      } else {
        survivorState = salvageFromGraveyard(survivorState, player, (c) => isSurvivorCard(c), 'hand');
      }
    }

    // Factory Shell Q: search deck for a Survivor to hand
    const hasFactoryShell = friendlyBZ.some(
      (c) =>
        getCardCapabilities(c.card).nameLower.includes('factory shell') ||
        (isSurvivorCard(c.card) && /take a survivor from your deck/i.test(c.card.rulesText || ''))
    );
    if (hasFactoryShell) {
      survivorState = promptOrSearchDeckForCard(
        survivorState,
        player,
        'Factory Shell Q',
        'Survivor',
        (c) => isSurvivorCard(c),
        'hand',
        { interactiveWhenUnset: true }
      );
    }

    if (
      cardName.includes('q-tronic hypermind') ||
      hasRippleLotus ||
      hasForbos ||
      hasGraveWorm ||
      hasFactoryShell
    ) {
      return survivorState;
    }
  }

  // 0b. Wave Striker CIP Abilities
  if (isWaveStriker(card)) {
    const wsCIPState = resolveWaveStrikerCIP(nextState, player, creature, targets);
    if (wsCIPState) {
      return wsCIPState;
    }
  }

  // 0b2. Hybrid Registry CIP Dispatch
  const registeredCIP = dispatchRegisteredCIP(nextState, player, creature, targets);
  if (registeredCIP) {
    return registeredCIP;
  }

  // 0c. Wind Axe, the Warrior Savage: Destroy 1 opponent blocker + ramp top deck to mana
  if (cardName.includes('wind axe')) {
    const oppBZ = nextState.players[opponent].battleZone;
    const oppBlockers = getChoosableOpponentCreatures(nextState, player, (c) =>
      hasCreatureBlocker(c, oppBZ, nextState.players[player].battleZone, nextState.players[opponent])
    );
    if (player === 'player' && nextState.interactiveHuman && !targets?.length && oppBlockers.length > 0) {
      const opts = buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
        oppBlockers.some((b) => b.instanceId === o.instanceId)
      );
      nextState = rampTopDeckToManaZone(nextState, player, 1);
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: `${card.name}: Choose 1 opponent blocker to destroy.`,
        options: opts,
        minSelections: 1,
        maxSelections: 1
      });
    }
    const chosen = pickTargetByIdOrFallback(nextState, oppBlockers, targets);
    if (chosen) {
      nextState = destroyCreature(nextState, chosen.instanceId);
    }
    return rampTopDeckToManaZone(nextState, player, 1);
  }

  // 0d. Corile (DM-02): Choose one opponent creature and put it ON TOP OF HIS DECK (NOT hand!)
  if (cardName.includes('corile') || /put it on top of his deck/i.test(rules)) {
    const choosableOpp = getChoosableOpponentCreatures(nextState, player);
    if (player === 'player' && nextState.interactiveHuman && !targets?.length && choosableOpp.length > 0) {
      const validIds = new Set(choosableOpp.map((c) => c.instanceId));
      const opts = buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
        validIds.has(o.instanceId)
      );
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_SEND_TOP_DECK',
        prompt: `${card.name}: Choose 1 opponent creature to put on top of their deck.`,
        options: opts,
        minSelections: 1,
        maxSelections: 1
      });
    }
    const chosen = pickTargetByIdOrFallback(nextState, choosableOpp, targets);
    if (chosen) {
      return sendCreatureToTopOfDeck(nextState, chosen.instanceId);
    }
    return nextState;
  }

  // 0e. Emeral (DM-03): Add a card from hand to shields, then put a shield into hand (cannot trigger ST)
  if (cardName === 'emeral') {
    const pState = nextState.players[player];
    if (player === 'player' && nextState.interactiveHuman && !targets?.length && pState.hand.length > 0) {
      const handOpts = buildZoneOptions(nextState, 'player', ['hand']);
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: 'Emeral',
        actionKind: 'EMERAL_HAND_TO_SHIELD',
        prompt: 'Emeral: Choose 1 card from your hand to add to your shields (or Skip).',
        options: handOpts,
        minSelections: 0,
        maxSelections: 1
      });
    }
    if (pState.hand.length > 0) {
      // Pick non-multi-civ / high-cost shield filler from hand
      const sortedHand = [...pState.hand].sort(
        (a, b) => (b.card.isShieldTrigger ? 1 : 0) - (a.card.isShieldTrigger ? 1 : 0)
      );
      const cardToAdd = targets?.[0]
        ? pState.hand.find((c) => c.instanceId === targets[0]) || sortedHand[0]
        : sortedHand[0];
      const sid = makeShieldId(player, pState.shields.length);
      const afterAdd: GameState = {
        ...nextState,
        players: {
          ...nextState.players,
          [player]: {
            ...pState,
            hand: pState.hand.filter((c) => c.instanceId !== cardToAdd.instanceId),
            shields: [...pState.shields, { id: sid, shieldId: sid, card: cardToAdd.card, isBroken: false }]
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `${player} added ${cardToAdd.card.name} from hand to shields using Emeral.`
        ]
      };
      const firstUnbroken = afterAdd.players[player].shields.find((s) => !s.isBroken);
      return firstUnbroken
        ? moveOwnShieldsToHand(afterAdd, player, [firstUnbroken.id], false, 'Emeral')
        : afterAdd;
    }
    return nextState;
  }

  // 0f. Terradragon Gamiratar: When you put this into BZ, opponent may choose a creature in hand and put into BZ (supports Evolution via bait)
  if (cardName.includes('terradragon gamiratar')) {
    const oppState = nextState.players[opponent];
    const handCreatures = oppState.hand.filter((c) =>
      canPutHandCreatureIntoBZ(c.card, oppState.battleZone)
    );
    if (opponent === 'player' && nextState.interactiveHuman && handCreatures.length > 0) {
      const opts = buildZoneOptions(
        nextState,
        'player',
        ['hand'],
        (o) => canPutHandCreatureIntoBZ(o.card, oppState.battleZone)
      );
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'OPPONENT_PUT_CREATURES_HAND_TO_BZ',
        prompt: `${card.name}: You may choose 1 creature from your hand to put into the battle zone.`,
        options: opts,
        minSelections: 0,
        maxSelections: 1
      });
    }
    if (handCreatures.length > 0) {
      const sorted = [...handCreatures].sort(
        (a, b) => (b.card.power ?? 0) - (a.card.power ?? 0)
      );
      const chosen = sorted[0];
      return putCardFromZoneIntoBZWithBait(
        nextState,
        opponent,
        chosen,
        'hand',
        card.id,
        card.name,
        undefined,
        { extraCreatureFields: { summonedTurn: nextState.turn } }
      );
    }
    return nextState;
  }

  // 0g. Fighter Dual Fang: Put top 2 cards of deck into mana zone
  if (cardName.includes('fighter dual fang')) {
    return rampTopDeckToManaZone(nextState, player, 2);
  }

  // 0h. Magmarex: Destroy all creatures that have power 1000
  if (cardName.includes('magmarex')) {
    const exact1000 = [...nextState.players.player.battleZone, ...nextState.players.opponent.battleZone]
      .filter((c) => getCreatureEffectivePower(c, false, nextState.players[c.owner], nextState.players[getOpponentId(c.owner)], nextState.activePlayer !== c.owner, nextState) === 1000)
      .map((c) => c.instanceId);
    return destroyCreaturesBatch(nextState, exact1000);
  }

  // 0i. Scarlet Skyterror: Destroy all creatures in both battle zones that have Blocker
  if (
    cardName.includes('scarlet skyterror') ||
    /when you put this creature into the battle zone,\s*destroy all creatures that have "?blocker"?/i.test(
      rules
    )
  ) {
    const blockerIds: string[] = [];
    for (const pid of ['player', 'opponent'] as const) {
      const ownerState = nextState.players[pid];
      const oppState = nextState.players[getOpponentId(pid)];
      for (const c of ownerState.battleZone) {
        if (hasCreatureBlocker(c, ownerState.battleZone, oppState.battleZone, ownerState)) {
          blockerIds.push(c.instanceId);
        }
      }
    }
    if (blockerIds.length === 0) {
      return {
        ...nextState,
        actionLog: [
          ...nextState.actionLog,
          `${card.name} entered the battle zone, but no creatures with Blocker were present.`
        ]
      };
    }
    return destroyCreaturesBatch(nextState, blockerIds);
  }

  // 1. Bouncing Creature CIP Effect (Aqua Surfer, Aqua Sniper, Unicorn Fish, etc.)
  const bounceMatch = rules.match(
    /when you put this creature into the battle zone.*return (?:a|one|up to (\d+)|(\d+)) creatures? .* to (?:its|their) owner's hand/i
  );
  if (
    cardName.includes('aqua surfer') ||
    cardName.includes('aqua sniper') ||
    cardName.includes('unicorn fish') ||
    Boolean(bounceMatch)
  ) {
    let bounceCount = 1;
    if (
      cardName.includes('aqua sniper') ||
      (bounceMatch && (bounceMatch[1] === '2' || bounceMatch[2] === '2'))
    ) {
      bounceCount = 2;
    }

    const choosableOpp = getChoosableOpponentCreatures(nextState, player);
    let targetsToBounce: string[] = [];
    if (targets && targets.length > 0) {
      const allLegalIds = new Set([
        ...choosableOpp.map((c) => c.instanceId),
        ...nextState.players[player].battleZone.map((c) => c.instanceId)
      ]);
      targetsToBounce = targets.filter((id) => allLegalIds.has(id)).slice(0, bounceCount);
    } else if (player === 'player' && nextState.interactiveHuman) {
      const choosableOppIds = new Set(choosableOpp.map((c) => c.instanceId));
      const bzOpts = [
        ...buildZoneOptions(nextState, opponent, ['battleZone'], (o) => choosableOppIds.has(o.instanceId)),
        ...buildZoneOptions(nextState, player, ['battleZone'])
      ];
      if (bzOpts.length > 0) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'OPPONENT_BOUNCE_BZ',
          prompt: `${card.name}: Choose up to ${bounceCount} creature(s) in the battle zone to return to hand (or Skip).`,
          options: bzOpts,
          minSelections: 0,
          maxSelections: Math.min(bounceCount, bzOpts.length)
        });
      }
      return nextState;
    } else {
      if (choosableOpp.length > 0) {
        const sorted = [...choosableOpp].sort((a, b) => effPowerOf(nextState, b) - effPowerOf(nextState, a));
        targetsToBounce = sorted.slice(0, bounceCount).map((c) => c.instanceId);
      }
    }

    for (const tid of targetsToBounce) {
      nextState = bounceCreature(nextState, tid);
    }
    return nextState;
  }

  // 2. Tapping Opponent Creature CIP Effect (Miele, Kolon)
  const tapMatch =
    rules.match(
      /when you put this creature into the battle zone.*tap (?:1|one) of your opponent's creatures/i
    ) ||
    rules.match(
      /when you put this creature into the battle zone.*choose (?:1|one) of your opponent's creatures .* and tap it/i
    );
  if (cardName.includes('miele') || cardName.includes('kolon') || Boolean(tapMatch)) {
    return tapChoosableOpponentCreature(
      nextState,
      player,
      card.id,
      card.name,
      `${card.name}: Choose 1 opponent creature to tap (or Skip).`,
      `with ${card.name}.`,
      targets
    );
  }

  // 3. Fortress Shell (DM-02): Choose up to 2 cards in opponent's mana zone and put them into graveyard
  if (cardName.includes('fortress shell')) {
    const oppManaOpts = buildZoneOptions(nextState, opponent, ['manaZone']);
    if (oppManaOpts.length === 0) return nextState;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'OPPONENT_MANA_TO_GY',
        prompt: `${card.name}: Choose up to 2 cards in your opponent's mana zone to put into his graveyard.`,
        options: oppManaOpts,
        minSelections: 0,
        maxSelections: Math.min(2, oppManaOpts.length),
        contextData: { causedByPlayer: player }
      });
    }
    const oppState = nextState.players[opponent];
    const targetIds =
      targets && targets.length > 0
        ? targets.slice(0, 2)
        : oppState.manaZone.slice(0, 2).map((m) => m.instanceId);
    return moveManaCardsToGraveyard(nextState, opponent, targetIds, {
      causedByPlayer: player,
      sourceCardId: card.id,
      sourceCardName: card.name
    });
  }

  // 3b. Shield Burn CIP Effects (Gajirabute, Vile Centurion / Core-Crash Lizard / multi-shield burn)
  const burnShieldMatch = rules.match(
    /choose up to (\d+) of your opponent's shields and put them into (?:his|their) graveyard/i
  );
  const singleShieldBurnMatch = rules.match(
    /choose (?:one|1) of your opponent's shields and put it into (?:his|their) graveyard/i
  );
  if (
    cardName.includes('gajirabute') ||
    cardName.includes('core-crash lizard') ||
    Boolean(burnShieldMatch) ||
    Boolean(singleShieldBurnMatch)
  ) {
    const isSingleMandatory =
      cardName.includes('gajirabute') ||
      cardName.includes('core-crash lizard') ||
      (Boolean(singleShieldBurnMatch) && !burnShieldMatch);
    const count = burnShieldMatch ? parseInt(burnShieldMatch[1], 10) : 1;
    const oppShieldOpts = buildZoneOptions(nextState, opponent, ['shields'], undefined, { hideCards: true });
    const oppHasMeloppe = nextState.players[opponent].battleZone.some((c) =>
      getCardCapabilities(c.card).nameLower.includes('meloppe')
    );
    const casterHasMeloppe = nextState.players[player].battleZone.some((c) =>
      getCardCapabilities(c.card).nameLower.includes('meloppe')
    );
    const oppChooses = oppHasMeloppe || casterHasMeloppe;
    if (oppChooses) {
      if (opponent === 'player' && nextState.interactiveHuman && !targets?.length && oppShieldOpts.length > 0) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'PLAYER_SHIELD_TO_GY',
          prompt: `${card.name} (Meloppe): Choose ${isSingleMandatory ? '1 of your shields' : `up to ${count} of your shields`} to put into your graveyard.`,
          options: oppShieldOpts,
          minSelections: isSingleMandatory ? 1 : 0,
          maxSelections: Math.min(count, oppShieldOpts.length)
        });
      }
      return destroyOpponentShields(nextState, player, count, targets);
    }
    if (player === 'player' && nextState.interactiveHuman && !targets?.length && oppShieldOpts.length > 0) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_BURN_OPP_SHIELD',
        prompt: `${card.name}: Choose ${isSingleMandatory ? '1 opponent shield' : `up to ${count} opponent shield(s)`} to put into graveyard (no Shield Trigger).`,
        options: oppShieldOpts,
        minSelections: isSingleMandatory ? 1 : 0,
        maxSelections: Math.min(count, oppShieldOpts.length)
      });
    }
    return destroyOpponentShields(nextState, player, count, targets);
  }

  if (
    cardName.includes('aqua patrol') ||
    /choose (?:1|one) of your opponent's shields and put it into (?:his|their) deck/i.test(rules)
  ) {
    const oppShields = nextState.players[opponent].shields.filter((s) => !s.isBroken);
    if (oppShields.length === 0) return nextState;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      const opts = buildZoneOptions(nextState, opponent, ['shields'], undefined, { hideCards: true });
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_SHIELD_TO_DECK',
        prompt: `${card.name}: Choose 1 opponent shield to put into their deck.`,
        options: opts,
        minSelections: 0,
        maxSelections: 1
      });
    }
    const targetShield =
      targets && targets.length > 0
        ? oppShields.find((s) => s.id === targets[0] || s.shieldId === targets[0]) || oppShields[0]
        : oppShields[0];
    const nextShields = nextState.players[opponent].shields.filter((s) => s.id !== targetShield.id);
    const deckCard: CardInstance = {
      instanceId: targetShield.id,
      card: targetShield.card,
      owner: opponent
    };
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [opponent]: {
          ...nextState.players[opponent],
          shields: nextShields,
          deck: [...nextState.players[opponent].deck, deckCard]
        }
      },
      actionLog: [
        ...nextState.actionLog,
        `${player} returned an opponent shield to their deck with ${card.name}.`
      ]
    };
  }

  if (cardName.includes('berochika')) {
    const curShieldCount = nextState.players[player].shields.filter((s) => !s.isBroken).length;
    return curShieldCount >= 5 ? addShieldFromDeck(nextState, player, 1) : nextState;
  }

  if (
    !cardName.includes('berochika') &&
    !/if you have \d+ or more shields/i.test(rules) &&
    (cardName.includes('sven') ||
      /when you put this creature into the battle zone.*add the top card of your deck to your shields/i.test(
        rules
      ))
  ) {
    return addShieldFromDeck(nextState, player, 1);
  }

  // 4. Mana Ramp CIP Effect (Bronze-Arm Tribe, Torcon — exclude Wave Striker cards like Uncanny Turnip)
  const rampCountMatch = !isWaveStriker(creature.card)
    ? rules.match(
        /when you put this creature into the battle zone.*put the top (?:(\d+) cards?|card) of your deck into your mana zone/i
      )
    : null;
  if (
    cardName.includes('bronze-arm tribe') ||
    cardName.includes('torcon') ||
    Boolean(rampCountMatch)
  ) {
    const count = rampCountMatch?.[1] ? parseInt(rampCountMatch[1], 10) : 1;
    return rampTopDeckToManaZone(nextState, player, count);
  }

  // 5. Card Draw CIP Effects
  if (cardName.includes('illusionary merfolk')) {
    const friendlyBZ = nextState.players[player].battleZone;
    const hasOtherCyberLord = friendlyBZ.some(
      (c) =>
        c.instanceId !== creature.instanceId &&
        getCreatureRaces(c).some((r) => normalizeRace(r) === 'cyberlord')
    );
    if (!hasOtherCyberLord) return nextState;
    return drawCards(nextState, player, 3);
  }

  const drawCIPMatch = !isWaveStriker(creature.card)
    ? rules.match(/when you put this creature into the battle zone.*draw (?:up to )?(?:a|1|(\d+)) cards?/i)
    : null;
  if (
    !cardName.includes('wily carpenter') &&
    !/then discard \d+ cards? from your hand/i.test(rules) &&
    (cardName.includes('aqua hulcus') ||
      cardName.includes('magris') ||
      cardName.includes('king ripped-hide') ||
      Boolean(drawCIPMatch))
  ) {
    let count = 1;
    if (cardName.includes('king ripped-hide')) count = 2;
    else if (drawCIPMatch?.[1]) count = parseInt(drawCIPMatch[1], 10);
    const isUpToDraw = /\bdraw up to (\d+)\b/i.test(rules);
    if (
      player === 'player' &&
      nextState.interactiveHuman &&
      (/you may/i.test(rules) || isUpToDraw || cardName.includes('aqua hulcus') || cardName.includes('magris')) &&
      nextState.players[player].deck.length > 0
    ) {
      if (isUpToDraw) {
        const maxDraw = Math.min(count, nextState.players[player].deck.length);
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'CHOOSE_NUMBER',
          prompt: `${card.name}: Draw up to ${maxDraw} card(s). Choose how many to draw:`,
          options: [],
          raceOptions: Array.from({ length: maxDraw + 1 }, (_, i) => String(maxDraw - i)),
          minSelections: 1,
          maxSelections: 1
        });
      }
      return enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: card.id,
        sourceInstanceId: creature.instanceId,
        abilityName: card.name,
        effectType: 'DRAW',
        drawCount: count,
        prompt: `${card.name}: Draw ${count} card(s)?`
      });
    }
    return drawCards(nextState, player, count);
  }

  // 6. Masked Horror or generic CIP Discard Effect (exclude Wave Striker cards like Jagila)
  if (
    cardName.includes('masked horror') ||
    (!isWaveStriker(creature.card) &&
      /when you put this creature into the battle zone/i.test(rules) &&
      /opponent discards (?:a|1|(\d+)) cards? at random/i.test(rules))
  ) {
    const discardMatch = rules.match(/opponent discards (?:a|1|(\d+)) cards? at random/i);
    const count = discardMatch?.[1] ? parseInt(discardMatch[1], 10) : 1;
    return discardRandomHandCards(nextState, opponent, count);
  }

  // 7. Rayla, Truth Enforcer (Search Deck for Spell)
  if (
    cardName.includes('rayla') ||
    (/when you put this creature into the battle zone.*search your deck/i.test(rules) &&
      /take a spell from your deck/i.test(rules))
  ) {
    return searchDeckForCard(nextState, player, (c) => c.type === 'Spell', 'hand', { shuffleAfter: true });
  }

  // 8. Gigargon (Graveyard Salvage for Creatures)
  if (
    cardName.includes('gigargon') ||
    /when you put this creature into the battle zone.*return up to (\d+) creatures from your graveyard to your hand/i.test(
      rules
    )
  ) {
    const salvageMatch = rules.match(/return up to (\d+) creatures from your graveyard to your hand/i);
    const salvageCount = salvageMatch ? parseInt(salvageMatch[1], 10) : 2;
    if (player === 'player' && nextState.interactiveHuman && !targets?.length) {
      const gyOpts = buildZoneOptions(nextState, 'player', ['graveyard'], (o) => o.card.type.includes('Creature'));
      if (gyOpts.length > 0) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${card.name}: Return up to ${salvageCount} creature(s) from your graveyard to your hand.`,
          options: gyOpts,
          minSelections: 0,
          maxSelections: Math.min(salvageCount, gyOpts.length)
        });
      }
      return nextState;
    }
    for (let i = 0; i < salvageCount; i++) {
      const hasCreature = nextState.players[player].graveyard.some((ci) =>
        ci.card.type.includes('Creature')
      );
      if (!hasCreature) break;
      nextState = salvageFromGraveyard(
        nextState,
        player,
        (c) => c.type.includes('Creature'),
        'hand'
      );
    }
    return nextState;
  }

  // 9. Swamp Worm / Storm Shell / Rothus / Dolmarks ("opponent chooses") & Zone CIP triggers
  if (cardName.includes('swamp worm')) {
    const oppBZ = nextState.players[opponent].battleZone;
    if (oppBZ.length === 0) return nextState;
    if (opponent === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: `${card.name}: Choose 1 of your creatures in the battle zone to destroy.`,
        options: buildZoneOptions(nextState, 'player', ['battleZone']),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const lowest = [...oppBZ].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
    return destroyCreature(nextState, lowest.instanceId);
  }

  if (cardName.includes('storm shell')) {
    const oppBZ = nextState.players[opponent].battleZone;
    if (oppBZ.length === 0) return nextState;
    if (opponent === 'player' && nextState.interactiveHuman && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'OPPONENT_MANA_SEND_BZ',
        prompt: `${card.name}: Choose 1 of your creatures in the battle zone to put into your mana zone.`,
        options: buildZoneOptions(nextState, 'player', ['battleZone']),
        minSelections: 1,
        maxSelections: 1
      });
    }
    const lowest = [...oppBZ].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
    return sendCreatureToManaZone(nextState, lowest.instanceId);
  }

  if (cardName.includes('rothus, the traveler')) {
    const ownBZ = nextState.players[player].battleZone;
    if (player === 'player' && nextState.interactiveHuman && ownBZ.length > 0 && !targets?.length) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'OPPONENT_SACRIFICE_BZ',
        prompt: `${card.name}: First choose 1 of your own creatures to destroy.`,
        options: buildZoneOptions(nextState, 'player', ['battleZone']),
        minSelections: 1,
        maxSelections: 1,
        contextData: { thenOppWeakestDestroy: true }
      });
    }
    if (ownBZ.length > 0) {
      const ownLowest = [...ownBZ].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
      nextState = destroyCreature(nextState, ownLowest.instanceId);
    }
    const oppBZ = nextState.players[opponent].battleZone;
    if (oppBZ.length > 0) {
      if (opponent === 'player' && nextState.interactiveHuman) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'OPPONENT_SACRIFICE_BZ',
          prompt: `${card.name}: Choose 1 of your creatures in the battle zone to destroy.`,
          options: buildZoneOptions(nextState, 'player', ['battleZone']),
          minSelections: 1,
          maxSelections: 1
        });
      }
      const oppLowest = [...oppBZ].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
      nextState = destroyCreature(nextState, oppLowest.instanceId);
    }
    return nextState;
  }

  if (cardName.includes('aqua deformer') || cardName === 'shtra') {
    const count = cardName.includes('aqua deformer') ? 2 : 1;
    for (const pid of [player, opponent]) {
      const pS = nextState.players[pid];
      if (pS.manaZone.length === 0) continue;
      const pickCount = Math.min(count, pS.manaZone.length);
      if (pid === 'player' && nextState.interactiveHuman && !targets?.length) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'PLAYER_MANA_RECOVERY',
          prompt: `${card.name}: Choose ${pickCount} card(s) in your mana zone to return to your hand.`,
          options: buildZoneOptions(nextState, 'player', ['manaZone']),
          minSelections: pickCount,
          maxSelections: pickCount
        });
      } else {
        const ret = pS.manaZone.slice(0, pickCount);
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [pid]: {
              ...pS,
              manaZone: pS.manaZone.slice(pickCount),
              hand: [...pS.hand, ...ret.map((m) => ({ instanceId: m.instanceId, card: m.card, owner: pid }))]
            }
          },
          actionLog: [...nextState.actionLog, `${card.name}: ${pid} returned ${ret.length} card(s) from mana zone to hand.`]
        };
      }
    }
    return nextState;
  }

  if (cardName.includes('poisonous mushroom')) {
    const handOpts = buildZoneOptions(nextState, player, ['hand']);
    if (handOpts.length > 0 && player === 'player' && nextState.interactiveHuman) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_HAND_TO_MANA',
        prompt: `${card.name}: Put 1 card from your hand into your mana zone? (Optional)`,
        options: handOpts,
        minSelections: 0,
        maxSelections: 1
      });
    }
    return nextState;
  }

  if (cardName.includes('thorny mandra')) {
    const gyOpts = buildZoneOptions(nextState, player, ['graveyard'], (o) => o.card.type.includes('Creature'));
    if (gyOpts.length > 0 && player === 'player' && nextState.interactiveHuman) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_GRAVEYARD_TO_MANA',
        prompt: `${card.name}: Put 1 creature from your graveyard into your mana zone? (Optional)`,
        options: gyOpts,
        minSelections: 0,
        maxSelections: 1
      });
    }
    if (gyOpts.length > 0) {
      const picked = gyOpts[0];
      const pS = nextState.players[player];
      const gyCard = pS.graveyard.find((g) => g.instanceId === picked.instanceId);
      if (gyCard) {
        return {
          ...nextState,
          players: {
            ...nextState.players,
            [player]: {
              ...pS,
              graveyard: pS.graveyard.filter((g) => g.instanceId !== gyCard.instanceId),
              manaZone: [...pS.manaZone, toManaCard(gyCard)]
            }
          }
        };
      }
    }
    return nextState;
  }

  if (cardName.includes('wily carpenter')) {
    nextState = drawCards(nextState, player, 2);
    if (nextState.players[player].hand.length > 0) {
      const dCount = Math.min(2, nextState.players[player].hand.length);
      if (player === 'player' && nextState.interactiveHuman) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'PLAYER_DISCARD_FROM_HAND',
          prompt: `${card.name}: Choose ${dCount} card(s) from your hand to discard.`,
          options: buildZoneOptions(nextState, 'player', ['hand']),
          minSelections: dCount,
          maxSelections: dCount
        });
      }
      nextState = discardRandomHandCards(nextState, player, dCount);
    }
    return nextState;
  }

  if (cardName.includes('skeleton thief')) {
    const gyOpts = buildZoneOptions(nextState, player, ['graveyard'], (o) =>
      (o.card.races || []).some((r) => normalizeRace(r) === 'livingdead')
    );
    if (gyOpts.length > 0 && player === 'player' && nextState.interactiveHuman) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_SALVAGE_GY',
        prompt: `${card.name}: Return a Living Dead from your graveyard to your hand? (Optional)`,
        options: gyOpts,
        minSelections: 0,
        maxSelections: 1
      });
    }
    return salvageFromGraveyard(
      nextState,
      player,
      (c) => (c.races || []).some((r) => normalizeRace(r) === 'livingdead'),
      'hand'
    );
  }

  if (cardName.includes('dimension splitter')) {
    const isDragon = (c: typeof card) =>
      (c.races || []).some((r) => {
        const nr = normalizeRace(r);
        return nr.includes('dragon') && !nr.includes('dragonoid');
      });
    const gyOpts = buildZoneOptions(nextState, player, ['graveyard'], (o) => isDragon(o.card));
    if (gyOpts.length > 0 && player === 'player' && nextState.interactiveHuman) {
      return enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: card.id,
        sourceCardName: card.name,
        actionKind: 'PLAYER_SALVAGE_GY',
        prompt: `${card.name}: Return Dragon creatures from your graveyard to your hand?`,
        options: gyOpts,
        minSelections: 0,
        maxSelections: gyOpts.length
      });
    }
    if (targets && targets.length > 0) {
      return salvageFromGraveyard(nextState, player, isDragon, 'hand', {
        pickMostRecent: true,
        specificInstanceId: targets[0]
      });
    }
    // Return ALL Dragons (excluding Dragonoid) from graveyard to hand
    const pS = nextState.players[player];
    const returned = pS.graveyard.filter((g) => isDragon(g.card));
    if (returned.length === 0) return nextState;
    const retSet = new Set(returned.map((g) => g.instanceId));
    return {
      ...nextState,
      players: {
        ...nextState.players,
        [player]: {
          ...pS,
          graveyard: pS.graveyard.filter((g) => !retSet.has(g.instanceId)),
          hand: [...pS.hand, ...returned]
        }
      },
      actionLog: [
        ...nextState.actionLog,
        `${card.name} returned ${returned.length} Dragon creature(s) from graveyard to hand.`
      ]
    };
  }

  if (cardName.includes('stratosphere giant')) {
    const oppHandOpts = buildZoneOptions(
      nextState,
      opponent,
      ['hand'],
      (o) => o.card.type === 'Creature' && !o.card.isEvolution
    );
    if (oppHandOpts.length > 0) {
      if (opponent === 'player' && nextState.interactiveHuman) {
        return enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'OPPONENT_PUT_CREATURES_HAND_TO_BZ',
          prompt: `${card.name}: You may choose up to 2 non-evolution creatures in your hand to put into the battle zone.`,
          options: oppHandOpts,
          minSelections: 0,
          maxSelections: Math.min(2, oppHandOpts.length)
        });
      }
      const pOpp = nextState.players[opponent];
      const sorted = oppHandOpts
        .sort((a, b) => (b.card.power ?? 0) - (a.card.power ?? 0))
        .slice(0, 2);
      const putSet = new Set(sorted.map((s) => s.instanceId));
      const summoned: CreatureInstance[] = sorted.map((s) => ({
        instanceId: s.instanceId,
        card: s.card,
        owner: opponent,
        isTapped: false,
        summonedTurn: nextState.turn,
        powerModifier: 0
      }));
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [opponent]: {
            ...pOpp,
            hand: pOpp.hand.filter((h) => !putSet.has(h.instanceId)),
            battleZone: [...pOpp.battleZone, ...summoned]
          }
        }
      };
      for (const s of summoned) {
        nextState = triggerCIP(nextState, opponent, s);
      }
    }
    return nextState;
  }

  if (cardName.includes('dolmarks')) {
    const pSelf = nextState.players[player];
    if (pSelf.battleZone.length > 0) {
      const ownLowest = [...pSelf.battleZone].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
      nextState = destroyCreature(nextState, ownLowest.instanceId);
    }
    const pSelfAfter = nextState.players[player];
    if (pSelfAfter.manaZone.length > 0) {
      nextState = moveManaCardsToGraveyard(nextState, player, [pSelfAfter.manaZone[0].instanceId], {
        causedByPlayer: player,
        sourceCardId: card.id,
        sourceCardName: card.name
      });
    }
    const pOpp = nextState.players[opponent];
    if (pOpp.battleZone.length > 0) {
      if (opponent === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'OPPONENT_SACRIFICE_BZ',
          prompt: `${card.name}: Choose 1 of your creatures to destroy.`,
          options: buildZoneOptions(nextState, 'player', ['battleZone']),
          minSelections: 1,
          maxSelections: 1
        });
      } else {
        const oppLowest = [...pOpp.battleZone].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
        nextState = destroyCreature(nextState, oppLowest.instanceId);
      }
    }
    const pOppAfter = nextState.players[opponent];
    if (pOppAfter.manaZone.length > 0) {
      if (opponent === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: card.id,
          sourceCardName: card.name,
          actionKind: 'PLAYER_MANA_TO_GY',
          prompt: `${card.name}: Choose 1 card in your mana zone to put into your graveyard.`,
          options: buildZoneOptions(nextState, 'player', ['manaZone']),
          minSelections: 1,
          maxSelections: 1,
          contextData: { causedByPlayer: player }
        });
      } else {
        nextState = moveManaCardsToGraveyard(nextState, opponent, [pOppAfter.manaZone[0].instanceId], {
          causedByPlayer: player,
          sourceCardId: card.id,
          sourceCardName: card.name
        });
      }
    }
    return nextState;
  }

  return nextState;
}

// ============================================================================
// 2. ON-ATTACK TRIGGERS
// ============================================================================

/**
 * Dispatches on-attack abilities ("Whenever this creature attacks...").
 */
export function triggerAttack(
  state: GameState,
  player: PlayerId,
  attacker: CreatureInstance,
  target: AttackTarget
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const rules = attacker.card.rulesText || '';
  const nameLower = getCardCapabilities(attacker.card).nameLower;
  const opponent = getOpponentId(player);
  let nextState = state;

  const registeredAtk = dispatchRegisteredAttack(nextState, player, attacker, target);
  if (registeredAtk) {
    nextState = registeredAtk;
  }

  // Headlong Giant: "Whenever this creature attacks, discard a card from your hand."
  if (nameLower.includes('headlong giant') && nextState.players[player].hand.length > 0) {
    if (player === 'player' && nextState.interactiveHuman) {
      nextState = enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceCardName: attacker.card.name,
        actionKind: 'PLAYER_DISCARD_FROM_HAND',
        prompt: `${attacker.card.name}: Choose 1 card from your hand to discard.`,
        options: buildZoneOptions(nextState, 'player', ['hand']),
        minSelections: 1,
        maxSelections: 1
      });
    } else {
      nextState = discardHandCardsByIndices(nextState, player, [0], 'discarded (Headlong Giant)');
    }
  }

  // Überdragon Bajula: "Whenever this creature attacks, choose up to 2 cards in your opponent's mana zone. Your opponent puts those cards into his graveyard."
  if (nameLower.includes('überdragon bajula') || nameLower.includes('uberdragon bajula')) {
    const oppState = nextState.players[opponent];
    const burnCount = Math.min(2, oppState.manaZone.length);
    if (burnCount > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_MANA_TO_GY',
          prompt: `${attacker.card.name}: Choose up to ${burnCount} card(s) in opponent's mana zone to put into their graveyard.`,
          options: buildZoneOptions(nextState, opponent, ['manaZone']),
          minSelections: 0,
          maxSelections: burnCount,
          contextData: { causedByPlayer: player }
        });
      } else {
        const lostIds = oppState.manaZone.slice(0, burnCount).map((m) => m.instanceId);
        nextState = moveManaCardsToGraveyard(nextState, opponent, lostIds, {
          causedByPlayer: player,
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          reasonLog: `Überdragon Bajula destroyed ${burnCount} card(s) in ${opponent}'s mana zone!`
        });
      }
    }
  }

  // Wise Starnoid: "Whenever this creature attacks or leaves the battle zone, add the card on top of your deck to your shields face-down."
  if (nameLower.includes('wise starnoid')) {
    nextState = addShieldFromDeck(nextState, player, 1);
  }

  // Aura Pegasus: "Whenever this creature attacks or leaves the battle zone, reveal the top card of your deck..."
  if (nameLower.includes('aura pegasus')) {
    nextState = resolveAuraPegasusTopDeckReveal(nextState, player);
  }

  // Armored Warrior Quelos: each puts a non-fire mana card to graveyard
  if (nameLower.includes('quelos')) {
    for (const pid of [player, opponent]) {
      const ps = nextState.players[pid];
      const nonFireOpts = buildZoneOptions(
        nextState,
        pid,
        ['manaZone'],
        (o) => !getCardCivilizations(o.card).includes('Fire')
      );
      if (nonFireOpts.length > 0) {
        if (pid === 'player' && nextState.interactiveHuman) {
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: attacker.card.id,
            sourceCardName: attacker.card.name,
            actionKind: 'PLAYER_MANA_TO_GY',
            prompt: 'Armored Warrior Quelos: Choose 1 non-Fire card in your mana zone to put into your graveyard.',
            options: nonFireOpts,
            minSelections: 1,
            maxSelections: 1,
            contextData: { causedByPlayer: player }
          });
        } else {
          const lost = ps.manaZone.find((m) => !getCardCivilizations(m.card).includes('Fire'));
          if (lost) {
            nextState = moveManaCardsToGraveyard(nextState, pid, [lost.instanceId], {
              causedByPlayer: player,
              sourceCardId: attacker.card.id,
              sourceCardName: attacker.card.name,
              reasonLog: `Quelos sent ${lost.card.name} from ${pid}'s mana zone to graveyard.`
            });
          }
        }
      }
    }
  }

  // 1. On-Attack Card Draw (Chaos Fish, Aqua Grappler, then standard draw triggers)
  if (nameLower.includes('chaos fish')) {
    const otherWaterCount = nextState.players[player].battleZone.filter(
      (c) => c.instanceId !== attacker.instanceId && getCardCivilizations(c.card).includes('Water')
    ).length;
    if (otherWaterCount > 0) {
      if (player === 'player' && nextState.interactiveHuman && nextState.players[player].deck.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceInstanceId: attacker.instanceId,
          abilityName: attacker.card.name,
          effectType: 'DRAW',
          drawCount: otherWaterCount,
          prompt: `${attacker.card.name}: Draw ${otherWaterCount} card(s) for your other Water creatures?`
        });
      } else {
        nextState = drawCards(nextState, player, otherWaterCount);
      }
    }
  } else if (nameLower.includes('aqua grappler')) {
    const otherTappedCount = nextState.players[player].battleZone.filter(
      (c) => c.instanceId !== attacker.instanceId && c.isTapped
    ).length;
    if (otherTappedCount > 0) {
      if (player === 'player' && nextState.interactiveHuman && nextState.players[player].deck.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceInstanceId: attacker.instanceId,
          abilityName: attacker.card.name,
          effectType: 'DRAW',
          drawCount: otherTappedCount,
          prompt: `${attacker.card.name}: Draw ${otherTappedCount} card(s) for your other tapped creatures?`
        });
      } else {
        nextState = drawCards(nextState, player, otherTappedCount);
      }
    }
  }

  const drawMatch =
    !nameLower.includes('chaos fish') && !nameLower.includes('aqua grappler')
      ? rules.match(
          /whenever this creature attacks.*(?:you may )?draw (?:up to )?(?:a|1|(\d+)) cards?/i
        )
      : null;
  if (
    !nameLower.includes('chaos fish') &&
    !nameLower.includes('aqua grappler') &&
    (nameLower.includes('snarling net') ||
      (nameLower.includes('galiac') && /draw/i.test(rules)) ||
      nameLower.includes('hypersquid walter') ||
      Boolean(drawMatch))
  ) {
    const drawCount = drawMatch?.[1] ? parseInt(drawMatch[1], 10) : 1;
    if (player === 'player' && nextState.interactiveHuman && /you may/i.test(rules) && nextState.players[player].deck.length > 0) {
      nextState = enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceInstanceId: attacker.instanceId,
        abilityName: attacker.card.name,
        effectType: 'DRAW',
        drawCount,
        prompt: `${attacker.card.name}: Attack trigger — draw ${drawCount} card(s)?`
      });
    } else {
      nextState = drawCards(nextState, player, drawCount);
    }
  }

  // 2. On-Attack Opponent Discard (strip Turbo Rush prefix so unmet Turbo Rush never misfires)
  const nonTrRules = stripTurboRushAbilityText(rules);
  const discardMatch =
    nonTrRules.match(
      /whenever this creature attacks.*(?:your )?opponent discards (?:a|1|(\d+)) cards?(?: at random)?/i
    ) || nonTrRules.match(/whenever this creature attacks.*opponent discards a card/i);
  if (nameLower.includes('gigamantis') || Boolean(discardMatch)) {
    const discardCount = discardMatch?.[1] ? parseInt(discardMatch[1], 10) : 1;
    nextState = discardRandomHandCards(nextState, opponent, discardCount);
  }

  // 2b. Survivor Attack Triggers (Split-Head Hydroturtle Q & Skullsweeper Q)
  if (isSurvivorCard(attacker.card)) {
    const friendlyBZ = state.players[player].battleZone;
    const survivorAbilities = getSurvivorSharedAbilities(friendlyBZ);

    if (survivorAbilities.hasAttackDraw) {
      const alreadyDrawn =
        Boolean(drawMatch) ||
        nameLower.includes('snarling net') ||
        nameLower.includes('hypersquid walter') ||
        (nameLower.includes('galiac') && /draw/i.test(rules));
      if (!alreadyDrawn) {
        if (player === 'player' && nextState.interactiveHuman !== false && nextState.players[player].deck.length > 0 && !nextState.pendingInteraction) {
          nextState = {
            ...nextState,
            pendingInteraction: {
              type: 'OPTIONAL_CHOICE',
              player: 'player',
              sourceCardId: attacker.card.id,
              abilityName: 'Split-Head Hydroturtle Q',
              prompt:
                'Whenever this creature attacks, you may draw a card. Do you want to draw a card?',
              effectType: 'DRAW',
              drawCount: 1
            }
          };
        } else {
          nextState = drawCards(nextState, player, 1);
        }
      }
    }

    if (survivorAbilities.hasAttackDiscard) {
      const alreadyDiscarded =
        Boolean(discardMatch) ||
        nameLower.includes('gigamantis');
      if (!alreadyDiscarded) {
        if (opponent === 'player' && nextState.interactiveHuman && nextState.players['player'].hand.length > 0) {
          const handOpts = buildZoneOptions(nextState, 'player', ['hand']);
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: attacker.card.id,
            sourceCardName: 'Skullsweeper Q',
            actionKind: 'OPPONENT_DISCARD_HAND',
            prompt: 'Skullsweeper Q: Choose 1 card from your hand to discard.',
            options: handOpts,
            minSelections: 1,
            maxSelections: 1
          });
        } else {
          nextState = discardRandomHandCards(nextState, opponent, 1);
        }
      }
    }
  }

  // 3. On-Attack Shield Add
  if (
    nameLower.includes('cosmic wing') ||
    /whenever this creature attacks[^.]*add the top card of your deck to your shields/i.test(rules)
  ) {
    nextState = addShieldFromDeck(nextState, player, 1);
  }

  // 4. On-Attack Destruction
  if (nameLower.includes('three-eyed dragonfly')) {
    const others = nextState.players[player].battleZone.filter(
      (c) => c.instanceId !== attacker.instanceId
    );
    if (others.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        const idSet = new Set(others.map((c) => c.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SACRIFICE_BZ',
          prompt: `${attacker.card.name}: You may destroy 1 of your other creatures to give it +2000 power and Double Breaker.`,
          options: buildZoneOptions(nextState, 'player', ['battleZone'], (o) => idSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1,
          contextData: { buffThreeEyedDragonflyId: attacker.instanceId }
        });
      } else {
        const weakest = [...others].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
        nextState = destroyCreature(nextState, weakest.instanceId);
        if (wasCreatureDestroyedToGraveyard(nextState, player, weakest.instanceId)) {
          nextState = {
            ...nextState,
            players: {
              ...nextState.players,
              [player]: {
                ...nextState.players[player],
                battleZone: nextState.players[player].battleZone.map((c) =>
                  c.instanceId === attacker.instanceId
                    ? { ...c, powerModifier: (c.powerModifier || 0) + 2000, tempDoubleBreaker: true }
                    : c
                )
              }
            },
            actionLog: [
              ...nextState.actionLog,
              `${attacker.card.name} destroyed ${weakest.card.name} to gain +2000 power and Double Breaker until end of turn.`
            ]
          };
        }
      }
    }
  }

  const destroyBlockerMatch = nonTrRules.match(
    /whenever this creature attacks.*destroy (?:one|1) of your opponent's creatures that has ["']?blocker["']?/i
  );
  if (destroyBlockerMatch) {
    const oppBZ = nextState.players[opponent].battleZone;
    const oppBlockers = getChoosableOpponentCreatures(nextState, player, (c) =>
      hasCreatureBlocker(c, oppBZ, nextState.players[player].battleZone, nextState.players[opponent])
    );
    if (oppBlockers.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        const idSet = new Set(oppBlockers.map((c) => c.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_DESTROY_BZ',
          prompt: `${attacker.card.name}: You may destroy 1 of your opponent's Blockers.`,
          options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) => idSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        const chosen = pickTargetByIdOrFallback(nextState, oppBlockers);
        if (chosen) nextState = destroyCreature(nextState, chosen.instanceId);
      }
    }
  }

  const destroyPowerMatch = nonTrRules.match(
    /whenever this creature attacks.*destroy (?:one|1) of your opponent's creatures (?:that has|with) power (\d+) or less/i
  );
  if (
    destroyPowerMatch ||
    (nameLower.includes('valdios') && /destroy/i.test(rules)) ||
    (nameLower.includes('gatling skyterror') && /destroy/i.test(rules))
  ) {
    const maxPower = destroyPowerMatch ? parseInt(destroyPowerMatch[1], 10) : 2000;
    const validOpponents = getChoosableOpponentCreatures(
      nextState,
      player,
      (c) => effPowerOf(nextState, c) <= maxPower
    );
    if (validOpponents.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        const idSet = new Set(validOpponents.map((c) => c.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_DESTROY_BZ',
          prompt: `${attacker.card.name}: You may destroy 1 of your opponent's creatures with power ${maxPower} or less.`,
          options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) => idSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        const chosen = pickTargetByIdOrFallback(nextState, validOpponents);
        if (chosen) nextState = destroyCreature(nextState, chosen.instanceId);
      }
    }
  }

  // 5. On-Attack Tapping Opponent Creature (Le Quist, Geoshine, etc.)
  const tapOnAttackMatch = rules.match(
    /whenever this creature attacks.*(?:tap (?:one|1) of your opponent's creatures|choose (?:a|an|one|1) .*creature .* and tap it)/i
  );
  if (tapOnAttackMatch) {
    const oppBZ = nextState.players[opponent].battleZone;
    const isDarkFireFilter = /darkness or fire/i.test(rules);
    const matchesAttackTapFilter = (c: CreatureInstance) =>
      !isDarkFireFilter ||
      getCardCivilizations(c.card).some((civ) => civ === 'Darkness' || civ === 'Fire');

    const choosableOpp = getChoosableOpponentCreatures(
      nextState,
      player,
      (c) => canOpponentTapCreature(c, player) && matchesAttackTapFilter(c)
    );
    const friendlyChoices = /in the battle zone/i.test(rules) && !/opponent's/i.test(rules)
      ? nextState.players[player].battleZone.filter((c) => matchesAttackTapFilter(c))
      : [];

    if (player === 'player' && nextState.interactiveHuman && (choosableOpp.length > 0 || friendlyChoices.length > 0)) {
      const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
      const ownIds = new Set(friendlyChoices.map((c) => c.instanceId));
      nextState = enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceCardName: attacker.card.name,
        actionKind: 'PLAYER_TAP_OPP_BZ',
        prompt: `${attacker.card.name}: Choose 1 ${isDarkFireFilter ? 'Darkness or Fire ' : ''}creature in the battle zone to tap? (Optional)`,
        options: [
          ...buildZoneOptions(nextState, opponent, ['battleZone'], (o) => oppIds.has(o.instanceId)),
          ...buildZoneOptions(nextState, player, ['battleZone'], (o) => ownIds.has(o.instanceId))
        ],
        minSelections: 0,
        maxSelections: 1
      });
    } else {
      const untappedCandidates = choosableOpp.filter((c) => !c.isTapped);
      const targetToTap = untappedCandidates[0] ?? choosableOpp[0];
      if (targetToTap) {
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [opponent]: {
              ...nextState.players[opponent],
              battleZone: tapCreaturesInZone(oppBZ, player, (c) => c.instanceId === targetToTap.instanceId)
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${attacker.card.name} tapped ${targetToTap.card.name} on attack.`
          ]
        };
      }
    }
  }

  // 6. On-Attack Power Buff (skip Flametropus because it triggers conditionally in 8c)
  const flatPowerMatch = rules.match(
    /whenever this creature attacks(?: a creature(?: that has power (\d+) or more)?)?.*(?:this creature|it) gets \+(\d+) power/i
  );
  const paPowerMatch = !flatPowerMatch
    ? rules.match(
        /whenever this creature attacks(?: a creature(?: that has power (\d+) or more)?)?.*(?:this creature|it) gets ["']?power attacker \+(\d+)["']?/i
      )
    : null;
  const powerMatch = flatPowerMatch || paPowerMatch;
  if (powerMatch && !nameLower.includes('flametropus')) {
    const isAttackingCreatureOnly = /attacks a creature/i.test(powerMatch[0]);
    const minTargetPower = powerMatch[1] ? parseInt(powerMatch[1], 10) : null;
    const targetCreature =
      target.type === 'creature'
        ? nextState.players[opponent].battleZone.find((c) => c.instanceId === target.instanceId)
        : undefined;
    const meetsPowerCondition =
      minTargetPower === null ||
      (Boolean(targetCreature) && effPowerOf(nextState, targetCreature!) >= minTargetPower);

    if ((!isAttackingCreatureOnly || target.type === 'creature') && meetsPowerCondition) {
      const buff = parseInt(powerMatch[2], 10);
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [player]: {
            ...nextState.players[player],
            battleZone: nextState.players[player].battleZone.map((c) =>
              c.instanceId === attacker.instanceId
                ? paPowerMatch
                  ? { ...c, tempPowerAttackerBonus: (c.tempPowerAttackerBonus || 0) + buff }
                  : { ...c, powerModifier: (c.powerModifier || 0) + buff }
                : c
            )
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `${attacker.card.name} gained ${paPowerMatch ? `power attacker +${buff}` : `+${buff} power`} on attack.`
        ]
      };
    }
  }

  // 7. On-Attack Mana Ramp
  if (/whenever this creature attacks[^.]*put the top card of your deck into your mana zone/i.test(rules)) {
    nextState = rampTopDeckToManaZone(nextState, player, 1);
  }

  // 8. On-Attack Return Mana to Hand (Bloodwing Mantis)
  const manaToHandMatch = rules.match(
    /whenever this creature attacks.*return (\d+) creatures? from your mana zone to your hand/i
  );
  if (manaToHandMatch) {
    const count = parseInt(manaToHandMatch[1], 10);
    const playerMana = nextState.players[player].manaZone;
    const manaCreatureOpts = buildZoneOptions(nextState, player, ['manaZone'], (o) => o.card.type.includes('Creature'));
    if (player === 'player' && nextState.interactiveHuman && manaCreatureOpts.length > 0) {
      const pickCount = Math.min(count, manaCreatureOpts.length);
      nextState = enqueueInteraction(nextState, {
        type: 'ZONE_SELECTION',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceCardName: attacker.card.name,
        actionKind: 'PLAYER_MANA_RECOVERY',
        prompt: `${attacker.card.name}: Return ${pickCount} creature(s) from your mana zone to your hand.`,
        options: manaCreatureOpts,
        minSelections: pickCount,
        maxSelections: pickCount
      });
    } else {
      const toReturn = playerMana.filter((m) => m.card.type.includes('Creature')).slice(0, count);
      if (toReturn.length > 0) {
        const returnIds = new Set(toReturn.map((m) => m.instanceId));
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [player]: {
              ...nextState.players[player],
              manaZone: playerMana.filter((m) => !returnIds.has(m.instanceId)),
              hand: [
                ...nextState.players[player].hand,
                ...toReturn.map((m) => ({ instanceId: m.instanceId, card: m.card, owner: player }))
              ]
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${attacker.card.name} returned ${toReturn.map((m) => m.card.name).join(', ')} from mana zone to hand.`
          ]
        };
      }
    }
  }

  // 8b. Storm Wrangler: "Whenever this creature attacks, you may choose one of your opponent's untapped creatures that has 'blocker.' This turn, that creature blocks this creature if able and this creature can't be blocked by other creatures."
  if (nameLower.includes('storm wrangler')) {
    const oppBZ = nextState.players[opponent].battleZone;
    const oppUntappedBlockers = getChoosableOpponentCreatures(
      nextState,
      player,
      (c) =>
        !c.isTapped &&
        hasCreatureBlocker(c, oppBZ, nextState.players[player].battleZone, nextState.players[opponent])
    );
    if (oppUntappedBlockers.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        const blockerOpts = buildZoneOptions(nextState, opponent, ['battleZone'], (o) =>
          oppUntappedBlockers.some((b) => b.instanceId === o.instanceId)
        );
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_STORM_WRANGLER_BLOCKER',
          prompt: `${attacker.card.name}: Choose 1 opponent untapped blocker to force-block (or Skip).`,
          options: blockerOpts,
          minSelections: 0,
          maxSelections: 1,
          contextData: { attackerId: attacker.instanceId }
        });
      } else {
        // Pick strongest blocker or first blocker (or explicit target if passed)
        const chosenBlocker = pickTargetByIdOrFallback(
          nextState,
          [...oppUntappedBlockers].sort((a, b) => effPowerOf(nextState, b) - effPowerOf(nextState, a))
        );
        if (chosenBlocker) {
          nextState = {
            ...nextState,
            players: {
              ...nextState.players,
              [opponent]: {
                ...nextState.players[opponent],
                battleZone: oppBZ.map((c) =>
                  c.instanceId === chosenBlocker.instanceId
                    ? { ...c, tempMustBlockTargetId: attacker.instanceId }
                    : c
                )
              }
            },
            actionLog: [
              ...nextState.actionLog,
              `Storm Wrangler forced ${chosenBlocker.card.name} to block if able!`
            ]
          };
        }
      }
    }
  }

  // 8c. Flametropus (DM03-039): may put 1 mana into GY to gain Double Breaker and +4000 power until EOT
  if (nameLower.includes('flametropus')) {
    const pMana = nextState.players[player].manaZone;
    if (pMana.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_MANA_TO_GY',
          prompt: `${attacker.card.name}: Put 1 card from your mana zone into your graveyard to gain Double Breaker and +4000 power until end of turn?`,
          options: buildZoneOptions(nextState, 'player', ['manaZone']),
          minSelections: 0,
          maxSelections: 1,
          contextData: { causedByPlayer: player, flametropusAttackerId: attacker.instanceId }
        });
      } else {
        nextState = moveManaCardsToGraveyard(nextState, player, [pMana[0].instanceId], {
          causedByPlayer: player,
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name
        });
        const curP = nextState.players[player];
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [player]: {
              ...curP,
              battleZone: curP.battleZone.map((c) =>
                c.instanceId === attacker.instanceId
                  ? {
                      ...c,
                      tempPowerAttackerBonus: (c.tempPowerAttackerBonus || 0) + 3000,
                      tempDoubleBreaker: true
                    }
                  : c
              )
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${attacker.card.name} gained power attacker +3000 and Double Breaker until the end of the turn!`
          ]
        };
      }
    }
  }

  // 9. Amber Piercer, Wyn / Stinger Ball / Curious Eye, and DM-02..DM-10 On-Attack Effects
  if (nameLower.includes('amber piercer')) {
    const gyOpts = buildZoneOptions(nextState, player, ['graveyard'], (o) => o.card.type.includes('Creature'));
    if (gyOpts.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${attacker.card.name}: Return a creature from your graveyard to your hand? (Optional)`,
          options: gyOpts,
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        nextState = salvageFromGraveyard(nextState, player, (c) => c.type.includes('Creature'), 'hand', {
          pickMostRecent: true
        });
      }
    }
  }
  if (nameLower.includes('wyn') || nameLower.includes('stinger ball') || nameLower.includes('curious eye')) {
    const oppShieldOpts = buildZoneOptions(nextState, opponent, ['shields'], undefined, { hideCards: true });
    if (oppShieldOpts.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SHIELD_PEEK',
          prompt: `${attacker.card.name}: Look at 1 of your opponent's shields? (Optional)`,
          options: oppShieldOpts,
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        nextState = {
          ...nextState,
          actionLog: [
            ...nextState.actionLog,
            `${player} peeked at 1 of ${opponent}'s shields with ${attacker.card.name}.`
          ]
        };
      }
    }
  }

  // Self-shield burn on attack: General Dark Fiend, Necrodragon Galbazeek, Steam Rumbler Kain
  if (
    nameLower.includes('general dark fiend') ||
    nameLower.includes('galbazeek') ||
    nameLower.includes('steam rumbler kain')
  ) {
    nextState = sendOwnShieldToGraveyard(nextState, player, attacker.card);
  }

  // Daidalos, General of Fury: destroy one of your creatures on attack (combat-abort safe if self-chosen!)
  if (nameLower.includes('daidalos')) {
    const friendlyNow = nextState.players[player].battleZone;
    if (friendlyNow.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SACRIFICE_BZ',
          prompt: `${attacker.card.name}: Choose 1 of your creatures in the battle zone to destroy.`,
          options: buildZoneOptions(nextState, 'player', ['battleZone']),
          minSelections: 1,
          maxSelections: 1
        });
      } else {
        const weakest = [...friendlyNow].sort(
          (a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b)
        )[0];
        nextState = destroyCreature(nextState, weakest.instanceId);
      }
    }
  }

  // Marrow Ooze, the Twister: "When this creature attacks a player, destroy it after the attack."
  if (
    (nameLower.includes('marrow ooze') ||
      /when this creature attacks a player,\s*destroy it after the attack/i.test(rules)) &&
    (target.type === 'shield' || target.type === 'player')
  ) {
    nextState = {
      ...nextState,
      players: {
        ...nextState.players,
        [player]: {
          ...nextState.players[player],
          battleZone: nextState.players[player].battleZone.map((c) =>
            c.instanceId === attacker.instanceId ? { ...c, tempDestroyAfterAttack: true } : c
          )
        }
      }
    };
  }

  // Plasma Chaser: draw cards equal to number of opponent creatures in BZ
  if (nameLower.includes('plasma chaser')) {
    const oppCount = nextState.players[opponent].battleZone.length;
    if (oppCount > 0 && nextState.players[player].deck.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceInstanceId: attacker.instanceId,
          abilityName: attacker.card.name,
          effectType: 'DRAW',
          drawCount: oppCount,
          prompt: `${attacker.card.name}: Draw ${oppCount} card(s) (equal to opponent's battle zone)?`
        });
      } else {
        nextState = drawCards(nextState, player, oppCount);
      }
    }
  }

  // Stained Glass: bounce 1 opponent Fire or Nature creature
  if (nameLower.includes('stained glass')) {
    const validTargets = nextState.players[opponent].battleZone.filter(
      (c) =>
        !isUntargetableByOpponent(c) &&
        getCardCivilizations(c.card).some((civ) => civ === 'Fire' || civ === 'Nature')
    );
    if (validTargets.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        const validSet = new Set(validTargets.map((c) => c.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_BOUNCE_BZ',
          prompt: `${attacker.card.name}: Choose 1 opponent Fire or Nature creature to return to hand? (Optional)`,
          options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) => validSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        const strongest = [...validTargets].sort(
          (a, b) => (b.card.power ?? 0) + b.powerModifier - ((a.card.power ?? 0) + a.powerModifier)
        )[0];
        nextState = bounceCreature(nextState, strongest.instanceId);
      }
    }
  }

  // Bolzard Dragon: opponent puts 1 card from mana zone into graveyard
  if (nameLower.includes('bolzard dragon')) {
    const oppMana = nextState.players[opponent].manaZone;
    if (oppMana.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_MANA_TO_GY',
          prompt: `${attacker.card.name}: Choose 1 card in opponent's mana zone to put into their graveyard.`,
          options: buildZoneOptions(nextState, opponent, ['manaZone']),
          minSelections: 1,
          maxSelections: 1,
          contextData: { causedByPlayer: player }
        });
      } else {
        nextState = moveManaCardsToGraveyard(nextState, opponent, [oppMana[0].instanceId], {
          causedByPlayer: player,
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          reasonLog: `${attacker.card.name} put ${oppMana[0].card.name} from ${opponent}'s mana zone into graveyard.`
        });
      }
    }
  }

  // Ra Vu, Seeker of Lightning: return a Light spell from graveyard to hand
  if (nameLower.includes('ra vu')) {
    const validGyOpts = buildZoneOptions(
      nextState,
      player,
      ['graveyard'],
      (o) => o.card.type === 'Spell' && getCardCivilizations(o.card).includes('Light')
    );
    if (validGyOpts.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${attacker.card.name}: Return 1 Light spell from your graveyard to hand? (Optional)`,
          options: validGyOpts,
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        nextState = salvageFromGraveyard(
          nextState,
          player,
          (c) => c.type === 'Spell' && getCardCivilizations(c).includes('Light'),
          'hand',
          { pickMostRecent: true }
        );
      }
    }
  }

  // Gamil, Knight of Hatred: return a Darkness creature from graveyard to hand
  if (nameLower.includes('gamil')) {
    const validGyOpts = buildZoneOptions(
      nextState,
      player,
      ['graveyard'],
      (o) => o.card.type.includes('Creature') && getCardCivilizations(o.card).includes('Darkness')
    );
    if (validGyOpts.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${attacker.card.name}: Return 1 Darkness creature from your graveyard to hand? (Optional)`,
          options: validGyOpts,
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        nextState = salvageFromGraveyard(
          nextState,
          player,
          (c) => c.type.includes('Creature') && getCardCivilizations(c).includes('Darkness'),
          'hand',
          { pickMostRecent: true }
        );
      }
    }
  }

  // Psyshroom: put a Nature card from graveyard into mana zone
  if (nameLower.includes('psyshroom')) {
    const validGyOpts = buildZoneOptions(
      nextState,
      player,
      ['graveyard'],
      (o) => getCardCivilizations(o.card).includes('Nature')
    );
    if (validGyOpts.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_GY_TO_MANA',
          prompt: `${attacker.card.name}: Put 1 Nature card from your graveyard into your mana zone? (Optional)`,
          options: validGyOpts,
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        nextState = salvageFromGraveyard(
          nextState,
          player,
          (c) => getCardCivilizations(c).includes('Nature'),
          'manaZone',
          { pickMostRecent: true }
        );
      }
    }
  }

  // King Neptas: return a creature with power <= 2000 from either BZ to owner's hand
  if (nameLower.includes('king neptas')) {
    const pS = nextState.players[player];
    const oppS = nextState.players[opponent];
    const validOpp = oppS.battleZone.filter(
      (c) =>
        !isUntargetableByOpponent(c) &&
        getCreatureEffectivePower(c, false, oppS, pS, nextState.activePlayer !== c.owner, nextState) <= 2000
    );
    const validFriendly = pS.battleZone.filter(
      (c) => getCreatureEffectivePower(c, false, pS, oppS, nextState.activePlayer !== c.owner, nextState) <= 2000
    );
    const allValidIds = new Set([...validOpp, ...validFriendly].map((c) => c.instanceId));
    if (allValidIds.size > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        const opts = [
          ...buildZoneOptions(nextState, opponent, ['battleZone'], (o) => allValidIds.has(o.instanceId)),
          ...buildZoneOptions(nextState, player, ['battleZone'], (o) => allValidIds.has(o.instanceId))
        ];
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_BOUNCE_BZ',
          prompt: `${attacker.card.name}: Return a creature with power 2000 or less to hand? (Optional)`,
          options: opts,
          minSelections: 0,
          maxSelections: 1
        });
      } else if (validOpp.length > 0) {
        nextState = bounceCreature(nextState, validOpp[0].instanceId);
      }
    }
  }

  // King Ponitas: search deck for a Water card -> hand
  if (nameLower.includes('king ponitas')) {
    const waterDeckCards = nextState.players[player].deck.filter((d) =>
      getCardCivilizations(d.card).includes('Water')
    );
    if (waterDeckCards.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'DECK_SEARCH',
          player: 'player',
          sourceCardName: attacker.card.name,
          filterDescription: 'Water card',
          validCardInstanceIds: waterDeckCards.map((d) => d.instanceId),
          destination: 'hand'
        });
      } else {
        nextState = searchDeckForCard(
          nextState,
          player,
          (c) => getCardCivilizations(c).includes('Water'),
          'hand',
          { shuffleAfter: true }
        );
      }
    }
  }

  // Sniper Mosquito & Sabermask Scarab: mandatory return 1 card from your mana zone to hand
  if (nameLower.includes('sniper mosquito') || nameLower.includes('sabermask scarab')) {
    const playerMana = nextState.players[player].manaZone;
    if (playerMana.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_MANA_RECOVERY',
          prompt: `${attacker.card.name}: Return 1 card from your mana zone to your hand.`,
          options: buildZoneOptions(nextState, player, ['manaZone']),
          minSelections: 1,
          maxSelections: 1
        });
      } else {
        const ret = playerMana[0];
        const curP = nextState.players[player];
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [player]: {
              ...curP,
              manaZone: curP.manaZone.slice(1),
              hand: [...curP.hand, { instanceId: ret.instanceId, card: ret.card, owner: player }]
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${attacker.card.name} returned ${ret.card.name} from mana zone to hand.`
          ]
        };
      }
    }
  }

  // Earthstomp Giant: return ALL creatures from your mana zone to hand
  if (nameLower.includes('earthstomp giant')) {
    const curP = nextState.players[player];
    const manaCreatures = curP.manaZone.filter((m) => m.card.type.includes('Creature'));
    if (manaCreatures.length > 0) {
      const ids = new Set(manaCreatures.map((m) => m.instanceId));
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [player]: {
            ...curP,
            manaZone: curP.manaZone.filter((m) => !ids.has(m.instanceId)),
            hand: [
              ...curP.hand,
              ...manaCreatures.map((m) => ({ instanceId: m.instanceId, card: m.card, owner: player }))
            ]
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `${attacker.card.name} returned ${manaCreatures.length} creature(s) from mana zone to hand.`
        ]
      };
    }
  }

  // Smile Angler: bounce 1 card from opponent's mana zone to their hand
  if (nameLower.includes('smile angler')) {
    const oppMana = nextState.players[opponent].manaZone;
    if (oppMana.length > 0) {
      if (player === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_MANA_TO_HAND',
          prompt: `${attacker.card.name}: Return 1 card from opponent's mana zone to their hand? (Optional)`,
          options: buildZoneOptions(nextState, opponent, ['manaZone']),
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        const ret = oppMana[0];
        const oppS = nextState.players[opponent];
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [opponent]: {
              ...oppS,
              manaZone: oppMana.slice(1),
              hand: [...oppS.hand, { instanceId: ret.instanceId, card: ret.card, owner: opponent }]
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${attacker.card.name} returned ${ret.card.name} from ${opponent}'s mana zone to hand.`
          ]
        };
      }
    }
  }

  // Lalicious: look at opponent's hand and top card of their deck
  if (nameLower.includes('lalicious')) {
    if (player === 'player' && nextState.interactiveHuman) {
      nextState = enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceInstanceId: attacker.instanceId,
        abilityName: attacker.card.name,
        effectType: 'PEEK_OPP_HAND_AND_DECK',
        prompt: `${attacker.card.name}: Look at your opponent's hand and top card of deck?`
      });
    } else {
      const oppS = nextState.players[opponent];
      const handStr = oppS.hand.length > 0 ? oppS.hand.map((h) => h.card.name).join(', ') : 'empty';
      const topDeckStr = oppS.deck[0]?.card.name ?? 'empty';
      nextState = {
        ...nextState,
        actionLog: [
          ...nextState.actionLog,
          `${player} peeked with ${attacker.card.name}: ${opponent}'s hand [${handStr}]; top deck [${topDeckStr}].`
        ]
      };
    }
  }

  // Board-wide ally attack triggers: Thrumiss (tap opp creature) & Zero Nemesis (opp random discard)
  const friendlyBZAtAttack = [...nextState.players[player].battleZone];
  for (const ally of friendlyBZAtAttack) {
    const allyName = getCardCapabilities(ally.card).nameLower;
    if (allyName.includes('thrumiss')) {
      const choosableOpp = getChoosableOpponentCreatures(nextState, player, (c) =>
        canOpponentTapCreature(c, player)
      );
      if (choosableOpp.length > 0) {
        if (player === 'player' && nextState.interactiveHuman) {
          const validSet = new Set(choosableOpp.map((c) => c.instanceId));
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: ally.card.id,
            sourceCardName: ally.card.name,
            actionKind: 'PLAYER_TAP_OPP_BZ',
            prompt: `${ally.card.name}: Choose 1 opponent creature to tap? (Optional)`,
            options: buildZoneOptions(nextState, opponent, ['battleZone'], (o) => validSet.has(o.instanceId)),
            minSelections: 0,
            maxSelections: 1
          });
        } else {
          const targetToTap =
            choosableOpp.find((c) => !c.isTapped) ?? choosableOpp[0];
          const oppNow = nextState.players[opponent];
          nextState = {
            ...nextState,
            players: {
              ...nextState.players,
              [opponent]: {
                ...oppNow,
                battleZone: tapCreaturesInZone(
                  oppNow.battleZone,
                  player,
                  (c) => c.instanceId === targetToTap.instanceId
                )
              }
            },
            actionLog: [
              ...nextState.actionLog,
              `${ally.card.name} tapped ${targetToTap.card.name}.`
            ]
          };
        }
      }
    }

    if (allyName.includes('zero nemesis')) {
      nextState = discardRandomHandCards(nextState, opponent, 1);
    }
  }

  // 10. Turbo Rush On-Attack Triggers
  nextState = resolveTurboRushOnAttack(nextState, player, attacker);

  return nextState;
}

// ============================================================================
// 3. ON-BLOCKED & ON-UNBLOCKED TRIGGERS
// ============================================================================

/**
 * Triggers when an attack becomes blocked by `blocker`:
 * - Emperor Maroll: returns blocking creature to hand
 * - Avalanche Giant / Splinterclaw Wasp / Spinning Totem (Nature): breaks 1 opponent shield
 * - Carbonite Scarab (Turbo Rush): breaks 1 opponent shield
 * - Coliseum Shell: puts top card of deck into mana zone
 * - Creeping Plague: grants Slayer to attacker until EOT
 * - Agira: if blocker is Gladiator or Earth Eater, owner may draw 1 card
 */
export function triggerBlocked(
  state: GameState,
  attackingPlayer: PlayerId,
  attacker: CreatureInstance,
  blocker: CreatureInstance
): GameState {
  if (Boolean(state.winner)) return state;
  let nextState = state;
  const defendingPlayer = getOpponentId(attackingPlayer);
  const attName = getCardCapabilities(attacker.card).nameLower;

  // Creeping Plague: blocked attacker gets Slayer until EOT
  if (nextState.players[attackingPlayer].tempSlayerOnBlockedThisTurn) {
    nextState = {
      ...nextState,
      players: {
        ...nextState.players,
        [attackingPlayer]: {
          ...nextState.players[attackingPlayer],
          battleZone: nextState.players[attackingPlayer].battleZone.map((c) =>
            c.instanceId === attacker.instanceId ? { ...c, tempSlayer: true } : c
          )
        }
      },
      actionLog: [...nextState.actionLog, `Creeping Plague granted Slayer to ${attacker.card.name}!`]
    };
  }

  // Emperor Maroll: "Whenever this creature becomes blocked, return the blocking creature to its owner's hand."
  if (attName.includes('emperor maroll')) {
    nextState = bounceCreature(nextState, blocker.instanceId);
  }

  // Avalanche Giant / Splinterclaw Wasp: break 1 opponent shield when blocked
  if (attName.includes('avalanche giant') || attName.includes('splinterclaw wasp')) {
    nextState = breakOpponentShields(nextState, attackingPlayer, 1, { attacker });
  }

  // Spinning Totem ($tap aura): whenever any Nature creature attacking player becomes blocked, break 1 shield
  if (
    nextState.players[attackingPlayer].tempNatureShieldBreakOnBlockedThisTurn &&
    getCardCivilizations(attacker.card).includes('Nature')
  ) {
    nextState = breakOpponentShields(nextState, attackingPlayer, 1, { attacker });
  }

  // Storm Wrangler: +3000 power when blocked
  if (attName.includes('storm wrangler')) {
    nextState = {
      ...nextState,
      players: {
        ...nextState.players,
        [attackingPlayer]: {
          ...nextState.players[attackingPlayer],
          battleZone: nextState.players[attackingPlayer].battleZone.map((c) =>
            c.instanceId === attacker.instanceId ? { ...c, powerModifier: c.powerModifier + 3000 } : c
          )
        }
      }
    };
  }

  // Coliseum Shell: ramp 1 mana when blocked ("you may")
  if (attName.includes('coliseum shell')) {
    if (attackingPlayer === 'player' && nextState.interactiveHuman && nextState.players['player'].deck.length > 0) {
      nextState = enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: attacker.card.id,
        sourceInstanceId: attacker.instanceId,
        abilityName: attacker.card.name,
        effectType: 'MANA_RAMP',
        prompt: `${attacker.card.name}: Became blocked — put top card of deck into mana zone?`
      });
    } else {
      nextState = rampTopDeckToManaZone(nextState, attackingPlayer, 1);
    }
  }

  // Carbonite Scarab (Turbo Rush): break 1 shield when blocked
  nextState = resolveTurboRushOnBlocked(nextState, attackingPlayer, attacker);

  // Agira, the Warlord Crawler: Whenever one of your Gladiators or Earth Eaters blocks, draw 1 card
  const hasAgira = nextState.players[defendingPlayer].battleZone.some((c) =>
    getCardCapabilities(c.card).nameLower.includes('agira')
  );
  if (
    hasAgira &&
    getCreatureRaces(blocker).some((r) => {
      const nr = normalizeRace(r);
      return nr === 'gladiator' || nr === 'eartheater';
    })
  ) {
    if (defendingPlayer === 'player' && nextState.interactiveHuman && nextState.players['player'].deck.length > 0) {
      nextState = enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: 'agira',
        abilityName: 'Agira, the Warlord Crawler',
        effectType: 'DRAW',
        drawCount: 1,
        prompt: 'Agira, the Warlord Crawler: Draw 1 card?'
      });
    } else {
      nextState = drawCards(nextState, defendingPlayer, 1);
    }
  }

  const blkName = getCardCapabilities(blocker.card).nameLower;
  if (blkName.includes('tropic crawler')) {
    const attBZ = nextState.players[attackingPlayer].battleZone;
    if (attBZ.length > 0) {
      if (attackingPlayer === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: blocker.card.id,
          sourceCardName: blocker.card.name,
          actionKind: 'OPPONENT_BOUNCE_BZ',
          prompt: `${blocker.card.name}: Choose 1 of your creatures in the battle zone to return to your hand.`,
          options: buildZoneOptions(nextState, 'player', ['battleZone']),
          minSelections: 1,
          maxSelections: 1
        });
      } else {
        const weakest = [...attBZ].sort((a, b) => effPowerOf(nextState, a) - effPowerOf(nextState, b))[0];
        nextState = bounceCreature(nextState, weakest.instanceId);
      }
    }
  }

  // DM09-020 Kelp Candle & DM09-025 Zeppelin Crawler: Whenever blocks, look at top 4, put 1 to hand, rest on bottom
  if (blkName.includes('kelp candle') || blkName.includes('zeppelin crawler')) {
    const defS = nextState.players[defendingPlayer];
    const count = Math.min(4, defS.deck.length);
    if (count > 0) {
      const topCards = defS.deck.slice(0, count);
      if (defendingPlayer === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: blocker.card.id,
          sourceCardName: blocker.card.name,
          actionKind: 'LOOK_TOP_N_PICK_HAND_REST_BOTTOM',
          prompt: `${blocker.card.name}: Look at top ${count} card(s). Put 1 into hand; rest go to bottom of deck.`,
          options: topCards.map((c) => ({
            instanceId: c.instanceId,
            zone: 'deck' as const,
            owner: defendingPlayer,
            card: c.card,
            label: c.card.name
          })),
          minSelections: 1,
          maxSelections: 1,
          contextData: { count }
        });
      } else {
        const picked = [...topCards].sort(
          (a, b) => (b.card.manaCost ?? 0) - (a.card.manaCost ?? 0)
        )[0];
        const remainingTop = topCards.filter((c) => c.instanceId !== picked.instanceId);
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [defendingPlayer]: {
              ...defS,
              hand: [...defS.hand, picked],
              deck: [...defS.deck.slice(count), ...remainingTop]
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${blocker.card.name}: ${defendingPlayer} looked at the top ${count} cards of deck, put 1 into hand, and put the rest on the bottom.`
          ]
        };
      }
    }
  }

  // DM10-017 Ikaz, the Spydroid: Whenever blocks, choose one of your creatures in BZ to untap after the battle
  if (blkName.includes('ikaz')) {
    const defS = nextState.players[defendingPlayer];
    if (defS.battleZone.length > 0) {
      if (defendingPlayer === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: blocker.card.id,
          sourceCardName: blocker.card.name,
          actionKind: 'IKAZ_MARK_UNTAP_AFTER_BATTLE',
          prompt: `${blocker.card.name}: Choose 1 of your creatures in the battle zone to untap after the battle.`,
          options: buildZoneOptions(nextState, 'player', ['battleZone']),
          minSelections: 1,
          maxSelections: 1
        });
      } else {
        const chosenTarget =
          defS.battleZone.find((c) => c.isTapped && c.instanceId !== blocker.instanceId) ||
          blocker;
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [defendingPlayer]: {
              ...defS,
              battleZone: defS.battleZone.map((c) =>
                c.instanceId === chosenTarget.instanceId ? { ...c, tempUntapAfterBattle: true } : c
              )
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${blocker.card.name} chose ${chosenTarget.card.name} to untap after the battle.`
          ]
        };
      }
    }
  }

  return nextState;
}

/**
 * Triggers when an attack is unblocked:
 * - Nemonex, Bajula's Robomantis: Whenever Xeno Parts or Giant Insects attacks unblocked, opp puts 1 mana into graveyard
 * - Solar Grass / Gachack (Turbo Rush)
 * - Tentacle Cluster / Trixo / Quakesaur / Shock Trooper Mykee / Cavern Raider / Cyclolink
 */
export function triggerUnblocked(
  state: GameState,
  attackingPlayer: PlayerId,
  attacker: CreatureInstance,
  target: AttackTarget
): GameState {
  if (Boolean(state.winner)) return state;
  let nextState = state;
  const defendingPlayer = getOpponentId(attackingPlayer);
  const attName = getCardCapabilities(attacker.card).nameLower;

  // Nemonex, Bajula's Robomantis aura (only when attacking opponent, per DM card text "is attacking and isn't blocked")
  if (target.type === 'shield' || target.type === 'player') {
    const hasNemonex = nextState.players[attackingPlayer].battleZone.some((c) =>
      getCardCapabilities(c.card).nameLower.includes('nemonex')
    );
    const isXenoOrInsect = getCreatureRaces(attacker).some((r) => {
      const nr = normalizeRace(r);
      return nr === 'xenoparts' || nr === 'giantinsect';
    });
    if (hasNemonex && isXenoOrInsect) {
      const defState = nextState.players[defendingPlayer];
      if (defState.manaZone.length > 0) {
        if (defendingPlayer === 'player' && nextState.interactiveHuman) {
          const manaOpts = buildZoneOptions(nextState, 'player', ['manaZone']);
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: attacker.card.id,
            sourceCardName: attacker.card.name,
            actionKind: 'PLAYER_MANA_TO_GY',
            prompt: 'Nemonex: Choose 1 card in your mana zone to put into your graveyard.',
            options: manaOpts,
            minSelections: 1,
            maxSelections: 1,
            contextData: { causedByPlayer: attackingPlayer }
          });
        } else {
          nextState = moveManaCardsToGraveyard(nextState, defendingPlayer, [defState.manaZone[0].instanceId], {
            causedByPlayer: attackingPlayer,
            sourceCardId: attacker.card.id,
            sourceCardName: attacker.card.name,
            reasonLog: `Nemonex triggered: ${defendingPlayer} put ${defState.manaZone[0].card.name} from mana zone into graveyard.`
          });
        }
      }
    }
  }

  if (target.type !== 'creature') {
    if (attName.includes('tentacle cluster')) {
      const choosableOpp = getChoosableOpponentCreatures(nextState, attackingPlayer);
      const ownBZ = nextState.players[attackingPlayer].battleZone;
      if (
        attackingPlayer === 'player' &&
        nextState.interactiveHuman &&
        (choosableOpp.length > 0 || ownBZ.length > 0)
      ) {
        const oppIds = new Set(choosableOpp.map((c) => c.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_BOUNCE_BZ',
          prompt: `${attacker.card.name}: You may choose a creature in the battle zone and return it to its owner's hand.`,
          options: [
            ...buildZoneOptions(nextState, defendingPlayer, ['battleZone'], (o) => oppIds.has(o.instanceId)),
            ...buildZoneOptions(nextState, attackingPlayer, ['battleZone'])
          ],
          minSelections: 0,
          maxSelections: 1
        });
      } else if (choosableOpp.length > 0) {
        nextState = bounceCreature(nextState, choosableOpp[0].instanceId);
      }
    }
    if (attName.includes('trixo') && nextState.players[defendingPlayer].battleZone.length > 0) {
      if (defendingPlayer === 'player' && nextState.interactiveHuman) {
        const bzOpts = buildZoneOptions(nextState, 'player', ['battleZone']);
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'OPPONENT_SACRIFICE_BZ',
          prompt: `${attacker.card.name}: Choose 1 of your creatures to destroy.`,
          options: bzOpts,
          minSelections: 1,
          maxSelections: 1
        });
      } else {
        nextState = destroyCreature(nextState, nextState.players[defendingPlayer].battleZone[0].instanceId);
      }
    }
    if (attName.includes('quakesaur') && nextState.players[defendingPlayer].manaZone.length > 0) {
      if (defendingPlayer === 'player' && nextState.interactiveHuman) {
        const manaOpts = buildZoneOptions(nextState, 'player', ['manaZone']);
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name,
          actionKind: 'PLAYER_MANA_TO_GY',
          prompt: `${attacker.card.name}: Choose 1 card in your mana zone to put into your graveyard.`,
          options: manaOpts,
          minSelections: 1,
          maxSelections: 1,
          contextData: { causedByPlayer: attackingPlayer }
        });
      } else {
        const defS = nextState.players[defendingPlayer];
        nextState = moveManaCardsToGraveyard(nextState, defendingPlayer, [defS.manaZone[0].instanceId], {
          causedByPlayer: attackingPlayer,
          sourceCardId: attacker.card.id,
          sourceCardName: attacker.card.name
        });
      }
    }
    if (attName.includes('shock trooper mykee')) {
      const validTargets = getChoosableOpponentCreatures(
        nextState,
        attackingPlayer,
        (c) => effPowerOf(nextState, c) <= 3000
      );
      if (validTargets.length > 0) {
        if (attackingPlayer === 'player' && nextState.interactiveHuman) {
          const idSet = new Set(validTargets.map((c) => c.instanceId));
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: attacker.card.id,
            sourceCardName: attacker.card.name,
            actionKind: 'OPPONENT_DESTROY_BZ',
            prompt: `${attacker.card.name}: You may destroy 1 of your opponent's creatures with power 3000 or less.`,
            options: buildZoneOptions(nextState, defendingPlayer, ['battleZone'], (o) => idSet.has(o.instanceId)),
            minSelections: 0,
            maxSelections: 1
          });
        } else {
          nextState = destroyCreature(nextState, validTargets[0].instanceId);
        }
      }
    }
    if (attName.includes('cavern raider')) {
      if (attackingPlayer === 'player' && nextState.interactiveHuman) {
        const validIds = nextState.players['player'].deck
          .filter((ci) => ci.card.type.includes('Creature'))
          .map((ci) => ci.instanceId);
        if (validIds.length > 0) {
          nextState = enqueueInteraction(nextState, {
            type: 'DECK_SEARCH',
            player: 'player',
            sourceCardName: attacker.card.name,
            filterDescription: 'Creature',
            validCardInstanceIds: validIds,
            destination: 'hand'
          });
        }
      } else {
        nextState = searchDeckForCard(nextState, attackingPlayer, (c) => c.type.includes('Creature'), 'hand', { shuffleAfter: true });
      }
    }
    if (attName.includes('cyclolink')) {
      if (attackingPlayer === 'player' && nextState.interactiveHuman) {
        const validIds = nextState.players['player'].deck
          .filter((ci) => ci.card.type === 'Spell')
          .map((ci) => ci.instanceId);
        if (validIds.length > 0) {
          nextState = enqueueInteraction(nextState, {
            type: 'DECK_SEARCH',
            player: 'player',
            sourceCardName: attacker.card.name,
            filterDescription: 'Spell',
            validCardInstanceIds: validIds,
            destination: 'hand'
          });
        }
      } else {
        nextState = searchDeckForCard(nextState, attackingPlayer, (c) => c.type === 'Spell', 'hand', { shuffleAfter: true });
      }
    }

    // DM09-004 Balesk Baj, the Timeburner: attacking opponent and isn't blocked -> take an extra turn after this one
    if (attName.includes('balesk baj')) {
      nextState = {
        ...nextState,
        extraTurnPlayer: attackingPlayer,
        actionLog: [
          ...nextState.actionLog,
          `${attacker.card.name} was not blocked: ${attackingPlayer} will take an extra turn after this one!`
        ]
      };
    }

    // DM09-S02 Aqua Master: attacking opponent and isn't blocked -> turn 1 of opponent's shields face up
    if (attName.includes('aqua master')) {
      const defS = nextState.players[defendingPlayer];
      const unbrokenFaceDown = defS.shields.filter((s) => !s.isBroken && !s.isFaceUp);
      const candidates = unbrokenFaceDown.length > 0 ? unbrokenFaceDown : defS.shields.filter((s) => !s.isBroken);
      if (candidates.length > 0) {
        if (attackingPlayer === 'player' && nextState.interactiveHuman) {
          const cSet = new Set(candidates.map((s) => s.id));
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: attacker.card.id,
            sourceCardName: attacker.card.name,
            actionKind: 'TURN_SHIELD_FACE_UP',
            prompt: `${attacker.card.name}: Choose 1 of your opponent's shields to turn face up.`,
            options: buildZoneOptions(nextState, defendingPlayer, ['shields'], (o) => cSet.has(o.instanceId), {
              hideCards: true
            }),
            minSelections: 1,
            maxSelections: 1
          });
        } else {
          const targetShield = candidates[0];
          nextState = {
            ...nextState,
            players: {
              ...nextState.players,
              [defendingPlayer]: {
                ...defS,
                shields: defS.shields.map((s) =>
                  s.id === targetShield.id ? { ...s, isFaceUp: true } : s
                )
              }
            },
            actionLog: [
              ...nextState.actionLog,
              `${attacker.card.name}: ${attackingPlayer} turned 1 of ${defendingPlayer}'s shields face up.`
            ]
          };
        }
      }
    }
  }

  return resolveTurboRushOnUnblocked(nextState, attackingPlayer, attacker);
}

// ============================================================================
// 4. END-OF-TURN TRIGGERS & TEMPORARY STATE RESET
// ============================================================================

function clearTurnCreatureFields(c: CreatureInstance): CreatureInstance {
  return {
    ...c,
    powerModifier: 0,
    tempPowerAttackerBonus: 0,
    tempDoubleBreaker: undefined,
    tempTripleBreaker: undefined,
    tempSlayer: undefined,
    tempSpeedAttacker: undefined,
    tempBlocker: undefined,
    tempUnblockable: undefined,
    tempCanAttackUntapped: undefined,
    tempIgnoreAttackPrevention: undefined,
    tempCantAttack: undefined,
    tempCantAttackPlayers: undefined,
    tempAttacksIfAble: c.tempAttacksIfAbleUntilTurnOf ? true : undefined,
    tempDestroyAfterBattle: undefined,
    tempDestroyAfterAttack: undefined,
    wasAttackedThisTurn: undefined,
    tempUntapOnWinBattle: undefined,
    tempUntapAtEndTurn: undefined,
    tempBreakShieldOnBlocked: undefined,
    tempMustBlockTargetId: undefined,
    tempExtraRaces: undefined,
    tempUntapAfterBattle: undefined
  };
}

/**
 * Dispatches ALL end-of-turn abilities for `activePlayer` and resets end-of-turn temporary modifiers:
 * 1. Self-sacrifice & self-bounce (Cutthroat Skyterror, Balesk Baj, Kachua dragons) using unified zone removal!
 * 2. Untap vigilance: Toel ("untap all"), Comet Eye (Wild Veggies/Rainbow Phantoms), Ballus (Survivors),
 *    Urth / Frei / Ruby Grass / Betrale / Lukia Lex / Nial / Laveil / Siri (0 shields) / Whisking Whirlwind / Lunar Charger!
 * 3. Cleans up temporary end-of-turn creature & player flags.
 */
export function triggerEndTurn(state: GameState, activePlayer: PlayerId): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  let nextState = state;
  const activeState = nextState.players[activePlayer];
  const initialBZ = [...activeState.battleZone];

  // 1. End-of-turn self-sacrifice & self-bounce
  const toDestroy: CreatureInstance[] = [];
  const toBounce: CreatureInstance[] = [];
  const brokenIds = activeState.shieldsBrokenThisTurn || [];
  for (const c of initialBZ) {
    const caps = getCardCapabilities(c.card);
    if (
      caps.selfDestroyAtEndTurn ||
      c.tempDestroyAtEndTurn ||
      (caps.selfDestroyIfOnlyCreatureAtEndTurn && initialBZ.length === 1)
    ) {
      toDestroy.push(c);
    } else if (
      caps.selfBounceAtEndTurn ||
      caps.nameLower.includes('balesk baj') ||
      (caps.selfBounceIfBrokeShieldAtEndTurn && brokenIds.includes(c.instanceId))
    ) {
      toBounce.push(c);
    }
  }

  if (toDestroy.length > 0) {
    nextState = destroyCreaturesBatch(
      nextState,
      toDestroy.map((c) => c.instanceId)
    );
    nextState = {
      ...nextState,
      actionLog: [
        ...nextState.actionLog,
        ...toDestroy.map((c) => `${c.card.name} was destroyed at the end of the turn.`)
      ]
    };
  }
  for (const b of toBounce) {
    nextState = bounceCreature(nextState, b.instanceId);
    nextState = {
      ...nextState,
      actionLog: [...nextState.actionLog, `${b.card.name} returned to hand.`]
    };
  }

  // 2. End-of-turn untap checks
  const curActiveState = nextState.players[activePlayer];
  const curBZ = curActiveState.battleZone;
  const untapLogs: string[] = [];

  const hasMassUntap =
    Boolean(curActiveState.tempUntapAllAtEndTurn) ||
    curBZ.some((c) => getCardCapabilities(c.card).untapAllAtEndTurn);
  const hasCometEye = curBZ.some((c) =>
    getCardCapabilities(c.card).nameLower.includes('comet eye')
  );
  const survivorAbilities = getSurvivorSharedAbilities(curBZ);
  const zeroShields = (curActiveState.shields || []).filter((s) => !s.isBroken).length === 0;

  const vigilanceTappedIds: string[] = [];
  const updatedActiveBZ = curBZ.map((creature) => {
    const caps = getCardCapabilities(creature.card);
    let isTapped = creature.isTapped;

    if (isTapped) {
      const hasSurvivorUntap =
        isSurvivorCard(creature.card) && survivorAbilities.hasUntapAtEndTurn;
      const hasCometEyeUntap =
        hasCometEye &&
        getCreatureRaces(creature).some((r) => {
          const nr = normalizeRace(r);
          return nr === 'wildveggie' || nr === 'rainbowphantom';
        });
      const hasSiriUntap = caps.nameLower.includes('siri') && zeroShields;
      const hasLightUntap =
        Boolean(curActiveState.tempUntapLightAtEndTurn) &&
        getCardCivilizations(creature.card).includes('Light');
      const hasRaceUntap =
        curActiveState.tempEndTurnUntapRaces &&
        getCreatureRaces(creature).some((r) =>
          curActiveState.tempEndTurnUntapRaces!.includes(normalizeRace(r))
        );

      const hasUntapVigilance =
        hasMassUntap ||
        hasSurvivorUntap ||
        hasCometEyeUntap ||
        hasSiriUntap ||
        hasLightUntap ||
        Boolean(hasRaceUntap) ||
        Boolean(creature.tempUntapAtEndTurn) ||
        caps.untapAtEndTurn;

      if (hasUntapVigilance) {
        if (activePlayer === 'player' && nextState.interactiveHuman) {
          vigilanceTappedIds.push(creature.instanceId);
        } else {
          const source =
            hasSurvivorUntap && !caps.nameLower.includes('ballus')
              ? ' (Survivor ability: Ballus, Dogfight Enforcer Q)'
              : '';
          untapLogs.push(`${creature.card.name} untapped at the end of the turn${source}.`);
          isTapped = false;
        }
      }
    }

    return clearTurnCreatureFields({ ...creature, isTapped });
  });

  if (vigilanceTappedIds.length > 0 && activePlayer === 'player' && nextState.interactiveHuman) {
    nextState = enqueueInteraction(nextState, {
      type: 'OPTIONAL_CHOICE',
      player: 'player',
      sourceCardId: 'eot-untap',
      abilityName: 'End-of-Turn Untap',
      effectType: 'UNTAP_ALL_EOT',
      validTargetIds: vigilanceTappedIds,
      prompt: `End of turn: Untap ${vigilanceTappedIds.length} creature(s) with untap vigilance?`
    });
  }

  const opponentId = getOpponentId(activePlayer);
  const oppState = nextState.players[opponentId];
  const endTurnUntapRaces = curActiveState.tempEndTurnUntapRaces || [];
  const resetOppBZ = oppState.battleZone.map((c) => {
    const cleaned = clearTurnCreatureFields(c);
    if (
      cleaned.isTapped &&
      endTurnUntapRaces.length > 0 &&
      getCreatureRaces(cleaned).some((r) => endTurnUntapRaces.includes(normalizeRace(r)))
    ) {
      untapLogs.push(`${cleaned.card.name} untapped at the end of the turn.`);
      return { ...cleaned, isTapped: false };
    }
    return cleaned;
  });

  const brutalStacks = curActiveState.tempBrutalChargeStacks || 0;
  const brokenShieldsTotal = curActiveState.actualShieldsBrokenCountThisTurn || 0;

  let finalState: GameState = {
    ...nextState,
    players: {
      ...nextState.players,
      [activePlayer]: {
        ...curActiveState,
        battleZone: updatedActiveBZ,
        shieldsBrokenThisTurn: [],
        actualShieldsBrokenCountThisTurn: undefined,
        tempShieldsBrokenByAttacker: undefined,
        tempBrutalChargeStacks: undefined,
        tempIgnoreAttackPrevention: undefined,
        tempAllUnblockableThisTurn: undefined,
        tempUnblockableRacesThisTurn: undefined,
        tempUnblockableCivsThisTurn: undefined,
        tempAttackUntappedAllThisTurn: undefined,
        tempAttackUntappedRacesThisTurn: undefined,
        tempUnblockableVsCreaturesRacesThisTurn: undefined,
        tempAttackableUntappedIds: undefined,
        tempSlayerOnBlockedThisTurn: undefined,
        tempNatureShieldBreakOnBlockedThisTurn: undefined,
        tempManaOnDestroyThisTurn: undefined,
        tempRaceBounceOnDestroyThisTurn: undefined,
        tempSlayerRacesThisTurn: undefined,
        tempAttacksIfAbleRacesThisTurn: undefined,
        tempUnblockableMaxPowerByRace: undefined,
        tempUntapAllAtEndTurn: undefined,
        tempEndTurnUntapRaces: undefined,
        tempDrawPerShieldBrokenOnAttack: undefined,
        tempOppDestroyTriggerPenalties: undefined,
        tempSwordMalevolentDeathCount: undefined,
        tempLiveAndBreatheCount: undefined
      },
      [opponentId]: {
        ...oppState,
        battleZone: resetOppBZ,
        shieldsBrokenThisTurn: [],
        actualShieldsBrokenCountThisTurn: undefined,
        tempShieldsBrokenByAttacker: undefined,
        tempBrutalChargeStacks: undefined,
        tempAttackableUntappedIds: undefined
      }
    },
    actionLog: [...nextState.actionLog, ...untapLogs]
  };

  if (brutalStacks > 0) {
    const searchLimit = brutalStacks * brokenShieldsTotal;
    const pDeck = finalState.players[activePlayer].deck;
    const creatureOpts = buildZoneOptions(finalState, activePlayer, ['deck'], (o) =>
      o.card.type.includes('Creature')
    );
    if (searchLimit > 0 && creatureOpts.length > 0) {
      if (activePlayer === 'player' && finalState.interactiveHuman) {
        finalState = enqueueInteraction(finalState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: 'brutal-charge',
          sourceCardName: 'Brutal Charge',
          actionKind: 'PLAYER_DECK_TO_HAND_MULTI',
          prompt: `Brutal Charge: Choose up to ${Math.min(
            searchLimit,
            creatureOpts.length
          )} creature(s) from your deck to put into your hand (then shuffle deck).`,
          options: creatureOpts,
          minSelections: 0,
          maxSelections: Math.min(searchLimit, creatureOpts.length)
        });
      } else {
        const picked = pDeck.filter((d) => d.card.type.includes('Creature')).slice(0, searchLimit);
        const pickedSet = new Set(picked.map((d) => d.instanceId));
        const remDeck = pDeck.filter((d) => !pickedSet.has(d.instanceId));
        finalState = {
          ...finalState,
          players: {
            ...finalState.players,
            [activePlayer]: {
              ...finalState.players[activePlayer],
              deck: remDeck,
              hand: [...finalState.players[activePlayer].hand, ...picked]
            }
          },
          actionLog: [
            ...finalState.actionLog,
            `Brutal Charge: ${activePlayer} searched deck and put ${picked.length} creature(s) into hand.`
          ]
        };
        finalState = shuffleDeckForPlayer(finalState, activePlayer);
      }
    } else {
      finalState = shuffleDeckForPlayer(
        finalState,
        activePlayer,
        `Brutal Charge: ${activePlayer} searched deck and took 0 creature(s) (shuffled).`
      );
    }
  }

  // DM12-010 Gigavrand: "At the end of each turn, if your opponent drew 2 or more cards that turn, he discards his hand."
  for (const gOwner of ['player', 'opponent'] as const) {
    const hasGigavrand = finalState.players[gOwner].battleZone.some((c) =>
      getCardCapabilities(c.card).nameLower.includes('gigavrand')
    );
    if (!hasGigavrand) continue;
    const gOpp = getOpponentId(gOwner);
    const drawn = finalState.players[gOpp].cardsDrawnThisTurn || 0;
    if (drawn >= 2 && finalState.players[gOpp].hand.length > 0) {
      finalState = discardHandCardsByIndices(
        finalState,
        gOpp,
        finalState.players[gOpp].hand.map((_, idx) => idx),
        'discarded by Gigavrand'
      );
    }
  }

  return {
    ...finalState,
    players: {
      ...finalState.players,
      player: {
        ...finalState.players.player,
        spellsCastThisTurn: 0,
        cardsDrawnThisTurn: 0
      },
      opponent: {
        ...finalState.players.opponent,
        spellsCastThisTurn: 0,
        cardsDrawnThisTurn: 0
      }
    }
  };
}

registerEngineDispatchHooks({ triggerCIP });
