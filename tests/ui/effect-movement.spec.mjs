import { expect, test } from "./deterministic.mjs";
import { advanceOnettUntil, freezeOnettClock } from "./helpers/onett-review.mjs";

const boot = async (page) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/home.html");
  await page.waitForFunction(() => Boolean(window.homeEventPrompts));
  await page.evaluate(() => window.homeResources.loadOnettCarResources());
  const win = page.locator("#about-window");
  await win.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished));
    Object.assign(el.style, {
      left: "400px",
      top: "450px",
      width: "400px",
      height: "220px",
      maxHeight: "none",
      overflow: "hidden",
      translate: "none",
    });
    el.addEventListener("pointercancel", () => {
      window.__effectCancels = (window.__effectCancels ?? 0) + 1;
    });
  });
  await freezeOnettClock(page);
  return win;
};
const start = (page) =>
  page.evaluate(() => {
    window.__effectRun = window.homeEventOnettCar.run({ from: "left" }).catch((error) => {
      if (!window.homeEventOnettCar.isStopError(error)) throw error;
    });
  });
const press = async (page, win) => {
  const box = await win.locator(".title-bar").boundingBox();
  const point = { x: box.x + 80, y: box.y + box.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  return point;
};

for (const timing of ["before event", "during warning"]) {
  test(`Onett misses a user drag begun ${timing}`, async ({ page }) => {
    const win = await boot(page);
    if (timing === "during warning") {
      await start(page);
      await advanceOnettUntil(
        page,
        () => document.querySelector(".oc-scene")?.dataset.phase === "warning",
      );
    }
    const point = await press(page, win);
    if (timing === "before event") await start(page);
    await page.mouse.move(point.x + 25, point.y);
    await page.clock.fastForward(32);
    await advanceOnettUntil(
      page,
      () => document.querySelector(".oc-scene")?.dataset.phase === "rest",
    );
    expect((await win.boundingBox()).x).toBe(425);
    await page.mouse.move(point.x, point.y);
    await page.clock.fastForward(32);
    await page.evaluate(() => window.homeEventOnettCar.stop());
    await page.mouse.up();
    await page.clock.fastForward(32);
    expect((await win.boundingBox()).x).toBe(400);
    expect(await page.evaluate(() => window.__effectCancels ?? 0)).toBe(0);
  });
}

for (const end of ["stop while held", "stop while moving", "complete repair"]) {
  test(`dragging an Onett-displaced window keeps the new position through ${end}`, async ({
    page,
  }, info) => {
    const win = await boot(page);
    await start(page);
    if (end === "stop while moving") {
      await advanceOnettUntil(page, () => {
        const x = document.querySelector("#about-window").getBoundingClientRect().x;
        return x > 400 && x < 452;
      });
    } else {
      await advanceOnettUntil(
        page,
        () => document.querySelector(".oc-scene")?.dataset.phase === "rest",
      );
      expect((await win.boundingBox()).x).toBe(452);
    }
    const displacedLeft = (await win.boundingBox()).x;
    const point = await press(page, win);
    await page.mouse.move(point.x + 30, point.y - 20);
    await page.clock.fastForward(32);
    if (end !== "complete repair") await page.evaluate(() => window.homeEventOnettCar.stop());
    else await advanceOnettUntil(page, () => !window.homeEventOnettCar.isVisible());
    // Cleanup must not release capture or stop the ongoing real drag.
    await page.mouse.move(point.x + 50, point.y - 20);
    await page.clock.fastForward(32);
    await page.mouse.up();
    await page.clock.fastForward(32);
    expect((await win.boundingBox()).x).toBe(displacedLeft + 50);
    expect((await win.boundingBox()).y).toBe(430);
    expect(await page.evaluate(() => window.__effectCancels ?? 0)).toBe(0);
    await page.screenshot({ path: info.outputPath("handoff.png") });
  });
}

for (const action of ["setPose", "restore", "release", "observer"]) {
  test(`movement refusal precedes geometry reads and resize yields before ${action}`, async ({
    page,
  }) => {
    const win = await boot(page);
    const result = await win.evaluate(async (el, action) => {
      const kit = window.homeEventRun.createRun();
      const displace = window.homeEventDisplacement.createDisplace(kit);
      el.classList.add("is-manual-resizing");
      const measure = el.getBoundingClientRect;
      el.getBoundingClientRect = () => {
        throw new Error("active movement measured");
      };
      const refused = !displace.canTake(el).ok;
      el.getBoundingClientRect = measure;
      el.classList.remove("is-manual-resizing");
      el.classList.add("app-window--center");
      const handle = displace.take(el);
      el.classList.remove("app-window--center");
      handle.setPose({ x: 452, y: 450 });
      el.classList.add("is-manual-resizing");
      if (action === "setPose") handle.setPose({ x: 999, y: 999 });
      if (action === "restore") await handle.restore();
      if (action === "release") handle.release();
      if (action === "observer") await Promise.resolve();
      const handedLeft = el.style.left;
      el.classList.remove("is-manual-resizing");
      el.style.left = "480px";
      el.style.width = "440px";
      kit.stop();
      return {
        refused,
        handedLeft,
        centered: el.classList.contains("app-window--center"),
        released: handle.isReleased(),
        grabbed: handle.isGrabbed(),
        retake: displace.canTake(el).ok,
        left: el.style.left,
        width: el.style.width,
        transform: el.style.transform,
      };
    }, action);
    expect(result).toEqual({
      refused: true,
      handedLeft: "452px",
      centered: false,
      released: true,
      grabbed: true,
      retake: false,
      left: "480px",
      width: "440px",
      transform: "",
    });
  });
}
