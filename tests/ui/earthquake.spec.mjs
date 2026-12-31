import { readProductionScript } from "../helpers/home-scripts.mjs";
import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { replaceOnce, routeHomeScript } from "./helpers/home-script-routes.mjs";
import { advanceOnettUntil as advanceSceneUntil } from "./helpers/onett-review.mjs";
import { consumeDiagnostics, pauseClockSoon } from "./helpers/rendered-site.mjs";

const prepare = async (page, viewport, reducedMotion = "no-preference", chasing = false) => {
  await page.clock.install();
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion });
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await routeHomeScript(page, "neko", (source) =>
    replaceOnce(
      source,
      "window.homeNeko = Object.freeze({",
      "window.__seedNekoFootprint = () => createNekoFootprint({ src: NEKO_FOOTPRINT_SPRITES.right, side: 1, x: 300, y: 300 });\nwindow.__readNeko = () => ({state: nekoState, x: nekoPosX, y: nekoPosY, prints: nekoFootprints.map((entry) => entry.element)});\nwindow.homeNeko = Object.freeze({",
    ),
  );
  await routeHomeScript(page, "snake", (rawSource) => {
    const source = replaceOnce(
      rawSource,
      "const setSnakeDirection = (direction) => {",
      "const setSnakeDirection = (direction) => { (window.__snakeReceived ||= []).push(direction);",
    );
    return replaceOnce(
      source,
      "window.homeSnake = Object.freeze({",
      "window.__readSnake = () => ({loading: snakeState.loading, received: window.__snakeReceived || [], direction: snakeState.nextDirection, queued: [...snakeState.bufferedDirections]});\nwindow.homeSnake = Object.freeze({",
    );
  });
  await page.goto("/home.html");
  await page.waitForFunction(() => Boolean(window.homeEventRuntime && window.homeNeko));
  if (chasing) {
    await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
    await expect(page.locator('[data-app-window="about"]')).toBeHidden();
  }
  if (chasing) await page.locator('.desktop-icon[data-app="neko"]').click();
};
const trigger = (page) =>
  page.evaluate(() =>
    window.homeEventRuntime.randomEventDefinitions.find((entry) => entry.id === "earthquake").run(),
  );
const start = async (page, bed = false) => {
  await page.evaluate(() => window.homeResources.loadEarthquakeResources());
  await page.evaluate(
    (app) => {
      if (app) {
        const icons = [...document.querySelectorAll(".desktop .desktop-icon")].filter((node) =>
          node.checkVisibility(),
        );
        const roll = (icons.findIndex((node) => node.dataset.app === app) + 0.01) / icons.length;
        let first = true;
        Math.random = () => {
          if (first) {
            first = false;
            return roll;
          }
          return 0.5;
        };
      }
      window.homeEventEarthquake.run().catch((error) => {
        if (!window.homeEventEarthquake.isStopError(error)) console.error(error);
      });
    },
    bed === true ? "neko" : bed || null,
  );
};
/** Stretches Home's About window across the desktop from `top` down to the taskbar. */
const coverDesktopFrom = (page, top) =>
  page.locator("#about-window").evaluate(async (about, top) => {
    await Promise.all(about.getAnimations().map((animation) => animation.finished));
    const floor = document.querySelector(".taskbar").getBoundingClientRect().top;
    Object.assign(about.style, {
      left: "0px",
      top: `${top}px`,
      width: "100vw",
      height: `${floor - top}px`,
      maxWidth: "none",
      maxHeight: "none",
      translate: "none",
    });
    const box = about.getBoundingClientRect();
    return (
      box.left <= 0 && box.right >= innerWidth && Math.abs(box.top - top) < 1 && box.bottom >= floor
    );
  }, top);
/** Records, every frame of a run, what the scene and the displaced icons do. */
const watchRun = (page) =>
  page.evaluate(() => {
    const icons = [...document.querySelectorAll(".desktop .desktop-icon")];
    window.__run = { phases: [], rose: {}, moved: [], cats: 0, frames: 0 };
    const sample = () => {
      const scene = document.querySelector(".earthquake-scene");
      if (!scene && window.__run.frames) return;
      if (scene) {
        const log = window.__run;
        log.frames++;
        if (!log.phases.includes(scene.dataset.phase)) log.phases.push(scene.dataset.phase);
        log.cats = Math.max(log.cats, document.querySelectorAll(".earthquake-crew-cat").length);
        for (const node of icons) {
          // An icon picked for a later turn holds a zero translate until then.
          const [x = 0, y = 0] = node.style.translate.split(" ").map(Number.parseFloat);
          if (!(Math.hypot(x, y) > 0.5)) continue;
          const app = node.dataset.app;
          if (!log.moved.includes(app)) log.moved.push(app);
          // The highest each icon gets above its slot before the cats lift it.
          if (y < -1 && scene.dataset.phase !== "carry")
            log.rose[app] = Math.min(y, log.rose[app] ?? 0);
        }
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
const iconStyles = (page) =>
  page
    .locator(".desktop .desktop-icon")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({ app: node.dataset.app, style: node.getAttribute("style") || "" })),
    );

const atRest = () => document.querySelector(".earthquake-scene")?.dataset.phase === "rest";

/**
 * Axe needs a running page clock. Hold just the earthquake at rest until the
 * scan and hit test finish, then let the original rest timer and crew run.
 */
const holdBedForScan = async (page) => {
  const source = await readProductionScript(
    new URL("../../scripts/home/events/earthquake.js", import.meta.url),
  );
  const rest = 'scene.dataset.phase = "rest";';
  const body = replaceOnce(
    source,
    rest,
    `${rest}
    await new Promise((resolve) => { window.__releaseBedRest = resolve; });`,
  );
  await page.route("**/scripts/home/events/earthquake.js?*", (route) =>
    route.fulfill({ contentType: "application/javascript", body }),
  );
};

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
      await holdBedForScan(page);
      await pauseClockSoon(page);
      await start(page, true);
      await advanceSceneUntil(
        page,
        () =>
          document.querySelector(".earthquake-scene")?.dataset.phase === "quake" &&
          [...document.querySelectorAll(".desktop-icon")].some(
            (node) => Number.parseFloat(node.style.translate.split(" ")[1]) > 80,
          ),
      );
      await page.screenshot({ path: info.outputPath("fall.png") });
      await advanceSceneUntil(page, atRest);
      await page.clock.resume();
      await page.screenshot({ path: info.outputPath("rest.png") });
      expect(await scanForViolations(page, info, "rest")).toEqual(accessibility);
      const reach = await page.locator('.desktop-icon[data-app="neko"]').evaluate((node) => {
        const box = node.getBoundingClientRect();
        return {
          phase: document.querySelector(".earthquake-scene")?.dataset.phase,
          reachable: node.contains(
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
          ),
          translated: getComputedStyle(node).translate !== "none",
        };
      });
      expect(reach).toEqual({ phase: "rest", reachable: true, translated: true });
      await pauseClockSoon(page);
      await page.evaluate(() => window.__releaseBedRest());
      await advanceSceneUntil(page, () => document.querySelector('[data-bed-phase="carry"]'));
      await page.screenshot({ path: info.outputPath("carry-bed.png") });
      await page.clock.resume();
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
  await page.evaluate((app) => window.homeWindows.closeAppWindow(app), app);
  await expect(page.locator(`[data-app-window="${app}"]`)).toBeHidden();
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
  await page.evaluate(() => window.homeWindows.setWindowOpen("snake", true));
  await page.waitForFunction(() => !window.__readSnake().loading);
  await page.evaluate(() =>
    window.homeWindows.bringWindowToFront(document.querySelector('[data-app-window="about"]')),
  );
  await start(page);
  await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
  await page.evaluate(() => {
    window.homeWindows.setWindowOpen("snake", true);
    window.homeWindows.bringWindowToFront(document.querySelector('[data-app-window="snake"]'));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  });
  expect(await page.evaluate(() => window.__snakeReceived.at(-1))).toBe("up");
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
  await trigger(page);
  await expect
    .poll(() => page.evaluate(() => window.homeResources.resourceState("earthquake-styles")))
    .toBe("idle");
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["Failed to load resource: net::ERR_FAILED"],
    requestFailures: [/styles\/home\/earthquake\.css.*\(net::ERR_FAILED\)/],
  });
  await page.unroute("**/styles/home/earthquake.css?*");
  await trigger(page);
  await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
  await page.evaluate(() => window.homeEventEarthquake.stop());
});

const waitForFall = (page, app) =>
  page.waitForFunction((app) => {
    const node = document.querySelector(`.desktop-icon[data-app="${app}"]`);
    return (
      document.querySelector(".earthquake-scene")?.dataset.phase === "quake" &&
      Math.abs(Number.parseFloat(node.style.translate.split(" ")[1])) > 5
    );
  }, app);

// The scene can still say "carry" after this particular icon is back home.
// Read its displacement in the same frame as the coordinates for the click.
const pointerClick = async (page, app, name, floorY) => {
  const point = await page.locator(`.desktop-icon[data-app="${app}"]`).evaluate((node) => {
    const r = node.getBoundingClientRect();
    return {
      x: r.x + r.width / 2,
      y: r.y + r.height / 2,
      phase: document.querySelector(".earthquake-scene")?.dataset.phase,
      offset: Number.parseFloat(node.style.translate.split(" ")[1]),
    };
  });
  expect(point.phase).toBe(name);
  if (name === "carry") expect(point.offset).toBeLessThan(floorY - 25);
  else expect(point.offset).toBe(floorY);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
};

for (const app of ["minesweeper", "snake", "solitaire", "sudoku", "paint"]) {
  for (const name of ["rest", "carry"]) {
    test(`real mouse activates fallen ${app} during ${name}`, async ({ page }) => {
      await prepare(page, { width: 1280, height: 800 });
      await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
      await pauseClockSoon(page);
      await start(page, app);
      await advanceSceneUntil(page, atRest);
      const floorY = await page
        .locator(`.desktop-icon[data-app="${app}"]`)
        .evaluate((node) => Number.parseFloat(node.style.translate.split(" ")[1]));
      expect(floorY).toBeGreaterThan(0);
      if (name === "carry") {
        await advanceSceneUntil(
          page,
          ({ app, floorY }) => {
            const node = document.querySelector(`.desktop-icon[data-app="${app}"]`);
            return (
              document.querySelector(".earthquake-scene")?.dataset.phase === "carry" &&
              Number.parseFloat(node.style.translate.split(" ")[1]) < floorY - 25
            );
          },
          { app, floorY },
        );
      }
      await expect(page.locator(`[data-app-window="${app}"]`)).toBeHidden();
      await pointerClick(page, app, name, floorY);
      await expect(page.locator(`[data-app-window="${app}"]`)).toBeVisible();
      await page.evaluate(() => window.homeEventEarthquake.stop());
    });
  }
}
for (const app of ["minesweeper", "snake", "solitaire", "sudoku"]) {
  test(`keyboard activates falling ${app}`, async ({ page }) => {
    await prepare(page, { width: 1280, height: 800 });
    await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
    await start(page, app);
    await waitForFall(page, app);
    await pauseClockSoon(page);
    const icon = page.locator(`.desktop-icon[data-app="${app}"]`);
    await icon.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(`[data-app-window="${app}"]`)).toBeVisible();
    await page.evaluate(() => window.homeEventEarthquake.stop());
  });
}

test.describe("touch activation", () => {
  test.use({ hasTouch: true });
  test("tap activates a fallen game launcher", async ({ page }) => {
    await prepare(page, { width: 1280, height: 800 });
    await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
    await start(page, "minesweeper");
    await page.waitForFunction(atRest);
    await pauseClockSoon(page);
    const r = await page.locator('.desktop-icon[data-app="minesweeper"]').boundingBox();
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await expect(page.locator('[data-app-window="minesweeper"]')).toBeVisible();
    await page.evaluate(() => window.homeEventEarthquake.stop());
  });
});

for (const chasing of [false, true])
  for (const interruption of ["resize", "effects"]) {
    test(`interrupted bed fetch ${interruption} chasing=${chasing} preserves queued action`, async ({
      page,
    }) => {
      test.setTimeout(60000);
      await prepare(page, { width: 1280, height: 800 }, "no-preference", chasing);
      await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
      const before = await iconStyles(page);
      await start(page, true);
      await page.waitForFunction(atRest);
      await page.evaluate(() => {
        window.__seedNekoFootprint();
        window.__expiredPrints = [...document.querySelectorAll(".desktop-neko-footprint")];
      });
      await page.waitForFunction(() => document.querySelector('[data-bed-phase="carry"]'));
      await page.waitForFunction(
        () =>
          window.__expiredPrints.length &&
          window.__expiredPrints.every((node) => !node.isConnected),
      );
      await pauseClockSoon(page);
      await page.locator('.desktop-icon[data-app="neko"]').focus();
      await page.keyboard.press("Enter");
      const snapshot = await page.evaluate((interruption) => {
        const cat = document.querySelector(".earthquake-bed-neko");
        const r = cat.getBoundingClientRect();
        const expired = window.__expiredPrints;
        if (interruption === "resize") window.dispatchEvent(new Event("resize"));
        else document.body.classList.add("is-admin-vfx-off");
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 + 10, expired };
      }, interruption);
      if (interruption === "effects") await page.clock.runFor(32);
      await expect(page.locator(".earthquake-layer")).toHaveCount(0);
      const neko = await page.evaluate(() => window.__readNeko());
      expect(neko.state).toBe(chasing ? "returning" : "chasing");
      expect(Math.abs(neko.x - snapshot.x)).toBeLessThan(10);
      expect(Math.abs(neko.y - snapshot.y)).toBeLessThan(10);
      expect(await iconStyles(page)).toEqual(before);
      expect(
        await page.evaluate(() => window.__expiredPrints.some((node) => node.isConnected)),
      ).toBe(false);
      await page.clock.resume();
    });
  }

test("full-motion replacement, resize, effects and new gameplay lock restore icons", async ({
  page,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  const before = await iconStyles(page);
  for (const action of ["replace", "resize", "effects", "lock"]) {
    await start(page, true);
    await page.waitForFunction(atRest);
    await page.evaluate((action) => {
      if (action === "replace") {
        window.homeEventEarthquake.run().catch((e) => {
          if (!window.homeEventEarthquake.isStopError(e)) console.error(e);
        });
        return;
      }
      if (action === "resize") window.dispatchEvent(new Event("resize"));
      if (action === "effects") document.body.classList.add("is-admin-vfx-off");
      if (action === "lock")
        window.homeEventRuntime.randomEventDefinitions.push({
          id: "temporary-lock",
          isGameplayLocked: () => true,
        });
    }, action);
    if (action === "replace") {
      await page.waitForFunction(atRest);
      await page.evaluate(() => window.homeEventEarthquake.stop());
    }
    await expect(page.locator(".earthquake-layer")).toHaveCount(0);
    expect(await iconStyles(page)).toEqual(before);
    await page.evaluate((action) => {
      document.body.classList.remove("is-admin-vfx-off");
      if (action === "lock") window.homeEventRuntime.randomEventDefinitions.pop();
    }, action);
  }
});

test("start predicate excludes every no-op condition before selection", async ({ page }) => {
  await prepare(page, { width: 1280, height: 800 });
  expect(
    await page.evaluate(() => {
      const event = window.homeEventRuntime.randomEventDefinitions.find(
        (e) => e.id === "earthquake",
      );
      const result = [event.canTrigger()];
      document.body.classList.add("is-admin-vfx-off");
      result.push(event.canTrigger());
      document.body.classList.remove("is-admin-vfx-off");
      window.homeWindows.setWindowOpen("snake", true);
      result.push(event.canTrigger());
      window.homeWindows.closeAppWindow("snake");
      window.homeEventRuntime.randomEventDefinitions.push({
        id: "lock",
        isGameplayLocked: () => true,
      });
      result.push(event.canTrigger());
      window.homeEventRuntime.randomEventDefinitions.pop();
      return result;
    }),
  ).toEqual([true, false, false, false]);
});

test("failed event script load is silent, invisible and retryable", async ({
  page,
  diagnostics,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.route("**/scripts/home/events/earthquake.js?*", (route) => route.abort("failed"));
  await trigger(page);
  // The script is "idle" before its load starts as well as after it fails, so
  // wait for the failure itself to reach the runner on both channels.
  await expect
    .poll(() => [diagnostics.requestFailures.length, diagnostics.consoleErrors.length])
    .toEqual([1, 1]);
  await expect
    .poll(() => page.evaluate(() => window.homeResources.resourceState("earthquake")))
    .toBe("idle");
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["Failed to load resource: net::ERR_FAILED"],
    requestFailures: [/scripts\/home\/events\/earthquake\.js.*\(net::ERR_FAILED\)/],
  });
  await page.unroute("**/scripts/home/events/earthquake.js?*");
  await trigger(page);
  await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
  await page.evaluate(() => window.homeEventEarthquake.stop());
});

test("fallen icon retains hover, native tooltip and keyboard focus ring", async ({ page }) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.evaluate(() => {
    window.homeWindows.closeAppWindow("about");
    document.querySelector('.desktop-icon[data-app="paint"]').title = "Creative Work tooltip";
  });
  await start(page, "paint");
  await page.waitForFunction(atRest);
  await pauseClockSoon(page);
  const icon = page.locator('.desktop-icon[data-app="paint"]');
  await icon.hover();
  expect(
    await icon.evaluate((node) => ({
      hover: node.matches(":hover"),
      outline: getComputedStyle(node).outlineStyle,
      title: node.title,
    })),
  ).toEqual({ hover: true, outline: "dotted", title: "Creative Work tooltip" });
  await page.mouse.move(1275, 5);
  await page.keyboard.press("Tab");
  await icon.focus();
  expect(
    await icon.evaluate((node) => ({
      focus: node.matches(":focus-visible"),
      outline: getComputedStyle(node).outlineStyle,
    })),
  ).toEqual({ focus: true, outline: "dotted" });
  await page.evaluate(() => window.homeEventEarthquake.stop());
});

/**
 * The most frames one run may show a falling icon wholly behind another
 * desktop icon. The cat's icon is drawn above the icon that falls past it in
 * its column and hides it for about a millisecond: one frame, in one run of
 * fifteen. An icon that stayed behind another would be out of reach.
 */
const BEHIND_ICON_FRAME_LIMIT = 3;

test("all fallen icons retain a hit target on every frame of the fall and carry", async ({
  page,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
  await start(page, "paint");
  await page.evaluate(() => {
    window.__hitSamples = { quake: 0, carry: 0, behindIcon: [], misses: [] };
    const points = [
      [0.5, 0.5],
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
      [0.8, 0.8],
    ];
    const sample = () => {
      const phase = document.querySelector(".earthquake-scene")?.dataset.phase;
      if (!phase) return;
      if (phase === "quake" || phase === "carry") {
        for (const node of document.querySelectorAll(".desktop-icon")) {
          if (!node.style.translate) continue;
          const r = node.getBoundingClientRect();
          const targets = points.map(([x, y]) =>
            document.elementFromPoint(r.left + r.width * x, r.top + r.height * y),
          );
          window.__hitSamples[phase]++;
          if (targets.some((target) => node.contains(target))) continue;
          // Behind another desktop icon the press opens that icon, which is
          // what the visitor sees on top. Anything else over it is a lost target.
          const behindIcon = targets.every((target) => target?.closest(".desktop-icon"));
          window.__hitSamples[behindIcon ? "behindIcon" : "misses"].push({
            app: node.dataset.app,
            phase,
          });
        }
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await expect(page.locator(".earthquake-scene")).toHaveCount(0, { timeout: 30000 });
  const samples = await page.evaluate(() => window.__hitSamples);
  expect(samples.quake).toBeGreaterThan(20);
  expect(samples.carry).toBeGreaterThan(20);
  expect(samples.misses).toEqual([]);
  expect(samples.behindIcon.length).toBeLessThanOrEqual(BEHIND_ICON_FRAME_LIMIT);
});

test("an icon falls only onto a clear spot below it; one with none keeps its slot", async ({
  page,
}) => {
  test.setTimeout(60000);
  await prepare(page, { width: 375, height: 812 });
  const before = await iconStyles(page);
  // The window hides the floor and every row beneath the fourth row of icons.
  expect(await coverDesktopFrom(page, 260)).toBe(true);
  await watchRun(page);
  // Solitaire sits in the bottom row, under the window: it has nowhere to fall.
  await start(page, "solitaire");
  await page.waitForFunction(
    () => document.querySelector(".earthquake-scene")?.dataset.phase === "rest",
  );
  const rest = await page.evaluate(() => {
    const cover = document.getElementById("about-window").getBoundingClientRect();
    return [...document.querySelectorAll(".desktop .desktop-icon")]
      .filter((node) => node.style.translate)
      .map((node) => {
        const box = node.getBoundingClientRect();
        return {
          app: node.dataset.app,
          dropped: Number.parseFloat(node.style.translate.split(" ")[1]) >= 12,
          reachable: node.contains(
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
          ),
          aboveWindow: box.bottom <= cover.top + 1,
        };
      });
  });
  const fell = rest.map((entry) => entry.app);
  const others = (styles) => styles.filter((entry) => !fell.includes(entry.app));
  expect({
    landed: rest.map(({ app, ...facts }) => facts),
    solitaireFell: fell.includes("solitaire"),
    untouched: others(await iconStyles(page)),
    rose: await page.evaluate(() => window.__run.rose),
  }).toEqual({
    landed: Array(3).fill({ dropped: true, reachable: true, aboveWindow: true }),
    solitaireFell: false,
    untouched: others(before),
    rose: {},
  });
  await expect(page.locator(".earthquake-scene")).toHaveCount(0, { timeout: 40000 });
  expect(await iconStyles(page)).toEqual(before);
  expect(await page.evaluate(() => window.__run.rose)).toEqual({});
});

test("a desktop with nowhere to land gets the tremor alone", async ({ page }) => {
  await prepare(page, { width: 375, height: 812 });
  const before = await iconStyles(page);
  expect(await coverDesktopFrom(page, 0)).toBe(true);
  await watchRun(page);
  await start(page);
  await page.waitForFunction(() => window.__run.frames > 0);
  await expect(page.locator(".earthquake-scene")).toHaveCount(0, { timeout: 15000 });
  const { frames, ...seen } = await page.evaluate(() => window.__run);
  expect(frames).toBeGreaterThan(20);
  expect(seen).toEqual({ phases: ["quake"], rose: {}, moved: [], cats: 0 });
  expect(await iconStyles(page)).toEqual(before);
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
});

test("queued click after a completed real fetch is applied exactly once", async ({ page }) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
  await start(page, true);
  await page.waitForFunction(() => document.querySelector('[data-bed-phase="carry"]'));
  await pauseClockSoon(page);
  await page.locator('.desktop-icon[data-app="neko"]').focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => window.__readNeko().state)).toBe("fetching");
  await page.clock.resume();
  await expect(page.locator(".earthquake-scene")).toHaveCount(0, { timeout: 30000 });
  expect(await page.evaluate(() => window.__readNeko().state)).toBe("chasing");
});

test("unexpected run error is reported after restoring the desktop", async ({
  page,
  diagnostics,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  await page.evaluate(() => window.homeResources.loadEarthquakeResources());
  const before = await iconStyles(page);
  await page.evaluate(() => {
    window.homeEventDisplacement = {
      createDisplace: () => {
        throw new Error("injected earthquake defect");
      },
    };
  });
  await trigger(page);
  await expect.poll(() => diagnostics.consoleErrors.length).toBe(1);
  consumeDiagnostics(diagnostics, {
    consoleErrors: [/\[Rohin OS\] Earthquake failed.*injected earthquake defect/s],
  });
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  expect(await iconStyles(page)).toEqual(before);
});

test("unexpected decorative work error is reported and cancels the run", async ({
  page,
  diagnostics,
}) => {
  await prepare(page, { width: 1280, height: 800 });
  const source = await readProductionScript(
    new URL("../../scripts/home/events/event-run.js", import.meta.url),
  );
  await page.route("**/scripts/home/events/event-run.js?*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: replaceOnce(
        source,
        'const grain = document.createElement("span");',
        'throw new Error("injected dust defect");\nconst grain = document.createElement("span");',
      ),
    }),
  );
  const before = await iconStyles(page);
  await trigger(page);
  await expect.poll(() => diagnostics.consoleErrors.length).toBe(1);
  consumeDiagnostics(diagnostics, {
    consoleErrors: [/\[Rohin OS\] Earthquake background work failed.*injected dust defect/s],
  });
  await expect(page.locator(".earthquake-layer")).toHaveCount(0);
  expect(await iconStyles(page)).toEqual(before);
});
