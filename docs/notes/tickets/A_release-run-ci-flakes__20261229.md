# A_release-run-ci-flakes__20261229 — Active

- Scope: The five tests that failed in the first release run of `338e5e0f` on GitHub's runners (run 52664478755), which stopped the release before the owner's approval gate.
- Status: active
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: Repaired and pushed with this ticket; the new release run decides it. Nothing was deployed by the failed run. The owner chose on 2026-12-29 to repair first. All five were faults of the tests: four raced the page and one counted event-loop turns across real work. One of them had met a real fault of the site by accident, which is not fixed and has its own ticket, `O_window-resize-while-opening__20261229.md`.
- Verification: See "Causes and repairs" and "Checks run". Not verified: the repairs on GitHub's runners, until that run finishes.
- Cleanup: When a release run is green, delete this ticket and its queue row. The reusable rules are in `docs/validation/test-suite.md`: the turn rule under "Browser fixtures and timing", two shapes in its list, and the container recipe under "CI and deployment".

Agent-written; the owner has read a summary in chat, not this file.

## Causes and repairs

Each was reproduced or shown by a probe before its test was touched. The stand-in for the runner was the pinned Playwright container held to two CPUs; load on this Mac reproduced none of them.

| Test | Cause | Repair |
| --- | --- | --- |
| `game-session-transport.test.mjs` "a wall clock moved back does not let a late resume retry through" | The test waited at most 200 event-loop turns for a request that follows a `crypto.subtle` hash on the thread pool, then moved the clock. The runner spent the turns first, so the resume was already late and nothing was sent. In the container the file failed alone on its first run, and six tests of it in two of three full runs. | A turn now waits out `crypto.subtle` work (`tests/helpers/settled-turn.mjs`), so a count of turns no longer depends on the machine. |
| `game-stats-transport-worker.test.mjs` "a finish first answered on return stays late across another reload" | The same bound, on the Worker's signatures. | The same helper. |
| `sudoku-board-start.test.mjs` | Not seen to fail, but it fails when every hash is answered late. | The same helper. |
| `neko-stream.spec.mjs` "both Neko launchers provide the bounded /nekostream menu…" | `setViewportSize` returns before the page hears `resize`. The test opened the menu at once, and the late `resize` closed it, as the site intends. 1 of 12 in the container. | `resizeViewport` waits until the page has heard the new size. The spec's earlier inline wait uses it too. |
| `red-tool-scrollbar.spec.mjs` "Red Tool chat remains scrollable and contained across viewports" | The same late `resize`, arriving while the window was still opening. The site then moved the window half its width to the right. That is a fault of the site's, in the new ticket. 3 of 12 in the container. | The window is opened after the page has heard the resize, so the test checks what its name says. It no longer meets the site's fault, and no other test does. |
| `sudoku-restore-wait.spec.mjs` "a held restore keeps Play waiting and the board untouched until it answers" | Play fades in over 180 ms of rendered frames. The paused page clock does not drive that, and the button still reads `visibility: hidden` on the fade's first frame. A probe read hidden at once and on the first frame, visible from the second. Not reproduced in the container. | The test waits for the button's own animations before it reads it. The site behaves as designed. |

## Checks run

- Node: with every `crypto.subtle` answer 300 turns late, 12 tests of the three files failed or hung before the repair and all 49 pass after it. In the container the three files and the helper's own tests passed 15 runs of 15. The helper's tests fail when it never waits, and hang when it never counts an answer out. With the session's monotonic clock replaced by the wall clock, the repaired wall-clock tests fail; with the late-finish rule removed, the repaired Worker test fails.
- Browser, in the container with two workers: Neko 24 of 24, Red Tool 24 of 24, the whole Sudoku restore spec four times over, 68 of 68. On this Mac the three spec files pass, 26 of 26.
- The repaired Red Tool test fails when an event window may be placed past the right edge. The repaired Sudoku assertion fails when Play stays hidden after the restore answers.
- A first form of the Sudoku repair waited inside the shared helper and hung the six tests that pause Play's fade on purpose; it was moved into the one test before anything was committed.
- The gates on the final tree are in `A_release-bundle__20261229.md`.

## Owner's decision

Asked on 2026-12-29, in a dialog with three options: repair first, re-run the failed jobs and ticket the tests, or ticket only. Answer: repair first.
