package com.duelmasters.backend.security

import com.duelmasters.backend.config.Env
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.security.SecureRandom

/** Default OTP length and TTL for [OtpStore]. */
private const val OTP_DIGITS = 6
private const val DEFAULT_VALIDITY_SECONDS: Int = 600

/**
 * In-memory, single-use OTP store. Ephemeral: entries live only in this
 * process and are lost on restart, which is acceptable for a dev preview.
 *
 * TTL and OTP length are configurable (defaults from `OTP_VALIDITY_SECONDS`
 * and `OTP_DIGITS` env vars) and the clock is injectable so tests can advance
 * time. Thread-safe via [ConcurrentHashMap].
 */
class OtpStore(
    private val validitySeconds: Long = Env.getInt("OTP_VALIDITY_SECONDS", DEFAULT_VALIDITY_SECONDS).toLong(),
    private val digits: Int = Env.getInt("OTP_DIGITS", OTP_DIGITS),
    private val now: () -> Instant = { Instant.now() },
) {
    private data class Entry(val otp: String, val expiresAt: Instant)

    private val entries = ConcurrentHashMap<String, Entry>()

    /**
     * Generates a new [digits]-digit OTP for [userId], replacing any prior entry
     * for that user. Returns the generated code.
     */
    fun issue(userId: String, digits: Int = this.digits): String {
        val otp = generate(digits)
        val expiresAt = now().plusSeconds(validitySeconds)
        entries[userId] = Entry(otp, expiresAt)
        return otp
    }

    /**
     * Verifies [otp] for [userId]: true only for a non-expired, matching,
     * unconsumed code. Consumes the OTP (deletes it) on success, so a repeat
     * call fails single-use. Returns false for a wrong, expired, or unknown OTP.
     */
    fun consume(userId: String, otp: String): Boolean {
        val entry = entries[userId] ?: return false
        if (entry.expiresAt <= now()) {
            entries.remove(userId)
            return false
        }
        if (otp != entry.otp) return false
        entries.remove(userId)
        return true
    }

    private fun generate(digits: Int): String {
        require(digits >= 1) { "OTP digits must be positive" }
        val builder = StringBuilder(digits)
        repeat(digits) { builder.append(SecureRandom().nextInt(10)) }
        return builder.toString()
    }
}
