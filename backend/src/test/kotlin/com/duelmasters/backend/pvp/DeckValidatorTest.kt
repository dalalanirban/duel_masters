package com.duelmasters.backend.pvp

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DeckValidatorTest {

    private fun deck(totalCards: Int, hasRainbow: Boolean = false) =
        DeckInput(name = "Test Deck", totalCards = totalCards, hasRainbow = hasRainbow)

    @Test
    fun exact40AcceptsExactlyFortyCards() {
        val result = validateDeck(deck(40), DeckSizeRule.EXACT_40, allowRainbow = false)

        assertTrue(result.legal, "expected legal but got reason=${result.reason}")
    }

    @Test
    fun exact40Rejects41CardsWithDeckSizeReason() {
        val result = validateDeck(deck(41), DeckSizeRule.EXACT_40, allowRainbow = false)

        assertFalse(result.legal)
        assertEquals("deck_size", result.reason)
    }

    @Test
    fun range40to60Accepts41Cards() {
        val result = validateDeck(deck(41), DeckSizeRule.RANGE_40_60, allowRainbow = false)

        assertTrue(result.legal, "expected legal but got reason=${result.reason}")
    }

    @Test
    fun range40to60RejectsBelow40AndAbove60() {
        val tooFew = validateDeck(deck(39), DeckSizeRule.RANGE_40_60, allowRainbow = false)
        val tooMany = validateDeck(deck(61), DeckSizeRule.RANGE_40_60, allowRainbow = false)

        assertFalse(tooFew.legal)
        assertEquals("deck_size", tooFew.reason)
        assertFalse(tooMany.legal)
        assertEquals("deck_size", tooMany.reason)
    }

    @Test
    fun rainbowRejectedWhenNotAllowed() {
        val result = validateDeck(deck(40, hasRainbow = true), DeckSizeRule.RANGE_40_60, allowRainbow = false)

        assertFalse(result.legal)
        assertEquals("rainbow_cards_not_allowed", result.reason)
    }

    @Test
    fun rainbowAcceptedWhenAllowed() {
        val result = validateDeck(deck(40, hasRainbow = true), DeckSizeRule.RANGE_40_60, allowRainbow = true)

        assertTrue(result.legal, "expected legal but got reason=${result.reason}")
    }

    @Test
    fun sizeAndRainbowAreBothChecked() {
        val result = validateDeck(deck(61, hasRainbow = true), DeckSizeRule.EXACT_40, allowRainbow = false)

        assertFalse(result.legal)
    }
}
