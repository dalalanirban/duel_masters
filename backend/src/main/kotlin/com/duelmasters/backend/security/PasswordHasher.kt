package com.duelmasters.backend.security

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * PBKDF2-HMAC-SHA256 password hashing built on the JDK only (no external crypto deps).
 * Stored format: pbkdf2$sha256$<iterations>$<base64-salt>$<base64-hash>
 */
object PasswordHasher {

    private const val KEY_ALGORITHM = "PBKDF2WithHmacSHA256"
    private const val FORMAT_LABEL = "sha256"
    private const val SALT_BYTES = 16
    private const val KEY_BITS = 256

    /** OWASP-aligned default; overridable via the PBKDF2_ITERATIONS env var at the call site. */
    const val DEFAULT_ITERATIONS = 310_000

    fun hash(password: String, iterations: Int = DEFAULT_ITERATIONS): String {
        val salt = ByteArray(SALT_BYTES)
        SecureRandom().nextBytes(salt)
        val derived = derive(password, salt, iterations)
        val encoder = Base64.getEncoder()
        return listOf(
            "pbkdf2",
            FORMAT_LABEL,
            iterations.toString(),
            encoder.encodeToString(salt),
            encoder.encodeToString(derived)
        ).joinToString("$")
    }

    fun verify(password: String, stored: String): Boolean {
        return try {
            val parts = stored.split("$")
            if (parts.size != 5) return false
            if (parts[0] != "pbkdf2" || parts[1] != FORMAT_LABEL) return false
            val iterations = parts[2].toInt()
            val salt = Base64.getDecoder().decode(parts[3])
            val expected = Base64.getDecoder().decode(parts[4])
            val actual = derive(password, salt, iterations)
            MessageDigest.isEqual(expected, actual)
        } catch (_: Exception) {
            false
        }
    }

    private fun derive(password: String, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), salt, iterations, KEY_BITS)
        return SecretKeyFactory.getInstance(KEY_ALGORITHM).generateSecret(spec).encoded
    }
}