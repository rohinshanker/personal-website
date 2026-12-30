# A_release-bundle__20261229 — Active

- Scope: One push to `main` carrying every finished, unpushed piece of work found on 2026-12-29, merged on branch `release/bundle-1229`.
- Status: active
- Opened: 2026-12-29
- Updated: 2026-12-29
- Current State: On `main` in the same push as this ticket; it deploys when the owner approves that push's release run. He asked on 2026-12-29 to "ensure that recently completed work has been accounted for. then, merge all of these new changes & push to main". One merge choice is his to confirm or reverse: Solitaire deals from 1,024 layouts, not the 256 he confirmed on 2026-12-28 (see "Choices made while merging").
- Verification: See "Checks run". Not verified: the workflow in GitHub Actions (the fifteen browser shards and this release graph have not run there) and anything on the live site.
- Cleanup: After the release run deploys, archive the merged branches under `refs/archive/<date>/` and remove their worktrees by `/Users/Rohin/docs/validation/worktree-removal.md`: `release/bundle-1229` (worktree `/Users/Rohin/.cache/personal-website-land/bundle-1229`), `land/desktop-uncommitted-1228`, `agent/browser-suite-speed`, `agent/leaderboard-audit-and-cursor`, `modeling/responsive-images`, the five `agent/smooth-*-1228` branches and the six audit writer branches. Then delete this ticket and its queue row. The reusable rules are already in `docs/validation/shared-game-layer.md` ("Solitaire board lifetime"), `leaderboard-result-verification.md` and `test-suite.md`.

Agent-written; the owner has read a summary in chat, not this file.

## What the push carries

| Work | Where it was | Built by |
| --- | --- | --- |
| Leaderboard result-loss fixes (M1 to M9), the text-cursor fix and the larger board table | Branch `agent/leaderboard-audit-and-cursor`, `60736c37` | An earlier Claude coordinator and its writer agents |
| Modeling photo loading | `4083ab4d`, inside that branch | Another Claude session |
| Cheaper window dragging, resizing and desktop effects | Uncommitted in the Desktop checkout; committed unchanged from that session's recorded patch as `48091af7` | A Codex coordinator with five writers and a reviewer |
| Solitaire dealt from 1,024 verified layouts with a fresh stock every game | Uncommitted in the Desktop checkout; committed unchanged as `d1a49e48` | A Codex session, at the owner's "implement these 4 changes" |
| The intro-event checks kept when that ticket closed | Uncommitted note edit; `177a64a1` | A Codex session |
| Faster browser suite | Branch `agent/browser-suite-speed`, `be42ccc0` | This coordinator |

Left out, because it is other sessions' work in progress: the startup-animation material in the Desktop checkout (its untracked files, its ticket and queue row, and two rows of `source-assets.md`) and the intro-event review branches.

## Choices made while merging

None of these was put to the owner before the push.

1. Solitaire table size. The leaderboard branch built 256 deals, which he confirmed on 2026-12-28. The Solitaire work built 1,024 layouts the same evening, at his request for more variety. The merge keeps 1,024 (8,192 boards) and 256 Sudoku puzzles per level. To return to 256, set `SOLITAIRE_DECK_COUNT` and rebuild the table.
2. A reserved deal is one request, with no retry and no wait for a release (the Solitaire work's rule). A board request for a game in play keeps its ten-second budget and retries (the leaderboard work's rule).
3. Three notice rules at the seam between the two, each from a review finding: a reservation's success does not clear the notice of the game on the table (`eeffeed1`); a reservation sent during a build mismatch ends it when it is issued (`9956647a`); it does not if a build refusal was heard after it was sent (`bb76d0bb`). The rules are in `docs/validation/shared-game-layer.md`.
4. The game build hash was refreshed from the base compatibility list each time, so the live build `sha256-615ac828…` stays first of the 32 entries.
5. Four stale browser tests were repaired, each after a probe found its race; none found a fault in the site. `dd31d063`: the overflow wait in `game-stats-multiplayer-ranks.spec.mjs` could pass on a stats window's first scaled frames. `c6833d67`: `game-progress-global-leaderboards.spec.mjs` clicked a stats window's close button while the window was still being placed, and `modeling-image-loading.spec.mjs` read a photo before its display size had loaded in the element. `e8ab302d`: `neko-stream.spec.mjs` measured the cats before the page had heard a viewport change. The stats window behaves the same on `4151052b`.

## Review

Three read-only passes by a Codex reviewer; the reports are agent-written. The first, on the merge `bd46abc3`, found the first notice fault and no other merge defect. The second, on `eeffeed1`, found the second. The third, on `9956647a`, found the third. `bb76d0bb` follows that reviewer's suggested remedy and was not reviewed again.

## Checks run

The site code last changed in `bb76d0bb`; the three commits after it change tests only.

- On `e8ab302d`: Node suite 1,639 of 1,639. Syntax check, Biome lint (no errors), secret guard, `git diff --check` and the game-build check pass.
- Browser suite, five workers, on `c6833d67`: 1,017 passed and the 13 expected failures of `runtime-diagnostics.spec.mjs`; one test failed, the Neko lane check after a viewport change, a stale test repaired in `e8ab302d` (80 of 80 afterwards, and it fails with the lane sync removed). The suite was not run in full again after that one-file test change. Earlier full runs: `eeffeed1` 1,017 passed; `9956647a` 1,016 passed and 2 failed (repaired in `dd31d063`); `bb76d0bb` 1,016 passed and 2 failed (repaired in `c6833d67`). The last two ran while another project's jobs held this Mac at a load of 50 to 200.
- Visual baselines in the pinned container: 9 of 9, in a clean worktree at `e8ab302d`.
- On `e8ab302d`: `game-stats:catalog:check` 1,024 deals (8,192 boards) and 1,536 puzzles verified; `modeling:media:check` and `media:check` current; Worker dry run (`deploy:check`, nothing sent to Cloudflare) passes at 733 KiB, 217 KiB compressed. Slow tier 4 of 4 on the merge `bd46abc3`.
- Each new test was seen to fail on a broken variant of the code it covers: the Node tests of the three notice rules, both page tests, and the repaired overflow wait (with the window clamp disabled).

## Found, not fixed

- At phone width a Game Stats window opens 1.5 px past the right edge and moves 12 px left one frame after its opening animation ends. A press on its close button that spans that move closes nothing. The live site's code (`4151052b`) does the same. Ticket: `O_game-stats-window-phone-placement__20261229.md`.
- The two older flaky tests recorded in `A_browser-suite-speed__20261228.md`. Tickets, each with the owner's decision of 2026-12-29: `O_earthquake-icon-hit-target-flake__20261229.md` and `O_vanishing-popup-clock-pause-flake__20261229.md`.
