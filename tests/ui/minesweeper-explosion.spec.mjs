import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { replaceOnce, routeHomeScript } from "./helpers/home-script-routes.mjs";

async function open(
  page,
  viewport,
  motion = "no-preference",
  administrator = false,
  waitForReady = true,
) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: motion });
  await page.addInitScript((administrator) => {
    Math.random = () => 0.5;
    localStorage.clear();
    sessionStorage.clear();
    if (administrator) {
      localStorage.setItem(
        "personalSitePlayerProfileV1",
        JSON.stringify({
          id: "player-rohin-neko",
          name: "rohin ^.^",
          icon: "assets/neko-assets/sprites/yawn1.png",
          rerollCount: 0,
        }),
      );
      sessionStorage.setItem(
        "personalSiteAdministratorProofV1",
        JSON.stringify({
          proof: "a".repeat(32) + "." + "b".repeat(32),
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        }),
      );
    }
    window.__plays = [];
    HTMLMediaElement.prototype.play = function () {
      window.__plays.push(this.currentSrc || this.src);
      return Promise.resolve();
    };
  }, administrator);
  await routeHomeScript(page, "minesweeper", (source) =>
    replaceOnce(
      replaceOnce(
        source,
        "window.homeMinesweeper = Object.freeze({",
        "window.__msState = () => JSON.parse(JSON.stringify(msState)); window.homeMinesweeper = Object.freeze({",
      ),
      "msStats.recordInput(input);",
      "{ msStats.recordInput(input); (window.__msInputCalls ||= []).push(structuredClone(input)); }",
    ),
  );
  await page.goto("/home.html");
  expect(await page.locator('[data-home-resource="minesweeper-explosion"]').count()).toBe(0);
  await page.locator('#about-window [data-close="about"]').click();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper", exact: true })
    .click();
  if (waitForReady) await page.evaluate(() => window.homeResources.loadMinesweeperExplosion());
  return page.locator('[data-app-window="minesweeper"]');
}
async function lose(page, force = true) {
  await page.evaluate((force) => {
    window.__msInputCalls = [];
    window.homeMinesweeper.msNewGame("beginner");
    if (force) window.homeMinesweeperExplosion.forceNext();
    document.querySelectorAll("#ms-grid .ms-cell")[40].click();
  }, force);
  await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
  await page.evaluate(() => document.querySelectorAll("#ms-grid .ms-cell")[0].click());
  await expect(page.locator("#ms-reset")).toHaveAttribute("data-face", "lose");
}
for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
]) {
  for (const motion of ["no-preference", "reduce"]) {
    test(`blast lifecycle ${viewport.width} ${motion}`, async ({ page }, info) => {
      const app = await open(page, viewport, motion);
      const accessibilityBefore = await scanForViolations(page, info, "before");
      await lose(page, false);
      const plain = await page.evaluate(() => window.__msState());
      const recorded = await page.evaluate(() => ({
        inputs: window.__msInputCalls,
        stats: Object.fromEntries(Object.entries(localStorage)),
      }));
      await lose(page);
      const blasted = await page.evaluate(() => window.__msState());
      // Independent engine/result identity, including the actual recorded input state.
      expect(blasted.engineState).toEqual(plain.engineState);
      expect(blasted.completionHandled).toBe(plain.completionHandled);
      expect(
        await page.evaluate(() => ({
          inputs: window.__msInputCalls,
          stats: Object.fromEntries(Object.entries(localStorage)),
        })),
      ).toEqual(recorded);
      if (motion === "no-preference") {
        await page.waitForFunction(() => document.querySelector(".ms-blast-explosion"));
        await page.screenshot({ path: info.outputPath("blast.png") });
      }
      await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
      const holes = await page.locator("[data-ms-blast-missing]").count();
      expect(holes).toBeGreaterThan(3);
      const hit = await page
        .locator("[data-ms-blast-missing]")
        .first()
        .evaluate((cell) => {
          const r = cell.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== cell;
        });
      expect(hit).toBe(true);
      expect(await scanForViolations(page, info, "settled")).toEqual(accessibilityBefore);
      await page.screenshot({ path: info.outputPath("settled.png") });
      expect(
        await page.evaluate(
          () => window.__plays.filter((s) => s.includes("rocket-explosion")).length,
        ),
      ).toBe(1);
      await app.getByRole("button", { name: "Close", exact: true }).click();
      await expect(app).toBeHidden();
      await expect(page.locator(".ms-blast-debris > *")).toHaveCount(0);
      await page
        .getByRole("toolbar", { name: "Taskbar" })
        .getByRole("button", { name: "Minesweeper", exact: true })
        .click();
      await expect(app).toBeVisible();
      await app.evaluate(async (e) => {
        await Promise.all(e.getAnimations().map((a) => a.finished));
      });
      expect(await page.locator("[data-ms-blast-missing]").count()).toBe(holes);
      await page.screenshot({ path: info.outputPath("reopened.png") });
      await app.locator("#ms-reset").click();
      await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
      await expect(app).not.toHaveAttribute("data-ms-blast-state");
      await page.screenshot({ path: info.outputPath("reset.png") });
      await lose(page);
      await app.locator("#ms-difficulty").selectOption("intermediate");
      await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
      await expect(page.locator(".ms-blast-debris > *")).toHaveCount(0);
    });
  }
}
test("effects, audio and page exit guards; presentation preview preserves game", async ({
  page,
}, info) => {
  const app = await open(page, { width: 768, height: 1024 });
  expect(
    await page.evaluate(() => {
      window.homeEventRuntime.suppressAdminNaturalTriggersForCurrentTask();
      const random = Math.random;
      Math.random = () => 0;
      const exploded = window.homeMinesweeperExplosion.tryLoss();
      Math.random = random;
      return exploded;
    }),
  ).toBe(false);
  const sound = page.locator("audio[data-minesweeper-explosion-sound]");
  await expect(sound).toHaveCount(1);
  const soundSource = await sound.getAttribute("src");
  expect((await page.request.get(soundSource)).status()).toBe(200);
  const before = await page.evaluate(() => window.__msState());
  await page.evaluate(() =>
    window.homeEventRuntime.showManagedRandomEventWindow(
      document.getElementById("random-event-window"),
      { isVisible: () => false },
    ),
  );
  await expect(page.locator("#random-event-window")).toBeVisible();
  await page.evaluate(() => {
    document.body.classList.add("is-admin-audio-off");
    window.homeMinesweeperExplosion.preview();
  });
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  expect(await page.evaluate(() => window.__msState())).toEqual(before);
  await page.screenshot({ path: info.outputPath("tablet-static-damage.png") });
  await expect(page.locator("#random-event-window")).toBeVisible();
  await page.evaluate(() => window.homeEventRuntime.closeRandomEventWindow());
  await expect(page.locator("#random-event-window")).toBeHidden();
  expect(
    await page.evaluate(() => window.__plays.filter((s) => s.includes("rocket-explosion")).length),
  ).toBe(0);
  await page.evaluate(() => {
    document.body.classList.add("is-admin-vfx-off");
  });
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  expect(await page.evaluate(() => window.homeMinesweeperExplosion.preview())).toBe(false);
  await page.evaluate(() => document.body.classList.remove("is-admin-vfx-off"));
  await lose(page);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  await expect(page.locator(".ms-blast-debris")).toHaveCount(0);
});

test("dragging keeps holes local; resize, second preview, and hidden loss", async ({
  page,
}, info) => {
  const app = await open(page, { width: 1440, height: 900 });
  await lose(page);
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await page.screenshot({ path: info.outputPath("wide-settled.png") });
  const clip = await app.evaluate((e) => e.style.clipPath);
  const title = await app.locator(".title-bar-text").first().boundingBox();
  const before = await app.boundingBox();
  await page.mouse.move(title.x + 40, title.y + 8);
  await page.mouse.down();
  await page.mouse.move(title.x + 180, title.y + 80, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await app.boundingBox()).x).not.toBe(before.x);
  expect(await app.evaluate((e) => e.style.clipPath)).toBe(clip);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => window.homeMinesweeperExplosion.preview());
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await page.evaluate(() => {
    window.homeMinesweeper.msNewGame("beginner");
    document.querySelectorAll("#ms-grid .ms-cell")[40].click();
  });
  await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
  await page.evaluate(() => {
    document.querySelector('[data-app-window="minesweeper"]').classList.add("is-hidden");
    window.homeMinesweeperExplosion.forceNext();
    document.querySelectorAll("#ms-grid .ms-cell")[0].click();
  });
  await expect(app).not.toHaveAttribute("data-ms-blast-state");
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
});

test("Administrator Run controls arm and preview the real module", async ({ page }, info) => {
  await open(page, { width: 1280, height: 800 }, "reduce", true);
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Admin", exact: true })
    .click();
  await expect(page.locator("#admin-controls-window")).toBeVisible();
  await page.locator('[data-admin-tab="run"]').click();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.screenshot({ path: info.outputPath(`admin-${width}.png`) });
  }
  await page.locator("#admin-ms-force").click();
  await lose(page, false);
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
  await page.evaluate(() => window.homeMinesweeper.msNewGame("beginner"));
  await page.locator("#admin-ms-preview").click();
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
  await page.locator('#admin-controls-window [data-close="admin-controls"]').click();
  await page.locator("#admin-controls-window").evaluate(async (e) => {
    await Promise.all(e.getAnimations().map((a) => a.finished));
  });
  await expect(page.locator("#admin-controls-window")).toBeHidden();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Credits", exact: true })
    .click();
  await expect(page.locator('[data-app-window="credits"]')).toBeVisible();
  await page.locator('[data-app-window="credits"]').evaluate(async (e) => {
    await Promise.all(e.getAnimations().map((a) => a.finished));
  });
  await page.locator('[data-app-window="credits"] [data-close="credits"]').focus();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.screenshot({ path: info.outputPath(`credits-${width}.png`) });
  }
});

test("a loss during cold asset loading stays ordinary and loading recovers", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/minesweeper/explosion-frames.png", async (route) => {
    await gate;
    await route.continue();
  });
  await open(page, { width: 1280, height: 800 }, "reduce", false, false);
  await page.waitForFunction(() => Boolean(window.homeMinesweeperExplosion));
  await lose(page);
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  release();
  await page.evaluate(() => window.homeResources.loadMinesweeperExplosion());
  await lose(page);
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
});
