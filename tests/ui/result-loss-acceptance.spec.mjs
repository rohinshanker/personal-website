import { MAX_EVENTS_PER_WINDOW } from "../../workers/game-stats/src/constants.mjs";
import { isSkyGeneratedName } from "../../workers/game-stats/src/social-profile-names.mjs";
import { expect, test } from "./deterministic.mjs";
import {
  installLocalGameStatsWorker,
  LOCAL_WORKER_BASE_URL,
} from "./helpers/local-game-stats-worker.mjs";
import {
  consumeDiagnostics,
  installGameStatsBackend,
  openApp,
  openSudokuBoard,
  PRODUCTION_BUILD_VERSION,
  settleRender,
} from "./helpers/rendered-site.mjs";

// Every test here plays a real game in the page against the Worker's own code
// and a private SQLite database, then reads what the Worker stored. The canned
// receipts of the other specs cannot show a result the Worker would refuse.
// Each case is one way the 2026-12-20 audit found an honest result lost.

const PROFILE_STORAGE_KEY = "personalSitePlayerProfileV1";
const VIEWPORT = Object.freeze({ width: 1280, height: 800 });
const PUBLISH_TIMEOUT = 20_000;
const profile = Object.freeze({
  id: "player-result-loss-acceptance",
  name: "Lumira",
  icon: "assets/app-icons/ico/user_card.ico",
  rerollCount: 0,
});

// Two games and a reload do not fit the suite's 30-second default.
test.describe.configure({ timeout: 90_000 });

const FINISH = "POST /sessions/:id/finish";
const CONTINUE = "POST /sessions/:id/finish/continue";
const TIMING = "POST /sessions/:id/timing";
const RESTORE = "POST /sessions/:id/restore";
const ISSUE = "POST /sessions";
const PUBLISH = "POST /events";

const closeAbout = async (page) => {
  const aboutClose = page.locator('#about-window [data-close="about"]');
  if (await aboutClose.isVisible()) {
    await aboutClose.click();
    await page.locator("#about-window").waitFor({ state: "hidden" });
  }
};

/**
 * Opens Home on the real clock with a saved profile, or with none when `saved`
 * is null. The Worker dates its sessions with the runner's clock, so the page
 * cannot run on a frozen one, and storage survives a reload because nothing
 * here clears it.
 */
const openHome = async (page, saved = profile) => {
  await page.setViewportSize(VIEWPORT);
  if (saved)
    await page.addInitScript(
      ([key, value]) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, value);
      },
      [PROFILE_STORAGE_KEY, JSON.stringify(saved)],
    );
  await page.goto("/home.html", { waitUntil: "load" });
  await settleRender(page);
  await closeAbout(page);
};

const reloadHome = async (page) => {
  await page.reload({ waitUntil: "load" });
  await settleRender(page);
  await closeAbout(page);
};

const install = async (page, faults) => {
  await installGameStatsBackend(page, { apiBaseUrl: LOCAL_WORKER_BASE_URL });
  return installLocalGameStatsWorker(page, { buildVersion: PRODUCTION_BUILD_VERSION, faults });
};

const issuedGames = (backend, game) =>
  backend.calls
    .filter((call) => call.label === ISSUE && call.status === 201 && call.body.game === game)
    .map((call) => call.response);

const seen = (backend, label) => backend.calls.filter((call) => call.label === label);

/**
 * A fault for the first request that matches, and nothing after it. A function
 * is called when that request arrives, so a delay it starts is the request's.
 */
const once = (matches, fault) => {
  let spent = false;
  return (call) => {
    if (spent || !matches(call)) return undefined;
    spent = true;
    return typeof fault === "function" ? fault() : fault;
  };
};

const delay = (milliseconds) => () =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/** Wins the beginner board the Worker issues for a first click on its centre. */
const winBeginnerMinesweeper = async (backend, win) => {
  const before = issuedGames(backend, "minesweeper").length;
  const cell = (index) => win.locator(`.ms-cell[data-index="${index}"]`);
  await cell(40).click();
  await expect
    .poll(() => issuedGames(backend, "minesweeper").length, { timeout: 15_000 })
    .toBe(before + 1);
  const mines = new Set(issuedGames(backend, "minesweeper").at(-1).initial.mineCells);
  await expect(cell(40)).toHaveClass(/is-revealed/, { timeout: 15_000 });
  for (let index = 0; index < 81; index += 1) {
    if (mines.has(index)) continue;
    const revealed = await cell(index).evaluate((element) =>
      element.classList.contains("is-revealed"),
    );
    if (!revealed) await cell(index).click();
  }
  await expect(win.locator("#ms-reset")).toHaveAttribute("data-face", "win");
};

/** One issued game's request to the local Worker, whatever its session id. */
const sessionRequest = (tail) =>
  new RegExp(`${LOCAL_WORKER_BASE_URL.replaceAll(".", "\\.")}/sessions/[a-z0-9-]+/${tail}\\b`);

const expectVerified = (backend, game, count = 1) =>
  expect.poll(() => backend.verifiedEvents(game).length, { timeout: PUBLISH_TIMEOUT }).toBe(count);

const startSudoku = async (page, backend) => {
  const win = await openSudokuBoard(page);
  await expect.poll(() => issuedGames(backend, "sudoku").length, { timeout: 15_000 }).toBe(1);
  return win;
};

/**
 * Enters the issued solution into up to `limit` of the cells still empty.
 * `patience` bounds each step for a caller that expects the board to refuse.
 */
const fillSudoku = async (win, backend, limit = 81, patience = undefined) => {
  const { puzzle, solution } = issuedGames(backend, "sudoku")[0].initial;
  let entered = 0;
  for (let index = 0; index < 81 && entered < limit; index += 1) {
    if (puzzle[index] !== "0") continue;
    const cell = win.locator(`.sudoku-cell[data-sudoku-index="${index}"]`);
    if ((await cell.getAttribute("data-sudoku-value", patience)) === solution[index]) continue;
    await cell.click(patience);
    await win.locator(`[data-sudoku-number="${solution[index]}"]`).click(patience);
    await expect(cell).toHaveAttribute("data-sudoku-value", solution[index], patience);
    entered += 1;
  }
};

// How long Sudoku's loader runs before it can offer Play.
const SUDOKU_LOADER_MS = 1_300;

/**
 * Watches for the next Sudoku loader and has the page read itself a tenth of a
 * second after that loader has run its course: whether Play is offered, and
 * what the loader says. The page's own timers order the reading behind the
 * loader's last tick, where a reading asked for from here arrives when a busy
 * machine lets it.
 */
const watchSudokuLoader = (page) =>
  page.evaluateHandle(
    (readAfterMs) => ({
      ran: new Promise((resolve) => {
        const app = document.querySelector(".sudoku-app");
        new MutationObserver((_records, observer) => {
          if (!app.classList.contains("is-sudoku-loading")) return;
          observer.disconnect();
          setTimeout(
            () =>
              resolve({
                playOffered: !document.getElementById("sudoku-play").disabled,
                label: document.getElementById("sudoku-loading-label").textContent,
              }),
            readAfterMs,
          );
        }).observe(app, { attributeFilter: ["class"] });
      }),
    }),
    SUDOKU_LOADER_MS + 100,
  );

const finishSudoku = async (win, backend) => {
  await fillSudoku(win, backend);
  const status = win.locator("#sudoku-status");
  if ((await status.textContent()) !== "Solved") await win.locator("#sudoku-check").click();
  await expect(status).toHaveText("Solved");
};

test("a Minesweeper win played in the page is verified and published by the Worker's own code", async ({
  page,
}) => {
  const backend = await install(page);
  await openHome(page);
  await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
  await expectVerified(backend, "minesweeper");
  expect((await backend.stats(profile.id)).leaderboards.minesweeper.beginner).toHaveLength(1);
});

for (const [name, label, fault, tail] of [
  ["a finish request that never arrives", FINISH, "abort", "finish"],
  ["a finish request whose answer is lost", FINISH, "lose-response", "finish"],
  ["a timing request whose answer is lost", TIMING, "lose-response", "timing"],
]) {
  test(`M1: ${name} is retried and the win still publishes`, async ({ page, diagnostics }) => {
    const backend = await install(
      page,
      once((call) => call.label === label, fault),
    );
    await openHome(page);
    await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
    await expectVerified(backend, "minesweeper");
    // One request failed, and the same request sent again is what got through.
    const [failed, ...retries] = seen(backend, label);
    expect(failed.fault).toBe(fault);
    expect(retries.length).toBeGreaterThan(0);
    expect(retries.map((call) => call.body)).toEqual(retries.map(() => failed.body));
    consumeDiagnostics(diagnostics, {
      consoleErrors: ["net::ERR_FAILED"],
      requestFailures: [sessionRequest(tail)],
    });
  });
}

test("M2: a win interrupted by a reload during verification publishes after the page returns", async ({
  page,
  diagnostics,
}) => {
  let left = false;
  const backend = await install(page, (call) => {
    if (left || ![FINISH, CONTINUE].includes(call.label)) return undefined;
    // The Worker receives the first finish and freezes its time; the page never
    // hears back and nothing else gets through until it has reloaded.
    return call.label === FINISH && seen(backend, FINISH).length === 1 ? "lose-response" : "hang";
  });
  await openHome(page);
  await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
  await expect.poll(() => seen(backend, FINISH).length).toBeGreaterThan(0);
  expect(backend.verifiedEvents("minesweeper")).toHaveLength(0);
  left = true;
  const before = backend.calls.length;
  await reloadHome(page);
  await expectVerified(backend, "minesweeper");
  // The returning page sends the finish the Worker already holds, to the
  // letter, and the Worker carries on with that job: one result, sent once.
  const [first] = seen(backend, FINISH);
  const [resumed] = backend.calls.slice(before).filter((call) => call.label === FINISH);
  expect(JSON.stringify(resumed.body)).toBe(JSON.stringify(first.body));
  expect(resumed.status).toBe(202);
  expect(seen(backend, PUBLISH).map((call) => call.status)).toEqual([201]);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["net::ERR_FAILED"],
    requestFailures: [sessionRequest("finish")],
  });
});

test("M3: a board request that takes four seconds still gives a verified game", async ({
  page,
}) => {
  const backend = await install(
    page,
    once((call) => call.label === ISSUE, delay(4000)),
  );
  await openHome(page);
  await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
  await expectVerified(backend, "minesweeper");
  // The board the player won is the one that took four seconds to arrive.
  const [issue] = seen(backend, ISSUE);
  expect(issue.fault).toBe("held");
  expect(issuedGames(backend, "minesweeper")).toHaveLength(1);
});

test("M4: a conflict on one game leaves the next game able to publish without a reload", async ({
  page,
  diagnostics,
}) => {
  const backend = await install(
    page,
    once((call) => call.label === TIMING, {
      status: 409,
      body: { ok: false, error: "Timing revision is stale" },
    }),
  );
  await openHome(page);
  const win = await openApp(page, "minesweeper");
  await winBeginnerMinesweeper(backend, win);
  // The refused game is this device's only; the page says so and does not
  // tell the player to reload.
  expect(backend.verifiedEvents("minesweeper")).toHaveLength(0);
  // A first win is a record, so the page raises the stats window about 440 ms
  // later, in front of the game. Left open it can cover the next cell to press.
  const stats = page.locator("#game-stats-window-minesweeper");
  await stats.locator('[data-close="game-stats-minesweeper"]').click();
  await expect(stats).toBeHidden();
  await win.locator("#ms-reset").click();
  await winBeginnerMinesweeper(backend, win);
  await expectVerified(backend, "minesweeper");
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["status of 409 (Conflict)"],
    errorResponses: [sessionRequest("timing")],
  });
});

test("M5: an entry made while a Sudoku pause is still in flight does not cost the result", async ({
  page,
}) => {
  let releasePause;
  const pauseHeld = new Promise((resolve) => {
    releasePause = resolve;
  });
  const backend = await install(
    page,
    once((call) => call.label === TIMING && call.body.operation === "pause", pauseHeld),
  );
  await openHome(page);
  const win = await startSudoku(page, backend);
  await fillSudoku(win, backend, 1);
  await win.locator("#sudoku-pause").click();
  await win.locator("#sudoku-resume").click();
  await fillSudoku(win, backend, 1);
  releasePause();
  await finishSudoku(win, backend);
  await expectVerified(backend, "sudoku");
});

test("M6: a saved Sudoku whose leaving pause never reached the server can still publish", async ({
  page,
}) => {
  // Only the page that is leaving loses its pause. Whatever the returning page
  // sends, a pause of its own included, gets through.
  let leaving = false;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) leaving = false;
  });
  const backend = await install(page, (call) =>
    leaving && call.label === TIMING && call.body.operation === "pause" ? "abort" : undefined,
  );
  await openHome(page);
  await fillSudoku(await startSudoku(page, backend), backend, 3);
  const played = backend.calls.length;
  leaving = true;
  await reloadHome(page);
  const win = await openSudokuBoard(page);
  await finishSudoku(win, backend);
  await expectVerified(backend, "sudoku");
  // A page torn down quickly may not send its pause at all; either way none
  // from the leaving page arrived. The one the Worker did receive before the
  // restore is the returning page's own, which is what the fix adds.
  const sinceLeaving = backend.calls.slice(played);
  const untilRestore = sinceLeaving.slice(
    0,
    sinceLeaving.findIndex((call) => call.label === RESTORE),
  );
  const pauses = untilRestore.filter(
    (call) => call.label === TIMING && call.body.operation === "pause",
  );
  expect(pauses.filter((call) => call.fault === "abort").length).toBeLessThanOrEqual(1);
  expect(pauses.filter((call) => call.status === 200)).toHaveLength(1);
});

test("M7: pressing Play before the restore answers keeps the saved Sudoku's proof", async ({
  page,
}) => {
  let releaseRestore;
  const restoreHeld = new Promise((resolve) => {
    releaseRestore = resolve;
  });
  const backend = await install(
    page,
    once((call) => call.label === RESTORE, restoreHeld),
  );
  await openHome(page);
  await fillSudoku(await startSudoku(page, backend), backend, 3);
  await reloadHome(page);
  const loader = await watchSudokuLoader(page);
  const win = await openApp(page, "sudoku");
  // The loader running its course is the moment the unfixed page offered Play
  // with the restore still unanswered, which is the audit's case, and a quick
  // player took it. The fixed page says it is waiting, for three seconds from
  // the open, and then plays on without the proof: the answer has to reach it
  // sooner, so the page reads that moment itself and nothing here polls for it.
  const shown = await loader.evaluate(({ ran }) => ran);
  expect(seen(backend, RESTORE)).toHaveLength(1);
  const play = win.locator("#sudoku-play");
  if (shown.playOffered) {
    await play.click();
    await fillSudoku(win, backend, 1);
  } else {
    expect(shown.label).toBe("Restoring saved puzzle");
  }
  releaseRestore();
  const board = win.locator(".sudoku-game-content");
  if (!(await board.isVisible())) await play.click({ timeout: 20_000 });
  await board.waitFor({ state: "visible" });
  await finishSudoku(win, backend);
  await expectVerified(backend, "sudoku");
});

test("a second tab that finds the saved Sudoku leaves the tab still playing it able to publish", async ({
  page,
  context,
  diagnostics,
}) => {
  const backend = await install(context);
  await openHome(page);
  const win = await startSudoku(page, backend);
  await fillSudoku(win, backend, 3);
  // The save says the clock is running, which is also what a save left behind
  // by a lost pause says. Only the first tab knows it is still being played.
  const second = await context.newPage();
  await openHome(second);
  await openApp(second, "sudoku");
  await second.waitForFunction(
    () => document.getElementById("sudoku-play")?.disabled === false,
    undefined,
    { timeout: 20_000 },
  );
  await finishSudoku(win, backend);
  await expectVerified(backend, "sudoku");
  // The second tab sent no pause of its own, and the Worker refused to restore
  // a game that is still running elsewhere.
  expect(seen(backend, TIMING).filter((call) => call.body.operation === "pause")).toHaveLength(0);
  expect(seen(backend, RESTORE).map((call) => call.status)).toEqual([409]);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["status of 409 (Conflict)"],
    errorResponses: [sessionRequest("restore")],
  });
});

test("M8: a win refused by the hourly limit is sent once more when the hour ends and publishes", async ({
  page,
  diagnostics,
}) => {
  // Longer than the five seconds after which the unfixed page spent its only
  // retry, so a retry that lands is one the Worker's answer timed.
  const hourEndsInMs = 8000;
  let filled = false;
  const backend = await install(page, (call) => {
    if (filled || call.label !== PUBLISH) return undefined;
    filled = true;
    return backend.fillRateLimit("events", {
      count: MAX_EVENTS_PER_WINDOW,
      endsInMs: hourEndsInMs,
    });
  });
  await openHome(page);
  await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
  await expectVerified(backend, "minesweeper");
  const [refused, ...later] = seen(backend, PUBLISH);
  expect(refused.status).toBe(429);
  expect(refused.response).toMatchObject({ ok: false, code: "rate-limited" });
  expect(refused.response.retryAfterMs).toBeGreaterThan(0);
  expect(refused.response.retryAfterMs).toBeLessThanOrEqual(hourEndsInMs);
  // One retry, at the time the Worker named: nothing was spent in between.
  expect(later.map((call) => call.status)).toEqual([201]);
  expect(later[0].at - refused.at).toBeGreaterThanOrEqual(refused.response.retryAfterMs);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["status of 429 (Too Many Requests)"],
    errorResponses: [`429 ${LOCAL_WORKER_BASE_URL}/events`],
  });
});

const savedProfile = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)), PROFILE_STORAGE_KEY);

/** Accepts the name the profile prompt offers, as a player pressing Save would. */
const saveOfferedProfile = async (page) => {
  const dialog = page.getByRole("dialog", { name: "Leaderboard Profile" });
  await dialog.getByRole("button", { name: "Save Profile", exact: true }).click();
  await expect(dialog).toBeHidden();
};

test("M9: a profile made while the name service is down gets a name the Worker accepts", async ({
  page,
  diagnostics,
}) => {
  const backend = await install(page);
  await page.route(
    (url) => url.hostname === "perchance.org",
    (route) => route.fulfill({ status: 503, body: "unavailable" }),
  );
  await openHome(page, null);
  await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
  await saveOfferedProfile(page);
  expect(isSkyGeneratedName((await savedProfile(page)).name)).toBe(true);
  await expectVerified(backend, "minesweeper");
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["status of 503 (Service Unavailable)"],
    errorResponses: ["503 https://perchance.org/api/downloadGenerator"],
  });
});

test("M9: a saved name the Worker rejects is replaced before the win is sent", async ({ page }) => {
  const backend = await install(page);
  await openHome(page, { ...profile, name: "API Error" });
  await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
  await saveOfferedProfile(page);
  const saved = await savedProfile(page);
  expect(isSkyGeneratedName(saved.name)).toBe(true);
  expect(saved.id).toBe(profile.id);
  await expectVerified(backend, "minesweeper");
  expect(seen(backend, PUBLISH).map((call) => call.status)).toEqual([201]);
});

for (const [title, saved] of [
  ["with no saved profile", null],
  ["with a saved name the Worker rejects", { ...profile, name: "API Error" }],
]) {
  test(`a win whose leaderboard prompt is skipped ${title} still publishes without a name`, async ({
    page,
  }) => {
    const backend = await install(page);
    await openHome(page, saved);
    await winBeginnerMinesweeper(backend, await openApp(page, "minesweeper"));
    const dialog = page.getByRole("dialog", { name: "Leaderboard Profile" });
    await dialog.getByRole("button", { name: "Skip Leaderboard", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectVerified(backend, "minesweeper");
    const publications = seen(backend, PUBLISH);
    expect(publications.map((call) => call.status)).toEqual([201]);
    expect(publications[0].body.event.profile).toBeNull();
    expect(await savedProfile(page)).toEqual(saved);
  });
}
