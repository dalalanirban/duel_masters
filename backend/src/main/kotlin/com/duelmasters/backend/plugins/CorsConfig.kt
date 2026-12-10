package com.duelmasters.backend.plugins

import com.duelmasters.backend.config.Env
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.cors.routing.CORS

/**
 * Origins allowed when [CORS_ALLOWED_ORIGINS] is unset or blank. Matches the
 * Vite dev server and common preview ports used by the web app.
 */
val DEFAULT_ALLOWED_ORIGINS = listOf(
    "http://localhost:3000",
    "http://localhost:5173",
    "http://localhost:4173",
)

/**
 * Parses the comma-separated [CORS_ALLOWED_ORIGINS] env value.
 * Entries are trimmed and blanks dropped; null/blank/all-blank falls back to
 * [DEFAULT_ALLOWED_ORIGINS].
 */
fun parseAllowedOrigins(raw: String?): List<String> {
    if (raw.isNullOrBlank()) return DEFAULT_ALLOWED_ORIGINS
    val parsed = raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }
    return parsed.ifEmpty { DEFAULT_ALLOWED_ORIGINS }
}

/**
 * Installs the CORS plugin for the profile API.
 *
 * The origin whitelist is matched by exact string equality against the full
 * `Origin` header (scheme + host + port). This is deliberately stricter than
 * host/port pattern matching: only origins configured verbatim in
 * [CORS_ALLOWED_ORIGINS] receive CORS headers, and `anyHost()` is never used.
 *
 * Credentials are intentionally NOT allowed — the API authenticates with
 * Bearer tokens in the `Authorization` header, not cookies.
 */
fun Application.configureCors(allowedOrigins: List<String>? = null) {
    val allowed = (allowedOrigins ?: parseAllowedOrigins(Env.get("CORS_ALLOWED_ORIGINS"))).toSet()
    install(CORS) {
        allowOrigins { origin -> origin in allowed }
        allowMethod(HttpMethod.Options)
        allowMethod(HttpMethod.Get)
        allowMethod(HttpMethod.Post)
        allowMethod(HttpMethod.Put)
        allowMethod(HttpMethod.Delete)
        allowHeader(HttpHeaders.Authorization)
        allowHeader(HttpHeaders.ContentType)
        maxAgeInSeconds = 86400
    }
}