import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const workerPackageUrl = new URL("../workers/game-stats/package.json", import.meta.url);
const workerRequire = createRequire(workerPackageUrl);
const { Miniflare, NoOpLog } = await import(pathToFileURL(workerRequire.resolve("miniflare")).href);

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const fixtureEntrypoint = fileURLToPath(
  new URL("./fixtures/game-stats-verification-worker.mjs", import.meta.url),
);
const migrations = [
  "0001_create_game_stats.sql",
  "0002_add_game_stat_security.sql",
  "0003_add_sudoku_puzzle_identity.sql",
  "0004_optimize_stats_aggregation.sql",
  "0005_add_verified_game_results.sql",
  "0006_add_social_post_reactions.sql",
  "0007_add_social_profiles.sql",
].map((name) => new URL(`../workers/game-stats/migrations/${name}`, import.meta.url));
const origin = "https://rohin.shanker.me";
const buildVersion = `sha256-${"b".repeat(64)}`;
const versions = {
  resultProtocol: 2,
  rulesVersion: 1,
  replayVersion: 1,
  generatorVersion: 1,
};

const createRuntime = () =>
  new Miniflare({
    modules: true,
    modulesRoot: repositoryRoot,
    scriptPath: fixtureEntrypoint,
    compatibilityDate: "2026-07-21",
    d1Databases: { personal_site_game_stats: "verified-results-runtime" },
    bindings: {
      ALLOWED_ORIGIN: origin,
      EVENT_SIGNING_SECRET: "test-runtime-verification-signing-secret",
      IP_HASH_SECRET: "test-runtime-verification-ip-secret",
      GAME_BUILD_VERSION: buildVersion,
    },
    log: new NoOpLog(),
  });

const post = (runtime, path, body) =>
  runtime.dispatchFetch(`https://stats.example.test${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "CF-Connecting-IP": "203.0.113.92",
    },
    body: JSON.stringify(body),
  });

test("workerd bounds and completes a near-limit replay with real D1", async (t) => {
  const runtime = createRuntime();
  t.after(() => runtime.dispose());
  const database = await runtime.getD1Database("personal_site_game_stats");
  for (const migration of migrations) {
    const sql = readFileSync(migration, "utf8").replace(/^\s*--.*$/gm, "");
    const triggers = Array.from(
      sql.matchAll(/CREATE TRIGGER[\s\S]*?\nEND;/gi),
      (match) => match[0],
    );
    const statements = sql
      .replace(/CREATE TRIGGER[\s\S]*?\nEND;/gi, "")
      .split(";")
      .map((statement) => statement.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    for (const statement of [...statements, ...triggers]) {
      await database.prepare(statement).run();
    }
  }

  const issuedResponse = await post(runtime, "/sessions", {
    ...versions,
    game: "minesweeper",
    config: { difficulty: "beginner" },
    buildVersion,
    firstCell: 0,
  });
  assert.equal(issuedResponse.status, 201, await issuedResponse.clone().text());
  const issued = await issuedResponse.json();
  assert.equal(issued.limits.continuations, 8192);
  assert.equal(issued.limits.timingRevisions, 900);
  const emptyHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("[]"));
  const inputHash = Array.from(new Uint8Array(emptyHash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const started = await post(runtime, `/sessions/${issued.id}/timing`, {
    session: { id: issued.id, token: issued.token },
    operation: "resume",
    expectedRevision: 0,
    inputCount: 0,
    inputHash,
  });
  assert.equal(started.status, 200, await started.clone().text());

  const inputs = Array.from({ length: 8_000 }, (_, index) => ({
    seq: index + 1,
    op: "a",
  }));
  const finishPayload = {
    eventId: "runtime-event-verified-0001",
    session: { id: issued.id, token: issued.token },
    gameId: issued.id,
    rulesVersion: 1,
    replayVersion: 1,
    inputs,
    timingRevision: 1,
  };
  const encodedBytes = new TextEncoder().encode(JSON.stringify(finishPayload)).byteLength;
  assert.ok(encodedBytes < 256 * 1024, `fixture body is ${encodedBytes} bytes`);
  const requestWallTimes = [];
  const synchronousWallTimes = [];
  const preparationWallTimes = [];
  const replayWallTimes = [];
  const cloneWallTimes = [];
  const transitionWallTimes = [];
  const inputCanonicalWallTimes = [];
  const serializationWallTimes = [];
  const startedAt = performance.now();
  let requestStartedAt = performance.now();
  let finished = await post(runtime, `/sessions/${issued.id}/finish`, finishPayload);
  requestWallTimes.push(performance.now() - requestStartedAt);
  assert.equal(finished.status, 202, await finished.clone().text());
  let continuationCount = 0;
  let chargedWork = 0;
  let operations = 0;
  while (finished.status === 202) {
    assert.ok(continuationCount < 8192, "continuation loop stayed within the signed job cap");
    const { progress } = await finished.json();
    requestStartedAt = performance.now();
    finished = await post(runtime, `/sessions/${issued.id}/finish/continue`, {
      session: { id: issued.id, token: issued.token },
      progress,
    });
    requestWallTimes.push(performance.now() - requestStartedAt);
    const batchOperations = Number(finished.headers.get("X-Test-Replay-Operations"));
    const batchWork = Number(finished.headers.get("X-Test-Replay-Work"));
    assert.ok(
      Number.isSafeInteger(batchOperations) && batchOperations >= 0 && batchOperations <= 32,
    );
    assert.ok(Number.isSafeInteger(batchWork) && batchWork >= 0 && batchWork <= 40_000);
    operations += batchOperations;
    chargedWork += batchWork;
    const samples = [
      [preparationWallTimes, "X-Test-Replay-Preparation-Wall-Ms"],
      [replayWallTimes, "X-Test-Replay-Wall-Ms"],
      [cloneWallTimes, "X-Test-Replay-Clone-Wall-Ms"],
      [transitionWallTimes, "X-Test-Replay-Transition-Wall-Ms"],
      [inputCanonicalWallTimes, "X-Test-Replay-Input-Canonical-Wall-Ms"],
      [serializationWallTimes, "X-Test-Replay-Serialization-Wall-Ms"],
      [synchronousWallTimes, "X-Test-Replay-Synchronous-Wall-Ms"],
    ];
    for (const [target, header] of samples) {
      const rawValue = finished.headers.get(header);
      const value = Number(rawValue);
      if (rawValue !== null && Number.isFinite(value) && value >= 0) target.push(value);
    }
    continuationCount += 1;
  }
  const elapsedMs = performance.now() - startedAt;
  assert.equal(finished.status, 200, await finished.clone().text());
  const result = await finished.json();
  assert.equal(result.completion.event.id, finishPayload.eventId);
  assert.equal(result.completion.event.metricKind, "seconds");
  assert.equal(operations, inputs.length);
  assert.equal(chargedWork, inputs.length * 200);
  assert.ok(synchronousWallTimes.length > 0);
  const sortedWallTimes = requestWallTimes.toSorted((a, b) => a - b);
  const p95WallMs = sortedWallTimes[Math.floor(sortedWallTimes.length * 0.95)];
  const maximumWallMs = sortedWallTimes.at(-1);
  const maximumSynchronousWallMs = Math.max(...synchronousWallTimes);
  t.diagnostic(
    `verified ${inputs.length} inputs / 1,600,000 charged engine work / ` +
      `${encodedBytes} request bytes over ${continuationCount} bounded continuations ` +
      `in ${elapsedMs.toFixed(1)} ms total workerd wall time; ` +
      `p95 ${p95WallMs.toFixed(1)} ms / max ${maximumWallMs.toFixed(1)} ms per request ` +
      `(wall time, not production CPU time); max synchronous stages ` +
      `prepare ${Math.max(...preparationWallTimes).toFixed(1)} ms / ` +
      `replay ${Math.max(...replayWallTimes).toFixed(1)} ms / ` +
      `clone ${Math.max(...cloneWallTimes).toFixed(1)} ms / ` +
      `transition ${Math.max(...transitionWallTimes).toFixed(1)} ms / ` +
      `input canonical ${Math.max(...inputCanonicalWallTimes).toFixed(1)} ms / ` +
      `serialize ${Math.max(...serializationWallTimes).toFixed(1)} ms / ` +
      `combined ${maximumSynchronousWallMs.toFixed(1)} ms`,
  );
  // The counts above cannot see a batch that grows slow. The median can, and a
  // busy machine moves only the samples it preempts, which the median ignores.
  const medianSynchronousWallMs = synchronousWallTimes.toSorted((a, b) => a - b)[
    Math.floor(synchronousWallTimes.length / 2)
  ];
  assert.ok(
    medianSynchronousWallMs < 10,
    `a typical bounded batch spent ${medianSynchronousWallMs.toFixed(1)} ms in synchronous stages`,
  );

  const completionCount = await database
    .prepare("SELECT COUNT(*) AS count FROM verified_game_completions")
    .first("count");
  assert.equal(Number(completionCount), 1);
  const progressRows = await database
    .prepare(`
    SELECT revision, input_cursor
    FROM verified_completion_progress
    ORDER BY revision
  `)
    .all();
  assert.ok(progressRows.results.length <= 8193);
  for (let index = 1; index < progressRows.results.length; index += 1) {
    assert.ok(
      Number(progressRows.results[index].input_cursor) -
        Number(progressRows.results[index - 1].input_cursor) <=
        32,
      "a continuation advanced no more than the production action bound",
    );
  }
  const replayChunkBounds = await database
    .prepare(`
    SELECT COUNT(*) AS count, MAX(LENGTH(canonical_inputs)) AS maximum_bytes
    FROM verified_completion_replay_chunks
  `)
    .first();
  assert.equal(Number(replayChunkBounds.count), 250);
  assert.ok(Number(replayChunkBounds.maximum_bytes) < 64 * 1024);

  const oversized = await post(runtime, `/sessions/${issued.id}/finish`, {
    padding: "x".repeat(256 * 1024),
  });
  assert.equal(oversized.status, 413);
  assert.deepEqual(await oversized.json(), {
    ok: false,
    error: "Request body is too large",
    code: "replay-limit",
  });
});
