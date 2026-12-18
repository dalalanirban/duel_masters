package com.duelmasters.backend.store

import com.duelmasters.backend.model.Player
import java.time.Instant

class DuplicateUsernameException : Exception("username already taken")

data class RankingCandidate(
    val username: String,
    val displayName: String,
    val avatarId: String,
    val games: Int,
    val wins: Int,
    val losses: Int,
    val createdAt: Instant,
)

interface PlayerStore {
    /** Throws [DuplicateUsernameException] when the lowercased username already exists.
     *  [email] defaults to "" (unset); supply a value at registration. */
    fun create(
        username: String,
        passwordHash: String,
        displayName: String,
        avatarId: String,
        email: String = "",
    ): Player

    /** Case-insensitive lookup; null when unknown. */
    fun findByUsername(username: String): Player?

    /** Case-insensitive lookup by stored email; null when unknown. */
    fun findByEmail(email: String): Player?

    fun findById(id: String): Player?

    /**
     * Returns the updated player, or null when the id is unknown.
     *
     * Partial-update semantics: a null/blank `favoriteCivilization` or
     * `favoriteCard` keeps the current value, matching the displayName/avatarId
     * rules in the route. An empty/blank `email` keeps the current value; a
     * non-blank email replaces it.
     */
    fun updateProfile(
        id: String,
        displayName: String,
        avatarId: String,
        favoriteCivilization: String?,
        favoriteCard: String?,
        email: String = "",
    ): Player?

    /**
     * Rotates the stored password hash for [id]. Returns the updated player, or
     * null when the id is unknown.
     */
    fun updatePassword(id: String, passwordHash: String): Player?

    /** Players with at least one result, ordered wins DESC, winRate DESC, createdAt ASC, truncated to [limit]. */
    fun rankingCandidates(limit: Int): List<RankingCandidate>
}