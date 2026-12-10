import {
  Crown,
  Droplets,
  Flame,
  Leaf,
  Moon,
  Sun,
  Swords,
  type LucideIcon
} from 'lucide-react';
import type { AvatarId } from '../types/profile';

export interface AvatarPreset {
  id: AvatarId;
  label: string;
  icon: LucideIcon;
  /** Tailwind gradient stop classes for the badge circle (e.g. `from-amber-400 to-orange-600`). */
  circleClasses: string;
  /** Tailwind ring classes for the badge halo. */
  ringClasses: string;
}

/** Preset order is part of the picker UI contract — keep it stable. */
export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'duelist',
    label: 'Duelist',
    icon: Swords,
    circleClasses: 'from-amber-400 to-orange-600',
    ringClasses: 'ring-amber-500/40'
  },
  {
    id: 'fire',
    label: 'Fire',
    icon: Flame,
    circleClasses: 'from-red-500 to-rose-600',
    ringClasses: 'ring-red-500/40'
  },
  {
    id: 'water',
    label: 'Water',
    icon: Droplets,
    circleClasses: 'from-sky-400 to-blue-600',
    ringClasses: 'ring-sky-500/40'
  },
  {
    id: 'nature',
    label: 'Nature',
    icon: Leaf,
    circleClasses: 'from-emerald-400 to-green-600',
    ringClasses: 'ring-emerald-500/40'
  },
  {
    id: 'light',
    label: 'Light',
    icon: Sun,
    circleClasses: 'from-yellow-300 to-amber-400',
    ringClasses: 'ring-yellow-400/40'
  },
  {
    id: 'darkness',
    label: 'Darkness',
    icon: Moon,
    circleClasses: 'from-violet-500 to-purple-700',
    ringClasses: 'ring-violet-500/40'
  },
  {
    id: 'crown',
    label: 'Crown',
    icon: Crown,
    circleClasses: 'from-amber-300 to-yellow-500',
    ringClasses: 'ring-amber-400/40'
  }
];

const DEFAULT_PRESET: AvatarPreset = AVATAR_PRESETS[0];

/** Resolves any stored id to a preset; unknown/null/undefined fall back to `duelist`. */
export function getAvatarPreset(id: string | null | undefined): AvatarPreset {
  return AVATAR_PRESETS.find((preset) => preset.id === id) ?? DEFAULT_PRESET;
}