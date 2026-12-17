package com.duelmasters.backend.security

class ValidationException(message: String) : IllegalArgumentException(message)

/**
 * Input validation for profile requests. Every rule throws [ValidationException]
 * with a user-presentable message; routes map that to HTTP 400.
 */
object Validation {

    val AVATAR_IDS: Set<String> = linkedSetOf(
        "duelist", "fire", "water", "nature", "light", "darkness", "crown"
    )

    private val USERNAME_REGEX = Regex("^[A-Za-z0-9_]{3,32}$")

    /** Case-insensitive RFC-5322-ish single-address check. */
    private val EMAIL_REGEX =
        Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$", RegexOption.IGNORE_CASE)

    /** Validates and normalizes to the lowercase storage form. */
    fun username(raw: String): String {
        val candidate = raw.trim()
        if (!USERNAME_REGEX.matches(candidate)) {
            throw ValidationException("Username must be 3-32 characters using letters, numbers, or underscores")
        }
        return candidate.lowercase()
    }

    fun password(raw: String): String {
        if (raw.length < 8 || raw.length > 128) {
            throw ValidationException("Password must be between 8 and 128 characters")
        }
        return raw
    }

    /** Trimmed 1-32 chars; falls back to the username when null or blank. */
    fun displayName(raw: String?, username: String): String {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return username
        if (trimmed.length > 32) {
            throw ValidationException("Display name must be at most 32 characters")
        }
        return trimmed
    }

    /** Defaults to "duelist"; must be one of [AVATAR_IDS]. */
    fun avatarId(raw: String?): String {
        val value = raw?.trim().orEmpty()
        if (value.isEmpty()) return "duelist"
        if (value !in AVATAR_IDS) {
            throw ValidationException("Unknown avatar: $value")
        }
        return value
    }

    fun matchResult(raw: String): String {
        if (raw != "win" && raw != "loss") {
            throw ValidationException("Result must be 'win' or 'loss'")
        }
        return raw
    }

    /** Trimmed 1-64 chars; required. */
    fun deckName(raw: String?): String {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            throw ValidationException("Deck name is required")
        }
        if (trimmed.length > 64) {
            throw ValidationException("Deck name must be at most 64 characters")
        }
        return trimmed
    }

    /**
     * Validates and trims an email address. Required at registration. An empty
     * string is treated as "unset" (returns ""), matching the column default; a
     * supplied value must be a well-formed email.
     */
    fun email(raw: String?): String {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return ""
        if (!EMAIL_REGEX.matches(trimmed)) {
            throw ValidationException("Enter a valid email address")
        }
        return trimmed
    }
}