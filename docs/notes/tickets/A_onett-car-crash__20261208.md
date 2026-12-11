# A_onett-car-crash__20261208 — Active

- Scope: A random event that shows the car warning from Super Smash Bros. Melee, faithful to the game, then sends a car from Melee's Onett stage across the screen. The car crashes into apps and knocks them away; Nekos run in and put them back.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-10
- Current State: A third-round draft is ready for the owner's review (built 2026-12-10 from his second review; see "Draft round three"): one version, "Bottom road", with the warning marker and the black van taken from Melee footage. It plays on the real Home page, under `docs/prototypes/random-events/drafts/onett-car/` on local branch `random-events/integration`. Nothing is on `main` and the event itself is not implemented. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: A side-by-side of the warning and the car against captured game frames, signed off by the owner; Node tests for the path, hit and recovery plans; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that clicks and hovers a knocked-away app with real pointer input and `document.elementFromPoint()`, opens an app from its displaced icon, checks every app returns to its exact slot, and covers a second trigger, a resize and page exit mid-event under both motion preferences; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move the reusable knock-and-carry contract into a validation document and record the art's source and credit per `docs/validation/source-assets.md`, then delete this ticket and its queue row.

## Draft round three (2026-12-10)

Agent-written record of the owner's second review and what was built from it; he has not read this section.

- Owner's review of round two (2026-12-10): "ensure the warning has the red arrow that points next to the exclamatino symbol, and have it last for a couple more seconds. note that if the car hits a window for an active game, it should not be disrupted."
- Where: `random-events/integration` at `6a5a0c1`, same worktree, harness and version id (`onett-car`) as round two.
- The warning: the triangle now stays steady and a red arrow beside it blinks at three positions stepping towards the edge the van will come from, three sweeps in 3.32 s (round two: four flashes of the triangle in 1.4 s). The arrow's shape, size, spacing and timing were measured on three stills of the game's warning, kept in `docs/assets-src/random-events/onett/` with `SOURCE.md`: 12 frames on, 11 off, 13 on, 11 off, 12 on at 59.94 frames a second. On a narrow screen the triangle sits far enough in for all three positions to show. Under reduced motion the triangle and the first arrow position show steadily for the same time.
- A game in progress: a window whose game has started and not ended (Minesweeper after a first safe tile, Solitaire after a move, Sudoku while playing, Snake once started, and the interactive event games while they hold the gameplay lock) is not shoved, and the warning and van are not drawn over it; they pass behind its rectangle, which follows the window if it moves. Its desktop icon and taskbar button can still be thrown. A game window with no game in progress is treated like any other window.
- Agents' choices where his words left a gap: three sweeps; "not disrupted" read as neither moved nor covered, so on a phone whose in-progress game covers the road the warning and van are hidden behind it and only the thrown apps show.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-onett-car.spec.mjs` (27 tests) and `tests/onett-car-art.test.mjs` pass on the writer's commit; the coordinator recorded the arrow frame by frame from both sides at 375×812 and 1280×800, and a pass with Minesweeper in progress in the road (window not moved, timer running, revealed tiles unchanged).
- Left open by the round: whether the car may start at all while a desktop game is in progress is a production question; the draft's Play button always starts it.

## Draft round two (2026-12-10)

Agent-written record of the owner's review and what was built from it; he has not read this section.

- Owner's review of the first drafts (2026-12-10): "for the car do B, and try to recreate the exact car alert & use one of the car assets (the black van, or another one that has both left and right side images so that the car can come from either side) from the wiki to make this look exactly like the in-game version. also, have the asset of the car be taller, so when on the bottom row it will also hit the bottom row of apps. [...] add the warning marker and the van sprite to credits as well, and find me a youtube video/image that shows exactly what the warning marker looks like."
- Where: local branch `random-events/integration` at `00dadd5`, in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/random-events-integration`: the drafts and their review harness are in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that worktree and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`.
- Version: `onett-car` "Bottom road" replaces both first-round versions. The marker flashes four times in about 1.4 s on the side the van will come from, with one horn beep; the black "RUNAWAY" van then crosses just above the taskbar from either side (the seed picks; "From the left" and "From the right" replay it), 134 px tall at twice its source size, so it throws the bottom row of icons as well as the taskbar buttons in its lane and shoves a window standing there. The apps land above the taskbar and cats carry them home.
- The art, and what the search found: no wiki has the van or the marker as a separate image, and none shows the van's other side. Both were taken from video stills of the game, kept in `docs/assets-src/random-events/onett/` with their sources in `SOURCE.md`: the van from the thumbnail of `https://www.youtube.com/watch?v=EQmlRaJMjFg`, the marker from `https://www.youtube.com/watch?v=SdMvR3ZYm7k` (visible at about 0:07, 0:23 and 0:36; times read from the video's preview frames, not from watching it). The marker is redrawn as an SVG to the still's measurements; the van is cut from the still and reduced to eight greys; its other side is the mirror image with the lettering turned back. `drafts/onett-car/build-art.mjs` rebuilds all four runtime files.
- Agents' choices where his words left a gap: four flashes (the game's rate is not documented anywhere found); the horn is synthesised, one beep, and nobody has listened to it; the pass takes about 0.8 s at 1280 px; an app left under the shoved window is nudged into the open after the pass.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-onett-car.spec.mjs` (23 tests) and `tests/onett-car-art.test.mjs` pass on that commit; the coordinator compared the marker and the van with the stills at 6× and rendered the event from both sides at 375×812 and 1280×800 and read the frames.
- Credits: the draft branch's Credits window has an entry for the van and one for the warning marker, each naming Nintendo / HAL Laboratory and Super Smash Bros. Melee and linking to its source still and the Onett stage article.
- Left open by the round: the art is Nintendo's and HAL Laboratory's, used without a licence, and its four runtime files sit under `assets/`, which the site deploys; merging the branch would publish them (decision 6). On a phone with a window open over the icons, the van reaches only taskbar buttons. There is no crash sound. Cats and the things they carry pass behind open windows. Page exit mid-event is not tested.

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
- The earthquake ticket (`A_earthquake-event__20261208`) needs the same two mechanics: displaced elements that stay interactive, and a crew that carries them home. Whichever ticket is built first builds them once as shared code; the other reuses it.
- Registration, binding, cache tokens and the Administrator preview follow `docs/validation/random-event-windows.md`; on-demand loading follows `docs/validation/home-loading.md`.

## Constraints

- Displaced apps stay clickable and hoverable, in flight, at rest and while a cat carries them. Move the real element with transforms; do not swap in an inert copy. An app launched from a displaced icon opens normally.
- The warning, the car and the cats are decorative: `aria-hidden`, no pointer events, taskbar still operable (`docs/validation/neko-stream.md`).
- Every app returns to its exact slot, including after a resize, a second trigger or the visitor moving windows mid-event. Page exit leaves nothing behind.
- The warning flashes in the game. If its real flash rate exceeds three flashes a second, fidelity and flash safety conflict; bring that to the owner before choosing.
- Give the event a reduced-motion form.
- The sign and the car are Nintendo's art. Follow `docs/validation/source-assets.md` for the source archive and runtime naming, and convert any animation per `docs/validation/media-formats.md`. Whether to ship ripped art or a redrawn likeness, and what line it gets in the Credits window, are the owner's calls.

## Decisions the owner still has to make

Owner's review (2026-12-10) settled 2 and 3: the bottom road, and the black van from either side. He asked for the game's own marker and van and a credit for each, which an agent reads as his answer to 6 for the draft; whether that art ships is still his call at the final review. Still open: 1, 4 and 5 as drafted.

1. What "apps" covers: desktop icons only, or open app windows too. Agent's suggestion: icons are knocked away, and an open window in the path is jolted, not moved.
2. The car's path: one pass along a row of icons, along the bottom above the taskbar as on the stage's road, or a random height.
3. Which Onett vehicle, and whether it varies between runs.
4. Whether the event has the game's warning sound and a crash sound.
5. How far apps are thrown, whether they land on the taskbar or stay where they stop, and how many cats come.
6. Whether ripped game art is acceptable or the art should be redrawn to match, and its credit line.
