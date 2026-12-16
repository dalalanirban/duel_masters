package com.duelmasters.backend.store

import com.duelmasters.backend.model.Deck

/**
 * Persistence for player-owned decks.
 *
 * [save] upserts by the (player_id, name) guard so re-saving a named deck
 * updates in place. All reads are scoped to a single player, so a deck is
 * invisible to every other profile.
 */
interface DeckStore {
    /** Create or update the named deck for a player; returns the saved deck. */
    fun save(playerId: String, name: String, data: String): Deck

    /** All decks for a player, ordered updatedAt DESC. */
    fun list(playerId: String): List<Deck>

    /** Delete a deck by id when it belongs to [playerId]; returns false otherwise. */
    fun delete(playerId: String, id: String): Boolean
}
