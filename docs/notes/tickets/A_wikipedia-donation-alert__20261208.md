# A_wikipedia-donation-alert__20261208 — Active

- Scope: A random event with a link that opens Wikipedia's donation page.
- Status: active
- Opened: 2026-12-08
- Updated: 2026-12-20
- Current State: Deployed. The owner approved the second-round draft on 2026-12-11: "wikipedia: approved, put it in with the standard random event rotation." The production event went out with the release of `5c8677f`, whose run finished successfully on 2026-12-20. He has not yet said that he has seen the alert on the live site, which is what the cleanup below waits for. He saw the draft, not the production build, which differs from it in the four ways listed below. This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: The contract is "Wikipedia link and confirmation" in `docs/validation/random-event-windows.md`; its spec is `tests/ui/wikipedia-donation.spec.mjs`. On the final tree agents ran the gates in `docs/validation/site-quality-gates.md`: Node tests 875 of 875, syntax, Biome, the secret scan and the integrity check; the full UI suite, 726 tests, each passing on that tree (531 in one run and the other 195 in a second, because the coordinator's own visual run disturbed the first; `solitaire-winnable-deals.spec.mjs:230` failed once in the disturbed run and passed in five later runs); and the visual baselines, 9 of 9 unchanged. A second agent reviewed the exact patch read-only, and each check added after that review was run with its behaviour broken and failed. The coordinator read both windows, the pressed link, the Administrator preview and the Credits entry at 375×812 and 1280×800.
- Cleanup: Once the release has deployed and the owner has seen the alert on the live site, resolve and delete this ticket and its queue row. The reusable contract is already in `docs/validation/random-event-windows.md`.

## Production build (2026-12-11)

Agent-written; the owner has not read this section.

- What it is: event `wikipedia-donation` in the standard rotation with no weight, trigger or debug flag of its own. Two managed alerts in `home.html`, bound in `scripts/home/events/prompts.js`, carry his copy, the gold link to `https://donate.wikimedia.org/` (new tab, `noopener noreferrer`, no tracking parameters) and the "Are you sureeeeeee:(((" confirmation. Yes closes both; No closes the confirmation and the link presses down and up twice.
- Where it differs from the draft he approved. These are agents' choices for him to confirm or reverse:
  1. It does not dismiss itself. The draft closed after 60 seconds; the production alert stays until dismissed, like the other alerts.
  2. Focus starts on Maybe Later, not on the link. The alert opens unasked, and with focus on the link a stray Enter would open the donation page. The link is one Shift+Tab away.
  3. Under reduced motion the gold glow keeps pulsing, as the live Modeling alert's does. The draft froze it.
  4. The Credits window has an entry for the logo with its author, source, licence and trademark note, as CC BY-SA 3.0 requires.
- Not checked by anyone: the real donation page (the spec answers that address with a local stand-in), and the alert on the live site.

## Owner review gate

Owner's instruction (2026-12-08): the finished event may not be pushed to `main` until the owner has reviewed it. He reviewed the draft and approved it for `main` on 2026-12-11. Approving the release run is still his alone; an agent's review or a passing test run is not that approval.
