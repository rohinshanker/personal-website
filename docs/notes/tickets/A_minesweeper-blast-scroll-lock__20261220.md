# A_minesweeper-blast-scroll-lock__20261220 — Active

- Scope: After a Minesweeper loss explosion, a board that scrolls cannot be scrolled until the next game. The explosion's chance stays at 33% of losses.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-20
- Current State: Built, reviewed and ready for the owner's review on local branch `agent/prod-ms-blast-scroll-lock` (`19deb9f` and its regenerated build `2af6894`, based on `5c8677f`). Nothing is on `main`. The owner has been given a rendered candidate to try and has not answered. This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: On the branch, `tests/ui/minesweeper-blast-scroll-lock.spec.mjs` (18 tests, with real scroll bars) and `tests/ui/minesweeper-explosion.spec.mjs` (26 tests) pass, with the Node suite and the static gates, by the writer's account; two deliberate breaks each failed a test. The coordinator scrolled an unlocked and a locked board with a real wheel, the scroll bar's end buttons, a dragged thumb and the scrolling keys at Expert 1280×800, Expert 375×812 and Intermediate 375×812: every input moved the unlocked board and none moved the locked one; the lock survived closing and reopening the window, and a new game released it. Not verified by anyone: a physical touch device, Firefox or WebKit, and the browser's own Find. Before `main`: rebase onto the current `main`, regenerate the game build once, and run the full gates in `docs/validation/site-quality-gates.md`.
- Cleanup: Resolve after the owner approves the rendered behaviour and it ships. The contract is already written in `docs/validation/minesweeper-loss-explosion.md` on the branch; delete this ticket and its queue row.

## Owner review gate

Owner's instruction (2026-12-08): a finished random event may not be pushed to `main` until the owner has reviewed it. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review.

## What the owner asked for

Owner's words (2026-12-20): "the production proposal should be 33% chance per every loss. in expert mode, where the minesweeper game can be scrolled, the scroll bar should be locked after exploding so that it cannot be moved."

## What was built

- The chance was already 33% of eligible losses, one draw per loss, and is unchanged.
- When the blast starts on a board that overflows, the board keeps its scroll position: wheel, touch, the scrolling keys, the scroll bar and scripted scrolling no longer move it. Cells stay clickable. A new game, or anything else that clears the damage, releases it.
- A damaged board that fits when it blows up and starts to overflow later (the window or the screen is narrowed) is locked at that moment.

## Decision for the owner

He named Expert. The lock follows whether the board scrolls, not the difficulty, so an Intermediate board in a narrow window is locked too and an Expert board that fits is not. This was the agents' choice; he has been asked and has not answered.
