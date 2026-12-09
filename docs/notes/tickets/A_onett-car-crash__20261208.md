# A_onett-car-crash__20261208 — Active

- Scope: A random event that shows the car warning from Super Smash Bros. Melee, faithful to the game, then sends a car from Melee's Onett stage across the screen. The car crashes into apps and knocks them away; Nekos run in and put them back.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-09
- Current State: Drafts for the owner's review are being built (started 2026-12-09 at the owner's request): reviewable versions that play on the real Home page, under `docs/prototypes/random-events/drafts/onett-car/` on local branch `agent/random-events-onett-car`. Nothing is on `main`, the event itself is not implemented, and the six open decisions below are unanswered. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: A side-by-side of the warning and the car against captured game frames, signed off by the owner; Node tests for the path, hit and recovery plans; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that clicks and hovers a knocked-away app with real pointer input and `document.elementFromPoint()`, opens an app from its displaced icon, checks every app returns to its exact slot, and covers a second trigger, a resize and page exit mid-event under both motion preferences; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move the reusable knock-and-carry contract into a validation document and record the art's source and credit per `docs/validation/source-assets.md`, then delete this ticket and its queue row.

## Draft round (2026-12-09)

Agent-started record; the owner asked for drafts and has not read this section.

- Coordinator: Paseo agent `0ee19e8a` (workspace "Create open tickets for new random events"). Writer: not yet launched; waits on the shared kit (Paseo agent 628294c0, branch `agent/random-events-kit`).
- Baseline `random-events/baseline` (`8e8691a`): `main` `eb723a2` plus the review harness in `docs/prototypes/random-events/` (contract in its `README.md`). Local branches only; nothing is pushed.
- Each version answers this ticket's open decisions differently and lists its answers on its gallery card, so the owner can decide by looking.
- Draft art is original stand-in art with swap-in slots. No game, show or site art is copied.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- The car warning from Super Smash Bros. Melee, faithful to how it looks in the game.
- Then a car from "eagle onett" drives across the screen. An agent reads this as Melee's stage "Eagleland: Onett"; confirm.
- The car crashes into apps.
- Nekos run in and put the apps back.
- The apps stay clickable and hoverable while they are knocked away (the owner's rule for every event in this batch).

## Fidelity

"Faithful" is the owner's bar, so the warning is not drawn from memory or from a description. Capture reference frames of the warning and of the car from the game, keep them with the event's source files, and match shape, colours, flash timing and placement at an integer pixel scale. Record where each frame came from.

## Existing code to build on

- The intro prototype already does the second half: `looseApps().knock()` in `docs/prototypes/startup-animation/shared/scenes/ground.js` knocks an app off its slot and has the crew carry it home, and `shared/neko-actor.js` has `pickUp`, `putDown` and back carry. The prototype is untracked on `main` and frozen for the active ticket `A_startup-animation__20261114`; port what is needed into `scripts/home/`, do not load it from there.
- Production cats are `scripts/home/features/neko.js` (the roaming Neko and the 40-cat stream). They do not carry anything yet.
- The earthquake ticket (`O_earthquake-event__20261208`) needs the same two mechanics: displaced elements that stay interactive, and a crew that carries them home. Whichever ticket is built first builds them once as shared code; the other reuses it.
- Registration, binding, cache tokens and the Administrator preview follow `docs/validation/random-event-windows.md`; on-demand loading follows `docs/validation/home-loading.md`.

## Constraints

- Displaced apps stay clickable and hoverable, in flight, at rest and while a cat carries them. Move the real element with transforms; do not swap in an inert copy. An app launched from a displaced icon opens normally.
- The warning, the car and the cats are decorative: `aria-hidden`, no pointer events, taskbar still operable (`docs/validation/neko-stream.md`).
- Every app returns to its exact slot, including after a resize, a second trigger or the visitor moving windows mid-event. Page exit leaves nothing behind.
- The warning flashes in the game. If its real flash rate exceeds three flashes a second, fidelity and flash safety conflict; bring that to the owner before choosing.
- Give the event a reduced-motion form.
- The sign and the car are Nintendo's art. Follow `docs/validation/source-assets.md` for the source archive and runtime naming, and convert any animation per `docs/validation/media-formats.md`. Whether to ship ripped art or a redrawn likeness, and what line it gets in the Credits window, are the owner's calls.

## Decisions the owner still has to make

1. What "apps" covers: desktop icons only, or open app windows too. Agent's suggestion: icons are knocked away, and an open window in the path is jolted, not moved.
2. The car's path: one pass along a row of icons, along the bottom above the taskbar as on the stage's road, or a random height.
3. Which Onett vehicle, and whether it varies between runs.
4. Whether the event has the game's warning sound and a crash sound.
5. How far apps are thrown, whether they land on the taskbar or stay where they stop, and how many cats come.
6. Whether ripped game art is acceptable or the art should be redrawn to match, and its credit line.
