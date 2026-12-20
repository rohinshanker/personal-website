# A_minesweeper-chord-replay__20261220 — Active

- Scope: Minesweeper wins that saved locally but never reached the global leaderboard, and an audit of the result-verification path for other failures of the same hidden kind.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-20
- Current State: The cause is fixed on `main` and not pushed, so the live site still has it until the owner releases. The audit of the rest of the verification path has not started.
- Verification: Each new test fails without the change it covers. Gates on the final tree: 971 of 971 Node tests, 4 of 4 slow Node tests, the secret scan, syntax, Biome and the integrity check, and 87 of 87 tests in nine Minesweeper, verified-replay and module-boot browser specs. A chord game played on the working tree against the Worker's own code and a private SQLite database published as `verified`.
- Cleanup: After the release deploys and a live chord win reaches the leaderboard, record the audit's accepted findings as their own tickets, then resolve and delete this ticket and its queue row. The reusable contract and the diagnosis recipe are already in `docs/validation/leaderboard-result-verification.md`.

Agent-written; the owner has read the diagnosis in chat, not this file.

## Cause

The owner reported a completed Minesweeper time, played on the live site as the
profile Nosehozu, that was logged locally and missing from the global board.

A chord opens every covered, unflagged neighbor of a number. The rules collected
those neighbors first and opened them in row order. When an earlier neighbor was
an empty square, its flood opened the later ones, and the rules then rejected the
chord with `illegal-action` after the board had already changed. The controller
ignores that rejection, so the chord was never recorded. The server replayed a
shorter game, answered `finish/continue` with 400 `Replay does not reach a
terminal result`, and the win stayed local behind the status line "Local stats
are saved, but this game's result could not be verified for publication."

The rules had behaved this way since verified results shipped on 2026-10-06. No
Minesweeper row on any difficulty is newer than 2026-10-07, while the other
three games have rows from November and December. That fits, and does not prove,
that most chorded wins since then were lost.

## Fix

- `scripts/home/games/minesweeper.js`: the chord skips a neighbor that is
  already open. The Worker imports the same file, so it accepts the same replay.
- `scripts/home/features/minesweeper.js`: each input runs on a copy of the
  state, which replaces the board only after the rules accept the input and the
  session records it. A future rejection that changes state can no longer put
  the board ahead of the replay.
- No rules-version bump: the fix only widens what is accepted, and no older
  browser recorded such a chord.

Wins lost before the fix cannot be recovered: the browser never recorded the
chords, and the server keeps no unverified result.

## Release

The build is `sha256-b087d935…`, generated once on the fix. The live build
`sha256-6720fcd9…` stays in the Worker's accepted list. Pushing `main` starts the
release workflow, which deploys after the owner approves its `approve-release`
job. A browser holding the old page keeps the bug until it reloads.
