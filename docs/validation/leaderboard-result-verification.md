# Leaderboard Result Verification Contract

- Purpose: Preserve server verification of legal game replays and the controlled release contract.
- Scope: Shared engines, issued games, timing, completion receipts, request retries and resuming, provenance, restore, execution bounds, and validation.
- Last verified: 2026-12-29

This guide covers result protocol 2. The legacy signed-session path and deployment
runbook are in [game-stats-backend.md](game-stats-backend.md). Check the live
client protocol and applied migrations before releasing either path.

## Trust boundary and presentation

The server issues the initial state, validates every recorded transition, and
derives the terminal result and metric. The browser controls its code, storage,
requests, and clocks; a public build hash identifies compatible assets and does
not attest that a player ran them.

Completion-only verification delivers the mine map, deck, and full Sudoku
solution to the client. A modified browser can inspect them or submit a legal
replay produced by an external solver. Verification establishes legality, not
human play or absence of outside assistance. Ordinary public profiles also do
not establish account ownership; Administrator authentication protects only its
reserved identity.

Historical and new records share one leaderboard with no badges, tabs, or
visible provenance distinction. Migration 0005 assigns existing rows internal
`provenance='legacy'`; successfully replayed publications store `verified` and a
completion ID. Never relabel historical rows or reset player data to migrate.

## Shared rules and catalog

`scripts/home/games/{rules,minesweeper,snake,solitaire,sudoku}.js` publish frozen
portable contracts and run unchanged as browser classic scripts and Worker
imports. Logical state is explicit, deterministic, JSON-only, and independent
of DOM, clocks, audio, and storage. Random choices use the issued seed and
state-owned Mulberry32 RNG. Illegal transitions throw `GameRuleError`.

A transition applies whole or not at all: an `illegal-action` rejection comes
before any change to the state. A controller ignores that rejection, so a state
changed by a rejected input shows a board its recorded replay cannot reach, and
the win stays local. Minesweeper's chord therefore skips a neighbor that an
earlier neighbor's flood already opened; `tests/minesweeper-rules.test.mjs`
checks every rejection over fixed boards. Its controller also runs each input on
a copy of the state and keeps the copy only after the rules accept the input and
the session records it. A fix that only widens what the rules accept needs no
rules-version bump: no older browser recorded the newly legal input, and the
Worker deploys before the page that does.

`rules.js` defines result protocol 2 and initial rules, replay, and generator
versions 1. Bump the relevant version when a deployed contract changes. Legacy
issuance cutoff and cosmetic build hashes do not replace rules compatibility.

Solitaire/Sudoku issuance selects from an offline prevalidated catalog rather
than running a search during the request. The catalog contains 1,024 proven
Solitaire layouts with eight legal suit relabelings (8,192 variants before
stock shuffling), and 256 unique Sudoku puzzles in each of six difficulties
(1,536 puzzles). The full
`npm run game-stats:catalog:check` regenerates and checks both proofs and bytes;
the required Worker release verification job runs it before deployment.

To change the catalog's size, edit `SOLITAIRE_DECK_COUNT` or
`SUDOKU_PUZZLES_PER_DIFFICULTY` in `scripts/build-issued-game-catalog.mjs`, run
the script, and commit the regenerated file. Seeds are scanned in order, so a
larger catalog keeps the earlier boards as its first entries. A session stores
the board it was issued, so a game in progress when the Worker deploys keeps its
board. The check takes about a minute at 256 and grows in step with the counts;
run `npm --prefix workers/game-stats run deploy:check` afterwards and read the
bundle size it prints against Cloudflare's Worker size limit.

Sudoku inputs require exactly one digit from 1–9; clears use their own operation.
The board stays exactly 81 cells at mutation, evaluation, and result derivation.
Issued puzzles contain givens and blanks, and their solutions satisfy the givens.

## Issuance, timing, and completion

`POST /sessions` receives `{game, config, buildVersion, resultProtocol:2,
rulesVersion, replayVersion, generatorVersion, firstCell?}`. It creates a new
six-hour session bound to the game/configuration/versions, initial state and
commitment, original timestamps, and server signature. Its descriptor includes
`id`, `gameId` equal to that ID, `token`, `initial`, `initialCommitment`,
`expiresAt`, versions, limits, and `timing:{revision:0,phase:"ready",elapsedMs:0}`.
Commitments are SHA-256 of canonical JSON, lowercase 64-character hex with no
prefix. The browser adapter validates the descriptor and recomputes the initial
commitment before adopting it. A new board needs its own issuance; edits made
before a late response arrives must not acquire that response's provenance.

Verified Solitaire requests may supply `recentSolitaireLayouts`, up to ten
integer indices from 0 through 1,023. The Worker samples among all other
layouts and returns `solitaireLayout` for browser history. Neither field
authorizes a game or changes the empty Solitaire configuration. The committed
initial state includes the independently shuffled stock in its exact order.
Existing clients can omit the hint. Deploy the Worker before the client.

`recordInput` assigns contiguous sequence numbers beginning at one. Inputs
recorded before the first running acknowledgment, or after a pause is requested
and before the following resume is acknowledged, are buffered and appended in
order once that resume is acknowledged; they never join the pause's prefix,
across any chain of pauses and resumes. A pause that fails or is skipped
releases what it held.

| Route | Body and invariant |
| --- | --- |
| `POST /sessions/:id/timing` | `{session:{id,token},operation:"pause"|"resume",expectedRevision,inputCount,inputHash}`. First resume starts timing. Pause commits its complete prefix. Resume must retain exactly that count/hash. Revisions and exact retries are atomic and idempotent. |
| `POST /sessions/:id/finish` | `{eventId,session:{id,token},gameId,rulesVersion,replayVersion,inputs,terminalTick?,timingRevision}`. Finish time freezes after the bounded body is received, before canonicalization, database/replay work, or profile selection. An immutable job owns the transcript and prevents further timing changes. |
| `POST /sessions/:id/finish/continue` | `{session:{id,token},progress:{id,token}}`. A 202 progress reply identifies a bounded checkpoint; continuations produce the same immutable completion receipt under concurrent or exact retries. |
| `POST /events` | `{event,completion:{id,token}}`. The selected profile is attached to the canonical event. All submitted canonical assertions must match the stored receipt. The receipt cannot enter the legacy session-only path. Publication is atomic and event-ID/completion idempotent. |

A running session may finish. A paused session may finish only its exact
acknowledged terminal prefix, with no further buffered inputs and time frozen
at that boundary; a game that ends while paused with held inputs is resumed
first, so those inputs join its replay. Minesweeper cannot subtract pauses. Snake verification
interleaves server-generated ticks with recorded direction changes, reproduces
apples/collisions, and requires enough observed active time for all ticks and
countdowns. Each active interval contributes at most its first 900 ms of actual
countdown; a pause halfway through a countdown does not charge a full interval.

| Game | Canonical result |
| --- | --- |
| Minesweeper | Legal reveal/flag/chord replay must reveal all safe cells without loss. Seconds are at least one and capped at 999, including hidden tabs and sleep; true elapsed milliseconds remain available. Closing discards the unfinished board. |
| Solitaire | Legal stock draws, transfers, undo, and permitted auto-solve must complete the foundations. Move count is derived from the replay. Staged/Admin presentation boards never publish. |
| Snake | Terminal score and collision are derived from deterministic ticks. A recorded terminal loss counts as a played game. Active-time evidence includes actual resume countdowns plus 118 ms per tick. |
| Sudoku | Edits, notes, checks, modes, and undo must respect givens and produce a valid completed board. Seconds are at least one and exclude acknowledged pauses. Assistance is exactly `noHints` or `withHints`; only finite `noHints` times rank. Puzzle ID and puzzle come from the stored session, not client assertions. |

Local results are saved first. Canonical metrics reconcile only their own
finished board. A reset/new board cannot abort an already claimed finish;
Reset Local Stats cannot resurrect cleared records when a later receipt arrives.
Completion expiry equals the original session expiry, not finish time plus a
new window. Expired results remain local with explicit session-expired feedback;
there is no end renewal button or extra modal. Exact publication/failure copy is
in [game-stats-refresh-control.md](game-stats-refresh-control.md).

## Request failures, retries, and resuming

A `/timing`, `/finish` or `/finish/continue` request that fails transiently (no
response, timeout, `5xx`, `408`, `425` or `429`) is sent again unchanged after
250 ms, 1 s, 3 s and 8 s, each wait stretched to the Worker's `retryAfterMs`.
The client stops early when the next wait would pass 30 s from the first
attempt, the session expires, or the game is dropped. Any other `4xx` is final.
A `2xx` whose body cannot be read counts as transient, because the Worker may
have committed it. The first retries are short because the Worker freezes
finish time when `/finish` first arrives; an identical retry returns that job,
never a later time. After the last attempt the game keeps its local-only result
and copy. A `429` whose `retryAfterMs` passes the budget is final for that
game, and its stored record is forgotten; this is an accepted limitation.

A resume is also every game's clock start. The Worker starts or restarts its
clock when the resume arrives, and inputs made before the acknowledgment join
afterwards uncharged. So no send of a resume, first or retried, starts later
than 2 s after the page requested it, a time read once at the request and on
the page's monotonic clock, so a system time change cannot move it. A resume
requested before its session exists is not extended: that play could never be
charged, so it ends local-only. The check runs before every send, after the
timing queue, the prefix hash and each retry wait, so a slow pause ahead of it,
late promise processing or a late retry timer cannot stretch it. That allows the 250 ms and 1 s retries
of a fast failure. A resume past its 2 s, or whose next retry could only start
past them, is not sent, and the proof is dropped as before retries existed. A
send in flight can still take up to the 8 s request timeout, as one request
always could. A finish that needs the resume of a paused game measures it from
the finish request. Pause, finish and continuation keep the 30 s budget,
because a late one only charges the player more time. Every retry budget runs
on the monotonic clock; session expiry stays on wall time.

`POST /sessions` has 10 s for the whole start, retries included. Waits in the
409 build-retry loop are not charged. An offline browser starts local-only at
once. Each retry is a new issuance whose late answer is never adopted. Snake
retries without a deadline, because its player can move before the session
arrives. While a
start is pending the game shows its loading state; afterwards it plays
local-only with the copy in
[game-stats-refresh-control.md](game-stats-refresh-control.md).

Only a 409 on `POST /sessions` is a build mismatch. It shows on settled states,
blocks neither publishing nor refreshing, and clears when the Worker next issues
a board; while it lasts, later starts skip the build-retry wait. A 409 on
timing or restore puts only that game local-only. A 409 on `/finish` or
`/finish/continue` keeps the verification-failed copy.

A win interrupted after its claim resumes on the next load. At the claim of an
issued game the client stores the event, session expiry and plain recorder
options in `personalSiteGameStatsVerificationsV1`. It adds the `/finish` body
before sending it, notes when the Worker first answers it, and marks the record
once the result is saved locally. The Worker binds a job to the exact request
text, so `finishIssuedGame` always sends the body in canonical key order: a
body restored from storage sends the same bytes as the first attempt. The
record is removed when the in-page verification settles. The first `/finish`
uses `keepalive` when its body fits within 60 KiB. On the next load, and on
`online`, each stored record leads to exactly one outcome:

| Stored state | Outcome |
| --- | --- |
| Not saved locally (the name prompt was open) | Recorded by the page's recorder as if the prompt was skipped: saved on this device, unless the event is already counted there, then settled by the rows below, published under a stored publishable profile or none, with no dialog. |
| Session expired | Kept local; the session-expired notice is shown once. |
| No `/finish` body | Kept local; `unverified` notice shown once. |
| Worker refuses the replay | Kept local; verification-failed notice shown once. |
| Receipt for another result | Kept local; verification-rejected notice shown once. |
| Finish not answered before the result's page went away, and seconds metric more than 2 s above the time shown | Kept local; `late` notice shown once. |
| Receipt matches | Queued and published once. |
| Transient failure | Kept for the next load or `online`, until expiry. |

The store holds at most 8 records and 512 Ki characters. When it overflows,
the oldest records drop their `/finish` bodies first and resume as `unverified`.
When a write fails, the client retries it without any bodies. Once the Worker
has answered the finish of the page that showed the result, its time was frozen
while that page was open, so a resumed result publishes without the 2 s check,
as the page would have. An answer only a resuming page received never lifts
the check, across any number of reloads. Reset Local Stats ends a running pass:
no record loaded before it is resumed or queued. A resumed result is queued
only while its record is still stored, so a reset in another tab cancels it
without a notice. A record whose result is already in the publishing queue is
forgotten, saved locally or not; the queued entry publishes it. Two tabs that resume the same record get the same receipt,
and the event ID keeps publication idempotent. A page that closes while its
finish still waits on the timing queue leaves no body; the result stays local
and the player is told once, an accepted limitation.

## Restore and offline play

`POST /sessions/:id/restore` receives `{session:{id,token},inputCount,inputHash}`
and returns the original descriptor only for an unconsumed, unexpired ready or
server-acknowledged paused session at the exact stored prefix. It never issues a
replacement game. The controller rebuilds the original initial state and replay
and verifies that values/notes match the saved board before adopting it.

A save whose descriptor says `running` never had its leaving pause acknowledged
(a crash, a force-quit, no network), or that another page is still playing it.
Only the page that owns a session may pause it: Sudoku holds a Web Lock named
`sudoku-session:<id>` for as long as it owns a session it issued or restored,
and the browser frees it when the page closes, reloads, navigates or crashes.
Before the late pause, `restoreGame` asks `saved.claimSession()`, which takes
that lock with `ifAvailable`. Held elsewhere, refused, or without Web Locks,
ownership is unknown and no pause is sent: the restore goes alone and a running
session stays local-only, while the page playing it keeps its proof. Once
claimed, the pause goes through `/timing` with the saved revision and prefix,
then the restore. The server
charges everything since its last acknowledgment, the time away included; the
browser asserts no time. A leaving pause that did arrive carried the same
evidence, so the server replays it and adds nothing. The late pause and the
restore are retried like any pause, within the same 30 s budget: an exact
repeat is replayed, and a pause that lands later only charges more. The retries
stop once the puzzle is replaced or dropped or its session expires. A refused
late pause, or one whose retries are spent, sends no restore. A save that says
`paused` while the server runs, a stale revision, an expired session and a
request still failing after its retries all end local-only.
On adoption the Sudoku clock moves up to the server's acknowledged time, never
down, and five seconds or more added reads `Time away counted: +MM:SS` when Play
reveals the board.

While a restore is pending no logical change is applied: `applySudokuMove`
refuses, and the loader holds Play under `Restoring saved puzzle`, a
`role="status"` label. The hold lasts at most 3 seconds from the first open, and
none when `navigator.onLine` is false; then the proof is released and the
puzzle carries on local-only. The loader has no control that starts a puzzle,
but Reset Local Stats in Game Progress and the programmatic
`loadSudokuDifficulty` can; either ends the wait, and the new puzzle owns its
own session. A reply for a restore that is no longer pending is ignored, so a
stale response cannot detach a newer puzzle's proof. Releasing keeps the
player's complete board and persists the local-only save.

Expired proofs, refused restores, arbitrary local saves, and offline games
remain playable and locally recorded. They cannot gain verified provenance by
requesting a new proof at completion. Only Sudoku saves and restores a verified
game. Legacy unconsumed/unexpired same-configuration session reuse retains its
original issue timestamp; new verified boards do not share that reusable proof.

Tests: `tests/sudoku-restore-late-pause.test.mjs` (browser adapter against the
Worker on SQLite), `tests/game-replay-session.test.mjs`, and
`tests/ui/sudoku-restore-wait.spec.mjs` (fake clock; waiting, bound, offline,
new puzzle, late pause, two pages on one save, Play's focus, four review
viewports).

## Execution limits and CPU qualification

| Bound | Limit |
| --- | --- |
| Replay/body; inputs | 256 KiB; 16,384 inputs |
| Snake ticks | 183,050 within six hours |
| Cumulative engine work | Snake 120,000,000; other games 2,000,000 |
| One action | 20,000 work; 16 KiB canonical input |
| One batch | 32 operations; 40,000 work; 64 KiB canonical input; 512 KiB checkpoint-clone preparation |
| Stored checkpoint | 256 KiB |
| Continuations/job; continuations/IP-hour | 8,192; 16,384 |
| Timing and finish attempts/IP-hour | 960 |
| Publications/IP-hour | Snake 120; other games share 120 |
| Timing revisions | 900 |
| New sessions/IP-hour | 120 |

Snake's full 24×24 worst-case bound is 106,180,727 work, below its 120M limit.
Limits are cumulative as well as per request. Each action mutates a private
candidate; a failed action cannot partially update a committed checkpoint.
Exhausted jobs become immutable terminal failures with no partial publication.

Issuance and final checkpoints validate canonical JSON. The faster in-batch
JSON clone assumes engines produce only JSON state; maintain that invariant
when adding or changing engines, since JSON serialization can normalize invalid
intermediate values instead of preserving them for later rejection.

Design for the Workers Free 10 ms CPU limit, enforced by the platform. Keep
`limits.cpu_ms` absent in the production and example configs: custom CPU limits
are paid-plan-only and Cloudflare rejects them on Free, even when set to 10 ms.
See [Cloudflare CPU limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time).
Instrumented preparation/replay/serialization wall spans cover only parts of the
invocation;
request parsing, crypto, commit, and finalization also cost CPU. They are not
whole billed CPU, proof of compliance, or headroom. Record cold and warm maxima
without comparing runs with different warmup as equivalent. Cloudflare enforces
CPU limits only after deployment; qualify actual CPU and resource-limit outcomes
through authorized production measurements.

## Controlled rollout and integrity

Run `node scripts/update-game-integrity.mjs` after completion-source changes.
For a release containing unpublished intermediate builds, restore current/history
metadata from the last published source before regenerating; keep the existing
32-prior-build cap. Local checkpoints must not evict published clients.

`npm --prefix workers/game-stats run deploy` runs the read-only rollout preflight.
If the live client is legacy and the candidate speaks protocol 2, first set an
operator-selected future UTC `LEGACY_RESULT_ISSUANCE_CUTOFF`. Empty means closed
steady state. The cutoff controls new legacy issuance only; existing proofs
retain their original expiry. Public protocol-2 metadata does not prove all
cached legacy tabs have drained. Alternate configurations/environments,
static-first releases, and rollbacks require explicit operator coordination.

Apply tracked migrations, deploy the Worker, require the Worker transition
check, publish the exact static artifact, then require the full release check.
Never reset data to repair schema/configuration drift. Once a migration has
been applied, change schema through a new migration. `/health` table-count
success alone does not validate every column or applied migration.

## Repeatable verification

```bash
node --test tests/game-stats-verification.test.mjs \
  tests/game-stats-verification-runtime.test.mjs \
  tests/game-stats-verification-peer-snake-runtime.test.mjs \
  tests/game-stats-verification-peer-sudoku.test.mjs \
  tests/game-stats-issued-engines.test.mjs \
  tests/game-stats-issued-engines-runtime.test.mjs \
  tests/verified-game-replays.test.mjs \
  tests/verified-ms-snake-fixtures.test.mjs \
  tests/issued-game-catalog.test.mjs tests/game-stats-rollout.test.mjs \
  tests/game-session-transport.test.mjs tests/game-stats-issued-start.test.mjs \
  tests/game-stats-verification-resume.test.mjs \
  tests/game-stats-transport-worker.test.mjs
npm run game-stats:catalog:check
UI_TEST_PORT=4317 UI_TEST_OUTPUT_DIR=test-results/verified-games \
  npx playwright test --project=ui tests/ui/verified-game-replay.spec.mjs \
  tests/ui/verified-ms-snake-replays.spec.mjs \
  tests/ui/game-stats-replay-adapter.spec.mjs \
  tests/ui/game-stats-verification-resume.spec.mjs \
  tests/ui/game-stats-build-mismatch.spec.mjs
```

Validate legal/illegal transitions, altered identity/configuration/versions,
canonical metrics, replay ordering/size, expiry/reuse, timing prefixes,
concurrency, rollback, original-proof restore, and offline/presentation behavior.
Use real SQLite and workerd with production engines, plus browser/server fixture
parity. Inspect Home publishing/game states at 375×812, 768×1024, 1280×800, and
1440×900; include rejected, expired, limit, successful, and resumed states.
Successful publication fixtures must await the browser-adopted game ID, then
the acknowledged refreshed read and drained queue. Observing a session or event
request alone does not establish that the response has settled. Hold issuance
and restore requests explicitly to test logical ownership across async replies.
Run the full repository quality gates before release.

A win that saves locally with "could not be verified for publication" failed
between issuance and the receipt. Read the failing request: `finish/continue`
answering 400 `Replay does not reach a terminal result` means the browser
applied an input it never recorded, so replay the recorded inputs from the
issued state to find the gap. To reproduce without production, serve the site
locally and route the page's Worker requests into `handleRequest` from
`workers/game-stats/src/router.mjs`, with `tests/helpers/sqlite-d1.mjs` and the
migrations as D1 and the production `Origin` on each request; the Worker rejects
any other origin before it writes.
