import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle, AlertCircle } from 'lucide-react';
import type { Deck, CardDefinition } from '../../types/card';
import type { DeckInput, DeckSizeRule, Player, PvpRoomDto } from '../../types/profile';
import { api } from '../../utils/apiClient';
import { buildDeckInput, validateDeck } from './pvpLobbyLogic';
import { NetworkedDuelArena } from './NetworkedDuelArena';
import { useAuth } from '../../hooks/useAuth';

export interface PvpLobbyProps {
  savedDecks: Deck[];
  presetDecks: Deck[];
  cardMap: Map<string, CardDefinition>;
  isMatchActive: boolean;
  onLeave: () => void;
}

function pickDefaultDeck(savedDecks: Deck[], presetDecks: Deck[]): Deck | null {
  return savedDecks[0] ?? presetDecks[0] ?? null;
}

function buildOpponentDeck(input: DeckInput | null): Deck {
  return {
    id: 'opponent',
    name: input?.name ?? 'Opponent',
    items: [],
    updatedAt: 0,
  };
}

function RoomStatus({
  user,
  room,
  canAct,
  onCreate,
  onReady,
  onLeave,
}: {
  user: Player | null;
  room: PvpRoomDto | null;
  canAct: boolean;
  onCreate: () => void;
  onReady: () => void;
  onLeave: () => void;
}): React.ReactElement {
  if (!room) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
        <p className="text-sm text-slate-400">
          Host a match to begin, or join an open one below.
        </p>
        <button
          type="button"
          onClick={onCreate}
          disabled={!canAct}
          className={`rounded-md px-4 py-1.5 text-xs font-bold transition-colors ${
            canAct
              ? 'bg-violet-600 text-white hover:bg-violet-500'
              : 'cursor-not-allowed bg-slate-800 text-slate-500'
          }`}
        >
          Host Match
        </button>
      </div>
    );
  }

  const myReady =
    user?.id === room.hostId ? room.hostReady : room.challengerReady;
  const opponentReady =
    user?.id === room.hostId ? room.challengerReady : room.hostReady;

  return (
    <div className="gap-3 space-y-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-cinzel font-bold text-slate-300">
            Match {room.code}
          </span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
            {room.status}
          </span>
        </div>
        <button type="button" onClick={onLeave} className="text-xs text-slate-400 hover:text-rose-400">
          Leave
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Pill label="You" ready={Boolean(myReady)} />
        <Pill label="Opponent" ready={Boolean(opponentReady)} />
      </div>

      {!myReady && canAct && (
        <button type="button" onClick={onReady} className="w-full rounded-md bg-violet-600 py-2 text-xs font-bold text-white hover:bg-violet-500">
          Read Up
        </button>
      )}
      {myReady && !opponentReady && (
        <p className="text-center text-xs text-amber-300">Waiting for your opponent to read up…</p>
      )}
      {myReady && opponentReady && (
        <p className="text-center text-xs text-emerald-400">Both players ready — match starting…</p>
      )}
    </div>
  );
}

function Pill({ label, ready }: { label: string; ready: boolean }): React.ReactElement {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-1.5">
      <CheckCircle className={`w-4 h-4 ${ready ? 'text-emerald-400' : 'text-slate-500'}`} />
      <span className="text-xs font-semibold text-slate-300">{label}</span>
      <span className="ml-auto text-[10px] font-bold uppercase text-slate-400">
        {ready ? 'Ready' : 'Waiting'}
      </span>
    </div>
  );
}

function StatusMessage({ validation }: { validation: { isValid: boolean; reason?: string } }): React.ReactElement {
  if (validation.isValid) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-3 py-2">
        <CheckCircle className="w-4 h-4 text-emerald-400" />
        <span className="text-xs font-medium text-emerald-300">
          {validation.reason ?? 'Deck is valid.'}
        </span>
      </div>
    );
  }
  return (
    <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2">
      <AlertCircle className="w-4 h-4 text-rose-400" />
      <span className="text-xs font-medium text-rose-300">
        {validation.reason ?? 'Deck is not valid.'}
      </span>
    </div>
  );
}

function OpenRoomsList({
  rooms,
  onJoin,
}: {
  rooms: PvpRoomDto[];
  onJoin: (code: string) => void;
}): React.ReactElement {
  if (rooms.length === 0) {
    return (
      <div className="space-y-2 rounded-lg border border-slate-800/80 bg-slate-900/40 p-4">
        <p className="text-xs font-semibold uppercase text-slate-400">Open Matches</p>
        <p className="text-sm text-slate-500">No open matches yet. Host one to begin.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-slate-800/80 bg-slate-900/40 p-4">
      <p className="text-xs font-semibold uppercase text-slate-400">Open Matches</p>
      <ul className="divide-y divide-slate-800/80">
        {rooms.map((room) => (
          <li key={room.code} className="flex items-center justify-between py-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-cinzel font-bold text-slate-300">
                {room.code}
              </span>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                {room.status}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onJoin(room.code)}
              className="rounded-md bg-violet-600 px-3 py-1 text-xs font-bold text-white hover:bg-violet-500"
            >
              Join
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PvpLobby({
  savedDecks,
  presetDecks,
  isMatchActive,
  onLeave,
}: PvpLobbyProps): React.ReactElement {
  const { user } = useAuth();
  const [myDeck, setMyDeck] = useState<Deck | null>(() =>
    pickDefaultDeck(savedDecks, presetDecks)
  );
  const [rule, setRule] = useState<DeckSizeRule>('EXACT_40');
  const [rainbow, setRainbow] = useState(false);
  const [rooms, setRooms] = useState<PvpRoomDto[]>([]);
  const [room, setRoom] = useState<PvpRoomDto | null>(null);
  const [inBattle, setInBattle] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isHost = user?.id === room?.hostId;

  const validation = useMemo(() => {
    if (!myDeck) return { isValid: false, reason: 'Choose a deck to play.' };
    return validateDeck(myDeck, rule, rainbow);
  }, [myDeck, rule, rainbow]);

  const canCreate = Boolean(myDeck) && validation.isValid && !inBattle;

  useEffect(() => {
    if (!isMatchActive) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await api.openRooms();
        if (!cancelled) setRooms(res.rooms ?? []);
      } catch {
        /* transient network errors are ignored */
      }
    };
    void refresh();
    const handle = setInterval(refresh, 3000);
    return () => {
      cancelled = true;
      clearInterval(handle);
    };
  }, [isMatchActive]);

  const handleCreate = useCallback(async () => {
    if (!myDeck || !validation.isValid) return;
    setError(null);
    try {
      const created = await api.createRoom({
        deck: buildDeckInput(myDeck),
        deckSizeRule: rule,
        allowRainbow: rainbow,
      });
      setRoom(created);
    } catch (err) {
      setError('Failed to create a room. Please try again.');
    }
  }, [myDeck, validation, rule, rainbow]);

  const handleJoin = useCallback(async (code: string) => {
    if (!myDeck || !validation.isValid) return;
    setError(null);
    try {
      const joined = await api.joinRoom(code, { deck: buildDeckInput(myDeck) });
      setRoom(joined);
    } catch (err) {
      setError('Failed to join that room. It may be full or closed.');
    }
  }, [myDeck, validation]);

  const handleReady = useCallback(async () => {
    if (!room) return;
    try {
      const updated = await api.readyRoom(room.code);
      setRoom(updated);
      if (updated.hostReady) setInBattle(true);
    } catch (err) {
      setError('Ready signal was not acknowledged.');
    }
  }, [room]);

  const handleLeave = useCallback(() => {
    setRoom(null);
    setInBattle(false);
    onLeave();
  }, [onLeave]);

  if (inBattle && myDeck) {
    const opponentInput = isHost
      ? room?.challengerDeck ?? null
      : room?.hostDeck ?? null;
    return (
      <NetworkedDuelArena
        code={room!.code}
        playerDeck={myDeck}
        opponentDeck={opponentInput ? buildOpponentDeck(opponentInput) : myDeck}
        onLeave={handleLeave}
      />
    );
  }

  return (
    <div className="h-full w-full space-y-6 overflow-y-auto bg-[#070b14] p-6 text-slate-100">
      <header className="space-y-1">
        <h1 className="font-cinzel font-extrabold text-lg tracking-wider text-white">
          BATTLE PLAYER
        </h1>
        <p className="text-sm text-slate-400">
          Select your deck and rules, then join or host a match.
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5">
          <DeckPicker
            value={myDeck}
            onChange={setMyDeck}
            savedDcks={savedDecks}
            presetDcks={presetDecks}
            rule={rule}
            onChangeRule={setRule}
            rainbow={rainbow}
            onChangeRainbow={setRainbow}
          />
          <StatusMessage validation={validation} />
        </section>

        <section className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-4">
          <OpenRoomsList rooms={rooms} onJoin={handleJoin} />
        </section>
      </div>

      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
        <RoomStatus
          user={user}
          room={room}
          canAct={canCreate}
          onCreate={handleCreate}
          onReady={handleReady}
          onLeave={handleLeave}
        />
      </section>

      {error && (
        <p className="mt-4 text-center text-sm text-rose-400">{error}</p>
      )}
    </div>
  );
}

function DeckPicker({
  value,
  onChange,
  savedDcks,
  presetDcks,
  rule,
  onChangeRule,
  rainbow,
  onChangeRainbow,
}: {
  value: Deck | null;
  onChange: (deck: Deck) => void;
  savedDcks: Deck[];
  presetDcks: Deck[];
  rule: DeckSizeRule;
  onChangeRule: (r: DeckSizeRule) => void;
  rainbow: boolean;
  onChangeRainbow: (v: boolean) => void;
}): React.ReactElement {
  const options = [...savedDcks, ...presetDcks];
  const rules: DeckSizeRule[] = ['EXACT_40', 'RANGE_40_60'];
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-400">
          Active Deck
        </label>
        <select
          value={value?.id ?? ''}
          onChange={(e) => {
            const found = options.find((d) => d.id === e.target.value);
            if (found) onChange(found);
          }}
          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
        >
          <option value="">Pick a deck…</option>
          {options.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-400">
          Rule
        </label>
        <div className="flex gap-2">
          {rules.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeRule(r)}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                rule === r
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {r === 'EXACT_40' ? 'Exact 40' : '40–60'}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs font-semibold text-slate-400">
        <input
          type="checkbox"
          checked={rainbow}
          onChange={(e) => onChangeRainbow(e.target.checked)}
          className="rounded bg-slate-950 border border-slate-700"
        />
        Allow rainbow
      </label>
    </div>
  );
}
