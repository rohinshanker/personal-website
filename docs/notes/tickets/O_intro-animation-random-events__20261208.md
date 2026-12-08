# O_intro-animation-random-events__20261208 — Open

- Scope: Add new Home random events that reuse things built for the startup intro animation (the Neko crew, soot trails, sky and space scenes, desktop-assembly beats and cameo gags). This ticket is deliberately unfinished: it is a catalogue for the owner to pick from, not a specification.
- Status: open
- Opened: 2026-12-08
- Updated: 2026-12-08
- Current State: Not started and not specified. The owner asked on 2026-12-08 for an unfinished ticket with an extensive list of suggestions; the 52 suggestions below were written by an agent from the intro's storyboard and code and have not been reviewed by the owner. No suggestion is selected.
- Verification: None yet. Each selected event gets its own acceptance criteria before work starts, then the random-event gates in `docs/validation/random-event-windows.md` and `docs/validation/site-quality-gates.md`, a rendered check at 375×812, 768×1024, 1280×800 and 1440×900 under both motion preferences, and the owner's review of the rendered event.
- Cleanup: When the owner has picked, move each pick into its own ticket (or specify it here) and delete the suggestions that were declined. Resolve once every pick is shipped or dropped; keep only reusable checks in `docs/validation/`.

## Owner review gate

Owner's instruction (2026-12-08): nothing built from this ticket may be pushed to `main` until the owner has reviewed the finished event. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- New random events made by reusing certain things created in the intro animation.
- An extensive list of suggestions in this ticket.
- Where an event makes apps or buttons fall, they stay clickable and hoverable while displaced (the owner's rule for every event in this batch).

## Where the reusable pieces live

The intro is a prototype under `docs/prototypes/startup-animation/`. It is untracked on `main` on purpose and belongs to the active ticket `A_startup-animation__20261114`; the review snapshot is the local branch `intro-f/integrated-3`. `intro/STORYBOARD.md` is the contract and `shared/assets/CREDITS.md` lists the art sources.

| Piece | File | What it gives an event |
| --- | --- | --- |
| Neko actor | `shared/neko-actor.js` | `walkTo`, `hopTo`, `chase`, `click` (tap ring), `scratch`, `startle`, `yawn`, `wash`, `sleep`, `pickUp` / `putDown` / `release` with back carry, footprints, `exit` |
| Desktop beats | `shared/beats.js` | `slamIcon`, `dropIcon`, `materializeIcon`, `windowExplode` (4×4 shatter), `retroWindowOpen` / `Close`, `taskbarSlideIn`, `sunrise`, `occupyBed`, word tiles |
| Ground scene | `shared/scenes/ground.js` | Taskbar drag, cat crowd, boot text with failing lines, app slam, boot attack, error cascade, settle mishaps, `looseApps().knock()` (knock an app off its slot and have the crew carry it home) |
| Soot | `shared/soot.js`, `shared/soot-trail.js` | Falling sprites with impacts, smoke puffs and candies, capped counts |
| Sky | `shared/scenes/sky.js` | Eclipse, aurora, clouds at several depths, comet arc, shooting stars |
| Space | `shared/scenes/space.js` | Star flight with passing icons and window replicas, constellations, star-cluster text, meteors and icon meteors, Earth and Moon, re-entry burn, landing impact |
| Cameos | `shared/scenes/cameos*.js` | Sixteen finished gags built on production windows and art, plus the `kit.gag` lifecycle with `hold` / `keepOff` window placement |
| Stage | `shared/stage.js`, `shared/camera.js` | Speed- and skip-aware timeline, seeded random, `flashScreen` / `washScreen` with a 350 ms gap, decaying shake, dust, rings, claw marks |

## Suggestions (agent-written, none selected)

Numbered so the owner can pick by number. "Reuses" names the prototype piece; every event still needs a production port.

### Neko crew on the live desktop

1. **Neko dismisses it for you.** A system alert opens and, before the visitor answers, a cat runs in and presses OK. Reuses `operationUnsupported`, actor `click`.
2. **Loose app.** A passing cat knocks a desktop icon off its slot; it tumbles to the taskbar and the crew carries it home on a cat's back. Reuses `looseApps().knock()`.
3. **Moving day.** The crew carries every desktop icon off, then delivers them back four or five at a time. Reuses Draft C's deliveries, back carry.
4. **Taskbar tug.** A cat drags the taskbar off the bottom by a rope; a second cat drags it back. Reuses `dragTaskbar`.
5. **Crooked window.** An app window opens dangling off-level; a cat scratches it and it snaps straight. Reuses the `settle` mishaps, claw marks.
6. **Neko opens an app.** A cat runs to an icon, clicks it with the tap ring and the app opens with the real `retro-window-open`. Reuses `nekoOpensAbout`.
7. **Bedtime.** A cat walks onto the Neko bed icon, yawns and sleeps there until the bed is clicked. Reuses `nekoToBed`, `occupyBed`.
8. **Pawprints.** A cat crosses the desktop leaving pawprints that fade after three seconds. Reuses the actor's footprints.
9. **Neko presses Later.** The Rohin OS update prompt appears and a cat presses Later. Reuses `updateLater`.
10. **John Pork gets declined.** The call comes in, a cat hangs up, it rings again and a second cat declines. Reuses `johnPorkCall({ redial })`.
11. **Popup chase.** "Is this popup annoying" dodges a chasing cat three times, then leaves the screen. Reuses `annoyingPopup`.
12. **Credits drop-in.** One asset credit appears as a window for a couple of seconds and a cat dismisses it. Reuses `creditsWindows`.
13. **Three unsupported operations.** Three "Operation is not supported" alerts fall from the top; a cat drags one away and dismisses the other two. Reuses `operationUnsupported({ count: 3 })`.
14. **Scouts to their posts.** Cats run in and each stands guard on a desktop icon for a few seconds. Could serve the wall-breach ticket. Reuses `startCrowd`, `walkTo`.

### Cats and other events' art

15. **Apostle fight.** An apostle window with a health bar appears and cats scratch it down to zero. Reuses `apostle`, Brand Burns art.
16. **Infinity Blade run.** Cats carry the Infinity Blade along the bottom, dropping gems; a later cat collects them. Reuses `infinityBladeRun`, `gemPickup`.
17. **Supply run.** Cats carry cut grass and logs in the brown Don't Starve slot buttons. Reuses `dstCarry`.
18. **Pokémon parade.** A cat leads Bulbasaur, Charmander and Squirtle across the lawn, halting once. Reuses `pokemonParade`.
19. **Evil eye toy.** A cat bats the nazar around until it is knocked off screen. Reuses `evilEye`.
20. **Locust chase.** A Locust card chases a cat across; the cat chases it back holding a Lancer, misfires, the bullets knock apps loose, the crew restores them and another cat takes the gun away. Reuses `locustChase`, `looseApps`.
21. **Clash Royale repair.** A cat is fixing the Clash Royale Stats icon when a grey Lava Hound card falls out and has to be put back. Reuses `clashRoyaleFix`.
22. **Lois post pile-on.** The "so THIS happened" post drops to the taskbar; passing cats like and dislike it under cat usernames until one closes it. Reuses `loisPost`. The cats' reactions must stay on screen only and never reach the Game Stats Worker.
23. **Calendar build.** Cats open a blank calendar, bring in the month's picture, scratch in the dates and set a flipping-digit clock to the real time. Reuses `calendarBuild`.
24. **Thank-you crash.** The "Thank you for using Rohin OS today!" note crashes down, a cat dismisses it and soot sprites spill out with candies and smoke. Reuses `thankYouCrash`.

### Soot sprites

25. **Soot landing.** Sprites fall in with impacts and small shakes, trailing smoke and candies; cats chase or swat them off. Reuses `shared/soot-trail.js`, the crowd's soot chase.
26. **Soot in the window.** Opening an app occasionally shows it blank for a moment while a couple of sprites escape. Reuses the blank-calendar beat.
27. **Candy trail.** A single sprite crosses the desktop dropping candies that a cat eats one by one. Reuses `dropCandy`, `chase`.

### Sky, drawn over the wallpaper while the desktop stays usable

28. **Eclipse.** The sky darkens through the mid-eclipse palette, the sun is covered with only the corona showing, then the light returns. Reuses `panToSky`'s eclipse and `setEclipse`.
29. **Comet.** A small distant comet arcs across the top behind every window. Reuses `cometPass`.
30. **Aurora.** A dim aurora band ripples along the top of the wallpaper for a while. Reuses the aurora layer.
31. **Shooting stars.** A few streaks cross the sky, optionally with a "Make a wish" alert. Reuses the sky's far and near meteors.
32. **Passing clouds.** Pixel clouds drift across at several depths. Reuses the cloud layers.
33. **Constellation.** One constellation draws itself with faint twinkling lines (Aquarius, Orion, Cassiopeia or the Big Dipper), perhaps only at the visitor's night. Reuses `constellations`.
34. **Written in stars.** Stars twinkle in as irregular clusters that spell a short message, hold for a second, then fall as meteors. Reuses `starText`.

### Space

35. **Meteor strike.** A meteor hits the desktop: flash, ring, dust and a shake; nearby icons jolt. Reuses `landing`, the near-miss shake.
36. **Icon meteor delivery.** An app icon wrapped in flame streaks in and slams into its own slot. Reuses the icon meteors, `slamIcon`.
37. **Near misses.** Meteors whizz past with shakes that grow each time and never hit. Reuses `meteorShower`'s `onNearMiss`.
38. **Hyperspace.** For a few seconds Windows 98 icons and replica site windows stream past from a vanishing point with speed lines, then the desktop returns. Reuses `accelerate`. Full-screen.
39. **Re-entry burn.** The screen edges catch pixel fire with heat shimmer for a few seconds, perhaps under an "overheating" alert. Reuses the burn layer.
40. **Satellite view.** A small window shows Earth centred on San Francisco with the Moon in view and meteors passing. Reuses the `earth-sf` art and the Moon.
41. **Camera hit.** A meteor strikes and the whole view rolls and swings back in one move. Reuses `turnToEarth`. Full-screen rotation; see the performance note below.

### Desktop-assembly beats

42. **BIOS panel.** A boot-text panel types real-sounding boot lines over part of the desktop; some lines fail, their text falls onto the taskbar where cats clear it, and cats claw the panel apart. Reuses `bootText`, `dismissBoot`.
43. **Error cascade with cats.** Error windows open across several seconds, cats dismiss them as they go, one is "Smoking kills." and the last shatters. Reuses `errorCascade`.
44. **Re-slam.** Every desktop icon lifts away and slams back from the top with impact flashes, dust and shake. Reuses `appsSlam`, `slamIcon`.
45. **Icon identity crisis.** A few icons flicker into other icons or show a malfunctioning hover box before settling. Reuses the `settle` mishaps.
46. **Materialize flash.** The apps flash in random order like the BIOS draft. Reuses `finalFlash({ random: true })`.
47. **Window shatter.** Now and then a closing window breaks into the 4×4 pixel explosion instead of the normal close. Reuses `windowExplode`. The Minesweeper explosion ticket could share it.
48. **Dust sheet.** The wallpaper sits under a dark sheet and three cats claw it off in bands. Reuses Draft C's tarp.
49. **Sunrise.** The wallpaper runs the sunrise beat. Reuses `beats.sunrise`.
50. **Signs.** Cats carry word tiles in and set them down to spell a short message. Reuses the headline word tiles, Draft C's sign carriers.

### The intro itself

51. **Replay prompt.** An alert offers to replay the intro. Depends on the production cut chosen in the startup-animation ticket; the storyboard already plans a "Replay intro" entry in Credits.
52. **Short cut.** A rare ten-second cut: meteor, landing, apps slam.

### Agent's suggested first batch

Cheapest for the most payoff: 1, 2, 11 and 18 need only the Neko actor port plus windows and art the site already has, and 35 is the smallest of the space pieces. Suggestion 2 also builds the knock-and-carry mechanic that the earthquake and Onett car tickets need.

## Constraints an implementer must respect

- The prototype is frozen review material for another ticket. Port what is needed into `scripts/home/` and `assets/`; do not edit or move files under `docs/prototypes/`, and do not load them from the live site.
- A production event has no speed menu or Skip. It needs its own cancellable clock (the ground scene's `createClock` is the model) and must clean up on window close, page exit and a second trigger.
- Event resources load on demand and stay out of the entry warm-up list (`docs/validation/home-loading.md`). Registration, binding order, cache tokens and Administrator labels and previews follow `docs/validation/random-event-windows.md` and `docs/validation/admin-controls.md`.
- Cats on the live desktop are decorative: `aria-hidden`, no pointer events, taskbar still operable (`docs/validation/neko-stream.md`). A cat may press a control only by calling the same action the control runs.
- Displaced apps and buttons stay clickable and hoverable. Move the real element with transforms; do not swap in an inert copy. Prove it with real pointer clicks and `document.elementFromPoint()` at the displaced position.
- Random events arrive unprompted, unlike the intro behind its flash warning. Full-screen flashes, shakes and takeovers (35, 37, 38, 39, 41, 44, 46) need a cap and a reduced-motion form.
- Rotating full-screen layers are slow in software compositing and need a diagonal-sized canvas; measure 41 before committing to it.
- Sourced art moves under `assets/` with its credit in the site's Credits window, following `docs/validation/source-assets.md`. Sources so far: Frogatto clouds by Jetrel, NASA Blue Marble, d3-celestial, and Supercell card art under its Fan Content Policy.

## Decisions the owner still has to make

1. Which suggestions to build, and in what order.
2. Whether events may reuse intro material before the intro's own production cut is chosen, or must wait for it.
3. Whether full-screen events are acceptable unprompted, and how rare each event should be.
4. Whether cat-driven versions replace the existing events they borrow (9, 10, 11, 13, 24) or run as separate rarer variants.
