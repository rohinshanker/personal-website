import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readHomeScript } from "./helpers/home-scripts.mjs";

const source = await readHomeScript("gameStats");

const extract = (startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Unable to extract ${startMarker}`);
  return source.slice(start, end);
};

const plain = (value) => JSON.parse(JSON.stringify(value));

const loadRequestAdapter = ({ statuses = [200], onLine = true } = {}) => {
  const requests = [];
  const context = vm.createContext({
    DOMException,
    window: { setTimeout, clearTimeout, navigator: { onLine } },
    isGameStatsBackendConfigured: () => true,
    fetchGameStatsApi: async (path, options) => {
      requests.push({ path, options });
      return { status: statuses[Math.min(requests.length - 1, statuses.length - 1)] };
    },
    readGameStatsApiJson: async (response) => {
      if (response.status !== 200)
        throw Object.assign(new Error("Request rejected"), { status: response.status });
      return { ok: true };
    },
    GAME_STATS_SESSION_BUILD_RETRY_ATTEMPTS: 2,
    GAME_STATS_SESSION_BUILD_RETRY_INTERVAL_MS: 1,
    acknowledgeGameStatsIssuance: () => {},
  });
  vm.runInContext(
    [
      "let gameStatsReleaseWaitCount = 0; let gameStatsSyncState = 'ready';",
      "const setGameStatsSyncState = (state) => { gameStatsSyncState = state; };",
      extract("const requestIssuedGameStatsApi =", "\n\nconst createGameStatsHooks ="),
      "globalThis.request = requestIssuedGameStatsApi;",
    ].join("\n"),
    context,
  );
  return { context, requests };
};

test("an offline browser fails a board start at once and keeps other requests", async () => {
  const offline = loadRequestAdapter({ onLine: false });
  await assert.rejects(offline.context.request("/sessions", {}), { code: "offline" });
  assert.equal(offline.requests.length, 0);
  assert.equal((await offline.context.request("/sessions/game-1/timing", {})).ok, true);
  assert.equal(offline.requests.length, 1);
});

test("each wait for a compatible build is bracketed for the start deadline", async () => {
  const { context, requests } = loadRequestAdapter({ statuses: [409, 409, 200] });
  const waits = [];
  const response = await context.request(
    "/sessions",
    { game: "minesweeper" },
    { signal: new AbortController().signal, onReleaseWait: (waiting) => waits.push(waiting) },
  );
  assert.equal(response.ok, true);
  assert.deepEqual(waits, [true, false, true, false]);
  assert.equal(requests.length, 3);
  for (const { options } of requests) assert.equal("onReleaseWait" in options, false);
});

const loadNoticeHarness = () => {
  const context = vm.createContext({});
  vm.runInContext(
    [
      extract(
        "const GAME_STATS_SYNC_STATES = Object.freeze({",
        "\n\nconst GAME_STATS_MEDAL_SOURCES",
      ),
      "let gameStatsSyncState = 'ready';",
      "let gameStatsManualRefreshInProgress = false;",
      "let gameStatsExpiredResultNoticePending = false;",
      "let gameStatsLocalResultNotice = null;",
      "let gameStatsSyncMessage = '';",
      "let gameStatsReleaseWaitCount = 0;",
      "let gameStatsBuildMismatchPending = false;",
      "const renderGameStatsWindows = () => {};",
      extract("const getGameStatsSyncStateDefinition =", "\n\nconst isGameStatsSyncBusy ="),
      extract(
        "const GAME_STATS_LOCAL_ONLY_GAME_MESSAGES =",
        "\n\nconst normalizeGameStatsSessionConfig =",
      ),
      "const sessionFailures = [];",
      "const reportGameStatsSessionFailure = (failure) => sessionFailures.push(failure);",
      "let reportFailure = null;",
      "const createGameSession = (options) => { reportFailure = options.reportFailure; return { issueGame: () => null }; };",
      "const gameStatsBackend = { buildVersion: 'sha256-test' };",
      "const isGameStatsBackendConfigured = () => true;",
      "const normalizeGameStatsSessionConfig = (game, config) => config;",
      "const requestIssuedGameStatsApi = () => null;",
      'const GAME_STATS_SUPPORTED_GAMES = ["minesweeper", "solitaire", "snake", "sudoku"];',
      extract("const createGameStatsHooks =", "\n\nwindow.homeGameStats"),
      "const hooks = createGameStatsHooks('minesweeper', { statsSession: '' });",
      "hooks.issueGame({ difficulty: 'beginner' });",
      "globalThis.fail = (error, details) => reportFailure(error, details);",
      "globalThis.issued = () => acknowledgeGameStatsIssuance();",
      "globalThis.set = (state, options) => setGameStatsSyncState(state, options);",
      "globalThis.read = () => ({ state: gameStatsSyncState, message: gameStatsSyncMessage, sessionFailures });",
    ].join("\n"),
    context,
  );
  return context;
};

test("a board that falls back says plainly that it is local-only", async () => {
  const context = loadNoticeHarness();
  const offline =
    "You're offline, so this game is local-only. Its result will be saved on this device but not published.";
  const unavailable =
    "The game server could not start a verified game, so this game is local-only. Its result will be saved on this device but not published.";

  context.fail({ code: "offline" }, { stage: "issue" });
  assert.deepEqual(plain(context.read()), {
    state: "ready",
    message: offline,
    sessionFailures: [],
  });
  // The notice survives an automatic refresh, as other local-only notices do.
  context.set("fetching");
  context.set("ready");
  assert.equal(context.read().message, offline);

  for (const error of [
    { code: "request-timeout" },
    { code: "", status: 503 },
    { code: "", status: 429 },
    { code: "invalid-response" },
  ]) {
    context.fail(error, { stage: "issue" });
    assert.equal(context.read().message, unavailable);
  }

  // The next verified board clears it.
  context.issued();
  assert.deepEqual(plain(context.read()), {
    state: "ready",
    message: "Global stats are up to date.",
    sessionFailures: [],
  });
  context.issued();
  assert.equal(context.read().message, "Global stats are up to date.");

  // Other notices, other stages and an unconfigured or mismatched build keep
  // their own reporting.
  context.set("ready", { message: "Saved locally", localResult: true });
  context.issued();
  assert.equal(context.read().message, "Saved locally");
  context.fail({ code: "", status: 503 }, { stage: "timing" });
  context.fail({ code: "unconfigured" }, { stage: "issue" });
  context.fail({ code: "", status: 409 }, { stage: "issue" });
  context.fail({ code: "session-expired", status: 409 }, { stage: "issue" });
  assert.deepEqual(plain(context.read().sessionFailures), [
    { reason: "request-failed", status: 503 },
    { reason: "unconfigured", status: 0 },
    { reason: "request-failed", status: 409 },
  ]);
  assert.equal(context.read().state, "session-expired");
});
