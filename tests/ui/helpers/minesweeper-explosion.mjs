import { expect } from "../deterministic.mjs";
import { replaceOnce, routeHomeScript } from "./home-script-routes.mjs";

export async function open(
  page,
  viewport,
  motion = "no-preference",
  administrator = false,
  waitForReady = true,
  launchGame = true,
) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: motion });
  await page.addInitScript((administrator) => {
    Math.random = () => 0.5;
    localStorage.clear();
    localStorage.setItem("rohin-os-motion-notice-dismissed", "yes");
    sessionStorage.clear();
    if (administrator) {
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
          proof: "a".repeat(32) + "." + "b".repeat(32),
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        }),
      );
    }
    window.__flashes = [];
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!node.matches?.(".ms-blast-explosion")) continue;
          const sample = { painted: false };
          window.__flashes.push(sample);
          const inspect = () => {
            if (!node.isConnected) return;
            sample.painted ||= node
              .getContext("2d")
              .getImageData(0, 0, node.width, node.height)
              .data.some((value) => value !== 0);
            requestAnimationFrame(inspect);
          };
          requestAnimationFrame(inspect);
        }
    }).observe(document, { childList: true, subtree: true });
    window.__plays = [];
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.__plays.push(this.currentSrc || this.src);
      this.volume = 0;
      return nativePlay.call(this);
    };
  }, administrator);
  await routeHomeScript(page, "minesweeper", (source) =>
    replaceOnce(
      replaceOnce(
        source,
        "window.homeMinesweeper = Object.freeze({",
        "window.__msState = () => JSON.parse(JSON.stringify(msState)); window.__hasIssued = () => msStats.hasIssuedGame(); window.homeMinesweeper = Object.freeze({",
      ),
      "msStats.recordInput(input);",
      "{ msStats.recordInput(input); (window.__msInputCalls ||= []).push(structuredClone(input)); }",
    ),
  );
  await page.goto("/home.html");
  expect(await page.locator('[data-home-resource="minesweeper-explosion"]').count()).toBe(0);
  await page.locator('#about-window [data-close="about"]').click();
  if (launchGame) {
    await page
      .getByRole("toolbar", { name: "Taskbar" })
      .getByRole("button", { name: "Minesweeper", exact: true })
      .click();
    if (waitForReady) await page.evaluate(() => window.homeResources.loadMinesweeperExplosion());
  }
  return page.locator('[data-app-window="minesweeper"]');
}
export async function expectRealHole(page) {
  const point = await page
    .locator("[data-ms-blast-missing]")
    .first()
    .evaluate((cell) => {
      const rect = cell.getBoundingClientRect(),
        win = cell.closest('[data-app-window="minesweeper"]');
      const target = document.createElement("button");
      target.id = "blast-hole-target";
      target.textContent = "Behind";
      const x = rect.x + rect.width / 2,
        y = rect.y + rect.height / 2;
      target.style.cssText = `position:fixed;left:${x - 4}px;top:${y - 4}px;width:8px;height:8px;padding:0;pointer-events:auto;z-index:${Number(getComputedStyle(win).zIndex) - 1}`;
      target.addEventListener("click", () => {
        window.__holeClicks = (window.__holeClicks || 0) + 1;
      });
      win.parentElement.append(target);
      return { x, y, before: window.__holeClicks || 0 };
    });
  const hit = await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    const win = document.querySelector('[data-app-window="minesweeper"]');
    const clip = win.style.clipPath;
    win.style.clipPath = "none";
    const blockedWithoutHole = Boolean(
      document.elementFromPoint(x, y)?.closest('[data-app-window="minesweeper"]'),
    );
    win.style.clipPath = clip;
    return {
      outside: !target.closest('[data-app-window="minesweeper"]'),
      id: target.id,
      blockedWithoutHole,
    };
  }, point);
  expect(hit).toEqual({ outside: true, id: "blast-hole-target", blockedWithoutHole: true });
  await page.mouse.click(point.x, point.y);
  expect(await page.evaluate(() => window.__holeClicks)).toBe(point.before + 1);
  await page.locator("#blast-hole-target").evaluate((e) => e.remove());
}
