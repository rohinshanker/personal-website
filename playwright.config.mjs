import { defineConfig } from "@playwright/test";

import { resolveUiTestBaseUrl, resolveUiTestOutputDir } from "./tests/ui/server-config.mjs";

const baseURL = resolveUiTestBaseUrl();

/** Pixel baselines are generated and compared in one pinned Linux container. */
const VISUAL_SPEC = /visual-baselines\.spec\.mjs$/;

export default defineConfig({
  testDir: "./tests/ui",
  outputDir: resolveUiTestOutputDir(),
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  // The architecture is part of the path: a run on another platform reports a
  // missing baseline instead of an unexplainable pixel diff.
  snapshotPathTemplate: `{testDir}/__screenshots__/{platform}-${process.arch}/{projectName}/{arg}{ext}`,
  use: {
    baseURL,
    headless: true,
    screenshot: "only-on-failure",
    // A failed test keeps its action log and console messages. DOM snapshots
    // and the filmstrip are left out because recording them for every passing
    // test doubles the suite's CPU time, and Playwright records the network
    // log only with snapshots; `--trace on` records all three when a failure
    // needs them.
    trace: { mode: "retain-on-failure", snapshots: false, screenshots: false },
  },
  projects: [
    {
      name: "ui",
      testIgnore: VISUAL_SPEC,
    },
    {
      name: "visual",
      testMatch: VISUAL_SPEC,
      use: {
        // Deterministic rendering inputs. The frozen clock lives in the spec so
        // each page controls when time is pinned.
        locale: "en-US",
        timezoneId: "UTC",
        reducedMotion: "reduce",
        colorScheme: "light",
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: {
    // Reads the same UI_TEST_PORT this file does.
    command: "node tests/ui/static-server.mjs",
    stderr: process.env.UI_TEST_SERVER_LOGS === "1" ? "pipe" : "ignore",
    stdout: "ignore",
    url: `${baseURL}/home.html`,
    // The suite always owns its server. A responding URL does not prove which
    // checkout is being served, so an occupied port is an error: give each
    // worktree its own UI_TEST_PORT.
    reuseExistingServer: false,
  },
});
