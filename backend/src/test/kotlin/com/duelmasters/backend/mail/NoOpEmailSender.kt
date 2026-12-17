package com.duelmasters.backend.mail

import java.util.concurrent.atomic.AtomicInteger

/**
 * Test double for [EmailSender]. Records the last message so tests can assert
 * delivery without a live SMTP server. Thread-safe counters for assertions.
 */
class NoOpEmailSender : EmailSender {
    val sentCount = AtomicInteger(0)
    private var lastMessage: String? = null

    override fun send(to: String, subject: String, body: String) {
        sentCount.incrementAndGet()
        lastMessage = "$to | $subject | $body"
    }

    /** The last recipient, subject, and body joined by " | ", or null if never sent. */
    val lastMessageText: String? get() = lastMessage
}
