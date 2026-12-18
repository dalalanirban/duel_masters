package com.duelmasters.backend

import com.duelmasters.backend.config.DatabaseFactory
import com.duelmasters.backend.config.ServerConfig
import com.duelmasters.backend.mail.SmtpEmailSender
import com.duelmasters.backend.plugins.configureCors
import com.duelmasters.backend.plugins.configureRouting
import com.duelmasters.backend.plugins.configureSerialization
import com.duelmasters.backend.plugins.configureSockets
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.security.OtpStore
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.store.JdbcDeckStore
import com.duelmasters.backend.store.JdbcDuelResultStore
import com.duelmasters.backend.store.JdbcPlayerStore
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
 * When null (production), the module initializes the database (Flyway migrations
 * run via [DatabaseFactory.init]) and wires JDBC stores plus an env-configured
 * [JwtService].
 */
fun Application.module(services: AppServices? = null, corsAllowedOrigins: List<String>? = null) {
    val resolved = services ?: run {
        DatabaseFactory.init()
        AppServices(
            players = JdbcPlayerStore(DatabaseFactory::connection),
            results = JdbcDuelResultStore(DatabaseFactory::connection),
            decks = JdbcDeckStore(DatabaseFactory::connection),
            jwt = JwtService.fromEnv(),
            emailSender = SmtpEmailSender(),
            otpStore = OtpStore(),
        )
    }
    configureSerialization()
    configureSockets()
    configureCors(corsAllowedOrigins)
    configureRouting(resolved)
}
