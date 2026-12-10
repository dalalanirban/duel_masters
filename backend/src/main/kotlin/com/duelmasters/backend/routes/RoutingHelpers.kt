package com.duelmasters.backend.routes

import com.duelmasters.backend.model.ErrorBody
import com.duelmasters.backend.model.ErrorResponse
import com.duelmasters.backend.model.Player
import com.duelmasters.backend.services.AppServices
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.response.respond

/** Parses `Authorization: Bearer <token>`; returns null for anything else. */
fun ApplicationCall.bearerToken(): String? {
    val header = request.headers.getAll(HttpHeaders.Authorization)?.firstOrNull() ?: return null
    val parts = header.split(" ", limit = 2)
    if (parts.size != 2 || !parts[0].equals("Bearer", ignoreCase = true)) return null
    return parts[1].trim().ifBlank { null }
}

suspend fun ApplicationCall.respondError(status: HttpStatusCode, code: String, message: String) {
    respond(status, ErrorResponse(ErrorBody(code, message)))
}

/**
 * Resolves the authenticated player from the bearer token. Responds 401 and
 * returns null on ANY failure (missing header, bad token, unknown player) so
 * callers can `val player = call.requirePlayer(services) ?: return@...`.
 */
suspend fun ApplicationCall.requirePlayer(services: AppServices): Player? {
    val token = bearerToken()
    val principal = token?.let { services.jwt.verify(it) }
    val player = principal?.let { services.players.findById(it.playerId) }
    if (player == null) {
        respondError(HttpStatusCode.Unauthorized, "unauthorized", "a valid bearer token is required")
        return null
    }
    return player
}