package com.duelmasters.backend.routes

import com.duelmasters.backend.model.AuthResponse
import com.duelmasters.backend.model.LoginRequest
import com.duelmasters.backend.model.MeResponse
import com.duelmasters.backend.model.RegisterRequest
import com.duelmasters.backend.config.Env
import com.duelmasters.backend.model.toDto
import com.duelmasters.backend.security.PasswordHasher
import com.duelmasters.backend.security.Validation
import com.duelmasters.backend.security.ValidationException
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.stats.StatsCalculator
import com.duelmasters.backend.store.DuplicateUsernameException
import io.ktor.http.HttpStatusCode
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.response.respond
import kotlinx.coroutines.CancellationException

/** PBKDF2 work factor; overridable per deployment via the PBKDF2_ITERATIONS env var. */
val PBKDF2_ITERATIONS: Int =
    Env.getInt("PBKDF2_ITERATIONS", PasswordHasher.DEFAULT_ITERATIONS)

/** Register / login / me — the JWT-issuing surface. */
fun Route.authRoutes(services: AppServices) {

    post("/api/auth/register") {
        val request = try {
            call.receive<RegisterRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val username: String
        val password: String
        val displayName: String
        val avatarId: String
        val email: String
        try {
            username = Validation.username(request.username)
            password = Validation.password(request.password)
            displayName = Validation.displayName(request.displayName, username)
            avatarId = Validation.avatarId(request.avatarId)
            email = Validation.email(request.email)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        val player = try {
            services.players.create(username, PasswordHasher.hash(password, PBKDF2_ITERATIONS), displayName, avatarId, email)
        } catch (_: DuplicateUsernameException) {
            call.respondError(HttpStatusCode.Conflict, "username_taken", "that username is already taken")
            return@post
        }

        val token = services.jwt.issue(player.id, player.username)
        call.respond(HttpStatusCode.Created, AuthResponse(token, player.toDto()))
    }

    post("/api/auth/login") {
        val request = try {
            call.receive<LoginRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val username = try {
            Validation.username(request.username)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        val player = services.players.findByUsername(username)
        val storedHash = player?.passwordHash
        if (player == null || storedHash == null || !PasswordHasher.verify(request.password, storedHash)) {
            // Identical message for unknown user and wrong password — no user enumeration.
            call.respondError(HttpStatusCode.Unauthorized, "invalid_credentials", "incorrect username or password")
            return@post
        }

        val token = services.jwt.issue(player.id, player.username)
        call.respond(HttpStatusCode.OK, AuthResponse(token, player.toDto()))
    }

    get("/api/auth/me") {
        val player = call.requirePlayer(services) ?: return@get
        val stats = StatsCalculator.compute(services.results.allForPlayer(player.id))
        call.respond(HttpStatusCode.OK, MeResponse(player.toDto(), stats.toDto()))
    }
}