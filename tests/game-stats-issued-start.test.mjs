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

const loadRequestAdapter = ({ statuses = [200], onLine = true, mismatchPending = false } = {}) => {
  const requests = [];
  const acknowledgments = [];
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
    acknowledgeGameStatsIssuance: () => acknowledgments.push(true),
  });
  vm.runInContext(
    [
      "let gameStatsReleaseWaitCount = 0; let gameStatsSyncState = 'ready';",
      `let gameStatsBuildMismatchPending = ${mismatchPending};`,
      "let gameStatsBuildRefusalCount = 0;",
      "const setGameStatsSyncState = (state) => { gameStatsSyncState = state; };",
      extract("const requestIssuedGameStatsApi =", "\n\nconst createGameStatsHooks ="),
      "globalThis.request = requestIssuedGameStatsApi;",
    ].join("\n"),
    context,
  );
  return { context, requests, acknowledgments };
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
      "let gameStatsBuildRefusalCount = 0;",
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
  context.fail({ code: "build-mismatch", status: 409 }, { stage: "issue" });
  context.fail({ code: "session-expired", status: 409 }, { stage: "issue" });
  assert.deepEqual(plain(context.read().sessionFailures), [
    { reason: "request-failed", status: 503 },
    { reason: "unconfigured", status: 0 },
    { reason: "build-mismatch", status: 409 },
  ]);
  assert.equal(context.read().state, "session-expired");
});

const loadFailureHarness = () => {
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
      "let gameStatsBuildRefusalCount = 0;",
      "const renderGameStatsWindows = () => {};",
      extract("const getGameStatsSyncStateDefinition =", "\n\nconst isGameStatsSyncBusy ="),
      extract(
        "const reportGameStatsSessionFailure =",
        "\n\nconst normalizeGameStatsSessionConfig =",
      ),
      "globalThis.report = (failure, options) => reportGameStatsSessionFailure(failure, options);",
      "globalThis.issued = () => acknowledgeGameStatsIssuance();",
      "globalThis.reservationUsed = () => clearGameStatsLocalOnlyGameNotice();",
      "globalThis.buildAccepted = () => clearGameStatsBuildMismatch();",
      "globalThis.refusals = () => gameStatsBuildRefusalCount;",
      "globalThis.set = (state, options) => setGameStatsSyncState(state, options);",
      "globalThis.read = () => ({ state: gameStatsSyncState, message: gameStatsSyncMessage, pending: gameStatsBuildMismatchPending });",
    ].join("\n"),
    context,
  );
  return context;
};

test("only an issuance 409 is a build mismatch, and it clears when a board is issued", async () => {
  const context = loadFailureHarness();
  const mismatch =
    "This page and the game server are on different versions, so new games are local-only. This clears when the update finishes; reloading the page can also fix it.";
  const conflict =
    "The game server no longer agrees with this game's record, so this game is local-only. Its result will be saved on this device but not published.";

  for (const reason of ["request-failed", "invalid-timing"]) {
    context.report({ status: 409, reason });
    assert.deepEqual(plain(context.read()), { state: "ready", message: conflict, pending: false });
  }
  // A game's own conflict is not a build refusal.
  assert.equal(context.refusals(), 0);
  // A conflict is this game's: publishing goes on, and the next issued board
  // clears its notice.
  context.set("publishing");
  assert.equal(context.read().state, "publishing");
  context.report({ status: 409, reason: "request-failed" });
  context.issued();
  assert.deepEqual(plain(context.read()), {
    state: "ready",
    message: "Global stats are up to date.",
    pending: false,
  });

  for (const reason of ["build-mismatch", ""]) {
    const fresh = loadFailureHarness();
    fresh.report({ status: 409, reason });
    assert.deepEqual(plain(fresh.read()), {
      state: "build-mismatch",
      message: mismatch,
      pending: true,
    });
    // Each recorded refusal is counted, so an older answer can be told from a newer one.
    assert.equal(fresh.refusals(), 1);
    fresh.report({ status: 409, reason });
    assert.equal(fresh.refusals(), 2);
    fresh.set("publishing");
    assert.equal(fresh.read().state, "publishing");
    fresh.set("ready");
    assert.equal(fresh.read().state, "build-mismatch");
    fresh.issued();
    assert.deepEqual(plain(fresh.read()), {
      state: "ready",
      message: "Global stats are up to date.",
      pending: false,
    });
  }

  // Clearing while a busy state shows leaves that state alone.
  const busy = loadFailureHarness();
  busy.report({ status: 409, reason: "build-mismatch" });
  busy.set("fetching");
  busy.issued();
  assert.deepEqual(plain(busy.read()), {
    state: "fetching",
    message: "Fetching latest stats...",
    pending: false,
  });
});

test("an issuance 409 is named, and once a mismatch outlasted the wait it is not waited again", async () => {
  const exhausted = loadRequestAdapter({ statuses: [409] });
  await assert.rejects(exhausted.context.request("/sessions", {}), {
    status: 409,
    code: "build-mismatch",
  });
  assert.equal(exhausted.requests.length, 3);
  await assert.rejects(exhausted.context.request("/sessions/game-1/finish", {}), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, undefined);
    return true;
  });

  const flagged = loadRequestAdapter({ statuses: [409], mismatchPending: true });
  await assert.rejects(flagged.context.request("/sessions", {}), { code: "build-mismatch" });
  assert.equal(flagged.requests.length, 1);

  const recovered = loadRequestAdapter({ statuses: [200], mismatchPending: true });
  assert.equal((await recovered.context.request("/sessions", {})).ok, true);
  assert.equal(recovered.acknowledgments.length, 1);
  await recovered.context.request("/sessions/game-1/timing", {});
  assert.equal(recovered.acknowledgments.length, 1);
});

test("a build mismatch no longer stops publishing or refreshing", async () => {
  const context = vm.createContext({});
  vm.runInContext(
    [
      "let gameStatsSyncState = 'build-mismatch';",
      "let gameStatsSyncPromise = null;",
      "let gameStatsSyncRequested = false;",
      "let gameStatsSyncInProgress = false;",
      "let gameStatsManualRefreshInProgress = false;",
      "let passes = 0;",
      "const isGameStatsBackendConfigured = () => true;",
      "const setGameStatsSyncState = () => {};",
      "const renderGameStatsWindows = () => {};",
      "const runGameStatsSyncPass = async () => { passes += 1; };",
      extract("const syncQueuedGameStats =", "\n\nconst gameStatsCanonicalMetricGroups ="),
      "globalThis.sync = syncQueuedGameStats;",
      "globalThis.passes = () => passes;",
    ].join("\n"),
    context,
  );
  assert.equal(await context.sync(), true);
  assert.equal(context.passes(), 1);
});

test("a reserved board put on the table clears the last game's notice, not a build mismatch", async () => {
  const mismatch =
    "This page and the game server are on different versions, so new games are local-only. This clears when the update finishes; reloading the page can also fix it.";

  // The game before went local-only; the reserved board that replaces it is verified.
  const context = loadFailureHarness();
  context.report({ status: 409, reason: "request-failed" });
  context.reservationUsed();
  assert.deepEqual(plain(context.read()), {
    state: "ready",
    message: "Global stats are up to date.",
    pending: false,
  });

  // A reserved board was issued earlier, so it does not show that the Worker
  // accepts this page's build now.
  const stale = loadFailureHarness();
  stale.report({ status: 409, reason: "build-mismatch" });
  stale.reservationUsed();
  assert.deepEqual(plain(stale.read()), {
    state: "build-mismatch",
    message: mismatch,
    pending: true,
  });

  // Both at once: the game's notice goes and the mismatch shows again.
  stale.report({ status: 409, reason: "request-failed" });
  assert.equal(stale.read().state, "ready");
  stale.reservationUsed();
  assert.deepEqual(plain(stale.read()), {
    state: "build-mismatch",
    message: mismatch,
    pending: true,
  });

  // Any other notice is not this function's to clear.
  context.set("ready", { message: "Saved locally", localResult: true });
  context.reservationUsed();
  assert.equal(context.read().message, "Saved locally");
});

test("a board reserved once the Worker accepts the build again ends the mismatch, not a game's notice", async () => {
  const conflict =
    "The game server no longer agrees with this game's record, so this game is local-only. Its result will be saved on this device but not published.";

  const context = loadFailureHarness();
  context.report({ status: 409, reason: "build-mismatch" });
  context.buildAccepted();
  assert.deepEqual(plain(context.read()), {
    state: "ready",
    message: "Global stats are up to date.",
    pending: false,
  });

  // The game on the table is still local-only, and its notice says so.
  context.report({ status: 409, reason: "build-mismatch" });
  context.report({ status: 409, reason: "request-failed" });
  context.buildAccepted();
  assert.deepEqual(plain(context.read()), { state: "ready", message: conflict, pending: false });

  // With no mismatch showing there is nothing to end.
  const idle = loadFailureHarness();
  idle.set("fetching");
  idle.buildAccepted();
  assert.deepEqual(plain(idle.read()), {
    state: "fetching",
    message: "Fetching latest stats...",
    pending: false,
  });
});
