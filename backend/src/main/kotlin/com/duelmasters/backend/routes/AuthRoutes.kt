package com.duelmasters.backend.routes

import com.duelmasters.backend.model.AuthResponse
import com.duelmasters.backend.model.ForgotPasswordRequest
import com.duelmasters.backend.model.ForgotPasswordResponse
import com.duelmasters.backend.model.LoginRequest
import com.duelmasters.backend.model.MeResponse
import com.duelmasters.backend.model.ResetPasswordRequest
import com.duelmasters.backend.model.RegisterRequest
import com.duelmasters.backend.model.VerifyOtpRequest
import com.duelmasters.backend.model.VerifyOtpResponse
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
import org.slf4j.LoggerFactory

/** Logger for non-fatal auth-route failures (e.g. email delivery). */
private val authLogger = LoggerFactory.getLogger("com.duelmasters.backend.routes.AuthRoutes")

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

    post("/api/auth/forgot-password") {
        val request = try {
            call.receive<ForgotPasswordRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val email = try {
            Validation.email(request.email)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        // Case-insensitive lookup; a generic "sent" response avoids user enumeration.
        val player = services.players.findByEmail(email)
        if (player != null) {
            val otp = services.otpStore.issue(player.id)
            try {
                services.emailSender.send(
                    to = player.email,
                    subject = "Reset your Duel Masters password",
                    body = "Your user id is ${player.id}. Your one-time code is $otp.",
                )
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                // Email delivery is best-effort; a transport failure must not turn
                // into a 500. Log and still report "sent" so the client can prompt
                // the user to enter the code manually.
                authLogger.warn("OTP email delivery failed for user {}: {}", player.id, e.message)
            }
        }
        call.respond(HttpStatusCode.OK, ForgotPasswordResponse(sent = true))
    }

    post("/api/auth/verify-otp") {
        val request = try {
            call.receive<VerifyOtpRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        // A wrong, expired, or already-consumed OTP yields 400; an unknown user yields 404.
        if (services.players.findById(request.userId) == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "unknown user")
            return@post
        }
        if (!services.otpStore.consume(request.userId, request.otp)) {
            call.respondError(HttpStatusCode.BadRequest, "invalid_otp", "incorrect or expired code")
            return@post
        }

        val player = services.players.findById(request.userId)
            ?: return@post call.respondError(HttpStatusCode.NotFound, "not_found", "player not found")
        call.respond(HttpStatusCode.OK, VerifyOtpResponse(services.jwt.resetToken(player.id, player.username)))
    }

    post("/api/auth/reset-password") {
        val token = call.bearerToken()
        if (token == null) {
            call.respondError(HttpStatusCode.Unauthorized, "unauthorized", "a valid bearer token is required")
            return@post
        }
        val principal = services.jwt.verify(token)
        if (principal == null) {
            call.respondError(HttpStatusCode.Unauthorized, "invalid_token", "token is invalid or expired")
            return@post
        }

        val request = try {
            call.receive<ResetPasswordRequest>()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "malformed request body")
            return@post
        }

        val newPassword = try {
            Validation.password(request.newPassword)
        } catch (e: ValidationException) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", e.message ?: "invalid input")
            return@post
        }

        val updated = services.players.updatePassword(
            principal.playerId,
            PasswordHasher.hash(newPassword, PBKDF2_ITERATIONS),
        )
        if (updated == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "player not found")
            return@post
        }
        call.respond(HttpStatusCode.OK, mapOf("ok" to true))
    }
}