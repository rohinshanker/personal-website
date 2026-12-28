# A_text-cursor-first-pageshow__20261221 — Active

- Scope: The text cursor is lost when the pointer rests on text while a page finishes loading, on every page that loads `scripts/home/text-selection-cursor.js` (Home, Modeling, the Video Editor).
- Status: active
- Opened: 2026-12-21
- Updated: 2026-12-27
- Current State: In progress. The owner asked on 2026-12-21 for a ticket for future implementation ("t2 can have a ticket opened for future implementation") and on 2026-12-27 for the fix and a commit ("use this session as a coordinator to complete the minesweeper ticket + text cursor fix, commit those when they are done"). A writer agent builds it on local branch `agent/audit-text-cursor`, cut from `agent/leaderboard-audit-and-cursor`. Nothing is pushed.
- Verification: None yet. The cause was reproduced on 2026-12-21 while repairing `tests/ui/video-editor.spec.mjs`: with the editor's cursor images delayed by 100 ms or more, 30 of 30 runs lost the text cursor on a resting pointer.
- Cleanup: Resolve when the fix ships. Add the rule to `docs/validation/custom-cursors.md`, then delete this ticket and its queue row.

Agent-written; the owner has read a one-line summary in chat, not this file.

## Cause

`clearPointerCursorState` runs on every `pageshow`. It cancels the pending hit test, forgets the pointer position and removes the hover class. A page's first `pageshow` follows `load`, so a pointer that moved onto text before `load` and then stays still keeps the default cursor until it moves again. The clearing is there for a page restored from the back-forward cache, where the remembered position is stale.

## Intended change

Clear on `pageshow` only when `event.persisted` is true. A browser test moves the pointer onto text before `load`, holds it, and expects the text cursor after `load`; a second restores a page from the back-forward cache and expects the state cleared. `tests/custom-cursor-selection.test.mjs` already lists `pageshow` among the clearing events and needs the same distinction. The browser tests that wait for `load` before their first pointer move (`docs/validation/site-quality-gates.md`) can then drop that wait.
