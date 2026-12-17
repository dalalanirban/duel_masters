package com.duelmasters.backend.mail

import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.store.InMemoryDeckStore
import com.duelmasters.backend.store.InMemoryDuelResultStore
import com.duelmasters.backend.store.InMemoryPlayerStore
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class EmailSenderTest {

    @Test
    fun appServicesAcceptsNoOpEmailSender() {
        val results = InMemoryDuelResultStore()
        val services = AppServices(
            InMemoryPlayerStore(results),
            results,
            InMemoryDeckStore(),
            JwtService("test-secret".toByteArray()),
            NoOpEmailSender(),
        )
        assertNotNull(services.emailSender)
    }

    @Test
    fun smtpSenderBuildsWithoutLiveServer() {
        // Construction must not attempt a network connection; a malformed host is
        // fine because Transport.send is only called on send().
        val sender = SmtpEmailSender(
            host = "localhost",
            port = 2525,
            username = "user",
            password = "pass",
            fromAddress = "no-reply@duelmasters.example",
        )
        assertTrue(sender is SmtpEmailSender)
    }

    @Test
    fun noOpRecordsMessage() {
        val sender = NoOpEmailSender()
        sender.send("player@example.com", "Your code", "userId: 123, otp: 456789")
        assertEquals(1, sender.sentCount.get())
        val message = assertNotNull(sender.lastMessageText)
        assertTrue(message.contains("player@example.com"))
        assertTrue(message.contains("Your code"))
        assertTrue(message.contains("userId: 123, otp: 456789"))
    }
}
