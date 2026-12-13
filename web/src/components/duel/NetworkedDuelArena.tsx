import React, { useCallback, useEffect, useMemo } from 'react';
import { Bot } from 'lucide-react';
import type { GameState, GameAction } from '../../engine/types';
import { step } from '../../engine/reducer';
import { initializeGame } from '../../engine/state';
import { usePresentationQueue } from '../../presentation/usePresentationQueue.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import { usePvpSocket } from '../../hooks/usePvpSocket';
import { getAuthToken } from '../../utils/apiClient';
import { getCivilization } from '../../utils/deckStats';
import { HandView } from './HandView';
import { BattleZoneView } from './BattleZoneView';
import { ShieldsRow } from './ShieldsRow';
import { buildFinishSummary } from './NetworkedDuelArena';

export interface NetworkedDuelArenaProps {
  /** The peer-to-peer battle WebSocket room code. */
  code: string;
  /** The local player's deck. */
  playerDeck: import('../types/card').Deck;
  /** The opponent's deck. */
  opponentDeck: import('../types/card').Deck;
  /** Invoked when the player leaves / the match concludes. */
  onLeave: () => void;
}

type NetworkAction =
  | GameAction
  | { type: 'INIT_STATE'; state: unknown };

const networkReducer = (state: GameState, action: NetworkAction): GameState => {
  if (action.type === 'INIT_STATE') {
    return action.state && typeof action.state === 'object'
      ? (action.state as GameState)
      : state;
  }
  return step(state, action as GameAction);
};

export const NetworkedDuelArena: FC<NetworkedDuelArenaProps> = ({
  code,
  playerDeck,
  opponentDeck,
  onLeave
}) => {
  const { user } = useAuth();

  const [recorded, setRecorded] = useState<boolean>(false);

  const handleInit = useCallback((_raw: unknown) => {}, []);
  const handleForfeit = useCallback(() => {}, []);
  const handleRoomClosed = useCallback(() => onLeave(), [onLeave]);

  const socket = usePvpSocket({
    token: getAuthToken() ?? '',
    code,
    onAction: handleInit,
    onInit: handleInit,
    onForfeit: handleForfeit,
    onRoomClosed: handleRoomClosed
  });

  const {
    canonicalState,
    viewState: state,
    dispatch,
    fastForward,
    flush,
    activeBeat,
    isPresenting
  } = usePresentationQueue<NetworkAction>({
    initialState: () => ({ type: 'noop' } as unknown as GameState),
    reducer: networkReducer,
    visualMode: 'lite',
    onBeatStart: () => {},
    onInstantUiTick: () => {}
  });

  const playerDeckName = useMemo(() => playerDeck.name ?? '', [playerDeck]);
  const opponentDeckName = useMemo(() => opponentDeck.name ?? '', [opponentDeck]);
  const primaryCiv = getPrimaryCivilization(playerDeck);

  useEffect(() => {
    if (state.winner !== null && !recorded) {
      setRecorded(true);
      const summary = buildFinishSummary(
        state,
        playerDeckName,
        opponentDeckName,
        code,
        user?.id ?? null,
        primaryCiv ?? null
      );
      void api.finishRoom(code, summary).catch(() => {});
    }
  }, [state.winner, recorded, playerDeckName, opponentDeckName, code, user, primaryCiv]);

  return (
    <div className="relative w-full h-full flex flex-row overflow-hidden bg-[#070b14] text-slate-100 select-none">
      <div className="flex flex-1 min-h-0 flex-col">
        {/* Opponent territory */}
        <div className="shrink-0 flex flex-col gap-1 w-full px-2 py-1">
          <div className="w-full flex items-center justify-center gap-2">
            <Bot className="w-3 h-3 text-rose-400 shrink-0" />
            <span className="text-[10px] font-cinzel font-bold text-slate-300 max-w-[140px] truncate">
              {opponentDeck.name ?? ''}
            </span>
          </div>
          <ShieldsRow
            owner="opponent"
            shields={state.players?.opponent?.shields ?? []}
            manaZone={state.players?.opponent?.manaZone ?? []}
            graveyard={state.players?.opponent?.graveyard ?? []}
            deck={state.players?.opponent?.deck ?? []}
            phase={state.phase}
            isPlayerTurn={state.activePlayer === 'player'}
          />
        </div>

        {/* Battlefield */}
        <div className="flex-1 min-h-0 w-full flex flex-col justify-center gap-1 px-2">
          <BattleZoneView
            owner="opponent"
            battleZone={state.players?.opponent?.battleZone ?? []}
            opponentBattleZone={state.players?.player?.battleZone ?? []}
            playerState={state.players?.opponent}
            opponentState={state.players?.player}
            gameState={state}
            turn={state.turn}
            phase={state.phase}
            activePlayer={state.activePlayer}
          />
          <BattleZoneView
            owner="player"
            battleZone={state.players?.player?.battleZone ?? []}
            opponentBattleZone={state.players?.opponent?.battleZone ?? []}
            playerState={state.players?.player}
            opponentState={state.players?.opponent}
            gameState={state}
            turn={state.turn}
            phase={state.phase}
            activePlayer={state.activePlayer}
          />
        </div>

        {/* Player territory */}
        <div className="shrink-0 flex flex-col gap-1 w-full px-2 py-1">
          <ShieldsRow
            owner="player"
            shields={state.players?.player?.shields ?? []}
            manaZone={state.players?.player?.manaZone ?? []}
            graveyard={state.players?.player?.graveyard ?? []}
            deck={state.players?.player?.deck ?? []}
            phase={state.phase}
            isPlayerTurn={state.activePlayer === 'player'}
            onToggleManaTap={(id, tap) => {
              dispatch({
                type: 'TOGGLE_MANA_TAP',
                player: 'player',
                cardInstanceId: id,
                forceTapped: tap
              });
            }}
          />
          <HandView
            hand={state.players?.player?.hand ?? []}
            owner="player"
            manaZone={state.players?.player?.manaZone ?? []}
            battleZone={state.players?.player?.battleZone ?? []}
            opponentBattleZone={state.players?.opponent?.battleZone ?? []}
            spellsCastThisTurn={state.players?.player?.spellsCastThisTurn ?? 0}
            isPlayerTurn={state.activePlayer === 'player'}
            phase={state.phase}
            manaChargedThisTurn={state.players?.player?.manaChargedThisTurn ?? false}
            onChargeMana={(id) => dispatch({ type: 'CHARGE_MANA', player: 'player', cardInstanceId: id })}
            onSummonCreature={(id) => dispatch({ type: 'SUMMON_CREATURE', player: 'player', cardInstanceId: id })}
            onCastSpell={(id) => dispatch({ type: 'CAST_SPELL', player: 'player', cardInstanceId: id })}
          />
        </div>
      </div>
    </div>
  );
}
