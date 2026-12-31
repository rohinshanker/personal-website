# A_release-bundle__20261229 — Active

- Scope: One push to `main` carrying every finished, unpushed piece of work found on 2026-12-29, merged on branch `release/bundle-1229`.
- Status: active
- Opened: 2026-12-29
- Updated: 2026-12-30
- Current State: On `main` since 2026-12-29 as `338e5e0f`; it deploys when the owner approves a release run. Its first three release runs failed on tests on GitHub's runners and deployed nothing: five tests in the first, one more in the second and two more in the third. Running the whole suite repeatedly before the fourth found five more tests that race the page; the repairs of all thirteen are on `main` since `73f847c1`, and the rules they left are in `docs/validation/test-suite.md`. The fourth run, 52724523759 of `e09daa01`, passed every check on 2026-12-30 (fifteen browser shards, 2 min 09 s to 4 min 47 s) and waited at his approval gate. The two window faults found on the way are fixed in the commit that carries this line, at his word of 2026-12-30 ("i approve these fixes to be made"); pushing it replaces the waiting run with a new one (see "Window faults fixed"). The two older flaky tests that the faster suite brought out are repaired in the same push, at his word of 2026-12-30 ("complete the first 2, and then push to main"). He asked on 2026-12-29 to "ensure that recently completed work has been accounted for. then, merge all of these new changes & push to main". GitHub refused the first push because the commits carried an email address his account keeps private (GH007). At his choice the same day the 70 commits were re-authored to his GitHub noreply address, and this repository's commit email was set to it. He kept the merged Solitaire count of 1,024 layouts on 2026-12-29 ("Keep 1,024"), an answer given in the leaderboard session and taken here from its notes.
- Verification: See "Checks run". The fourth run was green up to the approval gate. Not verified: a run in GitHub Actions of the tree with the window fixes, and anything on the live site.
- Cleanup: After the release run deploys, archive the merged branches under `refs/archive/<date>/` and remove their worktrees by `/Users/Rohin/docs/validation/worktree-removal.md`: `release/bundle-1229` (worktree `/Users/Rohin/.cache/personal-website-land/bundle-1229`), `land/desktop-uncommitted-1228`, `agent/browser-suite-speed`, `agent/leaderboard-audit-and-cursor`, `modeling/responsive-images`, the five `agent/smooth-*-1228` branches and the six audit writer branches. Then delete this ticket and its queue row. The reusable rules are already in `docs/validation/shared-game-layer.md` ("Solitaire board lifetime"), `leaderboard-result-verification.md` and `test-suite.md`.

Agent-written; the owner has read a summary in chat, not this file.

## What the push carries

| Work | Where it was | Built by |
| --- | --- | --- |
| Leaderboard result-loss fixes (M1 to M9), the text-cursor fix and the larger board table | Branch `agent/leaderboard-audit-and-cursor`, `609b8542` | An earlier Claude coordinator and its writer agents |
| Modeling photo loading | `66e3e407`, inside that branch | Another Claude session |
| Cheaper window dragging, resizing and desktop effects | Uncommitted in the Desktop checkout; committed unchanged from that session's recorded patch as `de37a2f3` | A Codex coordinator with five writers and a reviewer |
| Solitaire dealt from 1,024 verified layouts with a fresh stock every game | Uncommitted in the Desktop checkout; committed unchanged as `222de87b` | A Codex session, at the owner's "implement these 4 changes" |
| The intro-event checks kept when that ticket closed | Uncommitted note edit; `80f8842e` | A Codex session |
| Faster browser suite | Branch `agent/browser-suite-speed`, `0d79dd85` | This coordinator |

Hashes in this ticket are the pushed, re-authored ones. The local branches hold the same trees under their earlier hashes, and `refs/archive/2026-12-29/release-bundle-1229-pre-reauthor` keeps the branch as it was.

Left out, because it is other sessions' work in progress: the startup-animation material in the Desktop checkout (its untracked files, its ticket and queue row, and two rows of `source-assets.md`) and the intro-event review branches.

## Choices made while merging

None of these was put to the owner before the push.

1. Solitaire table size. The leaderboard branch built 256 deals, which he confirmed on 2026-12-28. The Solitaire work built 1,024 layouts the same evening, at his request for more variety. The merge keeps 1,024 (8,192 boards) and 256 Sudoku puzzles per level. To return to 256, set `SOLITAIRE_DECK_COUNT` and rebuild the table. He kept 1,024 on 2026-12-29.
2. A reserved deal is one request, with no retry and no wait for a release (the Solitaire work's rule). A board request for a game in play keeps its ten-second budget and retries (the leaderboard work's rule).
3. Three notice rules at the seam between the two, each from a review finding: a reservation's success does not clear the notice of the game on the table (`4ecf1840`); a reservation sent during a build mismatch ends it when it is issued (`293aa6c5`); it does not if a build refusal was heard after it was sent (`16c52432`). The rules are in `docs/validation/shared-game-layer.md`.
4. The game build hash was refreshed from the base compatibility list each time, so the live build `sha256-615ac828…` stays first of the 32 entries.
5. Four stale browser tests were repaired, each after a probe found its race; none found a fault in the site. `3020a77b`: the overflow wait in `game-stats-multiplayer-ranks.spec.mjs` could pass on a stats window's first scaled frames. `5592efc4`: `game-progress-global-leaderboards.spec.mjs` clicked a stats window's close button while the window was still being placed, and `modeling-image-loading.spec.mjs` read a photo before its display size had loaded in the element. `52cc9975`: `neko-stream.spec.mjs` measured the cats before the page had heard a viewport change. The stats window behaves the same on `4151052b`.

## Review

Three read-only passes by a Codex reviewer; the reports are agent-written. The first, on the merge `8069d9db`, found the first notice fault and no other merge defect. The second, on `4ecf1840`, found the second. The third, on `293aa6c5`, found the third. `16c52432` follows that reviewer's suggested remedy and was not reviewed again.

## Checks run

Until the window fixes the site code last changed in `16c52432`; every commit between the two changes tests and notes only.

- On `52cc9975`: Node suite 1,639 of 1,639. Syntax check, Biome lint (no errors), secret guard, `git diff --check` and the game-build check pass.
- Browser suite, five workers, on `5592efc4`: 1,017 passed and the 13 expected failures of `runtime-diagnostics.spec.mjs`; one test failed, the Neko lane check after a viewport change, a stale test repaired in `52cc9975` (80 of 80 afterwards, and it fails with the lane sync removed). The suite was not run in full again after that one-file test change. Earlier full runs: `4ecf1840` 1,017 passed; `293aa6c5` 1,016 passed and 2 failed (repaired in `3020a77b`); `16c52432` 1,016 passed and 2 failed (repaired in `5592efc4`). The last two ran while another project's jobs held this Mac at a load of 50 to 200.
- Visual baselines in the pinned container: 9 of 9, in a clean worktree at `52cc9975`.
- On `52cc9975`: `game-stats:catalog:check` 1,024 deals (8,192 boards) and 1,536 puzzles verified; `modeling:media:check` and `media:check` current; Worker dry run (`deploy:check`, nothing sent to Cloudflare) passes at 733 KiB, 217 KiB compressed. Slow tier 4 of 4 on the merge `8069d9db`.
- Re-authoring: every check above ran before it. Each of the 70 new commits was compared with its original by script: same tree, parents, names, dates and message, apart from seven hashes cited in three messages. The Node suite, 1,639 of 1,639, the secret guard and `git diff --check` were run again on the re-authored branch with the ticket commits.
- After the test repairs for the first failed release run, which change tests and notes only: Node suite 1,644 of 1,644; syntax check, Biome, secret guard, `git diff --check` and the game-build check pass; browser suite, five workers, 1,018 passed and the 13 expected failures.
- After the fixture's wait for viewport changes, which also changes tests and notes only: Node suite 1,644 of 1,644; syntax check, Biome, secret guard, `git diff --check` and the game-build check pass; browser suite, five workers, 1,021 passed with exit code 0.
- After the repairs of 2026-12-30, which change tests and notes only: Node suite 1,644 of 1,644; syntax check, Biome, secret guard, `git diff --check` and the game-build check pass; browser suite, five workers, 1,025 passed with exit code 0; the fifteen shards twice in the two-CPU containers, 1,996 passed and only the 27 tests that cannot pass there failed.
- Each new test was seen to fail on a broken variant of the code it covers: the Node tests of the three notice rules, both page tests, and the repaired overflow wait (with the window clamp disabled).
- After the window fixes of 2026-12-30: Node suite 1,651 of 1,651; syntax check, Biome, secret guard, `git diff --check` and the game-build check pass; browser suite, five workers, 1,032 passed with exit code 0; visual baselines in the pinned container, 9 of 9. A first full run failed one test, M4 of `result-loss-acceptance.spec.mjs`: it played a second game under the stats window a first win raises, and fails 2 of 30 without the fixes too. It is repaired in `b9ddc9eb` (30 of 30 on that commit, 78 of 78 with the fixes; 6 of 6 fail with the window left open over the game).
- After the four test repairs of 2026-12-30, which change tests and notes only: the earthquake hit-target test excuses a frame in which a falling icon is wholly behind another desktop icon, at most three a run, as he chose on 2026-12-29 (120 of 120; it fails when an element that is not an icon covers the desktop, and when the cat's icon covers it throughout). The vanishing-popup test installs the page clock a second before the instant it pauses at (held 200 ms between the two calls, 18 of 18 fail as it stood and 18 of 18 pass). The full run that followed failed one test, the 375 px profile test of `game-profile-valid-fallback.spec.mjs`, which pressed a button in a window that was still opening; it waits for the window now (250 of 250; see `O_click-during-window-opening__20261230.md`). The Node suite then failed one test once, "C42 independently draws close offsets…" of `intro-events-sky.test.mjs`, while other sessions held this Mac at a load of 40 to 60: its three closes took longer to arrive than the scene's 280 ms recovery timer, which ran in real time. The test holds that timer now (3 of 3 fail as it stood with a 400 ms stall, 3 of 3 pass). Node suite 1,651 of 1,651 afterwards; syntax check, Biome, secret guard and `git diff --check` pass; browser suite, five workers, 1,031 passed and that one failed; it was not run in full again after that one-file repair.

## Window faults fixed

Both came from measuring a window's outline on screen while its opening animation scales it. The owner approved the fixes on 2026-12-30; the rule is in `docs/validation/site-quality-gates.md`, "Home feature modules".

- A `resize` heard while a window opened moved it half its missing size right and down, pushed an event window that sat near the far edge inward during the overshoot, and switched a portfolio window to its narrow layout. The live site (`4151052b`) moves app windows the same way, and its source has the other two readings; only the first was rendered there. `readWindowRestRect` in `scripts/home/core/windows.js` undoes the scale, and the clamps and the layout check that run on a `resize` use it, as do the event runtime's bounds.
- At 375 px a Game Stats or Game Progress window opened 1.5 px past the right edge and moved 12 px left a frame after its opening animation, and a press on its close button that spanned the move closed nothing. The live site does the same. The window is now fitted in the task that opens it and stays where it opened.
- Tests: `tests/ui/window-opening-geometry.spec.mjs` holds the opening animation at each keyframe, `tests/window-rest-geometry.test.mjs` covers the arithmetic. Each fails on a broken variant of the code it covers. On the stats code as it was, the frame tests count 9 and 11 frames past the screen and a second position, and the close press closes nothing.
- The alert prompt test of `tests/ui/neko-stream.spec.mjs` met the first fault at each of its four viewports and passed because the event runtime put the window back. A trace of every write to the alert's position now shows the shared clamp writing the placed position each time; with the old reading it wrote 15 px right of it and 59 px below.
- Rendered at 375, 768, 1,280 and 1,440 px wide. At 375 px the stats window's widest frame runs from 6.7 to 369.8 px.
- The game build version is `sha256-9f478506…`, refreshed from the live build's two lines: the compatibility list is unchanged, with the live build first.
- Left as they were, and not examined for a fault: the readings of a window's outline that follow a press or a double-click during the 260 ms opening (corner resize, expand, restore), and the event runtime's fallback for a window with no written position. The scale is undone about the window's centre, so the intro gags that squash a window about its bottom edge are measured about 6% of its height off for as long as they last.

## Found, not fixed

- Tests that click a control in a window while it is still opening can lose the click. One failed once in a full run and is repaired; the others with the shape were not counted. Ticket: `O_click-during-window-opening__20261230.md`.
- Fourteen tests of the earthquake spec keep real time and can miss the scene's phase on a slow machine. Two failed once each on two pinned cores, none on a runner. Ticket: `O_earthquake-spec-real-time-races__20261230.md`; the owner said on 2026-12-30 that its repair comes in with the portfolio updates agent sessions.
