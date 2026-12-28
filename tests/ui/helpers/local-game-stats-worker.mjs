import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { RATE_LIMIT_WINDOW_MS } from "../../../workers/game-stats/src/constants.mjs";
import worker from "../../../workers/game-stats/src/index.mjs";
import { hmacDigest } from "../../../workers/game-stats/src/security.mjs";
import { applyGameStatsMigrations, SqliteD1Database } from "../../helpers/sqlite-d1.mjs";

const MIGRATIONS_URL = new URL("../../../workers/game-stats/migrations/", import.meta.url);

/** Only this helper answers here, so no request can reach the live Worker. */
export const LOCAL_WORKER_BASE_URL = "https://game-stats-local-worker.test";

/** The Worker refuses every other origin before it writes. */
export const PRODUCTION_ORIGIN = "https://rohin.shanker.me";

const SESSION_PATH = /^\/sessions\/[A-Za-z0-9-]{8,80}/;

/** `POST /sessions/:id/timing` and the like, so a fault can name a request. */
const labelFor = (method, pathname) =>
  `${method} ${pathname.replace(SESSION_PATH, "/sessions/:id")}`;

/**
 * Answers the page's Game Stats requests with the Worker's own code over a
 * private SQLite database, so a spec replays what the page really recorded.
 *
 * `faults` decides what happens to one request before the Worker sees it. It
 * receives `{label, method, pathname, body}` and returns nothing to let the
 * request through, or one of:
 * - `"abort"`: the request never reaches the Worker;
 * - `"hang"`: the request never reaches the Worker and is never answered;
 * - `"lose-response"`: the Worker handles it and the page sees a network error;
 * - `{status, body}`: the page gets this answer and the Worker sees nothing;
 * - a promise: the request waits for it, then goes through.
 *
 * @param {import("@playwright/test").Page | import("@playwright/test").BrowserContext} target
 * Each entry of the returned `calls` records one request: its `label`, `body`,
 * arrival time `at`, and the `status`, `response` and `fault` it ended with.
 *
 * @param {{buildVersion: string, clientIp?: string,
 *   faults?: (call: object) => unknown}} options
 */
export const installLocalGameStatsWorker = async (
  target,
  { buildVersion, clientIp = "203.0.113.50", faults = () => undefined },
) => {
  const database = new SqliteD1Database();
  applyGameStatsMigrations(
    database,
    readdirSync(MIGRATIONS_URL)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => fileURLToPath(new URL(name, MIGRATIONS_URL))),
  );
  const env = {
    personal_site_game_stats: database,
    ALLOWED_ORIGIN: PRODUCTION_ORIGIN,
    EVENT_SIGNING_SECRET: "test-local-worker-signing-secret",
    IP_HASH_SECRET: "test-local-worker-ip-secret",
    GAME_BUILD_VERSION: buildVersion,
  };
  const calls = [];

  const dispatch = (method, pathAndQuery, body) =>
    worker.fetch(
      new Request(`${LOCAL_WORKER_BASE_URL}${pathAndQuery}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          Origin: PRODUCTION_ORIGIN,
          "CF-Connecting-IP": clientIp,
        },
        body,
      }),
      env,
      { waitUntil() {} },
    );

  await target.route(`${LOCAL_WORKER_BASE_URL}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const postData = request.postData();
    const call = {
      label: labelFor(method, url.pathname),
      method,
      pathname: url.pathname,
      body: postData ? JSON.parse(postData) : null,
      at: Date.now(),
      status: 0,
      response: null,
      fault: "",
    };
    calls.push(call);
    let fault = method === "OPTIONS" ? undefined : faults(call);
    if (fault && typeof fault.then === "function") {
      call.fault = "held";
      await fault;
      fault = undefined;
    }
    if (fault === "hang") {
      call.fault = "hang";
      return;
    }
    if (fault === "abort") {
      call.fault = "abort";
      await route.abort("failed");
      return;
    }
    const cors = { "access-control-allow-origin": "*" };
    if (fault && typeof fault === "object") {
      call.fault = "answered";
      call.status = fault.status;
      call.response = fault.body;
      await route.fulfill({
        status: fault.status,
        contentType: "application/json",
        headers: { ...cors, ...(fault.headers || {}) },
        body: JSON.stringify(fault.body),
      });
      return;
    }
    const response = await dispatch(
      method,
      `${url.pathname}${url.search}`,
      method === "POST" ? (postData ?? "") : undefined,
    );
    const text = await response.text();
    call.status = response.status;
    try {
      call.response = JSON.parse(text);
    } catch {
      call.response = text;
    }
    if (fault === "lose-response") {
      call.fault = "lose-response";
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      status: response.status,
      headers: { ...Object.fromEntries(response.headers), ...cors },
      body: text,
    });
  });

  return {
    calls,
    database,
    env,
    /** The public aggregate, read the way a browser would. */
    async stats(playerId = "") {
      const query = `?protocol=2${playerId ? `&playerId=${encodeURIComponent(playerId)}` : ""}`;
      return (await dispatch("GET", `/stats${query}`)).json();
    },
    /** Results the Worker replayed and stored, oldest first. */
    verifiedEvents: (game) =>
      database
        .prepare(
          "SELECT id, game, type, metric FROM game_events WHERE provenance = 'verified' AND game = ? ORDER BY received_at",
        )
        .bind(game)
        .allSync().results,
    /**
     * Leaves this address `count` requests into one of the Worker's hourly
     * buckets (`"events"`, `"sessions"`, ...), with that hour ending in
     * `endsInMs`, so the next request over the limit is refused by the
     * Worker's own check and the bucket resets by itself afterwards.
     */
    async fillRateLimit(operation, { count, endsInMs }) {
      const now = Date.now();
      database
        .prepare(
          "INSERT OR REPLACE INTO game_stats_rate_limits (bucket, request_count, window_started_at, expires_at) VALUES (?, ?, ?, ?)",
        )
        .bind(
          `${operation}:${await hmacDigest(env.IP_HASH_SECRET, clientIp)}`,
          count,
          new Date(now - RATE_LIMIT_WINDOW_MS + endsInMs).toISOString(),
          new Date(now + endsInMs).toISOString(),
        )
        .runSync();
    },
    close: () => database.close(),
  };
};
