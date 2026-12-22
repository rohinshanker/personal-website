# A_site-settings-reduce-motion__20261221 — Active

- Scope: Rename the Cursor Settings app to Site Settings, give it a "Reduce motion?" setting that overrides the device's, and tell a visitor whose device has reduced motion on that the site is limited and how to change it.
- Status: active
- Opened: 2026-12-21
- Updated: 2026-12-21
- Current State: Built, independently reviewed, fixed and gated on branch `agent/site-settings-reduce-motion`, which starts from the bundle (the commits of the former local branch `land/bundle`) and also carries the Minesweeper chord fix, the 2026-12-21 test repairs and the random-event frequency changes. The whole branch goes to `main` as one push, on the owner's word, and the release then waits for his approval of the run. He gave that word on 2026-12-21: "sync all of the branches and package everything together for one big push once this is all ready". The owner was shown the rendered result on 2026-12-21. That evening the agents' choices below were put to him as a numbered list (S1 to S9) and he answered "s1-s9 yes". This ticket text was written by an agent and has not been reviewed by the owner.
- Verification: On 2026-12-21, on the branch's final tree: static gates pass; Node 1,398 of 1,398; full browser suite 874 of 874 at two workers; visual 9 of 9 after regenerating `home-desktop-desktop.png` and `home-desktop-mobile.png` (216 pixels each, the icon label). The coordinating agent rendered Home at 375, 768, 1280 and 1440 wide and checked the notice's gating, each way out of it, Yes and No taking effect at once, persistence across a reload, and Modeling, the Video Editor and the entry page following the stored choice. Regated on 2026-12-21 at `1a306736`, after the chord fix and the test repairs joined the branch: static gates pass; Node 1,400 of 1,400; full browser suite 881 of 881 at two workers; visual 9 of 9 with no reference change. Regated on 2026-12-21 at `f61865e6`, after the random-event frequency merge, its review fix and the Neko stream test repair: static gates pass; Node 1,453 of 1,453; full browser suite 893 of 893 at two workers; visual 9 of 9 with no reference change. Regated on 2026-12-21 at `bc205288`, the branch's last code commit, after the soot-from-an-icon intro event got its own 5% roll: static gates pass; Node 1,451 of 1,451; full browser suite 896 of 896 at two workers; visual 9 of 9 with no reference change.
- Cleanup: Resolve after the owner approves the rendered result and it ships. The contract goes to `docs/validation/site-settings.md`; delete this ticket and its queue row.

## What the owner asked for

Owner's words (2026-12-21): "change the name of the cursor settings app to be site settings, and have it include a Reduce motion? setting with a Yes or No button, which has the device default selected. if the user has this on when the website is opened, a popup with the mouse icon from site settings and with the window title site settings should open and say "The settings on your device have reduce motion/animations enabled, which limits some of the interactive elements and animations on this website. This can be changed at any time in the Site Settings application." This should have 2 buttons, one says Disable Now which is glowing gold, and the other says Dismiss."

## Agents' choices where his words left a gap

The owner confirmed all of these on 2026-12-21 ("s1-s9 yes", to the list an agent gave him in chat).

- The notice opens only while the device's own setting is on, the site is reducing motion and the visitor has not dismissed the notice before. Dismiss is remembered, so it does not return on every visit. Its text speaks of the device, so it does not open for a visitor who turned the setting on in Site Settings on a device that has it off.
- "Disable Now" stores the answer No and turns the site's animations on at once. "Dismiss", the title-bar Close and Escape leave the setting alone.
- Until a visitor presses Yes or No, the setting follows the device, live. A press is remembered on that browser.
- Keyboard focus starts on Dismiss, so a visitor who needs reduced motion cannot turn it off with one stray key press. The gold glow stays on Disable Now and pulses as the site's other gold buttons do, including while motion is reduced.
- When the notice closes, keyboard focus goes to the Site Settings desktop icon where it is in view (from 1280 wide) and to Start otherwise. The taskbar is never scrolled for it.
- The notice is invisible to the random events: opening, closing or clicking it neither starts an event nor counts as the visitor's activity, and it does not hold an event back.
- The setting is the site's: Home, the entry page, the Modeling route and the Video Editor all follow it, as they already share the cursor choice. The notice opens on Home only.
- Internal names (`data-app="cursor"`, the `cursor-window` classes) stay; only what a visitor reads is renamed.

## Owner review gate

Nothing here is pushed to `main` until the owner has reviewed the rendered result. An agent's review, a passing test run and the release workflow's approval step are not that review.
