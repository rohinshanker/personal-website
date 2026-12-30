import assert from "node:assert/strict";
import test from "node:test";

import "../scripts/home/games/rules.js";
import "../scripts/home/games/session.js";
import { settledTurn } from "./helpers/settled-turn.mjs";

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
const createStrictServer = async ({ descriptor } = {}) => {
  const issued = descriptor || (await descriptorFor());
  const requests = [];
  const holds = [];
  const faults = [];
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
    if (path.endsWith("/finish") || path.endsWith("/finish/continue")) {
      if (path.endsWith("/finish") && phase === "paused" && payload.inputs.length !== prefix.count)
        throw httpError(409);
      const eventId =
        payload.eventId || requests.find((entry) => entry.path.endsWith("/finish")).payload.eventId;
      return {
        completion: {
          id: "completion-transport-001",
          token: "synthetic-completion-proof",
          expiresAt: issued.expiresAt,
          elapsedMs: 9000,
          event: { id: eventId, game: "sudoku", metric: 9 },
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
    const fault = faults.find((entry) => !entry.used && path.endsWith(entry.suffix));
    if (fault) {
      fault.used = true;
      throw fault.error;
    }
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
    /** Fails the next requests whose path ends with `suffix`, one error each. */
    failNext: (suffix, ...errors) => {
      for (const error of errors) faults.push({ suffix, error, used: false });
    },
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

const flush = settledTurn;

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

/** Lets queued promises, hashing and microtasks run between clock steps. */
const settle = async () => {
  for (let round = 0; round < 8; round += 1) await flush();
};

/**
 * Settles until `condition()` holds, within a bound. A turn here waits out the
 * hash of a timing body's prefix, so the bound does not depend on the machine.
 */
const settleUntil = async (condition) => {
  for (let round = 0; round < 200 && !condition(); round += 1) await flush();
};

/**
 * Mocks timers and the wall clock, and drives `performance.now()`, the
 * session's monotonic clock, explicitly. `tick(ms)` moves all three together;
 * `setWallTime(ms)` moves only the wall clock, as a system time change does.
 */
const mockClock = (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let wall = Date.now();
  let monotonic = 0;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(performance, "now", () => monotonic);
  return {
    tick: (ms) => {
      wall += ms;
      monotonic += ms;
      t.mock.timers.tick(ms);
    },
    setWallTime: (ms) => {
      wall = ms;
    },
  };
};

/** Advances the mocked clocks in steps, settling the page's work after each. */
const advance = async (clock, ms, step = 50) => {
  for (let passed = 0; passed < ms; passed += step) {
    clock.tick(Math.min(step, ms - passed));
    await settle();
  }
};

const startedSession = async (server, options) => {
  const fixture = createSession(server, options);
  await fixture.session.issueGame(config);
  await fixture.session.resumeGame();
  fixture.session.recordInput({ op: "edit" });
  return fixture;
};

const requestsTo = (server, suffix) => server.requests.filter(({ path }) => path.endsWith(suffix));

test("a transient timing failure is retried with the identical request", async (t) => {
  const clock = mockClock(t);
  for (const fault of [
    new TypeError("Failed to fetch"),
    httpError(503),
    httpError(408),
    httpError(425),
  ]) {
    const server = await createStrictServer();
    const { session, errors } = await startedSession(server);
    server.failNext("/timing", fault);
    const pausing = session.pauseGame();
    await settleUntil(() => requestsTo(server, "/timing").length >= 2);
    assert.equal(requestsTo(server, "/timing").length, 2);
    await advance(clock, 250);
    assert.equal((await pausing)?.phase, "paused");
    const [, failed, retried] = requestsTo(server, "/timing");
    assert.deepEqual(retried.payload, failed.payload);
    assert.equal(retried.options.keepalive, true);
    assert.deepEqual(errors, []);
    assert.equal(session.hasIssuedGame(), true);
  }
});

test("finish and continuation retries keep their first attempts quick and identical", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const continued = { progress: { id: "progress-transport-1", token: "progress-proof-1" } };
  const original = server.request;
  let finishes = 0;
  server.request = async (path, payload, options) => {
    if (path.endsWith("/finish") && ++finishes === 2) {
      server.requests.push({ path, payload: structuredClone(payload), options });
      return continued;
    }
    return original(path, payload, options);
  };
  const { session } = await startedSession(server);
  server.failNext("/finish", new TypeError("Failed to fetch"));
  server.failNext("/finish/continue", httpError(502), httpError(429, { retryAfterMs: 2000 }));
  const finishing = session.claimCompletion().finish("event-transport-retry");
  await settle();
  assert.equal(requestsTo(server, "/finish").length, 1);
  await advance(clock, 200);
  assert.equal(requestsTo(server, "/finish").length, 1);
  await advance(clock, 50);
  assert.equal(requestsTo(server, "/finish").length, 2);
  // The continuation failed with a 502, then a 429 asking for two seconds,
  // which outlasts the second backoff step.
  assert.equal(requestsTo(server, "/finish/continue").length, 1);
  await advance(clock, 250);
  assert.equal(requestsTo(server, "/finish/continue").length, 2);
  await advance(clock, 1950);
  assert.equal(requestsTo(server, "/finish/continue").length, 2);
  await advance(clock, 50);
  assert.equal((await finishing).id, "completion-transport-001");
  const [first, second] = requestsTo(server, "/finish");
  assert.deepEqual(second.payload, first.payload);
  const continuations = requestsTo(server, "/finish/continue");
  assert.equal(continuations.length, 3);
  assert.deepEqual(continuations[2].payload, continuations[0].payload);
  assert.deepEqual(continuations[0].payload.progress, continued.progress);
});

test("other refusals are final and retries stop at their bounds", async (t) => {
  const clock = mockClock(t);
  for (const status of [400, 403, 404, 409, 413]) {
    const server = await createStrictServer();
    const { session, errors } = await startedSession(server);
    server.failNext("/timing", httpError(status));
    assert.equal(await session.pauseGame(), null);
    assert.equal(requestsTo(server, "/timing").length, 2);
    assert.equal(errors[0].error.status, status);
  }
  for (const status of [409, 422]) {
    const server = await createStrictServer();
    const { session } = await startedSession(server);
    server.failNext("/finish", httpError(status));
    await assert.rejects(session.claimCompletion().finish("event-final"), { status });
    assert.equal(requestsTo(server, "/finish").length, 1);
  }

  // Four retries at 250 ms, 1 s, 3 s and 8 s, then the last error.
  const persistent = await createStrictServer();
  const { session } = await startedSession(persistent);
  persistent.failNext("/finish", ...Array.from({ length: 6 }, () => httpError(503)));
  const finishing = session.claimCompletion().finish("event-persistent");
  const outcome = finishing.then(
    () => "resolved",
    (error) => error.status,
  );
  await advance(clock, 13_000, 250);
  assert.equal(await outcome, 503);
  assert.equal(requestsTo(persistent, "/finish").length, 5);

  // A Retry-After past the budget is not waited out.
  const limited = await createStrictServer();
  const limitedSession = await startedSession(limited);
  limited.failNext("/finish", httpError(429, { retryAfterMs: 3_600_000 }));
  await assert.rejects(limitedSession.session.claimCompletion().finish("event-limited"), {
    status: 429,
  });
  assert.equal(requestsTo(limited, "/finish").length, 1);
});

test("retries stop when the session expires or the game is dropped", async (t) => {
  const clock = mockClock(t);
  const expiring = await createStrictServer({
    descriptor: await descriptorFor({ expiresAt: new Date(Date.now() + 2000).toISOString() }),
  });
  const { session } = await startedSession(expiring);
  expiring.failNext("/finish", httpError(503), httpError(503), httpError(503));
  const outcome = session
    .claimCompletion()
    .finish("event-expiring")
    .then(
      () => "resolved",
      (error) => error.status,
    );
  await advance(clock, 6000);
  assert.equal(await outcome, 503);
  // 250 ms and 1 s fit before expiry; the 3 s wait ends after it.
  assert.equal(requestsTo(expiring, "/finish").length, 3);

  const dropped = await createStrictServer();
  const game = await startedSession(dropped);
  dropped.failNext("/timing", httpError(503));
  const pausing = game.session.pauseGame();
  await settle();
  game.session.dropSession();
  await advance(clock, 1000);
  assert.equal(await pausing, null);
  assert.equal(requestsTo(dropped, "/timing").length, 2);
});

test("dropping a game ends an in-flight timing request without a retry", async (t) => {
  mockClock(t);
  const server = await createStrictServer();
  const original = server.request;
  // As fetch does: an aborted signal rejects the request in flight.
  server.request = (path, payload, options = {}) =>
    path.endsWith("/timing") && payload.operation === "pause"
      ? new Promise((_resolve, reject) => {
          server.requests.push({ path, payload, options });
          options.signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        })
      : original(path, payload, options);
  const { session } = await startedSession(server);
  const pausing = session.pauseGame();
  await settle();
  session.dropSession();
  await settle();
  assert.equal(await pausing, null);
  assert.equal(requestsTo(server, "/timing").length, 2);
});

/** A session whose issuance request is scripted by `answer(attempt, options)`. */
const issuingSession = async ({ game = "sudoku", answer }) => {
  const issued = await descriptorFor(
    game === "sudoku" ? {} : { game, config: { boardSize: "16" } },
  );
  const requests = [];
  const errors = [];
  const state = { statsSession: "" };
  const session = createGameSession({
    game,
    getState: () => state,
    request: (path, _payload, options) => {
      requests.push({ path, options });
      return answer(requests.length, options, structuredClone(issued));
    },
    buildVersion: `sha256-${"a".repeat(64)}`,
    reportFailure: (error, details) => errors.push({ code: error.code, ...details }),
  });
  const issuing = session.issueGame(game === "sudoku" ? config : { boardSize: "16" });
  return { issuing, requests, errors, session };
};

const after = (ms, value) =>
  new Promise((resolve) => {
    setTimeout(() => resolve(value), ms);
  });

test("a board start waits ten seconds of connecting and retries a transient failure", async (t) => {
  const clock = mockClock(t);
  const slow = await issuingSession({
    answer: (_attempt, _options, issued) => after(5000, issued),
  });
  await advance(clock, 5000, 250);
  assert.ok(await slow.issuing);
  assert.deepEqual(slow.errors, []);

  const flaky = await issuingSession({
    answer: (attempt, _options, issued) =>
      attempt === 1 ? Promise.reject(httpError(503)) : after(1000, issued),
  });
  await advance(clock, 1250, 250);
  assert.ok(await flaky.issuing);
  assert.equal(flaky.requests.length, 2);
  assert.equal(flaky.requests[1].options.signal, flaky.requests[0].options.signal);

  const hung = await issuingSession({ answer: () => new Promise(() => {}) });
  await advance(clock, 9750, 250);
  assert.deepEqual(hung.errors, []);
  await advance(clock, 250);
  assert.equal(await hung.issuing, null);
  assert.deepEqual(hung.errors, [{ code: "request-timeout", stage: "issue" }]);
  assert.equal(hung.requests[0].options.signal.aborted, true);
});

test("waiting on a release is not charged to the start, and offline starts at once", async (t) => {
  const clock = mockClock(t);
  // The adapter waits out a 409 for thirty seconds, then the board arrives.
  const released = await issuingSession({
    answer: async (_attempt, { onReleaseWait }, issued) => {
      await after(2000);
      onReleaseWait(true);
      onReleaseWait(true);
      await after(30_000);
      onReleaseWait(false);
      onReleaseWait(false);
      return after(7000, issued);
    },
  });
  await advance(clock, 39_000, 500);
  assert.ok(await released.issuing);
  assert.deepEqual(released.errors, []);

  // Charged time still adds up across the wait: 6 s before it, 4 s after.
  const charged = await issuingSession({
    answer: async (_attempt, { onReleaseWait }) => {
      await after(6000);
      onReleaseWait(true);
      await after(30_000);
      onReleaseWait(false);
      return new Promise(() => {});
    },
  });
  await advance(clock, 39_750, 250);
  assert.deepEqual(charged.errors, []);
  await advance(clock, 250);
  assert.equal(await charged.issuing, null);
  assert.deepEqual(charged.errors, [{ code: "request-timeout", stage: "issue" }]);

  const offline = await issuingSession({
    answer: () => Promise.reject(Object.assign(new Error("Offline"), { code: "offline" })),
  });
  assert.equal(await offline.issuing, null);
  assert.equal(offline.requests.length, 1);
  assert.deepEqual(offline.errors, [{ code: "offline", stage: "issue" }]);
});

test("snake keeps an unbounded start but retries it, and timing failures name their stage", async (t) => {
  const clock = mockClock(t);
  const snake = await issuingSession({
    game: "snake",
    answer: (attempt, _options, issued) =>
      attempt === 1 ? Promise.reject(new TypeError("Failed to fetch")) : after(20_000, issued),
  });
  await advance(clock, 20_250, 250);
  assert.ok(await snake.issuing);
  assert.equal(snake.requests.length, 2);

  const server = await createStrictServer();
  const { session, errors } = await startedSession(server);
  server.failNext("/timing", httpError(409));
  await session.pauseGame();
  assert.equal(errors[0].details.stage, "timing");
});

test("a finish hands over what resumes it and is sent with keepalive when it fits", async () => {
  const server = await createStrictServer();
  const { session } = await startedSession(server);
  const snapshots = [];
  const claim = session.claimCompletion();
  await claim.finish("event-transport-keepalive", {
    terminalTick: 4,
    onRequest: (verification) => snapshots.push(verification),
  });
  const [finish] = requestsTo(server, "/finish");
  assert.equal(finish.options.keepalive, true);
  assert.deepEqual(snapshots, [
    {
      sessionId: server.issued.id,
      expiresAt: server.issued.expiresAt,
      continuationLimit: 4,
      payload: finish.payload,
    },
  ]);
  assert.equal(snapshots[0].payload.terminalTick, 4);

  // A replay past the browser's keepalive body limit is sent without it.
  const large = await createStrictServer();
  const big = await startedSession(large);
  for (let index = 0; index < 2500; index += 1) big.session.recordInput({ op: "edit", index });
  await big.session.claimCompletion().finish("event-transport-large");
  const [largeFinish] = requestsTo(large, "/finish");
  assert.ok(JSON.stringify(largeFinish.payload).length > 60 * 1024);
  assert.equal(largeFinish.options.keepalive, false);
});

test("a stored verification resumes by resending its exact finish", async () => {
  const { finishIssuedGame } = globalThis.homeGameSession;
  const issued = await descriptorFor();
  const payload = {
    eventId: "event-transport-resumed",
    session: { id: issued.id, token: issued.token },
    gameId: issued.id,
    rulesVersion: 1,
    replayVersion: 1,
    inputs: [{ op: "edit", seq: 1 }],
    timingRevision: 1,
  };
  const requests = [];
  const answers = [
    // The job the closed page started is still running.
    { progress: { id: "progress-transport-2", token: "progress-proof-2" } },
    {
      completion: {
        id: "completion-transport-resumed",
        token: "synthetic-completion-proof",
        expiresAt: issued.expiresAt,
        elapsedMs: 9000,
        event: { id: payload.eventId, game: "sudoku", metric: 9 },
      },
    },
  ];
  const completion = await finishIssuedGame({
    game: "sudoku",
    request: async (path, body, options) => {
      requests.push({ path, body, options });
      return answers.shift();
    },
    sessionId: issued.id,
    expiresAt: issued.expiresAt,
    continuationLimit: 2,
    payload,
  });
  assert.equal(completion.id, "completion-transport-resumed");
  assert.deepEqual(
    requests.map(({ path }) => path),
    [`/sessions/${issued.id}/finish`, `/sessions/${issued.id}/finish/continue`],
  );
  assert.deepEqual(requests[0].body, payload);
  assert.deepEqual(requests[1].body, {
    session: payload.session,
    progress: { id: "progress-transport-2", token: "progress-proof-2" },
  });
  await assert.rejects(
    finishIssuedGame({
      game: "minesweeper",
      request: async () => ({ completion: { ...completion, event: { ...completion.event } } }),
      sessionId: issued.id,
      expiresAt: issued.expiresAt,
      continuationLimit: 2,
      payload,
    }),
    /receipt/,
  );
});

test("a resume retries a failure inside its first two seconds", async (t) => {
  const clock = mockClock(t);
  // The move made meanwhile joins after the acknowledgment.
  const fast = await createStrictServer();
  const quick = createSession(fast);
  await quick.session.issueGame(config);
  fast.failNext("/timing", httpError(503), new TypeError("Failed to fetch"));
  const resuming = quick.session.resumeGame();
  quick.session.recordInput({ op: "early" });
  await advance(clock, 1500);
  assert.equal((await resuming)?.phase, "running");
  assert.equal(requestsTo(fast, "/timing").length, 3);
  assert.deepEqual(quick.errors, []);
  await quick.session.claimCompletion().finish("event-resume-fast");
  assert.deepEqual(fast.finishInputs(), ["early"]);
});

// The Worker would start its clock only when a late resume arrived, so a
// Retry-After or an attempt that ends past two seconds is final, and play made
// meanwhile can never be appended after a later acknowledgment.
test("a resume refused with a long Retry-After is final", async (t) => {
  const clock = mockClock(t);
  const limited = await createStrictServer();
  const refused = createSession(limited);
  await refused.session.issueGame(config);
  limited.failNext("/timing", httpError(429, { retryAfterMs: 20_000 }));
  const refusedResume = refused.session.resumeGame();
  refused.session.recordInput({ op: "uncharged" });
  await advance(clock, 25_000, 1000);
  assert.equal(await refusedResume, null);
  assert.equal(requestsTo(limited, "/timing").length, 1);
  assert.equal(refused.session.hasIssuedGame(), false);
  assert.equal(refused.errors[0].details.stage, "timing");
  assert.equal(refused.errors[0].error.status, 429);
});

test("a resume attempt that fails after two seconds is final", async (t) => {
  const clock = mockClock(t);
  const stalled = await createStrictServer();
  const slow = createSession(stalled);
  await slow.session.issueGame(config);
  const held = stalled.hold("/timing", "resume");
  stalled.failNext("/timing", httpError(503));
  const slowResume = slow.session.resumeGame();
  await held.sent.promise;
  await advance(clock, 2500);
  held.release.resolve();
  await advance(clock, 5000);
  assert.equal(await slowResume, null);
  assert.equal(requestsTo(stalled, "/timing").length, 1);
  assert.equal(slow.session.hasIssuedGame(), false);
});

test("a pause, which only charges more time, keeps the longer retry budget", async (t) => {
  const clock = mockClock(t);
  const pausing = await createStrictServer();
  const paused = await startedSession(pausing);
  pausing.failNext("/timing", httpError(429, { retryAfterMs: 20_000 }));
  const pause = paused.session.pauseGame();
  await advance(clock, 20_500, 500);
  assert.equal((await pause)?.phase, "paused");
  assert.equal(requestsTo(pausing, "/timing").length, 3);
});

// The two seconds run from when play resumed, not from the resume's first
// send: a queue, a hash or a late retry timer cannot stretch them.
test("a resume queued behind a pause whose answer is lost is not sent after two seconds", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = await startedSession(server);
  const held = server.hold("/timing", "pause");
  server.failNext("/timing", httpError(503));
  const pausing = session.pauseGame();
  await held.sent.promise;
  const resuming = session.resumeGame();
  session.recordInput({ op: "uncharged" });
  await advance(clock, 3000);
  held.release.resolve();
  await advance(clock, 1000);
  assert.equal((await pausing)?.phase, "paused");
  assert.equal(await resuming, null);
  assert.deepEqual(server.timingCalls(), [
    ["resume", 0],
    ["pause", 1],
    ["pause", 1],
  ]);
  assert.equal(session.hasIssuedGame(), false);
  assert.equal(errors[0].details.stage, "timing");
  assert.equal(errors[0].error.code, "request-timeout");
  await assert.rejects(session.claimCompletion().finish("event-resume-queued"), {
    code: "request-timeout",
  });
  assert.equal(requestsTo(server, "/finish").length, 0);
});

test("a resume queued for under two seconds behind a retried pause is sent", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = await startedSession(server);
  const held = server.hold("/timing", "pause");
  server.failNext("/timing", httpError(503));
  const pausing = session.pauseGame();
  await held.sent.promise;
  const resuming = session.resumeGame();
  session.recordInput({ op: "charged" });
  await advance(clock, 1000);
  held.release.resolve();
  // Past the pause's 250 ms retry, then no further clock: the resume's hash
  // runs in real time and must not be charged mocked time.
  await settle();
  await advance(clock, 300);
  assert.equal((await pausing)?.phase, "paused");
  assert.equal((await resuming)?.phase, "running");
  assert.deepEqual(errors, []);
  await session.claimCompletion().finish("event-resume-queued-briefly");
  assert.deepEqual(server.finishInputs(), ["edit", "charged"]);
});

test("a retry timer that runs late does not send a resume past two seconds", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  server.failNext("/timing", httpError(503));
  const resuming = session.resumeGame();
  await settleUntil(() => requestsTo(server, "/timing").length === 1);
  await settle();
  // The 250 ms retry timer fires five seconds late, as a throttled tab's can.
  clock.tick(5000);
  await settle();
  assert.equal(await resuming, null);
  assert.equal(requestsTo(server, "/timing").length, 1);
  assert.equal(errors[0].error.status, 503);
  assert.equal(session.hasIssuedGame(), false);
});

test("a finish that needs a resume after a slow pause is not sent past two seconds", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session } = await startedSession(server);
  const held = server.hold("/timing", "pause");
  server.failNext("/timing", httpError(503));
  const pausing = session.pauseGame();
  await held.sent.promise;
  session.recordInput({ op: "while-paused" });
  const outcome = session
    .claimCompletion()
    .finish("event-resume-implicit")
    .then(
      () => "sent",
      (error) => error.code,
    );
  await advance(clock, 3000);
  held.release.resolve();
  await advance(clock, 1000);
  assert.equal((await pausing)?.phase, "paused");
  assert.equal(await outcome, "request-timeout");
  assert.deepEqual(
    server.timingCalls().map(([operation]) => operation),
    ["resume", "pause", "pause"],
  );
  assert.equal(requestsTo(server, "/finish").length, 0);
});

// Play before the session exists is play the server could never charge, so
// such a resume ends the game local-only once its two seconds pass.
test("a resume requested before its session is issued is not sent past two seconds", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  const held = server.hold("/sessions", undefined);
  const issuing = session.issueGame(config);
  await held.sent.promise;
  const resuming = session.resumeGame();
  await advance(clock, 5000);
  held.release.resolve();
  assert.ok(await issuing);
  assert.equal(await resuming, null);
  assert.equal(requestsTo(server, "/timing").length, 0);
  assert.equal(errors[0].error.code, "request-timeout");
  assert.equal(session.hasIssuedGame(), false);
});

test("a resume keeps the time it was requested however late its queue runs", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  const resuming = session.resumeGame();
  // The page is blocked for five seconds before any promise reaction runs.
  clock.tick(5000);
  await settle();
  assert.equal(await resuming, null);
  assert.equal(requestsTo(server, "/timing").length, 0);
  assert.equal(errors[0].error.code, "request-timeout");
});

// The resume's deadline runs on the monotonic clock, so a system time change
// can neither let a late retry through nor refuse a timely one.
test("a wall clock moved back does not let a late resume retry through", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  server.failNext("/timing", httpError(503));
  const resuming = session.resumeGame();
  await settleUntil(() => requestsTo(server, "/timing").length === 1);
  await settle();
  clock.setWallTime(Date.now() - 60 * 60 * 1000);
  clock.tick(5000);
  await settle();
  assert.equal(await resuming, null);
  assert.equal(requestsTo(server, "/timing").length, 1);
  assert.equal(errors[0].error.status, 503);
});

test("a wall clock moved forward does not refuse a timely resume retry", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  server.failNext("/timing", httpError(503));
  const resuming = session.resumeGame();
  await settleUntil(() => requestsTo(server, "/timing").length === 1);
  await settle();
  clock.setWallTime(Date.now() + 10 * 60 * 1000);
  await advance(clock, 300);
  assert.equal((await resuming)?.phase, "running");
  assert.equal(requestsTo(server, "/timing").length, 2);
  assert.deepEqual(errors, []);
});

test("a resume whose retry could only start past two seconds fails at once", async (t) => {
  mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = createSession(server);
  await session.issueGame(config);
  server.failNext("/timing", httpError(503, { retryAfterMs: 2500 }));
  const resuming = session.resumeGame();
  await settleUntil(() => errors.length > 0);
  assert.equal(errors[0].error.status, 503);
  assert.equal(session.hasIssuedGame(), false);
  assert.equal(await resuming, null);
});

test("the longer retry budgets are not cut short by a wall clock moved forward", async (t) => {
  const clock = mockClock(t);
  const server = await createStrictServer();
  const { session, errors } = await startedSession(server);
  const held = server.hold("/timing", "pause");
  server.failNext("/timing", httpError(503));
  const pausing = session.pauseGame();
  await held.sent.promise;
  // The system time jumps while the pause travels, then the pause fails.
  clock.setWallTime(Date.now() + 10 * 60 * 1000);
  held.release.resolve();
  await settle();
  await advance(clock, 300);
  assert.equal((await pausing)?.phase, "paused");
  assert.deepEqual(errors, []);

  const flaky = await issuingSession({
    answer: (attempt, _options, issued) => {
      if (attempt > 1) return Promise.resolve(issued);
      clock.setWallTime(Date.now() + 10 * 60 * 1000);
      return Promise.reject(httpError(503));
    },
  });
  await advance(clock, 300);
  assert.ok(await flaky.issuing);
  assert.equal(flaky.requests.length, 2);
});
