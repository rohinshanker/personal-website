# A_browser-suite-speed__20261228 — Active

- Scope: How fast the Playwright browser suite runs, locally and in the release workflow: `playwright.config.mjs`, the test server under `tests/ui/`, `.github/workflows/ui-layout.yml`, and nine browser tests that depended on the old speed. No site code changes.
- Status: active
- Opened: 2026-12-28
- Updated: 2026-12-30
- Current State: On `main` in the same push as this line, merged through `release/bundle-1229` (see `A_release-bundle__20261229.md`). The owner asked for the three steps on 2026-12-28 and for the push on 2026-12-29. The fifteen shards ran three times in GitHub Actions, in the three failed release runs of 2026-12-29 (`A_release-run-ci-flakes__20261229.md`): the twelve green shards of the first took 2 min 16 s to 4 min 13 s from start to finish, setup included, the fourteen of the second 2 min 16 s to 4 min 39 s, and the fourteen of the third 2 min 03 s to 4 min 52 s. A green run is still owed. Two older flaky tests were found and left alone; each has its own ticket and the owner's decision of 2026-12-29 (see "Found, not fixed"). Four more browser tests that raced the page were repaired during the merge (`3020a77b`, `5592efc4`, `52cc9975`); `A_release-bundle__20261229.md` lists them.
- Verification: See "Checks run". Each of the nine repaired tests was a test fault, shown by a probe of the page at the failing moment; none of the nine found a defect in the site.
- Cleanup: Resolve after the branch is on `main` and one release run is green with fifteen browser shards. Record that run's slowest shard here first, then delete this ticket and its queue row. The reusable rules are already in `docs/validation/test-suite.md` ("Speed", "CI and deployment" and the list under "Browser tests").

Agent-written; the owner has read a summary in chat, not this file.

## What changed

1. **Trace.** A failed test keeps its action log, console messages and screenshot. DOM snapshots and the filmstrip are no longer recorded for every test, which had doubled the suite's CPU time. Playwright records the network log only with snapshots, so the first run has none either. In CI a failed shard runs its failed tests once more with `--trace on` into `test-results/full-trace`; that step cannot change the verdict.
2. **Test server.** `tests/ui/static-server.mjs` replaces `python3 -m http.server`. It keeps connections alive, so Home's 170-odd requests load in about a quarter of the time, and it does not drop connections when every worker loads at once.
3. **Shards.** CI runs fifteen shards of two workers instead of five.
4. **Nine test repairs**, each a race the slower harness had hidden. The first five were known from the measurements; three more failed in the first full run on the branch and one in the third.

| Test | Fault | Repair |
| --- | --- | --- |
| `earthquake.spec.mjs` "failed event script load is silent, invisible and retryable" | Polled for a resource state that is also the state before the load starts, then read the failure record at once. | Wait for the failed request and its console error to reach the runner. |
| `solitaire-winnable-deals.spec.mjs` "a generated Solitaire deal wins through the public controls" | Read the mock's recorded replay before the finish request had arrived. | Poll the recorded finish. |
| `solitaire-auto-solve.spec.mjs`, the two staged-board tests | Compared exact rectangles while the window's opening animation still scaled it. | `stagePresentation` waits for the window's animations. |
| `onett-car.spec.mjs` "crew lift and set-down pass the draft options" | The hand-cranked clock spent its 60 s budget in about 2 s of real time, less than the 2.8 s real-time page shake the scene waits for. | `advanceOnettUntil` holds a step to real time while a finite Web Animation runs. This costs the spec about 80 s of summed test time. |
| `about-me.spec.mjs` "About Me is complete, scrollable, and responsive" | Reset `scrollTop` while Chromium still animated the End-key scroll; the rest of the travel was applied afterwards, so the next viewport step began 16 to 62 px down. | Wait for the scroll to reach the end. The compact-viewport test had the same shape and got the same wait. |
| `sudoku-board-controls.spec.mjs` "keys pressed on the solved dialog leave the finished board alone" | Checked once for the stats window, which a beaten record raises about 440 ms after the solve; it later opened over the board. | Wait for the window, then close it. |
| `solitaire-publish-flow.spec.mjs` "Victory Royale animation is 40% smaller at the board top" | Measured the canvas on the last step of the window's opening animation. | Wait for the window's animations (`settleWindowAnimations`, shared with the auto-solve spec). |
| `snake-publish-flow.spec.mjs` "a verified Snake run publishes and refreshes global stats at mobile" | Checked that the stats window fits the viewport while it was still opening. The site clamps it one frame after the opening animation; before that it is scaled and 1.5 px too far right on a 375 px screen. | Wait for the site's own clamp flag to clear. `sudoku-publish-flow.spec.mjs` has the same helper and got the same wait. |

## Found, not fixed

Both fail on the old harness too and are not caused by this change.

- **`earthquake.spec.mjs` "all fallen icons retain a hit target on every frame of the fall and carry".** Fails 1 of 20 on `4151052b`, and 2 of 20 and 3 of 40 on the branch, always with one miss for the Game Progress icon in the quake phase. An instrumented run shows why: for one frame the falling icon is wholly behind the sleeping-cat icon in the same column, so all five sampled points hit the cat. Until it is repaired the release run fails on it about once in fifteen. Ticket: `O_earthquake-icon-hit-target-flake__20261229.md`.
- **`vanishing-popup-layout.spec.mjs` "vanishing popup keeps its geometry at below 340px popup cap".** Failed once with `clock.pauseAt: Cannot fast-forward to the past`, in a full run while the machine's load average was above 100. It passes 10 of 10 at normal load. The test installs the page clock at an instant and then pauses it at the same instant; the cause was found later. Ticket: `O_vanishing-popup-clock-pause-flake__20261229.md`.

## Checks run

On `7c1288c2` unless a commit is named. Machine load from other sessions made wall-clock times noisy; CPU-seconds are the fairer comparison.

- Node tier: 1,470 of 1,470. Syntax check, Biome, secret scan and `git diff --check` pass.
- Server contract `tests/ui-test-server.test.mjs`: 16 of 16. Four deliberate breakages of the link handling were each caught.
- Workflow and config contracts: 18 deliberate breakages of `ui-layout.yml` and `playwright.config.mjs` were each caught.
- Trace step, rehearsed with the workflow's own script and a deliberately failing test: it reran exactly that one test; the full trace held 153 DOM snapshots and 180 network entries against none of either in the first run's trace; the first run's artifacts and HTML report were unchanged. An empty list, a list that is not an array, two JSON documents, text that is not JSON and a missing file all skip.
- Repaired tests: the first five, four spec files five times over, 470 of 470 on `0fe0f6f5`. The next three, 20 of 20 each on `1388c90d`; before the repair About Me failed 10 of 20 and Sudoku 9 of 20, and both pass 20 of 20 on `4151052b`. The Snake check, with frames slowed by a sampler, failed 6 of 6 before the repair and passed 6 of 6 after; the Snake and Sudoku publish specs then passed five times over, 215 of 215.
- Visual baselines in the pinned container: 9 of 9 on `0fe0f6f5` and on `1388c90d`.
- Whole browser suite, 896 tests:

| Commit | Workers | Result | Wall | CPU-seconds |
| --- | --- | --- | --- | --- |
| `4151052b` (before) | 5 | 880 passed; 14 of the 16 failures were dropped connections from the Python server | 21.3 min | 7,121 |
| `0fe0f6f5` | 5 | 892 passed; the four failures are the three later repairs and the earthquake flake | 13.0 min | 3,385 |
| `1388c90d` | 8 | 892 passed; three timeouts and the clock failure above, with the load average above 100 because the visual container ran beside it. Each passes 10 of 10 at normal load | 12.4 min | 3,792 |
| `674f2bb6` | 5 | 895 passed; the one failure is the Snake stats-window check, since repaired | 11.6 min | 3,092 |
| `7c1288c2` | 5 | 896 passed | 11.8 min | 3,086 |

- Independent review: a read-only Codex reviewer read `0fe0f6f5` and then `1388c90d`. Its four findings on the first commit were verified and fixed, it confirmed the fixes and the three later repairs, and its last finding (the two-document record) is fixed in `674f2bb6`. It has not read that commit or the Snake repair in `7c1288c2`.
- Not run: the workflow itself. Fifteen shards, the trace step on a runner and the release graph are unproven until the branch is pushed. The projection from the last green run's timings is about three minutes of tests in the slowest shard.
