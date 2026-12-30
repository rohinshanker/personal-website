# O_game-stats-window-phone-placement__20261229 — Open

- Scope: Where a Game Stats window sits while it opens on a phone-width screen (`scheduleGameStatsWindowViewportClamp` in `scripts/home/features/game-stats.js`).
- Status: open
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: Not started. The owner asked on 2026-12-29 for a ticket and no fix. On a 375 px screen a stats window opens 1.5 px past the right edge and moves 12 px left one frame after its opening animation ends. A press on its close button that spans that move closes nothing. The live site's code (`4151052b`) does the same.
- Verification: Measured, not fixed; see "Evidence". A fix needs a browser test at 375 px that records the window's rectangle on every frame from its first to rest, and fails on a frame past the viewport or a move after the opening animation ends. It also needs a press on the close button that starts in the last opening frames and still closes the window. Break the placement to prove each.
- Cleanup: Once a fix is on `main`, drop the test waits under "Tests that wait for the move" that it makes needless, then delete this ticket and its queue row.

Agent-written; the owner has read a summary in chat, not this file.

## Evidence

A frame-by-frame probe of the Minesweeper stats window at 375 × 812 gave the same frames on the merged tree and on `4151052b`.

| Moment | Left edge | Right edge |
| --- | --- | --- |
| Opening animation (260 ms, overshoots to 1.03×) | laid out at 24 px | up to 381.8 px |
| First frame after it ends | 24 px | 376.5 px |
| Next frame | 12 px | 364.5 px |

Cause: the window is placed first and fitted to the screen afterwards. `scheduleGameStatsWindowViewportClamp` waits for `animationend` of `retro-window-open`, then one more animation frame, before it calls `clampWindowFullyIntoViewport`.

A visitor can meet three things: a sliver of the window off-screen while it opens, a 12 px jump once it has opened, and a lost tap. Chromium sends `click` only when the press and the release land on the same element, and a press on the close button just before the move is released 12 px away from it. A probe showed the lost tap on both trees with the opening animation stretched to ten seconds, so the press could be timed. How often a real tap spans the move was not measured.

## Tests that wait for the move

These waits are right while the site behaves this way: `assertNoHorizontalOverflow` in `tests/ui/game-stats-multiplayer-ranks.spec.mjs`, the wait before the close click in `tests/ui/game-progress-global-leaderboards.spec.mjs`, and the clamp-flag wait in `tests/ui/snake-publish-flow.spec.mjs` and `tests/ui/sudoku-publish-flow.spec.mjs`.

## Not decided

How to fix it: place the window inside the screen before its first frame, or keep the late fit and hide the move. The opening overshoot, up to 6.8 px past the edge, belongs to the same choice.
