import React from 'react';
import { getAvatarPreset } from '../../utils/avatarPresets.ts';

type AvatarSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<AvatarSize, { circle: string; icon: string }> = {
  sm: { circle: 'h-7 w-7', icon: 'h-3.5 w-3.5' },
  md: { circle: 'h-10 w-10', icon: 'h-5 w-5' },
  lg: { circle: 'h-16 w-16', icon: 'h-8 w-8' }
};

export interface AvatarBadgeProps {
  /** Preset id; unknown/null values fall back to the `duelist` preset. */
  avatarId: string | null | undefined;
  size?: AvatarSize;
}

/**
 * Circular avatar badge: preset gradient circle with the preset's lucide icon
 * centered. Purely presentational — unknown ids degrade to the default preset.
 */
export const AvatarBadge: React.FC<AvatarBadgeProps> = ({ avatarId, size = 'md' }) => {
  const preset = getAvatarPreset(avatarId);
  const Icon = preset.icon;
  const sizing = SIZE_CLASSES[size];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${preset.circleClasses} ring-1 ${preset.ringClasses} text-white ${sizing.circle}`}
    >
      <Icon className={sizing.icon} />
    </span>
  );
};