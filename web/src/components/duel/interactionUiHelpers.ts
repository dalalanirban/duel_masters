import type {
  GameState,
  PendingInteraction,
  PlayerId,
  ZoneCardOption,
  ZoneSelectionInteraction
} from '../../engine/types.ts';
import type { CardDefinition } from '../../types/card.ts';
import { isSeatHuman } from '../../engine/interactionHelpers.ts';

const RACE_PICKER_ACTION_KINDS = new Set([
  'TAP_CHOOSE_RACE',
  'SPELL_CHOOSE_RACE',
  'CIP_CHOOSE_RACE',
  'CHOOSE_NUMBER'
]);

const CIVILIZATIONS_LOWER = new Set(['light', 'water', 'darkness', 'fire', 'nature']);

export const DESKTOP_INSPECTOR_EXPANDED_OFFSET_CLASS = 'right-0 lg:right-[clamp(260px,22vw,420px)]';
export const DESKTOP_INSPECTOR_COLLAPSED_OFFSET_CLASS = 'right-0 lg:right-10';

/**
 * Returns fixed overlay positioning classes that leave the desktop right Tactical Command Rail
 * (`clamp(260px,22vw,420px)` expanded, `w-10` collapsed) uncovered, unblurred, and interactive
 * while retrieval or inspection modals are open. On mobile (< 1024px) the overlay spans full width.
 */
export function getInspectorClearOverlayPositionClass(isInspectorCollapsed = false): string {
  return `fixed inset-y-0 left-0 ${
    isInspectorCollapsed
      ? DESKTOP_INSPECTOR_COLLAPSED_OFFSET_CLASS
      : DESKTOP_INSPECTOR_EXPANDED_OFFSET_CLASS
  }`;
}

export interface ZoneSelectionValidationResult {
  canConfirm: boolean;
  errorBanner: string | null;
  infoHint: string | null;
}

/**
 * Returns true when the zone selection prompt renders synthetic pill options
 * (`raceOptions` such as races, civilizations, or numeric choices) instead of card tiles.
 */
export function isRacePickerActionKind(actionKind: string): boolean {
  return RACE_PICKER_ACTION_KINDS.has(actionKind);
}

/**
 * Returns true when an option value represents one of the five Duel Masters civilizations.
 */
export function isCivilizationOption(optionValue: string): boolean {
  return CIVILIZATIONS_LOWER.has(optionValue.trim().toLowerCase());
}

/**
 * Formats synthetic pill labels for number/civilization/race pickers so UI buttons show
 * human-readable units (e.g. Mechadragon's Breath power, Roulette of Ruin mana cost,
 * Astral Warper draw count) rather than bare digits.
 */
export function formatSyntheticOptionLabel(
  actionKind: string,
  rawValue: string,
  sourceCardName?: string,
  prompt?: string
): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return rawValue;

  if (isCivilizationOption(trimmed)) {
    return trimmed;
  }

  if (actionKind === 'CHOOSE_NUMBER') {
    const num = Number(trimmed);
    const srcLower = (sourceCardName || '').toLowerCase();
    if (!Number.isNaN(num)) {
      if (srcLower.includes('mechadragon') || (trimmed.length >= 4 && num >= 1000)) {
        return `${num.toLocaleString('en-US')} Power`;
      }
      if (srcLower.includes('roulette')) {
        return `Cost ${num}`;
      }
      if (
        srcLower.includes('astral warper') ||
        srcLower.includes('draw') ||
        /draw up to/i.test(prompt || '')
      ) {
        return `Draw ${num} ${num === 1 ? 'card' : 'cards'}`;
      }
      return `Choose ${num}`;
    }
  }

  return trimmed;
}

/**
 * Returns a short selection badge label for sequence-sensitive multi-select modals,
 * or null when a standard checkmark should be rendered.
 */
export function getOptionBadgeText(actionKind: string, selectedIdx: number): string | null {
  if (selectedIdx < 0) return null;
  if (actionKind === 'GARATYANO_TOP3' || actionKind === 'REORDER_TOP_N') {
    return String(selectedIdx + 1);
  }
  if (actionKind === 'MIRACULOUS_PLAGUE_OPP_MANA') {
    if (selectedIdx === 0) return '1: Hand';
    if (selectedIdx === 1) return '2: GY';
    return String(selectedIdx + 1);
  }
  return null;
}

/**
 * Extracts normalized-trimmed unique race strings from a CardDefinition (handling legacy `race` field).
 */
export function extractOptionRaces(card: CardDefinition): string[] {
  const seen = new Set<string>();
  const races: string[] = [];
  for (const r of card.races || []) {
    const trimmed = r?.trim();
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      races.push(trimmed);
    }
  }
  const legacyRace = (card as unknown as { race?: string }).race?.trim();
  if (legacyRace && !seen.has(legacyRace.toLowerCase())) {
    seen.add(legacyRace.toLowerCase());
    races.push(legacyRace);
  }
  return races;
}

/**
 * Returns true if `selectedCards` all share at least one common race (0 or 1 cards always pass).
 */
export function hasCommonRace(selectedCards: CardDefinition[]): boolean {
  if (selectedCards.length <= 1) return true;
  const raceSets = selectedCards.map(
    (card) => new Set(extractOptionRaces(card).map((r) => r.toLowerCase()))
  );
  const first = raceSets[0];
  for (const race of first) {
    if (raceSets.every((set) => set.has(race))) {
      return true;
    }
  }
  return false;
}

/**
 * Computes total effective power sum for selected ZoneCardOptions when maxTotalPower is enforced.
 */
function sumOptionPower(options: ZoneCardOption[]): number {
  return options.reduce((acc, opt) => acc + (opt.effectivePower ?? opt.card.power ?? 0), 0);
}

/**
 * Validates interactive ZoneSelectionModal state across count bounds, maxTotalPower,
 * Warped Lunatron even-pair mana tapping, Zombie Carnival shared-race constraint,
 * and synthetic pickers.
 */
export function validateZoneSelectionState(
  interaction: ZoneSelectionInteraction,
  selectedIds: string[],
  selectedRace: string | null
): ZoneSelectionValidationResult {
  const isRaceMode = isRacePickerActionKind(interaction.actionKind);

  if (isRaceMode) {
    const hasChoices = (interaction.raceOptions?.length ?? 0) > 0;
    const canConfirm = hasChoices
      ? Boolean(selectedRace && selectedRace.trim().length > 0)
      : interaction.minSelections === 0;
    return {
      canConfirm,
      errorBanner: null,
      infoHint: null
    };
  }

  const validCount =
    selectedIds.length >= interaction.minSelections &&
    selectedIds.length <= interaction.maxSelections;

  const optionById = new Map<string, ZoneCardOption>();
  for (const opt of interaction.options) {
    optionById.set(opt.instanceId, opt);
  }
  const selectedOptions = selectedIds
    .map((id) => optionById.get(id))
    .filter((o): o is ZoneCardOption => Boolean(o));

  const maxTotalPower =
    typeof interaction.contextData?.maxTotalPower === 'number'
      ? interaction.contextData.maxTotalPower
      : undefined;
  if (maxTotalPower !== undefined) {
    const totalPower = sumOptionPower(selectedOptions);
    if (totalPower > maxTotalPower) {
      return {
        canConfirm: false,
        errorBanner: `Total selected power (${totalPower.toLocaleString('en-US')}) exceeds the ${maxTotalPower.toLocaleString('en-US')} limit.`,
        infoHint: null
      };
    }
  }

  if (interaction.actionKind === 'WARPED_LUNATRON_TAP_MANA') {
    if (selectedIds.length % 2 !== 0) {
      return {
        canConfirm: false,
        errorBanner: 'Select an even number of untapped mana cards (2 mana untaps 1 creature).',
        infoHint: null
      };
    }
    const infoHint =
      selectedIds.length > 0
        ? `Will tap ${selectedIds.length} mana to untap up to ${selectedIds.length / 2} creature(s).`
        : null;
    return {
      canConfirm: validCount,
      errorBanner: null,
      infoHint
    };
  }

  const requireSharedRace =
    Boolean(interaction.contextData?.requireSharedRace) ||
    (interaction.actionKind === 'PLAYER_SALVAGE_GY' &&
      interaction.sourceCardName.toLowerCase().includes('zombie carnival'));
  if (requireSharedRace && !hasCommonRace(selectedOptions.map((o) => o.card))) {
    return {
      canConfirm: false,
      errorBanner: 'All selected creatures must share at least one common race.',
      infoHint: null
    };
  }

  if (interaction.actionKind === 'MIRACULOUS_PLAGUE_OPP_MANA') {
    return {
      canConfirm: validCount,
      errorBanner: null,
      infoHint:
        selectedIds.length > 0
          ? '1st chosen mana returns to opponent hand; 2nd goes to graveyard.'
          : null
    };
  }

  return {
    canConfirm: validCount,
    errorBanner: null,
    infoHint: null
  };
}

/**
 * Resolves which player owns and must respond to a PendingInteraction.
 */
export function resolvePendingInteractionPlayer(interaction: PendingInteraction): PlayerId {
  if ('defendingPlayer' in interaction) {
    return interaction.defendingPlayer;
  }
  return interaction.player;
}

export const RANDOM_AI_DECK_OPTION_VALUE = '__random__';

/**
 * Picks a random legal AI opponent deck, optionally excluding the currently selected deck
 * on restarts when multiple choices exist so Play Again / Restart rotates matchups.
 */
export function pickRandomOpponentDeck<T extends { id: string }>(
  availableDecks: readonly T[],
  options: { excludeDeckId?: string; rng?: () => number } = {}
): T | undefined {
  if (availableDecks.length === 0) return undefined;
  const { excludeDeckId, rng = Math.random } = options;
  const candidates =
    excludeDeckId && availableDecks.length > 1
      ? availableDecks.filter((deck) => deck.id !== excludeDeckId)
      : availableDecks;
  const pool = candidates.length > 0 ? candidates : availableDecks;
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999999999, Math.max(0, raw)) : 0;
  const index = Math.floor(clamped * pool.length);
  return pool[index] ?? pool[0];
}

/**
 * Returns true iff the AI driver should execute an automatic step for `state`.
 * Crucial: when an AI action pauses for a human prompt (e.g. Static Warp defender keep,
 * Glais Mejicula shield sacrifice, Meloppe redirection, Snork La, Bubble Scarab, Spinal Parasite),
 * this returns false so the AI loop halts cleanly instead of racing or mutating behind the modal.
 */
export function shouldAiActForState(state: GameState): boolean {
  if (state.winner) return false;
  if (state.pendingInteraction?.type === 'WAITING_FOR_OPPONENT') return false;
  const targetSeat = state.pendingInteraction
    ? resolvePendingInteractionPlayer(state.pendingInteraction)
    : state.activePlayer;
  return !isSeatHuman(state, targetSeat);
}
