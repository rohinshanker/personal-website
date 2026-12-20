# Earthquake event

- Purpose: Preserve the approved silent tremor and interactive icon recovery.
- Scope: `scripts/home/events/{earthquake,event-run,displacement,carrying-crew}.js`, the Neko lease, lazy resources and Administrator event trigger.
- Last verified: 2026-12-11

Three visible desktop icons are selected at random. The 2.8 second, decaying
five pixel shake loosens them 650 milliseconds apart. They spin, bounce and
raise dust, landing in separate slots above the taskbar. After three seconds,
two decorative cats retrieve them at 350 pixels per second. There is no alert,
aftershock or sound. Windows and taskbar controls never fall.

Displacement retains each real node in its original DOM slot. Its accessible
name, tab order, hover, tooltip, focus and application handlers remain intact
through fall, rest and carrying. Spatial claims keep resting icons apart. An
icon lands on the lowest row with a spot clear of visible windows and of other
fallen icons, and only when that row lies below it: it never moves up the
screen or comes to rest under a window. An icon with no such spot keeps its
slot and another takes its turn; when none can fall, the tremor is the whole
event. Cats and their loads remain below open windows; cats never accept
pointer input or appear in the accessibility tree.

If the Neko icon falls, Home's own Neko retrieves it, waking first when asleep.
A chasing cat walks over and resumes chasing afterwards. Clicks on the bed
while it is borrowed queue until recovery completes. On interruption the bed
returns home and the cat resumes from its drawn position: a sleeping or returning
cat heads back to bed, and a chasing cat resumes chasing. Queued clicks apply
exactly once, including on interruption. Expired pawprints are never recreated.

Each run owns its animations, frame callbacks, listeners and layers. Completion,
replacement, page exit and resize return every icon to its original styles.
Resize ends recovery immediately so Home can reflow the original slots.
A fallen launcher retains its position until its click opens the app; game
launchers follow the same rule. An active game then ends the tremor. Gameplay
locks prevent activation; input to a game window ends the tremor in
the capture phase without consuming that input. Reduced motion uses fades and
has no shake or running cats.

The existing registry supplies standard probabilities, cooldowns, kind limits,
and seeded triggering. The event itself prevents activation and stops its run
when Administrator effects are off. Administrator lists
Earthquake automatically and its Trigger Now button runs the real event.
Earthquake CSS and all four scripts load on first use, never in entry warm-up.
Failed requests remove their resource element and allow the next trigger to retry.

## Verification

Run `node --test tests/earthquake.test.mjs tests/random-event-cooldown.test.mjs`
and `UI_TEST_PORT=4423 npx playwright test tests/ui/earthquake.spec.mjs --workers=1`.
Review fall, rest and bed-carry captures at 375×812 and 1280×800. Exercise Neko
asleep and chasing, keyboard activation, interruption, resource retry and the
Administrator trigger. Run the site quality gates before shipping.

The car and earthquake share `event-run.js` for run ownership and dust, and
mutually exclude pending loads and active runs. Earthquake retains its original
window-avoiding, downward-only landing search and two-cat recovery.
