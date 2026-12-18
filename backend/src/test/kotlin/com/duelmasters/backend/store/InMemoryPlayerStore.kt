package com.duelmasters.backend.store

import com.duelmasters.backend.model.Player
import com.duelmasters.backend.stats.StatsCalculator
import java.time.Instant
import java.util.UUID

/**
 * Test-only in-memory [PlayerStore]. Rankings read through the injected
 * [DuelResultStore] so ordering can never diverge from the stats the API shows.
 */
class InMemoryPlayerStore(
    private val duelResults: DuelResultStore = InMemoryDuelResultStore(),
) : PlayerStore {

    private val players = mutableListOf<Player>()

    override fun create(
        username: String,
        passwordHash: String,
        displayName: String,
        avatarId: String,
        email: String,
    ): Player {
        val normalized = username.trim().lowercase()
        if (players.any { it.username == normalized }) throw DuplicateUsernameException()
        val player = Player(
            id = UUID.randomUUID().toString(),
            username = normalized,
            displayName = displayName,
            avatarId = avatarId,
            createdAt = Instant.now(),
            passwordHash = passwordHash,
            email = email,
        )
        players += player
        return player
    }

    override fun findByUsername(username: String): Player? {
        val normalized = username.trim().lowercase()
        return players.firstOrNull { it.username == normalized }
    }

    override fun findByEmail(email: String): Player? {
        val normalized = email.trim().lowercase()
        return players.firstOrNull { it.email.trim().lowercase() == normalized }
    }

    override fun findById(id: String): Player? = players.firstOrNull { it.id == id }

    override fun updateProfile(
        id: String,
        displayName: String,
        avatarId: String,
        favoriteCivilization: String?,
        favoriteCard: String?,
        email: String,
    ): Player? {
        val index = players.indexOfFirst { it.id == id }
        if (index < 0) return null
        val updated = players[index].copy(
            displayName = displayName,
            avatarId = avatarId,
            favoriteCivilization = favoriteCivilization,
            favoriteCard = favoriteCard,
            // Partial-update: blank email keeps the current value.
            email = if (email.isBlank()) players[index].email else email,
        )
        players[index] = updated
        return updated
    }

    override fun updatePassword(id: String, passwordHash: String): Player? {
        val index = players.indexOfFirst { it.id == id }
        if (index < 0) return null
        val updated = players[index].copy(passwordHash = passwordHash)
        players[index] = updated
        return updated
    }

    override fun rankingCandidates(limit: Int): List<RankingCandidate> =
        players.mapNotNull { player ->
            val results = duelResults.allForPlayer(player.id)
            if (results.isEmpty()) return@mapNotNull null
            val stats = StatsCalculator.compute(results)
            RankingCandidate(
                username = player.username,
                displayName = player.displayName,
                avatarId = player.avatarId,
                games = stats.games,
                wins = stats.wins,
                losses = stats.losses,
                createdAt = player.createdAt,
            )
        }
            .sortedWith(
                compareByDescending<RankingCandidate> { it.wins }
                    .thenByDescending { StatsCalculator.roundRate(it.wins, it.games) }
                    .thenBy { it.createdAt },
            )
            .take(limit)
}