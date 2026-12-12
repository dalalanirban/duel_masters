package com.duelmasters.backend.plugins

import com.duelmasters.backend.model.Player
import com.duelmasters.backend.security.JwtPrincipal
import com.duelmasters.backend.pvp.PvpRoomStore
import com.duelmasters.backend.services.AppServices
import io.ktor.http.HttpHeaders
import io.ktor.server.application.ApplicationCall
import io.ktor.server.routing.Route
import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.UUID
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

// ---------------------------------------------------------------------------
// PvP WebSocket signaling layer
// ---------------------------------------------------------------------------
//
// The web engine is the single source of truth for game rules, so the server
// never reimplements them. It treats `GameAction` and `GameState` payloads as
// opaque JSON: it relays each action to the opponent and streams the initial
// state to the challenger. The message contract (see the design doc):
//
//   client -> server: { "type": "ACTION", "action": <JsonElement> }
//                     { "type": "STATE",  "state":  <JsonElement> }  (host seeds the initial game state)
//                     { "type": "LEAVE" }
//   server -> client: { "type": "INIT",   "state":  <JsonElement> }  (seed to the challenger on match start)
//                     { "type": "ACTION", "action": <JsonElement> }  (relayed from the other player)
//                     { "type": "FORFEIT", "reason": String }        (awarded to the surviving player)
//                     { "type": "ROOM_CLOSED" }
//                     { "type": "ERROR", "code": String, "message": String }
//
// Auth is via the `Authorization: Bearer <token>` header; the connection is
// mapped to a room through the `?code=` query parameter.

/** One active socket connection, keyed by a random session id. */
private class Session(
    val id: String,
    val playerId: String,
    val code: String,
    val ws: DefaultWebSocketServerSession,
)

/**
 * Owns the per-room session registry and the relay/seed/forfeit logic for the
 * `/ws/pvp` endpoint. One instance is created per `module()` call; [scope] runs
 * the reconnect-window forfeit timers.
 */
class PvpWebSocketHandler(
    private val services: AppServices,
    private val rooms: PvpRoomStore,
    private val reconnectWindow: Duration = 30.seconds,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob()),
) {

    private val json = Json { ignoreUnknownKeys = true }

    private val lock = Any()
    private val sessions = mutableMapOf<String, Session>()
    private val roomMembers = mutableMapOf<String, MutableSet<String>>()
    private val seededStates = mutableMapOf<String, JsonElement>()
    private val pendingForfeits = mutableMapOf<String, Job>()

    /** Installs the `websocket("/ws/pvp")` route on the given [route] builder. */
    fun installPvpSocket(route: Route) {
        route.webSocket("/ws/pvp") {
            handleConnection(this)
        }
    }

    private suspend fun handleConnection(session: DefaultWebSocketServerSession) {
        val call = session.call

        val player = authenticate(call)
        if (player == null) {
            sendTextRaw(session, error("unauthorized", "a valid bearer token is required"))
            closeSessionRaw(session, CloseReason(CloseReason.Codes.VIOLATED_POLICY, "unauthorized"))
            return
        }

        val code = call.request.queryParameters["code"]
        if (code == null || code.isBlank()) {
            sendTextRaw(session, error("invalid_request", "missing room code in query"))
            closeSessionRaw(session, CloseReason(CloseReason.Codes.PROTOCOL_ERROR, "missing room code"))
            return
        }

        val room = rooms.get(code)
        if (room == null || (player.id != room.hostId && player.id != room.challengerId)) {
            sendTextRaw(session, error("not_found", "room $code not found"))
            closeSessionRaw(session, CloseReason(CloseReason.Codes.CANNOT_ACCEPT, "room not found"))
            return
        }

        // A returning player cancels any pending forfeit scheduled for them.
        val reconnectKey = "$code:${player.id}"
        synchronized(lock) {
            pendingForfeits[reconnectKey]?.let {
                it.cancel()
                pendingForfeits.remove(reconnectKey)
            }
        }

        val newSession = Session(UUID.randomUUID().toString(), player.id, code, session)
        var seed: JsonElement? = null
        synchronized(lock) {
            sessions[newSession.id] = newSession
            roomMembers.getOrPut(code) { mutableSetOf() }.add(newSession.id)
            // Late-connecting non-host member of an in-progress room: replay the seeded state.
            if (newSession.playerId != room.hostId) {
                seed = seededStates[code]
            }
        }
        seed?.let { state -> sendText(newSession, init(state)) }

        try {
            readLoop(newSession)
        } finally {
            handleDisconnect(newSession)
        }
    }

    /** Drains the incoming frame channel until the peer closes or errors. */
    private suspend fun readLoop(session: Session) {
        val incoming = session.ws.incoming
        while (true) {
            val frame = incoming.receive()
            when (frame) {
                is Frame.Text -> handleMessage(session, frame.readText())
                is Frame.Close -> {} // peer close frame: exit loop -> finally -> disconnect handling
                else -> {} // ping/pong/binary control frames: ignore
            }
        }
    }

    private fun authenticate(call: ApplicationCall): Player? {
        val token = call.request.headers[HttpHeaders.Authorization]
            ?.let { if (it.startsWith("Bearer ", ignoreCase = true)) it.substringAfter("Bearer ", it).trim() else it }
        val principal: JwtPrincipal? = token?.let { services.jwt.verify(it) }
        return principal?.let { services.players.findById(it.playerId) }
    }

    private suspend fun handleMessage(session: Session, text: String) {
        val obj = try {
            json.parseToJsonElement(text).jsonObject
        } catch (e: Throwable) {
            return
        }
        when ((obj["type"] as? JsonPrimitive)?.content) {
            "ACTION" -> {
                val action = obj["action"] as? JsonElement ?: return
                broadcastToOthers(session.id, action(action))
            }
            "STATE" -> {
                val state = obj["state"] as? JsonElement ?: return
                synchronized(lock) {
                    seededStates[session.code] = state
                }
                val others = occupantsExcluding(session.id)
                for (i in others.indices) {
                    sendTextRaw(others[i].ws, init(state))
                }
            }
            "LEAVE" -> handleLeave(session)
        }
    }

    private suspend fun handleLeave(session: Session) {
        val result = try {
            rooms.leave(session.code, session.playerId)
        } catch (e: Throwable) {
            return
        }
        // The remaining occupant is told the room is closed / no longer usable.
        // Resolve occupants BEFORE removing this session: occupantsExcluding reads
        // the excluded session's code from the registry, which removeSession clears.
        val others = occupantsExcluding(session.id)
        synchronized(lock) {
            removeSession(session.id)
        }
        for (i in others.indices) {
            sendTextRaw(others[i].ws, roomClosed())
        }
        result
    }

    private suspend fun handleDisconnect(session: Session) {
        val code = session.code
        synchronized(lock) {
            removeSession(session.id)
            val others = occupantsByPlayer(session.playerId)
            if (others.isNotEmpty()) {
                val key = "$code:${session.playerId}"
                pendingForfeits[key]?.let {
                    it.cancel()
                    pendingForfeits.remove(key)
                }
                // Reconnect window: if the opponent does not return, forfeit to the survivor.
                pendingForfeits[key] = scope.launch {
                    delay(reconnectWindow)
                    val s = synchronized(lock) {
                        pendingForfeits.remove(key)
                        val survivors = occupantsByPlayer(session.playerId)
                        if (survivors.size == 1) {
                            val winner = survivors.first()
                            runCatching { rooms.forfeit(code, winner.playerId) }
                            winner
                        } else {
                            null
                        }
                    }
                    s?.let { sendText(it, forfeit("opponent_disconnected")) }
                }
            }
        }
    }

    // -- registry helpers (must be called while holding [lock]) --------------

    private fun removeSession(sessionId: String) {
        val s = sessions.remove(sessionId) ?: return
        roomMembers[s.code]?.remove(sessionId)
        if (roomMembers[s.code].isNullOrEmpty()) roomMembers.remove(s.code)
    }

    /** All sessions for a room except [excludeSessionId]. */
    private fun occupantsExcluding(excludeSessionId: String): List<Session> {
        val ids = roomMembers[sessionCodeOf(excludeSessionId)] ?: return emptyList()
        return ids.mapNotNull { sessions[it] }?.filter { it.id != excludeSessionId } ?: emptyList()
    }

    /** All sessions for a room whose player is not [excludePlayerId]. */
    private fun occupantsByPlayer(excludePlayerId: String): List<Session> {
        val ids = roomMembers.values.flatten()
        return ids.mapNotNull { sessions[it] }?.filter { it.playerId != excludePlayerId } ?: emptyList()
    }

    private fun sessionCodeOf(sessionId: String) = sessions[sessionId]?.code

    // -- message builders ---------------------------------------------------

    private fun init(state: JsonElement): String =
        encode(mapOf("type" to "INIT", "state" to state))

    private fun action(action: JsonElement): String =
        encode(mapOf("type" to "ACTION", "action" to action))

    private fun forfeit(reason: String): String =
        encode(mapOf("type" to "FORFEIT", "reason" to reason))

    private fun roomClosed(): String =
        encode(mapOf("type" to "ROOM_CLOSED"))

    private fun error(code: String, message: String): String =
        encode(mapOf("type" to "ERROR", "code" to code, "message" to message))

    private fun encode(fields: Map<String, Any>): String {
        val obj = JsonObject(fields.mapValues { it.value as? JsonElement ?: JsonPrimitive(it.value.toString()) })
        return json.encodeToString(obj)
    }

    // -- low-level suspend IO (operate on the raw Ktor session) -------------

    private suspend fun sendTextRaw(ws: DefaultWebSocketServerSession, text: String) {
        runCatching { ws.send(Frame.Text(text)) }
    }

    private suspend fun closeSessionRaw(ws: DefaultWebSocketServerSession, reason: CloseReason) {
        runCatching { ws.close(reason) }
    }

    // -- Session wrappers ---------------------------------------------------

    private suspend fun sendText(session: Session, text: String) = sendTextRaw(session.ws, text)

    private suspend fun closeSession(session: Session, reason: CloseReason) = closeSessionRaw(session.ws, reason)

    private suspend fun broadcastToOthers(excludeSessionId: String, text: String) {
        val others = occupantsExcluding(excludeSessionId)
        for (i in others.indices) {
            sendTextRaw(others[i].ws, text)
        }
    }
}

/** Installs the `/ws/pvp` websocket handler. [reconnectWindow] bounds the disconnect grace period. */
fun Route.pvpSocket(
    services: AppServices,
    rooms: PvpRoomStore,
    reconnectWindow: Duration = 30.seconds,
) {
    PvpWebSocketHandler(services, rooms, reconnectWindow).installPvpSocket(this)
}
