import React from 'react';
import { Clock } from 'lucide-react';

export interface PlayerClockBadgeProps {
  className?: string;
  showIcon?: boolean;
}

/**
 * Reserved match-clock slot. Renders a neutral `--:--` placeholder until the
 * real timer feature is wired; keeping the slot prevents layout shift later.
 */
export const PlayerClockBadge: React.FC<PlayerClockBadgeProps> = ({
  className = '',
  showIcon = true
}) => (
  <span
    aria-label="Match clock unavailable"
    title="Match clock (coming soon)"
    className={`inline-flex items-center justify-center gap-1 min-w-[42px] px-1.5 py-0.5 rounded bg-dark-surface-container-low border border-dark-outline-variant/60 text-dark-on-surface-variant font-arena-mono text-xs tabular-nums select-none shrink-0 ${className}`}
  >
    {showIcon && <Clock className="w-3 h-3 text-dark-on-surface-variant shrink-0" aria-hidden="true" />}
    <span>--:--</span>
  </span>
);
