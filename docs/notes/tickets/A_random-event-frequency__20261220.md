# A_random-event-frequency__20261220 — Active

- Scope: Five changes to how often random events fire, picked by the owner from an agent's list of ten suggestions: a saved memory of what has shown, forgiving click counters, a click count per game, one roll per Start press, and app dwell as time without input.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-21
- Current State: Merged on 2026-12-21 into the bundled branch `agent/site-settings-reduce-motion`, after the owner's words "the random event frequencies can be merged into this push": the four changes, the app-dwell change, and the fit to Site Settings and the intro events, which both landed after this work was cut. It goes to `main` with that branch, on the owner's word. The owner has read agents' summaries and has not tried the behaviour. On 2026-12-21 the ten choices below were put to him as a numbered list (F1 to F10) and he answered "f1-f10 yes", asking whether the climbing click odds reset after a success; they do, and he was told so. The choice added at the merge (the last in the list) was put to him afterwards, and he replaced it with his own rule for C26. This ticket was written by agents and has not been reviewed by the owner.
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

## Choices the agent made

Confirmed by the owner on 2026-12-21 ("f1-f10 yes"), except the last, which he decided himself.

- Sudoku and Snake check every 22 clicks, the same as Solitaire. Snake is played on the keyboard, so its count rarely moves.
- Click odds run 50%, 70%, then 90% over successive checks instead of a flat 50%. A desktop event now takes about 23 clicks on average instead of 28. Any event that starts the cooldown, from a click check or any other trigger, returns every counter to a full count at 50%.
- A check held back by the cooldown, a fight or the Administrator pause is made once on the next click. After a long Lancer or Brand Burns fight that is one 50% check, where the old code made none.
- The forced Neko Stream prompt and the Minesweeper explosion do not restart the click counters.
- Administrator Random still picks uniformly, and Administrator runs are not recorded in the memory.
- Promo random mode keeps its own selection towards compact windows and is not steered by the memory; what it shows is still recorded.
- Clicks inside any event window are left out of the count, which includes the Administrator alert dialog.
- App dwell: the desktop's check stands down beside an app's, as above. He chose the meaning; this consequence was the agent's.
- App dwell: a keyboard game such as Snake no longer gets a check mid-play, because every key is input.
- App dwell: both quiet checks still repeat for a visitor who has walked away. The agent suggested stopping after one; he has not asked for it.
- C26, the intro event that spills soot out of a desktop icon: the agent first recorded its launches in the memory and held them to the two-minute lockdown. The owner decided otherwise on 2026-12-21: "C26 an be considered separate from the usual random events, and there should just be a 5% chance that opening any app icon will cause it to trigger without participating in other random event logic". Built that way. The agent's reading where his words left a gap: the pause on natural events still holds it, as it holds the Minesweeper explosion, and so does another intro scene already playing; "any app icon" is any desktop icon that opens a closed app, the only launch the scene can start from.

## Independent review

GPT-6 Astra, through Yale Clarity, reviewed the patch from its text on 2026-12-20 and raised six points. The coordinating agent checked each against the source. Accepted and fixed: overdue checks ran on consecutive clicks after a long wait; the round's highest count was found by spreading every stored count into one call; one test could pass when no event was drawn. Kept as intended, with the contract reworded: `recent` lists each event once, and an event's own click source decides what its presses count for. Not a defect: the highest click odds are 97.5% with Neko awake. The fix also covers a case the reviewer did not list: a debug event that answered a click check turned every later click into a check.

The same reviewer, by the same route, read the app-dwell change and the merge fixes on 2026-12-21 and raised four points. Accepted and fixed at the time: a desktop launch could show C26 inside the two-minute lockdown its own selection had started. The owner's later rule for C26 takes it out of the scheduler altogether, so that fix and its lockdown no longer apply. Checked against the source and not defects: C26 is recorded at the point a scheduled run is recorded; the window manager ends an app's wait when the page loses focus and starts it afresh when focus returns, which the contract now says and a unit test covers; the intro events' own clock restarts when the tab is shown again.

## Verification

- `tests/random-event-frequency.test.mjs` (51 tests), `tests/random-event-cooldown.test.mjs` and `tests/intro-events-registry.test.mjs` pass in the full Node suite. Fifty-four single-rule breaks of `runtime.js` each failed a test before the merge: 33 for the first four changes and 21 for the quiet checks. Seven more were made at the merge and each failed a test: the idle check not standing down, the wheel listener removed, a deactivated window keeping its wait, and four for C26's own rule (the pause ignored, a chance of 4%, a chance of 6%, and a launch that starts the cooldown).
- `tests/ui/random-event-frequency.spec.mjs` (12 tests, 1280×800) passes: real clicks and a real reload for the first four changes, and real keys, scrolling and presses on an installed clock for the quiet checks. Two of its tests were repaired at the merge: one jumped the clock before the page had received a scroll, and one counted a random draw made by the intro events' clock.
- `tests/ui/desktop-launch-hold.spec.mjs` (5 tests) passes with three tests for C26's own rule on a real page: the pause holds it, a winning roll plays the soot and then opens the app without touching the scheduler, and a roll at the chance opens the app at once. Three breaks each failed one of them: a launch that starts the cooldown, a launch held by the cooldown, and the pause ignored.
- `tests/ui/neko-stream.spec.mjs` "Yes closes the prompt and starts exactly one complete forty-cat stream" failed intermittently before and beside this work. It was a test race, fixed in the same push: the test now waits for the prompt before running its clock (9 of 30 repeats failed at three workers before, 60 of 60 passed after).
- Gates on 2026-12-21 at `bc205288`, the merged branch's last code commit, which holds C26's own rule: static gates pass; Node 1,451 of 1,451; full browser suite 896 of 896 at two workers; visual 9 of 9 with no reference change.
- The published game build is unchanged (`node scripts/update-game-integrity.mjs --check`).
- Not verified: a touch device, Firefox or WebKit.
