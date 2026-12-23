/**
 * Client-side mirror of the backend profile API contract.
 * Field names match the server DTOs exactly (camelCase on both sides).
 */

export type AvatarId = 'duelist' | 'fire' | 'water' | 'nature' | 'light' | 'darkness' | 'crown';

/** Player's active deck mode: isolates Gacha vs Standard decks in storage and on the server. */
export type ActiveMode = 'GACHA' | 'STANDARD';

export interface Player {
  id: string;
  username: string;
  displayName: string;
  avatarId: AvatarId;
  /** ISO-8601 timestamp of account creation. */
  createdAt: string;
  /** Player's explicit, editable favorite card choice (free text, nullable). */
  favoriteCard: string | null;
  /** Player's email address. Empty string means "unset". */
  email: string;
  /** Active deck mode persisting across sessions (defaults to GACHA). */
  activeMode: ActiveMode;
}

export interface PlayerStats {
  games: number;
  wins: number;
  losses: number;
  /** wins / games rounded to 3 decimals by the server. */
  winRate: number;
  favoriteCivilization: string | null;
  currentStreak: number;
  /** Favourite deck (most played), auto-calculated from match history. */
  favoriteDeck: string | null;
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
  email?: string;
}

export interface UpdateProfilePayload {
  displayName?: string;
  avatarId?: string;
  favoriteCard?: string | null;
  email?: string;
  activeMode?: ActiveMode;
}

export interface AuthResponse {
  token: string;
  player: Player;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface VerifyOtpPayload {
  userId: string;
  otp: string;
}

export interface ResetPasswordPayload {
  newPassword: string;
}

export interface ForgotPasswordResponse {
  sent: boolean;
}

export interface VerifyOtpResponse {
  token: string;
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

export interface ServerDeck {
  id: string;
  name: string;
  /** JSON string of the deck payload, persisted as JSONB on the server. */
  data: string;
  /** Active deck mode isolating Gacha vs Standard decks. */
  mode: ActiveMode;
  /** ISO-8601 timestamp of the last update. */
  updatedAt: string;
}

export interface ServerDeckListResponse {
  decks: ServerDeck[];
}

export interface SaveDeckPayload {
  name: string;
  data: string;
  mode?: ActiveMode;
}

/** Canonical card id -> owned quantity. Absent keys mean 0 owned. */
export interface GachaCollection {
  playerId: string;
  ownedCards: Record<string, number>;
}

/** Persisted gacha profile markers (active mode, starter-bonus flag, daily-pack window). */
export interface GachaProfile {
  activeMode: ActiveMode;
  starterBonusClaimed: boolean;
  dailyPacksUsed: number;
  lastPackDate: string;
}

/** Pack line: card id, quantity landed, rarity. */
export interface GachaPackCardDrop {
  cardId: string;
  quantity: number;
  rarity: string;
}

/** A single 10-card pack-open output. */
export interface GachaPackResult {
  packId: string;
  pulls: GachaPackCardDrop[];
  totalCards: number;
  openedAt: string;
}

/** Response from claiming the one-time starter bonus. */
export interface StarterClaimResponse {
  profile: GachaProfile;
  collection: GachaCollection;
  deck?: GachaDeckDto;
  packResults?: GachaPackResult[];
}

/** A deck DTO returned from the starter `DECK` claim. */
export interface GachaDeckDto {
  kind: 'GACHA';
  id: string;
  name: string;
  items: { cardId: string; count: number }[];
  updatedAt: number;
}

/** Response from opening a daily pack. */
export interface PackOpenResponse {
  packId: string;
  result: GachaPackResult;
  gained: Record<string, number>;
  dailyPacksUsed: number;
  starterBonusClaimed: boolean;
  collection: GachaCollection;
}

/** Payload for claiming the starter bonus (`PACKS` or `DECK`). */
export type StarterClaimPayload =
  | { kind: 'PACKS'; setId: string }
  | { kind: 'DECK'; deckId: string };

/**
 * A multi-set starter-pack selection: which sets to draw starter packs from
 * and how many of each. The client lets a player split the 10 starter packs
 * across any combination of sets. Kept as a plain `setId -> count` map so the
 * server can validate the total (must equal 10).
 */
export interface MultiSetPackSelection {
  [setId: string]: number;
}