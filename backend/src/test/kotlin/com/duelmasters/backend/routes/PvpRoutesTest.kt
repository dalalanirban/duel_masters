package com.duelmasters.backend.routes

import com.duelmasters.backend.module
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.pvp.PvpRoomManager
import com.duelmasters.backend.store.InMemoryDuelResultStore
import com.duelmasters.backend.store.InMemoryPlayerStore
import io.ktor.client.HttpClient
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class PvpRoutesTest {

    private fun services(): AppServices {
        val results = InMemoryDuelResultStore()
        return AppServices(InMemoryPlayerStore(results), results, JwtService("pvp-test-secret".toByteArray()))
    }

    private fun HttpRequestBuilder.bearer(token: String) {
        header(HttpHeaders.Authorization, "Bearer $token")
    }

    /** Decodes the JWT payload and returns the `sub` claim (the player's id). */
    private fun playerId(token: String): String {
        val payload = String(java.util.Base64.getUrlDecoder().decode(token.split(".")[1]))
        return Json.parseToJsonElement(payload).jsonObject["sub"]!!.jsonPrimitive.content
    }

    private suspend fun HttpClient.register(username: String): String {
        val res = post("/api/auth/register") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"$username","password":"password123"}""")
        }
        assertEquals(HttpStatusCode.Created, res.status)
        return Json.parseToJsonElement(res.bodyAsText()).jsonObject["token"]!!.jsonPrimitive.content
    }

    private fun errorCode(body: String): String =
        Json.parseToJsonElement(body).jsonObject["error"]!!.jsonObject["code"]!!.jsonPrimitive.content

    private fun deckJson(name: String, cards: Int, rainbow: Boolean = false): String =
        """{"name":"$name","totalCards":$cards,"hasRainbow":$rainbow}"""

    @Test
    fun createRoomReturns201WithCodeAndHostRole() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")

        val res = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }
        assertEquals(HttpStatusCode.Created, res.status)
        val json = Json.parseToJsonElement(res.bodyAsText()).jsonObject
        val code = json["code"]!!.jsonPrimitive.content
        assertTrue(code.isNotEmpty())
        assertEquals("WAITING", json["status"]!!.jsonPrimitive.content)
        assertTrue(json["isHost"]!!.jsonPrimitive.boolean)
        assertFalse(json["isChallenger"]!!.jsonPrimitive.boolean)
        assertNotNull(mgr.get(code))
    }

    @Test
    fun joinRoomReturns200AndPopulatesChallenger() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val code = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }

        val bob = client.register("bob")
        val join = client.post("/api/pvp/rooms/$code/join") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)}}""")
        }
        assertEquals(HttpStatusCode.OK, join.status)
        val json = Json.parseToJsonElement(join.bodyAsText()).jsonObject
        assertEquals(playerId(bob), json["challengerId"]!!.jsonPrimitive.content)
        assertFalse(json["isHost"]!!.jsonPrimitive.boolean)
        assertTrue(json["isChallenger"]!!.jsonPrimitive.boolean)
    }

    @Test
    fun thirdJoinConflicts() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val code = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }
        val bob = client.register("bob")
        client.post("/api/pvp/rooms/$code/join") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)}}""")
        }

        val carol = client.register("carol")
        val third = client.post("/api/pvp/rooms/$code/join") {
            bearer(carol)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Darkness", 40)}}""")
        }
        assertEquals(HttpStatusCode.Conflict, third.status)
        assertEquals("room_full", errorCode(third.bodyAsText()))
        // manager still has exactly one challenger
        assertEquals(playerId(bob), mgr.get(code)!!.challengerId)
    }

    @Test
    fun readyAutoStartsWhenBothPlayersReady() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val code = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }
        val bob = client.register("bob")
        client.post("/api/pvp/rooms/$code/join") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)}}""")
        }

        val firstReady = client.post("/api/pvp/rooms/$code/ready") { bearer(alice) }
        assertEquals(HttpStatusCode.OK, firstReady.status)
        val firstJson = Json.parseToJsonElement(firstReady.bodyAsText()).jsonObject
        assertEquals(playerId(alice), firstJson["hostId"]!!.jsonPrimitive.content)
        assertFalse(firstJson["challengerReady"]!!.jsonPrimitive.boolean)

        val bothReady = client.post("/api/pvp/rooms/$code/ready") { bearer(bob) }
        val bothJson = Json.parseToJsonElement(bothReady.bodyAsText()).jsonObject
        assertEquals("IN_PROGRESS", bothJson["status"]!!.jsonPrimitive.content)
        assertTrue(bothJson["hostReady"]!!.jsonPrimitive.boolean)
        assertTrue(bothJson["challengerReady"]!!.jsonPrimitive.boolean)
        assertEquals("IN_PROGRESS", mgr.get(code)!!.status.name)
    }

    @Test
    fun getReturnsStateAndCallerRole() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val code = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }
        val bob = client.register("bob")
        client.post("/api/pvp/rooms/$code/join") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)}}""")
        }

        val asHost = client.get("/api/pvp/rooms/$code") { bearer(alice) }
        assertEquals(HttpStatusCode.OK, asHost.status)
        val hostJson = Json.parseToJsonElement(asHost.bodyAsText()).jsonObject
        assertTrue(hostJson["isHost"]!!.jsonPrimitive.boolean)
        assertFalse(hostJson["isChallenger"]!!.jsonPrimitive.boolean)

        val asChallenger = client.get("/api/pvp/rooms/$code") { bearer(bob) }
        val challengerJson = Json.parseToJsonElement(asChallenger.bodyAsText()).jsonObject
        assertTrue(challengerJson["isChallenger"]!!.jsonPrimitive.boolean)
        assertFalse(challengerJson["isHost"]!!.jsonPrimitive.boolean)
    }

    @Test
    fun browseListsOpenRooms() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val bob = client.register("bob")
        client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }
        val code = client.post("/api/pvp/rooms") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }

        val browse = client.get("/api/pvp/rooms") { bearer(alice) }
        assertEquals(HttpStatusCode.OK, browse.status)
        val json = Json.parseToJsonElement(browse.bodyAsText()).jsonObject
        assertEquals(2, json["rooms"]!!.jsonArray.size)
        assertTrue(json["rooms"]!!.jsonArray.any { it.jsonObject["code"]!!.jsonPrimitive.content == code })
    }

    @Test
    fun createRequiresValidToken() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val noAuth = client.post("/api/pvp/rooms") {
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, noAuth.status)

        val garbage = client.post("/api/pvp/rooms") {
            header(HttpHeaders.Authorization, "Bearer not.a.token")
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, garbage.status)
        assertEquals("unauthorized", errorCode(garbage.bodyAsText()))
    }

    @Test
    fun malformedBodyReturnsBadRequest() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val res = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":42,"deckSizeRule":"RANGE_40_60"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, res.status)
        assertEquals("validation_error", errorCode(res.bodyAsText()))
    }

    @Test
    fun invalidDeckReturnsInvalidDeckCode() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val res = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 41)},"deckSizeRule":"EXACT_40","allowRainbow":false}""")
        }
        assertEquals(HttpStatusCode.BadRequest, res.status)
        assertEquals("invalid_deck", errorCode(res.bodyAsText()))
    }

    @Test
    fun finishRecordsWinForHostAndLossForChallenger() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val code = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }
        val bob = client.register("bob")
        client.post("/api/pvp/rooms/$code/join") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)}}""")
        }

        val finish = client.post("/api/pvp/rooms/$code/finish") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"playerId":"${playerId(alice)}","result":"win","playerDeckName":"Fire","opponentDeckName":"Water","turns":7,"playerShieldsLeft":2,"opponentShieldsLeft":5,"primaryCivilization":"Fire"}""")
        }
        assertEquals(HttpStatusCode.OK, finish.status)

        val aliceMatches = client.get("/api/me/matches") { bearer(alice) }
        assertEquals(HttpStatusCode.OK, aliceMatches.status)
        val aliceJson = Json.parseToJsonElement(aliceMatches.bodyAsText()).jsonObject
        assertEquals(1, aliceJson["total"]!!.jsonPrimitive.content.toInt())
        val aliceGame = aliceJson["matches"]!!.jsonArray.first().jsonObject
        assertEquals("win", aliceGame["result"]!!.jsonPrimitive.content)
        assertEquals("Fire", aliceGame["playerDeckName"]!!.jsonPrimitive.content)
        assertEquals("Water", aliceGame["opponentDeckName"]!!.jsonPrimitive.content)
        assertEquals(7, aliceGame["turns"]!!.jsonPrimitive.content.toInt())
        assertEquals(2, aliceGame["playerShieldsLeft"]!!.jsonPrimitive.content.toInt())
        assertEquals(5, aliceGame["opponentShieldsLeft"]!!.jsonPrimitive.content.toInt())
        assertEquals("Fire", aliceGame["primaryCivilization"]!!.jsonPrimitive.content)

        val bobMatches = client.get("/api/me/matches") { bearer(bob) }
        assertEquals(HttpStatusCode.OK, bobMatches.status)
        val bobJson = Json.parseToJsonElement(bobMatches.bodyAsText()).jsonObject
        assertEquals(1, bobJson["total"]!!.jsonPrimitive.content.toInt())
        val bobGame = bobJson["matches"]!!.jsonArray.first().jsonObject
        assertEquals("loss", bobGame["result"]!!.jsonPrimitive.content)
        assertEquals("Water", bobGame["playerDeckName"]!!.jsonPrimitive.content)
        assertEquals("Fire", bobGame["opponentDeckName"]!!.jsonPrimitive.content)
        assertEquals(7, bobGame["turns"]!!.jsonPrimitive.content.toInt())
        assertEquals(5, bobGame["playerShieldsLeft"]!!.jsonPrimitive.content.toInt())
        assertEquals(2, bobGame["opponentShieldsLeft"]!!.jsonPrimitive.content.toInt())
        assertEquals("Fire", bobGame["primaryCivilization"]!!.jsonPrimitive.content)
    }

    @Test
    fun finishFromChallengerFlipsCorrectlyForBoth() = testApplication {
        val mgr = PvpRoomManager()
        application { module(services(), roomManager = mgr) }
        val alice = client.register("alice")
        val code = client.post("/api/pvp/rooms") {
            bearer(alice)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Fire", 40)},"deckSizeRule":"RANGE_40_60","allowRainbow":false}""")
        }.let { Json.parseToJsonElement(it.bodyAsText()).jsonObject["code"]!!.jsonPrimitive.content }
        val bob = client.register("bob")
        client.post("/api/pvp/rooms/$code/join") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"deck":${deckJson("Water", 40)}}""")
        }

        // Challenger (bob) reports his own loss; host (alice) is the winner.
        val finish = client.post("/api/pvp/rooms/$code/finish") {
            bearer(bob)
            contentType(ContentType.Application.Json)
            setBody("""{"playerId":"${playerId(bob)}","result":"loss","playerDeckName":"Water","opponentDeckName":"Fire","turns":7,"playerShieldsLeft":1,"opponentShieldsLeft":3,"primaryCivilization":"Fire"}""")
        }
        assertEquals(HttpStatusCode.OK, finish.status)

        val bobMatches = client.get("/api/me/matches") { bearer(bob) }
        val bobJson = Json.parseToJsonElement(bobMatches.bodyAsText()).jsonObject
        assertEquals(1, bobJson["total"]!!.jsonPrimitive.content.toInt())
        val bobGame = bobJson["matches"]!!.jsonArray.first().jsonObject
        assertEquals("loss", bobGame["result"]!!.jsonPrimitive.content)
        assertEquals("Water", bobGame["playerDeckName"]!!.jsonPrimitive.content)
        assertEquals("Fire", bobGame["opponentDeckName"]!!.jsonPrimitive.content)
        assertEquals(1, bobGame["playerShieldsLeft"]!!.jsonPrimitive.content.toInt())
        assertEquals(3, bobGame["opponentShieldsLeft"]!!.jsonPrimitive.content.toInt())

        val aliceMatches = client.get("/api/me/matches") { bearer(alice) }
        val aliceJson = Json.parseToJsonElement(aliceMatches.bodyAsText()).jsonObject
        assertEquals(1, aliceJson["total"]!!.jsonPrimitive.content.toInt())
        val aliceGame = aliceJson["matches"]!!.jsonArray.first().jsonObject
        assertEquals("win", aliceGame["result"]!!.jsonPrimitive.content)
        assertEquals("Fire", aliceGame["playerDeckName"]!!.jsonPrimitive.content)
        assertEquals("Water", aliceGame["opponentDeckName"]!!.jsonPrimitive.content)
        assertEquals(3, aliceGame["playerShieldsLeft"]!!.jsonPrimitive.content.toInt())
        assertEquals(1, aliceGame["opponentShieldsLeft"]!!.jsonPrimitive.content.toInt())
    }
}
