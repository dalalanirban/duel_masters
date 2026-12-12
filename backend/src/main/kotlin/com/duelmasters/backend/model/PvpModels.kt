package com.duelmasters.backend.model

import com.duelmasters.backend.pvp.DeckInput
import com.duelmasters.backend.pvp.DeckSizeRule
import com.duelmasters.backend.pvp.PvpRoom
import com.duelmasters.backend.pvp.RoomStatus
import kotlinx.serialization.Serializable

// ---------------------------------------------------------------------------
// PvP HTTP request/response DTOs
// ---------------------------------------------------------------------------

/** `POST /api/pvp/rooms` — host creates a room with a deck and custom rules. */
@Serializable
data class CreateRoomRequest(
    val deck: DeckInput,
    val deckSizeRule: DeckSizeRule,
    val allowRainbow: Boolean,
)

/** `POST /api/pvp/rooms/{code}/join` — challenger joins with a validated deck. */
@Serializable
data class JoinRoomRequest(
    val deck: DeckInput,
)

/** `GET /api/pvp/rooms` — browse currently open rooms. */
@Serializable
data class OpenRoomsDto(
    val rooms: List<PvpRoomDto>,
)

/**
 * Room state sent to clients. `isHost`/`isChallenger` describe the calling
 * player's role (populated by the route from the resolved caller id).
 */
@Serializable
data class PvpRoomDto(
    val code: String,
    val hostId: String,
    val challengerId: String?,
    val deckSizeRule: DeckSizeRule,
    val allowRainbow: Boolean,
    val status: RoomStatus,
    val hostDeck: DeckInput,
    val challengerDeck: DeckInput?,
    val hostReady: Boolean,
    val challengerReady: Boolean,
    val winnerId: String?,
    val createdAt: String,
    val isHost: Boolean,
    val isChallenger: Boolean,
)

fun PvpRoom.toDto(callerId: String): PvpRoomDto = PvpRoomDto(
    code = code,
    hostId = hostId,
    challengerId = challengerId,
    deckSizeRule = deckSizeRule,
    allowRainbow = allowRainbow,
    status = status,
    hostDeck = hostDeck,
    challengerDeck = challengerDeck,
    hostReady = hostReady,
    challengerReady = challengerReady,
    winnerId = winnerId,
    createdAt = createdAt.toString(),
    isHost = callerId == hostId,
    isChallenger = callerId == challengerId,
)
