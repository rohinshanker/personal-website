import { expect, test } from "./deterministic.mjs";
import { REVIEW_VIEWPORTS } from "./helpers/rendered-site.mjs";
import { expectVisibleFocusReturn, installMotionSchedulerProbe } from "./helpers/site-settings.mjs";

test.use({ motionNoticeDismissed: false });
const key = "rohin-os-reduce-motion";
const noticeKey = "rohin-os-motion-notice-dismissed";
const notice = (page) => page.locator("#site-settings-notice");
async function boot(page, device = "reduce", choice = null, dismissed = false) {
  await page.emulateMedia({ reducedMotion: device });
  await page.addInitScript(
    ({ key, noticeKey, choice, dismissed }) => {
      Math.random = () => 0.999999;
      if (choice) localStorage.setItem(key, choice);
      if (dismissed) localStorage.setItem(noticeKey, "yes");
    },
    { key, noticeKey, choice, dismissed },
  );
  await page.goto("/home.html");
  await expect
    .poll(() => page.evaluate(() => window.homeActivation?.isHomeEagerRuntimeReady()))
    .toBe(true);
}
async function inViewport(page, target) {
  const rect = await target.boundingBox();
  const taskbar = await page.locator(".taskbar").boundingBox();
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(rect.y + rect.height).toBeLessThanOrEqual(taskbar.y);
}
for (const viewport of REVIEW_VIEWPORTS) {
  test(`settings and notice fit ${viewport.width}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await boot(page);
    await expect(notice(page)).toBeVisible();
    await expect(notice(page).getByRole("button", { name: "Dismiss" })).toBeFocused();
    await inViewport(page, notice(page));
    const front = await notice(page).evaluate((win) => {
      const box = win.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      return { centre: x, topmost: win.contains(document.elementFromPoint(x, y)) };
    });
    expect(front.centre).toBeCloseTo(viewport.width / 2, 0);
    expect(front.topmost).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`notice-${viewport.width}.png`),
    });
    await notice(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(notice(page)).toHaveClass(/is-hidden/);
    // Boot windows cover the desktop launcher below 1280, and the taskbar one is scrolled away.
    await expectVisibleFocusReturn(page, expect, viewport.width >= 1280 ? "launcher" : "start");
    await page.locator('.taskbar-icon[data-app="cursor"]').click();
    const settings = page.locator('[data-app-window="cursor"]');
    await expect(settings).toBeVisible();
    await expect(settings.locator('[data-motion-choice="yes"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(settings).not.toHaveClass(/is-opening/);
    await inViewport(page, settings);
    await page.screenshot({
      path: testInfo.outputPath(`settings-${viewport.width}.png`),
    });
  });
}
for (const [device, choice, dismissed, shows] of [
  ["reduce", null, false, true],
  ["reduce", "yes", false, true],
  ["reduce", "no", false, false],
  ["reduce", null, true, false],
  ["no-preference", null, false, false],
  ["no-preference", "yes", false, false],
]) {
  test(`notice matrix ${device}/${choice}/${dismissed}`, async ({ page }) => {
    await boot(page, device, choice, dismissed);
    await expect(notice(page)).toHaveAttribute("aria-hidden", String(!shows));
    await page.locator('.taskbar-icon[data-app="cursor"]').click();
    await expect(
      page.locator(`[data-motion-choice="${choice || (device === "reduce" ? "yes" : "no")}"]`),
    ).toHaveAttribute("aria-pressed", "true");
  });
}
for (const action of ["Dismiss", "Close", "Escape", "Disable Now"]) {
  test(`notice ${action} persists and returns focus`, async ({ page }) => {
    await boot(page);
    await expect(notice(page)).toBeVisible();
    if (action === "Escape") await page.keyboard.press("Escape");
    else await notice(page).getByRole("button", { name: action, exact: true }).click();
    await expect(notice(page)).toHaveClass(/is-hidden/);
    await expectVisibleFocusReturn(page, expect, "launcher");
    expect(await page.evaluate((key) => localStorage.getItem(key), noticeKey)).toBe("yes");
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(
      action === "Disable Now" ? "no" : null,
    );
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => window.homeActivation?.isHomeEagerRuntimeReady()))
      .toBe(true);
    await expect(notice(page)).toHaveAttribute("aria-hidden", "true");
  });
}
test("buttons apply CSS and script behavior live, persist and synchronize tabs", async ({
  page,
  context,
}) => {
  await boot(page, "reduce", null, true);
  await page.locator('.taskbar-icon[data-app="cursor"]').click();
  const sample = () =>
    page.evaluate(() => {
      let el = document.getElementById("motion-test-scout");
      if (!el) {
        el = document.createElement("div");
        el.id = "motion-test-scout";
        el.className = "credits-scout credits-scout-erwin";
        const frame = document.createElement("div");
        frame.dataset.appWindow = "credits";
        frame.append(el);
        document.body.append(frame);
      }
      return {
        animation: getComputedStyle(el).animationName,
        reduced: window.homeUtil.prefersReducedMotion(),
        matches: window.homeUtil.reducedMotionQuery.matches,
      };
    });
  expect((await sample()).animation).toBe("none");
  await page.locator('[data-motion-choice="no"]').click();
  expect(await sample()).toMatchObject({ reduced: false, matches: false });
  expect((await sample()).animation).not.toBe("none");
  const other = await context.newPage();
  await other.goto("/home.html");
  await expect(other.locator("html")).toHaveAttribute("data-reduce-motion", "no");
  await page.locator('[data-motion-choice="yes"]').click();
  await expect(other.locator("html")).toHaveAttribute("data-reduce-motion", "yes");
  expect((await sample()).animation).toBe("none");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "yes");
});
test("device default follows live changes until a choice is stored", async ({ page }) => {
  await boot(page, "no-preference");
  await page.locator('.taskbar-icon[data-app="cursor"]').click();
  await expect(page.locator('[data-motion-choice="no"]')).toHaveAttribute("aria-pressed", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator('[data-motion-choice="yes"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-motion-choice="no"]').click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "no");
});

test("Disable Now switches subsequent loading cursor animations without reload", async ({
  page,
}) => {
  await page.clock.install();
  await boot(page);
  await expect(notice(page)).toBeVisible();
  await page.evaluate(() => window.RohinCursorRuntime.observeLoading({ isLoading: () => true }));
  const frame = () =>
    page.evaluate(() =>
      [...document.body.classList].find((name) =>
        name.startsWith("is-custom-cursor-loading-frame-"),
      ),
    );
  await page.clock.runFor(32);
  const reducedFrame = await frame();
  expect(reducedFrame).toBeDefined();
  await page.clock.runFor(180);
  expect(await frame()).toBe(reducedFrame);
  await notice(page).getByRole("button", { name: "Disable Now" }).click();
  await page.clock.runFor(32);
  const animatedFrame = await frame();
  await page.clock.runFor(120);
  expect(await frame()).not.toBe(animatedFrame);
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "no");
});
for (const route of ["/", "/modeling/", "/video-editor/"]) {
  test(`shared override applies on ${route} without a notice`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => localStorage.setItem("rohin-os-reduce-motion", "no"));
    await page.goto(route);
    await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "no");
    await expect(notice(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.RohinMotionPreference.query.matches)).toBe(false);
  });
}

test("blocked preference storage still allows dismiss and a page-local choice", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem;
    const set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (key) {
      if (key === "rohin-os-reduce-motion" || key === "rohin-os-motion-notice-dismissed")
        throw new Error("blocked test storage");
      return get.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === "rohin-os-reduce-motion" || key === "rohin-os-motion-notice-dismissed")
        throw new Error("blocked test storage");
      return set.call(this, key, value);
    };
  });
  await boot(page);
  await expect(notice(page)).toBeVisible();
  await page.locator('.taskbar-icon[data-app="cursor"]').click();
  await expect(page.locator('[data-app-window="cursor"]')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  await notice(page).getByRole("button", { name: "Disable Now" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "no");
  await expect(page.locator('[data-motion-choice="no"]')).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(notice(page)).toBeVisible();
  await notice(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(notice(page)).toHaveClass(/is-hidden/);
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "yes");
});

test("Start does not mark a hidden notice as dismissed", async ({ page }) => {
  await boot(page, "no-preference");
  await expect(notice(page)).toBeHidden();
  await page.locator(".start-button").click();
  expect(await page.evaluate((key) => localStorage.getItem(key), noticeKey)).toBeNull();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(notice(page)).toBeVisible();
});

test.describe("notice scheduler interactions", () => {
  test.use({ naturalRandomEvents: true });

  for (const action of ["Dismiss", "Close", "Escape", "Disable Now"]) {
    test(`notice activity stays outside the scheduler through ${action}`, async ({ page }) => {
      await page.clock.install();
      await installMotionSchedulerProbe(page);
      await boot(page);
      await expect(notice(page)).toBeVisible();
      const read = () => page.evaluate(() => window.__motionProbe.state());
      expect((await read()).calls).toEqual([]);
      const before = await read();
      // A link with navigation cancelled still exercises real trusted click and anchor handlers.
      await notice(page).evaluate((win) => {
        const link = document.createElement("a");
        link.textContent = "Scheduler probe link";
        link.href = "#motion-probe";
        link.target = "_blank";
        link.download = "probe";
        link.addEventListener("click", (event) => event.preventDefault());
        win.querySelector(".window-body").append(link);
      });
      await notice(page).getByRole("link", { name: "Scheduler probe link" }).click();
      await page.mouse.wheel(0, 1);
      const bar = await notice(page).locator(".title-bar").boundingBox();
      await page.mouse.move(bar.x + 30, bar.y + 8);
      await page.mouse.down();
      await page.mouse.move(bar.x + 38, bar.y + 8);
      await page.mouse.up();
      await page.evaluate(() => {
        for (const trigger of window.__motionProbe.triggers) {
          window.homeActivity.notifyActivity(trigger, { appId: "motion-notice" });
        }
        window.homeEventRuntime.recordGeneralRandomEventClick({ appId: "motion-notice" });
      });
      if (action === "Escape") {
        await notice(page).getByRole("button", { name: "Dismiss" }).focus();
        await page.keyboard.press("Escape");
      } else await notice(page).getByRole("button", { name: action, exact: true }).click();
      await page.clock.runFor(32);
      await expect(notice(page)).toHaveClass(/is-hidden/);
      const after = await read();
      expect(after.calls).toEqual([]);
      expect(after.runs).toBe(0);
      expect(after.clicks).toBe(before.clicks);
      expect(after.idleTimer).toBe(before.idleTimer);
      await page.evaluate(() => window.__motionProbe.restore());
    });
  }

  test("the notice preserves the previous app dwell timer", async ({ page }) => {
    await page.clock.install();
    await installMotionSchedulerProbe(page);
    await boot(page);
    await expect(notice(page)).toBeVisible();
    const before = await page.evaluate(() => {
      window.homeWindows.bringWindowToFront(document.querySelector('[data-app-window="about"]'));
      return window.__motionProbe.state();
    });
    await page.clock.runFor(1000);
    const after = await page.evaluate(() => {
      window.homeWindows.bringWindowToFront(document.getElementById("site-settings-notice"));
      return window.__motionProbe.state();
    });
    expect(before.dwellApp).toBe("about");
    expect(before.dwellTimer).not.toBeNull();
    expect(after.dwellApp).toBe("about");
    expect(after.dwellTimer).toBe(before.dwellTimer);
    expect(after.dwellStarted).toBe(before.dwellStarted);
    await page.clock.runFor(119_001);
    const calls = await page.evaluate(() => window.__motionProbe.state().calls);
    expect(calls).toContainEqual({ triggerName: "appDwell", appId: "about" });
    expect(calls.some((call) => call.appId === "motion-notice")).toBe(false);
    await page.evaluate(() => window.__motionProbe.restore());
  });

  test("a natural event can start while the notice remains open", async ({ page }) => {
    await page.clock.install();
    await installMotionSchedulerProbe(page);
    await boot(page);
    await expect(notice(page)).toBeVisible();
    expect(await page.evaluate(() => window.homeActivity.notifyActivity("motionNatural"))).toBe(
      true,
    );
    await page.clock.runFor(32);
    await expect.poll(() => page.evaluate(() => window.__motionProbe.state().runs)).toBe(1);
    await expect(notice(page)).toBeVisible();
    await page.evaluate(() => window.__motionProbe.restore());
  });
});

test("Rohin Neko avatars follow motion changes in both directions", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() =>
    localStorage.setItem(
      "personalSitePlayerProfileV1",
      JSON.stringify({
        id: "player-rohin-neko",
        name: "rohin ^.^",
        icon: "assets/neko-assets/sprites/yawn1.png",
        rerollCount: 0,
      }),
    ),
  );
  await boot(page);
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await page.evaluate(() => {
    const image = document.createElement("img");
    image.id = "motion-avatar";
    image.dataset.rohinNekoAvatar = "true";
    image.src = "assets/neko-assets/sprites/yawn1.png";
    image.alt = "";
    document.body.append(image);
    Math.random = () => 0;
  });
  const avatar = page.locator("#motion-avatar");
  await notice(page).getByRole("button", { name: "Disable Now" }).click();
  await expect(avatar).toHaveAttribute("src", /sleep1\.png$/);
  await page.clock.runFor(800);
  await expect(avatar).toHaveAttribute("src", /sleep2\.png$/);
  await page.evaluate(() => {
    Math.random = () => 0.999999;
  });
  await page.locator('.taskbar-icon[data-app="cursor"]').click();
  await page
    .locator('[data-app-window="cursor"]')
    .dispatchEvent("animationend", { animationName: "retro-window-open" });
  await page.locator('[data-motion-choice="yes"]').click();
  await expect(avatar).toHaveAttribute("src", /yawn1\.png$/);
  await page.clock.runFor(1600);
  await expect(avatar).toHaveAttribute("src", /yawn1\.png$/);
  await page.evaluate(() => {
    Math.random = () => 0;
  });
  await page.locator('[data-motion-choice="no"]').click();
  await expect(avatar).toHaveAttribute("src", /sleep1\.png$/);
  await page.clock.runFor(800);
  await expect(avatar).toHaveAttribute("src", /sleep2\.png$/);
});

test("a missing focus-return dialog is a safe no-op", async ({ page }) => {
  await boot(page, "no-preference");
  await page.evaluate(() => window.homeWindows.openFocusReturnDialog("missing-dialog"));
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "no");
});
