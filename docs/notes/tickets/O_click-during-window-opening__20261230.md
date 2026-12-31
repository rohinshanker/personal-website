# O_click-during-window-opening__20261230 — Open

- Scope: Browser tests that click a control inside a window straight after the action that opens it, without waiting for the window's opening animation. One has failed for it; how many others have the shape was not counted.
- Status: open
- Opened: 2026-12-30
- Updated: 2026-12-30
- Current State: Not started, and the owner has not been asked. Found on 2026-12-30 when "valid keyboard name at 375x812, generator unreachable" of `tests/ui/game-profile-valid-fallback.spec.mjs` failed once in a full run of the suite on this Mac. That spec is repaired in the same push as this ticket. The race is in the tests. The window fixes of the same day did not cause it: the site code before them loses the click the same way.
- Verification: See "Evidence". A repair is proven as that spec's was: with the opening slowed to four seconds the press arrived during the opening 8 times of 8 as the test stood, and 0 of 8 once repaired.
- Cleanup: The shape is in `docs/validation/test-suite.md` ("Clicking a control in a window that is still opening"). Once a repair is on `main`, delete this ticket and its queue row.

Agent-written; the owner has read a summary in chat, not this file.

## Evidence

- A window opens over 260 ms, scaled about its centre in steps of 10 to 14 ms (`retro-window-open`). From 99 to 187 ms each step moves a control that sits away from the window's centre line by more than its own scaled height.
- `locator.click()` goes ahead once the control's box is the same on two frames. Two frames can fall in one step, so the click is sent while the window is still opening. In the failed run it was sent 115 ms after the click that opened Game Progress.
- A probe held the Game Progress opening at 150 ms on a 375 px screen. A press and release on one step opened the profile dialog. A press on that step and a release on the next landed on the button and then on the panel behind it: Chromium sent the `click` to their common ancestor, the button kept the focus and no dialog opened, which is what the failed run's screenshot shows. The site code of `e09daa01` gave the same result.
- Identified once. Earlier failures of the suite were not read again for this shape.

## What a repair would be

Either each spec waits for the window (`settleWindowAnimations`) before its first click inside it, or the fixture holds every click until the window around its target has finished opening. The second covers every spec at once, and it changes how every click in the suite behaves, so it needs a full run and a soak in the runner's stand-in. Only the tests would change.
