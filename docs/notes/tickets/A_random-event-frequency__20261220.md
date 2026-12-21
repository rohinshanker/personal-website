# A_random-event-frequency__20261220 — Active

- Scope: Four changes to how often random events fire, picked by the owner from an agent's list of ten suggestions: a saved memory of what has shown, forgiving click counters, a click count per game, and one roll per Start press.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-20
- Current State: Built and tested on local branch `agent/prod-event-frequency` in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/prod-event-frequency`, committed there as `1264845` on `origin/main` `b0edd27` at the owner's request. Nothing is pushed and nothing is on `main`. The owner has read an agent's summary and has not tried the behaviour. This ticket was written by an agent and has not been reviewed by the owner.
- Verification: See below.
- Cleanup: Resolve after the owner approves the behaviour and it ships. The contract is already in `docs/validation/random-event-frequency.md`; delete this ticket and its queue row.

## Owner review gate

Owner's instruction (2026-12-08): a finished random event may not be pushed to `main` until the owner has reviewed it. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review.

## What the owner asked for

Owner's words (2026-12-20): "implement suggestion 1, 4, 5, 8, and then explain the current state of app dwell and some suggestions for 6". The suggestions were an agent's:

1. Give repeats a real memory, saved in the browser, so every event shows once before one repeats.
4. Make click counters forgiving: a check that lands in the cooldown is not lost, and the chance grows after a miss.
5. Unify game clicks: Sudoku counted on the desktop counter, and the click that dismisses an event counted towards the next.
8. Stop Start double-dipping: it closed every window and each close rolled.

Suggestion 6 (app dwell) was explained to him and is not built.

## Choices the agent made for him to confirm

- Sudoku and Snake check every 22 clicks, the same as Solitaire. Snake is played on the keyboard, so its count rarely moves.
- Click odds run 50%, 70%, then 90% over successive checks instead of a flat 50%. A desktop event now takes about 23 clicks on average instead of 28.
- A check held back by the cooldown, a fight or the Administrator pause is made once on the next click. After a long Lancer or Brand Burns fight that is one 50% check, where the old code made none.
- The forced Neko Stream prompt and the Minesweeper explosion do not restart the click counters.
- Administrator Random still picks uniformly, and Administrator runs are not recorded in the memory.
- Promo random mode keeps its own selection towards compact windows and is not steered by the memory; what it shows is still recorded.
- Clicks inside any event window are left out of the count, which includes the Administrator alert dialog.

## Independent review

GPT-6 Astra, through Yale Clarity, reviewed the patch from its text on 2026-12-20 and raised six points. The coordinating agent checked each against the source. Accepted and fixed: overdue checks ran on consecutive clicks after a long wait; the round's highest count was found by spreading every stored count into one call; one test could pass when no event was drawn. Kept as intended, with the contract reworded: `recent` lists each event once, and an event's own click source decides what its presses count for. Not a defect: the highest click odds are 97.5% with Neko awake. The fix also covers a case the reviewer did not list: a debug event that answered a click check turned every later click into a check.

## Verification

- `tests/random-event-frequency.test.mjs` (34 tests) and the updated `tests/random-event-cooldown.test.mjs` pass in the full Node suite (946 tests). Thirty-three single-rule breaks of `runtime.js` each failed a test.
- `tests/ui/random-event-frequency.spec.mjs` (7 tests, real clicks, a real reload, 1280×800) passes twice running. Eleven single-rule breaks each failed a test; a twelfth, reachable only by a debug event, is caught by the Node file.
- The full browser suite passes on the final code: 772 tests, three workers, 19.5 minutes.
- The published game build is unchanged (`node scripts/update-game-integrity.mjs --check`).
- Not verified: a touch device, Firefox or WebKit, and the two timed triggers (app dwell, idle), which have no test.

Before `main`: rebase onto the current `main`, then run the full gates in `docs/validation/site-quality-gates.md`.
