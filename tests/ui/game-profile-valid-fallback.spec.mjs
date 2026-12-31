import { expect, test } from "./deterministic.mjs";
import {
  consumeDiagnostics,
  installGameStatsBackend,
  settleWindowAnimations,
} from "./helpers/rendered-site.mjs";

const generator =
  "https://perchance.org/api/downloadGenerator?generatorName=sky-cotl-namegen&listsOnly=true";
for (const [width, height] of [
  [375, 812],
  [768, 1024],
  [1280, 800],
  [1440, 900],
]) {
  for (const reachable of [true, false]) {
    test(`valid keyboard name at ${width}x${height}, generator ${reachable ? "reachable" : "unreachable"}`, async ({
      page,
      diagnostics,
    }, testInfo) => {
      await page.setViewportSize({ width, height });
      if (!reachable)
        await page.route(generator, (route) => route.fulfill({ status: 503, body: "unavailable" }));
      await page.goto("/home.html");
      await page.locator('#about-window [data-close="about"]').click();
      await page.locator('.desktop-icon[data-app="game-progress"]').click();
      // The window scales in steps while it opens. A press on one step and its
      // release on the next land on different elements, and no click follows.
      const progress = page.locator("#game-progress-window");
      await expect(progress).toBeVisible();
      await settleWindowAnimations(progress);
      await page.getByRole("button", { name: "Create Profile", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Leaderboard Profile" });
      const name = dialog.getByRole("combobox", { name: "Name", exact: true });
      await expect(name).toHaveValue(/^[A-Z][a-z]{3,7}$/);
      await expect(
        dialog.getByRole("listbox", { name: "Generated names" }).getByRole("option"),
      ).toHaveCount(5);
      await name.focus();
      await name.press("ArrowDown");
      await name.press("Enter");
      await settleWindowAnimations(dialog);
      const box = await dialog.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath("profile.png") });
      await dialog.getByRole("button", { name: "Save Profile", exact: true }).click();
      await expect(dialog).toBeHidden();
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("personalSitePlayerProfileV1")),
      );
      expect(saved.name).toMatch(/^[A-Z][a-z]{3,7}$/);
      expect(saved.name).not.toBe("API Error");
      if (!reachable)
        consumeDiagnostics(diagnostics, {
          consoleErrors: ["status of 503 (Service Unavailable)"],
          errorResponses: [`503 ${generator}`],
        });
    });
  }
}

test("an invalid saved name requires explicit repair and preserves its player ID", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "personalSitePlayerProfileV1",
      JSON.stringify({
        id: "player-repair-name",
        name: "API Error",
        icon: "assets/app-icons/ico/user_card.ico",
        rerollCount: 0,
      }),
    ),
  );
  await page.goto("/home.html");
  await page.locator('#about-window [data-close="about"]').click();
  await page.locator('.desktop-icon[data-app="game-progress"]').click();
  await page.getByRole("button", { name: "Change Icon", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Leaderboard Profile" });
  await expect(dialog.getByRole("combobox", { name: "Name", exact: true })).toHaveValue(
    /^[A-Z][a-z]{3,7}$/,
  );
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("personalSitePlayerProfileV1")).name),
  ).toBe("API Error");
  await dialog.getByRole("button", { name: "Save Profile", exact: true }).click();
  await expect(dialog).toBeHidden();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("personalSitePlayerProfileV1")),
  );
  expect(saved.id).toBe("player-repair-name");
  expect(saved.name).toMatch(/^[A-Z][a-z]{3,7}$/);
});

test("hourly publication status survives a reload without another attempt", async ({
  page,
  diagnostics,
}, testInfo) => {
  const base = "https://hourly-publication.test";
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.install({ time: new Date("2026-12-27T00:00:00Z") });
  await installGameStatsBackend(page, {
    apiBaseUrl: base,
    buildVersion: `sha256-${"c".repeat(64)}`,
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem("hourly-seeded")) return;
    sessionStorage.setItem("hourly-seeded", "yes");
    const profile = {
      id: "player-hourly",
      name: "Balu",
      icon: "assets/app-icons/ico/user_card.ico",
    };
    localStorage.setItem("personalSitePlayerProfileV1", JSON.stringify(profile));
    localStorage.setItem(
      "personalSiteGameStatsSyncQueueV1",
      JSON.stringify([
        {
          event: {
            id: "hourly-event",
            game: "snake",
            type: "gamePlayed",
            occurredAt: new Date().toISOString(),
            boardSize: "16",
            metric: 0,
            metricKind: "score",
            profile,
          },
          completion: {
            id: "hourly-completion",
            token: "hourly-completion-token",
            expiresAt: new Date(Date.now() + 21600000).toISOString(),
          },
        },
      ]),
    );
  });
  let attempts = 0;
  await page.route(`${base}/**`, (route) => {
    if (new URL(route.request().url()).pathname === "/events") {
      attempts += 1;
      return route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          error: "wait",
          code: "rate-limited",
          retryAfterMs: 3600000,
        }),
      });
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, totals: {}, leaderboards: {} }),
    });
  });
  await page.goto("/home.html");
  await page.locator('#about-window [data-close="about"]').click();
  await page.locator('.desktop-icon[data-app="game-progress"]').click();
  await page.getByRole("button", { name: "Open Snake global leaderboard" }).click();
  const status = page.locator('[data-game-stats-window="snake"] [data-game-stats-sync-status]');
  await expect(status).toContainText("waiting for the hourly limit");
  await page.clock.runFor(1000);
  await expect(status).toBeVisible();
  expect(attempts).toBe(1);
  await page.screenshot({ path: testInfo.outputPath("hourly-wait.png") });
  await page.reload();
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("personalSiteGameStatsSyncQueueV1"))[0]
            ?.publicationNotBefore,
      ),
    )
    .toBeGreaterThan(0);
  expect(attempts).toBe(1);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["status of 429 (Too Many Requests)"],
    errorResponses: [`429 ${base}/events`],
  });
});
