# A_random-event-frequency__20261220 — Active

- Scope: Five changes to how often random events fire, picked by the owner from an agent's list of ten suggestions: a saved memory of what has shown, forgiving click counters, a click count per game, one roll per Start press, and app dwell as time without input.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-21
- Current State: On local branch `agent/prod-event-frequency` in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/prod-event-frequency`, based on `origin/main` `b0edd27`. The first four changes are committed as `1264845` at the owner's request; the app-dwell change is built and tested there and not committed. Nothing is pushed and nothing is on `main`, which has moved ten commits on. The owner has read an agent's summaries and has not tried the behaviour. This ticket was written by an agent and has not been reviewed by the owner.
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

Suggestion 6 (app dwell) was explained to him with two meanings to choose from. Owner's words (2026-12-21): "app dwell can be time without input". Built on that:

- Any trusted press, key or scroll starts an app window's two-minute wait again. Before, only a press inside the window did, so keyboard play and reading got a check every two minutes and mouse play never got one.
- The desktop's four-minute check is not made while an app's check is running. Both now restart on the same input, so they would otherwise roll together every four minutes.

## Choices the agent made for him to confirm

- Sudoku and Snake check every 22 clicks, the same as Solitaire. Snake is played on the keyboard, so its count rarely moves.
- Click odds run 50%, 70%, then 90% over successive checks instead of a flat 50%. A desktop event now takes about 23 clicks on average instead of 28.
- A check held back by the cooldown, a fight or the Administrator pause is made once on the next click. After a long Lancer or Brand Burns fight that is one 50% check, where the old code made none.
- The forced Neko Stream prompt and the Minesweeper explosion do not restart the click counters.
- Administrator Random still picks uniformly, and Administrator runs are not recorded in the memory.
- Promo random mode keeps its own selection towards compact windows and is not steered by the memory; what it shows is still recorded.
- Clicks inside any event window are left out of the count, which includes the Administrator alert dialog.
- App dwell: the desktop's check stands down beside an app's, as above. He chose the meaning; this consequence was the agent's.
- App dwell: a keyboard game such as Snake no longer gets a check mid-play, because every key is input.
- App dwell: both quiet checks still repeat for a visitor who has walked away. The agent suggested stopping after one; he has not asked for it.

## Independent review

GPT-6 Astra, through Yale Clarity, reviewed the patch from its text on 2026-12-20 and raised six points. The coordinating agent checked each against the source. Accepted and fixed: overdue checks ran on consecutive clicks after a long wait; the round's highest count was found by spreading every stored count into one call; one test could pass when no event was drawn. Kept as intended, with the contract reworded: `recent` lists each event once, and an event's own click source decides what its presses count for. Not a defect: the highest click odds are 97.5% with Neko awake. The fix also covers a case the reviewer did not list: a debug event that answered a click check turned every later click into a check.

## Verification

- `tests/random-event-frequency.test.mjs` (50 tests) and the updated `tests/random-event-cooldown.test.mjs` pass in the full Node suite (962 tests). Fifty-four single-rule breaks of `runtime.js` each failed a test: 33 for the first four changes and 21 for the quiet checks.
- `tests/ui/random-event-frequency.spec.mjs` (12 tests, 1280×800) passes: real clicks and a real reload for the first four changes, and real keys, scrolling and presses on an installed clock for the quiet checks. Sixteen of seventeen single-rule breaks failed a browser test; the other, reachable only by a debug event, is caught by the Node file.
- Full browser suite on the app-dwell change: 776 passed, 1 failed. The failure, `tests/ui/neko-stream.spec.mjs` "Yes closes the prompt and starts exactly one complete forty-cat stream" (`toBeFocused` after a fixed `runFor(34)`), is intermittent and older than this branch: over thirty repeats on three workers it failed 6 times with the scheduler from `b0edd27`, 7 with the first four changes and 3 with the dwell change. `origin/main` (`4322d10`) carries the same test unchanged. Not fixed here.
- The published game build is unchanged (`node scripts/update-game-integrity.mjs --check`).
- The independent review covers the first four changes only. The app-dwell change has had no outside review.
- Not verified: a touch device, Firefox or WebKit.

Before `main`: rebase onto the current `main` (a trial merge on 2026-12-20 conflicted only on the `runtime.js` cache token in `home.html` and `index.html`), then run the full gates in `docs/validation/site-quality-gates.md`.
