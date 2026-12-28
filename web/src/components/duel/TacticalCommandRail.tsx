import React, { useMemo, useState, useEffect } from 'react';
import { Bot, PanelRightClose, PanelRightOpen, Swords, Zap } from 'lucide-react';
import type { Phase } from '../../engine/types.ts';
import { classifyLogSeverity } from './duelLogUtils.ts';

export interface TacticalCommandRailProps {
  activeTab: 'inspector' | 'log';
  onTabChange: (tab: 'inspector' | 'log') => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  inspectorContent: React.ReactNode;
  logContent: React.ReactNode;
  actionLog: string[];
  phase: Phase;
  isPlayerTurn: boolean;
  canDirectAttack: boolean;
  hasMandatoryAttack?: boolean;
  isAutoPlayOpponent: boolean;
  isInterruptLocked?: boolean;
  onDirectAttack?: () => void;
  onPassPhase?: () => void;
  onEndTurn?: () => void;
  onPlayOpponentMove?: () => void;
  className?: string;
}

function getRailPhaseBadge(phase: Phase, isPlayerTurn: boolean): string {
  if (!isPlayerTurn) return 'Opponent';
  switch (phase) {
    case 'MANA_CHARGE':
      return 'Mana';
    case 'MAIN':
      return 'Main';
    case 'ATTACK':
      return 'Attack';
    case 'DRAW':
      return 'Draw';
    case 'END_OF_TURN':
      return 'End';
    default:
      return String(phase).replace(/_/g, ' ');
  }
}

export const TacticalCommandRail: React.FC<TacticalCommandRailProps> = ({
  activeTab,
  onTabChange,
  isCollapsed,
  onToggleCollapse,
  inspectorContent,
  logContent,
  actionLog,
  phase,
  isPlayerTurn,
  canDirectAttack,
  hasMandatoryAttack = false,
  isAutoPlayOpponent,
  isInterruptLocked = false,
  onDirectAttack,
  onPassPhase,
  onEndTurn,
  onPlayOpponentMove,
  className = ''
}) => {
  const [seenLogCount, setSeenLogCount] = useState(actionLog.length);

  useEffect(() => {
    if (activeTab === 'log' && !isCollapsed) {
      setSeenLogCount(actionLog.length);
    } else if (actionLog.length < seenLogCount) {
      setSeenLogCount(actionLog.length);
    }
  }, [activeTab, isCollapsed, actionLog.length, seenLogCount]);

  const hasUnreadHighLog = useMemo(() => {
    if (activeTab === 'log' && !isCollapsed) return false;
    for (let i = seenLogCount; i < actionLog.length; i++) {
      const sev = classifyLogSeverity(actionLog[i]);
      if (sev === 'critical' || sev === 'trigger' || sev === 'combat') return true;
    }
    return false;
  }, [activeTab, isCollapsed, seenLogCount, actionLog]);

  if (isCollapsed) {
    return (
      <aside
        aria-label="Collapsed Tactical Command Rail"
        className={`hidden lg:flex w-10 shrink-0 h-full flex-col items-center justify-between py-3 bg-dark-surface-container-low border-l border-dark-outline-variant/50 select-none ${className}`}
      >
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand Tactical Rail"
            aria-label="Expand Tactical Command Rail"
            className="relative p-1.5 rounded bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-primary border border-dark-outline-variant/60 cursor-pointer"
          >
            <PanelRightOpen className="w-4 h-4" />
            {hasUnreadHighLog && (
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-dark-secondary animate-pulse" />
            )}
          </button>
          <span className="font-arena-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            #{actionLog.length}
          </span>
        </div>
        <div className="writing-mode-vertical text-[10px] font-headline tracking-[0.2em] uppercase text-dark-on-surface-variant/70 pointer-events-none">
          COMMAND
        </div>
        <span
          className={`w-2 h-2 rounded-full ${
            isPlayerTurn ? 'bg-dark-primary' : 'bg-dark-secondary animate-pulse'
          }`}
        />
      </aside>
    );
  }

  const railPhase = getRailPhaseBadge(phase, isPlayerTurn);

  return (
    <aside
      aria-label="Tactical Command Rail"
      className={`hidden lg:flex w-[clamp(260px,22vw,420px)] shrink-0 h-full flex-col justify-between gap-[clamp(6px,1dvh,12px)] p-[clamp(8px,0.9vw,14px)] bg-dark-surface border-l border-dark-outline-variant/40 overflow-hidden select-none ${className}`}
    >
      {/* Top: Tabs + Active Panel */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="tablist"
            aria-label="Command rail panels"
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
                e.preventDefault();
                const next =
                  e.key === 'Home'
                    ? 'inspector'
                    : e.key === 'End'
                    ? 'log'
                    : activeTab === 'inspector'
                    ? 'log'
                    : 'inspector';
                onTabChange(next);
                document.getElementById(next === 'inspector' ? 'tab-inspector' : 'tab-log')?.focus();
              }
            }}
            className="flex-1 flex items-center gap-1 p-1 rounded-md bg-dark-surface-container"
          >
            <button
              role="tab"
              id="tab-inspector"
              type="button"
              aria-selected={activeTab === 'inspector'}
              aria-controls="panel-inspector"
              tabIndex={activeTab === 'inspector' ? 0 : -1}
              onClick={() => onTabChange('inspector')}
              className={`flex-1 py-1.5 px-2 rounded font-label text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
                activeTab === 'inspector'
                  ? 'bg-dark-surface-container-high text-dark-on-surface shadow-sm'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              Inspector
            </button>
            <button
              role="tab"
              id="tab-log"
              type="button"
              aria-selected={activeTab === 'log'}
              aria-controls="panel-log"
              tabIndex={activeTab === 'log' ? 0 : -1}
              onClick={() => onTabChange('log')}
              className={`relative flex-1 py-1.5 px-2 rounded font-label text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'log'
                  ? 'bg-dark-surface-container-high text-dark-on-surface shadow-sm'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              <span>Duel Log</span>
              {hasUnreadHighLog && (
                <span className="w-1.5 h-1.5 rounded-full bg-dark-secondary animate-pulse" />
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Collapse Tactical Rail"
            aria-label="Collapse Tactical Command Rail"
            className="p-2 rounded-md bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer shrink-0"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tab Panel Container */}
        <div
          role="tabpanel"
          id="panel-inspector"
          aria-labelledby="tab-inspector"
          tabIndex={0}
          hidden={activeTab !== 'inspector'}
          className={`flex-1 min-h-0 flex flex-col focus-visible:outline-none ${activeTab === 'inspector' ? '' : 'hidden'}`}
        >
          {inspectorContent}
        </div>
        <div
          role="tabpanel"
          id="panel-log"
          aria-labelledby="tab-log"
          tabIndex={0}
          hidden={activeTab !== 'log'}
          className={`flex-1 min-h-0 flex flex-col focus-visible:outline-none ${activeTab === 'log' ? '' : 'hidden'}`}
        >
          {logContent}
        </div>
      </div>

      {/* Anchored Turn Controls (never between Battle Zones) */}
      <div
        data-testid="turn-controls-panel"
        className={`shrink-0 rounded-md bg-dark-surface-container-low p-3 border border-dark-outline-variant/50 flex flex-col gap-2 ${
          isInterruptLocked ? 'pointer-events-none opacity-45' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="font-label text-xs font-semibold text-dark-on-surface-variant">
              Turn Controls
            </span>
            {isPlayerTurn && hasMandatoryAttack && (
              <span
                className="px-1.5 py-0.5 rounded bg-dark-error-container/70 border border-dark-error/40 text-dark-error text-[10px] font-label font-semibold"
                title="You control a creature that must attack each turn if able"
              >
                Must Attack
              </span>
            )}
          </div>
          <span className="font-arena-mono text-xs text-dark-primary tabular-nums">
            {railPhase}
          </span>
        </div>

        {isPlayerTurn ? (
          <div className="grid grid-cols-2 gap-2">
            {canDirectAttack ? (
              <button
                type="button"
                onClick={onDirectAttack}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 cursor-pointer animate-pulse"
              >
                <Zap className="w-4 h-4 shrink-0" />
                <span>Direct Atk</span>
              </button>
            ) : phase === 'MANA_CHARGE' ? (
              <button
                type="button"
                onClick={onPassPhase}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
              >
                <span>Main Phase</span>
              </button>
            ) : phase === 'MAIN' ? (
              <button
                type="button"
                onClick={onPassPhase}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
              >
                <Swords className="w-4 h-4 shrink-0" />
                <span>Attack</span>
              </button>
            ) : (
              <div className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded bg-dark-surface-container text-dark-on-surface-variant font-arena-mono text-xs">
                <span>{railPhase}</span>
              </div>
            )}

            <button
              type="button"
              onClick={onEndTurn}
              title={hasMandatoryAttack ? 'A creature must attack if able this turn' : undefined}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
            >
              <span>End Turn</span>
            </button>
          </div>
        ) : !isAutoPlayOpponent ? (
          <button
            type="button"
            onClick={onPlayOpponentMove}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded bg-dark-secondary text-dark-on-secondary font-label text-sm font-semibold shadow-sm hover:opacity-90 cursor-pointer"
          >
            <Bot className="w-4 h-4" />
            <span>Play AI Move</span>
          </button>
        ) : (
          <div className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded bg-dark-surface-container border border-dark-outline-variant/40 text-dark-on-surface-variant font-label text-xs font-semibold">
            <Bot className="w-4 h-4 text-dark-secondary animate-pulse" />
            <span>Opponent Turn...</span>
          </div>
        )}
      </div>
    </aside>
  );
};
