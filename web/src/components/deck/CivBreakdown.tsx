import React from 'react';
import { DeckItem, Civilization } from '../../types/card';
import { CivilizationIcon } from '../card/CivilizationIcon';
import { AlertCircle, Zap } from 'lucide-react';

interface Props {
  items: DeckItem[];
}

const CIV_COLORS: Record<Civilization, { bar: string; text: string }> = {
  Light: { bar: 'bg-civ-light', text: 'text-amber-300' },
  Water: { bar: 'bg-civ-water', text: 'text-sky-300' },
  Darkness: { bar: 'bg-civ-darkness', text: 'text-violet-300' },
  Fire: { bar: 'bg-civ-fire', text: 'text-orange-300' },
  Nature: { bar: 'bg-civ-nature', text: 'text-emerald-300' }
};

export const CivBreakdown: React.FC<Props> = ({ items }) => {
  const civCounts: Record<Civilization, number> = {
    Light: 0,
    Water: 0,
    Darkness: 0,
    Fire: 0,
    Nature: 0
  };

  let totalCards = 0;
  let triggerCount = 0;

  items.forEach(({ card, count }) => {
    card.civilizations.forEach(civ => {
      civCounts[civ] = (civCounts[civ] || 0) + count;
    });
    totalCards += count;
    if (card.isShieldTrigger) {
      triggerCount += count;
    }
  });

  const activeCivs = (Object.keys(civCounts) as Civilization[]).filter(c => civCounts[c] > 0);

  return (
    <div className="bg-dark-surface-container border border-dark-outline-variant/80 rounded-xl p-3 space-y-3">
      {/* Civilization Ratio Bar */}
      <div>
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="font-body font-bold uppercase tracking-wider text-dark-on-surface-variant">Civilizations</span>
          <span className="text-dark-on-surface-variant font-arena-mono tabular-nums">{activeCivs.length} elements</span>
        </div>

        {totalCards > 0 ? (
          <div className="flex h-3 w-full rounded-full overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant/60">
            {activeCivs.map(civ => {
              const count = civCounts[civ];
              const pct = (count / totalCards) * 100;
              return (
                <div
                  key={civ}
                  style={{ width: `${pct}%` }}
                  className={`${CIV_COLORS[civ].bar} transition-all duration-300`}
                  title={`${civ}: ${count} cards (${pct.toFixed(0)}%)`}
                />
              );
            })}
          </div>
        ) : (
          <div className="h-3 w-full rounded-full bg-dark-surface-container-lowest border border-dark-outline-variant/60" />
        )}

        {/* Civ Badges List */}
        <div className="flex flex-wrap gap-2 mt-2">
          {activeCivs.map(civ => {
            const count = civCounts[civ];
            const pct = totalCards > 0 ? ((count / totalCards) * 100).toFixed(0) : '0';
            return (
              <div key={civ} className="flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-dark-surface-container-high border border-dark-outline-variant/70">
                <CivilizationIcon civilization={civ} className="w-3.5 h-3.5" />
                <span className={`font-arena-mono tabular-nums font-semibold ${CIV_COLORS[civ].text}`}>{count}</span>
                <span className="text-[10px] font-arena-mono tabular-nums text-dark-on-surface-variant">({pct}%)</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Warning if any Civ has < 6 cards (hard to pay mana costs) */}
      {activeCivs.some(c => civCounts[c] > 0 && civCounts[c] < 6) && (
        <div className="flex items-start gap-1.5 p-2 rounded-lg bg-dark-secondary-container/25 border border-dark-secondary/45 text-[11px] font-body text-dark-on-secondary-container">
          <AlertCircle className="w-4 h-4 text-dark-secondary shrink-0 mt-0.5" />
          <span>
            Warning: Civilizations with fewer than 6 cards can cause mana inconsistency in duels.
          </span>
        </div>
      )}

      {/* Shield Trigger Count */}
      <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/70">
        <div className="flex items-center gap-1.5 min-w-0">
          <Zap className="w-4 h-4 text-dark-secondary fill-dark-secondary/20 shrink-0" />
          <span className="text-xs font-body font-semibold text-dark-on-surface truncate">Shield Triggers</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-sm font-arena-mono tabular-nums font-bold text-dark-secondary">{triggerCount}</span>
          <span className="text-[10px] font-body text-dark-on-surface-variant">
            {triggerCount >= 4 && triggerCount <= 8
              ? '✓ Optimal (4–8)'
              : triggerCount < 4
              ? 'Low defense'
              : 'Heavy defense'}
          </span>
        </div>
      </div>
    </div>
  );
};
