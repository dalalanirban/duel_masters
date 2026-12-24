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
  isPackOpenDisabled,
  isStarterPromptVisible,
  MAX_DAILY_PACKS,
  STARTER_DECK_IDS
} from './gachaWorkspaceLogic.ts';

const LABEL_CLASS =
  'block text-[10px] font-cinzel tracking-wider text-slate-400 uppercase mb-1';
const INPUT_CLASS =
  'w-full px-3 py-2 rounded-lg bg-slate-800/70 border border-slate-700/60 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60';

const SET_OPTIONS = (setsData as { id: string; fullName: string }[]).map((s) => ({
  id: s.id,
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
      <div className="flex items-center justify-center h-full text-slate-400 font-cinzel">
        Loading Store…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex items-center justify-center h-full text-slate-400">
        No Gacha profile available.
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] mx-auto p-4 md:p-6 space-y-8">
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-amber-400" />
          <h2 className="font-cinzel text-lg md:text-xl font-black text-white">
            Starter Choice
          </h2>
        </div>

        {isStarterPromptVisible(profile) ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Grant 10 starter packs split across any combination of sets */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-4">
              <p className="text-xs text-slate-400">
                Split your 10 starter packs across any sets you choose. Select how many of
                each set you want.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SET_OPTIONS.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-700/60 bg-slate-800/40 px-3 py-2"
                  >
                    <span className="font-cinzel font-semibold text-sm text-slate-200 truncate">
                      {s.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${s.name} starter packs`}
                        disabled={busy}
                        onClick={() => setSetCount(s.id, multiSelection[s.id] - 1)}
                        className="flex items-center justify-center w-7 h-7 rounded-lg bg-slate-700/70 text-slate-200 hover:bg-amber-500 hover:text-slate-950 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        -
                      </button>
                      <span className="w-6 text-center text-sm font-mono font-bold text-white">
                        {multiSelection[s.id]}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${s.name} starter packs`}
                        disabled={busy || multiSelection[s.id] >= STARTER_PACK_TOTAL}
                        onClick={() => setSetCount(s.id, multiSelection[s.id] + 1)}
                        className="flex items-center justify-center w-7 h-7 rounded-lg bg-slate-700/70 text-slate-200 hover:bg-amber-500 hover:text-slate-950 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700/60 text-xs font-cinzel font-bold text-amber-300">
                  <Package className="w-3.5 h-3.5" />
                  <span>{selectionTotal} / {STARTER_PACK_TOTAL} packs selected</span>
                </div>
                <button
                  type="button"
                  disabled={busy || selectionTotal !== STARTER_PACK_TOTAL}
                  onClick={grantStarterPacks}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 py-2.5 rounded-xl font-cinzel font-bold text-sm bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 hover:shadow-lg hover:shadow-amber-500/20 transition-all disabled:opacity-60"
                >
                  <Package className="w-4 h-4" />
                  Grant 10 starter packs
                </button>
              </div>
            </div>

            {/* Choose one preset starter deck */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-4">
              <p className="text-xs text-slate-400">
                Or start directly with one preset deck.
              </p>
              <div className="space-y-2">
                {STARTER_DECK_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    disabled={busy}
                    onClick={() => grantStarterDeck(id)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-slate-700/60 bg-slate-800/40 text-sm text-slate-200 hover:border-amber-500/60 hover:bg-slate-800 transition-all disabled:opacity-60"
                  >
                    <span className="font-cinzel font-semibold capitalize">
                      {id.replace('preset-', '')}
                    </span>
                    <Gift className="w-4 h-4 text-amber-400" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-700/40 bg-emerald-950/30 p-4 flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
            <p className="text-sm text-emerald-200">
              Your starter bonus has been claimed. Open daily packs below.
            </p>
          </div>
        )}

        {lastResult && !('result' in lastResult) && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
            <p className="text-sm text-slate-300 font-cinzel font-semibold mb-2">Granted</p>
            {('deck' in lastResult && lastResult.deck) && (
              <p className="text-xs text-slate-400">
                Starter deck: {lastResult.deck.name}
              </p>
            )}
            {('packResults' in lastResult && lastResult.packResults) && (
              <p className="text-xs text-slate-400">
                {lastResult.packResults.length} starter pack(s) added to your collection.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Package className="w-5 h-5 text-amber-400" />
            <h2 className="font-cinzel text-lg md:text-xl font-black text-white">
              Daily Pack Opener
            </h2>
          </div>
          {collection && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700/60 text-xs font-cinzel font-bold text-amber-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {Object.values(collection.ownedCards).reduce((a, b) => a + b, 0)} owned
              </span>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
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

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700/60 text-xs font-cinzel font-bold text-amber-300">
                <span>
                  {computeRemainingDailyPacks(profile, today)} of{' '}
                  {MAX_DAILY_PACKS} today
                </span>
              </div>
              <button
                type="button"
                disabled={busy || isPackOpenDisabled(profile, today)}
                onClick={openPack}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-xl font-cinzel font-bold text-sm bg-gradient-to-r from-amber-500 to-yellow-600 text-slate-950 hover:shadow-lg hover:shadow-amber-500/20 transition-all disabled:opacity-60"
              >
                Open Pack
              </button>
            </div>
          </div>

          {isPackOpenDisabled(profile) && (
            <div className="flex items-center gap-2 text-xs text-amber-300 bg-amber-950/30 border border-amber-700/40 rounded-xl px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>You've used your daily packs. Come back tomorrow.</span>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-950/30 border border-red-700/40 rounded-xl px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {pullCards.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400 font-cinzel font-semibold uppercase tracking-wider">
              Pulls
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 xl:grid-cols-10 gap-4">
              {pullCards.map(({ card, quantity }) => (
                <DuelCard
                  key={card?.id}
                  card={card!}
                  compact
                  deckCount={quantity}
                />
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default StoreWorkspace;
