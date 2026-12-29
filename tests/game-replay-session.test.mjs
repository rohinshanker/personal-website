import assert from "node:assert/strict";
import test from "node:test";

import "../scripts/home/games/rules.js";
import "../scripts/home/games/session.js";

const rules = globalThis.homeGameRules;
const { createGameSession, replayHash, normalizeIssuedGame, normalizeIssuedTiming } =
  globalThis.homeGameSession;
const config = { difficulty: "easy" };
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  return { promise, resolve, reject };
};

const makeDescriptor = async (overrides = {}) => {
  const initial = { values: [0, 1], seed: 17 };
  return {
    id: "session-replay-001",
    gameId: "session-replay-001",
    token: "synthetic-session-proof",
    game: "sudoku",
    config,
    resultProtocol: 2,
    rulesVersion: 1,
    replayVersion: 1,
    generatorVersion: 1,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    initial,
    initialCommitment: await replayHash(initial),
    timing: { revision: 0, phase: "ready", elapsedMs: 0 },
    limits: { ...rules.GAME_RULE_LIMITS.sudoku },
    ...overrides,
  };
};

const harness = async ({ descriptor = null, intercept } = {}) => {
  const issued = descriptor || (await makeDescriptor());
  const state = { statsSession: "" };
  const requests = [];
  const errors = [];
  let timing = issued.timing;
  const request = async (path, payload, options = {}) => {
    requests.push({ path, payload: structuredClone(payload), options });
    const intercepted = intercept?.(path, payload, options);
    if (intercepted !== undefined) return intercepted;
    if (path === "/sessions") return structuredClone(issued);
    if (path.endsWith("/timing")) {
      timing = {
        revision: timing.revision + 1,
        phase: payload.operation === "pause" ? "paused" : "running",
        elapsedMs: 2500,
      };
      return { ok: true, timing };
    }
    if (path.endsWith("/restore")) return { ...structuredClone(issued), timing };
    if (path.endsWith("/finish"))
      return {
        ok: true,
        completion: {
          id: "completion-replay-001",
          token: "synthetic-completion-proof",
          expiresAt: issued.expiresAt,
          elapsedMs: 32000,
          event: {
            id: payload.eventId,
            game: "sudoku",
            type: "win",
            difficulty: "easy",
            hintBucket: "noHints",
            metric: 32,
            metricKind: "seconds",
            occurredAt: "2026-10-06T12:00:00.000Z",
          },
        },
      };
    throw new Error(`Unexpected route ${path}`);
  };
  const session = createGameSession({
    game: "sudoku",
    getState: () => state,
    request,
    buildVersion: `sha256-${"a".repeat(64)}`,
    reportFailure: (error) => errors.push(error),
  });
  return { session, state, requests, errors, issued };
};

test("issued session binds ordered inputs and immutable pause prefixes", async () => {
  const { session, state, requests } = await harness();
  const issued = await session.issueGame(config);
  assert.equal(state.statsSession, issued.sessionKey);
  assert.equal(session.hasIssuedGame(), true);
  session.recordInput({ op: "edit", index: 2, value: "3" });
  await session.resumeGame();
  session.recordInput({ op: "edit", index: 3, value: "4" });
  await session.pauseGame();
  const paused = session.exportGame();
  session.recordInput({ op: "edit", index: 4, value: "5" });
  await session.resumeGame();
  const calls = requests.filter(({ path }) => path.endsWith("/timing"));
  assert.equal(calls[0].payload.inputCount, 0);
  assert.equal(calls[0].payload.inputHash, await replayHash([]));
  assert.equal(calls[1].payload.inputCount, 2);
  assert.equal(calls[1].options.keepalive, true);
  assert.equal(calls[2].payload.inputHash, await replayHash(paused.inputs));
  assert.deepEqual(
    session.exportGame().inputs.map(({ seq }) => seq),
    [1, 2, 3],
  );
  paused.inputs[0].value = "9";
  assert.equal(session.exportGame().inputs[0].value, "3");
});

test("claiming is synchronous, survives reset and reserves one immutable finish", async () => {
  const pendingFinish = deferred();
  const { session, state, requests, issued } = await harness({
    intercept: (path) => (path.endsWith("/finish") ? pendingFinish.promise : undefined),
  });
  await session.issueGame(config);
  await session.resumeGame();
  session.recordInput({ op: "edit", index: 1, value: "2" });
  const claim = session.claimCompletion();
  assert.equal(state.statsSession, "");
  assert.equal(session.claimCompletion(), null);
  const result = claim.finish("event-replay-001");
  assert.equal(claim.finish("event-replay-001"), result);
  assert.throws(() => claim.finish("event-replay-002"), /different result/);
  await session.issueGame(config);
  session.dropSession();
  pendingFinish.resolve({
    completion: {
      id: "completion-replay-001",
      token: "synthetic-completion-proof",
      expiresAt: issued.expiresAt,
      elapsedMs: 32000,
      event: { id: "event-replay-001", game: "sudoku", metric: 32 },
    },
  });
  assert.equal((await result).event.metric, 32);
  assert.equal(requests.filter(({ path }) => path.endsWith("/finish")).length, 1);
});

test("replacing or dropping pending issuance aborts it and ignores its late response", async () => {
  const first = deferred();
  let issues = 0;
  const { session, requests, errors } = await harness({
    intercept: (path) => (path === "/sessions" && ++issues === 1 ? first.promise : undefined),
  });
  const older = session.issueGame(config);
  const newer = await session.issueGame(config, { firstCell: 3 });
  assert.equal(requests[0].options.signal.aborted, true);
  first.resolve(await makeDescriptor());
  assert.equal(await older, null);
  assert.equal(session.exportGame().descriptor.id, newer.id);
  assert.equal(requests[1].payload.firstCell, 3);
  assert.deepEqual(errors, []);
  session.dropSession();
  assert.equal(session.hasIssuedGame(), false);
  assert.equal(session.exportGame(), null);
  assert.equal(session.recordInput({ op: "edit" }), false);
  assert.equal(await session.pauseGame(), null);
  assert.equal(await session.resumeGame(), null);
});

test("a stalled board request falls back once and a late descriptor cannot attach", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = deferred();
  const fixture = await harness({ intercept: () => pending.promise });
  const issuing = fixture.session.issueGame(config);
  t.mock.timers.tick(9999);
  await new Promise(setImmediate);
  assert.equal(fixture.errors.length, 0);
  t.mock.timers.tick(1);
  assert.equal(await issuing, null);
  assert.equal(fixture.requests[0].options.signal.aborted, true);
  assert.equal(fixture.errors[0].code, "request-timeout");
  pending.resolve(fixture.issued);
  await new Promise(setImmediate);
  assert.equal(fixture.session.exportGame(), null);
  assert.equal(fixture.session.recordInput({ op: "edit" }), false);
});

test("timing transitions coalesce no-ops and reject unacknowledged or out-of-order timing", async () => {
  const { session, requests } = await harness();
  await session.issueGame(config);
  await session.pauseGame();
  await session.resumeGame();
  await session.resumeGame();
  assert.equal(requests.filter(({ path }) => path.endsWith("/timing")).length, 1);
  const bad = await harness({
    intercept: (path) =>
      path.endsWith("/timing")
        ? { timing: { revision: 0, phase: "running", elapsedMs: 0 } }
        : undefined,
  });
  await bad.session.issueGame(config);
  assert.equal(await bad.session.resumeGame(), null);
  assert.equal(bad.session.hasIssuedGame(), false);
  await assert.rejects(bad.session.claimCompletion().finish("event-bad-timing"), /out of order/);
  const neverStarted = await harness();
  await neverStarted.session.issueGame(config);
  await assert.rejects(
    neverStarted.session.claimCompletion().finish("event-not-started"),
    /not acknowledged/,
  );
});

test("request failure keeps gameplay local and cannot later invent timing evidence", async () => {
  const unavailable = await harness({
    intercept: (path) =>
      path === "/sessions"
        ? Promise.reject(Object.assign(new Error("offline"), { code: "offline" }))
        : undefined,
  });
  assert.equal(await unavailable.session.issueGame(config), null);
  assert.equal(unavailable.errors[0].message, "offline");
  await assert.rejects(
    unavailable.session.claimCompletion().finish("event-offline-001"),
    /offline/,
  );
  const pauseFailure = await harness({
    intercept: (path, body) =>
      path.endsWith("/timing") && body.operation === "pause"
        ? Promise.reject(Object.assign(new Error("lost pause"), { status: 400 }))
        : undefined,
  });
  await pauseFailure.session.issueGame(config);
  await pauseFailure.session.resumeGame();
  assert.equal(await pauseFailure.session.pauseGame(), null);
  assert.equal(pauseFailure.session.exportGame(), null);
  await assert.rejects(
    pauseFailure.session.claimCompletion().finish("event-offline-002"),
    /lost pause/,
  );
});

test("expired sessions and malformed issuance cannot acquire a replacement proof", async () => {
  for (const descriptor of [
    await makeDescriptor({ expiresAt: new Date(0).toISOString() }),
    await makeDescriptor({ initialCommitment: "b".repeat(64) }),
    await makeDescriptor({ game: "snake" }),
  ]) {
    const { session, requests } = await harness({ descriptor });
    assert.equal(await session.issueGame(config), null);
    await assert.rejects(session.claimCompletion().finish("event-invalid-001"));
    assert.equal(requests.length, 1);
  }
});

test("restoration retains original proof and validated paused transcript", async () => {
  const { session, requests, issued } = await harness();
  await session.issueGame(config);
  await session.resumeGame();
  session.recordInput({ op: "edit", index: 1, value: "2" });
  await session.pauseGame();
  const saved = session.exportGame();
  const restored = await session.restoreGame(saved);
  assert.equal(restored.id, issued.id);
  assert.deepEqual(restored.inputs, saved.inputs);
  const restores = requests.filter(({ path }) => path.endsWith("/restore"));
  assert.equal(restores[0].payload.inputCount, 1);
  assert.equal(requests.filter(({ path }) => path === "/sessions").length, 1);
  assert.equal(await session.restoreGame({ eligible: false }), null);
  assert.equal(await session.restoreGame({ ...saved, inputs: [{ seq: 2, op: "edit" }] }), null);
  const changed = await harness({
    intercept: (path) =>
      path.endsWith("/restore")
        ? {
            ...issued,
            timing: { revision: 2, phase: "paused", elapsedMs: 1000 },
            id: "session-other-001",
            gameId: "session-other-001",
          }
        : undefined,
  });
  assert.equal(await changed.session.restoreGame(saved), null);
});

test("input and byte bounds stop publication without truncating a transcript", async () => {
  const limited = await harness({
    descriptor: await makeDescriptor({
      limits: {
        ...rules.GAME_RULE_LIMITS.sudoku,
        inputs: 1,
      },
    }),
  });
  await limited.session.issueGame(config);
  assert.equal(limited.session.recordInput({ op: "edit" }), true);
  assert.equal(limited.session.recordInput({ op: "undo" }), false);
  assert.equal(limited.session.hasIssuedGame(), false);
  const bytes = await harness({
    descriptor: await makeDescriptor({
      limits: {
        ...rules.GAME_RULE_LIMITS.sudoku,
        bytes: 8,
      },
    }),
  });
  await bytes.session.issueGame(config);
  await bytes.session.resumeGame();
  await assert.rejects(bytes.session.claimCompletion().finish("event-too-large-001"), /body limit/);
  assert.equal(
    bytes.requests.some(({ path }) => path.endsWith("/finish")),
    false,
  );
});

test("normalization and action guards reject incompatible descriptor fields", async () => {
  assert.throws(() =>
    createGameSession({ game: "unknown", getState: () => ({}), request: () => {} }),
  );
  assert.throws(() => normalizeIssuedTiming({ phase: "invalid", revision: 0, elapsedMs: 0 }));
  const descriptor = await makeDescriptor();
  for (const [field, value] of [
    ["id", "x"],
    ["gameId", "another-session"],
    ["token", ""],
    ["resultProtocol", 1],
    ["rulesVersion", 2],
    ["replayVersion", 2],
    ["generatorVersion", 2],
    ["initialCommitment", "x"],
    ["expiresAt", "x"],
    ["config", {}],
    ["initial", null],
    ["limits", {}],
  ])
    assert.throws(() => normalizeIssuedGame({ ...descriptor, [field]: value }, "sudoku", config));
  const { session } = await harness();
  await session.issueGame(config);
  for (const input of [null, [], {}, { seq: 1, op: "edit" }]) {
    assert.throws(() => session.recordInput(input));
  }
});

test("finishing rejects a substituted completion identity or expiry", async () => {
  const { session } = await harness({
    intercept: (path) =>
      path.endsWith("/finish")
        ? {
            completion: {
              id: "other",
              token: "x",
              expiresAt: new Date(0).toISOString(),
              event: { id: "other" },
            },
          }
        : undefined,
  });
  await session.issueGame(config);
  await session.resumeGame();
  await assert.rejects(session.claimCompletion().finish("event-result-001"), /receipt/);
});

test("bounded completion continuations preserve the original proof and one final result", async () => {
  let chunks = 0;
  const pending = await harness({
    descriptor: await makeDescriptor({
      limits: { ...rules.GAME_RULE_LIMITS.sudoku, continuations: 2 },
    }),
    intercept: (path, body) => {
      if (path.endsWith("/finish"))
        return { progress: { id: "progress-replay-001", token: "progress-synthetic-001" } };
      if (path.endsWith("/finish/continue")) {
        assert.deepEqual(body.session, {
          id: "session-replay-001",
          token: "synthetic-session-proof",
        });
        chunks += 1;
        if (chunks === 1)
          return { progress: { id: "progress-replay-001", token: "progress-synthetic-002" } };
        return {
          completion: {
            id: "completion-replay-001",
            token: "synthetic-completion-proof",
            expiresAt: pending.issued.expiresAt,
            elapsedMs: 32000,
            event: { id: "event-chunks-001", game: "sudoku", metric: 32 },
          },
        };
      }
      return undefined;
    },
  });
  await pending.session.issueGame(config);
  await pending.session.resumeGame();
  assert.equal(
    (await pending.session.claimCompletion().finish("event-chunks-001")).event.metric,
    32,
  );
  assert.equal(chunks, 2);
  assert.equal(pending.requests.filter(({ path }) => path.endsWith("/finish")).length, 1);
});

test("malformed and nonterminating continuation receipts cannot run without bounds", async () => {
  for (const progress of [
    { id: "x", token: "x" },
    { id: "progress-replay-001", token: "" },
    { id: "progress-replay-001", token: "x".repeat(2049) },
    { id: "progress-replay-001", token: "progress-synthetic" },
  ]) {
    const fixture = await harness({
      descriptor: await makeDescriptor({
        limits: { ...rules.GAME_RULE_LIMITS.sudoku, continuations: 2 },
      }),
      intercept: (path) => (path.includes("/finish") ? { progress } : undefined),
    });
    await fixture.session.issueGame(config);
    await fixture.session.resumeGame();
    await assert.rejects(fixture.session.claimCompletion().finish("event-never-finished"));
    assert.equal(
      fixture.requests.filter(({ path }) => path.endsWith("/finish/continue")).length <= 2,
      true,
    );
  }
});

test("inputs during issuance survive the initial start and a pending completion claim", async () => {
  const issuance = deferred();
  const fixture = await harness({
    intercept: (path) => (path === "/sessions" ? issuance.promise : undefined),
  });
  const issuing = fixture.session.issueGame(config);
  assert.equal(fixture.session.recordInput({ op: "edit", index: 1, value: "2" }), true);
  assert.equal(fixture.session.recordInput({ op: "edit", index: 2, value: "3" }), true);
  const starting = fixture.session.resumeGame();
  const completed = fixture.session.claimCompletion().finish("event-early-inputs");
  issuance.resolve(fixture.issued);
  assert.ok(await issuing);
  await starting;
  await completed;
  assert.deepEqual(fixture.requests.find(({ path }) => path.endsWith("/finish")).payload.inputs, [
    { op: "edit", index: 1, value: "2", seq: 1 },
    { op: "edit", index: 2, value: "3", seq: 2 },
  ]);
});

test("early input limits and a lost state key invalidate the entire replay", async () => {
  const issuance = deferred();
  const fixture = await harness({
    descriptor: await makeDescriptor({ limits: { ...rules.GAME_RULE_LIMITS.sudoku, inputs: 1 } }),
    intercept: (path) => (path === "/sessions" ? issuance.promise : undefined),
  });
  const issuing = fixture.session.issueGame(config);
  fixture.session.recordInput({ op: "edit" });
  fixture.session.recordInput({ op: "undo" });
  issuance.resolve(fixture.issued);
  assert.equal(await issuing, null);
  assert.equal(fixture.errors[0].code, "replay-limit");
  assert.equal(fixture.session.hasIssuedGame(), false);
  const swapped = await harness();
  await swapped.session.issueGame(config);
  const key = swapped.state.statsSession;
  swapped.state.statsSession = "";
  assert.equal(swapped.session.recordInput({ op: "edit" }), false);
  swapped.state.statsSession = key;
  assert.equal(swapped.session.hasIssuedGame(), false);
});

test("claiming skips an unsent pause without losing the terminal completion", async () => {
  const fixture = await harness();
  await fixture.session.issueGame(config);
  await fixture.session.resumeGame();
  fixture.session.recordInput({ op: "edit" });
  const pausing = fixture.session.pauseGame();
  const completed = fixture.session.claimCompletion().finish("event-pause-claimed");
  assert.equal(await pausing, null);
  await completed;
  assert.equal(fixture.requests.filter(({ path }) => path.endsWith("/timing")).length, 1);
});

test("an in-flight pause finishes its acknowledged prefix and resumes for a later input", async () => {
  for (const additionalInput of [false, true]) {
    const pause = deferred();
    const sent = deferred();
    const fixture = await harness({
      intercept: (path, payload) => {
        if (path.endsWith("/timing") && payload.operation === "pause") {
          sent.resolve();
          return pause.promise;
        }
        if (path.endsWith("/timing") && payload.operation === "resume" && payload.expectedRevision)
          return { timing: { revision: 3, phase: "running", elapsedMs: 2500 } };
        return undefined;
      },
    });
    await fixture.session.issueGame(config);
    await fixture.session.resumeGame();
    fixture.session.recordInput({ op: "edit" });
    const pausing = fixture.session.pauseGame();
    await sent.promise;
    if (additionalInput) fixture.session.recordInput({ op: "undo" });
    const completed = fixture.session.claimCompletion().finish("event-paused-prefix");
    pause.resolve({ timing: { revision: 2, phase: "paused", elapsedMs: 2500 } });
    await pausing;
    if (additionalInput) {
      // The input after the pause request is held out of the paused prefix,
      // so the finish resumes from that exact prefix before appending it.
      await completed;
      const timing = fixture.requests.filter(({ path }) => path.endsWith("/timing"));
      assert.deepEqual(
        timing.map(({ payload }) => [payload.operation, payload.inputCount]),
        [
          ["resume", 0],
          ["pause", 1],
          ["resume", 1],
        ],
      );
      const finish = fixture.requests.find(({ path }) => path.endsWith("/finish")).payload;
      assert.equal(finish.timingRevision, 3);
      assert.deepEqual(
        finish.inputs.map(({ op, seq }) => [op, seq]),
        [
          ["edit", 1],
          ["undo", 2],
        ],
      );
    } else {
      await completed;
      assert.equal(
        fixture.requests.find(({ path }) => path.endsWith("/finish")).payload.timingRevision,
        2,
      );
    }
  }
});

test("running saves send their pause late, claiming no time, and missing continuation limits are conservative", async () => {
  const fixture = await harness();
  await fixture.session.issueGame(config);
  await fixture.session.resumeGame();
  fixture.session.recordInput({ op: "edit", index: 1, value: "2" });
  const exported = fixture.session.exportGame();
  const saved = { ...exported, claimSession: async () => true };
  fixture.requests.length = 0;
  assert.ok(await fixture.session.restoreGame(saved));
  assert.deepEqual(
    fixture.requests.map(({ path }) => path.split("/").at(-1)),
    ["timing", "restore"],
  );
  // The pause names the saved revision and prefix; the server decides the time.
  assert.deepEqual(fixture.requests[0].payload, {
    session: { id: fixture.issued.id, token: fixture.issued.token },
    operation: "pause",
    expectedRevision: 1,
    inputCount: 1,
    inputHash: await replayHash(saved.inputs),
  });
  assert.equal(normalizeIssuedGame(fixture.issued, "sudoku", config).limits.continuations, 1);

  for (const timing of [
    { revision: 2, phase: "running", elapsedMs: 0 },
    { revision: 1, phase: "paused", elapsedMs: 0 },
  ]) {
    const disordered = await harness({
      intercept: (path) => (path.endsWith("/timing") ? { ok: true, timing } : undefined),
    });
    disordered.requests.length = 0;
    assert.equal(await disordered.session.restoreGame(saved), null);
    assert.equal(disordered.errors[0].code, "invalid-response");
    assert.equal(disordered.requests.length, 1, "an out-of-order pause sends no restore");
  }

  // Without the caller's proof that no other page owns the session, the pause
  // is never sent: the restore goes alone and a running clock is not restorable.
  const running = async () => {
    const page = await harness({ descriptor: fixture.issued });
    await page.session.issueGame(config);
    await page.session.resumeGame();
    page.requests.length = 0;
    return page;
  };
  for (const claimSession of [undefined, async () => false, async () => "yes", "true"]) {
    const unowned = await running();
    assert.equal(await unowned.session.restoreGame({ ...exported, claimSession }), null);
    assert.deepEqual(
      unowned.requests.map(({ path }) => path.split("/").at(-1)),
      ["restore"],
    );
  }
  // A claim that answers synchronously still counts.
  const synchronous = await running();
  assert.ok(await synchronous.session.restoreGame({ ...exported, claimSession: () => true }));
  assert.deepEqual(
    synchronous.requests.map(({ path }) => path.split("/").at(-1)),
    ["timing", "restore"],
  );
  const failing = await running();
  const claimError = new Error("locks unavailable");
  const claimed = await failing.session.restoreGame({
    ...exported,
    claimSession: async () => {
      throw claimError;
    },
  });
  assert.equal(claimed, null);
  assert.deepEqual(failing.requests, [], "a claim that fails sends nothing");
  assert.equal(failing.errors[0], claimError);
});

const solitaireHarness = async ({ saved = [], writable = true, reserve } = {}) => {
  const state = { statsSession: "" };
  const issues = [];
  const timings = [];
  const failures = [];
  const used = [];
  const deals = await Promise.all(
    [0, 1, 2, 3].map((solitaireLayout) => {
      const id = `session-solitaire-${solitaireLayout}`;
      return makeDescriptor({
        game: "solitaire",
        id,
        gameId: id,
        config: {},
        solitaireLayout,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      });
    }),
  );
  const session = createGameSession({
    game: "solitaire",
    getState: () => state,
    readLayouts: () => saved,
    writeLayouts: (ids) => {
      if (writable) saved = ids;
      return writable;
    },
    request: async (path, payload, options) => {
      if (path === "/sessions") {
        const index = issues.length;
        issues.push({ payload, options });
        if (index === 1 && reserve) return reserve(deals[index]);
        return deals[index];
      }
      assert.ok(path.endsWith("/timing"));
      timings.push(payload);
      return { timing: { phase: "running", revision: 1, elapsedMs: 0 } };
    },
    reportFailure: (error) => failures.push(error),
    reportReservationUsed: () => used.push(true),
  });
  return { session, issues, timings, state, failures, used, deals, history: () => saved };
};

test("Solitaire reserves once after play, clocks only the displayed deal and hands off the replay", async () => {
  const { session, issues, timings, state, history, deals, used } = await solitaireHarness({
    saved: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3],
  });
  const first = await session.issueGame({});
  assert.equal(issues.length, 1);
  assert.equal(used.length, 0, "A board with its own request is acknowledged by that request.");
  assert.equal(issues[0].payload.recentSolitaireLayouts.length, 10);
  assert.equal(history().includes(0), false);
  const starting = session.resumeGame();
  assert.equal(session.recordInput({ op: "draw" }), true);
  await starting;
  session.recordInput({ op: "undo" });
  assert.deepEqual(history(), [11, 10, 9, 8, 7, 6, 5, 4, 3, 0]);
  assert.equal(issues.length, 2);
  assert.equal(issues[1].options.prefetch, true);
  assert.deepEqual(issues[1].payload.recentSolitaireLayouts, history());
  assert.equal(state.statsSession, first.sessionKey);
  assert.deepEqual(
    session.exportGame().inputs.map(({ op }) => op),
    ["draw", "undo"],
  );
  assert.deepEqual(
    timings.map((t) => t.session.id),
    [deals[0].id],
  );
  assert.equal(used.length, 0, "Reserving a deal says nothing about the game in play.");
  const claim = session.claimCompletion();
  const second = await session.issueGame({});
  assert.equal(claim.descriptor.id, first.id);
  assert.equal(second.id, deals[1].id);
  assert.equal(issues.length, 2);
  assert.equal(used.length, 1, "The reserved deal made no request, so the session reports it.");
  assert.equal(history().includes(1), false);
  assert.equal(timings.length, 1);
  assert.deepEqual(session.exportGame().inputs, []);
  await session.resumeGame();
  await session.resumeGame();
  assert.deepEqual(history(), [10, 9, 8, 7, 6, 5, 4, 3, 0, 1]);
  assert.deepEqual(
    timings.map((t) => t.session.id),
    [first.id, second.id],
  );
  session.recordInput({ op: "draw" });
  assert.equal(issues.length, 3);
});

test("Solitaire ignores malformed storage and keeps recent layouts if writes fail", async () => {
  for (const saved of [null, {}, "bad", ["1", 1024, -1, null, false]]) {
    const { session, issues } = await solitaireHarness({ saved, writable: false });
    await session.issueGame({});
    assert.equal(issues[0].payload.recentSolitaireLayouts, undefined);
    await session.resumeGame();
    await session.issueGame({});
    assert.deepEqual(issues[1].payload.recentSolitaireLayouts, [0]);
    assert.equal(issues[1].options.prefetch, false);
  }
});

test("Reset uses an in-flight Solitaire deal once and a second Reset supersedes it", async () => {
  const held = deferred();
  const { session, issues, deals, failures } = await solitaireHarness({
    reserve: () => held.promise,
  });
  await session.issueGame({});
  await session.resumeGame();
  session.recordInput({ op: "draw" });
  const pending = session.issueGame({});
  assert.equal(issues.length, 2);
  assert.equal(issues[1].options.signal.aborted, false);
  const replacement = await session.issueGame({});
  assert.equal(issues[1].options.signal.aborted, true);
  held.resolve(deals[1]);
  assert.equal(await pending, null);
  assert.equal(replacement.id, deals[2].id);
  assert.equal(session.exportGame().descriptor.id, replacement.id);
  assert.deepEqual(failures, []);
});

test("a stale reservation or a layout played by another tab is replaced before display", async () => {
  for (const stale of [true, false]) {
    const { session, issues, deals, history, used } = await solitaireHarness({
      reserve: (deal) => (stale ? { ...deal, expiresAt: new Date(0).toISOString() } : deal),
    });
    await session.issueGame({});
    await session.resumeGame();
    session.recordInput({ op: "draw" });
    if (!stale) history().push(1);
    assert.equal((await session.issueGame({})).id, deals[2].id);
    assert.equal(issues.length, 3);
    assert.equal(used.length, 0);
    assert.deepEqual(issues[2].payload.recentSolitaireLayouts, stale ? [0] : [0, 1]);
  }
});

test("a failed reservation is silent, does not retry during play and leaves Reset usable", async () => {
  const { session, issues, deals, failures } = await solitaireHarness({
    reserve: () => Promise.reject(new Error("offline")),
  });
  await session.issueGame({});
  await session.resumeGame();
  session.recordInput({ op: "draw" });
  await new Promise(setImmediate);
  session.recordInput({ op: "undo" });
  assert.equal(issues.length, 2);
  assert.equal(session.hasIssuedGame(), true);
  assert.deepEqual(failures, []);
  assert.equal((await session.issueGame({})).id, deals[2].id);
  assert.equal(issues[2].options.prefetch, false);
});

test("dropping Solitaire cancels unclaimed reservations and legacy sessions remain playable", async () => {
  const { session, deals, issues } = await solitaireHarness();
  await session.issueGame({});
  await session.resumeGame();
  session.recordInput({ op: "draw" });
  session.dropSession();
  assert.ok(issues[1].options.signal.aborted);
  delete deals[2].solitaireLayout;
  assert.equal((await session.issueGame({})).id, deals[2].id);
  await session.resumeGame();
  session.recordInput({ op: "draw" });
  assert.equal(issues.length, 3);
});

test("a prefetched board with a bad commitment or started timer cannot replace a game", async () => {
  for (const override of [
    { initialCommitment: "a".repeat(64) },
    { timing: { phase: "running", revision: 1, elapsedMs: 1 } },
  ]) {
    const { session, issues, failures, used } = await solitaireHarness({
      reserve: (deal) => ({ ...deal, ...override }),
    });
    await session.issueGame({});
    await session.resumeGame();
    session.recordInput({ op: "draw" });
    assert.equal(await session.issueGame({}), null);
    assert.equal(issues.length, 2);
    assert.equal(used.length, 0);
    assert.equal(failures[0].code, "invalid-response");
  }
});
