# A_release-run-ci-flakes__20261229 — Active

- Scope: The six tests that failed in the first two release runs of 2026-12-29 on GitHub's runners (run 52664478755 of `338e5e0f`, five tests; run 52675954834 of `a54ee3ba`, one more), each of which stopped the release before the owner's approval gate.
- Status: active
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: The five repairs held in the second run, which failed on a sixth test with the viewport race two of the five had. That race is now closed for every spec in the fixture and pushed with this update; the third release run decides it. Nothing was deployed by either failed run. The owner chose on 2026-12-29 to repair first. All six were faults of the tests: the browser tests raced the page and the Node tests counted event-loop turns across real work. Two of them had met a real fault of the site by accident, which is not fixed and has its own ticket, `O_window-resize-while-opening__20261229.md`.
- Verification: See "Causes and repairs" and "Checks run". The five first repairs passed on GitHub's runners in the second run. Not verified there: the fixture's wait, until the third run finishes.
- Cleanup: When a release run is green, delete this ticket and its queue row. The reusable rules are in `docs/validation/test-suite.md`: the turn rule under "Browser fixtures and timing", two shapes in its list, and the container recipe under "CI and deployment". Before deleting, put the release runs' result in `A_release-bundle__20261229.md`.

Agent-written; the owner has read a summary in chat, not this file.

## Causes and repairs

Each was reproduced or shown by a probe before its test was touched. The stand-in for the runner was the pinned Playwright container held to two CPUs; load on this Mac reproduced none of them.

| Test | Cause | Repair |
| --- | --- | --- |
| `game-session-transport.test.mjs` "a wall clock moved back does not let a late resume retry through" | The test waited at most 200 event-loop turns for a request that follows a `crypto.subtle` hash on the thread pool, then moved the clock. The runner spent the turns first, so the resume was already late and nothing was sent. In the container the file failed alone on its first run, and six tests of it in two of three full runs. | A turn now waits out `crypto.subtle` work (`tests/helpers/settled-turn.mjs`), so a count of turns no longer depends on the machine. |
| `game-stats-transport-worker.test.mjs` "a finish first answered on return stays late across another reload" | The same bound, on the Worker's signatures. | The same helper. |
| `sudoku-board-start.test.mjs` | Not seen to fail, but it fails when every hash is answered late. | The same helper. |
| `neko-stream.spec.mjs` "both Neko launchers provide the bounded /nekostream menu…" | `setViewportSize` returns before the page hears `resize`. The test opened the menu at once, and the late `resize` closed it, as the site intends. 1 of 12 in the container. | The viewport change waits until the page has heard the new size. First a helper called in this test, since the second run the fixture's `page.setViewportSize` for every spec. |
| `red-tool-scrollbar.spec.mjs` "Red Tool chat remains scrollable and contained across viewports" | The same late `resize`, arriving while the window was still opening. The site then moved the window half its width to the right. That is a fault of the site's, in the new ticket. 3 of 12 in the container. | The same wait, so the window opens after the page has heard the resize and the test checks what its name says. The first form of this ticket said no other test met the site's fault. That was not checked and was wrong: see the next row. |
| `neko-stream.spec.mjs` "the forced-Start event shows an animated accessible prompt…", second run | The same late `resize`, on the alert at 1,280 × 800: its right edge read 1,431 against a limit of 1,268.5. A probe on this Mac recorded the order in 160 steps of the test: all 152 in which the page heard the resize before the alert opened were in place, and all 8 in which it heard it afterwards were out of place. A trace of the writes to the alert's `left` names the writer, `clampVisibleWindowTitleBars`. | The fixture now makes every `page.setViewportSize` wait until the page has heard it (`hearViewportChanges`), which covers the 199 viewport changes in the browser specs at once. With it the same probe read 160 of 160 in place. |
| `sudoku-restore-wait.spec.mjs` "a held restore keeps Play waiting and the board untouched until it answers" | Play fades in over 180 ms of rendered frames. The paused page clock does not drive that, and the button still reads `visibility: hidden` on the fade's first frame. A probe read hidden at once and on the first frame, visible from the second. Not reproduced in the container. | The test waits for the button's own animations before it reads it. The site behaves as designed. |

## Checks run

- Node: with every `crypto.subtle` answer 300 turns late, 12 tests of the three files failed or hung before the repair and all 49 pass after it. In the container the three files and the helper's own tests passed 15 runs of 15. The helper's tests fail when it never waits, and hang when it never counts an answer out. With the session's monotonic clock replaced by the wall clock, the repaired wall-clock tests fail; with the late-finish rule removed, the repaired Worker test fails.
- Browser, in the container with two workers: Neko 24 of 24, Red Tool 24 of 24, the whole Sudoku restore spec four times over, 68 of 68. On this Mac the three spec files pass, 26 of 26.
- The repaired Red Tool test fails when an event window may be placed past the right edge. The repaired Sudoku assertion fails when Play stays hidden after the restore answers.
- A first form of the Sudoku repair waited inside the shared helper and hung the six tests that pause Play's fade on purpose; it was moved into the one test before anything was committed.
- The fixture's wait: `tests/ui/viewport-change.spec.mjs` passes 180 of 180, and each of its three tests fails 10 times in 10 when its part of the helper is removed (the wait, the check of the size heard, the return for a size the viewport already has). A first form waited for the page's inner size and hung `modeling-custom-cursors.spec.mjs` under mobile emulation, where a blank page's inner width is 980 whatever the viewport; the full suite caught it before anything was committed. In the container with two workers: the alert prompt test 24 of 24, the Neko menu test 24 of 24, the Red Tool test 24 of 24 and the fixture's spec 72 of 72; with the wait taken out of the fixture, the alert prompt test failed 14 of 24 there, five times with the runner's own 1,431, and the other two failed 2 of 24. The full browser suite on the final fixture: 1,021 passed.
- The gates on the final tree are in `A_release-bundle__20261229.md`.

## Owner's decision

Asked on 2026-12-29, in a dialog with three options: repair first, re-run the failed jobs and ticket the tests, or ticket only. Answer: repair first.
