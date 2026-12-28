import { verifiedMinesweeperFixtures } from "../helpers/verified-ms-snake-fixtures.mjs";
import { expect, test } from "./deterministic.mjs";
import {
  FROZEN_INSTANT,
  installGameStatsBackend,
  REVIEW_VIEWPORT,
  settleRender,
} from "./helpers/rendered-site.mjs";
import { createIssuedGameResponder } from "./helpers/verified-game-session.mjs";

const API_BASE_URL = "https://game-stats-verification-resume.test";
const PROFILE_STORAGE_KEY = "personalSitePlayerProfileV1";
const STATS_STORAGE_KEY = "personalSiteGameStatsV1";
const QUEUE_STORAGE_KEY = "personalSiteGameStatsSyncQueueV1";
const VERIFICATION_STORAGE_KEY = "personalSiteGameStatsVerificationsV1";
const SEEDED_FLAG = "verification-resume-spec-seeded";
const profile = Object.freeze({
  id: "player-verification-resume",
  name: "Lumira",
  icon: "assets/app-icons/ico/user_card.ico",
  rerollCount: 0,
});
const corsHeaders = Object.freeze({
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
});

const emptyDifficultyMap = (factory) =>
  Object.fromEntries(["beginner", "intermediate", "expert"].map((key) => [key, factory()]));

/** The Worker's stats answer once `published` (or nothing) has been applied. */
const statsPayload = (published, acknowledgedEventIds) => {
  const entry = published && {
    eventId: published.id,
    icon: profile.icon,
    metric: published.metric,
    metricKind: "seconds",
    name: profile.name,
    occurredAt: published.occurredAt,
    playerId: profile.id,
  };
  const wins = { beginner: entry ? 1 : 0, intermediate: 0, expert: 0 };
  return {
    version: 2,
    generatedAt: new Date().toISOString(),
    acknowledgedEventIds,
    totals: { minesweeper: { wins } },
    playerTotals: { minesweeper: { wins } },
    leaderboards: {
      minesweeper: { ...emptyDifficultyMap(() => []), beginner: entry ? [entry] : [] },
    },
    playerRanks: {
      minesweeper: {
        ...emptyDifficultyMap(() => ({ rank: null, totalPlayers: 0 })),
        beginner: { rank: entry ? 1 : null, totalPlayers: entry ? 1 : 0 },
      },
    },
    playerRecords: { minesweeper: { ...emptyDifficultyMap(() => null), beginner: entry || null } },
  };
};

/**
 * Answers the verified-session paths and the publication endpoints. A
 * continuation waits on the next hold a test pushes, so the page can close
 * while its result is still being verified.
 */
const installApi = async (page) => {
  const holds = [];
  const verified = createIssuedGameResponder({
    games: ["minesweeper", "sudoku"],
    initials: { minesweeper: verifiedMinesweeperFixtures.validWin.initial },
    receipts: {
      minesweeper: { type: "win", difficulty: "beginner", metric: 7, metricKind: "seconds" },
    },
    elapsedMs: 7_000,
    beforeCompletion: () => holds.shift()?.promise,
  });
  const events = [];
  const requests = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await page.route(`${API_BASE_URL}/**`, async (route) => {
    const request = route.request();
    try {
      if (await verified.handle(route)) return;
    } catch (error) {
      // A continuation held across a reload answers a page that is gone.
      if (request.url().endsWith("/finish/continue")) return;
      throw error;
    }
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (request.method() === "POST" && url.pathname === "/events") {
      events.push(request.postDataJSON());
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        headers: corsHeaders,
        body: JSON.stringify({ ok: true, applied: true }),
      });
      return;
    }
    if (request.method() === "GET" && url.pathname === "/stats") {
      const published = events.at(-1)?.event || null;
      const pending = url.searchParams.getAll("pendingEventId");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: corsHeaders,
        body: JSON.stringify(
          statsPayload(
            published,
            published && pending.includes(published.id) ? [published.id] : [],
          ),
        ),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      headers: corsHeaders,
      body: JSON.stringify({ ok: false }),
    });
  });
  const hold = () => {
    const held = Promise.withResolvers();
    holds.push(held);
    return held;
  };
  return { events, hold, requests, verified };
};

const readStorage = (page, key) =>
  page.evaluate((storageKey) => JSON.parse(localStorage.getItem(storageKey) || "null"), key);

const openMinesweeper = async (page) => {
  const aboutClose = page.locator('#about-window [data-close="about"]');
  if (await aboutClose.isVisible()) await aboutClose.click();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper" })
    .click();
  const minesweeper = page.locator('[data-app-window="minesweeper"]');
  await expect(minesweeper).toBeVisible();
  return minesweeper;
};

/** Seeds the profile once, so a reload keeps what the first load stored. */
const preparePage = async (page, viewport, { savedProfile = profile } = {}) => {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(FROZEN_INSTANT);
  await page.addInitScript(
    ({ flag, profileKey, savedProfile }) => {
      Math.random = () => 0.999999;
      if (sessionStorage.getItem(flag)) return;
      localStorage.clear();
      localStorage.setItem("rohin-os-motion-notice-dismissed", "yes");
      if (savedProfile) localStorage.setItem(profileKey, JSON.stringify(savedProfile));
      sessionStorage.setItem(flag, "yes");
    },
    { flag: SEEDED_FLAG, profileKey: PROFILE_STORAGE_KEY, savedProfile },
  );
  await installGameStatsBackend(page, { apiBaseUrl: API_BASE_URL });
  const api = await installApi(page);
  await page.goto("/home.html", { waitUntil: "load" });
  return { api, minesweeper: await openMinesweeper(page) };
};

/**
 * Wins the fixture board and stops the page while the Worker is still
 * verifying it. By default the Worker answers the finish and the continuation
 * that would return the completion is held; `holdFinish` holds the finish
 * itself, so the page never hears that the time was frozen.
 * @returns the stored verification record and the hold to release later.
 */
const winAndInterrupt = async (page, api, minesweeper, { holdFinish = false } = {}) => {
  let held = null;
  if (holdFinish) {
    held = Promise.withResolvers();
    const gate = held.promise;
    let first = true;
    await page.route(`${API_BASE_URL}/sessions/*/finish`, async (route) => {
      if (!first) return route.fallback();
      first = false;
      await gate;
      // The held finish answers a page that has since reloaded.
      await route.abort().catch(() => {});
    });
  } else {
    held = api.hold();
  }
  for (const action of verifiedMinesweeperFixtures.validWin.replay) {
    await minesweeper.locator(`.ms-cell[data-index="${action.cell}"]`).click();
  }
  await expect(minesweeper.locator("#ms-reset")).toHaveAttribute("data-face", "win");
  if (holdFinish) {
    await expect.poll(() => api.requests.filter((path) => path.endsWith("/finish")).length).toBe(1);
  } else {
    await expect.poll(() => api.verified.continuations.length).toBe(1);
  }
  const [record] = await readStorage(page, VERIFICATION_STORAGE_KEY);
  expect(record).toMatchObject({
    acknowledged: !holdFinish,
    localSaved: true,
    event: { game: "minesweeper", type: "win", difficulty: "beginner", metricKind: "seconds" },
    finish: { sessionId: api.verified.boardFor("minesweeper").id },
  });
  expect((await readStorage(page, STATS_STORAGE_KEY)).totals.minesweeper.wins.beginner).toBe(1);
  expect(api.events).toHaveLength(0);
  return { held, record };
};

const reload = async (page, held) => {
  await page.reload({ waitUntil: "load" });
  held.resolve();
};

const openLeaderboard = async (page) => {
  await page.locator('.taskbar-icon[data-app="game-progress"]').click();
  const progress = page.locator("#game-progress-window");
  await progress.getByRole("button", { name: "Open Minesweeper global leaderboard" }).click();
  const statsWindow = page.locator("#game-stats-window-minesweeper");
  await expect(statsWindow).toBeVisible();
  await expect(statsWindow).not.toHaveClass(/is-opening/);
  return statsWindow;
};

for (const viewport of [REVIEW_VIEWPORT.mobile, REVIEW_VIEWPORT.desktop]) {
  test(`a win interrupted by a reload publishes once after the next load at ${viewport.name}`, async ({
    page,
  }, testInfo) => {
    const { api, minesweeper } = await preparePage(page, viewport);
    const { held, record } = await winAndInterrupt(page, api, minesweeper);
    // The Worker answered the finish before the reload, so its time was frozen
    // then and publishes without the latency allowance.
    const metric = record.event.metric + 3;
    api.verified.setMetric("minesweeper", metric);

    await reload(page, held);
    await expect.poll(() => api.events.length).toBe(1);
    expect(api.events[0]).toEqual({
      event: {
        ...record.event,
        metric,
        occurredAt: expect.any(String),
        profile: { id: profile.id, name: profile.name, icon: profile.icon },
      },
      completion: {
        id: `completion-${record.finish.sessionId}`,
        token: "synthetic-completion-proof",
      },
    });
    expect(api.verified.finishes.map(({ request }) => request)).toEqual([
      record.finish.payload,
      record.finish.payload,
    ]);
    await expect.poll(() => readStorage(page, QUEUE_STORAGE_KEY)).toEqual([]);
    expect(await readStorage(page, VERIFICATION_STORAGE_KEY)).toBeNull();
    expect((await readStorage(page, STATS_STORAGE_KEY)).totals.minesweeper.wins.beginner).toBe(1);

    const statsWindow = await openLeaderboard(page);
    await expect(statsWindow.locator("[data-game-stats-sync-status]")).toHaveText(
      "Global stats are up to date.",
    );
    await settleRender(page);
    await page.screenshot({
      fullPage: true,
      path: testInfo.outputPath(`resumed-result-${viewport.width}x${viewport.height}.png`),
    });

    const finishes = api.requests.filter((path) => path.endsWith("/finish")).length;
    await page.reload({ waitUntil: "load" });
    await settleRender(page);
    expect(api.requests.filter((path) => path.endsWith("/finish"))).toHaveLength(finishes);
    expect(api.events).toHaveLength(1);
  });

  test(`a resumed time worse than the one shown stays local and says so once at ${viewport.name}`, async ({
    page,
  }, testInfo) => {
    const { api, minesweeper } = await preparePage(page, viewport);
    const { held, record } = await winAndInterrupt(page, api, minesweeper, { holdFinish: true });
    // Past the two seconds of request latency a resumed time may add.
    api.verified.setMetric("minesweeper", record.event.metric + 3);

    await reload(page, held);
    const statsWindow = await openLeaderboard(page);
    const status = statsWindow.locator("[data-game-stats-sync-status]");
    await expect(status).toHaveText(
      "Saved on this device. The page closed before this game's time was confirmed, so the result can't be published.",
    );
    expect(api.verified.finishes).toHaveLength(1);
    expect(api.verified.continuations).toHaveLength(1);
    expect(api.events).toHaveLength(0);
    expect(await readStorage(page, VERIFICATION_STORAGE_KEY)).toBeNull();
    await settleRender(page);
    await page.screenshot({
      fullPage: true,
      path: testInfo.outputPath(`late-result-${viewport.width}x${viewport.height}.png`),
    });

    await page.reload({ waitUntil: "load" });
    await expect((await openLeaderboard(page)).locator("[data-game-stats-sync-status]")).toHaveText(
      "Global stats are up to date.",
    );
    expect(api.events).toHaveLength(0);
  });
}

test("a result the page closed on before its request was built says so once", async ({ page }) => {
  const { api, minesweeper } = await preparePage(page, REVIEW_VIEWPORT.desktop);
  const { held, record } = await winAndInterrupt(page, api, minesweeper);
  const { finish, ...unverified } = record;
  await page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify([value])), {
    key: VERIFICATION_STORAGE_KEY,
    value: unverified,
  });

  await reload(page, held);
  const status = (await openLeaderboard(page)).locator("[data-game-stats-sync-status]");
  await expect(status).toHaveText(
    "Saved on this device. The page closed before this game's result was verified, so it can't be published.",
  );
  expect(await readStorage(page, VERIFICATION_STORAGE_KEY)).toBeNull();
  expect(api.verified.finishes).toHaveLength(1);
  expect(finish.payload.eventId).toBe(record.event.id);

  await page.reload({ waitUntil: "load" });
  await expect((await openLeaderboard(page)).locator("[data-game-stats-sync-status]")).toHaveText(
    "Global stats are up to date.",
  );
  expect(api.events).toHaveLength(0);
});

test("Reset Local Stats before the next load leaves nothing to publish", async ({ page }) => {
  const { api, minesweeper } = await preparePage(page, REVIEW_VIEWPORT.desktop);
  const { held } = await winAndInterrupt(page, api, minesweeper);
  await page.locator('.taskbar-icon[data-app="game-progress"]').click();
  await page.locator("#game-progress-window #game-progress-reset-local").click();
  expect(await readStorage(page, VERIFICATION_STORAGE_KEY)).toBeNull();

  const finishes = api.requests.filter((path) => path.endsWith("/finish")).length;
  await reload(page, held);
  await settleRender(page);
  expect(api.requests.filter((path) => path.endsWith("/finish"))).toHaveLength(finishes);
  expect(api.events).toHaveLength(0);
  const status = (await openLeaderboard(page)).locator("[data-game-stats-sync-status]");
  await expect(status).toHaveText("Global stats are up to date.");
});

test("a win whose name prompt was open at a reload is saved and published without a name", async ({
  page,
}) => {
  const { api, minesweeper } = await preparePage(page, REVIEW_VIEWPORT.desktop, {
    savedProfile: null,
  });
  for (const action of verifiedMinesweeperFixtures.validWin.replay) {
    await minesweeper.locator(`.ms-cell[data-index="${action.cell}"]`).click();
  }
  const dialog = page.getByRole("dialog", { name: "Leaderboard Profile" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => api.verified.continuations.length).toBe(1);
  const [record] = await readStorage(page, VERIFICATION_STORAGE_KEY);
  expect(record).toMatchObject({ localSaved: false, acknowledged: true });
  expect(await readStorage(page, STATS_STORAGE_KEY)).toBeNull();

  await page.reload({ waitUntil: "load" });
  await expect.poll(() => api.events.length).toBe(1);
  expect(api.events[0].event).toMatchObject({ id: record.event.id, profile: null });
  expect((await readStorage(page, STATS_STORAGE_KEY)).totals.minesweeper.wins.beginner).toBe(1);
  await expect.poll(() => readStorage(page, VERIFICATION_STORAGE_KEY)).toBeNull();
  await expect(dialog).toBeHidden();
  expect(await readStorage(page, PROFILE_STORAGE_KEY)).toBeNull();
});
