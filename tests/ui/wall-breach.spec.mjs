import { writeFile } from "node:fs/promises";
import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { consumeDiagnostics } from "./helpers/rendered-site.mjs";

const boot = async (page, width, height, motion) => {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: motion });
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.goto("/home.html");
  await page.waitForFunction(() => window.homeEventPrompts);
  await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
  await expect(page.locator("#about-window")).toBeHidden();
  // Count only callbacks registered by the production run and its lifetime helper.
  await page.evaluate(() => {
    const createElement = document.createElement.bind(document);
    window.__scoutCanvases = [];
    document.createElement = (...args) => {
      const element = createElement(...args);
      if (args[0] === "canvas") window.__scoutCanvases.push(element);
      return element;
    };
    const timers = new Set(),
      frames = new Set(),
      listeners = new Map();
    const owned = () => /\/events\/(?:prompts|event-run)\.js/.test(new Error().stack);
    const timeout = window.setTimeout.bind(window),
      clear = window.clearTimeout.bind(window);
    window.setTimeout = (callback, ms, ...args) => {
      const track = owned();
      let id;
      id = timeout(() => {
        timers.delete(id);
        callback(...args);
      }, ms);
      if (track) timers.add(id);
      return id;
    };
    window.clearTimeout = (id) => {
      timers.delete(id);
      return clear(id);
    };
    const raf = window.requestAnimationFrame.bind(window),
      cancel = window.cancelAnimationFrame.bind(window);
    // While `__sceneHeld` is set the run's own frame callbacks are parked: its
    // simulation stops and its canvas keeps the last drawing. A test that must
    // act on one moment of the scene holds it there, so the runner's pace
    // cannot let the moment pass.
    window.requestAnimationFrame = (callback) => {
      const track = owned();
      let id;
      const run = (time) => {
        if (track && !frames.has(id)) return;
        if (track && window.__sceneHeld) {
          raf(run);
          return;
        }
        frames.delete(id);
        callback(time);
      };
      id = raf(run);
      if (track) frames.add(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      frames.delete(id);
      return cancel(id);
    };
    const add = window.addEventListener,
      remove = window.removeEventListener;
    window.addEventListener = function (type, callback, options) {
      if (owned() && ["resize", "pagehide"].includes(type)) {
        if (!listeners.has(callback)) listeners.set(callback, new Set());
        listeners.get(callback).add(type);
      }
      return add.call(this, type, callback, options);
    };
    window.removeEventListener = function (type, callback, options) {
      listeners.get(callback)?.delete(type);
      if (listeners.get(callback)?.size === 0) listeners.delete(callback);
      return remove.call(this, type, callback, options);
    };
    window.__runPending = () =>
      timers.size +
      frames.size +
      [...listeners.values()].reduce((sum, types) => sum + types.size, 0);
  });
};
/** Starts a seeded run. `holdOnLanding` holds the scene on the frame Mikasa lands on the alert. */
const start = async (page, { holdOnLanding = false } = {}) => {
  await page.evaluate(() => window.homeResources.loadWallBreachResources());
  await page.evaluate((holdOnLanding) => {
    window.__frames = [];
    window.homeEventWallBreach.probe = (frame) => {
      window.__frames.push({ ...frame, now: performance.now() });
      if (!holdOnLanding || window.__heldAt !== undefined) return;
      if (!frame.actors.some((a) => a.special === "lookout" && a.surface === "window")) return;
      window.__heldAt = window.__frames.length - 1;
      window.__sceneHeld = true;
    };
    window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
  }, holdOnLanding);
};
/** Holds a reduced-motion run on its tableau once that has faded in. Call before the run starts. */
const holdTableau = (page) =>
  page.evaluate(() => {
    const watch = () => {
      const canvas = document.querySelector(".wb-scouts-canvas");
      if (
        canvas &&
        getComputedStyle(canvas).opacity === "1" &&
        canvas.getAnimations().every((a) => a.playState === "finished")
      )
        window.__sceneHeld = true;
      else requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
const held = (page) => page.waitForFunction(() => window.__sceneHeld, null, { timeout: 16000 });
const release = (page) =>
  page.evaluate(() => {
    window.__sceneHeld = false;
  });
const cleaned = (page) =>
  page.evaluate(
    () =>
      !document.querySelector(".wb-scouts, .wall-breach-flash") &&
      !document.documentElement.classList.contains("is-wall-breach-shaking") &&
      window.__runPending() === 0,
  );
for (const [width, height, x, y] of [
  [375, 812, 18, 380],
  [768, 1024, 214, 486],
  [1280, 800, 470, 374],
  [1440, 900, 550, 424],
]) {
  for (const motion of ["no-preference", "reduce"]) {
    test(`${width} ${motion}: placement, tableau or flight, real click and cleanup`, async ({
      page,
    }, info) => {
      test.setTimeout(45000);
      await boot(page, width, height, motion);
      const initial = await scanForViolations(page, info, "initial");
      if (motion === "reduce") await holdTableau(page);
      await start(page, { holdOnLanding: motion === "no-preference" });
      const win = page.locator("#wall-breach-window");
      await expect(win).toBeVisible({ timeout: 9000 });
      await expect(win).not.toHaveClass(/is-opening/);
      expect(await win.boundingBox()).toMatchObject({ x, y, width: 340, height: 121 });
      await page.screenshot({ path: info.outputPath("opening.png") });
      const canvas = page.locator(".wb-scouts-canvas");
      await expect(canvas).toHaveAttribute("aria-hidden", "true");
      expect(await canvas.evaluate((n) => getComputedStyle(n).pointerEvents)).toBe("none");
      if (motion === "no-preference") {
        await page.waitForFunction(() => window.__frames.some((f) => f.round !== null));
        await page.screenshot({ path: info.outputPath("armin-flare.png") });
        // Mikasa stands about 2 s. The scene is held on her landing for the checks below.
        await held(page);
        await page.screenshot({ path: info.outputPath("mikasa.png") });
        const evidence = await page.evaluate(() => ({
          gas: new Set(window.__frames.flatMap((f) => Object.keys(f.gasBy))).size,
          flare: window.__frames.some((f) => f.round !== null && f.round < 0),
          modes: [...new Set(window.__frames.flatMap((f) => f.actors.map((a) => a.mode)))],
        }));
        expect(evidence.flare).toBe(true);
        expect(evidence.gas).toBeGreaterThan(7);
      } else {
        await held(page);
        await page.screenshot({ path: info.outputPath("tableau.png") });
      }
      expect(await scanForViolations(page, info, "scene")).toEqual(initial);
      if (motion === "no-preference" && (width === 375 || width === 1280))
        await writeFile(
          info.outputPath("timeline.json"),
          JSON.stringify(await page.evaluate(() => window.__frames)),
        );
      const button = page.locator("#wall-breach-suit-up");
      const box = await button.boundingBox();
      expect(
        await button.evaluate((n) => {
          const r = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      ).toBe(true);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await release(page);
      await expect(win).toBeHidden();
      await page.evaluate(() => window.__run);
      expect(await cleaned(page)).toBe(true);
      if (motion === "reduce") return;
      // Answered while she stood there, Mikasa hooks away at once. Left alone
      // she would have stayed for about 2 s.
      const exit = await page.evaluate(() => {
        const lookout = (frame) => frame.actors.find((a) => a.special === "lookout");
        const stood = window.__frames[window.__heldAt];
        const left = window.__frames.slice(window.__heldAt + 1).find((f) => !lookout(f).surface);
        return {
          after: left.t - stood.t,
          mode: lookout(left).mode,
          gone: lookout(window.__frames.at(-1)).mode,
        };
      });
      expect(exit.after).toBeLessThan(0.25);
      expect(["air", "rope"]).toContain(exit.mode);
      expect(exit.gone).toBe("gone");
    });
  }
}
// Seed 7, approved version B. Only the launches after the lookout speed up.
for (const [width, height, expected] of [
  [
    1280,
    800,
    { arminLand: 2.7167, fire: 2.8792, mikasaLand: 4.4708, mikasaLeave: 6.45, mikasaGone: 7.1375 },
  ],
  [
    375,
    812,
    {
      arminLand: 2.7167,
      fire: 2.8833,
      mikasaLand: 4.5333,
      mikasaLeave: 6.7875,
      mikasaGone: 7.3833,
    },
  ],
])
  test(`full real-time run ${width}: draft beats, gas and frame budget`, async ({ page }, info) => {
    test.setTimeout(45000);
    await boot(page, width, height, "no-preference");
    await start(page);
    await page.evaluate(() => window.__run);
    expect(await cleaned(page)).toBe(true);
    await writeFile(
      info.outputPath("timeline.json"),
      JSON.stringify(await page.evaluate(() => window.__frames)),
    );
    const result = await page.evaluate(() => {
      const frames = window.__frames;
      const gaps = frames
        .slice(1)
        .map((f, i) => f.now - frames[i].now)
        .sort((a, b) => a - b);
      const ids = [...new Set(frames.flatMap((f) => Object.keys(f.gasBy)))];
      return {
        ids,
        count: window.WallBreachScoutSim.schedule(innerWidth < 600).length,
        p50: gaps[Math.floor(gaps.length * 0.5)],
        p95: gaps[Math.floor(gaps.length * 0.95)],
        max: Math.max(...gaps),
        work: Math.max(...frames.map((f) => f.work)),
        workP50: frames.map((f) => f.work).sort((a, b) => a - b)[Math.floor(frames.length * 0.5)],
        last: frames.at(-1),
      };
    });
    expect(result.ids).toHaveLength(result.count);
    expect(await page.evaluate(() => window.WallBreachScoutSim.SPEED.base)).toBe(1.5);
    const beats = await page.evaluate(() => {
      const frames = window.__frames;
      const first = (predicate) => frames.find(predicate)?.t;
      let landed = false;
      const leave = frames.find((frame) => {
        const actor = frame.actors.find((a) => a.special === "lookout");
        if (actor.surface === "window") landed = true;
        return landed && !actor.surface;
      })?.t;
      return {
        arminLand: first((f) =>
          f.actors.some((a) => a.special === "flare" && a.surface === "window"),
        ),
        fire: first((f) => f.round !== null),
        mikasaLand: first((f) =>
          f.actors.some((a) => a.special === "lookout" && a.surface === "window"),
        ),
        mikasaLeave: leave,
        mikasaGone: first((f) =>
          f.actors.some((a) => a.special === "lookout" && a.mode === "gone"),
        ),
      };
    });
    // A beat is read from the first drawn frame that shows it. The simulation
    // steps a fixed 1/240 s, so its beats do not move; the frame that shows one
    // can trail it by a whole step of the run's clock, which is capped at 50 ms.
    for (const [beat, time] of Object.entries(expected))
      expect(
        Math.abs(beats[beat] - time),
        `${beat}: ${beats[beat]} vs draft ${time}`,
      ).toBeLessThanOrEqual(0.06);
    expect(result.count).toBe(width === 375 ? 14 : 16);
    expect(result.last.actors.at(-1).speed).toBe(width === 375 ? 2.85 : 3.05);
    expect(result.last.actors.every((a) => a.mode === "gone")).toBe(true);
    // The budget is the scene's own work in a frame. The gap between frames is
    // recorded below but not asserted: a loaded runner drops frames by itself.
    expect(result.workP50).toBeLessThan(8);
    await writeFile(info.outputPath("frame-times.json"), JSON.stringify(result, null, 2));
    await info.attach("frame-times", {
      body: JSON.stringify(result, null, 2),
      contentType: "application/json",
    });
  });
for (const motion of ["no-preference", "reduce"])
  for (const ending of ["resize", "pagehide", "stop", "replace", "reset", "effects"]) {
    test(`${motion}: ${ending} removes scene and drains the run without closing the alert`, async ({
      page,
    }, info) => {
      await boot(page, 1280, 800, motion);
      // The tableau shows for 3.5 s. Held, every ending lands on a scene that is still up.
      if (motion === "reduce") await holdTableau(page);
      await start(page);
      await expect(page.locator(".wb-scouts-canvas")).toBeVisible({ timeout: 9000 });
      if (motion === "reduce") await held(page);
      if (ending === "reset") {
        await page.evaluate(() => window.homeResources.loadAdminResources());
        await Promise.all([
          page.waitForNavigation(),
          page.evaluate(() => window.rohinAdminOrchestrator.resetScene()),
        ]);
        await page.waitForFunction(() => window.homeEventPrompts);
        expect(await page.locator(".wb-scouts, .wall-breach-flash").count()).toBe(0);
        return;
      }
      if (ending === "replace") {
        expect(
          await page.evaluate(async () => {
            const original = document.querySelector(".wb-scouts-canvas");
            await window.homeEventPrompts.runWallBreachSequence({ seed: 8 });
            return original.isConnected && document.querySelector(".wb-scouts-canvas") === original;
          }),
        ).toBe(true);
        await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
      } else if (ending === "resize") await page.setViewportSize({ width: 1100, height: 750 });
      else
        await page.evaluate((ending) => {
          if (ending === "stop") window.homeEventPrompts.stopWallBreach();
          else if (ending === "effects") document.body.classList.add("is-admin-vfx-off");
          else window.dispatchEvent(new Event(ending));
        }, ending);
      await release(page);
      await expect.poll(() => cleaned(page)).toBe(true);
      await expect(page.locator("#wall-breach-window")).toBeVisible();
      const box = await page.locator("#wall-breach-window").boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      const view = await page.evaluate(() => ({
        width: innerWidth,
        floor: document.querySelector(".taskbar").getBoundingClientRect().top,
      }));
      expect(box.x + box.width).toBeLessThanOrEqual(view.width);
      expect(box.y + box.height).toBeLessThanOrEqual(view.floor);
      if (ending === "resize")
        await page.screenshot({ path: info.outputPath("alert-after-resize.png") });
    });
  }

test("cold load is deferred; late art skips scene without delaying alert and retries", async ({
  page,
}) => {
  test.setTimeout(45000);
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/random-events/scouts/armin.png", async (route) => {
    await held;
    await route.continue();
  });
  const requests = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      path.startsWith("/assets/random-events/scouts/") ||
      /\/(?:scout-(?:art|sim|smoke)|wall-breach)\.(?:js|css)$/.test(path)
    )
      requests.push(request.url());
  });
  await boot(page, 1280, 800, "no-preference");
  expect(requests).toEqual([]);
  await page.evaluate(() => {
    window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
  });
  await expect(page.locator("#wall-breach-window")).toBeVisible({ timeout: 9000 });
  await page.evaluate(() => window.__run);
  expect(await page.locator(".wb-scouts-canvas").count()).toBe(0);
  release();
  await page.evaluate(() => window.homeResources.loadWallBreachResources());
  await page.locator("#wall-breach-suit-up").click();
  await expect(page.locator("#wall-breach-window")).toBeHidden();
  await start(page);
  await expect(page.locator(".wb-scouts-canvas")).toBeVisible({ timeout: 9000 });
  await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
  expect(await cleaned(page)).toBe(true);
});

for (const [width, height] of [
  [375, 812],
  [1280, 800],
])
  test(`drag persists after natural completion ${width}`, async ({ page }, info) => {
    test.setTimeout(40000);
    await boot(page, width, height, "no-preference");
    await start(page);
    await page.waitForFunction(
      () =>
        window.__frames.some((f) =>
          f.actors.some((a) => a.special === "lookout" && a.surface === "window"),
        ),
      null,
      { timeout: 16000 },
    );
    const win = page.locator("#wall-breach-window");
    const title = await win.locator(".title-bar").boundingBox();
    await page.mouse.move(title.x + 80, title.y + 10);
    await page.mouse.down();
    await page.mouse.move(title.x + 65, title.y + 50, { steps: 6 });
    await page.mouse.up();
    const moved = await win.boundingBox();
    const style = await win.getAttribute("style");
    await page.screenshot({ path: info.outputPath("after-drag.png") });
    await page.evaluate(() => window.__run);
    expect(await cleaned(page)).toBe(true);
    await expect(win).toBeVisible();
    expect(await win.boundingBox()).toEqual(moved);
    expect(await win.getAttribute("style")).toBe(style);
    await page.screenshot({ path: info.outputPath("after-completion.png") });
    const button = page.locator("#wall-breach-suit-up"),
      box = await button.boundingBox();
    expect(
      await button.evaluate((n) => {
        const r = n.getBoundingClientRect();
        return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    ).toBe(true);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(win).toBeHidden();
  });

for (const [width, height] of [
  [375, 812],
  [1280, 800],
])
  test(`delayed cold reduced tableau ${width}`, async ({ page }, info) => {
    await page.route(
      /\/(?:assets\/random-events\/scouts\/|scripts\/home\/events\/(?:scout-|wall-breach|event-run)|styles\/home\/wall-breach)/,
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.continue();
      },
    );
    await boot(page, width, height, "reduce");
    await holdTableau(page);
    // Isolate the scouts' slow requests from the common managed-window stylesheet.
    await page.evaluate(() => window.homeResources.loadRandomEventStyles());
    const early = await page.evaluate(async () => {
      window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return document.getElementById("wall-breach-window").getAttribute("aria-hidden") === "false";
    });
    expect(early).toBe(true);
    await expect(page.locator(".wb-scouts-canvas")).toBeVisible({ timeout: 6000 });
    await held(page);
    await page.screenshot({ path: info.outputPath("delayed-tableau.png") });
    expect(
      await page.evaluate(() =>
        window.__scoutCanvases.some((c) => c.width === 576 && c.height === 48),
      ),
    ).toBe(false);
    await release(page);
    await page.evaluate(() => window.__run);
    expect(await cleaned(page)).toBe(true);
    await expect(page.locator("#wall-breach-window")).toBeVisible();
  });

for (const ending of ["resize", "effects", "stop"])
  test(`opening interruption ${ending}`, async ({ page }) => {
    await boot(page, 1280, 800, "no-preference");
    await page.evaluate(() => window.homeResources.loadWallBreachResources());
    await page.evaluate((ending) => {
      window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
      if (ending === "resize") window.dispatchEvent(new Event("resize"));
      else if (ending === "effects") document.body.classList.add("is-admin-vfx-off");
      else window.homeEventPrompts.stopWallBreach();
    }, ending);
    await page.evaluate(() => window.__run);
    expect(await cleaned(page)).toBe(true);
    if (ending === "stop") await expect(page.locator("#wall-breach-window")).toBeHidden();
    else await expect(page.locator("#wall-breach-window")).toBeVisible();
  });

test("effects off before trigger still opens the alert", async ({ page }) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => {
    document.body.classList.add("is-admin-vfx-off");
    window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
  });
  await expect(page.locator("#wall-breach-window")).toBeVisible({ timeout: 9000 });
  await page.evaluate(() => window.__run);
  expect(await cleaned(page)).toBe(true);
});

test("Administrator Trigger Now starts the real scouts scene", async ({ page }) => {
  await page.addInitScript(() => {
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
        proof: `${"a".repeat(32)}.${"b".repeat(32)}`,
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      }),
    );
  });
  await boot(page, 1280, 800, "no-preference");
  await page.locator('.taskbar-icon[data-app="admin-controls"]').click();
  const admin = page.locator("#admin-controls-window");
  await expect(admin).toBeVisible();
  await expect(admin).not.toHaveClass(/is-opening/);
  await page.locator('[data-admin-tab="events"]').click();
  await page.locator("#admin-event-list").selectOption("wall-breach");
  await page.locator("#admin-trigger-now").click();
  await expect(page.locator(".wb-scouts-canvas")).toBeVisible({ timeout: 9000 });
  await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
  await expect.poll(() => cleaned(page)).toBe(true);
});

test("explicit reduced stop cancels a pending managed opening", async ({ page }) => {
  await page.route("**/styles/home/random-events.css?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  await boot(page, 1280, 800, "reduce");
  await page.evaluate(() => {
    window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
    window.homeEventPrompts.stopWallBreach();
  });
  await page.evaluate(() => window.homeResources.loadRandomEventStyles());
  await page.evaluate(() => window.__run);
  await expect(page.locator("#wall-breach-window")).toBeHidden();
  expect(await cleaned(page)).toBe(true);
});

for (const order of ["scouts-first", "earthquake-first"])
  test(`layer stacking is independent of stylesheet order: ${order}`, async ({ page }) => {
    await boot(page, 1280, 800, "reduce");
    if (order === "scouts-first") {
      await page.evaluate(() => window.homeResources.loadWallBreachResources());
      await page.evaluate(() => window.homeResources.loadEarthquakeResources());
    } else {
      await page.evaluate(() => window.homeResources.loadEarthquakeResources());
      await page.evaluate(() => window.homeResources.loadWallBreachResources());
    }
    await holdTableau(page);
    await start(page);
    await expect(page.locator(".wb-scouts")).toBeVisible();
    const state = await page.locator(".wb-scouts").evaluate((n) => {
      const s = getComputedStyle(n),
        r = n.getBoundingClientRect();
      return {
        position: s.position,
        z: s.zIndex,
        pointer: s.pointerEvents,
        overflow: s.overflow,
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
      };
    });
    expect(state).toEqual({
      position: "fixed",
      z: "9400",
      pointer: "none",
      overflow: "hidden",
      x: 0,
      y: 0,
      w: 1280,
      h: 800,
    });
    await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
    expect(await cleaned(page)).toBe(true);
  });

test("a failed scouts sheet skips decoration, keeps the alert and retries", async ({
  page,
  diagnostics,
}) => {
  test.setTimeout(40000);
  let attempts = 0;
  await page.route("**/assets/random-events/scouts/armin.png", async (route) => {
    attempts++;
    if (attempts === 1) await route.abort("failed");
    else await route.continue();
  });
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => {
    window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
  });
  await expect(page.locator("#wall-breach-window")).toBeVisible({ timeout: 9000 });
  await page.evaluate(() => window.__run);
  expect(await cleaned(page)).toBe(true);
  consumeDiagnostics(diagnostics, {
    consoleErrors: ["Failed to load resource: net::ERR_FAILED"],
    requestFailures: [/assets\/random-events\/scouts\/armin\.png.*\(net::ERR_FAILED\)/],
  });
  await page.locator("#wall-breach-suit-up").click();
  await expect(page.locator("#wall-breach-window")).toBeHidden();
  await start(page);
  await expect(page.locator(".wb-scouts-canvas")).toBeVisible({ timeout: 9000 });
  expect(attempts).toBe(2);
  await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
  expect(await cleaned(page)).toBe(true);
});

for (const [width, height] of [
  [375, 812],
  [1280, 800],
])
  test(`Mikasa leaves a too-high dragged alert ${width}`, async ({ page }, info) => {
    await boot(page, width, height, "no-preference");
    await start(page, { holdOnLanding: true });
    await held(page);
    const title = await page.locator("#wall-breach-window .title-bar").boundingBox();
    await page.mouse.move(title.x + 70, title.y + 10);
    await page.mouse.down();
    await page.mouse.move(title.x + 70, 20, { steps: 10 });
    await page.mouse.up();
    const departure = await page.evaluate(async () => {
      const drawn = window.__frames.length;
      window.__sceneHeld = false;
      await new Promise((resolve) => {
        const wait = () =>
          window.__frames.length >= drawn + 2 ? resolve() : requestAnimationFrame(wait);
        wait();
      });
      const actor = window.__frames.at(-1).actors.find((a) => a.special === "lookout");
      return { surface: actor.surface, mode: actor.mode, onWindow: actor.wire?.onWindow ?? false };
    });
    expect(departure.surface).toBeNull();
    expect(["air", "rope"]).toContain(departure.mode);
    expect(departure.onWindow).toBe(false);
    await expect(page.locator("#wall-breach-window")).toBeVisible();
    expect((await page.locator("#wall-breach-window").boundingBox()).y).toBeLessThan(40);
    await page.screenshot({ path: info.outputPath("too-high-exit.png") });
    await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
    expect(await cleaned(page)).toBe(true);
  });

for (const initial of ["no-preference", "reduce"])
  test(`motion changes during loading preserve the run mode: ${initial}`, async ({ page }) => {
    await page.route("**/styles/home/wall-breach.css?*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    await boot(page, 1280, 800, initial);
    if (initial === "reduce") await holdTableau(page);
    await page.evaluate(() => {
      window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
    });
    await page.emulateMedia({ reducedMotion: initial === "reduce" ? "no-preference" : "reduce" });
    await expect(page.locator("#wall-breach-window")).toBeVisible({ timeout: 9000 });
    await expect(page.locator(".wb-scouts")).toHaveAttribute(
      "data-phase",
      initial === "reduce" ? "tableau" : "scouts",
      { timeout: 9000 },
    );
    await page.evaluate(() => window.homeEventPrompts.stopWallBreach());
    expect(await cleaned(page)).toBe(true);
  });

test("a late common stylesheet keeps its accepted alert opening after the scene deadline", async ({
  page,
}) => {
  await page.route("**/styles/home/random-events.css?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6000));
    await route.continue();
  });
  await boot(page, 1280, 800, "reduce");
  await page.evaluate(() => {
    window.__run = window.homeEventPrompts.runWallBreachSequence({ seed: 7 });
  });
  await page.evaluate(() => window.__run);
  expect(await cleaned(page)).toBe(true);
  await expect(page.locator("#wall-breach-window")).toBeVisible({ timeout: 3000 });
  await expect(page.locator(".wb-scouts-canvas")).toHaveCount(0);
});
