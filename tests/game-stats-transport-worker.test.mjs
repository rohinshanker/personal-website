/**
 * The browser's session controller, issued-request adapter and stored
 * verifications against the Worker's real routes and a real database. Each
 * page is its own realm loading the classic scripts, and every request reaches
 * the Worker as the exact body text the adapter sent, because the Worker binds
 * a finish job to that text.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import { handleRequest } from "../workers/game-stats/src/router.mjs";
import { readHomeScript } from "./helpers/home-scripts.mjs";
import { settledTurn } from "./helpers/settled-turn.mjs";
import { applyGameStatsMigrations, SqliteD1Database } from "./helpers/sqlite-d1.mjs";

const migrationPaths = [
  "0001_create_game_stats.sql",
  "0002_add_game_stat_security.sql",
  "0003_add_sudoku_puzzle_identity.sql",
  "0004_optimize_stats_aggregation.sql",
  "0005_add_verified_game_results.sql",
  "0006_add_social_post_reactions.sql",
  "0007_add_social_profiles.sql",
].map((name) => new URL(`../workers/game-stats/migrations/${name}`, import.meta.url).pathname);

const origin = "https://rohin.shanker.me";
const buildVersion = `sha256-${"a".repeat(64)}`;
const STORAGE_KEY = "personalSiteGameStatsVerificationsV1";
const profile = {
  id: "player-transport-0001",
  name: "Tesori",
  icon: "assets/app-icons/ico/user_card.ico",
};
const advance = Object.freeze({ op: "advance", amount: 1 });

const scriptSource = (name) =>
  readFile(new URL(`../scripts/home/games/${name}`, import.meta.url), "utf8");
const [rulesSource, sessionSource, gameStatsSource, utilSource] = await Promise.all([
  scriptSource("rules.js"),
  scriptSource("session.js"),
  readHomeScript("gameStats"),
  readHomeScript("util"),
]);

const extract = (text, startMarker, endMarker) => {
  const start = text.indexOf(startMarker);
  const end = text.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Unable to extract ${startMarker}`);
  return text.slice(start, end);
};

// Two advances win the board: what is under test is transport, not the rules.
const minesweeperEngine = {
  generate(config, { firstCell, budget }) {
    budget.spend();
    return { game: "minesweeper", config, firstCell: firstCell ?? null, progress: 0 };
  },
  initial: (raw) => structuredClone(raw),
  transition(state, input, budget) {
    budget.spend();
    if (input.op !== "advance" || input.amount !== 1) throw new Error("illegal fixture action");
    state.progress += 1;
    return state;
  },
  result: (state) => ({ terminal: state.progress === 2, won: state.progress === 2, moves: 2 }),
};

/**
 * The Worker over one database. `fault(path, attempt)` may answer "hang" (the
 * Worker receives the request, the page never hears back) or "truncate" (the
 * Worker answers, the body stream fails in transit).
 */
const createServer = (t) => {
  const database = new SqliteD1Database();
  applyGameStatsMigrations(database, migrationPaths);
  t.after(() => database.close());
  const env = {
    personal_site_game_stats: database,
    ALLOWED_ORIGIN: origin,
    EVENT_SIGNING_SECRET: "test-transport-signing-secret",
    IP_HASH_SECRET: "test-transport-ip-secret",
    GAME_BUILD_VERSION: buildVersion,
  };
  let now = Date.now();
  let id = 0;
  const verification = {
    gameEngines: { minesweeper: minesweeperEngine },
    generateIssuedInitial: (_game, config) =>
      minesweeperEngine.generate(config, { firstCell: 0, budget: { spend() {} } }),
    now: () => now,
    randomUUID: () => `transport-${String(++id).padStart(4, "0")}`,
  };
  const log = [];
  const server = {
    log,
    database,
    fault: null,
    advance: (milliseconds) => {
      now += milliseconds;
    },
    /** Called from a page's realm with the adapter's exact body text. */
    async dispatch(path, bodyText) {
      const originalNow = Date.now;
      Date.now = () => now;
      let response;
      try {
        response = await handleRequest(
          new Request(`https://stats.example.test${path}`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: origin,
              "CF-Connecting-IP": "203.0.113.90",
            },
            body: bodyText,
          }),
          env,
          undefined,
          { verification },
        );
      } finally {
        Date.now = originalNow;
      }
      const text = await response.text();
      log.push({ path, bodyText, status: response.status });
      const fault = server.fault?.(path, log.filter((entry) => entry.path === path).length);
      if (fault === "hang") return new Promise(() => {});
      return { status: response.status, text, truncated: fault === "truncate" };
    },
  };
  return server;
};

/** One page: the classic scripts in their own realm, with Game Stats' adapter and store. */
const openPage = (server, storedText = null) => {
  const values = new Map(storedText ? [[STORAGE_KEY, storedText]] : []);
  const context = vm.createContext({
    TextEncoder,
    crypto: globalThis.crypto,
    performance,
    DOMException,
    AbortController,
    setTimeout,
    clearTimeout,
    dispatch: (path, text) => server.dispatch(path, text),
    localStorage: {
      getItem: (key) => (values.has(key) ? values.get(key) : null),
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key),
    },
  });
  context.window = context;
  context.window.navigator = { onLine: true };
  vm.runInContext(rulesSource, context, { filename: "rules.js" });
  vm.runInContext(sessionSource, context, { filename: "session.js" });
  vm.runInContext(
    [
      "const { createGameSession, finishIssuedGame, isTransientRequestFailure } = window.homeGameSession;",
      // A response whose body can fail in transit, as fetch's can.
      "const fetchGameStatsApi = async (path, options) => { const answer = await dispatch(path, options.body); return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => { if (answer.truncated) throw new TypeError('Connection terminated while receiving body'); return JSON.parse(answer.text); } }; };",
      "const isGameStatsBackendConfigured = () => true;",
      "const acknowledgeGameStatsIssuance = () => {};",
      "let gameStatsReleaseWaitCount = 0; let gameStatsSyncState = 'ready'; let gameStatsBuildMismatchPending = false; let gameStatsBuildRefusalCount = 0;",
      "const GAME_STATS_SESSION_BUILD_RETRY_ATTEMPTS = 0; const GAME_STATS_SESSION_BUILD_RETRY_INTERVAL_MS = 1;",
      "const states = []; const setGameStatsSyncState = (state, details = {}) => states.push({ state, ...details });",
      extract(
        gameStatsSource,
        "const readGameStatsApiJson =",
        "\n\nlet gameStatsSessionSequence =",
      ),
      extract(
        gameStatsSource,
        "const requestIssuedGameStatsApi =",
        "\n\nconst createGameStatsHooks =",
      ),
      extract(utilSource, "const resolveStorage =", "\n\nconst bannerAnimationCleanups ="),
      extract(
        gameStatsSource,
        "const GAME_STATS_VERIFICATION_STORAGE_KEY =",
        "\n\n// A transiently failed",
      ),
      "const normalizeGameStatsEvent = (value) => value && typeof value === 'object' && value.id ? { ...value } : null;",
      "const isGameStatsSessionExpired = (session) => Date.parse(session.expiresAt) <= Date.now();",
      "let gameStatsLocalResetGeneration = 0;",
      "const gameStatsSubmissionQueue = []; let syncs = 0;",
      "const queueGameStatsSubmission = (event, session, completion) => gameStatsSubmissionQueue.push({ event, session, completion });",
      "const syncQueuedGameStats = () => { syncs += 1; };",
      "const recordGameStatsEvent = () => { throw new Error('Only saved results resume here'); };",
      extract(
        gameStatsSource,
        "const gameStatsActiveVerificationIds = new Set();",
        "\n\nconst isGameStatsBackendConfigured =",
      ),
      extract(
        gameStatsSource,
        "const GAME_STATS_INTERRUPTED_RESULT_MESSAGES =",
        "\n\n// After every definition it uses",
      ),
      "const state = { statsSession: '' }; const failures = [];",
      "globalThis.session = createGameSession({ game: 'minesweeper', getState: () => state, buildVersion: " +
        JSON.stringify(buildVersion) +
        ", request: requestIssuedGameStatsApi, reportFailure: (error, details) => failures.push([error.message, details.stage]) });",
      "globalThis.store = { rememberGameStatsVerification, updateGameStatsVerification, resumeGameStatsVerifications };",
      "globalThis.read = () => JSON.parse(JSON.stringify({ queue: gameStatsSubmissionQueue, states, syncs, failures }));",
    ].join("\n"),
    context,
    { filename: "game-stats.js" },
  );
  const parse = vm.runInContext("(text) => JSON.parse(text)", context);
  return {
    context,
    /** Copies a value into this page's realm, as the page would have built it. */
    own: (value) => parse(JSON.stringify(value)),
    read: () => JSON.parse(JSON.stringify(context.read())),
    storedText: () => values.get(STORAGE_KEY) ?? null,
  };
};

/** Plays the fixture board to a win on a page and starts its finish. */
const winOnPage = async (server, page, eventId) => {
  const { session, store } = page.context;
  await session.issueGame(page.own({ difficulty: "beginner" }), page.own({ firstCell: 0 }));
  await session.resumeGame();
  session.recordInput(page.own(advance));
  session.recordInput(page.own(advance));
  server.advance(5000);
  const claim = session.claimCompletion();
  const event = {
    id: eventId,
    game: "minesweeper",
    type: "win",
    occurredAt: new Date().toISOString(),
    difficulty: "beginner",
    metric: 5,
    metricKind: "seconds",
    profile,
  };
  store.rememberGameStatsVerification(
    page.own({ event, expiresAt: claim.descriptor.expiresAt, localSaved: false }),
  );
  const finishing = claim.finish(eventId, {
    onRequest: (finish) => store.updateGameStatsVerification(eventId, { finish }),
    onAcknowledged: () =>
      store.updateGameStatsVerification(eventId, page.own({ acknowledged: true })),
  });
  // As the recorder does once the result is saved on this device.
  store.updateGameStatsVerification(eventId, page.own({ localSaved: true }));
  return { event, finishing };
};

const settle = async (condition) => {
  for (let turn = 0; turn < 200 && !condition(); turn += 1) {
    await settledTurn();
  }
  assert.ok(condition(), "the page did not reach the expected request");
};

/** Reverses every object's keys, as another writer of the same JSON might. */
const reorderKeys = (value) =>
  Array.isArray(value)
    ? value.map(reorderKeys)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .reverse()
            .map(([key, entry]) => [key, reorderKeys(entry)]),
        )
      : value;

const publish = async (server, submission) => {
  const response = await server.dispatch(
    "/events",
    JSON.stringify({
      event: { ...submission.event, profile },
      completion: { id: submission.completion.id, token: submission.completion.token },
    }),
  );
  return { status: response.status, ...JSON.parse(response.text) };
};

test("a finish the Worker received before the page closed resumes from storage as the same job", async (t) => {
  const server = createServer(t);
  const first = openPage(server);
  // The Worker receives the finish and starts its job; the page never hears back.
  server.fault = (path, attempt) => (path.endsWith("/finish") && attempt === 1 ? "hang" : null);
  const { event } = await winOnPage(server, first, "event-transport-resume-0001");
  await settle(() => server.log.some(({ path }) => path.endsWith("/finish")));

  // The stored record survives a JSON round trip, even with its keys reordered.
  const [record] = JSON.parse(first.storedText());
  assert.equal(record.localSaved, true);
  assert.equal(record.acknowledged, false);
  const next = openPage(server, JSON.stringify([reorderKeys(record)]));
  server.fault = null;
  await next.context.store.resumeGameStatsVerifications();

  const finishes = server.log.filter(({ path }) => path.endsWith("/finish"));
  assert.deepEqual(
    finishes.map(({ status }) => status),
    [202, 202],
  );
  assert.equal(finishes[1].bodyText, finishes[0].bodyText);
  const { queue, states, syncs } = next.read();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].event.id, event.id);
  assert.equal(queue[0].event.metric, 5);
  assert.deepEqual(states, [{ state: "publishing" }]);
  assert.equal(syncs, 1);
  assert.equal(next.storedText(), null);
  const jobs = await server.database
    .prepare("SELECT COUNT(*) AS count FROM verified_completion_jobs")
    .first();
  assert.equal(jobs.count, 1);

  assert.equal((await publish(server, queue[0])).applied, true);
  assert.equal((await publish(server, queue[0])).applied, false);
});

test("a success whose body is lost in transit is retried as the same request", async (t) => {
  // The finish: committed, its answer lost, then retried into the same job.
  const server = createServer(t);
  const page = openPage(server);
  server.fault = (path, attempt) => (path.endsWith("/finish") && attempt === 1 ? "truncate" : null);
  const { event, finishing } = await winOnPage(server, page, "event-transport-truncated-0001");
  const completion = await finishing;
  assert.equal(completion.event.id, event.id);
  const finishes = server.log.filter(({ path }) => path.endsWith("/finish"));
  assert.equal(finishes.length, 2);
  assert.equal(finishes[1].bodyText, finishes[0].bodyText);
  // The retry's answer was read, so the stored record knows the time froze.
  assert.equal(JSON.parse(page.storedText())[0].acknowledged, true);

  // The first resume: committed, its answer lost, then acknowledged by the retry.
  const timingServer = createServer(t);
  const timingPage = openPage(timingServer);
  timingServer.fault = (path, attempt) =>
    path.endsWith("/timing") && attempt === 1 ? "truncate" : null;
  await timingPage.context.session.issueGame(
    timingPage.own({ difficulty: "beginner" }),
    timingPage.own({ firstCell: 0 }),
  );
  const timing = await timingPage.context.session.resumeGame();
  assert.equal(timing?.phase, "running");
  const timings = timingServer.log.filter(({ path }) => path.endsWith("/timing"));
  assert.deepEqual(
    timings.map(({ status }) => status),
    [200, 200],
  );
  assert.deepEqual(timingPage.read().failures, []);
});

test("a finish first answered on return stays late across another reload", async (t) => {
  const server = createServer(t);
  const deliver = server.dispatch;
  // The page closes before its finish reaches the Worker.
  let finishSent = false;
  server.dispatch = (path, bodyText) => {
    if (!path.endsWith("/finish")) return deliver(path, bodyText);
    finishSent = true;
    return new Promise(() => {});
  };
  const first = openPage(server);
  await winOnPage(server, first, "event-transport-late-0001");
  await settle(() => finishSent);
  server.dispatch = deliver;

  // Ten minutes on, a page resumes it: the Worker freezes the finish time now
  // and answers, then the page closes during the continuation.
  server.advance(600_000);
  server.fault = (path, attempt) => (path.endsWith("/continue") && attempt === 1 ? "hang" : null);
  const second = openPage(server, first.storedText());
  void second.context.store.resumeGameStatsVerifications();
  await settle(() => server.log.some(({ path }) => path.endsWith("/continue")));
  assert.equal(JSON.parse(second.storedText())[0].acknowledged, false);

  const third = openPage(server, second.storedText());
  server.fault = null;
  await third.context.store.resumeGameStatsVerifications();
  const { queue, states } = third.read();
  assert.deepEqual(queue, []);
  assert.deepEqual(states, [
    {
      state: "ready",
      message:
        "Saved on this device. The page closed before this game's time was confirmed, so the result can't be published.",
      localResult: true,
    },
  ]);
  assert.equal(third.storedText(), null);
  assert.equal(server.log.filter(({ path }) => path === "/events").length, 0);
});
