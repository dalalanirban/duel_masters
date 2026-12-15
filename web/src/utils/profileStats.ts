export type MatchMode = 'AI' | 'PvP';
export type MatchResult = 'win' | 'loss' | 'draw';

export interface MatchRecord {
  /** Owning profile id. */
  profileId: string;
  /** Result from the local player's perspective. */
  result: MatchResult;
  /** 'PvP' against a human, or 'AI' against a difficulty. */
  mode: MatchMode;
  /** AI difficulty name when mode is 'AI', else null. */
  aiDifficulty: string | null;
  /** Number of turns played. */
  turns: number;
}

export interface MatchBreakdown {
  totalMatches: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
}

export interface ProfileStats {
  totalMatches: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  /** Separate record for matches against AI opponents. */
  ai: MatchBreakdown;
  /** Separate record for matches against human opponents. */
  pvp: MatchBreakdown;
}

function computeBreakdown(matches: MatchRecord[]): MatchBreakdown {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const m of matches) {
    if (m.result === 'win') wins += 1;
    else if (m.result === 'loss') losses += 1;
    else draws += 1;
  }
  const total = matches.length;
  return {
    totalMatches: total,
    wins,
    losses,
    draws,
    winRate: total > 0 ? wins / total : 0,
  };
}

/**
 * Derives profile stats dynamically from match history rather than storing
 * mutable counters that can drift out of sync. profileId is required so
 * cross-profile data never leaks.
 */
export function computeProfileStats(profileId: string, matches: MatchRecord[]): ProfileStats {
  const mine = matches.filter((m) => m.profileId === profileId);
  const base = computeBreakdown(mine);
  const ai = computeBreakdown(mine.filter((m) => m.mode === 'AI'));
  const pvp = computeBreakdown(mine.filter((m) => m.mode === 'PvP'));
  return { ...base, ai, pvp };
}
