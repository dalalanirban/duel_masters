package com.duelmasters.backend.config

object ServerConfig {
    val host: String = Env.get("SERVER_HOST", "0.0.0.0")
    val port: Int = Env.getInt("SERVER_PORT", 8080)

    val databaseUrl: String =
        Env.get("DATABASE_URL", "jdbc:postgresql://localhost:5432/duel_masters")

    val databaseUser: String = Env.get("DATABASE_USER", "postgres")
    val databasePassword: String = Env.get("DATABASE_PASSWORD", "postgres")
}