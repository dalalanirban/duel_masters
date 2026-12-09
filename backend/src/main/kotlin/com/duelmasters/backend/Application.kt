package com.duelmasters.backend

import com.duelmasters.backend.config.ServerConfig
import com.duelmasters.backend.plugins.configureCors
import com.duelmasters.backend.plugins.configureRouting
import com.duelmasters.backend.plugins.configureSerialization
import com.duelmasters.backend.plugins.configureSockets
import com.duelmasters.backend.services.AppServices
import io.ktor.server.application.Application
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty

fun main() {
    embeddedServer(Netty, port = ServerConfig.port, host = ServerConfig.host) {
        module()
    }.start(wait = true)
}

/**
 * [services] is injectable so route tests can run against in-memory stores.
 * Production wiring (JDBC stores + JwtService.fromEnv) lands with the
 * database task; until then a null argument is a programming error.
 */
fun Application.module(services: AppServices? = null, corsAllowedOrigins: List<String>? = null) {
    val resolved = services ?: throw IllegalStateException(
        "AppServices is required — JDBC store wiring lands with the database task"
    )
    configureSerialization()
    configureSockets()
    configureCors(corsAllowedOrigins)
    configureRouting(resolved)
}
