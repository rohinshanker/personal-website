# Onett car event

- Purpose: Preserve the approved bottom-road van and Neko repair scene.
- Scope: Onett event, shared displacement and crew, lazy resources and credits.
- Last verified: 2026-12-20

The standard noninteractive `onett-car` event has no window, forced trigger,
weight override or developer debug policy. Gameplay locks, disabled effects,
and a pending or running earthquake prevent activation; earthquake reciprocates.
Administrator lists the event automatically and Trigger Now runs the real scene.

## Scene and loads

The warning lasts 199 frames at 59.94 fps (3.32 s). The triangle is steady;
the arrow has three 12/11/13/11/12-frame sweeps, separated by 11 dark frames.
The outer arrow ends eight pixels from the entry edge. The van travels at
2000 px/s, 250 ms after the warning, nose first from a random side. Its integer
scale is the smallest of two or three reaching the lowest exposed icon row;
under 600 px wide it stays at two.

Up to six hits reserve two places for buttons of open apps. Remaining places
use exposed desktop icons in travel order, with additional taskbar buttons
when icons run short. Start, tray and clock are excluded. Each load stays the
real element in its original DOM slot, preserving name, tab order, handlers,
hover, tooltip and keyboard behavior. Fixed-position taskbar loads retain a
hidden spacer. Throws travel 170 px along the road and land above the taskbar,
clear of other falling or fallen loads. Covered landings are permitted: a
window receives clicks on its covered region and the exposed load stays usable.

Non-game windows in the road move 52 px then return; the repair cat claws
toward the window. Active Minesweeper (safe reveal to
terminal face), Solitaire (first move to win), Sudoku (playing and unsolved,
including pause) and Snake (started to game over, including countdown and
pause) are never moved. Idle windows hosting those games are also never moved;
the overlay hole still begins only when the game starts. Minesweeper explosion
damage also protects its window.
A live clip-path hole keeps warning and van behind protected windows without
intercepting input or changing focus. Up to three decorative cats retrieve
loads at the existing crew speed. Home's Neko fetches its own bed through
`reserveDesktopNeko()`. Cats and their loads pass below windows.

## Lifecycle and resources

`event-run.js` owns waits, frames, animations, dust, layers and cleanup for both
car and earthquake. Resize ends the event, matching earthquake. Completion,
replacement, effects-off and page exit restore owned inline properties and
remove layers, spacers, listeners and animations. Reset Scene reloads Home.
Reduced motion keeps the warning and first arrow steady, omits the van, fades
loads to their landing positions and fades them home in sequence.

`loadOnettCarResources()` loads scripts, CSS, four pictures on
first use; none is warmed by entry. Failed resource elements are removed so a
later trigger retries. Audio elements start fetching at activation without
joining the readiness gate; failed audio retries on the next activation. Horn
and engine playback never gate choreography;
Administrator audio-off and the site's media mute apply. Stop pauses and
rewinds sounds. The engine peak at 0.495 s aligns with the pass midpoint.
Reduced motion still plays both sounds once.

## Verification

Run `node --test tests/onett-car-art.test.mjs tests/onett-car.test.mjs tests/earthquake.test.mjs` and
`UI_TEST_PORT=<free-port> UI_TEST_OUTPUT_DIR=test-results/onett-car npx playwright
test tests/ui/onett-car.spec.mjs tests/ui/earthquake.spec.mjs --workers=1`.
Run the site quality gates and the event, Home loading, Administrator, Credits
and Neko browser suites. Review warning, pass, rest, carry and protected-game
captures at 375×812 and 1280×800; check 768×1024 and 1440×900 for overflow.
Both source builders in `docs/assets-src/random-events/onett/` support `--check`;
the art check needs local Chromium and the sound check local ffmpeg. Node tests
never require either tool. Sound has not been reviewed by ear.

Regression faults in `tests/helpers/onett-mutations.mjs` are dormant unless
`ONETT_BREAK` names one; an unknown name fails. Every Node run checks that each
fault's marker occurs exactly once in its script. For example, run the car spec with `ONETT_BREAK=style`
and `-g 'same-turn take'`: it must fail its style assertion. `arrow`,
`arrow-limit`, `engine-delay`, `hit-label` and `label` target the Node car tests. Browser faults serve
modified local script responses; they never edit production files.
