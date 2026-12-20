/**
 * Desktop launch holds in `scripts/home/core/windows.js`.
 *
 * A random event (intro event C26) may take a desktop icon's launch to play
 * first. Only a closed app opened from a desktop icon is offered; the hold
 * opens it later through `open`, which opens at most once. Without a taker the
 * launcher toggles exactly as before.
 */

import { expect, test } from "./deterministic.mjs";
import { openHomeDesktop, REVIEW_VIEWPORTS } from "./helpers/rendered-site.mjs";

const DESKTOP = REVIEW_VIEWPORTS[2];
const icon = '.desktop-icon[data-app="about"]';
const about = "#about-window";

/** Installs a hold that records every offer and takes it while `take` is set. */
const installHold = (page) =>
  page.evaluate(() => {
    window.__offers = [];
    window.__take = true;
    window.homeWindows.holdDesktopLaunches((launch) => {
      window.__offers.push({ appId: launch.appId, icon: launch.icon.id });
      if (window.__take) window.__open = launch.open;
      return window.__take;
    });
  });

test("a taken desktop launch waits for the hold and opens once however often it is released", async ({
  page,
}) => {
  await openHomeDesktop(page, DESKTOP);
  await installHold(page);
  await page.locator(icon).click();
  await expect(page.locator(about)).toBeHidden();
  expect(await page.evaluate(() => window.__offers)).toEqual([
    { appId: "about", icon: "about-app-desktop" },
  ]);
  await page.evaluate(() => {
    window.__open();
    window.__open();
  });
  await expect(page.locator(about)).toBeVisible();
  // An open app is not offered: its icon closes it as before.
  await page.locator(icon).click();
  await expect(page.locator(about)).toBeHidden();
  expect(await page.evaluate(() => window.__offers.length)).toBe(1);
});

test("an untaken launch, the keyboard and the taskbar open the app as before", async ({ page }) => {
  await openHomeDesktop(page, DESKTOP);
  await installHold(page);
  await page.evaluate(() => {
    window.__take = false;
  });
  await page.locator(icon).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(about)).toBeVisible();
  await page.locator('[data-close="about"]').first().click();
  await expect(page.locator(about)).toBeHidden();
  await page.evaluate(() => {
    window.__take = true;
  });
  // Taskbar launches are never offered.
  await page.locator('.taskbar-icon[data-app="about"]').click();
  await expect(page.locator(about)).toBeVisible();
  expect(await page.evaluate(() => window.__offers.length)).toBe(1);
});
