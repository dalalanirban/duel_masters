import type { Deck } from '../types/card.ts';
import type { LobbyConfig } from '../types/lobby.ts';
import type { GameAction, GameState, PlayerId } from '../engine/types.ts';
import type { ConnectionStatus, MatchTransport } from '../engine/transport.ts';
import { ApiError, getApiBaseUrl } from './apiClient.ts';

export const PVP_SESSION_STORAGE_KEY = 'dm_pvp_session_v1';

export type PvpRoomStatus = 'WAITING_FOR_PLAYER' | 'DECK_SELECT' | 'IN_PROGRESS' | 'FINISHED';

export interface PvpCoinToss {
  outcome: 'heads' | 'tails';
  winnerSeat: PlayerId;
  startingPlayer: PlayerId;
}

export interface PvpSeatPublicInfo {
  joined: boolean;
  ready: boolean;
  displayName: string;
  deckName: string | null;
}

export interface PvpRoomSummary {
  code: string;
  status: PvpRoomStatus;
  seq: number;
  viewerSeat: PlayerId;
  coinToss: PvpCoinToss | null;
  seats: Record<PlayerId, PvpSeatPublicInfo>;
  createdAt: string;
  updatedAt: string;
}

export interface PvpRoomViewPayload {
  roomCode: string;
  seat: PlayerId;
  seq: number;
  status: PvpRoomStatus;
  room: PvpRoomSummary;
  state: GameState | null;
}

export interface PvpCreateOrJoinResponse {
  roomCode: string;
  seat: PlayerId;
  seatToken: string;
  seq: number;
  room: PvpRoomSummary;
}

export interface StoredPvpSession {
  roomCode: string;
  seat: PlayerId;
  seatToken: string;
  displayName: string;
  deckId?: string;
  deckName?: string;
}

export class StalePvpStateError extends ApiError {
  readonly latestPayload: PvpRoomViewPayload;

  constructor(message: string, latestPayload: PvpRoomViewPayload) {
    super(409, 'stale_state', message);
    this.name = 'StalePvpStateError';
    this.latestPayload = latestPayload;
  }
}

export function loadStoredPvpSession(): StoredPvpSession | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(PVP_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPvpSession>;
    if (
      typeof parsed?.roomCode !== 'string' ||
      (parsed.seat !== 'player' && parsed.seat !== 'opponent') ||
      typeof parsed.seatToken !== 'string'
    ) {
      return null;
    }
    return {
      roomCode: parsed.roomCode.trim().toUpperCase(),
      seat: parsed.seat,
      seatToken: parsed.seatToken,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Duelist',
      ...(typeof parsed.deckId === 'string' ? { deckId: parsed.deckId } : {}),
      ...(typeof parsed.deckName === 'string' ? { deckName: parsed.deckName } : {})
    };
  } catch {
    return null;
  }
}

export function saveStoredPvpSession(session: StoredPvpSession | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (!session) {
      sessionStorage.removeItem(PVP_SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(PVP_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Private mode / Node tests — ignore cleanly.
  }
}

export function clearStoredPvpSession(): void {
  saveStoredPvpSession(null);
}

export function buildPvpUrl(path: string, baseUrl: string = getApiBaseUrl()): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function serializeDeckForPvp(deck: Deck): {
  deckName: string;
  cards: Array<{ cardId: string; count: number }>;
} {
  return {
    deckName: deck.name,
    cards: deck.items
      .filter((item) => item && item.card && item.count > 0)
      .map((item) => ({
        cardId: item.card.id,
        count: item.count
      }))
  };
}

export interface PvpRequestOptions {
  method?: string;
  body?: unknown;
  seatToken?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export async function pvpRequest<T>(path: string, options: PvpRequestOptions = {}): Promise<T> {
  const fetchFn = options.fetchImpl ?? fetch;
  const url = buildPvpUrl(path, options.baseUrl);
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.seatToken) {
    headers.Authorization = `Bearer ${options.seatToken}`;
  }

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
  } catch (err) {
    throw new ApiError(
      0,
      'network_error',
      err instanceof Error ? err.message : 'network request failed'
    );
  }

  if (!res.ok) {
    let code = `http_${res.status}`;
    let message = `request failed with status ${res.status}`;
    let rawJson: Record<string, unknown> | null = null;
    try {
      rawJson = (await res.json()) as Record<string, unknown> | null;
      const errObj = rawJson?.error as { code?: unknown; message?: unknown } | undefined;
      if (errObj) {
        if (typeof errObj.code === 'string' && errObj.code.length > 0) {
          code = errObj.code;
        }
        if (typeof errObj.message === 'string' && errObj.message.length > 0) {
          message = errObj.message;
        }
      }
    } catch {
      // Non-JSON response body
    }

    if (
      res.status === 409 &&
      code === 'stale_state' &&
      rawJson &&
      typeof rawJson.seq === 'number' &&
      rawJson.room
    ) {
      throw new StalePvpStateError(message, {
        roomCode: String(rawJson.roomCode ?? (rawJson.room as PvpRoomSummary).code),
        seat: (rawJson.seat as PlayerId) ?? (rawJson.room as PvpRoomSummary).viewerSeat,
        seq: rawJson.seq,
        status: (rawJson.status as PvpRoomStatus) ?? (rawJson.room as PvpRoomSummary).status,
        room: rawJson.room as PvpRoomSummary,
        state: (rawJson.state as GameState | null) ?? null
      });
    }

    throw new ApiError(res.status, code, message);
  }

  return (await res.json()) as T;
}

export const pvpApi = {
  createRoom(
    displayName?: string,
    opts?: { baseUrl?: string; fetchImpl?: typeof fetch; lobbyConfig?: LobbyConfig }
  ): Promise<PvpCreateOrJoinResponse> {
    const body = opts?.lobbyConfig
      ? { displayName, lobbyConfig: opts.lobbyConfig }
      : displayName
        ? { displayName }
        : {};
    return pvpRequest<PvpCreateOrJoinResponse>('/pvp/rooms', {
      method: 'POST',
      body,
      baseUrl: opts?.baseUrl,
      fetchImpl: opts?.fetchImpl
    });
  },

  joinRoom(
    roomCode: string,
    displayName?: string,
    opts?: { baseUrl?: string; fetchImpl?: typeof fetch }
  ): Promise<PvpCreateOrJoinResponse> {
    const code = encodeURIComponent(roomCode.trim().toUpperCase());
    return pvpRequest<PvpCreateOrJoinResponse>(`/pvp/rooms/${code}/join`, {
      method: 'POST',
      body: displayName ? { displayName } : {},
      baseUrl: opts?.baseUrl,
      fetchImpl: opts?.fetchImpl
    });
  },

  setReady(
    roomCode: string,
    seatToken: string,
    deck: Deck | null,
    ready: boolean = true,
    opts?: { baseUrl?: string; fetchImpl?: typeof fetch }
  ): Promise<PvpRoomViewPayload> {
    const code = encodeURIComponent(roomCode.trim().toUpperCase());
    return pvpRequest<PvpRoomViewPayload>(`/pvp/rooms/${code}/ready`, {
      method: 'POST',
      seatToken,
      body: ready && deck ? { ready: true, deck: serializeDeckForPvp(deck) } : { ready: false },
      baseUrl: opts?.baseUrl,
      fetchImpl: opts?.fetchImpl
    });
  },

  fetchRoomState(
    roomCode: string,
    seatToken: string,
    opts?: { baseUrl?: string; fetchImpl?: typeof fetch }
  ): Promise<PvpRoomViewPayload> {
    const code = encodeURIComponent(roomCode.trim().toUpperCase());
    return pvpRequest<PvpRoomViewPayload>(`/pvp/rooms/${code}/state`, {
      method: 'GET',
      seatToken,
      baseUrl: opts?.baseUrl,
      fetchImpl: opts?.fetchImpl
    });
  },

  dispatchAction(
    roomCode: string,
    seatToken: string,
    action: GameAction,
    expectedSeq?: number,
    opts?: { baseUrl?: string; fetchImpl?: typeof fetch }
  ): Promise<PvpRoomViewPayload> {
    const code = encodeURIComponent(roomCode.trim().toUpperCase());
    return pvpRequest<PvpRoomViewPayload>(`/pvp/rooms/${code}/action`, {
      method: 'POST',
      seatToken,
      body:
        expectedSeq !== undefined ? { action, expectedSeq } : { action },
      baseUrl: opts?.baseUrl,
      fetchImpl: opts?.fetchImpl
    });
  },

  requestRematch(
    roomCode: string,
    seatToken: string,
    opts?: { baseUrl?: string; fetchImpl?: typeof fetch }
  ): Promise<PvpRoomViewPayload> {
    const code = encodeURIComponent(roomCode.trim().toUpperCase());
    return pvpRequest<PvpRoomViewPayload>(`/pvp/rooms/${code}/rematch`, {
      method: 'POST',
      seatToken,
      body: {},
      baseUrl: opts?.baseUrl,
      fetchImpl: opts?.fetchImpl
    });
  }
};

export interface EventSourceLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  addEventListener(type: string, listener: (ev: { data: string }) => void): void;
  close(): void;
}

export type EventSourceConstructor = new (url: string) => EventSourceLike;

export interface SseMatchTransportOptions {
  roomCode: string;
  seat: PlayerId;
  seatToken: string;
  initialPayload: PvpRoomViewPayload;
  onActionError?: (message: string) => void;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  EventSourceImpl?: EventSourceConstructor;
  documentRef?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null;
}

export interface SsePvpTransport extends MatchTransport {
  readonly roomCode: string;
  readonly seatToken: string;
  getRoomPayload(): PvpRoomViewPayload;
  subscribeRoom(
    listener: (payload: PvpRoomViewPayload, status: ConnectionStatus) => void
  ): () => void;
  resync(): Promise<PvpRoomViewPayload | null>;
  setReady(deck: Deck | null, ready?: boolean): Promise<PvpRoomViewPayload>;
  requestRematch(): Promise<PvpRoomViewPayload>;
  destroy(): void;
}

const EMPTY_PLACEHOLDER_STATE: GameState = {
  turn: 1,
  activePlayer: 'player',
  phase: 'MANA_CHARGE',
  players: {
    player: {
      deck: [],
      hand: [],
      shields: [],
      manaZone: [],
      battleZone: [],
      graveyard: [],
      manaChargedThisTurn: false
    },
    opponent: {
      deck: [],
      hand: [],
      shields: [],
      manaZone: [],
      battleZone: [],
      graveyard: [],
      manaChargedThisTurn: false
    }
  },
  combatState: null,
  pendingInteraction: null,
  seatControl: { player: 'human', opponent: 'human' },
  winner: null,
  actionLog: []
};

export function createSseMatchTransport(options: SseMatchTransportOptions): SsePvpTransport {
  const roomCode = options.roomCode.trim().toUpperCase();
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const fetchImpl = options.fetchImpl ?? fetch;
  const EventSourceCtor: EventSourceConstructor | null =
    options.EventSourceImpl ??
    (typeof EventSource !== 'undefined' ? (EventSource as unknown as EventSourceConstructor) : null);
  const docRef =
    options.documentRef !== undefined
      ? options.documentRef
      : typeof document !== 'undefined'
      ? document
      : null;

  let currentPayload = options.initialPayload;
  let status: ConnectionStatus = 'connecting';
  let destroyed = false;
  let eventSource: EventSourceLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempt = 0;
  let dispatchQueue: Promise<void> = Promise.resolve();

  const stateListeners = new Set<(state: GameState) => void>();
  const roomListeners = new Set<(payload: PvpRoomViewPayload, connStatus: ConnectionStatus) => void>();

  const notifyRoomListeners = () => {
    for (const listener of roomListeners) {
      listener(currentPayload, status);
    }
  };

  const applyPayload = (incoming: PvpRoomViewPayload) => {
    if (incoming.seq < currentPayload.seq) {
      return;
    }
    const prevState = currentPayload.state;
    const isNewer = incoming.seq > currentPayload.seq || incoming.status !== currentPayload.status;
    if (!isNewer && prevState === incoming.state) {
      return;
    }
    currentPayload = incoming;
    notifyRoomListeners();
    if (incoming.state && incoming.state !== prevState) {
      for (const listener of stateListeners) {
        listener(incoming.state);
      }
    }
  };

  const setConnectionStatus = (nextStatus: ConnectionStatus) => {
    if (status === nextStatus) return;
    status = nextStatus;
    notifyRoomListeners();
  };

  const scheduleReconnect = () => {
    if (destroyed || reconnectTimer !== null) return;
    const delayMs = Math.min(10_000, 500 * Math.pow(2, reconnectAttempt));
    reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
    setConnectionStatus('reconnecting');
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (destroyed) return;
      void resync();
      connectStream();
    }, delayMs);
  };

  const connectStream = () => {
    if (destroyed || !EventSourceCtor) return;
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    const streamUrl = `${buildPvpUrl(`/pvp/rooms/${encodeURIComponent(roomCode)}/stream`, baseUrl)}?token=${encodeURIComponent(options.seatToken)}`;
    const es = new EventSourceCtor(streamUrl);
    eventSource = es;

    const handleFrame = (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as PvpRoomViewPayload;
        reconnectAttempt = 0;
        setConnectionStatus('connected');
        applyPayload(parsed);
      } catch {
        // Ignore malformed heartbeat/comment lines
      }
    };

    es.onopen = () => {
      if (destroyed) return;
      reconnectAttempt = 0;
      setConnectionStatus('connected');
    };
    es.addEventListener('room_state', (ev) => handleFrame(ev.data));
    es.onmessage = (ev) => handleFrame(ev.data);
    es.onerror = () => {
      if (destroyed) return;
      es.close();
      if (eventSource === es) {
        eventSource = null;
      }
      scheduleReconnect();
    };
  };

  const resync = async (): Promise<PvpRoomViewPayload | null> => {
    if (destroyed) return null;
    try {
      const latest = await pvpApi.fetchRoomState(roomCode, options.seatToken, {
        baseUrl,
        fetchImpl
      });
      if (!destroyed) {
        reconnectAttempt = 0;
        if (eventSource && eventSource.readyState === 1) {
          setConnectionStatus('connected');
        }
        applyPayload(latest);
      }
      return latest;
    } catch {
      return null;
    }
  };

  const handleVisibilityChange = () => {
    if (destroyed || !docRef || docRef.visibilityState !== 'visible') return;
    void resync();
    if (!eventSource || eventSource.readyState === 2) {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      connectStream();
    }
  };

  if (docRef) {
    docRef.addEventListener('visibilitychange', handleVisibilityChange);
  }
  connectStream();

  return {
    get roomCode(): string {
      return roomCode;
    },
    get seatToken(): string {
      return options.seatToken;
    },
    get localSeat(): PlayerId {
      return currentPayload.seat ?? options.seat;
    },
    get connectionStatus(): ConnectionStatus {
      return status;
    },
    getState(): GameState {
      return currentPayload.state ?? EMPTY_PLACEHOLDER_STATE;
    },
    getRoomPayload(): PvpRoomViewPayload {
      return currentPayload;
    },
    subscribe(listener: (state: GameState) => void): () => void {
      stateListeners.add(listener);
      return () => {
        stateListeners.delete(listener);
      };
    },
    subscribeRoom(
      listener: (payload: PvpRoomViewPayload, connStatus: ConnectionStatus) => void
    ): () => void {
      roomListeners.add(listener);
      return () => {
        roomListeners.delete(listener);
      };
    },
    dispatch(action: GameAction): Promise<void> {
      const run = dispatchQueue
        .catch(() => undefined)
        .then(async () => {
          if (destroyed) return;
          try {
            const nextPayload = await pvpApi.dispatchAction(
              roomCode,
              options.seatToken,
              action,
              currentPayload.seq,
              { baseUrl, fetchImpl }
            );
            applyPayload(nextPayload);
          } catch (err) {
            if (err instanceof StalePvpStateError) {
              applyPayload(err.latestPayload);
              options.onActionError?.('Board updated from server. Please confirm your move again.');
              return;
            }
            const msg = err instanceof Error ? err.message : 'Failed to send move.';
            options.onActionError?.(msg);
          }
        });
      dispatchQueue = run;
      return run;
    },
    resync,
    async setReady(deck: Deck | null, ready: boolean = true): Promise<PvpRoomViewPayload> {
      const next = await pvpApi.setReady(roomCode, options.seatToken, deck, ready, {
        baseUrl,
        fetchImpl
      });
      applyPayload(next);
      return next;
    },
    async requestRematch(): Promise<PvpRoomViewPayload> {
      const next = await pvpApi.requestRematch(roomCode, options.seatToken, {
        baseUrl,
        fetchImpl
      });
      applyPayload(next);
      return next;
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      setConnectionStatus('disconnected');
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (docRef) {
        docRef.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      stateListeners.clear();
      roomListeners.clear();
    }
  };
}
