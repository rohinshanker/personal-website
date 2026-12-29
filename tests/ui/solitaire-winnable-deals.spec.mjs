import { readFile } from "node:fs/promises";
import { homeScriptUrl } from "../helpers/home-scripts.mjs";
import { expect, test } from "./deterministic.mjs";
import { markFelizJuevesShownToday } from "./helpers/feliz-jueves.mjs";
import { replaceOnce, routeHomeScript } from "./helpers/home-script-routes.mjs";
import {
  breakpointPair,
  consumeDiagnostics,
  installGameStatsBackend,
  REVIEW_VIEWPORT,
  settleRender,
} from "./helpers/rendered-site.mjs";
import { createIssuedGameResponder } from "./helpers/verified-game-session.mjs";

/** A backend only this spec serves, so no route can resolve to the live Worker. */
const API_BASE_URL = "https://game-stats-solitaire-deals.test";
const TEST_SEED = 2;
const viewports = [
  REVIEW_VIEWPORT.mobile,
  ...breakpointPair("the Solitaire board breakpoint", { below: 640, above: 641, height: 900 }),
  REVIEW_VIEWPORT.tablet,
  REVIEW_VIEWPORT.desktop,
  REVIEW_VIEWPORT.wide,
];

const mainSource = await readFile(homeScriptUrl("solitaire"), "utf8");
const sourceSection = (start, end) => {
  const startIndex = mainSource.indexOf(start);
  const endIndex = mainSource.indexOf(end, startIndex);
  if (startIndex < 0 || endIndex < 0) throw new Error(`Missing ${start} source`);
  return mainSource.slice(startIndex, endIndex);
};
const findWinningMoves = new Function(`
  ${sourceSection("const solSuitOrder =", "const solRankNames =")}
  ${sourceSection("const solBuildDeck =", "const solCloneCards =")}
  return solFindWinningMoves;
`)();
const seededRandom = (seed) => {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};
const buildDomDeal = (tableauIds) => {
  const tableauIdSet = new Set(tableauIds.flat());
  const cards = ["spades", "clubs", "diamonds", "hearts"].flatMap((suit) =>
    Array.from({ length: 13 }, (_, index) => ({
      id: `${suit}-${index + 1}`,
      suit,
      rank: index + 1,
      faceUp: false,
    })),
  );
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const tableau = tableauIds.map((columnIds) =>
    columnIds.map((id, index) => ({
      ...cardsById.get(id),
      faceUp: index === columnIds.length - 1,
    })),
  );
  return { stock: cards.filter((card) => !tableauIdSet.has(card.id)), tableau };
};

/** The move count the server reports for the finished deal in this spec. */
const SERVER_MOVE_COUNT = 211;

const installGameStatsApi = async (page) => {
  const eventRequests = [];
  // Playing an issued deal to the end asks the server to verify its replay, so
  // the verified-session half of the protocol is answered accurately.
  const verified = createIssuedGameResponder({
    games: ["solitaire"],
    receipts: { solitaire: { type: "win", metricKind: "moves", metric: SERVER_MOVE_COUNT } },
  });
  await installGameStatsBackend(page, { apiBaseUrl: API_BASE_URL });
  await page.route(`${API_BASE_URL}/**`, async (route) => {
    if (await verified.handle(route)) return;
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Origin": "*",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (url.pathname === "/sessions") {
      const sequence = 1;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        headers,
        body: JSON.stringify({
          id: `session-solitaire-winnable-${sequence}`,
          token: `session-solitaire-winnable-token-${sequence}`,
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        }),
      });
      return;
    }
    if (url.pathname === "/events") {
      eventRequests.push(JSON.parse(request.postData() || "{}"));
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        headers,
        body: JSON.stringify({ ok: true, applied: true }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers,
      body: JSON.stringify({
        generatedAt: new Date().toISOString(),
        totals: {},
        playerTotals: {},
        leaderboards: {},
        playerRanks: {},
        playerRecords: {},
      }),
    });
  });
  return { eventRequests, sessionRequests: verified.issued, verified };
};

const installSeed = async (page, includeProfile = false) => {
  await page.addInitScript(
    ({ seed, profile }) => {
      let state = seed >>> 0;
      Math.random = () => {
        state += 0x6d2b79f5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      };
      if (profile) {
        localStorage.setItem(
          "personalSitePlayerProfileV1",
          JSON.stringify({
            id: "player-solitaire-winnable",
            name: "Balu",
            icon: "assets/app-icons/ico/user_card.ico",
            rerollCount: 0,
          }),
        );
      }
    },
    { seed: TEST_SEED, profile: includeProfile },
  );
  await page.addInitScript(markFelizJuevesShownToday);
};

/** `beforeLoad` runs after the API routes are installed, so its routes answer first. */
const openSolitaire = async (page, viewport, { beforeLoad = async () => {} } = {}) => {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const api = await installGameStatsApi(page);
  await beforeLoad();
  await page.goto("/home.html");
  const aboutClose = page.locator('#about-window [data-close="about"]');
  if (await aboutClose.isVisible()) await aboutClose.click();
  await page.locator('.desktop-icon[data-app="solitaire"]').evaluate((button) => button.click());
  await expect(page.locator('[data-app-window="solitaire"]')).toBeVisible();
  return api;
};

const expectStandardInitialBoard = async (page) => {
  const columns = page.locator("#sol-tableau .sol-tableau-col");
  await expect(columns).toHaveCount(7);
  for (let index = 0; index < 7; index += 1) {
    await expect(columns.nth(index).locator(".sol-card")).toHaveCount(index + 1);
    await expect(columns.nth(index).locator(".sol-card:not(.is-face-down)")).toHaveCount(1);
  }
  await expect(page.locator("#sol-tableau .sol-card.is-face-down")).toHaveCount(21);
  await expect(page.locator("#sol-stock")).toHaveAttribute("aria-label", "Stock, 24 cards");
  await expect(page.locator("#sol-waste")).toHaveAttribute("aria-label", "Waste");
  await expect(page.locator("[data-sol-foundation] .sol-card")).toHaveCount(0);
  await expect(page.locator("#sol-undo")).toBeDisabled();
};

for (const viewport of viewports) {
  test(`a solver-checked Solitaire deal renders correctly at ${viewport.name}`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await installSeed(page);
    const api = await openSolitaire(page, viewport);
    await expectStandardInitialBoard(page);
    const first = api.verified.boardFor("solitaire");
    expect(api.sessionRequests).toHaveLength(1);
    await page.locator("#sol-stock").click();
    await expect.poll(() => api.sessionRequests.length).toBe(2);
    const next = api.verified.boardFor("solitaire");
    expect(api.sessionRequests[1].recentSolitaireLayouts).toEqual([first.solitaireLayout]);
    await expect.poll(() => api.verified.timing.map(({ id }) => id)).toEqual([first.id]);
    const readHistory = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("personalSiteSolitaireLayoutsV1")));
    expect(await readHistory()).toEqual([first.solitaireLayout]);
    await page.locator("#sol-undo").click();
    if (await page.locator("#sol-auto-solve").isVisible()) {
      await page.locator("#sol-auto-solve").click();
    }
    await page.locator("#sol-reset").click();
    await expectStandardInitialBoard(page);
    await expect.poll(() => api.verified.timing.map(({ id }) => id)).toEqual([first.id, next.id]);
    expect(api.sessionRequests).toHaveLength(2);
    expect(await readHistory()).toEqual([first.solitaireLayout, next.solitaireLayout]);
    expect(
      await page.evaluate(() => window.homeSolitaire.solState.stock.map((card) => card.id)),
    ).toEqual(next.initial.stock);
    await page.locator('[data-app-window="solitaire"]').screenshot({
      path: test.info().outputPath("solitaire-prefetched.png"),
    });
    const geometry = await page.locator(".sol-app").evaluate((app) => {
      const rect = app.getBoundingClientRect();
      return {
        appOverflow: app.scrollWidth - app.clientWidth,
        left: rect.left,
        right: rect.right,
        viewportWidth: window.innerWidth,
      };
    });
    expect(geometry.appOverflow).toBeLessThanOrEqual(1);
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);

    await page.locator("#sol-help").click();
    const rulesWindow = page.locator('[data-app-window="solitaire-rules"]');
    await expect(rulesWindow).toBeVisible();
    await expect(
      rulesWindow.getByText(
        "Every new deal is a random shuffle that a built-in solver has checked for at least one winning path with draw-one stock and unlimited redeals.",
      ),
    ).toBeVisible();
    const rulesGeometry = await rulesWindow.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
      };
    });
    expect(rulesGeometry.left).toBeGreaterThanOrEqual(0);
    expect(rulesGeometry.top).toBeGreaterThanOrEqual(0);
    expect(rulesGeometry.right).toBeLessThanOrEqual(rulesGeometry.viewportWidth + 1);
    expect(rulesGeometry.bottom).toBeLessThanOrEqual(rulesGeometry.viewportHeight + 1);
  });
}

test("a reserved deal leaves the table's local-only notice alone until Reset shows it", async ({
  page,
  diagnostics,
}) => {
  const conflict =
    "The game server no longer agrees with this game's record, so this game is local-only. Its result will be saved on this device but not published.";
  await installSeed(page);
  // The first game's resume and the reserved deal are both held, so the test
  // decides which answer the page hears first.
  const held = {};
  const arrived = {};
  const waiting = Object.fromEntries(
    ["resume", "reservation"].map((name) => [
      name,
      new Promise((resolve) => {
        arrived[name] = resolve;
      }),
    ]),
  );
  const hold = (name, route) => {
    held[name] = route;
    arrived[name]();
  };
  let issues = 0;
  const api = await openSolitaire(page, REVIEW_VIEWPORT.desktop, {
    beforeLoad: async () => {
      await page.route(`${API_BASE_URL}/sessions/*/timing`, (route) =>
        route.request().method() === "POST" && !held.resume
          ? hold("resume", route)
          : route.fallback(),
      );
      await page.route(`${API_BASE_URL}/sessions`, (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        issues += 1;
        return issues === 2 ? hold("reservation", route) : route.fallback();
      });
    },
  });
  await expectStandardInitialBoard(page);
  const first = api.verified.boardFor("solitaire");
  await waiting.resume;
  await page.locator("#sol-stock").click();
  await waiting.reservation;

  // The game on the table loses its verified record while the reservation is out.
  await held.resume.fulfill({
    status: 409,
    contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify({ ok: false, error: "Timing conflict", code: "timing-conflict" }),
  });
  await page.locator('[data-app-window="solitaire"] [data-game-stats-open="solitaire"]').click();
  const statsWindow = page.locator("#game-stats-window-solitaire");
  await expect(statsWindow).toBeVisible();
  await expect(statsWindow).not.toHaveClass(/is-opening/);
  const status = statsWindow.locator("[data-game-stats-sync-status]");
  await expect(status).toHaveText(conflict);

  // The reserved deal arrives. It is a later game, so the notice stays.
  const reserved = page.waitForResponse(
    (response) =>
      response.url() === `${API_BASE_URL}/sessions` && response.request().method() === "POST",
  );
  await held.reservation.fallback();
  await (await reserved).finished();
  await settleRender(page);
  await expect(status).toHaveText(conflict);
  expect(api.sessionRequests).toHaveLength(2);
  await page.screenshot({ path: test.info().outputPath("notice-kept.png") });

  // Reset puts the reserved deal on the table without a request, and the
  // notice about the game before goes with it.
  await page.locator("#sol-undo").evaluate((button) => button.click());
  const autoSolve = page.locator("#sol-auto-solve");
  if (await autoSolve.isVisible()) await autoSolve.evaluate((button) => button.click());
  await page.locator("#sol-reset").evaluate((button) => button.click());
  await expectStandardInitialBoard(page);
  const next = api.verified.boardFor("solitaire");
  expect(next.id).not.toBe(first.id);
  await expect.poll(() => api.verified.timing.map(({ id }) => id)).toEqual([next.id]);
  await expect(status).toHaveText("Global stats are up to date.");
  expect(api.sessionRequests).toHaveLength(2);
  await page.screenshot({ path: test.info().outputPath("reserved-deal-shown.png") });
  consumeDiagnostics(diagnostics, {
    consoleErrors: [
      "Failed to load resource: the server responded with a status of 409 (Conflict)",
    ],
    errorResponses: [`409 ${API_BASE_URL}/sessions/${first.id}/timing`],
  });
});

test("a deal reserved during a build mismatch ends the mismatch once it is issued", async ({
  page,
  diagnostics,
}) => {
  const mismatch =
    "This page and the game server are on different versions, so new games are local-only. This clears when the update finishes; reloading the page can also fix it.";
  const isIssuance = (response) =>
    response.url() === `${API_BASE_URL}/sessions` && response.request().method() === "POST";
  await installSeed(page);
  let held;
  let arrived;
  const waiting = new Promise((resolve) => {
    arrived = resolve;
  });
  let deals = 0;
  const api = await openSolitaire(page, REVIEW_VIEWPORT.desktop, {
    beforeLoad: async () => {
      // One refusal ends the wait for a compatible build, as sixty do in production.
      await routeHomeScript(page, "gameStats", (source) =>
        replaceOnce(
          source,
          "const GAME_STATS_SESSION_BUILD_RETRY_ATTEMPTS = 60;",
          "const GAME_STATS_SESSION_BUILD_RETRY_ATTEMPTS = 0;",
        ),
      );
      await page.route(`${API_BASE_URL}/sessions`, (route) => {
        const request = route.request();
        if (request.method() !== "POST") return route.fallback();
        // Sudoku's board is refused for this page's build; Solitaire's third
        // deal, the second reservation, is held.
        if (JSON.parse(request.postData()).game === "sudoku") {
          return route.fulfill({
            status: 409,
            contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: JSON.stringify({ ok: false, error: "Game build version is not compatible" }),
          });
        }
        deals += 1;
        if (deals !== 3) return route.fallback();
        held = route;
        arrived();
      });
    },
  });
  await expectStandardInitialBoard(page);
  const first = api.verified.boardFor("solitaire");
  await expect.poll(() => api.verified.timing.some(({ id }) => id === first.id)).toBe(true);

  // The first move reserves the next deal while the Worker accepts the build.
  const reserved = page.waitForResponse(isIssuance);
  await page.locator("#sol-stock").click();
  await (await reserved).finished();
  expect(api.sessionRequests).toHaveLength(2);

  // Sudoku asks for a board and is refused, which is a build mismatch.
  await page.locator('.desktop-icon[data-app="sudoku"]').evaluate((button) => button.click());
  await expect(page.locator('[data-app-window="sudoku"]')).toBeVisible();
  await page
    .locator('[data-app-window="solitaire"] [data-game-stats-open="solitaire"]')
    .evaluate((button) => button.click());
  const statsWindow = page.locator("#game-stats-window-solitaire");
  await expect(statsWindow).toBeVisible();
  await expect(statsWindow).not.toHaveClass(/is-opening/);
  const status = statsWindow.locator("[data-game-stats-sync-status]");
  await expect(status).toHaveText(mismatch);
  await page.locator('[data-close="sudoku"]').evaluate((button) => button.click());
  await expect(page.locator('[data-app-window="sudoku"]')).toBeHidden();

  // Reset shows the reserved deal. It was issued before the refusal, so it
  // does not speak for the build.
  await page.locator("#sol-undo").evaluate((button) => button.click());
  const autoSolve = page.locator("#sol-auto-solve");
  if (await autoSolve.isVisible()) await autoSolve.evaluate((button) => button.click());
  await page.locator("#sol-reset").evaluate((button) => button.click());
  await expectStandardInitialBoard(page);
  const next = api.verified.boardFor("solitaire");
  expect(next.id).not.toBe(first.id);
  await expect.poll(() => api.verified.timing.some(({ id }) => id === next.id)).toBe(true);
  await expect(status).toHaveText(mismatch);
  expect(api.sessionRequests).toHaveLength(2);

  // The new deal's first move reserves another while the mismatch shows.
  await page.locator("#sol-stock").evaluate((stock) => stock.click());
  await waiting;
  await expect(status).toHaveText(mismatch);
  await page.screenshot({ path: test.info().outputPath("mismatch-shown.png") });

  // The Worker issues it, so it accepts this page's build again.
  const issued = page.waitForResponse(isIssuance);
  await held.fallback();
  await (await issued).finished();
  await expect(status).toHaveText("Global stats are up to date.");
  expect(api.sessionRequests).toHaveLength(3);
  await page.screenshot({ path: test.info().outputPath("mismatch-ended.png") });
  consumeDiagnostics(diagnostics, {
    consoleErrors: [
      "Failed to load resource: the server responded with a status of 409 (Conflict)",
    ],
    errorResponses: [`409 ${API_BASE_URL}/sessions`],
  });
});

test("a generated Solitaire deal wins through the public controls", async ({ page }) => {
  test.setTimeout(60_000);
  await installSeed(page, true);
  const api = await openSolitaire(page, { width: 1280, height: 800 });
  await expectStandardInitialBoard(page);

  const stock = page.locator("#sol-stock");
  await expect(stock).toHaveAccessibleName("Stock, 24 cards");
  await expect(page.locator('[data-sol-foundation="spades"]')).toHaveAccessibleName(
    "Spades foundation",
  );
  await expect(page.locator("#sol-tableau .sol-tableau-col").first()).toHaveAccessibleName(
    /Tableau column 1, bottom card .+/,
  );
  await expect(
    page.locator('#sol-tableau [data-sol-zone="tableau"]:not(.is-face-down)').first(),
  ).toHaveAccessibleName(/.+ of .+/);

  await expect.poll(() => api.sessionRequests.length).toBe(1);
  await stock.focus();
  await expect(stock).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => api.sessionRequests.length).toBe(2);
  expect(
    await page.locator("#sol-moves img").evaluateAll((images) => images.map((img) => img.alt)),
  ).toEqual(["0", "0", "1"]);
  await expect(page.locator("#sol-undo")).toBeEnabled();
  await page.locator('#sol-tableau [data-sol-zone="tableau"]:not(.is-face-down)').first().click();
  await expect(page.locator("#sol-tableau .sol-card.is-selected")).toHaveCount(1);

  // An exposed Ace swaps Reset for the auto-solve check; run it first so
  // Reset returns, then reset through the keyboard.
  const autoSolve = page.locator("#sol-auto-solve");
  if (await autoSolve.isVisible()) {
    await autoSolve.click();
    await expect(page.locator("#sol-reset")).toBeVisible({ timeout: 15_000 });
  }
  const reset = page.locator("#sol-reset");
  await reset.focus();
  await expect(reset).toBeFocused();
  await page.keyboard.press("Space");
  await expectStandardInitialBoard(page);
  expect(
    await page.locator("#sol-moves img").evaluateAll((images) => images.map((img) => img.alt)),
  ).toEqual(["0", "0", "0"]);
  await expect(page.locator("#sol-tableau .sol-card.is-selected")).toHaveCount(0);
  // Reset consumes the reserved session without asking for a third one.
  await expect.poll(() => api.sessionRequests.length).toBe(2);

  await stock.focus();
  await page.keyboard.press("Space");
  await expect.poll(() => api.sessionRequests.length).toBe(3);
  expect(api.sessionRequests[2].recentSolitaireLayouts).toEqual([1, 2]);
  expect(
    await page.locator("#sol-moves img").evaluateAll((images) => images.map((img) => img.alt)),
  ).toEqual(["0", "0", "1"]);
  const undo = page.locator("#sol-undo");
  await expect(undo).toBeEnabled();
  await undo.click();
  await expectStandardInitialBoard(page);

  const replayTableau = await page
    .locator("#sol-tableau .sol-tableau-col")
    .evaluateAll((columns) =>
      columns.map((column) =>
        [...column.querySelectorAll("[data-sol-card-id]")].map((card) => card.dataset.solCardId),
      ),
    );
  const replayDeal = buildDomDeal(replayTableau);
  const replaySolution = findWinningMoves(replayDeal, 12_000);
  if (!replaySolution) throw new Error("Seeded browser deal did not verify");

  const result = await page.evaluate((solution) => {
    let stockActions = 0;
    let foundationMoves = 0;
    let solutionMoves = 0;
    const wasteCardId = () =>
      document.querySelector("#sol-waste [data-sol-card-id]")?.dataset.solCardId;
    const reachStockCard = (cardId) => {
      let actions = 0;
      while (wasteCardId() !== cardId) {
        document.getElementById("sol-stock").click();
        stockActions += 1;
        actions += 1;
        if (actions > 49) throw new Error(`Stock card ${cardId} was not reachable`);
      }
    };
    solution.forEach((move) => {
      if (move.from === "stock") reachStockCard(move.cardId);
      const source =
        move.from === "stock"
          ? document.querySelector(`#sol-waste [data-sol-card-id="${move.cardId}"]`)
          : document.querySelector(
              `#sol-tableau [data-sol-pile="${move.column}"][data-sol-index="${move.index ?? ""}"]`,
            ) || document.querySelector(`#sol-tableau [data-sol-pile="${move.column}"]:last-child`);
      if (!source) throw new Error(`Missing source for ${JSON.stringify(move)}`);
      source.click();
      const target =
        move.type === "toFoundation"
          ? document.querySelector(
              `[data-sol-foundation="${source.getAttribute("aria-label").split(" of ").at(-1).toLowerCase()}"]`,
            )
          : document.querySelector(`[data-sol-col="${move.toColumn ?? move.column}"]`);
      if (!target) throw new Error(`Missing target for ${JSON.stringify(move)}`);
      target.click();
      solutionMoves += 1;
      if (move.type === "toFoundation") foundationMoves += 1;
    });
    return { foundationMoves, solutionMoves, stockActions };
  }, replaySolution);

  expect(result.foundationMoves).toBe(52);
  expect(result.stockActions).toBeGreaterThan(0);
  const totalMoves = result.solutionMoves + result.stockActions;
  expect(totalMoves).toBeLessThanOrEqual(375);
  // Every action the board played reached the replay the server verified — the
  // solve itself, and the draw and undo that preceded it, because they were part
  // of the same game. That ordered list is the move count, so the counter is
  // asserted against the server's reply rather than raced against it. The finish
  // request leaves the page after the last click returns, so wait for it.
  await expect.poll(() => api.verified.finishes.length, { timeout: 20_000 }).toBe(1);
  expect(api.verified.finishes[0].id).toBe("session-solitaire-verified-2");
  const replay = api.verified.replayFor("solitaire");
  expect(replay.slice(0, 2).map(({ op }) => op)).toEqual(["draw", "undo"]);
  expect(replay).toHaveLength(totalMoves + 2);
  expect(replay.map(({ seq }) => seq)).toEqual(replay.map((unused, index) => index + 1));
  await expect(page.locator("[data-sol-foundation] [data-sol-card-id$='-13']")).toHaveCount(4);
  await expect(page.locator("#sol-victory-video-overlay")).toHaveAttribute("aria-hidden", "false");
  await expect.poll(() => api.eventRequests.length).toBe(1);
  // Once the receipt arrives, the count the server derived is the one on screen.
  await expect
    .poll(() =>
      page
        .locator("#sol-moves img")
        .evaluateAll((images) => Number(images.map((image) => image.alt).join(""))),
    )
    .toBe(SERVER_MOVE_COUNT);
  expect(api.eventRequests[0].completion).toMatchObject({
    id: `completion-${api.verified.finishes[0].id}`,
    token: "synthetic-completion-proof",
  });
  await page.locator("#sol-reset").evaluate((button) => button.click());
  await expectStandardInitialBoard(page);
  await expect(page.locator("#sol-victory-video-overlay")).toHaveAttribute("aria-hidden", "true");
  await expect.poll(() => api.sessionRequests.length).toBe(3);
  // The win starts a random event up to two seconds later, and its window can
  // open over the stock, so the draw is sent to the stock itself and confirmed
  // by the move counter rather than by a pointer that may land on that window.
  await stock.evaluate((slot) => slot.click());
  expect(
    await page.locator("#sol-moves img").evaluateAll((images) => images.map((img) => img.alt)),
  ).toEqual(["0", "0", "1"]);
  expect(api.verified.finishes).toHaveLength(1);
});
