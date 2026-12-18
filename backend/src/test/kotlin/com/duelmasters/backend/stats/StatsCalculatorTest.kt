package com.duelmasters.backend.stats

import com.duelmasters.backend.model.DuelResultRecord
import com.duelmasters.backend.model.ProfileStats
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private val base: Instant = Instant.parse("2026-01-01T00:00:00Z")

private var nextId = 0

private fun rec(result: String, civ: String?, minutesAgo: Int): DuelResultRecord {
    nextId += 1
    return DuelResultRecord(
        id = "r-$nextId",
        playerId = "p-1",
        result = result,
        playerDeckName = "Deck A",
        opponentDeckName = "Deck B",
        primaryCivilization = civ,
        turns = 3,
        playerShieldsLeft = 2,
        opponentShieldsLeft = 1,
        createdAt = base.minusSeconds(60L * minutesAgo),
    )
}

class StatsCalculatorTest {
    @Test
    fun emptyResultsGiveZeroedStats() {
        val s = StatsCalculator.compute(emptyList())
        assertEquals(ProfileStats(0, 0, 0, 0.0, null, 0), s)
    }

    @Test
    fun countsWinsLossesAndRoundsWinRate() {
        val results = listOf(rec("win", "Fire", 0), rec("loss", "Water", 1), rec("win", "Fire", 2))
        val s = StatsCalculator.compute(results)
        assertEquals(3, s.games)
        assertEquals(2, s.wins)
        assertEquals(1, s.losses)
        assertEquals(0.667, s.winRate) // 2/3 rounded to 3 decimals
    }

    @Test
    fun favoriteCivilizationCountsWinsOnly() {
        // 2 Fire wins, 3 Water losses → favorite Fire despite Water having more games
        val results = listOf(
            rec("loss", "Water", 0),
            rec("loss", "Water", 1),
            rec("loss", "Water", 2),
            rec("win", "Fire", 3),
            rec("win", "Fire", 4),
        )
        assertEquals("Fire", StatsCalculator.compute(results).favoriteCivilization)
    }

    @Test
    fun favoriteCivilizationTieBreaksLexicographically() {
        val results = listOf(rec("win", "Fire", 0), rec("win", "Darkness", 1))
        assertEquals("Darkness", StatsCalculator.compute(results).favoriteCivilization)
    }

    @Test
    fun favoriteCivilizationIgnoresNullAndNoWins() {
        assertNull(StatsCalculator.compute(listOf(rec("loss", null, 0), rec("win", null, 1))).favoriteCivilization)
    }

    @Test
    fun favoriteDeckCountsMostPlayed() {
        // All results use "Deck A" → most-played deck is Deck A.
        val results = listOf(rec("win", "Fire", 0), rec("loss", "Water", 1), rec("win", "Fire", 2))
        assertEquals("Deck A", StatsCalculator.compute(results).favoriteDeck)
    }

    @Test
    fun favoriteDeckIsNullWhenNoDeckRecorded() {
        assertNull(StatsCalculator.compute(emptyList()).favoriteDeck)
    }

    @Test
    fun currentStreakCountsLeadingWinsOnly() {
        val results = listOf(rec("win", null, 0), rec("win", null, 1), rec("loss", null, 2), rec("win", null, 3))
        assertEquals(2, StatsCalculator.compute(results).currentStreak)
        assertEquals(0, StatsCalculator.compute(listOf(rec("loss", null, 0))).currentStreak)
    }

    @Test
    fun roundRateEdgeCases() {
        assertEquals(0.0, StatsCalculator.roundRate(0, 0))
        assertEquals(1.0, StatsCalculator.roundRate(5, 5))
        assertEquals(0.333, StatsCalculator.roundRate(1, 3))
    }
}