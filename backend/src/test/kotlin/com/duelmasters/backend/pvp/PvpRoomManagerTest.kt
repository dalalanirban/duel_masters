package com.duelmasters.backend.pvp

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.assertFalse
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull

class PvpRoomManagerTest {

    private val rule = DeckSizeRule.RANGE_40_60

    private fun deck(name: String = "Deck", cards: Int = 40) =
        DeckInput(name = name, totalCards = cards, hasRainbow = false)

    @Test
    fun createReturnsWaitingRoomWithNonEmptyCode() {
        val mgr = PvpRoomManager()
        val room = mgr.create("host-1", deck(), rule, allowRainbow = false)

        assertEquals(RoomStatus.WAITING, room.status)
        assertTrue(room.code.isNotEmpty())
        assertEquals("host-1", room.hostId)
        assertNull(room.challengerId)
        assertFalse(room.hostReady)
    }

    @Test
    fun createGeneratesUniqueCodes() {
        val mgr = PvpRoomManager()
        val a = mgr.create("host-1", deck(), rule, allowRainbow = false).code
        val b = mgr.create("host-2", deck(), rule, allowRainbow = false).code

        assertTrue(a != b, "expected distinct codes but both were $a")
    }

    @Test
    fun joinPopulatesChallengerId() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        val joined = mgr.join(created.code, "challenger-1", deck("Challenger"))

        assertEquals("challenger-1", joined.challengerId)
        assertEquals("host-1", joined.hostId)
        assertEquals("Challenger", joined.challengerDeck?.name)
    }

    @Test
    fun thirdJoinIsRejected() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        mgr.join(created.code, "challenger-1", deck("Challenger"))

        val ex = assertFailsWith<RoomFullException> { mgr.join(created.code, "third", deck("Third")) }
        assertEquals(created.code, ex.code)
    }

    @Test
    fun openRoomsExcludesFinishedAndClosedRooms() {
        val mgr = PvpRoomManager()
        val waiting = mgr.create("host-1", deck(), rule, allowRainbow = false)
        assertEquals(1, mgr.openRooms().size)

        mgr.forfeit(waiting.code, "host-1")
        assertEquals(0, mgr.openRooms().size)
    }

    @Test
    fun setReadyFlipsFlagForCallerOnly() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        val joined = mgr.join(created.code, "challenger-1", deck("Challenger"))

        val hostReady = mgr.setReady(joined.code, "host-1")
        assertTrue(hostReady.hostReady)
        assertFalse(hostReady.challengerReady)

        val bothReady = mgr.setReady(joined.code, "challenger-1")
        assertTrue(bothReady.hostReady)
        assertTrue(bothReady.challengerReady)
    }

    @Test
    fun setReadyResetsFlagWhenDeckSwitched() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck("Original"), rule, allowRainbow = false)
        mgr.setReady(created.code, "host-1")

        val switched = mgr.setReady(created.code, "host-1", deck("New Deck"))
        assertFalse(switched.hostReady, "switching the deck should clear the Ready flag")
        assertEquals("New Deck", switched.hostDeck.name)
    }

    @Test
    fun startMovesRoomToInProgress() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        val joined = mgr.join(created.code, "challenger-1", deck("Challenger"))
        mgr.setReady(joined.code, "host-1")
        mgr.setReady(joined.code, "challenger-1")

        val started = mgr.start(joined.code)
        assertEquals(RoomStatus.IN_PROGRESS, started.status)
    }

    @Test
    fun hostLeaveFromWaitingClosesRoom() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)

        val result = mgr.leave(created.code, "host-1")
        assertEquals(PvpRoomResult.Outcome.CLOSED, result.outcome)
        assertNull(mgr.get(created.code), "a closed room should no longer be retrievable")
    }

    @Test
    fun hostLeaveFromInProgressTransfersHostToChallenger() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        val joined = mgr.join(created.code, "challenger-1", deck("Challenger"))
        mgr.setReady(joined.code, "host-1")
        mgr.setReady(joined.code, "challenger-1")
        mgr.start(joined.code)

        val result = mgr.leave(joined.code, "host-1")
        assertEquals(PvpRoomResult.Outcome.HOST_TRANSFERRED, result.outcome)
        val room = assertNotNull(mgr.get(joined.code))
        assertEquals("challenger-1", room.hostId)
        assertEquals(RoomStatus.IN_PROGRESS, room.status)
    }

    @Test
    fun challengerLeaveReturnsRoomToWaiting() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        val joined = mgr.join(created.code, "challenger-1", deck("Challenger"))

        val result = mgr.leave(joined.code, "challenger-1")
        assertEquals(PvpRoomResult.Outcome.BACK_TO_WAITING, result.outcome)
        val room = assertNotNull(mgr.get(joined.code))
        assertEquals(RoomStatus.WAITING, room.status)
        assertNull(room.challengerId)
        assertFalse(room.challengerReady)
    }

    @Test
    fun forfeitMarksRoomFinishedAndRecordsWinner() {
        val mgr = PvpRoomManager()
        val created = mgr.create("host-1", deck(), rule, allowRainbow = false)
        val joined = mgr.join(created.code, "challenger-1", deck("Challenger"))
        mgr.setReady(joined.code, "host-1")
        mgr.setReady(joined.code, "challenger-1")
        mgr.start(joined.code)

        val forfeited = mgr.forfeit(joined.code, "challenger-1")
        assertEquals(RoomStatus.FINISHED, forfeited.status)
        assertEquals("challenger-1", forfeited.winnerId)
    }
}
