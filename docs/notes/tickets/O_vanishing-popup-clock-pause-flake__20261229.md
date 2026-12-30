# O_vanishing-popup-clock-pause-flake__20261229 — Open

- Scope: The browser tests "vanishing popup keeps its geometry at …" in `tests/ui/vanishing-popup-layout.spec.mjs`, one of which failed once with `clock.pauseAt: Cannot fast-forward to the past`.
- Status: open
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: Not started. The owner asked on 2026-12-29 for a ticket and no fix. The cause was found on 2026-12-29: the test sets the page clock to an instant and then freezes it at the same instant, and Playwright refuses the freeze once the clock has moved on. The test is at fault, not the site. The owner chose on 2026-12-29 to repair the test, with no added check; see "Owner's decision". The repair is not written.
- Verification: Reproduced on a blank page, not in the test itself; see "Evidence". A repair is proven by holding the test for 200 ms between the two clock calls: the test as it stands must fail every time, and the repaired one must pass.
- Cleanup: The repair adds one line to `docs/validation/test-suite.md` under "Browser tests": install the page clock before the instant it is paused at. Once it is on `main`, delete this ticket and its queue row.

Agent-written; the owner has read a summary in chat, not this file.

## Evidence

- One failure, in the "below 340px popup cap" case, during a full run with this Mac's load average above 100. The case passes 10 of 10 at normal load and did not fail in the four full runs of 2026-12-29.
- Lines 193 and 194 call `page.clock.install({ time: explosionStart })` and then `page.clock.pauseAt(explosionStart)`. After `install` the page clock runs. Playwright 1.61.1 moves it forward whenever the page reads the time, and at least every 100 ms. `pauseAt` throws when its target is behind the clock.
- A probe on a blank page, with the same two calls and a measured gap between them: refused 0 of 12 at each gap up to 64 ms, 0 of 8 at 80 ms, and 8 of 8 at 100 ms and every longer gap. With one read of `Date.now()` in the page between the calls it was refused after 20 ms. With the clock installed one second before the instant it was accepted after 200 ms, with the page reading the time on every frame.
- So the test fails when the runner stalls between two adjacent calls: for 100 ms, or for less if Home reads the time in between. Home's own reads in that gap were not measured.
- The three other specs that install and then pause the page clock already install it earlier than they pause it: `lancer-battle-result-playback.spec.mjs`, `neko-stream.spec.mjs` and `wikipedia-donation.spec.mjs`.

## Owner's decision

Asked on 2026-12-29, in a dialog with these three options: what should be done?

1. Repair the test. Install the clock one second before the instant and pause at the instant, as the other three specs do. Only the test changes.
2. Repair the test and add a check that fails when any browser test installs and pauses the page clock at one instant.
3. Leave it. The failure needs a stall of about 100 ms and has been seen once.

Answer, 2026-12-29: the first. The agent had recommended it: one line, and no other spec has the pattern.
