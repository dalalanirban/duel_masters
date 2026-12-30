import React from 'react';
import type { CardDefinition, Civilization } from '../../types/card';

export type AbilityBadgeKey =
  | 'blocker'
  | 'shield_trigger'
  | 'breaker'
  | 'slayer'
  | 'evolution'
  | 'survivor'
  | 'wave_striker'
  | 'turbo_rush'
  | 'silent_skill'
  | 'stealth_fire'
  | 'stealth_light'
  | 'stealth_water'
  | 'stealth_darkness'
  | 'stealth_nature'
  | 'unblockable'
  | 'mandatory_attacker'
  | 'tap_ability';

export interface AbilityBadgeSpec {
  key: AbilityBadgeKey;
  label: string;
  title: string;
  borderClass: string;
  textClass: string;
  /** Compact dynamic text emblem (e.g. '2B', '3B', '5B' for breakers). */
  chipText?: string;
}

const CIV_BADGE_COLORS: Record<Civilization, { borderClass: string; textClass: string }> = {
  Light: { borderClass: 'border-civ-light/80', textClass: 'text-amber-300' },
  Water: { borderClass: 'border-civ-water/80', textClass: 'text-sky-300' },
  Darkness: { borderClass: 'border-purple-600/80', textClass: 'text-purple-300' },
  Fire: { borderClass: 'border-civ-fire/80', textClass: 'text-red-400' },
  Nature: { borderClass: 'border-civ-nature/80', textClass: 'text-emerald-400' }
};

function buildBreakerBadgeSpec(breakerCount: number, primaryCiv?: Civilization): AbilityBadgeSpec {
  const colors = (primaryCiv && CIV_BADGE_COLORS[primaryCiv]) || {
    borderClass: 'border-dark-outline',
    textClass: 'text-dark-on-surface'
  };
  const label =
    breakerCount === 2
      ? 'Double Breaker'
      : breakerCount === 3
      ? 'Triple Breaker'
      : breakerCount === 4
      ? 'Quattro Breaker'
      : `${breakerCount}x Breaker`;
  const title = `${label} — breaks ${breakerCount} shields`;
  return {
    key: 'breaker',
    label,
    title,
    borderClass: colors.borderClass,
    textClass: colors.textClass,
    chipText: `${breakerCount}B`
  };
}

const BADGE_SPECS: Record<Exclude<AbilityBadgeKey, 'breaker'>, Omit<AbilityBadgeSpec, 'key'>> = {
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
  slayer: {
    label: 'Slayer',
    title: 'Slayer — destroys the creature it battles',
    borderClass: 'border-red-900/80',
    textClass: 'text-red-400'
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
  stealth_fire: {
    label: 'Fire Stealth',
    title: 'Fire Stealth — unblockable if opponent has Fire mana',
    borderClass: 'border-civ-fire/70',
    textClass: 'text-red-300'
  },
  stealth_light: {
    label: 'Light Stealth',
    title: 'Light Stealth — unblockable if opponent has Light mana',
    borderClass: 'border-civ-light/70',
    textClass: 'text-amber-300'
  },
  stealth_water: {
    label: 'Water Stealth',
    title: 'Water Stealth — unblockable if opponent has Water mana',
    borderClass: 'border-civ-water/70',
    textClass: 'text-sky-300'
  },
  stealth_darkness: {
    label: 'Darkness Stealth',
    title: 'Darkness Stealth — unblockable if opponent has Darkness mana',
    borderClass: 'border-purple-700/80',
    textClass: 'text-purple-300'
  },
  stealth_nature: {
    label: 'Nature Stealth',
    title: 'Nature Stealth — unblockable if opponent has Nature mana',
    borderClass: 'border-civ-nature/70',
    textClass: 'text-emerald-300'
  },
  unblockable: {
    label: 'Unblockable',
    title: 'Cannot be blocked',
    borderClass: 'border-red-500/70',
    textClass: 'text-red-300'
  },
  mandatory_attacker: {
    label: 'Must Attack',
    title: 'Attacks each turn if able',
    borderClass: 'border-red-700/80',
    textClass: 'text-dark-error'
  },
  tap_ability: {
    label: 'Tap Ability',
    title: 'Has an activated tap ability',
    borderClass: 'border-civ-darkness/60',
    textClass: 'text-violet-300'
  }
};

const OFFICIAL_IMG_ICONS: Partial<Record<AbilityBadgeKey, string>> = {
  blocker: '/icons/abilities/blocker.png',
  shield_trigger: '/icons/abilities/shield_trigger.png',
  tap_ability: '/icons/abilities/tap_ability.png',
  survivor: '/icons/abilities/survivor.png',
  slayer: '/icons/abilities/slayer.svg',
  mandatory_attacker: '/icons/abilities/mandatory_attacker.png'
};

const STRIKETHROUGH_IMG_ICONS: Partial<Record<AbilityBadgeKey, string>> = {
  unblockable: '/icons/abilities/blocker.png',
  stealth_fire: '/icons/abilities/civ_fire.png',
  stealth_light: '/icons/abilities/civ_light.png',
  stealth_water: '/icons/abilities/civ_water.png',
  stealth_darkness: '/icons/abilities/civ_darkness.png',
  stealth_nature: '/icons/abilities/civ_nature.png'
};

const OFFICIAL_MASK_ICONS: Partial<Record<AbilityBadgeKey, { src: string; tintClass: string }>> = {
  silent_skill: { src: '/icons/abilities/silent_skill.png', tintClass: 'bg-violet-300' },
  turbo_rush: { src: '/icons/abilities/turbo_rush.png', tintClass: 'bg-dark-secondary' },
  wave_striker: { src: '/icons/abilities/wave_striker.png', tintClass: 'bg-dark-primary' },
  evolution: { src: '/icons/abilities/evolution.png', tintClass: 'bg-dark-tertiary' }
};

export const AbilityEmblemSvg: React.FC<{ badge: AbilityBadgeKey; className?: string }> = ({
  badge,
  className = 'w-5 h-5 shrink-0'
}) => {
  const strikeSrc = STRIKETHROUGH_IMG_ICONS[badge];
  if (strikeSrc) {
    return (
      <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`} aria-hidden="true">
        <img
          src={strikeSrc}
          alt=""
          draggable={false}
          className="w-full h-full object-contain select-none pointer-events-none"
        />
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="absolute -inset-[10%] w-[120%] h-[120%] pointer-events-none"
        >
          <line x1="2.5" y1="2.5" x2="21.5" y2="21.5" stroke="#0B0F11" strokeWidth="4.6" strokeLinecap="round" />
          <line x1="2.5" y1="2.5" x2="21.5" y2="21.5" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  const imgSrc = OFFICIAL_IMG_ICONS[badge];
  if (imgSrc) {
    return (
      <img
        src={imgSrc}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`${className} object-contain select-none pointer-events-none`}
      />
    );
  }

  const maskSpec = OFFICIAL_MASK_ICONS[badge];
  if (maskSpec) {
    return (
      <span
        aria-hidden="true"
        className={`${className} ${maskSpec.tintClass} inline-block shrink-0 pointer-events-none`}
        style={{
          maskImage: `url(${maskSpec.src})`,
          WebkitMaskImage: `url(${maskSpec.src})`,
          maskSize: 'contain',
          WebkitMaskSize: 'contain',
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          maskPosition: 'center',
          WebkitMaskPosition: 'center'
        }}
      />
    );
  }

  return null;
};

export interface DerivedBadgeInput {
  card: CardDefinition;
  isBlocker?: boolean;
  isSlayer?: boolean;
  breakerCount?: number;
  isEvolution?: boolean;
  isUnblockable?: boolean;
  isMandatoryAttacker?: boolean;
  hasTapAbility?: boolean;
}

export function deriveCardAbilityBadges({
  card,
  isBlocker,
  isSlayer,
  breakerCount,
  isEvolution,
  isUnblockable,
  isMandatoryAttacker,
  hasTapAbility
}: DerivedBadgeInput): AbilityBadgeSpec[] {
  const badges: AbilityBadgeSpec[] = [];
  const pushKey = (key: Exclude<AbilityBadgeKey, 'breaker'>) =>
    badges.push({ key, ...BADGE_SPECS[key] });
  const rulesLower = (card.rulesText || '').toLowerCase();

  if (isBlocker ?? card.isBlocker) pushKey('blocker');
  if (card.isShieldTrigger) pushKey('shield_trigger');

  const resolvedBreakers = Math.max(1, breakerCount ?? card.breakerCount ?? 1);
  if (resolvedBreakers >= 2) {
    badges.push(buildBreakerBadgeSpec(resolvedBreakers, card.civilizations[0]));
  }

  if (isSlayer ?? card.isSlayer) pushKey('slayer');
  if (isEvolution ?? (Boolean(card.isEvolution) || card.type === 'Evolution Creature')) {
    pushKey('evolution');
  }
  if (card.isSurvivor || /\bsurvivor\b/.test(rulesLower)) pushKey('survivor');
  if (/\bwave striker\b/.test(rulesLower)) pushKey('wave_striker');
  if (/\bturbo rush\b/.test(rulesLower)) pushKey('turbo_rush');
  if (/\bsilent skill\b/.test(rulesLower)) pushKey('silent_skill');

  const stealthCivs = new Set<string>();
  for (const match of rulesLower.matchAll(/\b(fire|light|water|darkness|nature)\s+stealth\b/g)) {
    stealthCivs.add(match[1]);
  }
  for (const civ of stealthCivs) {
    pushKey(`stealth_${civ}` as Exclude<AbilityBadgeKey, 'breaker'>);
  }

  if (isUnblockable) pushKey('unblockable');
  if (isMandatoryAttacker) pushKey('mandatory_attacker');
  if (hasTapAbility) pushKey('tap_ability');

  return badges;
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
    if (badge.chipText) {
      return (
        <span
          className={`inline-flex items-center justify-center min-w-[clamp(14px,1.9dvh,18px)] h-[clamp(14px,1.9dvh,18px)] px-[2px] rounded-[3px] bg-dark-surface-container-high border ${badge.borderClass} ${badge.textClass} font-arena-mono font-bold text-[clamp(8px,1.05dvh,10px)] leading-none tracking-tighter tabular-nums select-none`}
          title={labelOverride ? `${labelOverride} — ${badge.title}` : badge.title}
          aria-label={label}
        >
          {badge.chipText}
        </span>
      );
    }

    return (
      <span
        className={`inline-flex items-center justify-center w-[clamp(14px,1.9dvh,18px)] h-[clamp(14px,1.9dvh,18px)] rounded-[3px] bg-dark-surface-container-high border ${badge.borderClass}`}
        title={labelOverride ? `${labelOverride} — ${badge.title}` : badge.title}
        aria-label={label}
      >
        <AbilityEmblemSvg badge={badge.key} className="w-[84%] h-[84%] shrink-0" />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-dark-surface-container-high border ${badge.borderClass} ${badge.textClass} font-label text-xs font-semibold`}
      title={badge.title}
    >
      {badge.chipText ? (
        <span className="font-arena-mono text-[11px] font-bold leading-none tabular-nums">
          {badge.chipText}
        </span>
      ) : (
        <AbilityEmblemSvg badge={badge.key} className="w-[18px] h-[18px] shrink-0" />
      )}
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
