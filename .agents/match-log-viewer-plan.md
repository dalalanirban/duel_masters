# Match Log Viewer (Issue #62)

Goal: Match History should allow viewing the play-by-play log of a particular match.

## Plan
1. Extend `MatchRecord` with optional `log?: string[]` (the play-by-play action log).
2. Cap stored log lines (`MAX_MATCH_LOG_LINES`) and capture `actionLog` in `buildMatchRecord`.
3. Pass `state.actionLog` from `DuelArena` into `buildMatchRecord`.
4. Add `MatchLogViewer` modal that renders a match's log with the same severity styling as the live Duel Log.
5. Add a "View Log" button per match in `MatchHistory` (hidden when a match has no log).
6. Tests: factory (log capture + cap), storage round-trip with log, MatchLogViewer render.
7. Verify: run web test sweep + type-check/build.
