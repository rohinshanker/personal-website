import { expect, test } from "./deterministic.mjs";
import { routeHomeScript } from "./helpers/home-script-routes.mjs";
import { installGameStatsBackend } from "./helpers/rendered-site.mjs";

const base = "https://anonymous-publication.test";
const invalidProfile = {
  id: "player-invalid-history",
  name: "API Error",
  icon: "assets/app-icons/ico/user_card.ico",
};
const prepare = async (page, { stored = false, queued = false, waiting = false } = {}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installGameStatsBackend(page, {
    apiBaseUrl: base,
    buildVersion: `sha256-${"c".repeat(64)}`,
  });
  await page.addInitScript(
    ({ stored, queued, waiting, profile }) => {
      Math.random = () => 0.999999;
      if (stored) localStorage.setItem("personalSitePlayerProfileV1", JSON.stringify(profile));
      if (queued)
        localStorage.setItem(
          "personalSiteGameStatsSyncQueueV1",
          JSON.stringify([
            {
              event: {
                id: "old-queued-event",
                game: "minesweeper",
                type: "win",
                difficulty: "beginner",
                metric: 42,
                metricKind: "seconds",
                occurredAt: new Date().toISOString(),
                profile,
              },
              ...(waiting
                ? { publicationNotBefore: Date.now() + 3600000, hourlyRetryUsed: true }
                : {}),
              completion: {
                id: "old-completion",
                token: "old-completion-token",
                expiresAt: new Date(Date.now() + (waiting ? 1800000 : 21600000)).toISOString(),
              },
            },
          ]),
        );
    },
    {
      stored,
      queued,
      waiting,
      profile: waiting ? { ...invalidProfile, name: "Balu" } : invalidProfile,
    },
  );
  const sent = [];
  await page.route(`${base}/**`, async (route) => {
    if (new URL(route.request().url()).pathname === "/events") {
      const body = route.request().postDataJSON();
      sent.push(body.event);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, eventId: body.event.id }),
      });
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, totals: {}, leaderboards: {} }),
    });
  });
  await routeHomeScript(page, "gameStats", (source) =>
    source.replace(
      /\n\}\)\(\);\s*$/,
      `
window.__anonymousPublication = (qualifying = true) => {
  const event = { id: "finished-win", game: "minesweeper", type: "win", difficulty: "beginner", metric: 42, metricKind: "seconds", occurredAt: new Date().toISOString() };
  if (!qualifying) {
    Object.assign(event, { game: "snake", type: "gamePlayed", boardSize: "16", metric: 0, metricKind: "score" });
    delete event.difficulty;
    const leaders = Array.from({ length: 5 }, (_, index) => ({ eventId: "leader-" + index, playerId: "leader-" + index, name: "Balu", icon: "assets/app-icons/ico/user_card.ico", metric: 100, metricKind: "score", occurredAt: event.occurredAt }));
    gameStatsLocalState.leaderboards.snake["16"] = leaders;
    gameStatsGlobalState.leaderboards.snake["16"] = leaders;
  }
  window.__anonymousPublicationFinished = false;
  void recordGameStatsEvent(event, "", { snakePreviousHighScore: qualifying ? undefined : 100, completionPromise: Promise.resolve({ id: "finished-completion", token: "finished-completion-token", expiresAt: new Date(Date.now() + 21600000).toISOString(), elapsedMs: 42000, event }) }).then(() => { window.__anonymousPublicationFinished = true; });
};
})();`,
    ),
  );
  await page.goto("/home.html");
  if (!queued || waiting) await page.locator('#about-window [data-close="about"]').click();
  return sent;
};

for (const stored of [false, true]) {
  for (const action of ["skip", "close", "save"]) {
    test(`a finished win with ${stored ? "an invalid stored" : "no"} profile can ${action}`, async ({
      page,
    }, testInfo) => {
      const sent = await prepare(page, { stored });
      const dialog = page.getByRole("dialog", { name: "Leaderboard Profile" });
      await expect(dialog).toBeHidden();
      await page.evaluate(() => window.__anonymousPublication());
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Save Profile", exact: true })).toBeEnabled();
      expect(
        await page.evaluate(
          () => JSON.parse(localStorage.getItem("personalSiteGameStatsSyncQueueV1"))?.length || 0,
        ),
      ).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`name-${action}.png`) });
      if (action === "close")
        await dialog
          .getByRole("button", { name: "Close leaderboard profile", exact: true })
          .click();
      else
        await dialog
          .getByRole("button", {
            name: action === "save" ? "Save Profile" : "Skip Leaderboard",
            exact: true,
          })
          .click();
      await expect.poll(() => sent.length).toBe(1);
      await expect
        .poll(() => page.evaluate(() => window.__anonymousPublicationFinished))
        .toBe(true);
      await expect(dialog).toBeHidden();
      if (action === "save") {
        expect(sent[0].profile.name).toMatch(/^[A-Z][a-z]{3,7}$/);
        if (stored) expect(sent[0].profile.id).toBe(invalidProfile.id);
      } else expect(sent[0].profile).toBeNull();
      await expect
        .poll(() =>
          page.evaluate(
            () => JSON.parse(localStorage.getItem("personalSiteGameStatsSyncQueueV1"))?.length,
          ),
        )
        .toBe(0);
      await expect(dialog).toBeHidden();
    });
  }
}
test("page load with an invalid stored and queued name publishes anonymously and opens nothing", async ({
  page,
}) => {
  const sent = await prepare(page, { stored: true, queued: true });
  await expect(page.getByRole("dialog", { name: "Leaderboard Profile" })).toBeHidden();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].profile).toBeNull();
  await expect(page.getByRole("dialog", { name: "Leaderboard Profile" })).toBeHidden();
});

for (const stored of [false, true]) {
  test(`a non-qualifying loss with ${stored ? "invalid stored" : "no"} profile publishes without prompting`, async ({
    page,
  }) => {
    const sent = await prepare(page, { stored });
    await page.evaluate(() => window.__anonymousPublication(false));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].profile).toBeNull();
    await expect(page.getByRole("dialog", { name: "Leaderboard Profile" })).toBeHidden();
  });
}

test("an expiry-only wake shows no sending promise", async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date("2026-12-27T00:00:00Z") });
  const sent = await prepare(page, { stored: true, queued: true, waiting: true });
  await page.locator('.desktop-icon[data-app="game-progress"]').click();
  await page.getByRole("button", { name: "Open Minesweeper global leaderboard" }).click();
  const status = page.locator(
    '[data-game-stats-window="minesweeper"] [data-game-stats-sync-status]',
  );
  await expect(status).toHaveText(
    "Results are waiting for the hourly limit. Use Refresh to try again.",
  );
  await page.clock.runFor(1000);
  await expect(status).toBeVisible();
  expect(sent.length).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("expiry-only.png") });
  await page.clock.fastForward(1800000);
  await expect(status).toContainText("expired");
  expect(sent.length).toBe(0);
});
