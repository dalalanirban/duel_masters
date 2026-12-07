import type { CardDefinition } from '../types/card.ts';
import type {
  CardInstance,
  CreatureInstance,
  GameState,
  ManaCardInstance,
  PlayerId,
  ShieldInstance
} from './types.ts';
import {
  getCardCapabilities,
  getCardCivilizations,
  getCardRaces,
  getCreatureRaces,
  getOpponentId,
  hasDragonRace,
  isSurvivorCard,
  normalizeRace
} from './cardUtils.ts';
import { isMultiCivilization, toManaCard } from './mana.ts';
import { getCreatureEffectivePower, isWaveStrikerConditionMet } from './continuous.ts';
import { shuffleCards } from './state.ts';
import { buildZoneOptions, enqueueInteraction } from './interactionHelpers.ts';
import {
  findSaverInBattleZone,
  flattenEvolutionStack,
  hasLeaveSubstitution,
  separateEvolutionUnderlyingCreatures
} from './replacements.ts';
import {
  discardAllHandCards,
  discardHandCardsByIndices,
  discardRandomHandCards,
  drawCards,
  findCreature,
  makeShieldId,
  moveManaCardsToGraveyard,
  moveOwnShieldsToHand,
  salvageFromGraveyard,
  sendOwnShieldToGraveyard
} from './zoneOps.ts';
import { putCardFromZoneIntoBZWithBait, runRegisteredCipHook } from './cardEffectRegistry.ts';
import { canPutHandCreatureIntoBZ } from './evolutionRules.ts';
import { canOpponentTapCreature, isUntargetableByOpponent, tapCreaturesInZone } from './targeting.ts';

function isMultiCiv(c: CardDefinition): boolean {
  return isMultiCivilization(c);
}

/**
 * Triggers "When this creature leaves the battle zone" effects (DM-12 Vortex Phoenixes, etc.),
 * fired uniformly whether the creature was destroyed, bounced, sent to mana, put on deck, or shielded!
 */
export function triggerLeavesBattleZone(
  state: GameState,
  owner: PlayerId,
  creature: CreatureInstance
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const opponent = getOpponentId(owner);
  const rules = creature.card.rulesText || '';
  const cardName = getCardCapabilities(creature.card).nameLower;
  let nextState = state;

  // Death Phoenix, Avatar of Doom: "When this creature leaves the Battle Zone, your opponent discards his hand."
  if (
    cardName.includes('death phoenix') ||
    /leaves the battle zone.*(?:your |you )?opponent discards (?:his|their) hand/i.test(rules)
  ) {
    nextState = discardAllHandCards(
      nextState,
      opponent,
      `discarded entire hand (${creature.card.name})`
    );
  }

  // Cruel Naga, Avatar of Fate: "When this creature leaves the battle Zone, destroy all creatures in the battle Zone."
  if (
    cardName.includes('cruel naga') ||
    /leaves the battle zone.*destroy all creatures in the battle zone/i.test(rules)
  ) {
    const allIds = [
      ...nextState.players.player.battleZone.map((c) => c.instanceId),
      ...nextState.players.opponent.battleZone.map((c) => c.instanceId)
    ];
    if (allIds.length > 0) {
      nextState = destroyCreaturesBatch(nextState, allIds);
      nextState = {
        ...nextState,
        actionLog: [
          ...nextState.actionLog,
          `Cruel Naga's effect triggered: all creatures in the battle zone were destroyed!`
        ]
      };
    }
  }

  // Wise Starnoid, Avatar of Hope: "Whenever this creature attacks or leaves the battle zone, add the card on top of your deck to your shields face-down."
  if (
    cardName.includes('wise starnoid') ||
    /leaves the battle zone.*add the card on top of your deck to your shields/i.test(rules)
  ) {
    const p = nextState.players[owner];
    if (p.deck.length > 0) {
      const [topCard, ...restDeck] = p.deck;
      const newShield: ShieldInstance = {
        id: topCard.instanceId,
        shieldId: topCard.instanceId,
        card: topCard.card,
        isBroken: false
      };
      nextState = {
        ...nextState,
        players: {
          ...nextState.players,
          [owner]: {
            ...p,
            deck: restDeck,
            shields: [...p.shields, newShield]
          }
        },
        actionLog: [
          ...nextState.actionLog,
          `Wise Starnoid's effect triggered: added top card of deck to shields face-down!`
        ]
      };
    }
  }

  // Aura Pegasus, Avatar of Life: "Whenever this creature attacks or leaves the battle zone, reveal the top card of your deck. If it's a non-evolution creature, put it into battle zone. Otherwise, put it to your hand."
  if (
    cardName.includes('aura pegasus') ||
    /leaves the battle zone.*reveal the top card of your deck/i.test(rules)
  ) {
    nextState = resolveAuraPegasusTopDeckReveal(nextState, owner);
  }

  return nextState;
}

/**
 * Shared helper for Aura Pegasus reveal-top-card (non-evolution creature -> BZ, else -> hand).
 */
export function resolveAuraPegasusTopDeckReveal(state: GameState, player: PlayerId): GameState {
  const p = state.players[player];
  if (p.deck.length === 0) return state;

  const [topCard, ...restDeck] = p.deck;
  const isNonEvoCreature = topCard.card.type === 'Creature' && !topCard.card.isEvolution;

  if (isNonEvoCreature) {
    const newCreature: CreatureInstance = {
      instanceId: topCard.instanceId,
      card: topCard.card,
      owner: player,
      isTapped: false,
      summonedTurn: state.turn,
      powerModifier: 0
    };
    const afterPutState: GameState = {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...p,
          deck: restDeck,
          battleZone: [...p.battleZone, newCreature]
        }
      },
      actionLog: [
        ...state.actionLog,
        `Aura Pegasus revealed ${topCard.card.name} (non-evolution creature) and put it into the battle zone!`
      ]
    };
    return runRegisteredCipHook(afterPutState, player, newCreature);
  }

  return {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...p,
        deck: restDeck,
        hand: [...p.hand, topCard]
      }
    },
    actionLog: [
      ...state.actionLog,
      `Aura Pegasus revealed ${topCard.card.name} and put it into ${player}'s hand.`
    ]
  };
}

/**
 * Triggers "When this creature is destroyed" abilities AND board watchers like
 * Mongrel Man ("Whenever another creature is destroyed, you may draw a card"),
 * Simian Warrior Grash, and Slash and Burn.
 */
export function triggerDestroyed(
  state: GameState,
  owner: PlayerId,
  creature: CreatureInstance
): GameState {
  if (Boolean(state.winner)) {
    return state;
  }

  const opponent = getOpponentId(owner);
  const rules = creature.card.rulesText || '';
  const cardName = getCardCapabilities(creature.card).nameLower.trim();

  // First fire leave-battle-zone abilities (e.g. Death Phoenix, Cruel Naga, Wise Starnoid, Aura Pegasus)
  let nextState = triggerLeavesBattleZone(state, owner, creature);

  // 1. Hand Discard on Destruction
  const discardMatch = rules.match(
    /when(?:ever)? this creature is destroyed.*(?:opponent discards|discards a card at random)/i
  );
  if (
    discardMatch ||
    cardName.includes('propeller mutant') ||
    (cardName.includes('bone assassin') && (/discard/i.test(rules) || /opponent discards/i.test(rules))) ||
    (cardName.includes('gigamantis') && /discard/i.test(rules))
  ) {
    const numMatch = rules.match(/discards? (?:a|(\d+)) cards?/i);
    const count = numMatch && numMatch[1] ? parseInt(numMatch[1], 10) : 1;
    nextState = discardRandomHandCards(nextState, opponent, count);
  } else if (
    cardName.includes('schuka') ||
    /when(?:ever)? this creature is destroyed, each player discards (?:his|their) hand/i.test(rules)
  ) {
    for (const pid of ['player', 'opponent'] as const) {
      const p = nextState.players[pid];
      if (p.hand.length > 0) {
        nextState = discardHandCardsByIndices(
          nextState,
          pid,
          p.hand.map((_, idx) => idx),
          `discarded by ${creature.card.name}`
        );
      }
    }
  }

  // 2. Card Draw on Destruction (Cetibols, Phantasmal Horror Gigazal, Aqua Deformer)
  const drawMatch = rules.match(
    /when(?:ever)? this creature is destroyed.*(?:you may )?draw (?:a|(\d+)) cards?/i
  );
  if (
    drawMatch ||
    cardName.includes('cetibols') ||
    cardName.includes('gigazal') ||
    cardName.includes('aqua deformer')
  ) {
    const count = drawMatch && drawMatch[1] ? parseInt(drawMatch[1], 10) : 1;
    if (owner === 'player' && nextState.interactiveHuman && /you may draw/i.test(rules) && nextState.players[owner].deck.length > 0) {
      nextState = enqueueInteraction(nextState, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: creature.card.id,
        sourceInstanceId: creature.instanceId,
        abilityName: creature.card.name,
        effectType: 'DRAW',
        drawCount: count,
        prompt: `${creature.card.name} was destroyed. Draw ${count} card(s)?`
      });
    } else {
      nextState = drawCards(nextState, owner, count);
    }
  }

  // 3. Chain Destruction on Death (Damudo, Stallob, destroy 1 opponent creature)
  if (
    /when(?:ever)? this creature is destroyed.*destroy all creatures that have power (\d+) or less/i.test(rules) ||
    cardName.includes('damudo')
  ) {
    const powerMatch = rules.match(/power (\d+) or less/i);
    const maxPower = powerMatch ? parseInt(powerMatch[1], 10) : 3000;
    const targets = [
      ...nextState.players.player.battleZone.filter(
        (c) =>
          getCreatureEffectivePower(
            c,
            false,
            nextState.players.player,
            nextState.players.opponent,
            nextState.activePlayer !== 'player',
            nextState
          ) <= maxPower
      ),
      ...nextState.players.opponent.battleZone.filter(
        (c) =>
          getCreatureEffectivePower(
            c,
            false,
            nextState.players.opponent,
            nextState.players.player,
            nextState.activePlayer !== 'opponent',
            nextState
          ) <= maxPower
      )
    ].map((c) => c.instanceId);
    nextState = destroyCreaturesBatch(nextState, targets);
  } else if (
    /when(?:ever)? this creature is destroyed.*destroy all creatures/i.test(rules) ||
    cardName.includes('stallob')
  ) {
    const allIds = [
      ...nextState.players.player.battleZone.map((c) => c.instanceId),
      ...nextState.players.opponent.battleZone.map((c) => c.instanceId)
    ];
    nextState = destroyCreaturesBatch(nextState, allIds);
  } else if (
    /when(?:ever)? this creature is destroyed.*destroy (?:one|1|a) of your opponent's creatures/i.test(rules)
  ) {
    const oppBZ = nextState.players[opponent].battleZone;
    if (oppBZ.length > 0) {
      const sorted = [...oppBZ].sort(
        (a, b) =>
          getCreatureEffectivePower(
            b,
            false,
            nextState.players[opponent],
            nextState.players[owner],
            nextState.activePlayer !== opponent,
            nextState
          ) -
          getCreatureEffectivePower(
            a,
            false,
            nextState.players[opponent],
            nextState.players[owner],
            nextState.activePlayer !== opponent,
            nextState
          )
      );
      nextState = destroyCreature(nextState, sorted[0].instanceId);
    }
  }

  // 4. Tap Opponent Creatures on Death (Jil Warka)
  const tapMatch = rules.match(
    /when(?:ever)? this creature is destroyed.*(?:choose up to (\d+) of your opponent's creatures .* and tap them|tap (?:up to (\d+) )?of your opponent's creatures)/i
  );
  if (tapMatch || cardName.includes('jil warka')) {
    const count =
      tapMatch && (tapMatch[1] || tapMatch[2]) ? parseInt(tapMatch[1] || tapMatch[2], 10) : 2;
    const oppBZ = nextState.players[opponent].battleZone;
    const untapped = oppBZ.filter(
      (c) => !c.isTapped && !isUntargetableByOpponent(c) && canOpponentTapCreature(c, owner)
    );
    if (untapped.length > 0) {
      if (owner === 'player' && nextState.interactiveHuman) {
        const tapableIds = new Set(untapped.map((c) => c.instanceId));
        const tapOpts = buildZoneOptions(
          nextState,
          opponent,
          ['battleZone'],
          (o) => tapableIds.has(o.instanceId)
        );
        const maxPick = Math.min(count, tapOpts.length);
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_TAP_OPP_BZ',
          prompt: `${creature.card.name}: Choose up to ${maxPick} of your opponent's creatures to tap.`,
          options: tapOpts,
          minSelections: 0,
          maxSelections: maxPick
        });
      } else {
        const toTap = untapped.slice(0, count);
        const tapIds = new Set(toTap.map((c) => c.instanceId));
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [opponent]: {
              ...nextState.players[opponent],
              battleZone: tapCreaturesInZone(oppBZ, owner, (c) => tapIds.has(c.instanceId))
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${creature.card.name}'s destruction effect tapped ${toTap.map((c) => c.card.name).join(', ')}.`
          ]
        };
      }
    }
  }

  // 5. Mana Destruction on Death (Bombersaur, Engineer Kipo)
  if (
    /when(?:ever)? this creature is destroyed, each player (?:chooses|destroys) (\d+)?.*mana zone.*into (?:his|their) graveyard/i.test(
      rules
    ) ||
    cardName.includes('bombersaur') ||
    cardName.includes('engineer kipo')
  ) {
    const manaCount = cardName.includes('bombersaur') ? 2 : 1;
    for (const pid of ['player', 'opponent'] as const) {
      const pState = nextState.players[pid];
      if (pState.manaZone.length > 0) {
        if (pid === 'player' && nextState.interactiveHuman) {
          const manaOpts = buildZoneOptions(nextState, 'player', ['manaZone']);
          const pickCount = Math.min(manaCount, manaOpts.length);
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: creature.card.id,
            sourceCardName: creature.card.name,
            actionKind: 'PLAYER_MANA_TO_GY',
            prompt: `${creature.card.name}: Choose ${pickCount} card(s) in your mana zone to put into your graveyard.`,
            options: manaOpts,
            minSelections: pickCount,
            maxSelections: pickCount,
            contextData: { causedByPlayer: owner }
          });
        } else {
          const removedIds = pState.manaZone.slice(0, manaCount).map((m) => m.instanceId);
          nextState = moveManaCardsToGraveyard(nextState, pid, removedIds, {
            causedByPlayer: owner,
            sourceCardId: creature.card.id,
            sourceCardName: creature.card.name
          });
        }
      }
    }
  }

  // 6. Graveyard Salvage on Death (Bat Doctor, Pharzi)
  if (
    /when(?:ever)? this creature is destroyed.*return (?:another )?creature from your graveyard to your hand/i.test(
      rules
    ) ||
    cardName.includes('bat doctor')
  ) {
    if (owner === 'player' && nextState.interactiveHuman) {
      const gyOpts = buildZoneOptions(
        nextState,
        'player',
        ['graveyard'],
        (o) =>
          o.instanceId !== creature.instanceId &&
          (o.card.type === 'Creature' || o.card.type === 'Evolution Creature')
      );
      if (gyOpts.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${creature.card.name}: Return a creature from your graveyard to your hand? (Optional)`,
          options: gyOpts,
          minSelections: 0,
          maxSelections: 1
        });
      }
    } else {
      const mustExcludeSelf =
        cardName.includes('bat doctor') || /return another creature/i.test(rules);
      nextState = salvageFromGraveyard(
        nextState,
        owner,
        (c) => (c.type === 'Creature' || c.type === 'Evolution Creature'),
        'hand',
        {
          pickMostRecent: true,
          ...(mustExcludeSelf ? { excludeInstanceIds: [creature.instanceId] } : {})
        }
      );
    }
  } else if (
    /when(?:ever)? this creature is destroyed.*return a spell from your graveyard to your hand/i.test(
      rules
    ) ||
    cardName.includes('pharzi')
  ) {
    if (owner === 'player' && nextState.interactiveHuman) {
      const gyOpts = buildZoneOptions(nextState, 'player', ['graveyard'], (o) => o.card.type === 'Spell');
      if (gyOpts.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: `${creature.card.name}: Return a spell from your graveyard to your hand? (Optional)`,
          options: gyOpts,
          minSelections: 0,
          maxSelections: 1
        });
      }
    } else {
      nextState = salvageFromGraveyard(
        nextState,
        owner,
        (c) => c.type === 'Spell',
        'hand',
        { pickMostRecent: true }
      );
    }
  } else if (cardName.includes('bone piercer')) {
    const manaCreatureOpts = buildZoneOptions(nextState, owner, ['manaZone'], (o) =>
      o.card.type.includes('Creature')
    );
    if (manaCreatureOpts.length > 0) {
      if (owner === 'player' && nextState.interactiveHuman) {
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_MANA_RECOVERY',
          prompt: `${creature.card.name}: Return a creature from your mana zone to your hand? (Optional)`,
          options: manaCreatureOpts,
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        const picked = manaCreatureOpts[0];
        const pS = nextState.players[owner];
        const manaItem = pS.manaZone.find((m) => m.instanceId === picked.instanceId);
        if (manaItem) {
          nextState = {
            ...nextState,
            players: {
              ...nextState.players,
              [owner]: {
                ...pS,
                manaZone: pS.manaZone.filter((m) => m.instanceId !== manaItem.instanceId),
                hand: [...pS.hand, { instanceId: manaItem.instanceId, card: manaItem.card, owner }]
              }
            },
            actionLog: [...nextState.actionLog, `Bone Piercer returned ${manaItem.card.name} from mana zone to hand.`]
          };
        }
      }
    }
  }

  // 7. Shield to Hand on Death (Jewel Spider)
  if (
    /when(?:ever)? this creature is destroyed.*choose one of your shields and put it into your hand/i.test(
      rules
    ) ||
    cardName.includes('jewel spider')
  ) {
    const unbrokenShields = nextState.players[owner].shields.filter((s) => !s.isBroken);
    if (unbrokenShields.length > 0) {
      if (owner === 'player' && nextState.interactiveHuman) {
        const sOpts = buildZoneOptions(nextState, 'player', ['shields'], undefined, { hideCards: true });
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_SHIELD_TO_HAND',
          prompt: `${creature.card.name}: Choose 1 of your shields to put into your hand (no Shield Trigger, Optional).`,
          options: sOpts,
          minSelections: 0,
          maxSelections: 1,
          contextData: { allowShieldTrigger: false }
        });
      } else {
        nextState = moveOwnShieldsToHand(
          nextState,
          owner,
          [unbrokenShields[0].id],
          false,
          creature.card.name
        );
      }
    }
  }

  // 7b. Shield to Graveyard on Death (Bruiser Dragon)
  if (
    cardName.includes('bruiser dragon') ||
    /when(?:ever)? this creature is destroyed,\s*choose one of your shields and put it into your graveyard/i.test(
      rules
    )
  ) {
    nextState = sendOwnShieldToGraveyard(nextState, owner, creature.card);
  }

  // 7c. Kyrstron, Lair Delver: When destroyed, you may put a Dragon from hand into battle zone
  if (
    cardName.includes('kyrstron') ||
    /when(?:ever)? this creature is destroyed, you may put a creature that has dragon in its race from your hand into the battle zone/i.test(
      rules
    )
  ) {
    const pS = nextState.players[owner];
    const dragonHand = pS.hand.filter(
      (h) => h.card.type === 'Creature' && !h.card.isEvolution && hasDragonRace(getCardRaces(h.card))
    );
    if (dragonHand.length > 0) {
      if (owner === 'player' && nextState.interactiveHuman) {
        const dSet = new Set(dragonHand.map((d) => d.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_PUT_CREATURES_HAND_TO_BZ',
          prompt: `${creature.card.name}: Put a Dragon creature from your hand into the battle zone?`,
          options: buildZoneOptions(nextState, 'player', ['hand'], (o) => dSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        const picked = [...dragonHand].sort((a, b) => (b.card.power ?? 0) - (a.card.power ?? 0))[0];
        const placed: CreatureInstance = {
          instanceId: picked.instanceId,
          card: picked.card,
          owner,
          isTapped: false,
          summonedTurn: nextState.turn,
          powerModifier: 0
        };
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [owner]: {
              ...pS,
              hand: pS.hand.filter((h) => h.instanceId !== picked.instanceId),
              battleZone: [...pS.battleZone, placed]
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `${creature.card.name}: ${owner} put ${picked.card.name} from hand into the battle zone!`
          ]
        };
        nextState = runRegisteredCipHook(nextState, owner, placed);
      }
    }
  }

  // 7d. Obsidian Scarab / Ambush Scorpion: put matching copy from mana zone into battle zone
  if (cardName.includes('obsidian scarab') || cardName.includes('ambush scorpion')) {
    const matchTarget = cardName.includes('obsidian scarab') ? 'obsidian scarab' : 'ambush scorpion';
    const pS = nextState.players[owner];
    const manaCopies = pS.manaZone.filter(
      (m) =>
        getCardCapabilities(m.card).nameLower.includes(matchTarget) &&
        canPutHandCreatureIntoBZ(m.card, pS.battleZone)
    );
    if (manaCopies.length > 0) {
      if (owner === 'player' && nextState.interactiveHuman) {
        const mSet = new Set(manaCopies.map((m) => m.instanceId));
        nextState = enqueueInteraction(nextState, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PUT_MANA_CREATURE_TO_BZ',
          prompt: `${creature.card.name}: Put ${manaCopies[0].card.name} from your mana zone into the battle zone?`,
          options: buildZoneOptions(nextState, 'player', ['manaZone'], (o) => mSet.has(o.instanceId)),
          minSelections: 0,
          maxSelections: 1
        });
      } else {
        nextState = putCardFromZoneIntoBZWithBait(
          nextState,
          owner,
          manaCopies[0],
          'manaZone',
          creature.card.id,
          creature.card.name
        );
      }
    }
  }

  // 7e. Lamiel, Destiny Enforcer (Wave Striker): during opponent's turn, whenever one of your creatures is destroyed, may draw 1
  if (state.activePlayer !== owner) {
    const wsActiveBefore = isWaveStrikerConditionMet([
      state.players.player.battleZone,
      state.players.opponent.battleZone
    ]);
    const wsActiveNow = isWaveStrikerConditionMet([
      nextState.players.player.battleZone,
      nextState.players.opponent.battleZone
    ]);
    const survivingLamiels = nextState.players[owner].battleZone.filter((c) =>
      getCardCapabilities(c.card).nameLower.includes('lamiel')
    ).length;
    const lamielCount = (wsActiveNow ? survivingLamiels : 0) + (cardName.includes('lamiel') && wsActiveBefore ? 1 : 0);
    if (lamielCount > 0) {
      if (owner === 'player' && nextState.interactiveHuman && nextState.players[owner].deck.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: 'lamiel-destiny-enforcer',
          abilityName: 'Lamiel, Destiny Enforcer',
          effectType: 'DRAW',
          drawCount: lamielCount,
          prompt: `Lamiel, Destiny Enforcer: Your creature was destroyed during opponent's turn. Draw ${lamielCount} card(s)?`
        });
      } else {
        nextState = drawCards(nextState, owner, lamielCount);
      }
    }
  }

  // 8. Board-wide watchers on any creature destroyed: Mongrel Man, Simian Warrior Grash, Slash and Burn
  for (const pid of ['player', 'opponent'] as const) {
    const mongrelCount = nextState.players[pid].battleZone.filter((c) =>
      getCardCapabilities(c.card).nameLower.includes('mongrel man')
    ).length;
    if (mongrelCount > 0) {
      if (pid === 'player' && nextState.interactiveHuman && nextState.players[pid].deck.length > 0) {
        nextState = enqueueInteraction(nextState, {
          type: 'OPTIONAL_CHOICE',
          player: 'player',
          sourceCardId: 'mongrel-man',
          abilityName: 'Mongrel Man',
          effectType: 'DRAW',
          drawCount: mongrelCount,
          prompt: `Mongrel Man: Another creature was destroyed. Draw ${mongrelCount} card(s)?`
        });
      } else {
        nextState = drawCards(nextState, pid, mongrelCount);
      }
    }
  }

  // Simian Warrior Grash: whenever one of your Armorloids is destroyed, opponent puts 1 mana into graveyard
  if (getCreatureRaces(creature).some((r) => normalizeRace(r) === 'armorloid')) {
    const grashCount = nextState.players[owner].battleZone.filter((c) =>
      getCardCapabilities(c.card).nameLower.includes('simian warrior grash')
    ).length;
    if (grashCount > 0) {
      const oppState = nextState.players[opponent];
      const countToKill = Math.min(grashCount, oppState.manaZone.length);
      if (countToKill > 0) {
        if (opponent === 'player' && nextState.interactiveHuman) {
          const manaOpts = buildZoneOptions(nextState, 'player', ['manaZone']);
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: 'simian-warrior-grash',
            sourceCardName: 'Simian Warrior Grash',
            actionKind: 'PLAYER_MANA_TO_GY',
            prompt: `Simian Warrior Grash: Choose ${countToKill} card(s) in your mana zone to put into your graveyard.`,
            options: manaOpts,
            minSelections: countToKill,
            maxSelections: countToKill,
            contextData: { causedByPlayer: owner }
          });
        } else {
          const lostIds = oppState.manaZone.slice(0, countToKill).map((m) => m.instanceId);
          nextState = moveManaCardsToGraveyard(nextState, opponent, lostIds, {
            causedByPlayer: owner,
            sourceCardId: 'simian-warrior-grash',
            sourceCardName: 'Simian Warrior Grash'
          });
        }
      }
    }
  }

  // Slash and Burn: whenever any opponent creature is destroyed this turn, opponent sacrifices 1 mana and 1 shield
  const oppWatcher = nextState.players[opponent];
  const sbStacks = oppWatcher.tempOppDestroyTriggerPenalties || 0;
  if (sbStacks > 0) {
    if (owner === 'player' && nextState.interactiveHuman) {
      for (let s = 0; s < sbStacks; s++) {
        const manaOpts = buildZoneOptions(nextState, 'player', ['manaZone']);
        const shieldOpts = buildZoneOptions(nextState, 'player', ['shields'], undefined, { hideCards: true });
        if (manaOpts.length > 0) {
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: 'slash-and-burn',
            sourceCardName: 'Slash and Burn',
            actionKind: 'PLAYER_MANA_TO_GY',
            prompt: 'Slash and Burn: Choose 1 card in your mana zone to put into your graveyard.',
            options: manaOpts,
            minSelections: 1,
            maxSelections: 1,
            contextData: { followedByShieldGY: shieldOpts.length > 0, causedByPlayer: opponent }
          });
        } else if (shieldOpts.length > 0) {
          nextState = enqueueInteraction(nextState, {
            type: 'ZONE_SELECTION',
            player: 'player',
            sourceCardId: 'slash-and-burn',
            sourceCardName: 'Slash and Burn',
            actionKind: 'PLAYER_SHIELD_TO_GY',
            prompt: 'Slash and Burn: Choose 1 of your shields to put into your graveyard.',
            options: shieldOpts,
            minSelections: 1,
            maxSelections: 1
          });
        }
      }
    } else {
      for (let s = 0; s < sbStacks; s++) {
        const curMana = nextState.players[owner].manaZone;
        if (curMana.length > 0) {
          nextState = moveManaCardsToGraveyard(nextState, owner, [curMana[0].instanceId], {
            causedByPlayer: opponent,
            sourceCardId: 'slash-and-burn',
            sourceCardName: 'Slash and Burn'
          });
        }
        const targetState = nextState.players[owner];
        let nextShields = targetState.shields;
        const newGrave = [...targetState.graveyard];
        const unbroken = nextShields.filter((sh) => !sh.isBroken);
        if (unbroken.length > 0) {
          const s0 = unbroken[0];
          nextShields = nextShields.filter((sh) => sh.id !== s0.id);
          newGrave.push({ instanceId: s0.id, card: s0.card, owner });
        }
        nextState = {
          ...nextState,
          players: {
            ...nextState.players,
            [owner]: {
              ...targetState,
              shields: nextShields,
              graveyard: newGrave
            }
          },
          actionLog: [
            ...nextState.actionLog,
            `Slash and Burn triggered: ${owner} put 1 mana card and 1 shield into the graveyard.`
          ]
        };
      }
    }
  }

  return nextState;
}

/**
 * Verifies that a creature actually reached `owner`'s graveyard after destruction
 * (i.e. was removed from all battle zones and not replaced to hand/mana/shields by Chilias/Sprout/Aless/Mihail).
 */
export function wasCreatureDestroyedToGraveyard(
  state: GameState,
  owner: PlayerId,
  instanceId: string
): boolean {
  const stillInBZ =
    state.players.player.battleZone.some((c) => c.instanceId === instanceId) ||
    state.players.opponent.battleZone.some((c) => c.instanceId === instanceId);
  return !stillInBZ && state.players[owner].graveyard.some((g) => g.instanceId === instanceId);
}

/**
 * Checks whether a creature has a destroy-replacement effect routing it to hand/mana/shields instead of graveyard.
 */
function checkDestroyZoneReplacement(
  state: GameState,
  owner: PlayerId,
  creature: CreatureInstance
): 'hand' | 'manaZone' | 'shields' | 'deck' | 'dracodanceMana' | null {
  const ownerState = state.players[owner];
  const rules = creature.card.rulesText || '';
  const nameLower = getCardCapabilities(creature.card).nameLower;

  // 0a. Conditional self-replacement: Kalute, Vizier of Eternity (only when another Kalute is in BZ)
  const isKalute = nameLower.includes('kalute');
  if (isKalute) {
    const hasOtherKalute = [
      ...state.players.player.battleZone,
      ...state.players.opponent.battleZone
    ].some(
      (c) =>
        c.instanceId !== creature.instanceId &&
        getCardCapabilities(c.card).nameLower.includes('kalute')
    );
    return hasOtherKalute ? 'hand' : null;
  }

  // 0b. Conditional Dracodance Totem (only when owner has a Dragon in mana zone)
  const isDracodance = nameLower.includes('dracodance totem');
  if (isDracodance) {
    const hasDragonInMana = ownerState.manaZone.some((m) => hasDragonRace(getCardRaces(m.card)));
    return hasDragonInMana ? 'dracodanceMana' : null;
  }

  // 0c. Shuffle into deck replacement (Ryudmila, Channeler of Suns)
  if (
    nameLower.includes('ryudmila') ||
    /when(?:ever)? this creature (?:would be|is) destroyed.*shuffle it into your deck instead/i.test(
      rules
    )
  ) {
    return 'deck';
  }

  // 1. Return to hand replacement
  const bounceMatch =
    /when(?:ever)? this creature (?:would be|is) destroyed.*(?:return (?:it|this creature) to (?:your|its owner's) hand|put (?:it|this creature) into (?:your|its owner's) hand) instead/i.test(
      rules
    );
  const hasMysticMagicianAura =
    /silent skill/i.test(rules) &&
    ownerState.battleZone.some((c) => getCardCapabilities(c.card).nameLower.includes('mystic magician'));
  const wsMet = isWaveStrikerConditionMet([
    state.players.player.battleZone,
    state.players.opponent.battleZone
  ]);
  const isRevivalSoldierActive = nameLower.includes('revival soldier') && wsMet;
  const isWaveStrikerGated = /wave striker/i.test(rules);
  const hasRaceBounceTemp =
    ownerState.tempRaceBounceOnDestroyThisTurn &&
    getCreatureRaces(creature).some((r) =>
      ownerState.tempRaceBounceOnDestroyThisTurn!.includes(normalizeRace(r))
    );
  const isFriendlyDarkness = getCardCivilizations(creature.card).includes('Darkness');
  const hasJackViperAura =
    isFriendlyDarkness &&
    ownerState.battleZone.some(
      (c) =>
        c.instanceId !== creature.instanceId &&
        getCardCapabilities(c.card).nameLower.includes('jack viper')
    );

  if (
    creature.tempBounceOnDestroy ||
    hasRaceBounceTemp ||
    (bounceMatch && (!isWaveStrikerGated || wsMet)) ||
    hasMysticMagicianAura ||
    hasJackViperAura ||
    isRevivalSoldierActive ||
    nameLower.includes('aqua soldier') ||
    nameLower.includes('chilias') ||
    nameLower.includes('aqua knight') ||
    nameLower.includes('reconnaissance vehicle') ||
    nameLower.includes('aqua agent') ||
    nameLower.includes('aqua ranger') ||
    nameLower.includes('crystal jouster') ||
    nameLower.includes('aqua skydiver') ||
    nameLower.includes('gigastand') ||
    nameLower.includes('dream pirate')
  ) {
    return 'hand';
  }

  // 2. Put into mana zone replacement
  const manaMatch =
    /when(?:ever)? this creature (?:would be|is) destroyed.*put (?:it|this creature) into (?:your|its owner's) mana zone instead/i.test(
      rules
    );
  const isFriendlyNature = getCardCivilizations(creature.card).includes('Nature');
  const hasGigamantisAura =
    isFriendlyNature &&
    ownerState.battleZone.some(
      (c) =>
        c.instanceId !== creature.instanceId &&
        getCardCapabilities(c.card).nameLower.includes('gigamantis')
    );
  const hasBalloonshroomAura =
    isSurvivorCard(creature.card) &&
    ownerState.battleZone.some(
      (c) =>
        getCardCapabilities(c.card).nameLower.includes('balloonshroom') ||
        (isSurvivorCard(c.card) && /put it into your mana zone instead/i.test(c.card.rulesText || ''))
    );

  if (
    ownerState.tempManaOnDestroyThisTurn ||
    creature.tempManaOnDestroy ||
    manaMatch ||
    hasGigamantisAura ||
    hasBalloonshroomAura ||
    nameLower.includes('pochan') ||
    nameLower.includes('aura blast') ||
    nameLower.includes('coiling vines') ||
    nameLower.includes('mighty shouter') ||
    nameLower.includes('red-eye scorpion') ||
    nameLower.includes('balloonshroom') ||
    nameLower.includes('solid horn') ||
    nameLower.includes('shaman broccoli')
  ) {
    return 'manaZone';
  }

  // 3. Add to shields replacement (e.g. Ouks, Aless, the Oracle)
  const shieldMatch =
    /(?:when(?:ever)? this creature (?:would be|is) destroyed|when this creature would be put into your graveyard from the battle zone).*add (?:it|this creature) to (?:your|its owner's) shields.*instead/i.test(
      rules
    );
  if (shieldMatch || nameLower.includes('ouks') || nameLower.includes('aless')) {
    return 'shields';
  }

  return null;
}

/**
 * Destroys a creature in the battle zone honoring all official Duel Masters replacements:
 * 1. Mihail, Celestial Elemental ("stays in battle zone instead")
 * 2. Saver sacrifice replacement (excluding any simultaneous batch-doomed Savers)
 * 3. Phoenix leave-substitution (top card goes to graveyard, underlying creatures separate)
 * 4. Zone-redirection replacements (Hand, Mana Zone, Shields)
 * 5. Standard graveyard destruction + Destroyed / Leave-BZ triggers
 */
export interface DestroyOptions {
  skipInteractiveSaver?: boolean;
  skipInteractiveReplacement?: boolean;
  remainingDestroyIds?: string[];
  skipZeroPowerCheck?: boolean;
}

function isOptionalDestroyReplacement(
  state: GameState,
  owner: PlayerId,
  creature: CreatureInstance,
  replacementDest: 'hand' | 'manaZone' | 'shields' | 'deck' | 'dracodanceMana' | null
): boolean {
  if (replacementDest !== 'hand') return false;
  const rules = creature.card.rulesText || '';
  const nameLower = getCardCapabilities(creature.card).nameLower;
  const ownerState = state.players[owner];
  const isDarkness = getCardCivilizations(creature.card).includes('Darkness');
  const hasJackViper =
    isDarkness &&
    ownerState.battleZone.some(
      (c) => c.instanceId !== creature.instanceId && getCardCapabilities(c.card).nameLower.includes('jack viper')
    );

  return (
    /you may return (?:it|this creature) to (?:your|its owner's) hand instead/i.test(rules) ||
    nameLower.includes('aqua agent') ||
    nameLower.includes('gigastand') ||
    nameLower.includes('dream pirate') ||
    hasJackViper
  );
}

/**
 * Destroys a creature in battle zones using canonical replacement priority:
 * 0a. Mihail protection
 * 0b. Saver sacrifice
 * 0c. Vortex Phoenix / explicit leave-substitution (only top card leaves; base creatures separate back onto BZ)
 * 1.  Hand / Mana / Shield destroy replacements (evolution stacks leave WITH top card!)
 * 2.  Graveyard + Destroyed triggers
 */
export function destroyCreature(
  state: GameState,
  creatureInstanceId: string,
  excludedSaverIds?: Set<string>,
  options?: DestroyOptions
): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) {
    return state;
  }

  const { creature, owner } = found;
  const ownerState = state.players[owner];

  // 0a. Mihail, Celestial Elemental ("Whenever another creature would be destroyed, it stays in the battle zone instead.")
  const allOtherCreatures = [
    ...state.players.player.battleZone,
    ...state.players.opponent.battleZone
  ].filter((c) => c.instanceId !== creatureInstanceId);
  if (allOtherCreatures.some((c) => getCardCapabilities(c.card).nameLower.includes('mihail'))) {
    return {
      ...state,
      actionLog: [
        ...state.actionLog,
        `Mihail prevented ${creature.card.name} from being destroyed (stayed in battle zone)!`
      ]
    };
  }

  // 0b. Saver sacrifice replacement (cannot sacrifice a creature dying in the same simultaneous wave!)
  const saver = !options?.skipInteractiveSaver
    ? findSaverInBattleZone(ownerState.battleZone, creature, excludedSaverIds)
    : null;
  if (saver) {
    if (owner === 'player' && state.interactiveHuman) {
      return enqueueInteraction(state, {
        type: 'OPTIONAL_CHOICE',
        player: 'player',
        sourceCardId: saver.card.id,
        sourceInstanceId: saver.instanceId,
        abilityName: saver.card.name,
        effectType: 'SAVER_REPLACEMENT',
        targetInstanceId: creatureInstanceId,
        saverInstanceId: saver.instanceId,
        remainingDestroyIds: options?.remainingDestroyIds,
        prompt: `${saver.card.name}: ${creature.card.name} would be destroyed. Sacrifice ${saver.card.name} instead?`
      });
    }
    const nextExcluded = new Set([...(excludedSaverIds || []), creatureInstanceId, saver.instanceId]);
    const stateWithSaverSacrificed = destroyCreature(state, saver.instanceId, nextExcluded);
    return {
      ...stateWithSaverSacrificed,
      actionLog: [
        ...stateWithSaverSacrificed.actionLog,
        `${saver.card.name} sacrificed itself as a Saver to protect ${creature.card.name}!`
      ]
    };
  }

  const finalizeZoneReplacedDestroy = (nextState: GameState): GameState => {
    const afterLeave = triggerLeavesBattleZone(nextState, owner, { ...creature, evolvedOn: [] });
    if (excludedSaverIds || options?.skipZeroPowerCheck || afterLeave.pendingInteraction || afterLeave.winner) {
      return afterLeave;
    }
    return enforceZeroPowerDestruction(afterLeave);
  };

  // 0c. Phoenix leave-substitution (only top card leaves; underlying baits separate cleanly).
  // Active zone-redirection destroy replacements (Fruit of Eternity, Jack Viper, Ryudmila, etc.)
  // redirect the top Phoenix card while still returning underlying baits to the battle zone!
  if (hasLeaveSubstitution(creature) && creature.evolvedOn && creature.evolvedOn.length > 0) {
    const restoredCreatures = separateEvolutionUnderlyingCreatures(creature, state.turn);
    const remainingBZ = [
      ...ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
      ...restoredCreatures
    ];
    const topCardInstance: CardInstance = {
      instanceId: creature.instanceId,
      card: creature.card,
      owner
    };
    const phoenixRawDest = checkDestroyZoneReplacement(state, owner, creature);
    const phoenixIsOpt = isOptionalDestroyReplacement(state, owner, creature, phoenixRawDest);
    const phoenixZoneDest =
      options?.skipInteractiveReplacement && phoenixIsOpt ? null : phoenixRawDest;

    if (phoenixZoneDest === 'manaZone' || phoenixZoneDest === 'dracodanceMana') {
      const manaState: GameState = {
        ...state,
        players: {
          ...state.players,
          [owner]: {
            ...ownerState,
            battleZone: remainingBZ,
            manaZone: [...ownerState.manaZone, toManaCard(creature)]
          }
        },
        actionLog: [
          ...state.actionLog,
          `${creature.card.name}'s top card was put into ${owner}'s mana zone instead of being destroyed, and the underlying creatures separated back into the battle zone!`
        ]
      };
      return finalizeZoneReplacedDestroy(manaState);
    }

    if (phoenixZoneDest === 'hand') {
      const handState: GameState = {
        ...state,
        players: {
          ...state.players,
          [owner]: {
            ...ownerState,
            battleZone: remainingBZ,
            hand: [...ownerState.hand, topCardInstance]
          }
        },
        actionLog: [
          ...state.actionLog,
          `${creature.card.name}'s top card returned to ${owner}'s hand instead of being destroyed, and the underlying creatures separated back into the battle zone!`
        ]
      };
      return finalizeZoneReplacedDestroy(handState);
    }

    if (phoenixZoneDest === 'deck') {
      const deckState: GameState = {
        ...state,
        players: {
          ...state.players,
          [owner]: {
            ...ownerState,
            battleZone: remainingBZ,
            deck: shuffleCards([...ownerState.deck, topCardInstance])
          }
        },
        actionLog: [
          ...state.actionLog,
          `${creature.card.name}'s top card was shuffled into ${owner}'s deck instead of being destroyed, and the underlying creatures separated back into the battle zone!`
        ]
      };
      return finalizeZoneReplacedDestroy(deckState);
    }

    if (phoenixZoneDest === 'shields') {
      const sid = makeShieldId(owner, ownerState.shields.length);
      const shieldState: GameState = {
        ...state,
        players: {
          ...state.players,
          [owner]: {
            ...ownerState,
            battleZone: remainingBZ,
            shields: [...ownerState.shields, { id: sid, shieldId: sid, card: creature.card, isBroken: false }]
          }
        },
        actionLog: [
          ...state.actionLog,
          `${creature.card.name}'s top card was added to ${owner}'s shields instead of being destroyed, and the underlying creatures separated back into the battle zone!`
        ]
      };
      return finalizeZoneReplacedDestroy(shieldState);
    }

    const nextState: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: remainingBZ,
          graveyard: [...ownerState.graveyard, topCardInstance]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name}'s Phoenix effect activated: only the top card went to the graveyard, and the underlying creatures separated back into the battle zone!`
      ]
    };
    const destroyedPhoenix = triggerDestroyed(nextState, owner, { ...creature, evolvedOn: [] });
    if (excludedSaverIds || options?.skipZeroPowerCheck || destroyedPhoenix.pendingInteraction || destroyedPhoenix.winner) {
      return destroyedPhoenix;
    }
    return enforceZeroPowerDestruction(destroyedPhoenix);
  }

  // 1. Check Hand / Mana / Shield replacement
  const rawReplacementDest = checkDestroyZoneReplacement(state, owner, creature);
  const isOptionalReplacement = isOptionalDestroyReplacement(state, owner, creature, rawReplacementDest);
  if (
    !options?.skipInteractiveReplacement &&
    owner === 'player' &&
    state.interactiveHuman &&
    isOptionalReplacement
  ) {
    return enqueueInteraction(state, {
      type: 'OPTIONAL_CHOICE',
      player: 'player',
      sourceCardId: creature.card.id,
      sourceInstanceId: creature.instanceId,
      abilityName: creature.card.name,
      effectType: 'DESTROY_TO_HAND',
      targetInstanceId: creatureInstanceId,
      remainingDestroyIds: options?.remainingDestroyIds,
      prompt: `${creature.card.name} would be destroyed. Return it to your hand instead?`
    });
  }
  const replacementDest =
    options?.skipInteractiveReplacement && isOptionalReplacement ? null : rawReplacementDest;
  if (replacementDest === 'hand') {
    const cardsToHand: CardInstance[] = [
      { instanceId: creature.instanceId, card: creature.card, owner },
      ...flattenEvolutionStack(creature.evolvedOn)
    ];
    let bouncedState: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
          hand: [...ownerState.hand, ...cardsToHand]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name} returned to hand instead of being destroyed.`
      ]
    };
    const nameLower = getCardCapabilities(creature.card).nameLower;
    if (
      nameLower.includes('gigastand') ||
      nameLower.includes('dream pirate') ||
      /if you do,\s*(?:discard a card from your hand|put a card from your hand into your graveyard)/i.test(
        creature.card.rulesText || ''
      )
    ) {
      bouncedState = discardHandCardsByIndices(
        bouncedState,
        owner,
        [0],
        `discarded (${creature.card.name})`
      );
    }
    return finalizeZoneReplacedDestroy(bouncedState);
  }

  if (replacementDest === 'manaZone') {
    const cardsToMana: ManaCardInstance[] = [
      toManaCard(creature),
      ...flattenEvolutionStack(creature.evolvedOn).map((uc) => toManaCard(uc))
    ];
    return finalizeZoneReplacedDestroy({
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
          manaZone: [...ownerState.manaZone, ...cardsToMana]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name} was put into the mana zone instead of being destroyed.`
      ]
    });
  }

  if (replacementDest === 'deck') {
    const cardsToDeck: CardInstance[] = [
      { instanceId: creature.instanceId, card: creature.card, owner },
      ...flattenEvolutionStack(creature.evolvedOn)
    ];
    return finalizeZoneReplacedDestroy({
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
          deck: shuffleCards([...ownerState.deck, ...cardsToDeck])
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name} was shuffled into ${owner}'s deck instead of being destroyed.`
      ]
    });
  }

  if (replacementDest === 'dracodanceMana') {
    const cardsToMana: ManaCardInstance[] = [
      toManaCard(creature),
      ...flattenEvolutionStack(creature.evolvedOn).map((uc) => toManaCard(uc))
    ];
    let afterPut: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
          manaZone: [...ownerState.manaZone, ...cardsToMana]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name} was put into the mana zone instead of being destroyed.`
      ]
    };
    const dragonsInMana = afterPut.players[owner].manaZone.filter((m) =>
      hasDragonRace(getCardRaces(m.card))
    );
    if (dragonsInMana.length > 0) {
      if (owner === 'player' && afterPut.interactiveHuman) {
        const dSet = new Set(dragonsInMana.map((d) => d.instanceId));
        afterPut = triggerLeavesBattleZone(afterPut, owner, { ...creature, evolvedOn: [] });
        return enqueueInteraction(afterPut, {
          type: 'ZONE_SELECTION',
          player: 'player',
          sourceCardId: creature.card.id,
          sourceCardName: creature.card.name,
          actionKind: 'PLAYER_MANA_RECOVERY',
          prompt: `${creature.card.name}: Choose a Dragon in your mana zone to return to your hand.`,
          options: buildZoneOptions(afterPut, 'player', ['manaZone'], (o) => dSet.has(o.instanceId)),
          minSelections: 1,
          maxSelections: 1
        });
      }
      const retDragon = dragonsInMana[0];
      const curOwnerState = afterPut.players[owner];
      afterPut = {
        ...afterPut,
        players: {
          ...afterPut.players,
          [owner]: {
            ...curOwnerState,
            manaZone: curOwnerState.manaZone.filter((m) => m.instanceId !== retDragon.instanceId),
            hand: [
              ...curOwnerState.hand,
              { instanceId: retDragon.instanceId, card: retDragon.card, owner }
            ]
          }
        },
        actionLog: [
          ...afterPut.actionLog,
          `${creature.card.name} returned Dragon ${retDragon.card.name} from mana zone to hand.`
        ]
      };
    }
    return finalizeZoneReplacedDestroy(afterPut);
  }

  if (replacementDest === 'shields') {
    const stackedShields: ShieldInstance[] = [
      creature,
      ...flattenEvolutionStack(creature.evolvedOn)
    ].map((item, idx) => {
      const sid = makeShieldId(owner, ownerState.shields.length + idx);
      return { id: sid, shieldId: sid, card: item.card, isBroken: false };
    });
    return finalizeZoneReplacedDestroy({
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
          shields: [...ownerState.shields, ...stackedShields]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name} was added to shields instead of being destroyed.`
      ]
    });
  }

  // 2. Standard Destruction -> Graveyard + Trigger
  const cardsToGrave: CardInstance[] = [
    ...flattenEvolutionStack(creature.evolvedOn),
    {
      instanceId: creature.instanceId,
      card: creature.card,
      owner
    }
  ];

  const stateAfterDestruction: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...ownerState,
        battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
        graveyard: [...ownerState.graveyard, ...cardsToGrave]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${creature.card.name} was destroyed and sent to the graveyard.`
    ]
  };

  const destroyedState = triggerDestroyed(stateAfterDestruction, owner, creature);
  if (excludedSaverIds || options?.skipZeroPowerCheck || destroyedState.pendingInteraction || destroyedState.winner) {
    return destroyedState;
  }
  return enforceZeroPowerDestruction(destroyedState);
}

/**
 * State-based action: destroys any creature in either battle zone whose effective power is 0 or less
 * (e.g., Terradragon Anrist Vhal, Necrodragon Izorist Vhal, Magmadragon Ogrist Vhal),
 * iterating to a fixed point so cascading aura losses resolve in full.
 */
export function enforceZeroPowerDestruction(state: GameState): GameState {
  const boardSig = (s: GameState) =>
    s.players.player.battleZone.map((c) => c.instanceId).join(',') +
    '|' +
    s.players.opponent.battleZone.map((c) => c.instanceId).join(',');

  let cur = state;
  for (let pass = 0; pass < 8; pass++) {
    if (cur.winner || cur.pendingInteraction) return cur;
    const zeroIds: string[] = [];
    for (const pid of ['player', 'opponent'] as const) {
      const opp = getOpponentId(pid);
      const isOpponentsTurn = cur.activePlayer !== pid;
      for (const c of cur.players[pid].battleZone) {
        const eff = getCreatureEffectivePower(
          c,
          false,
          cur.players[pid],
          cur.players[opp],
          isOpponentsTurn,
          cur
        );
        if (eff <= 0) {
          zeroIds.push(c.instanceId);
        }
      }
    }
    if (zeroIds.length === 0) break;
    const before = boardSig(cur);
    cur = destroyCreaturesBatch(cur, zeroIds, { skipZeroPowerCheck: true });
    // Stop immediately if prevention effects (e.g., Mihail) left every zero-power creature on board
    if (boardSig(cur) === before) break;
  }
  return cur;
}

/**
 * Destroys multiple creatures simultaneously (e.g. tied combat battle, Burst Shot,
 * Blizzard of Spears, Apocalypse Day, Cruel Naga):
 * - Excludes doomed creatures from acting as Savers for other doomed creatures.
 * - Sorts aura sources (Balloonshroom/Gigamantis) last so allies still receive their replacement aura.
 */
export function destroyCreaturesBatch(
  state: GameState,
  creatureInstanceIds: string[],
  options?: { skipZeroPowerCheck?: boolean }
): GameState {
  if (creatureInstanceIds.length === 0) {
    return options?.skipZeroPowerCheck ? state : enforceZeroPowerDestruction(state);
  }

  const uniqueIds = Array.from(new Set(creatureInstanceIds));
  const batchSet = new Set(uniqueIds);

  // Order so non-aura/non-Mihail leave cleanly, preserving Balloonshroom/Gigamantis until after allies leave
  const orderedIds = [...uniqueIds].sort((idA, idB) => {
    const a = findCreature(state, idA)?.creature;
    const b = findCreature(state, idB)?.creature;
    const aAura = a ? /balloonshroom|gigamantis|mihail/i.test(a.card.name) : false;
    const bAura = b ? /balloonshroom|gigamantis|mihail/i.test(b.card.name) : false;
    return (aAura ? 1 : 0) - (bAura ? 1 : 0);
  });

  let nextState = state;
  for (let i = 0; i < orderedIds.length; i++) {
    const tid = orderedIds[i];
    const hadPending = Boolean(nextState.pendingInteraction);
    const prevQueueLen = nextState.pendingInteractionQueue?.length ?? 0;
    nextState = destroyCreature(nextState, tid, batchSet, {
      remainingDestroyIds: orderedIds.slice(i + 1),
      skipZeroPowerCheck: options?.skipZeroPowerCheck
    });
    const openedNew =
      Boolean(nextState.pendingInteraction) &&
      (!hadPending || (nextState.pendingInteractionQueue?.length ?? 0) > prevQueueLen);
    if (openedNew && !nextState.winner) {
      const remaining = orderedIds.slice(i + 1);
      const topRemaining =
        nextState.pendingInteraction?.type === 'OPTIONAL_CHOICE'
          ? nextState.pendingInteraction.remainingDestroyIds
          : undefined;
      const alreadyTrackedOnTop =
        !hadPending && Array.isArray(topRemaining) && topRemaining.length > 0;
      if (!alreadyTrackedOnTop && (remaining.length > 0 || (nextState.pendingBatchDestroyIds?.length ?? 0) > 0)) {
        const merged = Array.from(new Set([...remaining, ...(nextState.pendingBatchDestroyIds || [])]));
        nextState = {
          ...nextState,
          pendingBatchDestroyIds: merged.length > 0 ? merged : undefined
        };
      }
      return nextState;
    }
  }
  return options?.skipZeroPowerCheck ? nextState : enforceZeroPowerDestruction(nextState);
}

/**
 * Destroys all opponent creatures whose effective power is `<= maxPower` and logs the result
 * (shared by Searing Wave synchronous wipe and deferred PLAYER_SHIELD_TO_GY / SEARING_WAVE_SHIELD wipe).
 */
export function destroyOpponentCreaturesByMaxPower(
  state: GameState,
  caster: PlayerId,
  maxPower: number,
  sourceCardName: string
): GameState {
  const opponent = getOpponentId(caster);
  const casterNow = state.players[caster];
  const oppNow = state.players[opponent];
  const ids = oppNow.battleZone
    .filter(
      (c) =>
        getCreatureEffectivePower(
          c,
          false,
          oppNow,
          casterNow,
          state.activePlayer !== c.owner,
          state
        ) <= maxPower
    )
    .map((c) => c.instanceId);
  const nextState = destroyCreaturesBatch(state, ids);
  return {
    ...nextState,
    actionLog: [
      ...nextState.actionLog,
      `${caster} destroyed ${ids.length} opponent creature(s) with power ${maxPower} or less with ${sourceCardName}.`
    ]
  };
}

/**
 * Bounces a creature from the battle zone to its owner's hand:
 * - Honors Soul Phoenix leave-substitution (only top card returns to hand; baits separate on BZ).
 * - Fires leave-battle-zone triggers (Death Phoenix, Cruel Naga, Wise Starnoid, Aura Pegasus).
 */
export function bounceCreature(state: GameState, creatureInstanceId: string): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) return state;

  const { creature, owner } = found;
  const ownerState = state.players[owner];

  if (hasLeaveSubstitution(creature) && creature.evolvedOn && creature.evolvedOn.length > 0) {
    const restoredCreatures = separateEvolutionUnderlyingCreatures(creature, state.turn);
    const topCardHand: CardInstance = {
      instanceId: creature.instanceId,
      card: creature.card,
      owner
    };
    const nextState: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: [
            ...ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
            ...restoredCreatures
          ],
          hand: [...ownerState.hand, topCardHand]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name}'s Phoenix effect activated: only the top card returned to hand, and the underlying creatures separated back into the battle zone!`
      ]
    };
    return triggerLeavesBattleZone(nextState, owner, { ...creature, evolvedOn: [] });
  }

  const cardsToHand: CardInstance[] = [
    { instanceId: creature.instanceId, card: creature.card, owner },
    ...flattenEvolutionStack(creature.evolvedOn)
  ];

  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...ownerState,
        battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
        hand: [...ownerState.hand, ...cardsToHand]
      }
    },
    actionLog: [...state.actionLog, `Returned ${creature.card.name} to its owner's hand.`]
  };

  return triggerLeavesBattleZone(nextState, owner, creature);
}

/**
 * Sends a creature from the battle zone to its owner's mana zone (multi-civ enters tapped):
 * - Honors Soul Phoenix leave-substitution.
 * - Fires leave-battle-zone triggers.
 */
export function sendCreatureToManaZone(state: GameState, creatureInstanceId: string): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) return state;

  const { creature, owner } = found;
  const ownerState = state.players[owner];

  if (hasLeaveSubstitution(creature) && creature.evolvedOn && creature.evolvedOn.length > 0) {
    const restoredCreatures = separateEvolutionUnderlyingCreatures(creature, state.turn);
    const topCardMana: ManaCardInstance = {
      instanceId: creature.instanceId,
      card: creature.card,
      isTapped: isMultiCiv(creature.card)
    };
    const nextState: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: [
            ...ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
            ...restoredCreatures
          ],
          manaZone: [...ownerState.manaZone, topCardMana]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name}'s Phoenix effect activated: only the top card was put into the mana zone, and the underlying creatures separated back into the battle zone!`
      ]
    };
    return triggerLeavesBattleZone(nextState, owner, { ...creature, evolvedOn: [] });
  }

  const cardsToMana: ManaCardInstance[] = [
    toManaCard(creature),
    ...flattenEvolutionStack(creature.evolvedOn).map((c) => toManaCard(c))
  ];

  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...ownerState,
        battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
        manaZone: [...ownerState.manaZone, ...cardsToMana]
      }
    },
    actionLog: [...state.actionLog, `${creature.card.name} was put into the mana zone.`]
  };

  return triggerLeavesBattleZone(nextState, owner, creature);
}

/**
 * Removes ONLY the top Evolution card from an Evolution creature and places it into `destination`,
 * leaving the underlying bait creature(s) in the battle zone (e.g. Pouch Shell, Pangaea's Will).
 */
export function deEvolveCreature(
  state: GameState,
  creatureInstanceId: string,
  destination: 'graveyard' | 'manaZone',
  sourceName: string
): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) return state;

  const { creature, owner } = found;
  const ownerState = state.players[owner];
  const stack = creature.evolvedOn || [];
  const restored: CreatureInstance[] = stack.map((b) => ({
    instanceId: b.instanceId,
    card: b.card,
    owner,
    isTapped: creature.isTapped,
    summonedTurn: b.summonedTurn ?? state.turn,
    powerModifier: 0,
    ...(b.evolvedOn && b.evolvedOn.length > 0 ? { evolvedOn: b.evolvedOn } : {})
  }));

  const nextBZ: CreatureInstance[] = [];
  for (const c of ownerState.battleZone) {
    if (c.instanceId === creatureInstanceId) {
      nextBZ.push(...restored);
    } else {
      nextBZ.push(c);
    }
  }

  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...ownerState,
        battleZone: nextBZ,
        ...(destination === 'manaZone'
          ? { manaZone: [...ownerState.manaZone, toManaCard(creature)] }
          : {
              graveyard: [
                ...ownerState.graveyard,
                { instanceId: creature.instanceId, card: creature.card, owner }
              ]
            })
      }
    },
    actionLog: [
      ...state.actionLog,
      `${sourceName}: put top card of ${creature.card.name} into ${owner}'s ${destination === 'manaZone' ? 'mana zone' : 'graveyard'}.`
    ]
  };

  return triggerLeavesBattleZone(nextState, owner, { ...creature, evolvedOn: [] });
}

/**
 * Puts a creature from the battle zone on TOP of its owner's deck (e.g. Corile!).
 * - Honors Soul Phoenix leave-substitution & leave-battle-zone triggers.
 */
export function sendCreatureToTopOfDeck(state: GameState, creatureInstanceId: string): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) return state;

  const { creature, owner } = found;
  const ownerState = state.players[owner];

  if (hasLeaveSubstitution(creature) && creature.evolvedOn && creature.evolvedOn.length > 0) {
    const restoredCreatures = separateEvolutionUnderlyingCreatures(creature, state.turn);
    const topDeckCard: CardInstance = {
      instanceId: creature.instanceId,
      card: creature.card,
      owner
    };
    const nextState: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: [
            ...ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
            ...restoredCreatures
          ],
          deck: [topDeckCard, ...ownerState.deck]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name}'s Phoenix effect activated: only the top card was put on top of ${owner}'s deck!`
      ]
    };
    return triggerLeavesBattleZone(nextState, owner, { ...creature, evolvedOn: [] });
  }

  const cardsForDeck: CardInstance[] = [
    { instanceId: creature.instanceId, card: creature.card, owner },
    ...flattenEvolutionStack(creature.evolvedOn)
  ];

  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...ownerState,
        battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
        deck: [...cardsForDeck, ...ownerState.deck]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${creature.card.name} was put on top of ${owner}'s deck.`
    ]
  };

  return triggerLeavesBattleZone(nextState, owner, creature);
}

/**
 * Adds a creature from the battle zone to its owner's shields face-down (e.g. Miraculous Snare, Rondobil).
 */
export function sendCreatureToShields(state: GameState, creatureInstanceId: string): GameState {
  const found = findCreature(state, creatureInstanceId);
  if (!found) return state;

  const { creature, owner } = found;
  const ownerState = state.players[owner];
  const shieldId = makeShieldId(owner, ownerState.shields.length);

  if (hasLeaveSubstitution(creature) && creature.evolvedOn && creature.evolvedOn.length > 0) {
    const restoredCreatures = separateEvolutionUnderlyingCreatures(creature, state.turn);
    const nextState: GameState = {
      ...state,
      players: {
        ...state.players,
        [owner]: {
          ...ownerState,
          battleZone: [
            ...ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
            ...restoredCreatures
          ],
          shields: [
            ...ownerState.shields,
            { id: shieldId, shieldId, card: creature.card, isBroken: false }
          ]
        }
      },
      actionLog: [
        ...state.actionLog,
        `${creature.card.name}'s Phoenix effect activated: top card was added to shields!`
      ]
    };
    return triggerLeavesBattleZone(nextState, owner, { ...creature, evolvedOn: [] });
  }

  const flatUnder = flattenEvolutionStack(creature.evolvedOn);
  const shieldsToAdd: ShieldInstance[] = [
    { id: shieldId, shieldId, card: creature.card, isBroken: false },
    ...flatUnder.map((under, idx) => {
      const sid = makeShieldId(owner, ownerState.shields.length + 1 + idx);
      return { id: sid, shieldId: sid, card: under.card, isBroken: false };
    })
  ];
  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      [owner]: {
        ...ownerState,
        battleZone: ownerState.battleZone.filter((c) => c.instanceId !== creatureInstanceId),
        shields: [...ownerState.shields, ...shieldsToAdd]
      }
    },
    actionLog: [
      ...state.actionLog,
      `${creature.card.name} was added to ${owner}'s shields face-down.`
    ]
  };

  return triggerLeavesBattleZone(nextState, owner, creature);
}
