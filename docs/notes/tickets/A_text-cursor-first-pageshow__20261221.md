# A_text-cursor-first-pageshow__20261221 — Active

- Scope: The text cursor is lost when the pointer rests on text while a page finishes loading, on every page that loads `scripts/home/text-selection-cursor.js` (Home, Modeling, the Video Editor).
- Status: active
- Opened: 2026-12-21
- Updated: 2026-12-29
- Current State: Fixed in `b2d9668d`: `pageshow` clears the pointer state only when `event.persisted` is true, so a pointer resting on text through `load` keeps the text cursor, and a page restored from the back-forward cache still starts clean. On `main` in the same push as this line, merged through `release/bundle-1229` (see `A_release-bundle__20261229.md`); it deploys when the owner approves that push's release run. He asked on 2026-12-21 for a ticket, on 2026-12-27 for the fix and on 2026-12-29 for the push.
- Verification: `tests/custom-cursor-selection.test.mjs` 7 of 7. Three browser tests, for Home, Modeling and the Video Editor, hold a resource so the pointer rests on text through `load`, expect the text cursor, then expect a persisted `pageshow` to clear it; they pass in the full browser suite's 973 of 973 on the integrated tree. The browser tests that waited for `load` before their first pointer move no longer do. Chromium reloaded these pages instead of restoring them from the back-forward cache, so the persisted case is a simulated event, not a real restore. A writer agent (W4, Codex) built it and the coordinator read the change; it had no separate reviewer.
- Cleanup: After the push deploys, delete this ticket and its queue row. The rule is already in `docs/validation/custom-cursors.md` and `docs/validation/site-quality-gates.md`.

Agent-written; the owner has read a one-line summary in chat, not this file.

## Cause

Before the fix, `clearPointerCursorState` ran on every `pageshow`. It cancelled the pending hit test, forgot the pointer position and removed the hover class. A page's first `pageshow` follows `load`, so a pointer that moved onto text before `load` and then stayed still kept the default cursor until it moved again. The clearing was there for a page restored from the back-forward cache, where the remembered position is stale; that case still clears.
