package com.duelmasters.backend.pvp

import kotlinx.serialization.Serializable
import java.time.Instant

// ---------------------------------------------------------------------------
// PvP room domain models
// ---------------------------------------------------------------------------

/**
 * Deck shape submitted by a client for room-rule validation. Mirrors the
 * client `Deck` but is reduced to the three fields the server needs: the
 * name (for records), the total card count (size rule), and whether it
 * contains a Rainbow (dual-civ) card.
 */
@Serializable
data class DeckInput(
    val name: String,
    val totalCards: Int,
    val hasRainbow: Boolean,
)

/** Deck-size rule a room enforces. */
@Serializable
enum class DeckSizeRule {
    EXACT_40,
    RANGE_40_60,
}

/** Lifecycle of a room. */
enum class RoomStatus {
    WAITING,
    IN_PROGRESS,
    FINISHED,
}

/**
 * A two-player room. `challengerId`/`challengerDeck` are null until a second
 * player joins; `winnerId` is set when the room finishes (match or forfeit).
 */
data class PvpRoom(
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
    val createdAt: Instant,
) {
    /** True only when both occupants are present and have readied up. */
    fun bothReady(): Boolean = hostReady && challengerReady
}

/** Outcome of a `leave` call, so callers can react to a closed/transferred room. */
data class PvpRoomResult(
    val code: String,
    val outcome: Outcome,
    val room: PvpRoom?,
) {
    enum class Outcome {
        /** Host left a WAITING room; the room no longer exists. */
        CLOSED,

        /** Host left an in-progress room; the challenger became the new host. */
        HOST_TRANSFERRED,

        /** The non-host occupant left; the room returns to WAITING. */
        BACK_TO_WAITING,
    }
}

/** Validation result returned by `validateDeck`. `reason` is null when legal. */
data class ValidationResult(
    val legal: Boolean,
    val reason: String?,
)

/** Thrown when a third player tries to join a room that already has two occupants. */
class RoomFullException(val code: String) : RuntimeException("room $code is full")

/**
 * Thrown when a submitted deck violates a room's size/Rainbow rule. Routes map
 * this to a precise `invalid_deck` code so the client can surface the reason.
 */
class InvalidDeckException(val reason: String) :
    RuntimeException(reason ?: "invalid_deck")

/**
 * In-memory room lifecycle. Routes and the WebSocket layer depend on this
 * contract; production wiring injects a manager instance, tests pass one in.
 */
interface PvpRoomStore {
    fun create(hostId: String, deck: DeckInput, rule: DeckSizeRule, allowRainbow: Boolean): PvpRoom
    fun join(code: String, challengerId: String, deck: DeckInput): PvpRoom
    fun openRooms(): List<PvpRoom>
    fun get(code: String): PvpRoom?
    fun setReady(code: String, playerId: String, deck: DeckInput? = null): PvpRoom
    fun start(code: String): PvpRoom
    fun leave(code: String, playerId: String): PvpRoomResult
    fun forfeit(code: String, winnerId: String): PvpRoom
}
