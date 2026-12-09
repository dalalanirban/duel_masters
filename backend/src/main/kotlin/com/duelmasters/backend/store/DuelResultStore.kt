package com.duelmasters.backend.store

import com.duelmasters.backend.model.DuelResultRecord

interface DuelResultStore {
    fun add(record: DuelResultRecord): DuelResultRecord

    /** All results for a player, ordered createdAt DESC. */
    fun allForPlayer(playerId: String): List<DuelResultRecord>

    /** Page of results for a player, ordered createdAt DESC. */
    fun listForPlayer(playerId: String, limit: Int, offset: Int): List<DuelResultRecord>

    fun countForPlayer(playerId: String): Int

    /** Deletes the result only when it belongs to [playerId]; returns false otherwise. */
    fun delete(id: String, playerId: String): Boolean
}