import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import {
  MAX_EVENTS_PER_WINDOW,
  MAX_SESSIONS_PER_WINDOW,
  MAX_SNAKE_EVENTS_PER_WINDOW,
  MAX_VERIFICATION_ATTEMPTS_PER_WINDOW,
  MAX_VERIFICATION_CONTINUATIONS_PER_WINDOW,
  RATE_LIMIT_WINDOW_MS,
  SOCIAL_PROFILE_NAME_BLOCKLIST,
} from "../workers/game-stats/src/constants.mjs";
import { errorResponse, HttpError } from "../workers/game-stats/src/http.mjs";
import { enforceRateLimit } from "../workers/game-stats/src/security.mjs";
import { isSkyGeneratedName } from "../workers/game-stats/src/social-profile-names.mjs";
import { SqliteD1Database } from "./helpers/sqlite-d1.mjs";

const source = readFileSync(
  new URL("../scripts/home/features/game-stats.js", import.meta.url),
  "utf8",
);
test("browser and Worker name rules agree, including every blocked name", () => {
  const start = source.indexOf("  const GAME_STATS_PROFILE_NAME_BLOCKLIST");
  const end = source.indexOf("  const isGameStatsPublishableProfile", start);
  const valid = vm.runInNewContext(`${source.slice(start, end)}; isGameStatsGeneratedName`);
  const cases = [
    null,
    4,
    "",
    "API Error",
    "user_card",
    "Refresh Tester",
    "Balu",
    "Abab",
    "Abababab",
    "Ababababa",
    "balu",
    "BALU",
    "Bboo",
    "Ébalu",
    "Baly",
    "Yaba",
    "Abcde",
  ];
  cases.push(...SOCIAL_PROFILE_NAME_BLOCKLIST.map((name) => name[0].toUpperCase() + name.slice(1)));
  for (const name of cases) assert.equal(valid(name), isSkyGeneratedName(name), String(name));
});
test("hourly quotas support 120 ordinary sessions in either bucket", () => {
  assert.ok(MAX_EVENTS_PER_WINDOW >= MAX_SESSIONS_PER_WINDOW);
  assert.ok(MAX_SNAKE_EVENTS_PER_WINDOW >= MAX_SESSIONS_PER_WINDOW);
  assert.ok(MAX_VERIFICATION_ATTEMPTS_PER_WINDOW >= MAX_SESSIONS_PER_WINDOW * 8);
  assert.ok(MAX_VERIFICATION_CONTINUATIONS_PER_WINDOW >= 16_384);
});
test("SQLite buckets return the original window end and remain independent", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1800000000000 });
  const database = new SqliteD1Database();
  database.exec(
    "CREATE TABLE game_stats_rate_limits (bucket TEXT PRIMARY KEY, request_count INTEGER, window_started_at TEXT, expires_at TEXT)",
  );
  const env = { personal_site_game_stats: database };
  try {
    await enforceRateLimit(env, "address", "events", 1);
    const row = database.sqlite.prepare("SELECT * FROM game_stats_rate_limits").get();
    await assert.rejects(enforceRateLimit(env, "address", "events", 1), (error) => {
      assert.equal(error.code, "rate-limited");
      assert.equal(error.status, 429);
      assert.ok(error.retryAfterMs > 60_000 && error.retryAfterMs <= RATE_LIMIT_WINDOW_MS);
      assert.equal(
        Date.now() + error.retryAfterMs,
        Date.parse(row.window_started_at) + RATE_LIMIT_WINDOW_MS,
      );
      return true;
    });
    await enforceRateLimit(env, "address", "events-snake", 1);
    database.sqlite
      .prepare("UPDATE game_stats_rate_limits SET window_started_at = ? WHERE bucket = ?")
      .run(new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString(), "events:address");
    await enforceRateLimit(env, "address", "events", 1);
  } finally {
    database.close();
  }
});
test("only rate-limit 429 responses bypass the sixty-second retry cap", async () => {
  const request = new Request("https://example.test/events");
  for (const [status, code, expected] of [
    [429, "rate-limited", RATE_LIMIT_WINDOW_MS],
    [429, "", 60_000],
    [503, "rate-limited", 60_000],
  ]) {
    const response = errorResponse(
      request,
      {},
      new HttpError(status, "wait", { code, retryAfterMs: RATE_LIMIT_WINDOW_MS }),
    );
    const body = await response.json();
    assert.equal(body.retryAfterMs, expected);
    assert.equal(response.headers.get("Retry-After"), String(expected / 1000));
  }
});

const syncHarness = (queue, respond) => {
  const states = [];
  const timers = [];
  const now = Date.parse("2026-12-27T00:00:00Z");
  const context = vm.createContext({
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    gameStatsSubmissionQueue: queue,
    gameStatsPublicationRetryUsed: false,
    gameStatsPublicationRetryTimer: null,
    GAME_STATS_ROHIN_NEKO_PROFILE: { id: "admin" },
    GAME_STATS_ADMINISTRATOR_AUTHORIZATION_ERROR_CODE: "administrator-authorization",
    gameStatsManualRefreshInProgress: false,
    isGameStatsSessionExpired: (proof) => Date.parse(proof.expiresAt) <= now,
    isGameStatsAdministratorProfile: () => false,
    isGameStatsPublishableProfile: (profile) => isSkyGeneratedName(profile.name),
    getAdministratorEventHeaders: () => ({}),
    normalizeGameStatsEventProfile: (profile) => profile,
    fetchGameStatsApi: async (_, options) => respond(JSON.parse(options.body).event),
    readGameStatsApiJson: async (value) => {
      if (value instanceof Error) throw value;
      return value;
    },
    markGameStatsEventConfirmed: () => {},
    cancelGameStatsPublicationRetry: () => {},
    saveGameStatsSubmissionQueue: () => {},
    setGameStatsSyncState: (...args) => states.push(args),
    refreshGameStatsGlobalState: async () => true,
    scheduleGameStatsPublicationRetry: () => false,
    requestGameStatsProfile: () => states.push(["name-dialog"]),
    syncQueuedGameStats: () => {},
    window: {
      setTimeout: (fn, delay) => {
        timers.push({ fn, delay });
        return 1;
      },
    },
  });
  const start = source.indexOf("  const runGameStatsSyncPass =");
  const end = source.indexOf("\n  const ", start + 10);
  vm.runInContext(
    `${source.slice(start, end)}; globalThis.runPass = runGameStatsSyncPass;`,
    context,
  );
  return { context, timers, states, run: () => context.runPass() };
};
const submission = (id, game = "snake", name = "Balu") => ({
  event: { id, game, profile: { id: "player", name } },
  completion: { id: "completion", expiresAt: "2026-12-27T06:00:00Z" },
});
test("an hourly refusal blocks its bucket, preserves another bucket, and survives reload", async () => {
  const sent = [];
  const refused = Object.assign(new Error("wait"), {
    status: 429,
    code: "rate-limited",
    retryAfterMs: 3600000,
  });
  const harness = syncHarness(
    [submission("one"), submission("two"), submission("three", "sudoku")],
    (event) => {
      sent.push(event.id);
      return event.id === "one" ? refused : { eventId: event.id };
    },
  );
  await harness.run();
  assert.deepEqual(sent, ["one", "three"]);
  assert.equal(harness.timers[0].delay, 3600000);
  const normalizeStart = source.indexOf("  const normalizeGameStatsSubmission =");
  const normalizeEnd = source.indexOf("  const loadGameStatsSubmissionQueue", normalizeStart);
  const normalize = vm.runInNewContext(
    `${source.slice(normalizeStart, normalizeEnd)}; normalizeGameStatsSubmission`,
    {
      normalizeGameStatsEvent: (event) => event,
      normalizeGameStatsSession: (proof) => proof,
    },
  );
  const saved = JSON.parse(JSON.stringify(harness.context.gameStatsSubmissionQueue)).map(normalize);
  assert.equal(saved.length, 2);
  assert.ok(
    saved.every((item) => item.publicationNotBefore === Date.parse("2026-12-27T01:00:00Z")),
  );
  const reloaded = syncHarness(saved, () => assert.fail("reload sent before not-before"));
  await reloaded.run();
  assert.equal(reloaded.timers[0].delay, 3600000);
  assert.match(reloaded.states.at(-1)[1].message, /waiting for the hourly limit/);
});
test("invalid profile results remain queued and ask for a replacement name", async () => {
  const harness = syncHarness([submission("one", "snake", "API Error")], () =>
    assert.fail("invalid name sent"),
  );
  await harness.run();
  assert.equal(harness.context.gameStatsSubmissionQueue.length, 1);
  assert.ok(harness.states.some(([state]) => state === "name-dialog"));
});
test("hourly waits wake at receipt expiry and discard the expired result", async () => {
  const entry = submission("one");
  entry.completion.expiresAt = "2026-12-27T00:30:00Z";
  entry.publicationNotBefore = Date.parse("2026-12-27T01:00:00Z");
  const harness = syncHarness([entry], () => assert.fail("waiting result sent"));
  await harness.run();
  assert.equal(harness.timers[0].delay, 1800000);
  entry.completion.expiresAt = "2026-12-26T23:00:00Z";
  await harness.run();
  assert.equal(harness.context.gameStatsSubmissionQueue.length, 0);
  assert.equal(harness.states.at(-1)[0], "session-expired");
});
test("a second hourly refusal does not schedule another automatic publication", async () => {
  const entry = submission("one");
  entry.hourlyRetryUsed = true;
  const refused = Object.assign(new Error("wait"), {
    status: 429,
    code: "rate-limited",
    retryAfterMs: 3600000,
  });
  const harness = syncHarness([entry], () => refused);
  await harness.run();
  assert.equal(harness.timers.length, 0);
  assert.equal(harness.context.gameStatsSubmissionQueue[0].hourlyRetryStopped, true);
});
