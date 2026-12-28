import { verifiedMinesweeperFixtures } from "../helpers/verified-ms-snake-fixtures.mjs";
import { expect, test } from "./deterministic.mjs";
import {
  consumeDiagnostics,
  FROZEN_INSTANT,
  installGameStatsBackend,
  REVIEW_VIEWPORT,
  settleRender,
} from "./helpers/rendered-site.mjs";
import { createIssuedGameResponder } from "./helpers/verified-game-session.mjs";

const API_BASE_URL = "https://game-stats-local-only-start.test";
const json = (route, status, payload) =>
  route.fulfill({
    status,
    contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify(payload),
  });

const difficulties = (value) =>
  Object.fromEntries(["beginner", "intermediate", "expert"].map((key) => [key, value()]));
/** The Worker's stats answer before anything is published. */
const emptyStats = () => {
  const wins = difficulties(() => 0);
  return {
    version: 2,
    generatedAt: new Date().toISOString(),
    acknowledgedEventIds: [],
    totals: { minesweeper: { wins } },
    playerTotals: { minesweeper: { wins } },
    leaderboards: { minesweeper: difficulties(() => []) },
    playerRanks: { minesweeper: difficulties(() => ({ rank: null, totalPlayers: 0 })) },
    playerRecords: { minesweeper: difficulties(() => null) },
  };
};

const preparePage = async (page, viewport) => {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(FROZEN_INSTANT);
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await installGameStatsBackend(page, { apiBaseUrl: API_BASE_URL });
  const verified = createIssuedGameResponder({
    games: ["minesweeper", "sudoku"],
    initials: { minesweeper: verifiedMinesweeperFixtures.validWin.initial },
  });
  await page.route(`${API_BASE_URL}/**`, async (route) => {
    if (await verified.handle(route)) return;
    const { method, url } = {
      method: route.request().method(),
      url: new URL(route.request().url()),
    };
    if (method === "GET" && url.pathname === "/stats") await json(route, 200, emptyStats());
    else await json(route, 404, { ok: false });
  });
  await page.goto("/home.html", { waitUntil: "load" });
  const aboutClose = page.locator('#about-window [data-close="about"]');
  if (await aboutClose.isVisible()) await aboutClose.click();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper" })
    .click();
  const minesweeper = page.locator('[data-app-window="minesweeper"]');
  await expect(minesweeper).toBeVisible();
  return { minesweeper, verified };
};

/** The shared status row, read in Minesweeper's own stats window. */
const openStatus = async (page, minesweeper) => {
  await minesweeper.locator('[data-game-stats-open="minesweeper"]').first().click();
  const statsWindow = page.locator("#game-stats-window-minesweeper");
  await expect(statsWindow).toBeVisible();
  await expect(statsWindow).not.toHaveClass(/is-opening/);
  return statsWindow.locator("[data-game-stats-sync-status]");
};

const screenshot = async (page, testInfo, name, viewport) => {
  await settleRender(page);
  await page.screenshot({
    fullPage: true,
    path: testInfo.outputPath(`${name}-${viewport.width}x${viewport.height}.png`),
  });
};

for (const viewport of [REVIEW_VIEWPORT.mobile, REVIEW_VIEWPORT.desktop]) {
  test(`a board start the server refuses waits, then plays local-only at ${viewport.name}`, async ({
    diagnostics,
    page,
  }, testInfo) => {
    const { minesweeper, verified } = await preparePage(page, viewport);
    const refusal = Promise.withResolvers();
    await page.route(`${API_BASE_URL}/sessions`, async (route) => {
      await refusal.promise;
      await json(route, 400, { ok: false, error: "Invalid request", code: "invalid-request" });
    });
    const board = minesweeper.locator("#ms-grid");
    const first = board.locator('[data-index="0"]');

    await first.click();
    await expect(board).toHaveAttribute("aria-busy", "true");
    await expect(minesweeper.locator("#ms-board-status")).toHaveText("Opening your square…");
    await screenshot(page, testInfo, "waiting-board", viewport);

    refusal.resolve();
    await expect(first).toHaveClass(/is-revealed/);
    await expect(board).toHaveAttribute("aria-busy", "false");
    await expect(await openStatus(page, minesweeper)).toHaveText(
      "The game server could not start a verified game, so this game is local-only. Its result will be saved on this device but not published.",
    );
    expect(verified.issued).toHaveLength(0);
    await screenshot(page, testInfo, "local-only-start", viewport);
    consumeDiagnostics(diagnostics, {
      consoleErrors: [
        "Failed to load resource: the server responded with a status of 400 (Bad Request)",
      ],
      errorResponses: [`400 ${API_BASE_URL}/sessions`],
    });
  });

  test(`a timing conflict puts only this game local-only at ${viewport.name}`, async ({
    diagnostics,
    page,
  }, testInfo) => {
    const { minesweeper, verified } = await preparePage(page, viewport);
    await page.route(`${API_BASE_URL}/sessions/*/timing`, (route) =>
      json(route, 409, { ok: false, error: "Timing conflict", code: "timing-conflict" }),
    );

    await minesweeper.locator('.ms-cell[data-index="0"]').click();
    await expect(minesweeper.locator('.ms-cell[data-index="0"]')).toHaveClass(/is-revealed/);
    const status = await openStatus(page, minesweeper);
    await expect(status).toHaveText(
      "The game server no longer agrees with this game's record, so this game is local-only. Its result will be saved on this device but not published.",
    );
    expect(verified.issued).toHaveLength(1);
    await expect(
      minesweeper.locator(
        `.ms-cell[data-index="${verifiedMinesweeperFixtures.validWin.replay[1].cell}"]`,
      ),
    ).not.toHaveClass(/is-revealed/);
    await minesweeper
      .locator(`.ms-cell[data-index="${verifiedMinesweeperFixtures.validWin.replay[1].cell}"]`)
      .click();
    await expect(
      minesweeper.locator(
        `.ms-cell[data-index="${verifiedMinesweeperFixtures.validWin.replay[1].cell}"]`,
      ),
    ).toHaveClass(/is-revealed/);
    await screenshot(page, testInfo, "per-game-conflict", viewport);
    consumeDiagnostics(diagnostics, {
      consoleErrors: [
        "Failed to load resource: the server responded with a status of 409 (Conflict)",
      ],
      errorResponses: [
        `409 ${API_BASE_URL}/sessions/${verified.boardFor("minesweeper").id}/timing`,
      ],
    });
  });
}

test("an offline browser starts local-only without asking the server", async ({ page }) => {
  const { minesweeper, verified } = await preparePage(page, REVIEW_VIEWPORT.desktop);
  await page.evaluate(() =>
    Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => false }),
  );

  await minesweeper.locator('.ms-cell[data-index="0"]').click();
  await expect(minesweeper.locator('.ms-cell[data-index="0"]')).toHaveClass(/is-revealed/);
  await expect(await openStatus(page, minesweeper)).toHaveText(
    "You're offline, so this game is local-only. Its result will be saved on this device but not published.",
  );
  expect(verified.issued).toHaveLength(0);
});
