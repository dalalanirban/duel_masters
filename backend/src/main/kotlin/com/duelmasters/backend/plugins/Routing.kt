package com.duelmasters.backend.plugins

import com.duelmasters.backend.routes.authRoutes
import com.duelmasters.backend.routes.meRoutes
import com.duelmasters.backend.routes.publicRoutes
import com.duelmasters.backend.routes.pvpRoutes
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.pvp.PvpRoomStore
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.pingPeriod
import io.ktor.server.websocket.timeout
import kotlin.time.Duration.Companion.seconds

fun Application.configureSockets() {
    install(WebSockets) {
        pingPeriod = 15.seconds
        timeout = 15.seconds
        maxFrameSize = Long.MAX_VALUE
    }
}

fun Application.configureRouting(services: AppServices, rooms: PvpRoomStore) {
    routing {
        get("/health") {
            call.respondText("ok")
        }
        authRoutes(services)
        meRoutes(services)
        publicRoutes(services)
        pvpRoutes(services, rooms)
    }
}
