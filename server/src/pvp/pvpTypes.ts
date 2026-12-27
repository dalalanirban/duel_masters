import type { Deck } from '../../../web/src/types/card.ts';
import type { GameAction, GameState, PlayerId } from '../../../web/src/engine/types.ts';
import type { LobbyConfig } from '../../../web/src/types/lobby.ts';

export type RoomStatus = 'WAITING_FOR_PLAYER' | 'DECK_SELECT' | 'IN_PROGRESS' | 'FINISHED';

export interface SeatInternalState {
  joined: boolean;
  ready: boolean;
  displayName: string;
  deckName: string | null;
  deck: Deck | null;
  tokenHash: string | null;
}

export interface CoinTossResult {
  outcome: 'heads' | 'tails';
  winnerSeat: PlayerId;
  startingPlayer: PlayerId;
}

export interface PvpRoomRecord {
  code: string;
  status: RoomStatus;
  seq: number;
  seats: Record<PlayerId, SeatInternalState>;
  coinToss: CoinTossResult | null;
  state: GameState | null;
  winner: PlayerId | null;
  /**
   * Lobby / matchmaking rule schema for this room. Defaults to a Gacha lobby
   * so existing rooms without an explicit config remain Gacha. See issue #82.
   */
  lobbyConfig: LobbyConfig;
  createdAt: string;
  updatedAt: string;
}

export interface SeatPublicInfo {
  joined: boolean;
  ready: boolean;
  displayName: string;
  deckName: string | null;
}

export interface PublicRoomSummary {
  code: string;
  status: RoomStatus;
  seq: number;
  viewerSeat: PlayerId;
  coinToss: CoinTossResult | null;
  seats: Record<PlayerId, SeatPublicInfo>;
  /** Lobby/matchmaking mode advertised to clients (GACHA | STANDARD). */
  lobbyMode: 'GACHA' | 'STANDARD';
  createdAt: string;
  updatedAt: string;
}

export interface PvpRoomViewPayload {
  roomCode: string;
  seat: PlayerId;
  seq: number;
  status: RoomStatus;
  room: PublicRoomSummary;
  state: GameState | null;
}

export interface DeckCardCountInput {
  cardId?: unknown;
  card?: unknown;
  count?: unknown;
}

export interface DeckSubmissionInput {
  name?: unknown;
  deckName?: unknown;
  cards?: unknown;
  items?: unknown;
  mode?: unknown;
}

export interface PvpActionRequestBody {
  action?: GameAction;
  expectedSeq?: number;
}
