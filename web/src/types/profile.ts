/**
 * Client-side mirror of the backend profile API contract.
 * Field names match the server DTOs exactly (camelCase on both sides).
 */

export type AvatarId = 'duelist' | 'fire' | 'water' | 'nature' | 'light' | 'darkness' | 'crown';

export interface Player {
  id: string;
  username: string;
  displayName: string;
  avatarId: AvatarId;
  /** Free-form bio / player title. */
  bio: string;
  /** ISO-8601 timestamp of account creation. */
  createdAt: string;
}

/** Input required to initialize a new `PlayerProfile` on registration. */
export interface NewProfileInput {
  username: string;
  displayName?: string;
  avatarId?: AvatarId;
  bio?: string;
}

/** Mutable subset of profile metadata editable via the profile view. */
export type ProfilePatch = Partial<Pick<Player, 'displayName' | 'avatarId' | 'bio'>>;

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