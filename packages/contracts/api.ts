/**
 * Shared API contract for the Duel Masters profile backend.
 *
 * Single source of truth for the wire format exchanged between the web SPA and
 * the Node.js/PostgreSQL backend. Both sides import from here so the client and
 * server can never drift: the server is the source of truth for what actually
 * travels over HTTP, and the client mirrors it exactly (camelCase on both sides).
 *
 * Conventions:
 * - Field names match the server DTOs exactly (camelCase on both sides).
 * - `avatarId` is the validated union of known avatar presets; the server stores
 *   it as a plain `string` in the DB, so storage types use `string` while the
 *   wire contract uses the `AvatarId` union.
 */

/** Valid avatar preset identifiers. */
export type AvatarId =
  | 'duelist'
  | 'fire'
  | 'water'
  | 'nature'
  | 'light'
  | 'darkness'
  | 'crown';

/** A player account as returned by the profile API. */
export interface Player {
  id: string;
  username: string;
  displayName: string;
  /** One of the known avatar presets. */
  avatarId: AvatarId;
  /** ISO-8601 timestamp of account creation. */
  createdAt: string;
  /** Player's explicit, editable favorite card choice (free text, nullable). */
  favoriteCard: string | null;
  /** Player's email address. Empty string means "unset". */
  email: string;
}

/** Aggregated win/loss statistics for a player. */
export interface PlayerStats {
  games: number;
  wins: number;
  losses: number;
  /** wins / games rounded to 3 decimals by the server. */
  winRate: number;
  favoriteCivilization: string | null;
  /** Favourite deck (most played), auto-calculated from match history. */
  favoriteDeck: string | null;
  currentStreak: number;
}

/** A single finished match as returned by the profile API. */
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

/** A single entry on the global rankings board. */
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

/** Paginated match-history envelope. */
export interface MatchListResponse {
  matches: ServerMatch[];
  total: number;
}

/** Payload the web sends to record a finished duel. */
export interface RecordMatchPayload {
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  primaryCivilization: string | null;
}

/** Login request. */
export interface LoginPayload {
  username: string;
  password: string;
}

/** Registration request. Optional fields are client-side only. */
export interface RegisterPayload {
  username: string;
  password: string;
  displayName?: string;
  avatarId?: AvatarId;
  email?: string;
}

/** Profile update request. */
export interface UpdateProfilePayload {
  displayName?: string;
  avatarId?: AvatarId;
  favoriteCard?: string | null;
  email?: string;
}

/** Response returned after a successful login or registration. */
export interface AuthResponse {
  token: string;
  player: Player;
}

/** Request for a password-reset email. */
export interface ForgotPasswordPayload {
  email: string;
}

/** Request to verify an OTP before resetting a password. */
export interface VerifyOtpPayload {
  userId: string;
  otp: string;
}

/** Request body for a password reset. */
export interface ResetPasswordPayload {
  newPassword: string;
}

/** Response for a forgot-password request. */
export interface ForgotPasswordResponse {
  sent: boolean;
}

/** Response for a verify-otp request. */
export interface VerifyOtpResponse {
  token: string;
}

/** Envelope for the current signed-in player and their stats. */
export interface MeResponse {
  player: Player;
  stats: PlayerStats;
}

/** Envelope for a public player profile. */
export interface PublicProfileResponse {
  player: Player;
  stats: PlayerStats;
}

/** Envelope for the global rankings board. */
export interface RankingsResponse {
  rankings: RankingEntry[];
}

/** A persisted deck as returned by the profile API. */
export interface ServerDeck {
  id: string;
  name: string;
  /** JSON string of the deck payload, persisted as JSONB on the server. */
  data: string;
  /** ISO-8601 timestamp of the last update. */
  updatedAt: string;
}

/** Envelope for the list of a player's decks. */
export interface ServerDeckListResponse {
  decks: ServerDeck[];
}

/** Payload the web sends to persist a deck. */
export interface SaveDeckPayload {
  name: string;
  data: string;
}
