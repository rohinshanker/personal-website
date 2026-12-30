# O_earthquake-icon-hit-target-flake__20261229 — Open

- Scope: The browser test "all fallen icons retain a hit target on every frame of the fall and carry" in `tests/ui/earthquake.spec.mjs`, which fails about one run in fifteen.
- Status: open
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: Not started. The owner asked on 2026-12-29 for a ticket and no fix. The race is known: for one frame the falling Game Progress icon is wholly behind the sleeping cat's icon, so the test finds no point of it to click. The owner chose on 2026-12-29 that the test accepts it and the site stays as it is; see "Owner's decision". The repair is not written.
- Verification: Measured, not fixed; see "Evidence". After the repair, run the test 120 times over and expect no failure; a fault of one in fifteen survives 40 runs about six times in a hundred. Then show the test still fails when something other than a desktop icon covers a falling one.
- Cleanup: Once the repair is on `main`, delete this ticket and its queue row.

Agent-written; the owner has read a summary in chat, not this file.

## Evidence

- The test fails 1 of 20 on `4151052b`, and 2 of 20 and 3 of 40 on `agent/browser-suite-speed`. Each failure is one miss for the Game Progress icon in the quake phase. It did not fail in the four full browser runs of 2026-12-29.
- On every frame the test samples five points of each fallen icon, from 20% to 80% of its box, and asks that one of them hit the icon. An instrumented run showed the miss: the falling icon and the cat's icon are in the same column, the cat's icon is drawn above it, and for one frame the two boxes line up closely enough that all five points land on the cat's icon.
- The old harness fails the same way, so the speed work did not cause it.

## Owner's decision

Asked on 2026-12-29, in a dialog with these three options: which side should change?

1. The test accepts it. A sampled point that lands on another desktop icon counts as covered by an icon, not as a lost hit target. The site and the look of the fall stay as they are. The test still fails when anything else covers a falling icon.
2. The site changes. A falling icon is drawn above the resting ones, so it passes in front of the cat's icon. The test stays as it is.
3. Neither. The release run keeps failing on it about once in fifteen and is rerun.

Answer, 2026-12-29: the first. The agent had recommended it: a visitor cannot act on one 16 ms frame, and a tap there opens the cat's window, which is what they see on top.
