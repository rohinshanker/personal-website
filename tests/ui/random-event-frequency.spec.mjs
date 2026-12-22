import { expect, test } from "./deterministic.mjs";
import {
  DETERMINISTIC_RANDOM_DRAW,
  FROZEN_INSTANT,
  openApp,
  settleRender,
} from "./helpers/rendered-site.mjs";

// The frequency rules — contract in docs/validation/random-event-frequency.md —
// run here in the real page with real input. Their arithmetic is covered in
// tests/random-event-frequency.test.mjs.

// Every test here is about the scheduler, so it runs.
test.use({ naturalRandomEvents: true });

const VIEWPORT = { width: 1280, height: 800 };
const DRAW_MEMORY_KEY = "personalSiteRandomEventDrawsV1";
const FIRST_LOAD_MARKER = "random-event-frequency-initialized";
const ALERT_IDS = ["ram-prices", "computer-nevermind", "received-fax"];
const [FIRST, SECOND, THIRD] = ALERT_IDS.map((id) => `debug-system-alert-${id}`);

// A draw between the 15% and 25% triggers and the 50% click check, so only a
// click check can hit.
const CLICK_CHECK_HITS = 0.3;
// A draw between a first click check (50%) and the one after a miss (70%).
const SECOND_CLICK_CHECK_HITS = 0.6;
const PAST_COOLDOWN_MS = 8000;
const APP_QUIET_MS = 2 * 60 * 1000;
const DESKTOP_QUIET_MS = 4 * 60 * 1000;
const DESKTOP_PACE = 14;
const SUDOKU_PACE = 22;

const alertWindow = (page) => page.locator("#debug-system-alert-window");

/**
 * Opens Home with storage wiped on the first load only, so a reload keeps it.
 * The page's `Date.now()` is frozen unless `handClock` installs a clock whose
 * timers the test runs forward.
 */
const openDesktop = async (page, { handClock = false } = {}) => {
  if (handClock) await page.clock.install({ time: FROZEN_INSTANT });
  else await page.clock.setFixedTime(FROZEN_INSTANT);
  await page.setViewportSize(VIEWPORT);
  await page.addInitScript(
    ([marker, draw]) => {
      Math.random = () => draw;
      if (sessionStorage.getItem(marker) === "1") return;
      localStorage.clear();
      sessionStorage.clear();
      sessionStorage.setItem(marker, "1");
    },
    [FIRST_LOAD_MARKER, DETERMINISTIC_RANDOM_DRAW],
  );
  await page.goto("/home.html", { waitUntil: "load" });
  await settleRender(page);
  const aboutClose = page.locator('#about-window [data-close="about"]');
  if (await aboutClose.isVisible()) {
    await aboutClose.click();
    await page.locator("#about-window").waitFor({ state: "hidden" });
  }
};

/** The page's `Date.now()` is frozen; this moves it forward by hand. */
const createClock = (page) => {
  let now = FROZEN_INSTANT.getTime();
  return async (ms) => {
    now += ms;
    await page.clock.setFixedTime(new Date(now));
  };
};

/** Jumps an installed clock forward; the short run lets the timers that came due fire. */
const createHandClock = (page) => async (ms) => {
  await page.clock.fastForward(ms);
  await page.clock.runFor(100);
};

/**
 * Narrows the rotation to plain system alerts, sets every roll, and restarts
 * the click counters the way any event does. Opening the desktop already cost
 * some clicks, so each test counts from here.
 */
const prepare = async (page, advance, { ids = ALERT_IDS, draw = CLICK_CHECK_HITS } = {}) => {
  await page.evaluate(
    ([alertIds, roll]) => {
      const definitions = window.homeEventRuntime.randomEventDefinitions;
      const chosen = alertIds.map((id) =>
        definitions.find((definition) => definition.id === `debug-system-alert-${id}`),
      );
      if (chosen.some((definition) => !definition)) throw new Error("A system alert is missing.");
      definitions.splice(0, definitions.length, ...chosen);
      Math.random = () => roll;
      window.homeEventRuntime.recordRandomEventTrigger();
    },
    [ids, draw],
  );
  await advance(PAST_COOLDOWN_MS);
};

const scheduler = (page) =>
  page.evaluate(() => ({
    onCooldown: window.homeEventRuntime.isRandomEventTriggerOnCooldown(),
    pending: window.homeEventRuntime.randomEventPendingDefinitions.size,
  }));
const QUIET = { onCooldown: false, pending: 0 };

/**
 * Sets the scheduler's rolls, the last one repeating, and counts them in
 * `window.__rolls`. Other page scripts draw from `Math.random` too (the intro
 * events' bonus clock jitters its own delay), so only a draw made by the
 * scheduler's file is set and counted.
 */
const countSchedulerRolls = (page, rolls) =>
  page.evaluate(
    ([draws, otherDraw]) => {
      window.__rolls = 0;
      Math.random = () => {
        if (!new Error().stack.includes("/events/runtime.js")) return otherDraw;
        window.__rolls += 1;
        return draws[Math.min(window.__rolls, draws.length) - 1];
      };
    },
    [rolls, DETERMINISTIC_RANDOM_DRAW],
  );
const schedulerRolls = (page) => page.evaluate(() => window.__rolls);

const drawMemory = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)), DRAW_MEMORY_KEY);

/** Real clicks on bare desktop: no window, control or taskbar under the pointer. */
const clickDesktop = async (page, count) => {
  const point = await page.evaluate(() => {
    for (let y = 80; y < innerHeight - 140; y += 40) {
      for (let x = innerWidth - 80; x > 240; x -= 40) {
        const element = document.elementFromPoint(x, y);
        if (element && !element.closest(".window, .taskbar, button, a, [data-app-window]")) {
          return [x, y];
        }
      }
    }
    return null;
  });
  expect(point, "the desktop needs a bare spot to click").not.toBeNull();
  for (let click = 0; click < count; click += 1) await page.mouse.click(...point);
};

const clickInside = async (page, locator, count) => {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const point = [box.x + box.width / 2, box.y + box.height / 2];
  expect(
    await locator.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), point),
    "the click target must not be covered",
  ).toBe(true);
  for (let click = 0; click < count; click += 1) await page.mouse.click(...point);
};

const expectAlert = async (page, eventId) => {
  await expect(alertWindow(page)).toBeVisible();
  await expect(alertWindow(page)).toHaveAttribute(
    "data-alert-id",
    eventId.replace("debug-system-alert-", ""),
  );
  await expect(alertWindow(page)).not.toHaveClass(/is-opening/);
};

const dismissAlert = async (page) => {
  await clickInside(page, alertWindow(page).locator('[data-system-alert-action="dismiss"]'), 1);
  await expect(alertWindow(page)).toBeHidden();
};

test("every event shows once before one repeats, across a reload", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  await prepare(page, advance);

  await clickDesktop(page, DESKTOP_PACE - 1);
  expect(await scheduler(page)).toEqual(QUIET);
  expect(await drawMemory(page)).toBeNull();
  await clickDesktop(page, 1);
  await expectAlert(page, FIRST);
  await dismissAlert(page);
  await advance(PAST_COOLDOWN_MS);

  await clickDesktop(page, DESKTOP_PACE);
  await expectAlert(page, SECOND);
  expect(await drawMemory(page)).toEqual({
    draws: { [FIRST]: 1, [SECOND]: 1 },
    recent: [FIRST, SECOND],
  });

  // A fresh page has no in-page lockdown, and the same roll would pick the
  // first alert again: only the saved memory steers it to the third.
  await page.reload({ waitUntil: "load" });
  await settleRender(page);
  await prepare(page, advance);
  await clickDesktop(page, DESKTOP_PACE);
  await expectAlert(page, THIRD);
  await dismissAlert(page);
  await advance(PAST_COOLDOWN_MS);

  // With every event seen, a new round starts instead of the rotation stalling.
  await clickDesktop(page, DESKTOP_PACE);
  await expectAlert(page, FIRST);
  expect(await drawMemory(page)).toEqual({
    draws: { [FIRST]: 2, [SECOND]: 1, [THIRD]: 1 },
    recent: [SECOND, THIRD, FIRST],
  });
});

test("the click that dismisses an event does not count towards the next", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  await prepare(page, advance);

  await clickDesktop(page, DESKTOP_PACE);
  await expectAlert(page, FIRST);
  await advance(PAST_COOLDOWN_MS);

  await clickDesktop(page, DESKTOP_PACE - 1);
  await dismissAlert(page);
  expect(await scheduler(page)).toEqual(QUIET);
  await clickDesktop(page, 1);
  await expectAlert(page, SECOND);
});

test("a click check that misses returns later at better odds", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  await prepare(page, advance, { draw: SECOND_CLICK_CHECK_HITS });

  await clickDesktop(page, DESKTOP_PACE * 2 - 1);
  expect(await scheduler(page)).toEqual(QUIET);
  await clickDesktop(page, 1);
  // The same draw picks among three equal alerts, and it lands in the middle third.
  await expectAlert(page, SECOND);
});

test("a click check that comes due during the cooldown waits for it", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  await prepare(page, advance);

  await clickDesktop(page, DESKTOP_PACE);
  await expectAlert(page, FIRST);
  await dismissAlert(page);

  await clickDesktop(page, DESKTOP_PACE);
  expect((await scheduler(page)).pending).toBe(0);
  await advance(PAST_COOLDOWN_MS);
  await clickDesktop(page, 1);
  await expectAlert(page, SECOND);
});

test("a long wait leaves one overdue check, not a run of them", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  await prepare(page, advance, { ids: ALERT_IDS.slice(0, 2) });

  await clickDesktop(page, DESKTOP_PACE);
  await expectAlert(page, FIRST);
  await dismissAlert(page);

  // Three checks' worth of clicks arrive during the cooldown.
  await page.evaluate((draw) => {
    Math.random = () => draw;
  }, SECOND_CLICK_CHECK_HITS);
  await clickDesktop(page, DESKTOP_PACE * 3);
  await advance(PAST_COOLDOWN_MS);

  // The overdue check misses at 50%; the next one is a full count away.
  await clickDesktop(page, DESKTOP_PACE);
  expect(await scheduler(page)).toEqual(QUIET);
  await clickDesktop(page, 1);
  await expectAlert(page, SECOND);
});

test("Sudoku clicks keep their own count, and an event restarts every count", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  const sudoku = await openApp(page, "sudoku");
  const titleBar = sudoku.locator(".title-bar-text").first();
  await prepare(page, advance);

  await clickInside(page, titleBar, DESKTOP_PACE - 1);
  await clickDesktop(page, DESKTOP_PACE - 1);
  expect(await scheduler(page)).toEqual(QUIET);
  await clickInside(page, titleBar, SUDOKU_PACE - (DESKTOP_PACE - 1));
  await expectAlert(page, FIRST);
  await dismissAlert(page);
  await advance(PAST_COOLDOWN_MS);

  // The desktop stood one click short of its check before the event.
  await clickDesktop(page, 1);
  expect(await scheduler(page)).toEqual(QUIET);
  await clickDesktop(page, DESKTOP_PACE - 1);
  await expectAlert(page, SECOND);
});

test("a Start press rolls once, however many windows it closes", async ({ page }) => {
  await openDesktop(page);
  const advance = createClock(page);
  const apps = ["credits", "socials", "study-resources"];
  for (const app of apps) await openApp(page, app);
  await prepare(page, advance);
  // Start's own roll misses; any roll after it would hit.
  await countSchedulerRolls(page, [0.99, 0]);

  await clickInside(page, page.locator(".start-button"), 1);
  for (const app of apps) await expect(page.locator(`[data-app-window="${app}"]`)).toBeHidden();
  expect(await scheduler(page)).toEqual(QUIET);
  expect(await schedulerRolls(page)).toBe(1);

  // Closing a window on its own still rolls.
  await page.evaluate((draw) => {
    Math.random = () => draw;
  }, DETERMINISTIC_RANDOM_DRAW);
  const credits = await openApp(page, "credits");
  await page.evaluate(() => {
    Math.random = () => 0;
  });
  await clickInside(page, credits.locator('[data-close="credits"]'), 1);
  await expectAlert(page, FIRST);
});

// Quiet checks: timers matter here, so these run on an installed clock.

const REAL_INPUTS = [
  ["a key press", "keydown", (page) => page.keyboard.press("Shift")],
  ["a scroll", "wheel", (page) => page.mouse.wheel(0, 120)],
  ["a press", "pointerdown", (page) => page.mouse.down().then(() => page.mouse.up())],
];

/**
 * Gives one real input and returns once the page has handled it. `mouse.wheel`
 * returns before its event arrives, and a clock jump made in that gap would
 * count the input from the wrong moment.
 */
const giveInput = async (page, type, give) => {
  await page.evaluate((eventType) => {
    window.__inputSeen = new Promise((resolve) => {
      document.addEventListener(eventType, () => resolve(), { once: true, capture: true });
    });
  }, type);
  await give(page);
  await page.evaluate(() => window.__inputSeen);
};

for (const [name, type, give] of REAL_INPUTS) {
  test(`${name} starts an app window's two-minute quiet wait again`, async ({ page }) => {
    await openDesktop(page, { handClock: true });
    const advance = createHandClock(page);
    const credits = await openApp(page, "credits");
    await prepare(page, advance);
    const box = await credits.locator(".title-bar-text").first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

    await giveInput(page, type, give);
    await advance(APP_QUIET_MS - 10_000);
    await giveInput(page, type, give);
    // Two minutes after the first input, ten seconds after the second.
    await advance(20_000);
    expect(await scheduler(page)).toEqual(QUIET);

    await advance(APP_QUIET_MS - 15_000);
    await expectAlert(page, FIRST);
  });
}

test("four quiet minutes on a bare desktop still make the desktop's check", async ({ page }) => {
  await openDesktop(page, { handClock: true });
  const advance = createHandClock(page);
  await prepare(page, advance);

  await page.keyboard.press("Shift");
  await advance(DESKTOP_QUIET_MS - 5_000);
  expect(await scheduler(page)).toEqual(QUIET);
  await advance(10_000);
  await expectAlert(page, FIRST);
});

test("an active app window's check stands in for the desktop's", async ({ page }) => {
  await openDesktop(page, { handClock: true });
  const advance = createHandClock(page);
  await openApp(page, "credits");
  await prepare(page, advance);
  await countSchedulerRolls(page, [0.99]);

  await page.keyboard.press("Shift");
  await advance(APP_QUIET_MS + 5_000);
  expect(await schedulerRolls(page)).toBe(1);
  // At four minutes the app's second check is due, and the desktop's is not made.
  await advance(APP_QUIET_MS);
  expect(await schedulerRolls(page)).toBe(2);
});
