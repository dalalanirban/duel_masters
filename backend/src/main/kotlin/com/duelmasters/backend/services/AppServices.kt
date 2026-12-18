package com.duelmasters.backend.services

import com.duelmasters.backend.mail.EmailSender
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.security.OtpStore
import com.duelmasters.backend.store.DeckStore
import com.duelmasters.backend.store.DuelResultStore
import com.duelmasters.backend.store.PlayerStore

/**
 * Everything the HTTP routes need, injected as one object so tests can wire
 * in-memory stores while production wiring (JDBC) stays swappable.
 */
data class AppServices(
    val players: PlayerStore,
    val results: DuelResultStore,
    val decks: DeckStore,
    val jwt: JwtService,
    val emailSender: EmailSender,
    val otpStore: OtpStore = OtpStore(),
)