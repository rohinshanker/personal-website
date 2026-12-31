# Site Quality Gates

- Purpose: Repeatable repository quality gates and rendered UI validation.
- Scope: Site JavaScript, generated artifacts, browser UI, repository secrets, and triage of a failing test.
- Last verified: 2026-10-18

Use the smallest relevant set while developing, then run the full suite before
shipping changes that affect site behavior.

The site is static HTML, CSS, and vanilla JavaScript. It has a package manifest
for test scripts but no bundled build step.

## When a test fails

Before changing anything, establish which of two things happened.

- **The test is stale.** The behaviour changed on purpose and the test, fixture
  or reference image was not updated with it. Find the commit that changed what
  the test pins (`git log` on those files since the last green run) and confirm
  the new behaviour is the intended one. Then update the test or reference
  through its own procedure; for screenshots that is "Regenerating" in
  [browser-visual-accessibility.md](browser-visual-accessibility.md).
- **The code is actually failing.** No intended change explains the result. Fix
  the code. Never edit an assertion or regenerate a reference to turn a real
  failure green.

A stale test fails the same way on every run. A result that comes and goes is a
timing problem; find the race before touching the test or the code.

Check how far back the failure goes (`gh run list --workflow <name>`) before
blaming the latest push: a gate that is already red fails every later push for
the same reason, and the release workflow deploys nothing while it is red. Say
in the commit message which of the two it was.

## Baseline

```bash
node --test tests/*.test.mjs
node scripts/check-no-secrets.mjs
npm run syntax:check
git diff --check
```

`npm run syntax:check` runs `node --check` over every `scripts/` JavaScript and
MJS file and every top-level `video-editor/` and `modeling/` one; the release workflow runs the
same script. An invalid modeling-file probe must fail the gate; the clean tree must pass. For
random-event changes, also run
`node --test tests/gears-nest.test.mjs tests/random-event-cooldown.test.mjs`.

Production scheduling policies are live site behavior. Ordinary Playwright
specs must import `tests/ui/deterministic.mjs`, which routes `scripts/home/events/prompts.js`
through the shared production-policy isolator in `tests/ui/helpers/random-event-debug.mjs`.
Use `routeHomeScript` from `tests/ui/helpers/home-script-routes.mjs` to instrument
the feature that owns a test bridge, and isolate production scheduling policies separately.
Focused forced-policy coverage may
retain only the event IDs it explicitly exercises through the helper's
`except` option. Keep the helper's production-ID contract test aligned with
the real event registry whenever a scheduling policy changes.
The shared fixture pauses natural events by default through the Administrator
pause switch. Specs exercising event triggers or the pause control opt in with
`test.use({ naturalRandomEvents: true })` at the narrowest applicable scope.
A test asserting that no event appeared opts in too; under the pause that
assertion passes by itself.

Keep tests independent of machine load:

- A Node test bounds counted work (operations, search nodes, draws) and injects
  its clock. A wall-clock limit is safe only on a median over many samples.
- A browser spec reading pointer cursor state may move before `load`. Initial
  `pageshow` preserves the pointer; only a persisted cache restore clears it.
  Hold a resource to test a pointer resting on text through `load`.

For a deterministic natural-event test, isolate its registered candidate instead
of relying on family registration order. Drive the real activity notification or
UI trigger so probability, cooldown, gameplay, and scheduling guards still run;
do not duplicate those decisions in a test bridge. Restore a temporarily narrowed
registry after synchronous selection.

After changing repository context, run:

```bash
node --test tests/context-system.test.mjs
```

## Biome formatting and lint

`npm run lint:biome` runs the pinned `@biomejs/biome` in check-only mode
(`biome ci .`) over the authored JavaScript, MJS, CJS, JSON, JSONC and CSS that
`biome.json` includes; the release workflow's `verify` job runs it after the
syntax check. It fails on an unformatted file, an unsorted import block, or a
lint error, and never rewrites source. Warnings do not fail the gate.

Scope: everything in the repository except lockfiles, the generated manifests
under `assets/`, the vendored 98.css at `style.css` (its custom-property
arithmetic does not parse), the generated `scripts/home/game-stats-backend.js`
and `workers/game-stats/src/issued-game-catalog.mjs`. HTML stays with the axe
suite. Style: two-space indent, double quotes, line width 100, the recommended
lint preset and the import organizer.

To fix locally, run `npx biome check --write .` (formatting and import order,
safe lint fixes) and repair the rest by hand. Keep these rules when repairing:

- A `vh`/`dvh` or `crisp-edges`/`pixelated` pair is a deliberate fallback, not
  a duplicate. Keep both declarations and put
  `/* biome-ignore lint/suspicious/noDuplicateProperties: <why> */` on the line
  before the second one.
- A `forEach` callback gets a block body; a loop that discards `Array.from`'s
  array becomes a `for` loop. Neither may change evaluation order.
- A counter used as a token increments on its own statement before it is read.
- Source-slicing tests read production scripts through
  `tests/helpers/home-scripts.mjs`, which moves a file-level IIFE body back to
  column 0 so declaration markers stay stable under the formatter's indentation.

## Generated artifacts

After changing a completion source declared in `scripts/lib/game-build.mjs`, regenerate and then
verify the public Game Stats build version:

```bash
node scripts/update-game-integrity.mjs
node scripts/update-game-integrity.mjs --check
node --test tests/game-stats-integrity.test.mjs tests/game-stats-worker.test.mjs
```

After changing `.ico` assets, regenerate and verify the app-icon manifest:

```bash
node scripts/build-app-icon-manifest.mjs
npm run app-icons:check
node --test tests/app-icon-manifest.test.mjs
```

After adding or removing a Study Resources PDF, regenerate and verify its
manifest:

```bash
node scripts/build-study-resources-manifest.mjs
npm run study-resources:check
node --test tests/study-resources-manifest.test.mjs
```

After changing shoot data in `scripts/home/modeling-portfolio.js`, regenerate and
verify the Home Modeling markup (see [modeling-portfolio.md](modeling-portfolio.md)):

```bash
node scripts/build-modeling-markup.mjs
npm run modeling:check
node --test tests/build-modeling-markup.test.mjs tests/modeling-portfolio.test.mjs
```

After adding or re-encoding media under a directory the conversion pipeline
covers, rebuild and verify its derivatives:

```bash
npm run media:optimize
npm run media:check
node --test tests/optimize-media.test.mjs tests/optimized-media-references.test.mjs
```

`npm run media:check` is pure Node and needs no encoder, so it runs in the
release workflow's `verify` job. The conversion rules, the per-file encoder
flags, and the looping-video contract live in
[media-formats.md](media-formats.md).

Every generator resolves the repository root from `import.meta.url`, so each of
these commands behaves the same from any working directory.

## Home feature modules

`home.html` loads ordered classic scripts, each with its own IIFE. The entry
page warms the same assets. There is no runtime concatenation or bundler.

| Path | Ownership |
| --- | --- |
| `scripts/home/core/dom.js` | Lookup helpers and seven shared desktop-shell lookups. Feature elements stay with their owners. |
| `scripts/home/core/windows.js` | Window positioning, focus, dragging, close wiring, and registered lifecycle, content, placement, media, viewport hooks, and active-window game keyboard dispatch. |
| `scripts/home/core/activation.js`, `activity.js` | Prerender activation/deferred media and feature activity notifications. |
| `scripts/home/core/util.js`, `pointer-cursor.js`, `static-noise.js` | Shared formatting, safe storage, banners, cancellable loaders, page activity, digit assets, cursor, and visual helpers. |
| `scripts/home/features/` | About, desktop, Gallery, Study, Game Stats, four games, Life Counter, Neko, Calendar, and Cursor. |
| `scripts/home/events/runtime.js` | Event registration, scheduling, managed-window lifecycle, viewport geometry, and activity routing. |
| Other `scripts/home/events/` files | Event-family state, DOM, assets, handlers, and registered behavior. |
| `scripts/home/admin/orchestrator.js` | Local promotional orchestration; `admin-controls.js` owns its dashboard. |
| `scripts/home/main.js` | Final boot, clocks, unload, event binding, and visibility handling. |

Publish an explicit frozen `window.homeX` contract and destructure dependencies
from their owners. A changing value needs a getter or an operation on its owner;
destructuring a primitive captures its initial value. Feature callbacks register
with the shared runtime instead of forcing a reverse dependency. Event media
watchers bind after all event families register; final viewport clamping runs
after feature-specific size adjustments.

A window is drawn scaled while its opening or closing animation runs, so its
`getBoundingClientRect()` is then not where it rests. Code that writes a
window's position, or lays it out by its size, measures it with
`readWindowRestRect` (`core/windows.js`), which undoes that scale about the
window's centre; a title-bar press finishes the opening animation first.
Never wait for the animation to end before placing a window: it would be
seen to move. `tests/ui/window-opening-geometry.spec.mjs` holds the
animation at each keyframe to check both. Three readers still take the
scaled outline and were not examined for a fault: a press on a corner-resize
handle, a double-click that expands or restores a window, and the event
runtime's fallback for a window with no written position. The scale is
undone about the centre, so an intro gag that squashes a window about its
bottom edge is measured about 6% of its height off while it lasts.

For a future extraction, move one owning region per commit with its DOM and
handlers. Update script order, entry warm-up, tests, and cache references together.
Use `tests/helpers/home-scripts.mjs` for source paths. Run module-contract and
load-order checks, then an unmodified-feature-script browser boot before repairing
text assertions. Namespace checks alone cannot catch missing free references,
lost callbacks, or copied state. Exercise open/close, focus, resize, and relevant
game or event transitions before moving the next region.

The game-build manifest seeds the four games and Game Stats and includes their
transitive Home contracts plus the Sudoku worker. Its tests enforce that closure.
Changes to other Home scripts require synchronized version tokens in both HTML
entry points. The public digest identifies a release and cache version; it does
not verify gameplay. See [leaderboard-result-verification.md](leaderboard-result-verification.md).

## Rendered UI

For visible UI changes, run `npm run test:ui` and `npm run test:visual`, then
serve the site locally and inspect the affected route, interactive states, and
responsive viewports. Reference screenshots, WCAG scanning, and the container
that regenerates baselines are documented in
[browser-visual-accessibility.md](browser-visual-accessibility.md). Confirm page boot has no console
errors, relevant controls remain keyboard accessible, and no overflow or
layout regression appears at compact and desktop widths. Keep task-specific
screenshots and observations in the active ticket; do not add them here unless
they change this reusable procedure.

## Workflow hardening standard

All three workflows in `.github/workflows/` hold to one standard, and
`tests/game-stats-deployment.test.mjs` fails the suite when a new or edited
workflow departs from it:

- External `uses:` references are pinned to a full 40-character commit SHA, with a
  comment directly above naming the action and its released version. All three
  files share one `actions/checkout` pin and one `actions/setup-node` pin. The
  local reusable browser workflow is loaded from the caller's exact commit.
- `permissions` defaults to `contents: read`; a job widens it only for itself.
- Every workflow declares a `concurrency` group keyed on `github.ref` with
  `cancel-in-progress: true`. Every executable job sets `timeout-minutes`; a
  reusable-workflow caller inherits its callee's bounded jobs.
- Every checkout sets `persist-credentials: false`, and every `setup-node` runs
  Node 24.
- `pull_request_target` appears nowhere.
- Entry workflows use `pull_request` plus `push` restricted to `main`. The
  browser workflow uses only `workflow_call` and is called once by the release
  workflow, so a pull request branch runs each gate once.

Both Worker and Pages deployment wait for fast Node, full slow Node, all fifteen
no-retry browser shards, and pinned visual checks. Preserve Worker-before-Pages
release ordering. Each gate runs once per push. The secret scan belongs to `secret-guard.yml` as
the script plus gitleaks; `tests/no-secrets.test.mjs` re-scans the same tree and
so stays in `npm test` alone. The Chromium download is cached on
`package-lock.json`, which pins the Playwright version; because that cache holds
only browser binaries, a cache hit still runs `playwright install-deps`.

To change a pinned action, resolve the tag to its SHA first:

```bash
gh api "repos/<owner>/<action>/tags?per_page=100" \
  --jq '.[] | select(.name|startswith("v4.")) | "\(.name) \(.commit.sha)"' | head -5
```

## Media formats and asset references

Ship photographs and opaque artwork as WebP (or JPEG), reserve PNG for pixel
art and images that need transparency, and ship video as H.264 `yuv420p` MP4
with `+faststart`, never HEVC. Animated artwork follows
[media-formats.md](media-formats.md): animated WebP by default, and a looping
`<video>` with an image fallback for the largest loops. File names carry no spaces. Every literal
`assets/…` reference in shipped HTML, CSS, and JavaScript, and every modeling
shoot file, must resolve with exact case because GitHub Pages is case-sensitive
and macOS is not; `tests/asset-references.test.mjs` enforces it.

Images inside initially hidden windows use `data-src`, carry intrinsic `width`
and `height` when their rendered size is fixed, and are activated by the
window's show path through `loadDeferredMedia` or `activateVisibleContent`.
The initially visible About window remains eager. Two kinds of exception exist
inside hidden windows, and an audit must count them separately: markup-eager
tags (the six Minesweeper and three Solitaire seven-segment counter digits,
plus the Leaderboard Profile reroll icon, whose file is already eager on the
desktop) and images whose boot-time render writes `src` (the Study Resources
tree and Life Counter, six each), which carry `src` at runtime without a
markup change. Lazily created gallery loader chrome also sets `src` on demand
and should be counted separately from initial markup. The Minesweeper
cell-number preload still starts only when that
game window opens. `tests/ui/deferred-window-media.spec.mjs` opens the affected
app windows and triggers the affected events for real through Admin Controls;
the Admin preview activates its clone itself, so a preview render proves
nothing about a show path.

Re-measure the static first-paint estimate with
`node docs/validation/assets/initial-load.mjs "$PWD" home.html`. The script
counts every `data-src` tag as not loaded at first paint; it does not model a
script that activates deferred media later in the same page load. Pair it with
a cache-disabled browser network capture when reporting user-visible load cost.
The 2026-09-27 reference comparison at 1440×900, current `main` `e76dc76`
versus the hidden-window deferral tip, was:

| Measurement | `main` | Deferral tip |
| --- | ---: | ---: |
| Static guaranteed first-paint estimate | 150 resources / 2,439 KB | 94 resources / 2,221 KB |
| Chromium full load, encoded transfer bytes | 176 requests / 3,853,868 B | 154 requests / 3,777,048 B |
| `bio-pic-720.jpg` request start, Fast 3G and 4× CPU | 222–224 ms | 222–223 ms |

The browser figures were stable across three local-server runs with cache
disabled; the capture waited through `load`, portrait decode, and 500 ms of
settling. The portrait timing confirms the eager preload-scanner path remains
equivalent to `main`.

```bash
# Opaque artwork or photo (use -resize W 0 to cap the width)
cwebp -q 80 in.png -o out.webp
# HEVC or oversized video
ffmpeg -i in.mov -vf "scale='min(1920,iw)':-2" -c:v libx264 -crf 26 \
  -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart out.mp4
# Confirm a PNG really uses transparency before converting it (YMIN=255 means opaque)
ffmpeg -v error -i in.png -vf "alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YMIN:file=-" -frames:v 1 -f null -
```

The deferred-media browser spec covers both the Admin Trigger Now path and cold
show callbacks. Trigger Now preloads the live DOM before invoking an event, so
it cannot alone detect a missing show-path loader. Keep the cold callback checks
and their assertion that source-less deferred images exist before each call.
Chained result callbacks are checked cold too; fixed-size markup counts remain a
separate Node contract. Screenshots are saved by path after finite animations
finish, so they survive the default reporter. A mutation removing the shared
managed-window loader must fail on Lain; removing
the Rohin Note loader must fail on that note. The Skill Check result instead
sets its icon `src` directly; its decode check does not depend on the redundant
loader call. Markup counts preserve the originally deferred fixed-size subset,
not a global intrinsic-size rule for responsive artwork. Restore mutations
before gates.

## Cache-busting tokens

Every local stylesheet and script tag in `index.html`, `home.html`,
`modeling/index.html`, and `video-editor/index.html` carries a `?v=` token, one
shared asset uses one token across all four routes, and the `index.html`
`homeWarmupResources` list mirrors the `home.html` tags exactly.
`tests/entry-point-cache-tokens.test.mjs` enforces all three.

When a referenced static script or stylesheet changes, update its token in every
entry point that loads it (and the warm-up list) in the same change, and repoint
any source test that pins the old literal. `scripts/update-game-integrity.mjs`
owns the `game-build-<hash>` token on `game-stats-backend.js`, `core/dom.js`,
and `main.js` in all three routes that load them; never edit those by hand.
Bump `sitemap.xml` `lastmod` for a route whose entry point changed.
