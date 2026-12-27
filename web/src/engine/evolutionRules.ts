import type { CardDefinition } from '../types/card.ts';
import type { CreatureInstance } from './types.ts';
import {
  getCardCapabilities,
  getCreatureRaces,
  hasDragonRace,
  normalizeRace
} from './cardUtils.ts';

export { normalizeRace };

/**
 * Checks whether any of the bait's races matches a required evolution race.
 * - "Dragon" excludes "Dragonoid" per official Duel Masters rules.
 * - Uses exact normalized equality rather than substring `.includes` (so "Giant" != "Giant Insect", "Fish" != "Gel Fish").
 */
export function matchesBaitRace(baitRaces: string[] = [], requirement: string): boolean {
  const reqClean = requirement.toLowerCase().trim();
  if (reqClean === 'dragon' || reqClean.includes('dragon in its race')) {
    return hasDragonRace(baitRaces);
  }
  const reqNorm = normalizeRace(requirement);
  return baitRaces.some((r) => normalizeRace(r) === reqNorm);
}

/**
 * Determines whether a card definition represents an Evolution Creature.
 */
export function isEvolutionCreature(card: CardDefinition): boolean {
  return getCardCapabilities(card).isEvolution;
}

/**
 * Checks whether an evolution creature is a Vortex Evolution creature.
 */
export function isVortexEvolution(card: CardDefinition): boolean {
  return getCardCapabilities(card).isVortexEvolution;
}

export interface VortexEvolutionRequirement {
  race1: string;
  race2: string;
}

/**
 * Extracts the two required bait races for a Vortex Evolution creature.
 */
export function getVortexEvolutionRequirements(
  card: CardDefinition
): VortexEvolutionRequirement | null {
  const rules = card.rulesText || '';
  const match = rules.match(
    /vortex evolution[—\-]\s*(?:put on (?:one of your|2 of your creatures:?\s*(?:one|1)?))?\s*([^.]+?)\s*(?:and|\+)\s*(?:one of your\s*)?([^.]+?)\./i
  );
  if (match) {
    return {
      race1: match[1].trim(),
      race2: match[2].trim()
    };
  }
  return null;
}

/**
 * Extracts the required bait creature races for an evolution creature.
 */
export function getEvolutionBaitRequirements(card: CardDefinition): string[] {
  const rules = card.rulesText || '';

  const vortex = getVortexEvolutionRequirements(card);
  if (vortex) {
    return [vortex.race1, vortex.race2];
  }

  const orMatch = rules.match(
    /evolution[—\-]\s*put on one of your\s+([^.]+?)\s+or\s+(?:a\s+)?([^.]+?)\./i
  );
  if (orMatch) {
    return [orMatch[1].trim(), orMatch[2].trim()];
  }

  if (/that has Dragon in its race/i.test(rules)) {
    return ['Dragon'];
  }

  const singleMatch = rules.match(/evolution[—\-]\s*put on one of your\s+([^.]+?)\./i);
  if (singleMatch) {
    return [singleMatch[1].trim()];
  }

  if (card.evolutionRaces && card.evolutionRaces.length > 0) {
    return card.evolutionRaces;
  }

  if (card.races && card.races.length > 0) {
    return card.races;
  }

  return [];
}

/**
 * Checks whether a battle-zone creature allows an evolution creature of any race to evolve onto it
 * (e.g. Innocent Hunter, Blade of All).
 */
export function isUniversalEvolutionBait(baitCreature: CreatureInstance): boolean {
  const n = getCardCapabilities(baitCreature.card).nameLower;
  return (
    n.includes('innocent hunter') ||
    /put an evolution creature of any race on this creature/i.test(baitCreature.card.rulesText || '')
  );
}

/**
 * Validates whether a given creature instance can serve as bait for a standard or either-or evolution creature.
 */
export function isValidEvolutionBait(
  evolutionCard: CardDefinition,
  baitCreature: CreatureInstance
): boolean {
  if (isUniversalEvolutionBait(baitCreature)) {
    return true;
  }
  const reqs = getEvolutionBaitRequirements(evolutionCard);
  if (reqs.length === 0) return false;
  const baitRaces = getCreatureRaces(baitCreature);
  return reqs.some((req) => matchesBaitRace(baitRaces, req));
}

/**
 * Validates whether two distinct creatures in the battle zone can serve as baits for a Vortex Evolution creature.
 */
export function isValidVortexEvolutionBaits(
  evolutionCard: CardDefinition,
  bait1: CreatureInstance,
  bait2: CreatureInstance
): boolean {
  if (bait1.instanceId === bait2.instanceId) return false;
  const vortexReq = getVortexEvolutionRequirements(evolutionCard);
  if (!vortexReq) return false;

  const races1 = getCreatureRaces(bait1);
  const races2 = getCreatureRaces(bait2);
  const uni1 = isUniversalEvolutionBait(bait1);
  const uni2 = isUniversalEvolutionBait(bait2);

  return (
    ((uni1 || matchesBaitRace(races1, vortexReq.race1)) &&
      (uni2 || matchesBaitRace(races2, vortexReq.race2))) ||
    ((uni1 || matchesBaitRace(races1, vortexReq.race2)) &&
      (uni2 || matchesBaitRace(races2, vortexReq.race1)))
  );
}

/**
 * Finds all valid pairs of Vortex bait creatures in a battle zone.
 */
export function findAllValidVortexBaitPairs(
  evolutionCard: CardDefinition,
  battleZone: CreatureInstance[]
): [CreatureInstance, CreatureInstance][] {
  const pairs: [CreatureInstance, CreatureInstance][] = [];
  for (let i = 0; i < battleZone.length; i++) {
    for (let j = i + 1; j < battleZone.length; j++) {
      if (isValidVortexEvolutionBaits(evolutionCard, battleZone[i], battleZone[j])) {
        pairs.push([battleZone[i], battleZone[j]]);
      }
    }
  }
  return pairs;
}

/**
 * Finds the first valid pair of bait creatures in the given battle zone for a Vortex Evolution creature.
 */
export function findValidVortexBaits(
  evolutionCard: CardDefinition,
  battleZone: CreatureInstance[]
): [CreatureInstance, CreatureInstance] | null {
  for (let i = 0; i < battleZone.length; i++) {
    for (let j = i + 1; j < battleZone.length; j++) {
      if (isValidVortexEvolutionBaits(evolutionCard, battleZone[i], battleZone[j])) {
        return [battleZone[i], battleZone[j]];
      }
    }
  }
  return null;
}

/**
 * Checks whether a creature card from hand can legally be put into `battleZone`
 * via effects like Rapid Reincarnation (allowing Evolution Creatures if valid bait exists).
 */
export function canPutHandCreatureIntoBZ(
  card: CardDefinition,
  battleZone: CreatureInstance[],
  maxManaCost?: number
): boolean {
  if (maxManaCost !== undefined && card.manaCost > maxManaCost) {
    return false;
  }
  if (isEvolutionCreature(card)) {
    return isVortexEvolution(card)
      ? findAllValidVortexBaitPairs(card, battleZone).length > 0
      : battleZone.some((b) => isValidEvolutionBait(card, b));
  }
  return card.type === 'Creature';
}
