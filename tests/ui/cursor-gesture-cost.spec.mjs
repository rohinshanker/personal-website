import { expect, test } from "./deterministic.mjs";

test("window gestures skip queued and subsequent text hit tests, then restore hover checks", async ({
  page,
}) => {
  await page.goto("/home.html");
  await expect(page.locator("body")).toHaveClass(/is-custom-cursor-ready/);
  await page.evaluate(() => {
    const original = document.elementFromPoint.bind(document);
    window.cursorGestureHitTests = 0;
    document.elementFromPoint = (...args) => {
      window.cursorGestureHitTests += 1;
      return original(...args);
    };
  });
  for (const flag of ["is-dragging-window", "is-resizing-window", "is-resizing-panel"]) {
    const result = await page.evaluate(async (className) => {
      const move = () =>
        document.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerType: "mouse",
            clientX: 2,
            clientY: 2,
          }),
        );
      const frame = () => new Promise(requestAnimationFrame);
      const before = window.cursorGestureHitTests;
      move(); // Queue a normal hover check before capture begins.
      document.body.classList.add(className);
      await frame();
      move();
      await frame();
      const during = window.cursorGestureHitTests - before;
      document.body.classList.remove(className);
      move();
      await frame();
      return { during, after: window.cursorGestureHitTests - before };
    }, flag);
    expect(result).toEqual({ during: 0, after: 1 });
  }
});

test("a resize that stops pointerdown restores hit testing on release without another move", async ({
  page,
}) => {
  await page.goto("/home.html");
  const result = await page.evaluate(async () => {
    const original = document.elementFromPoint.bind(document);
    let hits = 0;
    document.elementFromPoint = (...args) => {
      hits += 1;
      return original(...args);
    };
    document.body.classList.add("is-resizing-window");
    document.dispatchEvent(
      new PointerEvent("pointermove", { pointerType: "mouse", clientX: 2, clientY: 2 }),
    );
    document.body.classList.remove("is-resizing-window");
    document.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerType: "mouse",
        pointerId: 71,
        clientX: 2,
        clientY: 2,
      }),
    );
    await new Promise(requestAnimationFrame);
    return hits;
  });
  expect(result).toBe(1);
  await page.screenshot({ path: test.info().outputPath("home-restored.png") });
});

test("Home capture cursors stay on their capture targets while other held items remain global", async ({
  page,
}) => {
  await page.goto("/home.html");
  const cursors = await page.evaluate(() => {
    const win = document.querySelector("#about-window");
    const title = win.querySelector(".title-bar");
    const outside = document.querySelector(".start-button");
    const cursor = (element) => getComputedStyle(element).cursor;
    const before = cursor(outside);
    win.classList.add("is-window-dragging");
    window.homePointerCursor.setPointerHeldItemCursor("window-drag", true);
    const dragging = {
      title: cursor(title),
      outside: cursor(outside),
      bodyHeld: document.body.classList.contains("is-holding-pointer-item"),
    };
    window.homePointerCursor.setPointerHeldItemCursor("test-item", true);
    const held = cursor(outside);
    window.homePointerCursor.setPointerHeldItemCursor("window-drag", false);
    const stillHeld = cursor(outside);
    window.homePointerCursor.setPointerHeldItemCursor("test-item", false);
    win.classList.remove("is-window-dragging");
    win.classList.add("portfolio-window", "is-manual-resizing");
    document.body.classList.add("is-resizing-window");
    const resizing = { target: cursor(win), outside: cursor(outside) };
    document.body.classList.remove("is-resizing-window");
    win.classList.remove("portfolio-window", "is-manual-resizing");
    return { before, dragging, held, stillHeld, resizing, after: cursor(outside) };
  });
  expect(cursors.dragging.title).toContain("move-light");
  expect(cursors.dragging.outside).toBe(cursors.before);
  expect(cursors.dragging.bodyHeld).toBe(false);
  expect(cursors.held).toBe(cursors.stillHeld);
  expect(cursors.held).not.toBe(cursors.before);
  expect(cursors.resizing.target).toContain("resize-nwse-light");
  expect(cursors.resizing.outside).toBe(cursors.before);
  expect(cursors.after).toBe(cursors.before);
});
