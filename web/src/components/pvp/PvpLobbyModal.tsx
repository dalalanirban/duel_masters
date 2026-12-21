import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  Swords,
  Users,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import type { Deck } from '../../types/card.ts';
import type { ActiveMode } from '../../types/profile.ts';
import type { LobbyConfig } from '../../types/lobby.ts';
import type { ConnectionStatus } from '../../engine/transport.ts';
import { LEGAL_DECK_SIZE, validateDeckLegality } from '../../utils/deckStorage.ts';
import type {
  PvpRoomViewPayload,
  StoredPvpSession
} from '../../utils/pvpClient.ts';
import { isStandardLobby } from '../../types/lobby';
import { lobbyDeckEligibility } from '../../types/lobbyEligibility';
import { createLobbyConfig } from '../../types/lobby';

export interface PvpLobbyModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDisplayName: string;
  activeDeck: Deck;
  savedDecks: Deck[];
  presetDecks: Deck[];
  initialJoinCode?: string | null;
  storedSession: StoredPvpSession | null;
  activeRoomPayload: PvpRoomViewPayload | null;
  connectionStatus: ConnectionStatus;
  errorMessage: string | null;
  isBusy: boolean;
  lobbyConfig?: LobbyConfig;
  activeMode?: ActiveMode;
  onToggleAllowGachaDecksInStandard?: (allowed: boolean) => void;
  onCreateRoom: (displayName: string) => Promise<void>;
  onJoinRoom: (roomCode: string, displayName: string) => Promise<void>;
  onReconnectStored: () => Promise<void>;
  onDismissStoredSession: () => void;
  onSetReady: (deck: Deck | null, ready: boolean) => Promise<void>;
  onLeaveRoom: () => void;
}

export const PvpLobbyModal: React.FC<PvpLobbyModalProps> = ({
  isOpen,
  onClose,
  defaultDisplayName,
  activeDeck,
  savedDecks,
  presetDecks,
  initialJoinCode = null,
  storedSession,
  activeRoomPayload,
  connectionStatus,
  errorMessage,
  isBusy,
  lobbyConfig,
  activeMode,
  onToggleAllowGachaDecksInStandard,
  onCreateRoom,
  onJoinRoom,
  onReconnectStored,
  onDismissStoredSession,
  onSetReady,
  onLeaveRoom
}) => {
  const [displayName, setDisplayName] = useState<string>(defaultDisplayName || 'Duelist');
  const [joinCodeInput, setJoinCodeInput] = useState<string>(
    (initialJoinCode || '').trim().toUpperCase()
  );
  const [mode, setMode] = useState<'create' | 'join'>(initialJoinCode ? 'join' : 'create');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  // Sync URL ?room= code if modal opens after initial render
  React.useEffect(() => {
    if (isOpen && initialJoinCode && initialJoinCode.trim()) {
      setJoinCodeInput(initialJoinCode.trim().toUpperCase());
      setMode('join');
    }
  }, [isOpen, initialJoinCode]);

  const legalDecks = useMemo(() => {
    const out: Deck[] = [];
    const seenIds = new Set<string>();
    for (const candidate of [activeDeck, ...savedDecks, ...presetDecks]) {
      if (!candidate || seenIds.has(candidate.id)) continue;
      if (validateDeckLegality(candidate, { requiredTotalCards: LEGAL_DECK_SIZE }).isLegal) {
        seenIds.add(candidate.id);
        out.push(candidate);
      }
    }
    return out;
  }, [activeDeck, savedDecks, presetDecks]);

  const activeDeckCount = useMemo(
    () => activeDeck.items.reduce((sum, item) => sum + item.count, 0),
    [activeDeck]
  );
  const isActiveDeckExact40 = useMemo(
    () => validateDeckLegality(activeDeck, { requiredTotalCards: LEGAL_DECK_SIZE }).isLegal,
    [activeDeck]
  );

  const [selectedDeckId, setSelectedDeckId] = useState<string>(() => legalDecks[0]?.id || '');

  React.useEffect(() => {
    if (!legalDecks.some((d) => d.id === selectedDeckId)) {
      setSelectedDeckId(legalDecks[0]?.id || '');
    }
  }, [legalDecks, selectedDeckId]);

  if (!isOpen) return null;

  const selectedDeck = legalDecks.find((d) => d.id === selectedDeckId) ?? legalDecks[0] ?? null;

  const effectiveLobbyConfig = lobbyConfig ?? createLobbyConfig(activeMode ?? activeDeck.mode);
  const eligibility = lobbyDeckEligibility(effectiveLobbyConfig, selectedDeck);
  const allowGachaDecks = isStandardLobby(effectiveLobbyConfig)
    ? effectiveLobbyConfig.allowGachaDecksInStandard
    : false;

  const handleCopy = (kind: 'code' | 'link', text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedType(kind);
    setTimeout(() => setCopiedType(null), 2000);
  };

  const seatA = activeRoomPayload?.room.seats.player;
  const seatB = activeRoomPayload?.room.seats.opponent;
  const localSeat = activeRoomPayload?.seat ?? 'player';
  const isLocalReady = Boolean(activeRoomPayload?.room.seats[localSeat]?.ready);

  return (
    <div
      data-testid="pvp-lobby-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pvp-lobby-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
      onClick={activeRoomPayload ? undefined : onClose}
    >
      <div
        className="w-full max-w-xl max-h-[92vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5 text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-300 shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="pvp-lobby-title"
                className="font-cinzel font-extrabold text-lg tracking-wider text-white"
              >
                Online PvP Room
              </h2>
              <p className="text-xs text-slate-400">
                Server-authoritative 2-player duel over live SSE sync
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PvP Lobby"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auto-reconnect banner when a previous session is in sessionStorage */}
        {!activeRoomPayload && storedSession && (
          <div
            data-testid="pvp-reconnect-banner"
            className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-cinzel font-bold text-amber-200">
                Active Session Found: Room {storedSession.roomCode}
              </p>
              <p className="text-[11px] text-slate-300 truncate">
                Seat: {storedSession.seat === 'player' ? 'Player 1' : 'Player 2'} ({storedSession.displayName})
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="pvp-reconnect-btn"
                disabled={isBusy}
                onClick={() => void onReconnectStored()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-cinzel font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reconnect
              </button>
              <button
                type="button"
                onClick={onDismissStoredSession}
                className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        {!activeRoomPayload ? (
          /* ================= STAGE A: CREATE OR JOIN ================= */
          <div className="space-y-4">
            <div>
              <label
                htmlFor="pvp-display-name"
                className="block text-[10px] font-cinzel tracking-wider text-slate-400 uppercase mb-1"
              >
                Duelist Name
              </label>
              <input
                id="pvp-display-name"
                data-testid="pvp-display-name-input"
                type="text"
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your display name"
                className="w-full px-3 py-2 rounded-lg bg-slate-800/70 border border-slate-700/60 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
              />
            </div>

            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
              <button
                type="button"
                data-testid="pvp-tab-create"
                onClick={() => setMode('create')}
                className={`py-2 rounded-lg font-cinzel font-bold text-xs uppercase tracking-wider transition-all cursor-pointer ${
                  mode === 'create'
                    ? 'bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 shadow-md'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                Create Room
              </button>
              <button
                type="button"
                data-testid="pvp-tab-join"
                onClick={() => setMode('join')}
                className={`py-2 rounded-lg font-cinzel font-bold text-xs uppercase tracking-wider transition-all cursor-pointer ${
                  mode === 'join'
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-slate-950 shadow-md'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                Join by Code
              </button>
            </div>

            {mode === 'create' ? (
              <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-3">
                <p className="text-xs text-slate-300 leading-relaxed">
                  Create a private 6-character room code and share the invite link with your opponent.
                </p>
                <button
                  type="button"
                  data-testid="pvp-create-room-btn"
                  disabled={isBusy}
                  onClick={() => void onCreateRoom(displayName.trim() || 'Player 1')}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 font-cinzel font-black text-xs tracking-wider uppercase shadow-md shadow-amber-500/20 hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Swords className="w-4 h-4" />}
                  <span>Create Room</span>
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!joinCodeInput.trim() || isBusy) return;
                  void onJoinRoom(joinCodeInput.trim().toUpperCase(), displayName.trim() || 'Player 2');
                }}
                className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-3"
              >
                <div>
                  <label
                    htmlFor="pvp-room-code"
                    className="block text-[10px] font-cinzel tracking-wider text-slate-400 uppercase mb-1"
                  >
                    6-Character Room Code
                  </label>
                  <input
                    id="pvp-room-code"
                    data-testid="pvp-join-code-input"
                    type="text"
                    maxLength={8}
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="e.g. K7M9P2"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800/70 border border-slate-700/60 font-mono text-base tracking-[0.25em] uppercase text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="pvp-join-room-btn"
                  disabled={isBusy || joinCodeInput.trim().length < 4}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-slate-950 font-cinzel font-black text-xs tracking-wider uppercase shadow-md shadow-sky-500/20 hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                  <span>Join Room</span>
                </button>
              </form>
            )}
          </div>
        ) : (
          /* ================= STAGE B: ROOM WAITING & DECK READY ================= */
          <div className="space-y-4">
            {/* Room Code + Invite Copy + Status */}
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-cinzel uppercase tracking-wider text-slate-400 block">
                  Room Invite Code
                </span>
                <span
                  data-testid="pvp-room-code-display"
                  className="font-mono font-bold text-xl tracking-[0.25em] text-amber-300 tabular-nums"
                >
                  {activeRoomPayload.roomCode}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-mono border ${
                    connectionStatus === 'connected'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {connectionStatus === 'connected' ? (
                    <Wifi className="w-3 h-3" />
                  ) : (
                    <WifiOff className="w-3 h-3" />
                  )}
                  <span>{connectionStatus}</span>
                </span>

                <button
                  type="button"
                  onClick={() => handleCopy('code', activeRoomPayload.roomCode)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 cursor-pointer"
                >
                  {copiedType === 'code' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>Code</span>
                </button>

                <button
                  type="button"
                  data-testid="pvp-copy-link-btn"
                  onClick={() => {
                    const url =
                      typeof window !== 'undefined'
                        ? `${window.location.origin}/?tab=duel&room=${activeRoomPayload.roomCode}`
                        : `/?tab=duel&room=${activeRoomPayload.roomCode}`;
                    handleCopy('link', url);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-xs text-sky-200 cursor-pointer"
                >
                  {copiedType === 'link' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>Invite Link</span>
                </button>
              </div>
            </div>

            {/* Dual Seat Roster */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                { key: 'player' as const, label: 'Seat 1', info: seatA },
                { key: 'opponent' as const, label: 'Seat 2', info: seatB }
              ]).map((entry) => {
                const isYou = entry.key === localSeat;
                const info = entry.info;
                return (
                  <div
                    key={entry.key}
                    data-testid={`pvp-seat-${entry.key}`}
                    className={`rounded-xl p-3.5 border ${
                      isYou
                        ? 'bg-amber-500/5 border-amber-500/40'
                        : 'bg-slate-950/60 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[10px] font-cinzel font-bold uppercase tracking-wider text-slate-400">
                        {entry.label} {isYou ? '(You)' : ''}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          !info?.joined
                            ? 'bg-slate-800 text-slate-400'
                            : info.ready
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                        }`}
                      >
                        {!info?.joined ? 'Waiting' : info.ready ? 'Ready' : 'Picking Deck'}
                      </span>
                    </div>
                    <p className="font-cinzel font-bold text-sm text-white truncate">
                      {info?.joined ? info.displayName : 'Waiting for opponent...'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {info?.deckName || (info?.ready ? 'Deck locked' : 'No deck locked')}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* 40-Card Deck Selector */}
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pvp-deck-select"
                  className="text-[10px] font-cinzel font-bold tracking-wider uppercase text-slate-300 flex items-center gap-1.5"
                >
                  <Shield className="w-3.5 h-3.5 text-amber-400" />
                  Select Legal 40-Card Deck
                </label>
                <span className="text-[10px] font-mono text-slate-400">
                  Exact 40 cards · Max 4/name
                </span>
              </div>

              {!isActiveDeckExact40 && (
                <p className="text-[11px] text-amber-300/90">
                  Active builder deck &ldquo;{activeDeck.name}&rdquo; ({activeDeckCount} cards) must be
                  exactly 40 cards for PvP; choose a 40-card deck below.
                </p>
              )}

              <select
                id="pvp-deck-select"
                data-testid="pvp-deck-select"
                disabled={isLocalReady || isBusy}
                value={selectedDeck?.id || ''}
                onChange={(e) => setSelectedDeckId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-500 disabled:opacity-50"
              >
                {legalDecks.map((deck) => (
                  <option key={deck.id} value={deck.id}>
                    {deck.name} (40 cards)
                  </option>
                ))}
               </select>

              {/* Standard-only toggle: permit Gacha decks in a Standard room */}
              {isStandardLobby(effectiveLobbyConfig) && (
                <label
                  data-testid="pvp-allow-gacha-toggle"
                  className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={allowGachaDecks}
                    onChange={(e) =>
                      onToggleAllowGachaDecksInStandard?.(e.target.checked)
                    }
                    className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/40"
                  />
                  <span>Allow Gacha decks in this Standard room</span>
                </label>
              )}

              {/* Eligibility gate: block Ready with a reason when the deck cannot play in this lobby */}
              {!eligibility.eligible && (
                <p
                  role="alert"
                  data-testid="pvp-eligibility-reason"
                  className="text-[11px] text-rose-300/90 bg-rose-500/10 border border-rose-500/40 rounded-xl px-3 py-2"
                >
                  {eligibility.reason}
                </p>
              )}
            </div>

            {/* Footer Controls */}
            <div className="flex flex-col sm:flex-row items-center gap-2.5">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-500/40 text-xs font-cinzel font-bold uppercase tracking-wider text-rose-300 hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Room
              </button>

              {isLocalReady ? (
                <button
                  type="button"
                  data-testid="pvp-unready-btn"
                  disabled={isBusy}
                  onClick={() => void onSetReady(null, false)}
                  className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-cinzel font-bold uppercase tracking-wider text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  <span>Ready — Click to Change Deck</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="pvp-ready-btn"
                  disabled={isBusy || !selectedDeck || !eligibility.eligible}
                  onClick={() => selectedDeck && void onSetReady(selectedDeck, true)}
                  className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-cinzel font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Swords className="w-4 h-4" />}
                  <span>Lock Deck &amp; Ready</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
