# A_minesweeper-chord-replay__20261220 — Active

- Scope: Minesweeper wins that saved locally but never reached the global leaderboard, and an audit of the result-verification path for other failures of the same hidden kind.
- Status: active
- Opened: 2026-12-20
- Updated: 2026-12-21
- Current State: The cause is fixed by `70ede32a` (build `79396da5`) on branch `agent/site-settings-reduce-motion`, which goes to `main` as one bundled push on the owner's word; the live site keeps the bug until he approves that release. The audit is done: nine more ways an honest result is lost or delayed are listed below, none fixed. On 2026-12-21 the owner accepted all nine for fixing in a later push ("m1-9 yes", to an agent's numbered list in chat). For item 8 he asked what repeated publication attempts could cause, was given the answer recorded under the list, and chose: a retry made once at a time the Worker gives, a separate hourly allowance for Snake, and larger limits for every game ("go with choice 2, but increase the limit for everything to be larger"). He named no numbers; an agent proposed 120 an hour for Snake, which matches the hourly limit on started games, and 60 an hour shared by the other three, up from 24 shared by all four.
- Verification: Each new test fails without the change it covers. Gates on the final tree: 971 of 971 Node tests, 4 of 4 slow Node tests, the secret scan, syntax, Biome and the integrity check, and 87 of 87 tests in nine Minesweeper, verified-replay and module-boot browser specs. A chord game played on the working tree against the Worker's own code and a private SQLite database published as `verified`.
- Cleanup: After the release deploys and a live chord win reaches the leaderboard, open a ticket for each audit finding the owner accepts, then resolve and delete this ticket and its queue row. The reusable contract and the diagnosis recipe are already in `docs/validation/leaderboard-result-verification.md`.

Agent-written; the owner has read the diagnosis and the audit summary in chat, not this file.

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

The build that carries the fix is `sha256-615ac828…`, regenerated when the fix
joined the bundled branch. The live build `sha256-e5f6c433…` stays in the
Worker's accepted list. Pushing `main` starts the
release workflow, which deploys after the owner approves its `approve-release`
job. A browser holding the old page keeps the bug until it reloads.

## Audit findings (2026-12-20)

Each was reproduced by the coordinating agent on the tree of the fix, in headless
Chromium against the Worker's own code and a private SQLite database, unless
marked otherwise. Two Codex agents audited the Worker and the other three games;
their reports were checked the same way, and one claim did not hold (last item).
The rule engines for Solitaire, Sudoku and Snake passed a fuzz of the
whole-or-nothing contract with no violation.

1. One failed request before the receipt loses the win. A `/timing`, `/finish`
   or `/finish/continue` request that fails once is never retried
   (`scripts/home/games/session.js`), and only `POST /events` has a queue. The
   status line is the same one the chord bug showed.
2. Leaving during verification loses the win with no notice. A beginner
   Minesweeper win takes about seven requests in sequence; a reload or a closed
   tab before the receipt leaves nothing to resume.
3. A board request slower than three seconds makes the whole game local-only.
   The deadline in `requestInitial` covers connection setup, the preflight and
   the build retries. A Worker answer of 409 on that request has the same end.
4. Any 409 from the Worker is reported as "the game update is deploying", and
   that state is sticky: the page stops publishing and refreshing until it
   reloads (`reportGameStatsSessionFailure`, `setGameStatsSyncState`). A clean
   Minesweeper win played afterwards stayed queued until the reload. Two honest
   triggers were reproduced, items 5 and 6.
5. Sudoku: pause, resume and an entry while the pause request is still in
   flight. The entry joins the replay the pause already described, and the
   Worker refuses the resume with "Resume must preserve the acknowledged replay
   prefix".
6. Sudoku: a saved puzzle whose leaving pause never reached the server (crash,
   force-quit, no network) is refused on restore with "Game must be paused
   before it can be restored". It stays playable and can no longer publish.
7. Sudoku: touching any control while a restore request is pending drops the
   proof on purpose (`adoptRestoredSudokuGame`). The restore starts when the
   window opens, and Play makes the board editable before it answers.
8. Per-address hourly limits. Publications are capped at 24, and Snake publishes
   every game, so the 25th Snake game in an hour waits in the queue, retried
   once after five seconds and then only on a new trigger, until its six-hour
   receipt expires. Timing and finish share 240; a 429 there loses the game
   outright.
9. A profile name the Worker will never accept. When the third-party name
   generator cannot be reached, the dialog saves "API Error" or a name built
   from the icon file, and every result from that profile is then rejected with
   400 and dropped from the queue. The generator answered normally today.

Item 8, what a retry has to respect (an agent's reading of the code on 2026-12-21, for the owner's choice): the Worker counts every publication attempt from an address, refused ones too, in a one-hour window that starts at the first attempt and is shared by all four games; a refusal does not say when the window ends. Publishing the same result twice stores it once. The page sends its whole queue on each pass. So a blind loop sends one request per queued result per pass, all refused until the hour ends, and when it ends the oldest queued results take the new allowance ahead of any win played since. A retry made once, at a time the Worker gives, avoids the waste; no retry helps a visitor who keeps playing more than 24 games an hour, whose results still expire after six hours.

Reported by the Worker auditor and not rerun here: a six-hour session also ends
a paused puzzle, a verification in progress and an unpublished receipt
(documented policy); the 256 KiB replay body rejects a marathon Snake run
(about 100 minutes on the largest board) long before the 16,384-input limit; a
Turnstile outage would read as a refusal if Turnstile were enabled.

Not reproduced: the game-rules auditor reported that reloading a running Sudoku
loses its proof. In Chromium the leaving page's pause arrives, the restore
succeeds and the result publishes. Item 6 is what remains of it.
