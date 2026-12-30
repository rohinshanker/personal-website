import { expect, test } from "./deterministic.mjs";
import { PAUSE_CLOCK_ATTEMPTS, pauseClockSoon } from "./helpers/rendered-site.mjs";

// `pauseClockSoon` stops a running page clock a tenth of a second ahead. A
// runner that takes longer than that to say so has named a moment already
// past, which Playwright refuses. These tests are that slow runner.

const MISSED = "clock.pauseAt: Error: Cannot fast-forward to the past";

// Longer than the tenth of a second the helper allows itself.
const STALL_MS = 250;

/**
 * Records the instant of every pause asked for. With `stallFirst`, the first
 * is held back for `STALL_MS` before it reaches the page.
 */
const recordPauses = (page, { stallFirst = false } = {}) => {
  const pauseAt = page.clock.pauseAt.bind(page.clock);
  const asked = [];
  page.clock.pauseAt = async (time) => {
    asked.push(time.getTime());
    if (stallFirst && asked.length === 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, STALL_MS);
      });
    }
    return pauseAt(time);
  };
  return asked;
};

/** Makes every pause fail with `message`, and counts them. */
const refusePauses = (page, message) => {
  const refused = { count: 0 };
  page.clock.pauseAt = async () => {
    refused.count += 1;
    throw new Error(message);
  };
  return refused;
};

const pageTime = (page) => page.evaluate(() => Date.now());

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test("a pause holds the page clock a tenth of a second ahead of where it stood", async ({
  page,
}) => {
  const asked = recordPauses(page);
  const before = await pageTime(page);
  await pauseClockSoon(page);
  expect(asked).toHaveLength(1);
  expect(asked[0] - before).toBeGreaterThanOrEqual(100);
  expect(await pageTime(page)).toBe(asked[0]);
  // Only a step by hand moves it now.
  await page.clock.runFor(40);
  expect(await pageTime(page)).toBe(asked[0] + 40);
});

test("a pause the runner was too slow to deliver is read again", async ({ page }) => {
  const asked = recordPauses(page, { stallFirst: true });
  await pauseClockSoon(page);
  // The clock had passed the first instant, so the second is later still.
  expect(asked).toHaveLength(2);
  expect(asked[1]).toBeGreaterThan(asked[0] + 100);
  expect(await pageTime(page)).toBe(asked[1]);
});

test("a pause that keeps missing is an error after the last try", async ({ page }) => {
  const refused = refusePauses(page, MISSED);
  await expect(pauseClockSoon(page)).rejects.toThrow(MISSED);
  expect(refused.count).toBe(PAUSE_CLOCK_ATTEMPTS);
});

test("any other failure is thrown at once", async ({ page }) => {
  const refused = refusePauses(page, "The page has closed.");
  await expect(pauseClockSoon(page)).rejects.toThrow("The page has closed.");
  expect(refused.count).toBe(1);
});
