import { expect, test } from "./deterministic.mjs";

const SIZES = [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
];
const PASSING_SIZE = { width: 768, height: 1024 };
const CHANGES = 40;

/** Playwright's own call, which returns before the page has heard the change. */
const setViewportSizeUnheard = (page, size) =>
  Object.getPrototypeOf(page).setViewportSize.call(page, size);

const listenForResizes = async (page) => {
  await page.setContent("<title>Viewport changes</title><p>A page that listens.</p>");
  await page.evaluate(() => {
    window.heardSizes = [];
    window.addEventListener("resize", () => {
      window.heardSizes.push({ width: window.innerWidth, height: window.innerHeight });
    });
  });
};

const lastHeardSize = (page) => page.evaluate(() => window.heardSizes.at(-1));

test("a viewport change returns once the page has heard it", async ({ page }) => {
  await page.setViewportSize(SIZES[1]);
  await listenForResizes(page);

  const heardOnReturn = [];
  for (let change = 0; change < CHANGES; change += 1) {
    await page.setViewportSize(SIZES[change % SIZES.length]);
    heardOnReturn.push(await lastHeardSize(page));
  }

  expect(heardOnReturn).toEqual(
    Array.from({ length: CHANGES }, (_, change) => SIZES[change % SIZES.length]),
  );
});

test("a resize for an earlier size does not end the wait", async ({ page }) => {
  await page.setViewportSize(SIZES[1]);
  await listenForResizes(page);

  const heardOnReturn = [];
  for (let change = 0; change < CHANGES; change += 1) {
    // This change's `resize` is usually still on its way when the next call starts.
    await setViewportSizeUnheard(page, PASSING_SIZE);
    await page.setViewportSize(SIZES[change % SIZES.length]);
    heardOnReturn.push(await lastHeardSize(page));
  }

  expect(heardOnReturn).toEqual(
    Array.from({ length: CHANGES }, (_, change) => SIZES[change % SIZES.length]),
  );
});

test.describe("under mobile emulation", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: SIZES[0] });

  test("a call for the size the viewport already has returns", async ({ page }) => {
    // With no viewport tag this page's inner size is not the viewport's, so no
    // `resize` at the viewport's size can arrive and a wait for one never ends.
    await page.setContent("<title>Viewport changes</title><p>A page with no viewport tag.</p>");

    await page.setViewportSize(SIZES[0]);

    expect(page.viewportSize()).toEqual(SIZES[0]);
  });
});
