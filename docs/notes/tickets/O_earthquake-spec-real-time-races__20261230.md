# O_earthquake-spec-real-time-races__20261230 — Open

- Scope: The tests of `tests/ui/earthquake.spec.mjs` that wait in real time for a phase of the scene and then read or act inside it: the four "bed fetch …" tests and the ten "real mouse activates fallen … during rest/carry" tests.
- Status: open
- Opened: 2026-12-30
- Updated: 2026-12-30
- Current State: Not started. The owner said on 2026-12-30 that this repair will "come in with the portfolio updates agent sessions"; it is theirs, and the push of that day leaves these tests as they are. Found on 2026-12-30 while other repairs were being proved in the runner's stand-in: on two pinned cores "bed fetch 1280 chasing=true" failed 1 run of 9, and "real mouse activates fallen minesweeper during carry" 1 run of 39. Neither has failed in a release run, in the five passes of the whole suite in the two-CPU containers that hold a quota, or on this Mac. The first is a fault of the test, read from its own steps; the second is unexplained.
- Verification: See "Evidence". A repair is proven as the Onett car's was: the test as it stands fails every time with the scene's rest shortened, and the repaired one passes.
- Cleanup: The shape is already in `docs/validation/test-suite.md` ("Waiting in real time for a state the page holds for a set time"). Once the repair is on `main`, delete this ticket and its queue row.

Agent-written; the owner has read a summary in chat, not this file.

## Evidence

- The scene rests for three seconds and then the cats carry the fallen icons back (`scripts/home/events/earthquake.js`). The spec installs the page clock and lets it run, so the scene keeps real time.
- "bed fetch": after the scene reads `rest`, the test takes a screenshot and an accessibility scan and only then reads whether the fallen Neko icon is still translated and reachable. The failed run read neither: the rest was over. Nothing holds the scene while the scan runs.
- "real mouse activates fallen … during carry": the test waits for the icon to be lifted 25 px and then pauses the clock. Its one failure came in a run of three specs together, and a later run cleared the folder that held its error before it was read, which was the agent's mistake. The same ten tests then passed 300 of 300 on the same two cores. A guess, not shown: the pause landed after the icon had been set down.
- Until 2026-12-30 these tests paused the clock 100 ms ahead of the runner's time and failed outright when the runner stalled for longer (`docs/validation/test-suite.md`, "Browser fixtures and timing"). They now pause with `pauseClockSoon`, which takes the pause again after a miss; a pause that lands late is still late for the scene.

## What a repair would be

Hold the page clock from the start of each of these tests and step the scene to the phase, as `advanceOnettUntil` does for the Onett car, so that a scan or a slow call spends none of the scene's time. Only the tests change.
