# Match History Tab — Design Doc

**Date:** 2026-11-30
**Scope:** Small change (new tab)

## Intent

Add a third tab to the web app alongside *Card Explorer & Deck Builder* and
*Duel Battle Arena* that records and displays the player's past duels, so they
can review results, rematch a previous opponent, and clean up old entries.

## Goals

- Persist every finished duel (a `winner` was set) to `localStorage`.
- Show a scrollable, filterable list of past matches in a new tab.
- Let the player **rematch** the same opponent deck or **delete** an entry.
- Keep the UI/UX visually consistent with the existing tabs (same header nav,
  card styling, `font-cinzel` headings, slate/amber palette).

## Non-goals

- Online/networked match history (local `localStorage` only).
- Match replay / move-by-move playback.
- Per-match detailed logs (the existing Duel Log rail already covers that live).

## Anti-goals

- Do not break the existing two tabs or the Duel arena's existing state flow.
- Do not store raw `GameState` (too large); store a compact summary only.

## Constraints

- Storage: `localStorage`, mirroring `utils/deckStorage.ts` (same safe-load
  pattern, same `dm_*_v1` key convention).
- Match records must be compact (no full `GameState`).
- The Duel arena must record the match the moment `state.winner` becomes set.
- New tab must be lazy-loaded like the other two (`React.lazy`), with its own
  loading skeleton.

## Approages considered

1. **localStorage match store + new tab (chosen)** — mirrors the existing deck
   storage exactly; zero new dependencies; fits the lazy-tab architecture.
2. In-memory-only history — simpler but lost on reload; rejected (history is
   pointless without persistence).
3. IndexedDB store — more capacity but heavier; unnecessary for a local list of
   summaries; rejected.

## Decided details

- **Record fields:** `id`, `timestamp` (ms), `result` (`win` | `loss`),
  `playerDeckName`, `opponentDeckName`, `turns`, `playerShieldsLeft`,
  `opponentShieldsLeft`.
- **Storage key:** `dm_match_history_v1`.
- **Record on:** `state.winner !== null` in `DuelArena.tsx` (via a `useEffect`),
  using the current `selectedPlayerDeck` / `selectedOpponentDeck` names.
- **Hook:** `useMatchHistory()` in `hooks/useMatchHistory.ts` — loads records,
  `recordMatch()`, `deleteMatch()`.
- **Component:** `components/match/MatchHistory.tsx` — list with a filter bar
  (All / Wins / Losses, plus optional deck filter), per-entry Rematch + Delete
  buttons, empty state, and a clear-all action.
- **Rematch:** returns to the Duel arena with the same opponent deck selected
  (reuse `handleSelectOpponentDeck`-style reset).
- **Tab wiring in `App.tsx`:** add `'matchHistory'` to `ActiveTab`, a nav button
  (icon + label), lazy load the component, and render it in the workspace.
- **Max records:** cap at 200 (drop oldest) to bound storage growth.

## What's left to the builder

- Exact filter-bar layout and icon choices (match existing `lucide-react` usage).
- Whether the match tab shows a running win/loss tally in its header.
