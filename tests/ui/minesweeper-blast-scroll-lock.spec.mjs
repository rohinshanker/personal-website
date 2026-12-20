import { expect, test } from "./deterministic.mjs";
import { expectRealHole, open } from "./helpers/minesweeper-explosion.mjs";

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

async function barGeometry(board) {
  return board.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const thickness = element.offsetHeight - element.clientHeight;
    const range = element.scrollWidth - element.clientWidth;
    // Chromium exposes two 16px button slots at each horizontal end.
    const end = 32;
    const track = element.clientWidth - end * 2;
    const thumb = (track * element.clientWidth) / element.scrollWidth;
    const thumbLeft = rect.x + end + ((track - thumb) * element.scrollLeft) / range;
    return {
      x: rect.x,
      y: rect.y + element.clientHeight + thickness / 2,
      width: element.clientWidth,
      thickness,
      range,
      left: element.scrollLeft,
      thumb,
      thumbLeft,
      trackLeft: rect.x + end,
      trackRight: rect.x + element.clientWidth - end,
    };
  });
}

async function settleScroll(board) {
  await board.evaluate(
    (element) =>
      new Promise((resolve, reject) => {
        let previous = element.scrollLeft,
          stable = 0,
          frames = 0;
        const sample = () => {
          const current = element.scrollLeft;
          stable = current === previous ? stable + 1 : 0;
          previous = current;
          if (stable >= 3) resolve();
          else if (++frames > 120) reject(new Error("Native scrolling did not settle"));
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
  );
}

async function scrollbarInputs(page, board, live) {
  const measurements = [];
  for (const input of ["right", "left", "thumb", "track"]) {
    if (live)
      await board.evaluate((e) => {
        e.scrollLeft = (e.scrollWidth - e.clientWidth) / 2;
      });
    if (live) await settleScroll(board);
    const bar = await barGeometry(board);
    expect(bar.thickness).toBeGreaterThan(0);
    if (input === "thumb") {
      const x = bar.thumbLeft + bar.thumb / 2;
      const direction = bar.left > bar.range / 2 ? -1 : 1;
      await page.mouse.move(x, bar.y);
      await page.mouse.down();
      await page.mouse.move(x + direction * 60, bar.y, { steps: 12 });
      await page.mouse.up();
    } else {
      const rightGap = bar.trackRight - bar.thumbLeft - bar.thumb;
      const trackX =
        rightGap > 1
          ? bar.thumbLeft + bar.thumb + rightGap / 2
          : (bar.trackLeft + bar.thumbLeft) / 2;
      const x = input === "right" ? bar.x + bar.width - 8 : input === "left" ? bar.x + 8 : trackX;
      await page.mouse.click(x, bar.y);
    }
    if (live) {
      if (input === "right")
        await expect.poll(() => board.evaluate((e) => e.scrollLeft)).toBeGreaterThan(bar.left);
      else if (input === "left")
        await expect.poll(() => board.evaluate((e) => e.scrollLeft)).toBeLessThan(bar.left);
      else await expect.poll(() => board.evaluate((e) => e.scrollLeft)).not.toBe(bar.left);
      await settleScroll(board);
    } else {
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      expect(await board.evaluate((e) => e.scrollLeft)).toBe(bar.left);
    }
    measurements.push({
      input,
      before: bar.left,
      after: await board.evaluate((e) => e.scrollLeft),
      thickness: bar.thickness,
    });
  }
  console.log(live ? "Live scrollbar" : "Locked scrollbar", measurements);
}

for (const viewport of [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800, narrow: true },
  { width: 375, height: 812, difficulty: "intermediate" },
]) {
  test(`${viewport.difficulty || "expert"} blast scroll lock ${viewport.width}${viewport.narrow ? " narrowed" : ""}`, async ({
    page,
  }, info) => {
    const { narrow, difficulty = "expert", ...size } = viewport;
    const app = await open(page, size);
    await app.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    await app.locator("#ms-difficulty").selectOption(difficulty);
    const board = app.locator(".ms-board");
    const natural = await board.evaluate((element) => ({
      width: element.clientWidth,
      content: element.scrollWidth,
    }));
    console.log(difficulty, "overflow", viewport.width, natural);
    if (narrow) {
      await app.evaluate((element) => {
        element.style.width = "320px";
        element.style.minWidth = "0";
      });
    }
    await expect.poll(() => board.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    if (narrow)
      await board.evaluate((element) => {
        element.style.height = "140px";
        element.style.alignItems = "flex-start";
      });
    await scrollbarInputs(page, board, true);
    await page
      .locator("#ms-grid .ms-cell")
      .nth(difficulty === "expert" ? 240 : 128)
      .evaluate((e) => e.click());
    await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
    // Start in the middle so both directions, focus and script scrolls matter.
    await board.evaluate((element) => {
      element.scrollLeft = 100;
      if (element.scrollHeight > element.clientHeight) element.scrollTop = 40;
    });
    await page.screenshot({ path: info.outputPath("before.png") });
    await page.evaluate(() => {
      const index = window
        .__msState()
        .cells.findIndex(
          (cell, i) =>
            cell.mine && i % window.__msState().cols >= 9 && i % window.__msState().cols <= 13,
        );
      window.homeMinesweeperExplosion.forceNext();
      document.querySelectorAll("#ms-grid .ms-cell")[index].click();
    });
    await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
    await page.screenshot({ path: info.outputPath("after.png") });
    await board.evaluate((element) => {
      const tile = element.querySelector(".ms-cell");
      const holes = [...document.querySelectorAll("[data-ms-blast-missing]")];
      const snapshot = () => {
        const r = tile.getBoundingClientRect();
        return [
          element.scrollLeft,
          element.scrollTop,
          r.x,
          r.y,
          element.clientWidth,
          element.clientHeight,
          window.scrollX,
          window.scrollY,
          ...holes.flatMap((hole) => {
            const r = hole.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height];
          }),
        ];
      };
      window.__lockExpected = snapshot();
      window.__lockSlips = [];
      window.__lockFrames = 0;
      window.__lockSampling = true;
      const sample = () => {
        if (!window.__lockSampling) return;
        window.__lockFrames++;
        const values = snapshot();
        if (values.some((value, i) => value !== window.__lockExpected[i]))
          window.__lockSlips.push(values);
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const rect = await board.boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    for (const delta of [-300, 300]) await page.mouse.wheel(delta, delta);
    await scrollbarInputs(page, board, false);
    await board.locator(".ms-cell:not([data-ms-blast-missing])").first().focus();
    for (const key of [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
      "Space",
      "Tab",
      "Shift+Tab",
    ])
      await page.keyboard.press(key);
    const scriptedFrame = await board
      .locator(".ms-cell")
      .last()
      .evaluate(
        (element) =>
          new Promise((resolve) =>
            requestAnimationFrame(() => {
              // Match the site's frame-scheduled focus calls.
              element.focus({ preventScroll: true });
              const board = element.closest(".ms-board");
              resolve({
                actual: [board.scrollLeft, board.scrollTop],
                expected: window.__lockExpected.slice(0, 2),
              });
            }),
          ),
      );
    expect(scriptedFrame.actual).toEqual(scriptedFrame.expected);
    await board
      .locator(".ms-cell")
      .last()
      .evaluate((element) => {
        element.focus();
        element.scrollIntoView({ block: "end", inline: "end" });
      });
    const found = await board.evaluate((board) => {
      const bounds = board.getBoundingClientRect();
      const element = [...board.querySelectorAll(".ms-cell:not([data-ms-blast-missing])")].find(
        (cell) => {
          const rect = cell.getBoundingClientRect();
          return (
            rect.left >= bounds.left &&
            rect.right <= bounds.right &&
            rect.top >= bounds.top &&
            rect.bottom <= bounds.top + board.clientHeight
          );
        },
      );
      const marker = document.createElement("span");
      marker.textContent = "scroll lock search target";
      marker.style.fontSize = "1px";
      element.append(marker);
      const found = window.find("scroll lock search target", false, false, true);
      marker.remove();
      return found;
    });
    expect(found).toBe(true);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const result = await page.evaluate(() => {
      window.__lockSampling = false;
      return { slips: window.__lockSlips, frames: window.__lockFrames };
    });
    console.log(
      "Locked frames",
      viewport.width,
      narrow || false,
      result.frames,
      "slips",
      result.slips.length,
    );
    expect(result.slips).toEqual([]);
    expect(result.frames).toBeGreaterThan(0);
    // Foreign frame scripts are outside the visitor-input contract. They must
    // still recover on the next frame (the site has no such scrolling path).
    const recovered = await board.evaluate(async (element) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => {
          element
            .querySelectorAll(".ms-cell")
            .item(element.querySelectorAll(".ms-cell").length - 1)
            .scrollIntoView();
          resolve();
        }),
      );
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        actual: [element.scrollLeft, element.scrollTop],
        expected: window.__lockExpected.slice(0, 2),
      };
    });
    expect(recovered.actual).toEqual(recovered.expected);
    await page.screenshot({ path: info.outputPath("after-input.png") });
    await expectRealHole(page);
    await page.evaluate(() => window.homeMinesweeperExplosion.reset());
    const before = await board.evaluate((e) => e.scrollLeft);
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.wheel(before > 0 ? -120 : 120, 0);
    await expect.poll(() => board.evaluate((e) => e.scrollLeft)).not.toBe(before);
  });
}

for (const exit of [
  "face",
  "difficulty",
  "effects",
  "second blast",
  "page exit",
  "close lost",
  "close preview",
])
  test(`Expert scroll release: ${exit}`, async ({ page }) => {
    const app = await open(page, { width: 375, height: 812 }, "reduce");
    await app.locator("#ms-difficulty").selectOption("expert");
    await app.evaluate(async (e) => {
      await Promise.all(e.getAnimations().map((a) => a.finished));
    });
    if (exit !== "close preview") {
      await page
        .locator("#ms-grid .ms-cell")
        .nth(240)
        .evaluate((e) => e.click());
      await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
      await page.evaluate(() => {
        const index = window.__msState().cells.findIndex((cell) => cell.mine);
        window.homeMinesweeperExplosion.forceNext();
        document.querySelectorAll("#ms-grid .ms-cell")[index].click();
      });
    } else await page.evaluate(() => window.homeMinesweeperExplosion.preview());
    await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
    const board = app.locator(".ms-board");
    await expect(board).toHaveClass(/ms-blast-scroll-locked/);
    if (exit === "face") await app.locator("#ms-reset").click();
    if (exit === "difficulty") {
      await app.locator("#ms-difficulty").selectOption("intermediate");
      await expect(board).not.toHaveClass(/ms-blast-scroll-locked/);
      await app.locator("#ms-difficulty").selectOption("expert");
    }
    if (exit === "effects")
      await page.evaluate(() => document.body.classList.add("is-admin-vfx-off"));
    if (exit === "page exit")
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    if (exit === "second blast") {
      await page.evaluate(() => window.homeMinesweeperExplosion.preview());
      await expect(board).toHaveClass(/ms-blast-scroll-locked/);
      await page.evaluate(() => window.homeMinesweeperExplosion.reset());
    }
    if (exit.startsWith("close")) {
      await app.getByRole("button", { name: "Close", exact: true }).click();
      await expect(app).toBeHidden();
      await page
        .getByRole("toolbar", { name: "Taskbar" })
        .getByRole("button", { name: "Minesweeper", exact: true })
        .click();
      await app.evaluate(async (e) => {
        await Promise.all(e.getAnimations().map((a) => a.finished));
      });
      if (exit === "close lost") {
        await expect(board).toHaveClass(/ms-blast-scroll-locked/);
        await app.locator("#ms-reset").click();
      }
    }
    await expect(board).not.toHaveClass(/ms-blast-scroll-locked/);
    const before = await board.evaluate((e) => e.scrollLeft);
    const rect = await board.boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.wheel(before > 0 ? -120 : 120, 0);
    await expect.poll(() => board.evaluate((e) => e.scrollLeft)).not.toBe(before);
  });

for (const difficulty of ["beginner", "intermediate", "expert"])
  test(`ordinary ${difficulty} board keeps native scrolling`, async ({ page }) => {
    const app = await open(
      page,
      { width: difficulty === "expert" ? 375 : 768, height: 812 },
      "reduce",
    );
    await app.locator("#ms-difficulty").selectOption(difficulty);
    await app.evaluate(async (e) => {
      await Promise.all(e.getAnimations().map((a) => a.finished));
    });
    const board = app.locator(".ms-board");
    if (difficulty === "expert") {
      await page
        .locator("#ms-grid .ms-cell")
        .nth(240)
        .evaluate((e) => e.click());
      await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
      await page.evaluate(() => {
        const index = window.__msState().cells.findIndex((cell) => cell.mine);
        document.querySelectorAll("#ms-grid .ms-cell")[index].click();
      });
      await expect(app.locator("#ms-reset")).toHaveAttribute("data-face", "lose");
      const rect = await board.boundingBox();
      const before = await board.evaluate((e) => e.scrollLeft);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.wheel(before > 0 ? -120 : 120, 0);
      await expect.poll(() => board.evaluate((e) => e.scrollLeft)).not.toBe(before);
    } else {
      await page.evaluate(() => window.homeMinesweeperExplosion.preview());
      await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
      expect(await board.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    }
    await expect(board).not.toHaveClass(/ms-blast-scroll-locked/);
  });

test("a fitting damaged Intermediate board locks when the viewport narrows", async ({
  page,
}, info) => {
  const app = await open(page, { width: 768, height: 1024 }, "reduce");
  await app.evaluate(async (e) => {
    await Promise.all(e.getAnimations().map((a) => a.finished));
  });
  await app.locator("#ms-difficulty").selectOption("intermediate");
  const board = app.locator(".ms-board");
  expect(await board.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await page
    .locator("#ms-grid .ms-cell")
    .nth(128)
    .evaluate((e) => e.click());
  await expect(page.locator("#ms-grid .is-revealed").first()).toBeVisible();
  await page.evaluate(() => {
    const mine = window.__msState().cells.findIndex((cell) => cell.mine);
    window.homeMinesweeperExplosion.forceNext();
    document.querySelectorAll("#ms-grid .ms-cell")[mine].click();
  });
  await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
  await expect(board).not.toHaveClass(/ms-blast-scroll-locked/);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect.poll(() => board.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await expect(board).toHaveClass(/ms-blast-scroll-locked/);
  const before = await board.evaluate((e) => [e.scrollLeft, e.scrollTop]);
  const rect = await board.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.wheel(120, 0);
  await scrollbarInputs(page, board, false);
  expect(await board.evaluate((e) => [e.scrollLeft, e.scrollTop])).toEqual(before);
  // Repeated hole recalculation must retain the original lock, not add listeners.
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await page.screenshot({ path: info.outputPath("narrowed-after-blast.png") });
  await app.locator("#ms-reset").click();
  await expect(board).not.toHaveClass(/ms-blast-scroll-locked/);
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.wheel(120, 0);
  await expect.poll(() => board.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
});

test.describe("live scrollbar touch", () => {
  test.use({ hasTouch: true });
  test("a scrollbar-origin touch gesture moves only the unlocked board", async ({ page }) => {
    const app = await open(page, { width: 375, height: 812 }, "reduce");
    await app.evaluate(async (e) => {
      await Promise.all(e.getAnimations().map((a) => a.finished));
    });
    await app.locator("#ms-difficulty").selectOption("expert");
    const board = app.locator(".ms-board");
    const bar = await barGeometry(board);
    expect(bar.thickness).toBeGreaterThan(0);
    const cdp = await page.context().newCDPSession(page);
    const swipe = () =>
      cdp.send("Input.synthesizeScrollGesture", {
        x: Math.round(bar.x + bar.width / 2),
        y: Math.round(bar.y),
        xDistance: -120,
        yDistance: 0,
        gestureSourceType: "touch",
        speed: 600,
      });
    for (let attempt = 0; attempt < 2; attempt++) {
      await board.evaluate((e) => {
        e.scrollLeft = 100;
      });
      await swipe();
      await expect.poll(() => board.evaluate((e) => e.scrollLeft)).not.toBe(100);
      await settleScroll(board);
      console.log("Live touch", { before: 100, after: await board.evaluate((e) => e.scrollLeft) });
    }
    await board.evaluate((e) => {
      e.scrollLeft = 100;
    });
    await page.evaluate(() => window.homeMinesweeperExplosion.preview());
    await expect(app).toHaveAttribute("data-ms-blast-state", "settled");
    await board.evaluate((element) => {
      const tile = element.querySelector(".ms-cell");
      const position = () => {
        const r = tile.getBoundingClientRect();
        return [element.scrollLeft, element.scrollTop, r.x, r.y, window.scrollX, window.scrollY];
      };
      const initial = position();
      window.__touchSlips = [];
      window.__touchFrames = 0;
      window.__touchSampling = true;
      const sample = () => {
        if (!window.__touchSampling) return;
        window.__touchFrames++;
        const actual = position();
        if (actual.some((value, i) => value !== initial[i])) window.__touchSlips.push(actual);
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await swipe();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const slips = await page.evaluate(() => {
      window.__touchSampling = false;
      return window.__touchSlips;
    });
    expect(slips).toEqual([]);
    expect(await page.evaluate(() => window.__touchFrames)).toBeGreaterThan(0);
    expect(await board.evaluate((e) => e.scrollLeft)).toBe(100);
    await page.evaluate(() => window.homeMinesweeperExplosion.reset());
    await swipe();
    await expect.poll(() => board.evaluate((e) => e.scrollLeft)).not.toBe(100);
    await cdp.detach();
  });
});
