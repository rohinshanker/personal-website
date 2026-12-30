import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { replaceOnce, routeHomeScript } from "./helpers/home-script-routes.mjs";
import { advanceOnettUntil, freezeOnettClock, installOnettBreak } from "./helpers/onett-review.mjs";
import { consumeDiagnostics, installGameStatsBackend } from "./helpers/rendered-site.mjs";
import { issuedDescriptor } from "./helpers/verified-game-session.mjs";

test.beforeEach(async ({ page }) => installOnettBreak(page));

const boot = async (page, width, height, reducedMotion) => {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion });
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.goto("/home.html");
  await page.waitForFunction(() => Boolean(window.homeEventPrompts));
  await page.evaluate(() => window.homeWindows.closeAppWindow("about"));
  await expect(page.locator("#about-window")).toBeHidden();
};
const start = async (page, from) => {
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await page.evaluate((from) => {
    window.__onettRun = window.homeEventOnettCar.run({ from }).catch((error) => {
      if (!window.homeEventOnettCar.isStopError(error)) throw error;
    });
  }, from);
};

/**
 * Starts the event under a held page clock and steps it to the two seconds the
 * car rests for. Waiting for that moment in real time loses it on a slow
 * machine: the warning and the pass before it can take longer than the wait.
 */
const startAndRest = async (page, from) => {
  await start(page, from);
  await advanceOnettUntil(
    page,
    () => document.querySelector(".oc-scene")?.dataset.phase === "rest",
  );
};
for (const [width, height] of [
  [375, 812],
  [768, 1024],
  [1280, 800],
  [1440, 900],
]) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    test(`${width} ${reducedMotion}: both sides restore real elements`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(100000);
      await boot(page, width, height, reducedMotion);
      await page.evaluate(() => window.homeResources.loadOnettCarResources());
      await freezeOnettClock(page);
      const before = await page
        .locator(".desktop .desktop-icon")
        .evaluateAll((nodes) => nodes.map((n) => [n.dataset.app, n.getAttribute("style")]));
      for (const from of ["left", "right"]) {
        await start(page, from);
        await advanceOnettUntil(
          page,
          () => document.querySelector(".oc-scene")?.dataset.phase === "warning",
        );
        expect(await page.evaluate(() => window.homeEventPrompts.canStartEarthquake())).toBe(false);
        if (from === "left") await page.screenshot({ path: testInfo.outputPath("warning.png") });
        if (reducedMotion === "no-preference") {
          await advanceOnettUntil(page, () => {
            const r = document.querySelector(".oc-van")?.getBoundingClientRect();
            return r && Math.abs(r.x + r.width / 2 - innerWidth / 2) < 100;
          });
          if (from === "left") await page.screenshot({ path: testInfo.outputPath("pass.png") });
        }
        await advanceOnettUntil(
          page,
          () => document.querySelector(".oc-scene")?.dataset.phase === "rest",
        );
        if (from === "left") await page.screenshot({ path: testInfo.outputPath("rest.png") });
        const displaced = await page.evaluate(() =>
          [...document.querySelectorAll(".desktop .desktop-icon")]
            .filter((n) => n.style.translate && n.style.translate !== "0px 0px")
            .map((n) => {
              const r = n.getBoundingClientRect();
              return {
                app: n.dataset.app,
                x: r.x + r.width / 2,
                y: r.y + r.height / 2,
                bottom: r.bottom,
                hit: n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
              };
            }),
        );
        expect(displaced.length).toBeGreaterThan(0);
        expect(displaced.every((n) => n.bottom < height - 25)).toBe(true);
        const reachable = displaced.find((n) => n.hit);
        expect(reachable).toBeTruthy();
        await page.mouse.move(reachable.x, reachable.y);
        if (from === "left") {
          await page.mouse.click(reachable.x, reachable.y);
          const opened = await page.evaluate((app) => {
            const win = window.homeWindows.getAppWindow(app);
            return !win || window.homeWindows.isWindowVisible(win);
          }, reachable.app);
          expect(opened).toBe(true);
          await page.evaluate((app) => window.homeWindows.closeAppWindow(app), reachable.app);
        }

        if (from === "left") {
          await page.locator(`.desktop-icon[data-app="${reachable.app}"]`).focus();
          await expect(page.locator(`.desktop-icon[data-app="${reachable.app}"]`)).toBeFocused();
        }
        if (reducedMotion === "no-preference") {
          await advanceOnettUntil(
            page,
            () => document.querySelector(".oc-scene")?.dataset.phase === "repair",
          );
          await advanceOnettUntil(page, () =>
            [...document.querySelectorAll(".desktop .desktop-icon")].some((el) =>
              [7, 11].includes(Math.abs(Number.parseFloat(el.style.rotate))),
            ),
          );
          if (from === "left") await page.screenshot({ path: testInfo.outputPath("carry.png") });
        }
        await advanceOnettUntil(page, () => !document.querySelector(".oc-scene"));
        expect(
          await page
            .locator(".desktop .desktop-icon")
            .evaluateAll((nodes) => nodes.map((n) => [n.dataset.app, n.getAttribute("style")])),
        ).toEqual(before);
        await expect(
          page.locator("[data-event-spacer], [data-onett-sound], .earthquake-layer"),
        ).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
}
test("first-use resources retry, stop and effects-off clean up", async ({
  page,
  diagnostics,
}, testInfo) => {
  await boot(page, 1280, 800, "no-preference");
  expect(await page.evaluate(() => Boolean(window.homeEventOnettCar))).toBe(false);
  await page.route("**/warning-arrow.svg", (route) => route.abort());
  expect(
    await page.evaluate(() =>
      window.homeResources.loadOnettCarResources().then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false);
  await expect(page.locator(".oc-scene")).toHaveCount(0);
  consumeDiagnostics(diagnostics, {
    requestFailures: [/warning-arrow\.svg.*\(net::ERR_FAILED\)/],
    consoleErrors: ["Failed to load resource: net::ERR_FAILED"],
  });
  await page.unroute("**/warning-arrow.svg");
  await start(page, "right");
  await expect(page.locator(".oc-scene")).toHaveAttribute("data-phase", "warning");
  expect(await scanForViolations(page, testInfo, "warning")).toEqual([]);
  await page.evaluate(() => document.body.classList.add("is-admin-vfx-off"));
  await expect(page.locator(".oc-scene")).toHaveCount(0);
  await page.evaluate(() => document.body.classList.remove("is-admin-vfx-off"));
  await start(page, "left");
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator(".oc-scene")).toHaveCount(0);
  await start(page, "left");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(
    page.locator(".earthquake-layer, [data-event-spacer], [data-onett-sound]"),
  ).toHaveCount(0);
});

for (const [game, width] of [
  ["minesweeper", 375],
  ["minesweeper", 1280],
  ["solitaire", 1280],
]) {
  test(`${game} ${width} stays playable and fixed through warning, pass and repair`, async ({
    page,
  }, info) => {
    // Solitaire has no displayed stopwatch: its issued session owns elapsed time.
    let solClock;
    if (game === "solitaire") {
      const apiBaseUrl = `${info.project.use.baseURL}/__onett-stats`;
      const descriptor = issuedDescriptor("solitaire", { variant: "klondike-draw-one" }, 0);
      solClock = { phase: "ready", started: 0, operations: [] };
      await installGameStatsBackend(page, { apiBaseUrl });
      await page.route(`${apiBaseUrl}/**`, async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/sessions")) {
          await route.fulfill({
            json: { ...descriptor, config: route.request().postDataJSON().config },
          });
        } else if (path.endsWith("/timing")) {
          const body = route.request().postDataJSON();
          solClock.operations.push(body.operation);
          solClock.phase = body.operation === "resume" ? "running" : "paused";
          if (!solClock.started) solClock.started = Date.now();
          await route.fulfill({
            json: {
              ok: true,
              timing: {
                revision: body.expectedRevision + 1,
                phase: solClock.phase,
                elapsedMs: Date.now() - solClock.started,
              },
            },
          });
        } else await route.fulfill({ json: {} });
      });
      await routeHomeScript(page, "solitaire", (source) =>
        replaceOnce(
          source,
          'const solStats = createGameStatsHooks("solitaire", solState);',
          'const solStats = createGameStatsHooks("solitaire", solState);\nwindow.__pauseSolTiming = () => solStats.pauseGame();',
        ),
      );
    }
    await boot(page, width, width === 375 ? 812 : 800, "no-preference");
    await page.evaluate((game) => window.homeWindows.setWindowOpen(game, true), game);
    const win = page.locator(`[data-app-window="${game}"]`);
    await expect(win).toBeVisible();
    await win.evaluate(async (el, width) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
      Object.assign(el.style, {
        left: width === 375 ? "10px" : "420px",
        top: "420px",
        translate: "none",
      });
    }, width);
    if (game === "minesweeper") await page.locator(".ms-cell").first().click();
    else await page.locator("#sol-stock").click();
    if (solClock) await expect.poll(() => solClock.phase).toBe("running");
    const original = await win.boundingBox();
    const clockBefore = game === "minesweeper" ? await page.locator("#ms-time").innerHTML() : null;
    await start(page, "left");
    for (const phase of ["warning", "pass", "repair"]) {
      await page.waitForFunction(
        (phase) => document.querySelector(".oc-scene")?.dataset.phase === phase,
        phase,
      );
      expect(await win.boundingBox()).toEqual(original);
      expect(
        await page.locator(".oc-scene").evaluate((el) => getComputedStyle(el).clipPath),
      ).toContain("evenodd");
      const target =
        game === "solitaire"
          ? page.locator("#sol-stock")
          : page.locator(".ms-cell:not(.is-revealed)").first();
      const point = await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        return { x, y, hit: el.contains(document.elementFromPoint(x, y)) };
      });
      expect(point.hit).toBe(true);
      const beforeMove =
        game === "solitaire"
          ? await page.evaluate(() => window.homeSolitaire.solState.moves)
          : await target.getAttribute("class");
      await page.mouse.click(point.x, point.y, {
        button: game === "minesweeper" ? "right" : "left",
      });
      if (game === "solitaire")
        expect(await page.evaluate(() => window.homeSolitaire.solState.moves)).toBeGreaterThan(
          beforeMove,
        );
      else expect(await target.getAttribute("class")).not.toBe(beforeMove);
      expect(await win.evaluate((el) => window.homeWindows.getActiveWindow() === el)).toBe(true);
      if (solClock) {
        expect(solClock.phase).toBe("running");
        expect(solClock.operations).toEqual(["resume"]);
        if (phase === "repair") expect(Date.now() - solClock.started).toBeGreaterThan(1000);
      }
      if (phase === "pass") await page.screenshot({ path: info.outputPath("protected-game.png") });
    }
    if (game === "minesweeper")
      expect(await page.locator("#ms-time").innerHTML()).not.toBe(clockBefore);
    await page.evaluate(() => window.homeEventOnettCar.stop());
    expect(await win.boundingBox()).toEqual(original);
  });
}

test("real taskbar button remains in its DOM slot and opens its app after landing", async ({
  page,
}) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeWindows.setWindowOpen("about", true));
  await page.locator("#about-window").evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await freezeOnettClock(page);
  await startAndRest(page, "right");
  const button = page.locator('.taskbar-apps .taskbar-icon[data-app="about"]');
  await expect(page.locator("[data-event-spacer]")).toHaveCount(1);
  const point = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: r.x + r.width / 2,
      y: r.y + r.height / 2,
      hit: el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
      parent: el.parentElement.className,
    };
  });
  expect(point.hit).toBe(true);
  expect(point.parent).toContain("taskbar-apps");
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#about-window")).toBeHidden();
  await page.evaluate(() => window.homeEventOnettCar.stop());
  await expect(page.locator("[data-event-spacer]")).toHaveCount(0);
});

for (const game of ["snake", "sudoku"]) {
  test(`${game} pause stays protected while controls accept input`, async ({ page }, info) => {
    await boot(page, 1280, 800, "no-preference");
    await page.evaluate((game) => window.homeWindows.setWindowOpen(game, true), game);
    const win = page.locator(`[data-app-window="${game}"]`);
    await expect(win).toBeVisible();
    await win.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
      Object.assign(el.style, { left: "360px", top: "300px", translate: "none" });
    });
    if (game === "sudoku") {
      await expect(page.locator("#sudoku-play")).toBeEnabled({ timeout: 20000 });
      await page.locator("#sudoku-play").click();
      await expect(page.locator(".sudoku-cell")).toHaveCount(81);
      await page.locator("#sudoku-pause").click();
    } else {
      await page.waitForFunction(() => !window.homeSnake.snakeState.loading);
      await page.locator("#snake-start").click();
      await page.waitForFunction(() => window.homeSnake.snakeState.hasStarted);
      await page.evaluate(() => window.homeSnake.pauseSnakeGame());
    }
    await page.evaluate(() => window.homeResources.loadOnettCarResources());
    await freezeOnettClock(page);
    const original = await win.boundingBox();
    await start(page, "left");
    for (const phase of ["warning", "pass", "repair"]) {
      await advanceOnettUntil(
        page,
        (phase) => document.querySelector(".oc-scene")?.dataset.phase === phase,
        phase,
      );
      await page.clock.fastForward(32);
      expect(await win.boundingBox()).toEqual(original);
      expect(
        await page.locator(".oc-scene").evaluate((el) => getComputedStyle(el).clipPath),
      ).toContain("evenodd");
      if (game === "sudoku") {
        if (phase === "warning") {
          await page.locator("#sudoku-resume").click();
          const cell = page.locator(".sudoku-cell:not(.is-given)").first();
          const index = Number(await cell.getAttribute("data-sudoku-index"));
          const digit = await page.evaluate(
            (index) => String(window.homeSudoku.sudokuState.solution[index]),
            index,
          );
          await cell.click();
          await page.keyboard.press(digit);
          expect(
            await page.evaluate(
              (index) => String(window.homeSudoku.sudokuState.values[index]),
              index,
            ),
          ).toBe(digit);
        }
        if (phase === "repair")
          expect(await page.locator("#sudoku-time").textContent()).toMatch(/00:0[1-9]/);
      } else {
        await page.locator("#snake-canvas").focus();
        if (phase === "pass") {
          await page.keyboard.press(" ");
          await advanceOnettUntil(page, () => window.homeSnake.snakeState.running);
          const head = await page.evaluate(() => ({ ...window.homeSnake.snakeState.snake[0] }));
          await page.keyboard.press("ArrowUp");
          await page.waitForFunction(() => window.homeSnake.snakeState.nextDirection === "up");
          await advanceOnettUntil(
            page,
            (head) => window.homeSnake.snakeState.snake[0].y < head.y,
            head,
            3000,
          );
          await page.keyboard.press(" ");
          expect(await page.evaluate(() => window.homeSnake.snakeState.running)).toBe(false);
        }
        await expect(page.locator("#snake-canvas")).toBeFocused();
      }
      if (phase === "pass") await page.screenshot({ path: info.outputPath("protected-game.png") });
    }
    await page.evaluate(() => window.homeEventOnettCar.stop());
  });
}

test("sound is once per run, stop rewinds, mute and rejected playback never delay the event", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__sound = [];
    HTMLMediaElement.prototype.play = function () {
      window.__sound.push({ src: this.src, muted: this.muted });
      return Promise.reject(new Error("intentional refusal"));
    };
  });
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await freezeOnettClock(page);
  await startAndRest(page, "left");
  expect(
    await page.evaluate(() =>
      window.__sound.filter((s) => s.src.includes("/onett/")).map((s) => s.src.split("/").at(-1)),
    ),
  ).toEqual(["horn.wav", "engine.mp3"]);
  await page.evaluate(() => window.homeEventOnettCar.stop());
  expect(
    await page.evaluate(() =>
      ["horn.wav", "engine.mp3"].every((f) => {
        const a = window.homeResources.getOnettAudio(f);
        return a.paused && a.currentTime === 0;
      }),
    ),
  ).toBe(true);
  await page.evaluate(() => document.body.classList.add("is-admin-audio-off"));
  await startAndRest(page, "right");
  expect(
    await page.evaluate(() => window.__sound.filter((s) => s.src.includes("/onett/")).length),
  ).toBe(2);
  await page.evaluate(() => {
    window.homeEventOnettCar.stop();
    document.body.classList.remove("is-admin-audio-off");
    for (const file of ["horn.wav", "engine.mp3"])
      window.homeResources.getOnettAudio(file).muted = true;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startAndRest(page, "left");
  const muted = await page.evaluate(() =>
    window.__sound.filter((s) => s.src.includes("/onett/")).slice(2),
  );
  expect(muted.length).toBe(2);
  expect(muted.every((s) => s.muted)).toBe(true);
  await page.evaluate(() => window.homeEventOnettCar.stop());
});

for (const chasing of [false, true]) {
  test(`Home Neko completes its bed fetch (${chasing ? "chasing" : "asleep"})`, async ({
    page,
  }, info) => {
    test.setTimeout(60000);
    await routeHomeScript(page, "neko", (source) =>
      replaceOnce(
        source,
        "window.homeNeko = Object.freeze({",
        "window.__readNekoState = () => nekoState;\nwindow.homeNeko = Object.freeze({",
      ),
    );
    await boot(page, 1366, 650, "no-preference");
    await page.evaluate(() => window.homeResources.loadOnettCarResources());
    await freezeOnettClock(page);
    const bed = page.locator('.desktop-icon[data-app="neko"]');
    if (chasing) {
      await bed.click();
      await page.mouse.move(1000, 150);
      await advanceOnettUntil(
        page,
        () =>
          window.__readNekoState() === "chasing" &&
          (() => {
            const c = document.querySelector(".desktop-neko-cat")?.getBoundingClientRect(),
              b = document.querySelector('.desktop-icon[data-app="neko"]').getBoundingClientRect();
            return c && Math.hypot(c.x - b.x, c.y - b.y) > 200;
          })(),
      );
    }
    const before = await bed.evaluate((el) => ({
      style: el.getAttribute("style"),
      rect: [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight],
    }));
    await start(page, "left");
    await expect(page.locator(".oc-scene")).toHaveAttribute("data-hits", /icon:neko/);
    await advanceOnettUntil(page, () => document.querySelector('[data-bed-phase="carry"]'));
    await page.screenshot({ path: info.outputPath("bed-carry.png") });
    await advanceOnettUntil(page, () => !document.querySelector(".oc-scene"));
    await advanceOnettUntil(
      page,
      (expected) => window.__readNekoState() === expected,
      chasing ? "chasing" : "sleeping",
    );
    expect(
      await bed.evaluate((el) => ({
        style: el.getAttribute("style"),
        rect: [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight],
      })),
    ).toEqual(before);
    await expect(
      page.locator("[data-bed-phase],.earthquake-layer,[data-event-spacer]"),
    ).toHaveCount(0);
  });
}

test("a real pointer can activate flying and carried desktop loads", async ({ page }) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await freezeOnettClock(page);
  await page.evaluate(() => {
    window.__loadClicks = [];
    for (const el of document.querySelectorAll(".desktop .desktop-icon"))
      el.addEventListener("click", () =>
        window.__loadClicks.push({
          app: el.dataset.app,
          phase: document.querySelector(".oc-scene")?.dataset.phase,
        }),
      );
  });
  await start(page, "left");
  for (const phase of ["pass", "repair"]) {
    await advanceOnettUntil(
      page,
      (phase) => {
        if (document.querySelector(".oc-scene")?.dataset.phase !== phase) return false;
        return [...document.querySelectorAll(".desktop .desktop-icon")].some((el) => {
          if (!el.style.translate || el.style.translate === "0px 0px") return false;
          if (phase === "repair" && ![7, 11].includes(Math.abs(Number.parseFloat(el.style.rotate))))
            return false;
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
      },
      phase,
    );
    const point = await page.evaluate((phase) => {
      for (const el of document.querySelectorAll(".desktop .desktop-icon")) {
        if (!el.style.translate || el.style.translate === "0px 0px") continue;
        if (phase === "repair" && ![7, 11].includes(Math.abs(Number.parseFloat(el.style.rotate))))
          continue;
        const r = el.getBoundingClientRect(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        if (el.contains(document.elementFromPoint(x, y))) return { x, y, app: el.dataset.app };
      }
    }, phase);
    expect(point).toBeTruthy();
    await page.mouse.click(point.x, point.y);
    expect(await page.evaluate(() => window.__loadClicks.at(-1).app)).toBe(point.app);
    await page.evaluate((app) => window.homeWindows.closeAppWindow(app), point.app);
  }
  await page.evaluate(() => window.homeEventOnettCar.stop());
});

// Same whole-document boundary as the draft harness, with only Home's breathing
// sprite source excluded because neko.js changes it independently of events.
const snapshotHome = (page) =>
  page.evaluate(() => {
    const rows = [];
    const walk = (node, path) => {
      const attributes = [...node.attributes]
        .filter(({ name }) => !(node.matches("[data-neko-sleeping-cat]") && name === "src"))
        .map((a) => `${a.name}=${a.value}`)
        .sort()
        .join(" | ");
      rows.push(`${path} <${node.tagName.toLowerCase()}> ${attributes}`);
      [...node.children].forEach((child, index) => {
        walk(child, `${path}/${index}`);
      });
    };
    walk(document.documentElement, "");
    rows.push(`animations=${document.getAnimations().length}`);
    return rows;
  });
const diffHomeSnapshots = (before, after) => ({
  removed: before.filter((row) => !new Set(after).has(row)),
  added: after.filter((row) => !new Set(before).has(row)),
});
for (const motion of ["no-preference", "reduce"]) {
  test(`whole Home restores after interruption in ${motion}`, async ({ page }) => {
    test.setTimeout(60000);
    await boot(page, 1280, 800, motion);
    await page.evaluate(() => window.homeResources.loadOnettCarResources());
    await page.mouse.move(0, 0);
    const before = await snapshotHome(page);
    for (const phase of motion === "reduce"
      ? ["warning", "rest", "repair"]
      : ["warning", "pass", "rest", "repair"]) {
      await start(page, "left");
      await page.waitForFunction(
        (phase) => document.querySelector(".oc-scene")?.dataset.phase === phase,
        phase,
      );
      await page.evaluate(() => window.homeEventOnettCar.stop());
      expect(diffHomeSnapshots(before, await snapshotHome(page))).toEqual({
        removed: [],
        added: [],
      });
    }
    await start(page, "left");
    await start(page, "right");
    await page.evaluate(() => window.homeEventOnettCar.stop());
    expect(diffHomeSnapshots(before, await snapshotHome(page))).toEqual({ removed: [], added: [] });
  });
}

test("the repair cat claws toward a shoved window and stop restores it", async ({ page }, info) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeWindows.setWindowOpen("about", true));
  const win = page.locator("#about-window");
  await win.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    Object.assign(el.style, {
      left: "400px",
      top: "450px",
      width: "400px",
      height: "220px",
      maxHeight: "none",
      overflow: "hidden",
      translate: "none",
    });
  });
  const original = await win.getAttribute("style");
  await start(page, "left");
  const pose = await page.waitForFunction(() => {
    const cat = [...document.querySelectorAll(".earthquake-crew-cat")].find((el) =>
      /^leftclaw/.test(el.dataset.sprite),
    );
    if (!cat) return false;
    const c = cat.getBoundingClientRect(),
      w = document.querySelector("#about-window").getBoundingClientRect();
    return {
      sprite: cat.dataset.sprite,
      dx: w.x + w.width / 2 - c.x - c.width / 2,
      dy: w.y + w.height / 2 - c.y - c.height / 2,
      left: w.left,
    };
  });
  const point = await pose.jsonValue();
  expect(point.dx).toBeLessThan(0);
  expect(Math.abs(point.dx)).toBeGreaterThan(Math.abs(point.dy));
  expect(point.left).toBe(452);
  await page.screenshot({ path: info.outputPath("window-repair.png") });
  await page.evaluate(() => window.homeEventOnettCar.stop());
  expect(await win.getAttribute("style")).toBe(original);
});

const triggerDefinition = (page, id) =>
  page.evaluate(
    (id) => window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === id).run(),
    id,
  );

test("a same-turn take and release restores absent, empty and populated style attributes", async ({
  page,
}) => {
  await boot(page, 1280, 800, "reduce");
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  const result = await page.evaluate(() => {
    const cleanups = [];
    const kit = {
      isStopped: () => false,
      onCleanup: (fn) => cleanups.push(fn),
      listen: (node, type, fn, opts) => {
        node.addEventListener(type, fn, opts);
        cleanups.push(() => node.removeEventListener(type, fn, opts));
      },
    };
    const displace = window.homeEventDisplacement.createDisplace(kit, { car: true });
    const icons = [...document.querySelectorAll(".desktop .desktop-icon")].slice(0, 3);
    icons[0].removeAttribute("style");
    icons[1].setAttribute("style", "");
    icons[2].setAttribute("style", "color: red !important;");
    const before = icons.map((n) => n.getAttribute("style"));
    const after = icons.map((node) => {
      const h = displace.take(node);
      h.release();
      return { has: node.hasAttribute("style"), style: node.getAttribute("style") };
    });
    for (const fn of cleanups.reverse()) fn();
    return { before, after };
  });
  expect(result.after).toEqual([
    { has: false, style: null },
    { has: true, style: "" },
    { has: true, style: result.before[2] },
  ]);
});

for (const outcome of ["stalled", "404"]) {
  test(`audio ${outcome} cannot gate completion or earthquake and failed audio retries`, async ({
    page,
    diagnostics,
  }) => {
    test.setTimeout(45000);
    const held = [],
      requests = [];
    page.on("request", (r) => requests.push(r.url()));
    await page.addInitScript(() => {
      window.__unhandled = [];
      window.addEventListener("unhandledrejection", (e) =>
        window.__unhandled.push(String(e.reason)),
      );
    });
    await page.route("**/assets/random-events/onett/*", (route) => {
      if (!/\.(mp3|wav)$/.test(route.request().url())) return route.continue();
      if (outcome === "stalled") {
        held.push(route);
        return;
      }
      return route.fulfill({ status: 404, body: "missing" });
    });
    await boot(page, 1280, 800, "reduce");
    expect(
      requests.filter((url) =>
        /\/assets\/random-events\/onett\/|\/events\/(onett-car|event-run|carrying-crew|displacement)\.js|\/styles\/home\/onett-car\.css/.test(
          new URL(url).pathname,
        ),
      ),
    ).toEqual([]);
    await triggerDefinition(page, "onett-car");
    await expect(page.locator(".oc-scene")).toHaveAttribute("data-phase", "warning", {
      timeout: 5000,
    });
    await expect(page.locator(".oc-scene")).toHaveCount(0, { timeout: 20000 });
    expect(await page.evaluate(() => window.homeEventPrompts.canStartEarthquake())).toBe(true);
    await triggerDefinition(page, "earthquake");
    await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
    await page.evaluate(() => window.homeEventEarthquake.stop());
    if (outcome === "404") {
      await page.waitForFunction(() =>
        ["engine.mp3", "horn.wav"].every((f) => window.homeResources.getOnettAudio(f)?.error),
      );
      await triggerDefinition(page, "onett-car");
      await expect(page.locator(".oc-scene")).toHaveAttribute("data-phase", "warning");
      await page.waitForFunction(() =>
        ["engine.mp3", "horn.wav"].every((f) => window.homeResources.getOnettAudio(f)?.error),
      );
      await page.evaluate(() => window.homeEventOnettCar.stop());
      for (const file of ["horn.wav", "engine.mp3"])
        expect(requests.filter((url) => url.endsWith(`/onett/${file}`))).toHaveLength(2);
      consumeDiagnostics(diagnostics, {
        errorResponses: requests
          .filter((url) => /\/onett\/(horn\.wav|engine\.mp3)$/.test(url))
          .map((url) => `404 ${url}`),
        consoleErrors: Array(4).fill(
          "Failed to load resource: the server responded with a status of 404 (Not Found)",
        ),
      });
    } else {
      for (const route of held) await route.continue();
    }
    expect(await page.evaluate(() => window.__unhandled)).toEqual([]);
    const origin = new URL(page.url()).origin;
    expect(requests.every((url) => url.startsWith(origin) || url.startsWith("data:"))).toBe(true);
  });
}

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`${reducedMotion}: native playing audio stops and rewinds; browser arrow onsets are bounded`, async ({
    page,
  }) => {
    await boot(page, 1280, 800, reducedMotion);
    await page.mouse.click(3, 3);
    await page.evaluate(() => window.homeResources.loadOnettCarResources());
    await page.evaluate(() => {
      window.homeResources.getOnettAudio("engine.mp3").muted = true;
      window.__arrows = [];
      let previous = null;
      new MutationObserver(() => {
        const arrow = document.querySelector(".oc-arrow");
        if (!arrow) return;
        const state = {
          step: Number(arrow.dataset.step),
          visible: getComputedStyle(arrow).visibility !== "hidden",
        };
        const key = JSON.stringify(state);
        if (key === previous) return;
        previous = key;
        window.__arrows.push({ ...state, t: performance.now() });
      }).observe(document.body, { attributes: true, childList: true, subtree: true });
    });
    await start(page, "left");
    await page.waitForFunction(
      () => {
        const audio = window.homeResources.getOnettAudio("engine.mp3");
        return audio && !audio.paused && audio.currentTime > 0.05;
      },
      null,
      { timeout: 8000 },
    );
    await page.waitForFunction(
      () => document.querySelector(".oc-scene")?.dataset.phase !== "warning",
    );
    const samples = await page.evaluate(() => window.__arrows);
    const onsets = samples.filter((s) => s.visible);
    if (reducedMotion === "reduce") {
      expect(onsets).toHaveLength(1);
      expect(onsets[0].step).toBe(0);
    } else {
      expect(onsets.length).toBeGreaterThan(1);
      for (const onset of onsets)
        expect(
          onsets.filter((s) => s.t >= onset.t && s.t < onset.t + 1000).length,
        ).toBeLessThanOrEqual(3);
    }
    expect(await page.evaluate(() => window.homeResources.getOnettAudio("engine.mp3").paused)).toBe(
      false,
    );
    await page.evaluate(() => window.homeEventOnettCar.stop());
    expect(
      await page.evaluate(() => {
        const audio = window.homeResources.getOnettAudio("engine.mp3");
        return { paused: audio.paused, time: audio.currentTime };
      }),
    ).toEqual({ paused: true, time: 0 });
  });
}

for (const first of ["onett-car", "earthquake"]) {
  test(`${first} pending and running excludes the other event`, async ({ page }) => {
    await boot(page, 1280, 800, "no-preference");
    let held;
    await page.route(`**/scripts/home/events/${first}.js?*`, (route) => {
      held = route;
    });
    await triggerDefinition(page, first);
    await expect.poll(() => Boolean(held)).toBe(true);
    const other = first === "earthquake" ? "onett-car" : "earthquake";
    const eligible = () =>
      page.evaluate(
        (id) =>
          window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === id).canTrigger(),
        other,
      );
    expect(await eligible()).toBe(false);
    // Exercise the rejected selection predicate; direct definitions are not the selector.
    await held.continue();
    await page.waitForFunction(
      (id) =>
        id === "earthquake"
          ? window.homeEventEarthquake?.isVisible()
          : window.homeEventOnettCar?.isVisible(),
      first,
    );
    expect(await eligible()).toBe(false);
    await page.evaluate(
      (id) =>
        id === "earthquake" ? window.homeEventEarthquake.stop() : window.homeEventOnettCar.stop(),
      first,
    );
    expect(await eligible()).toBe(true);
  });
}

test("an idle Minesweeper stays fixed and the next real cell click lands after starting in the rest", async ({
  page,
}) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeWindows.setWindowOpen("minesweeper", true));
  const win = page.locator('[data-app-window="minesweeper"]');
  await win.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    Object.assign(el.style, { left: "400px", top: "430px", translate: "none" });
  });
  const original = await win.boundingBox();
  await start(page, "left");
  for (const phase of ["warning", "pass", "rest"]) {
    const box = await page.waitForFunction((phase) => {
      if (document.querySelector(".oc-scene")?.dataset.phase !== phase) return false;
      const r = document.querySelector('[data-app-window="minesweeper"]').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }, phase);
    expect(await box.jsonValue()).toEqual(original);
  }
  await page.locator(".ms-cell").first().click();
  await page.waitForFunction(() => document.querySelector(".ms-cell.is-revealed"));
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  expect(await win.boundingBox()).toEqual(original);
  const cell = page.locator(".ms-cell:not(.is-revealed)").first();
  const point = await cell.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: r.x + r.width / 2,
      y: r.y + r.height / 2,
      hit: el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
    };
  });
  expect(point.hit).toBe(true);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(cell).toHaveClass(/is-flagged/);
  await page.waitForFunction(() => document.querySelector(".oc-scene")?.dataset.phase === "repair");
  expect(await win.boundingBox()).toEqual(original);
  await page.evaluate(() => window.homeEventOnettCar.stop());
});

test("gameplay lock, Administrator trigger and explosion damage use the real guards", async ({
  page,
}) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await page.evaluate(() =>
    window.homeEventRuntime.randomEventDefinitions.push({
      id: "__onett-test-lock",
      isGameplayLocked: () => true,
    }),
  );
  expect(
    await page.evaluate(() =>
      window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === "onett-car").canTrigger(),
    ),
  ).toBe(false);
  await page.evaluate(() => window.homeEventOnettCar.run());
  await expect(page.locator(".oc-scene")).toHaveCount(0);
  await page.evaluate(() => window.homeEventRuntime.randomEventDefinitions.pop());
  await page.evaluate(() => window.homeResources.loadAdminResources());
  expect(
    await page.evaluate(() => window.rohinAdminOrchestrator.runEvent("onett-car")),
  ).toMatchObject({ ok: true });
  await expect(page.locator(".oc-scene")).toHaveAttribute("data-phase", "warning");
  await page.evaluate(() => window.homeEventOnettCar.stop());
  await page.evaluate(() => window.homeWindows.setWindowOpen("minesweeper", true));
  await page.waitForFunction(() => Boolean(window.homeMinesweeperExplosion));
  await page.evaluate(async () => {
    await window.homeMinesweeperExplosion.prepare();
    window.homeMinesweeperExplosion.preview();
  });
  await page.waitForFunction(() => window.homeMinesweeperExplosion.hasDamage());
  await start(page, "left");
  await page.waitForFunction(() =>
    document.querySelector(".oc-scene")?.style.clipPath.includes("evenodd"),
  );
  expect(
    await page.evaluate(() =>
      window.homeEventOnettCar.activeGame(
        document.querySelector('[data-app-window="minesweeper"]'),
      ),
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.homeEventOnettCar.stop();
    window.homeMinesweeperExplosion.reset();
  });
});

test("crew lift and set-down pass the draft options for car and earthquake", async ({ page }) => {
  test.setTimeout(60000);
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await freezeOnettClock(page);
  await page.evaluate(() => {
    window.__motions = [];
    const original = window.homeEventDisplacement;
    window.homeEventDisplacement = {
      ...original,
      createDisplace(kit, options) {
        const manager = original.createDisplace(kit, options);
        return {
          ...manager,
          take(el) {
            const h = manager.take(el);
            for (const key of ["moveTo", "restore"]) {
              const fn = h[key];
              h[key] = (...args) => {
                window.__motions.push({ key, options: args[key === "moveTo" ? 1 : 0] });
                return fn.apply(h, args);
              };
            }
            return h;
          },
        };
      },
    };
  });
  for (const id of ["onett-car", "earthquake"]) {
    await page.evaluate(() => {
      window.__motions = [];
    });
    await triggerDefinition(page, id);
    await advanceOnettUntil(
      page,
      () => window.__motions.some((m) => m.key === "restore" && m.options?.duration === 340),
      null,
      30000,
    );
    const motions = await page.evaluate(() => window.__motions);
    expect(motions.find((m) => m.key === "moveTo" && m.options?.duration === 260)?.options).toEqual(
      { duration: 260, easing: "ease-out", arc: 18, clamp: false },
    );
    expect(
      motions.find((m) => m.key === "restore" && m.options?.duration === 340)?.options,
    ).toEqual({ duration: 340, easing: "ease-out", arc: 22 });
    await page.evaluate(
      (id) =>
        id === "earthquake" ? window.homeEventEarthquake.stop() : window.homeEventOnettCar.stop(),
      id,
    );
  }
});

test("natural completion restores the whole document", async ({ page }) => {
  test.setTimeout(45000);
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await freezeOnettClock(page);
  await page.mouse.move(0, 0);
  const before = await snapshotHome(page);
  await start(page, "left");
  await advanceOnettUntil(
    page,
    () => document.querySelector(".oc-scene")?.dataset.phase === "warning",
  );
  await advanceOnettUntil(page, () => !document.querySelector(".oc-scene"));
  expect(diffHomeSnapshots(before, await snapshotHome(page))).toEqual({ removed: [], added: [] });
});

for (const kind of ["desktop", "taskbar"]) {
  test(`${kind} flying and carried loads keep hover, keyboard and real pointer activation`, async ({
    page,
  }) => {
    test.setTimeout(45000);
    await boot(page, 1280, 800, "no-preference");
    if (kind === "taskbar") {
      await page.evaluate(() => window.homeWindows.setWindowOpen("about", true));
      await page
        .locator("#about-window")
        .evaluate(async (el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    }
    await page.evaluate(() => window.homeResources.loadOnettCarResources());
    await freezeOnettClock(page);
    await start(page, kind === "taskbar" ? "right" : "left");
    for (const phase of ["pass", "repair"]) {
      const point = await advanceOnettUntil(
        page,
        ({ kind, phase }) => {
          if (document.querySelector(".oc-scene")?.dataset.phase !== phase) return false;
          const selector =
            kind === "taskbar" ? ".taskbar-apps .taskbar-icon" : ".desktop .desktop-icon";
          for (const el of document.querySelectorAll(selector)) {
            if (!el.style.translate || el.style.translate === "0px 0px") continue;
            if (phase === "repair" && ![7, 11].includes(Math.abs(parseFloat(el.style.rotate))))
              continue;
            const r = el.getBoundingClientRect(),
              x = r.x + r.width / 2,
              y = r.y + r.height / 2;
            if (el.contains(document.elementFromPoint(x, y))) {
              window.__inputLoad = el;
              return {
                x,
                y,
                app: el.dataset.app,
                label: el.getAttribute("aria-label") || el.textContent.trim(),
              };
            }
          }
          return false;
        },
        { kind, phase },
      );
      expect(point.label).toBeTruthy();
      await page.mouse.move(point.x, point.y);
      expect(await page.evaluate(() => window.__inputLoad.matches(":hover"))).toBe(true);
      if (kind === "desktop") {
        await page.evaluate(() => window.__inputLoad.focus());
        await page.keyboard.press("Enter");
        expect(
          await page.evaluate(
            (app) => window.homeWindows.isWindowVisible(window.homeWindows.getAppWindow(app)),
            point.app,
          ),
        ).toBe(true);
        await page.evaluate((app) => window.homeWindows.closeAppWindow(app), point.app);
      } else {
        expect(
          await page.evaluate(() => window.__inputLoad.parentElement.matches(".taskbar-apps")),
        ).toBe(true);
        expect(
          await page.evaluate(
            (app) => window.homeWindows.isWindowVisible(window.homeWindows.getAppWindow(app)),
            point.app,
          ),
        ).toBe(true);
        await page.mouse.click(point.x, point.y);
        await expect(page.locator(`#about-window`)).toBeHidden();
        await page.evaluate(() => window.homeWindows.setWindowOpen("about", true));
        await expect(page.locator("#about-window")).not.toHaveClass(/is-opening/);
      }
    }
    await page.evaluate(() => window.homeEventOnettCar.stop());
  });
}

test("a load behind a window never takes the window's real click", async ({ page }) => {
  await boot(page, 1280, 800, "no-preference");
  await page.evaluate(() => window.homeWindows.setWindowOpen("about", true));
  await page.locator("#about-window").evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    Object.assign(el.style, {
      left: "160px",
      top: "560px",
      width: "760px",
      height: "180px",
      maxHeight: "none",
      translate: "none",
      overflow: "hidden",
    });
  });
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  await freezeOnettClock(page);
  await page.evaluate(() => {
    window.__coveredClicks = { window: 0, load: 0 };
    document
      .querySelector("#about-window")
      .addEventListener("click", () => window.__coveredClicks.window++);
    for (const n of document.querySelectorAll(".desktop .desktop-icon"))
      n.addEventListener("click", () => window.__coveredClicks.load++);
  });
  await start(page, "left");
  const point = await advanceOnettUntil(page, () => {
    if (document.querySelector(".oc-scene")?.dataset.phase !== "rest") return false;
    const win = document.querySelector("#about-window");
    for (const n of document.querySelectorAll(".desktop .desktop-icon")) {
      if (!n.style.translate || n.style.translate === "0px 0px") continue;
      const r = n.getBoundingClientRect(),
        x = r.x + r.width / 2,
        y = r.y + r.height / 2;
      const cover = win.getBoundingClientRect();
      if (x > cover.left && x < cover.right && y > cover.top && y < cover.bottom) return { x, y };
    }
    return false;
  });
  expect(
    await page.evaluate(
      ({ x, y }) =>
        document.querySelector("#about-window").contains(document.elementFromPoint(x, y)),
      point,
    ),
  ).toBe(true);
  await page.mouse.click(point.x, point.y);
  expect(await page.evaluate(() => window.__coveredClicks)).toEqual({ window: 1, load: 0 });
  await page.evaluate(() => window.homeEventOnettCar.stop());
});
