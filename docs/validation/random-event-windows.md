# Managed random-event windows

- Purpose: Keep random-event window lifecycle and event-local wiring consistent.
- Scope: Home event visibility, animation, deferred media, focus, geometry, dynamic windows, binding order, and regression checks.
- Last verified: 2026-12-27

## Lifecycle contract

Use the helpers in `scripts/home/events/runtime.js` for event visibility,
ARIA, media, animation and stacking.

Show managed windows inside the same `.window-stack` as apps. Bind static and
dynamically created windows to pointer activation so an exposed part of either
window can bring it forward. Test overlapping windows with real pointer clicks
and `document.elementFromPoint()`. A larger numeric z-index alone cannot prove
which window receives a click across CSS stacking contexts.

| Helper | Contract |
| --- | --- |
| `isManagedRandomEventWindowVisible(win)` | Requires a window without `is-hidden` and with `aria-hidden="false"`. |
| `showManagedRandomEventWindow(win, options)` | Returns whether it accepted the open. On a cold call it first loads the shared event stylesheet; only after that succeeds does it load deferred media, clear hidden/closing state, apply shared dialog semantics, update ARIA, place and raise the window, and start its opening animation. An already visible window is raised without resetting it. |
| `closeManagedRandomEventWindow(win, options)` | Returns whether closing started. Runs teardown, sets hidden ARIA state, and starts the closing animation. Actual hiding waits for animation completion. |
| `bindManagedRandomEventWindowAnimation(win, options)` | Stops click propagation, handles only the root's own open/close animations, clears animation classes, and hides/unloads a closed window. |
| `bindRandomEventButton(button, action)` | Prevents the default action and desktop click propagation before invoking an event action. |

Show options preserve exceptional event behavior: `isVisible` replaces the
visibility check; `onFront` handles an already visible window; `beforeShow`
prepares state; `position` replaces placement; `afterShow` handles focus or
post-open setup; `clearClasses` removes extra state; `animate: false` opts out
of the shared animation; and `clampAfterMediaLoad` handles changing media size.

Close options are `beforeClose` for timers or other teardown and `force` for
windows whose own state controls the hidden guard. Binder options are
`afterOpen`, `closingClasses`, `unloadImages`, and `afterClose`. Media unloads
before `afterClose`. Dynamic windows use `onClose` to replace default cleanup
with removal from both the DOM and their owning collection. Their removal must
release visibility guards so the event can trigger again.

## Registration and binding

Keep event-owned DOM listeners in its `registerRandomEvent` definition's
`bind()` field, after `run()`. Preserve the `id` then `forceOnStart` field order used
by the production-policy isolator for the Neko registration. Real developer debug flags stay separate; the data-driven alert family must not contain an armed `debug` or `forceOnStart` policy. Registration queues bindings; the single late
`bindRegisteredRandomEvents()` call runs them in registration order, then
empties the queue. This preserves initialization and document-listener order.
Do not invoke binding eagerly during registration.

The data-driven system alerts share one shell and bind it once outside their
individual registrations. Standalone and conditional events, including Feliz
Jueves, retain their dedicated binding sites. A new event must not attach a
second listener set to a shared shell.

## Style and cache contract

Static and dynamically created event roots carry `random-event-window`.
The base owns fixed placement, stacking, width defaults, hidden state and the
opening/closing rules. Override geometry with `--event-window-width`,
`--event-window-max-width`, and `--event-window-z`; override timing with
`--event-window-open-duration` and `--event-window-close-duration`.
Static event overlays outside a `random-event-window` must keep their initial
hidden rule in the eager base stylesheet when they can otherwise paint fallback
content before lazy event CSS arrives. Keep their active presentation in the
event stylesheet.

Keep body and image presentation scoped to the event. The original generic
image window uses `random-event-image-window`; its centered body and constrained
image styles must not leak into other windows through the shared base.
Brand's smaller windows retain their faster timing, and Biden Blast retains
its custom animation opt-out. App dialogs using `random-alert-window` also
carry the base class, so shared-shell changes need app-dialog regression checks.

A stylesheet-token change must reach the on-demand resource map and the
Administrator preview stylesheet list. Event and Administrator styles must not
return to the entry warm-up list. If `admin-controls.js` changes, bump its token
in the on-demand resource map too. Regenerate game integrity after changing
`main.js`; follow [home-loading.md](home-loading.md) and
[site-quality-gates.md](site-quality-gates.md).

## Vanishing popup geometry

The vanishing popup's frame controls disappear instead of minimizing,
maximizing or closing it. Capture their feature-owned clicks before the shared
toolbar listeners run; stopping propagation from a later bubble listener is
too late to prevent shared sizing behavior.

Every disappearing control keeps its layout box through `visibility: hidden`
and cannot accept pointer or keyboard input. The explosion remains a fixed,
pointer-transparent sibling above the popup. Its dimensions must never enter
the popup's layout or change the popup's original bounding box.

`tests/ui/vanishing-popup-layout.spec.mjs` measures the window and all five
controls after each click, including both Yes/No orders, every possible final
control, dragging, viewport-cap boundaries, motion preferences, the 1800 ms
playback boundary and repeat-open reset. Preserve these geometry checks when
changing shared toolbar handling or media placement.

## Named interactive graph containers

A labelled graph container with an adjustable slider uses a named `group`.
Keep the slider exposed to accessibility tools and keyboard input; a generic
container cannot carry the same accessible name, and an image role would hide
interactive descendants. `gradescope-curve-accessibility.spec.mjs` checks
prompt, adjustment and closed states with axe and real keyboard interaction.

## Regression checks

The Distress Signal receiver exposes its power as a named `progressbar`, with
`aria-valuenow` derived from the same clamped value as the visible fill through
charging, completion and reset. Its decorative minimap uses a named image role;
adjacent text supplies bearing, range and signal strength.
`distress-signal-accessibility.spec.mjs` checks those states at four viewports.
Wait for the upload alert's opening animation to finish before capturing it.

```bash
node --test tests/managed-random-event-windows.test.mjs \
  tests/random-event-lifecycle.test.mjs tests/random-event-cooldown.test.mjs \
  tests/gears-nest.test.mjs tests/random-event-debug-fixture.test.mjs
UI_TEST_PORT=4321 UI_TEST_OUTPUT_DIR=test-results/managed-events \
  npx playwright test --project=ui tests/ui/managed-random-event-windows.spec.mjs
```

The Node contracts cover migration completeness, binding placement and the
shared CSS rules. Behavioral helper tests exercise guards, hook ordering,
visibility overrides, media cleanup, custom removal, and ordered one-time
binding. The browser spec records animation starts before sampling their
properties, waits for natural completion, and enforces runtime diagnostics.
It checks four viewports, ordinary and interactive windows, focus, stacking,
clamping, chained placement, and dynamic Word/Brand creation and removal.
Synthetic managed windows must bind the shared animation lifecycle before
opening. Wait for `is-opening` to clear instead of attaching a late one-shot
`animationend` listener, which can miss an animation that already ended.

Complement those checks with the existing event suites:

| Behavior | Browser coverage |
| --- | --- |
| Shared alerts, conditional Feliz Jueves, event guards and previews | `admin-controls.spec.mjs` |
| Cold show callbacks, loaded media and chained result windows | `deferred-window-media.spec.mjs` |
| Media playback and teardown | `loop-video-lifecycle.spec.mjs` |
| Event-specific interaction and layout | `neko-stream.spec.mjs`, `lain-wired-chat.spec.mjs`, `red-tool-scrollbar.spec.mjs`, `nataraja-layout.spec.mjs` |
| Lois Griffin post windows: profile-gated Like and Dislike toggles (one reaction per profile), reactions shared globally through the Game Stats Worker (`GET`/`POST {apiBaseUrl}/social-posts/{eventId}/reactions`; the window renders the device cache at once, then the server state). A visitor's first press registers the profile once per device (`POST {apiBaseUrl}/social-profiles` with `{ id, name, icon }`; the token comes back once and is kept in `personalSiteSocialProfileV1`), then every reaction is sent as `{ profileId, token, reaction }` and the Worker supplies the displayed name and icon from its own record; a token the Worker refuses is dropped and registration tried once more. The Administrator sends `{ administrator: true, reaction }` under the Bearer proof instead. A profile registered from another device, a name outside the generator grammar or a blocked profile each get their own system row and the press is taken back; any other failure keeps the visitor's own reaction cached per device in `personalSiteSocialPostLikesV1` and `personalSiteSocialPostDislikesV1` so the press stays shown (one system row says so). Likers list and activity log | `social-posts.spec.mjs` |

For a broad migration, compare resolved styles of every root and descendant
against the baseline at 375×812, 768×1024, 1280×800 and 1440×900. Include hidden,
opening and closing rules under both motion preferences. This catches cascade
changes but does not replace real triggers, dynamic-window checks or visual
inspection. Keep screenshots and comparison output with temporary validation
artifacts, not in permanent task histories. Finish with the full site gates.

Earthquake is a noninteractive, whole-page event with no managed window; its pending load and active run participate in the registry visible count. See [earthquake-event.md](earthquake-event.md).

## Wikipedia link and confirmation

`wikipedia-donation` uses two static hidden managed alerts in `home.html`, bound in `events/prompts.js`, like the Modeling link alert. Its real donation anchor dismisses both windows without preventing navigation. Managed click propagation keeps the document's `newTabLink` listener from firing, as for Modeling. Maybe Later opens or raises the confirmation; Yes dismisses both, No closes the confirmation and nudges the link twice (120 ms down/up). Close or Escape on the confirmation returns without a nudge; on the first window it dismisses both. Focus starts on Maybe Later, because the alert opens unasked and a stray Enter must not follow the link. It moves to Yes, returns to the link after confirmation dismissal, and returns to the original connected element when the event ends, or blurs when that element is gone. There is no timeout.

Reduced motion skips window animation and the nudge, and keeps the existing gold halo behavior. The two logo sizes load only on activation, and the Credits entry's icon when Credits opens; no logo belongs in entry warm-up. Administrator derives the Wikipedia Donation label and preview from the registration. Reset Scene reloads and clears both windows. Test the real anchor, keyboard exits, interrupted presses, focus, repeat triggers and viewport/taskbar bounds with `tests/ui/wikipedia-donation.spec.mjs`.

Onett Car joins the standard catalogue with Trigger Now and no window preview.
Its lazy resources, game protection and shared Neko recovery follow
[onett-car-event.md](onett-car-event.md).

## Intro events

Home loads the registry eagerly and the selected scene on demand. The registry covers
28 events. C26 stands apart and takes closed-app launches. The other 27 participate in
the idle, click and Start-button pool. The 18 resident-Neko events also qualify for
a separate opportunity every 38–67 seconds while Neko is awake. C11 and C21 require
a roaming cat. A resident scene waits for an active Earthquake or Onett repair crew to finish,
and those crews yield while the intro scene has a claim on Neko. Starting a Brand Burns fight can enlist C15 directly.

| Eligible trigger | Events |
| --- | --- |
| Standard pool | C08 Pawprints, C17 Supply run, C29 Distant comet and wish, C31 Shooting stars, C42 Source terminals, C45 Icon identity crisis, C50 Water reminder, C73 Grooming cat, C75 Startled cat |
| Standard pool and awake-Neko opportunity | C01 Neko dismisses the alert, C02 Loose app, C05 Crooked window, C06 Neko opens an app, C09 Neko presses Later, C10 John Pork call, C13 Unsupported operation, C16 Infinity Blade run, C19 Evil eye, C20 Locust chase, C24 Falling thank-you window, C27 Candy trail, C53 Exploding icon, C76 Soot flees the cursor, C77 Scratching post |
| Both pools, only while Neko is already roaming | C11 Popup chase, C21 Clash Royale repair |
| Both pools and the start of an Apostle fight | C15 Apostle fight |
| Opening a closed app from a desktop icon | C26 Soot in the window |

The ordinary selection weight is 0.012. On the separate awake-Neko clock the
registry supplies 0.24. The shared runtime applies its probability modifiers,
chooses among eligible events, and respects its cooldown and capacity rules.
C26 gets an independent 5% chance when a desktop icon opens a closed app. A hidden
tab, a pause on natural events or another active intro scene prevents the roll.
The app must still open if the scene stops or fails. See the
[scheduler exemptions](random-event-frequency.md#exemptions).
A selected C06 needs room to place an app clear of visible windows. C15 can
join an existing fight and helps on five-second turns while the resident is awake.

Run `node --test tests/intro-events-*.test.mjs` for the registration, timing, window
and cleanup contracts. Run `node tests/intro-selected-browser.mjs` against a local
checkout for file-only Chromium playback. Check phone and desktop layouts with
reduced motion both on and off.

- For C02 and C53, use `document.elementFromPoint()` at the resting position of
  the displaced icon. Hover and click the real launcher there, then check that
  stopping the scene restores its original position.
- For C13, compare the settled alert's bounding-box bottom with the taskbar's
  top. The edges must touch. An awake Neko dismisses the alert unless the visitor
  takes it over. A sleeping Neko leaves it for the visitor.
- For C42, confirm pointer and keyboard input reach the underlying desktop while
  the source scrolls and that each terminal closes automatically.

Wall Breach centres its managed alert above the taskbar; decoration never changes its managed state. See [wall-breach-event.md](wall-breach-event.md).
