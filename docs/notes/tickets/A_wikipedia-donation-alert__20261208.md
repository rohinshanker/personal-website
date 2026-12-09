# A_wikipedia-donation-alert__20261208 — Active

- Scope: A random event with a link that opens Wikipedia's donation page.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-09
- Current State: Drafts are ready for the owner's review (built 2026-12-09 at the owner's request): three versions that play on the real Home page, under `docs/prototypes/random-events/drafts/wikipedia-donation/` on local branch `random-events/integration`. Nothing is on `main`, the event itself is not implemented, and the four open decisions below stay open until the owner has looked. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: `node --test tests/managed-random-event-windows.test.mjs tests/random-event-cooldown.test.mjs tests/gears-nest.test.mjs`; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that checks the link's `href`, `target` and `rel`, that following it dismisses the alert, focus handling, Escape and the close button, under both motion preferences, plus an axe scan; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; a manual check that the donation URL resolves; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. If the link pattern is reused, record it in `docs/validation/random-event-windows.md`, then delete this ticket and its queue row.

## Draft round (2026-12-09)

Agent-started record; the owner asked for drafts and has not read this section.

- Where: local branch `random-events/integration` at `28aa2c1`: `main` `eb723a2` plus the drafts and their review harness in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that branch and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`. The owner asked for the localhost to be opened when they ask, so no server is left running.
- Versions: `wikipedia-donation-a` "Plain system alert", `wikipedia-donation-b` "Desktop appeal banner" and `wikipedia-donation-c` "One last reminder", where Maybe later brings the alert back once after 12 seconds. Each has a real link to `https://donate.wikimedia.org/` that opens a new tab with `noopener noreferrer` and no tracking parameters, and each uses text only.
- Each version's gallery card lists its answer to every open decision below, so the owner can decide by looking.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-wikipedia-donation.spec.mjs` (18 tests) passes on that commit, and the coordinator rendered every version at 375×812 and 1280×800 and read the frames.
- Left open by the round: the donation address is still the agent's assumption, and the tests answer it with a local stand-in page, so the real page was never opened. No Wikipedia logo or wordmark is used (decision 3). The production trigger and frequency are not built (decision 4).

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. Build on a branch or worktree. An agent's review, a passing test run and the release workflow's `approve-release` step are not that review. This ticket file itself may be pushed.

## What the owner asked for

"Create another one which has a link to open the donation link to wikipedia."

## Existing code to build on

- The model is `modeling-portfolio-alert` in `scripts/home/events/prompts.js` and `home.html`: a managed `random-alert-window` whose action is a real link (`<a class="button-link …" target="_blank" rel="noopener noreferrer">`). The browser follows the link and the same click dismisses the alert.
- The data-driven system alerts in `scripts/home/system-alerts.js` support only the `dismiss` action (`docs/validation/system-alert-random-events.md`), so this event needs its own window unless that contract is extended on purpose.
- Following a new-tab link is itself a random-event trigger (`newTabLink`, 35%). Check that pressing the donation link behaves as the Modeling alert's link does and does not surprise the visitor with a second event on return.
- Agent's assumption for the address: `https://donate.wikimedia.org/`, the Wikimedia Foundation's donation site. Confirm it before shipping.

## Proposals (agent-written, none selected)

1. **Plain system alert.** "Wikipedia is asking for your support." with Donate and Maybe later.
2. **The appeal banner.** A Windows 98 window written in the voice of Wikipedia's fundraising banner, with Donate as the gold-glow link the Modeling alert uses.
3. **A recurring nag.** Maybe later brings it back once, later in the session.

## Constraints

- The link is a real anchor, opens in a new tab with `noopener noreferrer`, and carries no tracking parameters.
- The site does not handle money or imply that it collects donations; the copy says the link leaves for Wikipedia.
- Use Wikipedia's name in text. Using its logo or wordmark is a trademark question for the owner.
- Registration, binding, cache tokens and the Administrator preview follow `docs/validation/random-event-windows.md`.

## Decisions the owner still has to make

1. The copy, the title and the button labels.
2. Which proposal, or another look.
3. Whether a Wikipedia logo appears.
4. How often the event fires and whether it has a trigger of its own.
