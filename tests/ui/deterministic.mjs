import { test as base, expect } from "@playwright/test";

import { routeProductionRandomEventPolicies } from "./helpers/random-event-debug.mjs";
import {
  assertNoRuntimeDiagnostics,
  collectRuntimeDiagnostics,
  hearViewportChanges,
  installDeterministicSudokuWorker,
  installGameStatsBackend,
  installHermeticNetwork,
  installSkyNameGenerator,
} from "./helpers/rendered-site.mjs";

export { expect };

/**
 * The single fixture every browser spec imports.
 *
 * It owns the hermetic boundary so no spec has to rebuild it: the browser
 * context can reach nothing but the configured test server, Game Stats is
 * offline, production forced-Start events are isolated, natural events are
 * paused unless a spec opts in with `test.use({ naturalRandomEvents: true })`,
 * and the Sudoku generator worker draws the same number every run. Each local
 * mock answers only for the test server's own file, and everything is
 * installed on the context rather than the page, so a popup the page opens is
 * held to the same rules.
 *
 * The pause also stops forced and debug events that arrive through a trigger,
 * and it makes any assertion that no event appeared pass by itself. A test
 * that asserts the scheduler stayed quiet for a reason of the site's own (a
 * gameplay lock, a cooldown, a reset reload, an Admin suppression) must opt in.
 *
 * It also enforces the result: the context is watched from before any page
 * navigates, and the test fails afterwards if any page in it — a popup's first
 * navigation included — logged a console error, threw, or had a request fail.
 * Collecting diagnostics without asserting on them lets a silent page error
 * pass, so the assertion lives here rather than in each spec. A spec that
 * intentionally provokes a failure consumes exactly the entries it expects
 * with `consumeDiagnostics`.
 *
 * A viewport change on the test's page returns only once the page has heard
 * it, so a spec may act straight after `page.setViewportSize`. A further page
 * that a spec opens itself is not covered.
 */
export const test = base.extend({
  motionNoticeDismissed: [true, { option: true }],
  naturalRandomEvents: [false, { option: true }],
  context: async ({ context, motionNoticeDismissed, naturalRandomEvents }, use) => {
    if (!naturalRandomEvents)
      await context.addInitScript(() => {
        let controller;
        const paused = Object.freeze({ shouldPauseNaturalEvents: () => true });
        Object.defineProperty(window, "rohinAdminControlsController", {
          configurable: true,
          // Admin Controls loads lazily. Pause before it loads, then let its
          // synchronous mount see an empty slot and install the real controller.
          get: () => controller ?? (window.rohinAdminControls ? undefined : paused),
          set: (value) => {
            controller =
              value &&
              Object.freeze({
                ...value,
                shouldPauseNaturalEvents: () => true,
              });
          },
        });
      });
    if (motionNoticeDismissed)
      await context.addInitScript(() => {
        try {
          localStorage.setItem("rohin-os-motion-notice-dismissed", "yes");
        } catch {}
      });
    // First, so every route registered after it — fixture or spec, context or
    // page — answers ahead of the block.
    await installHermeticNetwork(context);
    // The generator worker is a realm of its own, so it is pinned here rather
    // than by the page's init script.
    await installDeterministicSudokuWorker(context);
    await routeProductionRandomEventPolicies(context);
    await installGameStatsBackend(context);
    await installSkyNameGenerator(context);
    await use(context);
  },
  page: async ({ page }, use) => {
    hearViewportChanges(page);
    await use(page);
  },
  diagnostics: [
    async ({ context }, use) => {
      const diagnostics = collectRuntimeDiagnostics(context);
      await use(diagnostics);
      assertNoRuntimeDiagnostics(diagnostics);
    },
    { auto: true },
  ],
});
