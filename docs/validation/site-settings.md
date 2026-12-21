# Site Settings

- Purpose: Define the shared motion preference and first-visit device notice.
- Scope: Entry, Home, Modeling, Video Editor, and browser test isolation.
- Last verified: 2026-12-21

The desktop and taskbar launch Site Settings through the internal `cursor` app
identifier. Its cursor row and Administrator help control retain their contracts.
The Reduce motion? Yes/No group announces its effective state with `aria-pressed`.

`scripts/home/core/motion-preference.js` runs synchronously after the charset and
viewport metadata, before all other scripts and styles on all four routes. It
alone reads the device motion query. `RohinMotionPreference` exposes the effective
query, choice setter, choice getter and device state. `rohin-os-reduce-motion`
stores `yes` or `no`; missing or invalid values follow the device live. Blocked
storage leaves a working page-local preference. Only localStorage events update
the choice, including removal and clear; sessionStorage events are ignored.
Listeners run only when the effective value changes.

Styles follow the root hook `data-reduce-motion="yes"`. Administrator shadow
previews mirror that hook on their stage and follow change notifications.
`homeUtil` delegates its query and predicate to the shared query. Loading cursors,
About, Snake, Sudoku and the Rohin Neko avatar follow live changes. Event runs
capture the effective state at start; a later choice affects subsequent runs.

Home checks the notice after activation and eager runtime readiness, when boot
windows have initialized. It opens only when both device and effective settings
reduce motion and `rohin-os-motion-notice-dismissed` is not `yes`. The manager owns
visibility, placement, stacking, Escape and focus return. Dismiss receives initial
focus. Closing a visible notice saves the dismissed flag; Disable Now also stores
`no`. Start closing other windows does not dismiss a notice that never opened.
Focus returns to a Site Settings launcher that is in view, or to Start when none
is. Opening the notice never scrolls the taskbar.

The notice uses the existing gold glow, is non-modal and has no opening animation.
Its app activity, dwell and trusted interactions do not feed random-event
selection. Bringing it forward preserves the previous app's dwell timer. It does
not register as an event or consume event capacity; natural events still run.

Run `node --test tests/motion-preference.test.mjs` and the browser
`tests/ui/site-settings.spec.mjs` for device, storage, listeners, live avatar
updates, notice lifecycle, scheduler isolation, geometry and focus contracts.
The Node guard scans shipped JS, CSS and HTML outside tests, docs, dependencies
and dot-directories, rejects device-query reads case-insensitively outside the
module, and requires its script on every route in the prescribed order.

Ordinary browser tests mark the notice dismissed in the shared fixture; feature
tests opt out with `motionNoticeDismissed: false`. Init scripts clearing
localStorage must restore `rohin-os-motion-notice-dismissed` to `yes` afterwards.
