package com.duelmasters.backend.routes

import com.duelmasters.backend.module
import com.duelmasters.backend.mail.NoOpEmailSender
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.store.InMemoryDeckStore
import com.duelmasters.backend.store.InMemoryDuelResultStore
import com.duelmasters.backend.store.InMemoryPlayerStore
import io.ktor.client.HttpClient
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class RoutesTest {

    private fun services(): AppServices {
        val results = InMemoryDuelResultStore()
        return AppServices(
            InMemoryPlayerStore(results),
            results,
            InMemoryDeckStore(),
            JwtService("routes-test-secret".toByteArray()),
            NoOpEmailSender(),
        )
    }

    private fun HttpRequestBuilder.bearer(token: String) {
        header(HttpHeaders.Authorization, "Bearer $token")
    }

    private suspend fun HttpClient.register(username: String = "deb", password: String = "password123", email: String = ""): String {
        val emailJson = if (email.isEmpty()) "\"\"" else "\"$email\""
        val res = post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"$username","password":"$password","email":$emailJson}""")
        }
        assertEquals(HttpStatusCode.Created, res.status)
        return Json.parseToJsonElement(res.bodyAsText()).jsonObject["token"]!!.jsonPrimitive.content
    }

    private suspend fun HttpClient.recordMatch(token: String, result: String, civ: String? = "Fire") {
        val civJson = if (civ == null) "null" else "\"$civ\""
        val res = post("/api/me/matches") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody(
                """{"result":"$result","playerDeckName":"My Deck","opponentDeckName":"Foe Deck","turns":4,"playerShieldsLeft":2,"opponentShieldsLeft":1,"primaryCivilization":$civJson}""",
            )
        }
        assertEquals(HttpStatusCode.Created, res.status)
    }

    private fun Json.errorCode(body: String): String =
        parseToJsonElement(body).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content

    @Test
    fun registerReturnsTokenAndPlayer() = testApplication {
        val svc = services()
        application { module(svc) }
        val res = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"Deb","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.Created, res.status)
        val json = Json.parseToJsonElement(res.bodyAsText()).jsonObject
        val token = json["token"]!!.jsonPrimitive.content
        assertTrue(token.count { it == '.' } == 2, "token should look like a JWT")
        val player = json["player"]!!.jsonObject
        assertEquals("deb", player["username"]!!.jsonPrimitive.content)
        assertEquals("deb", player["displayName"]!!.jsonPrimitive.content) // falls back to username
        assertEquals("duelist", player["avatarId"]!!.jsonPrimitive.content) // default avatar
        assertEquals("", player["email"]!!.jsonPrimitive.content) // unset by default
        assertNotNull(player["id"])
        assertNotNull(player["createdAt"])
    }

    @Test
    fun registerStoresAndUpdatesEmail() = testApplication {
        val svc = services()
        application { module(svc) }

        // email is accepted and round-trips through the player DTO.
        val token = client.register("deb", email = "deb@example.com")
        val me = client.get("/api/auth/me") { bearer(token) }
        val meJson = Json.parseToJsonElement(me.bodyAsText()).jsonObject
        assertEquals("deb@example.com", meJson["player"]!!.jsonObject["email"]!!.jsonPrimitive.content)

        // invalid email -> 400
        val badEmail = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"bad","password":"password123","email":"nope"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badEmail.status)
        assertEquals("validation_error", Json.errorCode(badEmail.bodyAsText()))

        // profile update is the editable surface; blank keeps the current value.
        val updated = client.put("/api/me/profile") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"email":"new@example.com"}""")
        }
        assertEquals(HttpStatusCode.OK, updated.status)
        assertEquals("new@example.com", Json.parseToJsonElement(updated.bodyAsText()).jsonObject["email"]!!.jsonPrimitive.content)

        val blank = client.put("/api/me/profile") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"email":""}""")
        }
        assertEquals(HttpStatusCode.OK, blank.status)
        assertEquals("new@example.com", Json.parseToJsonElement(blank.bodyAsText()).jsonObject["email"]!!.jsonPrimitive.content)

        // invalid email on profile update -> 400
        val badProfileEmail = client.put("/api/me/profile") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"email":"also bad"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badProfileEmail.status)
        assertEquals("validation_error", Json.errorCode(badProfileEmail.bodyAsText()))
    }

    @Test
    fun duplicateUsernameConflicts() = testApplication {
        val svc = services()
        application { module(svc) }
        val first = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"deb","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.Created, first.status)
        val second = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"DEB","password":"anotherpass1"}""")
        }
        assertEquals(HttpStatusCode.Conflict, second.status)
        assertEquals("username_taken", Json.errorCode(second.bodyAsText()))
    }

    @Test
    fun invalidInputIsBadRequest() = testApplication {
        val svc = services()
        application { module(svc) }
        val shortUser = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"ab","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, shortUser.status)
        assertEquals("validation_error", Json.errorCode(shortUser.bodyAsText()))

        val shortPass = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"valid","password":"short"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, shortPass.status)
        assertEquals("validation_error", Json.errorCode(shortPass.bodyAsText()))

        val badAvatar = client.post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"valid","password":"password123","avatarId":"space-ghost"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badAvatar.status)
        assertEquals("validation_error", Json.errorCode(badAvatar.bodyAsText()))
    }

    @Test
    fun loginIsCaseInsensitiveAndRejectsWrongPassword() = testApplication {
        val svc = services()
        application { module(svc) }
        client.register("Deb")

        val ok = client.post("/api/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"DEB","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.OK, ok.status)
        assertNotNull(Json.parseToJsonElement(ok.bodyAsText()).jsonObject["token"])

        val wrong = client.post("/api/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"deb","password":"wrongpass1"}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, wrong.status)
        assertEquals("invalid_credentials", Json.errorCode(wrong.bodyAsText()))

        val unknown = client.post("/api/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"ghost","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, unknown.status)
        assertEquals("invalid_credentials", Json.errorCode(unknown.bodyAsText()))
        // identical message for unknown user and wrong password (no user enumeration)
        assertEquals(
            Json.parseToJsonElement(wrong.bodyAsText()).jsonObject["error"]!!.jsonObject["message"]!!.jsonPrimitive.content,
            Json.parseToJsonElement(unknown.bodyAsText()).jsonObject["error"]!!.jsonObject["message"]!!.jsonPrimitive.content,
        )
    }

    @Test
    fun meRequiresValidToken() = testApplication {
        val svc = services()
        application { module(svc) }
        val noHeader = client.get("/api/auth/me")
        assertEquals(HttpStatusCode.Unauthorized, noHeader.status)

        val garbage = client.get("/api/auth/me") { header(HttpHeaders.Authorization, "Bearer not.a.token") }
        assertEquals(HttpStatusCode.Unauthorized, garbage.status)
        assertEquals("unauthorized", Json.errorCode(garbage.bodyAsText()))

        val token = client.register("deb")
        val ok = client.get("/api/auth/me") { bearer(token) }
        assertEquals(HttpStatusCode.OK, ok.status)
        val json = Json.parseToJsonElement(ok.bodyAsText()).jsonObject
        assertEquals("deb", json["player"]!!.jsonObject["username"]!!.jsonPrimitive.content)
        val stats = json["stats"]!!.jsonObject
        assertEquals(0, stats["games"]!!.jsonPrimitive.content.toInt())
        assertEquals(0, stats["wins"]!!.jsonPrimitive.content.toInt())
    }

    @Test
    fun profileUpdateRoundTrips() = testApplication {
        val svc = services()
        application { module(svc) }
        val token = client.register("deb")
        val res = client.put("/api/me/profile") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"displayName":"Royal Flush","avatarId":"fire"}""")
        }
        assertEquals(HttpStatusCode.OK, res.status)
        val json = Json.parseToJsonElement(res.bodyAsText()).jsonObject
        assertEquals("Royal Flush", json["displayName"]!!.jsonPrimitive.content)
        assertEquals("fire", json["avatarId"]!!.jsonPrimitive.content)

        val me = client.get("/api/auth/me") { bearer(token) }
        val meJson = Json.parseToJsonElement(me.bodyAsText()).jsonObject
        assertEquals("Royal Flush", meJson["player"]!!.jsonObject["displayName"]!!.jsonPrimitive.content)
        assertEquals("fire", meJson["player"]!!.jsonObject["avatarId"]!!.jsonPrimitive.content)

        val badAvatar = client.put("/api/me/profile") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"avatarId":"space-ghost"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badAvatar.status)
        assertEquals("validation_error", Json.errorCode(badAvatar.bodyAsText()))
    }

    @Test
    fun recordMatchUpdatesStats() = testApplication {
        val svc = services()
        application { module(svc) }
        val token = client.register("deb")
        val res = client.post("/api/me/matches") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody(
                """{"result":"win","playerDeckName":"Fire Deck","opponentDeckName":"Water Deck","turns":5,"playerShieldsLeft":3,"opponentShieldsLeft":0,"primaryCivilization":"Fire"}""",
            )
        }
        assertEquals(HttpStatusCode.Created, res.status)
        val matchJson = Json.parseToJsonElement(res.bodyAsText()).jsonObject
        assertEquals("win", matchJson["result"]!!.jsonPrimitive.content)
        assertEquals("Fire", matchJson["primaryCivilization"]!!.jsonPrimitive.content)
        assertNotNull(matchJson["id"])

        val stats = client.get("/api/me/stats") { bearer(token) }
        assertEquals(HttpStatusCode.OK, stats.status)
        val statsJson = Json.parseToJsonElement(stats.bodyAsText()).jsonObject
        assertEquals(1, statsJson["games"]!!.jsonPrimitive.content.toInt())
        assertEquals(1, statsJson["wins"]!!.jsonPrimitive.content.toInt())
        assertEquals(0, statsJson["losses"]!!.jsonPrimitive.content.toInt())
        assertEquals(1.0, statsJson["winRate"]!!.jsonPrimitive.content.toDouble())
        assertEquals("Fire", statsJson["favoriteCivilization"]!!.jsonPrimitive.content)
        assertEquals(1, statsJson["currentStreak"]!!.jsonPrimitive.content.toInt())

        val badResult = client.post("/api/me/matches") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"result":"draw"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badResult.status)
        assertEquals("validation_error", Json.errorCode(badResult.bodyAsText()))

        val badCiv = client.post("/api/me/matches") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"result":"win","primaryCivilization":"Space"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badCiv.status)
        assertEquals("validation_error", Json.errorCode(badCiv.bodyAsText()))
    }

    @Test
    fun matchListPagingAndDeleteOwnership() = testApplication {
        val svc = services()
        application { module(svc) }
        val token = client.register("deb")
        client.recordMatch(token, "win")
        client.recordMatch(token, "loss")

        val list = client.get("/api/me/matches") {
            bearer(token)
            parameter("limit", "1")
        }
        assertEquals(HttpStatusCode.OK, list.status)
        val listJson = Json.parseToJsonElement(list.bodyAsText()).jsonObject
        assertEquals(1, listJson["matches"]!!.jsonArray.size)
        assertEquals(2, listJson["total"]!!.jsonPrimitive.content.toInt())

        val matchId = listJson["matches"]!!.jsonArray[0].jsonObject["id"]!!.jsonPrimitive.content
        val del = client.delete("/api/me/matches/$matchId") { bearer(token) }
        assertEquals(HttpStatusCode.NoContent, del.status)

        val list2 = client.get("/api/me/matches") { bearer(token) }
        val list2Json = Json.parseToJsonElement(list2.bodyAsText()).jsonObject
        assertEquals(1, list2Json["matches"]!!.jsonArray.size)
        assertEquals(1, list2Json["total"]!!.jsonPrimitive.content.toInt())

        val unknown = client.delete("/api/me/matches/nope") { bearer(token) }
        assertEquals(HttpStatusCode.NotFound, unknown.status)
        assertEquals("not_found", Json.errorCode(unknown.bodyAsText()))

        // foreign match → 404, not deleted
        val otherToken = client.register("rival")
        client.recordMatch(otherToken, "win")
        val otherList = client.get("/api/me/matches") { bearer(otherToken) }
        val otherId = Json.parseToJsonElement(otherList.bodyAsText()).jsonObject["matches"]!!.jsonArray[0].jsonObject["id"]!!.jsonPrimitive.content
        val foreign = client.delete("/api/me/matches/$otherId") { bearer(token) }
        assertEquals(HttpStatusCode.NotFound, foreign.status)
        val rivalAfter = client.get("/api/me/matches") { bearer(otherToken) }
        assertEquals(1, Json.parseToJsonElement(rivalAfter.bodyAsText()).jsonObject["total"]!!.jsonPrimitive.content.toInt())

        val badLimit = client.get("/api/me/matches") {
            bearer(token)
            parameter("limit", "abc")
        }
        assertEquals(HttpStatusCode.BadRequest, badLimit.status)
        assertEquals("validation_error", Json.errorCode(badLimit.bodyAsText()))
    }

    @Test
    fun publicProfileAndRankings() = testApplication {
        val svc = services()
        application { module(svc) }
        val aliceToken = client.register("alice")
        val bobToken = client.register("bob")
        client.register("carol") // no results → excluded from rankings

        client.recordMatch(aliceToken, "win")
        client.recordMatch(aliceToken, "win")
        client.recordMatch(bobToken, "win")
        client.recordMatch(bobToken, "loss")

        // public profile needs no auth
        val pub = client.get("/api/players/alice")
        assertEquals(HttpStatusCode.OK, pub.status)
        val pubJson = Json.parseToJsonElement(pub.bodyAsText()).jsonObject
        assertEquals("alice", pubJson["player"]!!.jsonObject["username"]!!.jsonPrimitive.content)
        assertEquals(2, pubJson["stats"]!!.jsonObject["games"]!!.jsonPrimitive.content.toInt())
        assertEquals(2, pubJson["stats"]!!.jsonObject["wins"]!!.jsonPrimitive.content.toInt())

        val ghost = client.get("/api/players/ghost")
        assertEquals(HttpStatusCode.NotFound, ghost.status)
        assertEquals("not_found", Json.errorCode(ghost.bodyAsText()))

        val rankings = client.get("/api/rankings")
        assertEquals(HttpStatusCode.OK, rankings.status)
        val rankingsJson = Json.parseToJsonElement(rankings.bodyAsText()).jsonObject["rankings"]!!.jsonArray
        assertEquals(2, rankingsJson.size) // carol excluded (zero games)
        assertEquals(1, rankingsJson[0].jsonObject["rank"]!!.jsonPrimitive.content.toInt())
        assertEquals("alice", rankingsJson[0].jsonObject["username"]!!.jsonPrimitive.content)
        assertEquals(1.0, rankingsJson[0].jsonObject["winRate"]!!.jsonPrimitive.content.toDouble())
        assertEquals(2, rankingsJson[1].jsonObject["rank"]!!.jsonPrimitive.content.toInt())
        assertEquals("bob", rankingsJson[1].jsonObject["username"]!!.jsonPrimitive.content)
        assertEquals(0.5, rankingsJson[1].jsonObject["winRate"]!!.jsonPrimitive.content.toDouble())
    }

    @Test
    fun deckCreateListDeleteOwnership() = testApplication {
        val svc = services()
        application { module(svc) }
        val token = client.register("deb")

        val create = client.post("/api/me/decks") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"name":"Aggro Deck","data":"deck-data"}""")
        }
        assertEquals(HttpStatusCode.Created, create.status)
        val deckJson = Json.parseToJsonElement(create.bodyAsText()).jsonObject
        assertNotNull(deckJson["id"])
        assertEquals("Aggro Deck", deckJson["name"]!!.jsonPrimitive.content)

        val list = client.get("/api/me/decks") { bearer(token) }
        assertEquals(HttpStatusCode.OK, list.status)
        val listJson = Json.parseToJsonElement(list.bodyAsText()).jsonObject
        assertEquals(1, listJson["decks"]!!.jsonArray.size)
        assertEquals("Aggro Deck", listJson["decks"]!!.jsonArray[0].jsonObject["name"]!!.jsonPrimitive.content)

        val deckId = listJson["decks"]!!.jsonArray[0].jsonObject["id"]!!.jsonPrimitive.content
        val del = client.delete("/api/me/decks/$deckId") { bearer(token) }
        assertEquals(HttpStatusCode.NoContent, del.status)

        val list2 = client.get("/api/me/decks") { bearer(token) }
        val list2Json = Json.parseToJsonElement(list2.bodyAsText()).jsonObject
        assertEquals(0, list2Json["decks"]!!.jsonArray.size)

        // foreign deck not deletable from another profile
        val otherToken = client.register("rival")
        val foreign = client.post("/api/me/decks") {
            bearer(otherToken)
            contentType(ContentType.Application.Json)
            setBody("""{"name":"Rival Deck","data":"deck-data"}""")
        }
        val foreignId = Json.parseToJsonElement(foreign.bodyAsText()).jsonObject["id"]!!.jsonPrimitive.content
        val delForeign = client.delete("/api/me/decks/$foreignId") { bearer(token) }
        assertEquals(HttpStatusCode.NotFound, delForeign.status)
        val otherList = client.get("/api/me/decks") { bearer(otherToken) }
        assertEquals(1, Json.parseToJsonElement(otherList.bodyAsText()).jsonObject["decks"]!!.jsonArray.size)

        // missing name → 400
        val badCreate = client.post("/api/me/decks") {
            bearer(token)
            contentType(ContentType.Application.Json)
            setBody("""{"name":"  ","data":"deck-data"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, badCreate.status)
        assertEquals("validation_error", Json.errorCode(badCreate.bodyAsText()))
    }

    @Test
    fun healthStillWorks() = testApplication {
        val svc = services()
        application { module(svc) }
        val res = client.get("/health")
        assertEquals(HttpStatusCode.OK, res.status)
        assertEquals("ok", res.bodyAsText())
    }
}