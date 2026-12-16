package com.duelmasters.backend.store

import com.duelmasters.backend.model.DuelResultRecord
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val base: Instant = Instant.parse("2026-01-01T00:00:00Z")

private fun result(playerId: String, result: String = "win", minutesAgo: Int = 0): DuelResultRecord =
    DuelResultRecord(
        id = UUID.randomUUID().toString(),
        playerId = playerId,
        result = result,
        playerDeckName = "Deck",
        opponentDeckName = "Deck",
        primaryCivilization = null,
        turns = 3,
        playerShieldsLeft = 1,
        opponentShieldsLeft = 0,
        createdAt = base.minusSeconds(60L * minutesAgo),
    )

private inline fun <reified T : Throwable> assertThrows(block: () -> Unit) {
    val caught = try {
        block()
        null
    } catch (e: Throwable) {
        e
    }
    assertTrue(
        caught is T,
        "expected ${T::class.simpleName} but got ${caught?.let { it::class.simpleName } ?: "nothing"}",
    )
}

class InMemoryStoresTest {

    private fun playerStore(results: DuelResultStore = InMemoryDuelResultStore()) = InMemoryPlayerStore(results)

    @Test
    fun createNormalizesUsernameAndLookupIsCaseInsensitive() {
        val store = playerStore()
        val player = store.create("Deb", "hash", "Deb", "duelist")
        assertEquals("deb", player.username)
        assertNotNull(store.findByUsername("DEB"))
        assertNotNull(store.findByUsername("deb"))
        assertNull(store.findByUsername("nobody"))
    }

    @Test
    fun duplicateUsernameThrows() {
        val store = playerStore()
        store.create("deb", "hash-one", "Deb", "duelist")
        assertThrows<DuplicateUsernameException> { store.create("DEB", "hash-two", "Other", "fire") }
    }

    @Test
    fun findByIdMissReturnsNull() {
        val store = playerStore()
        assertNull(store.findById(UUID.randomUUID().toString()))
        val player = store.create("deb", "hash", "Deb", "duelist")
        assertNotNull(store.findById(player.id))
    }

    @Test
    fun updateProfileChangesFieldsAndUnknownIdReturnsNull() {
        val store = playerStore()
        val player = store.create("deb", "hash", "Deb", "duelist")
        val updated = store.updateProfile(player.id, "New Name", "fire", null, null)
        assertNotNull(updated)
        assertEquals("New Name", updated.displayName)
        assertEquals("fire", updated.avatarId)
        assertEquals("deb", updated.username)
        assertNull(store.updateProfile("nope", "X", "fire", null, null))
    }

    @Test
    fun resultsAreOrderedNewestFirstAndPageCorrectly() {
        val results = InMemoryDuelResultStore()
        val newest = result("p-1", "win", 0)
        val middle = result("p-1", "loss", 5)
        val oldest = result("p-1", "win", 10)
        val other = result("p-2", "win", 1)
        // insert out of order on purpose
        results.add(oldest)
        results.add(newest)
        results.add(middle)
        results.add(other)

        assertEquals(listOf(newest, middle, oldest), results.allForPlayer("p-1"))
        assertEquals(3, results.countForPlayer("p-1"))
        assertEquals(1, results.countForPlayer("p-2"))
        assertEquals(listOf(middle, oldest), results.listForPlayer("p-1", limit = 2, offset = 1))
        assertEquals(0, results.countForPlayer("ghost"))
        assertEquals(emptyList(), results.listForPlayer("ghost", limit = 10, offset = 0))
    }

    @Test
    fun deleteRespectsOwnership() {
        val results = InMemoryDuelResultStore()
        val mine = result("p-1")
        val theirs = result("p-2")
        results.add(mine)
        results.add(theirs)

        assertTrue(results.delete(mine.id, "p-1"))
        assertFalse(results.delete(mine.id, "p-1")) // already gone
        assertFalse(results.delete(theirs.id, "p-1")) // foreign
        assertFalse(results.delete("unknown-id", "p-1"))
        assertEquals(1, results.countForPlayer("p-2"))
    }

    @Test
    fun rankingCandidatesExcludeZeroGamePlayersAndOrderCorrectly() {
        val results = InMemoryDuelResultStore()
        val players = playerStore(results)
        val early = players.create("early", "h", "Early", "duelist")
        Thread.sleep(20)
        val mid = players.create("mid", "h", "Mid", "fire")
        Thread.sleep(20)
        val late = players.create("late", "h", "Late", "water")
        players.create("zero", "h", "Zero", "light") // no results at all

        // early: 3 wins, 1 loss -> winRate 0.75
        repeat(3) { results.add(result(early.id, "win", it)) }
        results.add(result(early.id, "loss", 10))
        // mid: 3 wins, 3 losses -> winRate 0.5 (same wins, lower rate -> ranks below early)
        repeat(3) { results.add(result(mid.id, "win", it)) }
        repeat(3) { results.add(result(mid.id, "loss", it + 5)) }
        // late: 1 win, 0 losses -> winRate 1.0 (fewer wins -> ranks last)
        results.add(result(late.id, "win", 1))

        val rankings = players.rankingCandidates(10)
        assertEquals(listOf("early", "mid", "late"), rankings.map { it.username })
        assertEquals(4, rankings[0].games)
        assertEquals(3, rankings[0].wins)
        assertEquals(1, rankings[0].losses)
        assertEquals(2, players.rankingCandidates(2).size) // limit truncates
    }

    @Test
    fun rankingTieBreaksByCreatedAtAscending() {
        val results = InMemoryDuelResultStore()
        val players = playerStore(results)
        val first = players.create("first", "h", "First", "duelist")
        Thread.sleep(20)
        val second = players.create("second", "h", "Second", "fire")

        // both: 2 wins, 2 losses -> identical wins and winRate; earlier account wins
        repeat(2) { results.add(result(first.id, "win", it)) }
        repeat(2) { results.add(result(first.id, "loss", it + 5)) }
        repeat(2) { results.add(result(second.id, "win", it)) }
        repeat(2) { results.add(result(second.id, "loss", it + 5)) }

        val rankings = players.rankingCandidates(10)
        assertEquals(listOf("first", "second"), rankings.map { it.username })
    }
}