import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const [commonSource, minesweeperSource] = await Promise.all([
  readFile(new URL("../scripts/home/games/rules.js", import.meta.url), "utf8"),
  readFile(new URL("../scripts/home/games/minesweeper.js", import.meta.url), "utf8"),
]);

const createHarness = () => {
  const context = vm.createContext({});
  vm.runInContext(`${commonSource}\n${minesweeperSource}`, context);
  return {
    context,
    rules: context.homeMinesweeperRules,
    inRealm: (value) =>
      vm.runInContext(`JSON.parse(${JSON.stringify(JSON.stringify(value))})`, context),
  };
};

const plain = (value) => JSON.parse(JSON.stringify(value));

const revealedCells = (state) =>
  plain(state.cells.flatMap((cell, index) => (cell.revealed ? [index] : [])));

/**
 * A beginner board whose corner reveal at 80 opens only 70, 71 and 79. The
 * number at 70 touches the mines at 62 and 78 and three covered squares: the
 * empty one at 60, then 61 and 69, which border it.
 */
const CASCADING_CHORD_BOARD = Object.freeze({
  configuration: { difficulty: "beginner", cols: 9, rows: 9, mines: 10 },
  firstCell: 80,
  mineCells: [0, 1, 2, 3, 4, 5, 6, 7, 62, 78],
});

test("Minesweeper publishes a frozen deterministic generator with first-cell safety", () => {
  const { rules, inRealm } = createHarness();
  assert.equal(Object.isFrozen(rules), true);
  const options = inRealm({ seed: 0x12345678, firstCell: 40 });
  const first = rules.generate(inRealm({ difficulty: "beginner" }), options);
  const second = rules.generate(
    inRealm({ difficulty: "beginner" }),
    inRealm({ seed: 0x12345678, firstCell: 40 }),
  );
  assert.deepEqual(plain(first), plain(second));
  assert.equal(first.mineCells.length, 10);
  assert.equal(new Set(first.mineCells).size, 10);
  const protectedCells = new Set([40, ...rules.neighborsFor(40, 9, 9)]);
  assert.equal(
    first.mineCells.some((index) => protectedCells.has(index)),
    false,
  );
  assert.notDeepEqual(
    plain(first.mineCells),
    plain(
      rules.generate(
        inRealm({ difficulty: "beginner" }),
        inRealm({ seed: 0x12345679, firstCell: 40 }),
      ).mineCells,
    ),
  );
  assert.doesNotMatch(
    minesweeperSource,
    /\b(?:document|localStorage|fetch|setTimeout)\b|Math\.random/,
  );
  const browser = vm.createContext({ window: {} });
  vm.runInContext(`${commonSource}\n${minesweeperSource}`, browser);
  assert.equal(Object.isFrozen(browser.window.homeMinesweeperRules), true);
});

test("Minesweeper validates issued layouts and clones independent logical state", () => {
  const { rules, inRealm } = createHarness();
  const raw = rules.generate(
    inRealm({ difficulty: "intermediate" }),
    inRealm({ seed: 7, firstCell: 0 }),
  );
  const state = rules.initial(raw);
  state.cells[0].revealed = true;
  assert.equal(raw.mineCells.includes(0), false);
  assert.equal(rules.initial(raw).cells[0].revealed, false);
  const malformed = plain(raw);
  malformed.mineCells[1] = malformed.mineCells[0];
  assert.throws(() => rules.initial(inRealm(malformed)), /Duplicate/);
  const unsafe = plain(raw);
  unsafe.mineCells[0] = 0;
  assert.throws(() => rules.initial(inRealm(unsafe)), /not protected/);
  assert.throws(() =>
    rules.generate(inRealm({ difficulty: "custom" }), inRealm({ seed: 1, firstCell: 0 })),
  );
  assert.throws(() => rules.initial(inRealm({ ...plain(raw), extra: true })));
});

test("Minesweeper replays marks, first reveal, flood fill, and a complete win", () => {
  const { rules, inRealm } = createHarness();
  const apply = (state, action) =>
    rules.transition(state, inRealm({ seq: state.nextSeq, ...action }));
  const raw = rules.generate(
    inRealm({ difficulty: "beginner" }),
    inRealm({ seed: 99, firstCell: 0 }),
  );
  const state = rules.initial(raw);
  const markedCell = raw.mineCells[0];
  apply(state, { op: "mark", cell: markedCell, mark: "flag" });
  apply(state, { op: "mark", cell: markedCell, mark: "question" });
  apply(state, { op: "mark", cell: markedCell, mark: "none" });
  apply(state, { op: "reveal", cell: 0 });
  assert.equal(state.started, true);
  assert.equal(state.cells[0].revealed, true);
  for (let index = 0; index < state.cells.length && !state.terminal; index += 1) {
    if (!state.cells[index].mine && !state.cells[index].revealed) {
      apply(state, { op: "reveal", cell: index });
    }
  }
  assert.deepEqual(plain(rules.result(state)), {
    terminal: true,
    won: true,
    lost: false,
    score: null,
    moves: state.moves,
    assistance: "none",
    configuration: { difficulty: "beginner" },
  });
  assert.equal(state.flagCount, 10);
  assert.equal(state.cells.filter((cell) => cell.mine && cell.mark === "flag").length, 10);
});

test("Minesweeper rejects altered actions and stops permanently at a loss", () => {
  const { rules, inRealm } = createHarness();
  const apply = (state, action) =>
    rules.transition(state, inRealm({ seq: state.nextSeq, ...action }));
  const raw = rules.generate(
    inRealm({ difficulty: "beginner" }),
    inRealm({ seed: 123, firstCell: 0 }),
  );
  const wrongFirst = rules.initial(raw);
  assert.throws(
    () => rules.transition(wrongFirst, inRealm({ seq: 1, op: "reveal", cell: 1 })),
    (error) => error.code === "first-cell-mismatch",
  );
  const state = rules.initial(raw);
  apply(state, { op: "reveal", cell: 0 });
  const mine = raw.mineCells.find((index) => !state.cells[index].revealed);
  apply(state, { op: "reveal", cell: mine });
  assert.equal(state.terminal, true);
  assert.equal(state.lost, true);
  assert.equal(state.cells[mine].blown, true);
  assert.equal(state.cells.filter((cell) => cell.mine && cell.revealed).length, 10);
  assert.throws(
    () => apply(state, { op: "mark", cell: 1, mark: "flag" }),
    (error) => error.code === "terminal",
  );
  const fresh = rules.initial(raw);
  assert.throws(() => rules.transition(fresh, inRealm({ seq: 2, op: "reveal", cell: 0 })));
  assert.throws(() =>
    rules.transition(fresh, inRealm({ seq: 1, op: "reveal", cell: 0, extra: 1 })),
  );
});

test("Minesweeper chords legal neighbors and halts the chord on its first mine", () => {
  const { rules, inRealm } = createHarness();
  const apply = (state, action) =>
    rules.transition(state, inRealm({ seq: state.nextSeq, ...action }));
  let scenario = null;
  for (let seed = 1; seed < 200 && !scenario; seed += 1) {
    const raw = rules.generate(
      inRealm({ difficulty: "beginner" }),
      inRealm({ seed, firstCell: 0 }),
    );
    const state = rules.initial(raw);
    apply(state, { op: "reveal", cell: 0 });
    for (let index = 0; index < state.cells.length; index += 1) {
      const cell = state.cells[index];
      if (!cell.revealed || cell.adjacent < 1) continue;
      const neighbors = rules.neighborsFor(index, 9, 9);
      const mines = neighbors.filter((neighbor) => state.cells[neighbor].mine);
      const safeCovered = neighbors.filter(
        (neighbor) => !state.cells[neighbor].mine && !state.cells[neighbor].revealed,
      );
      if (mines.length === cell.adjacent && safeCovered.length) {
        scenario = { raw, index, mines, safeCovered };
        break;
      }
    }
  }
  assert.ok(scenario, "expected a deterministic chord scenario");
  const legal = rules.initial(scenario.raw);
  apply(legal, { op: "reveal", cell: 0 });
  scenario.mines.forEach((cell) => {
    apply(legal, { op: "mark", cell, mark: "flag" });
  });
  apply(legal, { op: "chord", cell: scenario.index });
  assert.equal(
    scenario.safeCovered.some((cell) => legal.cells[cell].revealed),
    true,
  );

  const losing = rules.initial(scenario.raw);
  losing.cells.forEach((cell) => {
    Object.assign(cell, {
      mine: false,
      adjacent: 0,
      revealed: false,
      mark: "none",
      blown: false,
      misflagged: false,
    });
  });
  losing.started = true;
  losing.firstCell = 10;
  losing.cells[10].revealed = true;
  losing.cells[10].adjacent = 1;
  losing.cells[1].mine = true;
  losing.revealedSafeCount = 1;
  losing.flagCount = 0;
  losing.moves = 0;
  losing.nextSeq = 1;
  apply(losing, { op: "mark", cell: 0, mark: "flag" });
  apply(losing, { op: "chord", cell: 10 });
  assert.equal(losing.lost, true);
  assert.equal(losing.cells[1].blown, true);
  assert.equal(losing.cells[2].revealed, false, "the chord stops at the triggered mine");
});

test("Minesweeper accepts a chord whose first opened square uncovers its other covered ones", () => {
  const { rules, inRealm } = createHarness();
  const apply = (state, action) =>
    rules.transition(state, inRealm({ seq: state.nextSeq, ...action }));
  const state = rules.initial(inRealm(CASCADING_CHORD_BOARD));
  apply(state, { op: "reveal", cell: 80 });
  assert.deepEqual(revealedCells(state), [70, 71, 79, 80]);
  apply(state, { op: "mark", cell: 62, mark: "flag" });
  apply(state, { op: "mark", cell: 78, mark: "flag" });
  // The chord opens 60, 61 and 69 in that order. 60 is empty, so opening it
  // uncovers the other two before the chord reaches them.
  apply(state, { op: "chord", cell: 70 });
  assert.deepEqual(
    [60, 61, 69].map((cell) => state.cells[cell].revealed),
    [true, true, true],
  );
  assert.equal(state.moves, 4);
  assert.equal(state.nextSeq, 5);
  assert.equal(state.revealedSafeCount, 70);
  assert.equal(state.terminal, false);
  apply(state, { op: "reveal", cell: 8 });
  assert.equal(rules.result(state).won, true);
  assert.equal(state.moves, 5);
});

test("Minesweeper applies a whole action or leaves the state untouched", () => {
  const { rules, inRealm } = createHarness();
  const tally = { chords: 0, floods: 0, rejections: 0 };
  /** Applies one action; a refusal must be a rule error that changed nothing. */
  const attempt = (state, action, label) => {
    const before = JSON.stringify(state);
    try {
      rules.transition(state, inRealm({ seq: state.nextSeq, ...action }));
      return true;
    } catch (error) {
      assert.equal(error.code, "illegal-action", `${label}: ${error.message}`);
      assert.ok(JSON.stringify(state) === before, `${label}: a rejected action changed the state`);
      tally.rejections += 1;
      return false;
    }
  };
  for (const difficulty of ["beginner", "intermediate", "expert"]) {
    const { cols, rows } = rules.CONFIGURATIONS[difficulty];
    for (let seed = 1; seed <= 8; seed += 1) {
      const firstCell = (seed * 37) % (cols * rows);
      const opened = rules.initial(
        rules.generate(inRealm({ difficulty }), inRealm({ seed, firstCell })),
      );
      rules.transition(opened, inRealm({ seq: 1, op: "reveal", cell: firstCell }));
      opened.cells.forEach((cell, index) => {
        const label = `${difficulty} seed ${seed} cell ${index}`;
        if (!cell.revealed) {
          assert.equal(attempt(opened, { op: "chord", cell: index }, label), false);
          return;
        }
        assert.equal(attempt(opened, { op: "reveal", cell: index }, label), false);
        assert.equal(attempt(opened, { op: "mark", cell: index, mark: "flag" }, label), false);
        if (cell.adjacent === 0) return;
        // A chord with too few flags is refused before it opens anything.
        assert.equal(attempt(opened, { op: "chord", cell: index }, label), false);
        const state = inRealm(opened);
        const neighbors = rules.neighborsFor(index, cols, rows);
        neighbors
          .filter((neighbor) => state.cells[neighbor].mine)
          .forEach((neighbor) => {
            assert.equal(attempt(state, { op: "mark", cell: neighbor, mark: "flag" }, label), true);
          });
        const safeCovered = neighbors.filter(
          (neighbor) => !state.cells[neighbor].mine && !state.cells[neighbor].revealed,
        );
        const moves = state.moves;
        assert.equal(
          attempt(state, { op: "chord", cell: index }, label),
          safeCovered.length > 0,
          `${label}: a correctly flagged chord opens its covered squares`,
        );
        if (!safeCovered.length) return;
        tally.chords += 1;
        if (safeCovered.some((neighbor) => state.cells[neighbor].adjacent === 0)) tally.floods += 1;
        assert.equal(state.moves, moves + 1, label);
        assert.equal(
          safeCovered.every((neighbor) => state.cells[neighbor].revealed),
          true,
          label,
        );
        // Nothing is left for a second chord, unless the first one won the game.
        if (!state.terminal) {
          assert.equal(attempt(state, { op: "chord", cell: index }, label), false);
        }
      });
    }
  }
  // The boards are fixed, so these floors only prove the loop met each case:
  // accepted chords, chords that open an empty square, and refusals.
  assert.ok(tally.chords >= 300, `only ${tally.chords} chords were accepted`);
  assert.ok(tally.floods >= 10, `only ${tally.floods} chords opened an empty square`);
  assert.ok(tally.rejections >= 8000, `only ${tally.rejections} actions were rejected`);
});

test("Minesweeper charges generation and transition work budgets", () => {
  const { context, rules, inRealm } = createHarness();
  const tinyBudget = context.homeGameRules.createBudget(1);
  assert.throws(
    () =>
      rules.generate(inRealm({ difficulty: "beginner" }), {
        seed: 1,
        firstCell: 0,
        budget: tinyBudget,
      }),
    (error) => error.code === "replay-limit",
  );
  const raw = rules.generate(
    inRealm({ difficulty: "beginner" }),
    inRealm({ seed: 1, firstCell: 0 }),
  );
  const state = rules.initial(raw);
  assert.throws(
    () =>
      rules.transition(
        state,
        inRealm({ seq: 1, op: "reveal", cell: 0 }),
        context.homeGameRules.createBudget(0),
      ),
    (error) => error.code === "replay-limit",
  );
  const limited = rules.initial(raw);
  limited.nextSeq = context.homeGameRules.GAME_RULE_LIMITS.minesweeper.inputs + 1;
  assert.throws(
    () =>
      rules.transition(
        limited,
        inRealm({
          seq: limited.nextSeq,
          op: "reveal",
          cell: 0,
        }),
      ),
    (error) => error.code === "replay-limit",
  );
});
