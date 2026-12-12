package com.duelmasters.backend.routes

import com.duelmasters.backend.model.CreateRoomRequest
import com.duelmasters.backend.model.JoinRoomRequest
import com.duelmasters.backend.model.OpenRoomsDto
import com.duelmasters.backend.model.PvpRoomDto
import com.duelmasters.backend.model.toDto
import com.duelmasters.backend.model.DuelResultRecord
import com.duelmasters.backend.model.FinishMatchPayload
import com.duelmasters.backend.security.Validation
import com.duelmasters.backend.security.ValidationException
import com.duelmasters.backend.pvp.InvalidDeckException
import com.duelmasters.backend.pvp.PvpRoomManager
import com.duelmasters.backend.pvp.PvpRoomStore
import com.duelmasters.backend.pvp.RoomFullException
import com.duelmasters.backend.services.AppServices
import io.ktor.http.HttpStatusCode
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.response.respond
import com.duelmasters.backend.plugins.pvpSocket
import kotlinx.coroutines.CancellationException
import java.time.Instant
import java.util.UUID

/**
 * Two-player matchmaking surface: create / join / browse / ready / state. All
 * endpoints are auth-gated via [requirePlayer]; deck-rule and capacity errors
 * return precise codes the client can surface.
 */
fun Route.pvpRoutes(services: AppServices, rooms: PvpRoomStore) {

    post("/api/pvp/rooms") {
        val player = call.requirePlayer(services) ?: return@post
        val request = try {
            call.receive<CreateRoomRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val room = try {
            rooms.create(player.id, request.deck, request.deckSizeRule, request.allowRainbow)
        } catch (e: InvalidDeckException) {
            call.respondError(HttpStatusCode.BadRequest, "invalid_deck", e.reason)
            return@post
        }
        call.respond(HttpStatusCode.Created, room.toDto(player.id))
    }

    post("/api/pvp/rooms/{code}/join") {
        val player = call.requirePlayer(services) ?: return@post
        val code = requireNotNull(call.parameters["code"])
        val request = try {
            call.receive<JoinRoomRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val room = try {
            rooms.join(code, player.id, request.deck)
        } catch (e: RoomFullException) {
            call.respondError(HttpStatusCode.Conflict, "room_full", "that room is already full")
            return@post
        } catch (e: InvalidDeckException) {
            call.respondError(HttpStatusCode.BadRequest, "invalid_deck", e.reason)
            return@post
        }
        call.respond(HttpStatusCode.OK, room.toDto(player.id))
    }

    get("/api/pvp/rooms") {
        val player = call.requirePlayer(services) ?: return@get
        val open = OpenRoomsDto(rooms.openRooms().map { it.toDto(player.id) })
        call.respond(HttpStatusCode.OK, open)
    }

    post("/api/pvp/rooms/{code}/ready") {
        val player = call.requirePlayer(services) ?: return@post
        val code = requireNotNull(call.parameters["code"])

        val readied = rooms.setReady(code, player.id)
        // Auto-start once both occupants are ready; the response signals clients
        // to launch the battle.
        val started = if (readied.bothReady()) rooms.start(code) else readied
        call.respond(HttpStatusCode.OK, started.toDto(player.id))
    }

    post("/api/pvp/rooms/{code}/finish") {
        val player = call.requirePlayer(services) ?: return@post
        val code = requireNotNull(call.parameters["code"])

        val request = try {
            call.receive<FinishMatchPayload>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val room = rooms.get(code)
        if (room == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "room not found")
            return@post
        }

        val result: String
        try {
            result = Validation.matchResult(request.result)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        // Only an occupant may report the outcome; a stranger guessing a code
        // cannot write to another player's history.
        if (request.playerId != room.hostId && request.playerId != room.challengerId) {
            call.respondError(HttpStatusCode.Forbidden, "not_a_room_member", "you are not a member of that room")
            return@post
        }

        // Record from the reporting player's own perspective first, then flip
        // the result and swap the deck/shield fields for the other occupant.
        val reporting = DuelResultRecord(
            id = UUID.randomUUID().toString(),
            playerId = request.playerId,
            result = result,
            playerDeckName = request.playerDeckName,
            opponentDeckName = request.opponentDeckName,
            primaryCivilization = request.primaryCivilization,
            turns = request.turns,
            playerShieldsLeft = request.playerShieldsLeft,
            opponentShieldsLeft = request.opponentShieldsLeft,
            createdAt = Instant.now(),
        )

        val otherId = when {
            request.playerId == room.hostId -> room.challengerId
            else -> room.hostId
        }

        val records = mutableListOf(reporting)
        if (otherId != null && otherId != request.playerId) {
            val flipped = if (result == "win") "loss" else "win"
            records.add(DuelResultRecord(
                id = UUID.randomUUID().toString(),
                playerId = otherId,
                result = flipped,
                playerDeckName = request.opponentDeckName,
                opponentDeckName = request.playerDeckName,
                primaryCivilization = request.primaryCivilization,
                turns = request.turns,
                playerShieldsLeft = request.opponentShieldsLeft,
                opponentShieldsLeft = request.playerShieldsLeft,
                createdAt = Instant.now(),
            ))
        }

        records.forEach { services.results.add(it) }
        call.respond(HttpStatusCode.OK, records.map { it.toDto() })
    }

    get("/api/pvp/rooms/{code}") {
        val player = call.requirePlayer(services) ?: return@get
        val code = requireNotNull(call.parameters["code"])

        val room = rooms.get(code)
        if (room == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "room not found")
            return@get
        }
        call.respond(HttpStatusCode.OK, room.toDto(player.id))
    }

    // Live 1v1 signaling: the engine owns the rules, so this relays actions,
    // seeds the initial state, and handles disconnect/forfeit over WebSockets.
    pvpSocket(services, rooms)
}
