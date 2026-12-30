import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import { readHomeScript } from "./helpers/home-scripts.mjs";
import { settledTurn } from "./helpers/settled-turn.mjs";

const puzzle = "402030000795020003001705400100004005609000000248507310900108500800050071017043092";
const solution =
  "462831957795426183381795426173984265659312748248567319926178534834259671517643892";
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const settle = settledTurn;

async function controller(
  issueGame,
  { cold = false, noteMode = false, playing = true, realSession = false } = {},
) {
  const source = await readHomeScript("sudoku");
  const slice = (start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from);
    return source.slice(from, to);
  };
  const seen = { boards: [], inputs: [], workerCalls: 0, drops: 0, saves: 0, starts: 0, pauses: 0 };
  const waiters = [];
  const context = vm.createContext({
    issueGame,
    seen,
    puzzle,
    solution,
    cold,
    noteMode,
    playing,
    waiters,
    realSession,
    crypto: webcrypto,
    performance,
    setTimeout,
    clearTimeout,
    TextEncoder,
    AbortController,
  });
  for (const name of ["rules", "sudoku", "session"]) {
    vm.runInContext(
      await readFile(new URL(`../scripts/home/games/${name}.js`, import.meta.url), "utf8"),
      context,
    );
  }
  vm.runInContext(
    `
    const sudokuRules = {
      ...homeSudokuRules,
      initial: (value) => {
        seen.initialCalls = (seen.initialCalls || 0) + 1;
        return homeSudokuRules.initial(value);
      },
    };
    const createBudget = homeGameRules.createBudget;
    const SUDOKU_CELL_COUNT = 81;
    const SUDOKU_GENERATING_STATUS = 'Generating';
    let sudokuState = { difficulty: 'easy', puzzleId: 'old', noteMode, playing, solved: false, statsSession: 'old-session' };
    let sudokuGame = sudokuRules.initial({ difficulty: 'easy', puzzle, solution });
    seen.initialCalls = 0;
    const session = realSession ? homeGameSession.createGameSession({
      game: 'sudoku', getState: () => sudokuState,
      buildVersion: 'sha256-' + 'a'.repeat(64),
      request: async (path, payload) => {
        (seen.requests ||= []).push({ path, payload });
        if (path === '/sessions') {
          const response = JSON.parse(JSON.stringify(await issueGame(payload.config)));
          return {
            ...response, id: response.gameId, game: 'sudoku',
            token: 'test-token', config: payload.config,
            resultProtocol: 2, rulesVersion: 1, replayVersion: 1, generatorVersion: 1,
            initialCommitment: await homeGameSession.replayHash(response.initial),
            expiresAt: new Date(Date.now() + 60000).toISOString(),
            timing: { phase: 'ready', revision: 0, elapsedMs: 0 },
            limits: { ...homeGameRules.GAME_RULE_LIMITS.sudoku },
          };
        }
        if (path.endsWith('/timing')) return {
          timing: { phase: payload.operation === 'pause' ? 'paused' : 'running', revision: 1, elapsedMs: 0 },
        };
        throw Error('Unexpected session path: ' + path);
      },
    }) : null;
    let sudokuPendingRestore = null;
    const endSudokuRestoreWait = () => {};
    const holdSudokuSessionLock = (id) => { (seen.locks ||= []).push(['hold', id]); };
    const releaseSudokuSessionLock = () => { (seen.locks ||= []).push(['release']); };
    let sudokuPuzzleReady = true;
    let sudokuPuzzleRequestToken = 0;
    let sudokuPendingDifficulty = null;
    let sudokuPendingAdoption = null;
    let sudokuPaused = false;
    let sudokuStatusBeforePause = '';
    const sudokuGrid = { setAttribute: (key, value) => { seen[key] = value; } };
    const sudokuStats = {
      issueGame: (config) => {
        (seen.issueStates ||= []).push(sudokuState.statsSession);
        if (session) return session.issueGame(config);
        const result = issueGame(config);
        return result && Promise.resolve(result).then((value) => JSON.parse(JSON.stringify(value)));
      },
      dropSession: () => {
        seen.drops++;
        session?.dropSession();
        sudokuState.statsSession = '';
      },
      recordInput: (action) => {
        if (!session || session.recordInput(action)) seen.inputs.push(action);
      },
    };
    const normalizeSudokuDifficulty = (value) => value;
    const normalizeSudokuValues = (unused, value) => [...value].map((digit) => digit === '0' ? '' : digit);
    const createSudokuEmptyNotes = () => Array(81).fill('');
    const createSudokuPuzzleId = (difficulty) => 'local-' + difficulty;
    const updateSudokuDifficultyButtons = () => { seen.difficulty = sudokuPendingDifficulty; };
    const sudokuCells = () => [];
    const refreshSudokuCellDisplay = () => {};
    const syncSudokuCellFeedback = () => {};
    const sudokuUndo = null;
    const sudokuRedo = null;
    const normalizeSudokuSelectedIndex = (value) => value;
    const pauseSudokuTimer = () => { seen.pauses++; };
    const resetSudokuTimer = () => {};
    const startSudokuTimer = () => { seen.starts++; session?.resumeGame(); };
    const scheduleSudokuSave = () => { seen.saves++; };
    const isSudokuWindowVisible = () => true;
    const setSudokuStatus = (value) => { seen.status = value; };
    const hideSudokuErrorsPrompt = () => {};
    const hideSudokuSolvePopup = () => {};
    const returnSudokuPuzzleToPool = () => {};
    const cancelSudokuPuzzleWaiter = (difficulty, adopt) => {
      const index = waiters.indexOf(adopt);
      if (index >= 0) waiters.splice(index, 1);
    };
    const withSudokuPuzzle = (difficulty, adopt) => {
      seen.workerCalls++;
      if (cold) waiters.push(adopt); else adopt({ puzzle, solution });
    };
    ${slice("const projectSudokuGame =", "const formatSudokuTime =")}
    const renderSudoku = () => {
      projectSudokuGame();
      seen.boards.push(sudokuState.puzzleId);
      setSudokuStatus('Ready');
    };
    ${slice("const setSudokuGeneratingState =", "\nsudokuDifficultyButtons.forEach")}
    globalThis.load = loadSudokuDifficulty;
    globalThis.move = applySudokuMove;
    globalThis.read = () => ({ pending: sudokuPendingDifficulty !== null, ready: sudokuPuzzleReady,
      game: sudokuGame, state: sudokuState });
    globalThis.deliverLocal = () => waiters.shift()({ puzzle, solution });
    globalThis.pause = () => { sudokuPaused = true; };
    globalThis.session = session;
    globalThis.window = {};
    window.homeSudoku = Object.freeze({
      ${slice("get sudokuState() {", "\n  },")}
      },
    });

  `,
    context,
  );
  return { context, seen };
}
const issued = (gameId = "server-board", difficulty = "easy") => ({
  id: gameId,
  gameId,
  sessionKey: gameId + "-key",
  initial: { difficulty, puzzle, solution },
});

test("issuance commits one board without consuming a local puzzle; carried Notes is recorded", async () => {
  const reply = deferred();
  const { context, seen } = await controller(() => reply.promise, { noteMode: true });
  context.load("easy");
  assert.equal(context.read().game, null, "old restore no longer owns an engine");
  assert.equal(context.read().pending, true);
  assert.equal(context.read().ready, false);
  assert.equal(seen["aria-busy"], "true");
  assert.equal(context.move({ op: "check" }), false);
  assert.equal(context.move({ op: "setNoteMode", enabled: false }), false);
  assert.deepEqual(seen.inputs, []);
  assert.deepEqual(seen.boards, []);
  assert.equal(seen.workerCalls, 0);
  // A new puzzle lets go of the old session's lock and holds the issued one's.
  assert.deepEqual(JSON.parse(JSON.stringify(seen.locks)), [["release"]]);
  reply.resolve(issued());
  await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(seen.locks)), [["release"], ["hold", issued().id]]);
  assert.deepEqual(seen.boards, ["server-board"]);
  assert.equal(seen.workerCalls, 0);
  assert.equal(context.read().pending, false);
  assert.equal(context.read().ready, true);
  assert.equal(context.read().state.noteMode, true);
  assert.deepEqual(JSON.parse(JSON.stringify(seen.inputs)), [{ op: "setNoteMode", enabled: true }]);
  assert.equal(seen["aria-busy"], "false");
  assert.equal(seen.starts, 1);
});

test("unavailable issuance keeps a warm local adoption synchronous", async () => {
  const { context, seen } = await controller(() => null);
  context.load("easy");
  assert.deepEqual(seen.boards, ["local-easy"]);
  assert.equal(context.read().ready, true);
  assert.equal(seen.workerCalls, 1);
});

for (const failure of ["null", "reject", "throw"]) {
  test(`${failure} issuance falls back once and keeps a cold worker pending until delivery`, async () => {
    const { context, seen } = await controller(
      () => {
        if (failure === "throw") throw Error("offline");
        return failure === "null" ? Promise.resolve(null) : Promise.reject(Error("offline"));
      },
      { cold: true },
    );
    context.load("hard");
    await settle();
    assert.equal(seen.workerCalls, 1);
    assert.deepEqual(seen.boards, []);
    assert.equal(context.read().pending, true);
    context.pause();
    context.deliverLocal();
    assert.deepEqual(seen.boards, ["local-hard"]);
    assert.equal(seen.status, "Paused");
    assert.equal(seen.starts, 0);
  });
}

test("superseded issuance cannot replace or detach the newest board", async () => {
  const first = deferred();
  const second = deferred();
  let calls = 0;
  const { context, seen } = await controller(() =>
    ++calls === 1 ? first.promise : second.promise,
  );
  context.load("easy");
  context.load("hard");
  assert.equal(seen.difficulty, "hard");
  assert.equal(
    context.read().state.difficulty,
    "easy",
    "the previous board still owns its difficulty",
  );
  second.resolve(issued("newest", "hard"));
  await settle();
  const drops = seen.drops;
  first.resolve(issued("stale"));
  await settle();
  assert.deepEqual(seen.boards, ["newest"]);
  assert.equal(seen.drops, drops);
  assert.equal(seen.workerCalls, 0);
});

test("a superseded failed issuance does not start a local fallback", async () => {
  const first = deferred();
  let calls = 0;
  const { context, seen } = await controller(() => (++calls === 1 ? first.promise : null));
  context.load("easy");
  context.load("hard");
  first.reject(Error("late failure"));
  await settle();
  assert.deepEqual(seen.boards, ["local-hard"]);
  assert.equal(seen.workerCalls, 1);
});

test("boot adoption preserves the welcome state and does not start the clock", async () => {
  const { context, seen } = await controller(() => Promise.resolve(issued()), { playing: false });
  context.load("easy");
  await settle();
  assert.equal(context.read().state.playing, false);
  assert.equal(seen.starts, 0);
});

test("issued adoption retains real session ownership for Notes, timing and live state consumers", async () => {
  const { context, seen } = await controller(() => Promise.resolve(issued()), {
    realSession: true,
    noteMode: true,
  });
  const oldState = context.window.homeSudoku.sudokuState;
  context.load("easy");
  for (let attempt = 0; attempt < 100 && !context.session.hasIssuedGame(); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await settle();
  assert.deepEqual(
    Array.from(seen.issueStates),
    [""],
    "the previous session is detached before issuance",
  );
  assert.deepEqual(seen.boards, ["server-board"]);
  assert.equal(seen.initialCalls, 1, "the issued rule state is initialized exactly once");
  assert.equal(
    context.session.hasIssuedGame(),
    true,
    "active(getState) must survive state replacement",
  );
  assert.notEqual(context.window.homeSudoku.sudokuState, oldState);
  assert.equal(context.window.homeSudoku.sudokuState, context.read().state);
  assert.equal(context.read().state.statsSession, "sudoku-issued-1");
  assert.equal(context.read().state.noteMode, true);
  const saved = context.session.exportGame();
  assert.ok(saved);
  const replay = [...saved.inputs, ...saved.bufferedInputs];
  assert.deepEqual(JSON.parse(JSON.stringify(replay)), [
    { op: "setNoteMode", enabled: true, seq: 1 },
  ]);
  assert.equal(seen.requests.filter(({ path }) => path.endsWith("/timing")).length, 1);
  const claim = context.session.claimCompletion();
  assert.ok(claim, "the adopted board can claim its original verification session");
});

for (const [label, corrupt] of [
  [
    "wrong difficulty",
    (value) => {
      value.initial.difficulty = "hard";
    },
  ],
  [
    "missing initial",
    (value) => {
      delete value.initial;
    },
  ],
  [
    "unknown rule field",
    (value) => {
      value.initial.unexpected = true;
    },
  ],
  [
    "invalid solution",
    (value) => {
      value.initial.solution = "1".repeat(81);
    },
  ],
  [
    "missing session key",
    (value) => {
      delete value.sessionKey;
    },
  ],
]) {
  test(`invalid issuance (${label}) drops its proof and adopts one local fallback`, async () => {
    const descriptor = issued();
    corrupt(descriptor);
    const { context, seen } = await controller(() => Promise.resolve(descriptor), {
      noteMode: true,
    });
    context.load("easy");
    await settle();
    assert.equal(seen.initialCalls, 2, "one issued validation and one local initialization");
    assert.deepEqual(seen.boards, ["local-easy"]);
    assert.equal(seen.workerCalls, 1);
    assert.equal(seen.drops, 2, "detach old session, then discard invalid issuance");
    assert.equal(context.read().state.statsSession, "");
    assert.equal(context.read().state.noteMode, true);
    assert.equal(context.read().pending, false);
    assert.equal(seen["aria-busy"], "false");
    assert.deepEqual(seen.inputs, [], "invalid issuance never records carried Notes");
  });
}
