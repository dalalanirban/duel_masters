package com.duelmasters.backend.routes

import com.duelmasters.backend.model.PublicProfileResponse
import com.duelmasters.backend.model.RankingEntryDto
import com.duelmasters.backend.model.RankingsResponse
import com.duelmasters.backend.model.toDto
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.stats.StatsCalculator
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.response.respond

/** Unauthenticated surface: public profiles and the rankings board. */
fun Route.publicRoutes(services: AppServices) {

    get("/api/players/{username}") {
        val username = call.parameters["username"]
        val player = username?.let { services.players.findByUsername(it) }
        if (player == null) {
            call.respondError(HttpStatusCode.NotFound, "not_found", "player not found")
            return@get
        }
        val stats = StatsCalculator.compute(services.results.allForPlayer(player.id))
        call.respond(HttpStatusCode.OK, PublicProfileResponse(player.toDto(), stats.toDto()))
    }

    get("/api/rankings") {
        val limitParam = call.request.queryParameters["limit"]
        if (limitParam != null && limitParam.toIntOrNull() == null) {
            call.respondError(HttpStatusCode.BadRequest, "validation_error", "limit must be an integer")
            return@get
        }
        val limit = (limitParam?.toIntOrNull() ?: 50).coerceIn(1, 100)
        val rankings = services.players.rankingCandidates(limit).mapIndexed { index, candidate ->
            RankingEntryDto(
                rank = index + 1,
                username = candidate.username,
                displayName = candidate.displayName,
                avatarId = candidate.avatarId,
                games = candidate.games,
                wins = candidate.wins,
                losses = candidate.losses,
                winRate = StatsCalculator.roundRate(candidate.wins, candidate.games),
            )
        }
        call.respond(HttpStatusCode.OK, RankingsResponse(rankings))
    }
}