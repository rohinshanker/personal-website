# A_leaderboard-result-loss-fixes__20261227 — Active

- Scope: Fix the nine ways an honest game result is lost or delayed on its way to the global leaderboard, found by the 2026-12-20 audit (M1 to M9 in `A_minesweeper-chord-replay__20261220.md`, "Audit findings").
- Status: active
- Opened: 2026-12-27
- Updated: 2026-12-27
- Current State: In progress on local branch `agent/leaderboard-audit-and-cursor` (worktree `/Users/Rohin/Desktop/coding_stuff/.worktrees/leaderboard-audit`), which starts from the modeling commit `4083ab4d` the owner approved on 2026-12-27 so the three pieces can go to `main` as one push. Three writer agents work on branches cut from it: `agent/audit-session-transport` (M1 to M5), `agent/audit-sudoku-restore` (M6, M7) and `agent/audit-publication` (M8, M9). Nothing is pushed. The owner asked for this work and for a commit on 2026-12-27 ("use this session as a coordinator to complete the minesweeper ticket + text cursor fix, commit those when they are done"); a push needs his word.
- Verification: None yet. Each fix ships with tests that fail without it. The coordinator runs the gates in `docs/validation/site-quality-gates.md` on the integrated tree and replays each of the nine cases in a browser against the Worker's own code and a private SQLite database.
- Cleanup: After the push deploys, move the reusable rules into `docs/validation/leaderboard-result-verification.md`, `game-stats-backend.md` and `game-stats-refresh-control.md` (the writers edit them with the code), then delete this ticket and its queue row and remove the three writer branches and worktrees.

Agent-written; the owner has not read this file.

## What the owner approved

On 2026-12-21 an agent put this list to him and he answered "m1-9 yes":

- M1. One failed timing or finish request loses the win. Fix: retry it.
- M2. Reloading or closing the tab during verification loses the win with no notice. Fix: resume on return.
- M3. A board request slower than three seconds makes the whole game local-only. Fix: a longer, retried start.
- M4. Any "409" answer is shown as "the game update is deploying", and the page stops publishing until it is reloaded. Fix: tell the cases apart and recover without a reload.
- M5 to M7. Three Sudoku pause and restore timing cases that leave a puzzle playable but unable to publish. Fix all three.
- M8. The hourly limit is 24 publications per address and Snake publishes every game, so a 25th game in an hour waits and can expire.
- M9. If the name generator cannot be reached, a profile can be saved as "API Error", and every result from it is then rejected. Fix: never save such a name.

For M8 he chose, the same day: "go with choice 2, but increase the limit for everything to be larger". Choice 2 was a bounded retry (the Worker says when the hour ends, the page retries once at that time, and stops at the six-hour expiry) plus a separate hourly allowance for Snake.

## Open with the owner

- M8 numbers. He named none. An agent proposed 120 publications an hour for Snake and 60 an hour shared by the other three games, up from 24 shared by all four. The build uses named constants; he has not confirmed the values.
- Each writer reports the choices it made where his words leave a gap; they are listed here once the work is integrated.
