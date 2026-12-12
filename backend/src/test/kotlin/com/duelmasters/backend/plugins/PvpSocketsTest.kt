package com.duelmasters.backend.plugins

import com.duelmasters.backend.model.Player
import com.duelmasters.backend.security.JwtService
import com.duelmasters.backend.services.AppServices
import com.duelmasters.backend.pvp.DeckInput
import com.duelmasters.backend.pvp.DeckSizeRule
import com.duelmasters.backend.pvp.PvpRoomManager
import com.duelmasters.backend.store.InMemoryDuelResultStore
import com.duelmasters.backend.store.InMemoryPlayerStore
import io.ktor.client.HttpClient
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.client.request.url
import io.ktor.client.plugins.websocket.ws
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.WebSockets as ClientWebSockets
import io.ktor.http.HttpHeaders
import io.ktor.http.path
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.pingPeriod
import io.ktor.server.websocket.timeout
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/**
 * End-to-end tests for the `/ws/pvp` signaling relay. The server treats
 * `GameState`/`GameAction` as opaque JSON: it relays actions to the opponent,
 * seeds the initial state to a late-connecting challenger, and awards a
 * forfeit to the survivor after the reconnect window.
 *
 * Ktor 3.0.3's client `ws` is a top-level function `httpClient.ws(request = urlBuilder) {
 * session -> ... }` (not an extension on `HttpClient`), and the client session
 * exposes only the low-level `send(Frame)` / `incoming` channel, so these tests
 * drive it with raw `Frame.Text` payloads.
 *
 * A single `AppServices` instance is shared between the test server and the
 * player factory so that `authenticate()` can resolve the minted tokens against
 * the same in-memory player store the server runs on.
 */
class PvpSocketsTest {

    private val settle: Duration = 250.milliseconds

    private fun services(): AppServices {
        val results = InMemoryDuelResultStore()
        return AppServices(InMemoryPlayerStore(results), results, JwtService("pvp-socket-secret".toByteArray()))
    }

    /** Creates a player in the store and mints an auth token (`sub` = player id). */
    private fun player(services: AppServices, username: String): Pair<Player, String> {
        val p = services.players.create(username, "hash-123", username, "avatar-1")
        return p to services.jwt.issue(p.id, username)
    }

    /** Builds the `/ws/pvp` request URL (with optional `?code=`) and bearer header. */
    private fun wsEndpoint(token: String?, code: String?): HttpRequestBuilder.() -> Unit = {
        url {
            path("ws/pvp")
            if (code != null) parameters.append("code", code)
        }
        if (token != null) header(HttpHeaders.Authorization, "Bearer $token")
    }

    /** Minimal app that installs only the `/ws/pvp` relay with a short reconnect window. */
    private fun Application.pvpSocketApp(
        services: AppServices,
        rooms: PvpRoomManager,
        reconnectWindow: Duration = 1.seconds,
    ) {
        install(WebSockets) {
            pingPeriod = 15.seconds
            timeout = 15.seconds
        }
        routing {
            pvpSocket(services, rooms, reconnectWindow)
        }
    }

    /** Creates a ready, in-progress room and returns its code. */
    private fun seedRoom(rooms: PvpRoomManager, hostId: String, challengerId: String): String {
        val host = rooms.create(hostId, DeckInput("Fire", 40, false), DeckSizeRule.RANGE_40_60, false)
        rooms.join(host.code, challengerId, DeckInput("Water", 40, false))
        rooms.setReady(host.code, hostId)
        rooms.setReady(host.code, challengerId)
        rooms.start(host.code)
        return host.code
    }

    // -- low-level client session helpers (Ktor 3.0.3 has no sendText/receiveText) ---

    private suspend fun DefaultClientWebSocketSession.sendFrame(text: String) =
        send(Frame.Text(text))

    private suspend fun DefaultClientWebSocketSession.readFrame(): String {
        val frame = incoming.receive()
        return (frame as? Frame.Text)?.readText()
            ?: error("expected a text frame but received $frame")
    }

    private fun typeOf(text: String): String =
        Json.parseToJsonElement(text).jsonObject["type"]!!.jsonPrimitive.content

    private fun reasonOf(text: String): String =
        Json.parseToJsonElement(text).jsonObject["reason"]!!.jsonPrimitive.content

    // -- tests ------------------------------------------------------------------

    @Test
    fun stateSeedIsRelayedAsInitToTheChallenger() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms)
        }
        val (alice, aliceToken) = player(services, "alice")
        val (bob, bobToken) = player(services, "bob")
        val code = seedRoom(rooms, alice.id, bob.id)

        val initialState = Json.parseToJsonElement("""{"turn":1,"host":"A","challenger":"B"}""")

        val connected = CompletableDeferred<Unit>()
        var received: String? = null
        val receiver = CoroutineScope(Dispatchers.Default).async {
            httpClient.ws(request = wsEndpoint(bobToken, code)) {
                connected.complete(Unit) // challenger connected
                received = readFrame() // INIT when the host seeds STATE
            }
        }
        connected.await()
        delay(settle) // deterministic: challenger is registered before the host seeds

        httpClient.ws(request = wsEndpoint(aliceToken, code)) {
            delay(settle) // deterministic: host is registered before it seeds STATE
            sendFrame("""{"type":"STATE","state":$initialState}""")
        }

        receiver.await()
        val text = received ?: error("challenger received no frame")
        assertEquals("INIT", typeOf(text))
        assertEquals(initialState, Json.parseToJsonElement(text).jsonObject["state"])
    }

    @Test
    fun actionIsRelayedToTheOpponent() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms)
        }
        val (alice, aliceToken) = player(services, "alice")
        val (bob, bobToken) = player(services, "bob")
        val code = seedRoom(rooms, alice.id, bob.id)

        val action = """{"type":"ACTION","action":{"kind":"PLAY_CARD","cardId":"x1"}}"""

        val connected = CompletableDeferred<Unit>()
        var received: String? = null
        val receiver = CoroutineScope(Dispatchers.Default).async {
            httpClient.ws(request = wsEndpoint(aliceToken, code)) {
                connected.complete(Unit) // host connected
                received = readFrame() // relayed action from the challenger
            }
        }
        connected.await()
        delay(settle) // deterministic: host is registered before the challenger sends

        httpClient.ws(request = wsEndpoint(bobToken, code)) {
            delay(settle) // deterministic: challenger is registered before it sends
            sendFrame(action)
        }

        receiver.await()
        val text = received ?: error("host received no frame")
        assertEquals(Json.parseToJsonElement(action).jsonObject, Json.parseToJsonElement(text).jsonObject)
    }

    @Test
    fun disconnectForfeitsToSurvivorAfterReconnectWindow() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms, reconnectWindow = 1.seconds)
        }
        val (alice, aliceToken) = player(services, "alice")
        val (bob, bobToken) = player(services, "bob")
        val code = seedRoom(rooms, alice.id, bob.id)

        val connected = CompletableDeferred<Unit>()
        var received: String? = null
        val receiver = CoroutineScope(Dispatchers.Default).async {
            httpClient.ws(request = wsEndpoint(aliceToken, code)) {
                connected.complete(Unit) // host connected
                received = readFrame() // FORFEIT after the challenger drops
            }
        }
        connected.await()
        delay(settle) // deterministic: host is registered before the challenger drops

        httpClient.ws(request = wsEndpoint(bobToken, code)) {
            delay(settle) // deterministic: challenger is registered before it drops
            // return from the block → the connection closes; the server schedules
            // the reconnect-window forfeit to the surviving host
        }

        receiver.await()
        val text = received ?: error("host received no frame")
        assertEquals("FORFEIT", typeOf(text))
        assertEquals("opponent_disconnected", reasonOf(text))
    }

    @Test
    fun leaveSignalsRoomClosedToRemainingOccupant() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms)
        }
        val (alice, aliceToken) = player(services, "alice")
        val (bob, bobToken) = player(services, "bob")
        val code = seedRoom(rooms, alice.id, bob.id)

        val connected = CompletableDeferred<Unit>()
        var received: String? = null
        val receiver = CoroutineScope(Dispatchers.Default).async {
            httpClient.ws(request = wsEndpoint(aliceToken, code)) {
                connected.complete(Unit) // host connected
                received = readFrame() // ROOM_CLOSED after the challenger leaves
            }
        }
        connected.await()
        delay(settle) // deterministic: host is registered before the challenger leaves

        httpClient.ws(request = wsEndpoint(bobToken, code)) {
            delay(settle) // deterministic: challenger is registered before it leaves
            sendFrame("""{"type":"LEAVE"}""")
        }

        receiver.await()
        val text = received ?: error("host received no frame")
        assertEquals("ROOM_CLOSED", typeOf(text))
    }

    @Test
    fun connectionWithoutTokenIsRejected() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms)
        }
        val (alice, aliceToken) = player(services, "alice")
        val code = seedRoom(rooms, alice.id, "challenger-uuid")

        var received: String? = null
        httpClient.ws(request = wsEndpoint(null, code)) {
            received = readFrame()
        }
        val text = received ?: error("expected an ERROR frame")
        val obj = Json.parseToJsonElement(text).jsonObject
        assertEquals("ERROR", typeOf(text))
        assertEquals("unauthorized", obj["code"]!!.jsonPrimitive.content)
    }

    @Test
    fun connectionWithoutRoomCodeIsRejected() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms)
        }
        val (alice, aliceToken) = player(services, "alice")

        var received: String? = null
        httpClient.ws(request = wsEndpoint(aliceToken, null)) {
            received = readFrame()
        }
        val text = received ?: error("expected an ERROR frame")
        val obj = Json.parseToJsonElement(text).jsonObject
        assertEquals("ERROR", typeOf(text))
        assertEquals("invalid_request", obj["code"]!!.jsonPrimitive.content)
    }

    @Test
    fun connectionByNonMemberIsRejected() = testApplication(Dispatchers.Default) {
        val rooms = PvpRoomManager()
        val httpClient = createClient {
            install(ClientWebSockets)
        }
        val services = services()
        application {
            pvpSocketApp(services, rooms)
        }
        val (alice, aliceToken) = player(services, "alice")
        val (bob, bobToken) = player(services, "bob")
        val code = seedRoom(rooms, alice.id, bob.id)

        val carol = player(services, "carol") // valid player, not a member of `code`

        var received: String? = null
        httpClient.ws(request = wsEndpoint(carol.second, code)) {
            received = readFrame()
        }
        val text = received ?: error("expected an ERROR frame")
        val obj = Json.parseToJsonElement(text).jsonObject
        assertEquals("ERROR", typeOf(text))
        assertEquals("not_found", obj["code"]!!.jsonPrimitive.content)
    }

}
