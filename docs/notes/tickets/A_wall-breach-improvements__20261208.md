# A_wall-breach-improvements__20261208 — Active

- Scope: Improve the Attack on Titan random event (`wall-breach`): its build-up, the breach itself and its alert window.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-20
- Current State: A sixth-round draft is ready for the owner's review (built 2026-12-20 to his fifth review; see "Draft round six"): he approved the ten movement patterns, and now the alert opens centred and lower, the gas is drawn with the Soot Sprites event's smoke, and each scout flies 0.2× faster than the one before, from 1.2×. He is asked to choose the smoke's colour and whether the speed should stop climbing. It plays on the real Home page beside the unchanged live event, under `docs/prototypes/random-events/drafts/wall-breach/` on local branch `random-events/integration`. Nothing is on `main` and the event itself is not changed. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: After the owner picks a direction: `node --test tests/gears-nest.test.mjs tests/random-event-cooldown.test.mjs tests/managed-random-event-windows.test.mjs`, a browser spec for the sequence at 375×812, 768×1024, 1280×800 and 1440×900 under both motion preferences, the Administrator preview and direct trigger, `node scripts/update-game-integrity.mjs --check`, the full gates in `docs/validation/site-quality-gates.md`, then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move any reusable sequence or shake contract into `docs/validation/random-event-windows.md`, then delete this ticket and its queue row.

## Draft round six (2026-12-20)

Agent-written record of the owner's fifth review and what was built from it; he has not read this section.

- Owner's review of round five (2026-12-20): "the animations A-J look good. have the smoke match the same smoke sprites that the soot sprites use. the wall breach window should appear lower and closer to the middle, so that armin can land on it. the for each of the scouts that starts, they should have an increased speed on the animation, with the first scout traveling at 1.2x, the next at 1.4x, the next at 1.6x, etc."
- Where: `random-events/integration` at `d43df49` (the writer's commit is `55c8ee2`, merged as `fe1dc99`), same worktree, harness and version ids.
- Patterns: A to J are approved and unchanged. Which scout flies which pattern is still the agents' choice.
- The alert: it opens horizontally centred with its top edge half way down the space above the taskbar, and is never drawn at the old bottom-left place first. At 1280×800 its box is 470,374 to 810,495 (round five: 12,614 to 352,735); at 375×812 it is 18,380 to 358,501. Armin lands on its top edge and fires from there.
- Smoke: the gas uses a copy of the Soot Sprites event's puff shapes (`scout-smoke.js`), in that event's black by default. A puff is 22 to 44 px and lives 2.2 to 3.4 s; the soot event's own puffs are 76 to 196 px and live 5.3 to 7.3 s. Armin's flare smoke stays red.
- Speed: scout n flies at (1 + 0.2 n)×, so 1.2× for the first and 4.2× for the sixteenth, and the gaps between starts shrink to match. The scout phase takes about 8.9 s (round five: about 15 s). A phone flies twelve scouts, the last at 3.4×. Erwin keeps his round-five pace.
- Two switches on the draft page, both for him to settle: the smoke in the same shapes in white, and a cap that stops the speed climbing at 2.4× (the phase then takes about 9.8 s).
- Consequences of the speed-up: a hook's hold falls from about 1.7 s for the first scout to 0.4 s for the last; three late crossings changed characters because Armin's two crossings overlapped at the new speeds.
- Agents' choices where his words left a gap: "the soot sprites" read as the live Soot Sprites event; the smoke's default colour; no cap by default; smaller, shorter-lived puffs than that event's so the desktop stays visible; fliers pass in front of the alert and gas behind it.
- Checked by agents, not by the owner: `tests/wall-breach-scouts.test.mjs` (62 tests) and `tests/ui/random-event-draft-wall-breach.spec.mjs` (59 tests, run twice) pass on the writer's commit by its account; on the merged branch the coordinator recorded the alert's box on every frame, clicked "Copy that!" with a real mouse under crossing scouts, pressed Stop mid-flight and both switches, at 1280×800 and 375×812, and found no page error. Nobody has judged it by eye at real speed.
- Left open by the round: black or white smoke; the cap; who flies which pattern.

## Draft round five (2026-12-20)

Agent-written record of the owner's fourth review and what was built from it; he has not read this section.

- Owner's review of round four (2026-12-20): "for the breach response, after the flash plays the wall breach should automatically open rather than waiting for erwin to play an animation. erwin should also run past without stopping to do the animation. the first couple scouts should have what the older animation did, where they hooked onto the window to swing by or landed on top. armin will still shoot the flare, but while this is happening the faster scouts can zip by. the scouts that are releasing smoke from their ODM gear should release more smoke that lingers and is a bit larger + random, as now it is just a sparse set of dots of smoke following the scout uniformly. rather than just briefly shooting their grapples out and retracting them, their hooks should stick to the target for ~2s before they retract, and they should appear to be slightly affected by gravity (parabola based on forward velocity). they should grapple a bit higher and a couple should grapple to near the top right to swing a bit. you can show me examples of movement patterns so i can approve some of them and they can be assigned to the scouts. the faster can zip by, and should accelerate forward. note that in the final version the scouts with different movement patterns and speeds will be interspersed."
- Where: `random-events/integration` at `58477e2` (the writer's commit is `ad8d558`), same worktree and harness. Version `wall-breach-scouts` is the event; the new version `wall-breach-patterns` shows the patterns one scout at a time, each with its letter in the corner and its own replay button after the first Play.
- The opening: the alert opens 5.26 s after the first shake, as in the live event, with nobody on screen. Erwin enters 0.2 s later and holds one speed across the screen; he never rears.
- Ten patterns: A window hook and swing past, B land on the alert, C high hook and shallow arc, D top-right swing, E zip, F two-hook chain, G climb, H dive and pull up, I long carry and late hook, J rising zip. A to E are the five he described; F to J are the writer's additions.
- Hooks and gravity: a hook is lobbed onto its target and holds 1.6 to 2.4 s before it lets go; a zip holds 0.5 to 0.9 s because its whole crossing lasts about a second. Free flight is a parabola set by forward speed, a slack wire sags, and a taut one swings its scout. Most hooks take the top edge; D, G and J take the top right.
- Gas: bursts of two to seven puffs strung back along the path, larger and uneven, each living 1.1 to 2.3 s before it breaks up.
- The event: after Erwin's ride, sixteen scout crossings with slow and fast ones interleaved, over about 15 s from the alert opening. Eren hooks the alert first; Armin lands on it and fires the flare while a zip crosses. A phone flies twelve of the sixteen.
- Agents' choices where his words left a gap: all three readings of "gravity" are built (the scout's path, the hook in flight, the wire); the short hold for zips; which scout flies which pattern, with Armin as the lander, all marked provisional in the draft.
- Checked by agents, not by the owner: `tests/wall-breach-scouts.test.mjs` (48 tests) and `tests/ui/random-event-draft-wall-breach.spec.mjs` (46 tests, run twice) pass on the writer's commit by its account, with four deliberate breaks each failing a test; the coordinator played the event at real speed at 1280×800 and the pattern version at 1280×800 and 375×812 on the merged branch, read the frames, and found no page error. Nobody has judged it by eye at real speed.
- Left open by the round: which letters he keeps and who flies which; whether zips should also hold about two seconds; on a phone the top-edge patterns stay in the top 150 to 200 px; a landscape phone is too short for D and H, which was checked by simulation only.

## Draft round four (2026-12-11)

Agent-written record of the owner's third review and what was built from it; he has not read this section.

- Owner's review of round three (2026-12-11): "see the newly added sprite sheets in downloads. have the scouts all coming from the same direction, try to make armins flare look more natural and flare like, as well as the animation, and speed up erwin's run speed + decrease how much time he needs to spend rearing the horse. also see if footage from the senran no samurai kingdom game can be found to figure out how to match frames for the animation and make it look smoother. have some of the scouts flying by accelerate, so they have some more screentime by starting slower. also, have them all come from the same direction. have the first version of each scout come slowly, then add a couple copies of them scattered after that will travel at faster speeds."
- Where: `random-events/integration` at `00353b7`, same worktree, harness and version id (`wall-breach-scouts`) as before.
- New sheets: Christa, Annie, Reiner and Hange, from his Downloads, kept unchanged in `docs/assets-src/random-events/scouts/` with the first five. Only their plain scout frames are used; no Titan, crystal or costume frame.
- One direction: Erwin and all eight scouts enter from the left, the scouts 400 ms apart, and no sprite is mirrored.
- Slow first, then fast copies: each scout's first crossing takes 2.3 s or 2.7 s. Levi, Eren, Annie and Hange accelerate all the way across, leaving at about four times their entry speed; Mikasa, Christa and Reiner hold a steady speed. Then two copies of each scout cross at scattered heights in 0.8 s to 1.0 s each (one copy each on a phone, to limit crowding). Erwin is never copied.
- Erwin: gallop 390 sheet px/s (round three: 240); the whole rear takes about 0.42 s with 0.10 s at the top (round three: 0.72 s and 0.22 s).
- Armin's flare: he lands on the alert, raises the gun, fires and hooks away. The round leaves the gun with a small rounded burst, slows as it climbs and leaves a dense trail of square red puffs that drift sideways, grow, darken and fade from the bottom up, ending in a cloud that lingers and clears on its own. The wide red bar drawn into the sheet's own firing frames is masked out so that only this burst and trail show. He recoils one pixel as it fires.
- Footage: the search found no footage of these scouts moving in the game. Frame timings (100 ms flight poses, 83 ms gallop poses) are inferred from footage of the game's other units, not measured on these sprites.
- Length: the scout scene now lasts about 11.5 s at 1280×800 and 9.5 s on a phone, after the unchanged 5.3 s opening (round three: about four seconds).
- Credits: four more entries (Christa, Annie, Reiner, Hange), each with its idle loop and the same source link. With those entries the Credits window was taller than a phone screen, so on the draft branch it is now limited to the screen above the taskbar and its list scrolls (`styles/home/base.css`).
- Agents' choices where his words left a gap: "a couple copies" read as two; which scouts accelerate; under reduced motion a still of all nine characters with fades.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-wall-breach.spec.mjs` (31 tests), `tests/ui/credits-random-event-art.spec.mjs` and `tests/wall-breach-scouts.test.mjs` pass on the merged branch; the coordinator read contact sheets of the scene every 50 ms and of the flare every 30 ms at 375×812 and 1280×800.
- Left open by the round: the nine sheets are a commercial game's art, used without a licence, and their runtime copies sit under `assets/`, which the site deploys; merging the branch would publish them. No sound. The production build is not started.

## Draft round three (2026-12-10)

Agent-written record of the owner's second review and what was built from it; he has not read this section.

- Owner's review of round two (2026-12-10): "give the scouts more speed as they travel. if there is no good running animation for the scouts, just have them grapple past quickly. note for attack on titan, they dont just swing, they usually grapple very fast towards a target. using the website and the attack on titan section, feel free to add all of the rest of the characters who have ODM gear/grapple animations, and if they have a running one you can have them run a bit. have them be staggered and travel fast, and also ensure armin does the flair shooting animation. erwin does not need to hold the rearing pose for so long so it looks less awkward and can also move faster horizontally to make the animation feel a bit better."
- Where: `random-events/integration` at `5dda437`, same worktree, harness and version id (`wall-breach-scouts`) as round two.
- What changed: every scout now fires a wire at a target and is reeled straight in at speed, lets go and carries on to the next wire; nobody hangs or swings back, and nobody runs (the sheets' "run" strips are a three-frame lunge, the agents' reading). Entries are 350 ms apart from both sides, starting once the alert is open. Armin lands on the alert and plays all three flare frames (0.20 s, 0.20 s, 0.55 s) with the smoke column. Erwin's rear lasts 0.72 s (0.22 s at the top) and his gallop is 240 sheet px/s, up from 140. A scout crosses in about one to two seconds; the scene ends about four seconds after the alert opens.
- Not done: no further characters. The sprite site answers automated requests with a challenge page, which agents do not work around; more sheets need the owner to download them, as he did the first five.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-wall-breach.spec.mjs` (31 tests) and `tests/wall-breach-scouts.test.mjs` pass on that commit; the coordinator recorded the scene at half speed at 375×812 and 1280×800 and read the frames in order.

## Draft round two (2026-12-10)

Agent-written record of the owner's review and what was built from it; he has not read this section.

- Owner's review of the first drafts (2026-12-10): "keep the original with the screenshakes. before the message comes up, the following erwin sprite sheet from downloads should be used to have erwin run in on his horse (on the bottom task bar), do the horse rearing up animation in the middle of the screen, and then keep running from left to right. when the horse rearing happens, the \"all scouts to your posts\" message should pop up. armin (sprite sheet also in downloads) should immediately hook onto the window using ODM gear (see the sprite, and consider how the metal lines can be stretched to be longer and look natural still), and then lands on top of the window before shooting his flare gun in the air (which should also shoot a trail of pixelated smoke into the air) and then grapples away. in parallel, eren, mikasa, and levi should also start running/grappling across, with one of them grappling in from the side, catching on the window, and then grappling a second time offscreen to continue past it (without stopping on window) another should run halfway across and then grapple offscreen, and another should run in a bit and then begin grappling. prioritize keeping everything looking pixelated, and focus on making the physics look like it does in attack on titan/other fan animations so that the characters moving doesnt feel awkward". And: "be sure to add each of the sprites to the credits section with the link to https://www.spriters-resource.com/mobile/senransamuraikingdom/, and have an idle animation of one of the characters for the icon of its entry".
- Where: local branch `random-events/integration` at `00dadd5`, in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/random-events-integration`: the drafts and their review harness are in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that worktree and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`.
- Versions: `wall-breach-current`, the live event unchanged, and `wall-breach-scouts` "Scouts answer the breach", which replaces the two first-round versions. After the live shakes and flash, Erwin gallops in along the top of the taskbar, the horse rears mid-screen and the live alert opens at that moment; he rides on and out to the right. Armin fires a wire at the alert, swings in, lands on its top edge, fires a flare that leaves a column of square red smoke, and grapples away. Eren swings in from the side, catches the alert and goes on with a second wire off screen without landing. Mikasa runs half way and grapples out. Levi runs a short way and begins grappling. The scene lasts about eight seconds after the shakes; the alert stays until it is answered.
- How it moves: a fixed-step simulation (`scout-sim.js`): a wire takes about a tenth of a second to fire, a hooked scout is a pendulum on a rope that is reeled in, and between wires there is only gravity, with speed carried through every hand-over. Frames come from the sheets by direction of travel, mirrored to face it, never rotated. Wires, gas puffs and smoke are drawn on the same pixel grid as the sprites: one screen pixel per sheet pixel at 375×812 (figures about 52 px tall), two at the larger sizes. If the alert is dragged or closed mid-swing, a wire hooked on it lets go.
- The art: five sheets the owner downloaded from The Spriters Resource, kept unchanged in `docs/assets-src/random-events/scouts/` with `SOURCE.md`, runtime copies in `assets/random-events/scouts/`. The first writer (an agent) painted its own stand-in figures instead and declined to use the sheets; a second agent replaced them, so nothing painted remains.
- Agents' choices where his words left a gap: which of Eren, Mikasa and Levi takes which part; flight frames without a drawn wire, so only the simulated wire shows; under reduced motion a still of the squad at the rear with the flare raised; no sound.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-wall-breach.spec.mjs` (29 tests) and `tests/wall-breach-scouts.test.mjs` pass on that commit; the coordinator recorded the scene every 200 ms at 375×812 and 1280×800 and read the frames in order, with stills at 768×1024, 1440×900 and under reduced motion.
- Credits: the draft branch's Credits window has one entry per character (Erwin, Armin, Eren, Mikasa, Levi), each linking to `https://www.spriters-resource.com/mobile/senransamuraikingdom/` with that character's idle loop as its icon, shown at half size and still under reduced motion; the strips load only when Credits is opened. Covered by `tests/ui/credits-random-event-art.spec.mjs` and `tests/credits-random-event-art.test.mjs`.
- Left open by the round: the sheets are a commercial game's art, used without a licence, and their runtime copies sit under `assets/`, which the site deploys; merging the branch would publish them. The alert appears wherever the live event puts it, so on some runs the squad works in a corner. Levi's standing frames in his sheet show him in his cleaning outfit, and those are what the reduced-motion still uses. The production build (registration, cache tokens, the reduced-motion form of the live shakes and flash) is not started.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

"Improve the attack on titan one." No further detail was given.

## What the event does today

- Registered as `wall-breach` in `scripts/home/events/prompts.js`, an interactive event with the standard probability.
- `runWallBreachSequence` shakes the page three times 1500 ms apart, shakes a fourth time under a 760 ms full-white flash, then opens the alert.
- Each shake puts `is-wall-breach-shaking` on `<html>` for 360 ms (`wall-breach-screen-shake` in `styles/home/random-events.css`, offsets of about 10 px in two steps). Every shake is identical.
- The alert is the shared `random-alert-window` shell titled "Wall Breach", with `assets/random-events/wall-maria-logo.png` (233 KB), the line "Wall Maria has been breached. All scouts to their posts!" and one button, "Copy that!".
- `tests/gears-nest.test.mjs` pins the constants, copy, markup and stylesheet names; it changes with the event.
- An agent found no `prefers-reduced-motion` branch for the shake or the white flash in `prompts.js` or `random-events.css`. Confirm this and fix it here whichever direction is chosen.

## Proposals (agent-written, none selected)

1. **Footsteps that approach.** Each shake is stronger and closer together than the last, with dust falling from the top edge and desktop icons jolting on each step.
2. **Show the breach.** After the last step, something visibly breaks: a hole or crack opens at an edge of the screen with debris and steam before the alert appears. Needs new art; say what the source should be.
3. **A Titan at the wall.** A figure looms over the top edge before the breach. Needs art and a decision on how closely it follows the anime.
4. **Scouts answer.** After "Copy that!", cats run in and take posts on the desktop icons. Reuses the Neko crew from `O_intro-animation-random-events__20261208` (suggestion 14).
5. **A better alert.** A lighter emblem, an alarm-styled window, or a second button such as "Retreat" with its own outcome.
6. **Sound.** Footsteps and an impact, muted by the Administrator audio-off switch like Solitaire's impact sound.

## Constraints

- If anything on the desktop is knocked loose, it stays clickable and hoverable while displaced (the owner's rule for this batch).
- The earthquake, now live, also shakes the screen (`docs/validation/earthquake-event.md`). The two events must read differently; share the shake code, not the look.
- Cap the white flash and give the shake a reduced-motion form.
- Registration, binding, cache tokens and the Administrator preview follow `docs/validation/random-event-windows.md`; changing `prompts.js` or `random-events.css` requires the token bumps and integrity regeneration described there.

## Decisions the owner still has to make

Owner's review (2026-12-10) settled all three for the draft: keep the event as it is and add the scout scene he described, with the sprite sheets he supplied. Whether that art ships is his call at the final review.

1. Which proposals to build, or a different direction altogether.
2. What is wrong with the event today, in the owner's eyes (too plain, too slow, too abrupt, the wrong image).
3. Whether new Attack on Titan art may be added and from which source.
