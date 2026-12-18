package com.duelmasters.backend.security

import com.duelmasters.backend.config.Env
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class OtpStoreTest {

    @Test
    fun issueReturnsSixDigitCode() {
        val store = OtpStore(digits = 6, now = { Instant.parse("2026-12-17T20:00:00Z") })
        val otp = store.issue("player-1")
        assertTrue(otp.length == 6 && otp.all { it.isDigit() }, "OTP should be 6 digits: $otp")
    }

    @Test
    fun consumeAcceptsFreshOtpAndRejectsRepeat() {
        val now = java.util.concurrent.atomic.AtomicLong(0)
        val base = Instant.parse("2026-12-17T20:00:00Z")
        val store = OtpStore(
            validitySeconds = 600,
            digits = 6,
            now = { base.plusSeconds(now.getAndIncrement()) },
        )
        val otp = store.issue("player-1")

        assertTrue(store.consume("player-1", otp), "first consume should succeed")
        assertFalse(store.consume("player-1", otp), "second use should fail single-use")
    }

    @Test
    fun consumeRejectsWrongOtp() {
        val store = OtpStore(digits = 6, now = { Instant.parse("2026-12-17T20:00:00Z") })
        store.issue("player-1")
        assertFalse(store.consume("player-1", "000000"), "wrong OTP must fail")
    }

    @Test
    fun consumeRejectsExpiredOtp() {
        val now = java.util.concurrent.atomic.AtomicLong(0)
        val base = Instant.parse("2026-12-17T20:00:00Z")
        val store = OtpStore(
            validitySeconds = 600,
            digits = 6,
            now = { base.plusSeconds(now.getAndIncrement()) },
        )
        val otp = store.issue("player-1")

        // Advance 601s past the 600s TTL.
        while (now.get() < 601) {
            now.incrementAndGet()
        }
        assertFalse(store.consume("player-1", otp), "expired OTP must fail")
    }

    @Test
    fun issueReplacesPriorEntry() {
        val store = OtpStore(digits = 6, now = { Instant.parse("2026-12-17T20:00:00Z") })
        val first = store.issue("player-1")
        val second = store.issue("player-1")
        assertTrue(first != second, "re-issue should rotate the code: $first vs $second")
    }
}
