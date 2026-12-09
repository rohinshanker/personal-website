# A_wall-breach-improvements__20261208 — Active

- Scope: Improve the Attack on Titan random event (`wall-breach`): its build-up, the breach itself and its alert window.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-09
- Current State: Drafts for the owner's review are being built (started 2026-12-09 at the owner's request): reviewable versions that play on the real Home page, under `docs/prototypes/random-events/drafts/wall-breach/` on local branch `agent/random-events-wall-breach`. Nothing is on `main`, the event itself is not implemented, and the three open decisions below are unanswered. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: After the owner picks a direction: `node --test tests/gears-nest.test.mjs tests/random-event-cooldown.test.mjs tests/managed-random-event-windows.test.mjs`, a browser spec for the sequence at 375×812, 768×1024, 1280×800 and 1440×900 under both motion preferences, the Administrator preview and direct trigger, `node scripts/update-game-integrity.mjs --check`, the full gates in `docs/validation/site-quality-gates.md`, then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. Move any reusable sequence or shake contract into `docs/validation/random-event-windows.md`, then delete this ticket and its queue row.

## Draft round (2026-12-09)

Agent-started record; the owner asked for drafts and has not read this section.

- Coordinator: Paseo agent `0ee19e8a` (workspace "Create open tickets for new random events"). Writer: Paseo agent 0924f5af (Codex Sol 6.1), test port 4403.
- Baseline `random-events/baseline` (`8e8691a`): `main` `eb723a2` plus the review harness in `docs/prototypes/random-events/` (contract in its `README.md`). Local branches only; nothing is pushed.
- Each version answers this ticket's open decisions differently and lists its answers on its gallery card, so the owner can decide by looking.
- Draft art is original stand-in art with swap-in slots. No game, show or site art is copied.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

"Improve the attack on titan one." No further detail was given.

## What the event does today

- Registered as `wall-breach` in `scripts/home/events/prompts.js`, an interactive event with the standard probability.
- `runWallBreachSequence` shakes the page three times 1500 ms apart, shakes a fourth time under a 760 ms full-white flash, then opens the alert.
- Each shake puts `is-wall-breach-shaking` on `<html>` for 360 ms (`wall-breach-screen-shake` in `styles/home/random-events.css`, offsets of about 10 px in two steps). Every shake is identical.
- The alert is the shared `random-alert-window` shell titled "Wall Breach", with `assets/random-events/wall-maria-logo.png` (233 KB), the line "Wall Maria has been breached. All scouts to their posts!" and one button, "Copy that!".
- `tests/gears-nest.test.mjs` pins the constants, copy, markup and stylesheet names; it changes with the event.
- An agent found no `prefers-reduced-motion` branch for the shake or the white flash in `prompts.js` or `random-events.css`. Confirm this and fix it here whichever direction is chosen.

## Proposals (agent-written, none selected)

1. **Footsteps that approach.** Each shake is stronger and closer together than the last, with dust falling from the top edge and desktop icons jolting on each step.
2. **Show the breach.** After the last step, something visibly breaks: a hole or crack opens at an edge of the screen with debris and steam before the alert appears. Needs new art; say what the source should be.
3. **A Titan at the wall.** A figure looms over the top edge before the breach. Needs art and a decision on how closely it follows the anime.
4. **Scouts answer.** After "Copy that!", cats run in and take posts on the desktop icons. Reuses the Neko crew from `O_intro-animation-random-events__20261208` (suggestion 14).
5. **A better alert.** A lighter emblem, an alarm-styled window, or a second button such as "Retreat" with its own outcome.
6. **Sound.** Footsteps and an impact, muted by the Administrator audio-off switch like Solitaire's impact sound.

## Constraints

- If anything on the desktop is knocked loose, it stays clickable and hoverable while displaced (the owner's rule for this batch).
- The earthquake ticket (`O_earthquake-event__20261208`) also shakes the screen. The two events must read differently; share the shake code, not the look.
- Cap the white flash and give the shake a reduced-motion form.
- Registration, binding, cache tokens and the Administrator preview follow `docs/validation/random-event-windows.md`; changing `prompts.js` or `random-events.css` requires the token bumps and integrity regeneration described there.

## Decisions the owner still has to make

1. Which proposals to build, or a different direction altogether.
2. What is wrong with the event today, in the owner's eyes (too plain, too slow, too abrupt, the wrong image).
3. Whether new Attack on Titan art may be added and from which source.
