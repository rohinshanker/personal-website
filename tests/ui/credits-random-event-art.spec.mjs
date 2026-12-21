import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { openApp, openHomeDesktop } from "./helpers/rendered-site.mjs";

const fullyVisible = (row) =>
  row.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const body = element.closest(".window-body");
    const bounds = body.getBoundingClientRect();
    const taskbar = document.querySelector(".taskbar").getBoundingClientRect();
    return (
      rect.top >= bounds.top - 1 &&
      rect.bottom <= Math.min(bounds.bottom, taskbar.top) + 1 &&
      rect.left >= bounds.left - 1 &&
      rect.right <= bounds.right + 1 &&
      body.scrollWidth <= body.clientWidth
    );
  });

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    test(`Credits art ${viewport.width} ${reducedMotion}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ reducedMotion });
      const requests = [];
      page.on("request", (request) => {
        if (request.url().includes("/random-events/")) requests.push(request.url());
      });
      await openHomeDesktop(page, viewport);
      expect(requests).toEqual([]);
      const win = await openApp(page, "credits");
      const rows = win.locator("[data-art-credit]");
      await expect(rows).toHaveCount(10);
      const bounds = await win.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const bar = document.querySelector(".taskbar").getBoundingClientRect();
        return {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          taskbar: bar.top,
        };
      });
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(viewport.width);
      expect(bounds.bottom).toBeLessThanOrEqual(bounds.taskbar);
      const body = win.locator(".credits-body");
      const bodyBox = await body.boundingBox();
      await page.mouse.move(bodyBox.x + bodyBox.width / 2, bodyBox.y + bodyBox.height / 2);
      await page.mouse.wheel(0, 10000);
      await expect.poll(() => fullyVisible(rows.last())).toBe(true);
      await page.screenshot({ path: testInfo.outputPath("credits-wheel-bottom.png") });
      for (const row of await win.locator(".credits-line").all()) {
        await row.scrollIntoViewIfNeeded();
        expect(await fullyVisible(row)).toBe(true);
      }
      await body.evaluate((element) => {
        element.scrollTop = 0;
      });
      await win.getByRole("button", { name: "Close", exact: true }).focus();
      for (const link of await win.locator("a").all()) {
        await page.keyboard.press("Tab");
        await expect(link).toBeFocused();
        await expect.poll(() => fullyVisible(link)).toBe(true);
      }
      expect(await fullyVisible(rows.last())).toBe(true);
      await page.screenshot({ path: testInfo.outputPath("credits-keyboard-bottom.png") });
      await expect.poll(() => requests.filter((url) => url.includes("-idle.png")).length).toBe(9);
      for (const icon of await win.locator(".credits-scout").all()) {
        const result = await icon.evaluate(async (element) => {
          const positions = new Set();
          const start = performance.now();
          await new Promise((resolve) => {
            const sample = () => {
              positions.add(getComputedStyle(element).backgroundPositionX);
              if (performance.now() - start >= 1100) resolve();
              else requestAnimationFrame(sample);
            };
            sample();
          });
          return { count: positions.size, name: getComputedStyle(element).animationName };
        });
        if (reducedMotion === "reduce") expect(result).toEqual({ count: 1, name: "none" });
        else expect(result.count).toBeGreaterThan(1);
      }
      expect(await scanForViolations(page, testInfo, "credits")).toEqual([]);
      await rows.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("credits-top.png") });
      await rows.last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("credits-bottom.png") });
    });
  }
}
