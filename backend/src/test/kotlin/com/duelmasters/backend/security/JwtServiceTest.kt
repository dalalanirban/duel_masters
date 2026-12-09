package com.duelmasters.backend.security

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class JwtServiceTest {

    private val svc = JwtService("test-secret-bytes".toByteArray())

    @Test
    fun issueThenVerifyRoundTrips() {
        val token = svc.issue("player-1", "deb")
        assertEquals(3, token.split(".").size, "JWT must have three dot-separated parts")
        val principal = svc.verify(token)
        assertEquals(JwtPrincipal("player-1", "deb"), principal)
    }

    @Test
    fun verifyRejectsTamperedSignature() {
        val token = svc.issue("player-1", "deb")
        val parts = token.split(".")
        val bad = parts[0] + "." + parts[1] + ".AAAA" + parts[2].substring(4)
        assertNull(svc.verify(bad))
        assertNull(svc.verify("$token x"))
        assertNull(svc.verify(token.replace(".", "x")))
    }

    @Test
    fun verifyRejectsForeignSecret() {
        val other = JwtService("other-secret-bytes".toByteArray())
        assertNull(other.verify(svc.issue("player-1", "deb")))
    }

    @Test
    fun verifyRejectsExpiredToken() {
        val expired = JwtService("test-secret-bytes".toByteArray(), validitySeconds = -1)
        val token = expired.issue("player-1", "deb")
        assertNull(svc.verify(token), "expired token must not verify even with the right secret")
    }

    @Test
    fun verifyRejectsGarbage() {
        assertNull(svc.verify(""))
        assertNull(svc.verify("not.a.token"))
        assertNull(svc.verify("a.b"))
        assertNull(svc.verify("...."))
    }

    @Test
    fun fromEnvProducesWorkingService() {
        val a = JwtService.fromEnv()
        assertNotNull(a.verify(a.issue("x", "y")))
    }
}