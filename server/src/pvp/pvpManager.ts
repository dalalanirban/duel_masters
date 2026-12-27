import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { initializeGame } from '../../../web/src/engine/state.ts';
import { step } from '../../../web/src/engine/reducer.ts';
import { canSeatDispatchAction } from '../../../web/src/engine/interactionHelpers.ts';
import { maskStateForSeat } from '../../../web/src/engine/networkMask.ts';
import type { GameAction, GameState, PlayerId } from '../../../web/src/engine/types.ts';
import type { LobbyConfig } from '../../../web/src/types/lobby.ts';
import { ValidationError } from '../security/validation.ts';
import { validateAndHydratePvpDeck } from './deckValidator.ts';
import { checkRoomEligibility } from './eligibility.ts';
import type {
  PublicRoomSummary,
  PvpRoomRecord,
  PvpRoomViewPayload
} from './pvpTypes.ts';
import type { PvpRoomStore } from './roomStore.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;

export class PvpHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extraPayload?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    extraPayload?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PvpHttpError';
    this.status = status;
    this.code = code;
    this.extraPayload = extraPayload;
  }
}

export interface RoomStreamSubscriber {
  id: string;
  seat: PlayerId;
  push: (eventName: string, seq: number, payload: PvpRoomViewPayload) => void;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function generateSeatToken(): string {
  return randomBytes(24).toString('base64url');
}

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function normalizeDisplayName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.length > 32) {
    throw new ValidationError('Display name must be at most 32 characters.');
  }
  return trimmed;
}

/**
 * Coerces a raw create-room payload into a `LobbyConfig`, defaulting to a
 * Gacha lobby. A `STANDARD` lobby must carry an explicit `allowGachaDecksInStandard`
 * boolean; anything else (missing, malformed, or an unsupported `lobbyMode`)
 * falls back to a Gacha lobby. See issue #82.
 */
function normalizeLobbyConfig(raw: unknown): LobbyConfig {
  if (typeof raw !== 'object' || raw === null) {
    return { lobbyMode: 'GACHA' };
  }
  const candidate = raw as { lobbyMode?: unknown; allowGachaDecksInStandard?: unknown };
  if (candidate.lobbyMode === 'STANDARD') {
    const allow = candidate.allowGachaDecksInStandard === true;
    return { lobbyMode: 'STANDARD', allowGachaDecksInStandard: allow };
  }
  return { lobbyMode: 'GACHA' };
}

function cryptoFloat(): number {
  return randomBytes(4).readUInt32BE(0) / 0x100000000;
}

/**
 * Executes engine transitions under a room lock while backing Math.random
 * with Node CSPRNG (`node:crypto`) for mid-match shuffles and random discards,
 * restoring Math.random unconditionally in `finally`.
 */
function withServerCsprng<T>(fn: () => T): T {
  const originalRandom = Math.random;
  Math.random = cryptoFloat;
  try {
    return fn();
  } finally {
    Math.random = originalRandom;
  }
}

export function toPublicRoomSummary(room: PvpRoomRecord, viewerSeat: PlayerId): PublicRoomSummary {
  const revealDeckNames = room.status === 'IN_PROGRESS' || room.status === 'FINISHED';
  return {
    code: room.code,
    status: room.status,
    seq: room.seq,
    viewerSeat,
    coinToss: room.coinToss,
    seats: {
      player: {
        joined: room.seats.player.joined,
        ready: room.seats.player.ready,
        displayName: room.seats.player.displayName,
        deckName: revealDeckNames || viewerSeat === 'player' ? room.seats.player.deckName : null
      },
      opponent: {
        joined: room.seats.opponent.joined,
        ready: room.seats.opponent.ready,
        displayName: room.seats.opponent.displayName,
        deckName: revealDeckNames || viewerSeat === 'opponent' ? room.seats.opponent.deckName : null
      }
    },
    lobbyMode: room.lobbyConfig.lobbyMode,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt
  };
}

export function buildSeatPayload(room: PvpRoomRecord, seat: PlayerId): PvpRoomViewPayload {
  return {
    roomCode: room.code,
    seat,
    seq: room.seq,
    status: room.status,
    room: toPublicRoomSummary(room, seat),
    state: room.state ? maskStateForSeat(room.state, seat) : null
  };
}

export class PvpRoomManager {
  private readonly store: PvpRoomStore;
  private readonly cache = new Map<string, PvpRoomRecord>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly subscribers = new Map<string, Set<RoomStreamSubscriber>>();

  constructor(store: PvpRoomStore) {
    this.store = store;
  }

  /**
   * Clears in-memory room cache (used in tests to verify transparent Postgres/store
   * rehydration across server restarts).
   */
  clearCacheForTest(): void {
    this.cache.clear();
  }

  private async withRoomLock<T>(rawCode: string, fn: () => Promise<T>): Promise<T> {
    const code = rawCode.trim().toUpperCase();
    const prev = this.locks.get(code) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    const tail = next.then(
      () => undefined,
      () => undefined
    );
    this.locks.set(code, tail);
    try {
      return await next;
    } finally {
      if (this.locks.get(code) === tail) {
        this.locks.delete(code);
      }
    }
  }

  private async loadRoomOrThrow(rawCode: string): Promise<PvpRoomRecord> {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      throw new PvpHttpError(404, 'room_not_found', 'PvP room not found.');
    }
    let room = this.cache.get(code) ?? null;
    if (!room) {
      room = await this.store.get(code);
      if (room) {
        this.cache.set(code, room);
      }
    }
    if (!room) {
      throw new PvpHttpError(404, 'room_not_found', `Room ${code} was not found.`);
    }
    return room;
  }

  private authenticateSeat(room: PvpRoomRecord, rawToken: string | null | undefined): PlayerId {
    if (!rawToken || !rawToken.trim()) {
      throw new PvpHttpError(401, 'unauthorized', 'A valid room seat token is required.');
    }
    const candidateDigest = Buffer.from(hashToken(rawToken.trim()), 'hex');
    for (const seat of ['player', 'opponent'] as const) {
      const storedHex = room.seats[seat].tokenHash;
      if (!storedHex) continue;
      const storedDigest = Buffer.from(storedHex, 'hex');
      if (storedDigest.length === candidateDigest.length && timingSafeEqual(storedDigest, candidateDigest)) {
        return seat;
      }
    }
    throw new PvpHttpError(401, 'unauthorized', 'Invalid or expired room seat token.');
  }

  private async saveAndBroadcast(room: PvpRoomRecord, eventName: string = 'room_state'): Promise<void> {
    room.updatedAt = new Date().toISOString();
    const saved = await this.store.save(room);
    this.cache.set(room.code, saved);
    const roomSubs = this.subscribers.get(room.code);
    if (!roomSubs || roomSubs.size === 0) return;
    for (const sub of roomSubs) {
      try {
        sub.push(eventName, saved.seq, buildSeatPayload(saved, sub.seat));
      } catch {
        // Closed stream writes are cleaned up via close handler
      }
    }
  }

  async createRoom(
    rawDisplayName?: unknown,
    rawLobbyConfig?: unknown
  ): Promise<{
    roomCode: string;
    seat: PlayerId;
    seatToken: string;
    seq: number;
    room: PublicRoomSummary;
  }> {
    const displayName = normalizeDisplayName(rawDisplayName, 'Player 1');
    const lobbyConfig = normalizeLobbyConfig(rawLobbyConfig);

    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateRoomCode();
      const existing = this.cache.get(code) ?? (await this.store.get(code));
      if (existing) continue;

      const seatToken = generateSeatToken();
      const now = new Date().toISOString();
      const room: PvpRoomRecord = {
        code,
        status: 'WAITING_FOR_PLAYER',
        seq: 0,
        seats: {
          player: {
            joined: true,
            ready: false,
            displayName,
            deckName: null,
            deck: null,
            tokenHash: hashToken(seatToken)
          },
          opponent: {
            joined: false,
            ready: false,
            displayName: 'Waiting...',
            deckName: null,
            deck: null,
            tokenHash: null
          }
        },
        coinToss: null,
        state: null,
        winner: null,
        lobbyConfig,
        createdAt: now,
        updatedAt: now
      };

      const created = await this.store.create(room);
      this.cache.set(created.code, created);
      return {
        roomCode: created.code,
        seat: 'player',
        seatToken,
        seq: created.seq,
        room: toPublicRoomSummary(created, 'player')
      };
    }

    throw new PvpHttpError(500, 'room_creation_failed', 'Unable to allocate a unique room code.');
  }

  async joinRoom(
    rawCode: string,
    rawDisplayName?: unknown
  ): Promise<{
    roomCode: string;
    seat: PlayerId;
    seatToken: string;
    seq: number;
    room: PublicRoomSummary;
  }> {
    const displayName = normalizeDisplayName(rawDisplayName, 'Player 2');
    return this.withRoomLock(rawCode, async () => {
      const room = await this.loadRoomOrThrow(rawCode);
      if (room.seats.opponent.joined) {
        throw new PvpHttpError(409, 'room_full', `Room ${room.code} already has two players.`);
      }

      const seatToken = generateSeatToken();
      room.seats.opponent = {
        joined: true,
        ready: false,
        displayName,
        deckName: null,
        deck: null,
        tokenHash: hashToken(seatToken)
      };
      if (room.status === 'WAITING_FOR_PLAYER') {
        room.status = 'DECK_SELECT';
      }
      room.seq += 1;
      await this.saveAndBroadcast(room);

      return {
        roomCode: room.code,
        seat: 'opponent',
        seatToken,
        seq: room.seq,
        room: toPublicRoomSummary(room, 'opponent')
      };
    });
  }

  async setReady(
    rawCode: string,
    seatToken: string | null | undefined,
    body: { deck?: unknown; ready?: unknown }
  ): Promise<PvpRoomViewPayload> {
    return this.withRoomLock(rawCode, async () => {
      const room = await this.loadRoomOrThrow(rawCode);
      const seat = this.authenticateSeat(room, seatToken);

      if (room.status === 'IN_PROGRESS' || room.status === 'FINISHED') {
        throw new PvpHttpError(409, 'match_already_started', 'Duel is already started in this room.');
      }

      if (body.ready === false) {
        room.seats[seat].ready = false;
        room.seq += 1;
        await this.saveAndBroadcast(room);
        return buildSeatPayload(room, seat);
      }

      const validatedDeck = validateAndHydratePvpDeck(body.deck);
      const eligibility = checkRoomEligibility(room.lobbyConfig, validatedDeck);
      if (!eligibility.eligible) {
        throw new ValidationError(eligibility.reason || 'Deck is not eligible for this lobby.');
      }
      room.seats[seat].deck = validatedDeck;
      room.seats[seat].deckName = validatedDeck.name;
      room.seats[seat].ready = true;

      if (room.seats.player.ready && room.seats.opponent.ready && room.seats.player.deck && room.seats.opponent.deck) {
        const coin = randomInt(0, 2);
        const startingPlayer: PlayerId = coin === 0 ? 'player' : 'opponent';
        const outcome: 'heads' | 'tails' = startingPlayer === 'player' ? 'heads' : 'tails';
        const gameState: GameState = withServerCsprng(() =>
          initializeGame(room.seats.player.deck!, room.seats.opponent.deck!, startingPlayer, {
            shuffle: true,
            seatControl: { player: 'human', opponent: 'human' }
          })
        );
        gameState.actionLog.push(
          `Server coin toss: ${outcome.toUpperCase()} — ${room.seats[startingPlayer].displayName} (${startingPlayer}) goes first!`
        );
        room.coinToss = {
          outcome,
          winnerSeat: startingPlayer,
          startingPlayer
        };
        room.state = gameState;
        room.winner = null;
        room.status = 'IN_PROGRESS';
      }

      room.seq += 1;
      await this.saveAndBroadcast(room);
      return buildSeatPayload(room, seat);
    });
  }

  async getState(
    rawCode: string,
    seatToken: string | null | undefined
  ): Promise<PvpRoomViewPayload> {
    return this.withRoomLock(rawCode, async () => {
      const room = await this.loadRoomOrThrow(rawCode);
      const seat = this.authenticateSeat(room, seatToken);
      return buildSeatPayload(room, seat);
    });
  }

  async subscribeStream(
    rawCode: string,
    seatToken: string | null | undefined,
    subscriber: Omit<RoomStreamSubscriber, 'seat'>
  ): Promise<{ initialPayload: PvpRoomViewPayload; unsubscribe: () => void }> {
    return this.withRoomLock(rawCode, async () => {
      const room = await this.loadRoomOrThrow(rawCode);
      const seat = this.authenticateSeat(room, seatToken);

      let roomSubs = this.subscribers.get(room.code);
      if (!roomSubs) {
        roomSubs = new Set();
        this.subscribers.set(room.code, roomSubs);
      }

      const fullSubscriber: RoomStreamSubscriber = {
        ...subscriber,
        seat
      };
      roomSubs.add(fullSubscriber);

      const unsubscribe = () => {
        const currentSet = this.subscribers.get(room.code);
        if (!currentSet) return;
        currentSet.delete(fullSubscriber);
        if (currentSet.size === 0) {
          this.subscribers.delete(room.code);
        }
      };

      return {
        initialPayload: buildSeatPayload(room, seat),
        unsubscribe
      };
    });
  }

  async dispatchAction(
    rawCode: string,
    seatToken: string | null | undefined,
    action: GameAction | undefined,
    expectedSeq?: number
  ): Promise<PvpRoomViewPayload> {
    if (!action || typeof action !== 'object' || typeof action.type !== 'string') {
      throw new ValidationError('Missing or invalid action payload.');
    }

    return this.withRoomLock(rawCode, async () => {
      const room = await this.loadRoomOrThrow(rawCode);
      const seat = this.authenticateSeat(room, seatToken);

      if (typeof expectedSeq === 'number' && expectedSeq !== room.seq) {
        throw new PvpHttpError(
          409,
          'stale_state',
          `Room state has advanced (expected seq ${expectedSeq}, current ${room.seq}).`,
          buildSeatPayload(room, seat) as unknown as Record<string, unknown>
        );
      }

      if (room.status !== 'IN_PROGRESS' || !room.state) {
        throw new PvpHttpError(409, 'match_not_in_progress', 'Match is not currently in progress.');
      }

      const authCheck = canSeatDispatchAction(room.state, seat, action);
      if (!authCheck.valid) {
        throw new PvpHttpError(400, 'action_rejected', authCheck.reason || 'Action is not legal.');
      }

      const normalizedAction: GameAction = {
        ...action,
        player: seat
      } as GameAction;

      const prevState = room.state;
      const nextState = withServerCsprng(() => step(prevState, normalizedAction));

      if (nextState === prevState) {
        throw new PvpHttpError(400, 'action_rejected', `Action ${action.type} had no effect.`);
      }

      const addedErrorLog =
        nextState.actionLog.length === prevState.actionLog.length + 1 &&
        nextState.actionLog[nextState.actionLog.length - 1]?.startsWith(
          `Action error (${action.type}):`
        );
      if (addedErrorLog) {
        const rawErr = nextState.actionLog[nextState.actionLog.length - 1];
        const prefix = `Action error (${action.type}): `;
        const reason = rawErr.startsWith(prefix) ? rawErr.slice(prefix.length) : rawErr;
        throw new PvpHttpError(400, 'action_rejected', reason);
      }

      room.state = nextState;
      if (nextState.winner) {
        room.winner = nextState.winner;
        room.status = 'FINISHED';
      }
      room.seq += 1;

      await this.saveAndBroadcast(room);
      return buildSeatPayload(room, seat);
    });
  }

  async requestRematch(
    rawCode: string,
    seatToken: string | null | undefined
  ): Promise<PvpRoomViewPayload> {
    return this.withRoomLock(rawCode, async () => {
      const room = await this.loadRoomOrThrow(rawCode);
      const seat = this.authenticateSeat(room, seatToken);

      if (room.status !== 'FINISHED' && !room.state?.winner) {
        throw new PvpHttpError(409, 'match_not_finished', 'Rematch is only available after a duel ends.');
      }

      room.status = room.seats.opponent.joined ? 'DECK_SELECT' : 'WAITING_FOR_PLAYER';
      room.state = null;
      room.winner = null;
      room.coinToss = null;
      room.seats.player.ready = false;
      room.seats.opponent.ready = false;
      room.seq += 1;

      await this.saveAndBroadcast(room);
      return buildSeatPayload(room, seat);
    });
  }
}
