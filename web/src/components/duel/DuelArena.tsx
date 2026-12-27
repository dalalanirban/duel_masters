import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { Sparkles, Swords, Shield, Zap, X, Eye, ScrollText, Bot, CheckCircle2, Layers, Volume2, VolumeX, AlertTriangle, RotateCcw, History, Users, Flag } from 'lucide-react';
import { LazyMotion, MotionConfig, domMax, m, AnimatePresence } from 'motion/react';
import type { Deck, CardDefinition } from '../../types/card';
import { createLobbyConfig } from '../../types/lobby';
import type { PlayerId, GameState, GameAction, CreatureInstance } from '../../engine/types';
import { initializeGame } from '../../engine/state';
import {
  flipStartingCoin,
  resolveStartingPlayerFromToss,
  type CoinTossOutcome
} from '../../engine/coinToss';
import { step } from '../../engine/reducer';
import { isSeatHuman } from '../../engine/interactionHelpers';
import type { ConnectionStatus, MatchTransport } from '../../engine/transport';
import {
  clearStoredPvpSession,
  createSseMatchTransport,
  loadStoredPvpSession,
  pvpApi,
  saveStoredPvpSession,
  type PvpRoomViewPayload,
  type SsePvpTransport,
  type StoredPvpSession
} from '../../utils/pvpClient.ts';
import { ApiError } from '../../utils/apiClient.ts';
import { PvpLobbyModal } from '../pvp/PvpLobbyModal.tsx';
import { getAiAction } from '../../engine/ai';
import {
  canPayManaCost,
  getEffectiveManaCost,
  validateManualManaSelection
} from '../../engine/mana';
import { getCardCivilizations, getOpponentId } from '../../engine/cardUtils';
import {
  canSummonCreature,
  isValidEvolutionBait,
  isEvolutionCreature,
  isVortexEvolution,
  findAllValidVortexBaitPairs
} from '../../engine/evolution';
import {
  getCreatureBreakerCount,
  canCreatureAttack,
  getCreatureEffectivePower,
  hasMandatoryAttackers
} from '../../engine/combat';
import { getSpellTargetRequirement } from '../../engine/targeting';
import { canCastSpell } from '../../engine/spells';
import { canActivateTapAbility, getAvailableTapAbilities } from '../../engine/tapAbilities';
import {
  pickRandomOpponentDeck,
  RANDOM_AI_DECK_OPTION_VALUE,
  resolvePendingInteractionPlayer,
  shouldAiActForState
} from './interactionUiHelpers';
import {
  getRegisteredCardCatalog,
  getRegisteredCardById,
  validateDeckLegality
} from '../../data/cardCatalogCore';
import { CardInspectorPane } from './CardInspectorPane';
import { DuelLogPane } from './DuelLogPane';
import { ShieldsRow } from './ShieldsRow';
import { BattleZoneView } from './BattleZoneView';
import { HandView } from './HandView';
import { TriggerModal } from './TriggerModal';
import { BlockerModal } from './BlockerModal';
import { GameOverModal } from './GameOverModal';
import { OptionalChoiceModal } from './OptionalChoiceModal';
import { DeckSearchModal } from './DeckSearchModal';
import { ZoneSelectionModal } from './ZoneSelectionModal';
import { SilentSkillModal } from './SilentSkillModal';
import { CoinTossModal } from './CoinTossModal';
import { MidlineControlAnchor } from './MidlineControlAnchor.tsx';
import { UtilityCornerPill } from './UtilityCornerPill.tsx';
import { PlayerClockBadge } from './PlayerClockBadge.tsx';
import { TraumaViewport } from './TraumaViewport.tsx';
import { AnimeCutInOverlay } from './AnimeCutInOverlay.tsx';
import {
  resolveInitialVisualMode,
  persistVisualMode,
  probeWebGL2
} from '../../presentation/visualMode.ts';
import type { VisualMode, PresentationBeat } from '../../presentation/types.ts';
import { usePresentationQueue } from '../../presentation/usePresentationQueue.ts';
import {
  createAudioEngine,
  AUDIO_VOLUME_STORAGE_KEY,
  AUDIO_MUTED_STORAGE_KEY,
  type AudioEngine
} from '../../audio/AudioEngine.ts';
import { StageAnchorRegistry } from '../../vfx/anchorRegistry.ts';
import { useMatchHistory } from '../../hooks/useMatchHistory.ts';
import { buildMatchRecord } from './matchRecordFactory.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import { syncMatchToServer } from '../../utils/matchSync.ts';
import { getPrimaryCivilization } from '../../utils/deckStats.ts';

const LazyThreeVfxStage = React.lazy(() => import('../../vfx/ThreeVfxStage.tsx'));

export interface PvpMatchMetadata {
  roomCode: string;
  seat: PlayerId;
  localDisplayName: string;
  opponentDisplayName: string;
  localDeckName: string;
  opponentDeckName: string;
  localDeck?: Deck | null;
  connectionStatus: ConnectionStatus;
  onConcede: () => void;
  onRematch: () => void;
  onLeaveRoom: () => void;
}

interface DuelArenaProps {
  activeDeck: Deck;
  savedDecks?: Deck[];
  presetDecks?: Deck[];
  cardMap?: Map<string, CardDefinition>;
  isTabActive?: boolean;
  transport?: MatchTransport;
  initialRoomCode?: string | null;
  pvpMeta?: PvpMatchMetadata;
  externalToast?: { id: number; text: string } | null;
  onOpenPvpLobby?: () => void;
  onNavigateToBuilder?: () => void;
  onNavigateToMatchHistory?: () => void;
  /**
   * When set, the arena resolves this opponent deck by name (from the available
   * opponent decks) and restarts with it — used by the Match History "Rematch"
   * action. Cleared once resolved via `onRematchResolved`.
   */
  pendingRematchDeckName?: string | null;
  /** Called once a pending rematch deck has been resolved (found or fell back). */
  onRematchResolved?: () => void;
}

function getDeckFingerprint(deck: Deck): string {
  const counts = [...deck.items]
    .sort((a, b) => a.card.id.localeCompare(b.card.id))
    .map((item) => `${item.card.id}:${item.count}`)
    .join(',');
  return `${deck.id}|${deck.name}|${counts}`;
}

type ArenaAction =
  | GameAction
  | { type: 'RESET_GAME'; playerDeck: Deck; opponentDeck: Deck; startingPlayer?: PlayerId };

const arenaReducer = (currentState: GameState, action: ArenaAction): GameState => {
  if (action.type === 'RESET_GAME') {
    return initializeGame(
      action.playerDeck,
      action.opponentDeck,
      action.startingPlayer ?? 'player',
      { interactiveHuman: true }
    );
  }
  return step(currentState, action as GameAction);
};

const DuelArenaCore: React.FC<DuelArenaProps> = ({
  activeDeck,
  savedDecks,
  presetDecks,
  cardMap,
  isTabActive = true,
  transport,
  pvpMeta,
  externalToast,
  onOpenPvpLobby,
  onNavigateToBuilder,
  onNavigateToMatchHistory,
  pendingRematchDeckName,
  onRematchResolved
}) => {
  const isTabActiveRef = useRef<boolean>(isTabActive);
  isTabActiveRef.current = isTabActive;
  const [transportSeat, setTransportSeat] = useState<PlayerId>(() => transport?.localSeat ?? 'player');
  const localSeat: PlayerId = transport ? transportSeat : 'player';
  const remoteSeat: PlayerId = localSeat === 'player' ? 'opponent' : 'player';
  const localSeatRef = useRef<PlayerId>(localSeat);
  localSeatRef.current = localSeat;
  const resolvedPresetDecks = useMemo(
    () => presetDecks ?? getRegisteredCardCatalog()?.presetDecks ?? [],
    [presetDecks]
  );

  // Available opponent decks (legal presets + saved 40+ card decks respecting 4-copy canonical limit)
  const availableOpponentDecks = useMemo(() => {
    const list: Deck[] = resolvedPresetDecks.filter(
      (deck) => validateDeckLegality(deck).isLegal
    );
    if (savedDecks) {
      for (const deck of savedDecks) {
        if (!list.some((d) => d.id === deck.id)) {
          if (validateDeckLegality(deck).isLegal) {
            list.push(deck);
          }
        }
      }
    }
    return list;
  }, [resolvedPresetDecks, savedDecks]);

  const activeDeckItemCount = useMemo(
    () => activeDeck.items.reduce((sum, item) => sum + item.count, 0),
    [activeDeck]
  );

  const activeDeckCopyLegality = useMemo(
    () => validateDeckLegality(activeDeck, { requiredTotalCards: null }),
    [activeDeck]
  );

  const isActiveDeckCopyIllegal = activeDeckCopyLegality.overLimitCards.length > 0;
  const isActiveDeckUnderMinimum = activeDeckItemCount < 40;
  const isActiveDeckIllegal = isActiveDeckCopyIllegal || isActiveDeckUnderMinimum;

  const [usingPresetFallback, setUsingPresetFallback] = useState<boolean>(false);

  useEffect(() => {
    if (!isActiveDeckIllegal && usingPresetFallback) {
      setUsingPresetFallback(false);
    }
  }, [isActiveDeckIllegal, usingPresetFallback]);

  const fallbackPresetDeck = availableOpponentDecks[0] ?? resolvedPresetDecks[0];
  const isDeckBlocked = !transport && isActiveDeckIllegal && !usingPresetFallback;

  const [coinToss, setCoinToss] = useState<{ outcome: CoinTossOutcome; isFlipping: boolean } | null>(() =>
    transport || isActiveDeckIllegal ? null : { outcome: flipStartingCoin(), isFlipping: true }
  );

  const startNewCoinToss = useCallback(() => {
    setToastMessage(null);
    setCoinToss({ outcome: flipStartingCoin(), isFlipping: true });
  }, []);

  useEffect(() => {
    if (!coinToss?.isFlipping) return;
    const timer = setTimeout(() => {
      setCoinToss((prev) => (prev ? { ...prev, isFlipping: false } : null));
    }, 450);
    return () => clearTimeout(timer);
  }, [coinToss?.isFlipping]);

  // Select which deck player and opponent use (never initialize a duel with an undersized <40 or >4-copy deck)
  const defaultPlayerDeck = useMemo(
    () => (activeDeckItemCount >= 40 ? activeDeck : fallbackPresetDeck),
    [activeDeck, activeDeckItemCount, fallbackPresetDeck]
  );

  const [selectedPlayerDeck, setSelectedPlayerDeck] = useState<Deck>(() =>
    isActiveDeckIllegal ? fallbackPresetDeck : defaultPlayerDeck
  );
  const [opponentDeckSelectionMode, setOpponentDeckSelectionMode] = useState<'random' | 'manual'>('random');
  const [selectedOpponentDeck, setSelectedOpponentDeck] = useState<Deck>(
    () => pickRandomOpponentDeck(availableOpponentDecks) ?? availableOpponentDecks[0] ?? resolvedPresetDecks[1]
  ); // Random AI deck by default; user can lock or re-randomize via dropdown

  // Visual mode, lazy WebGL fallback & procedural audio state
  const supportsWebGL2 = useMemo(() => probeWebGL2(), []);
  const [webglFailed, setWebglFailed] = useState<boolean>(false);
  const [vfxClearSignal, setVfxClearSignal] = useState<number>(0);
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const anchorRegistry = useMemo(() => new StageAnchorRegistry(), []);
  const [visualMode, setVisualMode] = useState<VisualMode>(() => resolveInitialVisualMode());
  const [audioMuted, setAudioMuted] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(AUDIO_MUTED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [audioVolume, setAudioVolume] = useState<number>(() => {
    try {
      if (typeof window === 'undefined') return 0.75;
      const raw = window.localStorage.getItem(AUDIO_VOLUME_STORAGE_KEY);
      const parsed = raw !== null ? Number(raw) : 0.75;
      return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.75;
    } catch {
      return 0.75;
    }
  });

  const audioVolumeRef = useRef(audioVolume);
  audioVolumeRef.current = audioVolume;
  const audioMutedRef = useRef(audioMuted);
  audioMutedRef.current = audioMuted;
  const audioEngineRef = useRef<AudioEngine | null>(null);

  const getAudioEngine = useCallback((): AudioEngine => {
    if (!audioEngineRef.current) {
      audioEngineRef.current = createAudioEngine(audioVolumeRef.current, audioMutedRef.current);
    }
    return audioEngineRef.current;
  }, []);

  useEffect(() => {
    const engine = getAudioEngine();
    return () => {
      engine.dispose();
      if (audioEngineRef.current === engine) {
        audioEngineRef.current = null;
      }
    };
  }, [getAudioEngine]);

  useEffect(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    engine.setMuted(audioMuted);
    engine.setMasterVolume(audioVolume);
  }, [audioMuted, audioVolume]);

  const initGameState = useCallback(
    () =>
      transport
        ? transport.getState()
        : initializeGame(selectedPlayerDeck, selectedOpponentDeck, 'player', { interactiveHuman: true }),
    [transport, selectedPlayerDeck, selectedOpponentDeck]
  );

  const handleBeatStart = useCallback(
    (beat: PresentationBeat) => {
      if (!isTabActiveRef.current) return;
      getAudioEngine().playBeat(beat, localSeatRef.current);
    },
    [getAudioEngine]
  );

  const handleInstantUiTick = useCallback(
    (action: ArenaAction, nextState: GameState) => {
      if (!isTabActiveRef.current) return;
      const engine = getAudioEngine();
      if (action.type === 'UNDO_CHARGE_MANA') {
        engine.playUiTick('untap');
        return;
      }
      if (action.type === 'TOGGLE_MANA_TAP') {
        const pid: PlayerId = action.player ?? localSeatRef.current;
        const card = nextState.players[pid].manaZone.find(
          (item) => item.instanceId === action.cardInstanceId
        );
        engine.playUiTick(card?.isTapped ? 'tap' : 'untap');
      }
    },
    [getAudioEngine]
  );

  // Ref-backed atomic presentation middleware (canonical state vs rendered viewState)
  const {
    canonicalState,
    canonicalStateRef,
    viewState: state,
    activeBeat,
    isPresenting,
    dispatchWithPresentation,
    applyExternalState,
    fastForward,
    flush
  } = usePresentationQueue<ArenaAction>({
    initialState: initGameState,
    reducer: arenaReducer,
    visualMode,
    localSeat,
    onBeatStart: handleBeatStart,
    onInstantUiTick: handleInstantUiTick
  });

  const lastTransportActionRef = useRef<ArenaAction | undefined>(undefined);
  const dispatch = useCallback(
    (action: ArenaAction) => {
      if (transport) {
        if (action.type === 'RESET_GAME') return;
        lastTransportActionRef.current = action;
        void transport.dispatch(action as GameAction);
        return;
      }
      dispatchWithPresentation(action);
    },
    [transport, dispatchWithPresentation]
  );

  useEffect(() => {
    if (!transport) return;
    setTransportSeat(transport.localSeat);
    applyExternalState(transport.getState());
    return transport.subscribe((nextState) => {
      setTransportSeat(transport.localSeat);
      const lastAction = lastTransportActionRef.current;
      lastTransportActionRef.current = undefined;
      applyExternalState(nextState, lastAction);
    });
  }, [transport, applyExternalState]);

  // Record finished duels into match history exactly once per game.
  const { recordMatch } = useMatchHistory();
  const { status: authStatus } = useAuth();
  const recordedMatchRef = useRef<boolean>(false);

  // Reset the "recorded" and "inspectingFinishedBoard" flags whenever a game restarts.
  const [inspectingFinishedBoard, setInspectingFinishedBoard] = useState<boolean>(false);
  const [deckChangePrompt, setDeckChangePrompt] = useState<{ deck: Deck; fingerprint: string } | null>(null);
  const dismissedDeckFpRef = useRef<string | null>(null);

  useEffect(() => {
    if (state.winner === null) {
      recordedMatchRef.current = false;
      setInspectingFinishedBoard(false);
    }
  }, [state.winner]);

  // Record a match the moment a winner is decided (null -> value transition).
  // When signed in, also fire-and-forget the result to the server profile
  // history; sync failures never affect the local record.
  useEffect(() => {
    if (state.winner !== null && !recordedMatchRef.current) {
      recordedMatchRef.current = true;
      const localDeckName = pvpMeta
        ? pvpMeta.localDeckName
        : localSeat === 'player'
        ? selectedPlayerDeck.name
        : selectedOpponentDeck.name;
      const remoteDeckName = pvpMeta
        ? pvpMeta.opponentDeckName
        : localSeat === 'player'
        ? selectedOpponentDeck.name
        : selectedPlayerDeck.name;
      const record = buildMatchRecord(
        state,
        localDeckName,
        remoteDeckName,
        state.actionLog,
        localSeat
      );
      recordMatch(record);
      if (authStatus === 'authed') {
        const primaryCivDeck = pvpMeta?.localDeck
          ? pvpMeta.localDeck
          : localSeat === 'player'
          ? selectedPlayerDeck
          : selectedOpponentDeck;
        syncMatchToServer(record, getPrimaryCivilization(primaryCivDeck, cardMap));
      }
    }
  }, [state.winner, recordMatch, selectedPlayerDeck, selectedOpponentDeck, localSeat, authStatus, cardMap, pvpMeta]);

  // Resolve a pending rematch deck requested from the Match History tab.
  // Matches by name against available opponent decks; falls back to the first
  // available deck when not found. Clears the pending request once resolved so
  // the rematch duel itself is recorded too.
  useEffect(() => {
    if (!pendingRematchDeckName) return;

    const normalized = pendingRematchDeckName.trim().toLowerCase();
    const chosen = availableOpponentDecks.find(
      (deck) => deck.name.trim().toLowerCase() === normalized
    );
    const target =
      chosen ?? availableOpponentDecks[0] ?? resolvedPresetDecks[0];
    if (!target) return;

    setVfxClearSignal((s) => s + 1);
    setOpponentDeckSelectionMode('manual');
    setSelectedPlayerDeck(defaultPlayerDeck);
    setSelectedOpponentDeck(target);
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
    setEvolutionCandidate(null);
    setSpellCandidate(null);
    setBlockerArenaSelection(false);
    setTriggerTargetSelection(null);
    setManaPaymentCandidate(null);
    setInspectedCreature(null);
    setHoveredCreature(null);
    dispatch({
      type: 'RESET_GAME',
      playerDeck: defaultPlayerDeck,
      opponentDeck: target
    });
    startNewCoinToss();
    onRematchResolved?.();
  }, [
    pendingRematchDeckName,
    availableOpponentDecks,
    resolvedPresetDecks,
    defaultPlayerDeck,
    dispatch,
    startNewCoinToss,
    onRematchResolved
  ]);

  const isPresentingRef = useRef(isPresenting);
  isPresentingRef.current = isPresenting;

  const handleFastForward = useCallback(() => {
    setVfxClearSignal((s) => s + 1);
    fastForward();
  }, [fastForward]);

  const handleFlush = useCallback(() => {
    setVfxClearSignal((s) => s + 1);
    flush();
  }, [flush]);

  // UI state
  const [isDesktopInspectorCollapsed, setIsDesktopInspectorCollapsed] = useState<boolean>(false);
  const [isDesktopLogExpanded, setIsDesktopLogExpanded] = useState<boolean>(false);
  const [selectedAttackerId, setSelectedAttackerId] = useState<string | null>(null);
  const [tapChoiceCreatureId, setTapChoiceCreatureId] = useState<string | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'inspector' | 'controls'>('none');
  const [isAutoPlayOpponent, setIsAutoPlayOpponent] = useState<boolean>(true);
  const [inspectedCard, setInspectedCard] = useState<CardDefinition | null>(null);
  const [hoveredCard, setHoveredCard] = useState<CardDefinition | null>(null);
  const [inspectedCreature, setInspectedCreature] = useState<CreatureInstance | null>(null);
  const [hoveredCreature, setHoveredCreature] = useState<CreatureInstance | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [turnBanner, setTurnBanner] = useState<{ turn: number; player: PlayerId } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  useEffect(() => {
    if (externalToast?.text) {
      showToast(externalToast.text);
    }
  }, [externalToast?.id, externalToast?.text, showToast]);

  const handleToggleVisualMode = useCallback(
    (next: VisualMode) => {
      if (next === 'drama' && !probeWebGL2()) {
        showToast('WebGL2 unavailable on this device — keeping Lite VFX mode.');
        return;
      }
      if (next === 'drama') {
        setWebglFailed(false);
      }
      setVisualMode(next);
      persistVisualMode(next);
      handleFlush();
    },
    [handleFlush, showToast]
  );

  const handleWebglFallback = useCallback(
    (_reason: string) => {
      setWebglFailed(true);
      setVisualMode('lite');
      persistVisualMode('lite');
      handleFlush();
      showToast('Switched to Lite VFX mode cleanly after WebGL context loss.');
    },
    [handleFlush, showToast]
  );

  // Bind cached VFX slot anchor container & update on zone count / rail layout changes
  useEffect(() => {
    anchorRegistry.setContainer(stageRootRef.current);
    anchorRegistry.measureSlots();
    return () => {
      anchorRegistry.setContainer(null);
    };
  }, [anchorRegistry]);

  useEffect(() => {
    if (visualMode === 'drama' && !webglFailed) {
      anchorRegistry.measureSlots();
    }
  }, [
    visualMode,
    webglFailed,
    anchorRegistry,
    isDesktopInspectorCollapsed,
    isDesktopLogExpanded,
    state.players.player.battleZone.length,
    state.players.opponent.battleZone.length,
    state.players.player.manaZone.length,
    state.players.opponent.manaZone.length,
    state.players.player.shields.length,
    state.players.opponent.shields.length
  ]);

  const handleToggleAudioMute = useCallback(() => {
    getAudioEngine().unlock();
    setAudioMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUDIO_MUTED_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage error cleanly
      }
      return next;
    });
  }, [getAudioEngine]);

  const handleAudioVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.min(1, Math.max(0, nextVol));
      getAudioEngine().unlock();
      setAudioVolume(clamped);
      if (clamped > 0 && audioMuted) {
        setAudioMuted(false);
        try {
          window.localStorage.setItem(AUDIO_MUTED_STORAGE_KEY, 'false');
        } catch {
          // Ignore storage error cleanly
        }
      }
      try {
        window.localStorage.setItem(AUDIO_VOLUME_STORAGE_KEY, String(clamped));
      } catch {
        // Ignore storage error cleanly
      }
    },
    [audioMuted, getAudioEngine]
  );

  // Turn change impact banner
  useEffect(() => {
    if (isDeckBlocked || coinToss !== null) {
      setTurnBanner(null);
      return;
    }
    setTurnBanner({ turn: state.turn, player: state.activePlayer });
    const timer = setTimeout(() => {
      setTurnBanner(null);
    }, 1400);
    return () => clearTimeout(timer);
  }, [state.turn, state.activePlayer, isDeckBlocked, coinToss]);

  // Evolution bait mode (supports both standard 1-bait and Vortex 2-bait evolutions)
  const [evolutionCandidate, setEvolutionCandidate] = useState<{
    cardInstanceId: string;
    card: CardDefinition;
    isVortex: boolean;
    selectedBaitIds: string[];
    validBaitIds: string[];
  } | null>(null);

  // Spell targeting mode (single or multi-target spells like Thunder Net / Moonlight Flash)
  const [spellCandidate, setSpellCandidate] = useState<{
    cardInstanceId: string;
    card: CardDefinition;
    validTargetIds: string[];
    minTargets: number;
    maxTargets: number;
    selectedTargetIds: string[];
  } | null>(null);

  // Blocker Arena Selection mode (when user chooses to select a blocker on the battlefield)
  const [blockerArenaSelection, setBlockerArenaSelection] = useState<boolean>(false);

  // Shield Trigger Arena Target Selection mode (when user activates a targeted Shield Trigger)
  const [triggerTargetSelection, setTriggerTargetSelection] = useState<{
    shieldId: string;
    card: CardDefinition;
    validTargetIds: string[];
  } | null>(null);

  // Manual Mana Payment selection mode (user taps exact eligible mana cards after choosing to Summon/Cast)
  const [manaPaymentCandidate, setManaPaymentCandidate] = useState<{
    kind: 'creature' | 'spell';
    cardInstanceId: string;
    card: CardDefinition;
    baitInstanceId?: string;
    baitInstanceIds?: string[];
    targets?: string[];
    selectedManaIds: string[];
  } | null>(null);

  const manaPaymentValidation = useMemo(() => {
    if (!manaPaymentCandidate) return null;
    return validateManualManaSelection(
      state.players[localSeat].manaZone,
      manaPaymentCandidate.card,
      manaPaymentCandidate.selectedManaIds,
      state.players[localSeat].battleZone,
      state.players[remoteSeat].battleZone
    );
  }, [manaPaymentCandidate, state.players, localSeat, remoteSeat]);

  // Multi-shield selection mode
  const [selectedShieldIndices, setSelectedShieldIndices] = useState<number[]>([]);

  // Card Inspection: Hover is transient (clears on mouse leave), click toggles sticky pin
  const handleHoverCard = useCallback((card: CardDefinition | null, creature?: CreatureInstance | null) => {
    setHoveredCard(card);
    setHoveredCreature(creature ?? null);
  }, []);

  const handleInspectCard = useCallback((card: CardDefinition, creature?: CreatureInstance) => {
    setInspectedCard((prev) => {
      const next = prev?.id === card.id && !creature ? null : card;
      if (!next) setInspectedCreature(null);
      else setInspectedCreature(creature ?? null);
      return next;
    });
  }, []);

  const handleModalInspectCard = useCallback((card: CardDefinition) => {
    // Modal inspect controls always display the card (never toggle it off) and
    // reveal the inspector rail on desktop or slide-over drawer on mobile.
    setInspectedCard(card);
    setInspectedCreature(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setActiveDrawer('inspector');
    } else if (isDesktopInspectorCollapsed) {
      setIsDesktopInspectorCollapsed(false);
    }
  }, [isDesktopInspectorCollapsed]);

  const activeInspectedCreature = useMemo(() => {
    const activeInstance = hoveredCard
      ? hoveredCreature
      : inspectedCard
      ? inspectedCreature
      : null;
    if (!activeInstance) return null;
    const owner = activeInstance.owner;
    return (
      state.players[owner].battleZone.find(
        (c) => c.instanceId === activeInstance.instanceId
      ) ?? null
    );
  }, [hoveredCard, hoveredCreature, inspectedCard, inspectedCreature, state.players]);

  const liveInspectedPower = useMemo(() => {
    const activeInstance = hoveredCard
      ? hoveredCreature
      : inspectedCard
      ? inspectedCreature
      : null;
    if (!activeInstance) return null;
    const owner = activeInstance.owner;
    const liveCopy = state.players[owner].battleZone.find(
      (c) => c.instanceId === activeInstance.instanceId
    );
    if (!liveCopy) return null;
    const opp = getOpponentId(owner);
    return getCreatureEffectivePower(
      liveCopy,
      false,
      state.players[owner],
      state.players[opp],
      state.activePlayer !== owner,
      state
    );
  }, [hoveredCard, hoveredCreature, inspectedCard, inspectedCreature, state]);

  // Desktop & Duel keyboard shortcuts: 'Space' fast-forwards active animation, 'Escape' closes drawers/modes, 'L' toggles Log rail
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && activeDrawer === 'inspector') {
        e.preventDefault();
        e.stopPropagation();
        setActiveDrawer('none');
        return;
      }
      const hasDialogOrPeek = Boolean(
        document.querySelector('[role="dialog"], [data-testid="peek-restore-pill"]')
      );
      if (e.code === 'Space' && !hasDialogOrPeek && isPresentingRef.current) {
        e.preventDefault();
        e.stopPropagation();
        handleFastForward();
        return;
      }
      if (e.key === 'Escape' && !hasDialogOrPeek) {
        if (activeDrawer !== 'none') {
          setActiveDrawer('none');
        } else if (manaPaymentCandidate) {
          setManaPaymentCandidate(null);
        } else if (evolutionCandidate) {
          setEvolutionCandidate(null);
        } else if (spellCandidate) {
          setSpellCandidate(null);
        } else if (tapChoiceCreatureId) {
          setTapChoiceCreatureId(null);
        } else if (selectedAttackerId) {
          setSelectedAttackerId(null);
        } else if (isDesktopLogExpanded) {
          setIsDesktopLogExpanded(false);
        }
        return;
      }
      if (e.key === 'l' || e.key === 'L') {
        setIsDesktopLogExpanded((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [
    handleFastForward,
    activeDrawer,
    manaPaymentCandidate,
    evolutionCandidate,
    spellCandidate,
    tapChoiceCreatureId,
    selectedAttackerId,
    isDesktopLogExpanded
  ]);

  // Restart match handler
  const handleRestart = useCallback(() => {
    setVfxClearSignal((s) => s + 1);
    setInspectingFinishedBoard(false);
    setDeckChangePrompt(null);
    dismissedDeckFpRef.current = null;
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
    setEvolutionCandidate(null);
    setSpellCandidate(null);
    setBlockerArenaSelection(false);
    setTriggerTargetSelection(null);
    setManaPaymentCandidate(null);
    setInspectedCreature(null);
    setHoveredCreature(null);
    const nextOpponentDeck =
      opponentDeckSelectionMode === 'random'
        ? pickRandomOpponentDeck(availableOpponentDecks, { excludeDeckId: selectedOpponentDeck.id }) ??
          selectedOpponentDeck
        : selectedOpponentDeck;
    if (nextOpponentDeck.id !== selectedOpponentDeck.id) {
      setSelectedOpponentDeck(nextOpponentDeck);
    }
    dispatch({ type: 'RESET_GAME', playerDeck: selectedPlayerDeck, opponentDeck: nextOpponentDeck });
    startNewCoinToss();
  }, [
    selectedPlayerDeck,
    selectedOpponentDeck,
    opponentDeckSelectionMode,
    availableOpponentDecks,
    dispatch,
    startNewCoinToss
  ]);

  // AI Battle Deck selection handler
  const handleSelectOpponentDeck = useCallback(
    (deckId: string) => {
      if (deckId === RANDOM_AI_DECK_OPTION_VALUE) {
        const nextRandomDeck =
          pickRandomOpponentDeck(availableOpponentDecks, { excludeDeckId: selectedOpponentDeck.id }) ??
          availableOpponentDecks[0];
        if (!nextRandomDeck) return;
        setVfxClearSignal((s) => s + 1);
        setOpponentDeckSelectionMode('random');
        setSelectedOpponentDeck(nextRandomDeck);
        setSelectedAttackerId(null);
        setSelectedShieldIndices([]);
        setEvolutionCandidate(null);
        setSpellCandidate(null);
        setBlockerArenaSelection(false);
        setTriggerTargetSelection(null);
        setManaPaymentCandidate(null);
        dispatch({
          type: 'RESET_GAME',
          playerDeck: selectedPlayerDeck,
          opponentDeck: nextRandomDeck
        });
        startNewCoinToss();
        showToast(`AI Battle Deck set to Random (${nextRandomDeck.name}). Match restarted.`);
        return;
      }

      const chosen = availableOpponentDecks.find((d) => d.id === deckId);
      if (!chosen) return;
      const chosenLegality = validateDeckLegality(chosen, { requiredTotalCards: null });
      if (chosenLegality.overLimitCards.length > 0) {
        showToast(`Cannot load "${chosen.name}": exceeds 4-copy canonical limit.`);
        return;
      }
      setVfxClearSignal((s) => s + 1);
      setOpponentDeckSelectionMode('manual');
      setSelectedOpponentDeck(chosen);
      setSelectedAttackerId(null);
      setSelectedShieldIndices([]);
      setEvolutionCandidate(null);
      setSpellCandidate(null);
      setBlockerArenaSelection(false);
      setTriggerTargetSelection(null);
      setManaPaymentCandidate(null);
      dispatch({
        type: 'RESET_GAME',
        playerDeck: selectedPlayerDeck,
        opponentDeck: chosen
      });
      startNewCoinToss();
      showToast(`AI Battle Deck set to: ${chosen.name}. Match restarted.`);
    },
    [availableOpponentDecks, selectedPlayerDeck, selectedOpponentDeck.id, dispatch, startNewCoinToss, showToast]
  );

  // Switch player's illegal >4-copy deck to a legal preset deck
  const handleUsePresetFallback = useCallback(() => {
    if (!fallbackPresetDeck) return;
    setVfxClearSignal((s) => s + 1);
    setUsingPresetFallback(true);
    setSelectedPlayerDeck(fallbackPresetDeck);
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
    setEvolutionCandidate(null);
    setSpellCandidate(null);
    setBlockerArenaSelection(false);
    setTriggerTargetSelection(null);
    setManaPaymentCandidate(null);
    setInspectedCreature(null);
    setHoveredCreature(null);
    dispatch({
      type: 'RESET_GAME',
      playerDeck: fallbackPresetDeck,
      opponentDeck: selectedOpponentDeck
    });
    startNewCoinToss();
    showToast(`Switched to legal preset: ${fallbackPresetDeck.name}.`);
  }, [fallbackPresetDeck, selectedOpponentDeck, dispatch, startNewCoinToss, showToast]);

  const handleResolveCoinToss = useCallback(
    (headsChoice?: PlayerId) => {
      if (!coinToss || coinToss.isFlipping) return;
      const startingPlayer = resolveStartingPlayerFromToss(coinToss.outcome, headsChoice);
      setVfxClearSignal((s) => s + 1);
      setSelectedAttackerId(null);
      setSelectedShieldIndices([]);
      setEvolutionCandidate(null);
      setSpellCandidate(null);
      setBlockerArenaSelection(false);
      setTriggerTargetSelection(null);
      setManaPaymentCandidate(null);
      setInspectedCreature(null);
      setHoveredCreature(null);
      setCoinToss(null);
      dispatch({
        type: 'RESET_GAME',
        playerDeck: selectedPlayerDeck,
        opponentDeck: selectedOpponentDeck,
        startingPlayer
      });
      showToast(
        startingPlayer === 'player'
          ? 'Heads! You go first (Turn 1 draw skipped).'
          : coinToss.outcome === 'tails'
          ? 'Tails! Opponent AI goes first.'
          : 'You chose Opponent AI to go first.'
      );
    },
    [coinToss, dispatch, selectedPlayerDeck, selectedOpponentDeck, showToast]
  );


  // AI Step Trigger (reads canonicalStateRef directly to stay immune to view lag)
  const triggerAiStep = useCallback(() => {
    const current = canonicalStateRef.current;
    if (!shouldAiActForState(current)) return;
    const aiTargetPlayer: PlayerId = current.pendingInteraction
      ? current.pendingInteraction.type === 'WAITING_FOR_OPPONENT'
        ? current.pendingInteraction.player
        : resolvePendingInteractionPlayer(current.pendingInteraction)
      : current.activePlayer;

    // Double-lock guard: AI must never take actions on behalf of any human seat
    if (isSeatHuman(current, aiTargetPlayer)) {
      return;
    }

    const action = getAiAction(current, aiTargetPlayer);
    if (action) {
      dispatch(action);
    }
  }, [canonicalStateRef, dispatch]);

  // Auto-play timer loop for opponent (paused while hidden, presentation beats play, coin toss runs, or modals active)
  useEffect(() => {
    if (
      !isTabActive ||
      isDeckBlocked ||
      coinToss !== null ||
      !isAutoPlayOpponent ||
      isPresenting ||
      deckChangePrompt !== null
    ) {
      return;
    }

    if (shouldAiActForState(canonicalState)) {
      const breatherMs = visualMode === 'lite' ? 220 : 280;
      const timer = setTimeout(() => {
        triggerAiStep();
      }, breatherMs);
      return () => clearTimeout(timer);
    }
  }, [isTabActive, isDeckBlocked, coinToss, isAutoPlayOpponent, isPresenting, deckChangePrompt, canonicalState, visualMode, triggerAiStep]);

  // #45: Detect deck edits made in Deck Builder when returning to Duel and prompt before resetting active duel
  useEffect(() => {
    if (transport || !isTabActive || isActiveDeckIllegal || coinToss !== null) return;
    const nextFp = getDeckFingerprint(defaultPlayerDeck);
    const curFp = getDeckFingerprint(selectedPlayerDeck);
    if (nextFp === curFp) {
      setDeckChangePrompt(null);
      dismissedDeckFpRef.current = null;
      return;
    }
    if (nextFp === dismissedDeckFpRef.current) return;

    const duelInProgress =
      canonicalState.winner === null &&
      (canonicalState.turn > 1 ||
        canonicalState.players.player.manaZone.length > 0 ||
        canonicalState.players.player.battleZone.length > 0 ||
        canonicalState.players.opponent.manaZone.length > 0 ||
        canonicalState.players.opponent.battleZone.length > 0);

    if (duelInProgress) {
      setDeckChangePrompt({ deck: defaultPlayerDeck, fingerprint: nextFp });
      return;
    }

    if (canonicalState.winner === null) {
      setSelectedPlayerDeck(defaultPlayerDeck);
      dispatch({
        type: 'RESET_GAME',
        playerDeck: defaultPlayerDeck,
        opponentDeck: selectedOpponentDeck
      });
      startNewCoinToss();
    }
  }, [
    isTabActive,
    isActiveDeckIllegal,
    coinToss,
    defaultPlayerDeck,
    selectedPlayerDeck,
    selectedOpponentDeck,
    canonicalState,
    dispatch,
    startNewCoinToss
  ]);

  // Clear selected attacker & interactive candidates if turn/phase changes
  useEffect(() => {
    setSelectedAttackerId(null);
    setTapChoiceCreatureId(null);
    setSelectedShieldIndices([]);
    setEvolutionCandidate(null);
    setSpellCandidate(null);
    setManaPaymentCandidate(null);
  }, [canonicalState.turn, canonicalState.phase, canonicalState.activePlayer]);

  // Surface latest engine action error or mana lock warning in toast cleanly
  useEffect(() => {
    const lastLog = canonicalState.actionLog[canonicalState.actionLog.length - 1];
    if (lastLog && lastLog.startsWith('Action error (')) {
      showToast(lastLog.replace(/^Action error \([^)]+\):\s*/, ''));
    }
  }, [canonicalState.actionLog, showToast]);

  // Player action: Charge Mana
  const handleChargeMana = (cardInstanceId: string) => {
    setManaPaymentCandidate(null);
    dispatch({ type: 'CHARGE_MANA', player: localSeat, cardInstanceId });
  };

  // Enters manual mana tapping flow instead of auto-tapping mana when summoning/casting
  const beginPlayWithManualMana = useCallback(
    (payload: {
      kind: 'creature' | 'spell';
      cardInstanceId: string;
      card: CardDefinition;
      baitInstanceId?: string;
      baitInstanceIds?: string[];
      targets?: string[];
    }) => {
      const playerState = state.players[localSeat];
      const oppState = state.players[remoteSeat];
      const stagedIds = playerState.manaZone
        .filter((m) => m.isTapped && m.isStaged && !m.isSpent)
        .map((m) => m.instanceId);

      const requiredCost = Math.max(
        getEffectiveManaCost(payload.card, playerState.battleZone, oppState.battleZone),
        new Set(getCardCivilizations(payload.card)).size
      );

      if (requiredCost === 0) {
        if (payload.kind === 'creature') {
          dispatch({
            type: 'SUMMON_CREATURE',
            player: localSeat,
            cardInstanceId: payload.cardInstanceId,
            baitInstanceId: payload.baitInstanceId,
            baitInstanceIds: payload.baitInstanceIds,
            targets: payload.targets
          });
        } else {
          dispatch({
            type: 'CAST_SPELL',
            player: localSeat,
            cardInstanceId: payload.cardInstanceId,
            targets: payload.targets
          });
        }
        return;
      }

      // Honor already-manually-staged exact mana selection if complete and valid; otherwise prompt user to tap mana.
      if (
        stagedIds.length === requiredCost &&
        canPayManaCost(
          playerState.manaZone,
          payload.card,
          playerState.battleZone,
          oppState.battleZone,
          stagedIds
        )
      ) {
        if (payload.kind === 'creature') {
          dispatch({
            type: 'SUMMON_CREATURE',
            player: localSeat,
            cardInstanceId: payload.cardInstanceId,
            baitInstanceId: payload.baitInstanceId,
            baitInstanceIds: payload.baitInstanceIds,
            targets: payload.targets,
            manaInstanceIds: stagedIds
          });
        } else {
          dispatch({
            type: 'CAST_SPELL',
            player: localSeat,
            cardInstanceId: payload.cardInstanceId,
            targets: payload.targets,
            manaInstanceIds: stagedIds
          });
        }
        return;
      }

      setManaPaymentCandidate({
        ...payload,
        selectedManaIds: stagedIds
      });
    },
    [state.players, localSeat, remoteSeat, dispatch]
  );

  const handleTogglePaymentMana = useCallback(
    (cardInstanceId: string, forceSelected?: boolean) => {
      const targetMana = state.players[localSeat].manaZone.find((m) => m.instanceId === cardInstanceId);
      if (!targetMana) return;

      if (targetMana.isSpent) {
        showToast(`${targetMana.card.name} was already spent this turn and cannot be used or untapped.`);
        return;
      }

      if (targetMana.isStaged && forceSelected === false) {
        dispatch({ type: 'TOGGLE_MANA_TAP', player: localSeat, cardInstanceId, forceTapped: false });
      }

      setManaPaymentCandidate((prev) => {
        if (!prev) return null;
        const baseCost = getEffectiveManaCost(
          prev.card,
          state.players[localSeat].battleZone,
          state.players[remoteSeat].battleZone
        );
        const requiredCost =
          baseCost === 0 ? 0 : Math.max(baseCost, new Set(getCardCivilizations(prev.card)).size);

        const alreadySelected = prev.selectedManaIds.includes(cardInstanceId);
        const nextSelected = forceSelected !== undefined ? forceSelected : !alreadySelected;

        if (nextSelected === alreadySelected) return prev;

        if (nextSelected) {
          if (prev.selectedManaIds.length >= requiredCost) {
            return prev;
          }
          return {
            ...prev,
            selectedManaIds: [...prev.selectedManaIds, cardInstanceId]
          };
        }

        return {
          ...prev,
          selectedManaIds: prev.selectedManaIds.filter((id) => id !== cardInstanceId)
        };
      });
    },
    [
      state.players,
      localSeat,
      remoteSeat,
      showToast,
      dispatch
    ]
  );

  const handleConfirmManaPayment = useCallback(() => {
    if (!manaPaymentCandidate || !manaPaymentValidation?.valid) return;
    if (manaPaymentCandidate.kind === 'creature') {
      dispatch({
        type: 'SUMMON_CREATURE',
        player: localSeat,
        cardInstanceId: manaPaymentCandidate.cardInstanceId,
        baitInstanceId: manaPaymentCandidate.baitInstanceId,
        baitInstanceIds: manaPaymentCandidate.baitInstanceIds,
        targets: manaPaymentCandidate.targets,
        manaInstanceIds: manaPaymentCandidate.selectedManaIds
      });
    } else {
      dispatch({
        type: 'CAST_SPELL',
        player: localSeat,
        cardInstanceId: manaPaymentCandidate.cardInstanceId,
        targets: manaPaymentCandidate.targets,
        manaInstanceIds: manaPaymentCandidate.selectedManaIds
      });
    }
    setManaPaymentCandidate(null);
  }, [manaPaymentCandidate, manaPaymentValidation, localSeat, dispatch]);

  // Player action: Summon Creature (supports single-bait Evolution & 2-bait Vortex Evolution)
  const handleSummonCreature = (cardInstanceId: string) => {
    const cardInstance = state.players[localSeat].hand.find((c) => c.instanceId === cardInstanceId);
    if (!cardInstance) return;
    setManaPaymentCandidate(null);

    if (isEvolutionCreature(cardInstance.card)) {
      if (!canSummonCreature(state, localSeat, cardInstance.card).allowed) {
        showToast(canSummonCreature(state, localSeat, cardInstance.card).reason || `Cannot summon ${cardInstance.card.name} right now!`);
        return;
      }
      if (isVortexEvolution(cardInstance.card)) {
        const pairs = findAllValidVortexBaitPairs(
          cardInstance.card,
          state.players[localSeat].battleZone
        );
        if (pairs.length === 0) {
          showToast(`No valid bait pair found for Vortex Evolution ${cardInstance.card.name}!`);
          return;
        }
        if (pairs.length === 1) {
          beginPlayWithManualMana({
            kind: 'creature',
            cardInstanceId,
            card: cardInstance.card,
            baitInstanceIds: [pairs[0][0].instanceId, pairs[0][1].instanceId]
          });
          return;
        }
        const validBaitIds = Array.from(
          new Set(pairs.flatMap(([a, b]) => [a.instanceId, b.instanceId]))
        );
        setEvolutionCandidate({
          cardInstanceId,
          card: cardInstance.card,
          isVortex: true,
          selectedBaitIds: [],
          validBaitIds
        });
        showToast(`Select 1st Vortex bait creature for ${cardInstance.card.name}.`);
        return;
      }

      const validBaits = state.players.player.battleZone.filter((b) =>
        isValidEvolutionBait(cardInstance.card, b)
      );

      if (validBaits.length === 0) {
        showToast(`No valid bait creature found for ${cardInstance.card.name}!`);
        return;
      }

      if (validBaits.length === 1) {
        beginPlayWithManualMana({
          kind: 'creature',
          cardInstanceId,
          card: cardInstance.card,
          baitInstanceId: validBaits[0].instanceId
        });
        return;
      }

      setEvolutionCandidate({
        cardInstanceId,
        card: cardInstance.card,
        isVortex: false,
        selectedBaitIds: [],
        validBaitIds: validBaits.map((b) => b.instanceId)
      });
      showToast('Select a creature in your battle zone to evolve onto.');
      return;
    }

    const precondition = canSummonCreature(state, localSeat, cardInstance.card);
    if (!precondition.allowed) {
      showToast(precondition.reason || `Cannot summon ${cardInstance.card.name} right now!`);
      return;
    }

    beginPlayWithManualMana({
      kind: 'creature',
      cardInstanceId,
      card: cardInstance.card
    });
  };

  // Player action: Cast Spell (delegates precondition & target resolution to engine)
  const handleCastSpell = (cardInstanceId: string) => {
    const cardInstance = state.players[localSeat].hand.find((c) => c.instanceId === cardInstanceId);
    if (!cardInstance) return;
    setManaPaymentCandidate(null);

    const precondition = canCastSpell(state, localSeat, cardInstance.card);
    if (!precondition.allowed) {
      showToast(precondition.reason || `Cannot cast ${cardInstance.card.name} right now!`);
      return;
    }

    const card = cardInstance.card;
    const req = getSpellTargetRequirement(card, state, localSeat);

    if (req.minTargets > req.validTargetIds.length) {
      showToast(`No valid target creatures in the battle zone for ${card.name}!`);
      return;
    }

    if (req.requiresTarget && req.validTargetIds.length > 0) {
      if (req.validTargetIds.length === 1 && req.minTargets <= 1 && req.maxTargets === 1) {
        beginPlayWithManualMana({
          kind: 'spell',
          cardInstanceId,
          card,
          targets: [req.validTargetIds[0]]
        });
        return;
      }

      setSpellCandidate({
        cardInstanceId,
        card,
        validTargetIds: req.validTargetIds,
        minTargets: req.minTargets,
        maxTargets: req.maxTargets,
        selectedTargetIds: []
      });
      showToast(req.prompt || `Select target(s) in the battle zone for ${card.name}.`);
      return;
    }

    beginPlayWithManualMana({
      kind: 'spell',
      cardInstanceId,
      card
    });
  };

  // Evolution bait selected (single bait or 2-step Vortex pair)
  const handleSelectBait = (baitInstanceId: string) => {
    if (!evolutionCandidate) return;

    if (!evolutionCandidate.isVortex) {
      beginPlayWithManualMana({
        kind: 'creature',
        cardInstanceId: evolutionCandidate.cardInstanceId,
        card: evolutionCandidate.card,
        baitInstanceId
      });
      setEvolutionCandidate(null);
      return;
    }

    if (evolutionCandidate.selectedBaitIds.length === 0) {
      const pairs = findAllValidVortexBaitPairs(
        evolutionCandidate.card,
        state.players[localSeat].battleZone
      );
      const partnerIds = Array.from(
        new Set(
          pairs
            .filter(([a, b]) => a.instanceId === baitInstanceId || b.instanceId === baitInstanceId)
            .map(([a, b]) => (a.instanceId === baitInstanceId ? b.instanceId : a.instanceId))
        )
      );

      if (partnerIds.length === 1) {
        beginPlayWithManualMana({
          kind: 'creature',
          cardInstanceId: evolutionCandidate.cardInstanceId,
          card: evolutionCandidate.card,
          baitInstanceIds: [baitInstanceId, partnerIds[0]]
        });
        setEvolutionCandidate(null);
        return;
      }

      setEvolutionCandidate({
        ...evolutionCandidate,
        selectedBaitIds: [baitInstanceId],
        validBaitIds: partnerIds
      });
      showToast(`Select 2nd Vortex bait creature for ${evolutionCandidate.card.name}.`);
      return;
    }

    beginPlayWithManualMana({
      kind: 'creature',
      cardInstanceId: evolutionCandidate.cardInstanceId,
      card: evolutionCandidate.card,
      baitInstanceIds: [evolutionCandidate.selectedBaitIds[0], baitInstanceId]
    });
    setEvolutionCandidate(null);
  };

  // Spell target selected (immediate 1-click for single target, toggle-and-confirm for multi-target)
  const handleSelectSpellTarget = (targetInstanceId: string) => {
    if (!spellCandidate) return;
    if (spellCandidate.maxTargets <= 1) {
      beginPlayWithManualMana({
        kind: 'spell',
        cardInstanceId: spellCandidate.cardInstanceId,
        card: spellCandidate.card,
        targets: [targetInstanceId]
      });
      setSpellCandidate(null);
      return;
    }
    setSpellCandidate((prev) => {
      if (!prev) return null;
      const already = prev.selectedTargetIds.includes(targetInstanceId);
      const nextSelected = already
        ? prev.selectedTargetIds.filter((id) => id !== targetInstanceId)
        : prev.selectedTargetIds.length < prev.maxTargets
          ? [...prev.selectedTargetIds, targetInstanceId]
          : prev.selectedTargetIds;
      return { ...prev, selectedTargetIds: nextSelected };
    });
  };

  // Attacker selection / Attack-vs-$tap Ability prompt
  const handleSelectAttacker = (creatureId: string) => {
    if (selectedAttackerId === creatureId) {
      setSelectedAttackerId(null);
      setTapChoiceCreatureId(null);
      setSelectedShieldIndices([]);
      return;
    }

    const attacker = state.players[localSeat].battleZone.find((c) => c.instanceId === creatureId);
    if (
      (state.phase === 'ATTACK' || state.phase === 'MAIN') &&
      attacker &&
      getAvailableTapAbilities(state.players[localSeat].battleZone, attacker).length > 0 &&
      canActivateTapAbility(state, attacker, localSeat).valid
    ) {
      setSelectedAttackerId(null);
      setSelectedShieldIndices([]);
      setTapChoiceCreatureId(creatureId);
      return;
    }

    setTapChoiceCreatureId(null);
    setSelectedAttackerId(creatureId);
    setSelectedShieldIndices([]);
    const breakerCount = attacker
      ? getCreatureBreakerCount(
          attacker,
          state.players[localSeat].battleZone,
          state.players[remoteSeat].battleZone,
          state,
          localSeat,
          true
        )
      : 1;
    const unbrokenCount = state.players[remoteSeat].shields.filter((s) => !s.isBroken).length;
    const req = Math.min(breakerCount, unbrokenCount);
    if (req > 1) {
      showToast(`Select ${req} opponent shields to break.`);
    } else {
      showToast('Select an opponent shield or creature target to attack!');
    }
  };

  // Attack declaration: target shield
  const handleSelectShieldTarget = (shieldIndex: number) => {
    if (!selectedAttackerId) return;

    if (requiredBreakerCount <= 1) {
      dispatch({
        type: 'DECLARE_ATTACK',
        player: localSeat,
        attackerInstanceId: selectedAttackerId,
        target: { type: 'shield', index: shieldIndex, indices: [shieldIndex] }
      });
      setSelectedAttackerId(null);
      setSelectedShieldIndices([]);
      return;
    }

    let nextIndices: number[];
    if (selectedShieldIndices.includes(shieldIndex)) {
      nextIndices = selectedShieldIndices.filter((idx) => idx !== shieldIndex);
      setSelectedShieldIndices(nextIndices);
      showToast(`Unselected shield #${shieldIndex + 1} (${nextIndices.length}/${requiredBreakerCount} selected).`);
      return;
    } else {
      nextIndices = [...selectedShieldIndices, shieldIndex];
    }

    if (nextIndices.length >= requiredBreakerCount) {
      dispatch({
        type: 'DECLARE_ATTACK',
        player: localSeat,
        attackerInstanceId: selectedAttackerId,
        target: { type: 'shield', index: nextIndices[0], indices: nextIndices }
      });
      setSelectedAttackerId(null);
      setSelectedShieldIndices([]);
    } else {
      setSelectedShieldIndices(nextIndices);
      showToast(`Selected ${nextIndices.length} of ${requiredBreakerCount} shields.`);
    }
  };

  // Attack declaration: target creature
  const handleSelectCreatureTarget = (targetCreatureId: string) => {
    if (!selectedAttackerId) return;
    dispatch({
      type: 'DECLARE_ATTACK',
      player: localSeat,
      attackerInstanceId: selectedAttackerId,
      target: { type: 'creature', instanceId: targetCreatureId }
    });
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
  };

  // Attack declaration: direct attack on player (when 0 shields)
  const handleDirectAttack = () => {
    if (!selectedAttackerId) return;
    dispatch({
      type: 'DECLARE_ATTACK',
      player: localSeat,
      attackerInstanceId: selectedAttackerId,
      target: { type: 'player' }
    });
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
  };

  // Pass phase
  const handlePassPhase = () => {
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
    setEvolutionCandidate(null);
    setSpellCandidate(null);
    dispatch({ type: 'PASS_PHASE', player: localSeat });
  };

  // End turn
  const handleEndTurn = () => {
    setSelectedAttackerId(null);
    setSelectedShieldIndices([]);
    setEvolutionCandidate(null);
    setSpellCandidate(null);
    dispatch({ type: 'END_TURN', player: localSeat });
  };

  // Undo mana charge
  const handleUndoChargeMana = () => {
    dispatch({ type: 'UNDO_CHARGE_MANA', player: localSeat });
  };

  const isPlayerTurn = state.activePlayer === localSeat;

  // Calculate attack targeting constraints via engine rules
  const selectedAttacker = selectedAttackerId
    ? state.players[localSeat].battleZone.find((c) => c.instanceId === selectedAttackerId)
    : null;

  const firstUnbrokenShieldIndex = state.players[remoteSeat].shields.findIndex((s) => !s.isBroken);
  const oppUnbrokenShieldsCount = state.players[remoteSeat].shields.filter((s) => !s.isBroken).length;
  const attackerBreakerCount = selectedAttacker
    ? getCreatureBreakerCount(
        selectedAttacker,
        state.players[localSeat].battleZone,
        state.players[remoteSeat].battleZone,
        state,
        localSeat,
        true
      )
    : 1;
  const requiredBreakerCount = Math.min(attackerBreakerCount, oppUnbrokenShieldsCount);

  const canTargetShields = Boolean(
    selectedAttacker &&
    firstUnbrokenShieldIndex !== -1 &&
    canCreatureAttack(
      state,
      selectedAttacker,
      { type: 'shield', index: firstUnbrokenShieldIndex },
      localSeat
    ).valid
  );

  const canDirectAttack = Boolean(
    selectedAttacker &&
    oppUnbrokenShieldsCount === 0 &&
    canCreatureAttack(state, selectedAttacker, { type: 'player' }, localSeat).valid
  );

  const pendingTargetSelection =
    state.pendingInteraction?.type === 'TARGET_SELECTION' &&
    state.pendingInteraction.player === localSeat
      ? state.pendingInteraction
      : null;

  // Safe peeking lock: while an interrupt interaction or opening coin toss is pending, prevent non-interrupt mutations
  const isInterruptLocked = state.pendingInteraction !== null || coinToss !== null;
  const disableBoardMutations =
    isInterruptLocked && !blockerArenaSelection && !triggerTargetSelection && !pendingTargetSelection;

  const canUndoMana = Boolean(
    isPlayerTurn &&
    state.phase === 'MANA_CHARGE' &&
    state.players[localSeat].manaChargedThisTurn
  );

  // Active interaction states for local human modals
  const isPlayerTriggerPending =
    Boolean(state.pendingInteraction &&
    (state.pendingInteraction.type === 'SHIELD_TRIGGER_RESOLUTION' ||
      state.pendingInteraction.type === 'SHIELD_TRIGGER_CHOICE') &&
    state.pendingInteraction.player === localSeat);

  const isPlayerBlockerPending =
    Boolean(state.pendingInteraction &&
    (state.pendingInteraction.type === 'BLOCK_DECLARATION' ||
      state.pendingInteraction.type === 'BLOCKER_CHOICE') &&
    state.pendingInteraction.defendingPlayer === localSeat);

  // Reset arena selection modes when interactions clear
  useEffect(() => {
    if (!isPlayerBlockerPending) {
      setBlockerArenaSelection(false);
    }
  }, [isPlayerBlockerPending]);

  useEffect(() => {
    if (!isPlayerTriggerPending) {
      setTriggerTargetSelection(null);
    }
  }, [isPlayerTriggerPending]);

  const handleDeclareBlock = (blockerId: string | null) => {
    dispatch({
      type: 'DECLARE_BLOCK',
      player: localSeat,
      blockerId
    });
    setBlockerArenaSelection(false);
  };

  const handleResolveShieldTrigger = (shieldId: string, activate: boolean, targets?: string[]) => {
    dispatch({
      type: 'RESOLVE_SHIELD_TRIGGER',
      player: localSeat,
      shieldId,
      activate,
      targets
    });
    setTriggerTargetSelection(null);
  };

  const isOptionalChoicePending = Boolean(
    state.pendingInteraction &&
    state.pendingInteraction.type === 'OPTIONAL_CHOICE' &&
    state.pendingInteraction.player === localSeat
  );

  const optionalChoiceData = isOptionalChoicePending
    ? (state.pendingInteraction as any)
    : null;

  const optionalSourceCard = optionalChoiceData?.sourceCardId
    ? cardMap?.get(optionalChoiceData.sourceCardId) ??
      getRegisteredCardById(optionalChoiceData.sourceCardId) ??
      (optionalChoiceData.abilityName
        ? Array.from(cardMap?.values() || []).find(
            (c) => c.name.trim().toLowerCase() === optionalChoiceData.abilityName.trim().toLowerCase()
          ) ??
          getRegisteredCardCatalog()?.cardList.find(
            (c) => c.name.trim().toLowerCase() === optionalChoiceData.abilityName.trim().toLowerCase()
          ) ??
          null
        : null)
    : null;

  const handleAcceptOptionalChoice = () => {
    dispatch({
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: localSeat,
      accept: true
    });
  };

  const handleDeclineOptionalChoice = () => {
    dispatch({
      type: 'RESOLVE_OPTIONAL_CHOICE',
      player: localSeat,
      accept: false
    });
  };

  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domMax} strict>
        <div
          onPointerDown={() => getAudioEngine().unlock()}
          className="relative w-full h-full flex flex-row overflow-hidden bg-[#070b14] text-slate-100 select-none"
        >
      {/* Left Column: Card Inspector & Match Status (Strictly 18rem w-72 when expanded; collapsible to 40px rail) */}
      <CardInspectorPane
        className={
          isDesktopInspectorCollapsed
            ? 'hidden lg:flex w-10 shrink-0 h-full'
            : 'hidden lg:flex w-72 2xl:w-72 shrink-0 h-full'
        }
        isCollapsed={isDesktopInspectorCollapsed}
        onCollapse={() => setIsDesktopInspectorCollapsed((c) => !c)}
        inspectedCard={hoveredCard || inspectedCard}
        inspectedCreature={activeInspectedCreature}
        gameState={state}
        livePower={liveInspectedPower}
        friendlyBattleZone={state.players[localSeat].battleZone}
        turn={state.turn}
        activePlayer={state.activePlayer}
        localSeat={localSeat}
        phase={state.phase}
        opponentDeck={selectedOpponentDeck}
        availableOpponentDecks={availableOpponentDecks}
        isRandomOpponentDeck={opponentDeckSelectionMode === 'random'}
        onSelectOpponentDeck={transport ? undefined : handleSelectOpponentDeck}
        pvpInspectorMeta={
          pvpMeta
            ? {
                roomCode: pvpMeta.roomCode,
                opponentDisplayName: pvpMeta.opponentDisplayName,
                opponentDeckName: pvpMeta.opponentDeckName,
                connectionStatus: pvpMeta.connectionStatus
              }
            : undefined
        }
      />

      {/* Center Column Wrapper: Playmat, Trauma Shake, Lazy Three.js VFX Stage & Anime Cut-Ins */}
      <div
        ref={stageRootRef}
        className="relative flex-1 h-full min-w-0 overflow-hidden bg-[radial-gradient(ellipse_at_center,_#0f172a_0%,_#070b14_75%,_#04070e_100%)] border-x border-slate-800/60 shadow-2xl"
      >
        <TraumaViewport
          visualMode={visualMode}
          impulse={activeBeat?.trauma ?? 0}
          impulseKey={activeBeat?.id ?? null}
          clearSignal={vfxClearSignal}
          className="w-full h-full"
        >
          {/* The Unified Responsive Playmat (72%+ viewport budget on desktop) */}
          <m.div
            layoutScroll
            data-testid="arena-playmat"
            data-visual-mode={visualMode}
            data-webgl-failed={webglFailed ? 'true' : 'false'}
            data-active-beat={activeBeat?.event.type ?? ''}
            data-is-presenting={isPresenting ? 'true' : 'false'}
            onClick={() => {
              setInspectedCard(null);
              setInspectedCreature(null);
            }}
            className="relative w-full h-full flex flex-col justify-between overflow-y-auto overflow-x-hidden custom-scrollbar px-1 sm:px-2 pb-1 sm:pb-1"
          >
            {/* Non-Leaking Fast-Forward Skip Layer during Async Presentation Beats */}
            {isPresenting && (
              <div
                data-testid="presentation-skip-layer"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleFastForward();
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                }}
                className="fixed inset-x-0 bottom-0 top-[42px] lg:absolute lg:inset-0 z-[35] cursor-pointer bg-transparent"
                title="Click or press Space to skip animation"
                aria-label="Fast forward duel animation"
              />
            )}

        {/* Compact Mobile / Tablet HUD (< 1024px) */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="lg:hidden sticky top-0 z-40 -mx-1 px-1.5 py-1 bg-slate-950/95 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between gap-1 shrink-0 overflow-hidden"
        >
          <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
            {onNavigateToBuilder && (
              <button
                type="button"
                onClick={onNavigateToBuilder}
                className="p-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-400 cursor-pointer shrink-0"
                title="Deck Builder"
                aria-label="Back to Deck Builder"
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'inspector' ? 'none' : 'inspector'))}
              className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[10px] font-semibold text-slate-200 cursor-pointer min-w-0 shrink overflow-hidden"
              aria-label="Open Card Inspector"
            >
              <Eye className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate max-w-[46px] sm:max-w-[110px]">
                {(hoveredCard || inspectedCard)?.name || 'Inspect'}
              </span>
            </button>
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-cinzel font-bold text-[9.5px] shrink-0">
              T{state.turn}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded font-mono font-bold text-[9.5px] border shrink-0 whitespace-nowrap ${
                isPlayerTurn
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
              }`}
            >
              {isPlayerTurn ? 'YOU' : 'OPP'} &bull; {state.phase === 'MANA_CHARGE' ? 'MANA' : state.phase}
            </span>
            <PlayerClockBadge className="inline-flex !min-w-[42px] !px-1 !text-[9px]" />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {pvpMeta ? (
              <button
                type="button"
                onClick={pvpMeta.onConcede}
                title="Concede PvP Duel"
                aria-label="Concede Duel"
                className="p-1 rounded-md bg-rose-950/60 border border-rose-500/40 text-rose-300 cursor-pointer shrink-0"
              >
                <Flag className="w-3 h-3" />
              </button>
            ) : (
              onOpenPvpLobby && (
                <button
                  type="button"
                  onClick={onOpenPvpLobby}
                  title="Play Online PvP"
                  aria-label="Online PvP"
                  className="px-1.5 py-1 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[9.5px] font-cinzel font-bold cursor-pointer shrink-0"
                >
                  PvP
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => handleToggleVisualMode(visualMode === 'lite' ? 'drama' : 'lite')}
              title={`Visual Mode: ${visualMode === 'lite' ? 'Lite' : 'Anime Drama'}`}
              aria-label="Toggle Visual Mode"
              className={`px-1.5 py-1 rounded-md text-[9.5px] font-cinzel font-bold border cursor-pointer shrink-0 ${
                visualMode === 'drama'
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              }`}
            >
              {visualMode === 'drama' ? 'Drama' : 'Lite'}
            </button>
            <button
              type="button"
              onClick={handleToggleAudioMute}
              aria-label={audioMuted ? 'Unmute Audio' : 'Mute Audio'}
              className="p-1 rounded-md bg-slate-900 border border-slate-800 text-slate-300 cursor-pointer shrink-0"
            >
              {audioMuted ? <VolumeX className="w-3 h-3 text-slate-500" /> : <Volume2 className="w-3 h-3 text-amber-300" />}
            </button>
            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'controls' ? 'none' : 'controls'))}
              className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[10px] font-semibold text-amber-300 cursor-pointer shrink-0"
              aria-label="Open Controls and Duel Log"
            >
              <ScrollText className="w-3 h-3" />
              <span className="font-mono text-[9.5px] tabular-nums">#{state.actionLog.length}</span>
            </button>
          </div>
        </div>

        {/* Ephemeral Turn Switch Banner (Pinned cleanly at top-center away from battlefield watermarks) */}
        <AnimatePresence>
          {turnBanner && (
            <div className="absolute top-11 lg:top-12 inset-x-0 flex justify-center px-2 z-40 pointer-events-none">
              <m.div
                key={`turn-${turnBanner.turn}-${turnBanner.player}`}
                initial={{ opacity: 0, y: -10, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.2 }}
                className="max-w-full"
              >
                <div
                  className={`px-4 sm:px-5 py-1.5 rounded-full border backdrop-blur-md shadow-2xl flex items-center gap-2 max-w-full ${
                    turnBanner.player === localSeat
                      ? 'bg-amber-950/95 border-amber-400/80 text-amber-200 shadow-amber-500/30 ring-1 ring-amber-400/40'
                      : 'bg-indigo-950/95 border-indigo-400/80 text-indigo-200 shadow-indigo-500/30 ring-1 ring-indigo-400/40'
                  }`}
                >
                  <Swords className={`w-3.5 h-3.5 shrink-0 ${turnBanner.player === localSeat ? 'text-amber-400' : 'text-indigo-400'}`} />
                  <span className="font-cinzel font-bold text-[10.5px] sm:text-xs tracking-wider sm:tracking-widest uppercase whitespace-nowrap truncate">
                    TURN {turnBanner.turn} &bull; {turnBanner.player === localSeat ? 'YOUR TURN' : "OPPONENT'S TURN"}
                  </span>
                </div>
              </m.div>
            </div>
          )}
        </AnimatePresence>

        {/* ================= 1. OPPONENT TERRITORY ================= */}
        <div className="shrink-0 flex flex-col gap-1 w-full pt-0.5 lg:pt-1">
          {/* Desktop Top Strip: Opponent HUD & Clock (L) | Opponent Hand (Center) | Floating Utility Pill (R) */}
          <div className="w-full flex items-center justify-between gap-2 min-w-0">
            <div className="hidden lg:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-950/85 border border-slate-800/80 shrink-0">
              {pvpMeta ? (
                <Users className="w-3 h-3 text-sky-400 shrink-0" />
              ) : (
                <Bot className="w-3 h-3 text-rose-400 shrink-0" />
              )}
              <span className="text-[10px] font-cinzel font-bold text-slate-300 max-w-[130px] truncate">
                {pvpMeta
                  ? `${pvpMeta.opponentDisplayName} (${pvpMeta.opponentDeckName})`
                  : localSeat === 'player'
                  ? selectedOpponentDeck.name
                  : selectedPlayerDeck.name}
              </span>
              <PlayerClockBadge className="!min-w-[48px] !py-0 !text-[9.5px]" />
            </div>

            <div className="flex-1 min-w-0 flex items-center justify-center">
              <HandView
                hand={state.players[remoteSeat].hand}
                owner={remoteSeat}
                localSeat={localSeat}
                manaZone={state.players[remoteSeat].manaZone}
                isPlayerTurn={isPlayerTurn}
                phase={state.phase}
                manaChargedThisTurn={state.players[remoteSeat].manaChargedThisTurn}
                onHoverCard={handleHoverCard}
                onInspectCard={handleInspectCard}
              />
            </div>

            <div className="lg:hidden flex items-center shrink-0">
              <PlayerClockBadge className="!min-w-[44px] !px-1 !text-[9px]" />
            </div>

            <UtilityCornerPill
              className="hidden lg:inline-flex shrink-0 relative z-40"
              visualMode={visualMode}
              supportsWebGL2={supportsWebGL2}
              onToggleVisualMode={handleToggleVisualMode}
              audioMuted={audioMuted}
              onToggleAudioMute={handleToggleAudioMute}
              audioVolume={audioVolume}
              onAudioVolumeChange={handleAudioVolumeChange}
              onRestart={handleRestart}
              onNavigateToBuilder={onNavigateToBuilder}
              isInspectorCollapsed={isDesktopInspectorCollapsed}
              onToggleInspectorRail={() => setIsDesktopInspectorCollapsed((c) => !c)}
              isLogExpanded={isDesktopLogExpanded}
              onToggleLogRail={() => setIsDesktopLogExpanded((e) => !e)}
              logCount={state.actionLog.length}
              isPvpMode={Boolean(pvpMeta)}
              pvpConnectionStatus={pvpMeta?.connectionStatus}
              onOpenPvpLobby={onOpenPvpLobby}
              onConcede={pvpMeta?.onConcede}
            />
          </div>

          {/* Opponent Flanked Zone: Graveyard (L) | Mana + Shields (Center) | Deck (R) */}
          <ShieldsRow
            owner={remoteSeat}
            localSeat={localSeat}
            shields={state.players[remoteSeat].shields}
            manaZone={state.players[remoteSeat].manaZone}
            graveyard={state.players[remoteSeat].graveyard}
            deck={state.players[remoteSeat].deck}
            phase={state.phase}
            isPlayerTurn={isPlayerTurn}
            manaChargedThisTurn={state.players[remoteSeat].manaChargedThisTurn}
            showDeck={true}
            canTargetShields={canTargetShields}
            canDirectAttack={canDirectAttack}
            onDirectAttack={handleDirectAttack}
            selectedTarget={state.combatState?.target}
            selectedShieldIndices={selectedShieldIndices}
            requiredSelectionCount={requiredBreakerCount}
            onSelectShield={handleSelectShieldTarget}
            onHoverCard={handleHoverCard}
            onInspectCard={handleInspectCard}
            onInspectGraveyardCard={handleModalInspectCard}
            isInspectorCollapsed={isDesktopInspectorCollapsed}
          />
        </div>

        {/* ================= 2. THE BATTLEFIELD (CENTRAL COMBAT STAGE) ================= */}
        <div className="flex-1 min-h-0 w-full flex flex-col justify-between py-0.5 sm:py-1 relative my-0.5 px-0.5 sm:px-1">
          {state.pendingInteraction?.type === 'WAITING_FOR_OPPONENT' && (
            <div
              data-testid="waiting-for-opponent-banner"
              className="w-full flex items-center justify-center gap-2 px-3 py-1 mb-1 rounded-lg bg-slate-900/90 border border-indigo-400/50 text-xs font-cinzel font-bold text-indigo-200 shadow-md backdrop-blur-xs z-20"
            >
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse shrink-0" />
              <span>Waiting for opponent...</span>
            </div>
          )}
          {/* Action Banner: Blocker Arena Selection */}
          {blockerArenaSelection && (
            <div className="w-full flex items-center justify-between px-3 py-1.5 mb-1 rounded-lg bg-sky-950/90 border border-sky-500/60 shadow-lg text-xs animate-fade-in z-30">
              <div className="flex items-center gap-2 min-w-0">
                <Shield className="w-4 h-4 text-sky-400 animate-pulse shrink-0" />
                <span className="font-cinzel font-bold text-sky-200 truncate">
                  Click any highlighted Blocker in your Battle Zone to intercept!
                </span>
              </div>
              {!(
                (state.pendingInteraction?.type === 'BLOCK_DECLARATION' ||
                  state.pendingInteraction?.type === 'BLOCKER_CHOICE') &&
                state.pendingInteraction.isMandatory
              ) && (
                <button
                  type="button"
                  onClick={() => handleDeclareBlock(null)}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold transition-colors flex items-center gap-1 cursor-pointer shrink-0 ml-2"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Pass / Do Not Block</span>
                </button>
              )}
            </div>
          )}

          {/* Action Banner: Shield Trigger Target Selection */}
          {triggerTargetSelection && (
            <div className="w-full flex items-center justify-between px-3 py-1.5 mb-1 rounded-lg bg-amber-950/90 border border-amber-500/60 shadow-lg text-xs animate-fade-in z-30">
              <div className="flex items-center gap-2 min-w-0">
                <Zap className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
                <span className="font-cinzel font-bold text-amber-200 truncate">
                  Shield Trigger: Click a target creature on the battlefield for <strong className="text-white">{triggerTargetSelection.card.name}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const id = triggerTargetSelection.shieldId;
                  handleResolveShieldTrigger(id, false);
                }}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold transition-colors flex items-center gap-1 cursor-pointer shrink-0 ml-2"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel (Keep in Hand)</span>
              </button>
            </div>
          )}

          {/* Action Banner: Evolution / Vortex Bait Selection */}
          {evolutionCandidate && (
            <div className="w-full flex items-center justify-between px-3 py-1.5 mb-1 rounded-lg bg-cyan-950/90 border border-cyan-500/60 shadow-lg text-xs animate-fade-in z-30">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-cyan-400 animate-pulse shrink-0" />
                <span className="font-cinzel font-bold text-cyan-200 truncate">
                  {evolutionCandidate.isVortex
                    ? evolutionCandidate.selectedBaitIds.length === 0
                      ? `Vortex Evolution (${evolutionCandidate.card.name}): Click 1st bait creature`
                      : `Vortex Evolution (${evolutionCandidate.card.name}): Click 2nd bait creature`
                    : `Evolution (${evolutionCandidate.card.name}): Click bait creature to evolve onto`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEvolutionCandidate(null)}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold transition-colors flex items-center gap-1 cursor-pointer shrink-0 ml-2"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          )}

          {/* Opponent Field */}
          <div className="w-full flex-1 min-h-[72px] flex items-center justify-center rounded-lg border border-rose-500/15 bg-slate-950/25 backdrop-blur-xs px-1.5 py-0.5">
            <BattleZoneView
              battleZone={state.players[remoteSeat].battleZone}
              opponentBattleZone={state.players[localSeat].battleZone}
              playerState={state.players[remoteSeat]}
              opponentState={state.players[localSeat]}
              gameState={state}
              owner={remoteSeat}
              localSeat={localSeat}
              turn={state.turn}
              phase={state.phase}
              activePlayer={state.activePlayer}
              selectedAttackerId={selectedAttackerId}
              combatAttackerId={state.combatState?.attackerId}
              activeBeatEvent={activeBeat?.event ?? null}
              onSelectTargetCreature={handleSelectCreatureTarget}
              onInspectCard={handleInspectCard}
              onHoverCard={handleHoverCard}
              spellTargetMode={
                spellCandidate !== null ||
                triggerTargetSelection !== null ||
                pendingTargetSelection !== null
              }
              validSpellTargetIds={
                pendingTargetSelection
                  ? pendingTargetSelection.validTargetIds
                  : triggerTargetSelection
                  ? triggerTargetSelection.validTargetIds
                  : spellCandidate?.validTargetIds
              }
              selectedSpellTargetIds={
                spellCandidate && !pendingTargetSelection && !triggerTargetSelection
                  ? spellCandidate.selectedTargetIds
                  : undefined
              }
              onSelectSpellTarget={(targetId) => {
                if (pendingTargetSelection) {
                  dispatch({ type: 'SELECT_TARGETS', player: localSeat, selectedIds: [targetId] });
                } else if (triggerTargetSelection) {
                  handleResolveShieldTrigger(triggerTargetSelection.shieldId, true, [targetId]);
                } else {
                  handleSelectSpellTarget(targetId);
                }
              }}
            />
          </div>

          {/* Center Midline Horizon Rift & Primary Phase Controls */}
          <MidlineControlAnchor
            phase={state.phase}
            isPlayerTurn={isPlayerTurn}
            canDirectAttack={canDirectAttack}
            hasMandatoryAttack={hasMandatoryAttackers(state, localSeat)}
            isAutoPlayOpponent={
              isAutoPlayOpponent || state.seatControl?.[remoteSeat] === 'human' || Boolean(transport)
            }
            isInterruptLocked={isInterruptLocked}
            onDirectAttack={handleDirectAttack}
            onPassPhase={handlePassPhase}
            onEndTurn={handleEndTurn}
            onPlayOpponentMove={triggerAiStep}
          />

          {/* Player Field */}
          <div className="w-full flex-1 min-h-[72px] flex items-center justify-center rounded-lg border border-amber-500/15 bg-slate-950/25 backdrop-blur-xs px-1.5 py-0.5">
            <BattleZoneView
              battleZone={state.players[localSeat].battleZone}
              opponentBattleZone={state.players[remoteSeat].battleZone}
              playerState={state.players[localSeat]}
              opponentState={state.players[remoteSeat]}
              gameState={state}
              owner={localSeat}
              localSeat={localSeat}
              turn={state.turn}
              phase={state.phase}
              activePlayer={state.activePlayer}
              selectedAttackerId={selectedAttackerId}
              combatAttackerId={state.combatState?.attackerId}
              activeBeatEvent={activeBeat?.event ?? null}
              disableAttackSelection={
                disableBoardMutations ||
                spellCandidate !== null ||
                triggerTargetSelection !== null ||
                Boolean(pendingTargetSelection) ||
                evolutionCandidate !== null
              }
              onSelectAttacker={handleSelectAttacker}
              onInspectCard={handleInspectCard}
              onHoverCard={handleHoverCard}
              evolutionSelectionMode={evolutionCandidate !== null}
              validBaitIds={evolutionCandidate?.validBaitIds}
              onSelectBait={handleSelectBait}
              spellTargetMode={
                (spellCandidate !== null && spellCandidate.validTargetIds.some((id) => state.players[localSeat].battleZone.some((c) => c.instanceId === id))) ||
                (triggerTargetSelection !== null && triggerTargetSelection.validTargetIds.some((id) => state.players[localSeat].battleZone.some((c) => c.instanceId === id))) ||
                (pendingTargetSelection !== null && pendingTargetSelection.validTargetIds.some((id) => state.players[localSeat].battleZone.some((c) => c.instanceId === id)))
              }
              validSpellTargetIds={
                pendingTargetSelection
                  ? pendingTargetSelection.validTargetIds
                  : triggerTargetSelection
                  ? triggerTargetSelection.validTargetIds
                  : spellCandidate?.validTargetIds
              }
              selectedSpellTargetIds={
                spellCandidate && !pendingTargetSelection && !triggerTargetSelection
                  ? spellCandidate.selectedTargetIds
                  : undefined
              }
              onSelectSpellTarget={(targetId) => {
                if (pendingTargetSelection) {
                  dispatch({ type: 'SELECT_TARGETS', player: localSeat, selectedIds: [targetId] });
                } else if (triggerTargetSelection) {
                  handleResolveShieldTrigger(triggerTargetSelection.shieldId, true, [targetId]);
                } else {
                  handleSelectSpellTarget(targetId);
                }
              }}
              blockerSelectionMode={blockerArenaSelection}
              validBlockerIds={
                state.pendingInteraction?.type === 'BLOCK_DECLARATION' ||
                state.pendingInteraction?.type === 'BLOCKER_CHOICE'
                  ? state.pendingInteraction.validBlockerIds
                  : []
              }
              onSelectBlocker={(blockerId) => handleDeclareBlock(blockerId)}
            />
          </div>
        </div>

        {/* ================= 3. PLAYER TERRITORY ================= */}
        <div className="shrink-0 flex flex-col gap-1 w-full">
          {/* Manual Mana Payment Selection Prompt */}
          {manaPaymentCandidate && manaPaymentValidation && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-fit max-w-full mx-auto flex flex-wrap items-center justify-center gap-2 sm:gap-3 px-2.5 py-1 rounded-xl bg-amber-950/90 border border-amber-400/75 shadow-lg text-xs z-30"
            >
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
                <span className="font-cinzel font-bold text-amber-100 text-[11px]">
                  Tap {manaPaymentValidation.requiredCost} Mana to{' '}
                  {manaPaymentCandidate.kind === 'creature' ? 'Summon' : 'Cast'}{' '}
                  <strong className="text-white">{manaPaymentCandidate.card.name}</strong>
                </span>
                <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-900/90 border border-amber-500/40 text-amber-300 tabular-nums">
                  {manaPaymentValidation.selectedCount}/{manaPaymentValidation.requiredCost}
                </span>
                <div className="flex items-center gap-1">
                  {manaPaymentValidation.requiredCivs.map((civ) => {
                    const met = manaPaymentValidation.satisfiedCivs.includes(civ);
                    return (
                      <span
                        key={civ}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                          met
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                            : 'bg-rose-500/20 border-rose-400/60 text-rose-300'
                        }`}
                      >
                        {civ} {met ? '✓' : '✗'}
                      </span>
                    );
                  })}
                </div>
                {!manaPaymentValidation.valid &&
                  manaPaymentValidation.selectedCount >= manaPaymentValidation.requiredCost &&
                  manaPaymentValidation.reason && (
                    <span className="text-[11px] text-amber-200/90 font-sans">
                      {manaPaymentValidation.reason}
                    </span>
                  )}
              </div>
              <div className="flex items-center justify-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!manaPaymentValidation.valid}
                  onClick={handleConfirmManaPayment}
                  className={`px-3 py-1 rounded-md font-cinzel font-black text-[11px] flex items-center gap-1 transition-all ${
                    manaPaymentValidation.valid
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-md shadow-emerald-500/30 active:scale-95'
                      : 'bg-slate-800/95 text-slate-300 border border-slate-500/80 opacity-85 cursor-not-allowed'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{manaPaymentCandidate.kind === 'creature' ? 'Confirm Summon' : 'Confirm Cast'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setManaPaymentCandidate(null)}
                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          )}

          {/* Player Flanked Zone: Graveyard (L) | Shields + Collapsible Mana (Center) | Deck (R) */}
          <ShieldsRow
            owner={localSeat}
            localSeat={localSeat}
            shields={state.players[localSeat].shields}
            manaZone={state.players[localSeat].manaZone}
            graveyard={state.players[localSeat].graveyard}
            deck={state.players[localSeat].deck}
            phase={state.phase}
            isPlayerTurn={isPlayerTurn}
            manaChargedThisTurn={state.players[localSeat].manaChargedThisTurn}
            showDeck={true}
            canUndoMana={canUndoMana && !isInterruptLocked}
            onUndoMana={handleUndoChargeMana}
            manaPaymentMode={manaPaymentCandidate !== null}
            selectedPaymentManaIds={manaPaymentCandidate?.selectedManaIds}
            onTogglePaymentMana={handleTogglePaymentMana}
            onToggleManaTap={(cardInstanceId, forceTapped) => {
              if (isInterruptLocked) return;
              const targetMana = state.players[localSeat].manaZone.find((m) => m.instanceId === cardInstanceId);
              if (targetMana?.isSpent && forceTapped === false) {
                showToast(`${targetMana.card.name} was already spent this turn and cannot untap until start of turn.`);
                return;
              }
              dispatch({ type: 'TOGGLE_MANA_TAP', player: localSeat, cardInstanceId, forceTapped });
            }}
            onHoverCard={handleHoverCard}
            onInspectCard={handleInspectCard}
            onInspectGraveyardCard={handleModalInspectCard}
            isInspectorCollapsed={isDesktopInspectorCollapsed}
          />

          {/* Player Hand Tray */}
          <div className="w-full flex items-center justify-center">
            <HandView
              hand={state.players[localSeat].hand}
              owner={localSeat}
              localSeat={localSeat}
              manaZone={state.players[localSeat].manaZone}
              battleZone={state.players[localSeat].battleZone}
              opponentBattleZone={state.players[remoteSeat].battleZone}
              spellsCastThisTurn={state.players[localSeat].spellsCastThisTurn ?? 0}
              isPlayerTurn={isPlayerTurn}
              phase={state.phase}
              manaChargedThisTurn={state.players[localSeat].manaChargedThisTurn}
              disableActions={isInterruptLocked}
              pendingManaCardInstanceId={manaPaymentCandidate?.cardInstanceId ?? null}
              paymentProgressLabel={
                manaPaymentValidation
                  ? `${manaPaymentValidation.selectedCount}/${manaPaymentValidation.requiredCost}`
                  : undefined
              }
              onChargeMana={handleChargeMana}
              onSummonCreature={handleSummonCreature}
              onCastSpell={handleCastSpell}
              onHoverCard={handleHoverCard}
              onInspectCard={handleInspectCard}
            />
          </div>
        </div>
          </m.div>
        </TraumaViewport>

        {/* Lazy Three.js VFX Overlay Stage — Strictly 0 KB when in Lite Mode */}
        {visualMode === 'drama' && !webglFailed && (
          <Suspense fallback={null}>
            <LazyThreeVfxStage
              activeBeat={activeBeat}
              anchorRegistry={anchorRegistry}
              clearSignal={vfxClearSignal}
              localSeat={localSeat}
              onWebglFallback={handleWebglFallback}
            />
          </Suspense>
        )}

        {/* Anime Cut-In Slash Overlay — Drama Mode Only */}
        <AnimeCutInOverlay
          cutIn={activeBeat?.cutIn ?? null}
          beatId={activeBeat?.id ?? null}
          visualMode={visualMode}
          localSeat={localSeat}
        />
      </div>

      {/* Right Column: Collapsible Duel Log Rail (44px collapsed by default on lg+ so playmat >= 76.9%) */}
      <DuelLogPane
        className={
          isDesktopLogExpanded
            ? 'hidden lg:flex lg:w-72 xl:w-80 shrink-0 h-full'
            : 'hidden lg:flex w-11 shrink-0 h-full'
        }
        isCollapsed={!isDesktopLogExpanded}
        onCollapse={() => setIsDesktopLogExpanded((e) => !e)}
        actionLog={state.actionLog}
        activePlayer={state.activePlayer}
        phase={state.phase}
        isAutoPlayOpponent={isAutoPlayOpponent}
        onToggleAutoPlay={() => setIsAutoPlayOpponent(!isAutoPlayOpponent)}
        onRestart={handleRestart}
        onConcede={pvpMeta?.onConcede}
        onLeavePvpRoom={pvpMeta?.onLeaveRoom}
        onExit={onNavigateToBuilder}
        onInspectCard={handleInspectCard}
        onHoverCard={handleHoverCard}
      />

      {/* Slide-over Drawers for Narrow Viewports (< 1024px) */}
      {activeDrawer !== 'none' && (
        <div
          data-drawer={activeDrawer}
          className={`lg:hidden fixed inset-0 flex bg-slate-950/75 backdrop-blur-xs ${
            activeDrawer === 'inspector' ? 'z-[60]' : 'z-50'
          }`}
          onClick={() => setActiveDrawer('none')}
        >
          {activeDrawer === 'inspector' && (
            <div className="h-full flex" onClick={(e) => e.stopPropagation()}>
              <CardInspectorPane
                className="w-72 max-w-[85vw] shrink-0 h-full shadow-2xl"
                inspectedCard={hoveredCard || inspectedCard}
                inspectedCreature={activeInspectedCreature}
                gameState={state}
                livePower={liveInspectedPower}
                friendlyBattleZone={state.players[localSeat].battleZone}
                turn={state.turn}
                activePlayer={state.activePlayer}
                localSeat={localSeat}
                phase={state.phase}
                opponentDeck={selectedOpponentDeck}
                availableOpponentDecks={availableOpponentDecks}
                isRandomOpponentDeck={opponentDeckSelectionMode === 'random'}
                onSelectOpponentDeck={transport ? undefined : handleSelectOpponentDeck}
                pvpInspectorMeta={
                  pvpMeta
                    ? {
                        roomCode: pvpMeta.roomCode,
                        opponentDisplayName: pvpMeta.opponentDisplayName,
                        opponentDeckName: pvpMeta.opponentDeckName,
                        connectionStatus: pvpMeta.connectionStatus
                      }
                    : undefined
                }
                onClose={() => setActiveDrawer('none')}
              />
            </div>
          )}

          {activeDrawer === 'controls' && (
            <div className="h-full flex ml-auto" onClick={(e) => e.stopPropagation()}>
              <DuelLogPane
                className="w-80 max-w-[90vw] shrink-0 h-full shadow-2xl"
                actionLog={state.actionLog}
                activePlayer={state.activePlayer}
                phase={state.phase}
                isAutoPlayOpponent={isAutoPlayOpponent}
                onToggleAutoPlay={() => setIsAutoPlayOpponent(!isAutoPlayOpponent)}
                onRestart={() => {
                  handleRestart();
                  setActiveDrawer('none');
                }}
                onConcede={
                  pvpMeta
                    ? () => {
                        pvpMeta.onConcede();
                        setActiveDrawer('none');
                      }
                    : undefined
                }
                onLeavePvpRoom={
                  pvpMeta
                    ? () => {
                        pvpMeta.onLeaveRoom();
                        setActiveDrawer('none');
                      }
                    : undefined
                }
                onExit={onNavigateToBuilder}
                onInspectCard={(c) => {
                  handleInspectCard(c);
                  setActiveDrawer('inspector');
                }}
                onHoverCard={handleHoverCard}
                onClose={() => setActiveDrawer('none')}
              />
            </div>
          )}
        </div>
      )}

      {/* Modals & Overlays */}
      <TriggerModal
        isOpen={isPlayerTriggerPending && triggerTargetSelection === null}
        interaction={
          state.pendingInteraction?.type === 'SHIELD_TRIGGER_RESOLUTION' ||
          state.pendingInteraction?.type === 'SHIELD_TRIGGER_CHOICE'
            ? state.pendingInteraction
            : null
        }
        state={state}
        onResolve={handleResolveShieldTrigger}
        onStartArenaTargetSelect={(shieldId, card, validTargetIds) => {
          setTriggerTargetSelection({ shieldId, card, validTargetIds });
        }}
      />

      <BlockerModal
        isOpen={isPlayerBlockerPending && !blockerArenaSelection}
        interaction={
          state.pendingInteraction?.type === 'BLOCK_DECLARATION' ||
          state.pendingInteraction?.type === 'BLOCKER_CHOICE'
            ? state.pendingInteraction
            : null
        }
        state={state}
        onStartArenaSelect={() => setBlockerArenaSelection(true)}
        onPassBlock={() => handleDeclareBlock(null)}
        onAutoForceBlock={(blockerId) => handleDeclareBlock(blockerId)}
      />

      <GameOverModal
        isOpen={state.winner !== null && !inspectingFinishedBoard}
        winner={state.winner}
        state={state}
        localSeat={localSeat}
        isPvpMode={Boolean(pvpMeta)}
        onRestart={pvpMeta ? pvpMeta.onRematch : handleRestart}
        onLeavePvpRoom={pvpMeta?.onLeaveRoom}
        onChangeDecks={onNavigateToBuilder}
        onSeeBoard={() => setInspectingFinishedBoard(true)}
        onViewMatchHistory={onNavigateToMatchHistory}
      />

      {state.winner !== null && inspectingFinishedBoard && (
        <div
          data-testid="finished-board-bar"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-slate-900/95 border border-amber-400/60 shadow-2xl flex flex-wrap items-center gap-2.5 backdrop-blur-md"
        >
          <span className="text-xs font-cinzel font-bold text-amber-200 flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-cyan-400" />
            {state.winner === localSeat ? 'Victory — Inspecting Final Board' : 'Defeat — Inspecting Final Board'}
          </span>
          <button
            type="button"
            onClick={() => setInspectingFinishedBoard(false)}
            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-600 cursor-pointer"
          >
            Back to Summary
          </button>
          {onNavigateToMatchHistory && (
            <button
              type="button"
              onClick={onNavigateToMatchHistory}
              className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold border border-slate-600 flex items-center gap-1 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              Match History
            </button>
          )}
          <button
            type="button"
            onClick={pvpMeta ? pvpMeta.onRematch : handleRestart}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {pvpMeta ? 'Rematch' : 'Play Again'}
          </button>
        </div>
      )}

      {deckChangePrompt && (
        <div
          data-testid="deck-change-prompt"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-400/50 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-cinzel text-lg font-bold text-amber-100">
                  Deck Updated in Builder
                </h2>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  You currently have an active duel underway. Would you like to restart the match with{' '}
                  <span className="font-semibold text-white">{deckChangePrompt.deck.name}</span> or continue playing your current match?
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  dismissedDeckFpRef.current = deckChangePrompt.fingerprint;
                  setDeckChangePrompt(null);
                }}
                className="w-full sm:w-1/2 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer"
              >
                Continue Current Match
              </button>
              <button
                type="button"
                onClick={() => {
                  const newDeck = deckChangePrompt.deck;
                  dismissedDeckFpRef.current = null;
                  setDeckChangePrompt(null);
                  setSelectedPlayerDeck(newDeck);
                  setVfxClearSignal((s) => s + 1);
                  setInspectingFinishedBoard(false);
                  setSelectedAttackerId(null);
                  setSelectedShieldIndices([]);
                  setEvolutionCandidate(null);
                  setSpellCandidate(null);
                  setBlockerArenaSelection(false);
                  setTriggerTargetSelection(null);
                  setManaPaymentCandidate(null);
                  dispatch({
                    type: 'RESET_GAME',
                    playerDeck: newDeck,
                    opponentDeck: selectedOpponentDeck
                  });
                  startNewCoinToss();
                }}
                className="w-full sm:w-1/2 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Restart with New Deck
              </button>
            </div>
          </div>
        </div>
      )}

      {spellCandidate && spellCandidate.maxTargets > 1 && (
        <div
          data-testid="multi-spell-target-bar"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-slate-900/95 border border-purple-400/60 shadow-2xl flex flex-wrap items-center gap-3 backdrop-blur-md"
        >
          <span className="text-xs font-medium text-purple-100">
            {spellCandidate.card.name}: Selected {spellCandidate.selectedTargetIds.length} / {spellCandidate.maxTargets}
          </span>
          <button
            type="button"
            disabled={spellCandidate.selectedTargetIds.length < spellCandidate.minTargets}
            onClick={() => {
              const cand = spellCandidate;
              setSpellCandidate(null);
              beginPlayWithManualMana({
                kind: 'spell',
                cardInstanceId: cand.cardInstanceId,
                card: cand.card,
                targets: cand.selectedTargetIds
              });
            }}
            className={`px-3 py-1 rounded-lg text-xs font-bold ${
              spellCandidate.selectedTargetIds.length >= spellCandidate.minTargets
                ? 'bg-purple-500 hover:bg-purple-400 text-white cursor-pointer'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            Confirm ({spellCandidate.selectedTargetIds.length})
          </button>
          <button
            type="button"
            onClick={() => setSpellCandidate(null)}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      <OptionalChoiceModal
        isOpen={isOptionalChoicePending}
        abilityName={optionalChoiceData?.abilityName || 'Optional Ability'}
        prompt={optionalChoiceData?.prompt || 'Would you like to activate this ability?'}
        sourceCard={optionalSourceCard}
        onAccept={handleAcceptOptionalChoice}
        onDecline={handleDeclineOptionalChoice}
      />

      <CoinTossModal
        isOpen={!isDeckBlocked && coinToss !== null}
        outcome={coinToss?.outcome ?? null}
        isFlipping={coinToss?.isFlipping ?? false}
        onResolve={handleResolveCoinToss}
        onOpenPvpLobby={onOpenPvpLobby}
      />

      {/* Floating Attack vs $tap Choice Bar */}
      {tapChoiceCreatureId && (() => {
        const tapChoiceCreature = state.players[localSeat].battleZone.find((c) => c.instanceId === tapChoiceCreatureId);
        if (!tapChoiceCreature) return null;
        const canAttackWithChoice = canCreatureAttack(state, tapChoiceCreature, undefined, localSeat).valid;
        const availableTapOptions = getAvailableTapAbilities(
          state.players[localSeat].battleZone,
          tapChoiceCreature
        );
        return (
          <div
            data-testid="tap-choice-bar"
            className="fixed bottom-28 left-1/2 -translate-x-1/2 z-40 px-4 py-3 rounded-2xl bg-slate-900/95 border border-violet-400/60 shadow-2xl flex flex-wrap items-center justify-center gap-2.5 backdrop-blur-md max-w-[calc(100vw-24px)]"
          >
            <span className="text-xs font-cinzel font-bold text-slate-100">
              {tapChoiceCreature.card.name}:
            </span>
            <button
              type="button"
              disabled={!canAttackWithChoice}
              onClick={() => {
                setTapChoiceCreatureId(null);
                setSelectedAttackerId(tapChoiceCreature.instanceId);
                setSelectedShieldIndices([]);
                showToast('Select an opponent shield or creature target to attack!');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                canAttackWithChoice
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                  : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
              }`}
              title={canAttackWithChoice ? 'Declare an attack' : 'Cannot attack right now'}
            >
              Attack
            </button>
            {availableTapOptions.map((opt) => (
              <button
                key={opt.source}
                type="button"
                onClick={() => {
                  setTapChoiceCreatureId(null);
                  dispatch({
                    type: 'ACTIVATE_TAP_ABILITY',
                    player: localSeat,
                    creatureInstanceId: tapChoiceCreature.instanceId,
                    abilitySource: opt.source
                  });
                }}
                title={opt.description}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white cursor-pointer transition-colors"
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setTapChoiceCreatureId(null)}
              className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        );
      })()}

      <DeckSearchModal
        isOpen={state.pendingInteraction?.type === 'DECK_SEARCH' && state.pendingInteraction.player === localSeat}
        interaction={state.pendingInteraction?.type === 'DECK_SEARCH' ? state.pendingInteraction : null}
        deck={state.players[localSeat].deck}
        isInspectorCollapsed={isDesktopInspectorCollapsed}
        onSelectCard={(id) => dispatch({ type: 'RESOLVE_DECK_SEARCH', player: localSeat, selectedCardInstanceId: id })}
        onSkip={() => dispatch({ type: 'RESOLVE_DECK_SEARCH', player: localSeat, selectedCardInstanceId: null })}
        onHoverCard={handleHoverCard}
        onInspectCard={handleModalInspectCard}
      />

      <ZoneSelectionModal
        isOpen={state.pendingInteraction?.type === 'ZONE_SELECTION' && state.pendingInteraction.player === localSeat}
        interaction={state.pendingInteraction?.type === 'ZONE_SELECTION' ? state.pendingInteraction : null}
        localSeat={localSeat}
        isInspectorCollapsed={isDesktopInspectorCollapsed}
        onConfirm={(selectedIds, selectedRace) =>
          dispatch({
            type: 'RESOLVE_ZONE_SELECTION',
            player: localSeat,
            selectedIds,
            selectedRace
          })
        }
        onHoverCard={handleHoverCard}
        onInspectCard={handleModalInspectCard}
      />

      <SilentSkillModal
        isOpen={state.pendingInteraction?.type === 'SILENT_SKILL_CHOICE' && state.pendingInteraction.player === localSeat}
        interaction={state.pendingInteraction?.type === 'SILENT_SKILL_CHOICE' ? state.pendingInteraction : null}
        isInspectorCollapsed={isDesktopInspectorCollapsed}
        onResolve={(activate) =>
          dispatch({
            type: 'RESOLVE_SILENT_SKILL_CHOICE',
            player: localSeat,
            activate
          })
        }
        onHoverCard={handleHoverCard}
        onInspectCard={handleModalInspectCard}
      />

      {state.pendingInteraction?.type === 'TARGET_SELECTION' &&
        state.pendingInteraction.player === localSeat &&
        state.pendingInteraction.minTargets === 0 && (
          <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2.5 bg-slate-900/95 border border-amber-500/60 rounded-xl px-4 py-2 shadow-2xl backdrop-blur-md">
            <span className="text-xs text-amber-200 font-medium font-sans">
              {state.pendingInteraction.prompt}
            </span>
            <button
              type="button"
              onClick={() => dispatch({ type: 'SELECT_TARGETS', player: localSeat, selectedIds: [] })}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-cinzel font-bold border border-slate-600 transition-colors cursor-pointer"
            >
              Skip Ability
            </button>
          </div>
      )}

      {isDeckBlocked && (
        <div
          data-testid="duel-illegal-deck-blocker"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-900/95 p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-cinzel text-lg font-bold text-rose-100">
                  {isActiveDeckCopyIllegal ? 'Illegal Deck Detected' : 'Draft / Undersized Deck'}
                </h2>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  {isActiveDeckCopyIllegal ? (
                    <>
                      <span className="font-semibold text-white">{activeDeck.name}</span> exceeds Duel Masters&apos; 4-copy limit per canonical card name across set printings:
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-white">{activeDeck.name}</span> currently has{' '}
                      <span className="font-bold text-amber-300">{activeDeckItemCount}</span> card{activeDeckItemCount === 1 ? '' : 's'}. English Duel Masters rules require at least{' '}
                      <span className="font-bold text-white">40 cards</span> to start a duel.
                    </>
                  )}
                </p>
              </div>
            </div>

            {isActiveDeckCopyIllegal && (
              <ul className="rounded-xl bg-slate-950/70 border border-rose-500/25 p-3 space-y-1.5 text-xs text-rose-200 max-h-40 overflow-y-auto">
                {activeDeckCopyLegality.overLimitCards.map((v) => (
                  <li key={v.canonicalName} className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{v.name}</span>
                    <span className="font-bold text-rose-300 shrink-0">
                      {v.count} / {v.limit} copies
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <p className="text-[11px] text-slate-400">
              {isActiveDeckCopyIllegal
                ? 'Trim duplicate printings in the Deck Builder or play this match with a legal preset deck instead.'
                : 'Add more cards in the Deck Builder to reach 40+ cards, or play this match with a legal preset deck instead.'}
            </p>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              {onNavigateToBuilder && (
                <button
                  type="button"
                  onClick={onNavigateToBuilder}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-cinzel text-xs font-bold shadow-lg transition-colors cursor-pointer"
                >
                  Fix in Deck Builder
                </button>
              )}
              {fallbackPresetDeck && (
                <button
                  type="button"
                  onClick={handleUsePresetFallback}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 font-cinzel text-xs font-bold transition-colors cursor-pointer"
                >
                  Use Preset: {fallbackPresetDeck.name}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 text-white font-semibold text-xs shadow-2xl animate-fade-in pointer-events-none">
          <Sparkles className="w-4 h-4" />
          <span>{toastMessage}</span>
        </div>
      )}
        </div>
      </LazyMotion>
    </MotionConfig>
  );
};

export const DuelArena: React.FC<DuelArenaProps> = (props) => {
  const { user: authUser } = useAuth();
  const [pvpTransport, setPvpTransport] = useState<SsePvpTransport | null>(null);
  const [pvpPayload, setPvpPayload] = useState<PvpRoomViewPayload | null>(null);
  const [pvpConnStatus, setPvpConnStatus] = useState<ConnectionStatus>('disconnected');
  const [pvpLocalDeck, setPvpLocalDeck] = useState<Deck | null>(null);
  const [pvpMatchEpoch, setPvpMatchEpoch] = useState<number>(0);
  const [isPvpLobbyOpen, setIsPvpLobbyOpen] = useState<boolean>(() =>
    Boolean(!props.transport && props.initialRoomCode)
  );
  const [storedSession, setStoredSession] = useState<StoredPvpSession | null>(() =>
    props.transport ? null : loadStoredPvpSession()
  );
  const [pvpBusy, setPvpBusy] = useState<boolean>(false);
  const [pvpError, setPvpError] = useState<string | null>(null);
  const [externalToast, setExternalToast] = useState<{ id: number; text: string } | null>(null);

  const transportRef = useRef<SsePvpTransport | null>(null);
  const lastRoomStatusRef = useRef<string | null>(null);

  const detachTransport = useCallback((clearSessionStorage: boolean) => {
    if (transportRef.current) {
      transportRef.current.destroy();
      transportRef.current = null;
    }
    setPvpTransport(null);
    setPvpPayload(null);
    setPvpConnStatus('disconnected');
    setPvpLocalDeck(null);
    lastRoomStatusRef.current = null;
    if (clearSessionStorage) {
      clearStoredPvpSession();
      setStoredSession(null);
    }
  }, []);

  const attachTransport = useCallback(
    (session: StoredPvpSession, initialPayload: PvpRoomViewPayload, deck?: Deck | null) => {
      if (transportRef.current) {
        transportRef.current.destroy();
      }
      saveStoredPvpSession(session);
      setStoredSession(session);
      if (deck) {
        setPvpLocalDeck(deck);
      }

      const nextTransport = createSseMatchTransport({
        roomCode: session.roomCode,
        seat: session.seat,
        seatToken: session.seatToken,
        initialPayload,
        onActionError: (msg) => {
          setExternalToast({ id: Date.now(), text: msg });
        }
      });

      transportRef.current = nextTransport;
      lastRoomStatusRef.current = initialPayload.status;
      setPvpTransport(nextTransport);
      setPvpPayload(initialPayload);
      setPvpConnStatus(nextTransport.connectionStatus);

      if (initialPayload.status === 'IN_PROGRESS' && initialPayload.state) {
        setPvpMatchEpoch((e) => e + 1);
        setIsPvpLobbyOpen(false);
      } else {
        setIsPvpLobbyOpen(true);
      }

      nextTransport.subscribeRoom((incoming, nextStatus) => {
        setPvpPayload(incoming);
        setPvpConnStatus(nextStatus);
        const prevStatus = lastRoomStatusRef.current;
        lastRoomStatusRef.current = incoming.status;
        if (prevStatus !== 'IN_PROGRESS' && incoming.status === 'IN_PROGRESS' && incoming.state) {
          setPvpMatchEpoch((e) => e + 1);
          setIsPvpLobbyOpen(false);
        } else if (
          (incoming.status === 'DECK_SELECT' || incoming.status === 'WAITING_FOR_PLAYER') &&
          prevStatus !== incoming.status
        ) {
          setIsPvpLobbyOpen(true);
        }
      });
    },
    []
  );

  // Auto-reconnect an existing active PvP session across browser refresh (unless joining a new ?room= link)
  useEffect(() => {
    if (props.transport || props.initialRoomCode) return;
    const saved = loadStoredPvpSession();
    if (!saved || transportRef.current) return;

    let cancelled = false;
    setPvpBusy(true);
    pvpApi
      .fetchRoomState(saved.roomCode, saved.seatToken)
      .then((payload) => {
        if (cancelled) return;
        attachTransport(saved, payload);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          clearStoredPvpSession();
          setStoredSession(null);
        }
      })
      .finally(() => {
        if (!cancelled) setPvpBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [props.transport, props.initialRoomCode, attachTransport]);

  useEffect(() => {
    return () => {
      if (transportRef.current) {
        transportRef.current.destroy();
        transportRef.current = null;
      }
    };
  }, []);

  const handleCreateRoom = useCallback(
    async (displayName: string) => {
      setPvpBusy(true);
      setPvpError(null);
      try {
        const res = await pvpApi.createRoom(displayName, {
          lobbyConfig: createLobbyConfig(props.activeDeck.mode)
        });
        const session: StoredPvpSession = {
          roomCode: res.roomCode,
          seat: res.seat,
          seatToken: res.seatToken,
          displayName
        };
        const initialPayload: PvpRoomViewPayload = {
          roomCode: res.roomCode,
          seat: res.seat,
          seq: res.seq,
          status: res.room.status,
          room: res.room,
          state: null
        };
        attachTransport(session, initialPayload);
      } catch (err) {
        setPvpError(err instanceof Error ? err.message : 'Unable to create room.');
      } finally {
        setPvpBusy(false);
      }
    },
    [attachTransport]
  );

  const handleJoinRoom = useCallback(
    async (roomCode: string, displayName: string) => {
      setPvpBusy(true);
      setPvpError(null);
      try {
        const res = await pvpApi.joinRoom(roomCode, displayName);
        const session: StoredPvpSession = {
          roomCode: res.roomCode,
          seat: res.seat,
          seatToken: res.seatToken,
          displayName
        };
        const initialPayload: PvpRoomViewPayload = {
          roomCode: res.roomCode,
          seat: res.seat,
          seq: res.seq,
          status: res.room.status,
          room: res.room,
          state: null
        };
        attachTransport(session, initialPayload);
      } catch (err) {
        setPvpError(err instanceof Error ? err.message : 'Unable to join room.');
      } finally {
        setPvpBusy(false);
      }
    },
    [attachTransport]
  );

  const handleReconnectStored = useCallback(async () => {
    if (!storedSession) return;
    setPvpBusy(true);
    setPvpError(null);
    try {
      const payload = await pvpApi.fetchRoomState(storedSession.roomCode, storedSession.seatToken);
      attachTransport(storedSession, payload);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        clearStoredPvpSession();
        setStoredSession(null);
      }
      setPvpError(err instanceof Error ? err.message : 'Unable to reconnect to previous room.');
    } finally {
      setPvpBusy(false);
    }
  }, [storedSession, attachTransport]);

  const handleSetReady = useCallback(
    async (deck: Deck | null, ready: boolean) => {
      const t = transportRef.current;
      if (!t) return;
      setPvpBusy(true);
      setPvpError(null);
      try {
        if (ready && deck) {
          setPvpLocalDeck(deck);
          const cur = loadStoredPvpSession();
          if (cur) {
            saveStoredPvpSession({ ...cur, deckId: deck.id, deckName: deck.name });
          }
        }
        await t.setReady(deck, ready);
      } catch (err) {
        setPvpError(err instanceof Error ? err.message : 'Failed to update ready state.');
      } finally {
        setPvpBusy(false);
      }
    },
    []
  );

  const handleLeaveRoom = useCallback(() => {
    detachTransport(true);
    setIsPvpLobbyOpen(false);
    setPvpError(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, [detachTransport]);

  const handleConcedePvp = useCallback(() => {
    const t = transportRef.current;
    if (!t) return;
    void t.dispatch({ type: 'CONCEDE', player: t.localSeat });
  }, []);

  const handleRematchPvp = useCallback(() => {
    const t = transportRef.current;
    if (!t) return;
    void t.requestRematch().catch((err) => {
      setExternalToast({
        id: Date.now(),
        text: err instanceof Error ? err.message : 'Unable to start rematch.'
      });
    });
  }, []);

  if (props.transport) {
    return <DuelArenaCore {...props} />;
  }

  const isActiveOnlineMatch =
    Boolean(pvpTransport && pvpPayload?.state) &&
    (pvpPayload?.status === 'IN_PROGRESS' || pvpPayload?.status === 'FINISHED');

  const resolvedPvpMeta: PvpMatchMetadata | undefined =
    isActiveOnlineMatch && pvpPayload
      ? (() => {
          const seat = pvpPayload.seat;
          const oppSeat: PlayerId = seat === 'player' ? 'opponent' : 'player';
          return {
            roomCode: pvpPayload.roomCode,
            seat,
            localDisplayName: pvpPayload.room.seats[seat].displayName,
            opponentDisplayName: pvpPayload.room.seats[oppSeat].displayName,
            localDeckName: pvpPayload.room.seats[seat].deckName ?? props.activeDeck.name,
            opponentDeckName: pvpPayload.room.seats[oppSeat].deckName ?? 'Opponent Deck',
            localDeck: pvpLocalDeck,
            connectionStatus: pvpConnStatus,
            onConcede: handleConcedePvp,
            onRematch: handleRematchPvp,
            onLeaveRoom: handleLeaveRoom
          };
        })()
      : undefined;

  return (
    <>
      <DuelArenaCore
        key={isActiveOnlineMatch ? `pvp-${pvpMatchEpoch}` : 'local-ai'}
        {...props}
        transport={isActiveOnlineMatch ? pvpTransport ?? undefined : undefined}
        pvpMeta={resolvedPvpMeta}
        externalToast={externalToast}
        onOpenPvpLobby={() => {
          setPvpError(null);
          setIsPvpLobbyOpen(true);
        }}
      />

      <PvpLobbyModal
        isOpen={isPvpLobbyOpen}
        onClose={() => {
          setPvpError(null);
          setIsPvpLobbyOpen(false);
        }}
        defaultDisplayName={authUser?.displayName || authUser?.username || 'Duelist'}
        activeDeck={props.activeDeck}
        savedDecks={props.savedDecks ?? []}
        presetDecks={props.presetDecks ?? []}
        initialJoinCode={props.initialRoomCode}
        storedSession={!pvpPayload ? storedSession : null}
        activeRoomPayload={pvpPayload}
        connectionStatus={pvpConnStatus}
        errorMessage={pvpError}
        isBusy={pvpBusy}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onReconnectStored={handleReconnectStored}
        onDismissStoredSession={() => {
          clearStoredPvpSession();
          setStoredSession(null);
        }}
        onSetReady={handleSetReady}
        onLeaveRoom={handleLeaveRoom}
      />
    </>
  );
};

export default DuelArena;
