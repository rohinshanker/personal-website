# Wall breach scouts

- Purpose: Preserve the approved scouts choreography and desktop interactivity.
- Scope: Wall breach opening, pure simulation, canvas, loading, Credits and cleanup.
- Last verified: 2026-12-31

The registered `wall-breach` keeps its interactive kind, standard probability,
triggers, window preview and preload target. Four 360 ms shakes start at 0,
1.5, 3 and 4.5 seconds. A 760 ms flash begins with the fourth shake. The alert
opens at the end of the flash, through the managed window's `position` hook.
The alert is centred horizontally; its top is half the taskbar's top coordinate, clamped
12 px inside the desktop. Placement precedes visibility.

`scripts/home/events/scout-sim.js` is the pure, fixed-step choreography. Its
pattern table is pinned by Node tests. `schedule()` assigns sixteen crossings
(fourteen below 600 CSS pixels) starting at 1.5×. Each launch adds
0.05× through Mikasa and 0.15× thereafter. The last launch reaches 3.05×
on desktop and 2.85× on phones. Each gap uses the previous scout’s speed.
Each actor's
flight, sprite and wire clocks scale together; smoke and flare use real time.
Erwin gallops on the taskbar line. Armin lands and fires upward at 750 sheet
pixels per second without gravity, leaving a red trail through the top edge.
Every flying scout emits white gas with a floor of 0.03 puffs per sheet pixel.
The soot event's `renderSootPuffSheet({random, shades})` supplies the same blobs;
its default random source and black palette preserve the soot event.

Mikasa lands after Armin leaves and stays at the alert's right end until the
other figures leave. She follows a dragged alert and leaves when it is too
high to stand on. Window hooks release when their target moves or closes.
The decorative canvas is aria-hidden and cannot receive pointer events.
All real desktop and alert controls retain their input handlers.

Motion preference is captured once per run. Reduced motion uses the draft's still tableau and 300 ms / 2600 ms / 600 ms
fade, hold and fade, with no shaking, flash or flight.

`loadWallBreachResources()` loads the stylesheet, ordered scripts and nine
sheets only at first use. Loading overlaps the opening; late or failed art
skips the scouts while the alert opens normally. Failed resource elements are
removed and may retry. No scout resources enter entry warm-up.

An answer or close releases the hooks and lets Mikasa take her exit; the
scene clears after its remaining smoke. The managed alert owns its inline
styles throughout: showing, dragging and bring-to-front retain their results
when the decoration ends. The scene never restores or writes those styles.

Resize, effects-off and page exit cancel the scene, remove its layer and drain
its listeners, timers, frame callbacks and animations. Resize and effects-off
before the alert appears leave the opening running and skip the scouts. An
open alert stays open after an interruption. Explicit `stopWallBreach()` also
cancels a pending opening, as does page exit. A second trigger while the event is active is ignored.
Reset Scene uses Home's reload contract. No additional event exclusion is applied.

Reduced motion opens the alert immediately, then awaits art for at most 5.26
seconds. If it arrives while the alert remains open and the scene has not been
interrupted, the tableau appears with its approved fades. Late or failed art
leaves the alert usable without a tableau.

The nine Credits entries use anchor-aligned idle strips. Credits scrolls inside
the available phone height; idle images load only while Credits is visible.
Regenerate or check them with
`node docs/assets-src/random-events/scouts/build-idle-strips.mjs --check`.

Run `node --test tests/wall-breach-scouts.test.mjs tests/credits-random-event-art.test.mjs tests/home-resource-loading.test.mjs`
and `npx playwright test tests/ui/wall-breach.spec.mjs tests/ui/credits-random-event-art.spec.mjs --workers=1`.
The browser spec samples drawn frames in page time, with real alert clicks,
persistent dragged placement and lifecycle accounting. A test that acts on one
moment of the scene holds it there: Mikasa stands for about 2 s and the tableau
shows for 3.5 s, less than a busy runner can take over a screenshot and an
accessibility scan. `start(page, { holdOnLanding: true })` and `holdTableau()`
park the run's own frame callbacks through the spec's `requestAnimationFrame`
wrapper, and `release()` lets them go; never wait on the live scene for a
moment that passes. Its frame budget is the
scene's own work in a frame (median under 8 ms, measured with
`performance.now()`); the interval between frames is recorded with the test's
attachments and not asserted, because a loaded runner drops frames by itself.

The 1280×800 and 375×812 seed-7 timing checks use recorded draft times for
Armin's landing and shot and Mikasa's landing, departure and exit, with 60 ms
of tolerance. A beat is read from the first drawn frame that shows it; the
simulation's 1/240 s steps do not move, but that frame can trail the beat by one
step of the run's clock, which is capped at 50 ms. Both earthquake/scouts
stylesheet orders must keep the decorative layer above the window stack at
z-index 9400.
