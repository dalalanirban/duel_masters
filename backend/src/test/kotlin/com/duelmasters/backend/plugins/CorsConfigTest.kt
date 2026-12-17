package com.duelmasters.backend.plugins

import com.duelmasters.backend.module
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.mail.NoOpEmailSender
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.store.InMemoryDeckStore
import com.duelmasters.backend.store.InMemoryDuelResultStore
import com.duelmasters.backend.store.InMemoryPlayerStore
import com.duelmasters.backend.security.OtpStore
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.options
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CorsConfigTest {

    @Test
    fun nullEnvYieldsDefaults() {
        assertEquals(
            listOf("http://localhost:3000", "http://localhost:5173", "http://localhost:4173"),
            parseAllowedOrigins(null),
        )
    }

    @Test
    fun blankEnvYieldsDefaults() {
        assertEquals(
            listOf("http://localhost:3000", "http://localhost:5173", "http://localhost:4173"),
            parseAllowedOrigins("   "),
        )
    }

    @Test
    fun commaSeparatedListIsTrimmed() {
        assertEquals(
            listOf("http://a.com", "http://b.com"),
            parseAllowedOrigins("http://a.com, http://b.com"),
        )
    }

    @Test
    fun blankEntriesAreDropped() {
        assertEquals(listOf("http://a.com"), parseAllowedOrigins("http://a.com,, "))
    }

    @Test
    fun allBlankEntriesFallBackToDefaults() {
        assertEquals(
            listOf("http://localhost:3000", "http://localhost:5173", "http://localhost:4173"),
            parseAllowedOrigins(" , "),
        )
    }
}

class CorsIntegrationTest {

    private fun services(): AppServices {
        val results = InMemoryDuelResultStore()
        return AppServices(
            InMemoryPlayerStore(results),
            results,
            InMemoryDeckStore(),
            JwtService("cors-test-secret".toByteArray()),
            NoOpEmailSender(),
            OtpStore(),
        )
    }

    @Test
    fun preflightFromAllowedOriginGetsAllowOriginHeader() = testApplication {
        application {
            module(services(), corsAllowedOrigins = listOf("http://localhost:3000"))
        }
        val res = client.options("/api/auth/login") {
            header("Origin", "http://localhost:3000")
            header("Access-Control-Request-Method", "POST")
        }
        assertEquals("http://localhost:3000", res.headers["Access-Control-Allow-Origin"])
    }

    @Test
    fun disallowedOriginGetsNoAllowOriginHeader() = testApplication {
        application {
            module(services(), corsAllowedOrigins = listOf("http://localhost:3000"))
        }
        val res = client.options("/api/auth/login") {
            header("Origin", "http://evil.com")
            header("Access-Control-Request-Method", "POST")
        }
        assertNull(res.headers["Access-Control-Allow-Origin"])
    }

    @Test
    fun regularRequestFromAllowedOriginGetsAllowOriginHeader() = testApplication {
        application {
            module(services(), corsAllowedOrigins = listOf("http://localhost:3000"))
        }
        val res = client.get("/api/health") {
            header("Origin", "http://localhost:3000")
        }
        assertEquals("http://localhost:3000", res.headers["Access-Control-Allow-Origin"])
    }
}