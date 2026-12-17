package com.duelmasters.backend.security

import com.duelmasters.backend.config.Env
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.slf4j.LoggerFactory
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

data class JwtPrincipal(val playerId: String, val username: String)

@Serializable
private data class Claims(val sub: String, val usr: String, val iat: Long, val exp: Long)

/**
 * Minimal HS256 JWT issuer/verifier using only JDK crypto (javax.crypto.Mac).
 * Tokens carry sub (player id), usr (username), iat and exp (iat + 7 days by default).
 */
class JwtService(
    private val secret: ByteArray,
    private val validitySeconds: Long = DEFAULT_VALIDITY_SECONDS
) {

    companion object {
        const val DEFAULT_VALIDITY_SECONDS = 7L * 24 * 60 * 60
        /** Short-lived reset token lifetime (proposed 15 min). */
        const val RESET_TOKEN_SECONDS = 15L * 60
        private const val HEADER = """{"alg":"HS256","typ":"JWT"}"""
        private val logger = LoggerFactory.getLogger(JwtService::class.java)

        fun fromEnv(): JwtService {
            val raw = Env.get("JWT_SECRET")
            if (!raw.isNullOrBlank()) {
                return JwtService(raw.toByteArray(Charsets.UTF_8))
            }
            logger.warn(
                "JWT_SECRET is not set — generating a random secret for this boot. " +
                    "Issued tokens will not survive restarts. Set JWT_SECRET in production."
            )
            val random = ByteArray(32)
            SecureRandom().nextBytes(random)
            return JwtService(random)
        }
    }

    private val json = Json { encodeDefaults = true }
    private val encoder = Base64.getUrlEncoder().withoutPadding()
    private val decoder = Base64.getUrlDecoder()

    fun issue(playerId: String, username: String): String {
        val now = Instant.now().epochSecond
        val claims = Claims(playerId, username, now, now + validitySeconds)
        val payload = json.encodeToString(Claims.serializer(), claims)
        val signingInput = encoder.encodeToString(HEADER.toByteArray(Charsets.UTF_8)) +
            "." + encoder.encodeToString(payload.toByteArray(Charsets.UTF_8))
        return signingInput + "." + encoder.encodeToString(sign(signingInput))
    }

    /** Issues a short-lived reset token bound to [playerId]. */
    fun resetToken(playerId: String, username: String): String =
        JwtService(secret, RESET_TOKEN_SECONDS).issue(playerId, username)

    fun verify(token: String): JwtPrincipal? {
        return try {
            val parts = token.split(".")
            if (parts.size != 3) return null
            val signingInput = parts[0] + "." + parts[1]
            val expected = sign(signingInput)
            val actual = decoder.decode(parts[2])
            if (!MessageDigest.isEqual(expected, actual)) return null
            val claims = json.decodeFromString(
                Claims.serializer(),
                String(decoder.decode(parts[1]), Charsets.UTF_8)
            )
            if (claims.exp <= Instant.now().epochSecond) return null
            if (claims.sub.isBlank() || claims.usr.isBlank()) return null
            JwtPrincipal(claims.sub, claims.usr)
        } catch (_: Exception) {
            null
        }
    }

    private fun sign(data: String): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret, "HmacSHA256"))
        return mac.doFinal(data.toByteArray(Charsets.UTF_8))
    }
}