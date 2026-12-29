import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

const readConfig = (ci, env = {}) => {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    const { default: config } = await import("./playwright.config.mjs");
    const { retries, workers, fullyParallel, reporter, use, webServer } = config;
    process.stdout.write(
      JSON.stringify({ retries, workers, fullyParallel, reporter, trace: use.trace, webServer }),
    );
  `,
    ],
    {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, CI: ci ? "1" : "", ...env },
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

test("browser CI exposes failures immediately with bounded parallel workers and review artifacts", () => {
  const config = readConfig(true);
  assert.equal(config.retries, 0);
  assert.equal(config.workers, 2);
  assert.equal(config.fullyParallel, true);
  assert.deepEqual(config.reporter, [["github"], ["html", { open: "never" }]]);
});

test("local browser tests also run without retries", () => {
  const config = readConfig(false);
  assert.equal(config.retries, 0);
  assert.equal(config.fullyParallel, true);
  assert.equal(config.workers, undefined);
  assert.equal(config.reporter, "list");
});

test("a failed test keeps a trace that passing tests do not pay for", () => {
  for (const ci of [true, false]) {
    assert.deepEqual(readConfig(ci).trace, {
      mode: "retain-on-failure",
      snapshots: false,
      screenshots: false,
    });
  }
});

test("the suite starts its own Node test server and never adopts a running one", () => {
  const { webServer } = readConfig(false, { UI_TEST_PORT: "4231" });
  assert.equal(webServer.command, "node tests/ui/static-server.mjs");
  assert.equal(webServer.url, "http://127.0.0.1:4231/home.html");
  assert.equal(webServer.reuseExistingServer, false);
});
