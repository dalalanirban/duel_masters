import type { DuelResultRecord, ProfileStats } from '../model/types.ts';

/**
 * Pure stats calculation mirroring Kotlin StatsCalculator.kt.
 * @param results Player duel results ordered NEWEST-FIRST.
 */
export const StatsCalculator = {
  compute(results: readonly DuelResultRecord[]): ProfileStats {
    const games = results.length;
    let wins = 0;
    const civWins = new Map<string, number>();

    for (const record of results) {
      if (record.result === 'win') {
        wins += 1;
        if (record.primaryCivilization) {
          civWins.set(record.primaryCivilization, (civWins.get(record.primaryCivilization) ?? 0) + 1);
        }
      }
    }
    const losses = games - wins;

    let favoriteCivilization: string | null = null;
    let bestCount = -1;
    for (const [civ, count] of civWins.entries()) {
      if (count > bestCount || (count === bestCount && (favoriteCivilization === null || civ < favoriteCivilization))) {
        bestCount = count;
        favoriteCivilization = civ;
      }
    }

    let currentStreak = 0;
    for (const record of results) {
      if (record.result === 'win') {
        currentStreak += 1;
      } else {
        break;
      }
    }

    return {
      games,
      wins,
      losses,
      winRate: this.roundRate(wins, games),
      favoriteCivilization,
      favoriteDeck: null,
      currentStreak
    };
  },

  roundRate(wins: number, games: number): number {
    if (games === 0) return 0.0;
    return Math.round((wins / games) * 1000) / 1000.0;
  }
};
