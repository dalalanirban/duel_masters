import type { GameMode } from './catalogue';

/**
 * Lobby (room / matchmaking) configuration for a PvP duel.
 *
 * A lobby declares which game mode it supports and, for Standard rooms,
 * whether Gacha-obtained decks are permitted. This mirrors the
 * `lobbyMode` rule set in issue #82 ("Define Lobby & Matchmaking Rule
 * Schemas"), which depends on `GameMode` (catalogue) and the
 * Gacha/Standard deck types (server `src/model/gachaTypes.ts`).
 *
 * Kept as pure type declarations with a small factory so it is safe to import
 * from both the web app and the Node backend.
 */

/**
 * The two supported lobby modes. Kept as a strict string-literal union so
 * callers cannot invent arbitrary modes. Mirrors `GameMode`.
 */
export type LobbyMode = GameMode;

/**
 * A lobby that supports Gacha decks only. No extra toggles are required.
 */
export interface GachaLobbyConfig {
  /** This room is a Gacha-mode lobby. */
  lobbyMode: 'GACHA';
}

/**
 * A lobby that supports tournament (Standard) decks, with an explicit toggle
 * deciding whether Gacha-obtained decks are also permitted.
 */
export interface StandardLobbyConfig {
  /** This room is a Standard-mode lobby. */
  lobbyMode: 'STANDARD';
  /**
   * Whether Gacha-obtained decks may be used in this Standard room. Defaults
   * to `false`; an explicit `true` opt-in permits Gacha decks in a Standard
   * lobby.
   */
  allowGachaDecksInStandard: boolean;
}

/**
 * Discriminated union of lobby configurations, keyed by `lobbyMode`. A
 * `StandardLobbyConfig` and a `GachaLobbyConfig` cannot be confused at the
 * type level.
 */
export type LobbyConfig = GachaLobbyConfig | StandardLobbyConfig;

/**
 * Factory for a `LobbyConfig`. A `STANDARD` lobby is created with
 * `allowGachaDecksInStandard` defaulting to `false`; a `GACHA` lobby needs no
 * extra toggles.
 */
export function createLobbyConfig(lobbyMode: LobbyMode): LobbyConfig {
  if (lobbyMode === 'STANDARD') {
    return { lobbyMode: 'STANDARD', allowGachaDecksInStandard: false };
  }
  return { lobbyMode: 'GACHA' };
}

/**
 * Type guard narrowing a `LobbyConfig` to a Standard lobby.
 */
export function isStandardLobby(config: LobbyConfig): config is StandardLobbyConfig {
  return config.lobbyMode === 'STANDARD';
}

/**
 * Type guard narrowing a `LobbyConfig` to a Gacha lobby.
 */
export function isGachaLobby(config: LobbyConfig): config is GachaLobbyConfig {
  return config.lobbyMode === 'GACHA';
}
