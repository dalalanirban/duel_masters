import React from 'react';
import { CardDefinition } from '../../types/card';
import { GachaProfile, GachaCollection } from '../../types/profile';
import { useModeAwareDeckBuilder } from '../../hooks/useModeAwareDeckBuilder';
import { DeckPanel } from '../deck/DeckPanel';
import { Sparkles } from 'lucide-react';

const LABEL_CLASS =
  'block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1';

interface Props {
  profile: GachaProfile | null;
  collection: GachaCollection | null;
}

/**
 * #91 mode-aware deck manager. Renders two independent, mode-scoped builders:
 *
 * - a **Gacha builder** gated on `collection.ownedCards` (adds disabled for
 *   cards not owned), and
 * - a **Standard builder** with the full catalogue.
 *
 * Each builder owns its own `useModeAwareDeckBuilder` instance, so the two
 * never fight over the shared localStorage mode key and never mix or overwrite
 * decks across modes.
 */
export const GachaDeckManager: React.FC<Props> = ({ collection }) => {
  const ownedCards = collection?.ownedCards ?? {};

  const gacha = useModeAwareDeckBuilder('GACHA', ownedCards);
  const standard = useModeAwareDeckBuilder('STANDARD', {});

  const renderPanel = (
    title: string,
    subtitle: string,
    builder: ReturnType<typeof useModeAwareDeckBuilder>,
    accentClass: string
  ) => (
    <section className="flex flex-col min-w-0 flex-1 font-body">
      <div className="flex items-start gap-2 mb-2 min-w-0">
        <Sparkles className={`w-4 h-4 shrink-0 mt-0.5 ${accentClass}`} />
        <div className="min-w-0">
          <h3 className="font-display font-bold text-sm text-dark-on-surface">{title}</h3>
          <p className="text-[11px] text-dark-outline tabular-nums break-words">{subtitle}</p>
        </div>
      </div>
      <DeckPanel
        items={builder.activeDeck.items}
        deckId={builder.activeDeck.id}
        deckName={builder.activeDeck.name}
        totalCards={builder.totalCards}
        deckStatus={builder.deckStatus}
        overLimitCards={builder.deckLegality.overLimitCards}
        savedDecks={builder.savedDecks}
        presetDecks={builder.activeMode === 'STANDARD' ? [] : undefined}
        onIncrement={builder.addCard}
        onDecrement={builder.removeCard}
        onRemoveAll={builder.removeAllOfCard}
        onClear={builder.clearDeck}
        onCreateBlank={builder.createBlankDeck}
        onLoadDeck={builder.loadDeck}
        onDeleteDeck={builder.deleteDeck}
        onSaveClick={() => builder.saveDeck(builder.activeDeck.name)}
        onRename={builder.setDeckName}
        onInspect={builder.addCard}
        onExportText={builder.exportAsText}
        canAddCard={builder.canAddCard}
      />
    </section>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start min-w-0 px-0 sm:px-2 md:px-6 pb-4">
      {renderPanel(
        'Gacha Decks',
        `Owned: ${Object.keys(ownedCards).filter((id) => ownedCards[id] > 0).length} cards — adds gated to your collection`,
        gacha,
        'text-dark-secondary'
      )}
      {renderPanel(
        'Standard Decks',
        'Full catalogue — add any card',
        standard,
        'text-dark-primary'
      )}
    </div>
  );
};

export default GachaDeckManager;
export { LABEL_CLASS };
export type { CardDefinition };
