import React from 'react';
import { DeckItem } from '../../types/card';

interface Props {
  items: DeckItem[];
}

export const ManaCurve: React.FC<Props> = ({ items }) => {
  const curve: { [cost: number]: number } = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 };
  let totalCards = 0;
  let totalCost = 0;

  items.forEach(({ card, count }) => {
    const costKey = Math.min(card.manaCost, 8);
    curve[costKey] = (curve[costKey] || 0) + count;
    totalCards += count;
    totalCost += card.manaCost * count;
  });

  const maxCount = Math.max(...Object.values(curve), 1);
  const avgCost = totalCards > 0 ? (totalCost / totalCards).toFixed(1) : '0.0';

  return (
    <div className="bg-dark-surface-container border border-dark-outline-variant/80 rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-body font-bold uppercase tracking-wider text-dark-on-surface-variant">
          Mana Curve
        </span>
        <span className="text-xs font-arena-mono tabular-nums text-dark-secondary font-semibold">
          Avg Cost: {avgCost}
        </span>
      </div>

      <div className="grid grid-cols-8 gap-1 sm:gap-1.5 items-end h-20 pt-2 border-b border-dark-outline-variant/70">
        {[1, 2, 3, 4, 5, 6, 7, 8].map(cost => {
          const count = curve[cost] || 0;
          const heightPercent = totalCards > 0 ? (count / maxCount) * 100 : 0;

          return (
            <div key={cost} className="flex flex-col items-center justify-end h-full group">
              <span className={`text-[10px] font-arena-mono tabular-nums font-bold mb-1 transition-opacity ${count > 0 ? 'text-dark-secondary' : 'text-dark-outline'}`}>
                {count > 0 ? count : ''}
              </span>
              <div className="w-full bg-dark-surface-container-lowest border border-dark-outline-variant/50 rounded-t overflow-hidden flex items-end h-12">
                <div
                  style={{ height: `${heightPercent}%` }}
                  className="w-full bg-gradient-to-t from-dark-secondary-container to-dark-secondary rounded-t transition-all duration-300 group-hover:brightness-110"
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-8 gap-1 sm:gap-1.5 text-center mt-1">
        {[1, 2, 3, 4, 5, 6, 7, '8+'].map(c => (
          <span key={String(c)} className="text-[10px] font-arena-mono tabular-nums text-dark-on-surface-variant">
            {c}
          </span>
        ))}
      </div>
    </div>
  );
};
