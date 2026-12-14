import type { Deck } from '../../../web/src/types/card.ts';
import type { GameAction, GameState, PlayerId } from '../../../web/src/engine/types.ts';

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
}

export interface PvpActionRequestBody {
  action?: GameAction;
  expectedSeq?: number;
}
