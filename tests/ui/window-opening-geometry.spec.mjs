import { expect, test } from "./deterministic.mjs";
import { openHomeDesktop, REVIEW_VIEWPORT } from "./helpers/rendered-site.mjs";

/**
 * A window is drawn scaled while its opening animation runs, so its outline on
 * screen is not where it rests. These tests meet a window at known moments of
 * that animation and check that nothing measures the scaled outline.
 */

const MINESWEEPER = Object.freeze({
  selector: '[data-app-window="minesweeper"]',
  launch: Object.freeze({ click: '.taskbar-icon[data-app="minesweeper"]' }),
  close: '[data-close="minesweeper"]',
});

const RED_TOOL = Object.freeze({
  selector: "#red-tool-window",
  launch: Object.freeze({ event: "red-tool" }),
  close: "#red-tool-close",
});

const GAME_PROGRESS = Object.freeze({
  selector: "#game-progress-window",
  launch: Object.freeze({ click: '.desktop-icon[data-app="game-progress"]' }),
  close: '[data-close="game-progress"]',
});

/** The scale each keyframe of the opening animation holds, by time into it. */
const OPENING_STAGES = Object.freeze([
  Object.freeze({ heldAt: null, scale: "0.04 0.02" }),
  Object.freeze({ heldAt: 0, scale: "0.04 0.02" }),
  Object.freeze({ heldAt: 100, scale: "1 0.04" }),
  Object.freeze({ heldAt: 190, scale: "1.03 1.02" }),
]);

/**
 * Opens a window and acts in the task that starts its opening animation: holds
 * the animation at `heldAt` milliseconds (or lets it run), moves the window
 * against the screen's right edge if asked, and sends a `resize` if asked.
 * Resolves once the window rests, with where it rests and the scale it had
 * when the `resize` was sent.
 */
const openWindow = (
  page,
  { selector, launch },
  { heldAt = null, resize = false, flushRight = false } = {},
) =>
  page.evaluate(
    async ({ selector, launch, heldAt, resize, flushRight }) => {
      const win = document.querySelector(selector);
      const frames = (count) =>
        new Promise((resolve) => {
          const step = (remaining) =>
            remaining > 0 ? requestAnimationFrame(() => step(remaining - 1)) : resolve();
          step(count);
        });
      const started = new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (!win.classList.contains("is-opening")) return;
          observer.disconnect();
          const opening = win
            .getAnimations()
            .find((animation) => animation.animationName === "retro-window-open");
          if (heldAt !== null) {
            opening.pause();
            opening.currentTime = heldAt;
          }
          if (flushRight) {
            const titleBar = win.querySelector(".title-bar");
            win.style.left = `${window.innerWidth - titleBar.offsetLeft - titleBar.offsetWidth}px`;
          }
          if (resize) window.dispatchEvent(new Event("resize"));
          resolve({ opening, scale: getComputedStyle(win).scale });
        });
        observer.observe(win, { attributes: true, attributeFilter: ["class"] });
      });
      if (launch.click) document.querySelector(launch.click).click();
      else void window.rohinAdminOrchestrator.runEvent(launch.event, { source: "opening-test" });
      const { opening, scale } = await started;
      // The page answers a `resize` on the next frame, with the window still held.
      await frames(2);
      if (heldAt !== null) opening.finish();
      await opening.finished;
      await frames(2);
      const rect = win.getBoundingClientRect();
      return {
        scale,
        position: {
          left: rect.left,
          top: rect.top,
          styleLeft: win.style.left,
          styleTop: win.style.top,
        },
        layout: {
          width: rect.width,
          height: rect.height,
          narrow: win.classList.contains("is-portfolio-narrow"),
          short: win.classList.contains("is-portfolio-short"),
        },
      };
    },
    { selector, launch, heldAt, resize, flushRight },
  );

const closeWindow = async (page, { selector, close }) => {
  await page.locator(close).click();
  await expect(page.locator(selector)).toBeHidden();
};

/**
 * Opens the window once in quiet and once per stage with a `resize` sent while
 * the opening animation is at that stage, and returns what each run found.
 */
const openAtEveryStage = async (page, target, options = {}) => {
  const quiet = await openWindow(page, target, options);
  await closeWindow(page, target);
  const resized = [];
  for (const { heldAt } of OPENING_STAGES) {
    resized.push(await openWindow(page, target, { ...options, heldAt, resize: true }));
    await closeWindow(page, target);
  }
  return { quiet, resized };
};

/** Fails unless every run met its stage and rests as the quiet run does in `aspects`. */
const expectAsQuietAtEveryStage = ({ quiet, resized }, aspects = ["position", "layout"]) => {
  const pick = (run) => aspects.map((aspect) => run[aspect]);
  expect(resized.map(({ scale }) => scale)).toEqual(OPENING_STAGES.map(({ scale }) => scale));
  expect(resized.map(pick)).toEqual(OPENING_STAGES.map(() => pick(quiet)));
};

test("a resize while an app window opens leaves it where it opened", async ({ page }) => {
  await openHomeDesktop(page, REVIEW_VIEWPORT.wide);

  expectAsQuietAtEveryStage(await openAtEveryStage(page, MINESWEEPER));
});

test("a resize while an event window opens leaves it where it opened", async ({ page }) => {
  await openHomeDesktop(page, REVIEW_VIEWPORT.wide);
  await page.evaluate(() => window.homeResources.loadAdminResources());

  expectAsQuietAtEveryStage(await openAtEveryStage(page, RED_TOOL));
});

test("a resize while a window opens against the screen edge does not push it inward", async ({
  page,
}) => {
  await openHomeDesktop(page, REVIEW_VIEWPORT.wide);

  // Only the title bar's own scaled size could move a window that rests here.
  const runs = await openAtEveryStage(page, MINESWEEPER, { flushRight: true });

  const { position, layout } = runs.quiet;
  expect(position.left + layout.width).toBeGreaterThan(REVIEW_VIEWPORT.wide.width);
  expectAsQuietAtEveryStage(runs);
});

test("a resize while a portfolio window opens keeps its layout for its real size", async ({
  page,
}) => {
  await openHomeDesktop(page, REVIEW_VIEWPORT.wide);

  // Where this window lands depends on what it showed when it last closed, so
  // only its layout is comparable from one opening to the next.
  expectAsQuietAtEveryStage(await openAtEveryStage(page, GAME_PROGRESS), ["layout"]);
});

/**
 * Records a window's outline and written position on every frame it is shown,
 * until it has rested for a few frames. Start it before the window opens.
 */
const recordWindowFrames = (page, selector) =>
  page.evaluateHandle((windowSelector) => {
    const win = document.querySelector(windowSelector);
    const REST_FRAMES = 6;
    const frames = [];
    const done = new Promise((resolve) => {
      const tick = () => {
        if (!win.classList.contains("is-hidden")) {
          const rect = win.getBoundingClientRect();
          frames.push({
            opening: win.classList.contains("is-opening"),
            position: `${win.style.left} ${win.style.top}`,
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          });
        }
        const resting = frames.slice(-REST_FRAMES);
        if (resting.length === REST_FRAMES && resting.every((frame) => !frame.opening)) {
          resolve({
            openingFrames: frames.filter((frame) => frame.opening).length,
            positions: [...new Set(frames.map((frame) => frame.position))],
            pastViewport: frames.filter(
              (frame) =>
                frame.left < 0 ||
                frame.top < 0 ||
                frame.right > window.innerWidth ||
                frame.bottom > window.innerHeight,
            ).length,
          });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return { done };
  }, selector);

const openMinesweeperOnPhone = async (page) => {
  await openHomeDesktop(page, REVIEW_VIEWPORT.mobile);
  await page.locator('.desktop-icon[data-app="minesweeper"]').click();
  const app = page.locator('[data-app-window="minesweeper"]');
  await expect(app).toBeVisible();
  return app.locator('[data-game-stats-open="minesweeper"]');
};

for (const { name, selector, launcher: launcher_ } of [
  {
    name: "a Game Stats window",
    selector: "#game-stats-window-minesweeper",
    launcher: openMinesweeperOnPhone,
  },
  {
    name: "the Game Progress window",
    selector: GAME_PROGRESS.selector,
    launcher: async (page) => {
      await openHomeDesktop(page, REVIEW_VIEWPORT.mobile);
      return page.locator(GAME_PROGRESS.launch.click);
    },
  },
]) {
  test(`${name} opens inside a phone screen and stays where it opened`, async ({ page }) => {
    const launcher = await launcher_(page);
    const recording = await recordWindowFrames(page, selector);

    await launcher.click();

    const frames = await recording.evaluate(({ done }) => done);
    expect(frames.openingFrames).toBeGreaterThan(0);
    expect(frames).toMatchObject({ pastViewport: 0, positions: [expect.any(String)] });
  });
}

test("a press on a Game Stats close button as the window finishes opening closes it", async ({
  page,
}) => {
  const openStats = await openMinesweeperOnPhone(page);
  const stats = page.locator("#game-stats-window-minesweeper");
  const opening = () =>
    stats.evaluateHandle((win) =>
      win.getAnimations().find((animation) => animation.animationName === "retro-window-open"),
    );

  // Hold the last opening frames, so the press lands in them.
  await stats.evaluate((win) => {
    const observer = new MutationObserver(() => {
      if (!win.classList.contains("is-opening")) return;
      observer.disconnect();
      const animation = win
        .getAnimations()
        .find((candidate) => candidate.animationName === "retro-window-open");
      animation.pause();
      animation.currentTime = 250;
    });
    observer.observe(win, { attributes: true, attributeFilter: ["class"] });
  });
  await openStats.click();
  await expect(stats).toHaveClass(/is-opening/);
  const held = await opening();
  expect(await held.evaluate((animation) => animation.playState)).toBe("paused");

  const button = await stats.locator('[data-close="game-stats-minesweeper"]').boundingBox();
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await held.evaluate(async (animation) => {
    animation.play();
    await animation.finished;
    // A window fitted after it opens moves on the frame after that.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  });
  await page.mouse.up();

  await expect(stats).toBeHidden();
});
