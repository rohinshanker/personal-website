import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./deterministic.mjs";
import {
  consumeDiagnostics,
  DETERMINISTIC_RANDOM_DRAW,
  FROZEN_INSTANT,
  installGameStatsBackend,
  openApp,
  openSudokuBoard,
  REVIEW_VIEWPORTS,
  settleWindowAnimations,
} from "./helpers/rendered-site.mjs";
import {
  ISSUED_API_BASE_URL,
  installVerifiedGames,
  issuedDescriptor,
} from "./helpers/verified-game-session.mjs";

test.setTimeout(120_000);

/**
 * A saved Sudoku is restored by a request, and a proof survives only if the
 * board does not change before the reply. Opening the window with such a save
 * holds Play on the loader until the restore answers, for three seconds at most,
 * and not at all offline. A save whose leaving pause never reached the server
 * sends that pause late, and the clock then shows the time the server counted,
 * unless another page still owns the session.
 */

const SUDOKU_STORAGE_KEY = "personalSiteSudokuStateV1";
const PROFILE_STORAGE_KEY = "personalSitePlayerProfileV1";
const INITIALIZED_MARKER = "personalSiteSudokuRestoreWaitInitialized";
const RESTORE_WAIT_MS = 3_000;
const LOADER_MS = 1_300;
const PLAY_BURST_MS = 820;

const profile = Object.freeze({
  id: "player-sudoku-restore-wait",
  name: "Restore Waiter",
  icon: "assets/app-icons/ico/user_card.ico",
  rerollCount: 0,
});

const sudokuBoard = () => issuedDescriptor("sudoku", { difficulty: "easy" }, 0);

const openableEntries = (descriptor) => {
  const { puzzle, solution } = descriptor.initial;
  return Array.from({ length: 81 }, (unused, index) => index)
    .filter((index) => puzzle[index] === "0")
    .map((index) => ({ index, digit: solution[index] }));
};

const readSave = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), SUDOKU_STORAGE_KEY);

/** The page's own view of what the player could have changed. */
const readBoard = (page) =>
  page.evaluate(() => {
    const { sudokuState } = window.homeSudoku;
    return {
      hintMode: sudokuState.hintMode,
      noteMode: sudokuState.noteMode,
      playing: sudokuState.playing,
      session: Boolean(sudokuState.statsSession),
      values: sudokuState.values.map((value) => value || "0").join(""),
    };
  });

/**
 * Plays one entry on an issued board and leaves the page ready to reload with a
 * save that carries the proof. With `pause`, the server acknowledges a pause
 * first; without it the save says the clock was running. With `target` set to
 * the context, every page in it talks to the same server.
 */
const prepareSavedPuzzle = async (
  page,
  viewport,
  { pause = true, elapsedMs = 0, target = page } = {},
) => {
  await page.clock.install({ time: FROZEN_INSTANT });
  await page.setViewportSize(viewport);
  await installGameStatsBackend(target, { apiBaseUrl: ISSUED_API_BASE_URL });
  const board = sudokuBoard();
  const api = await installVerifiedGames(target, { boards: { sudoku: board }, elapsedMs });
  await page.addInitScript(
    ({ draw, marker, profileKey, savedProfile }) => {
      Math.random = () => draw;
      if (sessionStorage.getItem(marker) === "1") return;
      localStorage.clear();
      localStorage.setItem("rohin-os-motion-notice-dismissed", "yes");
      sessionStorage.clear();
      sessionStorage.setItem(marker, "1");
      localStorage.setItem(profileKey, JSON.stringify(savedProfile));
    },
    {
      draw: DETERMINISTIC_RANDOM_DRAW,
      marker: INITIALIZED_MARKER,
      profileKey: PROFILE_STORAGE_KEY,
      savedProfile: profile,
    },
  );
  await page.goto("/home.html", { waitUntil: "load" });
  const aboutClose = page.locator('#about-window [data-close="about"]');
  if (await aboutClose.isVisible()) {
    await aboutClose.click();
    await page.locator("#about-window").waitFor({ state: "hidden" });
  }
  const win = await openSudokuBoard(page);
  await expect.poll(() => api.issued.length).toBe(1);
  const [entry] = openableEntries(board);
  await win.locator(`#sudoku-grid .sudoku-cell[data-sudoku-index="${entry.index}"]`).click();
  await page.keyboard.type(entry.digit);
  if (pause) {
    await win.locator("#sudoku-pause").click();
    await expect
      .poll(() => api.timing.filter(({ operation }) => operation === "pause").length)
      .toBe(1);
    // The debounced save can land before the acknowledgment does; save again.
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.homeSudoku.flushSudokuSave();
          return JSON.parse(localStorage.getItem("personalSiteSudokuStateV1") || "null")?.verified
            ?.descriptor.timing.phase;
        }),
      )
      .toBe("paused");
  }
  await expect
    .poll(async () => {
      const saved = await readSave(page);
      return saved?.verified
        ? { inputs: saved.verified.inputs.length, phase: saved.verified.descriptor.timing.phase }
        : null;
    })
    .toEqual({ inputs: 2, phase: pause ? "paused" : "running" });
  return { api, board };
};

/** Holds every restore reply until `release`; counts the requests that arrive. */
const holdRestores = async (page) => {
  const held = { requests: 0 };
  const gate = new Promise((resolve) => {
    held.release = resolve;
  });
  await page.route(`${ISSUED_API_BASE_URL}/sessions/*/restore`, async (route) => {
    held.requests += 1;
    await gate;
    await route.fallback().catch(() => {});
  });
  return held;
};

/**
 * Reloads, then stops the page's clock once the restore is out, so the wait
 * spends only the time a test hands it.
 */
const reloadHeld = async (page, held) => {
  await page.reload({ waitUntil: "load" });
  await expect.poll(() => held.requests).toBe(1);
  await pauseClockSoon(page);
  await page.clock.runFor(100);
};

/**
 * Pauses the running clock 100 ms ahead of the page's time. A busy machine can
 * spend longer than that between reading the time and pausing, which Playwright
 * refuses as a move into the past, so a missed moment is read again.
 */
const pauseClockSoon = async (page) => {
  for (let attempt = 1; ; attempt += 1) {
    const now = await page.evaluate(() => Date.now());
    try {
      await page.clock.pauseAt(new Date(now + 100));
      return;
    } catch (error) {
      if (attempt === 5 || !error.message.includes("fast-forward to the past")) throw error;
    }
  }
};

/**
 * Opens the window and lets its loader reach the point where Play would be
 * offered. With `pointer`, the taskbar button is clicked as a player does and
 * keeps focus; otherwise focus stays where it was.
 */
const openOnLoader = async (page, { pointer = false } = {}) => {
  const taskbarButton = page.locator('.taskbar-icon[data-app="sudoku"]');
  if (pointer) await taskbarButton.click();
  else await taskbarButton.evaluate((button) => button.click());
  const win = page.locator('[data-app-window="sudoku"]');
  await win.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  await page.clock.runFor(LOADER_MS + 400);
  return win;
};

/**
 * Runs the paused clock in small steps until `settled` resolves, for work that
 * waits on the page's timers: the loader's ready poll, axe's own scheduling.
 */
const pumpUntil = async (page, settled) => {
  let outcome = null;
  const observed = settled.then(
    (value) => {
      outcome = { value };
    },
    (error) => {
      outcome = { error };
    },
  );
  for (let step = 0; !outcome && step < 400; step += 1) {
    // The clock spans the context, and axe opens and closes a page of its own to
    // finish its run, so a step can land on a page that is closing.
    await page.clock.runFor(5).catch((error) => {
      if (page.isClosed()) throw error;
    });
  }
  await observed;
  if (outcome.error) throw outcome.error;
  return outcome.value;
};

/** Pumps the clock until the loader offers Play. */
const untilPlayOffered = (page) =>
  pumpUntil(
    page,
    page.waitForFunction(() => document.getElementById("sudoku-play")?.disabled === false),
  );

const readLoader = (win) =>
  win.evaluate((element) => {
    const rect = (selector) => {
      const box = element.querySelector(selector).getBoundingClientRect();
      return [box.x, box.y, box.width, box.height].map(Math.round);
    };
    const play = element.querySelector("#sudoku-play");
    return {
      label: element.querySelector("#sudoku-loading-label").textContent,
      playDisabled: play.disabled,
      playVisible: getComputedStyle(play).visibility === "visible",
      meter: rect("#sudoku-loading-meter"),
      play: rect("#sudoku-play"),
      text: rect(".sudoku-loading-text"),
    };
  });

/** Every key path that can change a board, pressed at the loader. */
const pressEveryShortcut = async (page) => {
  for (const key of ["5", "n", "Backspace", "Control+z", "Control+y"]) {
    await page.keyboard.press(key);
  }
};

test("a held restore keeps Play waiting and the board untouched until it answers", async ({
  page,
}) => {
  const { api, board } = await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2]);
  const before = await readBoard(page);
  const held = await holdRestores(page);
  await reloadHeld(page, held);
  const win = await openOnLoader(page);

  const waiting = await readLoader(win);
  expect(waiting).toMatchObject({
    label: "Restoring saved puzzle",
    playDisabled: true,
    playVisible: false,
  });
  await expect(win.locator("#sudoku-loading-label")).toHaveAttribute("role", "status");
  await pressEveryShortcut(page);
  await win.locator("#sudoku-play").click({ force: true });
  await page.clock.runFor(PLAY_BURST_MS + 100);
  expect(await readBoard(page)).toEqual({ ...before, playing: false });
  expect(api.replayFor("sudoku")).toEqual([]);

  held.release();
  await expect.poll(() => api.restores.length).toBe(1);
  await untilPlayOffered(page);
  await page.clock.runFor(200);
  // Play fades in on rendered frames, which the paused page clock does not
  // drive, and it still reads as hidden on the fade's first frame.
  await settleWindowAnimations(win.locator("#sudoku-play"));
  const ready = await readLoader(win);
  expect(ready).toMatchObject({ label: "Loading", playVisible: true });
  // The waiting label is the only thing that changed: nothing on the loader moved.
  expect(ready.meter).toEqual(waiting.meter);
  expect(ready.play).toEqual(waiting.play);
  expect(ready.text[1]).toEqual(waiting.text[1]);
  expect(ready.text[3]).toEqual(waiting.text[3]);

  await win.locator("#sudoku-play").click();
  await page.clock.runFor(PLAY_BURST_MS + 100);
  expect(await readBoard(page)).toMatchObject({ playing: true, session: true });
  await expect(win.locator("#sudoku-status")).toHaveText("Ready");
  // The adopted proof is what the save carries from here on.
  await page.clock.runFor(1_000);
  expect((await readSave(page)).verified.descriptor.id).toBe(board.id);
});

test("a restore that outlasts the wait leaves a playable local puzzle", async ({ page }) => {
  const { api, board } = await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2]);
  const held = await holdRestores(page);
  await reloadHeld(page, held);
  const win = await openOnLoader(page);

  // The wait runs from the open, and the loader has spent part of it.
  await page.clock.runFor(RESTORE_WAIT_MS - LOADER_MS - 600);
  expect(await readLoader(win)).toMatchObject({
    label: "Restoring saved puzzle",
    playDisabled: true,
  });
  await page.clock.runFor(300);
  await untilPlayOffered(page);
  expect((await readLoader(win)).label).toBe("Loading");

  await win.locator("#sudoku-play").click();
  await page.clock.runFor(PLAY_BURST_MS + 100);
  expect(await readBoard(page)).toMatchObject({ playing: true, session: false });
  const [, entry] = openableEntries(board);
  await win.locator(`#sudoku-grid .sudoku-cell[data-sudoku-index="${entry.index}"]`).click();
  await page.keyboard.type(entry.digit);
  await expect(
    win.locator(`#sudoku-grid .sudoku-cell[data-sudoku-index="${entry.index}"]`),
  ).toHaveAttribute("data-sudoku-value", entry.digit);
  await page.clock.runFor(1_000);
  expect((await readSave(page)).verified).toBeNull();

  // The reply that finally lands belongs to nobody and changes nothing.
  held.release();
  await page.clock.runFor(100);
  expect(await readBoard(page)).toMatchObject({ playing: true, session: false });
  await page.clock.runFor(1_000);
  expect((await readSave(page)).verified).toBeNull();
});

/**
 * The loader offers no control that starts a puzzle: New and the difficulty
 * buttons live in the board, which is not shown until Play, and no key starts
 * one. Two paths still can during the wait. `loadSudokuDifficulty` is the
 * programmatic one; Reset Local Stats in the Game Progress window is the one a
 * player can reach, and it calls the same function.
 */
const NEW_PUZZLE_DURING_WAIT = [
  [
    "a new puzzle requested programmatically during the wait owns its own session",
    (page) => page.evaluate(() => window.homeSudoku.loadSudokuDifficulty("easy")),
  ],
  [
    "Reset Local Stats in another window during the wait starts a puzzle that owns its session",
    async (page) => {
      await page.locator('.desktop-icon[data-app="game-progress"]').click();
      const progress = page.locator('[data-app-window="game-progress"]');
      await expect(progress).toBeVisible();
      await progress.locator("#game-progress-reset-local").click();
      await progress.locator('[data-close="game-progress"]').click();
      await expect(progress).toBeHidden();
    },
  ],
];

for (const [title, startNewPuzzle] of NEW_PUZZLE_DURING_WAIT) {
  test(title, async ({ page }) => {
    const { api } = await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2]);
    const held = await holdRestores(page);
    await reloadHeld(page, held);
    const win = await openOnLoader(page);
    expect((await readLoader(win)).label).toBe("Restoring saved puzzle");
    // Nothing on the loader starts a puzzle: the board's own controls are not shown.
    expect(
      await win.evaluate((element) =>
        [...element.querySelectorAll("#sudoku-new, button[data-sudoku-difficulty]")]
          .filter((button) => button.getClientRects().length > 0)
          .map((button) => button.textContent),
      ),
    ).toEqual([]);

    await startNewPuzzle(page);
    await expect.poll(() => api.issued.length).toBe(2);
    await untilPlayOffered(page);
    expect((await readLoader(win)).label).toBe("Loading");
    const issued = await readBoard(page);
    expect(issued.session).toBe(true);

    // The old restore's reply lands and lets go of nothing the new puzzle holds.
    held.release();
    await page.clock.resume();
    await expect.poll(() => api.restores.length).toBe(1);
    await win.locator("#sudoku-play").click();
    await expect.poll(async () => (await readBoard(page)).playing).toBe(true);
    expect(await readBoard(page)).toMatchObject({ session: true, values: issued.values });
    await win.locator("#sudoku-note-toggle").click();
    await expect(win.locator("#sudoku-note-toggle")).toHaveAttribute("aria-pressed", "true");
  });
}

test("an offline browser does not wait for a restore", async ({ page }) => {
  const { api } = await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2]);
  const held = await holdRestores(page);
  await reloadHeld(page, held);
  // The browser says it is offline. Taking the network down as well would fail
  // the window's own assets, which is not what this case is about.
  await page.evaluate(() =>
    Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => false }),
  );
  const win = await openOnLoader(page);

  // Play is offered when the loader finishes, as for any puzzle, and never said
  // it was restoring.
  expect(await readLoader(win)).toMatchObject({ label: "Loading", playDisabled: false });
  await page.clock.runFor(1_000);
  expect((await readSave(page)).verified).toBeNull();
  held.release();
  await page.clock.runFor(100);
  expect(await readBoard(page)).toMatchObject({ session: false });
});

test("a save whose leaving pause was lost is paused late and shows the time away", async ({
  page,
}) => {
  // The server counts 95 seconds by the time the late pause reaches it.
  const { api, board } = await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2], {
    pause: false,
    elapsedMs: 95_000,
  });
  const saved = await readSave(page);
  // The page dies with its clock running: no pause it tries to send on the way
  // out reaches the network. Only this document is patched; the reload is not.
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (url, init) =>
      String(url).endsWith("/timing") && JSON.parse(init?.body || "{}").operation === "pause"
        ? new Promise(() => {})
        : send(url, init);
  });
  const timingBefore = api.timing.length;
  await page.reload({ waitUntil: "load" });
  await expect.poll(() => api.restores.length).toBe(1);

  // One pause, sent late with the saved revision and prefix and no time of its own.
  const late = api.timing.slice(timingBefore);
  expect(late).toHaveLength(1);
  expect(late[0].request).toMatchObject({
    operation: "pause",
    expectedRevision: saved.verified.descriptor.timing.revision,
    inputCount: 2,
  });
  expect(Object.keys(late[0].request).sort()).toEqual(
    ["expectedRevision", "inputCount", "inputHash", "operation", "session"].sort(),
  );

  const win = await openSudokuBoard(page);
  // The save held a few seconds; the server's 95 are what the clock shows now.
  await expect(win.locator("#sudoku-status")).toHaveText(/^Time away counted: \+01:3\d$/);
  await expect(win.locator("#sudoku-time")).toHaveText(/^Time: 01:3[5-9]$/);
  expect(await readBoard(page)).toMatchObject({ playing: true, session: true });
  await expect.poll(async () => (await readSave(page)).verified?.descriptor.id).toBe(board.id);
});

test("a second page on a running save sends no pause while the playing page keeps it", async ({
  page,
  context,
  diagnostics,
}) => {
  const { api, board } = await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2], {
    pause: false,
    target: context,
  });
  const saved = await readSave(page);
  const timingBefore = api.timing.length;
  // The server still runs the playing page's clock, so it refuses a restore.
  api.refuseRestore();
  const second = await context.newPage();
  await second.addInitScript((draw) => {
    Math.random = () => draw;
  }, DETERMINISTIC_RANDOM_DRAW);
  await second.goto("/home.html", { waitUntil: "load" });
  await expect.poll(() => api.restores.length).toBe(1);
  // The playing page holds the session's lock, so the second page stays local
  // without pausing the clock the playing page is still running.
  await expect.poll(async () => (await readSave(page))?.verified ?? null).toBeNull();
  expect(api.timing.slice(timingBefore)).toEqual([]);
  expect(await readBoard(second)).toMatchObject({ session: false });
  expect(await readBoard(page)).toMatchObject({ playing: true, session: true });
  // The playing page still exports its proof: the save is its own again.
  await page.evaluate(() => window.homeSudoku.flushSudokuSave());
  expect((await readSave(page)).verified).toEqual(saved.verified);

  // The playing page goes without its leaving pause reaching the network.
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (url, init) =>
      String(url).endsWith("/timing") ? new Promise(() => {}) : send(url, init);
  });
  await page.close();
  api.allowRestore();
  const third = await context.newPage();
  await third.addInitScript((draw) => {
    Math.random = () => draw;
  }, DETERMINISTIC_RANDOM_DRAW);
  await third.goto("/home.html", { waitUntil: "load" });
  await expect.poll(() => api.restores.length).toBe(2);
  // Its lock went with it, so the next page to load sends the pause late.
  expect(api.timing.slice(timingBefore).map(({ request }) => request)).toMatchObject([
    {
      operation: "pause",
      expectedRevision: saved.verified.descriptor.timing.revision,
      inputCount: 2,
    },
  ]);
  await expect.poll(async () => (await readBoard(third)).session).toBe(true);
  await expect.poll(async () => (await readSave(third)).verified?.descriptor.id).toBe(board.id);

  consumeDiagnostics(diagnostics, {
    consoleErrors: [
      "Failed to load resource: the server responded with a status of 409 (Conflict)",
    ],
    errorResponses: [`409 ${ISSUED_API_BASE_URL}/sessions/${board.id}/restore`],
  });
});

/**
 * Where the player goes while Play fades in, and where focus should then be.
 * Play's fade is a real-time transition, so it is held in the page until the
 * player has moved and only then allowed to finish.
 */
const MOVES_DURING_PLAY_FADE = [
  // The taskbar button that opened the window keeps focus until Play takes it.
  ["stays put", async () => {}, "#sudoku-play"],
  [
    "switches to another window",
    async (page) => {
      await page.locator('.desktop-icon[data-app="game-progress"]').click();
      const progress = page.locator('[data-app-window="game-progress"]');
      await expect(progress).toBeVisible();
      await progress.locator('button.selector-item[data-view="game-progress-snake"]').click();
    },
    'button.selector-item[data-view="game-progress-snake"]',
  ],
  [
    "clicks the desktop",
    async (page) => {
      const desktop = await page.locator(".desktop").boundingBox();
      await page.mouse.click(desktop.x + desktop.width - 4, desktop.y + desktop.height - 4);
    },
    "body",
  ],
  [
    "clicks the loader inside the window",
    async (page) => {
      const loader = await page.locator("#sudoku-loading-screen").boundingBox();
      await page.mouse.click(loader.x + 8, loader.y + 8);
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    },
    "#sudoku-play",
  ],
  [
    "moves focus to the window's own title bar",
    (page) => page.locator('[data-close="sudoku"]').focus(),
    "#sudoku-play",
  ],
  ["moves focus to the taskbar", (page) => page.locator(".start-button").focus(), ".start-button"],
];

for (const [move, moveAway, expectedFocus] of MOVES_DURING_PLAY_FADE) {
  test(`the player ${move} while Play fades in, and focus ends on ${expectedFocus}`, async ({
    page,
  }) => {
    await prepareSavedPuzzle(page, REVIEW_VIEWPORTS[2]);
    const held = await holdRestores(page);
    await reloadHeld(page, held);
    await openOnLoader(page, { pointer: true });
    expect(await page.evaluate(() => document.activeElement.dataset.app)).toBe("sudoku");
    await page.evaluate(() => {
      const app = document.querySelector(".sudoku-app");
      const play = document.getElementById("sudoku-play");
      window.heldPlayFade = null;
      new MutationObserver((records, observer) => {
        if (!app.classList.contains("is-sudoku-ready")) return;
        observer.disconnect();
        window.heldPlayFade = play.getAnimations();
        for (const animation of window.heldPlayFade) animation.pause();
      }).observe(app, { attributeFilter: ["class"] });
    });
    held.release();
    await untilPlayOffered(page);
    expect(await page.evaluate(() => window.heldPlayFade?.length)).toBeGreaterThan(0);

    await moveAway(page);
    const focused = await page.evaluate(async () => {
      for (const animation of window.heldPlayFade) animation.finish();
      await Promise.all(window.heldPlayFade.map((animation) => animation.finished));
      await Promise.resolve();
      const active = document.activeElement;
      return active === document.body ? "body" : active.id || active.className;
    });
    expect(focused).toBe(
      await page.evaluate((selector) => {
        const element = document.querySelector(selector);
        return element === document.body ? "body" : element.id || element.className;
      }, expectedFocus),
    );
  });
}

for (const viewport of REVIEW_VIEWPORTS) {
  test(`the restore wait renders and hands over by keyboard at ${viewport.name}`, async ({
    page,
  }, testInfo) => {
    const { api } = await prepareSavedPuzzle(page, viewport);
    const held = await holdRestores(page);
    await reloadHeld(page, held);
    const win = await openOnLoader(page);

    const waiting = await readLoader(win);
    expect(waiting).toMatchObject({ label: "Restoring saved puzzle", playDisabled: true });
    const layout = await win.evaluate((element) => {
      const label = element.querySelector("#sudoku-loading-label").getBoundingClientRect();
      const screen = element.querySelector("#sudoku-loading-screen").getBoundingClientRect();
      return {
        inside: label.left >= screen.left && label.right <= screen.right,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    expect(layout).toEqual({ inside: true, overflow: false });
    const accessibility = await pumpUntil(
      page,
      new AxeBuilder({ page })
        .include('[data-app-window="sudoku"]')
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze(),
    );
    expect(accessibility.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`sudoku-restore-waiting-${viewport.name}.png`),
    });

    held.release();
    await expect.poll(() => api.restores.length).toBe(1);
    await untilPlayOffered(page);
    // The restore has settled and its wait with it, so the hand-over runs on the
    // real clock: Play's focus waits on a frame after its fade starts.
    await page.clock.resume();
    await expect(win.locator("#sudoku-play")).toBeFocused();
    const ready = await readLoader(win);
    // Only the label's text changed: the meter, Play and the label's line stay put.
    expect([ready.meter, ready.play, ready.text[1], ready.text[3]]).toEqual([
      waiting.meter,
      waiting.play,
      waiting.text[1],
      waiting.text[3],
    ]);
    await page.screenshot({
      path: testInfo.outputPath(`sudoku-restore-ready-${viewport.name}.png`),
    });
    // Play took focus when it was offered, so the keyboard carries on from there.
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readBoard(page)).playing).toBe(true);
    expect(await readBoard(page)).toMatchObject({ session: true });
    await expect(win.locator(".sudoku-cell:focus")).toHaveCount(1);
  });
}
