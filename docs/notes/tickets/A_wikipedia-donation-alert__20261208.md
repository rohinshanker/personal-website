# A_wikipedia-donation-alert__20261208 — Active

- Scope: A random event with a link that opens Wikipedia's donation page.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-10
- Current State: The owner looked at the second-round draft on 2026-12-10 and said "the wikipedia one looks good." He did not say it is ready for `main`, so the production build waits for that word and for a frequency (decision 4). The draft (built 2026-12-10 to his specification) is one version that plays on the real Home page, under `docs/prototypes/random-events/drafts/wikipedia-donation/` on local branch `random-events/integration`. Nothing is on `main` and the event itself is not implemented. This ticket text was drafted by an agent and has not been reviewed by the owner.
- Verification: `node --test tests/managed-random-event-windows.test.mjs tests/random-event-cooldown.test.mjs tests/gears-nest.test.mjs`; a browser spec at 375×812, 768×1024, 1280×800 and 1440×900 that checks the link's `href`, `target` and `rel`, that following it dismisses the alert, focus handling, Escape and the close button, under both motion preferences, plus an axe scan; the Administrator preview and direct trigger; `node scripts/update-game-integrity.mjs --check`; the full gates in `docs/validation/site-quality-gates.md`; a manual check that the donation URL resolves; then the owner's review of the rendered event.
- Cleanup: Resolve after the owner approves the rendered event and it ships. If the link pattern is reused, record it in `docs/validation/random-event-windows.md`, then delete this ticket and its queue row.

## Draft round two (2026-12-10)

Agent-written record of the owner's review and what was built from it; he has not read this section.

- Owner's review of the first drafts (2026-12-10): "you should just have it be in the standard system alert format and have the wikipedia logo as an icon and text that says \"If Wikipedia helped you follow your curiosity, consider sending some support its way!\" the glowing gold button should say \"Open Wikipedia Donation Link\" and then a Maybe Later. if you click maybe later another popup should come up with the same icon that says \"Are you sureeeeeee:(((\" with yes or no, and yes closes both windows, and no causes the current one to close, and the open donation button on the previous window to click up and down twice."
- Where: local branch `random-events/integration` at `00dadd5`, in the worktree `/Users/Rohin/.paseo/worktrees/1mxrcfli/random-events-integration`: the drafts and their review harness are in `docs/prototypes/random-events/` (contract in its `README.md`). Nothing is pushed.
- To look: run `node docs/prototypes/random-events/serve.mjs --port 4380` from that worktree and open `http://127.0.0.1:4380/docs/prototypes/random-events/index.html`.
- Version: `wikipedia-donation` replaces the three first-round versions and does what he wrote. The gold link opens `https://donate.wikimedia.org/` in a new tab with `noopener noreferrer` and no tracking parameters, and dismisses the alert.
- The logo is the Wikipedia puzzle globe from Wikimedia Commons (CC BY-SA 3.0, by Nohat), kept in `docs/assets-src/random-events/wikipedia/` with runtime copies in `assets/random-events/wikipedia/`; the licence needs the attribution line recorded in the draft's `CREDITS.md`.
- Agents' choices where his words left a gap: both windows are titled "System Alert"; Close or Escape on the second window returns to the first without the double press; the alert dismisses itself after 60 seconds.
- Checked by agents, not by the owner: `tests/ui/random-event-draft-wikipedia-donation.spec.mjs` (9 tests) passes on that commit, and the coordinator rendered both windows and the double press at 375×812 and 1280×800 and read the frames.
- Credits: the draft branch's Credits window has an entry for the logo with its author, source, licence link and trademark note.
- Left open by the round: the tests answer the donation address with a local stand-in page, so the real page was never opened. The production trigger and frequency are not built (decision 4).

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

Owner's review (2026-12-10) settled 1 to 3: his copy and labels, the standard system alert with a second "are you sure" window, and the Wikipedia logo as the icon. Still open: 4.

1. The copy, the title and the button labels.
2. Which proposal, or another look.
3. Whether a Wikipedia logo appears.
4. How often the event fires and whether it has a trigger of its own.
