package com.duelmasters.backend.mail

import com.duelmasters.backend.config.Env
import javax.mail.Authenticator
import javax.mail.Message
import javax.mail.PasswordAuthentication
import javax.mail.Session
import javax.mail.Transport
import javax.mail.internet.MimeMessage

/**
 * [EmailSender] backed by JavaMail SMTP transport. Configuration is read from
 * env vars so secrets never live in source:
 *
 * - `SMTP_HOST` (required)
 * - `SMTP_PORT` (default 587)
 * - `SMTP_USERNAME`
 * - `SMTP_PASSWORD`
 * - `SMTP_FROM` (the envelope sender; defaults to `smtp.username@localhost`)
 *
 * Uses STARTTLS (`smtp.starttls.enable=true`) when a port other than 25 is
 * configured. Delivery goes through a real `Transport`; there is no console
 * fallback — a failure to send propagates to the caller.
 */
class SmtpEmailSender(
    private val host: String = Env.get("SMTP_HOST").orEmpty(),
    private val port: Int = Env.getInt("SMTP_PORT", 587),
    private val username: String = Env.get("SMTP_USERNAME").orEmpty(),
    private val password: String = Env.get("SMTP_PASSWORD").orEmpty(),
    private val fromAddress: String = Env.get("SMTP_FROM", "$username@localhost"),
    private val starttls: Boolean = port != 25,
) : EmailSender {

    private val session: Session = Session.getInstance(
        java.util.Properties().apply {
            put("smtp.host", host)
            put("smtp.port", port.toString())
            put("smtp.auth", username.isNotBlank())
            put("smtp.starttls.enable", starttls.toString())
            put("smtp.ssl.enable", (port == 465).toString())
        },
        if (username.isNotBlank()) {
            object : Authenticator() {
                override fun getPasswordAuthentication(): PasswordAuthentication =
                    PasswordAuthentication(username, password)
            }
        } else {
            null
        },
    )

    override fun send(to: String, subject: String, body: String) {
        val message = MimeMessage(session).apply {
            setFrom(fromAddress)
            setHeader("To", to)
            setSubject(subject)
            setText(body)
        }
        Transport.send(message)
    }
}
