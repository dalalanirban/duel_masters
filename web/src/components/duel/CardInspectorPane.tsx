import React from 'react';
import type { CardDefinition, Deck } from '../../types/card';
import type { CreatureInstance, GameState, PlayerId } from '../../engine/types';
import { isSurvivor, getSurvivorSharedAbilities } from '../../engine/effects';
import {
  getCreatureBreakerCount,
  hasCreatureBlocker,
  hasCreatureSlayer,
  isCreatureUnblockable
} from '../../engine/continuous';
import { getAvailableTapAbilities } from '../../engine/tapAbilities';
import { isCreatureMandatoryAttacker } from '../../engine/cardUtils';
import { Bot, Eye, Users, X } from 'lucide-react';
import { RANDOM_AI_DECK_OPTION_VALUE } from './interactionUiHelpers';
import type { ConnectionStatus } from '../../engine/transport';
import { AbilityBadgeChip, deriveCardAbilityBadges } from './AbilityBadges.tsx';

export interface CardInspectorPaneProps {
  inspectedCard: CardDefinition | null;
  inspectedCreature?: CreatureInstance | null;
  gameState?: GameState;
  livePower?: number | null;
  friendlyBattleZone?: CreatureInstance[];
  turn: number;
  activePlayer: 'player' | 'opponent';
  localSeat?: PlayerId;
  phase: string;
  opponentDeck?: Deck;
  availableOpponentDecks?: Deck[];
  isRandomOpponentDeck?: boolean;
  onSelectOpponentDeck?: (deckId: string) => void;
  playerDeckName?: string;
  opponentDeckName?: string;
  pvpInspectorMeta?: {
    roomCode: string;
    opponentDisplayName: string;
    opponentDeckName: string;
    connectionStatus: ConnectionStatus;
  };
  embedded?: boolean;
  actionButtons?: React.ReactNode;
  onClose?: () => void;
  onCollapse?: () => void;
  isCollapsed?: boolean;
  className?: string;
}

export const CardInspectorPane: React.FC<CardInspectorPaneProps> = ({
  inspectedCard,
  inspectedCreature = null,
  gameState,
  livePower = null,
  friendlyBattleZone = [],
  opponentDeck,
  availableOpponentDecks = [],
  isRandomOpponentDeck = false,
  onSelectOpponentDeck,
  pvpInspectorMeta,
  embedded = false,
  actionButtons,
  onClose,
  className = ''
}) => {
  const isEvolution = Boolean(
    inspectedCard?.isEvolution || inspectedCard?.type === 'Evolution Creature'
  );

  const boardOwner = inspectedCreature && gameState ? gameState.players[inspectedCreature.owner] : undefined;
  const boardOpp =
    inspectedCreature && gameState
      ? gameState.players[inspectedCreature.owner === 'player' ? 'opponent' : 'player']
      : undefined;
  const friendlyBZ = boardOwner?.battleZone || [];
  const oppBZ = boardOpp?.battleZone || [];

  const survivorBZ = inspectedCreature && boardOwner ? boardOwner.battleZone : friendlyBattleZone;
  const survivorAbilities =
    survivorBZ && inspectedCard && isSurvivor(inspectedCard)
      ? getSurvivorSharedAbilities(survivorBZ)
      : null;

  const sharedPowerBonus = survivorAbilities ? survivorAbilities.powerBonus : 0;
  const sharedPowerAttackerBonus = survivorAbilities ? survivorAbilities.powerAttackerBonus : 0;
  const hasSharedBlocker = Boolean(survivorAbilities?.hasBlocker);
  const hasSharedSlayer = Boolean(survivorAbilities?.hasSlayer);
  const hasSharedUnblockable = Boolean(survivorAbilities?.isUnblockable);
  const sharedBreakerCount = survivorAbilities?.minBreakerCount || 1;
  const effectivePABonus = inspectedCard
    ? Math.max(
        inspectedCard.powerAttackerBonus || 0,
        isSurvivor(inspectedCard) ? sharedPowerAttackerBonus : 0
      )
    : 0;

  const liveBlocker = inspectedCreature
    ? hasCreatureBlocker(inspectedCreature, friendlyBZ, oppBZ, boardOwner)
    : false;
  const liveSlayer = inspectedCreature
    ? hasCreatureSlayer(inspectedCreature, friendlyBZ, oppBZ, boardOwner)
    : false;
  const liveBreakerCount = inspectedCreature
    ? getCreatureBreakerCount(inspectedCreature, friendlyBZ, oppBZ, gameState, inspectedCreature.owner, false)
    : 1;
  const liveUnblockable = inspectedCreature
    ? isCreatureUnblockable(
        inspectedCreature,
        { type: 'player' },
        boardOpp?.manaZone || [],
        friendlyBZ,
        oppBZ,
        boardOwner,
        boardOpp,
        gameState
      )
    : false;
  const liveTapAbilities = inspectedCreature ? getAvailableTapAbilities(friendlyBZ, inspectedCreature) : [];
  const liveMandatoryAttacker = inspectedCreature
    ? isCreatureMandatoryAttacker(
        inspectedCreature,
        boardOwner?.tempAttacksIfAbleRacesThisTurn || [],
        gameState,
        inspectedCreature.owner
      )
    : false;

  const imageSrc = inspectedCard
    ? inspectedCard.imageAssetPath
      ? `/${inspectedCard.imageAssetPath}`
      : inspectedCard.imageUrl
    : null;

  const evoMatch = inspectedCard?.rulesText?.match(/Evolution[—\-]([^\n\.]+)/i);
  const evoRequirement = inspectedCard
    ? inspectedCard.evolutionRaces && inspectedCard.evolutionRaces.length > 0
      ? `Put on one of your ${inspectedCard.evolutionRaces.join(' or ')}.`
      : evoMatch
      ? `${evoMatch[1].trim()}.`
      : inspectedCard.races && inspectedCard.races.length > 0
      ? `Put on one of your ${inspectedCard.races.join(' or ')}.`
      : null
    : null;

  const badges = inspectedCard
    ? deriveCardAbilityBadges({
        card: inspectedCard,
        isBlocker: inspectedCard.isBlocker || hasSharedBlocker || liveBlocker,
        isSlayer: inspectedCard.isSlayer || hasSharedSlayer || liveSlayer,
        breakerCount: inspectedCreature
          ? Math.max(sharedBreakerCount, liveBreakerCount)
          : Math.max(inspectedCard.breakerCount || 1, sharedBreakerCount),
        isEvolution,
        isUnblockable: hasSharedUnblockable || liveUnblockable,
        isMandatoryAttacker: liveMandatoryAttacker,
        hasTapAbility: liveTapAbilities.length > 0
      })
    : [];

  const displayPower =
    inspectedCard && inspectedCard.power !== null
      ? livePower !== null
        ? livePower
        : inspectedCard.power + sharedPowerBonus
      : null;
  const powerDelta =
    inspectedCard && inspectedCard.power !== null && displayPower !== null
      ? displayPower - inspectedCard.power
      : 0;

  const wrapperClass = embedded
    ? `h-full flex flex-col overflow-hidden ${className}`
    : `h-full flex flex-col bg-dark-surface-container-low border-l border-dark-outline-variant/50 text-dark-on-surface select-none overflow-hidden p-2.5 gap-2.5 ${className}`;

  const Wrapper = embedded ? 'div' : 'aside';

  return (
    <Wrapper className={wrapperClass} aria-label="Card Inspector">
      {/* Mobile drawer close header */}
      {onClose && (
        <div className="shrink-0 flex items-center justify-between gap-2 pb-1 border-b border-dark-outline-variant/40">
          <span className="font-headline text-sm font-semibold text-dark-on-surface">
            Card Inspector
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-md bg-dark-surface-container hover:bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
            aria-label="Close Card Inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Opponent Deck / PvP Room Bar */}
      {(pvpInspectorMeta || (onSelectOpponentDeck && availableOpponentDecks.length > 0)) && (
        <div className="shrink-0 mb-2">
          {pvpInspectorMeta ? (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-dark-surface-container border border-dark-primary/30 text-xs">
              <span className="inline-flex items-center gap-1.5 text-dark-primary font-arena-mono">
                <Users className="w-3.5 h-3.5 shrink-0" />
                {pvpInspectorMeta.roomCode}
              </span>
              <span className="text-dark-on-surface-variant truncate font-body">
                {pvpInspectorMeta.opponentDisplayName}
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 px-2 py-1.5 rounded-md bg-dark-surface-container border border-dark-outline-variant/40 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-label text-[11px] font-semibold text-dark-on-surface-variant">
                  <Bot className="w-3.5 h-3.5 text-dark-primary shrink-0" />
                  AI Deck
                </span>
                {isRandomOpponentDeck && (
                  <span className="px-1.5 py-0.5 rounded bg-dark-secondary-container/25 border border-dark-secondary/40 font-arena-mono text-[9px] uppercase tracking-wider text-dark-secondary leading-none">
                    Random
                  </span>
                )}
              </div>
              <select
                value={
                  isRandomOpponentDeck
                    ? RANDOM_AI_DECK_OPTION_VALUE
                    : opponentDeck?.id || availableOpponentDecks[0]?.id || ''
                }
                onChange={(e) => onSelectOpponentDeck?.(e.target.value)}
                aria-label="Select AI opponent battle deck"
                title={
                  isRandomOpponentDeck
                    ? `Random (${opponentDeck?.name || 'Auto'})`
                    : opponentDeck?.name
                }
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 bg-dark-surface-container-lowest text-dark-on-surface border border-dark-outline-variant/60 rounded pl-2 pr-6 py-2 sm:py-1 text-base sm:text-[10.5px] font-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer"
              >
                <option value={RANDOM_AI_DECK_OPTION_VALUE}>
                  Auto: {opponentDeck?.name || 'Random'}
                </option>
                {availableOpponentDecks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Main Stitch Elevated Card (scrollable body + sticky action footer) */}
      {inspectedCard ? (
        <article className="flex-1 min-h-0 rounded-md bg-dark-surface-container-low shadow-md border border-dark-outline-variant/50 flex flex-col overflow-hidden">
          <div
            style={{ WebkitOverflowScrolling: 'touch' }}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-[clamp(10px,1.2vw,16px)] flex flex-col gap-[clamp(6px,1.1dvh,12px)]"
          >
            {/* Header: Name + Race/Civ + Cost Orb */}
            <header className="flex items-start justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2
                  className="font-headline text-[17px] font-semibold text-dark-on-surface leading-snug break-words"
                  title={inspectedCard.name}
                >
                  {inspectedCard.name}
                </h2>
                <p className="font-body text-xs text-dark-on-surface-variant truncate">
                  {inspectedCard.races && inspectedCard.races.length > 0
                    ? `${inspectedCard.races.join(' / ')} • ${inspectedCard.civilizations.join('/')}`
                    : `${inspectedCard.type} • ${inspectedCard.civilizations.join('/')}`}
                </p>
              </div>
              <span
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-dark-secondary text-dark-on-secondary font-arena-mono text-sm font-semibold tabular-nums shrink-0"
                title={`Mana Cost ${inspectedCard.manaCost}`}
              >
                {inspectedCard.manaCost}
              </span>
            </header>

            {/* Artwork — scales fluidly with available rail height */}
            <div className="h-[clamp(140px,34dvh,320px)] lg:h-auto lg:flex-1 lg:min-h-[110px] lg:max-h-[52%] shrink-0 lg:shrink w-full rounded overflow-hidden bg-dark-surface-container flex items-center justify-center">
              <img
                src={imageSrc || ''}
                alt={inspectedCard.name}
                className="w-full h-full object-contain bg-dark-surface-container-lowest"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  if (inspectedCard.imageUrl && target.src !== inspectedCard.imageUrl) {
                    target.src = inspectedCard.imageUrl;
                  }
                }}
              />
            </div>

            {/* Power / Type Row */}
            <div className="shrink-0 flex items-center justify-between gap-2 py-1.5 border-y border-dark-outline-variant/40">
              <span className="font-label text-xs font-semibold text-dark-on-surface-variant">
                {inspectedCard.power !== null ? 'Power' : 'Type'}
              </span>
              {displayPower !== null ? (
                <span className="font-arena-mono text-sm text-dark-on-surface tabular-nums">
                  {displayPower}
                  {effectivePABonus > 0 ? '+' : ''}
                  {powerDelta !== 0 && (
                    <span
                      className={`ml-1 text-xs ${
                        powerDelta > 0 ? 'text-emerald-400' : 'text-dark-error'
                      }`}
                    >
                      ({powerDelta > 0 ? `+${powerDelta}` : powerDelta})
                    </span>
                  )}
                </span>
              ) : (
                <span className="font-label text-xs font-semibold text-dark-on-surface">
                  Spell
                </span>
              )}
            </div>

            {/* Evolution Bait Hint */}
            {isEvolution && evoRequirement && (
              <p className="shrink-0 font-body text-xs text-dark-secondary">
                Evolution: {evoRequirement}
              </p>
            )}

            {/* Rules Text */}
            <div className="font-body text-[13px] text-dark-on-surface leading-relaxed space-y-1.5">
              {inspectedCard.rulesText ? (
                inspectedCard.rulesText
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .map((line, idx) => (
                    <p key={idx} className="break-words">
                      {line.replace(/^[■•\-]\s*/, '')}
                    </p>
                  ))
              ) : (
                <p className="text-dark-on-surface-variant italic text-xs">
                  No abilities (vanilla creature).
                </p>
              )}
            </div>

            {/* Official Ability Badges (Icon + Label Pills inside Inspector) */}
            {badges.length > 0 && (
              <div className="shrink-0 flex flex-wrap items-center gap-1.5 pt-0.5">
                {badges.map((badge) => (
                  <AbilityBadgeChip key={badge.key} badge={badge} variant="pill" />
                ))}
              </div>
            )}
          </div>

          {/* Sticky Contextual Action Footer (always reachable without scrolling rules text) */}
          {actionButtons && (
            <footer className="shrink-0 flex flex-col gap-2 px-[clamp(10px,1.2vw,16px)] py-2.5 border-t border-dark-outline-variant/40 bg-dark-surface-container-low">
              {actionButtons}
            </footer>
          )}
        </article>
      ) : (
        <article className="flex-1 min-h-0 rounded-md bg-dark-surface-container-low p-6 border border-dark-outline-variant/50 flex flex-col items-center justify-center text-center gap-2">
          <div className="w-11 h-11 rounded-md bg-dark-surface-container border border-dark-outline-variant/40 flex items-center justify-center text-dark-primary">
            <Eye className="w-5 h-5" />
          </div>
          <h2 className="font-headline text-sm font-semibold text-dark-on-surface">
            Card Inspector
          </h2>
          <p className="font-body text-xs text-dark-on-surface-variant max-w-[200px] leading-relaxed">
            <span className="lg:hidden">
              Tap any card on the battlefield, hand, or log to inspect details.
            </span>
            <span className="hidden lg:inline">
              Hover or click any card on the battlefield, hand, or log to inspect details.
            </span>
          </p>
        </article>
      )}
    </Wrapper>
  );
};
