# O_intro-animation-random-events__20261208 — Open

- Scope: Add new Home random events that reuse things built for the startup intro animations (Drafts A to F: the Neko crew, soot trails, sky and space scenes, boot and desktop-assembly beats, icon mishaps and cameo gags). This ticket is deliberately unfinished: it is a catalogue for the owner to pick from, not a specification.
- Status: open
- Opened: 2026-12-08
- Updated: 2026-12-09
- Current State: Not started and not specified. The owner asked on 2026-12-08 for an unfinished ticket with an extensive list of suggestions and on 2026-12-09 for a list of candidates from all the intro animations to look at. The 77 suggestions below (the original 52 plus 25 from Drafts A to C and the D/E/F-only beats) were written by an agent from the storyboard and code and have not been reviewed by the owner. No suggestion is selected. The same list is browsable, filterable and searchable in `docs/prototypes/random-events/candidates.html` on the local branch `random-events/integration` (a self-contained page that opens from disk; it is not on `main`).
- Verification: None yet. Each selected event gets its own acceptance criteria before work starts, then the random-event gates in `docs/validation/random-event-windows.md` and `docs/validation/site-quality-gates.md`, a rendered check at 375×812, 768×1024, 1280×800 and 1440×900 under both motion preferences, and the owner's review of the rendered event. The catalogue itself is checked on that branch by `tests/random-event-candidates.test.mjs` (page and ticket agree) and `tests/ui/random-event-candidates.spec.mjs` (page renders and filters).
- Cleanup: When the owner has picked, move each pick into its own ticket (or specify it here) and delete the suggestions that were declined, together with their rows in `candidates.html`. Resolve once every pick is shipped or dropped; keep only reusable checks in `docs/validation/`.

## Owner review gate

Owner's instruction (2026-12-08): nothing built from this ticket may be pushed to `main` until the owner has reviewed the finished event. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- New random events made by reusing certain things created in the intro animation (2026-12-08).
- An extensive list of suggestions in this ticket (2026-12-08).
- A list of the candidate random events from all the different intro animations, to look at (2026-12-09): built as `docs/prototypes/random-events/candidates.html` on the local branch `random-events/integration`.
- Where an event makes apps or buttons fall, they stay clickable and hoverable while displaced (the owner's rule for every event in this batch).

## Where the reusable pieces live

The intro is a prototype under `docs/prototypes/startup-animation/`. It is untracked on `main` on purpose and belongs to the active ticket `A_startup-animation__20261114`; the review snapshot is the local branch `intro-f/integrated-3`. `intro/STORYBOARD.md` is the contract and `shared/assets/CREDITS.md` lists the art sources. File paths in the catalogue below are inside that directory.

| Draft | What it is |
| --- | --- |
| A · Sunrise impact | Night to dawn, apps thrown at the glass, three cats fix the mishaps. |
| B · BIOS POST | A CRT powers on, boot text types, splash, sunrise, icons switch on. |
| C · Neko crew | Eight cats claw off a dust sheet, carry icons and word signs, drag the taskbar. |
| D · The intro (first cut) | Loader, sky, space, re-entry and a desktop assembled by a crowd of cats. |
| E · The intro (second cut) | Adds looking straight up, a boot panel the cats attack, and the first cameo gags. |
| F · The intro (third cut) | Adds the window fly-by, the Moon, soot candies, loose apps and more cameos. |

| Piece | File | What it gives an event |
| --- | --- | --- |
| Draft A beats | `draft-a.js` | `slipAndTumble` (an icon slips, somersaults and lands tipped), `carryBack`, `scratchFlip` (an upside-down icon scratched upright), `scratchPeel` (a wrong sticker clawed off) |
| Draft B beats | `draft-b.js` | CRT power-on line, `typeBios` with `BIOS_LINES`, the splash with its flag and sliding boot bar, wallpaper tile dissolve, random-order icon materialize |
| Draft C beats | `draft-c.js` | `scratchBand` and `tearTiles` (dust sheet), `pullTaskbar`, `carryStack` (icon deliveries), `carryWord` (word signs), an eight-cat crew |
| Neko actor | `shared/neko-actor.js` | `walkTo`, `hopTo`, `chase`, `click` (tap ring), `scratch`, `startle`, `yawn`, `wash`, `sleep`, `pickUp` / `putDown` / `release` with back carry, footprints, `exit` |
| Desktop beats | `shared/beats.js` | `slamIcon`, `dropIcon`, `materializeIcon`, `windowExplode` (4×4 shatter), `retroWindowOpen` / `Close`, `taskbarSlideIn`, `taskbarRise`, `sunrise`, `headlineDawn`, `occupyBed`, word tiles |
| Ground scene | `shared/scenes/ground.js` | Taskbar drag, cat crowd, boot text with failing lines, app slam, boot attack, error cascade, settle mishaps (dangle, glitch, flicker), `looseApps().knock()` (knock an app off its slot and have the crew carry it home) |
| Soot | `shared/soot.js`, `shared/soot-trail.js` | Falling sprites with impacts, scurry, flee and squash, smoke puffs and candies, capped counts |
| Sky | `shared/scenes/sky.js` | Eclipse, light stack and night palette, aurora, clouds at several depths, comet arc, shooting stars |
| Space | `shared/scenes/space.js` | Star flight with passing icons and window replicas, constellations, star-cluster text, meteors and icon meteors, Earth, Moon and Sun, re-entry burn, landing impact, nebula |
| Cameos | `shared/scenes/cameos*.js` | Finished gags built on production windows and art, plus the `kit.gag` lifecycle with `hold` / `keepOff` window placement |
| Stage | `shared/stage.js`, `shared/camera.js` | Speed- and skip-aware timeline, seeded random, `flashScreen` / `washScreen` with a 350 ms gap, decaying shake, dust, rings, claw marks, tile grids |

## Suggestions (agent-written, none selected)

Pick by id. Ids `C01` to `C52` keep the numbers of the earlier list (the number is the id's digits); `C53` onward are new. "Reuses" names the prototype file and function; every event still needs a production port. Each row also lists whether the event is interactive (the visitor can click, hover or race it), its size (small 36, medium 26, large 15), whether it needs art that is not yet under `assets/` (3 do), and its risks. Risk tags:

- `flash`: Flashes: at most three full-screen luminance flashes a second, none saturated red.
- `shake`: Shakes and jolts: capped, and absent in the reduced-motion form.
- `phone`: Phones: must work at 375 by 812.
- `motion`: Reduced motion: the calm form this event would take.
- `clickable`: Things that fall, tilt or move stay the real element and stay clickable and hoverable.
- `perf`: Performance or compositing cost.
- `art`: Art that is not yet under assets/ or needs a credit.
- `overlap`: Covers or competes with what the visitor is doing.
- `privacy`: Data that must stay on screen.

### Neko crew on the live desktop

Cats that act on the real desktop: dismissing alerts, carrying icons, dragging the taskbar.

**C01 · Neko dismisses it for you** (earlier number 1) — small · interactive · no new art · Drafts E, F · **first batch**

A system alert opens and, before the visitor answers, a cat runs in and presses OK. A quick visitor can still beat the cat to the button.

- Reuses: `shared/scenes/cameos.js` `operationUnsupported`; `shared/neko-actor.js` `createNeko, walkTo, click`.
- Risks: clickable: The cat presses the control only by running the same action the button runs. phone: Cats and their loads stay legible and inside the viewport at 375 px. motion: Reduced motion: the alert closes by itself with no cat run.
- Why first: Needs only the actor port plus alerts the site already has: the smallest cat event.

**C02 · Loose app** (earlier number 2) — small · interactive · no new art · Drafts A, C, F · **first batch**

A passing cat knocks a desktop icon off its slot; it tumbles to the taskbar and the crew carries it home on a cat's back. The icon stays clickable the whole time.

- Reuses: `shared/scenes/ground.js` `looseApps, knock, requestCarry`; `shared/neko-actor.js` `pickUp, putDown (back carry)`; `draft-a.js` `carryBack`.
- Risks: clickable: The icon is the real element moved by transform; hover and click answer at the drawn place. phone: The icon's resting place and the carrying cat stay inside the viewport. motion: Reduced motion: the icon is nudged and returns with a fade, no tumble.
- Why first: Builds the knock-and-carry mechanic that the earthquake and Onett car tickets also need.

**C03 · Moving day** (earlier number 3) — large · not interactive · no new art · Draft C

The crew carries every desktop icon off, then delivers them back four or five at a time to their own slots.

- Reuses: `draft-c.js` `carryStack, DELIVERIES`; `shared/neko-actor.js` `pickUp, putDown (back carry)`.
- Risks: clickable: Icons in transit are the real elements; the visitor may click one mid-carry. phone: Five carriers do not fit a phone; use two or three. overlap: Icons are unavailable for several seconds if the visitor cannot click them in transit. motion: Reduced motion: icons fade out and back in place.

**C04 · Taskbar tug** (earlier number 4) — medium · interactive · no new art · Drafts C, D, E, F

A cat drags the taskbar off the bottom by a rope; a second cat drags it back. In Draft C two cats at its left end pull it in from the right edge and press Start.

- Reuses: `shared/scenes/ground.js` `dragTaskbar, ROPE`; `draft-c.js` `pullTaskbar`; `shared/beats.js` `taskbarSlideIn`.
- Risks: clickable: The taskbar must stay operable (Start, clock, window buttons) wherever it is dragged. phone: The rope and the cat are drawn above a short taskbar at 375 px. motion: Reduced motion: the taskbar slides out and back without cats.

**C05 · Crooked window** (earlier number 5) — small · interactive · no new art · Drafts D, E, F

An app window opens dangling off-level; a cat scratches it and it snaps straight. The intro does this to icons; the event does it to a window.

- Reuses: `shared/scenes/ground.js` `dangle, repairDangle`; `shared/scenes/ground.js` `clawSlash`.
- Risks: clickable: A tilted window keeps working: title bar drag, close, and content hit-testing follow the tilt. phone: A tilted window may not leave the 375 px viewport. motion: Reduced motion: the window opens straight and shows the claw marks only.

**C06 · Neko opens an app** (earlier number 6) — small · not interactive · no new art · Drafts A, B, C, D, E, F

A cat runs to an icon, taps it with the tap ring and the app opens with the real retro window-open animation, then the cat wanders off.

- Reuses: `shared/scenes/ground.js` `nekoOpensAbout`; `shared/neko-actor.js` `click`; `shared/beats.js` `retroWindowOpen, openAboutWindow`.
- Risks: overlap: The opened window may land over what the visitor is doing; open only a harmless app and place it clear. phone: Cats and their loads stay legible and inside the viewport at 375 px. motion: Reduced motion: the window opens at once.

**C07 · Bedtime** (earlier number 7) — small · interactive · no new art · Drafts A, B, C, D, E, F · **first batch**

A cat walks onto the Neko bed icon, yawns and sleeps there; the bed shows the sleeping cat until the visitor clicks the bed.

- Reuses: `shared/beats.js` `settleInBed, occupyBed, bedSeat`; `shared/scenes/ground.js` `nekoToBed`; `shared/neko-actor.js` `yawn, sleep`.
- Risks: clickable: The bed icon keeps its normal click while occupied. phone: On a phone the bed sits mid-grid; an open window may cover it. motion: Reduced motion: the bed simply shows the sleeper.
- Why first: Cheap: the bed icon and sleeping frames are already on the site, and every draft ends here.

**C08 · Pawprints** (earlier number 8) — small · not interactive · no new art · Drafts C, D, E, F

A cat crosses the desktop leaving pawprints that fade after about three seconds.

- Reuses: `shared/neko-actor.js` `createNeko (footprints), walkTo`; `shared/scenes/cameos.js` `postFootprint`.
- Risks: phone: Cats and their loads stay legible and inside the viewport at 375 px. overlap: Prints are decorative: no pointer events, drawn under windows. motion: Reduced motion: the prints appear already faded, no walk.

**C09 · Neko presses Later** (earlier number 9) — small · interactive · no new art · Drafts E, F

The Rohin OS update prompt appears and a cat presses Later.

- Reuses: `shared/scenes/cameos.js` `updateLater`; `shared/neko-actor.js` `click`.
- Risks: clickable: The cat calls the Later action; the visitor's own buttons stay live. phone: Cats and their loads stay legible and inside the viewport at 375 px.

**C10 · John Pork gets declined** (earlier number 10) — small · interactive · no new art · Drafts E, F

The John Pork call comes in, a cat hangs up, it rings again and a second cat declines it.

- Reuses: `shared/scenes/cameos.js` `johnPorkCall ({ redial })`; `shared/neko-actor.js` `click`.
- Risks: clickable: The visitor can answer before the cat; the call window is the production one. phone: Cats and their loads stay legible and inside the viewport at 375 px. overlap: Sound, if the call plays one, follows the site's mute rules.

**C11 · Popup chase** (earlier number 11) — small · interactive · no new art · Drafts E, F · **first batch**

A small "Is this popup annoying" window dodges a chasing cat three times, then leaves the screen.

- Reuses: `shared/scenes/cameos.js` `annoyingPopup`; `shared/neko-actor.js` `chase`.
- Risks: clickable: The window's own buttons answer while it runs. phone: The dodge path must fit 375 px without leaving the popup unreachable. motion: Reduced motion: the popup appears, then fades with no chase.
- Why first: One production window plus one cat; a laugh for little code.

**C12 · Credits drop-in** (earlier number 12) — small · interactive · no new art · Drafts E, F

One asset credit appears as a window for a couple of seconds and a cat dismisses it.

- Reuses: `shared/scenes/cameos.js` `creditsWindows`; `shared/assets/CREDITS.md` `credit lines`.
- Risks: phone: Cats and their loads stay legible and inside the viewport at 375 px. overlap: A real credit window the visitor may want to read: leave it up long enough or let a click keep it.

**C13 · Three unsupported operations** (earlier number 13) — medium · interactive · no new art · Drafts E, F

Three "Operation is not supported" alerts fall from the top; a cat drags one away and dismisses the other two.

- Reuses: `shared/scenes/cameos.js` `operationUnsupported ({ count: 3 })`; `shared/neko-actor.js` `pickUp, click`.
- Risks: clickable: Falling alerts are real alerts; their buttons answer wherever they are. phone: Three alerts must not bury the screen at 375 px. shake: A landing thud, if any, is capped and has a calm form. motion: Reduced motion: the alerts appear in place.

**C14 · Scouts to their posts** (earlier number 14) — medium · not interactive · no new art · Drafts D, E, F

Cats run in and each stands guard on a desktop icon for a few seconds, then leaves. Could serve the wall-breach ticket.

- Reuses: `shared/scenes/ground.js` `startCrowd, createCrew`; `shared/neko-actor.js` `walkTo`.
- Risks: clickable: A cat on an icon takes no pointer events; the icon underneath stays clickable. phone: Limit the count to what stays legible.

**C64 · Cat stampede** — medium · not interactive · no new art · Drafts C, D, E, F

Eight cats run across the desktop at different heights from one side to the other and out of sight.

- Reuses: `draft-c.js` `crew entrance (CREW_SIZE, CAT_SPEED)`; `shared/neko-actor.js` `createNeko, walkTo, exit`.
- Risks: phone: Use three or four cats at 375 px. perf: Sprite count and layer are capped; cats are decorative with no pointer events. motion: Reduced motion: one cat walks across slowly.

**C73 · Grooming cat** — small · not interactive · no new art · Drafts A, B, D, E, F

A cat sits on the lawn or the taskbar edge, washes, yawns and wanders off.

- Reuses: `shared/neko-actor.js` `wash, yawn, awake`; `draft-a.js` `peeler.wash`.
- Risks: phone: Cats and their loads stay legible and inside the viewport at 375 px. overlap: A cat on the taskbar edge must not cover a button.

**C74 · Icon hopscotch** — small · not interactive · no new art · Drafts E, F

A cat hops from icon to icon along a row in small arcs, then jumps off the end.

- Reuses: `shared/neko-actor.js` `hopTo`; `shared/scenes/ground.js` `nekoToBed (hops onto the bed)`.
- Risks: clickable: The cat is decorative; the icons it hops over stay clickable. phone: Icon rows are short on a phone; use a column.

**C75 · Startled cat** — small · interactive · no new art · Drafts D, E, F

A cat dozes on the desktop. When the pointer comes close or the visitor clicks near it, it jumps and bolts.

- Reuses: `shared/neko-actor.js` `startle, sleep, hopTo`; `shared/scenes/ground.js` `startleNear`.
- Risks: clickable: Cats are decorative with no pointer events; detect proximity from the window's pointer position, never by catching the click. phone: No hover on touch: trigger on tap position only. motion: Reduced motion: the cat wakes and leaves without the jump.

### Cats and other events' art

Cameo gags that borrow another random event's window or art and add cats.

**C15 · Apostle fight** (earlier number 15) — medium · not interactive · no new art · Drafts E, F

An apostle window with a health bar appears and cats scratch it down to zero; it then vanishes.

- Reuses: `shared/scenes/cameos.js` `apostle`; `shared/neko-actor.js` `scratch`.
- Art: Reuses the Brand Burns art under assets/random-events/brand-burns.
- Risks: flash: The damage flash must stay under three full-screen flashes a second; keep it to the window. phone: Cats and their loads stay legible and inside the viewport at 375 px.

**C16 · Infinity Blade run** (earlier number 16) — medium · not interactive · no new art · Drafts E, F

Cats carry the Infinity Blade along the bottom, dropping gems; a later cat collects them.

- Reuses: `shared/scenes/cameos.js` `infinityBladeRun, gemPickup`; `shared/neko-actor.js` `pickUp (back carry)`.
- Art: Reuses assets/random-events/ib-assets.
- Risks: phone: Gems left lying must stay inside the viewport and clear of icons. perf: Gems are cleaned up if the event stops early.

**C17 · Supply run** (earlier number 17) — medium · not interactive · no new art · Drafts E, F

Cats carry cut grass and logs in the brown Don't Starve slot buttons across the screen.

- Reuses: `shared/scenes/cameos.js` `dstCarry (.dst-resource-token)`; `shared/neko-actor.js` `pickUp (back carry)`.
- Art: Reuses dst-grass and dst-log under assets/random-events.
- Risks: phone: Cats and their loads stay legible and inside the viewport at 375 px. overlap: The brown buttons are drawn for the gag to match the campfire event's crafting menu; the real event is untouched.

**C18 · Pokémon parade** (earlier number 18) — small · not interactive · no new art · Draft F · **first batch**

A cat leads Bulbasaur, Charmander and Squirtle across the lawn, halting once.

- Reuses: `shared/scenes/cameos-chase.js` `pokemonParade`; `shared/neko-actor.js` `createNeko, walkTo`.
- Art: Reuses the three starter images under assets/random-events.
- Risks: phone: The parade runs along the lawn only; at 375 px it is a short line. motion: Reduced motion: the group fades in, holds and fades out.
- Why first: Site art, one cat, a flat lane: the lowest risk of the cameos.

**C19 · Evil eye toy** (earlier number 19) — small · not interactive · no new art · Draft F

A cat bats the nazar around until it is knocked off screen.

- Reuses: `shared/scenes/cameos-chase.js` `evilEye`; `shared/neko-actor.js` `chase`.
- Art: Reuses assets/random-events/nazar.png.
- Risks: phone: Play space is the lawn, 34 to 74 px above the taskbar on a phone.

**C20 · Locust chase** (earlier number 20) — large · interactive · no new art · Draft F

A Locust card chases a cat across; the cat chases it back holding a Lancer, misfires, the bullets knock apps loose, the crew restores them and another cat takes the gun away.

- Reuses: `shared/scenes/cameos-chase.js` `locustChase`; `shared/scenes/ground.js` `looseApps`.
- Art: Reuses locust-drone and lancer under assets/random-events/gears-nest.
- Risks: clickable: Knocked apps are real icons and stay clickable until carried home. shake: Bullet impacts use capped, calm-form shakes. phone: Three actors on one lane need a simpler path at 375 px.

**C21 · Clash Royale repair** (earlier number 21) — small · interactive · new art needed · Draft F

A cat is fixing the Clash Royale Stats icon when a grey Lava Hound card falls out and has to be put back.

- Reuses: `shared/scenes/cameos.js` `clashRoyaleFix`.
- Art: The Lava Hound card is re-encoded Supercell art (Fan Content Policy), only in the prototype so far.
- Risks: art: Supercell card art needs its credit and a fallback pixel card if the file is missing. clickable: The Clash Royale icon stays clickable while the card is out.

**C22 · Lois post pile-on** (earlier number 22) — medium · interactive · no new art · Draft F

The "so THIS happened" post drops to the taskbar; passing cats like and dislike it under cat usernames until one closes it.

- Reuses: `shared/scenes/cameos.js` `loisPost`.
- Art: Reuses lois-post-happened.png and lois-avatar.png under assets/random-events.
- Risks: privacy: The cats' reactions stay on screen only and never reach the Game Stats Worker. phone: The post rests on the taskbar clear of the clock. overlap: About 15 s long across several phases.

**C23 · Calendar build** (earlier number 23) — large · not interactive · no new art · Draft F

Cats open a blank calendar, bring in the month's picture, scratch in the dates and set a flipping-digit clock to the real time.

- Reuses: `shared/scenes/cameos-calendar.js` `calendarBuild`.
- Art: Reuses assets/calendar-pics and the day and night images.
- Risks: overlap: About 13 s and sits above the taskbar clock; keep it off the visitor's windows. phone: Panels stack below 1100 px and may still overlap on short screens. motion: Reduced motion: the finished calendar fades in.

**C24 · Thank-you crash** (earlier number 24) — medium · interactive · no new art · Drafts E, F

The "Thank you for using Rohin OS today!" note crashes down, a cat dismisses it and soot sprites spill out with candies and smoke.

- Reuses: `shared/scenes/cameos.js` `thankYouCrash`; `shared/soot-trail.js` `createSootTrail`.
- Risks: clickable: The note is the production window and its button works while it falls. shake: The crash shake is capped with a calm form. perf: Candy and smoke counts are capped.

### Soot sprites

Falling soot with impacts, smoke and candies, and the cats that chase them.

**C25 · Soot landing** (earlier number 25) — medium · not interactive · no new art · Drafts D, E, F

Sprites fall in with impacts and small shakes, trailing smoke and candies; cats chase or swat them off.

- Reuses: `shared/soot-trail.js` `createSootTrail (dropCandy, driftPuff, land)`; `shared/soot.js` `createSootSwarm`; `shared/scenes/ground.js` `sootImpact, rainSoot`.
- Art: Soot art and candy sheets are already drawn by the site's soot-sprite code.
- Risks: shake: Per-sprite shakes add up; cap them and drop the shake in the calm form. perf: Candy and puff counts are capped (40 and 14 by default). clickable: Sprites and candies take no pointer events.

**C26 · Soot in the window** (earlier number 26) — small · interactive · no new art · Draft F

Opening an app occasionally shows it blank for a moment while a couple of sprites escape from it.

- Reuses: `shared/scenes/cameos-calendar.js` `calendarBuild (blank-calendar beat)`; `shared/soot.js` `createSootSwarm`.
- Risks: clickable: A blank window must still close and move; do not delay the real app's content for long. motion: Reduced motion: the window opens normally and the sprites fade out.

**C27 · Candy trail** (earlier number 27) — small · not interactive · no new art · Draft F

A single sprite crosses the desktop dropping candies that a cat eats one by one.

- Reuses: `shared/soot-trail.js` `dropCandy`; `shared/neko-actor.js` `chase`.
- Risks: perf: Candies are cleared if the event stops early. phone: Cats and their loads stay legible and inside the viewport at 375 px.

**C76 · Soot flees the cursor** — small · interactive · no new art · Drafts D, E, F

A few soot sprites scurry around the lawn and run away when the pointer comes near; one that gets cornered squashes flat and pops.

- Reuses: `shared/soot.js` `createSootSwarm (scurryTo, flee, squash)`.
- Risks: clickable: Sprites are decorative with no pointer events; use the window's pointer position and never catch clicks. phone: No hover on touch: flee from taps. motion: Reduced motion: the sprites sit still and blink.

### Icon mishaps

An icon slips, flips, dangles or wears the wrong face, and a cat puts it right.

**C45 · Icon identity crisis** (earlier number 45) — small · interactive · no new art · Drafts D, E, F

A few icons flicker into other icons before settling.

- Reuses: `shared/scenes/ground.js` `flickerArt, wobble, repair`.
- Art: Uses the site's own app icons.
- Risks: flash: Flicker rate stays below three changes a second per icon. clickable: A flickering icon still opens its own app. motion: Reduced motion: one icon swaps once and swaps back.

**C53 · Icon slips loose** — small · interactive · no new art · Drafts A, D, E, F

An icon loses its grip, somersaults down the screen and lands tipped on the lawn; a cat carries it home.

- Reuses: `draft-a.js` `slipAndTumble, carryBack`; `shared/scenes/ground.js` `tumble`.
- Risks: clickable: The icon keeps its own element and works wherever it tumbles. phone: The landing spot stays inside the viewport and clear of other icons. shake: Landing dust and a tiny shake have a calm form. motion: Reduced motion: the icon fades to its landing place and back.

**C54 · Upside-down icon** — small · interactive · no new art · Draft A · **first batch**

An icon appears turned upside down; a cat scratches it until it spins the right way up with a small ring.

- Reuses: `draft-a.js` `scratchFlip`; `shared/neko-actor.js` `scratch`.
- Risks: clickable: A rotated icon still answers hover and click. flash: The scratch flash is a short, low-peak wash on the icon, not the screen. motion: Reduced motion: the icon turns upright with a fade.
- Why first: A transform on a real icon plus the actor's scratch: no new art and no layout risk.

**C55 · Wrong sticker** — small · interactive · no new art · Draft A

An icon wears another icon's face; a cat scratches the sticker off and the right art shows.

- Reuses: `draft-a.js` `scratchPeel, WRONG_SUDOKU_ART`; `shared/beats.js` `settle`.
- Art: Uses the site's own Windows 98 icons.
- Risks: clickable: The wrong face is only the icon's picture; the app and its label stay correct. motion: Reduced motion: the sticker fades off.

**C71 · Dangling icon** — small · interactive · no new art · Drafts D, E, F

An icon lands hanging off its slot at an angle by one corner until a cat scratches it level.

- Reuses: `shared/scenes/ground.js` `dangle, repairDangle`.
- Risks: clickable: A hanging icon still takes hover and click. phone: Keep the hang inside the viewport. motion: Reduced motion: the icon sits slightly tilted, then straightens by fade.

**C72 · Glitching hover box** — small · interactive · no new art · Drafts D, E, F

An icon shows a malfunctioning, flickering hover box until a cat scratches it into shape.

- Reuses: `shared/scenes/ground.js` `startGlitch, repairGlitch`.
- Risks: flash: The flicker stays below three changes a second. clickable: The real hover and focus styles return when the cat is done. motion: Reduced motion: a steady odd-coloured box, no flicker.

**C77 · Scratching post** — small · not interactive · no new art · Drafts A, C, D, E, F

A cat claws an icon, leaving pixel claw marks that fade after a few seconds, then licks a paw and leaves.

- Reuses: `shared/neko-actor.js` `scratch (target)`; `shared/scenes/ground.js` `clawSlash`; `shared/stage.js` `clawMarks`.
- Risks: clickable: Marks sit on a decorative layer and never take the pointer. phone: Cats and their loads stay legible and inside the viewport at 375 px.

### Power-on and boot

Boot text, CRT line, splash and the pieces of a machine switching on.

**C42 · BIOS panel** (earlier number 42) — large · not interactive · no new art · Drafts D, E, F

A boot-text panel types real-sounding boot lines over part of the desktop; some lines fail, their text falls onto the taskbar where cats clear it, and cats claw the panel apart.

- Reuses: `shared/scenes/ground.js` `bootText, dismissBoot, failLine`; `draft-b.js` `BIOS_LINES, typeBios`.
- Risks: overlap: The panel covers desktop area for about 10 s; keep it partial and non-blocking. clickable: A panel over the desktop takes no pointer events. phone: Fewer lines and a smaller font at 375 px.

**C46 · Materialize flash** (earlier number 46) — small · interactive · no new art · Drafts B, D, E, F

The apps flash in random order, like the BIOS draft, with a short low-peak wash.

- Reuses: `shared/scenes/ground.js` `finalFlash ({ random: true })`; `shared/beats.js` `materializeIcon`.
- Risks: flash: A single short, low-peak wash with a 350 ms gap between any two; never saturated red. clickable: Icons stay clickable throughout. motion: Reduced motion: a single soft fade.

**C59 · CRT power-on line** — medium · not interactive · no new art · Draft B

The screen blinks out and back: a bright horizontal line opens into the desktop as if the monitor had just been switched on.

- Reuses: `draft-b.js` `crt phase (clipPath inset, brightness)`.
- Risks: flash: The brightness spike is a flash: cap it, one occurrence, never saturated red. overlap: Full-screen overlay for under a second; do not swallow pointer events for long. motion: Reduced motion: a short fade through black.

**C60 · BIOS POST screen** — large · interactive · no new art · Draft B

The whole screen goes black and types a BIOS self-test (memory count, "Detecting Nekos ... 40 Found", "Loading LOIS.SYS ... Deferred"), then the desktop returns. Any click or Esc skips it.

- Reuses: `draft-b.js` `BIOS_LINES, typeBios`; `shared/prototype.css` `.sp-bios`.
- Art: Text only; counts could be read from the live desktop.
- Risks: overlap: A full-screen takeover: needs a skip, a cooldown and to wait for a quiet desktop. flash: Black to bright switches count as flashes; at most three a second. phone: Smaller type and shorter lines at 375 px. motion: Reduced motion: a static text screen that fades in and out.

**C61 · Starting-up splash** — medium · interactive · no new art · Draft B

A Windows 98-style splash window shows the Rohin OS flag glyph, "Starting up..." and a sliding boot bar for a few seconds, then fades away.

- Reuses: `draft-b.js` `splash phase (flag, bar)`; `shared/prototype.css` `.sp-splash-bar, .sp-wordmark-flag`.
- Art: The flag is four CSS squares and the bar a CSS animation.
- Risks: overlap: A centred splash covers the desktop; offer a click to dismiss. phone: Fits 375 px at the same scale.

**C62 · Fake restart** — large · interactive · no new art · Draft B

Rohin OS appears to reboot: a CRT line, the BIOS screen, the splash with its boot bar, a quick sunrise, the wallpaper dissolving in, icons switching on and the taskbar rising.

- Reuses: `draft-b.js` `sequence`; `shared/beats.js` `sunrise, materializeIcon, taskbarRise`; `shared/stage.js` `buildTiles`.
- Risks: overlap: A 14 s takeover of the whole page: Esc must skip, and it must not run while a game is in progress. flash: Several brightness steps; budget them against three a second. clickable: Real icons are only hidden and shown, never replaced. phone: A reduced version on small screens.

**C63 · Wallpaper pixel dissolve** — medium · not interactive · no new art · Draft B

The wallpaper dissolves in tile by tile in random order over about a second, as after a monitor change.

- Reuses: `draft-b.js` `wallpaper phase`; `shared/stage.js` `buildTiles, removeTiles`.
- Art: Tiles are slices of the existing wallpaper.
- Risks: perf: A 24 by 15 tile grid of animated elements; remove them when done. motion: Reduced motion: a plain fade.

### Desktop-assembly beats

The moves that put the desktop together: slams, shatters, tarps, signs, sunrise.

**C43 · Error cascade with cats** (earlier number 43) — large · interactive · no new art · Drafts D, E, F

Error windows open across several seconds, cats dismiss them as they go, one is "Smoking kills." and the last shatters.

- Reuses: `shared/scenes/ground.js` `errorCascade, CASCADE`; `shared/beats.js` `windowExplode`.
- Art: Uses the site's word-error and Smoking kills windows.
- Risks: clickable: Every window is a real error window with a working button. overlap: Up to nine windows at once; fewer on a phone. shake: The final shatter has a calm form.

**C44 · Re-slam** (earlier number 44) — large · interactive · no new art · Drafts D, E, F

Every desktop icon lifts away and slams back from the top with impact flashes, dust and shake.

- Reuses: `shared/scenes/ground.js` `fallIn, landHome, impact`; `shared/beats.js` `slamIcon, dropIcon`.
- Risks: clickable: Falling icons stay the same elements and answer a real pointer mid-fall. flash: One flash per landing group, never per icon; cap at three a second. shake: Stage shake is capped and has a calm form. phone: Staggered so a phone never has more than a few in the air.

**C47 · Window shatter** (earlier number 47) — medium · not interactive · no new art · Drafts E, F

Now and then a closing window breaks into the 4 by 4 pixel explosion instead of the normal close. The Minesweeper explosion ticket could share it.

- Reuses: `shared/beats.js` `windowExplode`.
- Risks: clickable: Shards decorate a copy after the real window has closed; no live control is destroyed. shake: A tiny shake only, with a calm form. motion: Reduced motion: the window just closes.

**C48 · Dust sheet** (earlier number 48) — large · not interactive · no new art · Draft C

The wallpaper sits under a dark sheet and three cats claw it off in bands, right to left.

- Reuses: `draft-c.js` `scratchBand, tearTiles, TARP`; `shared/stage.js` `buildTiles`.
- Art: The sheet is flat dark tiles.
- Risks: overlap: A dark layer over the wallpaper only; windows and icons stay above it. perf: A 12 by 8 grid of tiles; remove them when done. phone: Two cats at 375 px.

**C49 · Sunrise** (earlier number 49) — medium · interactive · no new art · Drafts A, B, C

The wallpaper runs the sunrise beat: night colours warm through dawn to day over a few seconds.

- Reuses: `shared/beats.js` `sunrise`; `shared/stage.js` `sky.set`.
- Art: Uses the site's day, night, sunrise and sunset images.
- Risks: flash: A slow ramp, never a sudden brightness jump. overlap: The tint sits under windows and icons, never over text. motion: Reduced motion: a single crossfade.

**C50 · Signs** (earlier number 50) — medium · not interactive · no new art · Drafts A, B, C

Cats carry word tiles in and set them down to spell a short message, then it fades.

- Reuses: `draft-c.js` `carryWord`; `shared/beats.js` `measureHeadlineWords, createWordTile`.
- Risks: overlap: The words sit on a decorative layer; keep them off open windows. phone: Words stack in one column at 375 px.

**C56 · Thrown at the glass** — small · interactive · no new art · Draft A

An icon flies at the screen from behind the visitor, blurs, shrinks into its slot and hits the glass with a ring.

- Reuses: `shared/beats.js` `slamIcon`; `shared/stage.js` `ring, shake`.
- Risks: clickable: The real icon moves by transform and answers a pointer when it lands. shake: A tiny shake only. motion: Reduced motion: the icon fades into place.

**C57 · Welcome banner** — medium · not interactive · no new art · Drafts A, B, C

A "Welcome to Rohin OS" headline rises word by word out of the horizon, amber turning white, then folds into the About window.

- Reuses: `shared/beats.js` `headlineDawn, headlineExit, openAboutWindow`.
- Art: Text in the site's own type.
- Risks: overlap: A big headline over the desktop: place it above the icons and let a click dismiss it. phone: Words wrap to three lines at 375 px. motion: Reduced motion: the headline fades in and out.

**C58 · Taskbar bounce** — small · interactive · no new art · Drafts A, B

The taskbar slides down out of sight and bounces back up, and the Start button presses itself.

- Reuses: `shared/beats.js` `taskbarRise`; `shared/stage.js` `taskbar.start`.
- Risks: clickable: The taskbar keeps working throughout; the self-press must not open the Start menu. shake: The bounce shake is capped. motion: Reduced motion: the taskbar stays put and Start flashes once.

### Sky over the wallpaper

Eclipse, comet, aurora, clouds and stars drawn over the wallpaper while the desktop stays usable.

**C28 · Eclipse** (earlier number 28) — large · not interactive · no new art · Drafts D, E, F

The sky darkens through the mid-eclipse palette, the sun is covered with only the corona showing, then the light returns.

- Reuses: `shared/scenes/sky.js` `panToSky, setEclipse, createSun`; `shared/assets/sun-eclipse-sheet.png` `eclipse frames`.
- Art: Generated sun-eclipse sheet, drawn by shared/assets/build/make_eclipse.py.
- Risks: flash: Light returns on a ramp, never a pop; nothing red at totality. overlap: A dark veil must never lower text contrast in open windows. motion: Reduced motion: a gentle dim and return, no corona animation.

**C29 · Comet** (earlier number 29) — small · not interactive · no new art · Drafts D, E, F

A small distant comet arcs across the top behind every window.

- Reuses: `shared/scenes/sky.js` `cometPass, createComet`.
- Art: Generated comet and trail sprites.
- Risks: overlap: Drawn behind windows and icons on a decorative layer. motion: Reduced motion: the comet fades in and out in place.

**C30 · Aurora** (earlier number 30) — medium · not interactive · no new art · Drafts D, E, F

A dim aurora band ripples along the top of the wallpaper for a while.

- Reuses: `shared/scenes/sky.js` `createAurora`; `shared/assets/aurora-sheet.png` `aurora frames`.
- Art: Generated aurora sheet.
- Risks: overlap: Dim, as the owner asked the intro's aurora to be, so it does not compete with content. motion: Reduced motion: a still band that fades in and out.

**C31 · Shooting stars** (earlier number 31) — small · interactive · no new art · Drafts D, E, F

A few streaks cross the sky, optionally with a "Make a wish" alert.

- Reuses: `shared/scenes/sky.js` `createMeteorField`.
- Art: Generated meteor sprites.
- Risks: overlap: Streaks on a decorative layer; never clipped at a layer edge. motion: Reduced motion: one static streak that fades.

**C32 · Passing clouds** (earlier number 32) — medium · not interactive · new art needed · Drafts D, E, F

Pixel clouds drift across at several depths.

- Reuses: `shared/scenes/sky.js` `createCloud`; `shared/assets/CREDITS.md` `Frogatto clouds by Jetrel (CC0)`.
- Art: Frogatto cloud sprites by Jetrel (CC0) live only in the prototype; they need to move under assets/ with a credit.
- Risks: art: Move the cloud art to assets/ and credit it per docs/validation/source-assets.md. overlap: Decorative layer under windows. motion: Reduced motion: clouds sit still and fade.

**C33 · Constellation** (earlier number 33) — small · not interactive · no new art · Drafts D, E, F

One constellation draws itself with faint twinkling lines: Aquarius, Orion, Cassiopeia or the Big Dipper, perhaps only at the visitor's night.

- Reuses: `shared/scenes/space.js` `constellations, createFigures`.
- Art: Star data from d3-celestial (BSD-3-Clause); the licence file must ship with the site.
- Risks: art: Keep the d3-celestial notice with the embedded data and credit it. motion: Reduced motion: the figure fades in lit, no twinkle.

**C34 · Written in stars** (earlier number 34) — medium · not interactive · no new art · Drafts D, E, F

Stars twinkle in as irregular clusters that spell a short message, hold for a second, then fall as meteors.

- Reuses: `shared/scenes/space.js` `starText, createTitle, CLUSTER_GLYPHS`.
- Art: Stars are drawn squares.
- Risks: phone: The message must stay legible at 375 px. flash: Twinkles are small and never full-screen. motion: Reduced motion: the message fades in and out.

**C66 · Nightfall** — medium · interactive · no new art · Drafts D, E, F

The wallpaper's sky darkens to night with a few stars coming out, holds, then the daylight returns.

- Reuses: `shared/scenes/sky.js` `createLightStack, setLight, createAir`.
- Risks: overlap: A tint on the wallpaper layer only; windows and icons keep their contrast. flash: A slow ramp both ways. motion: Reduced motion: a single slow crossfade.

**C67 · Look-up pan** — large · interactive · no new art · Drafts D, E, F

The whole desktop tilts down and slides off the bottom, showing a strip of sky above it, then settles back.

- Reuses: `shared/scenes/sky.js` `panToSky`; `shared/camera.js` `createWorld, animateTo`.
- Risks: clickable: Windows and icons move by transform and stay clickable while the pan runs. perf: Moving the whole page is a compositing cost: measure it before committing. phone: A shorter slide on small screens. motion: Reduced motion: no pan; the sky strip fades in and out.

**C70 · Nebula drift** — small · not interactive · no new art · Drafts D, E, F

A soft blue and purple nebula fades in behind the top of the wallpaper, drifts a little and fades out.

- Reuses: `shared/scenes/space.js` `createNebula`; `shared/assets/nebula.png` `nebula picture`.
- Art: Generated nebula sprite.
- Risks: overlap: A low-opacity decorative layer under windows. motion: Reduced motion: a still fade.

### Space

Meteors, hyperspace, Earth and the Moon. Mostly full-screen, so mostly rare and short.

**C35 · Meteor strike** (earlier number 35) — medium · interactive · no new art · Drafts D, E, F · **first batch**

A meteor hits the desktop: flash, ring, dust and a shake; nearby icons jolt.

- Reuses: `shared/scenes/space.js` `landing`; `shared/scenes/ground.js` `impact, joltNeighbours`.
- Art: Generated meteor sprites.
- Risks: flash: One capped flash; at most three a second; never saturated red. shake: Shake and the icon jolt are capped with a calm form. clickable: Jolted icons are the real elements and stay clickable.
- Why first: The smallest of the space pieces: one flash, one ring, a jolt.

**C36 · Icon meteor delivery** (earlier number 36) — medium · interactive · no new art · Drafts D, E, F

An app icon wrapped in flame streaks in and slams into its own slot.

- Reuses: `shared/scenes/space.js` `createIconSprite, createFlameStrips`; `shared/beats.js` `slamIcon`.
- Art: Generated flame sheet around the site's icons.
- Risks: clickable: The real icon moves by transform and answers a pointer when it lands. flash: A capped impact flash. motion: Reduced motion: the icon fades into its slot.

**C37 · Near misses** (earlier number 37) — medium · not interactive · no new art · Drafts D, E, F

Meteors whizz past with shakes that grow each time and never hit.

- Reuses: `shared/scenes/space.js` `meteorShower (onNearMiss)`.
- Art: Generated meteor sprites.
- Risks: shake: Capped, growing shakes; none in the calm form. flash: Near-miss pulses keep a 350 ms gap. motion: Reduced motion: streaks fade past with no shake.

**C38 · Hyperspace** (earlier number 38) — large · not interactive · no new art · Drafts D, E, F

For a few seconds Windows 98 icons and replica site windows stream past from a vanishing point with speed lines, then the desktop returns.

- Reuses: `shared/scenes/space.js` `accelerate, createTraffic, createWindowArt`.
- Art: Uses the site's own Windows 98 icons.
- Risks: overlap: A full-screen takeover; keep pointer events off it. perf: Dozens of moving sprites: use the phone counts (11 icons, four replicas). flash: No flashes; speed lines only. motion: Reduced motion: a brief starfield fade, no streaming.

**C39 · Re-entry burn** (earlier number 39) — large · not interactive · no new art · Drafts D, E, F

The screen edges catch pixel fire with heat shimmer for a few seconds, perhaps under an "overheating" alert.

- Reuses: `shared/scenes/space.js` `createFlameStrips (burn layer)`; `shared/assets/reentry-flame.png` `flame frames`.
- Art: Generated flame sheet.
- Risks: flash: Orange and white flame at the edges only; never a full-screen flash. perf: A camera-fixed layer and heat shimmer cost compositing time. motion: Reduced motion: a still glow at the edges.

**C40 · Satellite view** (earlier number 40) — medium · interactive · new art needed · Drafts E, F

A small window shows Earth centred on San Francisco with the Moon in view and meteors passing.

- Reuses: `shared/scenes/space.js` `createEarth, createMoon`; `shared/assets/earth-sf.png` `Earth pictures`.
- Art: NASA Blue Marble Earth views and the generated Moon live only in the prototype; they need to move under assets/ with a NASA credit.
- Risks: art: Credit NASA without implying endorsement; add the line to the Credits window. motion: Reduced motion: a still picture with no meteors.

**C41 · Camera hit** (earlier number 41) — large · not interactive · no new art · Drafts D, E, F

A meteor strikes and the whole view rolls and swings back in one move.

- Reuses: `shared/scenes/space.js` `turnToEarth, turningBox`; `shared/camera.js` `createWorld`.
- Risks: perf: A rotating full-screen layer is slow in software compositing; measure before committing. shake: A roll is a large movement: a calm form is a plain fade. flash: The hit flash is capped. clickable: If the real desktop rotates, it must stay clickable at its drawn place.

**C68 · Moon pass** — small · not interactive · no new art · Draft F

A small Moon drifts across the top of the screen behind the windows and leaves by parallax.

- Reuses: `shared/scenes/space.js` `createMoon`.
- Art: Drawn in code by the prototype; no file to move.
- Risks: overlap: A decorative layer under windows. motion: Reduced motion: the Moon fades in and out in place.

**C69 · Windows in transit** — medium · not interactive · no new art · Draft F

Replica windows of the site (About Me, Clash Royale Stats, Minesweeper, Calendar) and Windows 98 icons drift past in perspective over the wallpaper.

- Reuses: `shared/scenes/space.js` `createTraffic, createWindowArt`.
- Art: Replica windows are drawn in code; icons are the site's own.
- Risks: overlap: Replicas take no pointer events and must not look like real windows to a screen reader: aria-hidden. perf: Six replicas at most; four on a phone. motion: Reduced motion: they fade in and out in place.

### The intro itself

Events that bring back the loader or a piece of the intro as it was.

**C51 · Replay prompt** (earlier number 51) — small · interactive · no new art · Drafts D, E, F

An alert offers to replay the intro. Depends on the production cut chosen in the startup-animation ticket; the storyboard plans a "Replay intro" entry in Credits.

- Reuses: `draft-f.js` `sequence`; `intro/STORYBOARD.md` `Integration plan`.
- Risks: overlap: Must wait for the startup-animation ticket to choose a production cut. flash: The intro carries a flash warning: the replay prompt must repeat it.

**C52 · Short cut** (earlier number 52) — large · not interactive · no new art · Drafts D, E, F

A rare ten-second cut: meteor, landing, apps slam.

- Reuses: `shared/scenes/space.js` `landing`; `shared/scenes/ground.js` `appsSlam`.
- Risks: flash: Full flashes at the landing; cap and warn. shake: Shake at the landing, with a calm form. overlap: A full-screen takeover: rare, skippable, and not while a game is in progress.

**C65 · Loader window returns** — small · interactive · no new art · Drafts D, E, F

The "Downloading latest update of Rohin OS" window opens with a full progress bar, "Ready. Click Proceed to continue." and a Play intro animation checkbox; Proceed closes it.

- Reuses: `draft-f.js` `buildLoaderReplica`; `draft-f-intro.html` `loader window styles`.
- Art: A 98.css window.
- Risks: overlap: Overlaps the existing update prompt (C09); decide which keeps the wording. phone: Fits 375 px at the same scale.

### Agent's suggested first batch

Cheapest for the most payoff, each with its reason:

- **C01 · Neko dismisses it for you**: Needs only the actor port plus alerts the site already has: the smallest cat event.
- **C02 · Loose app**: Builds the knock-and-carry mechanic that the earthquake and Onett car tickets also need.
- **C07 · Bedtime**: Cheap: the bed icon and sleeping frames are already on the site, and every draft ends here.
- **C11 · Popup chase**: One production window plus one cat; a laugh for little code.
- **C18 · Pokémon parade**: Site art, one cat, a flat lane: the lowest risk of the cameos.
- **C54 · Upside-down icon**: A transform on a real icon plus the actor's scratch: no new art and no layout risk.
- **C35 · Meteor strike**: The smallest of the space pieces: one flash, one ring, a jolt.

C02 also builds the knock-and-carry mechanic that the earthquake and Onett car tickets need.

## Constraints an implementer must respect

- The prototype is frozen review material for another ticket. Port what is needed into `scripts/home/` and `assets/`; do not edit or move files under `docs/prototypes/`, and do not load them from the live site.
- A production event has no speed menu or Skip. It needs its own cancellable clock (the ground scene's `createClock` is the model) and must clean up on window close, page exit and a second trigger.
- Event resources load on demand and stay out of the entry warm-up list (`docs/validation/home-loading.md`). Registration, binding order, cache tokens and Administrator labels and previews follow `docs/validation/random-event-windows.md` and `docs/validation/admin-controls.md`.
- Cats on the live desktop are decorative: `aria-hidden`, no pointer events, taskbar still operable (`docs/validation/neko-stream.md`). A cat may press a control only by calling the same action the control runs.
- Displaced apps and buttons stay clickable and hoverable. Move the real element with transforms; do not swap in an inert copy. Prove it with real pointer clicks and `document.elementFromPoint()` at the displaced position.
- Random events arrive unprompted, unlike the intro behind its flash warning. Full-screen flashes, shakes and takeovers (C35, C37, C38, C39, C41, C44, C46, C52, C59, C60, C62, C67) need a cap and a reduced-motion form.
- Rotating or moving full-screen layers are slow in software compositing and a rotating canvas needs a diagonal-sized square; measure C41 and C67 before committing to them.
- Sourced art moves under `assets/` with its credit in the site's Credits window, following `docs/validation/source-assets.md`. Sources so far: Frogatto clouds by Jetrel, NASA Blue Marble, d3-celestial (its licence file ships with the data), and Supercell card art under its Fan Content Policy.

## Decisions the owner still has to make

1. Which suggestions to build, and in what order.
2. Whether events may reuse intro material before the intro's own production cut is chosen, or must wait for it.
3. Whether full-screen events are acceptable unprompted, and how rare each event should be.
4. Whether cat-driven versions replace the existing events they borrow (C09, C10, C11, C13, C24) or run as separate rarer variants.
5. Whether the boot-screen family (C42, C59, C60, C61, C62) belongs on a visitor's desktop at all, since it imitates a restart.
6. Where candidates overlap (C65 with C09 and C51; C53 with C02; C45 with C71, C72) and should be merged.
