package com.duelmasters.backend.store

import com.duelmasters.backend.model.Player
import org.postgresql.util.PSQLException
import java.sql.Connection
import java.sql.ResultSet

private const val SQL_STATE_UNIQUE_VIOLATION = "23505"

/**
 * JDBC implementation of [PlayerStore] over the shared Hikari pool (raw JDBC, no ORM).
 *
 * Mirrors the test double [com.duelmasters.backend.store.InMemoryPlayerStore], which is
 * the behaviour contract verified by the route tests: usernames are stored lowercased,
 * lookups are case-insensitive, and rankings order by wins DESC, win rate DESC,
 * createdAt ASC.
 *
 * NOTE: cannot be exercised against a real database in this environment (no local
 * PostgreSQL); verified by compilation and SQL review.
 */
class JdbcPlayerStore(private val connectionProvider: () -> Connection) : PlayerStore {

    override fun create(
        username: String,
        passwordHash: String,
        displayName: String,
        avatarId: String,
        email: String,
    ): Player {
        val normalized = username.trim().lowercase()
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                INSERT INTO players (username, password_hash, display_name, avatar_id, email)
                VALUES (?, ?, ?, ?, ?)
                RETURNING id, created_at
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, normalized)
                statement.setString(2, passwordHash)
                statement.setString(3, displayName)
                statement.setString(4, avatarId)
                statement.setString(5, email)
                try {
                    statement.executeQuery().use { rows ->
                        if (!rows.next()) throw IllegalStateException("players INSERT ... RETURNING produced no row")
                        return Player(
                            id = rows.getString("id"),
                            username = normalized,
                            displayName = displayName,
                            avatarId = avatarId,
                            createdAt = rows.getTimestamp("created_at").toInstant(),
                            passwordHash = passwordHash,
                            favoriteCivilization = null,
                            favoriteCard = null,
                            email = email,
                        )
                    }
                } catch (e: PSQLException) {
                    if (e.sqlState == SQL_STATE_UNIQUE_VIOLATION) throw DuplicateUsernameException()
                    throw e
                }
            }
        }
    }

    override fun findByUsername(username: String): Player? {
        val normalized = username.trim().lowercase()
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                SELECT ${PLAYER_COLUMNS}
                FROM players
                WHERE LOWER(username) = LOWER(?)
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, normalized)
                statement.executeQuery().use { rows ->
                    return if (rows.next()) rows.toPlayer() else null
                }
            }
        }
    }

    override fun findByEmail(email: String): Player? {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                SELECT $PLAYER_COLUMNS
                FROM players
                WHERE LOWER(email) = LOWER(?)
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, email)
                statement.executeQuery().use { rows ->
                    return if (rows.next()) rows.toPlayer() else null
                }
            }
        }
    }

    override fun findById(id: String): Player? {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                SELECT $PLAYER_COLUMNS
                FROM players
                WHERE id = ?::uuid
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, id)
                statement.executeQuery().use { rows ->
                    return if (rows.next()) rows.toPlayer() else null
                }
            }
        }
    }

    override fun updateProfile(
        id: String,
        displayName: String,
        avatarId: String,
        favoriteCivilization: String?,
        favoriteCard: String?,
        email: String,
    ): Player? {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                UPDATE players
                SET display_name = ?, avatar_id = ?,
                    favorite_civilization = COALESCE(NULLIF(TRIM(?)::text, ''), favorite_civilization),
                    favorite_card = COALESCE(NULLIF(TRIM(?)::text, ''), favorite_card),
                    email = COALESCE(NULLIF(TRIM(?)::text, ''), email),
                    updated_at = NOW()
                WHERE id = ?::uuid
                RETURNING $PLAYER_COLUMNS
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, displayName)
                statement.setString(2, avatarId)
                statement.setString(3, favoriteCivilization)
                statement.setString(4, favoriteCard)
                statement.setString(5, email)
                statement.setString(6, id)
                statement.executeQuery().use { rows ->
                    return if (rows.next()) rows.toPlayer() else null
                }
            }
        }
    }

    override fun updatePassword(id: String, passwordHash: String): Player? {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                UPDATE players
                SET password_hash = ?, updated_at = NOW()
                WHERE id = ?::uuid
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, passwordHash)
                statement.setString(2, id)
                statement.executeUpdate()
                return Player(
                    id = id,
                    username = "",
                    displayName = "",
                    avatarId = "",
                    createdAt = java.time.Instant.EPOCH,
                    passwordHash = passwordHash,
                )
            }
        }
    }

    override fun rankingCandidates(limit: Int): List<RankingCandidate> {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                SELECT p.username, p.display_name, p.avatar_id, p.created_at,
                       COUNT(r.id) AS games,
                       COUNT(r.id) FILTER (WHERE r.result = 'win') AS wins
                FROM players p
                JOIN duel_results r ON r.player_id = p.id
                GROUP BY p.id, p.username, p.display_name, p.avatar_id, p.created_at
                ORDER BY wins DESC,
                         (COUNT(r.id) FILTER (WHERE r.result = 'win'))::float / COUNT(r.id) DESC,
                         p.created_at ASC
                LIMIT ?
                """.trimIndent()
            ).use { statement ->
                statement.setInt(1, limit)
                statement.executeQuery().use { rows ->
                    val candidates = mutableListOf<RankingCandidate>()
                    while (rows.next()) {
                        val games = rows.getInt("games")
                        val wins = rows.getInt("wins")
                        candidates += RankingCandidate(
                            username = rows.getString("username"),
                            displayName = rows.getString("display_name") ?: rows.getString("username"),
                            avatarId = rows.getString("avatar_id"),
                            games = games,
                            wins = wins,
                            losses = games - wins,
                            createdAt = rows.getTimestamp("created_at").toInstant(),
                        )
                    }
                    return candidates
                }
            }
        }
    }

    private fun ResultSet.toPlayer(): Player = Player(
        id = getString("id"),
        username = getString("username"),
        // Legacy V1 rows may predate the display_name column; fall back to the username,
        // which is exactly what Validation.displayName would have produced.
        displayName = getString("display_name") ?: getString("username"),
        avatarId = getString("avatar_id"),
        createdAt = getTimestamp("created_at").toInstant(),
        passwordHash = getString("password_hash"),
        favoriteCivilization = getString("favorite_civilization"),
        favoriteCard = getString("favorite_card"),
        email = getString("email").orEmpty(),
    )

    private companion object {
        const val PLAYER_COLUMNS =
            "id, username, display_name, avatar_id, created_at, password_hash, favorite_civilization, favorite_card, email"
    }
}