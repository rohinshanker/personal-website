# Automated Test Suite

- Purpose: Define test coverage, isolation, timing, and release acceptance contracts.
- Scope: Node behavior and source contracts, browser UI, Game Stats and Clash Royale Workers, generated artifacts, security, and CI.
- Last verified: 2026-12-31

## Test tiers

| Tier | Command | Contract |
| --- | --- | --- |
| Fast Node | `npm test` | Root `tests/*.test.mjs`: executable behavior, Worker/security/deployment tests, and meaningful literal contracts. Target less than ten seconds locally; never import the statistical corpus. |
| Slow Node | `npm run test:slow` | Full 500-seed Solitaire corpus, independent winning-path replay, solver success thresholds, diversity, and shuffle-distribution checks. Required in CI before deployment. |
| Browser | `npm run test:ui` | Real routes, responsive geometry, public controls, focus, keyboard, publishing, lifecycle, and accessibility. Zero retries. |
| Visual | `npm run test:visual` | Curated committed snapshots compared in the pinned Linux/arm64 container. Inspect diffs; never generate passing baselines automatically in CI. |

`tests/helpers/solitaire-deals.mjs` loads the actual Solitaire deal/solver
functions and supplies an independent legal-move replay. The fast tier verifies
a representative complete deal, winning replay, determinism, and bounded
fallback. The slow tier retains the complete population and original success
thresholds; moving a corpus must not reduce it or silently skip it.

## Source and behavior coverage

Home tests locate the owning scripts through `tests/helpers/home-scripts.mjs`.
Its readers (`readHomeScript`, `readHomeScriptText`, `readProductionScript`)
return each file-level IIFE with its body dedented to column 0, so a test that
slices a declaration by its text (`"\n\nconst name"`) is unaffected by the
formatter's one-level indent; read production scripts through them, not with
`readFile`, and write regexes against the formatted source (trailing commas,
wrapped arguments). A browser fixture that patches a served script composes
its edits with `replaceOnce` from `tests/ui/helpers/home-script-routes.mjs`,
which throws on a missing or ambiguous marker; a bare `String.replace` with a
stale marker installs nothing and only fails later, if at all. The boot entry is not a concatenated runtime. Contract tests verify ordered
script membership, exports, dependencies, game-build inputs, and generated
references. Behavior tests execute the actual production implementation through
a focused VM/function seam; browser tests drive the real UI.

Keep literal tests for wiring, required copy, forbidden secrets, generated
references, and compatibility limits. Exercise state transitions, side effects,
error mapping, timing, and DOM geometry through execution. A CSS or function-body
regex does not prove the browser behaves correctly. Cache-token consistency
belongs to `tests/entry-point-cache-tokens.test.mjs` and build-integrity checks;
feature tests check asset wiring without duplicating historical version strings.

| Area | Coverage contract |
| --- | --- |
| Game Stats client | Session creation, classification, record handoff, queue/persistence, protected publishing, refresh/authentication/status transitions, and browser publishing flows. |
| Workers and D1 | Origins, validation, proofs, expiry, idempotency, concurrent consumption, rollback/failure, SQL aggregation/ranking, freshness, rate limits, and deployment compatibility. |
| Core games | Legal controls, lifecycle, completion/loss, exact-once recording, publishing, timer/history, generation, and responsive presentation. Keep game-specific rules visible in tests. |
| Administrator sign-in | Credential submission, current/expired proof, deferred completion-dialog authentication, stacking/focus, profile reset, and protected queue retention. |
| Random events and media | Scheduling eligibility, weighted cooldowns, active-window contracts, registration/cleanup, decoded media, and hidden-window playback. |
| Routes and assets | Entry, Home, Modeling, Video Editor, exact-case asset existence, metadata, shared references, generated manifests, and packaging. |

A coverage percentage describes only loaded modules. Node does not cover
browser controllers merely because it reads their source or because they are
split into separate files. Add meaningful thresholds only for executable
production modules, with branch/error cases and explicit exclusions.

## Browser fixtures and timing

All specs import `tests/ui/deterministic.mjs`; shared support belongs in
`tests/ui/helpers/`. Use `REVIEW_VIEWPORTS` for 375×812, 768×1024, 1280×800, and
1440×900, plus meaningful breakpoint pairs. Keep unique sizes only when their
behavior is actually asserted. The source-import contract prevents new specs
from bypassing the shared diagnostics and isolation.

The fixture installs the generated Game Stats configuration with an empty API
base URL, pinned Sudoku worker randomness, production debug flags, and the
local Sky generator response on the browser context. Popup pages inherit these
routes. Backend scenarios opt in with
`installGameStatsBackend(target, { apiBaseUrl, buildVersion })`; its default
build version comes from the generated configuration. Do not duplicate the
configuration reader or hard-code a historical build hash in a scenario.

Natural random events are not pinned by the fixture. A spec that opens windows,
wins a game, or opens the Calendar pins `Math.random` in its own init script
(`() => 0.999999` stops every natural trigger), including every test in the file
that boots Home. A pinned spec that can win a game or open the Calendar also
registers `markFelizJuevesShownToday` from `helpers/feliz-jueves.mjs` after any
init script that clears storage, because the pin lets the Thursday Feliz Jueves
fallback run on a real Thursday. Verify by faking a Thursday with a temporary
`Date.prototype.getDay = () => 4` init script.

Preserve intentional backend-mock scenarios while preventing accidental
production calls. A test must supply its own local/mock publishing responses;
a configured production URL is not a test backend. Attach diagnostics to the browser context before any page navigates, then
assert console, runtime, delivery, and HTTP errors during teardown. This includes
a popup's first navigation; attaching listeners after its `page` event misses
those early network failures. Only exact `net::ERR_ABORTED` cancellation is
excluded. Expected synthetic failures need exact assertions and narrow cleanup
with `consumeDiagnostics`; every unconsumed entry still fails teardown.

Default local mocks use `servedFile(path)` and answer only on
`TEST_SERVER_ORIGIN`, derived from the same configuration as Playwright. A matching
path on another host or port must be blocked. `KNOWN_REMOTE_EMBEDS` lists exact
remote origins, paths, and request kinds; adding a URL to product source does not
automatically approve it. The Sky generator stand-in matches its exact endpoint
and generator query. A later explicit scenario route can supply its controlled
response. Do not filter a whole endpoint, origin, or error category to obtain
green tests.

Negative diagnostic probes assert the exact captured failure before calling
`test.fail()`. The expected failure must come from automatic teardown. If the
collector stops observing the error, the body assertion must remain an ordinary
failure; if enforcement is removed, the probe must become an unexpected pass.
Marking the whole probe as expected to fail can conceal either regression.

Advance controlled timer behavior with Playwright Clock. Use visibility,
classes, animation completion, request completion, or state polling for async
UI work. Avoid `waitForTimeout` and elapsed wall-clock cadence limits. A frozen
`Date` does not pause intervals or finish image decoding.

Before advancing time past a mocked session expiry, await and assert the browser's
normalized session state. Completing `route.fulfill()` confirms transport handling;
it does not establish that the application has consumed and validated the response.

For Node eligibility tests, advance the existing controlled clock from a mocked
timer callback and assert the scheduled delay. A real timer can wake before the
exact wall-clock deadline; sleeping for that delay does not establish eligibility.
Keep the production timing rules unchanged and restore timer mocks after each test.

A Node test must not count event-loop turns while `crypto.subtle` work is
outstanding. The thread pool answers a hash in real time, so a slow runner
spends the turns before the answer arrives and the test goes on as if the page
had already acted. Take each turn with `settledTurn` from
`tests/helpers/settled-turn.mjs`, which waits that work out. To find an exposed
test, answer every `crypto.subtle` call a few hundred turns late from a
`--import` preload that wraps the `SubtleCrypto` prototype; a test that then
fails or hangs counts turns across real work.

A Node test that waits for several steps of the code must not leave one of the
code's own real timers running across them. A scene's 280 ms recovery timer
removed a window that a test still expected, once a busy machine took longer
than that between the first close and the check (C42 in
`tests/intro-events-sky.test.mjs`). Hold such a timer in the test and count it.

A spec must not depend on how long a Playwright call takes. Recording a DOM
snapshot around every call once slowed each one, and nine tests passed only
because of it. The shapes to avoid:

- Reading runner-side state (a mock's recorded requests, `diagnostics`) straight
  after the page action that causes it. The request or event arrives later, so
  poll the record itself.
- Polling a state that already holds before the work starts, such as "idle"
  before a load begins as well as after it fails.
- Checking once (`isVisible()`) for something the page shows later, such as the
  stats window a beaten record raises about 440 ms after the win. Wait for it,
  and close it before playing on: it opens in front of the game and can cover
  the next cell a test presses.
- Comparing exact rectangles while the window's opening animation still scales
  it. `settleWindowAnimations` in `tests/ui/helpers/rendered-site.mjs` waits
  for the window; headless Chromium counts that animation in frames, so a
  loaded machine stretches it well past its 260 ms.
- Clicking a control in a window that is still opening. The window scales in
  steps, and `locator.click()` goes ahead when two frames fall in one step. A
  press on one step and its release on the next land on different elements,
  so Chromium sends the click to their common ancestor and the control never
  hears it. Wait for the window with `settleWindowAnimations` first.
- Writing `scrollTop` while Chromium still animates a keyboard scroll. The
  write does not stop the animation, and the rest of its travel is applied
  afterwards. Poll the scroll to its end first.
- Spending a hand-cranked clock's budget on a Web Animation. `element.animate()`
  keeps real time whatever the page clock says. `advanceOnettUntil` in
  `tests/ui/helpers/onett-review.mjs` holds each step to real time while a
  finite animation runs; a new crank must do the same.
- Acting straight after a viewport change that the page has not heard.
  Playwright's `setViewportSize` returns before the page hears `resize`, and
  the late event lands on what the test just did: it closes a menu, or moves a
  window that is still opening. The fixture makes `page.setViewportSize` wait
  until the page has heard the new size (`hearViewportChanges` in
  `tests/ui/helpers/rendered-site.mjs`, proved by
  `tests/ui/viewport-change.spec.mjs`). A further page a spec opens itself is
  not covered; pass it to `hearViewportChanges` first.
- Reading a style that a CSS transition is still changing, under a paused page
  clock. `page.clock` drives timers, not transitions, and a transition's first
  frame still reads its starting value: Sudoku's Play button reads
  `visibility: hidden` until the second rendered frame of its fade. Wait for
  the element's animations with `settleWindowAnimations`.
- Waiting in real time for a state the page holds for a set time, such as the
  two seconds the Onett car rests. A slow machine spends the wait before the
  state arrives. Hold the page clock and step to the state (`advanceOnettUntil`).
  An axe scan needs running timers. Hold the scene at the transition while
  the clock runs for the scan, then pause the clock before releasing the
  scene (`holdBedForScan` in `earthquake.spec.mjs`). When several icons move
  in one phase, check the target's displacement at the click. An icon can
  already be home while the crew is carrying another.
- Polling from the test for a moment that a deadline in the page follows.
  `expect.poll` backs off to a second between tries, and Sudoku gives up on a
  held restore three seconds after the window opens. Have the page take the
  reading itself, on a timer set beside its own (`watchSudokuLoader` in
  `tests/ui/result-loss-acceptance.spec.mjs`), and check that the test still
  fails on the page it guards against: a first repair that only read sooner
  released the restore before the loader ended and passed a broken page.
- Writing a scroll position while the page still owes a scroll of its own. The
  video editor focuses a newly opened effect tab and scrolls it into view on
  the next frame. Wait for the focus first.
- Reading a video's natural size before its metadata has loaded. Poll
  `readyState` first.
- Leaving a second page open once it has shown what it was opened for. It can
  still owe a write to storage the pages share: a Sudoku page whose restore
  was refused saves again when that settles, over the first page's newer save.
  Close it.
- Bounding a click's elapsed time closely. Elapsed time includes whatever else
  the runner is doing: a click that did nothing took 146 ms on two busy cores.
  Such a limit can only catch a freeze of another order (`NON_BLOCKING_MS` in
  `tests/ui/sudoku-generation.spec.mjs`). To show that work left the page's
  thread, read in the same task what the click left behind (`clickAndRead`
  there): nothing else has run when the click returns.
- Pausing a running page clock at an instant chosen a call earlier.
  `page.clock.pauseAt` refuses an instant the clock has passed, and a runner
  stalled for a tenth of a second passes it. `pauseClockSoon` in
  `tests/ui/helpers/rendered-site.mjs` reads the page's time and reads it again
  after a miss; `tests/ui/clock-pause.spec.mjs` proves it. A clock installed at
  the instant it is then paused at is the same race: install it a second
  earlier (`vanishing-popup-layout.spec.mjs`).
- Asking on every frame that a moving element is the one a press would reach,
  when the page draws something above its path on purpose. The cat's icon
  hides the icon that falls past it for about a millisecond, so one run in
  fifteen sampled that frame. Count such frames apart from real misses and
  bound them (`BEHIND_ICON_FRAME_LIMIT` in `earthquake.spec.mjs`).

Keep screenshots for reviewed visual baselines or documented review evidence.
Automatic failure screenshots and traces cover routine failure diagnosis.
Independent tests own their browser/storage/mocks and output paths so
`fullyParallel` remains safe; do not reuse a shared screenshot filename or a
production player profile across concurrent cases.

## Speed

The browser suite is CPU-bound, so its settings are chosen for CPU time.

- **Trace.** `playwright.config.mjs` keeps a trace only for a failed test, and
  without DOM snapshots or the filmstrip: recording those for every passing
  test doubled the suite's CPU time. A failed test still gets its screenshot,
  action log and console messages. Playwright 1.61 records the network log
  only together with snapshots, so that is left out too; the `diagnostics`
  fixture still reports failed requests in the test's own error. For the full
  trace, rerun the failures with
  `npx playwright test --project=ui --last-failed --trace on`; CI does that in
  the same job.
- **Test server.** `tests/ui/static-server.mjs` serves the checkout over
  keep-alive connections; `tests/ui-test-server.test.mjs` is its contract. It
  serves no byte ranges and no directory listings, refuses a request whose
  `Host` is not its own, and never serves a dot-prefixed path or a symbolic
  link that leads to one or out of the checkout. Home loads from
  it in about a quarter of the time `python3 -m http.server` took, and that
  server dropped connections when every worker loaded at once.

Compare CPU-seconds (`/usr/bin/time -p`) or paired runs of one sample when
measuring a change. Other sessions on the same machine distort wall-clock time.

## CI and deployment

`game-stats-worker-release.yml` owns PR, main-push, and manual release runs.
Its `browser` job calls `ui-layout.yml` at the same commit. The latter has only
`workflow_call`, so a push or PR does not launch duplicate browser suites.
On `main`, the deploy jobs wait behind `approve-release`, a `production`
environment gate the owner approves by hand; pushing to `main` runs every check
but publishes nothing until then. A newer push still cancels a run that is
waiting for approval.

The UI job runs fifteen shards, two workers per shard, with `fail-fast: false`
and `retries: 0`. Tests are individually parallelizable. Each shard uploads a
separate trace/failure-media/HTML-report artifact; the visual job runs in the
pinned ARM container. A failed shard remains a failure instead of being hidden
by a retry. On GitHub's runners a shard takes two to five minutes from start to
finish, setup included (2 min 09 s to 4 min 47 s in run 52724523759 of
2026-12-30).

When a shard's tests fail, its next step runs only those tests again with
`--trace on` into `test-results/full-trace`, beside the first run's artifacts.
That step is for diagnosis: the job has already failed, and a test that passes
the second time is still a failure. It skips itself when the first run recorded
no failed test, because `--last-failed` with an empty record runs everything.
The upload action leaves out dot-files, so `.last-run.json` is never in the
artifact; the first run's failures are in the HTML report and the job log.

The first mutation, `deploy-worker`, requires `verify`, `slow`, and `browser`
to succeed, including every browser shard and the visual job. Pages packaging
then depends on the compatible Worker transition, and Pages deployment depends
on packaging. Preserve this ordering, main-only deployment, superseded-revision
checks, scoped permissions, and secret checks. Never add `always()` to a
mutation job to bypass a failed dependency.

Local workflow-contract tests verify configuration, not execution by GitHub.
Confirm the changed release graph in a successful Actions release. Three
consecutive successful main browser matrices provide the stability acceptance
signal for the no-retry suite. Do not manufacture unrelated pushes to create it.

A failure seen only on a runner is reproduced in the pinned Playwright container
held to two CPUs, not by loading this Mac: start it with `docker run --cpus=2`
on the worktree with `/repo/node_modules` in a named volume, run `npm ci` inside
it, then run the test with `--workers=2 --repeat-each=<n>`, or the Node file
with `node --test --test-timeout=<ms>`. Tests that need the Worker's own
binaries fail there for want of a Linux install and say nothing about the code.

The container is linux/arm64, where Playwright's browser is a plain Chromium
build: it plays no H.264 video and its `window.find` returns false. The 27 tests
that play a video or find text in the page fail there in every pass
(`carousel-video-playback`, `lancer-battle-result-playback`, `nataraja-layout`,
`minesweeper-blast-scroll-lock`, one test each of `modeling-portfolio` and
`runtime-diagnostics`) and say nothing about the code. A failure that comes and
goes there is the one to chase. Before pushing a change to the tests, run the
fifteen shards there a few times over: three passes found four races that
three release runs had not yet met.

## Repeatable validation

Use focused tests while editing, then run the final affected matrix:

```bash
npm test
npm run test:slow
npm run syntax:check
npm run test:ui
npm run test:visual
node scripts/check-no-secrets.mjs
npm run game-stats:integrity:check
npm run app-icons:check
npm run study-resources:check
npm run modeling:check
npm run media:check
git diff --check
```

Run `npm --prefix workers/game-stats run deploy:check` for Worker/config changes.
Run `npm run game-stats:deployment:local-check` when checking build compatibility;
a deployed-build mismatch is release state, not a unit-test failure.

To reproduce an individual CI shard locally, assign a unique port/output path:

```bash
CI=1 UI_TEST_PORT=4281 UI_TEST_OUTPUT_DIR=test-results/shard-1 \
  PLAYWRIGHT_HTML_REPORT=test-results/shard-1/report \
  npm run test:ui -- --shard=1/15 --workers=2
```

Give each other shard its own port, output path, and HTML report directory when running several concurrently.

Run the pinned visual container after the local UI shards finish. Concurrent
host browser shards can slow the container's local asset delivery enough to hit
navigation or image-settling timeouts. Preserve traces and rerun in isolation to
test resource contention before changing timeouts or baselines. CI jobs use
separate runners.
For UI changes, inspect screenshots and semantic state from the actual routes
at the four review sizes and relevant breakpoints. Check keyboard/focus,
overflow, hidden controls, console errors, exceptions, and failed requests.
Keep transient reports under ignored `test-results/`, `playwright-report/`, or
`.playwright-cli/`; the committed visual baselines are durable.

### Layout and lifecycle repair guidance

- Locate the unique visible control before reading its nearest frame. Hidden
  duplicates can make a generic descendant measure the wrong geometry.
- Wait for opening/closing animations to finish before exact rectangle checks.
  If production branches on `animationName`, use a matching `AnimationEvent`.
- Check computed opacity for elements that fade while staying in the layout.
  [Playwright visibility](https://playwright.dev/docs/actionability#visible)
  treats `opacity: 0` as visible; a bounding-box assertion does not prove that
  the visitor can see an element.
- Wait for non-zero decoded sprite dimensions before canvas sampling. Image
  completion alone does not guarantee a carousel's loading state has settled.
- The test server does not serve byte ranges. For a later video frame,
  wait for presented playback progress and pause it; do not assume assigning
  `currentTime` successfully seeks. Assert actual canvas pixels before keeping
  a decoded-media screenshot.
- Read timer-sensitive state atomically under a paused clock; polling followed
  by a separate read can race with a scheduled mutation.
- Classify failures as product, test, data, or environment problems. Preserve
  diagnostic evidence, repair the smallest cause, rerender, and retest. Never
  raise timeouts or update snapshots as the first response to a failure.

## Coverage limits

- Chromium is the automated browser target; resized desktop coverage is not
  real touch or Firefox/WebKit coverage.
- SQLite-backed D1 tests execute SQL, but the adapter does not prove the deployed
  Cloudflare runtime's scheduling or concurrency semantics.
- Behavior conversion is focused on Game Stats, Administrator sign-in,
  Minesweeper, and Solitaire victory. Other source-heavy controllers, including
  Gears and Video Editor, still need execution coverage for additional paths.
- Entry navigation/cancellation, generic app-window focus restoration, full
  client HTTP-status tables, updater mutation/error fixtures, and uncommon
  security/configuration branches need domain-specific coverage beyond general
  boot and source checks.
- Axe checks the driven states and retains the exact pre-existing Solitaire
  nested-interactive exception. It is not a complete accessibility audit; see
  [browser-visual-accessibility.md](browser-visual-accessibility.md).

Onett Car joins the standard catalogue with Trigger Now and no window preview.
Its lazy resources, game protection and shared Neko recovery follow
[onett-car-event.md](onett-car-event.md).

Wall Breach geometry, input, lazy loading and callback cleanup are covered by `tests/ui/wall-breach.spec.mjs`; see [wall-breach-event.md](wall-breach-event.md).

The shared fixture suppresses the one-time Site Settings motion notice. After any init script clears localStorage, restore `rohin-os-motion-notice-dismissed` to `yes`; only `site-settings.spec.mjs` opts out with `motionNoticeDismissed: false`. See [site-settings.md](site-settings.md).
