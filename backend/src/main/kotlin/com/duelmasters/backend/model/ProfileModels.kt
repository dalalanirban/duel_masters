package com.duelmasters.backend.model

import kotlinx.serialization.Serializable
import java.time.Instant

// ---------------------------------------------------------------------------
// Domain models
// ---------------------------------------------------------------------------

data class Player(
    val id: String,
    val username: String,
    val displayName: String,
    val avatarId: String,
    val createdAt: Instant,
    val passwordHash: String?,
    /** Player's explicit, editable favorite civilization choice (nullable). */
    val favoriteCivilization: String? = null,
    /** Player's explicit, editable favorite card choice (free text, nullable). */
    val favoriteCard: String? = null,
    /** Player's email address, captured at registration and editable via the profile form.
     *  Non-null; empty string means "unset". */
    val email: String = "",
)

data class DuelResultRecord(
    val id: String,
    val playerId: String,
    val result: String,
    val playerDeckName: String,
    val opponentDeckName: String,
    val primaryCivilization: String?,
    val turns: Int,
    val playerShieldsLeft: Int,
    val opponentShieldsLeft: Int,
    val createdAt: Instant,
)

data class ProfileStats(
    val games: Int,
    val wins: Int,
    val losses: Int,
    val winRate: Double,
    val favoriteCivilization: String?,
    val currentStreak: Int,
    /** Favourite deck (most played), auto-calculated from match history. */
    val favoriteDeck: String? = null,
)

data class Deck(
    val id: String,
    val playerId: String,
    val name: String,
    val data: String,
    val updatedAt: Instant,
)

// ---------------------------------------------------------------------------
// Wire DTOs (all JSON-facing; createdAt is an ISO-8601 string)
// ---------------------------------------------------------------------------

@Serializable
data class PlayerDto(
    val id: String,
    val username: String,
    val displayName: String,
    val avatarId: String,
    val createdAt: String,
    /** Player's explicit, editable favorite card choice (free text, nullable). */
    val favoriteCard: String? = null,
    /** Player's email address. Empty string means "unset". */
    val email: String = "",
)

@Serializable
data class StatsDto(
    val games: Int,
    val wins: Int,
    val losses: Int,
    val winRate: Double,
    val favoriteCivilization: String?,
    val currentStreak: Int,
    val favoriteDeck: String? = null,
)

@Serializable
data class MatchDto(
    val id: String,
    val result: String,
    val playerDeckName: String,
    val opponentDeckName: String,
    val primaryCivilization: String?,
    val turns: Int,
    val playerShieldsLeft: Int,
    val opponentShieldsLeft: Int,
    val createdAt: String,
)

@Serializable
data class RankingEntryDto(
    val rank: Int,
    val username: String,
    val displayName: String,
    val avatarId: String,
    val games: Int,
    val wins: Int,
    val losses: Int,
    val winRate: Double,
)

@Serializable
data class RegisterRequest(
    val username: String,
    val password: String,
    val displayName: String? = null,
    val avatarId: String? = null,
    val email: String = "",
)

@Serializable
data class LoginRequest(
    val username: String,
    val password: String,
)

@Serializable
data class AuthResponse(
    val token: String,
    val player: PlayerDto,
)

@Serializable
data class MeResponse(
    val player: PlayerDto,
    val stats: StatsDto,
)

@Serializable
data class UpdatePasswordRequest(
    val currentPassword: String? = null,
    val newPassword: String,
)

@Serializable
data class UpdateProfileRequest(
    val displayName: String? = null,
    val avatarId: String? = null,
    val favoriteCivilization: String? = null,
    val favoriteCard: String? = null,
    val email: String? = null,
)

@Serializable
data class RecordMatchRequest(
    val result: String,
    val playerDeckName: String = "",
    val opponentDeckName: String = "",
    val turns: Int = 0,
    val playerShieldsLeft: Int = 0,
    val opponentShieldsLeft: Int = 0,
    val primaryCivilization: String? = null,
)

@Serializable
data class MatchListResponse(
    val matches: List<MatchDto>,
    val total: Int,
)

@Serializable
data class DeckListResponse(
    val decks: List<DeckDto>,
)

@Serializable
data class DeckRequest(
    val name: String,
    val data: String,
)

@Serializable
data class DeckDto(
    val id: String,
    val name: String,
    val data: String,
    val updatedAt: String,
)

@Serializable
data class PublicProfileResponse(
    val player: PlayerDto,
    val stats: StatsDto,
)

@Serializable
data class RankingsResponse(
    val rankings: List<RankingEntryDto>,
)

@Serializable
data class ErrorBody(
    val code: String,
    val message: String,
)

@Serializable
data class ErrorResponse(
    val error: ErrorBody,
)

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

fun Player.toDto(): PlayerDto = PlayerDto(
    id = id,
    username = username,
    displayName = displayName,
    avatarId = avatarId,
    createdAt = createdAt.toString(),
    favoriteCard = favoriteCard,
    email = email,
)

fun DuelResultRecord.toDto(): MatchDto = MatchDto(
    id = id,
    result = result,
    playerDeckName = playerDeckName,
    opponentDeckName = opponentDeckName,
    primaryCivilization = primaryCivilization,
    turns = turns,
    playerShieldsLeft = playerShieldsLeft,
    opponentShieldsLeft = opponentShieldsLeft,
    createdAt = createdAt.toString(),
)

fun Deck.toDto(): DeckDto = DeckDto(
    id = id,
    name = name,
    data = data,
    updatedAt = updatedAt.toString(),
)

fun ProfileStats.toDto(): StatsDto = StatsDto(
    games = games,
    wins = wins,
    losses = losses,
    winRate = winRate,
    favoriteCivilization = favoriteCivilization,
    currentStreak = currentStreak,
    favoriteDeck = favoriteDeck,
)