package com.duelmasters.backend.pvp

import java.time.Instant
import kotlin.random.Random

/**
 * In-memory [PvpRoomStore]. Owns the room map, generates short invite codes,
 * validates decks on create/join, flips readiness (resetting it on a deck
 * switch), runs the ready-check on start, and applies the leave/forfeit
 * semantics specified in the design doc.
 */
class PvpRoomManager : PvpRoomStore {

    private val rooms = mutableMapOf<String, PvpRoom>()

    override fun create(hostId: String, deck: DeckInput, rule: DeckSizeRule, allowRainbow: Boolean): PvpRoom {
        val validation = validateDeck(deck, rule, allowRainbow)
        if (!validation.legal) throw InvalidDeckException(validation.reason ?: "invalid_deck")

        val code = generateCode()
        val room = PvpRoom(
            code = code,
            hostId = hostId,
            challengerId = null,
            deckSizeRule = rule,
            allowRainbow = allowRainbow,
            status = RoomStatus.WAITING,
            hostDeck = deck,
            challengerDeck = null,
            hostReady = false,
            challengerReady = false,
            winnerId = null,
            createdAt = Instant.now(),
        )
        rooms[code] = room
        return room
    }

    override fun join(code: String, challengerId: String, deck: DeckInput): PvpRoom {
        val room = rooms[code] ?: error("room $code not found")
        if (room.challengerId != null || room.status == RoomStatus.FINISHED) {
            throw RoomFullException(code)
        }
        val validation = validateDeck(deck, room.deckSizeRule, room.allowRainbow)
        if (!validation.legal) throw InvalidDeckException(validation.reason ?: "invalid_deck")

        // A fresh deck means the challenger must re-ready.
        val updated = room.copy(
            challengerId = challengerId,
            challengerDeck = deck,
            challengerReady = false,
        )
        rooms[code] = updated
        return updated
    }

    override fun openRooms(): List<PvpRoom> =
        rooms.values.filter { it.status != RoomStatus.FINISHED }

    override fun get(code: String): PvpRoom? = rooms[code]

    override fun setReady(code: String, playerId: String, deck: DeckInput?): PvpRoom {
        val room = rooms[code] ?: error("room $code not found")
        val updated = when {
            playerId == room.hostId -> {
                // A passed deck that differs from the stored one is a switch -> reset Ready.
                val ready = deck == null || deck == room.hostDeck
                room.copy(hostReady = ready, hostDeck = deck ?: room.hostDeck)
            }
            playerId == room.challengerId -> {
                val ready = deck == null || deck == room.challengerDeck
                room.copy(challengerReady = ready, challengerDeck = deck ?: room.challengerDeck)
            }
            else -> error("player $playerId is not a member of room $code")
        }
        rooms[code] = updated
        return updated
    }

    override fun start(code: String): PvpRoom {
        val room = rooms[code] ?: error("room $code not found")
        require(room.challengerId != null) { "cannot start a room without a challenger" }
        require(room.bothReady()) { "both players must be ready to start" }
        val updated = room.copy(status = RoomStatus.IN_PROGRESS)
        rooms[code] = updated
        return updated
    }

    override fun leave(code: String, playerId: String): PvpRoomResult {
        val room = rooms[code] ?: error("room $code not found")
        return when {
            playerId == room.hostId && room.status == RoomStatus.WAITING -> {
                rooms.remove(code)
                PvpRoomResult(code, PvpRoomResult.Outcome.CLOSED, null)
            }
            playerId == room.hostId -> {
                // In-progress (or finished) room: the challenger becomes host.
                val transferred = room.copy(
                    hostId = room.challengerId ?: room.hostId,
                    status = RoomStatus.IN_PROGRESS,
                    hostReady = true,
                )
                rooms[code] = transferred
                PvpRoomResult(code, PvpRoomResult.Outcome.HOST_TRANSFERRED, transferred)
            }
            playerId == room.challengerId -> {
                val back = room.copy(
                    challengerId = null,
                    challengerDeck = null,
                    challengerReady = false,
                    status = RoomStatus.WAITING,
                )
                rooms[code] = back
                PvpRoomResult(code, PvpRoomResult.Outcome.BACK_TO_WAITING, back)
            }
            else -> error("player $playerId is not a member of room $code")
        }
    }

    override fun forfeit(code: String, winnerId: String): PvpRoom {
        val room = rooms[code] ?: error("room $code not found")
        val updated = room.copy(status = RoomStatus.FINISHED, winnerId = winnerId)
        rooms[code] = updated
        return updated
    }

    private fun generateCode(): String {
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        repeat(100) {
            val code = buildString(4) {
                repeat(4) { append(alphabet[Random.nextInt(alphabet.length)]) }
            }
            if (rooms[code] == null) return code
        }
        error("unable to generate a unique room code")
    }
}
