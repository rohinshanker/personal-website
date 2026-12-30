# O_window-resize-while-opening__20261229 — Open

- Scope: A `resize` heard while a window plays its opening animation moves the window (`readVisibleWindowTitleBarClamps` in `scripts/home/core/windows.js`).
- Status: open
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: Not started; found while repairing a test on 2026-12-29 and reported to the owner, who has not yet decided. The live site (`4151052b`) does this to app windows. The push of 2026-12-29 (`338e5e0f`) also does it to random-event windows, which the live site does not: that part is a regression of the window-movement work in that push.
- Verification: Reproduced by a probe on both trees, not fixed; see "Evidence". A fix needs a browser test that sends `resize` in the same task that opens a window, for an app window and an event window, and compares the settled rectangle with one opened in quiet. Break the fix to prove it.
- Cleanup: Once a fix is on `main`, delete this ticket and its queue row.

Agent-written; the owner has read a summary in chat, not this file.

## Evidence

At 1,440 × 900 with placement pinned to its last spot, a window was opened and `resize` dispatched in the same task. Settled rectangles:

| Window | Opened in quiet | `resize` while opening, pushed code | `resize` while opening, live code |
| --- | --- | --- | --- |
| Minesweeper | left 896, right 1,416, top 484 | left 1,146, right 1,666, top 644 | the same as the pushed code |
| Red Tool | left 998, right 1,428, top 341 | left 1,204, right 1,634, top 584 | unmoved |

Cause: on the frame after a `resize`, `clampVisibleWindowTitleBars` writes each visible window's position from `getBoundingClientRect()`. While a window opens it is scaled about its centre, so that rectangle's corner sits half the missing width and height inside the window's own. The write makes the scaled corner the window's position, and the window ends up that far right and down.

On the live code the event window is not among the windows that clamp touches. The window-movement work put event windows under the shared drag and clamp code (`dragGeometry` in `scripts/home/events/runtime.js`), which is how they came to share the fault. A trace of every write to the Red Tool window's `left` shows three on the pushed code (placed at 998, the runtime's own clamp at 998, then this clamp at 1,204) and one on the live code.

What a visitor can meet: a window that opens while the browser is being resized, or while a phone turns or its address bar moves, lands partly off-screen. On the Red Tool window the close button was out of reach of a real click. Its title bar stays within reach, and a later `resize` puts the window back.

## Tests

Two tests met this by accident: `tests/ui/red-tool-scrollbar.spec.mjs`, 3 times in 12 in a two-CPU container, and the alert prompt test of `tests/ui/neko-stream.spec.mjs`, which failed the second release run of 2026-12-29. The fixture now holds every `page.setViewportSize` until the page has heard it, so a spec no longer opens a window ahead of the `resize` it caused. Nothing covers this path on purpose today.

The alert prompt test still meets the wrong write on every run. Its page clock is paused, so the clamp for a heard `resize` waits for the test's next clock step, which comes after the alert has opened. The write trace shows `clampVisibleWindowTitleBars` moving the alert from 23 to 186 and the event runtime's own clamp, queued behind it, putting it back in the same frame. That only works because the test pins placement to the far corner, where the wrong position is out of bounds; from the code, a window placed mid-screen would keep the wrong position, which no probe has checked. A fix to the site should leave that test passing with the wrong write gone from its trace.

## Not decided

Whether to fix it before the push is released, and how: leave an opening window out of that clamp and clamp it when its animation ends, or read the window's own box in place of its scaled one.
