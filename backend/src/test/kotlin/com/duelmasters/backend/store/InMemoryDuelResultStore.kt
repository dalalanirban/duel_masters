package com.duelmasters.backend.store

import com.duelmasters.backend.model.DuelResultRecord

/** Test-only in-memory [DuelResultStore]; lists are always ordered createdAt DESC. */
class InMemoryDuelResultStore(
    private val results: MutableList<DuelResultRecord> = mutableListOf(),
) : DuelResultStore {

    override fun add(record: DuelResultRecord): DuelResultRecord {
        results += record
        return record
    }

    override fun allForPlayer(playerId: String): List<DuelResultRecord> =
        results.filter { it.playerId == playerId }.sortedByDescending { it.createdAt }

    override fun listForPlayer(playerId: String, limit: Int, offset: Int): List<DuelResultRecord> =
        allForPlayer(playerId).drop(offset).take(limit)

    override fun countForPlayer(playerId: String): Int = results.count { it.playerId == playerId }

    override fun delete(id: String, playerId: String): Boolean {
        val index = results.indexOfFirst { it.id == id && it.playerId == playerId }
        if (index < 0) return false
        results.removeAt(index)
        return true
    }
}