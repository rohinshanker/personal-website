import { expect, test } from "./deterministic.mjs";
import { routeHomeScript } from "./helpers/home-script-routes.mjs";
import {
  installDelayedSudokuGeneratorReplies,
  openHomeDesktop,
  openSudokuBoard,
} from "./helpers/rendered-site.mjs";

/**
 * Rendered contract for off-thread puzzle generation: the carve runs in a
 * worker, the boot loader offers Play on a real puzzle rather than on a
 * timer, New Game returns immediately whether or not a puzzle is warm, and a
 * browser that cannot start the worker still gets a playable board.
 */

test.setTimeout(180_000);

const DESKTOP = Object.freeze({ width: 1280, height: 800 });
const WORKER_SOURCE = "scripts/home/sudoku-generator.worker.js";
const GENERATION_TIMEOUT_MS = 60_000;
/**
 * A click that holds the page thread this long has frozen the window, as the
 * carver that once ran on this thread did for seconds.
 *
 * The limit cannot be much lower. Elapsed time includes whatever else the
 * machine is doing: a click that carved nothing has taken 146 ms on two busy
 * cores. So it cannot tell today's carver apart, which takes 2 to 55 ms. Where
 * a worker runs, `clickAndRead` tells it from the generator's own books; where
 * none can start, the static puzzle read after each click shows that nothing
 * was carved.
 */
const NON_BLOCKING_MS = 1_000;

const installGenerationBridge = async (page) => {
  await routeHomeScript(page, "sudoku", (source) =>
    source.replace(
      /\n\}\)\(\);\s*$/,
      `
window.__sudokuGenerationTest = Object.freeze({
  readPuzzle: () => ({
    difficulty: sudokuState.difficulty,
    puzzle: sudokuState.puzzle,
    puzzleId: sudokuState.puzzleId,
    solution: sudokuState.solution,
  }),
  staticPuzzleFor: (difficulty) => SUDOKU_PUZZLES[difficulty].puzzle,
  pooledCountFor: (difficulty) => sudokuPuzzlePool.get(difficulty)?.length || 0,
  waiterCountFor: (difficulty) => sudokuPuzzleWaiters.get(difficulty)?.length || 0,
  inFlightCount: () => sudokuGeneratorRequests.size,
  isPuzzleReady: () => sudokuPuzzleReady,
  readBoard: () => ({
    undoDisabled: sudokuUndo.disabled,
    // Blank cells read as "0" so the board compares against a puzzle string.
    values: sudokuState.values.map((value) => value || "0").join(""),
  }),
});
})();`,
    ),
  );
};

const bridge = (page, method, ...args) =>
  page.evaluate(([name, params]) => window.__sudokuGenerationTest[name](...params), [method, args]);

/** Clicks in page context and reports how long the main thread was held. */
const timeClick = (page, selector) =>
  page.evaluate((target) => {
    const start = performance.now();
    document.querySelector(target).click();
    return performance.now() - start;
  }, selector);

/**
 * Clicks in page context and reads the generator's books for `difficulty`
 * before the page can run anything else. What they show when the click
 * returns was done inside it: a puzzle carved on this thread would already be
 * on the board or back in the pool, with no request left for the worker.
 */
const clickAndRead = (page, selector, difficulty) =>
  page.evaluate(
    ([target, level]) => {
      const start = performance.now();
      document.querySelector(target).click();
      const heldMs = performance.now() - start;
      const generation = window.__sudokuGenerationTest;
      return {
        heldMs,
        board: generation.readPuzzle().difficulty,
        pooled: generation.pooledCountFor(level),
        waiting: generation.waiterCountFor(level),
        inFlight: generation.inFlightCount(),
      };
    },
    [selector, difficulty],
  );

const waitForGeneratedBoard = async (page, win, previousDifficulty) => {
  await expect(win.locator("#sudoku-grid")).toHaveAttribute("aria-busy", "false", {
    timeout: GENERATION_TIMEOUT_MS,
  });
  await expect
    .poll(async () => (await bridge(page, "readPuzzle")).difficulty, {
      timeout: GENERATION_TIMEOUT_MS,
    })
    .not.toBe(previousDifficulty);
  return bridge(page, "readPuzzle");
};

test("the boot loader offers Play on a real puzzle carved in the worker", async ({ page }) => {
  await installGenerationBridge(page);
  await openHomeDesktop(page, DESKTOP);

  // The worker source is prefetched with a version token like every other
  // shipped asset, and the Sudoku feature reads its URL from that declaration.
  const source = page.locator("#sudoku-generator-source");
  await expect(source).toHaveAttribute("as", "worker");
  expect(await source.getAttribute("href")).toMatch(
    new RegExp(`^${WORKER_SOURCE.replace(/[.]/g, "[.]")}[?]v=.+$`),
  );

  // Fetching the file is not running it: nobody has carved a puzzle on a
  // page where Sudoku was never opened.
  expect(await bridge(page, "isPuzzleReady")).toBe(false);
  expect((await bridge(page, "readPuzzle")).puzzle).toBe("0".repeat(81));

  const win = await openSudokuBoard(page);
  expect(await bridge(page, "isPuzzleReady")).toBe(true);

  // Play was offered only once a real puzzle existed behind the loader.
  const state = await bridge(page, "readPuzzle");
  expect(state.puzzle).toMatch(/^[0-9]{81}$/);
  expect(state.puzzle.replace(/0/g, "").length).toBeGreaterThan(20);
  expect(state.solution).toMatch(/^[1-9]{81}$/);
  expect(state.puzzleId).toMatch(/^generated-easy-/);
  await expect(win.locator(".sudoku-cell.is-given")).toHaveCount(
    state.puzzle.replace(/0/g, "").length,
  );

  // One spare is kept warm for the difficulty in play, and no others.
  await expect
    .poll(() => bridge(page, "pooledCountFor", "easy"), { timeout: GENERATION_TIMEOUT_MS })
    .toBe(1);
  expect(await bridge(page, "pooledCountFor", "extreme")).toBe(0);
});

test("a ready puzzle still shows the opening meter and custom cursor before Play", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await installGenerationBridge(page);
  await openHomeDesktop(page, DESKTOP);
  const win = await openSudokuBoard(page);
  const previousBoard = await bridge(page, "readPuzzle");
  await win.locator('[data-close="sudoku"]').click();
  await expect(win).toBeHidden();

  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
  await page.locator('.desktop-icon[data-app="sudoku"]').evaluate((icon) => icon.click());
  await page.clock.runFor(650);
  expect(await bridge(page, "isPuzzleReady")).toBe(true);
  await expect(win.locator("#sudoku-play")).toBeDisabled();
  const meter = win.locator("#sudoku-loading-meter");
  await expect(meter).toBeVisible();
  const progress = Number(await meter.getAttribute("aria-valuenow"));
  expect(progress).toBeGreaterThan(0);
  expect(progress).toBeLessThan(100);
  await expect(meter).toHaveCSS("cursor", /^url\("[^"]*working-in-background-light-1\.png"\)/);
  await page.clock.runFor(649);
  await expect(win.locator("#sudoku-play")).toBeDisabled();
  await page.clock.runFor(100);
  await expect(win.locator("#sudoku-play")).toBeEnabled();
  await expect(meter).toHaveAttribute("aria-valuenow", "100");
  await expect(meter).not.toHaveCSS("cursor", /working-in-background/);
  expect(await bridge(page, "readPuzzle")).toEqual(previousBoard);
});

test("New Game and a cold difficulty both return without holding the thread", async ({ page }) => {
  await installGenerationBridge(page);
  await openHomeDesktop(page, DESKTOP);
  const win = await openSudokuBoard(page);
  await expect
    .poll(() => bridge(page, "pooledCountFor", "easy"), { timeout: GENERATION_TIMEOUT_MS })
    .toBe(1);

  // A warm New Game swaps the board in the same tick. The suite pins the
  // generator's draws, so every carve yields the same grid; a fresh board is
  // what proves the swap, not a different puzzle string.
  const firstEditable = await win
    .locator(".sudoku-cell:not(.is-given)")
    .first()
    .getAttribute("data-sudoku-index");
  await win.locator(`.sudoku-cell[data-sudoku-index="${firstEditable}"]`).click();
  await page.keyboard.press("8");
  expect((await bridge(page, "readBoard")).undoDisabled).toBe(false);

  // The spare went onto the board, and its replacement is a request with the
  // worker, not a puzzle already back in the pool.
  const newGame = await clickAndRead(page, "#sudoku-new", "easy");
  expect(newGame.heldMs).toBeLessThan(NON_BLOCKING_MS);
  expect(newGame).toMatchObject({ pooled: 0, inFlight: 1 });
  const swapped = await bridge(page, "readBoard");
  expect(swapped.undoDisabled).toBe(true);
  expect(swapped.values).toBe((await bridge(page, "readPuzzle")).puzzle);
  await expect(win.locator("#sudoku-grid")).toHaveAttribute("aria-busy", "false");
  // The spare was spent, and the worker refills it in the background.
  await expect
    .poll(() => bridge(page, "pooledCountFor", "easy"), { timeout: GENERATION_TIMEOUT_MS })
    .toBe(1);
  const second = await bridge(page, "readPuzzle");

  // Extreme has never been played, so nothing is pooled for it. The click
  // still returns at once; carving it on this thread is what used to freeze
  // the window for seconds.
  expect(await bridge(page, "pooledCountFor", "extreme")).toBe(0);
  const cold = await clickAndRead(page, '[data-sudoku-difficulty="extreme"]', "extreme");
  expect(cold.heldMs).toBeLessThan(NON_BLOCKING_MS);
  // The old board is still up, waiting on the worker for the new one.
  expect(cold).toMatchObject({ board: second.difficulty, pooled: 0, waiting: 1 });

  const extreme = await waitForGeneratedBoard(page, win, second.difficulty);
  expect(extreme.difficulty).toBe("extreme");
  expect(extreme.puzzleId).toMatch(/^generated-extreme-/);
  expect(extreme.solution).toMatch(/^[1-9]{81}$/);
  await expect(win.locator("#sudoku-status")).toHaveText("Ready");

  // The board is playable straight away.
  const extremeEditable = await win
    .locator(".sudoku-cell:not(.is-given)")
    .first()
    .getAttribute("data-sudoku-index");
  await win.locator(`.sudoku-cell[data-sudoku-index="${extremeEditable}"]`).click();
  await page.keyboard.press("7");
  await expect(win.locator(`.sudoku-cell[data-sudoku-index="${extremeEditable}"]`)).toHaveAttribute(
    "data-sudoku-value",
    "7",
  );
});

test("a browser that cannot start the worker still gets a playable board", async ({ page }) => {
  await installGenerationBridge(page);
  await page.addInitScript(() => {
    // Constructing a worker throws on some locked-down configurations.
    window.Worker = function BlockedWorker() {
      throw new Error("Workers are unavailable.");
    };
  });

  await openHomeDesktop(page, DESKTOP);
  const win = await openSudokuBoard(page);

  // The static puzzle the site already ships for that difficulty is used,
  // rather than moving the carve back onto this thread.
  const state = await bridge(page, "readPuzzle");
  expect(state.puzzle).toBe(await bridge(page, "staticPuzzleFor", "easy"));
  await expect(win.locator("#sudoku-grid")).toHaveAttribute("aria-busy", "false");
  await expect(win.locator("#sudoku-status")).toHaveText("Ready");

  // New Game is still instant and still leaves a playable board.
  expect(await timeClick(page, "#sudoku-new")).toBeLessThan(NON_BLOCKING_MS);
  expect((await bridge(page, "readPuzzle")).puzzle).toBe(
    await bridge(page, "staticPuzzleFor", "easy"),
  );
  const firstEditable = await win
    .locator(".sudoku-cell:not(.is-given)")
    .first()
    .getAttribute("data-sudoku-index");
  await win.locator(`.sudoku-cell[data-sudoku-index="${firstEditable}"]`).click();
  await page.keyboard.press("5");
  await expect(win.locator(`.sudoku-cell[data-sudoku-index="${firstEditable}"]`)).toHaveAttribute(
    "data-sudoku-value",
    "5",
  );
});

test("every later request is served once the worker cannot start", async ({ page }) => {
  await installGenerationBridge(page);
  await page.addInitScript(() => {
    window.Worker = function BlockedWorker() {
      throw new Error("Workers are unavailable.");
    };
  });

  await openHomeDesktop(page, DESKTOP);
  const win = await openSudokuBoard(page);

  // A difficulty nobody has played has nothing pooled and no worker to carve
  // one. It must still swap the board rather than leaving the previous puzzle
  // up behind a Generating status that never clears.
  expect(await bridge(page, "pooledCountFor", "hard")).toBe(0);
  expect(await timeClick(page, '[data-sudoku-difficulty="hard"]')).toBeLessThan(NON_BLOCKING_MS);

  const hard = await bridge(page, "readPuzzle");
  expect(hard.difficulty).toBe("hard");
  expect(hard.puzzle).toBe(await bridge(page, "staticPuzzleFor", "hard"));
  expect(hard.puzzleId).toMatch(/^generated-hard-/);
  await expect(win.locator("#sudoku-grid")).toHaveAttribute("aria-busy", "false");
  await expect(win.locator("#sudoku-status")).toHaveText("Ready");
  expect(await bridge(page, "waiterCountFor", "hard")).toBe(0);
  expect(await bridge(page, "inFlightCount")).toBe(0);

  // New Game keeps working past the point where any accidental spare is
  // spent, and so does a second difficulty change.
  for (let game = 0; game < 3; game += 1) {
    expect(await timeClick(page, "#sudoku-new")).toBeLessThan(NON_BLOCKING_MS);
    expect((await bridge(page, "readPuzzle")).puzzle).toBe(
      await bridge(page, "staticPuzzleFor", "hard"),
    );
    await expect(win.locator("#sudoku-grid")).toHaveAttribute("aria-busy", "false");
  }

  expect(await timeClick(page, '[data-sudoku-difficulty="extreme"]')).toBeLessThan(NON_BLOCKING_MS);
  expect((await bridge(page, "readPuzzle")).puzzle).toBe(
    await bridge(page, "staticPuzzleFor", "extreme"),
  );
  await expect(win.locator("#sudoku-status")).toHaveText("Ready");

  // The board is playable, so the fallback never leaves an inert grid.
  const editable = await win
    .locator(".sudoku-cell:not(.is-given)")
    .first()
    .getAttribute("data-sudoku-index");
  await win.locator(`.sudoku-cell[data-sudoku-index="${editable}"]`).click();
  await page.keyboard.press("4");
  await expect(win.locator(`.sudoku-cell[data-sudoku-index="${editable}"]`)).toHaveAttribute(
    "data-sudoku-value",
    "4",
  );
});

test("impatient clicks on a cold difficulty stay one board's worth of work", async ({ page }) => {
  await installGenerationBridge(page);
  await installDelayedSudokuGeneratorReplies(page, 600);
  await openHomeDesktop(page, DESKTOP);
  const win = await openSudokuBoard(page);

  // Ten clicks land while the first carve is still outstanding. Only the last
  // one can reach the board, so the nine before it are withdrawn instead of
  // each drawing a generation of its own.
  await page.evaluate(() => {
    const button = document.querySelector('button[data-sudoku-difficulty="extreme"]');
    for (let click = 0; click < 9; click += 1) button.click();
    document.querySelector("#sudoku-new").click();
  });
  await expect(win.locator('button[data-sudoku-difficulty="extreme"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await bridge(page, "waiterCountFor", "extreme")).toBe(1);
  expect(await bridge(page, "inFlightCount")).toBeLessThanOrEqual(2);

  const extreme = await waitForGeneratedBoard(page, win, "easy");
  expect(extreme.difficulty).toBe("extreme");
  await expect(win.locator("#sudoku-status")).toHaveText("Ready");

  // Once everything settles, the pool holds the one warm spare it is meant
  // to, and no request is left running.
  await expect
    .poll(() => bridge(page, "inFlightCount"), { timeout: GENERATION_TIMEOUT_MS })
    .toBe(0);
  expect(await bridge(page, "pooledCountFor", "extreme")).toBe(1);
  expect(await bridge(page, "waiterCountFor", "extreme")).toBe(0);
});
