# A_browser-suite-speed__20261228 — Active

- Scope: How fast the Playwright browser suite runs, locally and in the release workflow: `playwright.config.mjs`, the test server under `tests/ui/`, `.github/workflows/ui-layout.yml`, and five specs that depended on the old speed. No site code changes.
- Status: active
- Opened: 2026-12-28
- Updated: 2026-12-28
- Current State: Built and gated on branch `agent/browser-suite-speed` from `4151052b`, committed locally and not pushed. The owner asked for the three steps on 2026-12-28 ("implement steps 1-3") after reading the measurements in chat. The fifteen-shard graph and its timing have not run in GitHub Actions.
- Verification: See "Checks run" below. Each of the five repaired tests was a test fault, shown by a probe of the page at the failing moment; none of the five found a defect in the site.
- Cleanup: Resolve after the branch is on `main` and one release run is green with fifteen browser shards. Record that run's slowest shard here first, then delete this ticket and its queue row. The reusable rules are already in `docs/validation/test-suite.md` ("Speed", "CI and deployment" and the list under "Browser tests").

Agent-written; the owner has read a summary in chat, not this file.

## What changed

1. **Trace.** A failed test keeps its action log, console, network record and screenshot. DOM snapshots and the filmstrip are no longer recorded for every test, which had doubled the suite's CPU time. In CI a failed shard runs its failed tests once more with `--trace on` into `test-results/full-trace`; that step cannot change the verdict.
2. **Test server.** `tests/ui/static-server.mjs` replaces `python3 -m http.server`. It keeps connections alive, so Home's 170-odd requests load in about a quarter of the time, and it does not drop connections when every worker loads at once.
3. **Shards.** CI runs fifteen shards of two workers instead of five.
4. **Five test repairs**, each a race the slower harness had hidden:

| Test | Fault | Repair |
| --- | --- | --- |
| `earthquake.spec.mjs` "failed event script load is silent, invisible and retryable" | Polled for a resource state that is also the state before the load starts, then read the failure record at once. | Wait for the failed request and its console error to reach the runner. |
| `solitaire-winnable-deals.spec.mjs` "a generated Solitaire deal wins through the public controls" | Read the mock's recorded replay before the finish request had arrived. | Poll the recorded finish. |
| `solitaire-auto-solve.spec.mjs`, the two staged-board tests | Compared exact rectangles while the window's opening animation still scaled it. | `stagePresentation` waits for the window's animations. |
| `onett-car.spec.mjs` "crew lift and set-down pass the draft options" | The hand-cranked clock spent its 60 s budget in about 2 s of real time, less than the 2.8 s real-time page shake the scene waits for. | `advanceOnettUntil` holds a step to real time while a finite Web Animation runs. |

## Checks run

Filled in below as each gate finishes on the final tree.
