import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import "../scripts/home/games/rules.js";
import "../scripts/home/games/session.js";
import { readHomeScript } from "./helpers/home-scripts.mjs";

const source = await readHomeScript("gameStats");
const utilSource = await readHomeScript("util");
const { finishIssuedGame, isTransientRequestFailure } = globalThis.homeGameSession;

const extract = (text, startMarker, endMarker) => {
  const start = text.indexOf(startMarker);
  const end = text.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Unable to extract ${startMarker}`);
  return text.slice(start, end);
};

const plain = (value) => JSON.parse(JSON.stringify(value));
const STORAGE_KEY = "personalSiteGameStatsVerificationsV1";
const SESSION_ID = "session-resume-001";
const future = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const createStorage = () => {
  const values = new Map();
  return {
    values,
    failWrites: false,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem(key, value) {
      if (this.failWrites && value.includes('"payload"')) throw new Error("QuotaExceededError");
      values.set(key, String(value));
    },
    removeItem: (key) => values.delete(key),
  };
};

const eventFor = (id, overrides = {}) => ({
  id,
  game: "minesweeper",
  type: "win",
  occurredAt: "2026-12-27T12:00:00.000Z",
  difficulty: "beginner",
  metric: 7,
  metricKind: "seconds",
  profile: { id: "player-resume", name: "Resumer", icon: "assets/app-icons/ico/user_card.ico" },
  ...overrides,
});

const recordFor = (id, { expiresAt = future(), finish = true, localSaved = true, event } = {}) => ({
  event: event || eventFor(id),
  expiresAt,
  localSaved,
  ...(finish
    ? {
        finish: {
          sessionId: SESSION_ID,
          expiresAt,
          continuationLimit: 2,
          payload: {
            eventId: id,
            session: { id: SESSION_ID, token: "synthetic-session-proof" },
            gameId: SESSION_ID,
            rulesVersion: 1,
            replayVersion: 1,
            inputs: [{ op: "reveal", cell: 0, seq: 1 }],
            timingRevision: 1,
          },
        },
      }
    : {}),
});

const withoutProfile = ({ profile, ...event }) => event;

/** A receipt for the stored finish, with the server's metric. */
const receiptFor = (record, metric = 7, overrides = {}) => ({
  completion: {
    id: `completion-${record.event.id}`,
    token: "synthetic-completion-proof",
    expiresAt: record.expiresAt,
    elapsedMs: metric * 1000,
    event: { ...withoutProfile(record.event), metric, ...overrides },
  },
});

/**
 * The verification store, the resume pass and the page's own recorder over
 * stubbed local stats. `profile` is the stored player profile, if any.
 */
const load = ({ onLine = true, profile = null } = {}) => {
  const storage = createStorage();
  const answers = [];
  const requests = [];
  const context = vm.createContext({
    localStorage: storage,
    window: { navigator: { onLine } },
    // The page has one realm; rules.js rejects objects built in the vm's.
    finishIssuedGame: (options) =>
      finishIssuedGame({ ...options, payload: plain(options.payload) }),
    isTransientRequestFailure,
    requestIssuedGameStatsApi: async (path, payload, options) => {
      requests.push({ path, payload, options });
      const answer = answers.shift();
      if (typeof answer === "function") return answer();
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  vm.runInContext(
    [
      extract(utilSource, "const resolveStorage =", "\n\nconst bannerAnimationCleanups ="),
      extract(source, "const GAME_STATS_VERIFICATION_STORAGE_KEY =", "\n\n// A transiently failed"),
      "const normalizeGameStatsEvent = (value) => value && typeof value === 'object' && value.id ? { ...value } : null;",
      "const isGameStatsSessionExpired = (session) => Date.parse(session.expiresAt) <= Date.now();",
      "const isGameStatsBackendConfigured = () => true;",
      "let gameStatsLocalResetGeneration = 0;",
      "const gameStatsSubmissionQueue = [];",
      "const states = []; let syncs = 0;",
      "const queueGameStatsSubmission = (event, session, completion) => gameStatsSubmissionQueue.push({ event, session, completion });",
      "const setGameStatsSyncState = (state, { message = '', localResult = false } = {}) => states.push({ state, message, localResult });",
      "const syncQueuedGameStats = () => { syncs += 1; };",
      `let gameStatsProfile = ${JSON.stringify(profile)};`,
      "const gameStatsLocalState = { eventIds: [], applied: [], bestTimes: [], leaderboards: {}, playerRecords: {}, totals: { sudoku: { bestTimes: {} } } };",
      "const gameStatsGlobalState = {};",
      "const prompts = []; const handoffs = [];",
      "const normalizeGameStatsEventProfile = (value) => value ? { ...value } : null;",
      "const isGameStatsPublishableProfile = (value) => Boolean(value?.name);",
      "const gameStatsEventBeatsPersonalRecord = () => true;",
      "const gameStatsEventQualifiesForLeaderboard = () => true;",
      "const beginGameStatsMetricCorrection = () => null;",
      "const finishGameStatsMetricCorrection = () => {};",
      "const applyGameStatsEventToData = (data, event) => { if (data.eventIds.includes(event.id)) return false; data.eventIds.push(event.id); data.applied.push(event.id); return true; };",
      "const updateGameStatsSudokuBestTime = (data, difficulty, seconds) => data.bestTimes.push([difficulty, seconds]);",
      "const saveGameStatsLocalState = () => {};",
      "const playGameStatsRecordHandoff = (game) => { handoffs.push(game); return Promise.resolve(); };",
      "const getGameStatsSession = () => null;",
      "const requestGameStatsProfile = async () => { prompts.push('prompt'); return null; };",
      "let gameStatsSyncState = 'ready';",
      "const reportGameStatsSessionFailure = (result) => states.push({ state: 'session-failure', message: String(result?.status), localResult: true });",
      extract(source, "const recordGameStatsEvent =", "\n\nconst formatGameStatsCounter"),
      extract(
        source,
        "const gameStatsActiveVerificationIds = new Set();",
        "\n\nconst isGameStatsBackendConfigured =",
      ),
      extract(
        source,
        "const GAME_STATS_INTERRUPTED_RESULT_MESSAGES =",
        "\n\n// After every definition it uses",
      ),
      "globalThis.api = { loadGameStatsVerifications, saveGameStatsVerifications, rememberGameStatsVerification, updateGameStatsVerification, forgetGameStatsVerification, resumeGameStatsVerifications };",
      "globalThis.read = () => ({ queue: gameStatsSubmissionQueue, states, syncs });",
      "globalThis.local = () => ({ applied: gameStatsLocalState.applied, bestTimes: gameStatsLocalState.bestTimes, prompts, handoffs });",
      "globalThis.seedApplied = (id) => gameStatsLocalState.eventIds.push(id);",
      "globalThis.reset = () => { gameStatsLocalResetGeneration += 1; localStorage.removeItem(GAME_STATS_VERIFICATION_STORAGE_KEY); };",
      "globalThis.activate = (id) => gameStatsActiveVerificationIds.add(id);",
    ].join("\n"),
    context,
  );
  const store = (records) => storage.setItem(STORAGE_KEY, JSON.stringify(records));
  const stored = () => JSON.parse(storage.getItem(STORAGE_KEY) || "null");
  return { context, storage, answers, requests, store, stored };
};

test("stored verifications are bounded in count and size and never resurrected", () => {
  const { context, storage, stored } = load();
  const { api } = context;
  for (let index = 1; index <= 10; index += 1) {
    api.rememberGameStatsVerification(recordFor(`event-resume-${String(index).padStart(2, "0")}`));
  }
  assert.deepEqual(
    stored().map(({ event }) => event.id.slice(-2)),
    ["03", "04", "05", "06", "07", "08", "09", "10"],
  );

  // Oversized payloads give way oldest first; the newest keeps its own.
  const big = (id) => {
    const record = recordFor(id);
    record.finish.payload.inputs = Array.from({ length: 9000 }, (_, seq) => ({
      op: "reveal",
      cell: seq % 81,
      seq: seq + 1,
    }));
    return record;
  };
  storage.values.clear();
  api.rememberGameStatsVerification(big("event-resume-big-1"));
  api.rememberGameStatsVerification(big("event-resume-big-2"));
  api.rememberGameStatsVerification(big("event-resume-big-3"));
  assert.ok(storage.getItem(STORAGE_KEY).length <= 512 * 1024);
  assert.deepEqual(
    stored().map((record) => Boolean(record.finish)),
    [false, false, true],
  );

  // A write the quota refuses keeps every record without its payload.
  storage.values.clear();
  const quota = recordFor("event-resume-quota");
  storage.failWrites = true;
  api.rememberGameStatsVerification(quota);
  storage.failWrites = false;
  assert.deepEqual(plain(stored()), [plain({ ...quota, finish: undefined })]);

  // Updates patch only a record still stored; forgetting the last removes the key.
  api.updateGameStatsVerification("event-resume-missing", { localSaved: false });
  assert.equal(stored().length, 1);
  api.updateGameStatsVerification("event-resume-quota", { localSaved: false });
  assert.equal(stored()[0].localSaved, false);
  api.forgetGameStatsVerification("event-resume-quota");
  assert.equal(storage.getItem(STORAGE_KEY), null);
  api.updateGameStatsVerification("event-resume-quota", { localSaved: true });
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("malformed records are dropped and a mismatched payload cannot resume", () => {
  const { context, store } = load();
  const mismatched = recordFor("event-resume-other");
  mismatched.finish.payload.eventId = "event-resume-elsewhere";
  const badSession = recordFor("event-resume-session");
  badSession.finish.sessionId = "X";
  const otherExpiry = recordFor("event-resume-expiry");
  otherExpiry.finish.expiresAt = new Date(0).toISOString();
  const zeroLimit = recordFor("event-resume-limit");
  zeroLimit.finish.continuationLimit = 0;
  store([
    null,
    { event: null },
    { ...recordFor("event-resume-date"), expiresAt: "never" },
    mismatched,
    badSession,
    otherExpiry,
    zeroLimit,
  ]);
  const loaded = plain(context.api.loadGameStatsVerifications());
  assert.deepEqual(
    loaded.map((record) => [record.event.id, Boolean(record.finish)]),
    [
      ["event-resume-other", false],
      ["event-resume-session", false],
      ["event-resume-expiry", false],
      ["event-resume-limit", false],
    ],
  );
  store({ not: "an array" });
  assert.deepEqual(plain(context.api.loadGameStatsVerifications()), []);
});

test("an interrupted verification resumes once and publishes the server's result", async () => {
  const harness = load();
  const record = recordFor("event-resume-ok");
  harness.store([record]);
  harness.answers.push(
    { progress: { id: "progress-resume-1", token: "progress-proof-1" } },
    receiptFor(record, 8),
  );
  await harness.context.api.resumeGameStatsVerifications();
  assert.deepEqual(
    harness.requests.map(({ path }) => path),
    [`/sessions/${SESSION_ID}/finish`, `/sessions/${SESSION_ID}/finish/continue`],
  );
  assert.deepEqual(plain(harness.requests[0].payload), record.finish.payload);
  const { queue, states, syncs } = plain(harness.context.read());
  assert.equal(queue.length, 1);
  assert.equal(queue[0].event.metric, 8);
  assert.deepEqual(queue[0].event.profile, record.event.profile);
  assert.equal(queue[0].session, null);
  assert.equal(queue[0].completion.id, "completion-event-resume-ok");
  assert.deepEqual(states, [{ state: "publishing", message: "", localResult: false }]);
  assert.equal(syncs, 1);
  assert.equal(harness.stored(), null);
  await harness.context.api.resumeGameStatsVerifications();
  assert.equal(harness.requests.length, 2);
  assert.equal(harness.context.read().queue.length, 1);
});

const notices = {
  unverified:
    "Saved on this device. The page closed before this game's result was verified, so it can't be published.",
  late: "Saved on this device. The page closed before this game's time was confirmed, so the result can't be published.",
  refused: "Local stats are saved, but this game's result could not be verified for publication.",
  mismatch: "Local stats are saved, but a result could not pass server verification.",
};

test("a result that cannot resume stays local and is reported once", async () => {
  const cases = [
    {
      name: "expired",
      record: recordFor("event-resume-b", { expiresAt: new Date(Date.now() - 1).toISOString() }),
      state: "session-expired",
    },
    {
      name: "no finish payload",
      record: recordFor("event-resume-c", { finish: false }),
      message: notices.unverified,
    },
    {
      name: "refused",
      record: recordFor("event-resume-d"),
      answer: Object.assign(new Error("Timing evidence is incomplete"), { status: 409, code: "" }),
      message: notices.refused,
    },
    {
      name: "expired at the server",
      record: recordFor("event-resume-e"),
      answer: Object.assign(new Error("expired"), { status: 409, code: "session-expired" }),
      state: "session-expired",
    },
    {
      name: "a receipt for another result",
      record: recordFor("event-resume-f"),
      receipt: (record) => receiptFor(record, 7, { difficulty: "expert" }),
      message: notices.mismatch,
    },
    {
      name: "a time later than shown",
      record: recordFor("event-resume-g"),
      receipt: (record) => receiptFor(record, 10),
      message: notices.late,
    },
    {
      name: "an expired receipt",
      record: recordFor("event-resume-h"),
      receipt: (record) => ({
        completion: {
          ...receiptFor(record).completion,
          expiresAt: new Date(Date.now() - 1).toISOString(),
        },
      }),
      expiredReceipt: true,
    },
  ];
  for (const entry of cases) {
    const harness = load();
    harness.store([entry.record]);
    if (entry.answer) harness.answers.push(entry.answer);
    if (entry.receipt) harness.answers.push(entry.receipt(entry.record));
    await harness.context.api.resumeGameStatsVerifications();
    const { queue, states } = plain(harness.context.read());
    assert.deepEqual(queue, [], entry.name);
    assert.equal(harness.stored(), null, entry.name);
    if (entry.message) {
      assert.deepEqual(states, [{ state: "ready", message: entry.message, localResult: true }]);
    } else if (entry.state) {
      assert.deepEqual(states, [{ state: entry.state, message: "", localResult: false }]);
    } else if (entry.expiredReceipt) {
      // The receipt's own expiry fails validation before it can be queued.
      assert.deepEqual(states, [{ state: "ready", message: notices.refused, localResult: true }]);
    } else {
      assert.deepEqual(states, [], entry.name);
    }
    if (entry.state === "session-expired" || !entry.record.finish) {
      assert.equal(harness.requests.length, entry.answer ? 1 : 0, entry.name);
    }
  }
});

test("the time allowance is request latency, and other metrics are not timed", async () => {
  const withinAllowance = load();
  const timed = recordFor("event-resume-allowance");
  withinAllowance.store([timed]);
  withinAllowance.answers.push(receiptFor(timed, 9));
  await withinAllowance.context.api.resumeGameStatsVerifications();
  assert.equal(withinAllowance.context.read().queue.length, 1);

  const moves = load();
  const solitaire = recordFor("event-resume-moves", {
    event: (({ difficulty, ...event }) => event)(
      eventFor("event-resume-moves", { game: "solitaire", metric: 90, metricKind: "moves" }),
    ),
  });
  moves.store([solitaire]);
  moves.answers.push(receiptFor(solitaire, 120));
  await moves.context.api.resumeGameStatsVerifications();
  assert.equal(moves.context.read().queue[0].event.metric, 120);
});

test("a transient failure or an offline browser keeps the record for later", async () => {
  const transient = load();
  const record = recordFor("event-resume-later");
  transient.store([record]);
  transient.answers.push(
    Object.assign(new Error("Rate limited"), { status: 429, retryAfterMs: 3_600_000 }),
  );
  await transient.context.api.resumeGameStatsVerifications();
  assert.equal(transient.requests.length, 1);
  assert.deepEqual(plain(transient.context.read().states), []);
  assert.equal(transient.stored().length, 1);

  const offline = load({ onLine: false });
  offline.store([record, recordFor("event-resume-stub", { finish: false })]);
  await offline.context.api.resumeGameStatsVerifications();
  assert.equal(offline.requests.length, 0);
  // A record with nothing to send is settled even offline.
  assert.deepEqual(
    offline.stored().map(({ event }) => event.id),
    ["event-resume-later"],
  );
});

test("Reset Local Stats, a live verification and a running resume each stop a second publication", async () => {
  const harness = load();
  const record = recordFor("event-resume-reset");
  harness.store([record]);
  let release;
  harness.answers.push(
    () =>
      new Promise((resolve) => {
        release = () => resolve(receiptFor(record));
      }),
  );
  const first = harness.context.api.resumeGameStatsVerifications();
  assert.equal(harness.context.api.resumeGameStatsVerifications(), first);
  await new Promise(setImmediate);
  harness.context.reset();
  release();
  await first;
  assert.deepEqual(plain(harness.context.read()), { queue: [], states: [], syncs: 0 });
  assert.equal(harness.stored(), null);

  // A verification this page is still running is not resumed beside it.
  const live = load();
  live.store([recordFor("event-resume-live")]);
  live.context.activate("event-resume-live");
  await live.context.api.resumeGameStatsVerifications();
  assert.equal(live.requests.length, 0);
  assert.equal(live.stored().length, 1);

  // A result already queued for publication is only forgotten.
  const queued = load();
  queued.store([recordFor("event-resume-queued")]);
  vm.runInContext(
    "gameStatsSubmissionQueue.push({ event: { id: 'event-resume-queued' } });",
    queued.context,
  );
  await queued.context.api.resumeGameStatsVerifications();
  assert.equal(queued.requests.length, 0);
  assert.equal(queued.stored(), null);
  assert.equal(queued.context.read().queue.length, 1);

  // So is one whose page queued it but closed before marking it saved: the
  // queue keeps its one entry, which publishes once.
  const unsaved = load();
  const unsavedQueued = recordFor("event-resume-unsaved-queued", { localSaved: false });
  unsaved.store([unsavedQueued]);
  unsaved.context.seedApplied(unsavedQueued.event.id);
  vm.runInContext(
    "gameStatsSubmissionQueue.push({ event: { id: 'event-resume-unsaved-queued' } });",
    unsaved.context,
  );
  unsaved.answers.push(receiptFor(unsavedQueued));
  await unsaved.context.api.resumeGameStatsVerifications();
  assert.equal(unsaved.requests.length, 0);
  assert.equal(unsaved.stored(), null);
  assert.deepEqual(plain(unsaved.context.read().queue), [
    { event: { id: "event-resume-unsaved-queued" } },
  ]);
  assert.deepEqual(plain(unsaved.context.local().applied), []);
});

test("a refusal that arrives after Reset Local Stats is not reported", async () => {
  const harness = load();
  harness.store([recordFor("event-resume-reset-refused")]);
  let refuse;
  harness.answers.push(
    () =>
      new Promise((_resolve, reject) => {
        refuse = () => reject(Object.assign(new Error("Refused"), { status: 403, code: "" }));
      }),
  );
  const resuming = harness.context.api.resumeGameStatsVerifications();
  await new Promise(setImmediate);
  harness.context.reset();
  refuse();
  await resuming;
  assert.deepEqual(plain(harness.context.read()), { queue: [], states: [], syncs: 0 });
});

const held = (harness, answer) => {
  const gate = Promise.withResolvers();
  harness.answers.push(() => gate.promise.then(answer));
  return gate.resolve;
};

test("Reset Local Stats ends the whole pass, and one in another tab cancels a pending result", async () => {
  // Reset while the first of two records is verifying: neither publishes,
  // and the second is never sent.
  const harness = load();
  const first = recordFor("event-reset-first");
  const second = recordFor("event-reset-second");
  harness.store([first, second]);
  const release = held(harness, () => receiptFor(first));
  harness.answers.push(receiptFor(second));
  const pass = harness.context.api.resumeGameStatsVerifications();
  await new Promise(setImmediate);
  harness.context.reset();
  release();
  await pass;
  assert.deepEqual(plain(harness.context.read()), { queue: [], states: [], syncs: 0 });
  assert.equal(harness.requests.length, 1);

  // Another tab's reset removes the shared store but not this page's
  // generation: a record no longer stored is dropped without a notice.
  const otherTab = load();
  const record = recordFor("event-reset-other-tab");
  otherTab.store([record]);
  const answer = held(otherTab, () => receiptFor(record));
  const resuming = otherTab.context.api.resumeGameStatsVerifications();
  await new Promise(setImmediate);
  otherTab.storage.removeItem(STORAGE_KEY);
  answer();
  await resuming;
  assert.deepEqual(plain(otherTab.context.read()), { queue: [], states: [], syncs: 0 });
});

test("a finish the Worker answered before the page closed skips the latency allowance", async () => {
  const harness = load();
  const record = { ...recordFor("event-resume-acknowledged"), acknowledged: true };
  harness.store([record]);
  harness.answers.push(receiptFor(record, 10));
  await harness.context.api.resumeGameStatsVerifications();
  assert.equal(harness.context.read().queue[0]?.event.metric, 10);

  // An answer only a resuming page received was frozen on its arrival, so it
  // never lifts the check: a late finish stays late across another reload.
  const closing = load();
  const unanswered = recordFor("event-resume-acknowledging");
  closing.store([unanswered]);
  closing.answers.push(
    { progress: { id: "progress-resume-2", token: "progress-proof-2" } },
    () => new Promise(() => {}),
  );
  void closing.context.api.resumeGameStatsVerifications();
  for (let turn = 0; turn < 4; turn += 1) await new Promise(setImmediate);
  assert.equal(closing.requests.length, 2);
  assert.deepEqual(closing.stored(), JSON.parse(JSON.stringify([unanswered])));
  const returning = load();
  returning.store(closing.stored());
  returning.answers.push(receiptFor(unanswered, 600));
  await returning.context.api.resumeGameStatsVerifications();
  assert.equal(returning.context.read().queue.length, 0);
  assert.equal(returning.stored(), null);
});

const sudokuEvent = (id) =>
  withoutProfile(
    eventFor(id, { game: "sudoku", difficulty: "easy", hintBucket: "noHints", metric: 7 }),
  );
const unsavedRecord = (id, options = {}) => ({
  ...recordFor(id, { localSaved: false, event: sudokuEvent(id), ...options }),
  options: { sudokuNoHintsSeconds: 7 },
});

test("a win whose name prompt was still open is recorded on return as if the prompt was skipped", async () => {
  const harness = load();
  const record = unsavedRecord("event-unsaved-anonymous");
  harness.store([record]);
  harness.answers.push(receiptFor(record, 8));
  await harness.context.api.resumeGameStatsVerifications();
  assert.deepEqual(plain(harness.context.local()), {
    applied: [record.event.id],
    bestTimes: [["easy", 7]],
    prompts: [],
    handoffs: [],
  });
  const { queue, states, syncs } = plain(harness.context.read());
  assert.equal(queue.length, 1);
  assert.equal(queue[0].event.profile, null);
  assert.equal(queue[0].event.metric, 8);
  assert.equal(queue[0].completion.id, `completion-${record.event.id}`);
  assert.equal(states.at(-1).state, "publishing");
  assert.equal(syncs, 1);
  assert.equal(harness.stored(), null);

  // A publishable profile stored by then names the result.
  const named = load({ profile: { id: "player-named", name: "Named", icon: "icon.ico" } });
  const namedRecord = unsavedRecord("event-unsaved-named");
  named.store([namedRecord]);
  named.answers.push(receiptFor(namedRecord));
  await named.context.api.resumeGameStatsVerifications();
  assert.equal(named.context.read().queue[0].event.profile.name, "Named");
  assert.deepEqual(plain(named.context.local().prompts), []);

  // A result its page counted, but closed before marking so, is not counted
  // again and still publishes.
  const counted = load();
  const countedRecord = unsavedRecord("event-unsaved-counted");
  counted.store([countedRecord]);
  counted.context.seedApplied(countedRecord.event.id);
  counted.answers.push(receiptFor(countedRecord));
  await counted.context.api.resumeGameStatsVerifications();
  assert.deepEqual(plain(counted.context.local()), {
    applied: [],
    bestTimes: [],
    prompts: [],
    handoffs: [],
  });
  assert.equal(counted.context.read().queue[0]?.event.id, countedRecord.event.id);
  assert.equal(counted.context.read().queue.length, 1);
  assert.equal(counted.stored(), null);
});

test("an unsaved win that cannot publish is saved locally and settles like a saved one", async () => {
  // A transient failure saves the result and keeps its record, now saved,
  // for the next load, which publishes it once without counting it again.
  const transient = load();
  const record = unsavedRecord("event-unsaved-transient");
  transient.store([record]);
  transient.answers.push(Object.assign(new Error("Unavailable"), { status: 503 }));
  transient.answers.push(Object.assign(new Error("Unavailable"), { status: 503 }));
  transient.answers.push(
    Object.assign(new Error("Rate limited"), { status: 429, retryAfterMs: 3_600_000 }),
  );
  await transient.context.api.resumeGameStatsVerifications();
  assert.deepEqual(plain(transient.context.local().applied), [record.event.id]);
  assert.deepEqual(plain(transient.context.read()), { queue: [], states: [], syncs: 0 });
  const kept = transient.stored();
  assert.equal(kept[0].localSaved, true);
  const nextLoad = load();
  nextLoad.store(kept);
  nextLoad.context.seedApplied(record.event.id);
  nextLoad.answers.push(receiptFor(record));
  await nextLoad.context.api.resumeGameStatsVerifications();
  assert.deepEqual(plain(nextLoad.context.local().applied), []);
  assert.equal(nextLoad.context.read().queue.length, 1);

  // No request body, or a time later than shown: saved, and said once.
  const cases = [
    { record: unsavedRecord("event-unsaved-stub", { finish: false }), message: notices.unverified },
    { record: unsavedRecord("event-unsaved-late"), receipt: 10, message: notices.late },
  ];
  for (const entry of cases) {
    const harness = load();
    harness.store([entry.record]);
    if (entry.receipt) harness.answers.push(receiptFor(entry.record, entry.receipt));
    await harness.context.api.resumeGameStatsVerifications();
    assert.deepEqual(plain(harness.context.local().applied), [entry.record.event.id]);
    const { queue, states } = plain(harness.context.read());
    assert.deepEqual(queue, []);
    assert.deepEqual(states, [{ state: "ready", message: entry.message, localResult: true }]);
    assert.equal(harness.stored(), null);
  }

  // Reset here, or another tab's reset, during its verification: nothing publishes.
  for (const cancel of ["reset", "other-tab"]) {
    const harness = load();
    const pending = unsavedRecord(`event-unsaved-${cancel}`);
    harness.store([pending]);
    const release = held(harness, () => receiptFor(pending));
    const pass = harness.context.api.resumeGameStatsVerifications();
    await new Promise(setImmediate);
    if (cancel === "reset") harness.context.reset();
    else harness.storage.removeItem(STORAGE_KEY);
    release();
    await pass;
    const { queue, states } = plain(harness.context.read());
    assert.deepEqual(queue, [], cancel);
    assert.deepEqual(states, [], cancel);
  }
});

const loadHooks = ({ descriptor = { expiresAt: "2026-12-28T00:00:00.000Z" } } = {}) => {
  const context = vm.createContext({});
  vm.runInContext(
    [
      'const GAME_STATS_SUPPORTED_GAMES = ["minesweeper", "solitaire", "snake", "sudoku"];',
      "const calls = [];",
      "let finishOptions = null;",
      `const claimDescriptor = ${JSON.stringify(descriptor)};`,
      "const createGameSession = () => ({ issueGame: () => null, claimCompletion: () => ({ descriptor: claimDescriptor, finish: (id, options) => { finishOptions = options; return Promise.resolve({ id }); } }) });",
      "const gameStatsBackend = { buildVersion: 'sha256-test' };",
      "const isGameStatsBackendConfigured = () => true;",
      "const normalizeGameStatsSessionConfig = (game, config) => config;",
      "const requestIssuedGameStatsApi = () => null;",
      "const clearGameStatsLocalOnlyGameNotice = () => {};",
      "const createGameStatsEvent = (payload) => ({ id: 'event-hook-verification', ...payload });",
      "const recordGameStatsEvent = (event, key, options) => { calls.push(['record', event.id, Object.keys(options)]); return Promise.resolve(); };",
      "const rememberGameStatsVerification = (record) => calls.push(['remember', record]);",
      "const updateGameStatsVerification = (id, patch) => calls.push(['update', id, patch]);",
      extract(
        source,
        "const pickGameStatsResumeOptions =",
        "\n\nconst normalizeGameStatsVerification",
      ),
      extract(source, "const createGameStatsHooks =", "\n\nwindow.homeGameStats"),
      "const hooks = createGameStatsHooks('minesweeper', { statsSession: '' });",
      "hooks.issueGame({ difficulty: 'beginner' });",
      "globalThis.win = () => hooks.recordEvent({ type: 'win', metric: 7 }, { terminalTick: 3, sudokuNoHintsSeconds: 7, snakePreviousHighScore: 'x', onCanonicalMetric: () => {} });",
      "globalThis.read = () => ({ calls, finishOptions });",
      "globalThis.request = (verification) => finishOptions.onRequest(verification);",
      "globalThis.acknowledge = () => finishOptions.onAcknowledged();",
    ].join("\n"),
    context,
  );
  return context;
};

test("a claimed win is stored before its finish and gains its payload as the finish leaves", async () => {
  const context = loadHooks();
  await context.win();
  const event = { id: "event-hook-verification", type: "win", metric: 7, game: "minesweeper" };
  assert.deepEqual(plain(context.read().calls), [
    [
      "remember",
      {
        event,
        expiresAt: "2026-12-28T00:00:00.000Z",
        localSaved: false,
        // Only plain recorder options are kept for a later page.
        options: { sudokuNoHintsSeconds: 7 },
      },
    ],
    [
      "record",
      event.id,
      [
        "terminalTick",
        "sudokuNoHintsSeconds",
        "snakePreviousHighScore",
        "onCanonicalMetric",
        "completionPromise",
      ],
    ],
  ]);
  assert.equal(context.read().finishOptions.terminalTick, 3);
  context.request({ sessionId: "session-hook-001" });
  assert.deepEqual(plain(context.read().calls.at(-1)), [
    "update",
    event.id,
    { finish: { sessionId: "session-hook-001" } },
  ]);
  context.acknowledge();
  assert.deepEqual(plain(context.read().calls.at(-1)), [
    "update",
    event.id,
    { acknowledged: true },
  ]);

  // A claim on a board that was never issued has nothing to resume.
  const unissued = loadHooks({ descriptor: null });
  await unissued.win();
  assert.deepEqual(
    plain(unissued.read().calls).map(([kind]) => kind),
    ["record"],
  );
});

const loadRecordFlow = () => {
  const context = vm.createContext({});
  vm.runInContext(
    [
      "let gameStatsProfile = { id: 'player-flow', name: 'Flow', icon: 'icon.ico' };",
      "let gameStatsLocalState = { leaderboards: {}, playerRecords: {}, totals: { sudoku: { bestTimes: {} } } };",
      "const gameStatsGlobalState = {};",
      "let gameStatsLocalResetGeneration = 0; let applies = true;",
      "const calls = [];",
      "const normalizeGameStatsEvent = (value) => value ? { ...value } : null;",
      "const normalizeGameStatsEventProfile = (value) => value ? { ...value } : null;",
      "const isGameStatsPublishableProfile = (value) => Boolean(value);",
      "const gameStatsEventBeatsPersonalRecord = () => false;",
      "const gameStatsEventQualifiesForLeaderboard = () => false;",
      "const beginGameStatsMetricCorrection = () => null;",
      "const finishGameStatsMetricCorrection = () => {};",
      "const applyGameStatsEventToData = () => { if (gameStatsLocalResetGeneration) return true; return applies; };",
      "const updateGameStatsSudokuBestTime = () => {};",
      "const saveGameStatsLocalState = () => calls.push(['save']);",
      "const playGameStatsRecordHandoff = async () => {};",
      "const getGameStatsSession = () => null;",
      "const requestGameStatsProfile = async () => { gameStatsLocalResetGeneration += 1; return null; };",
      "const queueGameStatsSubmission = () => calls.push(['queue']);",
      "const isGameStatsSessionExpired = () => false;",
      "let gameStatsSyncState = 'ready';",
      "const setGameStatsSyncState = (state) => calls.push(['state', state]);",
      "const reportGameStatsSessionFailure = () => {};",
      "const syncQueuedGameStats = () => {};",
      "const updateGameStatsVerification = (id, patch) => calls.push(['update', id, patch.localSaved]);",
      "const forgetGameStatsVerification = (id) => calls.push(['forget', id]);",
      extract(source, "const recordGameStatsEvent =", "\n\nconst formatGameStatsCounter"),
      "globalThis.record = (completionPromise) => recordGameStatsEvent({ id: 'event-flow-001', game: 'solitaire', type: 'win', metric: 90, metricKind: 'moves' }, '', { completionPromise });",
      "globalThis.read = () => calls;",
      "globalThis.refuseApply = () => { applies = false; };",
      "globalThis.resetDuringProfile = () => { gameStatsProfile = null; };",
    ].join("\n"),
    context,
  );
  return context;
};

test("the in-page flow marks the local save and forgets the record once settled", async () => {
  const flow = loadRecordFlow();
  let settle;
  const recording = flow.record(
    new Promise((resolve) => {
      settle = resolve;
    }),
  );
  await new Promise(setImmediate);
  assert.deepEqual(plain(flow.read()), [["save"], ["update", "event-flow-001", true]]);
  settle({
    id: "completion-flow-001",
    token: "proof",
    expiresAt: "2999-01-01T00:00:00.000Z",
    elapsedMs: 1000,
    event: {
      id: "event-flow-001",
      game: "solitaire",
      type: "win",
      metric: 90,
      metricKind: "moves",
    },
  });
  await recording;
  assert.deepEqual(
    plain(flow.read()).map(([kind]) => kind),
    ["save", "update", "forget", "queue", "state"],
  );

  // Reset Local Stats during the profile prompt ends the flow before a save.
  const reset = loadRecordFlow();
  reset.resetDuringProfile();
  await reset.record(Promise.resolve(null));
  assert.deepEqual(plain(reset.read()), [["forget", "event-flow-001"]]);

  const refused = loadRecordFlow();
  refused.refuseApply();
  await refused.record(Promise.resolve(null));
  assert.deepEqual(plain(refused.read()), [["forget", "event-flow-001"]]);

  // Without a completion there is no stored record to touch.
  const legacy = loadRecordFlow();
  await legacy.record(null);
  assert.equal(
    plain(legacy.read()).some(([kind]) => kind === "update" || kind === "forget"),
    false,
  );
});

test("Reset Local Stats removes every stored verification", () => {
  const context = vm.createContext({});
  vm.runInContext(
    [
      "const removed = [];",
      `const GAME_STATS_VERIFICATION_STORAGE_KEY = "${STORAGE_KEY}";`,
      "const removeStorage = (storage, key) => removed.push(key);",
      "let gameStatsLocalResetGeneration = 0;",
      "let gameStatsExpiredResultNoticePending = false; let gameStatsLocalResultNotice = null;",
      "const gameStatsDraftProfile = null; let gameStatsLocalState = null;",
      "const gameStatsLocalSources = []; const gameStatsSyncPromise = null;",
      "let gameStatsSyncState = 'ready';",
      "const clearGameStatsDroppedResults = () => {};",
      "const createEmptyGameStatsData = () => ({});",
      "const saveGameStatsLocalState = () => {};",
      "const clearGameStatsProfile = () => {};",
      "const setGameStatsSyncState = () => {};",
      extract(
        source,
        "const resetGameProgressLocalData =",
        "\n\nconst renderGameStatsSyncStatus =",
      ),
      "resetGameProgressLocalData();",
      "globalThis.removed = removed;",
    ].join("\n"),
    context,
  );
  assert.deepEqual(plain(context.removed), [STORAGE_KEY]);
});
