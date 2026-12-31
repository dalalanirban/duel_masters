import React, { useEffect, useState } from 'react';
import { Eye, Layers, Sparkles, Check, X, Maximize2, Search } from 'lucide-react';
import type { CardDefinition, Civilization } from '../../types/card';
import type { PlayerId, ZoneKind, ZoneSelectionInteraction } from '../../engine/types';
import { CardBack } from './CardBack.tsx';
import { CivilizationIcon } from '../card/CivilizationIcon';
import {
  extractOptionRaces,
  formatSyntheticOptionLabel,
  getInspectorClearOverlayPositionClass,
  getOptionBadgeText,
  isCivilizationOption,
  isRacePickerActionKind,
  validateZoneSelectionState
} from './interactionUiHelpers';

interface ZoneSelectionModalProps {
  isOpen: boolean;
  interaction: ZoneSelectionInteraction | null;
  localSeat?: PlayerId;
  isInspectorCollapsed?: boolean;
  onConfirm: (selectedIds: string[], selectedRace?: string) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
}

const ZONE_LABELS: Record<ZoneKind, { label: string; badgeClass: string }> = {
  battleZone: { label: 'Battle Zone', badgeClass: 'bg-civ-fire/25 text-dark-on-surface border-civ-fire/60' },
  hand: { label: 'Hand', badgeClass: 'bg-civ-water/25 text-dark-on-surface border-civ-water/60' },
  manaZone: { label: 'Mana Zone', badgeClass: 'bg-civ-nature/25 text-dark-on-surface border-civ-nature/60' },
  shields: { label: 'Shields', badgeClass: 'bg-dark-secondary-container/30 text-dark-on-secondary-container border-dark-secondary/50' },
  graveyard: { label: 'Graveyard', badgeClass: 'bg-civ-darkness/25 text-dark-on-surface border-civ-darkness/60' },
  deck: { label: 'Deck', badgeClass: 'bg-dark-primary-container/30 text-dark-on-primary-container border-dark-primary/50' }
};

export const ZoneSelectionModal: React.FC<ZoneSelectionModalProps> = ({
  isOpen,
  interaction,
  localSeat = 'player',
  isInspectorCollapsed = false,
  onConfirm,
  onInspectCard,
  onHoverCard
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedRace, setSelectedRace] = useState<string>('');
  const [raceSearch, setRaceSearch] = useState<string>('');
  const [raceFilter, setRaceFilter] = useState<string | null>(null);
  const [isPeeking, setIsPeeking] = useState<boolean>(false);
  const [previewOptionId, setPreviewOptionId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds([]);
    setSelectedRace(interaction?.raceOptions?.[0] || '');
    setRaceSearch('');
    setRaceFilter(null);
    setIsPeeking(false);
    setPreviewOptionId(null);
    if (!isOpen) {
      onHoverCard?.(null);
    }
    return () => {
      onHoverCard?.(null);
    };
  }, [isOpen, interaction, onHoverCard]);

  useEffect(() => {
    if (isPeeking) {
      onHoverCard?.(null);
    }
  }, [isPeeking, onHoverCard]);

  useEffect(() => {
    if (!isOpen || !interaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[data-modal="graveyard"]')) return;
      e.preventDefault();
      e.stopPropagation();
      setIsPeeking((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, interaction]);

  if (!isOpen || !interaction) return null;

  if (isPeeking) {
    return (
      <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] lg:top-14 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-1rem)]">
        <button
          type="button"
          data-testid="peek-restore-pill"
          onClick={() => setIsPeeking(false)}
          className="flex items-center gap-2 min-h-[40px] lg:min-h-0 px-3.5 py-1.5 rounded-full bg-dark-surface-container-lowest/95 hover:bg-dark-surface-container-low border border-dark-secondary/70 text-dark-on-surface shadow-2xl backdrop-blur-md text-xs font-display font-bold whitespace-nowrap cursor-pointer transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
        >
          <Layers className="w-3.5 h-3.5 text-dark-secondary shrink-0" />
          <span className="truncate max-w-[220px] sm:max-w-xs">
            {interaction.sourceCardName} Selection &mdash; Restore
          </span>
          <Maximize2 className="w-3 h-3 text-dark-primary shrink-0" />
        </button>
      </div>
    );
  }

  const isRaceMode = isRacePickerActionKind(interaction.actionKind);
  const validation = validateZoneSelectionState(interaction, selectedIds, selectedRace);
  const canConfirm = validation.canConfirm;
  const requireSharedRace =
    Boolean(interaction.contextData?.requireSharedRace) ||
    (interaction.actionKind === 'PLAYER_SALVAGE_GY' &&
      interaction.sourceCardName.toLowerCase().includes('zombie carnival'));
  const filteredRaceOptions = (interaction.raceOptions || []).filter((race) =>
    raceSearch.trim()
      ? formatSyntheticOptionLabel(
          interaction.actionKind,
          race,
          interaction.sourceCardName,
          interaction.prompt
        )
          .toLowerCase()
          .includes(raceSearch.trim().toLowerCase()) ||
        race.toLowerCase().includes(raceSearch.trim().toLowerCase())
      : true
  );
  const displayedCardOptions =
    !isRaceMode && requireSharedRace && raceFilter
      ? interaction.options.filter((opt) =>
          extractOptionRaces(opt.card).some((r) => r.toLowerCase() === raceFilter.toLowerCase())
        )
      : interaction.options;

  const previewOption =
    !isRaceMode && previewOptionId
      ? interaction.options.find((opt) => opt.instanceId === previewOptionId && !opt.isHidden) ?? null
      : null;

  const toggleOption = (id: string, isHidden?: boolean) => {
    setPreviewOptionId(isHidden ? null : id);
    if (interaction.maxSelections === 1) {
      setSelectedIds((prev) => (prev[0] === id ? [] : [id]));
      return;
    }
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= interaction.maxSelections) return prev;
      return [...prev, id];
    });
  };

  const handleConfirmSelection = (ids: string[], race?: string) => {
    onHoverCard?.(null);
    onConfirm(ids, race);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className={`${getInspectorClearOverlayPositionClass(isInspectorCollapsed)} z-50 flex items-center justify-center bg-dark-surface-container-lowest/80 backdrop-blur-md pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] lg:p-3`}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-dark-surface-container-low border border-dark-secondary/45 shadow-2xl shadow-black/70 overflow-hidden flex flex-col max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] lg:max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-3.5 py-3 sm:px-5 sm:py-4 border-b border-dark-outline-variant/60 bg-dark-surface-container flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
            <div className="p-2 rounded-lg bg-dark-secondary-container/25 border border-dark-secondary/45 shrink-0">
              <Layers className="w-4 h-4 text-dark-secondary" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-display font-bold text-sm sm:text-base text-dark-secondary tracking-wide truncate">
                {interaction.sourceCardName}
              </h3>
              <p className="font-body text-xs text-dark-on-surface-variant mt-0.5 leading-snug">{interaction.prompt}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {!isRaceMode && (
              <div className="text-right">
                <span className="inline-block px-2.5 py-1 rounded-full text-[11px] font-arena-mono tabular-nums font-bold bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-secondary whitespace-nowrap">
                  {selectedIds.length} / {interaction.maxSelections}
                </span>
                {interaction.minSelections > 0 && (
                  <div className="text-[10px] font-arena-mono tabular-nums text-dark-on-surface-variant mt-0.5">
                    Min: {interaction.minSelections}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              data-testid="peek-board-button"
              onClick={() => setIsPeeking(true)}
              title="Minimize modal to inspect the battlefield (Esc)"
              aria-label="Peek Board"
              className="flex items-center justify-center gap-1 min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 px-2.5 py-1 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant text-dark-primary hover:text-dark-on-surface text-[11px] font-display font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Peek Board</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar p-3 sm:p-4">
          {validation.errorBanner && (
            <div
              data-testid="zone-selection-error"
              className="mb-3 px-3 py-2 rounded-lg bg-dark-error-container/35 border border-dark-error/45 text-dark-error font-body text-xs font-semibold"
            >
              {validation.errorBanner}
            </div>
          )}
          {!validation.errorBanner && validation.infoHint && (
            <div
              data-testid="zone-selection-hint"
              className="mb-3 px-3 py-2 rounded-lg bg-dark-primary-container/30 border border-dark-primary/45 text-dark-on-primary-container font-body text-xs font-medium"
            >
              {validation.infoHint}
            </div>
          )}

          {isRaceMode ? (
            <div className="space-y-3">
              {(interaction.raceOptions?.length ?? 0) > 8 && (
                <div className="relative max-w-full sm:max-w-xs">
                  <Search className="w-3.5 h-3.5 text-dark-outline absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={raceSearch}
                    onChange={(e) => setRaceSearch(e.target.value)}
                    placeholder="Filter options..."
                    className="w-full min-h-[40px] lg:min-h-0 pl-8 pr-3 py-1.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm lg:text-xs font-body text-dark-on-surface placeholder-dark-outline focus:outline-none focus:border-dark-primary focus-visible:ring-2 focus-visible:ring-dark-primary/40"
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {filteredRaceOptions.map((race) => {
                  const active = selectedRace === race;
                  const isCiv = isCivilizationOption(race);
                  const civName = (race.trim().charAt(0).toUpperCase() +
                    race.trim().slice(1).toLowerCase()) as Civilization;
                  const displayLabel = formatSyntheticOptionLabel(
                    interaction.actionKind,
                    race,
                    interaction.sourceCardName,
                    interaction.prompt
                  );
                  return (
                    <button
                      key={race}
                      type="button"
                      onClick={() => setSelectedRace(race)}
                      className={`inline-flex items-center gap-1.5 min-h-[40px] lg:min-h-0 px-3.5 py-2 lg:px-3 lg:py-1.5 rounded-lg text-xs font-body font-medium border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                        active
                          ? 'bg-dark-primary text-dark-on-primary border-dark-primary font-bold shadow-lg'
                          : 'bg-dark-surface-container-high text-dark-on-surface border-dark-outline-variant hover:border-dark-primary/60 hover:bg-dark-surface-container-highest'
                      }`}
                    >
                      {isCiv && <CivilizationIcon civilization={civName} className="w-3.5 h-3.5 shrink-0" />}
                      <span>{displayLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : interaction.options.length === 0 ? (
            <div className="py-10 text-center text-sm font-body text-dark-on-surface-variant">
              No eligible cards available in the target zone.
            </div>
          ) : (
            <div className="space-y-2.5">
              {requireSharedRace && (interaction.raceOptions?.length ?? 0) > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-dark-outline-variant/60">
                  <span className="text-[10px] font-body font-semibold uppercase tracking-wider text-dark-outline mr-1">
                    Filter Race:
                  </span>
                  <button
                    type="button"
                    onClick={() => setRaceFilter(null)}
                    className={`min-h-[36px] lg:min-h-0 px-2.5 py-1 lg:px-2 lg:py-0.5 rounded-md text-[11px] font-body font-semibold border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                      raceFilter === null
                        ? 'bg-dark-secondary-container/30 text-dark-secondary border-dark-secondary/60'
                        : 'bg-dark-surface-container-high text-dark-on-surface-variant border-dark-outline-variant hover:bg-dark-surface-container-highest hover:text-dark-on-surface'
                    }`}
                  >
                    All Races
                  </button>
                  {(interaction.raceOptions || []).map((race) => {
                    const active = raceFilter?.toLowerCase() === race.toLowerCase();
                    return (
                      <button
                        key={race}
                        type="button"
                        onClick={() => {
                          setRaceFilter(race);
                          setSelectedIds((prev) =>
                            prev.filter((id) => {
                              const opt = interaction.options.find((o) => o.instanceId === id);
                              return opt
                                ? extractOptionRaces(opt.card).some(
                                    (r) => r.toLowerCase() === race.toLowerCase()
                                  )
                                : false;
                            })
                          );
                        }}
                        className={`min-h-[36px] lg:min-h-0 px-2.5 py-1 lg:px-2 lg:py-0.5 rounded-md text-[11px] font-body font-semibold border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                          active
                            ? 'bg-dark-secondary text-dark-on-secondary border-dark-secondary'
                            : 'bg-dark-surface-container-high text-dark-on-surface-variant border-dark-outline-variant hover:bg-dark-surface-container-highest hover:text-dark-on-surface'
                        }`}
                      >
                        {race}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 pt-2 pr-2">
                {displayedCardOptions.map((opt) => {
                const selectedIdx = selectedIds.indexOf(opt.instanceId);
                const isSelected = selectedIdx !== -1;
                const zoneMeta = ZONE_LABELS[opt.zone];
                const imgSrc = opt.card.imageAssetPath
                  ? `/${opt.card.imageAssetPath}`
                  : opt.card.imageUrl;

                return (
                  <div
                    key={opt.instanceId}
                    onMouseEnter={() => {
                      if (!opt.isHidden) onHoverCard?.(opt.card);
                    }}
                    onMouseLeave={() => {
                      if (!opt.isHidden) onHoverCard?.(null);
                    }}
                    onClick={() => toggleOption(opt.instanceId, opt.isHidden)}
                    className={`relative rounded-xl border p-2 cursor-pointer transition-all select-none flex flex-col gap-1.5 ${
                      isSelected
                        ? 'bg-dark-primary-container/25 border-dark-primary ring-2 ring-dark-primary/60 shadow-lg scale-[1.01]'
                        : 'bg-dark-surface-container-lowest border-dark-outline-variant/70 hover:border-dark-outline/70 hover:bg-dark-surface-container'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[9px] font-arena-mono uppercase px-1.5 py-0.5 rounded border truncate ${zoneMeta.badgeClass}`}
                      >
                        {zoneMeta.label}
                      </span>
                      <span className="text-[9px] font-arena-mono uppercase text-dark-on-surface-variant shrink-0">
                        {opt.owner === localSeat ? 'Yours' : 'Opp'}
                      </span>
                    </div>

                    {opt.isHidden ? (
                      <CardBack
                        variant={opt.zone === 'shields' ? 'shield' : 'default'}
                        className="w-full"
                        title={opt.label || 'Hidden Card'}
                      >
                        <div className="absolute inset-x-1 bottom-1.5 z-10 px-1.5 py-0.5 rounded bg-dark-surface-container-lowest/85 border border-dark-primary/40 text-[10px] font-display font-bold text-dark-on-surface text-center truncate backdrop-blur-sm">
                          {opt.label || 'Hidden Card'}
                        </div>
                      </CardBack>
                    ) : (
                      <div className="relative aspect-[5/7] w-full rounded-lg overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant/60">
                        {imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={opt.card.name}
                            className={`w-full h-full object-cover ${opt.isTapped ? 'opacity-75' : ''}`}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center p-1 text-center text-[10px] font-body text-dark-on-surface-variant">
                            {opt.card.name}
                          </div>
                        )}
                        {opt.isTapped && (
                          <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-dark-surface-container-lowest/85 border border-dark-secondary/50 text-[9px] font-arena-mono font-bold text-dark-secondary">
                            TAPPED
                          </span>
                        )}
                        {onInspectCard && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectCard(opt.card);
                            }}
                            title="Inspect card"
                            aria-label={`Inspect ${opt.card.name}`}
                            className="absolute bottom-1 right-1 min-w-[34px] min-h-[34px] lg:min-w-0 lg:min-h-0 flex items-center justify-center p-1 rounded bg-dark-surface-container-lowest/85 hover:bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                          >
                            <Eye className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                          </button>
                        )}
                      </div>
                    )}

                    {!opt.isHidden && (
                      <div className="text-[11px] font-body font-semibold text-dark-on-surface leading-tight truncate">
                        {opt.card.name}
                      </div>
                    )}
                    {!opt.isHidden && (
                      <div className="text-[10px] font-arena-mono tabular-nums text-dark-on-surface-variant">
                        {(opt.effectivePower ?? opt.card.power) !== null &&
                        (opt.effectivePower ?? opt.card.power) !== undefined
                          ? `${opt.effectivePower ?? opt.card.power} Power \u2022 `
                          : ''}
                        {opt.card.manaCost} Mana
                        {requireSharedRace && extractOptionRaces(opt.card).length > 0 && (
                          <div className="text-[9px] text-dark-secondary truncate mt-0.5 font-body">
                            {extractOptionRaces(opt.card).join(' / ')}
                          </div>
                        )}
                      </div>
                    )}

                    {isSelected && (() => {
                      const badgeText = getOptionBadgeText(interaction.actionKind, selectedIdx);
                      return (
                        <div className="absolute -top-2 -right-2 px-1.5 min-w-6 h-6 rounded-full bg-dark-secondary text-dark-on-secondary font-arena-mono tabular-nums font-bold text-xs flex items-center justify-center shadow-md whitespace-nowrap">
                          {badgeText !== null ? badgeText : <Check className="w-3.5 h-3.5" />}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
              </div>
            </div>
          )}
        </div>

        {/* Hidden-safe mobile card detail strip (since hover preview does not exist on touch) */}
        {previewOption && !previewOption.isHidden && (
          <div className="shrink-0 lg:hidden [@media(max-height:500px)]:hidden px-3.5 py-2 border-t border-dark-outline-variant/60 bg-dark-surface-container-lowest/95 flex items-start gap-2.5 max-h-[24dvh] overflow-y-auto overscroll-contain">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-display font-bold text-xs text-dark-primary truncate max-w-full">
                  {previewOption.card.name}
                </span>
                <span className="text-[10px] font-arena-mono tabular-nums text-dark-secondary shrink-0">
                  Cost {previewOption.card.manaCost}
                </span>
                {(previewOption.effectivePower ?? previewOption.card.power) !== null &&
                  (previewOption.effectivePower ?? previewOption.card.power) !== undefined && (
                    <span className="text-[10px] font-arena-mono tabular-nums text-dark-tertiary shrink-0">
                      {previewOption.effectivePower ?? previewOption.card.power} PWR
                    </span>
                  )}
              </div>
              {extractOptionRaces(previewOption.card).length > 0 && (
                <div className="text-[10px] font-body text-dark-on-surface-variant truncate">
                  {extractOptionRaces(previewOption.card).join(' / ')}
                </div>
              )}
              {previewOption.card.rulesText && (
                <p className="mt-1 text-[10.5px] font-body text-dark-on-surface leading-snug break-words">
                  {previewOption.card.rulesText}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onInspectCard && (
                <button
                  type="button"
                  onClick={() => onInspectCard(previewOption.card)}
                  aria-label={`Inspect ${previewOption.card.name}`}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-dark-surface-container-high border border-dark-outline-variant text-dark-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Eye className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewOptionId(null)}
                aria-label="Dismiss card preview"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="shrink-0 px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-t border-dark-outline-variant/60 bg-dark-surface-container flex flex-wrap items-center justify-end gap-2 sm:gap-2.5">
          {!isRaceMode && interaction.minSelections === 0 && (
            <button
              type="button"
              onClick={() => handleConfirmSelection([], undefined)}
              className="flex-1 sm:flex-initial min-h-[44px] lg:min-h-0 px-4 py-2 rounded-lg text-xs font-body font-semibold bg-dark-surface-container-high hover:bg-dark-surface-container-highest text-dark-on-surface border border-dark-outline-variant flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>Skip / None</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => handleConfirmSelection(selectedIds, isRaceMode ? selectedRace : undefined)}
            className="flex-1 sm:flex-initial min-h-[44px] lg:min-h-0 px-5 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider bg-dark-primary hover:bg-dark-primary/90 disabled:opacity-40 disabled:pointer-events-none text-dark-on-primary flex items-center justify-center gap-1.5 shadow-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Confirm Selection</span>
          </button>
        </div>
      </div>
    </div>
  );
};
