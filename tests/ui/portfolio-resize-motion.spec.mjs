import { expect, test } from "./deterministic.mjs";
import { openApp, openHomeDesktop, settleFrames } from "./helpers/rendered-site.mjs";

const openPortfolio = async (page, app = "windows") => {
  await openHomeDesktop(page, { width: 1440, height: 900 });
  const win = await openApp(page, app);
  await win.evaluate((el) => window.homeWindows.setWindowTitleBarClampedPosition(el, 200, 130));
  await settleFrames(page);
  return win;
};

const grab = async (page, locator) => {
  const box = await locator.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  return { x, y };
};

test("a corner resize reverses at both limits, stacks the panes and releases capture", async ({
  page,
}) => {
  const win = await openPortfolio(page);
  const grip = win.locator(".portfolio-resize-handle");
  const box = await win.boundingBox();
  const { x, y } = await grab(page, grip);
  await expect(grip).toHaveCSS("touch-action", "none");
  await expect(grip).toHaveCSS("cursor", /resize-nwse/);
  await expect(win).toHaveClass(/is-manual-resizing/);
  await page.mouse.move(x - 555, y - 400);
  await settleFrames(page);
  expect(await win.boundingBox()).toMatchObject({ x: box.x, y: box.y, width: 280, height: 220 });
  await expect(win).toHaveClass(/is-portfolio-narrow/);
  await expect(win).toHaveClass(/is-portfolio-short/);
  await expect(win.locator(".panel-divider")).toBeHidden();
  await page.mouse.move(x - 548, y - 395);
  await settleFrames(page);
  expect(await win.boundingBox()).toMatchObject({ width: 287, height: 225 });
  await page.mouse.move(1600, 1020);
  await settleFrames(page);
  const max = await win.boundingBox();
  expect(max.x + max.width).toBe(1428);
  expect(max.y + max.height).toBe(842);
  await page.mouse.move(1595, 1014);
  await page.mouse.up();
  expect(await win.boundingBox()).toMatchObject({ width: max.width - 5, height: max.height - 6 });
  await expect(win).not.toHaveClass(/is-portfolio-narrow|is-manual-resizing/);
  await expect(page.locator("body")).not.toHaveClass(/is-resizing-window/);
  await expect(win.locator(".panel-divider")).toBeVisible();
});

for (const app of ["windows", "game-progress"]) {
  test(`${app} divider reverses at the visible limit and restores its width after stacking`, async ({
    page,
  }) => {
    const win = await openPortfolio(page, app);
    const panel = win.locator(".selector-panel");
    const divider = win.locator(".panel-divider");
    const { x, y } = await grab(page, divider);
    await expect(page.locator("body")).toHaveClass(/is-resizing-panel/);
    await page.mouse.move(x + 400, y);
    await settleFrames(page);
    const end = await panel.boundingBox();
    await page.mouse.move(x + 392, y);
    await page.mouse.up();
    const reversed = await panel.boundingBox();
    expect(reversed.width).toBeCloseTo(end.width - 8, 0);
    await expect(page.locator("body")).not.toHaveClass(/is-resizing-panel/);
    const grip = await grab(page, win.locator(".portfolio-resize-handle"));
    await page.mouse.move(grip.x - 225, grip.y);
    await page.mouse.up();
    await expect(divider).toBeHidden();
    expect((await panel.boundingBox()).height).toBeLessThanOrEqual(220);
    const narrowGrip = await grab(page, win.locator(".portfolio-resize-handle"));
    await page.mouse.move(narrowGrip.x + 225, narrowGrip.y);
    await page.mouse.up();
    await expect(divider).toBeVisible();
    expect((await panel.boundingBox()).width).toBeCloseTo(reversed.width, 0);
  });
}

for (const selector of [".portfolio-resize-handle", ".panel-divider"]) {
  test(`${selector} releases on a viewport change that stacks the panes`, async ({ page }) => {
    const win = await openPortfolio(page);
    const grip = win.locator(selector);
    await grab(page, grip);
    await expect(win).toHaveClass(/is-manual-resizing/);
    await page.setViewportSize({ width: 600, height: 800 });
    await settleFrames(page);
    await expect(win).not.toHaveClass(/is-manual-resizing/);
    await expect(page.locator("body")).not.toHaveClass(/is-resizing-(window|panel)/);
    await expect(win.locator(".panel-divider")).toBeHidden();
    await page.mouse.up();
  });

  test(`${selector} batches writes, avoids move-time measurements and cancels on blur`, async ({
    page,
  }) => {
    const win = await openPortfolio(page);
    const grip = win.locator(selector);
    const { x, y } = await grab(page, grip);
    const state = await grip.evaluate(
      async (target, { x, y }) => {
        const win = target.closest(".portfolio-window");
        const panel = win.querySelector(".selector-panel");
        const title = win.querySelector(".title-bar");
        const sized = target.matches(".panel-divider") ? panel : win;
        const before = sized.getBoundingClientRect().width;
        let reads = 0;
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight").get;
        Object.defineProperty(title, "offsetHeight", {
          configurable: true,
          get() {
            reads += 1;
            return original.call(this);
          },
        });
        for (const el of [win, panel]) {
          el.getBoundingClientRect = () => {
            reads += 1;
            return Element.prototype.getBoundingClientRect.call(el);
          };
        }
        const initialStyle = sized.getAttribute("style");
        for (let i = 1; i <= 25; i += 1) {
          target.dispatchEvent(
            new PointerEvent("pointermove", {
              pointerId: 1,
              buttons: 1,
              clientX: x + i,
              clientY: y,
            }),
          );
        }
        const deferred = initialStyle === sized.getAttribute("style");
        await new Promise(requestAnimationFrame);
        delete title.offsetHeight;
        delete win.getBoundingClientRect;
        delete panel.getBoundingClientRect;
        const after = sized.getBoundingClientRect().width;
        window.dispatchEvent(new Event("blur"));
        return { deferred, reads, delta: after - before, captured: target.hasPointerCapture(1) };
      },
      { x, y },
    );
    expect(state.deferred).toBe(true);
    expect(state.reads).toBe(0);
    expect(state.delta).toBeCloseTo(25, 0);
    expect(state.captured).toBe(false);
    await expect(page.locator("body")).not.toHaveClass(/is-resizing-(window|panel)/);
    await expect(win).not.toHaveClass(/is-manual-resizing/);
    await page.mouse.up();
  });
}
