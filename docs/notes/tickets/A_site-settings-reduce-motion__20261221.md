# A_site-settings-reduce-motion__20261221 — Active

- Scope: Rename the Cursor Settings app to Site Settings, give it a "Reduce motion?" setting that overrides the device's, and tell a visitor whose device has reduced motion on that the site is limited and how to change it.
- Status: active
- Opened: 2026-12-21
- Updated: 2026-12-21
- Current State: Being built by a delegated agent on local branch `agent/site-settings-reduce-motion`, which starts from the unpushed bundle branch `land/bundle`. Nothing is on `main`. The owner has not seen it. This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: The feature's own Node tests and browser spec, the reduced-motion specs that already exist, the full gates in `docs/validation/site-quality-gates.md` including regenerated visual baselines (the Home desktop baselines show the renamed icon), then the owner's review of the rendered result.
- Cleanup: Resolve after the owner approves the rendered result and it ships. The contract goes to `docs/validation/site-settings.md`; delete this ticket and its queue row.

## What the owner asked for

Owner's words (2026-12-21): "change the name of the cursor settings app to be site settings, and have it include a Reduce motion? setting with a Yes or No button, which has the device default selected. if the user has this on when the website is opened, a popup with the mouse icon from site settings and with the window title site settings should open and say "The settings on your device have reduce motion/animations enabled, which limits some of the interactive elements and animations on this website. This can be changed at any time in the Site Settings application." This should have 2 buttons, one says Disable Now which is glowing gold, and the other says Dismiss."

## Agents' choices where his words left a gap

None of these has been confirmed by the owner.

- The notice opens only while the device's own setting is on, the site is reducing motion and the visitor has not dismissed the notice before. Dismiss is remembered, so it does not return on every visit. Its text speaks of the device, so it does not open for a visitor who turned the setting on in Site Settings on a device that has it off.
- "Disable Now" stores the answer No and turns the site's animations on at once. "Dismiss", the title-bar Close and Escape leave the setting alone.
- Until a visitor presses Yes or No, the setting follows the device, live. A press is remembered on that browser.
- Keyboard focus starts on Dismiss, so a visitor who needs reduced motion cannot turn it off with one stray key press. The gold glow stays on Disable Now and pulses as the site's other gold buttons do.
- The setting is the site's: Home, the entry page, the Modeling route and the Video Editor all follow it, as they already share the cursor choice. The notice opens on Home only.
- Internal names (`data-app="cursor"`, the `cursor-window` classes) stay; only what a visitor reads is renamed.

## Owner review gate

Nothing here is pushed to `main` until the owner has reviewed the rendered result. An agent's review, a passing test run and the release workflow's approval step are not that review.
