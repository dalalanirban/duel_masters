// Side-effect-free lobby logic for the PvP battle flow. Kept in a `.ts` file so
// `node --test` can import it directly (Node cannot load `.tsx` natively).
import type { Deck, DeckItem } from '../../types/card';
import type { Civilization } from '../../types/card';
import type { DeckInput, DeckSizeRule } from '../../types/profile';

const ALL_CIVILIZATIONS: readonly Civilization[] = [
  'Light',
  'Water',
  'Darkness',
  'Fire',
  'Nature',
];

/** Derive the client-submitted deck shape from a stored deck. */
export function buildDeckInput(deck: Deck): DeckInput {
  const totalCards = deck.items.reduce((sum: number, item: DeckItem) => sum + item.count, 0);
  const civilizations = new Set<string>();
  for (const item of deck.items) {
    for (const civ of item.card.civilizations) {
      civilizations.add(civ);
    }
  }
  const hasRainbow = ALL_CIVILIZATIONS.every((civ) => civilizations.has(civ));
  return { name: deck.name, totalCards, hasRainbow };
}

export interface DeckValidation {
  isValid: boolean;
  reason?: string;
}

/** Validate a deck against the room's size rule + rainbow allowance. */
export function validateDeck(
  deck: Deck,
  rule: DeckSizeRule,
  allowRainbow: boolean,
): DeckValidation {
  const input = buildDeckInput(deck);
  if (rule === 'EXACT_40' && input.totalCards !== 40) {
    return {
      isValid: false,
      reason: `Rules require exactly 40 cards; your deck has ${input.totalCards}.`,
    };
  }
  if (rule === 'RANGE_40_60' && (input.totalCards < 40 || input.totalCards > 60)) {
    return {
      isValid: false,
      reason: `Rules require 40–60 cards; your deck has ${input.totalCards}.`,
    };
  }
  if (!allowRainbow && input.hasRainbow) {
    return {
      isValid: false,
      reason: 'Rainbow decks (all five civilizations) are not allowed under these rules.',
    };
  }
  return { isValid: true };
}

export interface LaunchResolution {
  code: string;
  playerDeck: Deck;
  opponentDeck: Deck;
}

/**
 * Resolve whether both parties have readied and, if so, the match parameters.
 * The host proceeds once the challenger readies; the challenger proceeds once
 * the host readies. Either side needs a known opponent deck to launch.
 */
export function resolveLaunchParams(input: {
  code: string;
  isHost: boolean;
  isChallenger: boolean;
  hostReady: boolean;
  challengerReady: boolean | null;
  myDeck: Deck | null;
  opponentDeck: Deck | null;
}): LaunchResolution | null {
  const { code, isHost, myDeck, opponentDeck, hostReady, challengerReady } = input;
  if (!myDeck || !opponentDeck) return null;
  const proceeding = isHost
    ? Boolean(challengerReady)
    : Boolean(hostReady);
  if (!proceeding) return null;
  return {
    code,
    playerDeck: myDeck,
    opponentDeck,
  };
}
