/**
 * Client-side mirror of the backend profile + battle API contract.
 * Field names match the server DTOs exactly (camelCase on both sides).
 */

/** Deck-size rule a room enforces. */
export type DeckSizeRule = 'EXACT_40' | 'RANGE_40_60';

/** Deck shape submitted by a client for room-rule validation. */
export interface DeckInput {
  name: string;
  totalCards: number;
  hasRainbow: boolean;
}

/** Params to create a room. */
export interface CreateRoomParams {
  deck: DeckInput;
  deckSizeRule: DeckSizeRule;
  allowRainbow: boolean;
}

/** Params to join an existing room. */
export interface JoinRoomParams {
  deck: DeckInput;
}

/** The reporting player's finish payload (from their own perspective). */
export interface FinishMatchPayload {
  playerId: string;
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  primaryCivilization: string | null;
}

export type AvatarId = 'duelist' | 'fire' | 'water' | 'nature' | 'light' | 'darkness' | 'crown';

export interface Player {
  id: string;
  username: string;
  displayName: string;
  avatarId: AvatarId;
  /** ISO-8601 timestamp of account creation. */
  createdAt: string;
}

export interface PlayerStats {
  games: number;
  wins: number;
  losses: number;
  /** wins / games rounded to 3 decimals by the server. */
  winRate: number;
  favoriteCivilization: string | null;
  currentStreak: number;
}

export interface ServerMatch {
  id: string;
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  primaryCivilization: string | null;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  /** ISO-8601 timestamp. */
  createdAt: string;
}

export interface RankingEntry {
  rank: number;
  username: string;
  displayName: string;
  avatarId: AvatarId;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface MatchListResponse {
  matches: ServerMatch[];
  total: number;
}

export interface RecordMatchPayload {
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  primaryCivilization: string | null;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface RegisterPayload {
  username: string;
  password: string;
  displayName?: string;
  avatarId?: string;
}

export interface UpdateProfilePayload {
  displayName?: string;
  avatarId?: string;
}

export interface AuthResponse {
  token: string;
  player: Player;
}

export interface MeResponse {
  player: Player;
  stats: PlayerStats;
}

export interface PublicProfileResponse {
  player: Player;
  stats: PlayerStats;
}

export interface RankingsResponse {
  rankings: RankingEntry[];
}

export interface PvpRoomDto {
  code: string;
  status: 'waiting' | 'in_progress' | 'finished';
  hostId: string;
  challengerId: string | null;
  deckSizeRule: DeckSizeRule;
  allowRainbow: boolean;
  hostDeck: DeckInput;
  challengerDeck: DeckInput | null;
  hostReady: boolean;
  challengerReady: boolean;
  winnerId: string | null;
  createdAt: string;
}

export interface OpenRoomsDto {
  rooms: PvpRoomDto[];
}