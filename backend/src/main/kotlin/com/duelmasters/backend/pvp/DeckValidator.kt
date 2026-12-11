package com.duelmasters.backend.pvp

/**
 * Validates a submitted [DeckInput] against a room's [DeckSizeRule] and the
 * Rainbow toggle. Returns the first failing reason (size checked before
 * Rainbow) so the client gets a precise, single error.
 */
fun validateDeck(deck: DeckInput, rule: DeckSizeRule, allowRainbow: Boolean): ValidationResult {
    if (!isDeckSizeOk(deck.totalCards, rule)) {
        return ValidationResult(false, "deck_size")
    }
    if (deck.hasRainbow && !allowRainbow) {
        return ValidationResult(false, "rainbow_cards_not_allowed")
    }
    return ValidationResult(true, null)
}

private fun isDeckSizeOk(totalCards: Int, rule: DeckSizeRule): Boolean = when (rule) {
    DeckSizeRule.EXACT_40 -> totalCards == 40
    DeckSizeRule.RANGE_40_60 -> totalCards in 40..60
}
