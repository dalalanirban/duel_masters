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
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] bg-dark-surface-container-lowest/80 backdrop-blur-md font-body"
      onClick={activeRoomPayload ? undefined : onClose}
    >
      <div
        className="w-full max-w-xl max-h-[92dvh] flex flex-col overflow-hidden bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl shadow-2xl text-dark-on-surface"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-6 sm:pb-4 border-b border-dark-outline-variant/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-dark-primary-container/30 border border-dark-primary/45 text-dark-primary shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="pvp-lobby-title"
                className="font-display font-bold text-lg tracking-wider text-dark-on-surface"
              >
                Online PvP Room
              </h2>
              <p className="text-xs text-dark-on-surface-variant">
                Server-authoritative 2-player duel over live SSE sync
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PvP Lobby"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-4 py-4 sm:px-6 sm:py-5 space-y-4 sm:space-y-5">

        {/* Auto-reconnect banner when a previous session is in sessionStorage */}
        {!activeRoomPayload && storedSession && (
          <div
            data-testid="pvp-reconnect-banner"
            className="rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 p-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-display font-bold text-dark-on-secondary-container">
                Active Session Found: Room{' '}
                <span className="font-arena-mono tabular-nums">{storedSession.roomCode}</span>
              </p>
              <p className="text-[11px] text-dark-on-surface-variant truncate">
                Seat: {storedSession.seat === 'player' ? 'Player 1' : 'Player 2'} ({storedSession.displayName})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="pvp-reconnect-btn"
                disabled={isBusy}
                onClick={() => void onReconnectStored()}
                className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-secondary hover:brightness-110 text-dark-on-secondary font-display font-bold text-xs cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reconnect
              </button>
              <button
                type="button"
                onClick={onDismissStoredSession}
                className="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-dark-outline-variant text-xs text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl bg-dark-error-container/35 border border-dark-error/45 text-xs text-dark-error"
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
                className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1"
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
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              />
            </div>

            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/60">
              <button
                type="button"
                data-testid="pvp-tab-create"
                onClick={() => setMode('create')}
                className={`min-h-[40px] sm:min-h-0 py-2 rounded-lg font-display font-bold text-xs uppercase tracking-wider transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                  mode === 'create'
                    ? 'bg-dark-secondary text-dark-on-secondary shadow-md'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
                }`}
              >
                Create Room
              </button>
              <button
                type="button"
                data-testid="pvp-tab-join"
                onClick={() => setMode('join')}
                className={`min-h-[40px] sm:min-h-0 py-2 rounded-lg font-display font-bold text-xs uppercase tracking-wider transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                  mode === 'join'
                    ? 'bg-dark-primary text-dark-on-primary shadow-md'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high'
                }`}
              >
                Join by Code
              </button>
            </div>

            {mode === 'create' ? (
              <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant p-4 space-y-3">
                <p className="text-xs text-dark-on-surface-variant leading-relaxed">
                  Create a private 6-character room code and share the invite link with your opponent.
                </p>
                <button
                  type="button"
                  data-testid="pvp-create-room-btn"
                  disabled={isBusy}
                  onClick={() => void onCreateRoom(displayName.trim() || 'Player 1')}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-dark-secondary text-dark-on-secondary font-display font-bold text-xs tracking-wider uppercase shadow-md hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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
                className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant p-4 space-y-3"
              >
                <div>
                  <label
                    htmlFor="pvp-room-code"
                    className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1"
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
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container border border-dark-outline-variant font-arena-mono tabular-nums text-base tracking-[0.2em] sm:tracking-[0.25em] uppercase text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="pvp-join-room-btn"
                  disabled={isBusy || joinCodeInput.trim().length < 4}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-dark-primary text-dark-on-primary font-display font-bold text-xs tracking-wider uppercase shadow-md hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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
            <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-display font-semibold uppercase tracking-wider text-dark-on-surface-variant block">
                  Room Invite Code
                </span>
                <span
                  data-testid="pvp-room-code-display"
                  className="font-arena-mono font-bold text-lg sm:text-xl tracking-[0.2em] sm:tracking-[0.25em] text-dark-secondary tabular-nums break-all sm:break-normal"
                >
                  {activeRoomPayload.roomCode}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-arena-mono border ${
                    connectionStatus === 'connected'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-dark-tertiary-container/25 border-dark-tertiary/45 text-dark-tertiary'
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
                  className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant text-xs text-dark-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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
                  className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-lg bg-dark-primary-container/30 hover:bg-dark-primary-container/45 border border-dark-primary/45 text-xs text-dark-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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
                        ? 'bg-dark-secondary-container/15 border-dark-secondary/45'
                        : 'bg-dark-surface-container-lowest border-dark-outline-variant'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[10px] font-display font-bold uppercase tracking-wider text-dark-on-surface-variant">
                        {entry.label} {isYou ? '(You)' : ''}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          !info?.joined
                            ? 'bg-dark-surface-container-high text-dark-outline'
                            : info.ready
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                            : 'bg-dark-tertiary-container/25 text-dark-tertiary border border-dark-tertiary/45'
                        }`}
                      >
                        {!info?.joined ? 'Waiting' : info.ready ? 'Ready' : 'Picking Deck'}
                      </span>
                    </div>
                    <p className="font-display font-bold text-sm text-dark-on-surface truncate">
                      {info?.joined ? info.displayName : 'Waiting for opponent...'}
                    </p>
                    <p className="text-[11px] text-dark-on-surface-variant truncate mt-0.5">
                      {info?.deckName || (info?.ready ? 'Deck locked' : 'No deck locked')}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* 40-Card Deck Selector */}
            <div className="rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label
                  htmlFor="pvp-deck-select"
                  className="text-[10px] font-display font-bold tracking-wider uppercase text-dark-on-surface flex items-center gap-1.5"
                >
                  <Shield className="w-3.5 h-3.5 text-dark-secondary shrink-0" />
                  Select Legal 40-Card Deck
                </label>
                <span className="text-[10px] font-arena-mono text-dark-outline tabular-nums">
                  Exact 40 cards · Max 4/name
                </span>
              </div>

              {!isActiveDeckExact40 && (
                <p className="text-[11px] text-dark-tertiary break-words">
                  Active builder deck &ldquo;{activeDeck.name}&rdquo; (
                  <span className="font-arena-mono tabular-nums">{activeDeckCount}</span> cards) must be
                  exactly 40 cards for PvP; choose a 40-card deck below.
                </p>
              )}

              <select
                id="pvp-deck-select"
                data-testid="pvp-deck-select"
                disabled={isLocalReady || isBusy}
                value={selectedDeck?.id || ''}
                onChange={(e) => setSelectedDeckId(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70 disabled:opacity-50"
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
                  className="flex items-center gap-2.5 min-h-[40px] sm:min-h-0 py-1 text-xs sm:text-[11px] text-dark-on-surface-variant cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={allowGachaDecks}
                    onChange={(e) =>
                      onToggleAllowGachaDecksInStandard?.(e.target.checked)
                    }
                    className="w-4 h-4 shrink-0 rounded border-dark-outline-variant bg-dark-surface-container accent-dark-primary text-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  />
                  <span>Allow Gacha decks in this Standard room</span>
                </label>
              )}

              {/* Eligibility gate: block Ready with a reason when the deck cannot play in this lobby */}
              {!eligibility.eligible && (
                <p
                  role="alert"
                  data-testid="pvp-eligibility-reason"
                  className="text-[11px] text-dark-error bg-dark-error-container/35 border border-dark-error/45 rounded-xl px-3 py-2 break-words"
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
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-dark-error/45 text-xs font-display font-bold uppercase tracking-wider text-dark-error hover:bg-dark-error-container/35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                Leave Room
              </button>

              {isLocalReady ? (
                <button
                  type="button"
                  data-testid="pvp-unready-btn"
                  disabled={isBusy}
                  onClick={() => void onSetReady(null, false)}
                  className="w-full sm:flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline/60 text-xs font-display font-bold uppercase tracking-wider text-dark-on-surface cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-dark-secondary shrink-0" />
                  <span>Ready — Click to Change Deck</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="pvp-ready-btn"
                  disabled={isBusy || !selectedDeck || !eligibility.eligible}
                  onClick={() => selectedDeck && void onSetReady(selectedDeck, true)}
                  className="w-full sm:flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-dark-primary hover:brightness-110 text-dark-on-primary font-display font-bold text-xs uppercase tracking-wider shadow-lg cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  {isBusy ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Swords className="w-4 h-4 shrink-0" />}
                  <span>Lock Deck &amp; Ready</span>
                </button>
              )}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
