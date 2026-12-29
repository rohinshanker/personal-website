import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import { readHomeScript } from "./helpers/home-scripts.mjs";

const root = new URL("../", import.meta.url);

const readMainSource = () => readHomeScript("gameStats");

const extractSource = (source, startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Unable to extract ${startMarker}`);
  return source.slice(start, end);
};

const plainObject = (value) => JSON.parse(JSON.stringify(value));

test("backend configuration accepts only an HTTP endpoint with a canonical SHA-256 build", async () => {
  const source = await readMainSource();
  const configSource = extractSource(
    source,
    "const normalizeGameStatsBackendConfig =",
    "\n\nconst gameStatsBackend =",
  );
  const context = vm.createContext({ URL });
  vm.runInContext(
    `${configSource}\nglobalThis.normalizeForTest = normalizeGameStatsBackendConfig;`,
    context,
  );

  const validBuild = `sha256-${"a".repeat(64)}`;
  assert.deepEqual(
    plainObject(
      context.normalizeForTest({
        apiBaseUrl: " HTTPS://Stats.Example.Test:443/api/// ",
        buildVersion: ` ${validBuild} `,
      }),
    ),
    { apiBaseUrl: "https://stats.example.test/api", buildVersion: validBuild },
  );
  assert.deepEqual(
    plainObject(
      context.normalizeForTest({
        apiBaseUrl: " https://stats.example.test/// ",
        buildVersion: validBuild,
      }),
    ),
    { apiBaseUrl: "https://stats.example.test", buildVersion: validBuild },
  );

  for (const rawConfig of [
    null,
    {},
    { apiBaseUrl: "https://stats.example.test", buildVersion: "" },
    { apiBaseUrl: "https://stats.example.test", buildVersion: `sha256-${"a".repeat(63)}` },
    { apiBaseUrl: "https://stats.example.test", buildVersion: `sha256-${"A".repeat(64)}` },
    { apiBaseUrl: "https://stats.example.test", buildVersion: `sha1-${"a".repeat(64)}` },
    { apiBaseUrl: "ftp://stats.example.test", buildVersion: validBuild },
    { apiBaseUrl: "not a URL", buildVersion: validBuild },
    { apiBaseUrl: "https://user@stats.example.test", buildVersion: validBuild },
    { apiBaseUrl: "https://user:pass@stats.example.test", buildVersion: validBuild },
    { apiBaseUrl: "https://stats.example.test?region=global", buildVersion: validBuild },
    { apiBaseUrl: "https://stats.example.test#leaderboard", buildVersion: validBuild },
  ]) {
    assert.deepEqual(plainObject(context.normalizeForTest(rawConfig)), {
      apiBaseUrl: "",
      buildVersion: "",
    });
  }
});

const loadSessionHarness = async () => {
  const source = await readMainSource();
  const normalizerSource = extractSource(
    source,
    "const normalizeGameStatsSession =",
    "\n\nconst normalizeGameStatsSubmission =",
  );
  const sessionSource = extractSource(
    source,
    "const reportGameStatsSessionFailure =",
    "\n\nconst loadGameStatsProfile =",
  );
  const context = vm.createContext({});
  vm.runInContext(
    [
      "let gameStatsSessionSequence = 0;",
      "const gameStatsSessions = new Map();",
      "const GAME_STATS_SESSION_BUILD_RETRY_ATTEMPTS = 2;",
      "const GAME_STATS_SESSION_BUILD_RETRY_INTERVAL_MS = 1;",
      "class AbortController { constructor() { this.signal = { aborted: false }; } abort() { this.signal.aborted = true; } }",
      "const window = { setTimeout: (callback) => callback() };",
      "let configured = true;",
      "let behavior = { kind: 'success', status: 201, payload: null };",
      "const requests = [];",
      "const sessionSignals = [];",
      "const stateChanges = [];",
      "let gameStatsSyncState = 'initial';",
      "let gameStatsReleaseWaitCount = 0;",
      "let gameStatsBuildMismatchPending = false;",
      "let gameStatsBuildRefusalCount = 0;",
      "const setGameStatsSyncState = (state, { message = '' } = {}) => { if (gameStatsReleaseWaitCount > 0 && state !== 'release-waiting' && state !== 'build-mismatch') return; gameStatsSyncState = state; stateChanges.push({ state, message }); };",
      "const isGameStatsBackendConfigured = () => configured;",
      "const gameStatsBackend = { buildVersion: 'sha256-test' };",
      "const fetchGameStatsApi = async (path, options) => {",
      "  requests.push({ path, body: JSON.parse(options.body) });",
      "  sessionSignals.push(options.signal);",
      "  if (behavior.kind === 'network-error') throw new Error('offline');",
      "  if (behavior.kind === 'recover-after-mismatch' && behavior.failures > 0) {",
      "    behavior.failures -= 1;",
      "    return { kind: 'http-error', status: 409, payload: null };",
      "  }",
      "  return { ...behavior };",
      "};",
      "const readGameStatsApiJson = async (response) => {",
      "  if (response.kind === 'http-error') {",
      "    const error = new Error('request failed');",
      "    error.status = response.status;",
      "    throw error;",
      "  }",
      "  return response.payload;",
      "};",
      normalizerSource,
      sessionSource,
      "globalThis.startForTest = startGameStatsSession;",
      "globalThis.getForTest = getGameStatsSession;",
      "globalThis.setConfiguredForTest = (value) => { configured = value; };",
      "globalThis.setBehaviorForTest = (value) => { behavior = value; };",
      "globalThis.readRequestsForTest = () => requests.map((request) => ({ ...request }));",
      "globalThis.readSessionSignalsForTest = () => sessionSignals.map((signal) => Boolean(signal?.aborted));",
      "globalThis.readStateChangesForTest = () => stateChanges.map((change) => ({ ...change }));",
      "globalThis.readSessionEntriesForTest = () => [...gameStatsSessions.entries()].map(([game, entry]) => ({ game, configKey: entry.configKey, sessionKey: entry.sessionKey, result: entry.result }));",
      "globalThis.setNowForTest = (now) => { Date.now = () => now; };",
    ].join("\n"),
    context,
  );
  return context;
};

test("session creation returns a one-use session result without changing valid behavior", async () => {
  const context = await loadSessionHarness();
  const session = {
    id: "session-valid",
    token: "session-valid-token",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  context.setBehaviorForTest({ kind: "success", status: 201, payload: session });

  const key = context.startForTest("solitaire", {});
  assert.match(key, /^solitaire-/);
  assert.deepEqual(plainObject(await context.getForTest(key)), {
    session,
    status: 201,
  });
  assert.deepEqual(plainObject(await context.getForTest(key)), {
    session: null,
    status: 0,
  });
  assert.deepEqual(plainObject(context.readRequestsForTest()), [
    {
      path: "/sessions",
      body: { game: "solitaire", config: {}, buildVersion: "sha256-test" },
    },
  ]);
  assert.deepEqual(plainObject(context.readStateChangesForTest()), []);
});

test("same-config resets reuse one pending or resolved unexpired session", async () => {
  const context = await loadSessionHarness();
  const session = {
    id: "session-latest",
    token: "session-latest-token",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  context.setBehaviorForTest({ kind: "success", status: 201, payload: session });

  const firstKey = context.startForTest("solitaire", {});
  const secondKey = context.startForTest("solitaire", {});

  assert.equal(secondKey, firstKey);
  assert.deepEqual(plainObject(context.readSessionSignalsForTest()), [false]);
  assert.deepEqual(plainObject(await context.getForTest(firstKey)), {
    session,
    status: 201,
  });
  assert.deepEqual(plainObject(await context.getForTest(secondKey)), {
    session: null,
    status: 0,
  });
  assert.equal(context.readRequestsForTest().length, 1);
});

test("changed configs replace only an unclaimed request and different games stay independent", async () => {
  const context = await loadSessionHarness();
  const firstKey = context.startForTest("sudoku", { difficulty: " easy " });
  const reusedKey = context.startForTest("sudoku", { difficulty: "easy" });
  const changedKey = context.startForTest("sudoku", { difficulty: "hard" });
  const otherGameKey = context.startForTest("snake", { boardSize: "16" });

  assert.equal(reusedKey, firstKey);
  assert.notEqual(changedKey, firstKey);
  assert.match(otherGameKey, /^snake-/);
  assert.deepEqual(plainObject(context.readSessionSignalsForTest()), [true, false, false]);
  assert.deepEqual(
    plainObject(context.readRequestsForTest()).map(({ body }) => ({
      game: body.game,
      config: body.config,
    })),
    [
      { game: "sudoku", config: { difficulty: "easy" } },
      { game: "sudoku", config: { difficulty: "hard" } },
      { game: "snake", config: { boardSize: "16" } },
    ],
  );
});

test("resolved failure and expiry boundaries replace the reusable slot without growing it", async () => {
  const failedContext = await loadSessionHarness();
  failedContext.setBehaviorForTest({ kind: "network-error", status: 0, payload: null });
  const failedKey = failedContext.startForTest("solitaire", {});
  await new Promise((resolve) => setImmediate(resolve));
  const replacementKey = failedContext.startForTest("solitaire", {});
  assert.notEqual(replacementKey, failedKey);
  assert.equal(failedContext.readSessionEntriesForTest().length, 1);

  const expiredContext = await loadSessionHarness();
  const expiresAtMs = Date.now() + 60_000;
  expiredContext.setNowForTest(expiresAtMs - 10_000);
  expiredContext.setBehaviorForTest({
    kind: "success",
    status: 201,
    payload: {
      id: "session-short-lived",
      token: "session-short-lived-token",
      expiresAt: new Date(expiresAtMs).toISOString(),
    },
  });
  const expiringKey = expiredContext.startForTest("solitaire", {});
  await new Promise((resolve) => setImmediate(resolve));
  const [resolvedEntry] = plainObject(expiredContext.readSessionEntriesForTest());
  assert.equal(resolvedEntry.sessionKey, expiringKey);
  assert.equal(resolvedEntry.result.session.id, "session-short-lived");
  assert.equal(expiredContext.startForTest("solitaire", {}), expiringKey);
  expiredContext.setNowForTest(expiresAtMs);
  const afterExpiryKey = expiredContext.startForTest("solitaire", {});
  assert.notEqual(afterExpiryKey, expiringKey);
  assert.equal(expiredContext.readSessionEntriesForTest().length, 1);
});

test("session creation exhausts build retries before reporting an unavailable session", async () => {
  const cases = [
    {
      name: "build mismatch",
      behavior: { kind: "http-error", status: 409, payload: null },
      expectedResult: { session: null, status: 409 },
      expectedChanges: [
        { state: "release-waiting", message: "" },
        { state: "release-waiting", message: "" },
        { state: "build-mismatch", message: "" },
      ],
    },
    {
      name: "session rate limit",
      behavior: { kind: "http-error", status: 429, payload: null },
      expectedResult: { session: null, status: 429 },
      expectedChanges: [
        {
          state: "request-failed",
          message: "The verified game session request was rate limited. Try again later.",
        },
      ],
    },
    {
      name: "upstream rejection",
      behavior: { kind: "http-error", status: 503, payload: null },
      expectedResult: { session: null, status: 503 },
      expectedChanges: [
        {
          state: "request-failed",
          message:
            "The verified game session request failed (HTTP 503). Start a new game and try again.",
        },
      ],
    },
    {
      name: "network failure",
      behavior: { kind: "network-error", status: 0, payload: null },
      expectedResult: { session: null, status: 0 },
      expectedChanges: [
        {
          state: "request-failed",
          message: "The verified game session request failed. Start a new game and try again.",
        },
      ],
    },
    {
      name: "invalid success response",
      behavior: { kind: "success", status: 201, payload: {} },
      expectedResult: { session: null, status: 0, reason: "invalid-response" },
      expectedChanges: [
        {
          state: "request-failed",
          message:
            "The game server returned an invalid session response. Start a new game and try again.",
        },
      ],
    },
    {
      name: "session response missing its token",
      behavior: {
        kind: "success",
        status: 201,
        payload: {
          id: "session-missing-token",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      },
      expectedResult: { session: null, status: 0, reason: "invalid-response" },
      expectedChanges: [
        {
          state: "request-failed",
          message:
            "The game server returned an invalid session response. Start a new game and try again.",
        },
      ],
    },
    {
      name: "already-expired session response",
      behavior: {
        kind: "success",
        status: 201,
        payload: {
          id: "session-already-expired",
          token: "session-already-expired-token",
          expiresAt: new Date(0).toISOString(),
        },
      },
      expectedResult: { session: null, status: 0, reason: "invalid-response" },
      expectedChanges: [
        {
          state: "request-failed",
          message:
            "The game server returned an invalid session response. Start a new game and try again.",
        },
      ],
    },
  ];

  for (const sessionCase of cases) {
    const context = await loadSessionHarness();
    context.setBehaviorForTest(sessionCase.behavior);
    const result = await context.getForTest(context.startForTest("solitaire", {}));
    assert.deepEqual(plainObject(result), sessionCase.expectedResult, sessionCase.name);
    assert.deepEqual(
      plainObject(context.readStateChangesForTest()),
      sessionCase.expectedChanges,
      sessionCase.name,
    );
    if (sessionCase.behavior.status === 429) {
      assert.equal(
        context.readRequestsForTest().length,
        1,
        "A rate-limited session request must not retry immediately",
      );
    }
  }

  const unconfiguredContext = await loadSessionHarness();
  unconfiguredContext.setConfiguredForTest(false);
  const result = await unconfiguredContext.getForTest(
    unconfiguredContext.startForTest("solitaire", {}),
  );
  assert.deepEqual(plainObject(result), {
    session: null,
    status: 0,
    reason: "unconfigured",
  });
  assert.deepEqual(plainObject(unconfiguredContext.readRequestsForTest()), []);
  assert.deepEqual(plainObject(unconfiguredContext.readStateChangesForTest()), [
    { state: "unconfigured", message: "" },
  ]);
  assert.deepEqual(plainObject(await unconfiguredContext.getForTest("")), {
    session: null,
    status: 0,
  });
});

test("session creation recovers after a temporary build mismatch", async () => {
  const context = await loadSessionHarness();
  const session = {
    id: "session-after-release",
    token: "session-after-release-token",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  context.setBehaviorForTest({
    kind: "recover-after-mismatch",
    status: 201,
    payload: session,
    failures: 1,
  });

  const result = await context.getForTest(context.startForTest("solitaire", {}));
  assert.deepEqual(plainObject(result), { session, status: 201 });
  assert.deepEqual(plainObject(context.readRequestsForTest()), [
    {
      path: "/sessions",
      body: { game: "solitaire", config: {}, buildVersion: "sha256-test" },
    },
    {
      path: "/sessions",
      body: { game: "solitaire", config: {}, buildVersion: "sha256-test" },
    },
  ]);
  assert.deepEqual(plainObject(context.readStateChangesForTest()), [
    { state: "release-waiting", message: "" },
    { state: "ready", message: "" },
  ]);
});

test("submission queue rejects null sessions and persists valid sessions", async () => {
  const source = await readMainSource();
  const queueSource = extractSource(
    source,
    "const queueGameStatsSubmission =",
    "\n\nconst waitForGameStatsTrophyState =",
  );
  const context = vm.createContext({});
  vm.runInContext(
    [
      "const GAME_STATS_MAX_SYNC_QUEUE_LENGTH = 2;",
      "let gameStatsSubmissionQueue = [];",
      "let saveCalls = 0;",
      "let restoreCalls = 0;",
      "const droppedCounts = [];",
      "const saveGameStatsSubmissionQueue = () => { saveCalls += 1; };",
      "const recordGameStatsDroppedResults = (count) => { droppedCounts.push(count); };",
      "const restoreGameStatsPublicationRetryBudget = () => { restoreCalls += 1; };",
      queueSource,
      "globalThis.queueForTest = queueGameStatsSubmission;",
      "globalThis.readForTest = () => ({ queue: gameStatsSubmissionQueue, saveCalls, restoreCalls, droppedCounts });",
    ].join("\n"),
    context,
  );

  assert.equal(context.queueForTest({ id: "event-null" }, null), false);
  assert.deepEqual(plainObject(context.readForTest()), {
    queue: [],
    saveCalls: 0,
    restoreCalls: 0,
    droppedCounts: [],
  });

  for (const index of [1, 2, 3]) {
    assert.equal(context.queueForTest({ id: `event-${index}` }, { id: `session-${index}` }), true);
  }
  assert.deepEqual(plainObject(context.readForTest()), {
    queue: [
      { event: { id: "event-2" }, session: { id: "session-2" }, proofRejections: 0 },
      { event: { id: "event-3" }, session: { id: "session-3" }, proofRejections: 0 },
    ],
    saveCalls: 3,
    restoreCalls: 3,
    // Only the third push overflows the two-slot queue, and by exactly one.
    droppedCounts: [-1, 0, 1],
  });
});

test("stored queued submissions retain expired proofs for expiry classification", async () => {
  const source = await readMainSource();
  const normalizationSource = extractSource(
    source,
    "const normalizeGameStatsSession =",
    "\n\nconst loadGameStatsSubmissionQueue",
  );
  const context = vm.createContext({});
  vm.runInContext(
    [
      "const normalizeGameStatsEvent = (event) => event ? { ...event } : null;",
      normalizationSource,
      "globalThis.normalizeForTest = normalizeGameStatsSubmission;",
    ].join("\n"),
    context,
  );

  const expiredSubmission = context.normalizeForTest({
    event: { id: "event-expired-stored" },
    session: {
      id: "session-expired-stored",
      token: "session-expired-stored-token",
      expiresAt: new Date(0).toISOString(),
    },
  });
  assert.deepEqual(plainObject(expiredSubmission), {
    event: { id: "event-expired-stored" },
    session: {
      id: "session-expired-stored",
      token: "session-expired-stored-token",
      expiresAt: new Date(0).toISOString(),
    },
    proofRejections: 0,
  });
});

test("a build mismatch shows on settled states without blocking busy ones", async () => {
  const source = await readMainSource();
  const stateSource = extractSource(
    source,
    "const getGameStatsSyncStateDefinition =",
    "\n\nconst isGameStatsSyncBusy =",
  );
  const context = vm.createContext({});
  vm.runInContext(
    [
      "const GAME_STATS_SYNC_STATES = { ready: { message: 'ready' }, fetching: { message: 'fetching' }, 'build-mismatch': { message: 'reload' } };",
      "let gameStatsSyncState = 'ready';",
      "let gameStatsManualRefreshInProgress = false;",
      "let gameStatsExpiredResultNoticePending = false;",
      "let gameStatsLocalResultNotice = null;",
      "let gameStatsSyncMessage = '';",
      "let gameStatsReleaseWaitCount = 0;",
      "let gameStatsBuildMismatchPending = false;",
      "let gameStatsBuildRefusalCount = 0;",
      "let renderCalls = 0;",
      "const renderGameStatsWindows = () => { renderCalls += 1; };",
      stateSource,
      "globalThis.setForTest = setGameStatsSyncState;",
      "globalThis.setPendingForTest = (pending) => { gameStatsBuildMismatchPending = pending; };",
      "globalThis.readForTest = () => ({ gameStatsSyncState, gameStatsSyncMessage, renderCalls });",
    ].join("\n"),
    context,
  );

  context.setForTest("missing-state");
  assert.deepEqual(plainObject(context.readForTest()), {
    gameStatsSyncState: "ready",
    gameStatsSyncMessage: "",
    renderCalls: 0,
  });
  context.setPendingForTest(true);
  context.setForTest("build-mismatch");
  context.setForTest("fetching");
  assert.equal(context.readForTest().gameStatsSyncState, "fetching");
  context.setForTest("ready");
  assert.deepEqual(plainObject(context.readForTest()), {
    gameStatsSyncState: "build-mismatch",
    gameStatsSyncMessage: "reload",
    renderCalls: 3,
  });
  context.setForTest("ready", { message: "A specific notice" });
  assert.equal(context.readForTest().gameStatsSyncMessage, "A specific notice");
  context.setPendingForTest(false);
  context.setForTest("ready");
  assert.equal(context.readForTest().gameStatsSyncState, "ready");
});

test("local-only result feedback survives automatic reads and clears on manual refresh or new publication", async () => {
  const source = await readMainSource();
  const stateSource = extractSource(
    source,
    "const getGameStatsSyncStateDefinition =",
    "\n\nconst isGameStatsSyncBusy =",
  );
  const context = vm.createContext({});
  vm.runInContext(
    [
      "const GAME_STATS_SYNC_STATES = { ready: { message: 'ready' }, fetching: { message: 'fetching' }, publishing: { message: 'publishing' }, 'request-failed': { message: 'failed' }, 'session-expired': { message: 'expired' } };",
      "let gameStatsSyncState = 'session-expired';",
      "let gameStatsExpiredResultNoticePending = true;",
      "let gameStatsLocalResultNotice = null;",
      "let gameStatsSyncMessage = 'expired';",
      "let gameStatsReleaseWaitCount = 0;",
      "let gameStatsBuildMismatchPending = false;",
      "let gameStatsBuildRefusalCount = 0;",
      "let gameStatsManualRefreshInProgress = false;",
      "const renderGameStatsWindows = () => {};",
      stateSource,
      "globalThis.setForTest = setGameStatsSyncState;",
      "globalThis.setManualForTest = (manual) => { gameStatsManualRefreshInProgress = manual; };",
      "globalThis.readForTest = () => ({ gameStatsSyncState, gameStatsSyncMessage });",
    ].join("\n"),
    context,
  );

  context.setForTest("fetching");
  context.setForTest("ready");
  assert.deepEqual(plainObject(context.readForTest()), {
    gameStatsSyncState: "session-expired",
    gameStatsSyncMessage: "expired",
  });
  context.setForTest("request-failed");
  assert.equal(context.readForTest().gameStatsSyncState, "request-failed");
  context.setForTest("fetching");
  context.setForTest("ready");
  assert.deepEqual(plainObject(context.readForTest()), {
    gameStatsSyncState: "session-expired",
    gameStatsSyncMessage: "expired",
  });
  context.setManualForTest(true);
  context.setForTest("fetching");
  context.setForTest("ready");
  assert.deepEqual(plainObject(context.readForTest()), {
    gameStatsSyncState: "ready",
    gameStatsSyncMessage: "ready",
  });
  context.setManualForTest(false);
  context.setForTest("session-expired");
  context.setForTest("publishing");
  context.setForTest("ready");
  assert.equal(context.readForTest().gameStatsSyncState, "ready");
  for (const state of ["ready", "request-failed"]) {
    context.setForTest(state, { message: "Saved locally; publishing failed", localResult: true });
    context.setForTest("fetching");
    context.setForTest("ready");
    assert.deepEqual(plainObject(context.readForTest()), {
      gameStatsSyncState: state,
      gameStatsSyncMessage: "Saved locally; publishing failed",
    });
    context.setForTest("request-failed");
    context.setForTest("fetching");
    context.setForTest("ready");
    assert.equal(context.readForTest().gameStatsSyncMessage, "Saved locally; publishing failed");
    context.setManualForTest(true);
    context.setForTest("fetching");
    context.setForTest("ready");
    context.setManualForTest(false);
    assert.equal(context.readForTest().gameStatsSyncMessage, "ready");
    context.setForTest(state, { message: "Saved locally", localResult: true });
    context.setForTest("publishing");
    context.setForTest("ready");
    assert.equal(context.readForTest().gameStatsSyncMessage, "ready");
  }
});

test("local reset clears the expiry notice, reports over a build mismatch and keeps busy states", async () => {
  const source = await readMainSource();
  const stateSource = extractSource(
    source,
    "const getGameStatsSyncStateDefinition =",
    "\n\nconst isGameStatsSyncBusy =",
  );
  const resetSource = extractSource(
    source,
    "const resetGameProgressLocalData =",
    "\n\nconst renderGameStatsSyncStatus =",
  );
  for (const state of ["session-expired", "fetching", "auth-waiting", "build-mismatch"]) {
    const context = vm.createContext({});
    vm.runInContext(
      [
        "const GAME_STATS_SYNC_STATES = { ready: { message: 'ready' }, 'session-expired': { message: 'expired' }, 'build-mismatch': { message: 'mismatch' } };",
        `let gameStatsSyncState = ${JSON.stringify(state)};`,
        "let gameStatsExpiredResultNoticePending = true;",
        "let gameStatsLocalResultNotice = null;",
        "let gameStatsSyncMessage = '';",
        "let gameStatsReleaseWaitCount = 0;",
        `let gameStatsBuildMismatchPending = ${JSON.stringify(state === "build-mismatch")};`,
        "let gameStatsBuildRefusalCount = 0;",
        "let gameStatsManualRefreshInProgress = false;",
        `const gameStatsSyncPromise = ${state === "fetching" ? "{}" : "null"};`,
        "let gameStatsLocalResetGeneration = 0;",
        "const gameStatsDraftProfile = null;",
        "let gameStatsLocalState = { wins: 1 };",
        "const gameStatsLocalSources = [];",
        "const createEmptyGameStatsData = () => ({ wins: 0 });",
        "const saveGameStatsLocalState = () => {};",
        "const clearGameStatsProfile = () => {};",
        "const renderGameStatsWindows = () => {};",
        "let droppedClearCalls = 0;",
        "const clearGameStatsDroppedResults = () => { droppedClearCalls += 1; };",
        "const GAME_STATS_VERIFICATION_STORAGE_KEY = 'verifications';",
        "const removeStorage = () => true;",
        stateSource,
        resetSource,
        "globalThis.resetForTest = resetGameProgressLocalData;",
        "globalThis.readyForTest = () => setGameStatsSyncState('ready');",
        "globalThis.readForTest = () => ({ gameStatsSyncState, gameStatsSyncMessage, gameStatsExpiredResultNoticePending, gameStatsLocalState, gameStatsLocalResetGeneration, droppedClearCalls });",
      ].join("\n"),
      context,
    );
    context.resetForTest();
    const reset = plainObject(context.readForTest());
    assert.equal(reset.droppedClearCalls, 1);
    assert.equal(reset.gameStatsExpiredResultNoticePending, false);
    assert.deepEqual(reset.gameStatsLocalState, { wins: 0 });
    assert.equal(reset.gameStatsLocalResetGeneration, 1);
    const settled = ["session-expired", "build-mismatch"].includes(state);
    assert.equal(reset.gameStatsSyncState, settled ? "ready" : state);
    if (settled) {
      assert.equal(
        reset.gameStatsSyncMessage,
        "Local progress was reset. Published and queued leaderboard results remain available.",
      );
    }
    context.readyForTest();
    assert.equal(
      context.readForTest().gameStatsSyncState,
      state === "build-mismatch" ? state : "ready",
    );
  }
});

test("game-bound hooks own ensure, drop, and synchronous record reservation", async () => {
  const source = await readMainSource();
  const hookSource = extractSource(
    source,
    "const createGameStatsHooks =",
    "\n\nwindow.homeGameStats",
  );
  const context = vm.createContext({});
  vm.runInContext(
    [
      'const GAME_STATS_SUPPORTED_GAMES = ["minesweeper", "solitaire", "snake", "sudoku"];',
      'const state = { statsSession: "" };',
      "let currentState = state;",
      "const starts = [];",
      "const records = [];",
      "const startGameStatsSession = (game, config) => { const key = `${game}-session-${starts.length + 1}`; starts.push({ game, config, key }); return key; };",
      "const createGameStatsEvent = (payload) => ({ id: 'event-hook', ...payload });",
      "const recordGameStatsEvent = (event, sessionKey, options) => { records.push({ event, sessionKey, options, stateSession: state.statsSession }); return Promise.resolve('recorded'); };",
      hookSource,
      'globalThis.hooks = createGameStatsHooks("sudoku", state);',
      "globalThis.readForTest = () => ({ state, starts, records });",
      "globalThis.createInvalidForTest = () => createGameStatsHooks('unknown', state);",
      'globalThis.getterHooks = createGameStatsHooks("sudoku", () => currentState);',
      "globalThis.replaceStateForTest = () => { currentState = { statsSession: '' }; return currentState; };",
      "globalThis.readGetterStateForTest = () => ({ oldState: state, currentState });",
    ].join("\n"),
    context,
  );

  const firstKey = context.hooks.ensureSession({ difficulty: "easy" });
  assert.equal(context.hooks.ensureSession({ difficulty: "hard" }), firstKey);
  context.hooks.dropSession();
  const secondKey = context.hooks.ensureSession({ difficulty: "hard" });
  assert.notEqual(secondKey, firstKey);
  const recordPromise = context.hooks.recordEvent(
    { game: "snake", type: "win", difficulty: "hard" },
    { sudokuNoHintsSeconds: 99 },
  );
  const recorded = plainObject(context.readForTest());
  assert.equal(recorded.state.statsSession, "");
  assert.equal(recorded.records[0].stateSession, "");
  assert.equal(recorded.records[0].sessionKey, secondKey);
  assert.equal(recorded.records[0].event.game, "sudoku");
  assert.deepEqual(recorded.records[0].options, { sudokuNoHintsSeconds: 99 });
  assert.equal(await recordPromise, "recorded");
  assert.throws(() => context.createInvalidForTest(), /Unsupported game stats hook/);

  const getterFirstKey = context.getterHooks.ensureSession({ difficulty: "easy" });
  context.replaceStateForTest();
  const getterSecondKey = context.getterHooks.ensureSession({ difficulty: "hard" });
  assert.notEqual(getterSecondKey, getterFirstKey);
  context.getterHooks.dropSession();
  assert.deepEqual(plainObject(context.readGetterStateForTest()), {
    oldState: { statsSession: getterFirstKey },
    currentState: { statsSession: "" },
  });
});
