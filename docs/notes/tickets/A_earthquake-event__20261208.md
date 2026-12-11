# A_earthquake-event__20261208 — Active

- Scope: An earthquake random event: some things on the desktop shake and fall, then Nekos come and pick them up.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-10
- Current State: Second-round drafts are ready for the owner's review (built 2026-12-10 from his notes on the first round): "Tremor" as he approved it with his two changes, and a second version that shows his Neko-bed rule. They play on the real Home page, under `docs/prototypes/random-events/drafts/earthquake/` on local branch `random-events/integration`. Nothing is on `main` and the event itself is not implemented. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: Node tests for the shake, fall and recovery plans; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that clicks and hovers a fallen app and a fallen button with real pointer input and `document.elementFromPoint()`, activates them by keyboard, checks every element returns to its exact place, and covers a second trigger, a resize, a window dragged or closed mid-event and page exit under both motion preferences; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move the reusable fall-and-carry contract into a validation document, then delete this ticket and its queue row.

## Draft round two (2026-12-10)

Agent-written record of the owner's review and what was built from it; he has not read this section.

- Owner's review of the first drafts (2026-12-10): "tremor A looks good, just have the tremor last 2s longer and the apps fall off one at a time while the tremor is happening." And for every random event: "if the neko bed is ever knocked off, the neko should either wake up and bring it back, or if the neko is chasing the mouse it should walk over and do this."
- Where: local branch `random-events/integration` at `00dadd5`, in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/random-events-integration`: the drafts and their review harness are in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that worktree and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`.
- Versions: `earthquake-a` "A · Tremor": a 2.8 s tremor that dies away; three icons leave their slots at 0, 0.65 and 1.3 s while it shakes, lie for three seconds, and two cats carry them home. `earthquake-bed` "A · Tremor, Neko bed falls": the same tremor with the Neko bed among the fallen icons. Home's own Neko fetches it: asleep, it wakes, carries the bed home and goes back to sleep; chasing the pointer, it walks over, carries the bed home and resumes the chase. The crew carries the other icons. "The big one" (`earthquake-b`) is retired.
- The bed rule is shared code (`shared/kit/crew.js` and `displace.js`), so any draft that displaces the bed gets it. It needed a production change on the draft branch only: about 110 lines in `scripts/home/features/neko.js` (`reserveDesktopNeko()`, a lease that lends the real cat to an event and hands it back) and the matching cache token in `home.html` and `index.html`.
- Agents' choices where his words left a gap: a click on the bed while it is being fetched waits until the bed is home; a cat that was waking, napping, scratching or idle resumes the chase afterwards; under reduced motion the bed fades home; the tremor is silent.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-earthquake.spec.mjs` (25 tests), the shared kit's spec (27) and the Neko specs pass on that commit, and the coordinator rendered both versions at 375×812 and 1280×800, asleep and chasing, and read the frames.
- Left open by the round: only desktop icons fall (decision 1). Cats and the things they carry pass behind open windows, because Home draws the desktop and the taskbar below the window stack; drawing them above needs Home's layers restructured in the production build. Page exit mid-event is not tested.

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

Owner's review (2026-12-10) approved "Tremor" with a longer tremor and one-at-a-time falls. An agent reads that as accepting that draft's answers for now (icons only, three of them, 2.8 s, landing above the taskbar, three seconds then two cats, no warning or aftershock, no sound); confirm each at the final review.

1. What may fall: desktop icons, title-bar buttons, buttons inside open windows, taskbar items, whole windows.
2. How many things fall and how long the shaking lasts.
3. Where they land: the top of the taskbar, the bottom edge, or wherever they are stopped.
4. How long they lie before the cats arrive, and how many cats.
5. Whether there is a warning alert first or an aftershock after.
6. Whether there is sound.
