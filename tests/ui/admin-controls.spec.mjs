import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./deterministic.mjs";

test.setTimeout(150_000);

const homeUrl = process.env.PLAYWRIGHT_HOME_URL || "/home.html";
const storageKey = "personalSiteAdminControlsV1";
const resetPendingKey = "personalSiteAdminControlsResetPendingV1";
const profileStorageKey = "personalSitePlayerProfileV1";
const administratorProofStorageKey = "personalSiteAdministratorProofV1";
const administratorProfile = Object.freeze({
  id: "player-rohin-neko",
  name: "rohin ^.^",
  icon: "assets/neko-assets/sprites/yawn1.png",
  rerollCount: 0,
});
const administratorProof = `${"a".repeat(32)}.${"b".repeat(32)}`;
const bulkSystemAlertEventIds = Object.freeze([
  "debug-system-alert-substack-reminder",
  "debug-system-alert-goldfish",
  "debug-system-alert-browser-infected",
  "debug-system-alert-operation-unsupported",
  "debug-system-alert-time-warning",
  "debug-system-alert-question-everything",
  "debug-system-alert-degrees",
  "debug-system-alert-comdex",
  "debug-system-alert-battery",
  "debug-system-alert-tabs",
  "debug-system-alert-eye-strain",
  "debug-system-alert-social-media",
  "debug-system-alert-language",
  "debug-system-alert-radio-waves",
  "debug-system-alert-cereal",
  "debug-system-alert-keys",
  "debug-system-alert-photos",
]);
const viewports = [
  { name: "short-mobile", width: 320, height: 568 },
  { name: "mobile", width: 375, height: 812 },
  { name: "short-landscape", width: 568, height: 320 },
  { name: "seed-breakpoint-stacked", width: 560, height: 800 },
  { name: "seed-breakpoint-inline", width: 561, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
  { name: "wide", width: 1440, height: 900 },
];

const preparePage = async (
  page,
  { administratorAccess = "valid", spyOnOrchestratedEvents = false } = {},
) => {
  // The fixture already fails the test on console errors, page exceptions and
  // failed requests. A write to any backend is this spec's own concern.
  const mutatingRequests = [];
  page.on("request", (request) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      mutatingRequests.push(`${request.method()} ${request.url()}`);
    }
  });

  await page.addInitScript(
    ({ access, profile, profileKey, proof, proofKey, spy }) => {
      const initializedKey = "admin-controls-playwright-initialized";
      const firstInitialization = sessionStorage.getItem(initializedKey) !== "true";
      if (firstInitialization) {
        localStorage.clear();
        localStorage.setItem("rohin-os-motion-notice-dismissed", "yes");
        sessionStorage.clear();
        sessionStorage.setItem(initializedKey, "true");
        if (access === "valid" || access === "expired") {
          localStorage.setItem(profileKey, JSON.stringify(profile));
          sessionStorage.setItem(
            proofKey,
            JSON.stringify({
              proof,
              expiresAt: new Date(
                Date.now() + (access === "expired" ? -60_000 : 60 * 60_000),
              ).toISOString(),
            }),
          );
        }
      }
      Math.random = () => 0.999999;

      if (!spy) return;
      window.__adminOrchestratedEventCalls = [];
      let runtime;
      Object.defineProperty(window, "rohinAdminOrchestrator", {
        configurable: true,
        get: () => runtime,
        set: (value) => {
          runtime = Object.freeze({
            ...value,
            runEvent: async (eventId) => {
              window.__adminOrchestratedEventCalls.push(eventId);
              return { ok: true, message: `Triggered ${eventId}.` };
            },
            runRandomEvent: async () => {
              window.__adminOrchestratedEventCalls.push("__random__");
              return { ok: true, message: "Triggered a repeat-safe random event." };
            },
          });
        },
      });
    },
    {
      access: administratorAccess,
      profile: administratorProfile,
      profileKey: profileStorageKey,
      proof: administratorProof,
      proofKey: administratorProofStorageKey,
      spy: spyOnOrchestratedEvents,
    },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(homeUrl, { waitUntil: "domcontentloaded" });

  return { mutatingRequests };
};

const finishWindowAnimation = async (win, animationName) => {
  await win.dispatchEvent("animationend", { animationName });
  await expect(win).not.toHaveClass(
    new RegExp(animationName === "retro-window-open" ? "is-opening" : "is-closing"),
  );
};

const openAdmin = async (page) => {
  const launcher = page.locator('.taskbar-icon[data-app="admin-controls"]');
  const win = page.locator("#admin-controls-window");
  await launcher.scrollIntoViewIfNeeded();
  await launcher.click();
  await expect(win).toBeVisible();
  await finishWindowAnimation(win, "retro-window-open");
  await expect(win).toHaveAttribute("aria-hidden", "false");
  await expect(page.locator("body")).toHaveClass(/is-admin-controls-open/);
  return { launcher, win };
};

const closeAdmin = async (page) => {
  const launcher = page.locator('.taskbar-icon[data-app="admin-controls"]');
  const win = page.locator("#admin-controls-window");
  await win.getByRole("button", { name: "Close" }).click();
  await expect(win).toHaveAttribute("aria-hidden", "true");
  await finishWindowAnimation(win, "retro-window-close");
  await expect(win).toBeHidden();
  await expect(page.locator("body")).not.toHaveClass(/is-admin-controls-open/);
  await expect(launcher).toBeFocused();
};

const selectAdminTab = async (page, tab) => {
  const button = page.locator(`[data-admin-tab="${tab}"]`);
  const panel = page.locator(`[data-admin-panel="${tab}"]`);
  await button.click();
  await expect(button).toHaveAttribute("aria-selected", "true");
  await expect(panel).toBeVisible();
  return panel;
};

const setLabeledToggle = async (page, id, checked) => {
  const control = page.locator(`#${id}`);
  if ((await control.isChecked()) !== checked) {
    await page.locator(`label[for="${id}"]`).click();
  }
  if (checked) {
    await expect(control).toBeChecked();
  } else {
    await expect(control).not.toBeChecked();
  }
};

const closeManagedWindow = async (win, button) => {
  await button.click();
  await expect(win).toHaveAttribute("aria-hidden", "true");
  await finishWindowAnimation(win, "retro-window-close");
  await expect(win).toBeHidden();
};

test.describe("event scheduler enabled", () => {
  // The no-event assertions here must be able to fail, so the scheduler runs.
  test.use({ naturalRandomEvents: true });

  test("Admin launchers show only the stand-in without an active Administrator session", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const { mutatingRequests } = await preparePage(page, { administratorAccess: "none" });
    await page.locator("#about-window").evaluate((element) => {
      element.classList.remove("is-opening", "is-closing");
      element.classList.add("is-hidden");
      element.setAttribute("aria-hidden", "true");
    });

    const fullAdmin = page.locator("#admin-controls-window");
    const standIn = page.locator("#admin-controls-stand-in-window");
    const standInIcon = standIn.locator('img[src="assets/app-icons/ico/program_manager.ico"]');
    const ok = page.locator("#admin-controls-stand-in-ok");
    const launchers = {
      desktop: page.locator('.desktop-icon[data-app="admin-controls"]'),
      dock: page.locator('.taskbar-icon[data-app="admin-controls"]'),
    };

    for (const [index, viewport] of viewports.entries()) {
      await test.step(viewport.name, async () => {
        await page.setViewportSize(viewport);
        const launcher = index % 2 === 0 ? launchers.desktop : launchers.dock;
        await launcher.scrollIntoViewIfNeeded();
        await launcher.focus();
        await launcher.press(index % 2 === 0 ? "Enter" : "Space");

        await expect(standIn).toBeVisible();
        await finishWindowAnimation(standIn, "retro-window-open");
        await expect(standIn).toHaveAttribute("role", "alertdialog");
        await expect(standIn).toHaveAccessibleName("Admin Controls");
        await expect(standIn).toHaveAccessibleDescription("nothing to see here...");
        await expect(fullAdmin).toBeHidden();
        await expect(fullAdmin).toHaveAttribute("aria-hidden", "true");
        await expect(page.locator("body")).not.toHaveClass(/is-admin-controls-open/);
        await expect(ok).toBeFocused();
        await expect(standInIcon).toBeVisible();
        await expect(standInIcon).toHaveCSS("width", "48px");
        await expect(standInIcon).toHaveCSS("height", "48px");
        expect(
          await standInIcon.evaluate((image) => image.complete && image.naturalWidth > 0),
        ).toBe(true);
        await expect(standIn.locator(".random-alert-actions")).toHaveCSS(
          "justify-content",
          "flex-end",
        );

        const metrics = await standIn.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const icon = element.querySelector("img").getBoundingClientRect();
          const action = element
            .querySelector("#admin-controls-stand-in-ok")
            .getBoundingClientRect();
          const taskbarTop = document.querySelector(".taskbar").getBoundingClientRect().top;
          return {
            actionBottom: action.bottom,
            actionRight: action.right,
            bottom: rect.bottom,
            documentOverflow: document.documentElement.scrollWidth > window.innerWidth,
            iconHeight: icon.height,
            iconWidth: icon.width,
            left: rect.left,
            right: rect.right,
            taskbarTop,
            top: rect.top,
            viewportWidth: window.innerWidth,
          };
        });
        expect(metrics.left).toBeGreaterThanOrEqual(0);
        expect(metrics.top).toBeGreaterThanOrEqual(0);
        expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 0.6);
        expect(metrics.bottom).toBeLessThanOrEqual(metrics.taskbarTop + 0.6);
        expect(metrics.actionRight).toBeLessThanOrEqual(metrics.right);
        expect(metrics.actionBottom).toBeLessThanOrEqual(metrics.bottom);
        expect(metrics.iconWidth).toBeGreaterThanOrEqual(46);
        expect(metrics.iconWidth).toBeLessThanOrEqual(51);
        expect(metrics.iconHeight).toBeGreaterThanOrEqual(46);
        expect(metrics.iconHeight).toBeLessThanOrEqual(51);
        expect(metrics.documentOverflow).toBe(false);
        await expect(page.locator("#debug-system-alert-window")).toBeHidden();
        await expect(page.locator("#neko-stream-alert-window")).toBeHidden();

        if (index % 2 === 0) {
          await ok.click();
        } else {
          await page.keyboard.press("Escape");
        }
        await expect(standIn).toHaveAttribute("aria-hidden", "true");
        await finishWindowAnimation(standIn, "retro-window-close");
        await expect(standIn).toBeHidden();
        await expect(launcher).toBeFocused();
      });
    }

    expect(mutatingRequests).toEqual([]);
    expect(
      await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .map((entry) => new URL(entry.name).pathname)
          .filter((path) => path.includes("admin-controls") || path.includes("admin/orchestrator")),
      ),
    ).toEqual([]);
  });
});

test("an expired Administrator proof is purged and cannot expose Admin Controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { mutatingRequests } = await preparePage(page, { administratorAccess: "expired" });
  const launcher = page.locator('.taskbar-icon[data-app="admin-controls"]');
  await launcher.scrollIntoViewIfNeeded();
  await launcher.click();

  await expect(page.locator("#admin-controls-stand-in-window")).toBeVisible();
  await expect(page.locator("#admin-controls-window")).toBeHidden();
  expect(
    await page.evaluate(
      (proofKey) => sessionStorage.getItem(proofKey),
      administratorProofStorageKey,
    ),
  ).toBeNull();
  expect(mutatingRequests).toEqual([]);
});

/**
 * Counts the page-wide subtree observers and reports whether media playback is
 * wrapped, so a visitor's cost can be measured rather than inferred.
 */
const watchPageObservation = (page) =>
  page.addInitScript(() => {
    const nativeObserve = MutationObserver.prototype.observe;
    window.__bodySubtreeObservers = 0;
    MutationObserver.prototype.observe = function observe(target, options) {
      if (target === document.body && options?.childList && options?.subtree) {
        window.__bodySubtreeObservers += 1;
      }
      return nativeObserve.call(this, target, options);
    };
  });

const readPageObservation = (page) =>
  page.evaluate(() => ({
    bodySubtreeObservers: window.__bodySubtreeObservers,
    mediaPlayPatched: HTMLMediaElement.prototype.play.name === "adminControlledMediaPlay",
  }));

test("Admin observation and the media patch wait for the window to open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await watchPageObservation(page);
  const { mutatingRequests } = await preparePage(page);
  await expect(page.locator("#admin-controls-window")).toBeHidden();

  const beforeOpen = await readPageObservation(page);
  expect(beforeOpen.mediaPlayPatched).toBe(false);
  expect(beforeOpen.bodySubtreeObservers).toBe(0);

  await openAdmin(page);
  const afterOpen = await readPageObservation(page);
  expect(afterOpen.mediaPlayPatched).toBe(true);
  expect(afterOpen.bodySubtreeObservers).toBe(1);

  await closeAdmin(page);
  await openAdmin(page);
  const afterReopen = await readPageObservation(page);
  expect(afterReopen.bodySubtreeObservers).toBe(
    afterOpen.bodySubtreeObservers,
    "Reopening must reuse the observer rather than attach another.",
  );

  expect(mutatingRequests).toEqual([]);
});

test("a restored Admin session that mutes media observes the page without opening", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await watchPageObservation(page);
  await page.addInitScript(
    ({ key, state }) => {
      const seedKey = "admin-controls-muted-state-seeded";
      if (sessionStorage.getItem(seedKey) === "true") return;
      sessionStorage.setItem(seedKey, "true");
      localStorage.setItem(key, JSON.stringify(state));
    },
    { key: storageKey, state: { version: 1, audio: false } },
  );
  const { mutatingRequests } = await preparePage(page);

  await expect(page.locator("#admin-controls-window")).toBeHidden();
  await expect(page.locator("body")).toHaveClass(/is-admin-audio-off/);
  const observation = await readPageObservation(page);
  expect(observation.mediaPlayPatched).toBe(true);
  expect(observation.bodySubtreeObservers).toBeGreaterThan(0);

  expect(mutatingRequests).toEqual([]);
});

test("Admin Controls stays contained, scrollable, and keyboard accessible", async ({ page }) => {
  const { mutatingRequests } = await preparePage(page);
  const launcher = page.locator('.taskbar-icon[data-app="admin-controls"]');
  const desktopLauncher = page.locator('.desktop-icon[data-app="admin-controls"]');
  const launcherIcon = launcher.locator("img");
  const desktopLauncherIcon = desktopLauncher.locator("img");
  const dockGithub = page.locator(".taskbar-icon[data-github-shortcut]");
  const desktopGithub = page.locator(".desktop-icon[data-github-shortcut]");

  for (const candidate of [desktopLauncher, launcher]) {
    await expect(candidate).toHaveCount(1);
    await expect(candidate).toHaveAccessibleName("Admin");
    await expect(candidate).toHaveAttribute("aria-haspopup", "dialog");
    await expect(candidate).toHaveAttribute(
      "aria-controls",
      "admin-controls-window admin-controls-stand-in-window",
    );
  }
  for (const icon of [desktopLauncherIcon, launcherIcon]) {
    await expect(icon).toHaveAttribute("src", "assets/app-icons/ico/program_manager.ico");
    expect(await icon.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
  }
  expect(
    await launcher.evaluate((element) =>
      element.nextElementSibling?.hasAttribute("data-github-shortcut"),
    ),
  ).toBe(true);
  expect(
    await desktopLauncher.evaluate((element) =>
      element.nextElementSibling?.hasAttribute("data-github-shortcut"),
    ),
  ).toBe(true);
  expect(await dockGithub.evaluate((element) => element.nextElementSibling === null)).toBe(true);
  expect(await desktopGithub.evaluate((element) => element.nextElementSibling === null)).toBe(true);

  await page.setViewportSize({ width: 1280, height: 800 });
  const aboutWindow = page.locator("#about-window");
  await aboutWindow.evaluate((element) => {
    element.classList.remove("is-opening", "is-closing");
    element.classList.add("is-hidden");
    element.setAttribute("aria-hidden", "true");
  });
  await expect(aboutWindow).toBeHidden();
  const adminWindow = page.locator("#admin-controls-window");
  await desktopLauncher.focus();
  await desktopLauncher.press("Enter");
  await expect(adminWindow).toBeVisible();
  await finishWindowAnimation(adminWindow, "retro-window-open");
  await expect(page.locator('[data-admin-tab="run"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(adminWindow).toHaveAttribute("aria-hidden", "true");
  await finishWindowAnimation(adminWindow, "retro-window-close");
  await expect(adminWindow).toBeHidden();
  await expect(desktopLauncher).toBeFocused();

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize(viewport);
      const { win } = await openAdmin(page);
      await expect(win).toHaveAccessibleName("Admin Controls");
      await expect(win).toHaveAttribute("role", "dialog");

      for (const tab of ["run", "events", "bindings", "capture"]) {
        await selectAdminTab(page, tab);
      }
      await selectAdminTab(page, "events");
      await page.locator("#admin-event-list").selectOption("dodging-popup-alert");
      const previewMetrics = await page.locator("#admin-panel-events").evaluate((panel) => {
        const browser = panel.querySelector(".admin-event-browser");
        const preview = panel.querySelector("#admin-event-preview");
        const browserStyle = getComputedStyle(browser);
        const previewBounds = preview.getBoundingClientRect();
        const panelBounds = panel.getBoundingClientRect();
        return {
          columnCount: browserStyle.gridTemplateColumns.split(/\s+/).filter(Boolean).length,
          panelClientWidth: panel.clientWidth,
          panelScrollWidth: panel.scrollWidth,
          previewCount: preview.shadowRoot.querySelectorAll(
            '[data-admin-event-preview-window="dodging-popup-alert"]',
          ).length,
          previewLeft: previewBounds.left,
          previewRight: previewBounds.right,
          panelLeft: panelBounds.left,
          panelRight: panelBounds.right,
        };
      });
      expect(previewMetrics.columnCount).toBe(viewport.width <= 480 ? 1 : 2);
      expect(previewMetrics.panelScrollWidth).toBeLessThanOrEqual(previewMetrics.panelClientWidth);
      expect(previewMetrics.previewCount).toBe(1);
      expect(previewMetrics.previewLeft).toBeGreaterThanOrEqual(previewMetrics.panelLeft - 0.6);
      expect(previewMetrics.previewRight).toBeLessThanOrEqual(previewMetrics.panelRight + 0.6);
      await selectAdminTab(page, "capture");
      const seedInput = page.locator("#admin-sequence-seed");
      const seedMenu = page.locator("#admin-seed-menu");
      await seedInput.click();
      await expect(seedMenu).toBeVisible();
      const seedMenuMetrics = await page.locator("#admin-panel-capture").evaluate((panel) => {
        const menu = panel.querySelector("#admin-seed-menu");
        const seedRow = panel.querySelector(".admin-seed-row");
        const menuBounds = menu.getBoundingClientRect();
        const panelBounds = panel.getBoundingClientRect();
        return {
          documentOverflow:
            document.documentElement.scrollWidth > document.documentElement.clientWidth,
          menuBottom: menuBounds.bottom,
          menuLeft: menuBounds.left,
          menuRight: menuBounds.right,
          menuTop: menuBounds.top,
          panelBottom: panelBounds.bottom,
          panelLeft: panelBounds.left,
          panelRight: panelBounds.right,
          panelTop: panelBounds.top,
          seedRowColumnCount: getComputedStyle(seedRow)
            .gridTemplateColumns.split(/\s+/)
            .filter(Boolean).length,
        };
      });
      expect(seedMenuMetrics.documentOverflow).toBe(false);
      expect(seedMenuMetrics.menuLeft).toBeGreaterThanOrEqual(seedMenuMetrics.panelLeft - 0.6);
      expect(seedMenuMetrics.menuRight).toBeLessThanOrEqual(seedMenuMetrics.panelRight + 0.6);
      expect(seedMenuMetrics.menuTop).toBeGreaterThanOrEqual(seedMenuMetrics.panelTop - 0.6);
      expect(seedMenuMetrics.menuBottom).toBeLessThanOrEqual(seedMenuMetrics.panelBottom + 0.6);
      expect(seedMenuMetrics.seedRowColumnCount).toBe(viewport.width <= 560 ? 1 : 2);
      await seedInput.press("Escape");
      await expect(seedMenu).toBeHidden();
      await selectAdminTab(page, "run");

      const metrics = await win.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const body = element.querySelector("#admin-controls-body");
        const tabs = element.querySelector(".admin-controls-tabs").getBoundingClientRect();
        const panel = element.querySelector(".admin-controls-panel:not([hidden])");
        const panelRect = panel.getBoundingClientRect();
        const taskbarTop = document.querySelector(".taskbar").getBoundingClientRect().top;
        return {
          bodyClientHeight: body.clientHeight,
          bodyScrollHeight: body.scrollHeight,
          bottom: rect.bottom,
          documentOverflow:
            document.documentElement.scrollWidth > document.documentElement.clientWidth,
          left: rect.left,
          panelLeft: panelRect.left,
          panelRight: panelRect.right,
          panelShadow: getComputedStyle(panel).boxShadow,
          raisedControlShadow: getComputedStyle(
            element.querySelector('[data-admin-preset="game-win"]'),
          ).boxShadow,
          right: rect.right,
          tabsBottom: tabs.bottom,
          tabsLeft: tabs.left,
          tabsRight: tabs.right,
          panelTop: panelRect.top,
          taskbarTop,
          top: rect.top,
        };
      });
      expect(metrics.left).toBeGreaterThanOrEqual(0);
      expect(metrics.top).toBeGreaterThanOrEqual(0);
      expect(metrics.right).toBeLessThanOrEqual(viewport.width + 0.6);
      expect(metrics.bottom).toBeLessThanOrEqual(metrics.taskbarTop + 0.6);
      expect(metrics.bodyScrollHeight).toBeGreaterThanOrEqual(metrics.bodyClientHeight);
      expect(metrics.documentOverflow).toBe(false);
      expect(Math.abs(metrics.tabsLeft - metrics.panelLeft)).toBeLessThanOrEqual(0.6);
      expect(Math.abs(metrics.tabsRight - metrics.panelRight)).toBeLessThanOrEqual(0.6);
      expect(metrics.tabsBottom).toBeGreaterThanOrEqual(metrics.panelTop);
      expect(metrics.tabsBottom).toBeLessThanOrEqual(metrics.panelTop + 3);
      expect(metrics.panelShadow).toBe(metrics.raisedControlShadow);

      if (["mobile", "short-landscape", "wide"].includes(viewport.name)) {
      }

      if (viewport.name === "mobile") {
        await page.keyboard.press("Escape");
        await expect(win).toHaveAttribute("aria-hidden", "true");
        await finishWindowAnimation(win, "retro-window-close");
        await expect(launcher).toBeFocused();
      } else {
        await closeAdmin(page);
      }

      await dockGithub.scrollIntoViewIfNeeded();
      const launcherMetrics = await page.locator(".taskbar-apps").evaluate((strip) => {
        const bounds = (element) => {
          const rect = element.getBoundingClientRect();
          return { bottom: rect.bottom, left: rect.left, right: rect.right, top: rect.top };
        };
        return {
          admin: bounds(strip.querySelector('[data-app="admin-controls"]')),
          desktopAdmin: bounds(document.querySelector('.desktop-icon[data-app="admin-controls"]')),
          desktopGithub: bounds(document.querySelector(".desktop-icon[data-github-shortcut]")),
          github: bounds(strip.querySelector("[data-github-shortcut]")),
          strip: bounds(strip),
          taskbarTop: document.querySelector(".taskbar").getBoundingClientRect().top,
        };
      });
      expect(launcherMetrics.admin.left).toBeGreaterThanOrEqual(launcherMetrics.strip.left - 0.6);
      expect(launcherMetrics.github.right).toBeLessThanOrEqual(launcherMetrics.strip.right + 0.6);
      expect(launcherMetrics.admin.right).toBeLessThanOrEqual(launcherMetrics.github.left + 0.6);
      for (const desktopIcon of [launcherMetrics.desktopAdmin, launcherMetrics.desktopGithub]) {
        expect(desktopIcon.left).toBeGreaterThanOrEqual(0);
        expect(desktopIcon.right).toBeLessThanOrEqual(viewport.width + 0.6);
        expect(desktopIcon.top).toBeGreaterThanOrEqual(0);
        expect(desktopIcon.bottom).toBeLessThanOrEqual(launcherMetrics.taskbarTop + 0.6);
      }

      if (["short-mobile", "mobile", "desktop", "wide"].includes(viewport.name)) {
      }
    });
  }

  expect(mutatingRequests).toEqual([]);
});

test.describe("event scheduler enabled", () => {
  // The no-event assertions here must be able to fail, so the scheduler runs.
  test.use({ naturalRandomEvents: true });

  test("direct events and fixed seeded controls run locally without duplicate natural events", async ({
    page,
  }) => {
    const { mutatingRequests } = await preparePage(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect(
      await page.locator("#admin-event-preview").evaluate((preview) => preview.shadowRoot === null),
    ).toBe(true);
    await openAdmin(page);

    await selectAdminTab(page, "events");
    const eventList = page.locator("#admin-event-list");
    const eventPreview = page.locator("#admin-event-preview");
    await expect(eventPreview).toHaveRole("img");
    const withoutWindowPreview = await page.evaluate(() =>
      window.rohinAdminOrchestrator
        .listEvents()
        .filter(
          (event) =>
            !(window.rohinAdminOrchestrator.createEventPreview(event.id) instanceof Element),
        )
        .map((event) => event.id),
    );
    // Whole-page events and the desktop intro scenes have a trigger, without a window preview.
    const introScenes = withoutWindowPreview.filter((id) => id.startsWith("intro-c"));
    expect(introScenes).toHaveLength(28);
    expect(withoutWindowPreview.filter((id) => !introScenes.includes(id))).toEqual([
      "earthquake",
      "onett-car",
    ]);
    for (const eventId of ["intro-c08-pawprints", "earthquake"]) {
      await eventList.selectOption(eventId);
      await expect(eventPreview.locator(".admin-event-preview-empty")).toHaveText(
        "This event does not have a window preview.",
      );
    }
    const eventLabels = await eventList.locator("option").allTextContents();
    expect(eventLabels[0]).toBe("Random");
    await expect(eventList.locator('option[value="__random__"]')).toHaveCount(1);
    const bulkSystemAlertCounts = await page.evaluate(
      (eventIds) =>
        Object.fromEntries(
          eventIds.map((eventId) => [
            eventId,
            window.rohinAdminOrchestrator
              .listEvents()
              .filter((eventDefinition) => eventDefinition.id === eventId).length,
          ]),
        ),
      bulkSystemAlertEventIds,
    );
    expect(bulkSystemAlertCounts).toEqual(
      Object.fromEntries(bulkSystemAlertEventIds.map((eventId) => [eventId, 1])),
    );
    for (const eventId of bulkSystemAlertEventIds) {
      await expect(eventList.locator(`option[value="${eventId}"]`)).toHaveCount(1);
    }
    const annoyingLabels = eventLabels.filter((label) => label.startsWith("Annoying "));
    expect(annoyingLabels).toEqual([
      "Annoying Dodging Popup Alert",
      "Annoying System Alert",
      "Annoying Vanishing Popup Alert",
    ]);
    expect(
      eventLabels.indexOf(annoyingLabels.at(-1)) - eventLabels.indexOf(annoyingLabels[0]),
    ).toBe(2);

    await eventList.selectOption("__random__");
    await expect(eventPreview).toHaveAttribute("aria-label", "First window preview: Random");
    await expect(eventPreview.locator(".admin-event-preview-empty")).toHaveText(
      "An eligible event is chosen when Random is triggered.",
    );
    await page.locator("#admin-add-cue").click();
    await selectAdminTab(page, "capture");
    await expect(page.locator("#admin-shot-list")).toContainText("Random");
    await selectAdminTab(page, "events");

    await eventList.selectOption("dodging-popup-alert");
    await expect(eventPreview).toHaveAttribute(
      "aria-label",
      "First window preview: Annoying Dodging Popup Alert",
    );
    await expect(
      eventPreview.locator('[data-admin-event-preview-window="dodging-popup-alert"]'),
    ).toBeVisible();
    await expect(eventPreview.locator("#dodging-popup-window")).toContainText(
      "Is this popup annoying?",
    );
    await expect(eventPreview.locator("#dodging-popup-window")).toHaveAttribute("inert", "");
    await expect(eventPreview.locator("#dodging-popup-window")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await expect(eventPreview.locator(".admin-event-preview-stage")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await expect(eventPreview.getByRole("button")).toHaveCount(0);
    expect(await eventPreview.ariaSnapshot()).not.toContain("button");
    // The live window is a named dialog; its decorative copy carries none of that.
    await expect(
      page.locator("#dodging-popup-window:not([data-admin-event-preview-window])"),
    ).toHaveAttribute("role", "dialog");
    for (const attribute of ["role", "aria-labelledby", "aria-modal"]) {
      await expect(eventPreview.locator("#dodging-popup-window")).not.toHaveAttribute(
        attribute,
        /.*/,
      );
    }
    await expect(eventPreview.getByRole("dialog", { includeHidden: true })).toHaveCount(0);

    await eventList.selectOption("mcafee-antivirus-update");
    await expect(eventPreview.locator("#mcafee-prompt-window")).toBeVisible();
    await expect(eventPreview.locator("#mcafee-download-window")).toHaveCount(0);

    await eventList.selectOption("debug-system-alert-seneca-announcement");
    await expect(eventPreview.locator("#debug-system-alert-title")).toHaveText(
      "System Announcement",
    );
    await expect(eventPreview.locator("#debug-system-alert-window")).not.toHaveAttribute(
      "role",
      /.*/,
    );
    await expect(eventPreview.locator("#debug-system-alert-window")).not.toHaveAttribute(
      "aria-labelledby",
      /.*/,
    );
    await expect(eventPreview.locator("#debug-system-alert-message")).toContainText(
      "someone else could be handed your days",
    );

    await eventList.selectOption("debug-system-alert-power-cycle-reminder");
    const systemAlertPreviewActions = eventPreview.locator("#debug-system-alert-actions");
    await expect(systemAlertPreviewActions).toHaveAttribute("data-button-alignment", "right");
    await expect(systemAlertPreviewActions).toHaveCSS("justify-content", "flex-end");
    const systemAlertPreviewOk = systemAlertPreviewActions.locator(
      '[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]',
    );
    await expect(systemAlertPreviewOk).toHaveCount(1);
    await expect(systemAlertPreviewOk).toHaveText("OK");
    const systemAlertPreviewAlignment = {
      actionsRight: await systemAlertPreviewActions.evaluate(
        (actions) => actions.getBoundingClientRect().right,
      ),
      okRight: await systemAlertPreviewOk.evaluate((ok) => ok.getBoundingClientRect().right),
    };
    expect(
      Math.abs(systemAlertPreviewAlignment.okRight - systemAlertPreviewAlignment.actionsRight),
    ).toBeLessThan(1);

    await eventList.selectOption("feliz-jueves");
    await expect(eventPreview.locator("#feliz-jueves-window")).toBeVisible();

    await page.locator("#admin-event-search").fill("vanishing popup");
    await expect(eventList).toHaveValue("vanishing-popup-alert");
    await expect(eventPreview.locator("#vanishing-popup-window")).toBeVisible();
    await page.locator("#admin-event-search").fill("no matching event exists");
    await expect(eventList.locator("option")).toHaveCount(0);
    await expect(eventPreview.locator(".admin-event-preview-empty")).toHaveText(
      "Choose an event to preview its first window.",
    );
    await expect(page.locator("#admin-trigger-now")).toBeDisabled();
    await expect(page.locator("#admin-add-cue")).toBeDisabled();
    await page.locator("#admin-event-search").fill("");

    await expect(eventList.locator('option[value="behelit-found"]')).toHaveCount(1);
    const senecaOption = eventList.locator(
      'option[value="debug-system-alert-seneca-announcement"]',
    );
    await expect(senecaOption).toHaveCount(1);
    await expect(senecaOption).toHaveText("System Announcement — Seneca");

    await eventList.selectOption("debug-system-alert-substack-reminder");
    await expect(eventPreview).toHaveAttribute(
      "aria-label",
      "First window preview: System Alert — Substack Reminder",
    );
    await expect(eventPreview.locator("#debug-system-alert-title")).toHaveText("System Alert");
    await expect(eventPreview.locator("#debug-system-alert-message")).toHaveText(
      "Don't forget to check out my substack!",
    );
    await expect(eventPreview.locator("#debug-system-alert-icon")).toHaveAttribute(
      "src",
      "assets/app-icons/ico/help_book_computer.ico",
    );
    const substackPreviewActions = eventPreview.locator("#debug-system-alert-actions");
    await expect(substackPreviewActions).toHaveAttribute("data-button-alignment", "right");
    const substackPreviewOk = substackPreviewActions.locator(
      '[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]',
    );
    await expect(substackPreviewOk).toHaveCount(1);
    await expect(substackPreviewOk).toHaveText("OK");

    const triggerNow = page.locator("#admin-trigger-now");
    await triggerNow.click();
    const systemAlert = page.locator(
      "#debug-system-alert-window:not([data-admin-event-preview-window])",
    );
    await expect(systemAlert).toBeVisible();
    await expect(systemAlert).toHaveAttribute("data-alert-id", "substack-reminder");
    await expect(systemAlert.locator("#debug-system-alert-title")).toHaveText("System Alert");
    await expect(systemAlert.locator("#debug-system-alert-message")).toHaveText(
      "Don't forget to check out my substack!",
    );
    await expect(systemAlert.locator("#debug-system-alert-icon")).toHaveAttribute(
      "src",
      "assets/app-icons/ico/help_book_computer.ico",
    );
    const substackLiveActions = systemAlert.locator("#debug-system-alert-actions");
    await expect(substackLiveActions).toHaveAttribute("data-button-alignment", "right");
    const substackLiveOk = substackLiveActions.locator(
      '[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]',
    );
    await expect(substackLiveOk).toHaveCount(1);
    await expect(substackLiveOk).toHaveText("OK");
    await expect(substackLiveOk).toBeFocused();
    await closeManagedWindow(systemAlert, substackLiveOk);
    await expect(triggerNow).toBeFocused();

    await eventList.selectOption("debug-system-alert-seneca-announcement");
    await page.locator("#admin-trigger-now").click();
    await expect(systemAlert).toBeVisible();
    await expect(systemAlert).toHaveAttribute("data-alert-id", "seneca-announcement");
    await closeManagedWindow(
      systemAlert,
      systemAlert.locator('[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]'),
    );

    await eventList.selectOption("behelit-found");
    await page.locator("#admin-trigger-now").click();
    const behelit = page.locator("#behelit-window:not([data-admin-event-preview-window])");
    await expect(behelit).toBeVisible();
    await closeManagedWindow(behelit, behelit.locator("#behelit-ok"));

    await eventList.selectOption("neko-stream-system-alert");
    await page.locator("#admin-trigger-now").click();
    const nekoStreamAlert = page.locator(
      "#neko-stream-alert-window:not([data-admin-event-preview-window])",
    );
    await expect(nekoStreamAlert).toBeVisible();
    await expect(nekoStreamAlert).toHaveAccessibleDescription("Trigger /nekostream?");
    await closeManagedWindow(nekoStreamAlert, nekoStreamAlert.locator("#neko-stream-alert-no"));

    await selectAdminTab(page, "bindings");
    await page.locator("#admin-binding-target").selectOption("app:video-editor:taskbar");
    await page.locator("#admin-binding-event").selectOption("behelit-found");
    // The defaults are the former "next click only": every click, once.
    await expect(page.locator("#admin-binding-interval")).toHaveValue("1");
    await expect(page.locator("#admin-binding-limit")).toHaveValue("1");
    await expect(page.locator("#admin-binding-unlimited")).not.toBeChecked();
    await page.locator("#admin-save-binding").click();
    await expect(page.locator("#admin-seed-count")).toHaveText("1");
    await expect(page.locator("#admin-binding-list")).toContainText("Video Editor");

    const target = page.locator('.taskbar-icon[data-app="video-editor"]');
    await expect(target).toHaveAttribute("data-admin-seeded", /.+/);
    await expect(target.locator(".admin-seed-badge")).toBeVisible();
    await closeAdmin(page);
    await expect(target.locator(".admin-seed-badge")).toBeHidden();

    await page.evaluate(() => {
      Math.random = () => 0;
    });
    await target.click();
    const videoDialog = page.locator('[data-app-window="video-editor"]');
    await expect(videoDialog).toBeVisible();
    await expect(behelit).toBeVisible();
    // The persisted fire is the observable the binding owes; waiting on it is
    // what proves the natural-event runtime has finished reacting. The forced
    // control-triggered popups are isolated at the source, which
    // debug-fixture.spec.mjs proves against a running clock.
    await expect
      .poll(() =>
        page.evaluate((key) => JSON.parse(localStorage.getItem(key)).bindings[0].fires, storageKey),
      )
      .toBe(1);
    await expect(
      page.locator("#neko-stream-alert-window:not([data-admin-event-preview-window])"),
    ).toBeHidden();
    await expect(page.locator("#debug-system-alert-window")).toBeHidden();

    await closeManagedWindow(behelit, behelit.locator("#behelit-ok"));
    await closeManagedWindow(videoDialog, videoDialog.locator("#video-editor-launch-no"));
    await openAdmin(page);
    await selectAdminTab(page, "bindings");
    // A spent one-shot stays listed, greyed out, until it is re-armed or removed.
    await expect(page.locator("#admin-seed-count")).toHaveText("1");
    await expect(
      page.locator('#admin-binding-list [data-admin-binding-state="spent"]'),
    ).toContainText("every click, spent (0 of 1 left)");
    await expect(target).toHaveAttribute("data-admin-seed-state", "spent");

    const storage = await page.evaluate(
      (key) => ({
        local: localStorage.getItem(key),
        session: sessionStorage.getItem(key),
      }),
      storageKey,
    );
    expect(storage.local).not.toBeNull();
    expect(() => JSON.parse(storage.local)).not.toThrow();
    expect(storage.session).toBeNull();

    expect(mutatingRequests).toEqual([]);
  });
});

test("event previews preserve an initialized first-window state", async ({ page }) => {
  const { mutatingRequests } = await preparePage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page);
  await selectAdminTab(page, "events");

  const eventList = page.locator("#admin-event-list");
  const eventPreview = page.locator("#admin-event-preview");
  await eventList.selectOption("infinity-blade-armory");
  await expect(eventPreview.locator("#infinity-armory-gems [role=gridcell]")).toHaveCount(25);
  await expect(eventPreview.locator("#infinity-armory-gems [data-armory-gem]")).toHaveCount(12);
  await expect(eventPreview.locator("#infinity-armory-level")).toHaveText("Infinity Blade Lvl 1");
  await expect(eventPreview.locator("#infinity-armory-gold")).toHaveText("12000");

  const previewStage = eventPreview.locator(".admin-event-preview-stage");
  await page.evaluate(() => window.RohinMotionPreference.setChoice("yes"));
  await expect(previewStage).toHaveAttribute("data-reduce-motion", "yes");
  await previewStage.evaluate((stage) => {
    const sample = document.createElement("div");
    sample.id = "motion-preview-sample";
    sample.className = "soot-sprite-body";
    sample.style.setProperty("--soot-wobble-delay", "0ms");
    stage.append(sample);
  });
  const previewAnimation = () =>
    eventPreview
      .locator("#motion-preview-sample")
      .evaluate((el) => getComputedStyle(el).animationName);
  await expect.poll(previewAnimation).toBe("none");
  await page.evaluate(() => window.RohinMotionPreference.setChoice("no"));
  await expect(previewStage).toHaveAttribute("data-reduce-motion", "no");
  await expect.poll(previewAnimation).toBe("soot-sprite-stare");
  await page.evaluate(() => window.RohinMotionPreference.setChoice("yes"));
  await expect.poll(previewAnimation).toBe("none");

  await eventList.selectOption("distress-signal");
  const previewDistressCanvasIsPainted = await eventPreview
    .locator("#distress-signal-canvas")
    .evaluate((canvas) => {
      const blank = document.createElement("canvas");
      blank.width = canvas.width;
      blank.height = canvas.height;
      return canvas.toDataURL() !== blank.toDataURL();
    });
  expect(previewDistressCanvasIsPainted).toBe(true);
  await page.locator("#admin-trigger-now").click();
  const liveDistressWindow = page.locator(
    "#distress-signal-window:not([data-admin-event-preview-window])",
  );
  await expect(liveDistressWindow).toBeVisible();
  expect(
    await liveDistressWindow.locator("#distress-signal-canvas").evaluate((canvas) => {
      const blank = document.createElement("canvas");
      blank.width = canvas.width;
      blank.height = canvas.height;
      return canvas.toDataURL() !== blank.toDataURL();
    }),
  ).toBe(true);
  await liveDistressWindow.locator("#distress-signal-close").click();

  await eventList.selectOption("gradescope-curve");
  await expect(eventPreview.locator("#gradescope-curve-path")).toHaveAttribute(
    "d",
    /M 20\.0 132\.0 L/,
  );
  await expect(eventPreview.locator("#gradescope-curve-prompt")).toBeVisible();
  await expect(eventPreview.locator("#gradescope-curve-adjust")).toBeHidden();
  const previewCurvePath = await eventPreview.locator("#gradescope-curve-path").getAttribute("d");
  await page.locator("#admin-trigger-now").click();
  const liveGradescopeWindow = page.locator(
    "#gradescope-curve-window:not([data-admin-event-preview-window])",
  );
  await expect(liveGradescopeWindow).toBeVisible();
  await expect(liveGradescopeWindow.locator("#gradescope-curve-path")).toHaveAttribute(
    "d",
    previewCurvePath,
  );
  await liveGradescopeWindow.locator("#gradescope-curve-no").click();

  await eventList.selectOption("gears-nest-clear");
  await expect(eventPreview.locator("[data-gears-nest-enemy]")).toHaveCount(5);
  await expect(eventPreview.locator("[data-gears-nest-enemy-cover]")).toHaveCount(4);
  await expect(eventPreview.locator("[data-gears-nest-cover-prop]")).toHaveCount(3);
  await expect(eventPreview.locator("#gears-nest-prompt")).toBeVisible();
  await expect(eventPreview.locator("#gears-nest-status")).toHaveText(
    "Scourge Nest emerging. Engage to clear it.",
  );
  await page.locator("#admin-trigger-now").click();
  const liveGearsWindow = page.locator("#gears-nest-window:not([data-admin-event-preview-window])");
  await expect(liveGearsWindow).toBeVisible();
  await expect(liveGearsWindow.locator("[data-gears-nest-enemy]")).toHaveCount(5);
  await expect(liveGearsWindow.locator("[data-gears-nest-enemy-cover]")).toHaveCount(4);
  await expect(liveGearsWindow.locator("[data-gears-nest-cover-prop]")).toHaveCount(3);
  await liveGearsWindow.locator("#gears-nest-retreat").click();

  await eventList.selectOption("relic-recovery");
  await expect(eventPreview.locator("[data-relic-recovery-item]")).toHaveCount(8);
  await expect(eventPreview.locator("[data-relic-recovery-slot]")).toHaveCount(8);
  await expect(eventPreview.locator("#relic-recovery-dialog-text")).toHaveText(
    "Let's collect some relics!",
  );
  expect(await eventPreview.locator("link[rel=stylesheet]").count()).toBe(3);

  await page.locator("#admin-trigger-now").click();
  const liveRelicWindow = page.locator(
    "#relic-recovery-window:not([data-admin-event-preview-window])",
  );
  await expect(liveRelicWindow).toBeVisible();
  await liveRelicWindow.locator("#relic-recovery-start").click();
  await expect(liveRelicWindow.locator("#relic-recovery-dialog")).toBeHidden();

  await eventList.selectOption("dodging-popup-alert");
  await eventList.selectOption("relic-recovery");
  await expect(eventPreview.locator("[data-relic-recovery-item]")).toHaveCount(8);
  await expect(eventPreview.locator("[data-relic-recovery-slot]")).toHaveCount(8);
  await expect(eventPreview.locator("#relic-recovery-dialog-text")).toHaveText(
    "Let's collect some relics!",
  );
  await expect(eventPreview.locator("#relic-recovery-dialog")).toBeVisible();
  expect(await eventPreview.locator("link[rel=stylesheet]").count()).toBe(3);
  await expect(eventPreview.getByRole("button")).toHaveCount(0);

  expect(mutatingRequests).toEqual([]);
});

test("Random delegates to the repeat-safe runtime and can be added as an operator cue", async ({
  page,
}) => {
  const { mutatingRequests } = await preparePage(page, { spyOnOrchestratedEvents: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page);

  await selectAdminTab(page, "events");
  await page.locator("#admin-event-list").selectOption("__random__");
  await page.locator("#admin-trigger-now").click();
  await expect(page.locator("#admin-controls-status")).toHaveText(
    "Triggered a repeat-safe random event.",
  );
  await page.locator("#admin-add-cue").click();
  await selectAdminTab(page, "capture");
  await expect(page.locator("#admin-shot-list")).toContainText("Random");
  expect(await page.evaluate(() => window.__adminOrchestratedEventCalls)).toEqual(["__random__"]);

  expect(mutatingRequests).toEqual([]);
});

test("Capture quick-start drives a stable Modeling carousel promo binding", async ({ page }) => {
  const { mutatingRequests } = await preparePage(page, { spyOnOrchestratedEvents: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  const modelingLauncher = page.locator('.taskbar-icon[data-app="modeling"]');
  await modelingLauncher.click();
  const modelingWindow = page.locator('[data-app-window="modeling"]');
  await expect(modelingWindow).toBeVisible();
  await finishWindowAnimation(modelingWindow, "retro-window-open");
  await modelingWindow.locator('.selector-item[data-view="modeling-stand-still-drop"]').click();
  const modelingNext = modelingWindow.locator(
    '[data-admin-target="modeling:modeling-stand-still-drop:next"]',
  );
  await expect(modelingNext).toBeVisible();
  await expect(modelingNext).toHaveText("Next");

  await openAdmin(page);
  const capture = await selectAdminTab(page, "capture");
  const quickStart = capture.locator(".admin-promo-help");
  await expect(quickStart).toHaveAttribute("open", "");
  await expect(quickStart).toContainText("Seed the click.");
  await expect(quickStart).toContainText("Or trigger events on a timer.");
  await expect(quickStart).toContainText("Promo random mode");
  const accessibility = await new AxeBuilder({ page })
    .include("#admin-controls-window")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  const quickStartSummary = quickStart.locator("summary");
  await quickStartSummary.click();
  await expect(quickStart).not.toHaveAttribute("open", "");
  await expect(quickStart.locator(".admin-promo-help-body")).toBeHidden();
  await quickStartSummary.press("Enter");
  await expect(quickStart).toHaveAttribute("open", "");
  await expect(quickStart.locator(".admin-promo-help-body")).toBeVisible();
  await quickStart.getByRole("button", { name: "Open Bindings" }).click();
  await expect(page.locator('[data-admin-tab="bindings"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator('[data-admin-tab="bindings"]')).toBeFocused();
  await selectAdminTab(page, "capture");
  await quickStart.getByRole("button", { name: "Open Run" }).click();
  await expect(page.locator('[data-admin-tab="run"]')).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-admin-tab="run"]')).toBeFocused();
  await selectAdminTab(page, "bindings");

  await page.locator("#admin-target-search").fill("Modeling");
  const stableTarget = "named:modeling:modeling-stand-still-drop:next";
  await expect(page.locator(`#admin-binding-target option[value="${stableTarget}"]`)).toHaveText(
    "Modeling — Next item",
  );
  await page.locator("#admin-binding-target").selectOption(stableTarget);
  await page.locator("#admin-binding-event").selectOption("behelit-found");
  await setLabeledToggle(page, "admin-binding-unlimited", true);
  await page.locator("#admin-save-binding").click();
  await expect(page.locator("#admin-binding-list")).toContainText("Modeling — Next item");

  await closeAdmin(page);
  await modelingNext.click();
  expect(await page.evaluate(() => window.__adminOrchestratedEventCalls)).toEqual([
    "behelit-found",
  ]);

  expect(mutatingRequests).toEqual([]);
});

test.describe("event scheduler enabled", () => {
  test.use({ naturalRandomEvents: true });

  test("Promo random mode boosts a natural carousel trigger through the safe scheduler", async ({
    page,
  }) => {
    const { mutatingRequests } = await preparePage(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.locator('.taskbar-icon[data-app="modeling"]').click();
    const modelingWindow = page.locator('[data-app-window="modeling"]');
    await expect(modelingWindow).toBeVisible();
    await finishWindowAnimation(modelingWindow, "retro-window-open");
    await modelingWindow.locator('.selector-item[data-view="modeling-stand-still-drop"]').click();
    const modelingNext = modelingWindow.locator(
      '[data-admin-target="modeling:modeling-stand-still-drop:next"]',
    );
    await expect(modelingNext).toBeVisible();

    await openAdmin(page);
    await selectAdminTab(page, "capture");
    await setLabeledToggle(page, "admin-promo-random-mode", true);
    await closeAdmin(page);
    const promoWeights = await page.evaluate(() => ({
      compactAlert: window.rohinAdminOrchestrator.getPromoRandomEventWeight(
        "debug-system-alert-ram-prices",
      ),
      deferredImageDialog:
        window.rohinAdminOrchestrator.getPromoRandomEventWeight("saul-advertisement"),
    }));
    expect(promoWeights.deferredImageDialog).toBe(0.5);
    expect(promoWeights.compactAlert).toBeGreaterThan(promoWeights.deferredImageDialog);
    await page.evaluate(() => {
      // Pick a representative candidate without depending on family load order.
      // The real carousel activity still passes through every scheduler guard.
      const definitions = window.homeEventRuntime.randomEventDefinitions;
      const compactAlert = definitions.find(
        (definition) => definition.id === "debug-system-alert-ram-prices",
      );
      if (!compactAlert) throw new Error("The compact system alert must be registered.");
      definitions.splice(0, definitions.length, compactAlert);
      Math.random = () => 0;
    });

    await modelingNext.click();
    const naturalEvent = page.locator("#debug-system-alert-window");
    await expect(naturalEvent).toBeVisible();
    await expect(naturalEvent).toHaveAttribute("data-alert-id", "ram-prices");
    await expect(
      naturalEvent.locator(
        '[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]',
      ),
    ).toBeFocused();
    expect(
      await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)).promoRandomMode,
        storageKey,
      ),
    ).toBe(true);
    expect(await page.locator("[data-admin-event-preview-window]").count()).toBe(0);

    await closeManagedWindow(
      naturalEvent,
      naturalEvent.locator(
        '[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]',
      ),
    );
    expect(mutatingRequests).toEqual([]);
  });
});

test("deterministic sequence bindings and capture settings survive reload", async ({ page }) => {
  const { mutatingRequests } = await preparePage(page, { spyOnOrchestratedEvents: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page);

  await selectAdminTab(page, "capture");
  const seedInput = page.locator("#admin-sequence-seed");
  const seedMenu = page.locator("#admin-seed-menu");
  await seedInput.click();
  await expect(seedInput).toHaveAttribute("aria-expanded", "true");
  await expect(seedMenu).toBeVisible();
  const defaultSeedChoice = seedMenu.getByRole("button", { name: "Use saved seed promo-001" });
  await expect(defaultSeedChoice).toBeVisible();
  await seedInput.press("ArrowDown");
  await expect(defaultSeedChoice).toBeFocused();
  await defaultSeedChoice.press("Escape");
  await expect(seedInput).toBeFocused();
  await expect(seedMenu).toBeHidden();

  await seedInput.fill("repeatable-promo-take");
  await page.locator("#admin-intensity").selectOption("high");
  await setLabeledToggle(page, "admin-promo-random-mode", true);
  await page.locator("#admin-generate-sequence").click();
  const preview = page.locator("#admin-sequence-preview li");
  await expect(preview.first()).toBeVisible();
  const firstPreview = await preview.allTextContents();
  await page.locator("#admin-generate-sequence").click();
  expect(await preview.allTextContents()).toEqual(firstPreview);

  await seedInput.fill("alternate-promo-take");
  await page.locator("#admin-generate-sequence").click();
  expect(await preview.allTextContents()).not.toEqual(firstPreview);
  await seedInput.click();
  for (const seedName of ["alternate-promo-take", "repeatable-promo-take", "promo-001"]) {
    await expect(
      seedMenu.getByRole("button", { name: `Use saved seed ${seedName}` }),
    ).toBeVisible();
  }
  await seedMenu.getByRole("button", { name: "Use saved seed repeatable-promo-take" }).click();
  await expect(seedInput).toHaveValue("repeatable-promo-take");
  await expect(seedInput).toBeFocused();
  await expect(seedMenu).toBeHidden();
  expect(await preview.allTextContents()).toEqual(firstPreview);

  await seedInput.click();
  await seedMenu.getByRole("button", { name: "Delete saved seed alternate-promo-take" }).click();
  await expect(
    seedMenu.getByRole("button", { name: "Use saved seed alternate-promo-take" }),
  ).toHaveCount(0);
  expect(await preview.allTextContents()).toEqual(firstPreview);
  await seedInput.press("Escape");
  await expect(seedMenu).toBeHidden();
  await expect(seedInput).toHaveAttribute("aria-expanded", "false");
  await expect(seedInput).toBeFocused();
  await seedInput.click();
  await expect(seedMenu).toBeVisible();
  await page.locator("#admin-sequence-preview").click();
  await expect(seedMenu).toBeHidden();

  const expected = await page.evaluate(() =>
    window.rohinAdminControls.createSeededSequence(
      "repeatable-promo-take",
      window.rohinAdminOrchestrator.listEvents(),
      2,
    ),
  );

  await selectAdminTab(page, "bindings");
  await page.locator("#admin-binding-target").selectOption("app:image-tools:taskbar");
  await page.locator("#admin-binding-event").selectOption("__sequence__");
  await setLabeledToggle(page, "admin-binding-unlimited", true);
  await page.locator("#admin-save-binding").click();
  await expect(page.locator("#admin-seed-count")).toHaveText("1");

  await page.reload({ waitUntil: "domcontentloaded" });
  await openAdmin(page);
  await selectAdminTab(page, "capture");
  await expect(seedInput).toHaveValue("repeatable-promo-take");
  await expect(page.locator("#admin-intensity")).toHaveValue("high");
  await expect(page.locator("#admin-promo-random-mode")).toBeChecked();
  expect(
    await page.evaluate(() => window.rohinAdminControlsController.isPromoRandomModeEnabled()),
  ).toBe(true);
  expect(await page.locator("#admin-sequence-preview li").allTextContents()).toEqual(firstPreview);
  await seedInput.click();
  await expect(
    seedMenu.getByRole("button", { name: "Use saved seed repeatable-promo-take" }),
  ).toBeVisible();
  await expect(
    seedMenu.getByRole("button", { name: "Use saved seed alternate-promo-take" }),
  ).toHaveCount(0);
  await seedInput.press("Escape");
  await selectAdminTab(page, "bindings");
  await expect(page.locator("#admin-binding-list")).toContainText("Image Tools");
  await closeAdmin(page);

  const target = page.locator('.taskbar-icon[data-app="image-tools"]');
  await target.click();
  await finishWindowAnimation(page.locator('[data-app-window="image-tools"]'), "retro-window-open");
  await target.click();
  await finishWindowAnimation(
    page.locator('[data-app-window="image-tools"]'),
    "retro-window-close",
  );
  const calls = await page.evaluate(() => window.__adminOrchestratedEventCalls);
  expect(calls.slice(0, 2)).toEqual(expected);

  const stored = await page.evaluate(
    (key) => ({
      local: JSON.parse(localStorage.getItem(key)),
      session: sessionStorage.getItem(key),
    }),
    storageKey,
  );
  expect(stored.local).toBeTruthy();
  expect(stored.session).toBeNull();

  expect(mutatingRequests).toEqual([]);
});

test("capture aids, presets, privacy, media switches, and start-stop controls reflect real state", async ({
  page,
}) => {
  // The game-win preset now plays a real 52-card auto-solve at production cadence.
  test.setTimeout(90_000);
  const { mutatingRequests } = await preparePage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page);

  await selectAdminTab(page, "capture");
  await page.locator("#admin-guide").selectOption("vertical");
  await setLabeledToggle(page, "admin-safe-area", true);
  const guide = page.locator("#admin-safe-area-guide");
  await expect(guide).toBeVisible();
  await expect(guide).toHaveAttribute("data-guide", "vertical");
  await expect(page.locator("body")).toHaveClass(/is-admin-safe-area/);

  await setLabeledToggle(page, "admin-audio", false);
  expect(
    await page
      .locator("audio, video")
      .evaluateAll((media) => media.every((element) => element.muted)),
  ).toBe(true);
  await setLabeledToggle(page, "admin-vfx", false);
  await expect(page.locator("body")).toHaveClass(/is-admin-vfx-off/);
  await setLabeledToggle(page, "admin-privacy", true);
  await expect(page.locator("body")).toHaveClass(/is-admin-privacy-mode/);

  await selectAdminTab(page, "events");
  await page.locator("#admin-event-list").selectOption("behelit-found");
  await page.locator("#admin-add-cue").click();
  await selectAdminTab(page, "capture");
  await expect(page.locator("#admin-shot-list li").first()).toBeVisible();
  await page.locator("#admin-show-cue").click();
  await expect(page.locator("#admin-cue-overlay")).toBeVisible();
  await expect(page.locator("#admin-cue-overlay")).not.toHaveText("");

  await selectAdminTab(page, "run");
  await page.locator("#admin-countdown").selectOption("3");
  await setLabeledToggle(page, "admin-hide-before-trigger", false);
  await page.locator("#admin-start-take").click();
  await expect(page.locator("#admin-countdown-overlay")).toBeVisible();
  await expect(page.locator("#admin-stop-take")).toBeEnabled();
  await expect(page.locator('.taskbar-icon[data-app="admin-controls"]')).toHaveClass(
    /is-admin-running/,
  );
  await page.locator("#admin-stop-take").click();
  await expect(page.locator("#admin-countdown-overlay")).toBeHidden();
  await expect(page.locator("#admin-stop-take")).toBeDisabled();

  await page.locator("#admin-countdown").selectOption("0");
  const dialogPreset = page.locator('[data-admin-preset="dialog"]');
  await dialogPreset.click();
  const dialog = page.locator('[data-app-window="image-tools"]');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#image-tools-coming-soon-ok")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveAttribute("aria-hidden", "true");
  await finishWindowAnimation(dialog, "retro-window-close");
  await expect(dialog).toBeHidden();
  await expect(page.locator("#admin-controls-window")).toBeVisible();
  await expect(dialogPreset).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.locator("#admin-controls-window")).toHaveAttribute("aria-hidden", "true");
  await finishWindowAnimation(page.locator("#admin-controls-window"), "retro-window-close");
  await expect(page.locator('.taskbar-icon[data-app="admin-controls"]')).toBeFocused();
  await openAdmin(page);
  await selectAdminTab(page, "run");

  await page.locator('[data-admin-preset="notification"]').click();
  const notification = page.locator("#debug-system-alert-window");
  await expect(notification).toBeVisible();
  await closeManagedWindow(
    notification,
    notification.locator('[data-system-alert-button-id="ok"][data-system-alert-action="dismiss"]'),
  );

  await page.locator('[data-admin-preset="desktop-activity"]').click();
  await expect(page.locator('[data-app-window="windows"]')).toBeVisible();
  await expect(page.locator('[data-app-window="taskmgr"]')).toBeVisible();

  await page.evaluate(() => {
    window.__playedMedia = [];
    const originalPlay = HTMLMediaElement.prototype.play;
    // Admin's audio-off hook is already installed underneath, so read the
    // muted flag after it has run.
    HTMLMediaElement.prototype.play = function recordedPlay(...args) {
      const result = originalPlay.apply(this, args);
      window.__playedMedia.push({ src: this.currentSrc || this.src, muted: this.muted });
      return result;
    };
  });
  await page.locator('[data-admin-preset="game-win"]').click();
  await expect(page.locator('[data-app-window="solitaire"]')).toBeVisible();
  await expect(page.locator("#sol-tableau .sol-tableau-col .sol-card")).toHaveCount(52);
  await expect(page.locator("#sol-tableau .sol-card.is-face-down")).toHaveCount(0);
  await expect(page.locator("#sol-auto-solve")).toBeVisible();
  await expect(page.locator("#sol-reset")).toBeHidden();
  await expect(page.locator("#sol-victory-video-overlay")).toHaveAttribute("aria-hidden", "true");
  await page.locator("#sol-auto-solve").click();
  await expect(page.locator("#sol-victory-video-overlay")).toHaveAttribute("aria-hidden", "false", {
    timeout: 25_000,
  });
  await expect(page.locator("[data-sol-foundation] .sol-card")).toHaveCount(4);
  expect(await page.locator("#sol-victory-video").evaluate((video) => video.muted)).toBe(true);
  const impactSounds = (await page.evaluate(() => window.__playedMedia)).filter((media) =>
    /hero-parry\.mp3$/.test(media.src),
  );
  expect(impactSounds).toHaveLength(52);
  expect(impactSounds.every((media) => media.muted)).toBe(true);

  expect(mutatingRequests).toEqual([]);
});

test("picker convenience and Reset Scene preserve local Admin settings", async ({ page }) => {
  const { mutatingRequests } = await preparePage(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  const privateValues = {
    lifeCounter: "Private Counter Name",
    profile: "Private Profile Name",
  };
  const lifeCounterName = page.locator(".life-counter-name").first();
  const profileName = page.locator("#game-profile-name");
  await expect(lifeCounterName).toBeAttached();
  await page.evaluate((values) => {
    const lifeInput = document.querySelector(".life-counter-name");
    const profileInput = document.querySelector("#game-profile-name");
    lifeInput.value = values.lifeCounter;
    lifeInput.dispatchEvent(new Event("input", { bubbles: true }));
    profileInput.value = values.profile;
  }, privateValues);

  const { win } = await openAdmin(page);
  await selectAdminTab(page, "capture");
  await page.locator("#admin-intensity").selectOption("high");
  await setLabeledToggle(page, "admin-privacy", true);
  await expect(lifeCounterName).toHaveValue(privateValues.lifeCounter);
  await expect(profileName).toHaveValue(privateValues.profile);
  await expect(lifeCounterName).toHaveAttribute("data-admin-private-input", "");
  await expect(profileName).toHaveAttribute("data-admin-private-input", "");

  await selectAdminTab(page, "bindings");
  const targetSearch = page.locator("#admin-target-search");
  const targetSelect = page.locator("#admin-binding-target");
  await targetSearch.fill("no control has this label");
  await expect(targetSelect.locator("option")).toHaveCount(1);
  await expect(targetSelect).toHaveValue("");

  await page.locator("#admin-pick-target").click();
  await expect(page.locator("body")).toHaveClass(/is-admin-picking-target/);
  await expect(win).toHaveAttribute("aria-hidden", "true");
  await finishWindowAnimation(win, "retro-window-close");

  const target = page.locator('.taskbar-icon[data-app="image-tools"]');
  await expect(target).toHaveAttribute("data-admin-pickable", "");
  await target.click();
  await expect(page.locator("body")).not.toHaveClass(/is-admin-picking-target/);
  await expect(win).toBeVisible();
  await finishWindowAnimation(win, "retro-window-open");
  await expect(targetSearch).toHaveValue("");
  await expect(targetSelect).toHaveValue("app:image-tools:taskbar");

  await page.locator("#admin-binding-event").selectOption("behelit-found");
  await setLabeledToggle(page, "admin-binding-unlimited", true);
  await page.locator("#admin-save-binding").click();
  await expect(page.locator("#admin-seed-count")).toHaveText("1");
  await expect(target).toHaveAttribute("data-admin-seeded", "behelit-found");
  await expect(target.locator(".admin-seed-badge")).toBeVisible();

  await selectAdminTab(page, "run");
  await page.evaluate(
    (key) => sessionStorage.setItem(key, "preserve-me"),
    "admin-controls-unrelated-session-value",
  );
  const stateBeforeReset = await page.evaluate((key) => localStorage.getItem(key), storageKey);
  expect(stateBeforeReset).not.toBeNull();

  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.locator("#admin-reset-scene").click(),
  ]);
  await page.waitForFunction(
    () => window.rohinAdminControlsController?.wasResetReload?.() === true,
  );

  const storageAfterReset = await page.evaluate(
    ({ adminKey, pendingKey }) => ({
      admin: localStorage.getItem(adminKey),
      pending: sessionStorage.getItem(pendingKey),
      unrelated: sessionStorage.getItem("admin-controls-unrelated-session-value"),
    }),
    { adminKey: storageKey, pendingKey: resetPendingKey },
  );
  expect(storageAfterReset.admin).toBe(stateBeforeReset);
  expect(storageAfterReset.pending).toBeNull();
  expect(storageAfterReset.unrelated).toBe("preserve-me");

  await openAdmin(page);
  await selectAdminTab(page, "bindings");
  await expect(page.locator("#admin-seed-count")).toHaveText("1");
  await expect(target).toHaveAttribute("data-admin-seeded", "behelit-found");
  await selectAdminTab(page, "capture");
  await expect(page.locator("#admin-intensity")).toHaveValue("high");
  await expect(page.locator("#admin-privacy")).toBeChecked();

  expect(mutatingRequests).toEqual([]);
});

for (const reason of ["expiry", "storage removal"]) {
  test(`an open Admin window returns to its gate after ${reason} without resetting settings`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.clock.install();
    const { mutatingRequests } = await preparePage(page);
    const { win } = await openAdmin(page);
    await selectAdminTab(page, "capture");
    await page.locator("#admin-intensity").selectOption("high");
    const savedSettings = await page.evaluate((key) => localStorage.getItem(key), storageKey);
    if (reason === "expiry") {
      await page.clock.fastForward(60 * 60_000 + 1_000);
    } else {
      await page.evaluate((key) => sessionStorage.removeItem(key), administratorProofStorageKey);
      await page.clock.fastForward(1_000);
    }
    await expect(win).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator("#admin-controls-stand-in-window")).toBeVisible();
    await expect(page.locator("#admin-controls-stand-in-ok")).toBeFocused();
    const accessibility = await new AxeBuilder({ page })
      .include("#admin-controls-stand-in-window")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await finishWindowAnimation(win, "retro-window-close");
    await expect(page.locator("#admin-controls-stand-in-ok")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#admin-controls-stand-in-window")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await finishWindowAnimation(
      page.locator("#admin-controls-stand-in-window"),
      "retro-window-close",
    );
    await expect(page.locator('.taskbar-icon[data-app="admin-controls"]')).toBeFocused();
    expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(savedSettings);
    expect(
      await page.evaluate((key) => sessionStorage.getItem(key), administratorProofStorageKey),
    ).toBeNull();
    expect(mutatingRequests).toEqual([]);
  });
}

const seedCountsViewports = [
  { name: "mobile", width: 375, height: 812 },
  { name: "desktop", width: 1280, height: 800 },
];

for (const viewport of seedCountsViewports) {
  test(`a seed firing every 2 clicks up to 2 times greys out and re-arms at ${viewport.name}`, async ({
    page,
  }, testInfo) => {
    const { mutatingRequests } = await preparePage(page, { spyOnOrchestratedEvents: true });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const { win } = await openAdmin(page);
    const panel = await selectAdminTab(page, "bindings");
    const list = page.locator("#admin-binding-list");
    const reset = page.locator("#admin-reset-bindings");
    const limit = page.locator("#admin-binding-limit");
    await expect(reset).toBeDisabled();

    // Unlimited disables the limit field; unchecking restores it.
    await setLabeledToggle(page, "admin-binding-unlimited", true);
    await expect(limit).toBeDisabled();
    await setLabeledToggle(page, "admin-binding-unlimited", false);
    await expect(limit).toBeEnabled();

    await page.locator("#admin-binding-target").selectOption("app:image-tools:taskbar");
    await page.locator("#admin-binding-event").selectOption("behelit-found");
    await page.locator("#admin-binding-interval").fill("2");
    await limit.fill("2");
    await page.locator("#admin-save-binding").click();
    const row = list.locator("li").filter({ hasText: "Image Tools" });
    await expect(row).toHaveAttribute("data-admin-binding-state", "armed");
    await expect(row).toContainText("every 2 clicks, 2 of 2 left");
    const target = page.locator('.taskbar-icon[data-app="image-tools"]');
    await expect(target).toHaveAttribute("data-admin-seed-state", "armed");
    await expect(target.locator(".admin-seed-badge")).toBeVisible();
    await expect(target.locator(".admin-seed-badge")).not.toHaveClass(/is-spent/);
    expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    await win.screenshot({ path: testInfo.outputPath(`bindings-armed-${viewport.name}.png`) });

    await closeAdmin(page);
    const imageTools = page.locator('[data-app-window="image-tools"]');
    const calls = () => page.evaluate(() => window.__adminOrchestratedEventCalls.length);
    const firesAfterClick = [];
    for (let click = 1; click <= 6; click += 1) {
      await target.scrollIntoViewIfNeeded();
      await target.click();
      await finishWindowAnimation(
        imageTools,
        click % 2 === 1 ? "retro-window-open" : "retro-window-close",
      );
      firesAfterClick.push(await calls());
    }
    // Fires on clicks 2 and 4; clicks 5 and 6 reach a spent seed.
    expect(firesAfterClick).toEqual([0, 1, 1, 2, 2, 2]);

    await openAdmin(page);
    await selectAdminTab(page, "bindings");
    await expect(row).toHaveAttribute("data-admin-binding-state", "spent");
    await expect(row).toHaveClass(/is-spent/);
    await expect(row).toContainText("every 2 clicks, spent (0 of 2 left)");
    await expect(target).toHaveAttribute("data-admin-seed-state", "spent");
    await expect(target.locator(".admin-seed-badge")).toHaveClass(/is-spent/);
    await expect(target).toHaveAccessibleDescription(/Seed spent/);
    await expect(row.locator(".admin-binding-name")).toHaveCSS("color", "rgb(128, 128, 128)");
    await expect(reset).toBeEnabled();
    await row.scrollIntoViewIfNeeded();
    await win.screenshot({ path: testInfo.outputPath(`bindings-spent-${viewport.name}.png`) });
    const taskbar = await page.locator(".taskbar").boundingBox();
    const icon = await target.boundingBox();
    await page.screenshot({
      path: testInfo.outputPath(`badge-spent-${viewport.name}.png`),
      clip: {
        x: Math.max(0, icon.x - 60),
        y: taskbar.y,
        width: Math.min(viewport.width - Math.max(0, icon.x - 60), icon.width + 120),
        height: taskbar.height,
      },
    });

    await reset.click();
    await expect(row).toHaveAttribute("data-admin-binding-state", "armed");
    await expect(row).toContainText("every 2 clicks, 2 of 2 left");
    await expect(target).toHaveAttribute("data-admin-seed-state", "armed");
    await expect(reset).toBeDisabled();
    await expect(page.locator("#admin-controls-announcer")).toHaveText("Every seed is re-armed.");
    await win.screenshot({ path: testInfo.outputPath(`bindings-rearmed-${viewport.name}.png`) });

    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)).bindings,
      storageKey,
    );
    expect(stored).toEqual([
      {
        target: "app:image-tools:taskbar",
        label: expect.any(String),
        eventId: "behelit-found",
        interval: 2,
        limit: 2,
        clicks: 0,
        fires: 0,
      },
    ]);

    const results = await new AxeBuilder({ page })
      .include("#admin-panel-bindings")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    expect(mutatingRequests).toEqual([]);
  });
}

test("legacy one-shot and repeat bindings migrate in place without losing their targets", async ({
  page,
}) => {
  await preparePage(page);
  // The fixture clears storage only on the first load, so a reload keeps
  // these records written in the shape saved before intervals existed.
  await page.evaluate((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        bindings: [
          {
            target: "app:image-tools:taskbar",
            label: "Image Tools",
            eventId: "behelit-found",
            mode: "once",
          },
          {
            target: "app:video-editor:taskbar",
            label: "Video Editor",
            eventId: "__random__",
            mode: "repeat",
          },
        ],
      }),
    );
  }, storageKey);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page);
  await selectAdminTab(page, "bindings");
  const rows = page.locator("#admin-binding-list li");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Image Tools");
  await expect(rows.nth(0)).toContainText("every click, 1 of 1 left");
  await expect(rows.nth(1)).toContainText("Video Editor");
  await expect(rows.nth(1)).toContainText("every click, unlimited");
});
