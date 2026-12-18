package com.duelmasters.backend.routes

import com.duelmasters.backend.module
import com.duelmasters.backend.mail.NoOpEmailSender
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.security.OtpStore
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.store.InMemoryDeckStore
import com.duelmasters.backend.store.InMemoryDuelResultStore
import com.duelmasters.backend.store.InMemoryPlayerStore
import io.ktor.client.HttpClient
import io.ktor.client.request.post
import io.ktor.client.request.header
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class AuthResetTest {

    private fun services(): AppServices {
        val results = InMemoryDuelResultStore()
        return AppServices(
            InMemoryPlayerStore(results),
            results,
            InMemoryDeckStore(),
            JwtService("reset-test-secret".toByteArray()),
            NoOpEmailSender(),
            OtpStore(),
        )
    }

    @Test
    fun forgotPasswordFlowEndToEnd() = testApplication {
        val svc = services()
        application { module(svc) }

        // Register a player with a known email.
        val register = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"deb","password":"password123","email":"deb@example.com"}""")
        }
        assertEquals(HttpStatusCode.Created, register.status)
        val token = Json.parseToJsonElement(register.bodyAsText()).jsonObject["token"]!!.jsonPrimitive.content
        val userId = Json.parseToJsonElement(register.bodyAsText()).jsonObject["player"]!!.jsonObject["id"]!!.jsonPrimitive.content

        // Known email → 200 "sent" (generic).
        val forgot = client.post("/api/auth/forgot-password") {
            contentType(ContentType.Application.Json)
            setBody("""{"email":"DEB@example.com"}""")
        }
        assertEquals(HttpStatusCode.OK, forgot.status)
        assertEquals(
            true,
            Json.parseToJsonElement(forgot.bodyAsText()).jsonObject["sent"]!!.jsonPrimitive.content.toBoolean(),
        )

        // Unknown email → still 200 "sent" (no user enumeration).
        val forgotUnknown = client.post("/api/auth/forgot-password") {
            contentType(ContentType.Application.Json)
            setBody("""{"email":"ghost@example.com"}""")
        }
        assertEquals(HttpStatusCode.OK, forgotUnknown.status)
        assertEquals(
            true,
            Json.parseToJsonElement(forgotUnknown.bodyAsText()).jsonObject["sent"]!!.jsonPrimitive.content.toBoolean(),
        )

        // Malformed email → 400.
        val forgotBad = client.post("/api/auth/forgot-password") {
            contentType(ContentType.Application.Json)
            setBody("""{"email":"nope"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, forgotBad.status)
        assertEquals("validation_error", Json.parseToJsonElement(forgotBad.bodyAsText()).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content)

        // Wrong OTP → 400 without consuming a correct OTP.
        val wrongOtp = client.post("/api/auth/verify-otp") {
            contentType(ContentType.Application.Json)
            setBody("""{"userId":"$userId","otp":"000000"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, wrongOtp.status)
        assertEquals(
            "invalid_otp",
            Json.parseToJsonElement(wrongOtp.bodyAsText()).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content,
        )

        // Issue a correct OTP for this user, then verify it issues a reset token.
        val otp = svc.otpStore.issue(userId)
        val verify = client.post("/api/auth/verify-otp") {
            contentType(ContentType.Application.Json)
            setBody("""{"userId":"$userId","otp":"$otp"}""")
        }
        assertEquals(HttpStatusCode.OK, verify.status)
        val resetToken = Json.parseToJsonElement(verify.bodyAsText()).jsonObject["token"]!!.jsonPrimitive.content
        assertNotNull(resetToken)

        // The OTP is single-use: a repeat verify → 400.
        val verifyAgain = client.post("/api/auth/verify-otp") {
            contentType(ContentType.Application.Json)
            setBody("""{"userId":"$userId","otp":"$otp"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, verifyAgain.status)

        // Reset with the issued token rotates the hash; a subsequent login with the new password succeeds.
        val reset = client.post("/api/auth/reset-password") {
            header(HttpHeaders.Authorization, "Bearer $resetToken")
            contentType(ContentType.Application.Json)
            setBody("""{"newPassword":"brandnewpass123"}""")
        }
        assertEquals(HttpStatusCode.OK, reset.status)
        assertEquals(
            true,
            Json.parseToJsonElement(reset.bodyAsText()).jsonObject["ok"]!!.jsonPrimitive.content.toBoolean(),
        )

        val loginNew = client.post("/api/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"deb","password":"brandnewpass123"}""")
        }
        assertEquals(HttpStatusCode.OK, loginNew.status)
        assertNotNull(Json.parseToJsonElement(loginNew.bodyAsText()).jsonObject["token"])

        // Old (still-valid, unconsumed) login with the previous password fails.
        val loginOld = client.post("/api/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"deb","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, loginOld.status)

        // Weak password on reset → 400.
        val weakReset = client.post("/api/auth/reset-password") {
            header(HttpHeaders.Authorization, "Bearer $resetToken")
            contentType(ContentType.Application.Json)
            setBody("""{"newPassword":"short"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, weakReset.status)
        assertEquals(
            "validation_error",
            Json.parseToJsonElement(weakReset.bodyAsText()).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content,
        )

        // Bad/expired reset token → 401.
        val badTokenReset = client.post("/api/auth/reset-password") {
            header(HttpHeaders.Authorization, "Bearer not.a.jwt")
            contentType(ContentType.Application.Json)
            setBody("""{"newPassword":"brandnewpass456"}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, badTokenReset.status)
        assertEquals(
            "invalid_token",
            Json.parseToJsonElement(badTokenReset.bodyAsText()).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content,
        )
    }

    @Test
    fun expiredOtpRejects() = testApplication {
        val svc = AppServices(
            InMemoryPlayerStore(InMemoryDuelResultStore()),
            InMemoryDuelResultStore(),
            InMemoryDeckStore(),
            JwtService("reset-test-secret".toByteArray()),
            NoOpEmailSender(),
            OtpStore(validitySeconds = 1),
        )
        application { module(svc) }

        val register = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"deb","password":"password123","email":"deb@example.com"}""")
        }
        val userId = Json.parseToJsonElement(register.bodyAsText()).jsonObject["player"]!!.jsonObject["id"]!!.jsonPrimitive.content

        // Issue an OTP and advance the clock past the short TTL.
        val otp = (svc.otpStore as OtpStore).issue(userId)
        // No clock injection here, so we rely on the 1s TTL by sleeping.
        Thread.sleep(1500)

        val verify = client.post("/api/auth/verify-otp") {
            contentType(ContentType.Application.Json)
            setBody("""{"userId":"$userId","otp":"$otp"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, verify.status)
        assertEquals(
            "invalid_otp",
            Json.parseToJsonElement(verify.bodyAsText()).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content,
        )
    }
}
