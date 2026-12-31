import React from 'react';
import { Crosshair, Layers, Shield, Sparkles, Swords } from 'lucide-react';
import { m } from 'motion/react';
import type { CreatureInstance, GameState, PlayerId, Phase, PlayerState } from '../../engine/types';
import type { CardDefinition } from '../../types/card';
import type { PresentationEvent } from '../../presentation/types.ts';
import {
  getCreatureEffectivePower,
  getCreatureBreakerCount,
  hasCreatureBlocker,
  hasCreatureSlayer,
  canCreatureAttack,
  canCreatureAttackUntapped,
  canCreatureBeAttackedBy,
  isCreatureSummoningSick
} from '../../engine/combat';
import { isCreatureUnblockable } from '../../engine/continuous';
import { canActivateTapAbility, getAvailableTapAbilities } from '../../engine/tapAbilities';
import { isCreatureMandatoryAttacker } from '../../engine/cardUtils';
import {
  AbilityBadgeChip,
  deriveCardAbilityBadges,
  getCivDotClass
} from './AbilityBadges.tsx';

interface BattleZoneViewProps {
  battleZone: CreatureInstance[];
  opponentBattleZone?: CreatureInstance[];
  playerState?: PlayerState;
  opponentState?: PlayerState;
  gameState?: GameState;
  owner: PlayerId;
  localSeat?: PlayerId;
  turn: number;
  phase: Phase;
  activePlayer: PlayerId;
  selectedAttackerId?: string | null;
  onSelectAttacker?: (creatureId: string) => void;
  onSelectTargetCreature?: (creatureId: string) => void;
  onInspectCard?: (card: CardDefinition, creature?: CreatureInstance) => void;
  onHoverCard?: (card: CardDefinition | null, creature?: CreatureInstance | null) => void;
  evolutionSelectionMode?: boolean;
  validBaitIds?: string[];
  onSelectBait?: (creatureId: string) => void;
  spellTargetMode?: boolean;
  validSpellTargetIds?: string[];
  selectedSpellTargetIds?: string[];
  onSelectSpellTarget?: (creatureId: string) => void;
  blockerSelectionMode?: boolean;
  validBlockerIds?: string[];
  onSelectBlocker?: (creatureId: string) => void;
  combatAttackerId?: string | null;
  activeBeatEvent?: PresentationEvent | null;
  disableAttackSelection?: boolean;
}

export const BattleZoneView: React.FC<BattleZoneViewProps> = ({
  battleZone,
  opponentBattleZone,
  playerState,
  opponentState,
  gameState,
  owner,
  localSeat = 'player',
  turn,
  phase,
  activePlayer,
  selectedAttackerId = null,
  onSelectAttacker,
  onSelectTargetCreature,
  onInspectCard,
  onHoverCard,
  evolutionSelectionMode = false,
  validBaitIds = [],
  onSelectBait,
  spellTargetMode = false,
  validSpellTargetIds = [],
  selectedSpellTargetIds = [],
  onSelectSpellTarget,
  blockerSelectionMode = false,
  validBlockerIds = [],
  onSelectBlocker,
  combatAttackerId = null,
  activeBeatEvent = null,
  disableAttackSelection = false
}) => {
  const isOpponent = owner !== localSeat;
  const isPlayerTurn = activePlayer === localSeat;

  if (battleZone.length === 0) {
    return (
      <div
        data-vfx-id={`battle-zone-${owner}`}
        aria-hidden="true"
        className="w-full flex-1 flex items-center justify-center select-none pointer-events-none min-h-[2.75rem]"
      >
        <span className="font-headline text-[10px] tracking-[0.22em] uppercase text-dark-on-surface-variant/30">
          {isOpponent ? 'Opponent Battle Zone' : 'Your Battle Zone'}
        </span>
      </div>
    );
  }

  // Fluid creature width sized so 2 rows (art 394:333 + ~54px details) always clear each other across 720p-4K;
  // on mobile/tablet (< lg) creatures use a larger readable tap-friendly width with smooth horizontal scroll.
  const bzCols = Math.max(battleZone.length, 4);
  const bzCardWidthStyle = {
    '--bz-desktop-w': `clamp(54px, min(calc((26dvh - 118px) * 1.18), calc(66vw / ${bzCols} - 12px)), 190px)`
  } as React.CSSProperties;

  return (
    <m.div
      layoutScroll
      data-vfx-id={`battle-zone-${owner}`}
      style={{ WebkitOverflowScrolling: 'touch' }}
      className="w-full flex-1 lg:min-h-0 flex items-center justify-start gap-2 sm:gap-3 py-1 px-1 overflow-x-auto touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden relative select-none"
    >
      {/* Floating targeting alert */}
      {selectedAttackerId && isOpponent && (
        <div className="absolute top-0.5 right-1 z-20 flex items-center gap-1 px-2 py-0.5 rounded-full bg-dark-error-container/90 border border-dark-error/50 text-[10px] font-label font-semibold text-dark-error animate-pulse pointer-events-none shadow-md">
          <Crosshair className="w-3 h-3" />
          <span>Select target</span>
        </div>
      )}

      {battleZone.map((creature) => {
        const card = creature.card;
        const isTapped = creature.isTapped;
        const sick = isCreatureSummoningSick(creature, turn, battleZone, gameState, owner);
        const isAttacker = selectedAttackerId === creature.instanceId || combatAttackerId === creature.instanceId;
        const isBeatAttacker = Boolean(
          activeBeatEvent?.type === 'DECLARE_ATTACK' &&
            activeBeatEvent.source?.instanceId === creature.instanceId
        );
        const isBeatBlocker = Boolean(
          activeBeatEvent?.type === 'BLOCK' &&
            activeBeatEvent.source?.instanceId === creature.instanceId
        );
        const isBeatVictim = Boolean(
          activeBeatEvent?.type === 'CREATURE_DESTROYED' &&
            activeBeatEvent.targets?.some((targetRef) => targetRef.instanceId === creature.instanceId)
        );
        const friendlyState = playerState || ({ battleZone } as PlayerState);
        const oppState = opponentState || ({ battleZone: opponentBattleZone || [] } as PlayerState);
        const oppBZ = opponentBattleZone || oppState.battleZone || [];
        const isOpponentsTurn = activePlayer !== owner;
        const effectivePower = getCreatureEffectivePower(
          creature,
          isAttacker,
          friendlyState,
          oppState,
          isOpponentsTurn,
          gameState
        );
        const basePower = card.power ?? 0;
        const powerBoosted = effectivePower > basePower;
        const breakerCount = getCreatureBreakerCount(
          creature,
          battleZone,
          oppBZ,
          gameState,
          owner,
          isAttacker
        );
        const isBlocker = hasCreatureBlocker(creature, battleZone, oppBZ, friendlyState);
        const isSlayer = hasCreatureSlayer(creature, battleZone, oppBZ, friendlyState);
        const isUnblockable = isCreatureUnblockable(
          creature,
          { type: 'player' },
          oppState.manaZone || [],
          battleZone,
          oppBZ,
          friendlyState,
          oppState,
          gameState
        );
        const countStack = (items?: typeof creature.evolvedOn): number =>
          !items || items.length === 0
            ? 0
            : items.reduce((s, it) => s + 1 + countStack(it.evolvedOn), 0);
        const isEvolution = Boolean(creature.evolvedOn && creature.evolvedOn.length > 0) || card.type === 'Evolution Creature';
        const underlyingCount = countStack(creature.evolvedOn);

        const rulesLower = (card.rulesText || '').toLowerCase();
        const cantAttackFallback =
          /^\s*this creature can't attack(?!\s+players)/im.test(rulesLower) ||
          Boolean(creature.tempCantAttack);
        const narielBlocks =
          [...battleZone, ...oppBZ].some((c) => c.card.name.toLowerCase().includes('nariel')) &&
          effectivePower >= 3000;
        const availableTapAbilities = getAvailableTapAbilities(battleZone, creature);
        const tapAbilityCheck = gameState
          ? canActivateTapAbility(gameState, creature, owner, { ignorePhase: true })
          : null;
        const canTapAbility =
          !disableAttackSelection &&
          !isOpponent &&
          isPlayerTurn &&
          (phase === 'MAIN' || phase === 'ATTACK') &&
          availableTapAbilities.length > 0 &&
          (tapAbilityCheck
            ? tapAbilityCheck.valid
            : !isTapped && (!sick || Boolean(friendlyState.tempIgnoreAttackPrevention)) && !cantAttackFallback);
        const attackCheck = gameState ? canCreatureAttack(gameState, creature, undefined, owner) : null;
        const canAttack =
          !disableAttackSelection &&
          !isOpponent &&
          isPlayerTurn &&
          (phase === 'MAIN' || phase === 'ATTACK') &&
          (attackCheck
            ? attackCheck.valid
            : !isTapped &&
              (!sick || Boolean(friendlyState.tempIgnoreAttackPrevention)) &&
              !cantAttackFallback &&
              !narielBlocks);
        const canActivateAction = canAttack || canTapAbility;

        const currentAttacker =
          isOpponent && selectedAttackerId
            ? oppBZ.find((c) => c.instanceId === selectedAttackerId)
            : undefined;
        const isMandatoryAttacker =
          !isOpponent &&
          isPlayerTurn &&
          canAttack &&
          isCreatureMandatoryAttacker(
            creature,
            friendlyState.tempAttacksIfAbleRacesThisTurn || [],
            gameState,
            owner
          );

        const canBeAttacked =
          isOpponent &&
          isPlayerTurn &&
          Boolean(currentAttacker) &&
          (gameState
            ? canCreatureAttack(
                gameState,
                currentAttacker!,
                { type: 'creature', instanceId: creature.instanceId },
                gameState.activePlayer
              ).valid
            : canCreatureBeAttackedBy(creature, currentAttacker!).allowed &&
              (isTapped ||
                canCreatureAttackUntapped(
                  currentAttacker!,
                  creature,
                  oppBZ,
                  battleZone,
                  gameState,
                  oppState,
                  friendlyState
                )));

        const isBaitCandidate =
          evolutionSelectionMode &&
          !isOpponent &&
          validBaitIds.includes(creature.instanceId);

        const isSpellTargetCandidate =
          spellTargetMode &&
          validSpellTargetIds.includes(creature.instanceId);
        const isSelectedSpellTarget =
          spellTargetMode &&
          selectedSpellTargetIds.includes(creature.instanceId);

        const isBlockerCandidate =
          blockerSelectionMode &&
          !isOpponent &&
          validBlockerIds.includes(creature.instanceId);

        const isActionDisabled =
          (blockerSelectionMode && !isBlockerCandidate) ||
          (spellTargetMode && !isSpellTargetCandidate) ||
          (evolutionSelectionMode && !isOpponent && !isBaitCandidate) ||
          (selectedAttackerId && isOpponent && !canBeAttacked);

        const abilityBadges = deriveCardAbilityBadges({
          card,
          isBlocker,
          isSlayer,
          breakerCount,
          isEvolution,
          isUnblockable,
          isMandatoryAttacker,
          hasTapAbility: availableTapAbilities.length > 0
        });

        const imageSrc = card.imageAssetPath ? `/${card.imageAssetPath}` : card.imageUrl;

        const handleClick = (e: React.MouseEvent) => {
          e.stopPropagation();

          if (blockerSelectionMode && isBlockerCandidate && onSelectBlocker) {
            onSelectBlocker(creature.instanceId);
            return;
          }
          if (isSpellTargetCandidate && onSelectSpellTarget) {
            onSelectSpellTarget(creature.instanceId);
            return;
          }
          if (isBaitCandidate && onSelectBait) {
            onSelectBait(creature.instanceId);
            return;
          }
          if (canBeAttacked && onSelectTargetCreature) {
            onSelectTargetCreature(creature.instanceId);
            return;
          }
          if (canActivateAction && onSelectAttacker) {
            onInspectCard?.(card, creature);
            onSelectAttacker(creature.instanceId);
            return;
          }
          onInspectCard?.(card, creature);
        };

        const frameBorderClass = isBeatAttacker
          ? 'border-2 border-dark-primary shadow-[0_0_20px_rgba(129,209,240,0.6)] z-20'
          : isBeatVictim
          ? 'border-2 border-dark-error brightness-75 z-20'
          : isBeatBlocker
          ? 'border-2 border-civ-water shadow-[0_0_18px_rgba(2,132,199,0.7)] z-20'
          : isAttacker
          ? 'border-2 border-dark-primary shadow-md z-20'
          : isBlockerCandidate
          ? 'border-2 border-dark-primary shadow-md z-20 animate-pulse'
          : canBeAttacked
          ? 'border-2 border-dark-error shadow-md z-20 animate-pulse cursor-crosshair'
          : isActionDisabled
          ? 'opacity-35 grayscale border border-dark-outline-variant/30 cursor-not-allowed pointer-events-none'
          : isBaitCandidate
          ? 'border-2 border-dark-primary shadow-md z-10'
          : isSelectedSpellTarget
          ? 'border-2 border-dark-secondary shadow-md z-20'
          : isSpellTargetCandidate
          ? 'border-2 border-civ-darkness shadow-md z-20 animate-pulse'
          : isMandatoryAttacker
          ? 'border-2 border-dark-error/90 hover:border-dark-primary'
          : canAttack
          ? 'border border-dark-primary/80 hover:border-dark-primary shadow-sm'
          : canTapAbility
          ? 'border border-civ-darkness/80 hover:border-dark-primary shadow-sm'
          : isTapped
          ? 'opacity-60 saturate-50 grayscale-[25%] border border-dashed border-dark-outline hover:border-dark-primary/70'
          : 'border border-dark-outline-variant/60 hover:border-dark-outline';

        return (
          <m.div
            key={creature.instanceId}
            layout="position"
            layoutId={`card-${creature.instanceId}`}
            initial={{ scale: 1.08, opacity: 0.72 }}
            animate={
              isBeatAttacker
                ? { scale: 1.05, opacity: 1, y: isOpponent ? 12 : -12 }
                : isBeatBlocker
                ? { scale: 1.04, opacity: 1, y: isOpponent ? 8 : -8 }
                : isBeatVictim
                ? { scale: 0.88, opacity: 0.45, y: 0 }
                : { scale: 1, opacity: 1, y: 0 }
            }
            transition={{ type: 'spring', stiffness: 360, damping: 26 }}
            data-vfx-id={`bz-${creature.instanceId}`}
            style={bzCardWidthStyle}
            className={`relative shrink-0 overflow-visible w-[clamp(74px,21vw,96px)] lg:w-[var(--bz-desktop-w)] first:ml-auto last:mr-auto ${
              isBeatAttacker || isBeatBlocker ? 'z-30' : ''
            }`}
          >
            {/* Staggered Evolution Bait Layers */}
            {underlyingCount >= 2 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 -translate-x-1.5 translate-y-1.5 rounded-md border border-dark-primary/40 bg-dark-surface-container"
              />
            )}
            {underlyingCount >= 1 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 -translate-x-1 translate-y-1 rounded-md border border-dark-secondary/50 bg-dark-surface-container"
              />
            )}

            {/* Main Kaijudo Arena Creature Card */}
            <div
              role="button"
              tabIndex={0}
              onClick={handleClick}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleClick(e as unknown as React.MouseEvent);
                }
              }}
              onMouseEnter={() => onHoverCard?.(card, creature)}
              onMouseLeave={() => onHoverCard?.(null, null)}
              aria-label={`${card.name}${isTapped ? ', Tapped' : ''}${
                abilityBadges.length > 0 ? `, ${abilityBadges.map((b) => b.label).join(', ')}` : ''
              }, ${effectivePower} power`}
              title={`${card.name} — ${effectivePower} power${isTapped ? ' (Tapped)' : ''}${
                sick ? ' (Summoning Sickness)' : ''
              }${
                availableTapAbilities.length > 0
                  ? ` | $tap: ${availableTapAbilities.map((t) => t.sourceCardName).join(', ')}`
                  : ''
              }`}
              className={`relative w-full rounded-md overflow-hidden bg-dark-surface-container-lowest shadow-sm flex flex-col transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary cursor-pointer ${
                isTapped ? '-rotate-2' : ''
              } ${frameBorderClass}`}
            >
              {/* Whole Creature Artwork (exact crop of Duel Masters illustration frame; zero overlays at rest) */}
              <div className="relative w-full aspect-[394/333] overflow-hidden bg-dark-surface-container shrink-0">
                <img
                  src={imageSrc}
                  alt={card.name}
                  draggable={false}
                  style={{
                    width: '124.53%',
                    height: 'auto',
                    maxWidth: 'none',
                    left: '-18.06%',
                    top: '-26.64%'
                  }}
                  className="absolute pointer-events-none select-none"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    if (card.imageUrl && target.src !== card.imageUrl) {
                      target.src = card.imageUrl;
                    }
                  }}
                />

                {/* Transient active targeting overlays only */}
                {canBeAttacked && (
                  <div className="absolute inset-0 bg-dark-error-container/75 flex items-center justify-center pointer-events-none">
                    <Crosshair className="w-6 h-6 text-dark-error animate-pulse" />
                  </div>
                )}
                {isSpellTargetCandidate && (
                  <div className="absolute inset-0 bg-purple-950/65 flex items-center justify-center pointer-events-none">
                    <Sparkles className="w-5 h-5 text-purple-200 animate-pulse" />
                  </div>
                )}
                {isBlockerCandidate && (
                  <div className="absolute inset-0 bg-dark-primary-container/75 flex items-center justify-center pointer-events-none">
                    <Shield className="w-5 h-5 text-dark-on-primary-container animate-bounce" />
                  </div>
                )}
              </div>

              {/* Details Section Below Artwork — Zero Overlap (Ability Icon-Only Badges + State Chips) */}
              {(abilityBadges.length > 0 || sick || isTapped || isAttacker || underlyingCount > 0) && (
                <div className="px-1.5 pt-1 pb-0.5 flex flex-wrap items-center justify-between gap-1 bg-dark-surface-container-lowest border-t border-dark-outline-variant/30">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    {abilityBadges.map((badge) => (
                      <AbilityBadgeChip key={badge.key} badge={badge} variant="icon" />
                    ))}
                  </div>
                  {(underlyingCount > 0 || sick || isAttacker || isTapped) && (
                    <div className="flex items-center gap-0.5 ml-auto shrink-0">
                      {underlyingCount > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-dark-surface-container border border-dark-secondary/60 text-dark-secondary font-arena-mono text-[9px] leading-none"
                          title={`Evolution stack (+${underlyingCount})`}
                        >
                          <Layers className="w-2.5 h-2.5" />+{underlyingCount}
                        </span>
                      )}
                      {sick && (
                        <span
                          className="inline-flex items-center justify-center w-[clamp(14px,1.9dvh,18px)] h-[clamp(14px,1.9dvh,18px)] rounded-[3px] bg-dark-surface-container border border-dark-outline-variant/60"
                          title="Summoning sickness"
                          aria-label="Summoning sickness"
                        >
                          <img
                            src="/icons/abilities/sleep_zz.svg"
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                            className="w-[85%] h-[85%] object-contain select-none pointer-events-none"
                          />
                        </span>
                      )}
                      {isAttacker && (
                        <span
                          className="inline-flex items-center justify-center w-[clamp(14px,1.9dvh,18px)] h-[clamp(14px,1.9dvh,18px)] rounded-[3px] bg-dark-primary text-dark-on-primary shadow"
                          title="Attacking"
                          aria-label="Attacking"
                        >
                          <Swords className="w-[65%] h-[65%]" />
                        </span>
                      )}
                      {isTapped && (
                        <span
                          className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-dark-secondary-container/95 border border-dark-secondary/80 text-dark-on-secondary-container font-arena-mono text-[8px] font-bold leading-none uppercase"
                          title="Tapped"
                        >
                          Tap
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Bar: Civilization Pip + Tabular Power */}
              <div className={`px-2 pb-1 pt-0.5 flex items-center justify-between gap-1 bg-dark-surface-container-lowest ${
                abilityBadges.length === 0 && !sick && !isTapped && !isAttacker && underlyingCount === 0
                  ? 'border-t border-dark-outline-variant/30 pt-1'
                  : ''
              }`}>
                <div className="flex items-center gap-1">
                  {card.civilizations.slice(0, 2).map((civ) => (
                    <span
                      key={civ}
                      className={`w-2 h-2 rounded-full ${getCivDotClass(civ)}`}
                      title={`${civ} Civilization`}
                    />
                  ))}
                </div>
                <span
                  className={`font-arena-mono text-xs tabular-nums ${
                    isAttacker || powerBoosted
                      ? 'text-dark-primary font-semibold'
                      : 'text-dark-on-surface'
                  }`}
                >
                  {effectivePower}
                </span>
              </div>
            </div>
          </m.div>
        );
      })}
    </m.div>
  );
};
