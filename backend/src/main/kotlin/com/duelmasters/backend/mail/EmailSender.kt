package com.duelmasters.backend.mail

/**
 * Minimal email transport abstraction so routes can deliver OTP messages while
 * tests inject a no-op double. Exactly one method: send a plain-text message to
 * a single recipient.
 */
interface EmailSender {
    /**
     * Delivers [body] as a plain-text email to [to]. Throws on delivery failure;
     * callers decide how to surface it.
     */
    fun send(to: String, subject: String, body: String)
}
