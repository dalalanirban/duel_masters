import React from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import type { PlayerId } from '../../engine/types.ts';
import type { CutInSpec, VisualMode } from '../../presentation/types.ts';
import { getCivPalette } from '../../vfx/civColors.ts';
import { CivilizationIcon } from '../card/CivilizationIcon.tsx';

export interface AnimeCutInOverlayProps {
  cutIn: CutInSpec | null;
  beatId: string | null;
  visualMode: VisualMode;
  localSeat?: PlayerId;
}

/**
 * Dramatic anime-era cut-in slash overlay shown strictly in `Drama` mode during
 * Evolutions, >=6000 power summons, Shield Triggers, and Final Blows.
 */
export const AnimeCutInOverlay: React.FC<AnimeCutInOverlayProps> = ({
  cutIn,
  beatId,
  visualMode,
  localSeat = 'player'
}) => {
  const prefersReducedMotion = useReducedMotion();

  const palette = cutIn ? getCivPalette(cutIn.civilizations) : null;
  const imageSrc = cutIn
    ? cutIn.card.imageAssetPath
      ? `/${cutIn.card.imageAssetPath}`
      : cutIn.card.imageUrl
    : undefined;

  const isMajorCutIn =
    visualMode === 'drama' &&
    cutIn !== null &&
    (cutIn.kind === 'EVOLUTION' ||
      cutIn.kind === 'VORTEX_EVOLUTION' ||
      cutIn.kind === 'BOSS_SUMMON' ||
      cutIn.kind === 'SHIELD_TRIGGER' ||
      cutIn.kind === 'FINAL_BLOW');

  return (
    <AnimatePresence>
      {cutIn && beatId && palette && isMajorCutIn && (
        <m.div
          key={`major-${beatId}`}
          data-testid="anime-cutin-overlay"
          data-cutin-kind={cutIn.kind}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.05 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="pointer-events-none absolute inset-0 z-[34] flex items-center justify-center overflow-hidden"
        >
          {/* Scrim Flash */}
          <div className="absolute inset-0 bg-dark-surface-container-lowest/50 backdrop-blur-[2px]" />

          {/* Diagonal Anime Energy Band */}
          <m.div
            initial={prefersReducedMotion ? { opacity: 0 } : { x: '-14%', skewX: -8 }}
            animate={{ x: '0%', skewX: -8 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { x: '16%', opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative w-[112%] py-2.5 sm:py-4 [@media(max-height:500px)]:py-2 px-7 sm:px-6 border-y-2 border-white/80 shadow-[0_0_50px_rgba(0,0,0,0.9)] overflow-hidden"
            style={{
              boxShadow: `0 0 42px ${palette.primary.glowRgba}, inset 0 0 28px rgba(0,0,0,0.65)`
            }}
          >
            {/* Gradient Backdrop */}
            <div
              className={`absolute inset-0 bg-gradient-to-r ${palette.primary.gradientClass} opacity-95`}
            />

            {/* Procedural SVG Speed Lines */}
            <svg
              aria-hidden="true"
              viewBox="0 0 800 180"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full opacity-35 mix-blend-screen"
            >
              <g stroke="#ffffff" strokeLinecap="round">
                <line x1="-20" y1="22" x2="820" y2="22" strokeWidth="3" strokeDasharray="110 45 60 30" />
                <line x1="-40" y1="48" x2="820" y2="48" strokeWidth="1.5" strokeDasharray="70 30 140 50" />
                <line x1="0" y1="74" x2="820" y2="74" strokeWidth="4" strokeDasharray="160 65 80 40" />
                <line x1="-10" y1="108" x2="820" y2="108" strokeWidth="2" strokeDasharray="90 35 120 45" />
                <line x1="-30" y1="138" x2="820" y2="138" strokeWidth="3.5" strokeDasharray="130 55 70 35" />
                <line x1="20" y1="162" x2="820" y2="162" strokeWidth="1.5" strokeDasharray="85 40 95 25" />
              </g>
            </svg>

            {/* Un-skewed Content Row */}
            <div className="relative z-10 mx-auto w-[89%] max-w-3xl flex items-center justify-center gap-3 sm:gap-6 skew-x-[8deg]">
              {/* Real Card Scan Artwork Frame */}
              <m.div
                initial={prefersReducedMotion ? { opacity: 0 } : { x: -24, scale: 0.9 }}
                animate={{ x: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                className="relative w-14 h-[78px] sm:w-24 sm:h-[134px] [@media(max-height:500px)]:w-16 [@media(max-height:500px)]:h-[89px] aspect-[491/682] rounded-lg overflow-hidden border-2 border-white/90 shadow-2xl shrink-0 bg-dark-surface-container-lowest"
              >
                {imageSrc && (
                  <img
                    src={imageSrc}
                    alt={cutIn.card.name}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      const target = e.target as HTMLImageElement;
                      if (cutIn.card.imageUrl && target.src !== cutIn.card.imageUrl) {
                        target.src = cutIn.card.imageUrl;
                      }
                    }}
                  />
                )}
              </m.div>

              {/* Typography & Civilization Crest */}
              <div className="flex flex-col items-start text-left min-w-0 flex-1 max-w-md">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  {cutIn.civilizations.map((civ) => (
                    <span
                      key={civ}
                      className="p-1 rounded-full bg-dark-surface-container-lowest/80 border border-white/40 shadow"
                    >
                      <CivilizationIcon civilization={civ} className="w-3 h-3 sm:w-4 sm:h-4" />
                    </span>
                  ))}
                  <span className="px-2 py-0.5 rounded bg-dark-surface-container-lowest/85 border border-white/30 text-[9px] sm:text-[10px] font-arena-mono font-bold uppercase tracking-widest text-dark-secondary">
                    {cutIn.kind.replace('_', ' ')}
                  </span>
                </div>

                <h2 className="font-display font-black text-base sm:text-3xl [@media(max-height:500px)]:text-xl tracking-wider text-white drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)] uppercase leading-tight break-words max-w-full">
                  {cutIn.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 max-w-full">
                  <span className="font-display font-bold text-xs sm:text-lg [@media(max-height:500px)]:text-sm text-dark-on-secondary-container drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] truncate max-w-full sm:max-w-[380px]">
                    {cutIn.subtitle}
                  </span>
                  {typeof cutIn.card.power === 'number' && (
                    <span className="px-2 py-0.5 rounded bg-dark-surface-container-lowest/85 border border-dark-secondary/60 font-arena-mono font-bold text-[10px] sm:text-sm text-dark-secondary tabular-nums shadow shrink-0">
                      {cutIn.card.power} PWR
                    </span>
                  )}
                </div>
              </div>
            </div>
          </m.div>
        </m.div>
      )}

      {cutIn && beatId && palette && !isMajorCutIn && (
        <m.div
          key={`banner-${beatId}`}
          data-testid="card-reveal-banner"
          data-cutin-kind={cutIn.kind}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          className="pointer-events-none absolute top-2 sm:top-14 left-1/2 -translate-x-1/2 z-[34] w-[min(calc(100%-1rem),440px)] max-w-full"
        >
          <div
            className={`relative rounded-xl border p-2 sm:p-3 bg-dark-surface-container-lowest/90 backdrop-blur-md shadow-2xl shadow-black/70 flex items-center gap-2.5 sm:gap-3 overflow-hidden ${
              cutIn.actor && cutIn.actor !== localSeat
                ? 'border-dark-error/70'
                : 'border-dark-secondary/70'
            }`}
          >
            <div
              className={`w-11 h-[61px] sm:w-14 sm:h-[78px] aspect-[491/682] rounded-md overflow-hidden border shrink-0 bg-dark-surface-container-low ${
                cutIn.actor && cutIn.actor !== localSeat ? 'border-dark-error/75' : 'border-dark-secondary/75'
              }`}
            >
              {imageSrc && (
                <img
                  src={imageSrc}
                  alt={cutIn.card.name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    if (cutIn.card.imageUrl && target.src !== cutIn.card.imageUrl) {
                      target.src = cutIn.card.imageUrl;
                    }
                  }}
                />
              )}
            </div>

            <div className="min-w-0 flex-1 text-left">
              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                {cutIn.civilizations.map((civ) => (
                  <CivilizationIcon key={civ} civilization={civ} className="w-3.5 h-3.5 shrink-0" />
                ))}
                <span
                  className={`text-[9px] sm:text-[10px] font-arena-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                    cutIn.actor && cutIn.actor !== localSeat
                      ? 'bg-dark-error-container/40 text-dark-error border-dark-error/45'
                      : 'bg-dark-secondary-container/30 text-dark-secondary border-dark-secondary/45'
                  }`}
                >
                  {cutIn.title}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                <span className="font-display font-bold text-xs sm:text-base text-dark-on-surface truncate max-w-full">
                  {cutIn.card.name}
                </span>
                <span className="text-[10px] font-arena-mono tabular-nums text-dark-primary shrink-0">
                  Cost {cutIn.card.manaCost}
                </span>
                {typeof cutIn.card.power === 'number' && (
                  <span className="text-[10px] font-arena-mono tabular-nums text-dark-secondary shrink-0">
                    {cutIn.card.power}
                  </span>
                )}
              </div>

              {cutIn.card.rulesText && (
                <p className="mt-0.5 font-body text-[10px] sm:text-[11px] text-dark-on-surface-variant line-clamp-2 leading-snug">
                  {cutIn.card.rulesText}
                </p>
              )}
            </div>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
};
