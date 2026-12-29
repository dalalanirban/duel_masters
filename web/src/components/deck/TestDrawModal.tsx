import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { CardDefinition, DeckItem } from '../../types/card';
import { DuelCard } from '../card/DuelCard';
import { X, RefreshCw, Plus, Shield, Eye } from 'lucide-react';

interface Props {
  items: DeckItem[];
  isOpen: boolean;
  onClose: () => void;
}

export const TestDrawModal: React.FC<Props> = ({ items, isOpen, onClose }) => {
  const [shields, setShields] = useState<{ card: CardDefinition; revealed: boolean }[]>([]);
  const [hand, setHand] = useState<CardDefinition[]>([]);
  const [remainingDeck, setRemainingDeck] = useState<CardDefinition[]>([]);
  const [turnCount, setTurnCount] = useState(1);

  // Shuffle & deal 5 shields, 5 hand cards
  const dealNewGame = useCallback(() => {
    // Expand DeckItems into 40 cards
    const pool: CardDefinition[] = [];
    items.forEach(({ card, count }) => {
      for (let i = 0; i < count; i++) {
        pool.push(card);
      }
    });

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    // 5 shields
    const initialShields = pool.slice(0, 5).map(card => ({ card, revealed: false }));
    // 5 hand cards
    const initialHand = pool.slice(5, 10);
    // Remaining deck
    const rest = pool.slice(10);

    setShields(initialShields);
    setHand(initialHand);
    setRemainingDeck(rest);
    setTurnCount(1);
  }, [items]);

  useEffect(() => {
    if (isOpen) {
      dealNewGame();
    }
  }, [isOpen, dealNewGame]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const toggleShield = (index: number) => {
    setShields(prev =>
      prev.map((s, i) => (i === index ? { ...s, revealed: !s.revealed } : s))
    );
  };

  const drawCard = () => {
    if (remainingDeck.length === 0) return;
    const nextCard = remainingDeck[0];
    setHand(prev => [...prev, nextCard]);
    setRemainingDeck(prev => prev.slice(1));
    setTurnCount(prev => prev + 1);
  };

  const totalCardsInDeck = items.reduce((acc, curr) => acc + curr.count, 0);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="relative flex flex-col max-w-5xl w-full max-h-[90vh] bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl p-6 shadow-2xl overflow-y-auto custom-scrollbar"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-dark-outline-variant/70 pb-4 mb-4">
          <div>
            <h3 className="text-xl font-display font-bold text-dark-on-surface flex items-center gap-2 tracking-tight">
              <Shield className="w-5 h-5 text-dark-secondary" />
              Opening Hand & Shield Test Simulator
            </h3>
            <p className="text-xs font-body text-dark-on-surface-variant">
              Simulates real duel start: 5 face-down Shields, 5 Starting Hand cards (<span className="font-arena-mono tabular-nums">{remainingDeck.length}</span> remaining in deck).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={dealNewGame}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/70 text-xs font-body font-semibold text-dark-on-surface transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Re-deal / Shuffle
            </button>

            <button
              onClick={drawCard}
              disabled={remainingDeck.length === 0}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-dark-primary hover:brightness-110 text-dark-on-primary text-xs font-body font-bold transition-all disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <Plus className="w-3.5 h-3.5" /> Turn <span className="font-arena-mono tabular-nums">{turnCount}</span> Draw
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close test draw simulator"
              className="p-1.5 rounded-full bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant/60 text-dark-on-surface-variant hover:text-dark-on-surface transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {totalCardsInDeck < 40 && (
          <div className="p-3 mb-4 rounded-lg bg-dark-secondary-container/25 border border-dark-secondary/45 text-xs font-body text-dark-on-secondary-container">
            Note: Your active deck has <span className="font-arena-mono tabular-nums">{totalCardsInDeck}</span> cards (40 cards required for official rules). Test results may vary.
          </div>
        )}

        {/* 1. Shield Zone (5 cards) */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-body font-bold uppercase tracking-wider text-dark-secondary flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5" /> Shield Zone (5 Shields)
            </h4>
            <span className="text-[11px] font-body text-dark-on-surface-variant">Click a shield to peek/break</span>
          </div>

          <div className="grid grid-cols-5 gap-3">
            {shields.map((s, index) => (
              <div
                key={index}
                onClick={() => toggleShield(index)}
                className="relative cursor-pointer group"
              >
                {s.revealed ? (
                  <div className="transform scale-95 origin-top">
                    <DuelCard card={s.card} compact={true} />
                  </div>
                ) : (
                  <div className="w-full h-44 rounded-xl border-2 border-dark-secondary/50 bg-gradient-to-br from-dark-secondary-container/40 via-dark-surface-container-lowest to-dark-secondary-container/20 shadow-lg flex flex-col items-center justify-center p-3 text-center transition-transform hover:scale-105">
                    <div className="w-10 h-10 rounded-full border border-dark-secondary/60 bg-dark-secondary-container/25 flex items-center justify-center mb-2">
                      <Shield className="w-5 h-5 text-dark-secondary" />
                    </div>
                    <span className="font-display font-bold text-xs text-dark-on-secondary-container">
                      Shield #<span className="font-arena-mono tabular-nums">{index + 1}</span>
                    </span>
                    <span className="text-[10px] font-body text-dark-on-surface-variant mt-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Eye className="w-3 h-3" /> Click to peek
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 2. Hand (5+ cards) */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-body font-bold uppercase tracking-wider text-dark-primary">
              Player Hand (<span className="font-arena-mono tabular-nums">{hand.length}</span> Cards)
            </h4>
            <span className="text-[11px] text-dark-on-surface-variant font-arena-mono tabular-nums">
              Mana costs: {hand.map(c => c.manaCost).sort((a,b)=>a-b).join(', ')}
            </span>
          </div>

          <div className="flex flex-wrap gap-3">
            {hand.map((card, i) => (
              <div key={i} className="transform hover:-translate-y-2 transition-transform">
                <DuelCard card={card} compact={true} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
