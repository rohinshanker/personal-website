# A_earthquake-event__20261208 — Active

- Scope: An earthquake random event: some things on the desktop shake and fall, then Nekos come and pick them up.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-09
- Current State: Drafts are ready for the owner's review (built 2026-12-09 at the owner's request): two versions that play on the real Home page, under `docs/prototypes/random-events/drafts/earthquake/` on local branch `random-events/integration`. Nothing is on `main`, the event itself is not implemented, and the six open decisions below stay open until the owner has looked. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: Node tests for the shake, fall and recovery plans; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that clicks and hovers a fallen app and a fallen button with real pointer input and `document.elementFromPoint()`, activates them by keyboard, checks every element returns to its exact place, and covers a second trigger, a resize, a window dragged or closed mid-event and page exit under both motion preferences; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move the reusable fall-and-carry contract into a validation document, then delete this ticket and its queue row.

## Draft round (2026-12-09)

Agent-started record; the owner asked for drafts and has not read this section.

- Where: local branch `random-events/integration` at `28aa2c1`: `main` `eb723a2` plus the drafts and their review harness in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that branch and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`. The owner asked for the localhost to be opened when they ask, so no server is left running.
- Versions: `earthquake-a` "Tremor": an 800 ms tremor drops three icons, and two cats carry them home after three seconds; no warning, aftershock or sound. `earthquake-b` "The big one": a warning window, a 2.3 s quake, three icons and a taskbar button fall, an open window slides and tilts, four cats repair, and an aftershock drops one more icon; one quiet impact sound.
- Each version's gallery card lists its answer to every open decision below, so the owner can decide by looking.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-earthquake.spec.mjs` (31 tests) passes on that commit, and the coordinator rendered every version at 375×812 and 1280×800 and read the frames.
- Left open by the round: no title-bar button and no button inside a window falls in either version (decision 1); the shared kit can drop title-bar buttons and tests that, so a version can be added. Cats and the things they carry pass behind open windows, because Home draws the desktop and the taskbar below the window stack; drawing them above needs Home's layers restructured in the production build. A fallen icon can partly cover the label of a bottom-row icon. A resize is covered by the shared kit's spec, not this event's; page exit mid-event is not tested.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- An earthquake random event.
- Some things shake and fall.
- Nekos then come and pick them up.
- Fallen apps and fallen buttons stay clickable and hoverable (the owner's rule for every event in this batch).

## Existing code to build on

- The wall-breach event already shakes the whole page: `is-wall-breach-shaking` on `<html>` for 360 ms (`scripts/home/events/prompts.js`, `styles/home/random-events.css`). Share the shake code with it; the two events must still read differently (see `A_wall-breach-improvements__20261208`).
- The intro prototype has the recovery half: `looseApps().knock()` in `docs/prototypes/startup-animation/shared/scenes/ground.js` knocks an app off its slot and has the crew carry it home, and `shared/neko-actor.js` has `pickUp`, `putDown` and back carry. The prototype is untracked on `main` and frozen for the active ticket `A_startup-animation__20261114`; port what is needed into `scripts/home/`, do not load it from there.
- Production cats are `scripts/home/features/neko.js` (the roaming Neko and the 40-cat stream). They do not carry anything yet.
- The Onett car ticket (`A_onett-car-crash__20261208`) needs the same two mechanics: displaced elements that stay interactive, and a crew that carries them home. Whichever ticket is built first builds them once as shared code; the other reuses it.
- Registration, binding, cache tokens and the Administrator preview follow `docs/validation/random-event-windows.md`; on-demand loading follows `docs/validation/home-loading.md`.

## Constraints

- Fallen apps and buttons stay clickable and hoverable while they fall, where they lie and while a cat carries them. Move the real element with transforms; do not swap in an inert copy. Hover styles, tooltips, focus rings and keyboard activation follow the element.
- A fallen button still does its job: a fallen Close button closes its window, a fallen icon opens its app.
- Every element returns to its exact place, including after a resize, a second trigger, or its window being dragged, minimized or closed mid-event. A window closed while its button is on the floor reopens whole.
- A game in progress is not disturbed: no fallen game controls, no shake that costs a Minesweeper click or a Snake turn. The existing gameplay locks on random events apply.
- The cats are decorative: `aria-hidden`, no pointer events, taskbar still operable (`docs/validation/neko-stream.md`).
- Give the shake and the falls a reduced-motion form.

## Decisions the owner still has to make

1. What may fall: desktop icons, title-bar buttons, buttons inside open windows, taskbar items, whole windows.
2. How many things fall and how long the shaking lasts.
3. Where they land: the top of the taskbar, the bottom edge, or wherever they are stopped.
4. How long they lie before the cats arrive, and how many cats.
5. Whether there is a warning alert first or an aftershock after.
6. Whether there is sound.
