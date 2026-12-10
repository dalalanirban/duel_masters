package com.duelmasters.backend.config

import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class EnvTest {

    // A key guaranteed not to exist in the OS environment of any machine.
    private val unsetKey = "DM_ENV_TEST_DEFINITELY_UNSET_KEY"

    @Test
    fun parsesSimpleKeyValue() {
        assertEquals(mapOf("DATABASE_USER" to "duelist"), parseEnvContent("DATABASE_USER=duelist"))
    }

    @Test
    fun skipsCommentsAndBlankLines() {
        val content = """
            # this is a comment

            KEY=value
               # indented comment
            OTHER=two
        """.trimIndent()
        assertEquals(mapOf("KEY" to "value", "OTHER" to "two"), parseEnvContent(content))
    }

    @Test
    fun stripsOneLayerOfMatchingQuotes() {
        val content = "DOUBLE=\"quoted value\"\nSINGLE='other value'\nMIXED=\"mismatch'\n"
        val parsed = parseEnvContent(content)
        assertEquals("quoted value", parsed["DOUBLE"])
        assertEquals("other value", parsed["SINGLE"])
        assertEquals("\"mismatch'", parsed["MIXED"])
    }

    @Test
    fun trimsWhitespaceAroundKeyAndValue() {
        assertEquals(mapOf("KEY" to "value"), parseEnvContent("  KEY  =  value  "))
    }

    @Test
    fun splitsOnFirstEqualsOnly() {
        val url = "jdbc:postgresql://localhost:5432/duel_masters?ssl=true&x=1"
        assertEquals(mapOf("DATABASE_URL" to url), parseEnvContent("DATABASE_URL=$url"))
    }

    @Test
    fun ignoresMalformedLines() {
        val content = "NO_EQUALS_HERE\n=orphan value\nKEY=ok\n"
        assertEquals(mapOf("KEY" to "ok"), parseEnvContent(content))
    }

    @Test
    fun keepsEmptyValues() {
        assertEquals(mapOf("JWT_SECRET" to ""), parseEnvContent("JWT_SECRET="))
    }

    @Test
    fun doesNotStripInlineComments() {
        assertEquals(mapOf("KEY" to "value # not a comment"), parseEnvContent("KEY=value # not a comment"))
    }

    @Test
    fun laterDuplicateKeyWins() {
        assertEquals(mapOf("KEY" to "second"), parseEnvContent("KEY=first\nKEY=second"))
    }

    @Test
    fun parsesEnvFileFromDisk() {
        val file = Files.createTempFile("env-test", ".env")
        try {
            file.toFile().writeText("A=1\n# comment\nB=2\n")
            assertEquals(mapOf("A" to "1", "B" to "2"), parseEnvFile(file.toFile()))
        } finally {
            Files.deleteIfExists(file)
        }
    }

    @Test
    fun missingEnvFileYieldsEmptyMap() {
        val missing = Files.createTempFile("env-test-missing", ".env").toFile().apply { delete() }
        assertEquals(emptyMap(), parseEnvFile(missing))
    }

    @Test
    fun getReturnsNullForUnsetKey() {
        assertNull(Env.get(unsetKey))
    }

    @Test
    fun getFallsBackToDefault() {
        assertEquals("fallback", Env.get(unsetKey, "fallback"))
    }

    @Test
    fun getIntFallsBackToDefault() {
        assertEquals(42, Env.getInt(unsetKey, 42))
    }
}