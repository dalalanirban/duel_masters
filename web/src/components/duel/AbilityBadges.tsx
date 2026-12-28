import React from 'react';
import type { CardDefinition, Civilization } from '../../types/card';

export type AbilityBadgeKey =
  | 'blocker'
  | 'shield_trigger'
  | 'power_attacker'
  | 'speed_attacker'
  | 'double_breaker'
  | 'triple_breaker'
  | 'slayer'
  | 'evolution'
  | 'survivor'
  | 'charger'
  | 'wave_striker'
  | 'turbo_rush'
  | 'silent_skill'
  | 'stealth'
  | 'draw_1'
  | 'mana_1'
  | 'unblockable'
  | 'mandatory_attacker'
  | 'tap_ability';

export interface AbilityBadgeSpec {
  key: AbilityBadgeKey;
  label: string;
  title: string;
  borderClass: string;
  textClass: string;
}

const BADGE_SPECS: Record<AbilityBadgeKey, Omit<AbilityBadgeSpec, 'key'>> = {
  blocker: {
    label: 'Blocker',
    title: 'Blocker — can intercept opponent attacks',
    borderClass: 'border-civ-water/60',
    textClass: 'text-dark-primary'
  },
  shield_trigger: {
    label: 'Shield Trigger',
    title: 'Shield Trigger — can be cast/summoned for free when broken',
    borderClass: 'border-civ-light/60',
    textClass: 'text-dark-tertiary'
  },
  power_attacker: {
    label: 'Power Attacker',
    title: 'Power Attacker — gains bonus power while attacking',
    borderClass: 'border-civ-fire/60',
    textClass: 'text-dark-secondary'
  },
  speed_attacker: {
    label: 'Speed Attacker',
    title: 'Speed Attacker — no summoning sickness',
    borderClass: 'border-civ-fire/60',
    textClass: 'text-dark-error'
  },
  double_breaker: {
    label: 'Double Breaker',
    title: 'Double Breaker — breaks 2 shields',
    borderClass: 'border-civ-light/60',
    textClass: 'text-dark-tertiary'
  },
  triple_breaker: {
    label: 'Triple Breaker',
    title: 'Triple Breaker — breaks 3 shields',
    borderClass: 'border-civ-fire/70',
    textClass: 'text-dark-secondary'
  },
  slayer: {
    label: 'Slayer',
    title: 'Slayer — destroys the creature it battles',
    borderClass: 'border-civ-darkness/70',
    textClass: 'text-purple-300'
  },
  evolution: {
    label: 'Evolution',
    title: 'Evolution Creature',
    borderClass: 'border-civ-light/60',
    textClass: 'text-dark-tertiary'
  },
  survivor: {
    label: 'Survivor',
    title: 'Survivor — shares abilities with your other Survivors',
    borderClass: 'border-civ-nature/60',
    textClass: 'text-emerald-300'
  },
  charger: {
    label: 'Charger',
    title: 'Charger — moves to mana zone after casting',
    borderClass: 'border-civ-light/60',
    textClass: 'text-dark-secondary'
  },
  wave_striker: {
    label: 'Wave Striker',
    title: 'Wave Striker — active with 3+ Wave Strikers in battle zone',
    borderClass: 'border-civ-water/60',
    textClass: 'text-dark-primary'
  },
  turbo_rush: {
    label: 'Turbo Rush',
    title: 'Turbo Rush — active after another creature breaks a shield this turn',
    borderClass: 'border-civ-fire/60',
    textClass: 'text-dark-secondary'
  },
  silent_skill: {
    label: 'Silent Skill',
    title: 'Silent Skill — can activate instead of untapping',
    borderClass: 'border-civ-darkness/60',
    textClass: 'text-violet-300'
  },
  stealth: {
    label: 'Stealth',
    title: 'Stealth — unblockable if opponent has matching civilization mana',
    borderClass: 'border-civ-darkness/60',
    textClass: 'text-dark-on-surface'
  },
  draw_1: {
    label: 'Draw on Summon',
    title: 'Draw card(s) when put into the battle zone',
    borderClass: 'border-civ-water/50',
    textClass: 'text-dark-primary'
  },
  mana_1: {
    label: 'Mana Ramp',
    title: 'Put card(s) from deck into mana zone when summoned',
    borderClass: 'border-civ-nature/60',
    textClass: 'text-emerald-300'
  },
  unblockable: {
    label: 'Unblockable',
    title: 'Cannot be blocked',
    borderClass: 'border-civ-water/60',
    textClass: 'text-dark-primary'
  },
  mandatory_attacker: {
    label: 'Must Attack',
    title: 'Attacks each turn if able',
    borderClass: 'border-dark-error/60',
    textClass: 'text-dark-error'
  },
  tap_ability: {
    label: 'Tap Ability',
    title: 'Has an activated tap ability',
    borderClass: 'border-civ-darkness/60',
    textClass: 'text-violet-300'
  }
};

export const AbilityEmblemSvg: React.FC<{ badge: AbilityBadgeKey; className?: string }> = ({
  badge,
  className = 'w-4 h-4 shrink-0'
}) => {
  switch (badge) {
    case 'blocker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2L4 5.2V11.5C4 16.4 7.4 20.6 12 22C16.6 20.6 20 16.4 20 11.5V5.2L12 2Z" fill="#0C4A6E" stroke="#7DD3FC" strokeWidth="1.6" />
          <path d="M12 3.8L5.8 6.3V11.4C5.8 15.3 8.4 18.7 12 20V3.8Z" fill="#38BDF8" fillOpacity="0.35" />
          <path d="M12 5.5V18.5M7.5 9.5H16.5" stroke="#E0F2FE" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'shield_trigger':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2L4.5 5.2V11.2C4.5 16.2 7.7 20.4 12 22C16.3 20.4 19.5 16.2 19.5 11.2V5.2L12 2Z" fill="#713F12" stroke="#FDE047" strokeWidth="1.5" />
          <path d="M13.5 5L8.5 12.5H12.2L10.5 19L16 11H12.2L13.5 5Z" fill="#FACC15" stroke="#FEF9C3" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );
    case 'power_attacker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2L17.5 9.5H14V16H10V9.5H6.5L12 2Z" fill="#EA580C" stroke="#FDBA74" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M5 19.5H19M12 18V22M10 20H14" stroke="#FDE047" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'speed_attacker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 8H11M2 12H9M4 16H10" stroke="#FDA4AF" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M12 5L21 12L12 19L14.5 12L12 5Z" fill="#E11D48" stroke="#FDE047" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case 'double_breaker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3.5 5.5L7.5 18.5L12 9.5L16.5 18.5L20.5 5.5" stroke="#FBBF24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5.5 5.5L8.5 15L12 8.2L15.5 15L18.5 5.5" stroke="#EA580C" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'triple_breaker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 5H21M12 5V19.5M7 8.5L10 19M17 8.5L14 19" stroke="#FBBF24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.5 5H19.5M12 6.5V18" stroke="#EA580C" strokeWidth="1" strokeLinecap="round" />
        </svg>
      );
    case 'slayer':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3C7.6 3 4 6.4 4 10.6C4 13.4 5.5 15.8 7.8 17V20C7.8 20.6 8.2 21 8.8 21H15.2C15.8 21 16.2 20.6 16.2 20V17C18.5 15.8 20 13.4 20 10.6C20 6.4 16.4 3 12 3Z" fill="#4C1D95" stroke="#C4B5FD" strokeWidth="1.5" />
          <circle cx="9.2" cy="11.2" r="1.8" fill="#E9D5FF" />
          <circle cx="14.8" cy="11.2" r="1.8" fill="#E9D5FF" />
          <path d="M10.5 17V20M13.5 17V20" stroke="#1E1B4B" strokeWidth="1.4" />
        </svg>
      );
    case 'evolution':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3L21 8L12 13L3 8L12 3Z" fill="#CA8A04" stroke="#FDE047" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M4 13L12 17.5L20 13" stroke="#FBBF24" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 17.5L12 22L20 17.5" stroke="#F59E0B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'survivor':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="9" cy="12" r="5" stroke="#4ADE80" strokeWidth="1.8" fill="#14532D" fillOpacity="0.6" />
          <circle cx="15" cy="12" r="5" stroke="#86EFAC" strokeWidth="1.8" fill="#15803D" fillOpacity="0.45" />
        </svg>
      );
    case 'charger':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3L19 10L12 21L5 10L12 3Z" fill="#9A3412" stroke="#FDBA74" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M12 7L14 12H10L12 17" stroke="#FEF08A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'wave_striker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 10C6 6 9 6 12 10C15 14 18 14 21 10" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
          <path d="M3 15C6 11 9 11 12 15C15 19 18 19 21 15" stroke="#81D1F0" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'turbo_rush':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 17L10 7L13 13L19 6L17 17H4Z" fill="#C2410C" stroke="#FDE047" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case 'silent_skill':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15.5 4.5A8 8 0 1 0 19.5 14.5A6.5 6.5 0 0 1 15.5 4.5Z" fill="#4C1D95" stroke="#C4B5FD" strokeWidth="1.5" />
          <circle cx="17" cy="7" r="1.4" fill="#E9D5FF" />
        </svg>
      );
    case 'stealth':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 12C6 7 10 5 12 5C14 5 18 7 21 12C18 17 14 19 12 19C10 19 6 17 3 12Z" stroke="#C4B5FD" strokeWidth="1.6" strokeDasharray="3 2" />
          <circle cx="12" cy="12" r="2.5" fill="#7C3AED" stroke="#E9D5FF" strokeWidth="1.2" />
        </svg>
      );
    case 'draw_1':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="6" y="4" width="10" height="14" rx="1.5" fill="#0369A1" stroke="#7DD3FC" strokeWidth="1.5" />
          <path d="M9 8H13M11 6V10" stroke="#E0F2FE" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M16 7H18.5C19.1 7 19.5 7.4 19.5 8V19.5C19.5 20.1 19.1 20.5 18.5 20.5H10" stroke="#38BDF8" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'mana_1':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3L19 9.5L12 21L5 9.5L12 3Z" fill="#15803D" stroke="#86EFAC" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M12 8.5V15.5M8.5 12H15.5" stroke="#DCFCE7" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'unblockable':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 12H19M13 6L19 12L13 18" stroke="#81D1F0" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 6V18" stroke="#38BDF8" strokeWidth="1.4" strokeDasharray="2 2" strokeLinecap="round" />
        </svg>
      );
    case 'mandatory_attacker':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 19L19 5M14 5H19V10" stroke="#FFB4AB" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 5L19 19" stroke="#FFB4AB" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
        </svg>
      );
    case 'tap_ability':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M17.5 8.5A6.5 6.5 0 1 0 18.5 13" stroke="#C4B5FD" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M14.5 8.5H18.5V4.5" stroke="#C4B5FD" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="2.2" fill="#7C3AED" stroke="#E9D5FF" strokeWidth="1.2" />
        </svg>
      );
  }
};

export interface DerivedBadgeInput {
  card: CardDefinition;
  isBlocker?: boolean;
  isSlayer?: boolean;
  isSpeedAttacker?: boolean;
  breakerCount?: number;
  isEvolution?: boolean;
  isUnblockable?: boolean;
  isMandatoryAttacker?: boolean;
  hasTapAbility?: boolean;
  powerAttackerBonus?: number;
}

export function deriveCardAbilityBadges({
  card,
  isBlocker,
  isSlayer,
  isSpeedAttacker,
  breakerCount,
  isEvolution,
  isUnblockable,
  isMandatoryAttacker,
  hasTapAbility,
  powerAttackerBonus
}: DerivedBadgeInput): AbilityBadgeSpec[] {
  const keys: AbilityBadgeKey[] = [];
  const rulesLower = (card.rulesText || '').toLowerCase();

  if (isBlocker ?? card.isBlocker) keys.push('blocker');
  if (card.isShieldTrigger) keys.push('shield_trigger');
  if ((powerAttackerBonus ?? card.powerAttackerBonus ?? 0) > 0) keys.push('power_attacker');
  if (isSpeedAttacker ?? card.isSpeedAttacker) keys.push('speed_attacker');

  const resolvedBreakers = breakerCount ?? card.breakerCount ?? 1;
  if (resolvedBreakers >= 3) keys.push('triple_breaker');
  else if (resolvedBreakers >= 2) keys.push('double_breaker');

  if (isSlayer ?? card.isSlayer) keys.push('slayer');
  if (isEvolution ?? (Boolean(card.isEvolution) || card.type === 'Evolution Creature')) {
    keys.push('evolution');
  }
  if (card.isSurvivor || /\bsurvivor\b/.test(rulesLower)) keys.push('survivor');
  if (card.isCharger || /\bcharger\b/.test(rulesLower)) keys.push('charger');
  if (/\bwave striker\b/.test(rulesLower)) keys.push('wave_striker');
  if (/\bturbo rush\b/.test(rulesLower)) keys.push('turbo_rush');
  if (/\bsilent skill\b/.test(rulesLower)) keys.push('silent_skill');
  if (/\bstealth\b/.test(rulesLower)) keys.push('stealth');
  if (
    /when you put this creature into the battle zone,\s*you (?:may )?draw/i.test(rulesLower) &&
    !/can't draw/i.test(rulesLower)
  ) {
    keys.push('draw_1');
  }
  if (
    /when you put this creature into the battle zone.*put the top card of your deck into your mana zone/i.test(
      rulesLower
    )
  ) {
    keys.push('mana_1');
  }
  if (isUnblockable) keys.push('unblockable');
  if (isMandatoryAttacker) keys.push('mandatory_attacker');
  if (hasTapAbility) keys.push('tap_ability');

  return keys.map((key) => ({ key, ...BADGE_SPECS[key] }));
}

export interface AbilityBadgeChipProps {
  badge: AbilityBadgeSpec;
  variant?: 'icon' | 'pill';
  labelOverride?: string;
}

export const AbilityBadgeChip: React.FC<AbilityBadgeChipProps> = ({
  badge,
  variant = 'icon',
  labelOverride
}) => {
  const label = labelOverride ?? badge.label;
  if (variant === 'icon') {
    return (
      <span
        className={`inline-flex items-center justify-center w-6 h-6 rounded bg-dark-surface-container border ${badge.borderClass}`}
        title={labelOverride ? `${labelOverride} — ${badge.title}` : badge.title}
        aria-label={label}
      >
        <AbilityEmblemSvg badge={badge.key} className="w-4 h-4 shrink-0" />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-dark-surface-container border ${badge.borderClass} ${badge.textClass} font-label text-xs font-semibold`}
      title={badge.title}
    >
      <AbilityEmblemSvg badge={badge.key} className="w-4 h-4 shrink-0" />
      <span>{label}</span>
    </span>
  );
};

export function getCivDotClass(civ?: Civilization): string {
  switch (civ) {
    case 'Fire':
      return 'bg-civ-fire';
    case 'Water':
      return 'bg-civ-water';
    case 'Nature':
      return 'bg-civ-nature';
    case 'Light':
      return 'bg-civ-light';
    case 'Darkness':
      return 'bg-civ-darkness';
    default:
      return 'bg-dark-outline';
  }
}

export function getCivBorderClass(civ?: Civilization): string {
  switch (civ) {
    case 'Fire':
      return 'border-civ-fire';
    case 'Water':
      return 'border-civ-water';
    case 'Nature':
      return 'border-civ-nature';
    case 'Light':
      return 'border-civ-light';
    case 'Darkness':
      return 'border-civ-darkness';
    default:
      return 'border-dark-outline-variant';
  }
}
