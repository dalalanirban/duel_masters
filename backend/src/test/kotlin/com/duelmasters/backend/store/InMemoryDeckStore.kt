package com.duelmasters.backend.store

import com.duelmasters.backend.model.Deck
import java.time.Instant
import java.util.UUID

/** Test-only in-memory [DeckStore]; lists are always ordered updatedAt DESC. */
class InMemoryDeckStore(
    private val decks: MutableList<Deck> = mutableListOf(),
) : DeckStore {

    override fun save(playerId: String, name: String, data: String): Deck {
        val existingIndex = decks.indexOfFirst { it.playerId == playerId && it.name == name }
        val now = Instant.now()
        if (existingIndex >= 0) {
            val existing = decks[existingIndex]
            val updated = Deck(
                id = existing.id,
                playerId = playerId,
                name = name,
                data = data,
                updatedAt = now,
            )
            decks[existingIndex] = updated
            return updated
        }
        val deck = Deck(
            id = UUID.randomUUID().toString(),
            playerId = playerId,
            name = name,
            data = data,
            updatedAt = now,
        )
        decks.add(deck)
        return deck
    }

    override fun list(playerId: String): List<Deck> =
        decks.filter { it.playerId == playerId }.sortedByDescending { it.updatedAt }

    override fun delete(playerId: String, id: String): Boolean {
        val index = decks.indexOfFirst { it.id == id && it.playerId == playerId }
        if (index < 0) return false
        decks.removeAt(index)
        return true
    }
}
