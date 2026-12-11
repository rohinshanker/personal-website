import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { consumeDiagnostics } from "./helpers/rendered-site.mjs";

const prepare = async (page, viewport, reducedMotion = "no-preference", chasing = false) => {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion });
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.goto("/home.html");
  await page.waitForFunction(() => Boolean(window.homeEventRuntime && window.homeNeko));
  if (chasing) {
    await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
    await expect(page.locator('[data-app-window="about"]')).toBeHidden();
  }
  if (chasing) await page.locator('.desktop-icon[data-app="neko"]').click();
};
const start = async (page, bed = false) =>
  page.evaluate((bed) => {
    const definition = window.homeEventRuntime.randomEventDefinitions.find(
      (entry) => entry.id === "earthquake",
    );
    if (bed) {
      const icons = [...document.querySelectorAll(".desktop .desktop-icon")].filter((node) =>
        node.checkVisibility(),
      );
      const roll = (icons.findIndex((node) => node.dataset.app === "neko") + 0.01) / icons.length;
      let first = true;
      Math.random = () => {
        if (first) {
          first = false;
          return roll;
        }
        return 0.5;
      };
    }
    definition.run();
  }, bed);
const iconStyles = (page) =>
  page
    .locator(".desktop .desktop-icon")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({ app: node.dataset.app, style: node.getAttribute("style") || "" })),
    );

for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
]) {
  for (const chasing of [false, true]) {
    test(`bed fetch ${viewport.width} chasing=${chasing}`, async ({ page }, info) => {
      test.setTimeout(60000);
      await prepare(page, viewport, "no-preference", chasing);
      const before = await iconStyles(page);
      const accessibility = await scanForViolations(page, info, "before");
      const requests = [];
      page.on("request", (request) => requests.push(request.url()));
      expect(await page.locator('[data-home-resource="earthquake"]').count()).toBe(0);
      await start(page, true);
      await page.waitForFunction(
        () => document.querySelector(".earthquake-scene")?.dataset.phase === "quake",
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".desktop-icon")].some(
          (node) => Number.parseFloat(node.style.translate.split(" ")[1]) > 80,
        ),
      );
      await page.screenshot({ path: info.outputPath("fall.png") });
      await page.waitForFunction(
        () => document.querySelector(".earthquake-scene")?.dataset.phase === "rest",
      );
      await page.screenshot({ path: info.outputPath("rest.png") });
      expect(await scanForViolations(page, info, "rest")).toEqual(accessibility);
      const reach = await page.locator('.desktop-icon[data-app="neko"]').evaluate((node) => {
        const box = node.getBoundingClientRect();
        return {
          reachable: node.contains(
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
          ),
          translated: getComputedStyle(node).translate !== "none",
        };
      });
      expect(reach).toEqual({ reachable: true, translated: true });
      await page.waitForFunction(() => document.querySelector('[data-bed-phase="carry"]'));
      await page.screenshot({ path: info.outputPath("carry-bed.png") });
      await expect(page.locator(".earthquake-scene")).toHaveCount(0, { timeout: 40000 });
      expect(await iconStyles(page)).toEqual(before);
      await expect(page.locator(".earthquake-layer")).toHaveCount(0);
      expect(requests.every((url) => new URL(url).origin === new URL(page.url()).origin)).toBe(
        true,
      );
    });
  }
  test(`reduced motion and interrupt ${viewport.width}`, async ({ page }) => {
    await prepare(page, viewport, "reduce");
    const before = await iconStyles(page);
    await start(page, true);
    await page.waitForFunction(
      () => document.querySelector(".earthquake-scene")?.dataset.phase === "rest",
    );
    expect(await page.locator(".earthquake-crew-cat").count()).toBe(0);
    expect(await page.evaluate(() => document.body.getAnimations().length)).toBe(0);
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await expect(page.locator(".earthquake-layer")).toHaveCount(0);
    expect(await iconStyles(page)).toEqual(before);
    await start(page);
    await page.waitForFunction(() => window.homeEventEarthquake.isVisible());
    await page.evaluate(() => {
      window.homeEventEarthquake.run().catch(() => {});
    });
    await page.waitForFunction(() => window.homeEventEarthquake.isVisible());
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect(page.locator(".earthquake-layer")).toHaveCount(0);
    expect(await iconStyles(page)).toEqual(before);
  });
}

test("fallen real icon opens its app and stays in tab order", async ({ page }) => {
  await prepare(page, { width: 1280, height: 800 });
  await start(page);
  await page.waitForFunction(
    () => document.querySelector(".earthquake-scene")?.dataset.phase === "rest",
  );
  const fallen = page.locator(".desktop-icon").filter({ has: page.locator("img") });
  const app = await fallen.evaluateAll(
    (nodes) =>
      nodes.find((node) => node.style.translate && node.dataset.app !== "neko")?.dataset.app,
  );
  expect(app).toBeTruthy();
  const icon = page.locator(`.desktop-icon[data-app="${app}"]`);
  await icon.hover();
  await icon.click();
  await expect(page.locator(`[data-app-window="${app}"]`)).toBeVisible();
  await icon.focus();
  await expect(icon).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(`[data-app-window="${app}"]`)).toBeVisible();
  await page.evaluate(() => window.homeEventEarthquake.stop());
});

test("game lock and effects-off block activation; game input cancels without consumption", async ({
  page,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.evaluate(async () => {
    await window.homeResources.loadEarthquakeResources();
    const definitions = window.homeEventRuntime.randomEventDefinitions;
    definitions.push({ id: "test-lock", isGameplayLocked: () => true });
    await window.homeEventEarthquake.run();
    definitions.pop();
  });
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  await page.evaluate(async () => {
    document.body.classList.add("is-admin-vfx-off");
    await window.homeEventEarthquake.run();
    document.body.classList.remove("is-admin-vfx-off");
  });
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  await start(page);
  await page.waitForFunction(() => window.homeEventEarthquake.isVisible());
  await page.evaluate(() => {
    const game = document.querySelector('[data-app-window="minesweeper"]');
    window.__inputReceived = false;
    game.addEventListener(
      "pointerdown",
      () => {
        window.__inputReceived = true;
      },
      { once: true },
    );
    game.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  expect(await page.evaluate(() => window.__inputReceived)).toBe(true);
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
});

test("active game keyboard input keeps its turn when focus is outside the window", async ({
  page,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  await start(page);
  await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
  await page.evaluate(() => {
    window.homeWindows.setWindowOpen("snake", true);
    window.homeWindows.bringWindowToFront(document.querySelector('[data-app-window="snake"]'));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
});

test("Administrator catalogue provides the real Earthquake trigger", async ({ page }) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.evaluate(() => window.homeResources.loadAdminResources());
  expect(
    await page.evaluate(() =>
      window.rohinAdminOrchestrator.listEvents().some((entry) => entry.id === "earthquake"),
    ),
  ).toBe(true);
  await page.evaluate(() => window.rohinAdminOrchestrator.runEvent("earthquake"));
  await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
  await page.evaluate(() => window.homeEventEarthquake.stop());
});

test("failed cold load stays invisible and retries next trigger", async ({ page, diagnostics }) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.route("**/styles/home/earthquake.css?*", (route) => route.abort("failed"));
  await start(page);
  await expect
    .poll(() => page.evaluate(() => window.homeResources.resourceState("earthquake-styles")))
    .toBe("idle");
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["Failed to load resource: net::ERR_FAILED"],
    requestFailures: [/styles\/home\/earthquake\.css.*\(net::ERR_FAILED\)/],
  });
  await page.unroute("**/styles/home/earthquake.css?*");
  await start(page);
  await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
  await page.evaluate(() => window.homeEventEarthquake.stop());
});
