import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../utils/apiClient.ts';
import type { GachaCollection, GachaProfile } from '../../types/profile.ts';
import { GachaWorkspace } from './GachaWorkspace';
import { GachaDeckManager } from './GachaDeckManager';

/**
 * #90/#91 Gacha tab. Fetches gacha state once and shares it with both the
 * starter/pack workspace and the mode-aware deck manager, so the two never
 * fetch independently and stay in sync.
 */
export const GachaTab: React.FC = () => {
  const [profile, setProfile] = useState<GachaProfile | null>(null);
  const [collection, setCollection] = useState<GachaCollection | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const state = await api.fetchGachaState();
      setProfile(state.profile);
      setCollection(state.collection);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Gacha state');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="flex flex-col gap-5 max-w-6xl mx-auto w-full min-w-0 pb-[env(safe-area-inset-bottom)]">
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-4 py-2.5 text-xs text-rose-200 break-words"
        >
          {error}
        </div>
      )}
      <GachaWorkspace profile={profile} collection={collection} />
      <GachaDeckManager profile={profile} collection={collection} />
    </div>
  );
};

export default GachaTab;
