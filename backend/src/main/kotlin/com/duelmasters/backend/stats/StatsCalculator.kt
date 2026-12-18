package com.duelmasters.backend.stats

import com.duelmasters.backend.model.DuelResultRecord
import com.duelmasters.backend.model.ProfileStats

/**
 * Pure stats math shared by every store implementation so JDBC and in-memory
 * stores can never diverge from what the API displays.
 */
object StatsCalculator {

    /**
     * @param results the player's results ordered NEWEST-FIRST.
     */
    fun compute(results: List<DuelResultRecord>): ProfileStats {
        val games = results.size
        val wins = results.count { it.result == "win" }
        val losses = games - wins

        val favoriteCivilization = results
            .filter { it.result == "win" && it.primaryCivilization != null }
            .groupingBy { it.primaryCivilization!! }
            .eachCount()
            .entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .firstOrNull()
            ?.key

        val favoriteDeck = results
            .filter { it.playerDeckName.isNotBlank() }
            .groupingBy { it.playerDeckName }
            .eachCount()
            .entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .firstOrNull()
            ?.key

        var streak = 0
        for (record in results) {
            if (record.result == "win") streak++ else break
        }

        return ProfileStats(
            games = games,
            wins = wins,
            losses = losses,
            winRate = roundRate(wins, games),
            favoriteCivilization = favoriteCivilization,
            currentStreak = streak,
            favoriteDeck = favoriteDeck,
        )
    }

    /** Win rate rounded to 3 decimals; 0.0 when there are no games. */
    fun roundRate(wins: Int, games: Int): Double {
        if (games == 0) return 0.0
        return Math.round(wins.toDouble() / games * 1000) / 1000.0
    }
}