# Earthquake event

- Purpose: Preserve the approved silent tremor and interactive icon recovery.
- Scope: `scripts/home/events/{earthquake,displacement,carrying-crew}.js`, the Neko lease, lazy resources and Administrator event trigger.
- Last verified: 2026-12-10

Three visible desktop icons are selected at random. The 2.8 second, decaying
five pixel shake loosens them 650 milliseconds apart. They spin, bounce and
raise dust, landing in separate slots above the taskbar. After three seconds,
two decorative cats retrieve them at 350 pixels per second. There is no alert,
aftershock or sound. Windows and taskbar controls never fall.

Displacement retains each real node in its original DOM slot. Its accessible
name, tab order, hover, tooltip, focus and application handlers remain intact
through fall, rest and carrying. Spatial claims keep resting icons apart and
prefer floor slots clear of visible windows. Cats and their loads remain below
open windows; cats never accept pointer input or appear in the accessibility tree.

If the Neko icon falls, Home's own Neko retrieves it, waking first when asleep.
A chasing cat walks over and resumes chasing afterwards. Clicks on the bed
while it is borrowed queue until recovery completes. The lease restores the
borrowed image attributes and behavior on interruption.

Each run owns its animations, frame callbacks, listeners and layers. Completion,
replacement, page exit and resize return every icon to its original styles.
Resize ends recovery immediately so Home can reflow the original slots.
Gameplay locks prevent activation; input to a game window ends the tremor in
the capture phase without consuming that input. Reduced motion uses fades and
has no shake or running cats.

The existing registry supplies standard probabilities, cooldowns, kind limits,
Administrator effects control and seeded triggering. Administrator lists
Earthquake automatically and its Trigger Now button runs the real event.
Earthquake CSS and all three scripts load on first use, never in entry warm-up.
Failed requests remove their resource element and allow the next trigger to retry.

## Verification

Run `node --test tests/earthquake.test.mjs tests/random-event-cooldown.test.mjs`
and `UI_TEST_PORT=4423 npx playwright test tests/ui/earthquake.spec.mjs --workers=1`.
Review fall, rest and bed-carry captures at 375×812 and 1280×800. Exercise Neko
asleep and chasing, keyboard activation, interruption, resource retry and the
Administrator trigger. Run the site quality gates before shipping.
