import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { openHomeDesktop, REVIEW_VIEWPORTS } from "./helpers/rendered-site.mjs";

const primary = (page) =>
  page.locator("#wikipedia-donation-window:not([data-admin-event-preview-window])");
const confirmation = (page) =>
  page.locator("#wikipedia-donation-confirmation:not([data-admin-event-preview-window])");
const mouseClick = async (page, locator) => {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
const settled = async (win) => {
  await expect(win).toHaveAttribute("aria-hidden", "false");
  await expect(win).not.toHaveClass(/is-opening/);
};
const trigger = async (page) => {
  const result = await page.evaluate(async () => {
    await window.homeResources.loadAdminResources();
    return window.rohinAdminOrchestrator.runEvent("wikipedia-donation", { source: "dev" });
  });
  expect(result.ok, result.message).toBe(true);
  await settled(primary(page));
};
const bounds = async (_page, win) => {
  expect(
    await win.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const taskbar = document.querySelector(".taskbar").getBoundingClientRect();
      return (
        r.left >= 0 &&
        r.right <= innerWidth &&
        r.top >= 0 &&
        r.bottom <= taskbar.top &&
        el.scrollWidth <= el.clientWidth
      );
    }),
  ).toBe(true);
};
for (const viewport of REVIEW_VIEWPORTS) {
  for (const motion of ["no-preference", "reduce"]) {
    test(`${viewport.name} ${motion}: donation and confirmation lifecycle`, async ({
      page,
      context,
    }, info) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ reducedMotion: motion });
      await openHomeDesktop(page, viewport);
      const before = await scanForViolations(page, info, "before");
      const requests = [];
      context.on("request", (r) => requests.push(r.url()));
      expect(await primary(page).locator("img").getAttribute("src")).toBeNull();
      const focus = page.locator(".start-button");
      await focus.focus();
      await trigger(page);
      const win = primary(page);
      const link = win.getByRole("link");
      await expect(link).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(win.getByRole("button", { name: "Maybe Later" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(link).toBeFocused();
      expect(await link.evaluate((a) => [a.getAttribute("href"), a.target, a.rel])).toEqual([
        "https://donate.wikimedia.org/",
        "_blank",
        "noopener noreferrer",
      ]);
      await bounds(page, win);
      expect(await scanForViolations(page, info, "primary")).toEqual(before);
      await page.screenshot({ path: info.outputPath("primary.png") });
      await mouseClick(page, win.getByRole("button", { name: "Maybe Later" }));
      await settled(confirmation(page));
      await expect(
        confirmation(page).getByRole("button", { name: "Yes", exact: true }),
      ).toBeFocused();
      await bounds(page, confirmation(page));
      expect(await scanForViolations(page, info, "confirmation")).toEqual(before);
      await page.screenshot({ path: info.outputPath("confirmation.png") });
      await mouseClick(page, win.getByRole("button", { name: "Maybe Later" }));
      expect(await page.locator("#wikipedia-donation-confirmation").count()).toBe(1);
      // Sample every short press in the page, without a polling gap between phases.
      await page.evaluate(() => {
        window.wikipediaPresses = [];
        const a = document.querySelector("#wikipedia-donation-link");
        window.wikipediaObserver = new MutationObserver(() =>
          window.wikipediaPresses.push(a.classList.contains("wikipedia-donation-pressed")),
        );
        window.wikipediaObserver.observe(a, { attributes: true, attributeFilter: ["class"] });
      });
      await mouseClick(page, confirmation(page).getByRole("button", { name: "No", exact: true }));
      await expect(confirmation(page)).toBeHidden();
      await expect(link).toBeFocused();
      if (motion === "no-preference") {
        await expect
          .poll(() => page.evaluate(() => window.wikipediaPresses.filter(Boolean).length))
          .toBe(2);
        await expect(link).not.toHaveClass(/wikipedia-donation-pressed/);
        expect(await page.evaluate(() => window.wikipediaPresses.slice(0, 4))).toEqual([
          true,
          false,
          true,
          false,
        ]);
      } else {
        expect(await page.evaluate(() => window.wikipediaPresses.filter(Boolean))).toEqual([]);
        const modelingHalo = await page
          .locator("#modeling-portfolio-alert-sure")
          .evaluate((a) => getComputedStyle(a, "::after").animationName);
        expect(await link.evaluate((a) => getComputedStyle(a, "::after").animationName)).toBe(
          modelingHalo,
        );
      }
      await page.evaluate(() => window.wikipediaObserver.disconnect());
      await page.screenshot({ path: info.outputPath("released.png") });
      await win.getByRole("button", { name: "Maybe Later" }).focus();
      await page.keyboard.press("Space");
      await settled(confirmation(page));
      await page.keyboard.press("Escape");
      await expect(confirmation(page)).toBeHidden();
      await expect(link).toBeFocused();
      await mouseClick(page, win.getByRole("button", { name: "Maybe Later" }));
      await settled(confirmation(page));
      await mouseClick(
        page,
        confirmation(page).getByRole("button", { name: "Close", exact: true }),
      );
      await expect(confirmation(page)).toBeHidden();
      await mouseClick(page, win.getByRole("button", { name: "Maybe Later" }));
      await settled(confirmation(page));
      await page.keyboard.press("Enter");
      await expect(win).toBeHidden();
      await expect(focus).toBeFocused();
      await trigger(page);
      await mouseClick(page, win.getByRole("button", { name: "Maybe Later" }));
      await settled(confirmation(page));
      await win.getByRole("link").focus();
      await page.keyboard.press("Escape");
      await expect(win).toBeHidden();
      await trigger(page);
      await mouseClick(page, win.getByRole("button", { name: "Maybe Later" }));
      await settled(confirmation(page));
      await mouseClick(page, win.getByRole("button", { name: "Close", exact: true }));
      await expect(win).toBeHidden();
      await trigger(page);
      await context.route("https://donate.wikimedia.org/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<title>Local donation stand-in</title>" }),
      );
      const popupPromise = page.waitForEvent("popup");
      await mouseClick(page, link);
      const popup = await popupPromise;
      await popup.waitForLoadState();
      expect(popup.url()).toBe("https://donate.wikimedia.org/");
      await popup.close();
      await expect(win).toBeHidden();
      expect(requests.filter((url) => new URL(url).origin !== new URL(page.url()).origin)).toEqual([
        "https://donate.wikimedia.org/",
      ]);
      expect(await page.locator(".wikipedia-donation-pressed").count()).toBe(0);
    });
  }
}

test("Administrator catalogue, gameplay lock, double trigger, preview and reset", async ({
  page,
}) => {
  await openHomeDesktop(page, REVIEW_VIEWPORTS[2]);
  await page.evaluate(async () => {
    await window.homeResources.loadAdminResources();
  });
  expect(
    await page.evaluate(() =>
      window.rohinAdminOrchestrator.listEvents().filter((e) => e.id === "wikipedia-donation"),
    ),
  ).toEqual([{ id: "wikipedia-donation", label: "Wikipedia Donation", kind: "interactive" }]);
  expect(
    await page.evaluate(() => {
      const preview = window.rohinAdminOrchestrator.createEventPreview("wikipedia-donation");
      return {
        text: preview.textContent,
        inert: preview.inert,
        href: preview.querySelector("a").href,
      };
    }),
  ).toMatchObject({ inert: true, href: "https://donate.wikimedia.org/" });
  const locked = await page.evaluate(async () => {
    const definitions = window.homeEventRuntime.randomEventDefinitions;
    const lock = { id: "test-gameplay-lock", isGameplayLocked: () => true };
    definitions.push(lock);
    const result = await window.rohinAdminOrchestrator.runEvent("wikipedia-donation");
    definitions.splice(definitions.indexOf(lock), 1);
    return result;
  });
  expect(locked.ok).toBe(false);
  await expect(primary(page)).toBeHidden();
  await trigger(page);
  expect(
    (await page.evaluate(() => window.rohinAdminOrchestrator.runEvent("wikipedia-donation"))).ok,
  ).toBe(false);
  await mouseClick(page, primary(page).getByRole("button", { name: "Maybe Later" }));
  await settled(confirmation(page));
  await page.evaluate(() => window.rohinAdminOrchestrator.resetScene());
  await page.waitForLoadState("load");
  await expect(primary(page)).toBeHidden();
  await expect(confirmation(page)).toBeHidden();
});

for (const viewport of [REVIEW_VIEWPORTS[0], REVIEW_VIEWPORTS[2]]) {
  test(`${viewport.name}: real link stays clickable during a press and does not bubble newTabLink`, async ({
    page,
    context,
  }, info) => {
    await openHomeDesktop(page, viewport);
    await trigger(page);
    await page.evaluate(() => {
      window.wikipediaBubbledLinks = 0;
      document.addEventListener("click", (e) => {
        if (e.target.closest('a[target="_blank"]')) window.wikipediaBubbledLinks += 1;
      });
    });
    // Keep the short press visible even when host load delays Playwright commands.
    await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2030-01-02T00:00:00Z"));
    await mouseClick(page, primary(page).getByRole("button", { name: "Maybe Later" }));
    await page.clock.runFor(300);
    await settled(confirmation(page));
    await mouseClick(page, confirmation(page).getByRole("button", { name: "No", exact: true }));
    await expect(confirmation(page)).toBeHidden();
    await expect(primary(page).getByRole("link")).toHaveClass(/wikipedia-donation-pressed/);
    await page.screenshot({ path: info.outputPath("pressed.png") });
    await context.route("https://donate.wikimedia.org/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Local stand-in</title>" }),
    );
    const popupPromise = page.waitForEvent("popup");
    await mouseClick(page, primary(page).getByRole("link"));
    const popup = await popupPromise;
    await popup.waitForLoadState();
    expect(popup.url()).toBe("https://donate.wikimedia.org/");
    await popup.close();
    await page.clock.runFor(1000);
    await expect(primary(page)).toBeHidden();
    expect(await page.evaluate(() => window.wikipediaBubbledLinks)).toBe(0);
    expect(await page.locator(".wikipedia-donation-pressed").count()).toBe(0);
  });
}

for (const viewport of [REVIEW_VIEWPORTS[0], REVIEW_VIEWPORTS[2]]) {
  test(`${viewport.name}: Administrator preview, direct control and Credits`, async ({
    page,
  }, info) => {
    test.setTimeout(60000);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      Math.random = () => 0.999999;
      localStorage.setItem(
        "personalSitePlayerProfileV1",
        JSON.stringify({
          id: "player-rohin-neko",
          name: "rohin ^.^",
          icon: "assets/neko-assets/sprites/yawn1.png",
          rerollCount: 0,
        }),
      );
      sessionStorage.setItem(
        "personalSiteAdministratorProofV1",
        JSON.stringify({
          proof: `${"a".repeat(32)}.${"b".repeat(32)}`,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        }),
      );
    });
    await page.goto("/home.html");
    await page.locator('#about-window [data-close="about"]').click();
    await page.locator('.taskbar-icon[data-app="admin-controls"]').click();
    await expect(page.locator("#admin-controls-window")).toBeVisible();
    await expect(page.locator("#admin-controls-window")).not.toHaveClass(/is-opening/);
    await page.locator('[data-admin-tab="events"]').click();
    await page.locator("#admin-event-list").selectOption("wikipedia-donation");
    const preview = page.locator(
      '#admin-event-preview [data-admin-event-preview-window="wikipedia-donation"]',
    );
    await expect(preview).toBeVisible();
    await expect
      .poll(() => preview.locator("img").evaluate((img) => img.complete && img.naturalWidth))
      .toBe(48);
    await page.screenshot({ path: info.outputPath("administrator.png") });
    await page.locator("#admin-trigger-now").click();
    await settled(primary(page));
    await primary(page).getByRole("button", { name: "Maybe Later" }).click();
    await settled(confirmation(page));
    await confirmation(page).getByRole("button", { name: "Yes", exact: true }).click();
    await expect(primary(page)).toBeHidden();
    await page.locator('#admin-controls-window [data-close="admin-controls"]').click();
    await page.locator('.taskbar-icon[data-app="credits"]').click();
    const credits = page.locator('[data-app-window="credits"]');
    await expect(credits).not.toHaveClass(/is-opening/);
    await credits.getByText(/Wikipedia puzzle-globe logo/).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("credits.png") });
    await expect(credits.getByRole("link", { name: "CC BY-SA 3.0", exact: true })).toHaveAttribute(
      "href",
      "https://creativecommons.org/licenses/by-sa/3.0/",
    );
  });
}

test.describe("high density display", () => {
  test.use({ deviceScaleFactor: 2 });
  test("loads the 96px logo, stays open and follows the link with Enter", async ({
    page,
    context,
  }) => {
    await openHomeDesktop(page, REVIEW_VIEWPORTS[0]);
    await trigger(page);
    await expect
      .poll(() =>
        primary(page)
          .locator("img")
          .evaluate((img) => img.currentSrc),
      )
      .toContain("wikipedia-logo-96.png");
    await page.clock.install();
    await page.clock.fastForward(61000);
    await expect(primary(page)).toBeVisible();
    await context.route("https://donate.wikimedia.org/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Local stand-in</title>" }),
    );
    const popupPromise = page.waitForEvent("popup");
    await page.keyboard.press("Enter");
    const popup = await popupPromise;
    await popup.waitForLoadState();
    expect(popup.url()).toBe("https://donate.wikimedia.org/");
    await popup.close();
    await page.clock.runFor(300);
    await expect(primary(page)).toBeHidden();
  });
});
