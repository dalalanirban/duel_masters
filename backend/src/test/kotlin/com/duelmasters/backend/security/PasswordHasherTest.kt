package com.duelmasters.backend.security

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class PasswordHasherTest {

    @Test
    fun hashHasExpectedFormat() {
        val hash = PasswordHasher.hash("correct horse battery staple", iterations = 1000)
        val parts = hash.split("$")
        assertEquals(5, parts.size, "expected pbkdf2\$sha256\$<iterations>\$<salt>\$<hash> shape")
        assertEquals("pbkdf2", parts[0])
        assertEquals("sha256", parts[1])
        assertEquals("1000", parts[2])
        assertTrue(parts[3].isNotBlank())
        assertTrue(parts[4].isNotBlank())
    }

    @Test
    fun verifyAcceptsCorrectPasswordAndRejectsWrong() {
        val hash = PasswordHasher.hash("s3cret-pass", iterations = 1000)
        assertTrue(PasswordHasher.verify("s3cret-pass", hash))
        assertFalse(PasswordHasher.verify("S3cret-pass", hash))
        assertFalse(PasswordHasher.verify("", hash))
    }

    @Test
    fun hashesAreSalted() {
        assertNotEquals(
            PasswordHasher.hash("same-password", iterations = 1000),
            PasswordHasher.hash("same-password", iterations = 1000)
        )
    }

    @Test
    fun verifyReturnsFalseOnMalformedStoredHash() {
        assertFalse(PasswordHasher.verify("x", "garbage"))
        assertFalse(PasswordHasher.verify("x", ""))
        assertFalse(PasswordHasher.verify("x", "pbkdf2\$sha256\$notanumber\$c2FsdA==\$aGFzaA=="))
        assertFalse(PasswordHasher.verify("x", "pbkdf2\$md5\$1000\$c2FsdA==\$aGFzaA=="))
    }
}