import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Gift, Sparkles, AlertCircle } from 'lucide-react';
import { api } from '../../utils/apiClient.ts';
import type {
  GachaCollection,
  GachaProfile,
  PackOpenResponse,
  StarterClaimResponse
} from '../../types/profile.ts';
import type { CardDefinition } from '../../types/card.ts';
import type { Deck } from '../../types/card';
import { getRegisteredCardById } from '../../data/cardCatalogCore.ts';
import { persistClaimedStarterDeck } from '../../utils/deckStorage.ts';
import setsData from '../../data/sets.json';
import { DuelCard } from '../card/DuelCard.tsx';
import {
  computePullCounts,
  computeRemainingDailyPacks,
  getStarterDeckLabel,
  isPackOpenDisabled,
  isStarterPromptVisible,
  MAX_DAILY_PACKS,
  STARTER_DECK_IDS
} from './gachaWorkspaceLogic.ts';

const LABEL_CLASS =
  'block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1';
const INPUT_CLASS =
  'w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70';

const SET_OPTIONS = (setsData as { id: string; code: string; name: string; fullName: string }[]).map((s) => ({
  id: s.id,
  code: s.code,
  shortName: s.name,
  name: s.fullName
}));

/** Total starter packs a player may split across sets when claiming the bonus. */
export const STARTER_PACK_TOTAL = 10;

interface MultiSetSelection {
  [setId: string]: number;
}

export const StoreWorkspace: React.FC<{ profile?: GachaProfile | null; collection?: GachaCollection | null }> = ({
  profile: profileProp,
  collection: collectionProp
}) => {
  const [profile, setProfile] = useState<GachaProfile | null>(profileProp ?? null);
  const [collection, setCollection] = useState<GachaCollection | null>(collectionProp ?? null);
  const [loading, setLoading] = useState(!(profileProp && collectionProp));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [multiSelection, setMultiSelection] = useState<MultiSetSelection>(() => {
    const init: MultiSetSelection = {};
    SET_OPTIONS.forEach((s) => { init[s.id] = 0; });
    return init;
  });
  const [packSetId, setPackSetId] = useState<string>(SET_OPTIONS[0]?.id ?? 'DM-01');
  const [lastResult, setLastResult] = useState<StarterClaimResponse | PackOpenResponse | null>(
    null
  );

  const [today] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const refresh = useCallback(async () => {
    // If a parent supplied shared state, adopt it instead of double-fetching.
    if (profileProp && collectionProp) {
      setProfile(profileProp);
      setCollection(collectionProp);
      setError(null);
      setLoading(false);
      return;
    }
    try {
      const state = await api.fetchGachaState();
      setProfile(state.profile);
      setCollection(state.collection);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Gacha state');
    } finally {
      setLoading(false);
    }
  }, [profileProp, collectionProp]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectionTotal = useMemo(
    () => Object.values(multiSelection).reduce((sum, count) => sum + count, 0),
    [multiSelection]
  );

  const grantStarterPacks = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.claimStarterMultiSetPacks(multiSelection);
      setProfile(res.profile);
      setCollection(res.collection);
      setLastResult(res);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to claim starter bonus');
    } finally {
      setBusy(false);
    }
  }, [multiSelection, refresh]);

  const grantStarterDeck = useCallback(async (deckId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.claimStarterBonus({ kind: 'DECK', deckId });
      setProfile(res.profile);
      setCollection(res.collection);
      setLastResult(res);
      if (res.deck) {
        // Persist the claimed one-time starter deck so the Gacha deck explorer
        // can surface it in a separate "Claimed Starter Deck" section.
        const claimedDeck: Deck = {
          id: res.deck.id,
          name: res.deck.name,
          items: res.deck.items.map((i) => ({
            card: getRegisteredCardById(i.cardId) as CardDefinition,
            count: i.count
          })),
          mode: 'GACHA',
          updatedAt: Number(res.deck.updatedAt) || Date.now()
        };
        persistClaimedStarterDeck(claimedDeck);
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to claim starter deck');
    } finally {
      setBusy(false);
    }
  }, []);

  const setSetCount = useCallback((setId: string, count: number) => {
    setMultiSelection((prev) => ({ ...prev, [setId]: Math.max(0, count) }));
  }, []);

  const openPack = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.openDailyPack(packSetId);
      // PackOpenResponse exposes `collection` but no `profile`; apply what exists.
      setCollection(res.collection);
      setLastResult(res);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to open pack');
    } finally {
      setBusy(false);
    }
  }, [packSetId, refresh]);

  const pullCards = useMemo(() => {
    const res = lastResult as PackOpenResponse | null;
    if (!res?.result) return [];
    return computePullCounts(res.result).map(({ cardId, quantity }) => ({
      card: getRegisteredCardById(cardId) as CardDefinition | undefined,
      quantity
    }));
  }, [lastResult]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 px-4 text-center text-dark-on-surface-variant font-display font-semibold">
        Loading Store…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex items-center justify-center py-12 px-4 text-center text-dark-on-surface-variant font-body">
        No Gacha profile available.
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] w-full min-w-0 mx-auto p-0 sm:p-2 md:p-6 space-y-6 sm:space-y-8 font-body overflow-x-clip">
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-dark-secondary shrink-0" />
          <h2 className="font-display text-lg md:text-xl font-bold text-dark-on-surface">
            Starter Choice
          </h2>
        </div>

        {isStarterPromptVisible(profile) ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
            {/* Grant 10 starter packs split across any combination of sets */}
            <div className="rounded-2xl border border-dark-outline-variant bg-dark-surface-container-low p-4 sm:p-5 space-y-4 min-w-0">
              <p className="text-xs text-dark-on-surface-variant">
                Split your 10 starter packs across any sets you choose. Select how many of
                each set you want.
              </p>
              <div className="space-y-2">
                {SET_OPTIONS.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 rounded-lg border border-dark-outline-variant/60 bg-dark-surface-container-lowest px-3 py-2.5 sm:py-2"
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-dark-surface-container-high border border-dark-outline-variant/60 font-arena-mono text-[10px] font-semibold text-dark-secondary tabular-nums mt-0.5 sm:mt-0">
                        {s.code}
                      </span>
                      <span className="font-display font-semibold text-sm text-dark-on-surface leading-snug break-words min-w-0">
                        {s.shortName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                      <button
                        type="button"
                        aria-label={`Decrease ${s.name} starter packs`}
                        disabled={busy || multiSelection[s.id] <= 0}
                        onClick={() => setSetCount(s.id, multiSelection[s.id] - 1)}
                        className="flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-dark-surface-container-high text-dark-on-surface hover:bg-dark-primary hover:text-dark-on-primary transition-all disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                      >
                        -
                      </button>
                      <span className="w-7 sm:w-6 text-center text-sm font-arena-mono font-bold text-dark-on-surface tabular-nums">
                        {multiSelection[s.id]}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${s.name} starter packs`}
                        disabled={busy || multiSelection[s.id] >= STARTER_PACK_TOTAL}
                        onClick={() => setSetCount(s.id, multiSelection[s.id] + 1)}
                        className="flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-dark-surface-container-high text-dark-on-surface hover:bg-dark-primary hover:text-dark-on-primary transition-all disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-3">
                <div className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-dark-secondary-container/25 border border-dark-secondary/45 text-xs font-arena-mono font-bold text-dark-secondary tabular-nums whitespace-nowrap">
                  <Package className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectionTotal} / {STARTER_PACK_TOTAL} packs selected</span>
                </div>
                <button
                  type="button"
                  disabled={busy || selectionTotal !== STARTER_PACK_TOTAL}
                  onClick={grantStarterPacks}
                  className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-display font-bold text-sm bg-dark-secondary text-dark-on-secondary hover:brightness-110 shadow-md transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  <Package className="w-4 h-4 shrink-0" />
                  Grant 10 starter packs
                </button>
              </div>
            </div>

            {/* Choose one preset starter deck */}
            <div className="rounded-2xl border border-dark-outline-variant bg-dark-surface-container-low p-4 sm:p-5 space-y-4 min-w-0">
              <p className="text-xs text-dark-on-surface-variant">
                Or start directly with one preset deck.
              </p>
              <div className="space-y-2">
                {STARTER_DECK_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    disabled={busy}
                    onClick={() => grantStarterDeck(id)}
                    className="w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2.5 sm:py-2 rounded-lg border border-dark-outline-variant/60 bg-dark-surface-container-lowest text-sm text-dark-on-surface hover:border-dark-primary/60 hover:bg-dark-surface-container-high transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                  >
                    <span className="font-display font-semibold text-left leading-snug break-words min-w-0">
                      {getStarterDeckLabel(id)}
                    </span>
                    <Gift className="w-4 h-4 text-dark-secondary shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/30 p-4 flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
            <p className="text-sm text-emerald-200">
              Your starter bonus has been claimed. Open daily packs below.
            </p>
          </div>
        )}

        {lastResult && !('result' in lastResult) && (
          <div className="rounded-2xl border border-dark-outline-variant bg-dark-surface-container-low p-4">
            <p className="text-sm text-dark-on-surface font-display font-semibold mb-2">Granted</p>
            {('deck' in lastResult && lastResult.deck) && (
              <p className="text-xs text-dark-on-surface-variant">
                Starter deck: {lastResult.deck.name}
              </p>
            )}
            {('packResults' in lastResult && lastResult.packResults) && (
              <p className="text-xs text-dark-on-surface-variant">
                <span className="font-arena-mono tabular-nums">{lastResult.packResults.length}</span> starter pack(s) added to your collection.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <Package className="w-5 h-5 text-dark-secondary shrink-0" />
            <h2 className="font-display text-lg md:text-xl font-bold text-dark-on-surface">
              Daily Pack Opener
            </h2>
          </div>
          {collection && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-dark-secondary-container/25 border border-dark-secondary/45 text-xs font-arena-mono font-bold text-dark-secondary tabular-nums whitespace-nowrap shrink-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {Object.values(collection.ownedCards).reduce((a, b) => a + b, 0)} owned
              </span>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-dark-outline-variant bg-dark-surface-container-low p-4 sm:p-5 space-y-4 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div className="min-w-0">
              <label className={LABEL_CLASS}>Set to open</label>
              <select
                aria-label="Daily pack set"
                className={INPUT_CLASS}
                value={packSetId}
                onChange={(e) => setPackSetId(e.target.value)}
              >
                {SET_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 sm:gap-3">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-dark-secondary-container/25 border border-dark-secondary/45 text-xs font-arena-mono font-bold text-dark-secondary tabular-nums whitespace-nowrap shrink-0">
                <span>
                  {computeRemainingDailyPacks(profile, today)} of{' '}
                  {MAX_DAILY_PACKS} today
                </span>
              </div>
              <button
                type="button"
                disabled={busy || isPackOpenDisabled(profile, today)}
                onClick={openPack}
                className="min-h-[44px] sm:min-h-[40px] flex items-center justify-center gap-2 px-5 py-2.5 sm:py-2 rounded-xl font-display font-bold text-sm bg-dark-secondary text-dark-on-secondary hover:brightness-110 shadow-md transition-all disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                Open Pack
              </button>
            </div>
          </div>

          {isPackOpenDisabled(profile) && (
            <div className="flex items-center gap-2 text-xs text-dark-tertiary bg-dark-tertiary-container/25 border border-dark-tertiary/45 rounded-xl px-3 py-2 break-words">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>You've used your daily packs. Come back tomorrow.</span>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 text-xs text-dark-error bg-dark-error-container/35 border border-dark-error/45 rounded-xl px-3 py-2 break-words">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {pullCards.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs text-dark-on-surface-variant font-display font-semibold uppercase tracking-wider">
              Pulls
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 xl:grid-cols-10 gap-3 sm:gap-4">
              {pullCards
                .filter((entry): entry is { card: CardDefinition; quantity: number } => Boolean(entry.card))
                .map(({ card, quantity }) => (
                  <div
                    key={card.id}
                    className="min-w-0 flex justify-center [&>*]:!w-full [&>*]:max-w-[9rem]"
                  >
                    <DuelCard
                      card={card}
                      compact
                      deckCount={quantity}
                    />
                  </div>
                ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default StoreWorkspace;
