# Minesweeper loss explosion

- Purpose: Preserve the approved local-blast presentation independently of gameplay.
- Scope: `features/minesweeper-explosion.js`, its lazy stylesheet, sprite and MP3.
- Last verified: 2026-12-20

## Trigger and integrity

`LOSS_CHANCE` is 0.33 per eligible loss, using the site's `Math.random` source.
The Administrator force control arms the next visible loss. Effects-off blocks
both natural and preview blasts. Natural blasts also honor the shared
Administrator pause and seeded-control task suppression; explicit force bypasses
that pause. The loss input is recorded before the blast
hook; the ordinary `gameLoss` activity carries `explosion: true`, suppressing its
other random events. Other active events may continue independently.

The module reads rendered cells and never reads or writes engine/session data.
The normal result, completion handling, statistics and leaderboard remain owned
by the game. Preview changes only presentation on the current visible board.
A minimized/closed board cannot begin a blast. If resources are not ready when
the loss occurs it proceeds normally; loading never delays gameplay.

## Presentation and exits

All 3×3 neighbours fly; out to three cells the chance falls with distance.
One counter digit flies, another glitches. The fixed 1/240-second integrator uses
gravity, spin, restitution and friction; debris bounces at viewport edges and
rests above the taskbar. Clones are decorative, hidden from accessibility and
never intercept input. Even-odd clipping leaves real holes in the window.
Dragging moves the holes with the board.

New game and difficulty changes restore original cells/digits immediately and
fade debris over 400 ms. Close stops animation/sound and fades debris. It retains
holes only on a lost board; closing a won or unfinished board, including one
damaged by an Administrator preview, stops the timer, drops its session and
deals a fresh game. Page exit removes the layer. The game owns the loss banner:
damage hides it, and clearing damage without a new game (effects off, a second
blast) shows it again on a lost board, whether or not that loss exploded.
Reduced motion keeps static holes and one dim damaged digit, without flight,
flash or flicker.

## Scroll lock

An overflowing board keeps its native scrollbar geometry and thumb position
from the first hole until damage is cleared, including reduced motion and
Administrator preview. The scrollbar hit targets are excluded; non-passive
wheel/touch listeners cancel gestures and scrolling keys cancel their defaults.
Focus and script scroll steps restore the captured position before animation
frames paint. A foreign script scrolling from inside an animation frame is
put back on the next frame. The original grid and focus order remain in place.
New game, difficulty, effects-off, replacement blast and page exit release the
listeners and class with damage cleanup. Closing a lost board retains both
holes and lock; other close paths clear both. Unaffected boards keep native
scrolling. A damaged board that starts overflowing after a window or viewport
resize acquires the lock when its holes are recut; an existing lock is retained.
No engine or session state participates.

At 375×812, 768×1024, 1280×800 and 1440×900, sample scroll offsets and tile
rectangles every animation frame during wheel, scrollbar and keyboard,
focus and `scrollIntoView` input; expect no displacement or document chaining.
The dedicated scroll-lock spec removes Chromium's `--hide-scrollbars` launch
argument. It asserts a nonzero native bar thickness, proves end-button, track
and thumb-drag scrolling before a blast, then checks unchanged offsets and
painted-bar screenshots after the same inputs while locked. A scrollbar-origin
CDP touch gesture likewise moves the unlocked board, remains fixed while
locked, and moves again after cleanup; padding-origin touch was inert.
Chromium tests also exercise its text-search engine with a temporary marker
(the real cells contain no searchable text). Frame sampling does not establish
compositor behavior on other engines or browser-toolbar Find behavior.

## Sound and loading

Opening Minesweeper requests the module and stylesheet through the shared
resource loader. They warm the sprite and MP3; none is in the entry warm-up.
The 17-frame sprite plays over 680 ms. The MP3 plays once from the first blast
frame; rejection never delays drawing. Administrator audio-off and media mute
are honored. Reduced motion still permits audio, following Solitaire's impact
sound precedent. The sound's source and exact encoder command are in
`docs/assets-src/random-events/minesweeper/SOURCE.md`. The sprite is the 17
frames of the site's existing `assets/random-events/pixel-explosion.gif` in one
row, written by `ffmpeg -i assets/random-events/pixel-explosion.gif -vf tile=17x1
-frames:v 1 assets/random-events/minesweeper/explosion-frames.png`; no new art.

## Review and tests

Admin Controls → Run offers **Explode next Minesweeper loss** and
**Preview Minesweeper blast**. Open Minesweeper before previewing. Reset Scene
reloads and clears any live damage or force flag.

```sh
node --test tests/minesweeper-explosion.test.mjs
UI_TEST_PORT=4452 npx playwright test tests/ui/minesweeper-explosion.spec.mjs tests/ui/minesweeper-blast-scroll-lock.spec.mjs --workers=1
node scripts/update-game-integrity.mjs --check
```

The browser scenarios compare the same seeded terminal engine state with and
without a blast, drive reset/close/reopen/difficulty and motion modes, and inspect
media requests. Screenshot evidence belongs in ignored `test-results/`.
