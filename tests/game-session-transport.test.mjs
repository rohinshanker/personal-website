import assert from "node:assert/strict";
import test from "node:test";

import "../scripts/home/games/rules.js";
import "../scripts/home/games/session.js";

const rules = globalThis.homeGameRules;
const { createGameSession, replayHash } = globalThis.homeGameSession;
const config = { difficulty: "easy" };

const deferred = () => {
  let resolve;
  const promise = new Promise((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
};

const httpError = (status, extra = {}) =>
  Object.assign(new Error(`HTTP ${status}`), { status, code: "", retryAfterMs: 0, ...extra });

const descriptorFor = async (overrides = {}) => {
  const initial = { values: [0, 1], seed: 17 };
  return {
    id: "session-transport-001",
    gameId: "session-transport-001",
    token: "synthetic-session-proof",
    game: "sudoku",
    config,
    resultProtocol: 2,
    rulesVersion: 1,
    replayVersion: 1,
    generatorVersion: 1,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    initial,
    initialCommitment: await replayHash(initial),
    timing: { revision: 0, phase: "ready", elapsedMs: 0 },
    limits: { ...rules.GAME_RULE_LIMITS.sudoku, continuations: 4 },
    ...overrides,
  };
};

/**
 * A server that keeps the Worker's timing contract: revisions advance one at a
 * time, a pause commits its prefix, and a resume must present exactly that
 * prefix. `hold(path, operation)` returns a deferred that delays one answer.
 */
const createStrictServer = async ({ descriptor, faults = [] } = {}) => {
  const issued = descriptor || (await descriptorFor());
  const requests = [];
  const holds = [];
  let revision = 0;
  let phase = "ready";
  let prefix = null;
  const answer = async (path, payload) => {
    if (path === "/sessions") return structuredClone(issued);
    if (path.endsWith("/timing")) {
      if (payload.expectedRevision !== revision) throw httpError(409);
      if (payload.operation === "pause") {
        if (phase !== "running") throw httpError(409);
        prefix = { count: payload.inputCount, hash: payload.inputHash };
        phase = "paused";
      } else {
        if (prefix && (payload.inputCount !== prefix.count || payload.inputHash !== prefix.hash)) {
          throw Object.assign(httpError(409), {
            message: "Resume must preserve the acknowledged replay prefix",
          });
        }
        phase = "running";
      }
      revision += 1;
      return { ok: true, timing: { revision, phase, elapsedMs: 1000 } };
    }
    if (path.endsWith("/finish")) {
      if (phase === "paused" && payload.inputs.length !== prefix.count) throw httpError(409);
      return {
        completion: {
          id: "completion-transport-001",
          token: "synthetic-completion-proof",
          expiresAt: issued.expiresAt,
          elapsedMs: 9000,
          event: { id: payload.eventId, game: "sudoku", metric: 9 },
        },
      };
    }
    throw new Error(`Unexpected route ${path}`);
  };
  const request = async (path, payload, options = {}) => {
    requests.push({ path, payload: structuredClone(payload), options });
    const hold = holds.find(
      (entry) => !entry.used && path.endsWith(entry.path) && entry.operation === payload?.operation,
    );
    if (hold) {
      hold.used = true;
      hold.sent.resolve();
      await hold.release.promise;
    }
    const fault = faults.shift();
    if (fault) throw fault;
    return answer(path, payload);
  };
  return {
    issued,
    requests,
    request,
    timingCalls: () =>
      requests
        .filter(({ path }) => path.endsWith("/timing"))
        .map(({ payload }) => [payload.operation, payload.inputCount]),
    finishInputs: () =>
      requests.find(({ path }) => path.endsWith("/finish"))?.payload.inputs.map(({ op }) => op),
    hold: (path, operation) => {
      const entry = { path, operation, used: false, sent: deferred(), release: deferred() };
      holds.push(entry);
      return entry;
    },
  };
};

const createSession = (server, { game = "sudoku" } = {}) => {
  const state = { statsSession: "" };
  const errors = [];
  const session = createGameSession({
    game,
    getState: () => state,
    request: server.request,
    buildVersion: `sha256-${"a".repeat(64)}`,
    reportFailure: (error, details) => errors.push({ error, details }),
  });
  return { session, state, errors };
};

const flush = () => new Promise(setImmediate);

test("an entry during an in-flight pause joins only the replay after the resume", async () => {
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  await session.resumeGame();
  session.recordInput({ op: "first" });
  const pause = server.hold("/timing", "pause");
  const pausing = session.pauseGame();
  await pause.sent.promise;
  const resuming = session.resumeGame();
  assert.equal(session.recordInput({ op: "during-pause" }), true);
  pause.release.resolve();
  await pausing;
  await resuming;
  assert.deepEqual(errors, []);
  assert.deepEqual(server.timingCalls(), [
    ["resume", 0],
    ["pause", 1],
    ["resume", 1],
  ]);
  assert.deepEqual(
    session.exportGame().inputs.map(({ op, seq }) => [op, seq]),
    [
      ["first", 1],
      ["during-pause", 2],
    ],
  );
  await session.claimCompletion().finish("event-transport-pause");
  assert.deepEqual(server.finishInputs(), ["first", "during-pause"]);
});

test("pause-resume chains release each input after the resume that follows its pause", async () => {
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  await session.resumeGame();
  session.recordInput({ op: "before" });
  const steps = [
    session.pauseGame(),
    session.recordInput({ op: "a" }),
    session.resumeGame(),
    session.recordInput({ op: "b" }),
    session.pauseGame(),
    session.recordInput({ op: "c" }),
    session.resumeGame(),
  ];
  await Promise.all(steps);
  assert.deepEqual(errors, []);
  // "a" and "b" were recorded before the second pause was requested, so that
  // pause describes them; "c" waits for the resume after it.
  assert.deepEqual(server.timingCalls(), [
    ["resume", 0],
    ["pause", 1],
    ["resume", 1],
    ["pause", 3],
    ["resume", 3],
  ]);
  await session.claimCompletion().finish("event-transport-chain");
  assert.deepEqual(server.finishInputs(), ["before", "a", "b", "c"]);
});

test("a skipped pause releases the inputs it held", async () => {
  const server = await createStrictServer();
  const { session } = createSession(server);
  await session.issueGame(config);
  await session.resumeGame();
  // Claimed before the queued pause runs, so the pause is skipped, and the
  // entry it held has to reach the terminal replay.
  const pausing = session.pauseGame();
  session.recordInput({ op: "final" });
  const completed = session.claimCompletion().finish("event-transport-skipped");
  assert.equal(await pausing, null);
  await completed;
  assert.deepEqual(server.finishInputs(), ["final"]);
  assert.deepEqual(server.timingCalls(), [["resume", 0]]);

  // A pause that arrives while the game is already paused describes nothing.
  const already = await createStrictServer();
  const second = createSession(already);
  await second.session.issueGame(config);
  await second.session.resumeGame();
  await second.session.pauseGame();
  await second.session.pauseGame();
  second.session.recordInput({ op: "after" });
  await second.session.resumeGame();
  await flush();
  assert.deepEqual(already.timingCalls(), [
    ["resume", 0],
    ["pause", 0],
    ["resume", 0],
  ]);
  assert.deepEqual(
    second.session.exportGame().inputs.map(({ op }) => op),
    ["after"],
  );
});
