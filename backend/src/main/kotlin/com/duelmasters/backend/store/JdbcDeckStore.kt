package com.duelmasters.backend.store

import com.duelmasters.backend.model.Deck
import java.sql.Connection
import java.sql.ResultSet
import java.time.Instant
import java.util.UUID

private const val DECK_COLUMNS = "id, player_id, name, data, updated_at"

private fun ResultSet.deck(): Deck = Deck(
    id = getString("id"),
    playerId = getString("player_id"),
    name = getString("name"),
    data = getString("data"),
    updatedAt = getTimestamp("updated_at").toInstant(),
)

class JdbcDeckStore(
    private val connectionProvider: () -> Connection,
) : DeckStore {

    override fun save(playerId: String, name: String, data: String): Deck {
        val now = Instant.now()
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                INSERT INTO decks (id, player_id, name, data, updated_at)
                VALUES (?, ?, ?, ?::jsonb, ?)
                ON CONFLICT (player_id, name)
                DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, UUID.randomUUID().toString())
                statement.setString(2, playerId)
                statement.setString(3, name)
                statement.setString(4, data)
                statement.setString(5, now.toString())
                statement.executeUpdate()
            }
        }
        return Deck(id = "", playerId = playerId, name = name, data = data, updatedAt = now)
    }

    override fun list(playerId: String): List<Deck> =
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                SELECT $DECK_COLUMNS FROM decks
                WHERE player_id = ?::uuid
                ORDER BY updated_at DESC
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, playerId)
                statement.executeQuery().use { rows ->
                    val decks = mutableListOf<Deck>()
                    while (rows.next()) decks += rows.deck()
                    return decks
                }
            }
        }

    override fun delete(playerId: String, id: String): Boolean =
        connectionProvider().use { connection ->
            connection.prepareStatement(
                "DELETE FROM decks WHERE id = ?::uuid AND player_id = ?::uuid"
            ).use { statement ->
                statement.setString(1, id)
                statement.setString(2, playerId)
                statement.executeUpdate() > 0
            }
        }
}
