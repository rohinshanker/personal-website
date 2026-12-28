/**
 * A saved Sudoku whose leaving pause never reached the server, restored end to
 * end: the browser's real session adapter against the Worker's real routes and a
 * real database. The browser sends the missing pause late, with the saved
 * revision and prefix, and the server alone decides how much time it covers.
 * Each page carries Sudoku's real session lock over the process's Web Locks, so
 * a page that is still playing the save keeps it.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import "../scripts/home/games/rules.js";
import "../scripts/home/games/session.js";
import { SESSION_TTL_MS } from "../workers/game-stats/src/constants.mjs";
import { handleRequest } from "../workers/game-stats/src/router.mjs";
import { applyGameStatsMigrations, SqliteD1Database } from "./helpers/sqlite-d1.mjs";

const { createGameSession } = globalThis.homeGameSession;

const sudokuSource = await readFile(
  new URL("../scripts/home/features/sudoku.js", import.meta.url),
  "utf8",
);
const lockStart = sudokuSource.indexOf("  const holdSudokuSessionLock = ");
const lockEnd = sudokuSource.indexOf("\n\n  /** Lets Play and the board go again");
assert.ok(lockStart >= 0 && lockEnd > lockStart, "Sudoku holds a lock for its session");

/** One page's copy of Sudoku's lock helpers, over a lock manager or none. */
const createPageLocks = (locks) => {
  const context = vm.createContext({ AbortController, navigator: locks ? { locks } : {} });
  vm.runInContext(
    [
      "let sudokuSessionLock = null;",
      sudokuSource.slice(lockStart, lockEnd),
      "globalThis.pageLocks = { hold: holdSudokuSessionLock, release: releaseSudokuSessionLock };",
    ].join("\n"),
    context,
    { filename: "scripts/home/features/sudoku.js" },
  );
  return context.pageLocks;
};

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
    /** Set by a test to handle a path and then lose its answer in transit. */
    loseAnswer: null,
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
      if (server.loseAnswer?.(path)) throw new TypeError("Failed to fetch");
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

/**
 * One page: its session controller as Game Stats builds it, and its session
 * lock as Sudoku holds it. `leave` is the browser freeing a page that is gone.
 */
const openPage = (server, t, { locks = navigator.locks } = {}) => {
  const state = { statsSession: "" };
  const errors = [];
  const session = createGameSession({
    game: "sudoku",
    getState: () => state,
    request: (path, payload, options) => server.request(path, payload, options),
    buildVersion,
    reportFailure: (error) => errors.push(error),
  });
  const lock = createPageLocks(locks);
  let ownedId = null;
  const hold = async (id, options) => {
    const held = await lock.hold(id, options);
    ownedId = held ? id : null;
    return held;
  };
  // The manager frees a released lock asynchronously; a queued request for it is
  // granted once it has gone, so the next page sees it free.
  const leave = async () => {
    const id = ownedId;
    ownedId = null;
    lock.release();
    if (id) await locks.request(`sudoku-session:${id}`, () => {});
  };
  t.after(lock.release);
  return {
    session,
    state,
    errors,
    async issue() {
      const issued = await session.issueGame(config);
      if (issued) assert.equal(await hold(issued.id), true);
      return issued;
    },
    /** Restores a save the way Sudoku does, claiming the session first. */
    async restore(saved) {
      const restored = await session.restoreGame({
        ...saved,
        claimSession: () => hold(saved.descriptor.id, { ifAvailable: true }),
      });
      // Sudoku keeps the lock of a session it adopts and lets go of one it lost.
      if (restored) lock.hold(restored.id);
      else await leave();
      return restored;
    },
    leave,
  };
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
 * Plays one advance for `playedMs` and saves with the clock running. Unless the
 * page stays, it then goes without its leaving pause ever being sent.
 */
const leaveWhileRunning = async (server, t, { playedMs = 30_000, stay = false } = {}) => {
  const page = openPage(server, t);
  const issued = await page.issue();
  assert.ok(issued, "the server issued a board");
  await page.session.resumeGame();
  server.advance(playedMs);
  page.session.recordInput(advance);
  const saved = JSON.parse(JSON.stringify(page.session.exportGame()));
  assert.equal(saved.descriptor.timing.phase, "running");
  if (!stay) await page.leave();
  return { page, saved, sessionId: issued.id };
};

test("a running save whose page has gone sends its pause late, and the time away counts", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  server.advance(90_000);

  const returning = openPage(server, t);
  server.paths.length = 0;
  const restored = await returning.restore(saved);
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
  const { page, saved, sessionId } = await leaveWhileRunning(server, t);
  // The keepalive pause reached the server as the page left.
  await page.session.pauseGame();
  server.advance(90_000);

  const returning = openPage(server, t);
  const restored = await returning.restore(saved);
  assert.deepEqual(restored.timing, { revision: 2, phase: "paused", elapsedMs: 30_000 });
  assert.deepEqual(await storedTiming(server, sessionId), restored.timing);
});

test("a paused save the server holds as running stays local", async (t) => {
  const server = createServer(t);
  const page = openPage(server, t);
  const { id: sessionId } = await page.session.issueGame(config);
  await page.session.resumeGame();
  page.session.recordInput(advance);
  await page.session.pauseGame();
  const saved = JSON.parse(JSON.stringify(page.session.exportGame()));
  assert.equal(saved.descriptor.timing.phase, "paused");
  // The resume reached the server; the page died before saving again.
  await page.session.resumeGame();

  const returning = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await returning.restore(saved), null);
  // A paused save is not a running one: it asks once, and no pause is invented.
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/restore`]);
  assert.equal(returning.errors[0].status, 409);
  assert.equal(returning.session.hasIssuedGame(), false);
  assert.equal(returning.session.exportGame(), null);
  assert.equal((await storedTiming(server, sessionId)).phase, "running");
});

test("a running save behind the server's revision stays local", async (t) => {
  const server = createServer(t);
  const { page, saved, sessionId } = await leaveWhileRunning(server, t);
  // Another tab paused and resumed this session after the save was written.
  page.session.recordInput(advance);
  await page.session.pauseGame();
  await page.session.resumeGame();

  const returning = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await returning.restore(saved), null);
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
  const { page, saved, sessionId } = await leaveWhileRunning(server, t);
  // The leaving pause arrived carrying an entry the save never recorded.
  page.session.recordInput(advance);
  await page.session.pauseGame();

  const returning = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await returning.restore(saved), null);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`]);
  assert.equal(returning.errors[0].status, 409);
  assert.equal(returning.session.hasIssuedGame(), false);
});

test("an expired session stays local whichever clock notices", async (t) => {
  const server = createServer(t);
  const { saved } = await leaveWhileRunning(server, t);

  // The server's clock has passed the expiry the browser's has not reached.
  server.advance(SESSION_TTL_MS);
  const late = openPage(server, t);
  assert.equal(await late.restore(saved), null);
  assert.equal(late.errors[0].code, "session-expired");
  assert.equal(late.session.hasIssuedGame(), false);

  // The browser's own clock says the save has expired: nothing is sent.
  const expired = openPage(server, t);
  server.paths.length = 0;
  const stale = structuredClone(saved);
  stale.descriptor.expiresAt = new Date(Date.now() - 1).toISOString();
  assert.equal(await expired.restore(stale), null);
  assert.deepEqual(server.paths, []);
  assert.equal(expired.errors[0].code, "session-expired");
});

/** True for the first request whose path ends with `suffix`, then never again. */
const firstRequestTo = (suffix) => {
  let spent = false;
  return (path) => {
    if (spent || !path.endsWith(suffix)) return false;
    spent = true;
    return true;
  };
};

/**
 * Runs a restore's retry waits without real time passing, until it settles.
 * The test's `setTimeout` is already mocked, so only the waits are skipped.
 */
const settleThroughRetries = async (t, restoring) => {
  let settled = false;
  const pending = restoring.finally(() => {
    settled = true;
  });
  while (!settled) {
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
  }
  return pending;
};

const restoreThroughRetries = (t, page, saved) => settleThroughRetries(t, page.restore(saved));

test("a late pause lost in transit is sent again and the save is restored", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  server.advance(90_000);
  const timing = `/sessions/${sessionId}/timing`;
  const restore = `/sessions/${sessionId}/restore`;

  // The pause never arrives the first time.
  server.dropPath = firstRequestTo("/timing");
  const returning = openPage(server, t);
  server.paths.length = 0;
  const restored = await restoreThroughRetries(t, returning, saved);
  assert.deepEqual(server.paths, [timing, timing, restore]);
  assert.deepEqual(restored.timing, { revision: 2, phase: "paused", elapsedMs: 120_000 });
  assert.deepEqual(returning.errors, []);
  assert.equal(returning.session.hasIssuedGame(), true);
});

test("a late pause whose answer is lost is replayed by its retry and charges nothing twice", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  server.advance(90_000);
  const timing = `/sessions/${sessionId}/timing`;

  server.loseAnswer = firstRequestTo("/timing");
  const returning = openPage(server, t);
  server.paths.length = 0;
  const restored = await restoreThroughRetries(t, returning, saved);
  assert.deepEqual(server.paths, [timing, timing, `/sessions/${sessionId}/restore`]);
  assert.deepEqual(restored.timing, { revision: 2, phase: "paused", elapsedMs: 120_000 });
  assert.deepEqual(returning.errors, []);
});

test("a restore lost in transit is asked again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  const restore = `/sessions/${sessionId}/restore`;

  server.dropPath = firstRequestTo("/restore");
  const returning = openPage(server, t);
  server.paths.length = 0;
  const restored = await restoreThroughRetries(t, returning, saved);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`, restore, restore]);
  assert.ok(restored, "the save is restored");
  assert.deepEqual(returning.errors, []);
});

test("a late pause or a restore that keeps failing stays local once its retries are spent", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  const timing = `/sessions/${sessionId}/timing`;
  const restore = `/sessions/${sessionId}/restore`;

  server.dropPath = (path) => path.endsWith("/timing");
  const pauseLost = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await restoreThroughRetries(t, pauseLost, saved), null);
  // The first send and its four retries, and no restore without a pause.
  assert.deepEqual(server.paths, [timing, timing, timing, timing, timing]);
  assert.ok(pauseLost.errors[0] instanceof TypeError);
  assert.equal(pauseLost.session.hasIssuedGame(), false);
  assert.equal((await storedTiming(server, sessionId)).phase, "running");

  server.dropPath = (path) => path.endsWith("/restore");
  const restoreLost = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await restoreThroughRetries(t, restoreLost, saved), null);
  assert.deepEqual(server.paths, [timing, restore, restore, restore, restore, restore]);
  assert.ok(restoreLost.errors[0] instanceof TypeError);
  assert.equal(restoreLost.session.hasIssuedGame(), false);
  // The pause did land, so the server's clock is stopped for a later attempt.
  assert.equal((await storedTiming(server, sessionId)).phase, "paused");
});

test("a save that expires before its late pause can be retried sends nothing more", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  // The session's hours end six seconds from now, well inside the retry budget,
  // so only the expiry can stop the retries.
  const loadedAt = Date.now();
  saved.descriptor.expiresAt = new Date(loadedAt + 5_000).toISOString();
  server.dropPath = (path) => {
    t.mock.method(Date, "now", () => loadedAt + 6_000);
    return path.endsWith("/timing");
  };
  const returning = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await restoreThroughRetries(t, returning, saved), null);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`]);
  assert.ok(returning.errors[0] instanceof TypeError);
  assert.equal(returning.session.hasIssuedGame(), false);
});

test("a puzzle replaced while a restore waits to retry sends nothing more", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  const returning = openPage(server, t);
  let failed;
  const firstFailure = new Promise((resolve) => {
    failed = resolve;
  });
  server.dropPath = (path) => {
    if (path.endsWith("/timing")) failed();
    return path.endsWith("/timing");
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  server.paths.length = 0;
  const pending = returning.restore(saved);
  await firstFailure;
  returning.session.dropSession();
  assert.equal(await settleThroughRetries(t, pending), null);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/timing`]);
  assert.deepEqual(returning.errors, []);
});

test("a puzzle replaced during the late pause sends no restore", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  const returning = openPage(server, t);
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
  const pending = returning.restore(saved);
  returning.session.dropSession();
  release();
  assert.equal(await pending, null);
  assert.deepEqual(server.paths, []);
  assert.deepEqual(returning.errors, []);
  assert.equal((await storedTiming(server, sessionId)).phase, "running");
});

test("a second page on a running save stays local while the playing page publishes", async (t) => {
  const server = createServer(t);
  const { page: playing, saved, sessionId } = await leaveWhileRunning(server, t, { stay: true });
  server.advance(10_000);

  const second = openPage(server, t);
  server.paths.length = 0;
  assert.equal(await second.restore(saved), null);
  // No pause is sent for a session another page owns; the restore alone is refused.
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/restore`]);
  assert.equal(second.errors[0].status, 409);
  assert.equal(second.session.hasIssuedGame(), false);
  assert.equal((await storedTiming(server, sessionId)).phase, "running");

  server.advance(5_000);
  playing.session.recordInput(advance);
  const completion = await playing.session.claimCompletion().finish("event-two-pages-0001");
  assert.equal(completion.elapsedMs, 45_000);
});

test("once the playing page goes, the next page to load sends the pause", async (t) => {
  const server = createServer(t);
  const { page: playing, saved, sessionId } = await leaveWhileRunning(server, t, { stay: true });
  assert.equal(await openPage(server, t).restore(saved), null);

  await playing.leave();
  server.advance(60_000);
  const next = openPage(server, t);
  server.paths.length = 0;
  const restored = await next.restore(saved);
  assert.deepEqual(server.paths, [
    `/sessions/${sessionId}/timing`,
    `/sessions/${sessionId}/restore`,
  ]);
  assert.deepEqual(restored.timing, { revision: 2, phase: "paused", elapsedMs: 90_000 });
  // The page that restored it owns it now: a third page sends no pause of its own.
  server.paths.length = 0;
  await openPage(server, t).restore(saved);
  assert.deepEqual(server.paths, [`/sessions/${sessionId}/restore`]);
  assert.deepEqual(await storedTiming(server, sessionId), restored.timing);
});

test("a browser that cannot say who owns the session sends no pause", async (t) => {
  const server = createServer(t);
  const { saved, sessionId } = await leaveWhileRunning(server, t);
  for (const locks of [null, { request: () => Promise.reject(new Error("SecurityError")) }]) {
    const unknown = openPage(server, t, { locks });
    server.paths.length = 0;
    assert.equal(await unknown.restore(saved), null);
    assert.deepEqual(server.paths, [`/sessions/${sessionId}/restore`]);
    assert.equal(unknown.session.hasIssuedGame(), false);
  }
  assert.equal((await storedTiming(server, sessionId)).phase, "running");
});

test("a page holds one session's lock at a time, and waits its turn for a taken one", async (t) => {
  const first = createPageLocks(navigator.locks);
  const second = createPageLocks(navigator.locks);
  t.after(first.release);
  t.after(second.release);
  assert.equal(await first.hold("lock-a"), true);
  assert.equal(await first.hold("lock-a"), true, "holding it again is a no-op");
  assert.equal(await second.hold("lock-a", { ifAvailable: true }), false);

  // A paused save restored while another page holds the lock waits for that page.
  let waited = false;
  const waiting = second.hold("lock-a").then((held) => {
    waited = held;
  });
  // Moving to a new session lets the old one go.
  assert.equal(await first.hold("lock-b"), true);
  await waiting;
  assert.equal(waited, true);
  const third = createPageLocks(navigator.locks);
  assert.equal(await third.hold("lock-b", { ifAvailable: true }), false);
  first.release();
  // The manager frees a released lock asynchronously; a queued request sees it go.
  await navigator.locks.request("lock-b", () => {});
  assert.equal(await third.hold("lock-b", { ifAvailable: true }), true);
  third.release();
});

/** The requests the lock manager holds and queues for one lock. */
const lockState = async (name) => {
  const { held, pending } = await navigator.locks.query();
  return {
    held: held.filter((lock) => lock.name === name).length,
    pending: pending.filter((lock) => lock.name === name).length,
  };
};

test("a waiting lock is not held yet, and a repeated call shares its outcome", async (t) => {
  const first = createPageLocks(navigator.locks);
  const second = createPageLocks(navigator.locks);
  t.after(first.release);
  t.after(second.release);
  assert.equal(await first.hold("lock-queued"), true);
  let granted = null;
  const waiting = second.hold("lock-queued").then((held) => {
    granted = held;
  });
  assert.deepEqual(await lockState("sudoku-session:lock-queued"), { held: 1, pending: 1 });

  // An immediate claim cannot wait on the queued request, and it is not held yet.
  assert.equal(await second.hold("lock-queued", { ifAvailable: true }), false);
  assert.equal(granted, null);
  // A repeated waiting call joins the request already queued instead of adding one.
  const repeated = second.hold("lock-queued");
  assert.deepEqual(await lockState("sudoku-session:lock-queued"), { held: 1, pending: 1 });

  first.release();
  assert.equal(await repeated, true);
  await waiting;
  assert.equal(granted, true);
  assert.equal(await second.hold("lock-queued", { ifAvailable: true }), true);
});

test("releasing a waiting lock withdraws its request", async (t) => {
  const first = createPageLocks(navigator.locks);
  const second = createPageLocks(navigator.locks);
  t.after(first.release);
  t.after(second.release);
  assert.equal(await first.hold("lock-withdrawn"), true);
  const waiting = second.hold("lock-withdrawn");
  assert.deepEqual(await lockState("sudoku-session:lock-withdrawn"), { held: 1, pending: 1 });

  // Withdrawn, the request is never granted, even once the holder goes. (Node's
  // manager keeps listing an aborted request as pending; Chromium drops it.)
  second.release();
  first.release();
  assert.equal(await waiting, false);
  await navigator.locks.request("sudoku-session:lock-withdrawn", () => {});
  assert.deepEqual(await lockState("sudoku-session:lock-withdrawn"), { held: 0, pending: 0 });
  const third = createPageLocks(navigator.locks);
  assert.equal(await third.hold("lock-withdrawn", { ifAvailable: true }), true);
  third.release();
});
