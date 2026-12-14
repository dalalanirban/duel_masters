export interface Player {
  id: string;
  username: string;
  displayName: string;
  avatarId: string;
  createdAt: Date;
  passwordHash: string | null;
}

export interface DuelResultRecord {
  id: string;
  playerId: string;
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  primaryCivilization: string | null;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  createdAt: Date;
}

export interface ProfileStats {
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  favoriteCivilization: string | null;
  currentStreak: number;
}

export interface RankingCandidate {
  username: string;
  displayName: string;
  avatarId: string;
  games: number;
  wins: number;
  losses: number;
  createdAt: Date;
}

export interface PlayerDto {
  id: string;
  username: string;
  displayName: string;
  avatarId: string;
  createdAt: string;
}

export interface StatsDto {
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  favoriteCivilization: string | null;
  currentStreak: number;
}

export interface MatchDto {
  id: string;
  result: 'win' | 'loss';
  playerDeckName: string;
  opponentDeckName: string;
  primaryCivilization: string | null;
  turns: number;
  playerShieldsLeft: number;
  opponentShieldsLeft: number;
  createdAt: string;
}

export interface RankingEntryDto {
  rank: number;
  username: string;
  displayName: string;
  avatarId: string;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
}

export function playerToDto(player: Player): PlayerDto {
  return {
    id: player.id,
    username: player.username,
    displayName: player.displayName,
    avatarId: player.avatarId,
    createdAt: player.createdAt.toISOString()
  };
}

export function duelResultToDto(record: DuelResultRecord): MatchDto {
  return {
    id: record.id,
    result: record.result,
    playerDeckName: record.playerDeckName,
    opponentDeckName: record.opponentDeckName,
    primaryCivilization: record.primaryCivilization,
    turns: record.turns,
    playerShieldsLeft: record.playerShieldsLeft,
    opponentShieldsLeft: record.opponentShieldsLeft,
    createdAt: record.createdAt.toISOString()
  };
}

export function profileStatsToDto(stats: ProfileStats): StatsDto {
  return {
    games: stats.games,
    wins: stats.wins,
    losses: stats.losses,
    winRate: stats.winRate,
    favoriteCivilization: stats.favoriteCivilization,
    currentStreak: stats.currentStreak
  };
}
