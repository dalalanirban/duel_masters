import { useEffect, useRef, useState, useCallback } from 'react';
import type { GameAction } from '../engine/types.ts';

/**
 * Client-side hook for the peer-to-peer battle WebSocket. The engine owns the
 * rules; this relays each legal action between the two clients and seeds the
 * challenger with the initial game state. Auth is via the Bearer header; the
 * connection is scoped to a room code.
 */
/** Dispatch callbacks invoked on incoming server messages. */
export interface PvpSocketCallbacks {
  onAction?: (action: GameAction) => void;
  onInit?: (state: unknown) => void;
  onForfeit?: (reason: string) => void;
  onRoomClosed?: () => void;
}

/** Mount options for the battle WebSocket. */
export interface PvpSocketOptions extends PvpSocketCallbacks {
  token: string;
  code: string;
}

/** Control surface returned to the component. */
export interface PvpSocketControl {
  connected: boolean;
  join: () => void;
  sendAction: (action: GameAction) => void;
  leave: () => void;
  disconnect: () => void;
}

/** Builds the authenticated WebSocket URL for a room. */
export function buildPvpSocketUrl(code: string): string {
  return `/pvp/rooms/${encodeURIComponent(code)}/ws?code=${encodeURIComponent(code)}`;
}

/** Wraps a game action in a correctly-shaped `ACTION` message. */
export function buildPvpActionMessage(
  action: GameAction,
): { type: 'ACTION'; action: GameAction } {
  return { type: 'ACTION', action };
}

/**
 * Dispatches a parsed server message to the matching callback. Pure: no side
 * effects, so the message contract is testable without a live socket.
 */
export function handlePvpMessage(
  msg: { type: string; [key: string]: unknown },
  callbacks: PvpSocketCallbacks,
): void {
  switch (msg.type) {
    case 'INIT':
      callbacks.onInit?.(msg.state as never);
      break;
    case 'ACTION':
      callbacks.onAction?.(msg.action as GameAction);
      break;
    case 'FORFEIT':
      callbacks.onForfeit?.(msg.reason as string);
      break;
    case 'ROOM_CLOSED':
      callbacks.onRoomClosed?.();
      break;
    default:
      break;
  }
}

/**
 * Manages the battle WebSocket lifecycle. On mount it opens an authenticated
 * connection, dispatches incoming messages to the callbacks, and exposes a
 * control surface for sending actions / leaving / disconnecting.
 */
export function usePvpSocket(options: PvpSocketOptions): PvpSocketControl {
  const { token, code, onAction, onInit, onForfeit, onRoomClosed } = options;
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const ws = new WebSocket(buildPvpSocketUrl(code), {
      headers: { Authorization: `Bearer ${token}` },
    } as any);
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);
    ws.onmessage = (ev) => {
      let msg: { type: string; [key: string]: unknown };
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      handlePvpMessage(msg, { onAction, onInit, onForfeit, onRoomClosed });
    };
    ws.onclose = () => setConnected(false);

    return () => {
      ws.close();
    };
  }, [token, code, onAction, onInit, onForfeit, onRoomClosed]);

  const sendAction = useCallback((action: GameAction) => {
    wsRef.current?.send(JSON.stringify(buildPvpActionMessage(action)));
  }, []);

  const leave = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: 'LEAVE' }));
  }, []);

  const disconnect = useCallback(() => {
    wsRef.current?.close();
  }, []);

  return { connected, join: () => {}, sendAction, leave, disconnect };
}
