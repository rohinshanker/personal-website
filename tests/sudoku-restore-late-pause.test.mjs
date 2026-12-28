/**
 * A saved Sudoku whose leaving pause never reached the server, restored end to
 * end: the browser's real session adapter against the Worker's real routes and a
 * real database. The browser sends the missing pause late, with the saved
 * revision and prefix, and the server alone decides how much time it covers.
 */
import assert from "node:assert/strict";
import test from "node:test";

import "../scripts/home/games/rules.js";
import "../scripts/home/games/session.js";
import { SESSION_TTL_MS } from "../workers/game-stats/src/constants.mjs";
import { handleRequest } from "../workers/game-stats/src/router.mjs";
import { applyGameStatsMigrations, SqliteD1Database } from "./helpers/sqlite-d1.mjs";

const { createGameSession } = globalThis.homeGameSession;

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
const config = { difficulty: "easy" };
const advance = Object.freeze({ op: "advance", amount: 1 });

// Two advances finish the board. The engine is the Worker's own fixture shape:
// what is under test is timing and restore, not Sudoku's rules.
const sudokuEngine = {
  generate(engineConfig, { budget }) {
    budget.spend();
    return { game: "sudoku", config: engineConfig, puzzle: `1${"0".repeat(80)}`, progress: 0 };
  },
  initial: (raw) => structuredClone(raw),
  transition(state, input, budget) {
    budget.spend();
    if (input.op !== "advance" || input.amount !== 1) throw new Error("illegal fixture action");
    state.progress += 1;
    return state;
  },
  result: (state) => ({
    terminal: state.progress === 2,
    won: state.progress === 2,
    moves: state.progress,
    assistance: "noHints",
    assistanceCount: 0,
  }),
};

/** The Worker, its clock and the browser's request adapter, over one database. */
const createServer = (t) => {
  const database = new SqliteD1Database();
  applyGameStatsMigrations(database, migrationPaths);
  t.after(() => database.close());
  const env = {
    personal_site_game_stats: database,
    ALLOWED_ORIGIN: origin,
    EVENT_SIGNING_SECRET: "test-late-pause-signing-secret",
    IP_HASH_SECRET: "test-late-pause-ip-secret",
    GAME_BUILD_VERSION: buildVersion,
  };
  let now = Date.now();
  let id = 0;
  const verification = {
    gameEngines: { sudoku: sudokuEngine },
    generateIssuedInitial: (game, engineConfig) =>
      sudokuEngine.generate(engineConfig, { budget: { spend() {} } }),
    now: () => now,
    randomUUID: () => `late-pause-${String(++id).padStart(4, "0")}`,
  };
  const paths = [];
  const server = {
    paths,
    database,
    advance: (milliseconds) => {
      now += milliseconds;
    },
    /** Set by a test to fail one path in transit, as a dropped connection does. */
    dropPath: null,
    async request(path, payload, options = {}) {
      if (options.signal?.aborted) throw new DOMException("Request aborted", "AbortError");
      paths.push(path);
      if (server.dropPath?.(path)) throw new TypeError("Failed to fetch");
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
              "CF-Connecting-IP": "203.0.113.77",
            },
            body: JSON.stringify(payload),
          }),
          env,
          undefined,
          { verification },
        );
      } finally {
        Date.now = originalNow;
      }
      const json = await response.json();
      if (!response.ok) {
        throw Object.assign(new Error(json.error || "Request failed"), {
          status: response.status,
          code: json.code,
        });
      }
      return json;
    },
  };
  return server;
};

/** One page's session controller, as Game Stats builds it. */
const openPage = (server) => {
  const state = { statsSession: "" };
  const errors = [];
  const session = createGameSession({
    game: "sudoku",
    getState: () => state,
    request: (path, payload, options) => server.request(path, payload, options),
    buildVersion,
    reportFailure: (error) => errors.push(error),
  });
  return { session, state, errors };
};

const storedTiming = async (server, sessionId) => ({
  ...(await server.database
    .prepare(
      "SELECT timing_revision AS revision, timing_phase AS phase, timing_elapsed_ms AS elapsedMs FROM game_stat_sessions WHERE id = ?",
    )
    .bind(sessionId)
    .first()),
});

/**
 * Plays one advance for `playedMs` and leaves with the clock running: the save
 * is written on the way out and the leaving pause is never sent.
 */
const leaveWhileRunning = async (server, playedMs = 30_000) => {
  const page = openPage(server);
  const issued = await page.session.issueGame(config);
  assert.ok(issued, "the server issued a board");
  await page.session.resumeGame();
  server.advance(playedMs);
  page.session.recordInput(advance);
  const saved = JSON.parse(JSON.stringify(page.session.exportGame()));
  assert.equal(saved.descriptor.timing.phase, "running");
  return { page, saved, sessionId: issued.id };
};

test("a running save sends its missing pause late, and the time away counts", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server);
  server.advance(90_000);

  const returning = openPage(server);
  server.paths.length = 0;
  const restored = await returning.session.restoreGame(saved);
  assert.deepEqual(server.paths, [
    `/sessions/${sessionId}/timing`,
    `/sessions/${sessionId}/restore`,
  ]);
  assert.ok(restored, "the save is restored");
  // Everything since the last acknowledgment is charged, the time away included.
  assert.deepEqual(restored.timing, { revision: 2, phase: "paused", elapsedMs: 120_000 });
  assert.deepEqual(returning.errors, []);
  assert.equal(returning.session.hasIssuedGame(), true);

  // The restored puzzle publishes, and the published time includes the time away.
  await returning.session.resumeGame();
  server.advance(5_000);
  returning.session.recordInput(advance);
  const completion = await returning.session.claimCompletion().finish("event-late-pause-0001");
  assert.equal(completion.elapsedMs, 125_000);
  assert.equal(completion.event.metric, 125);
});

test("a leaving pause that did arrive is replayed, so no time away is added", async (t) => {
  const server = createServer(t);
  const { page, saved, sessionId } = await leaveWhileRunning(server);
  // The keepalive pause reached the server as the page left.
  await page.session.pauseGame();
  server.advance(90_000);

  const returning = openPage(server);
  const restored = await returning.session.restoreGame(saved);
  assert.deepEqual(restored.timing, { revision: 2, phase: "paused", elapsedMs: 30_000 });
  assert.deepEqual(await storedTiming(server, sessionId), restored.timing);
});

test("a paused save the server holds as running stays local", async (t) => {
  const server = createServer(t);
  const page = openPage(server);
  const { id: sessionId } = await page.session.issueGame(config);
  await page.session.resumeGame();
  page.session.recordInput(advance);
  await page.session.pauseGame();
  const saved = JSON.parse(JSON.stringify(page.session.exportGame()));
  assert.equal(saved.descriptor.timing.phase, "paused");
  // The resume reached the server; the page died before saving again.
  await page.session.resumeGame();

  const returning = openPage(server);
  server.paths.length = 0;
  assert.equal(await returning.session.restoreGame(saved), null);
  // A paused save is not a running one: it asks once, and no pause is invented.
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/restore`]);
  assert.equal(returning.errors[0].status, 409);
  assert.equal(returning.session.hasIssuedGame(), false);
  assert.equal(returning.session.exportGame(), null);
  assert.equal((await storedTiming(server, sessionId)).phase, "running");
});

test("a running save behind the server's revision stays local", async (t) => {
  const server = createServer(t);
  const { page, saved, sessionId } = await leaveWhileRunning(server);
  // Another tab paused and resumed this session after the save was written.
  page.session.recordInput(advance);
  await page.session.pauseGame();
  await page.session.resumeGame();

  const returning = openPage(server);
  server.paths.length = 0;
  assert.equal(await returning.session.restoreGame(saved), null);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`]);
  assert.equal(returning.errors[0].status, 409);
  assert.equal(returning.session.hasIssuedGame(), false);
  assert.deepEqual(await storedTiming(server, sessionId), {
    revision: 3,
    phase: "running",
    elapsedMs: 30_000,
  });
});

test("a late pause refused because the server holds a different prefix stays local", async (t) => {
  const server = createServer(t);
  const { page, saved, sessionId } = await leaveWhileRunning(server);
  // The leaving pause arrived carrying an entry the save never recorded.
  page.session.recordInput(advance);
  await page.session.pauseGame();

  const returning = openPage(server);
  server.paths.length = 0;
  assert.equal(await returning.session.restoreGame(saved), null);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`]);
  assert.equal(returning.errors[0].status, 409);
  assert.equal(returning.session.hasIssuedGame(), false);
});

test("an expired session stays local whichever clock notices", async (t) => {
  const server = createServer(t);
  const { saved } = await leaveWhileRunning(server);

  // The server's clock has passed the expiry the browser's has not reached.
  server.advance(SESSION_TTL_MS);
  const late = openPage(server);
  assert.equal(await late.session.restoreGame(saved), null);
  assert.equal(late.errors[0].code, "session-expired");
  assert.equal(late.session.hasIssuedGame(), false);

  // The browser's own clock says the save has expired: nothing is sent.
  const expired = openPage(server);
  server.paths.length = 0;
  const stale = structuredClone(saved);
  stale.descriptor.expiresAt = new Date(Date.now() - 1).toISOString();
  assert.equal(await expired.session.restoreGame(stale), null);
  assert.deepEqual(server.paths, []);
  assert.equal(expired.errors[0].code, "session-expired");
});

test("a late pause or a restore lost in transit stays local", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server);

  server.dropPath = (path) => path.endsWith("/timing");
  const pauseLost = openPage(server);
  server.paths.length = 0;
  assert.equal(await pauseLost.session.restoreGame(saved), null);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`]);
  assert.ok(pauseLost.errors[0] instanceof TypeError);
  assert.equal(pauseLost.session.hasIssuedGame(), false);

  server.dropPath = (path) => path.endsWith("/restore");
  const restoreLost = openPage(server);
  assert.equal(await restoreLost.session.restoreGame(saved), null);
  assert.ok(restoreLost.errors[0] instanceof TypeError);
  assert.equal(restoreLost.session.hasIssuedGame(), false);
  // The pause did land, so the server's clock is stopped for a later attempt.
  assert.equal((await storedTiming(server, sessionId)).phase, "paused");
});

test("a puzzle replaced during the late pause sends no restore", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server);
  const returning = openPage(server);
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const request = server.request.bind(server);
  server.request = async (path, payload, options) => {
    if (path.endsWith("/timing")) await held;
    return request(path, payload, options);
  };
  server.paths.length = 0;
  const pending = returning.session.restoreGame(saved);
  returning.session.dropSession();
  release();
  assert.equal(await pending, null);
  assert.deepEqual(server.paths, []);
  assert.deepEqual(returning.errors, []);
  assert.equal((await storedTiming(server, sessionId)).phase, "running");
});
