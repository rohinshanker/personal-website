# A_minesweeper-loss-explosion__20261208 — Active

- Scope: Occasionally, losing at Minesweeper blows the app up: a sped-up explosion plays, the tiles fly everywhere and a hole is left in the window that shows what is behind it. The smiley face restores the board and starts a new game.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-11
- Current State: The owner cleared the round-two "Local blast" draft for `main` on 2026-12-10 with two changes: "have the https://www.youtube.com/watch?v=0fr3_f9vKa8 sound effect play on explosion, then this looks good for main - have the explosion animation happen 33% of the time when a player loses". The production feature with both is on `main` (commits `330338d`, `278c0ef` and `3b3de21`, build `5602382`) and deploys when he approves that push's release run. He has seen the draft, not the production build, and nobody has heard the sound in place: every check ran headless. This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: The contract and its tests are in `docs/validation/minesweeper-loss-explosion.md`. On the merged tree agents ran the gates in `docs/validation/site-quality-gates.md`: Node tests 873 of 873, syntax, Biome, the secret scan and the integrity check; the full UI suite, 710 of 710; and the visual baselines, 9 of 9 with none changed. The coordinator also lost real games on the production build at 375×812 and 1280×800, checked that nothing loads before Minesweeper opens, that the sound plays once per blast, that the holes survive close and reopen and that the face clears them.
- Cleanup: Once the release has deployed and the owner has seen and heard the blast on the live site, resolve and delete this ticket and its queue row. The reusable contract is already in `docs/validation/minesweeper-loss-explosion.md`.

## Production build (2026-12-11)

Agent-written; the owner has not read this section.

- Built by a delegated writer from the approved draft, repaired once after an independent agent review and the coordinator's checks, then fixed again by the coordinator. An agent's review is not the owner's review.
- A third of losses explode (`LOSS_CHANCE` 0.33). Administrator → Run has **Explode next Minesweeper loss** and **Preview Minesweeper blast**.
- The sound is the video's audio with its leading silence cut and the level lowered 11 dB to sit near Solitaire's impact sound. The source file and the exact `ffmpeg` command are in `docs/assets-src/random-events/minesweeper/SOURCE.md`. The video states no licence; the MP3 is deployed with the site and the Credits window links the video.
- The face restores every tile at once and the debris fades, as he asked in round two ("the reset button should just instantly reset the tiles back to their spots and the remainign ones should fade away"); that replaces the Solitaire-style snap-back in the original request below.
- The blast is presentation only: a test compares the recorded loss, statistics and session of the same game with and without a blast and finds them identical.
- Agents' choices where his words left a gap, for him to confirm or change:
  - A loss that explodes skips the ordinary 30% loss random event, so two things do not fire at once.
  - The "you lose" banner is hidden while the board is damaged and comes back if the damage is cleared without a new game.
  - Under reduced motion the holes and the dim digit appear at once, with no flight or flash; the sound still plays.
  - No blast when the window is not showing, when Administrator effects are off, or before the blast's files have loaded: that loss is an ordinary one.
  - The explosion picture is the site's existing `pixel-explosion.gif` drawn as 17 frames over 0.68 s.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- The Minesweeper app explodes occasionally upon a loss.
- An explosion GIF plays, sped up.
- Tiles fly everywhere.
- There is a hole in the window where you can see behind it.
- Clicking the smiley face to reset makes the dispersed elements snap back in, like the animation for Solitaire completing.
- Where apps or buttons fall, they stay clickable and hoverable (the owner's rule for every event in this batch).

## Constraints

- Presentation only. The explosion never changes the engine state, the recorded loss, statistics, the verified session or the leaderboard result (`docs/validation/shared-game-layer.md`, `docs/validation/leaderboard-result-verification.md`). The loss is recorded before the first frame.
- Every exit restores a clean window: the face, a difficulty change, the keyboard controls in `docs/validation/minesweeper-keyboard-controls.md`, closing or reopening the app, and page exit. No scattered piece may outlive the window.
- The window stays draggable and closable while exploded, and the hole moves with it.
- Any control that is thrown clear stays clickable and hoverable where it lands. Move the real elements with transforms, not inert copies.
- Scattered pieces must not block the rest of the desktop: taskbar, icons and other windows stay operable.
- Under reduced motion there is no flight and no flash; choose a still form with the owner.
- Changing `minesweeper.js`, `minesweeper.css` or `home.html` requires the cache-token bumps and integrity regeneration in `docs/validation/home-loading.md`.
- Add an Administrator control that forces the explosion so it can be reviewed without losing repeatedly (`docs/validation/admin-controls.md`).
