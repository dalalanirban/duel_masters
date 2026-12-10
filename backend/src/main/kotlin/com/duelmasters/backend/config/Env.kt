package com.duelmasters.backend.config

import org.slf4j.LoggerFactory
import java.io.File

/**
 * Resolves configuration values from, in order of precedence:
 *
 * 1. Real OS environment variables — always win, so deployment-level overrides
 *    (Docker `-e`, CI secrets, systemd units) take priority over files.
 * 2. A `.env` file loaded at boot: `./.env` first, then `./backend/.env`,
 *    relative to the working directory (first one found wins). `./gradlew
 *    :backend:run` executes with `backend/` as the working directory, and
 *    running from the repository root also finds the canonical `backend/.env`.
 *
 * The file format is deliberately minimal: `KEY=VALUE` per line, whole-line
 * `#` comments, and one layer of matching single/double quotes stripped from
 * values. Inline comments are NOT stripped — `#` only starts a comment at the
 * beginning of a line.
 */
object Env {
    private val logger = LoggerFactory.getLogger(Env::class.java)

    private val fileValues: Map<String, String> = loadFirstEnvFile()

    /** Resolved value for [key], or null when set in neither OS env nor `.env`. */
    fun get(key: String): String? = System.getenv(key) ?: fileValues[key]

    /** Resolved value for [key], or [default] when set in neither OS env nor `.env`. */
    fun get(key: String, default: String): String = get(key) ?: default

    /** Resolved value for [key] parsed as an Int, or [default] when missing/invalid. */
    fun getInt(key: String, default: Int): Int = get(key)?.trim()?.toIntOrNull() ?: default

    private fun loadFirstEnvFile(): Map<String, String> {
        for (candidate in listOf(File(".env"), File("backend/.env"))) {
            if (!candidate.isFile) continue
            return try {
                logger.info("Loading backend configuration from ${candidate.path}")
                parseEnvFile(candidate)
            } catch (e: Exception) {
                logger.warn("Could not read ${candidate.path}: ${e.message}")
                emptyMap()
            }
        }
        return emptyMap()
    }
}

/** Parses [file] as `.env` content; returns an empty map when the file is absent. */
internal fun parseEnvFile(file: File): Map<String, String> =
    if (file.isFile) parseEnvContent(file.readText()) else emptyMap()

/**
 * Parses `.env` content: skips blank lines and whole-line `#` comments, splits
 * on the first `=`, trims whitespace around key and value, and strips one
 * layer of matching quotes. Lines without `=` or with an empty key are ignored.
 * Later duplicates of a key win.
 */
internal fun parseEnvContent(content: String): Map<String, String> {
    val result = linkedMapOf<String, String>()
    for (rawLine in content.lineSequence()) {
        val line = rawLine.trim()
        if (line.isEmpty() || line.startsWith("#")) continue
        val separator = line.indexOf('=')
        if (separator <= 0) continue
        val key = line.substring(0, separator).trim()
        if (key.isEmpty()) continue
        var value = line.substring(separator + 1).trim()
        val quoted = value.length >= 2 &&
            ((value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith('\'') && value.endsWith("'")))
        if (quoted) value = value.substring(1, value.length - 1)
        result[key] = value
    }
    return result
}