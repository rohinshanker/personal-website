# A_onett-car-crash__20261208 — Active

- Scope: A random event that shows the car warning from Super Smash Bros. Melee, faithful to the game, then sends a car from Melee's Onett stage across the screen. The car crashes into apps and knocks them away; Nekos run in and put them back.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-20
- Current State: The owner approved the fourth-round draft on 2026-12-20 ("the Onett car and repair crew looks good and can be pushed to main + approved"). The production event is on `main` as `b46ce5b` and `b148224` (see "Production build") and has been on the live site since 2026-12-20, when he approved that push's release run ("approve the release run"); the coordinating agent then read the live site and found the new build, the event's script and its van picture being served. He watched the draft, not the production build, which differs from it in the ways listed there. Stays open until he has seen the event on the live site. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: A side-by-side of the warning and the car against captured game frames, signed off by the owner; Node tests for the path, hit and recovery plans; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that clicks and hovers a knocked-away app with real pointer input and `document.elementFromPoint()`, opens an app from its displaced icon, checks every app returns to its exact slot, and covers a second trigger, a resize and page exit mid-event under both motion preferences; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner has seen the event on the live site. The reusable contract is already in `docs/validation/onett-car-event.md` and the art and sound sources in `docs/validation/source-assets.md`; then delete this ticket and its queue row.

## Production build (2026-12-20)

Agent-written record of the owner's approval and what was built from it; he has not read this section.

- Owner's approval of round four (2026-12-20): "the Onett car and repair crew looks good and can be pushed to main + approved". He named no engine clip, so the draft's default, clip a, ships.
- Where: `main`, as `b46ce5b` (the event) and `b148224` (the regenerated game build). The contract is `docs/validation/onett-car-event.md`.
- What ships: the scene he approved. The production scene code is the draft's `car.js` apart from its wrapper, and the six runtime files under `assets/random-events/onett/` are byte for byte the draft's (`engine.mp3` is the draft's `engine-a.mp3`).
- When it plays: random event `onett-car`, in the standard rotation with the other non-interactive events and no weight of its own. It does not start while effects are off, while an event game holds the gameplay lock, or while an earthquake is pending or running, and an earthquake does not start during it. It can start while a desktop game is in progress, which it leaves alone as in the draft (round three left this open). Administrator lists it, and Trigger Now plays the real scene.
- Differences from the draft he watched, none of which he has seen:
  - A window that hosts a game (Minesweeper, Solitaire, Sudoku, Snake and the event games' windows) is never shoved, whether or not a game is in progress. The draft shoved such a window while no game had started, and it jumped 52 px back under the pointer the moment a visitor started a game in it. Other windows are shoved as before. The coordinating agent chose this over keeping the shove.
  - A Minesweeper board showing the explosion's damage counts as a game in progress.
  - The sounds never hold the event: a horn or engine file that is slow or missing no longer delays the warning and the van, and the next run fetches it again.
  - The arrow cannot begin more than three flashes in any one second. The approved schedule never reaches that limit; it acts only when the page stalls and catches up. The writing agent added it unasked.
  - The art, sounds, script and style load the first time the event runs, not when Home opens.
  - Credits has three entries: the van, the warning marker and the engine recording.
- Checked by agents, not by the owner: on the commits that ship, the static gates, the Node suite (912 of 912), the full browser suite (765 of 765) and the visual baselines in the Linux container (9 of 9, none regenerated). The car's own browser spec has 36 cases. The writing agent reports that each of 35 deliberate faults fails a test; the reviewing agent reran ten of them and three of its own and accepted the build after one round of fixes. The coordinating agent compared the production scene with the draft (code, files, and frames recorded from both sides at 375×812 and 1280×800) and, with real pointer input, clicked a thrown icon and a thrown taskbar button, placed Minesweeper flags through a pass with the window, timer and board undisturbed, and ran reduced motion, the Neko-bed rule with the cat asleep and chasing, and an earthquake after the car.
- Not checked: the sounds by ear; Safari, iOS and Firefox.
- Licence: the van and the marker are Nintendo's and HAL Laboratory's, from Super Smash Bros. Melee, and the engine clip is from a recording of Super Smash Bros. Brawl; all are used without a licence. They sit under `assets/`, which the site deploys, so the release publishes them. The owner chose them and approved the draft with this note on its page.
- Left open: whether he wants a game window with no game in progress shoved as in the draft; nobody has listened to the horn or the engine clip; on a slow connection the first run's horn sounds when its file arrives, which can be late in the warning (the reviewing agent measured 1.5 s late with the file held for 1.5 s), and whether a late horn should play or be skipped is his call; a thrown app can still come to rest on an icon that was not hit, as in the draft.

## Draft round four (2026-12-11)

Agent-written record of the owner's third review and what was built from it; he has not read this section.

- Owner's review of round three (2026-12-11): "the apps can fall behind active windows, and the car driving can pick up some apps off of the taskbar at the bottom. also, have the alert closer to the edge so it isnt so far into the middle. also see if the engine rev sound effect from the melee map can be pulled and used for when the car drives by".
- Where: `random-events/integration` at `00353b7`, same worktree, harness and version id (`onett-car`) as before.
- Behind windows: a thrown app now lands where it was thrown even when an open window stands there, and nothing nudges it into the open afterwards. Thrown apps still never land on each other; when the floor is full the next one lands on the row above. Where a window covers an app, the window takes the click until a cat brings the app home; the part that shows stays the real, clickable app.
- Taskbar: up to two of the van's six hits are kept for taskbar buttons, which fly up, land with the icons and are carried back by the cats. Only buttons of apps whose window is open can be hit (Home keeps a launcher on the taskbar for closed apps too); Start, the tray and the clock are never hit, and the taskbar keeps each button's place.
- The warning: the outermost arrow position now ends 8 px from the edge the van comes from. At 1280 px wide the triangle's centre moved from 256 px to 179 px from the edge; on a phone it sits 4 px further in than before, so that the same 8 px margin holds.
- Engine sound: six short clips (`engine-a` to `engine-f`) cut from one published recording of the Onett stage's sounds in Super Smash Bros. Brawl, where the Melee stage returns; nobody has established that it is Melee's own recording. The loudest moment of the clip is timed to the middle of the pass. The draft's "Next engine (a–f)" action picks the clip for the next run. Source, cuts and gains are in `docs/assets-src/random-events/onett/SOURCE.md`; `drafts/onett-car/build-sound.mjs` rebuilds the clips.
- Agents' choices where his words left a gap: "pick up" read as knocked loose for the cats to return, not carried away on the van; "behind active windows" read as under any open window, while a game in progress is still left alone as in round three; six candidate clips instead of one, because nobody has listened to any of them or to the horn.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-onett-car.spec.mjs` (57 tests), `tests/ui/random-event-drafts-kit.spec.mjs` and `tests/onett-car-art.test.mjs` pass on the merged branch (in the full run two tests failed under machine load and pass alone; one had a race in the test itself, since fixed); the coordinator read rendered frames at 375×812 and 1280×800, including a run with five apps open, and sent the first build back because its thrown apps piled onto one spot.
- Left open by the round: a thrown app can still come to rest on top of an icon that was not hit, as in earlier rounds; which engine clip, by ear; whether a recording from Brawl is acceptable for "the melee map" (no Melee-only recording was found, and the sound site that may have one refuses automated requests, which agents do not work around); the six clips are Nintendo's, used without a licence, and sit under `assets/`, which the site deploys, so merging the branch would publish them with the art.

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
- The earthquake shipped first with the same two mechanics: displaced elements that stay interactive, and a crew that carries them home (`scripts/home/events/displacement.js` and `carrying-crew.js`, contract in `docs/validation/earthquake-event.md`). A production car reuses them.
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
4. Whether the event has the game's warning sound and a crash sound. Owner's review (2026-12-11) asked for the stage's engine sound as the car passes; which of the six clips is his to pick.
5. How far apps are thrown, whether they land on the taskbar or stay where they stop, and how many cats come.
6. Whether ripped game art is acceptable or the art should be redrawn to match, and its credit line.
