import type { GameAction, GameState, PlayerId } from './types.ts';
import { canSeatDispatchAction, resolvePendingInteractionPlayer } from './interactionHelpers.ts';
import { maskStateForSeat } from './networkMask.ts';
import { step } from './reducer.ts';

export type ConnectionStatus = 'connected' | 'connecting' | 'reconnecting' | 'disconnected';

export interface MatchTransport {
  getState(): GameState;
  subscribe(listener: (state: GameState) => void): () => void;
  dispatch(action: GameAction): void | Promise<void>;
  readonly localSeat: PlayerId;
  readonly connectionStatus: ConnectionStatus;
  destroy?(): void;
}

export interface LocalAiTransportOptions {
  localSeat?: PlayerId;
}

export interface LocalHotseatTransportOptions {
  maskForViewer?: boolean;
  fixedLocalSeat?: PlayerId;
}

export interface HotseatMatchTransport extends MatchTransport {
  getAuthoritativeState(): GameState;
  getStateForSeat(seat: PlayerId): GameState;
}

function cloneHotseatInitialState(initialState: GameState): GameState {
  return {
    ...initialState,
    interactiveHuman: true,
    seatControl: {
      player: 'human',
      opponent: 'human'
    }
  };
}

/**
 * Synchronous in-process transport for single-player vs. Master AI matches.
 * Wraps the pure engine reducer cleanly without altering local gameplay semantics.
 */
export function createLocalAiTransport(
  initialState: GameState,
  options: LocalAiTransportOptions = {}
): MatchTransport {
  let currentState = initialState;
  const localSeat: PlayerId = options.localSeat ?? 'player';
  const listeners = new Set<(state: GameState) => void>();

  return {
    get localSeat(): PlayerId {
      return localSeat;
    },
    get connectionStatus(): ConnectionStatus {
      return 'connected';
    },
    getState(): GameState {
      return currentState;
    },
    subscribe(listener: (state: GameState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch(action: GameAction): void {
      const nextState = step(currentState, action);
      if (nextState !== currentState) {
        currentState = nextState;
        for (const listener of listeners) {
          listener(currentState);
        }
      }
    },
    destroy(): void {
      listeners.clear();
    }
  };
}

/**
 * Synchronous two-human local transport for dual-human verification and hotseat play.
 * Enforces authoritative seat ownership via `canSeatDispatchAction` and dynamically
 * aligns `localSeat` with whichever player holds turn control or the open interrupt.
 */
export function createLocalHotseatTransport(
  initialState: GameState,
  options: LocalHotseatTransportOptions = {}
): HotseatMatchTransport {
  let authoritativeState = cloneHotseatInitialState(initialState);
  const listeners = new Set<(state: GameState) => void>();

  const computeEngineActingSeat = (state: GameState): PlayerId => {
    if (state.pendingInteraction && state.pendingInteraction.type !== 'WAITING_FOR_OPPONENT') {
      return resolvePendingInteractionPlayer(state.pendingInteraction);
    }
    return state.activePlayer;
  };

  const computeCurrentSeat = (state: GameState): PlayerId =>
    options.fixedLocalSeat ?? computeEngineActingSeat(state);

  const getViewState = (): GameState => {
    const seat = computeCurrentSeat(authoritativeState);
    return options.maskForViewer ? maskStateForSeat(authoritativeState, seat) : authoritativeState;
  };

  return {
    get localSeat(): PlayerId {
      return computeCurrentSeat(authoritativeState);
    },
    get connectionStatus(): ConnectionStatus {
      return 'connected';
    },
    getState(): GameState {
      return getViewState();
    },
    getAuthoritativeState(): GameState {
      return authoritativeState;
    },
    getStateForSeat(seat: PlayerId): GameState {
      return maskStateForSeat(authoritativeState, seat);
    },
    subscribe(listener: (state: GameState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch(action: GameAction): void {
      const actingSeat =
        action.player ?? options.fixedLocalSeat ?? computeEngineActingSeat(authoritativeState);
      const auth = canSeatDispatchAction(authoritativeState, actingSeat, action);
      if (!auth.valid) {
        const nextErrState: GameState = {
          ...authoritativeState,
          actionLog: [
            ...authoritativeState.actionLog,
            `Action error (${action.type}): ${auth.reason}`
          ]
        };
        authoritativeState = nextErrState;
        const snapshot = getViewState();
        for (const listener of listeners) {
          listener(snapshot);
        }
        return;
      }

      const nextState = step(authoritativeState, { ...action, player: actingSeat });
      if (nextState !== authoritativeState) {
        authoritativeState = nextState;
        const snapshot = getViewState();
        for (const listener of listeners) {
          listener(snapshot);
        }
      }
    },
    destroy(): void {
      listeners.clear();
    }
  };
}
