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

// C26 (soot out of the icon) is the one real taker. It has its own 5% roll and
// stands outside the random-event scheduler: see Exemptions in
// docs/validation/random-event-frequency.md.

/** Sets the draw C26's launch check makes and counts it; every other draw misses. */
const setLaunchRoll = (page, roll) =>
  page.evaluate((launchRoll) => {
    window.__launchRolls = 0;
    Math.random = () => {
      if (!new Error().stack.includes("launchSelected")) return 0.999999;
      window.__launchRolls += 1;
      return launchRoll;
    };
  }, roll);

/** Presses the icon in the page and reads the result before any timer can run. */
const pressIcon = (page) =>
  page.evaluate(
    ([iconSelector, windowSelector]) => {
      document.querySelector(iconSelector).click();
      return {
        scene: window.IntroEvents.activeId,
        appOpen: !document.querySelector(windowSelector).classList.contains("is-hidden"),
        rolls: window.__launchRolls,
      };
    },
    [icon, about],
  );

const schedulerState = (page) =>
  page.evaluate(() => ({
    onCooldown: window.homeEventRuntime.isRandomEventTriggerOnCooldown(),
    pending: window.homeEventRuntime.randomEventPendingDefinitions.size,
    drawMemory: localStorage.getItem("personalSiteRandomEventDrawsV1"),
  }));

test("the pause on natural events keeps C26 from taking a launch", async ({ page }) => {
  await openHomeDesktop(page, DESKTOP);
  await setLaunchRoll(page, 0);
  expect(await pressIcon(page)).toEqual({ scene: null, appOpen: true, rolls: 0 });
});

test.describe("C26's own roll", () => {
  test.use({ naturalRandomEvents: true });

  test("a winning roll plays the soot, then opens the app, and leaves the scheduler alone", async ({
    page,
  }) => {
    await openHomeDesktop(page, DESKTOP);
    await setLaunchRoll(page, 0.049);
    const before = await schedulerState(page);
    expect(before).toEqual({ onCooldown: false, pending: 0, drawMemory: null });

    expect(await pressIcon(page)).toEqual({ scene: "C26", appOpen: false, rolls: 1 });
    await expect(page.locator(about)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.IntroEvents.activeId)).toBeNull();
    expect(await schedulerState(page)).toEqual(before);

    // The scheduler's cooldown, which holds every scheduled event, does not hold it.
    await page.locator('[data-close="about"]').first().click();
    await expect(page.locator(about)).toBeHidden();
    await page.evaluate(() => window.homeEventRuntime.recordRandomEventTrigger());
    expect((await schedulerState(page)).onCooldown).toBe(true);
    expect(await pressIcon(page)).toEqual({ scene: "C26", appOpen: false, rolls: 2 });
    await expect(page.locator(about)).toBeVisible();
  });

  test("a roll at the chance opens the app at once", async ({ page }) => {
    await openHomeDesktop(page, DESKTOP);
    await setLaunchRoll(page, 0.05);
    expect(await pressIcon(page)).toEqual({ scene: null, appOpen: true, rolls: 1 });
  });
});
