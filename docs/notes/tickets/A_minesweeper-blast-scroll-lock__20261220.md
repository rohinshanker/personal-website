# A_minesweeper-blast-scroll-lock__20261220 — Active

- Scope: After a Minesweeper loss explosion, a board that scrolls cannot be scrolled until the next game. The explosion's chance stays at 33% of losses.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-20
- Current State: Live since 2026-12-20. The owner settled the open decision and asked for the push that day (see "Owner's decision"); the lock went to `main` as `87a0734` and its regenerated build `e5937dd`, and he approved the release run of `4322d10` himself that evening. An agent then compared four deployed files with `main` and read the live build token. He was given a rendered candidate to try and has not said whether he tried it. Stays open until he has seen it on the live site. This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: On the commits that ship, the static gates, the Node suite, the full browser suite and the visual baselines in the Linux container pass, run by the coordinating agent; `tests/ui/minesweeper-blast-scroll-lock.spec.mjs` (18 tests, with real scroll bars) and `tests/ui/minesweeper-explosion.spec.mjs` (26 tests) are part of that run, and by the writer's account two deliberate breaks each failed a test. On the branch build the coordinator scrolled an unlocked and a locked board with a real wheel, the scroll bar's end buttons, a dragged thumb and the scrolling keys at Expert 1280×800, Expert 375×812 and Intermediate 375×812: every input moved the unlocked board and none moved the locked one; the lock survived closing and reopening the window, and a new game released it. Not verified by anyone: a physical touch device, Firefox or WebKit, and the browser's own Find.
- Cleanup: Resolve after the owner has seen the lock on the live site. The contract is in `docs/validation/minesweeper-loss-explosion.md`; delete this ticket and its queue row.

## Owner review gate

Owner's instruction (2026-12-08): a finished random event may not be pushed to `main` until the owner has reviewed it. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review.

## What the owner asked for

Owner's words (2026-12-20): "the production proposal should be 33% chance per every loss. in expert mode, where the minesweeper game can be scrolled, the scroll bar should be locked after exploding so that it cannot be moved."

## What was built

- The chance was already 33% of eligible losses, one draw per loss, and is unchanged.
- When the blast starts on a board that overflows, the board keeps its scroll position: wheel, touch, the scrolling keys, the scroll bar and scripted scrolling no longer move it. Cells stay clickable. A new game, or anything else that clears the damage, releases it.
- A damaged board that fits when it blows up and starts to overflow later (the window or the screen is narrowed) is locked at that moment.

## Owner's decision

The lock follows whether the board scrolls, not the difficulty, so an Intermediate board in a narrow window is locked too and an Expert board that fits is not. He named Expert in his request; asked about this, he answered (2026-12-20): "scroll lock can be for any board view that scrolls." Later the same day he asked for the push: "push the scroll lock to main".
