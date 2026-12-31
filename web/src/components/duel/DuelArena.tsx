import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { Sparkles, Swords, Shield, Zap, X, Eye, Bot, CheckCircle2, Layers, AlertTriangle, RotateCcw, History, Users } from 'lucide-react';
import { LazyMotion, MotionConfig, domMax, m, AnimatePresence } from 'motion/react';
import type { Deck, CardDefinition } from '../../types/card';
import type { ActiveMode } from '../../types/profile';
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
import { getSpellCastRestrictionReason } from '../../engine/continuous';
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
import { ArenaHeader } from './ArenaHeader.tsx';
import { TacticalCommandRail } from './TacticalCommandRail.tsx';
import { AvatarBadge } from '../profile/AvatarBadge.tsx';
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
  activeMode?: ActiveMode;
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
  activeMode,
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
  const { status: authStatus, user: authUser } = useAuth();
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
  const [rightRailTab, setRightRailTab] = useState<'inspector' | 'log'>('inspector');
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
    rightRailTab,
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
      const next = prev?.id === card.id && !creature && !inspectedCreature ? null : card;
      if (!next) setInspectedCreature(null);
      else setInspectedCreature(creature ?? null);
      return next;
    });
  }, [inspectedCreature]);

  const handleModalInspectCard = useCallback((card: CardDefinition) => {
    // Modal inspect controls always display the card (never toggle it off) and
    // reveal the inspector rail on desktop or slide-over drawer on mobile.
    setInspectedCard(card);
    setInspectedCreature(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setActiveDrawer('inspector');
    } else {
      setIsDesktopInspectorCollapsed(false);
      setRightRailTab('inspector');
    }
  }, []);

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
    const isAttackingPreview =
      selectedAttackerId === liveCopy.instanceId ||
      state.combatState?.attackerId === liveCopy.instanceId;
    return getCreatureEffectivePower(
      liveCopy,
      isAttackingPreview,
      state.players[owner],
      state.players[opp],
      state.activePlayer !== owner,
      state
    );
  }, [hoveredCard, hoveredCreature, inspectedCard, inspectedCreature, selectedAttackerId, state]);

  // Desktop & Duel keyboard shortcuts: 'Space' fast-forwards active animation, 'Escape' closes drawers/modes, 'L' toggles Log rail
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && (activeDrawer === 'inspector' || activeDrawer === 'controls')) {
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
        } else if (triggerTargetSelection) {
          handleResolveShieldTrigger(triggerTargetSelection.shieldId, false);
        } else if (
          blockerArenaSelection &&
          !(
            (state.pendingInteraction?.type === 'BLOCK_DECLARATION' ||
              state.pendingInteraction?.type === 'BLOCKER_CHOICE') &&
            state.pendingInteraction.isMandatory
          )
        ) {
          handleDeclareBlock(null);
        } else if (tapChoiceCreatureId) {
          setTapChoiceCreatureId(null);
        } else if (selectedAttackerId) {
          setSelectedAttackerId(null);
        } else if (!isDesktopInspectorCollapsed && rightRailTab === 'log') {
          setRightRailTab('inspector');
        }
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'l' || e.key === 'L')) {
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setActiveDrawer((d) => (d === 'controls' ? 'none' : 'controls'));
        } else if (isDesktopInspectorCollapsed) {
          setIsDesktopInspectorCollapsed(false);
          setRightRailTab('log');
        } else {
          setRightRailTab((prev) => (prev === 'log' ? 'inspector' : 'log'));
        }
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
    isDesktopInspectorCollapsed,
    rightRailTab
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

      const validBaits = state.players[localSeat].battleZone.filter((b) =>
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

  const playerDeckCivs = useMemo(
    () =>
      Array.from(
        new Set(selectedPlayerDeck.items.flatMap((item) => item.card.civilizations))
      ).join(' / ') || 'Standard Deck',
    [selectedPlayerDeck]
  );

  const opponentDeckCivs = useMemo(
    () =>
      Array.from(
        new Set(selectedOpponentDeck.items.flatMap((item) => item.card.civilizations))
      ).join(' / ') || 'Standard Deck',
    [selectedOpponentDeck]
  );

  const inspectorActions = (() => {
    const active = inspectedCard;
    if (!active || isInterruptLocked || evolutionCandidate || spellCandidate || manaPaymentCandidate) {
      return null;
    }

    if (activeInspectedCreature && activeInspectedCreature.owner === localSeat && isPlayerTurn) {
      const canAtk = canCreatureAttack(state, activeInspectedCreature, undefined, localSeat).valid;
      const availableTaps = getAvailableTapAbilities(
        state.players[localSeat].battleZone,
        activeInspectedCreature
      );
      const canTap =
        availableTaps.length > 0 &&
        canActivateTapAbility(state, activeInspectedCreature, localSeat, { ignorePhase: true }).valid;
      if ((canAtk || canTap) && (state.phase === 'MAIN' || state.phase === 'ATTACK')) {
        const oppUnbroken = state.players[remoteSeat].shields.filter((s) => !s.isBroken).length;
        const canThisDirectAttack =
          canAtk &&
          oppUnbroken === 0 &&
          canCreatureAttack(state, activeInspectedCreature, { type: 'player' }, localSeat).valid;
        return (
          <>
            {canThisDirectAttack ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedAttackerId(null);
                  setSelectedShieldIndices([]);
                  dispatch({
                    type: 'DECLARE_ATTACK',
                    player: localSeat,
                    attackerId: activeInspectedCreature.instanceId,
                    target: { type: 'player' }
                  });
                }}
                className="w-full min-h-[44px] lg:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              >
                <span>Direct Attack Opponent</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSelectAttacker(activeInspectedCreature.instanceId)}
                className="w-full min-h-[44px] lg:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              >
                <span>
                  {canTap && canAtk
                    ? 'Attack / Tap Ability'
                    : canTap
                    ? 'Use Tap Ability'
                    : selectedAttackerId === activeInspectedCreature.instanceId
                    ? 'Select Target on Board'
                    : 'Attack with Creature'}
                </span>
              </button>
            )}
          </>
        );
      }
      return null;
    }

    if (activeInspectedCreature) return null;

    const handItem = state.players[localSeat].hand.find((c) => c.card.id === active.id);
    if (handItem && isPlayerTurn) {
      const isCreature = handItem.card.type.includes('Creature');
      const isSpell = handItem.card.type.includes('Spell');
      const canCharge = !state.players[localSeat].manaChargedThisTurn && state.phase === 'MANA_CHARGE';
      const canPlay =
        (state.phase === 'MAIN' || state.phase === 'MANA_CHARGE') &&
        getSpellCastRestrictionReason(
          handItem.card,
          state.players[localSeat].battleZone,
          state.players[remoteSeat].battleZone
        ) === null &&
        (isCreature
          ? canSummonCreature(state, localSeat, handItem.card).allowed
          : isSpell
          ? canCastSpell(state, localSeat, handItem.card).allowed
          : false) &&
        canPayManaCost(
          state.players[localSeat].manaZone,
          handItem.card,
          state.players[localSeat].battleZone,
          state.players[remoteSeat].battleZone
        );
      if (canPlay || canCharge) {
        return (
          <>
            {canPlay && (
              <button
                type="button"
                onClick={() =>
                  isCreature
                    ? handleSummonCreature(handItem.instanceId)
                    : isSpell
                    ? handleCastSpell(handItem.instanceId)
                    : undefined
                }
                className="w-full min-h-[44px] lg:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              >
                <span>
                  {isCreature ? 'Summon Creature' : 'Cast Spell'} ({getEffectiveManaCost(handItem.card, state.players[localSeat].battleZone, state.players[remoteSeat].battleZone)} Mana)
                </span>
              </button>
            )}
            {canCharge && (
              <button
                type="button"
                onClick={() => handleChargeMana(handItem.instanceId)}
                className="w-full min-h-[44px] lg:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label text-sm font-semibold transition-colors hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              >
                <span>Charge as Mana</span>
              </button>
            )}
          </>
        );
      }
    }

    return null;
  })();

  const inspectorNode = (
    <CardInspectorPane
      embedded={true}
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
      actionButtons={inspectorActions}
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
  );

  const duelLogNode = (
    <DuelLogPane
      embedded={true}
      isActive={rightRailTab === 'log'}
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
  );

  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domMax} strict>
        <div
          onPointerDown={() => getAudioEngine().unlock()}
          className="kaijudo-arena relative w-full h-full flex flex-col overflow-hidden bg-dark-background text-dark-on-surface font-body select-none"
        >
          {/* Top Kaijudo Arena Header */}
          <ArenaHeader
            turn={state.turn}
            phase={state.phase}
            isPlayerTurn={isPlayerTurn}
            isPvpMode={Boolean(pvpMeta)}
            pvpConnectionStatus={pvpMeta?.connectionStatus}
            formatLabel={(() => {
              const displayedDeck = pvpMeta?.localDeck ?? selectedPlayerDeck;
              const effectiveFormatMode = displayedDeck.id.startsWith('preset-')
                ? 'STANDARD'
                : activeMode ?? displayedDeck.mode;
              return effectiveFormatMode === 'GACHA'
                ? 'Gacha Format • Best of 1'
                : 'Standard Format • Best of 1';
            })()}
            visualMode={visualMode}
            supportsWebGL2={supportsWebGL2}
            onToggleVisualMode={handleToggleVisualMode}
            audioMuted={audioMuted}
            onToggleAudioMute={handleToggleAudioMute}
            audioVolume={audioVolume}
            onAudioVolumeChange={handleAudioVolumeChange}
            onOpenPvpLobby={onOpenPvpLobby}
            onRestart={handleRestart}
            onConcede={pvpMeta?.onConcede}
            onLeave={pvpMeta ? pvpMeta.onLeaveRoom : onNavigateToBuilder}
            onOpenMobileInspector={() => setActiveDrawer((d) => (d === 'inspector' ? 'none' : 'inspector'))}
            onOpenMobileLog={() => setActiveDrawer((d) => (d === 'controls' ? 'none' : 'controls'))}
            inspectedCardName={(hoveredCard || inspectedCard)?.name ?? null}
            logCount={state.actionLog.length}
          />

          {/* Main Split Command & Board Workspace */}
          <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
            {/* Left 75%: Tabletop Battlefield Mat + Trauma + VFX Stage + Anime Cut-Ins */}
            <div
              ref={stageRootRef}
              className="relative flex-1 h-full min-h-0 min-w-0 overflow-hidden bg-dark-surface p-1.5 lg:p-2.5 flex flex-col"
            >
              <TraumaViewport
                visualMode={visualMode}
                impulse={activeBeat?.trauma ?? 0}
                impulseKey={activeBeat?.id ?? null}
                clearSignal={vfxClearSignal}
                className="w-full h-full min-h-0 flex-1"
              >
                <m.div
                  layoutScroll
                  data-testid="arena-playmat"
                  data-visual-mode={visualMode}
                  data-webgl-failed={webglFailed ? 'true' : 'false'}
                  data-active-beat={activeBeat?.event.type ?? ''}
                  data-is-presenting={isPresenting ? 'true' : 'false'}
                  style={{ WebkitOverflowScrolling: 'touch' }}
                  onClick={() => {
                    setInspectedCard(null);
                    setInspectedCreature(null);
                  }}
                  className="relative w-full h-full rounded-lg bg-dark-surface-container-low border border-dark-outline-variant/50 px-2 sm:px-3 pt-2 pb-1 flex flex-col justify-between gap-1.5 overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar"
                >
                  {/* Fast-Forward Skip Layer during Presentation Beats */}
                  {isPresenting && (
                    <div
                      role="button"
                      tabIndex={0}
                      data-testid="presentation-skip-layer"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleFastForward();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          handleFastForward();
                        }
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                      }}
                      className="fixed inset-x-0 bottom-0 top-[48px] lg:absolute lg:inset-0 z-[35] cursor-pointer bg-transparent"
                      title="Click or press Space to skip animation"
                      aria-label="Fast forward duel animation"
                    />
                  )}

                  {/* Ephemeral Turn Switch Banner */}
                  <AnimatePresence>
                    {turnBanner && (
                      <div className="absolute top-2 inset-x-0 flex justify-center px-2 z-40 pointer-events-none">
                        <m.div
                          key={`turn-${turnBanner.turn}-${turnBanner.player}`}
                          initial={{ opacity: 0, y: -10, scale: 0.94 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.96 }}
                          transition={{ duration: 0.2 }}
                          className="max-w-full"
                        >
                          <div
                            className={`px-4 py-1 rounded-full border backdrop-blur-md shadow-xl flex items-center gap-2 ${
                              turnBanner.player === localSeat
                                ? 'bg-dark-surface-container-lowest/95 border-dark-primary/70 text-dark-primary'
                                : 'bg-dark-surface-container-lowest/95 border-dark-secondary/70 text-dark-secondary'
                            }`}
                          >
                            <Swords className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-headline font-semibold text-xs tracking-wider uppercase whitespace-nowrap">
                              Turn {turnBanner.turn} &bull; {turnBanner.player === localSeat ? 'Your Turn' : "Opponent's Turn"}
                            </span>
                          </div>
                        </m.div>
                      </div>
                    )}
                  </AnimatePresence>

                  {/* ================= OPPONENT HALF ================= */}
                  <div className="shrink-0 flex flex-col gap-1.5">
                    {/* Opponent Identity & Hand Backs */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="relative shrink-0">
                          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface">
                            {pvpMeta ? <Users className="w-4 h-4 text-dark-primary" /> : <Bot className="w-4 h-4 text-dark-secondary" />}
                          </span>
                          <span
                            role="status"
                            aria-label="Opponent online"
                            className="absolute -bottom-0.5 -right-0.5 inline-block w-2.5 h-2.5 rounded-full bg-civ-nature ring-2 ring-dark-surface-container-lowest"
                          />
                        </div>
                        <div className="min-w-0 leading-tight">
                          <div className="flex items-center gap-2">
                            <span className="font-title text-sm font-semibold text-dark-on-surface truncate">
                              {pvpMeta
                                ? pvpMeta.opponentDisplayName
                                : localSeat === 'player'
                                ? selectedOpponentDeck.name
                                : selectedPlayerDeck.name}
                            </span>
                            <span className="hidden sm:inline font-arena-mono text-[11px] text-dark-on-surface-variant shrink-0">
                              {pvpMeta ? `Room ${pvpMeta.roomCode}` : 'AI Opponent'}
                            </span>
                          </div>
                          <p className="font-body text-[11px] text-dark-on-surface-variant truncate">
                            {pvpMeta ? pvpMeta.opponentDeckName : opponentDeckCivs}
                          </p>
                        </div>
                      </div>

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

                    {/* Fading Horizontal Divider */}
                    <div
                      aria-hidden="true"
                      className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-dark-outline to-transparent"
                    />

                    {/* Opponent Graveyard | Mana & Shields | Deck */}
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
                      onTapDeck={() => {
                        const count = state.players[remoteSeat].deck.length;
                        showToast(`Opponent's Deck: ${count} card${count === 1 ? '' : 's'} remaining`);
                      }}
                      isInspectorCollapsed={isDesktopInspectorCollapsed}
                    />
                  </div>

                  {/* ================= UNIFIED BATTLEFIELD MAT ================= */}
                  <div
                    id="battlefield-mat"
                    className="flex-auto shrink-0 min-h-fit lg:flex-1 lg:shrink lg:min-h-[140px] w-full rounded-md bg-dark-surface-container p-2 sm:p-2.5 border border-dark-outline-variant/40 flex flex-col justify-between gap-2"
                  >
                    {/* Ephemeral Status & Targeting Banners */}
                    {state.pendingInteraction?.type === 'WAITING_FOR_OPPONENT' && (
                      <div
                        data-testid="waiting-for-opponent-banner"
                        className="w-full flex items-center justify-center gap-2 px-3 py-1 rounded bg-dark-surface-container-high border border-dark-primary/40 text-xs font-label font-semibold text-dark-primary z-20"
                      >
                        <span className="w-2 h-2 rounded-full bg-dark-primary animate-pulse shrink-0" />
                        <span>Waiting for opponent...</span>
                      </div>
                    )}

                    {blockerArenaSelection && (
                      <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-dark-primary-container/60 border border-dark-primary/60 text-xs z-30">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Shield className="w-4 h-4 text-dark-primary animate-pulse shrink-0" />
                          <span className="font-label font-semibold text-dark-on-primary-container sm:truncate">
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
                            className="min-h-[38px] lg:min-h-0 px-3 py-1.5 lg:py-1 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Pass</span>
                          </button>
                        )}
                      </div>
                    )}

                    {triggerTargetSelection && (
                      <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-dark-secondary-container/60 border border-dark-secondary/60 text-xs z-30">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Zap className="w-4 h-4 text-dark-secondary animate-pulse shrink-0" />
                          <span className="font-label font-semibold text-dark-on-secondary-container sm:truncate">
                            Shield Trigger: Choose target for <strong>{triggerTargetSelection.card.name}</strong>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResolveShieldTrigger(triggerTargetSelection.shieldId, false)}
                          className="min-h-[38px] lg:min-h-0 px-3 py-1.5 lg:py-1 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Keep in Hand</span>
                        </button>
                      </div>
                    )}

                    {evolutionCandidate && (
                      <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-dark-primary-container/60 border border-dark-primary/60 text-xs z-30">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Sparkles className="w-4 h-4 text-dark-primary animate-pulse shrink-0" />
                          <span className="font-label font-semibold text-dark-on-primary-container sm:truncate">
                            {evolutionCandidate.isVortex
                              ? evolutionCandidate.selectedBaitIds.length === 0
                                ? `Vortex Evolution (${evolutionCandidate.card.name}): Click 1st bait creature`
                                : `Vortex Evolution (${evolutionCandidate.card.name}): Click 2nd bait creature`
                              : `Evolution (${evolutionCandidate.card.name}): Click bait creature`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEvolutionCandidate(null)}
                          className="min-h-[38px] lg:min-h-0 px-3 py-1.5 lg:py-1 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    )}

                    {/* Opponent Creatures Row */}
                    <div role="region" className="w-full flex-auto shrink-0 min-h-fit lg:flex-1 lg:shrink lg:min-h-0 flex items-center" aria-label="Opponent creatures">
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

                    {/* Player Creatures Row (no permanent controls between rows) */}
                    <div role="region" className="w-full flex-auto shrink-0 min-h-fit lg:flex-1 lg:shrink lg:min-h-0 flex items-center" aria-label="Your creatures">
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
                          (spellCandidate !== null &&
                            spellCandidate.validTargetIds.some((id) =>
                              state.players[localSeat].battleZone.some((c) => c.instanceId === id)
                            )) ||
                          (triggerTargetSelection !== null &&
                            triggerTargetSelection.validTargetIds.some((id) =>
                              state.players[localSeat].battleZone.some((c) => c.instanceId === id)
                            )) ||
                          (pendingTargetSelection !== null &&
                            pendingTargetSelection.validTargetIds.some((id) =>
                              state.players[localSeat].battleZone.some((c) => c.instanceId === id)
                            ))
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

                  {/* ================= PLAYER HALF ================= */}
                  <div className="shrink-0 flex flex-col gap-1.5">
                    {/* Manual Mana Payment Prompt */}
                    {manaPaymentCandidate && manaPaymentValidation && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-fit max-w-full mx-auto flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-md bg-dark-surface-container-high border border-dark-secondary/70 shadow-lg text-xs z-30"
                      >
                        <div className="flex flex-wrap items-center justify-center gap-2 min-w-0">
                          <Sparkles className="w-3.5 h-3.5 text-dark-secondary animate-pulse shrink-0" />
                          <span className="font-label font-semibold text-dark-on-surface text-xs">
                            Tap {manaPaymentValidation.requiredCost} Mana for{' '}
                            <strong className="text-dark-secondary">{manaPaymentCandidate.card.name}</strong>
                          </span>
                          <span className="px-1.5 py-0.5 rounded font-arena-mono text-[11px] bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-primary tabular-nums">
                            {manaPaymentValidation.selectedCount}/{manaPaymentValidation.requiredCost}
                          </span>
                          <div className="flex items-center gap-1">
                            {manaPaymentValidation.requiredCivs.map((civ) => {
                              const met = manaPaymentValidation.satisfiedCivs.includes(civ);
                              return (
                                <span
                                  key={civ}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-arena-mono border ${
                                    met
                                      ? 'bg-emerald-950/60 border-civ-nature text-emerald-300'
                                      : 'bg-dark-error-container/50 border-dark-error/60 text-dark-error'
                                  }`}
                                >
                                  {civ} {met ? '✓' : '✗'}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!manaPaymentValidation.valid}
                            onClick={handleConfirmManaPayment}
                            className={`min-h-[40px] lg:min-h-0 px-3.5 lg:px-3 py-2 lg:py-1 rounded font-label font-semibold text-xs flex items-center gap-1 ${
                              manaPaymentValidation.valid
                                ? 'bg-dark-primary text-dark-on-primary cursor-pointer hover:opacity-90'
                                : 'bg-dark-surface-container text-dark-on-surface-variant opacity-70 cursor-not-allowed'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{manaPaymentCandidate.kind === 'creature' ? 'Confirm Summon' : 'Confirm Cast'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setManaPaymentCandidate(null)}
                            className="min-h-[40px] lg:min-h-0 px-3 lg:px-2.5 py-2 lg:py-1 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Player Graveyard | Shields & Mana | Deck */}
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
                        const targetMana = state.players[localSeat].manaZone.find(
                          (mCard) => mCard.instanceId === cardInstanceId
                        );
                        if (targetMana?.isSpent && forceTapped === false) {
                          showToast(
                            `${targetMana.card.name} was already spent this turn and cannot untap until start of turn.`
                          );
                          return;
                        }
                        dispatch({ type: 'TOGGLE_MANA_TAP', player: localSeat, cardInstanceId, forceTapped });
                      }}
                      onHoverCard={handleHoverCard}
                      onInspectCard={handleInspectCard}
                      onInspectGraveyardCard={handleModalInspectCard}
                      onTapDeck={() => {
                        const count = state.players[localSeat].deck.length;
                        showToast(`Your Deck: ${count} card${count === 1 ? '' : 's'} remaining`);
                      }}
                      isInspectorCollapsed={isDesktopInspectorCollapsed}
                    />

                    {/* Fading Horizontal Divider */}
                    <div
                      aria-hidden="true"
                      className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-dark-outline to-transparent"
                    />

                    {/* Hand Dock with Player Identity in Top-Left Background */}
                    <div className="relative px-1 sm:px-2 pt-0.5 pb-0 overflow-hidden">
                      <div
                        className={`pointer-events-none select-none ${
                          state.players[localSeat].hand.length <= 7
                            ? 'hidden lg:flex'
                            : 'hidden 2xl:flex'
                        } items-center gap-2 absolute top-1.5 left-1.5 z-0`}
                        aria-hidden="true"
                      >
                        <AvatarBadge avatarId={authUser?.avatarId} size="sm" />
                        <div className="leading-tight">
                          <span className="font-title text-sm font-semibold text-dark-on-surface block">
                            {pvpMeta
                              ? `You (${pvpMeta.localDisplayName})`
                              : authUser?.displayName
                              ? `You (${authUser.displayName})`
                              : 'You'}
                          </span>
                          <span className="block font-body text-[11px] text-dark-on-surface-variant">
                            {playerDeckCivs}
                          </span>
                        </div>
                      </div>

                      <div className="relative z-10 w-full flex items-center justify-center">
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
                          onOpenInspector={handleModalInspectCard}
                        />
                      </div>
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

            {/* Right 25%: Tactical Command Rail (Inspector | Duel Log + Anchored Turn Controls) */}
            <TacticalCommandRail
              activeTab={rightRailTab}
              onTabChange={setRightRailTab}
              isCollapsed={isDesktopInspectorCollapsed}
              onToggleCollapse={() => setIsDesktopInspectorCollapsed((c) => !c)}
              inspectorContent={inspectorNode}
              logContent={duelLogNode}
              actionLog={state.actionLog}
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
          </div>

          {/* Mobile / Tablet Bottom Turn Controls Bar (< 1024px) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={`lg:hidden shrink-0 bg-dark-surface-container-lowest border-t border-dark-outline-variant/60 pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex flex-col gap-1 z-30 ${
              isInterruptLocked ? 'pointer-events-none opacity-45' : ''
            }`}
          >
            {isPlayerTurn && hasMandatoryAttackers(state, localSeat) && (
              <div className="flex items-center justify-center">
                <span className="px-2 py-0.5 rounded bg-dark-error-container/70 border border-dark-error/40 text-dark-error text-[10px] font-label font-semibold">
                  Must Attack this turn
                </span>
              </div>
            )}
            {isPlayerTurn ? (
              <div className="w-full grid grid-cols-2 gap-2">
                {canDirectAttack ? (
                  <button
                    type="button"
                    onClick={handleDirectAttack}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold cursor-pointer animate-pulse"
                  >
                    <Zap className="w-4 h-4 shrink-0" />
                    <span>Direct Attack</span>
                  </button>
                ) : state.phase === 'MANA_CHARGE' ? (
                  <button
                    type="button"
                    onClick={handlePassPhase}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold cursor-pointer"
                  >
                    <span>Main Phase</span>
                  </button>
                ) : state.phase === 'MAIN' ? (
                  <button
                    type="button"
                    onClick={handlePassPhase}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold cursor-pointer"
                  >
                    <Swords className="w-4 h-4 shrink-0" />
                    <span>Attack</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded bg-dark-surface-container text-center font-arena-mono text-xs text-dark-on-surface-variant">
                    {state.phase.replace(/_/g, ' ')}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleEndTurn}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-xs font-semibold cursor-pointer"
                >
                  <span>End Turn</span>
                </button>
              </div>
            ) : !isAutoPlayOpponent && !transport && state.seatControl?.[remoteSeat] !== 'human' ? (
              <button
                type="button"
                onClick={triggerAiStep}
                className="w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold cursor-pointer"
              >
                <Bot className="w-4 h-4 shrink-0" />
                <span>Play AI Move</span>
              </button>
            ) : (
              <div className="w-full min-h-[38px] flex items-center justify-center gap-2 font-label text-xs text-dark-on-surface-variant">
                <Bot className="w-4 h-4 text-dark-secondary animate-pulse shrink-0" />
                <span>Opponent Turn...</span>
              </div>
            )}
          </div>

          {/* Slide-over Drawers for Narrow Viewports (< 1024px) */}
          {activeDrawer !== 'none' && (
            <div
              data-drawer={activeDrawer}
              className={`lg:hidden fixed inset-0 flex bg-dark-surface-container-lowest/80 backdrop-blur-sm ${
                activeDrawer === 'inspector' ? 'z-[60]' : 'z-50'
              }`}
              onClick={() => setActiveDrawer('none')}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="h-[100dvh] max-h-[100dvh] w-[min(22rem,92vw)] ml-auto flex flex-col bg-dark-surface-container-low border-l border-dark-outline-variant/60 shadow-2xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)]"
              >
                {/* Shared Mobile Drawer Header: Tab Switcher + Close */}
                <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 border-b border-dark-outline-variant/40 bg-dark-surface-container-lowest/80">
                  <div role="tablist" aria-label="Arena drawer panels" className="flex-1 flex items-center gap-1 p-0.5 rounded-md bg-dark-surface-container">
                    <button
                      role="tab"
                      type="button"
                      aria-selected={activeDrawer === 'inspector'}
                      onClick={() => setActiveDrawer('inspector')}
                      className={`flex-1 min-h-[40px] px-2 rounded font-label text-xs font-semibold transition-colors cursor-pointer ${
                        activeDrawer === 'inspector'
                          ? 'bg-dark-surface-container-high text-dark-primary shadow-sm'
                          : 'text-dark-on-surface-variant'
                      }`}
                    >
                      Inspector
                    </button>
                    <button
                      role="tab"
                      type="button"
                      aria-selected={activeDrawer === 'controls'}
                      onClick={() => setActiveDrawer('controls')}
                      className={`flex-1 min-h-[40px] px-2 rounded font-label text-xs font-semibold transition-colors cursor-pointer ${
                        activeDrawer === 'controls'
                          ? 'bg-dark-surface-container-high text-dark-secondary shadow-sm'
                          : 'text-dark-on-surface-variant'
                      }`}
                    >
                      Duel Log ({state.actionLog.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveDrawer('none')}
                    aria-label={activeDrawer === 'inspector' ? 'Close Card Inspector' : 'Close Controls & Log'}
                    className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-md bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Drawer Body */}
                <div className="flex-1 min-h-0 flex flex-col p-2.5 overflow-hidden">
                  {activeDrawer === 'inspector' ? (
                    <CardInspectorPane
                      embedded={true}
                      className="flex-1 min-h-0"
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
                      actionButtons={inspectorActions}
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
                  ) : (
                    <DuelLogPane
                      embedded={true}
                      isActive={activeDrawer === 'controls'}
                      className="flex-1 min-h-0"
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
                    />
                  )}
                </div>
              </div>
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
          className={`fixed top-14 left-0 ${
            isDesktopInspectorCollapsed ? 'right-0 lg:right-10' : 'right-0 lg:right-[clamp(260px,22vw,420px)]'
          } z-50 flex justify-center px-3 pointer-events-none`}
        >
          <div
            data-testid="finished-board-bar"
            className="pointer-events-auto max-h-[42dvh] overflow-y-auto px-3 sm:px-4 py-2 rounded-lg bg-dark-surface-container-low/95 border border-dark-primary/60 shadow-2xl flex flex-wrap items-center justify-center gap-2 backdrop-blur-md"
          >
            <span className="text-xs font-headline font-semibold text-dark-primary flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" />
              {state.winner === localSeat ? 'Victory — Inspecting Final Board' : 'Defeat — Inspecting Final Board'}
            </span>
            <button
              type="button"
              onClick={() => setInspectingFinishedBoard(false)}
              className="min-h-[38px] lg:min-h-0 px-3 py-1.5 lg:py-1 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface text-xs font-label font-semibold border border-dark-outline-variant cursor-pointer"
            >
              Back to Summary
            </button>
            {onNavigateToMatchHistory && (
              <button
                type="button"
                onClick={onNavigateToMatchHistory}
                className="min-h-[38px] lg:min-h-0 px-3 py-1.5 lg:py-1 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-primary text-xs font-label font-semibold border border-dark-outline-variant flex items-center gap-1 cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                Match History
              </button>
            )}
            <button
              type="button"
              onClick={pvpMeta ? pvpMeta.onRematch : handleRestart}
              className="min-h-[38px] lg:min-h-0 px-3 py-1.5 lg:py-1 rounded bg-dark-primary text-dark-on-primary text-xs font-label font-semibold flex items-center gap-1 cursor-pointer hover:opacity-90"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {pvpMeta ? 'Rematch' : 'Play Again'}
            </button>
          </div>
        </div>
      )}

      {deckChangePrompt && (
        <div
          data-testid="deck-change-prompt"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deck-change-prompt-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-dark-surface-container-lowest/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-lg border border-dark-secondary/50 bg-dark-surface-container-low p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-md bg-dark-secondary-container/40 border border-dark-secondary/40 text-dark-secondary shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <h2 id="deck-change-prompt-title" className="font-headline text-lg font-semibold text-dark-on-surface">
                  Deck Updated in Builder
                </h2>
                <p className="font-body text-xs text-dark-on-surface-variant mt-1 leading-relaxed">
                  You currently have an active duel underway. Would you like to restart the match with{' '}
                  <span className="font-semibold text-dark-on-surface">{deckChangePrompt.deck.name}</span> or continue playing your current match?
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
                className="w-full sm:w-1/2 min-h-[44px] lg:min-h-0 py-2.5 px-3 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface text-xs font-label font-semibold border border-dark-outline-variant cursor-pointer"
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
                  setTapChoiceCreatureId(null);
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
                className="w-full sm:w-1/2 min-h-[44px] lg:min-h-0 py-2.5 px-3 rounded bg-dark-primary text-dark-on-primary text-xs font-label font-semibold cursor-pointer hover:opacity-90"
              >
                Restart with New Deck
              </button>
            </div>
          </div>
        </div>
      )}

      {spellCandidate && spellCandidate.maxTargets > 1 && (
        <div
          className={`fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.75rem))] sm:bottom-20 lg:bottom-36 left-0 ${
            isDesktopInspectorCollapsed ? 'right-0 lg:right-10' : 'right-0 lg:right-[clamp(260px,22vw,420px)]'
          } z-40 flex justify-center px-3 pointer-events-none`}
        >
          <div
            data-testid="multi-spell-target-bar"
            className="pointer-events-auto max-h-[42dvh] overflow-y-auto px-3.5 sm:px-4 py-2.5 rounded-lg bg-dark-surface-container-low/95 border border-civ-darkness/70 shadow-2xl flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 backdrop-blur-md"
          >
            <span className="font-body text-xs font-medium text-dark-on-surface">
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
              className={`min-h-[40px] lg:min-h-0 px-3.5 lg:px-3 py-2 lg:py-1 rounded text-xs font-label font-semibold ${
                spellCandidate.selectedTargetIds.length >= spellCandidate.minTargets
                  ? 'bg-dark-primary text-dark-on-primary cursor-pointer hover:opacity-90'
                  : 'bg-dark-surface-container text-dark-on-surface-variant opacity-60 cursor-not-allowed'
              }`}
            >
              Confirm ({spellCandidate.selectedTargetIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSpellCandidate(null)}
              className="min-h-[40px] lg:min-h-0 px-3 lg:px-2.5 py-2 lg:py-1 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant text-xs font-label cursor-pointer"
            >
              Cancel
            </button>
          </div>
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
      {tapChoiceCreatureId && !isInterruptLocked && (() => {
        const tapChoiceCreature = state.players[localSeat].battleZone.find((c) => c.instanceId === tapChoiceCreatureId);
        if (!tapChoiceCreature) return null;
        const canAttackWithChoice = canCreatureAttack(state, tapChoiceCreature, undefined, localSeat).valid;
        const availableTapOptions = getAvailableTapAbilities(
          state.players[localSeat].battleZone,
          tapChoiceCreature
        );
        return (
          <div
            className={`fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.75rem))] sm:bottom-20 lg:bottom-36 left-0 ${
              isDesktopInspectorCollapsed ? 'right-0 lg:right-10' : 'right-0 lg:right-[clamp(260px,22vw,420px)]'
            } z-40 flex justify-center px-3 pointer-events-none`}
          >
            <div
              data-testid="tap-choice-bar"
              className="pointer-events-auto max-h-[42dvh] overflow-y-auto px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-lg bg-dark-surface-container-low/95 border border-civ-darkness/70 shadow-2xl flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 backdrop-blur-md"
            >
              <span className="text-xs font-headline font-semibold text-dark-on-surface">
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
                className={`min-h-[40px] lg:min-h-0 px-3.5 py-2 lg:py-1.5 rounded text-xs font-label font-semibold transition-colors ${
                  canAttackWithChoice
                    ? 'bg-dark-secondary text-dark-on-secondary cursor-pointer hover:opacity-90'
                    : 'bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant/50 opacity-60 cursor-not-allowed'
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
                  className="min-h-[40px] lg:min-h-0 px-3.5 py-2 lg:py-1.5 rounded text-xs font-label font-semibold bg-dark-primary text-dark-on-primary cursor-pointer hover:opacity-90"
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTapChoiceCreatureId(null)}
                className="min-h-[40px] lg:min-h-0 px-3 lg:px-2.5 py-2 lg:py-1.5 rounded text-xs font-label text-dark-on-surface bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant cursor-pointer"
              >
                Cancel
              </button>
            </div>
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
          <div
            className={`fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.75rem))] sm:bottom-20 lg:bottom-36 left-0 ${
              isDesktopInspectorCollapsed ? 'right-0 lg:right-10' : 'right-0 lg:right-[clamp(260px,22vw,420px)]'
            } z-40 flex justify-center px-3 pointer-events-none`}
          >
            <div className="pointer-events-auto max-h-[42dvh] overflow-y-auto flex flex-wrap items-center justify-center gap-2.5 bg-dark-surface-container-low/95 border border-dark-secondary/60 rounded-lg px-4 py-2 shadow-2xl backdrop-blur-md">
              <span className="text-xs text-dark-secondary font-body font-medium">
                {state.pendingInteraction.prompt}
              </span>
              <button
                type="button"
                onClick={() => dispatch({ type: 'SELECT_TARGETS', player: localSeat, selectedIds: [] })}
                className="min-h-[40px] lg:min-h-0 px-3 lg:px-2.5 py-1.5 lg:py-1 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface text-xs font-label font-semibold border border-dark-outline-variant cursor-pointer"
              >
                Skip Ability
              </button>
            </div>
          </div>
      )}

      {isDeckBlocked && (
        <div
          data-testid="duel-illegal-deck-blocker"
          role="dialog"
          aria-modal="true"
          aria-labelledby="illegal-deck-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-dark-surface-container-lowest/90 backdrop-blur-md p-4"
        >
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-lg border border-dark-error/40 bg-dark-surface-container-low p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-md bg-dark-error-container/50 border border-dark-error/40 text-dark-error shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 id="illegal-deck-dialog-title" className="font-headline text-lg font-semibold text-dark-on-surface">
                  {isActiveDeckCopyIllegal ? 'Illegal Deck Detected' : 'Draft / Undersized Deck'}
                </h2>
                <p className="font-body text-xs text-dark-on-surface-variant mt-1 leading-relaxed">
                  {isActiveDeckCopyIllegal ? (
                    <>
                      <span className="font-semibold text-dark-on-surface">{activeDeck.name}</span> exceeds Duel Masters&apos; 4-copy limit per canonical card name across set printings:
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-dark-on-surface">{activeDeck.name}</span> currently has{' '}
                      <span className="font-semibold text-dark-secondary">{activeDeckItemCount}</span> card{activeDeckItemCount === 1 ? '' : 's'}. English Duel Masters rules require at least{' '}
                      <span className="font-semibold text-dark-on-surface">40 cards</span> to start a duel.
                    </>
                  )}
                </p>
              </div>
            </div>

            {isActiveDeckCopyIllegal && (
              <ul className="rounded-md bg-dark-surface-container border border-dark-error/30 p-3 space-y-1.5 text-xs text-dark-error max-h-40 overflow-y-auto custom-scrollbar">
                {activeDeckCopyLegality.overLimitCards.map((v) => (
                  <li key={v.canonicalName} className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{v.name}</span>
                    <span className="font-arena-mono shrink-0">
                      {v.count} / {v.limit} copies
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <p className="font-body text-[11px] text-dark-on-surface-variant">
              {isActiveDeckCopyIllegal
                ? 'Trim duplicate printings in the Deck Builder or play this match with a legal preset deck instead.'
                : 'Add more cards in the Deck Builder to reach 40+ cards, or play this match with a legal preset deck instead.'}
            </p>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              {onNavigateToBuilder && (
                <button
                  type="button"
                  onClick={onNavigateToBuilder}
                  className="flex-1 min-h-[44px] lg:min-h-0 px-4 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-xs font-semibold shadow-sm hover:opacity-90 cursor-pointer"
                >
                  Fix in Deck Builder
                </button>
              )}
              {fallbackPresetDeck && (
                <button
                  type="button"
                  onClick={handleUsePresetFallback}
                  className="flex-1 min-h-[44px] lg:min-h-0 px-4 py-2.5 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-label text-xs font-semibold cursor-pointer"
                >
                  Use Preset: {fallbackPresetDeck.name}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          className={`fixed top-1/2 -translate-y-1/2 left-0 ${
            isDesktopInspectorCollapsed ? 'right-0 lg:right-10' : 'right-0 lg:right-[clamp(260px,22vw,420px)]'
          } z-50 flex justify-center px-3 pointer-events-none`}
        >
          <div className="max-w-[calc(100vw-24px)] flex items-center gap-2 px-4 py-2 rounded-lg bg-dark-surface-container-lowest/95 text-dark-secondary border border-dark-secondary/70 font-label font-semibold text-xs text-center shadow-2xl backdrop-blur-sm animate-fade-in">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{toastMessage}</span>
          </div>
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
    [attachTransport, props.activeDeck.mode]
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
    [attachTransport, props.activeDeck.mode]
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
