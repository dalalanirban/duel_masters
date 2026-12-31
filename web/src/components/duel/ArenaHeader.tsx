import React, { useState, useRef, useEffect } from 'react';
import {
  Eye,
  Flag,
  History,
  LogOut,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Timer,
  User,
  Bot,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { Phase } from '../../engine/types.ts';
import type { VisualMode } from '../../presentation/types.ts';
import type { ConnectionStatus } from '../../engine/transport.ts';
import { PlayerClockBadge } from './PlayerClockBadge.tsx';

export interface ArenaHeaderProps {
  turn: number;
  phase: Phase;
  isPlayerTurn: boolean;
  isPvpMode: boolean;
  pvpConnectionStatus?: ConnectionStatus;
  formatLabel?: string;
  visualMode: VisualMode;
  supportsWebGL2: boolean;
  onToggleVisualMode: (next: VisualMode) => void;
  audioMuted: boolean;
  onToggleAudioMute: () => void;
  audioVolume?: number;
  onAudioVolumeChange?: (nextVolume: number) => void;
  onOpenPvpLobby?: () => void;
  onRestart?: () => void;
  onConcede?: () => void;
  onLeave?: () => void;
  onOpenMobileInspector?: () => void;
  onOpenMobileLog?: () => void;
  inspectedCardName?: string | null;
  logCount?: number;
}

function formatPhaseLabel(phase: Phase, isPlayerTurn: boolean): string {
  if (!isPlayerTurn) return 'Opponent Turn';
  switch (phase) {
    case 'START_OF_TURN':
      return 'Start Phase';
    case 'DRAW':
      return 'Draw Phase';
    case 'MANA_CHARGE':
      return 'Mana Charge';
    case 'MAIN':
      return 'Main Phase';
    case 'ATTACK':
      return 'Attack Phase';
    case 'END_OF_TURN':
      return 'End Phase';
    default:
      return String(phase).replace(/_/g, ' ');
  }
}

function formatCompactPhaseLabel(phase: Phase, isPlayerTurn: boolean): string {
  if (!isPlayerTurn) return 'Opp';
  switch (phase) {
    case 'START_OF_TURN':
      return 'Start';
    case 'DRAW':
      return 'Draw';
    case 'MANA_CHARGE':
      return 'Mana';
    case 'MAIN':
      return 'Main';
    case 'ATTACK':
      return 'Attack';
    case 'END_OF_TURN':
      return 'End';
    default:
      return String(phase).replace(/_/g, ' ');
  }
}

export const ArenaHeader: React.FC<ArenaHeaderProps> = ({
  turn,
  phase,
  isPlayerTurn,
  isPvpMode,
  pvpConnectionStatus = 'connected',
  formatLabel = 'Standard Format • Best of 1',
  visualMode,
  supportsWebGL2,
  onToggleVisualMode,
  audioMuted,
  onToggleAudioMute,
  audioVolume = 0.75,
  onAudioVolumeChange,
  onOpenPvpLobby,
  onRestart,
  onConcede,
  onLeave,
  onOpenMobileInspector,
  onOpenMobileLog,
  inspectedCardName,
  logCount = 0
}) => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [confirmingConcede, setConfirmingConcede] = useState(false);
  const [confirmingLeavePvp, setConfirmingLeavePvp] = useState(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!confirmingConcede) return;
    const timer = setTimeout(() => setConfirmingConcede(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmingConcede]);

  useEffect(() => {
    if (!confirmingLeavePvp) return;
    const timer = setTimeout(() => setConfirmingLeavePvp(false), 3500);
    return () => clearTimeout(timer);
  }, [confirmingLeavePvp]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const handleOutside = (e: Event) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setIsSettingsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc, true);
    };
  }, [isSettingsOpen]);

  const handleLeaveAction = () => {
    if (isPvpMode && !confirmingLeavePvp) {
      setConfirmingLeavePvp(true);
      return;
    }
    setConfirmingLeavePvp(false);
    onLeave?.();
  };

  const phaseText = formatPhaseLabel(phase, isPlayerTurn);
  const compactPhaseText = formatCompactPhaseLabel(phase, isPlayerTurn);

  return (
    <header
      onClick={(e) => e.stopPropagation()}
      className="shrink-0 min-h-[var(--arena-header-h,46px)] bg-dark-surface-container-lowest border-b border-dark-outline-variant/60 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] lg:px-4 py-1 flex items-center z-40 select-none"
    >
      <div className="w-full flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
        {/* Left: Brand & Match Mode Switcher */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded bg-dark-primary-container text-dark-on-primary-container shrink-0">
              <Swords className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="hidden sm:block leading-tight min-w-0">
              <h1 className="font-headline text-[14px] lg:text-[15px] font-semibold text-dark-on-surface tracking-tight truncate">
                Kaijudo Arena
              </h1>
              <p className="hidden lg:block font-body text-[11px] text-dark-on-surface-variant truncate">
                {formatLabel}
              </p>
            </div>
          </div>

          {/* Match Mode Switcher (1v1 PvP / vs AI) */}
          <div
            role="group"
            aria-label="Match mode"
            className="hidden md:inline-flex items-center gap-1 p-0.5 rounded-full bg-dark-surface-container shrink-0"
          >
            <button
              type="button"
              aria-pressed={isPvpMode}
              data-testid="open-pvp-lobby-btn"
              onClick={() => {
                if (!isPvpMode) onOpenPvpLobby?.();
              }}
              className={`inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full font-label text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
                isPvpMode
                  ? 'bg-dark-surface-container-high text-dark-primary shadow-sm'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
              title={isPvpMode ? `Online PvP (${pvpConnectionStatus})` : 'Switch to Online 1v1 PvP'}
            >
              <User className="w-3.5 h-3.5" aria-hidden="true" />
              <span>1v1 PvP</span>
              {isPvpMode && (
                <span
                  data-testid="pvp-connection-pill"
                  className={`w-1.5 h-1.5 rounded-full ${
                    pvpConnectionStatus === 'connected' ? 'bg-civ-nature' : 'bg-dark-secondary animate-pulse'
                  }`}
                />
              )}
            </button>
            <button
              type="button"
              aria-pressed={!isPvpMode}
              onClick={() => {
                if (isPvpMode) handleLeaveAction();
              }}
              className={`inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full font-label text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
                !isPvpMode
                  ? 'bg-dark-surface-container-high text-dark-primary shadow-sm'
                  : confirmingLeavePvp
                  ? 'bg-dark-error-container text-dark-on-error-container'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
              title={isPvpMode ? 'Click twice to leave PvP room and return to AI mode' : 'Playing vs AI'}
            >
              <Bot className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{confirmingLeavePvp ? 'Confirm?' : 'vs AI'}</span>
            </button>
          </div>
        </div>

        {/* Center: Turn, Phase & Live Clock */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <span
            role="status"
            className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1 rounded-full bg-dark-surface-container text-dark-on-surface font-label text-[11px] sm:text-xs font-semibold whitespace-nowrap min-w-0"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isPlayerTurn ? 'bg-dark-primary' : 'bg-dark-secondary animate-pulse'
              }`}
            />
            <span className="sm:hidden">
              T{turn} &bull; {compactPhaseText}
            </span>
            <span className="hidden sm:inline truncate">
              Turn {turn} &bull; {phaseText}
            </span>
            {isPvpMode && (
              <span
                className={`md:hidden w-1.5 h-1.5 rounded-full shrink-0 ${
                  pvpConnectionStatus === 'connected' ? 'bg-civ-nature' : 'bg-dark-secondary animate-pulse'
                }`}
                title={`PvP ${pvpConnectionStatus}`}
              />
            )}
          </span>
          <div className="hidden lg:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-dark-surface-container-low border border-dark-outline-variant/60">
            <Timer className="w-3.5 h-3.5 text-dark-on-surface-variant shrink-0" aria-hidden="true" />
            <PlayerClockBadge showIcon={false} className="border-0 bg-transparent px-0 py-0 min-w-[36px] text-dark-on-surface" />
          </div>
        </div>

        {/* Right: Utility Controls + Mobile Drawer Shortcuts */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Mobile Inspector & Log Shortcuts */}
          {onOpenMobileInspector && (
            <button
              type="button"
              onClick={onOpenMobileInspector}
              aria-label={inspectedCardName ? `Open Card Inspector (${inspectedCardName})` : 'Open Card Inspector'}
              title={inspectedCardName || 'Open Card Inspector'}
              className="lg:hidden relative inline-flex items-center justify-center gap-1 min-w-[40px] min-h-[40px] sm:min-w-0 px-2 sm:px-2.5 rounded bg-dark-surface-container border border-dark-outline-variant/60 text-dark-primary text-[11px] font-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer sm:max-w-[96px]"
            >
              <Eye className="w-4 h-4 shrink-0 sm:hidden" aria-hidden="true" />
              {inspectedCardName && (
                <span className="sm:hidden absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-dark-primary" />
              )}
              <span className="hidden sm:inline truncate">{inspectedCardName || 'Inspect'}</span>
            </button>
          )}
          {onOpenMobileLog && (
            <button
              type="button"
              onClick={onOpenMobileLog}
              aria-label={`Open Controls and Duel Log (${logCount} events)`}
              title="Open Duel Log & Controls"
              className="lg:hidden inline-flex items-center justify-center gap-0.5 min-w-[40px] min-h-[40px] px-1.5 sm:px-2 rounded bg-dark-surface-container border border-dark-outline-variant/60 text-dark-secondary text-[11px] font-arena-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer tabular-nums"
            >
              <History className="w-3.5 h-3.5 shrink-0 sm:hidden" aria-hidden="true" />
              <span className="sm:hidden text-[10px] leading-none">{logCount}</span>
              <span className="hidden sm:inline">#{logCount}</span>
            </button>
          )}

          {/* Audio Mute (shown directly on sm+ and inside Settings popover on < sm) */}
          <button
            type="button"
            onClick={onToggleAudioMute}
            aria-label={audioMuted ? 'Unmute arena audio' : 'Mute arena audio'}
            title={audioMuted ? 'Unmute Duel Audio' : 'Mute Duel Audio'}
            className={`hidden sm:inline-flex items-center justify-center min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 lg:w-8 lg:h-8 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
              audioMuted
                ? 'bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-highest'
                : 'bg-dark-surface-container text-dark-primary hover:bg-dark-surface-container-highest'
            }`}
          >
            {audioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {/* Settings Popover (VFX Lite/Drama, Volume, Audio Mute on < sm, Restart, PvP on small screens) */}
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => setIsSettingsOpen((v) => !v)}
              aria-label="Duel settings"
              aria-haspopup="menu"
              aria-expanded={isSettingsOpen}
              title="Duel Settings (VFX Mode, Volume, Restart)"
              className={`inline-flex items-center justify-center min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 lg:w-8 lg:h-8 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
                isSettingsOpen
                  ? 'bg-dark-surface-container-highest text-dark-primary'
                  : 'bg-dark-surface-container text-dark-on-surface hover:bg-dark-surface-container-highest'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            {isSettingsOpen && (
              <div className="absolute right-0 top-full mt-2 w-64 sm:w-56 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-4rem)] overflow-y-auto custom-scrollbar p-3 rounded-md bg-dark-surface-container-low border border-dark-outline-variant shadow-2xl z-50 flex flex-col gap-3">
                {/* Mobile Audio Mute Toggle (< sm) */}
                <button
                  type="button"
                  onClick={onToggleAudioMute}
                  className="sm:hidden w-full min-h-[40px] flex items-center justify-center gap-2 px-3 py-2 rounded bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-dark-on-surface font-label text-xs font-semibold cursor-pointer"
                >
                  {audioMuted ? (
                    <>
                      <VolumeX className="w-4 h-4 text-dark-on-surface-variant" />
                      <span>Audio Muted (Tap to Unmute)</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 text-dark-primary" />
                      <span>Audio On (Tap to Mute)</span>
                    </>
                  )}
                </button>

                {/* VFX Mode */}
                <div className="space-y-1.5">
                  <span className="block font-label text-[11px] font-semibold text-dark-on-surface-variant uppercase tracking-wider">
                    Visual Effects
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-dark-surface-container">
                    <button
                      type="button"
                      onClick={() => onToggleVisualMode('lite')}
                      className={`flex items-center justify-center gap-1 min-h-[40px] lg:min-h-0 py-1.5 lg:py-1 rounded text-[11px] font-label font-semibold cursor-pointer ${
                        visualMode === 'lite'
                          ? 'bg-dark-surface-container-high text-dark-primary'
                          : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      <span>Lite</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleVisualMode('drama')}
                      title={supportsWebGL2 ? 'Anime Drama VFX' : 'WebGL2 unavailable; Lite fallback'}
                      className={`flex items-center justify-center gap-1 min-h-[40px] lg:min-h-0 py-1.5 lg:py-1 rounded text-[11px] font-label font-semibold cursor-pointer ${
                        visualMode === 'drama'
                          ? 'bg-dark-surface-container-high text-dark-secondary'
                          : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Drama</span>
                    </button>
                  </div>
                </div>

                {/* Volume Slider */}
                {onAudioVolumeChange && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-label font-semibold text-dark-on-surface-variant">
                        SFX Volume
                      </span>
                      <span className="font-arena-mono text-dark-primary tabular-nums">
                        {audioMuted ? 'Muted' : `${Math.round(audioVolume * 100)}%`}
                      </span>
                    </div>
                    <div className="py-2 lg:py-0">
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={audioVolume}
                        onChange={(e) => onAudioVolumeChange(Number(e.target.value))}
                        aria-label="Duel Audio Volume Slider"
                        data-testid="audio-volume-slider"
                        className="w-full h-2 lg:h-1.5 accent-[#81D1F0] cursor-pointer bg-dark-surface-container-high rounded-lg"
                      />
                    </div>
                  </div>
                )}

                {/* Mobile PvP Trigger */}
                {!isPvpMode && onOpenPvpLobby && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      onOpenPvpLobby();
                    }}
                    className="md:hidden w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-dark-primary font-label text-xs font-semibold cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Open 1v1 PvP Lobby</span>
                  </button>
                )}

                {/* Restart / Concede */}
                {!isPvpMode && onRestart && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      onRestart();
                    }}
                    className="w-full min-h-[40px] lg:min-h-0 flex items-center justify-center gap-1.5 px-3 py-2 lg:py-1.5 rounded bg-dark-surface-container hover:bg-dark-surface-container-high border border-dark-outline-variant/60 text-dark-on-surface font-label text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-dark-secondary" />
                    <span>Restart Match</span>
                  </button>
                )}

                {isPvpMode && onConcede && (
                  <button
                    type="button"
                    data-testid="pvp-concede-btn"
                    onClick={() => {
                      if (!confirmingConcede) {
                        setConfirmingConcede(true);
                        return;
                      }
                      setConfirmingConcede(false);
                      setIsSettingsOpen(false);
                      onConcede();
                    }}
                    className={`w-full min-h-[40px] lg:min-h-0 flex items-center justify-center gap-1.5 px-3 py-2 lg:py-1.5 rounded border font-label text-xs font-semibold cursor-pointer ${
                      confirmingConcede
                        ? 'bg-dark-error-container border-dark-error text-dark-on-error-container'
                        : 'bg-dark-surface-container hover:bg-dark-error-container/40 border-dark-outline-variant/60 text-dark-error'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>{confirmingConcede ? 'Confirm Concede?' : 'Concede Duel'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Leave Button */}
          {onLeave && (
            <button
              type="button"
              onClick={handleLeaveAction}
              aria-label={confirmingLeavePvp ? 'Confirm leave PvP room' : 'Leave duel'}
              title={
                isPvpMode
                  ? confirmingLeavePvp
                    ? 'Click again to drop PvP room session'
                    : 'Leave PvP Room'
                  : 'Back to Card Explorer & Deck Builder'
              }
              className={`inline-flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 px-2 lg:px-3 py-1.5 rounded border font-label text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-error cursor-pointer ${
                confirmingLeavePvp
                  ? 'bg-dark-error-container text-dark-on-error-container border-dark-error'
                  : 'bg-dark-surface-container text-dark-on-surface border-dark-outline-variant/60 hover:bg-dark-error-container hover:text-dark-on-error-container hover:border-dark-error/60'
              }`}
            >
              <LogOut className="w-4 h-4 lg:w-3.5 lg:h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">{confirmingLeavePvp ? 'Leave PvP?' : 'Leave'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
