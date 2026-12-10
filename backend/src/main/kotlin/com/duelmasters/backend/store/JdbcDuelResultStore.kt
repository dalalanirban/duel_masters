package com.duelmasters.backend.store

import com.duelmasters.backend.model.DuelResultRecord
import org.postgresql.util.PSQLException
import java.sql.Connection
import java.sql.Timestamp
import java.sql.Types

private const val SQL_STATE_INVALID_UUID_TEXT = "22P02"

private const val RESULT_COLUMNS =
    "id, player_id, result, player_deck_name, opponent_deck_name, primary_civilization, " +
        "turns, player_shields_left, opponent_shields_left, created_at"

/**
 * JDBC implementation of [DuelResultStore] over the shared Hikari pool (raw JDBC, no ORM).
 *
 * Mirrors [com.duelmasters.backend.store.InMemoryDuelResultStore]: lists are always
 * ordered createdAt DESC, and delete only succeeds when the row belongs to the player.
 *
 * NOTE: cannot be exercised against a real database in this environment (no local
 * PostgreSQL); verified by compilation and SQL review.
 */
class JdbcDuelResultStore(private val connectionProvider: () -> Connection) : DuelResultStore {

    override fun add(record: DuelResultRecord): DuelResultRecord {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                """
                INSERT INTO duel_results ($RESULT_COLUMNS)
                VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?, ?, ?, ?)
                """.trimIndent()
            ).use { statement ->
                statement.setString(1, record.id)
                statement.setString(2, record.playerId)
                statement.setString(3, record.result)
                statement.setString(4, record.playerDeckName)
                statement.setString(5, record.opponentDeckName)
                if (record.primaryCivilization == null) {
                    statement.setNull(6, Types.VARCHAR)
                } else {
                    statement.setString(6, record.primaryCivilization)
                }
                statement.setInt(7, record.turns)
                statement.setInt(8, record.playerShieldsLeft)
                statement.setInt(9, record.opponentShieldsLeft)
                statement.setTimestamp(10, Timestamp.from(record.createdAt))
                statement.executeUpdate()
            }
        }
        // The caller built the full record (id + createdAt included), so echo it back
        // unchanged — same contract as the in-memory store.
        return record
    }

    override fun allForPlayer(playerId: String): List<DuelResultRecord> =
        query(playerId, null, null)

    override fun listForPlayer(playerId: String, limit: Int, offset: Int): List<DuelResultRecord> =
        query(playerId, limit, offset)

    override fun countForPlayer(playerId: String): Int {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                "SELECT COUNT(*) FROM duel_results WHERE player_id = ?::uuid"
            ).use { statement ->
                statement.setString(1, playerId)
                statement.executeQuery().use { rows ->
                    return if (rows.next()) rows.getInt(1) else 0
                }
            }
        }
    }

    override fun delete(id: String, playerId: String): Boolean {
        connectionProvider().use { connection ->
            connection.prepareStatement(
                "DELETE FROM duel_results WHERE id = ?::uuid AND player_id = ?::uuid"
            ).use { statement ->
                statement.setString(1, id)
                statement.setString(2, playerId)
                try {
                    return statement.executeUpdate() > 0
                } catch (e: PSQLException) {
                    // The id comes from a URL path segment; a malformed UUID must behave
                    // like "unknown match" (404), not a server error.
                    if (e.sqlState == SQL_STATE_INVALID_UUID_TEXT) return false
                    throw e
                }
            }
        }
    }

    private fun query(playerId: String, limit: Int?, offset: Int?): List<DuelResultRecord> {
        val sql = buildString {
            append("SELECT ").append(RESULT_COLUMNS)
            append(" FROM duel_results WHERE player_id = ?::uuid")
            append(" ORDER BY created_at DESC")
            if (limit != null) append(" LIMIT ?")
            if (offset != null) append(" OFFSET ?")
        }
        connectionProvider().use { connection ->
            connection.prepareStatement(sql).use { statement ->
                var index = 1
                statement.setString(index++, playerId)
                if (limit != null) statement.setInt(index++, limit)
                if (offset != null) statement.setInt(index, offset)
                statement.executeQuery().use { rows ->
                    val results = mutableListOf<DuelResultRecord>()
                    while (rows.next()) {
                        results += DuelResultRecord(
                            id = rows.getString("id"),
                            playerId = rows.getString("player_id"),
                            result = rows.getString("result"),
                            playerDeckName = rows.getString("player_deck_name"),
                            opponentDeckName = rows.getString("opponent_deck_name"),
                            primaryCivilization = rows.getString("primary_civilization"),
                            turns = rows.getInt("turns"),
                            playerShieldsLeft = rows.getInt("player_shields_left"),
                            opponentShieldsLeft = rows.getInt("opponent_shields_left"),
                            createdAt = rows.getTimestamp("created_at").toInstant(),
                        )
                    }
                    return results
                }
            }
        }
    }
}