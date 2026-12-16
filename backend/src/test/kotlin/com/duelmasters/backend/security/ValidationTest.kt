package com.duelmasters.backend.security

import kotlin.test.Test
import kotlin.test.assertEquals

private inline fun <reified T : Throwable> assertValidationFails(block: () -> Unit) {
    try {
        block()
    } catch (e: Throwable) {
        if (e is T) return
        throw AssertionError("Expected ${T::class.simpleName} but got ${e::class.simpleName}: ${e.message}", e)
    }
    throw AssertionError("Expected ${T::class.simpleName} but nothing was thrown")
}

class ValidationTest {

    @Test
    fun usernameRules() {
        assertEquals("deb", Validation.username("DeB"))
        assertEquals("abc_123", Validation.username("ABC_123"))
        assertValidationFails<ValidationException> { Validation.username("ab") }
        assertValidationFails<ValidationException> { Validation.username("a".repeat(33)) }
        assertValidationFails<ValidationException> { Validation.username("has space") }
        assertValidationFails<ValidationException> { Validation.username("") }
        assertValidationFails<ValidationException> { Validation.username("ünicode") }
        assertEquals("a".repeat(32), Validation.username("a".repeat(32)))
    }

    @Test
    fun passwordRules() {
        assertEquals("long-enough-1", Validation.password("long-enough-1"))
        assertEquals("12345678", Validation.password("12345678"))
        assertValidationFails<ValidationException> { Validation.password("short1!") }
        assertValidationFails<ValidationException> { Validation.password("") }
        assertValidationFails<ValidationException> { Validation.password("a".repeat(129)) }
    }

    @Test
    fun displayNameRules() {
        assertEquals("My Name", Validation.displayName("  My Name  ", "fallback"))
        assertEquals("fallback", Validation.displayName(null, "fallback"))
        assertEquals("fallback", Validation.displayName("   ", "fallback"))
        assertValidationFails<ValidationException> { Validation.displayName("a".repeat(33), "fallback") }
        assertEquals("a".repeat(32), Validation.displayName("a".repeat(32), "fallback"))
    }

    @Test
    fun avatarRules() {
        assertEquals("duelist", Validation.avatarId(null))
        assertEquals("duelist", Validation.avatarId(""))
        assertEquals("fire", Validation.avatarId("fire"))
        assertEquals("crown", Validation.avatarId("crown"))
        assertValidationFails<ValidationException> { Validation.avatarId("nope") }
    }

    @Test
    fun matchResultRules() {
        assertEquals("win", Validation.matchResult("win"))
        assertEquals("loss", Validation.matchResult("loss"))
        assertValidationFails<ValidationException> { Validation.matchResult("draw") }
        assertValidationFails<ValidationException> { Validation.matchResult("") }
    }

    @Test
    fun emailRules() {
        assertEquals("", Validation.email(null))
        assertEquals("", Validation.email("  "))
        assertEquals("you@example.com", Validation.email("  you@example.com  "))
        assertEquals("user.name+tag@sub.example.co", Validation.email("user.name+tag@sub.example.co"))
        assertValidationFails<ValidationException> { Validation.email("not-an-email") }
        assertValidationFails<ValidationException> { Validation.email("a@b") }
        assertValidationFails<ValidationException> { Validation.email("a b@example.com") }
        assertValidationFails<ValidationException> { Validation.email("a@@b.com") }
    }
}