# A_leaderboard-result-loss-fixes__20261227 — Active

- Scope: Fix the nine ways an honest game result is lost or delayed on its way to the global leaderboard, found by the 2026-12-20 audit (M1 to M9).
- Status: active
- Opened: 2026-12-27
- Updated: 2026-12-28
- Current State: Built, reviewed and gated on local branch `agent/leaderboard-audit-and-cursor` (worktree `/Users/Rohin/Desktop/coding_stuff/.worktrees/leaderboard-audit`), which starts from the modeling commit `4083ab4d` so the three pieces can go to `main` as one push. Nothing is pushed and nothing was sent to the production Worker. The owner asked for the work and a commit on 2026-12-27; a push needs his word, and the release run his approval. On 2026-12-28 he approved all twenty of the agents' choices below and accepted the two limits left in place. Asked the same day whether to push, he chose to hold; the branch stays local until he says otherwise.
- Verification: On the integrated tree, 2026-12-27: `node --test tests/*.test.mjs` 1591 of 1591; secret scan, syntax check, Biome lint (no errors), `git diff --check` and `update-game-integrity --check` pass; `npm run test:ui` 973 of 973; `npm run test:visual` 9 of 9 in the pinned container. `tests/ui/result-loss-acceptance.spec.mjs` plays real games in a page against the Worker's own code over a private SQLite database: 16 of 16 pass, and the 12 probes for M1 to M9 fail on the unfixed tree `b2d9668d`. Each patch has a "ready" from a reviewer of the other provider. Not verified: a physical phone, Web Locks in Firefox and Safari, a real browser's keepalive body limit, a changed system clock or a throttled page in a real browser, and the production Worker.
- Cleanup: After the push deploys and a result is seen on the live leaderboard, delete this ticket and its queue row. The rules already live in `docs/validation/leaderboard-result-verification.md`, `game-stats-backend.md`, `game-stats-refresh-control.md`, `game-stats-multiplayer.md` and `sudoku-board-controls.md`. Remove the writer branches and worktrees (`agent/audit-session-transport`, `-r2`, `-r3`, `agent/audit-publication`, `agent/audit-sudoku-restore`, `agent/audit-text-cursor`) by `/Users/Rohin/docs/validation/worktree-removal.md` once the release has deployed; the owner chose on 2026-12-28 to keep them until then.

Agent-written; the owner has read a summary in chat, not this file.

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

## Who built what

Writers: W1 (Claude Opus 5.5) M1 to M5, W2 (Codex) M8 and M9, W3 (Claude Opus 5.5) M6 and M7. Reviewers, each read-only and of the other provider: R1 (Codex) on W1 over four rounds, R2 (Claude Opus 5.5) on W2, R3 (Codex) on W3. The coordinator (Claude Fable 5.2) merged the three, wrote the acceptance probes and made one code change of its own, which R3 reviewed: a restore's late pause and restore request are retried. Yale Clarity's saved sign-in had expired, so the reviews went through Paseo instead.

## Choices put to the owner

Where his words left a gap, an agent chose. "Coordinator" marks a choice the coordinating agent made; the rest are the writer's.

On 2026-12-28 he answered: "approve: M8, M9, M2 is fine, M4, M5-M7". That confirms items 1 to 5, 8 to 11 and 13 to 20, the M8 numbers included. He asked what the M1 wait times are for and what the M3 decision is for and implies; after the explanation he answered, the same day: "M1 can be approved. M3 can be approved as well." That confirms items 6, 7 and 12, so all twenty are confirmed. He has not spoken to the two limits at the end.

Hourly limit (M8):

1. The numbers. Per network address and hour: Snake may publish 120 results of its own; Minesweeper, Sudoku and Solitaire share 120. Before, all four shared 24. New games stay at 120. To carry that, timing and finish requests rise from 240 to 960 and verification steps from 8,192 to 16,384.
2. A result refused by the limit waits and is sent once at the time the Worker names. If that try is refused too, it waits for Refresh or the next result instead of trying again by itself. The six-hour expiry is unchanged.
3. The wording: "Results are waiting for the hourly limit. Sending at <time>." and, when no time is known, "Results are waiting for the hourly limit. Use Refresh to try again."

Names (M9):

4. When the name generator cannot be reached, the page offers names it builds itself in the same style, all of which the Worker accepts.
5. Coordinator: a profile already saved with a name the Worker rejects counts as having no name. The player is asked for one at the next win, keeps the same identity and icon, and nothing is renamed silently. Skipping the prompt publishes without a name, as skipping always has.

Retries (M1):

6. Waits of 250 ms, 1 s, 3 s and 8 s, giving up after 30 seconds.
7. Coordinator: a clock start or resume is different. It is sent only within 2 seconds of the moment play starts or restarts; later than that, the game stays on the device. A late start would publish a time shorter than the time played. One cost: a quick pause and resume while the network takes more than 2 seconds leaves that game local-only.

Resuming after a reload (M2):

8. Up to 8 interrupted wins are remembered, within 512 Ki characters; the oldest give up their stored request first.
9. Coordinator: if the Worker first hears of a win only after the reload, and its time is more than 2 seconds longer than the page showed, the win stays local with a notice instead of publishing the longer time.
10. Coordinator: a win whose name prompt was still open when the page closed is treated on return as if the prompt had been skipped. It is saved on the device and published without a name. No dialog opens at page load.
11. A resumed result does not rewrite the time or score already shown on the device, and a corrected Snake score is not applied after a reload.

Board start (M3):

12. A board start gets 10 seconds with retries, up from 3. A browser that says it is offline starts local-only at once.

Conflicts (M4):

13. Only a refused new board means the game update is deploying, and that notice clears itself when the next board starts. Any other refusal makes that one game local-only, with one of three new notices: offline, the server could not start a verified game, or the server no longer agrees with this game's record.

Sudoku (M5 to M7):

14. After a restore the clock shows the Worker's time when that is later, and never moves back. Five seconds or more added reads "Time away counted: +MM:SS".
15. Play waits up to 3 seconds for a restore under "Restoring saved puzzle", and not at all offline; after that the puzzle carries on local-only.
16. With the same saved puzzle open in two tabs, only the tab playing it keeps its proof. A browser without Web Locks cannot tell who is playing, so a save whose pause was lost stays local there.
17. A save that says paused while the Worker says running stays local.
18. Play takes keyboard focus when it appears. It never did before; fixed along the way.
19. Coordinator: the waiting loader has no control that starts a new puzzle.
20. Coordinator: a late pause or restore request lost in transit is retried like any other request.

## Limits left in place

Coordinator's decisions. The owner accepted both on 2026-12-28, choosing "Accept the limit" for each when asked:

- A page closed while its win is still waiting on a timing request leaves nothing to resume. The player is told once and the result stays local.
- A rate-limit answer on a timing or finish request that names a wait longer than 30 seconds is final for that game.
