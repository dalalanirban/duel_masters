import type { LobbyConfig } from './lobby.ts';
import type { Deck } from './card.ts';
import { isStandardLobby, isGachaLobby } from './lobby.ts';

/**
 * Client-side eligibility check for pairing a deck with a lobby.
 *
 * Mirrors the server's room-eligibility rule: a Gacha deck may only play in a
 * Gacha lobby, and a Standard deck only in a Standard lobby — unless the
 * Standard lobby explicitly opts in to Gacha decks via
 * `allowGachaDecksInStandard`. Used to disable the Ready button and surface a
 * reason before the server rejects the pair.
 *
 * Issue #92.
 */
export function lobbyDeckEligibility(
  config: LobbyConfig,
  deck: Deck
): { eligible: boolean; reason?: string } {
  if (isGachaLobby(config)) {
    if (deck.mode === 'GACHA') {
      return { eligible: true };
    }
    return {
      eligible: false,
      reason: 'Standard decks are not allowed in a Gacha room'
    };
  }

  // Standard lobby.
  if (deck.mode === 'STANDARD') {
    return { eligible: true };
  }
  if (config.allowGachaDecksInStandard) {
    return { eligible: true };
  }
  return {
    eligible: false,
    reason: 'Gacha decks are not allowed in this Standard room'
  };
}
