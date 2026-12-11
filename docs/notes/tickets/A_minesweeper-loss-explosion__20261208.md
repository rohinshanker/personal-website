# A_minesweeper-loss-explosion__20261208 — Active

- Scope: Occasionally, losing at Minesweeper blows the app up: a sped-up explosion plays, the tiles fly everywhere and a hole is left in the window that shows what is behind it. Clicking the smiley face snaps the scattered pieces back in, like Solitaire's completion animation, and starts a new game.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-10
- Current State: A second-round draft is ready for the owner's review (built 2026-12-10 from his notes on the first round): one version, "Local blast", that plays on the real Home page, under `docs/prototypes/random-events/drafts/minesweeper-explosion/` on local branch `random-events/integration`. Nothing is on `main` and the event itself is not implemented. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: Node tests for the trigger chance, the scatter plan and the unchanged game result; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that forces the explosion, samples the hole with `document.elementFromPoint()`, clicks the face where it sits, checks every piece returns to its exact slot, and covers every other way out (difficulty change, closing the window, dragging it, resizing) under both motion preferences; `node scripts/update-game-integrity.mjs --check`; the Minesweeper and shared-game suites; the full gates in `docs/validation/site-quality-gates.md`; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move the reusable contract (trigger, scatter, hole, snap-back, guards) into a validation document, then delete this ticket and its queue row.

## Draft round two (2026-12-10)

Agent-written record of the owner's review and what was built from it; he has not read this section.

- Owner's review of the first drafts (2026-12-10): "it should cause only a few of the tiles around the mine to explode, and then maybe a couple ones in a blast radius around the click should also have lower chances of being shot out. one of the numbers on the mines left counter should get knocked off by the explosion, and another one should glitch out a bit between values to indicate its damaged. the explosion itself should follow a similar pattern to roblox native items exploding, where things fly around violently+quickly. they should bounch off the walls and eventually settle on the ground. the reset button should just instantly reset the tiles back to their spots and the remainign ones should fade away. also, if minesweeper is closed, it should cause the tiles scattered to fade away, and the missing pieces in the the minesweeper window should still be there if the game is not reset again."
- Where: local branch `random-events/integration` at `00dadd5`, in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/random-events-integration`: the drafts and their review harness are in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that worktree and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`.
- Version: `minesweeper-explosion` "Local blast" replaces both first-round versions. The 3×3 block around the mine always goes; tiles out to three cells away go with a falling chance. The pieces are thrown fast, bounce off the screen's edges and the ground, and settle on the taskbar line. One digit of the mines-left counter is knocked off and flies with them; another flickers between values. Each missing tile leaves a hole you can see and click through. The face restores every tile at once and the debris fades. Closing the window fades the debris; reopening it shows the same holes until the face is pressed.
- Agents' choices where his words left a gap: the "you lose" banner is hidden while the board is damaged; there is no blast sound; the snap-back flight from the first round is gone, since he asked for an instant reset.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-minesweeper-explosion.spec.mjs` (12 tests) passes on that commit, and the coordinator rendered the blast, the settled debris, the reset and the close-and-reopen path at 375×812 and 1280×800 and read the frames.
- Left open by the round: every loss explodes in the draft (decision 1). The draft keeps the holes across a close by overriding the window's close hook; production needs the same change in Minesweeper's lifecycle. The draft loses a real local game through the normal engine and records no result, so the production guards on statistics, the verified session and the leaderboard are not exercised. The Administrator control is not built.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- The Minesweeper app explodes occasionally upon a loss.
- An explosion GIF plays, sped up.
- Tiles fly everywhere.
- There is a hole in the window where you can see behind it.
- Clicking the smiley face to reset makes the dispersed elements snap back in, like the animation for Solitaire completing.
- Where apps or buttons fall, they stay clickable and hoverable (the owner's rule for every event in this batch).

## Existing code to build on

- Loss handling is `msCheckWin` in `scripts/home/features/minesweeper.js`: it sets the face to `lose`, shows the "you lose" banner, reveals the mines and calls `notifyActivity("gameLoss", { game: "minesweeper" })`. The explosion starts after that point.
- The face is `#ms-reset` (`aria-label="New game"`); its click calls `msNewGame`. The snap-back runs before or alongside that call.
- `assets/random-events/pixel-explosion.gif` (59 KB) is already used by the vanishing popup and Gears Nest. An agent assumes this is the GIF meant. A GIF cannot be sped up from CSS or script: "sped up" needs a faster re-encode through `npm run media:optimize` or a frame-stepped sprite sheet (`docs/validation/media-formats.md`).
- Solitaire's flight is specified in `docs/validation/solitaire-auto-solve.md`: each piece floats up for 55% of its interval, snaps home over the next 30% with an ease-in, lands with a white edge flash, the `hero-parry.mp3` impact through a four-element audio pool and a 12 px window knock; the interval starts at 1000 ms and shrinks by ×0.86 to a 120 ms floor. Reuse that timing and feel, with Minesweeper's own pieces.
- The intro prototype's `windowExplode` (4×4 window shatter, `docs/prototypes/startup-animation/shared/beats.js`) is a possible source for the blast.

## Constraints

- Presentation only. The explosion never changes the engine state, the recorded loss, statistics, the verified session or the leaderboard result (`docs/validation/shared-game-layer.md`, `docs/validation/leaderboard-result-verification.md`). The loss is recorded before the first frame.
- Every exit restores a clean window: the face, a difficulty change, the keyboard controls in `docs/validation/minesweeper-keyboard-controls.md`, closing or reopening the app, and page exit. No scattered piece may outlive the window.
- The window stays draggable and closable while exploded, and the hole moves with it.
- Any control that is thrown clear stays clickable and hoverable where it lands. Move the real elements with transforms, not inert copies.
- Scattered pieces must not block the rest of the desktop: taskbar, icons and other windows stay operable.
- Under reduced motion there is no flight and no flash; choose a still form with the owner.
- Changing `minesweeper.js`, `minesweeper.css` or `home.html` requires the cache-token bumps and integrity regeneration in `docs/validation/home-loading.md`.
- Add an Administrator control that forces the explosion so it can be reviewed without losing repeatedly (`docs/validation/admin-controls.md`).

## Decisions the owner still has to make

Owner's review (2026-12-10) settled 2 to 4 by describing the blast: holes are real, the tiles near the mine and one counter digit fly, and the pieces settle on the ground. Still open: 1, 5, 6 and 7. His reset is instant, which replaces the Solitaire-style snap-back in the original request.

1. How often "occasionally" is. Agent's suggestion: one loss in six.
2. Whether clicks pass through the hole to what is behind it. Agent's suggestion: yes, so the hole is real.
3. Whether only the tiles fly, or also the counters, the face, the frame and the title bar. If the face flies, it is still the reset control where it lands.
4. Where the pieces come to rest: scattered over the desktop, piled on the taskbar, or off screen.
5. What happens to the "you lose" banner during the explosion.
6. Whether the ordinary `gameLoss` random events (30% on a loss) are suppressed when the explosion plays, so two things do not fire at once.
7. Whether the explosion has sound beyond the snap-back impact.
