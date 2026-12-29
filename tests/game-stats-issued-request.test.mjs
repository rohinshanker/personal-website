import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readHomeScript } from "./helpers/home-scripts.mjs";

const source = await readHomeScript("gameStats");
const start = source.indexOf("const requestIssuedGameStatsApi =");
const end = source.indexOf("\n\nconst createGameStatsHooks =", start);
assert.ok(start >= 0 && end > start);

const load = ({
  statuses = [200],
  configured = true,
  delay = 1,
  mismatchPending = false,
  onRequest = () => {},
} = {}) => {
  const requests = [];
  const changes = [];
  const context = vm.createContext({
    DOMException,
    window: { setTimeout, clearTimeout },
    isGameStatsBackendConfigured: () => configured,
    fetchGameStatsApi: async (path, options) => {
      requests.push({ path, options });
      onRequest(context);
      return { status: statuses[Math.min(requests.length - 1, statuses.length - 1)] };
    },
    readGameStatsApiJson: async (response) => {
      if (response.status !== 200)
        throw Object.assign(new Error("Request rejected"), { status: response.status });
      return { ok: true };
    },
    GAME_STATS_SESSION_BUILD_RETRY_ATTEMPTS: 2,
    GAME_STATS_SESSION_BUILD_RETRY_INTERVAL_MS: delay,
    trackChange: (state) => changes.push(state),
    acknowledgeGameStatsIssuance: () => changes.push("issued"),
    clearGameStatsBuildMismatch: () => changes.push("build-accepted"),
  });
  vm.runInContext(
    [
      "let gameStatsReleaseWaitCount = 0; let gameStatsSyncState = 'ready';",
      `let gameStatsBuildMismatchPending = ${mismatchPending};`,
      "globalThis.setMismatch = (pending) => { gameStatsBuildMismatchPending = pending; };",
      "const setGameStatsSyncState = (state) => { gameStatsSyncState = state; trackChange(state); };",
      source.slice(start, end),
      "globalThis.request = requestIssuedGameStatsApi;",
      "globalThis.waiters = () => gameStatsReleaseWaitCount;",
    ].join("\n"),
    context,
  );
  return { context, requests, changes };
};

test("verified issuance retries a release mismatch and clears its waiting state", async () => {
  const { context, requests, changes } = load({ statuses: [409, 409, 200] });
  assert.equal((await context.request("/sessions", { game: "sudoku" })).ok, true);
  assert.equal(requests.length, 3);
  assert.equal(context.waiters(), 0);
  assert.deepEqual(changes, ["release-waiting", "release-waiting", "issued", "ready"]);
});

test("prefetch conflicts do not retry or change the active game's sync status", async () => {
  const { context, requests, changes } = load({ statuses: [409, 200] });
  await assert.rejects(context.request("/sessions", {}, { prefetch: true }), { status: 409 });
  assert.equal(requests.length, 1);
  assert.equal("prefetch" in requests[0].options, false);
  assert.deepEqual(changes, []);
});

test("a reserved board's success is not acknowledged for the game in play", async () => {
  const { context, changes } = load();
  assert.equal((await context.request("/sessions", {}, { prefetch: true })).ok, true);
  assert.deepEqual(changes, []);
  assert.equal((await context.request("/sessions", {}, { prefetch: false })).ok, true);
  assert.deepEqual(changes, ["issued"]);
});

test("a board reserved during a build mismatch ends the mismatch and nothing else", async () => {
  const { context, changes } = load({ mismatchPending: true });
  assert.equal((await context.request("/sessions", {}, { prefetch: true })).ok, true);
  assert.deepEqual(changes, ["build-accepted"]);

  // A refusal that lands while the reservation is out is the newer answer.
  const raced = load({ onRequest: (page) => page.setMismatch(true) });
  assert.equal((await raced.context.request("/sessions", {}, { prefetch: true })).ok, true);
  assert.deepEqual(raced.changes, []);

  // Only a board request speaks for the build.
  const timing = load({ mismatchPending: true });
  assert.equal((await timing.context.request("/sessions/game-1/timing", {})).ok, true);
  assert.deepEqual(timing.changes, []);
});

test("retry exhaustion, other errors and non-issuance conflicts preserve the actual error", async () => {
  for (const [path, status, count] of [
    ["/sessions", 409, 3],
    ["/sessions", 429, 1],
    ["/sessions/game/restore", 409, 1],
  ]) {
    const { context, requests } = load({ statuses: [status] });
    await assert.rejects(context.request(path, {}), (error) => error.status === status);
    assert.equal(requests.length, count);
    assert.equal(context.waiters(), 0);
  }
  const { context, requests } = load({ configured: false });
  await assert.rejects(context.request("/sessions", {}), (error) => error.code === "unconfigured");
  assert.equal(requests.length, 0);
});

test("canceling a controlled-release wait stops retries and releases its shared waiter", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { context, requests } = load({ statuses: [409], delay: 10_000 });
  const controller = new AbortController();
  const pending = context.request("/sessions", {}, { signal: controller.signal });
  await new Promise(setImmediate);
  assert.equal(context.waiters(), 1);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(context.waiters(), 0);
  assert.equal(requests.length, 1);
  await assert.rejects(context.request("/sessions", {}, { signal: controller.signal }), {
    name: "AbortError",
  });
  assert.equal(requests.length, 1);
});
