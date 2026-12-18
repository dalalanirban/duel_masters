package com.duelmasters.backend.routes

import com.duelmasters.backend.model.DuelResultRecord
import com.duelmasters.backend.model.DeckListResponse
import com.duelmasters.backend.model.DeckRequest
import com.duelmasters.backend.model.MatchListResponse
import com.duelmasters.backend.model.RecordMatchRequest
import com.duelmasters.backend.model.UpdatePasswordRequest
import com.duelmasters.backend.model.UpdateProfileRequest
import com.duelmasters.backend.model.toDto
import com.duelmasters.backend.security.PasswordHasher
import com.duelmasters.backend.security.Validation
import com.duelmasters.backend.security.ValidationException
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.stats.StatsCalculator
import io.ktor.http.HttpStatusCode
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import kotlinx.coroutines.CancellationException
import java.time.Instant
import java.util.UUID

private val CIVILIZATIONS = setOf("Light", "Water", "Darkness", "Fire", "Nature")

/** Authenticated player surface: profile edit, stats, match history. */
fun Route.meRoutes(services: AppServices) {

    put("/api/me/profile") {
        val player = call.requirePlayer(services) ?: return@put
        val request = try {
            call.receive<UpdateProfileRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@put
        }

        // Partial-update semantics: null/blank fields keep the current value.
        val displayName: String
        val avatarId: String
        val displayCiv: String?
        val displayCard: String?
        val email: String
        try {
            val trimmedDisplay = request.displayName?.trim()
            displayName = if (trimmedDisplay.isNullOrEmpty()) {
                player.displayName
            } else {
                Validation.displayName(trimmedDisplay, player.displayName)
            }
            val trimmedAvatar = request.avatarId?.trim()
            avatarId = if (trimmedAvatar.isNullOrEmpty()) {
                player.avatarId
            } else {
                Validation.avatarId(trimmedAvatar)
            }
            displayCiv = request.favoriteCivilization?.trim().orEmpty()
            displayCard = request.favoriteCard?.trim().orEmpty()
            email = Validation.email(request.email)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@put
        }

        val updated = services.players.updateProfile(
            id = player.id,
            displayName = displayName,
            avatarId = avatarId,
            favoriteCivilization = if (displayCiv.isEmpty()) null else displayCiv,
            favoriteCard = if (displayCard.isEmpty()) null else displayCard,
            email = email,
        )
        if (updated == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "player not found")
            return@put
        }
        call.respond(HttpStatusCode.OK, updated.toDto())
    }

    post("/api/me/password") {
        val player = call.requirePlayer(services) ?: return@post
        val request = try {
            call.receive<UpdatePasswordRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val currentPassword: String?
        val newPassword: String
        try {
            currentPassword = request.currentPassword
            newPassword = Validation.password(request.newPassword)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        // When a current password is supplied, verify it before rotating.
        if (currentPassword != null) {
            val storedHash = player.passwordHash
            if (storedHash == null || !PasswordHasher.verify(currentPassword, storedHash)) {
                call.respondError(HttpStatusCode.Unauthorized, "invalid_current_password", "incorrect current password")
                return@post
            }
        }

        val updated = services.players.updatePassword(
            player.id,
            PasswordHasher.hash(newPassword, PBKDF2_ITERATIONS),
        )
        if (updated == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "player not found")
            return@post
        }
        call.respond(HttpStatusCode.OK, mapOf("ok" to true))
    }

    get("/api/me/stats") {
        val player = call.requirePlayer(services) ?: return@get
        val stats = StatsCalculator.compute(services.results.allForPlayer(player.id))
        call.respond(HttpStatusCode.OK, stats.toDto())
    }

    get("/api/me/matches") {
        val player = call.requirePlayer(services) ?: return@get
        val limitParam = call.request.queryParameters["limit"]
        val offsetParam = call.request.queryParameters["offset"]
        if ((limitParam != null && limitParam.toIntOrNull() == null) ||
            (offsetParam != null && offsetParam.toIntOrNull() == null)
        ) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "limit and offset must be integers")
            return@get
        }
        val limit = (limitParam?.toIntOrNull() ?: 20).coerceIn(1, 100)
        val offset = (offsetParam?.toIntOrNull() ?: 0).coerceAtLeast(0)
        val matches = services.results.listForPlayer(player.id, limit, offset)
        val total = services.results.countForPlayer(player.id)
        call.respond(HttpStatusCode.OK, MatchListResponse(matches.map { it.toDto() }, total))
    }

    post("/api/me/matches") {
        val player = call.requirePlayer(services) ?: return@post
        val request = try {
            call.receive<RecordMatchRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val result: String
        val civilization: String?
        try {
            result = Validation.matchResult(request.result)
            val rawCiv = request.primaryCivilization?.trim()
            civilization = when {
                rawCiv.isNullOrEmpty() -> null
                rawCiv in CIVILIZATIONS -> rawCiv
                else -> throw ValidationException("unknown civilization: $rawCiv")
            }
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        val record = DuelResultRecord(
            id = UUID.randomUUID().toString(),
            playerId = player.id,
            result = result,
            playerDeckName = request.playerDeckName,
            opponentDeckName = request.opponentDeckName,
            primaryCivilization = civilization,
            turns = request.turns,
            playerShieldsLeft = request.playerShieldsLeft,
            opponentShieldsLeft = request.opponentShieldsLeft,
            createdAt = Instant.now(),
        )
        services.results.add(record)
        call.respond(HttpStatusCode.Created, record.toDto())
    }

    delete("/api/me/matches/{id}") {
        val player = call.requirePlayer(services) ?: return@delete
        val id = call.parameters["id"]
        val deleted = id != null && services.results.delete(id, player.id)
        if (!deleted) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "match not found")
            return@delete
        }
        call.respondText("", status = HttpStatusCode.NoContent)
    }

    get("/api/me/decks") {
        val player = call.requirePlayer(services) ?: return@get
        val decks = services.decks.list(player.id)
        call.respond(HttpStatusCode.OK, DeckListResponse(decks.map { it.toDto() }))
    }

    post("/api/me/decks") {
        val player = call.requirePlayer(services) ?: return@post
        val request = try {
            call.receive<DeckRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val name: String
        val data: String
        try {
            name = Validation.deckName(request.name)
            val trimmedData = request.data?.trim()
            data = if (trimmedData.isNullOrEmpty()) {
                throw ValidationException("deck payload is required")
            } else {
                trimmedData
            }
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        val saved = services.decks.save(player.id, name, data)
        call.respond(HttpStatusCode.Created, saved.toDto())
    }

    delete("/api/me/decks/{id}") {
        val player = call.requirePlayer(services) ?: return@delete
        val id = call.parameters["id"]
        val deleted = id != null && services.decks.delete(player.id, id)
        if (!deleted) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "deck not found")
            return@delete
        }
        call.respondText("", status = HttpStatusCode.NoContent)
    }
}