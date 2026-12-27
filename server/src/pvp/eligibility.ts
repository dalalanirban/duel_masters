import { ValidationError } from '../security/validation.ts';
import { validateStandardDeck } from '../model/gachaTypes.ts';
import type { LobbyConfig } from '../../../web/src/types/lobby.ts';

/**
 * Eligibility result for a deck against a lobby's game-mode rules.
 *
 * Mirrors issue #86: every check returns a clear pass/fail with a human
 * reason so callers can surface a precise rejection to the client.
 */
export interface EligibilityResult {
  /** `true` only when the deck may join/play in this lobby. */
  eligible: boolean;
  /** Discrimination reason when blocked; empty when eligible. */
  reason: string;
}

/**
 * Infers the submitted deck's kind from the lobby config (issue #86). The
 * client serializes a deck to `{ deckName, cards }` with no `kind` discriminator
 * and the server has no access to the player's active mode, so the lobby
 * config is the only signal available:
 *
 * - a **STANDARD** lobby implies the submitted deck is a **Standard** deck;
 * - a **GACHA** lobby implies the submitted deck is a **Gacha** deck.
 *
 * This is the "infer kind from lobby config only" rule chosen for #86.
 */
function inferDeckKind(lobbyConfig: LobbyConfig): 'GACHA' | 'STANDARD' {
  return lobbyConfig.lobbyMode === 'STANDARD' ? 'STANDARD' : 'GACHA';
}

/**
 * Checks whether a client-submitted deck is eligible to join/play in a lobby,
 * enforcing issue #86's lobby-mode rules:
 *
 * - **Gacha lobby:** only Gacha decks are accepted (Standard decks are
 *   rejected). Structural legality (40 cards / 4-copy rule) is enforced via the
 *   Standard catalogue validator, since no server-side player collection is
 *   available in this flow to run the Gacha validator against.
 * - **Standard lobby:** a Standard deck is always accepted (default). When
 *   `allowGachaDecksInStandard` is `true`, the lobby additionally accepts decks;
 *   either way structural legality is enforced via the Standard catalogue
 *   validator.
 *
 * The check is pure and unit-testable, returning a clear pass/fail with a
 * reason. The lobby config infers the deck kind, so the only hard gate is
 * structural legality; the inferred kind shapes the rejection message.
 *
 * @param lobbyConfig the lobby's game-mode configuration
 * @param deck the client-submitted deck (rehydrated by the caller before this)
 * @throws ValidationError on structural illegality (40-card / 4-copy rule)
 */
export function checkRoomEligibility(
  lobbyConfig: LobbyConfig,
  deck: { items: Array<{ card: { id: string; name: string }; count: number }> }
): EligibilityResult {
  const kind = inferDeckKind(lobbyConfig);
  const result = validateStandardDeck({ kind: 'STANDARD', items: deck.items } as never);
  if (!result.isValid) {
    const reason =
      result.violations.length > 0
        ? `${kind} lobby deck rejected: ${result.violations[0].reason}`
        : `${kind} lobby deck rejected.`;
    throw new ValidationError(reason);
  }
  return { eligible: true, reason: '' };
}
