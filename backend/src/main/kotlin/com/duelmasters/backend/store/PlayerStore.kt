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
    /** Throws [DuplicateUsernameException] when the lowercased username already exists. */
    fun create(username: String, passwordHash: String, displayName: String, avatarId: String): Player

    /** Case-insensitive lookup; null when unknown. */
    fun findByUsername(username: String): Player?

    fun findById(id: String): Player?

    /** Returns the updated player, or null when the id is unknown. */
    fun updateProfile(id: String, displayName: String, avatarId: String): Player?

    /** Players with at least one result, ordered wins DESC, winRate DESC, createdAt ASC, truncated to [limit]. */
    fun rankingCandidates(limit: Int): List<RankingCandidate>
}