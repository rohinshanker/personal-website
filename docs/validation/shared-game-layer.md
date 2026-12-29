# Shared Game Layer

- Purpose: Keep compatible game mechanics in small shared helpers while preserving each game's policies.
- Scope: Home games, utility and window contracts, Game Stats hooks, the verified-session adapter, and Solitaire rendering.
- Last verified: 2026-12-29

## Ownership

`homeUtil` owns `readJsonStorage`, `writeJsonStorage`, `removeStorage`,
`flashBanner`, `isPageActive`, and `createProgressLoader`. Storage callers pass
`() => localStorage` so blocked property access is caught inside the helper.
Reads return the supplied fallback; writes and removes return success booleans.
Game-specific normalization and Sudoku's cross-tab completion claims stay with
their owners. Banner restarts replace the previous listener and ignore bubbled
animation events from descendants.

The progress loader owns scheduling and cancellation. Games supply their
progress curve, cap, duration, readiness, continuation and UI callbacks. Snake
keeps its randomized 1–4 second duration and 96% intermediate cap. Sudoku enables Play when the issued or local puzzle is ready. Successful completion reaches 100%; cancellation or restart must
invalidate every old callback, including reentrant callbacks.

`homeWindows.registerActiveWindowKeyHandler(appId, handler)` dispatches in
registration order only when the page is active and the matching window is
visible and active. An already-prevented event is ignored; handling or preventing
an event stops further handlers. Games keep their modifier, composition, repeat,
editable-target and gameplay guards. Sudoku's grid-local handlers and Solitaire's
button-local keyboard handling remain separate.

Minesweeper and Sudoku keep distinct stopwatch implementations. Minesweeper
counts real elapsed time through hidden tabs and sleep, settles before a win,
and resets on close. Snake and Sudoku retain their pause policies.

## Statistics hooks

`homeGameStats.createGameStatsHooks(game, stateOrGetter)` owns the mutable
`statsSession` string. `dropSession()` detaches the abandoned attempt;
`recordEvent(payload, options)` clears the attempt's key and claims its proof
synchronously before any profile-selection wait. The shared Game Stats map
retains at most one reusable slot per game. Submitted or queued results never
share that slot with a new attempt. `ensureSession(config)` is the legacy
(`resultProtocol` 1) path; verified game controllers call `issueGame`
instead — see [leaderboard-result-verification.md](leaderboard-result-verification.md).

Use a state getter when a controller replaces its state object; Sudoku must use
`() => sudokuState`. The hooks resolve the getter for every operation. Game
controllers still own eligibility, metrics, completion latches, presentation
suppression, and activity notifications. See [game-stats-backend.md](game-stats-backend.md)
for session limits and expiry, and [game-stats-refresh-control.md](game-stats-refresh-control.md)
for exact feedback.

### Verified-session adapter

For result protocol 2, each hook factory also
lazily builds one `createGameSession` adapter
(`scripts/home/games/session.js`), exposed on the same frozen hooks object:

- `issueGame(config, {firstCell}={})` — requests a new issued game (`POST
  /sessions`), detaching any prior attempt first. Returns the normalized
  descriptor (or rejects); a new board always needs a new issuance.
- `recordInput(action)` — appends one replay action (`{op, ...}`, no `seq`;
  the adapter assigns it). Buffers inputs made before the server has
  acknowledged `"running"` timing and flushes them in order once it has.
- `pauseGame()` / `resumeGame()` — async timing acknowledgment
  (`POST /sessions/:id/timing`); resolve to the new `{revision, phase,
  elapsedMs}` or `null` on failure.
- `exportGame()` / `restoreGame(saved)` — serialize or resume an in-progress
  issuance across a page reload. `restoreGame` only reattaches the original
  session (same id/token/expiry/initial) when the server still holds it
  `"ready"` or `"paused"` at the saved input prefix; otherwise it resolves to
  `null` and the save stays local-only.
- `hasIssuedGame()` — true only while this controller still owns an eligible,
  unclaimed issuance.

`recordEvent` calls the adapter's internal `claimCompletion()` synchronously to
detach the completed attempt before profile selection and drive its finish through
bounded continuations. This method is internal to the adapter, not a public hook.

`recordEvent`'s `options.onCanonicalMetric({metric, metricKind, elapsedMs,
updateLocalStats})` fires once a claimed completion's receipt is authoritative
and reconciles the finished board's displayed/cached metric to the server's
derived value. A replaced board is left alone. `updateLocalStats` is false when local statistics
were reset after the finish; an owned final display may update, but cleared
records remain cleared.

## Board startup

Minesweeper, Solitaire, and Sudoku give issuance three seconds before continuing with a local board. An unconfigured backend takes the local path directly. A local board has no verified leaderboard result. Hold a session response in a browser test and verify that a reset cannot attach the previous response to the new board.

In Minesweeper the first unflagged square stays pressed until the board for that click arrives. Hold the timing acknowledgement separately and verify that the square opens once, its earlier flags survive, and subsequent input reaches the same replay. Each game's content area uses the active theme's working cursor during board preparation. Sudoku's aquarium welcome runs for at least 1.3 seconds on open, including for a restored puzzle. New Game within an open window waits only for the board.

### Animation handoff

The current design uses basic busy cues. Fable suggested these optional directions for a future pass. To compare cues, open the interactive startup study at `.artifacts/prototypes/game-board-start-v1.html`, an untracked file kept only in the main local checkout. For historical reference, classic Windows guidance used an hourglass for waits of a few seconds and a progress indicator for longer waits. [Microsoft’s progress indicator guidelines](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/bb246408%28v%3Dvs.85%29)

| Game | Where to start | Optional direction |
| --- | --- | --- |
| Minesweeper | [minesweeper.js](../../scripts/home/features/minesweeper.js) holds the chosen square in `msPrepareBoard` and opens it in `msRevealCell`. | Keep the pressed square and surprised face. For a stronger cue, show dashes on the clock until that square opens. |
| Solitaire | [solitaire.js](../../scripts/home/features/solitaire.js) reserves the table in `solNewGame` and renders the final cards in `solFinishDeal`. | Step dotted card outlines from the stock to the seven columns, then reveal the actual top cards. |
| Sudoku | [sudoku.js](../../scripts/home/features/sudoku.js) handles first open in `startSudokuBootSequence` and installs each new puzzle in `adoptSudokuPuzzle`. | Keep the aquarium welcome on first open. On New Game, reveal the givens by 3×3 box along the diagonals. |

Game styles live in [styles/home/apps](../../styles/home/apps). Use `homeUtil.prefersReducedMotion()` for a single-step reveal, and let the first input on a ready board finish the effect and play that same input. Keep animation timing independent of session requests and the game clock. Check delayed first clicks, new deals, difficulty changes, and verified completions with the [Minesweeper](../../tests/ui/minesweeper-publish-flow.spec.mjs), [Solitaire and replay](../../tests/ui/verified-game-replay.spec.mjs), and [Sudoku](../../tests/ui/sudoku-publish-flow.spec.mjs) browser tests.

## Solitaire board lifetime

Reserve the first board’s geometry in `beforeOpen` and request one deal. Commit
the issued board, or generate one local deal if issuance fails. Reopening keeps
the pending request or current board. The first legal input on a catalog
deal reserves one more verified session. Reset consumes it once, including
when its request is still pending. Explicitly dropping a session cancels the
reservation. Failed background requests leave the current replay untouched.

A reservation is one request: no retry and no wait for a release. Its success
says nothing about the board on the table, so it never clears a local-only
notice. It ends a build mismatch only if no build refusal was heard after the
request was sent (`gameStatsBuildRefusalCount`); a refusal that arrives while
it is out is the newer answer and stays. When Reset shows a reserved deal,
the session reports it (`reportReservationUsed`) and the local-only notice of
the game before goes; a deal reserved earlier does not end a build mismatch.
The Solitaire
deals spec plays two sequences in a page: a table that goes local-only while
its reservation is out, then Reset; and a mismatch raised by Sudoku that
outlives a reserved deal and ends when the next reservation is issued.

Only the displayed board starts timing and enters the ten-layout history
in `personalSiteSolitaireLayoutsV1`. History falls back to memory if storage
is blocked. Discard a reservation with a conflicting layout, a different
configuration, or a minute or less left on its session and request a fresh deal.
No session credentials are stored with the layout IDs.

Stage Admin
presentation boards before opening so lazy initialization does not generate a
discarded deal. Presentation wins never publish or trigger gameplay events. A
completed board remains terminal until Reset; foundation clicks and undo cannot reopen that deal
or request another session, including while its profile choice is pending.

Render keyed cards and persistent slots, columns and tooltips incrementally.
Unchanged nodes retain identity and pointer listeners. Cache solve plans by
visible board content and pile depths; normal moves, undo, reset and staged
fixture boards must invalidate the signature when their state changes.

## Repeatable verification

```bash
node --test tests/shared-game-helpers.test.mjs \
  tests/game-stats-session-failure.test.mjs \
  tests/game-stats-record-handoff.test.mjs \
  tests/solitaire-board-lifecycle.test.mjs \
  tests/minesweeper-timer.test.mjs tests/sudoku-board-start.test.mjs tests/game-replay-session.test.mjs
UI_TEST_PORT=4314 UI_TEST_OUTPUT_DIR=test-results/shared-games \
  npm run test:ui -- --workers=2 tests/ui/game-stats-session-policy.spec.mjs \
  tests/ui/solitaire-lazy-board.spec.mjs tests/ui/solitaire-publish-flow.spec.mjs \
  tests/ui/minesweeper-publish-flow.spec.mjs tests/ui/snake-publish-flow.spec.mjs \
  tests/ui/sudoku-publish-flow.spec.mjs
npm run test:slow
```

Render loading/ready, keyboard and close/reopen states at 375×812, 768×1024,
1280×800 and 1440×900. Inspect Sudoku playing/paused, Solitaire stock/tableau,
undo/auto-solve, and actual expired completions with updated local totals.
Confirm no replacement session or event POST for an expired result. Keep review
screenshots outside the automated output directory, which Playwright clears
before each run. Run the full quality gates before shipping a shared change.
