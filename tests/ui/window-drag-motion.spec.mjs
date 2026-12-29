import { expect, test } from "./deterministic.mjs";

const frame = (page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
const load = async (page) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/home.html", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#about-window")).toBeVisible();
  await frame(page);
};
const position = (win) =>
  win.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      translate: el.style.translate,
      styleLeft: el.style.left,
    };
  });
const grab = async (page, win) => {
  const r = await win.locator(".title-bar").boundingBox();
  const point = { x: r.x + 30, y: r.y + 10 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect(win).toHaveClass(/is-window-dragging/);
  return point;
};

for (const viewport of [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`edge reversal responds immediately and release preserves geometry at ${viewport.width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await load(page);
    const win = page.locator("#about-window");
    const initial = await position(win);
    const point = await grab(page, win);
    const pinned = await position(win);
    expect(pinned.left).toBeCloseTo(initial.left, 0);
    expect(pinned.top).toBeCloseTo(initial.top, 0);
    await page.mouse.move(viewport.width + 800, point.y);
    await frame(page);
    const edge = await position(win);
    expect(edge.styleLeft).toBe(pinned.styleLeft);
    await page.mouse.move(viewport.width + 790, point.y);
    await frame(page);
    const reversed = await position(win);
    expect(reversed.left).toBeCloseTo(edge.left - 10, 0);
    await page.mouse.up();
    const released = await position(win);
    expect(released.left).toBeCloseTo(reversed.left, 0);
    expect(released.top).toBeCloseTo(reversed.top, 0);
    expect(released.translate).toBe("0px");
    await expect(win).not.toHaveClass(/is-window-dragging/);
    await page.screenshot({ path: testInfo.outputPath(`drag-${viewport.width}.png`) });
    await testInfo.attach("desktop semantics", {
      body: await win.ariaSnapshot(),
      contentType: "text/plain",
    });
  });
}

for (const interruption of [
  "lostpointercapture",
  "pointercancel",
  "mouse-buttons-released",
  "blur",
  "visibility",
  "hide",
  "ancestor-hide",
  "remove",
]) {
  test(`${interruption} finishes once without activity or later movement`, async ({ page }) => {
    await load(page);
    const win = page.locator("#about-window");
    const point = await grab(page, win);
    await page.mouse.move(point.x + 30, point.y + 20);
    await frame(page);
    const held = await position(win);
    await page.evaluate((kind) => {
      window.dragFinishes = 0;
      window.dragActivities = 0;
      window.homeWindows.registerWindowLifecycle("about", {
        onDragEnd: () => window.dragFinishes++,
      });
      window.homeActivity.observeActivity((type) => {
        if (type === "windowDrag") window.dragActivities++;
      });
      const win = document.querySelector("#about-window");
      const bar = win.querySelector(".title-bar");
      if (kind === "visibility") {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
      } else if (kind === "mouse-buttons-released") {
        bar.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerType: "mouse",
            buttons: 0,
            pointerId: 1,
            clientX: 90,
            clientY: 90,
          }),
        );
      } else if (kind === "blur") window.dispatchEvent(new Event("blur"));
      else if (kind === "hide") win.classList.add("is-hidden");
      else if (kind === "ancestor-hide") win.parentElement.hidden = true;
      else if (kind === "remove") {
        window.removedDragWindow = win;
        win.remove();
      } else if (kind === "lostpointercapture") bar.releasePointerCapture(1);
      else bar.dispatchEvent(new PointerEvent(kind, { pointerId: 1 }));
    }, interruption);
    if (interruption === "lostpointercapture") await page.mouse.move(point.x + 31, point.y + 20);
    await frame(page);
    const state = await page.evaluate(() => {
      const win = window.removedDragWindow || document.querySelector("#about-window");
      return {
        finishes: window.dragFinishes,
        activities: window.dragActivities,
        dragging: win.classList.contains("is-window-dragging"),
        left: win.style.left,
      };
    });
    expect(parseFloat(state.left)).toBeCloseTo(held.left, 0);
    expect(state.finishes).toBe(1);
    expect(state.activities).toBe(0);
    expect(state.dragging).toBe(false);
    await page.mouse.up();
    await page.mouse.move(point.x + 80, point.y + 50);
    expect(await page.evaluate(() => window.dragFinishes)).toBe(1);
    expect(
      await page.evaluate(
        () => (window.removedDragWindow || document.querySelector("#about-window")).style.left,
      ),
    ).toBe(state.left);
  });
}

test("rejects secondary presses and foreign pointers; flushes the final move synchronously", async ({
  page,
}) => {
  await load(page);
  const win = page.locator("#about-window");
  await win
    .locator(".title-bar")
    .dispatchEvent("pointerdown", { isPrimary: true, button: 2, pointerId: 2 });
  await expect(win).not.toHaveClass(/is-window-dragging/);
  await win
    .locator(".title-bar")
    .dispatchEvent("pointerdown", { isPrimary: false, button: 0, pointerId: 2 });
  await expect(win).not.toHaveClass(/is-window-dragging/);
  const point = await grab(page, win);
  const result = await page.evaluate(({ x, y }) => {
    const win = document.querySelector("#about-window");
    const bar = win.querySelector(".title-bar");
    const left = parseFloat(win.style.left);
    bar.dispatchEvent(
      new PointerEvent("pointermove", { pointerId: 99, clientX: x + 100, clientY: y }),
    );
    bar.dispatchEvent(
      new PointerEvent("pointerup", { pointerId: 99, clientX: x + 100, clientY: y }),
    );
    const stillDragging = win.classList.contains("is-window-dragging");
    bar.dispatchEvent(
      new PointerEvent("pointermove", { pointerId: 1, clientX: x + 20, clientY: y }),
    );
    const beforeFrame = win.style.translate;
    bar.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: x + 35, clientY: y }));
    return { stillDragging, beforeFrame, movement: parseFloat(win.style.left) - left };
  }, point);
  expect(result.stillDragging).toBe(true);
  expect(result.beforeFrame).toBe("0px");
  expect(result.movement).toBeCloseTo(35, 0);
  await page.mouse.up();
});

test("an expired pointer cannot leave capture state behind or block the next drag", async ({
  page,
}) => {
  await load(page);
  const win = page.locator("#about-window");
  const bar = win.locator(".title-bar");
  const box = await bar.boundingBox();
  await bar.dispatchEvent("pointerdown", {
    pointerType: "mouse",
    isPrimary: true,
    pointerId: 9999,
    button: 0,
    clientX: box.x + 12,
    clientY: box.y + 9,
  });
  await expect(win).not.toHaveClass(/is-window-dragging/);
  await expect(page.locator("body")).not.toHaveClass(/is-dragging-window/);
  const point = await grab(page, win);
  await page.mouse.move(point.x + 12, point.y);
  await page.mouse.up();
  expect((await bar.boundingBox()).x).toBeCloseTo(box.x + 12, 0);
});

test("managed launch prompts remain fully contained during movement and release", async ({
  page,
}) => {
  await load(page);
  await page.locator('.taskbar-icon[data-app="video-editor"]').click();
  const win = page.locator('[data-app-window="video-editor"]');
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-opening/);
  const point = await grab(page, win);
  await page.mouse.move(point.x + 1500, point.y + 1500);
  await frame(page);
  const held = await position(win);
  const taskbarTop = await page
    .locator(".taskbar")
    .evaluate((el) => el.getBoundingClientRect().top);
  expect(held.bottom).toBeLessThanOrEqual(taskbarTop - 11);
  expect(held.right).toBeCloseTo(page.viewportSize().width - 12, 0);
  await page.mouse.up();
  const released = await position(win);
  expect(released.left).toBeCloseTo(held.left, 0);
  expect(released.top).toBeCloseTo(held.top, 0);
});

test("oversize title bar stays reachable and immediately reverses on both edges", async ({
  page,
}) => {
  await load(page);
  const win = page.locator("#about-window");
  await win.evaluate((el) => {
    el.style.width = "1600px";
    el.style.maxWidth = "none";
    el.style.left = "0px";
    el.style.top = "100px";
    el.style.translate = "0px";
    el.classList.remove("app-window--center");
  });
  const point = await grab(page, win);
  await page.mouse.move(point.x - 2000, point.y);
  await frame(page);
  const edge = await position(win);
  const title = await win.locator(".title-bar").boundingBox();
  expect(title.x + title.width).toBeCloseTo(1280, 0);
  await page.mouse.move(point.x - 1990, point.y);
  await frame(page);
  expect((await position(win)).left).toBeCloseTo(edge.left + 10, 0);
  await page.mouse.up();
});

test("scaled managed window uses visual insets and retains bounds through release", async ({
  page,
}) => {
  await load(page);
  await page.locator('.taskbar-icon[data-app="video-editor"]').click();
  const win = page.locator('[data-app-window="video-editor"]');
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-opening/);
  await win.evaluate((el) => {
    el.style.transform = "scale(0.75)";
    window.homeEventRuntime.registerRandomEventVisualScale(el, () => 0.75);
    window.homeEventRuntime.clampRandomEventWindowToViewport(el);
  });
  const point = await grab(page, win);
  const pinned = await position(win);
  await page.mouse.move(point.x + 2000, point.y + 2000);
  await frame(page);
  const held = await position(win);
  expect(held.right).toBeCloseTo(1268, 0);
  expect(held.bottom).toBeCloseTo(page.viewportSize().height - 64, 0);
  await page.mouse.up();
  const released = await position(win);
  expect(released.left).toBeCloseTo(held.left, 0);
  expect(released.top).toBeCloseTo(held.top, 0);
  expect(pinned.left).toBeGreaterThanOrEqual(12);
});

test("viewport and taskbar geometry refresh without release jumps", async ({ page }) => {
  await load(page);
  const win = page.locator("#about-window");
  const point = await grab(page, win);
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.locator(".taskbar").evaluate((el) => {
    el.style.height = "100px";
  });
  await frame(page);
  await page.mouse.move(point.x + 1400, point.y + 1400);
  await frame(page);
  const title = await win.locator(".title-bar").boundingBox();
  const taskbar = await page.locator(".taskbar").boundingBox();
  expect(title.x + title.width).toBeCloseTo(1000, 0);
  expect(title.y + title.height).toBeCloseTo(taskbar.y, 0);
  const held = await position(win);
  await page.mouse.up();
  expect((await position(win)).top).toBeCloseTo(held.top, 0);
});

test("coalesces moves into one translation and announces one successful drag", async ({ page }) => {
  await load(page);
  const win = page.locator("#about-window");
  const point = await grab(page, win);
  await frame(page);
  const result = await page.evaluate(async ({ x, y }) => {
    const win = document.querySelector("#about-window");
    const bar = win.querySelector(".title-bar");
    const originalLeft = win.style.left;
    window.dragActivities = 0;
    window.homeActivity.observeActivity((type) => {
      if (type === "windowDrag") window.dragActivities++;
    });
    let deliveredWrites = 0;
    const observer = new MutationObserver((records) => {
      deliveredWrites += records.length;
    });
    observer.observe(win, { attributes: true, attributeFilter: ["style"] });
    for (let i = 1; i <= 20; i++) {
      bar.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 1, clientX: x + i, clientY: y }),
      );
    }
    const immediateWrites = observer.takeRecords().length;
    const writes = await new Promise((resolve) => {
      // Registered after the gesture render, so takeRecords observes that write.
      requestAnimationFrame(() => resolve(deliveredWrites + observer.takeRecords().length));
    });
    const heldLeft = win.style.left;
    observer.disconnect();
    bar.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: x + 20, clientY: y }));
    return { immediateWrites, writes, originalLeft, heldLeft, activities: window.dragActivities };
  }, point);
  expect(result.immediateWrites).toBe(0);
  expect(result.writes).toBe(1);
  expect(result.heldLeft).toBe(result.originalLeft);
  expect(result.activities).toBe(1);
  expect(parseFloat((await position(win)).styleLeft)).toBeCloseTo(
    parseFloat(result.originalLeft) + 20,
    0,
  );
  await page.mouse.up();
});
