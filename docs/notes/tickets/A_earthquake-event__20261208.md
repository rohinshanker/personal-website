# A_earthquake-event__20261208 — Active

- Scope: An earthquake random event: some things on the desktop shake and fall, then Nekos come and pick them up.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-11
- Current State: The owner cleared the round-two "Tremor" draft for `main` on 2026-12-10: "the earthquake looks good and is ready for main". The production event is on `main` (commits `8f22cf3`, `acc4f4f` and `3b3de21`, build `5602382`) and deploys when he approves that push's release run. He has seen the draft, not the production build. This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: The contract and its tests are in `docs/validation/earthquake-event.md`. On the merged tree agents ran the gates in `docs/validation/site-quality-gates.md`: Node tests 873 of 873, syntax, Biome, the secret scan and the integrity check; the full UI suite, 710 of 710; and the visual baselines, 9 of 9 with none changed. The coordinator also played the production event at 375×812 and 1280×800 with the Neko asleep and awake, opened fallen launchers with a real mouse while they lay and while a cat carried them, and checked that every icon returned to its slot.
- Cleanup: Once the release has deployed and the owner has seen the event on the live site, resolve and delete this ticket and its queue row. The reusable contract is already in `docs/validation/earthquake-event.md`.

## Production build (2026-12-11)

Agent-written; the owner has not read this section.

- Built by a delegated writer from the approved draft, repaired once after an independent agent review and the coordinator's real-mouse checks, then fixed again by the coordinator. An agent's review is not the owner's review.
- It runs through the ordinary random-event registry at the standard odds, loads its code on first use, and has a Trigger Now button in Administrator.
- Agents' choices where his words left a gap, for him to confirm or change:
  - It does not start while a game window (Minesweeper, Snake, Solitaire, Sudoku) is the active window, and a click or key in a game ends it at once without taking that input.
  - An icon falls only when a clear spot lies below it. With a window over the floor, icons with nowhere to land keep their slots and others take their turn; if none can fall, the tremor is the whole event.
  - A fallen launcher opens its app from where it lies. Opening a game ends the event and the icons go home.
  - A click on the Neko bed while it is being fetched waits until the bed is home.
  - The tremor is silent.
- As in the draft: only desktop icons fall, three of them, and the cats and what they carry pass behind open windows, because Home draws the desktop below the window stack.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

- An earthquake random event.
- Some things shake and fall.
- Nekos then come and pick them up.
- Fallen apps and fallen buttons stay clickable and hoverable (the owner's rule for every event in this batch).

## Constraints

- Fallen apps and buttons stay clickable and hoverable while they fall, where they lie and while a cat carries them. Move the real element with transforms; do not swap in an inert copy. Hover styles, tooltips, focus rings and keyboard activation follow the element.
- A fallen button still does its job: a fallen Close button closes its window, a fallen icon opens its app.
- Every element returns to its exact place, including after a resize, a second trigger, or its window being dragged, minimized or closed mid-event. A window closed while its button is on the floor reopens whole.
- A game in progress is not disturbed: no fallen game controls, no shake that costs a Minesweeper click or a Snake turn. The existing gameplay locks on random events apply.
- The cats are decorative: `aria-hidden`, no pointer events, taskbar still operable (`docs/validation/neko-stream.md`).
- Give the shake and the falls a reduced-motion form.
