import { verifiedMinesweeperFixtures } from "../helpers/verified-ms-snake-fixtures.mjs";
import { expect, test } from "./deterministic.mjs";
import { scanForViolations } from "./helpers/accessibility-contracts.mjs";
import { replaceOnce, routeHomeScript } from "./helpers/home-script-routes.mjs";
import { consumeDiagnostics, installGameStatsBackend } from "./helpers/rendered-site.mjs";
import {
  ISSUED_API_BASE_URL,
  installIssuedGameApi,
  issuedDescriptor,
} from "./helpers/verified-game-session.mjs";

async function open(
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
async function lose(page, force = true) {
  await page.evaluate((force) => {
    window.__msInputCalls = [];
    window.homeMinesweeper.msNewGame("beginner");
    if (force) window.homeMinesweeperExplosion.forceNext();
    document.querySelectorAll("#ms-grid .ms-cell")[40].click();
  }, force);
  await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
  await page.evaluate(() => document.querySelectorAll("#ms-grid .ms-cell")[0].click());
  await expect(page.locator("#ms-reset")).toHaveAttribute("data-face", "lose");
}
const presentationResult = (page) =>
  page.evaluate(() => ({
    state: window.__msState().engineState,
    completion: window.__msState().completionHandled,
    inputs: window.__msInputCalls,
    stats: Object.fromEntries(Object.entries(localStorage)),
  }));
async function expectRealHole(page) {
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
for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
]) {
  for (const motion of ["no-preference", "reduce"]) {
    test(`blast lifecycle ${viewport.width} ${motion}`, async ({ page }, info) => {
      const app = await open(page, viewport, motion);
      const accessibilityBefore = await scanForViolations(page, info, "before");
      await lose(page, false);
      const plain = await page.evaluate(() => window.__msState());
      const recorded = await page.evaluate(() => ({
        inputs: window.__msInputCalls,
        stats: Object.fromEntries(Object.entries(localStorage)),
      }));
      await app.locator("#ms-reset").click();
      const plainReset = await presentationResult(page);
      await lose(page);
      const blasted = await page.evaluate(() => window.__msState());
      // Independent engine/result identity, including the actual recorded input state.
      expect(blasted.engineState).toEqual(plain.engineState);
      expect(blasted.completionHandled).toBe(plain.completionHandled);
      expect(
        await page.evaluate(() => ({
          inputs: window.__msInputCalls,
          stats: Object.fromEntries(Object.entries(localStorage)),
        })),
      ).toEqual(recorded);
      await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
      if (motion === "no-preference")
        expect(await page.evaluate(() => window.__flashes)).toEqual([{ painted: true }]);
      expect(await presentationResult(page)).toEqual({
        state: plain.engineState,
        completion: plain.completionHandled,
        ...recorded,
      });
      const holes = await page.locator("[data-ms-blast-missing]").count();
      expect(holes).toBeGreaterThan(3);
      await expectRealHole(page);
      expect(await scanForViolations(page, info, "settled")).toEqual(accessibilityBefore);
      await page.screenshot({ path: info.outputPath("settled.png") });
      expect(
        await page.evaluate(
          () => window.__plays.filter((s) => s.includes("rocket-explosion")).length,
        ),
      ).toBe(1);
      await app.getByRole("button", { name: "Close", exact: true }).click();
      await expect(app).toBeHidden();
      await expect(page.locator(".ms-blast-debris > *")).toHaveCount(0);
      await page
        .getByRole("toolbar", { name: "Taskbar" })
        .getByRole("button", { name: "Minesweeper", exact: true })
        .click();
      await expect(app).toBeVisible();
      await app.evaluate(async (e) => {
        await Promise.all(e.getAnimations().map((a) => a.finished));
      });
      expect(await page.locator("[data-ms-blast-missing]").count()).toBe(holes);
      await expectRealHole(page);
      await page.screenshot({ path: info.outputPath("reopened.png") });
      await app.locator("#ms-reset").click();
      await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
      await expect(app).not.toHaveAttribute("data-ms-blast-state");
      expect(await presentationResult(page)).toEqual(plainReset);
      await page.screenshot({ path: info.outputPath("reset.png") });
      await lose(page);
      await app.locator("#ms-difficulty").selectOption("intermediate");
      await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
      await expect(page.locator(".ms-blast-debris > *")).toHaveCount(0);
    });
  }
}
test("effects, audio and page exit guards; presentation preview preserves game", async ({
  page,
}, info) => {
  const app = await open(page, { width: 768, height: 1024 });
  expect(
    await page.evaluate(() => {
      window.homeEventRuntime.suppressAdminNaturalTriggersForCurrentTask();
      const random = Math.random;
      Math.random = () => 0;
      const exploded = window.homeMinesweeperExplosion.tryLoss();
      Math.random = random;
      return exploded;
    }),
  ).toBe(false);
  const sound = page.locator("audio[data-minesweeper-explosion-sound]");
  await expect(sound).toHaveCount(1);
  const soundSource = await sound.getAttribute("src");
  expect((await page.request.get(soundSource)).status()).toBe(200);
  const before = await page.evaluate(() => window.__msState());
  await page.evaluate(() =>
    window.homeEventRuntime.showManagedRandomEventWindow(
      document.getElementById("random-event-window"),
      { isVisible: () => false },
    ),
  );
  await expect(page.locator("#random-event-window")).toBeVisible();
  await page.evaluate(() => {
    document.body.classList.add("is-admin-audio-off");
    window.homeMinesweeperExplosion.preview();
  });
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  expect(await page.evaluate(() => window.__msState())).toEqual(before);
  await page.screenshot({ path: info.outputPath("tablet-static-damage.png") });
  await expect(page.locator("#random-event-window")).toBeVisible();
  await page.evaluate(() => window.homeEventRuntime.closeRandomEventWindow());
  await expect(page.locator("#random-event-window")).toBeHidden();
  expect(
    await page.evaluate(() => window.__plays.filter((s) => s.includes("rocket-explosion")).length),
  ).toBe(0);
  await page.evaluate(() => {
    document.body.classList.add("is-admin-vfx-off");
  });
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  expect(await page.evaluate(() => window.homeMinesweeperExplosion.preview())).toBe(false);
  await page.evaluate(() => document.body.classList.remove("is-admin-vfx-off"));
  await lose(page);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  await expect(page.locator(".ms-blast-debris")).toHaveCount(0);
});

test("dragging keeps holes local; resize, second preview, and hidden loss", async ({
  page,
}, info) => {
  const app = await open(page, { width: 1440, height: 900 });
  await lose(page);
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await page.screenshot({ path: info.outputPath("wide-settled.png") });
  const clip = await app.evaluate((e) => e.style.clipPath);
  const title = await app.locator(".title-bar-text").first().boundingBox();
  const before = await app.boundingBox();
  await page.mouse.move(title.x + 40, title.y + 8);
  await page.mouse.down();
  await page.mouse.move(title.x + 180, title.y + 80, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await app.boundingBox()).x).not.toBe(before.x);
  expect(await app.evaluate((e) => e.style.clipPath)).toBe(clip);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectRealHole(page);
  await app.evaluate((e) => {
    e.style.width = "420px";
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expectRealHole(page);
  await page.evaluate(() => window.homeMinesweeperExplosion.preview());
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await page.evaluate(() => {
    window.homeMinesweeper.msNewGame("beginner");
    document.querySelectorAll("#ms-grid .ms-cell")[40].click();
  });
  await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
  await page.evaluate(() => {
    document.querySelector('[data-app-window="minesweeper"]').classList.add("is-hidden");
    window.homeMinesweeperExplosion.forceNext();
    document.querySelectorAll("#ms-grid .ms-cell")[0].click();
  });
  await expect(app).not.toHaveAttribute("data-ms-blast-state");
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
});

test("Administrator Run controls arm and preview the real module", async ({ page }, info) => {
  await open(page, { width: 1280, height: 800 }, "reduce", true);
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Admin", exact: true })
    .click();
  await expect(page.locator("#admin-controls-window")).toBeVisible();
  await page.locator('[data-admin-tab="run"]').click();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.screenshot({ path: info.outputPath(`admin-${width}.png`) });
  }
  await page.locator("#admin-ms-force").click();
  await lose(page, false);
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
  await page.evaluate(() => window.homeMinesweeper.msNewGame("beginner"));
  await page.locator("#admin-ms-preview").click();
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
  await page.locator('#admin-controls-window [data-close="admin-controls"]').click();
  await page.locator("#admin-controls-window").evaluate(async (e) => {
    await Promise.all(e.getAnimations().map((a) => a.finished));
  });
  await expect(page.locator("#admin-controls-window")).toBeHidden();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Credits", exact: true })
    .click();
  await expect(page.locator('[data-app-window="credits"]')).toBeVisible();
  await page.locator('[data-app-window="credits"]').evaluate(async (e) => {
    await Promise.all(e.getAnimations().map((a) => a.finished));
  });
  await page.locator('[data-app-window="credits"] [data-close="credits"]').focus();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.screenshot({ path: info.outputPath(`credits-${width}.png`) });
  }
});

test("a loss during cold asset loading stays ordinary and loading recovers", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/minesweeper/explosion-frames.png", async (route) => {
    await gate;
    await route.continue();
  });
  await open(page, { width: 1280, height: 800 }, "reduce", false, false);
  await page.waitForFunction(() => Boolean(window.homeMinesweeperExplosion));
  await lose(page);
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  release();
  await page.evaluate(() => window.homeResources.loadMinesweeperExplosion());
  await lose(page);
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
});

test("unfinished preview close drops the issued game and stops its timer", async ({ page }) => {
  const initial = verifiedMinesweeperFixtures.validWin.initial;
  await installGameStatsBackend(page, { apiBaseUrl: ISSUED_API_BASE_URL });
  const api = await installIssuedGameApi(page, {
    boards: {
      minesweeper: issuedDescriptor("minesweeper", { difficulty: "beginner" }, 1, { initial }),
    },
  });
  const app = await open(page, { width: 1280, height: 800 }, "reduce");
  await page.locator("#ms-grid .ms-cell").nth(initial.firstCell).click();
  await expect.poll(() => page.evaluate(() => window.__hasIssued())).toBe(true);
  const active = await page.evaluate(() => window.__msState());
  expect(active.gameOver).toBe(false);
  expect(active.timerId).not.toBeNull();
  await page.evaluate(() => window.homeMinesweeperExplosion.preview());
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await app.getByRole("button", { name: "Close", exact: true }).click();
  await expect(app).toBeHidden();
  const closed = await page.evaluate(() => ({
    state: window.__msState(),
    issued: window.__hasIssued(),
  }));
  expect(closed.issued).toBe(false);
  expect(closed.state.timerId).toBeNull();
  expect(closed.state.engineState).toBeNull();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper", exact: true })
    .click();
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  expect(api.issued).toHaveLength(1);
  expect(api.finishes).toHaveLength(0);
  expect(api.published).toHaveLength(0);
});

test("clearing damage preserves the ordinary lost banner and empty-board preview is harmless", async ({
  page,
}) => {
  const app = await open(page, { width: 1280, height: 800 }, "reduce");
  await lose(page);
  await page.evaluate(() => document.body.classList.add("is-admin-vfx-off"));
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  await expect(page.locator("#ms-lose-banner")).toHaveClass(/is-visible/);
  expect(
    await page.locator("#ms-lose-banner").evaluate((e) => getComputedStyle(e).visibility),
  ).toBe("visible");
  await page.evaluate(() => {
    document.body.classList.remove("is-admin-vfx-off");
  });
  await page.evaluate(() => window.homeMinesweeperExplosion.preview());
  await page.evaluate(() => window.homeMinesweeperExplosion.reset());
  await expect(page.locator("#ms-lose-banner")).toHaveClass(/is-visible/);
  await page.evaluate(() => {
    window.homeMinesweeper.msNewGame("beginner");
    document.querySelector("#ms-grid").replaceChildren();
    window.__plays = [];
    window.homeMinesweeperExplosion.preview();
  });
  await expect(page.locator(".ms-blast-debris")).toHaveCount(0);
  await expect(app).not.toHaveAttribute("data-ms-blast-state");
  expect(await page.evaluate(() => window.__plays)).toEqual([]);
});

for (const blast of [true, false])
  test(`a loss after a preview on an unfinished board keeps its banner: blast ${blast}`, async ({
    page,
  }) => {
    const app = await open(page, { width: 1280, height: 800 }, "reduce");
    const banner = page.locator("#ms-lose-banner");
    const shown = () =>
      banner.evaluate((element) => ({
        lost: element.classList.contains("is-visible"),
        visibility: getComputedStyle(element).visibility,
      }));
    await page.evaluate(() => {
      window.homeMinesweeper.msNewGame("beginner");
      document.querySelectorAll("#ms-grid .ms-cell")[40].click();
    });
    await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
    await page.evaluate(() => window.homeMinesweeperExplosion.preview());
    await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
    await page.evaluate((blast) => {
      if (blast) window.homeMinesweeperExplosion.forceNext();
      document.querySelectorAll("#ms-grid .ms-cell")[0].click();
    }, blast);
    await expect(page.locator("#ms-reset")).toHaveAttribute("data-face", "lose");
    await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
    // The damage hides the banner; the game still marks the board lost.
    const damaged = await shown();
    await page.evaluate(() => document.body.classList.add("is-admin-vfx-off"));
    await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
    const repaired = await shown();
    await page.evaluate(() => document.body.classList.remove("is-admin-vfx-off"));
    await app.locator("#ms-reset").click();
    expect({ damaged, repaired, fresh: await shown() }).toEqual({
      damaged: { lost: true, visibility: "hidden" },
      repaired: { lost: true, visibility: "visible" },
      fresh: { lost: false, visibility: "visible" },
    });
  });

test("closing a won board with preview damage deals a fresh game", async ({ page }) => {
  // A saved profile, as the Administrator has, keeps the win from asking for a name.
  const app = await open(page, { width: 1280, height: 800 }, "reduce", true);
  await page.evaluate(() => {
    window.homeMinesweeper.msNewGame("beginner");
    document.querySelectorAll("#ms-grid .ms-cell")[40].click();
  });
  await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
  await page.evaluate(() => {
    window.__msState().cells.forEach((cell, index) => {
      if (!cell.mine) document.querySelectorAll("#ms-grid .ms-cell")[index].click();
    });
  });
  await expect(page.locator("#ms-reset")).toHaveAttribute("data-face", "win");
  await page.evaluate(() => window.homeMinesweeperExplosion.preview());
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await app.getByRole("button", { name: "Close", exact: true }).click();
  await expect(app).toBeHidden();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper", exact: true })
    .click();
  await expect(app).toBeVisible();
  await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
  await expect(app).not.toHaveAttribute("data-ms-blast-state");
  await expect(page.locator("#ms-reset")).toHaveAttribute("data-face", "smile");
  expect(await page.evaluate(() => window.__msState().gameOver)).toBe(false);
});

for (const blast of [true, false])
  test(`real loss runtime suppresses ordinary event: ${blast}`, async ({ page }) => {
    await routeHomeScript(page, "eventRuntime", (source) =>
      replaceOnce(
        source,
        "observeActivity(triggerRandomEvents);",
        `
    window.__lossSelections=[]; window.__lossRuns=0;
    const probe=registerRandomEvent({id:'test-only-ms-loss',canTrigger:({triggerName})=>triggerName==='gameLoss',run:()=>{window.__lossRuns++;}});
    observeActivity((name,detail)=>{
      if(name!=='gameLoss')return triggerRandomEvents(name,detail);
      const saved=[...randomEventDefinitions], random=Math.random;
      randomEventDefinitions.splice(0,randomEventDefinitions.length,probe); Math.random=()=>0;
      try {const handled=triggerRandomEvents(name,detail);window.__lossSelections.push({handled,pending:randomEventPendingDefinitions.has(probe),explosion:detail.explosion});return handled;}
      finally {Math.random=random;randomEventDefinitions.splice(0,randomEventDefinitions.length,...saved);}
    });`,
      ),
    );
    await open(page, { width: 1280, height: 800 }, "reduce");
    await lose(page, blast);
    expect(await page.evaluate(() => window.__lossSelections)).toEqual([
      { handled: !blast, pending: !blast, explosion: blast },
    ]);
    if (!blast)
      await expect.poll(() => page.evaluate(() => window.__lossRuns), { timeout: 10000 }).toBe(1);
    else expect(await page.evaluate(() => window.__lossRuns)).toBe(0);
  });

for (const resource of ["script", "stylesheet", "sprite"])
  test(`${resource} failure retries a fresh request`, async ({ page, diagnostics }) => {
    const path = {
      script: "scripts/home/features/minesweeper-explosion.js",
      stylesheet: "styles/home/minesweeper-explosion.css",
      sprite: "assets/random-events/minesweeper/explosion-frames.png",
    }[resource];
    let attempts = 0,
      release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(`**/${path}*`, async (route) => {
      attempts++;
      if (attempts === 1) {
        await gate;
        await route.fulfill({ status: 503, body: "test-only transient failure" });
      } else await route.continue();
    });
    const app = await open(page, { width: 1280, height: 800 }, "reduce", false, false);
    await page.evaluate(() => {
      window.__loadAttempt = window.homeResources.loadMinesweeperExplosion();
    });
    release();
    expect(await page.evaluate(() => window.__loadAttempt)).toBe(false);
    expect(attempts).toBe(1);
    expect(await page.evaluate(() => window.homeResources.loadMinesweeperExplosion())).toBe(true);
    expect(attempts).toBe(2);
    await lose(page);
    await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
    consumeDiagnostics(diagnostics, {
      consoleErrors: [/503/],
      errorResponses: [new RegExp(`503 .*${path.replaceAll(".", "\\.")}`)],
    });
  });

test("Administrator reports a failed force load and its real Audio switch mutes blasts", async ({
  page,
  diagnostics,
}) => {
  let attempts = 0;
  await page.route("**/scripts/home/features/minesweeper-explosion.js*", async (route) => {
    attempts++;
    if (attempts <= 2) await route.fulfill({ status: 503, body: "test-only transient failure" });
    else await route.continue();
  });
  await open(page, { width: 1280, height: 800 }, "reduce", true, false, false);
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Admin", exact: true })
    .click();
  await expect(page.locator("#admin-controls-window")).toBeVisible();
  await page.locator("#admin-ms-force").click();
  await expect(page.locator("#admin-controls-announcer")).toHaveText(
    "Minesweeper blast could not load. Try again.",
  );
  await page.locator("#admin-ms-preview").click();
  await expect.poll(() => attempts).toBe(2);
  await expect
    .poll(() => page.evaluate(() => window.homeResources.resourceState("minesweeper-explosion")))
    .toBe("idle");
  await page.locator("#admin-ms-force").click();
  await expect(page.locator("#admin-controls-announcer")).toContainText(
    "next visible Minesweeper loss",
  );
  await page.locator('[data-admin-tab="capture"]').click();
  await page.locator('label[for="admin-audio"]').click();
  await expect(page.locator("#admin-audio")).not.toBeChecked();
  await page.locator('#admin-controls-window [data-close="admin-controls"]').click();
  await expect(page.locator("#admin-controls-window")).toBeHidden();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper", exact: true })
    .click();
  await lose(page, false);
  await expect(page.locator('[data-app-window="minesweeper"]')).toHaveAttribute(
    "data-ms-blast-state",
    "settled",
  );
  const media = await page
    .locator("audio[data-minesweeper-explosion-sound]")
    .evaluate((a) => ({ paused: a.paused, muted: a.muted }));
  expect(media).toEqual({ paused: true, muted: true });
  expect(
    await page.evaluate(() => window.__plays.filter((s) => s.includes("rocket-explosion")).length),
  ).toBe(0);
  consumeDiagnostics(diagnostics, {
    consoleErrors: [/503/, /503/],
    errorResponses: [/503 .*minesweeper-explosion.js/, /503 .*minesweeper-explosion.js/],
  });
});

test("rejected playback does not interrupt flight, and digit flicker resumes after reopen", async ({
  page,
}) => {
  const app = await open(page, { width: 1280, height: 800 });
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException("test-only playback refusal", "NotAllowedError"));
  });
  await lose(page);
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  expect(await page.evaluate(() => window.__flashes)).toEqual([{ painted: true }]);
  await app.getByRole("button", { name: "Close", exact: true }).click();
  await expect(app).toBeHidden();
  await page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper", exact: true })
    .click();
  const restarted = await page
    .locator("#ms-mines img")
    .evaluateAll((elements) => elements.find((e) => e.style.opacity)?.getAttribute("src"));
  expect(restarted).toBeTruthy();
  await expect
    .poll(async () => {
      const source = await page
        .locator("#ms-mines img")
        .evaluateAll((elements) => elements.find((e) => e.style.opacity)?.getAttribute("src"));
      return Boolean(source && source !== restarted);
    })
    .toBe(true);
});

for (const exit of ["keyboard face", "difficulty", "close", "effects", "page exit"])
  test(`real media stops and rewinds on ${exit}`, async ({ page }) => {
    const app = await open(page, { width: 1280, height: 800 });
    const sound = page.locator("audio[data-minesweeper-explosion-sound]");
    await sound.evaluate((a) => {
      a.loop = true;
    });
    await page.evaluate(() => window.homeMinesweeperExplosion.preview());
    await expect.poll(() => sound.evaluate((a) => a.paused)).toBe(false);
    await expect.poll(() => sound.evaluate((a) => a.currentTime)).toBeGreaterThan(0.05);
    if (exit === "keyboard face") {
      await app.locator("#ms-reset").focus();
      await page.keyboard.press("Enter");
    } else if (exit === "difficulty")
      await app.locator("#ms-difficulty").selectOption("intermediate");
    else if (exit === "close")
      await app.getByRole("button", { name: "Close", exact: true }).click();
    else if (exit === "effects")
      await page.evaluate(() => document.body.classList.add("is-admin-vfx-off"));
    else await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect
      .poll(() => sound.evaluate((a) => ({ paused: a.paused, position: a.currentTime })))
      .toEqual({ paused: true, position: 0 });
    await expect(page.locator("[data-ms-blast-missing]")).toHaveCount(0);
    await expect(page.locator(".ms-blast-debris > *")).toHaveCount(0);
  });

test("settled decorative debris lets real icon and taskbar clicks pass through", async ({
  page,
}) => {
  const app = await open(page, { width: 1280, height: 800 });
  await lose(page);
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  const piece = page.locator(".ms-blast-debris .ms-cell").first();
  const icon = page.locator('.desktop-icon[data-app="credits"]');
  const button = page
    .getByRole("toolbar", { name: "Taskbar" })
    .getByRole("button", { name: "Minesweeper", exact: true });
  for (const target of [icon, button]) {
    const rect = await target.boundingBox();
    // Place a real settled piece across the input target to exercise its hit testing.
    await piece.evaluate((e, r) => {
      e.style.transform = `translate(${r.x + r.width / 2 - 10}px,${r.y + r.height / 2 - 10}px)`;
    }, rect);
    expect(
      await page.evaluate(
        (r) =>
          document
            .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            ?.closest(".ms-blast-debris") === null,
        rect,
      ),
    ).toBe(true);
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (target === icon) await expect(page.locator('[data-app-window="credits"]')).toBeVisible();
    else await expect(app).toBeHidden();
  }
});
