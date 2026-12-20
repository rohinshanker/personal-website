// The real desktop Neko lease (neko.js reserveDesktopNeko) under the intro
// kit's scene: a borrow while the cat walks home, taskbar clicks queued during
// a scene, and hand-back to Home. The node tests stand a fake lease in.
import { expect, test } from "./deterministic.mjs";

test.setTimeout(90_000);

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
];
const KIT = ["fx", "actor", "scene"];
const TASKBAR_NEKO = '.taskbar [data-app="neko"]';

async function openHome(page, viewport) {
  await page.setViewportSize(viewport);
  await page.goto("/home.html");
  await page.waitForFunction(() => window.homeNeko && window.IntroEvents);
  for (const name of KIT) {
    await page.addScriptTag({ url: `/scripts/home/intro-events/${name}.js` });
  }
}

// What the page shows of the cat: in its bed asleep, or out and roaming.
const nekoState = (page) =>
  page.evaluate(() => {
    const cat = document.querySelector(".desktop-neko-cat:not(.intro-guest)");
    const box = cat?.getBoundingClientRect();
    return {
      bedAwake: document
        .querySelector('.desktop-icon[data-app="neko"] [data-neko-icon]')
        .classList.contains("is-awake"),
      catOut: Boolean(box?.width),
      roaming: window.homeNeko.isDesktopNekoRoaming(),
      borrowed: Boolean(document.querySelector(".intro-neko-actor")),
      at: box ? [box.left + box.width / 2, box.top + box.height / 2] : null,
    };
  });

const asleepInBed = { bedAwake: false, catOut: false, roaming: false, borrowed: false };

async function wake(page, viewport) {
  if (viewport) await page.mouse.move(viewport.width * 0.7, viewport.height * 0.3);
  await page.locator(TASKBAR_NEKO).click();
  await page.waitForFunction(() => window.homeNeko.isDesktopNekoRoaming());
}

// Borrows the resident in a fresh scene; resolves with where the kit took it.
const borrow = (page) =>
  page.evaluate(async () => {
    window.__scene = window.createIntroScene(new AbortController(), {});
    const cat = await window.__scene.resident();
    window.__cat = cat;
    return { origin: cat.origin, x: cat.x, y: cat.y };
  });

const walkBy = (page, dx) =>
  page.evaluate(async (dx) => {
    const cat = window.__cat;
    return cat.walkTo(Math.max(30, cat.x + dx), cat.y);
  }, dx);

// Ends the scene and reports the gap between the kit's cat and the real one.
const finish = (page) =>
  page.evaluate(() => {
    const { x, y } = window.__cat;
    window.__scene.finish(true);
    const box = document.querySelector(".desktop-neko-cat")?.getBoundingClientRect();
    return box ? Math.hypot(box.left + box.width / 2 - x, box.top + box.height / 2 - y) : null;
  });

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`a borrow during the walk home ends asleep in the bed ${size}`, async ({ page }) => {
    await openHome(page, viewport);
    await page.mouse.move(viewport.width * 0.85, viewport.height * 0.75);
    await wake(page);
    // Far enough from the bed that the walk home is still under way below.
    await page.waitForFunction(() => {
      const box = document.querySelector(".desktop-neko-cat")?.getBoundingClientRect();
      const bed = window.homeNeko.getNekoBedCenter();
      return (
        box && Math.hypot(box.left + box.width / 2 - bed.x, box.top + box.height / 2 - bed.y) > 100
      );
    });
    // Send it to bed and borrow it in the same task, so it is still walking.
    const taken = await page.evaluate(async (selector) => {
      document.querySelector(selector).click();
      const walkingHome = !window.homeNeko.isDesktopNekoRoaming();
      const box = document.querySelector(".desktop-neko-cat").getBoundingClientRect();
      const from = [box.left + box.width / 2, box.top + box.height / 2];
      window.__scene = window.createIntroScene(new AbortController(), {});
      const cat = await window.__scene.resident();
      window.__cat = cat;
      return {
        walkingHome,
        origin: cat.origin,
        jump: Math.hypot(cat.x - from[0], cat.y - from[1]),
      };
    }, TASKBAR_NEKO);
    expect(taken).toMatchObject({ walkingHome: true, origin: "asleep" });
    expect(taken.jump).toBeLessThan(3);
    await walkBy(page, -60);
    expect(await finish(page)).toBeLessThanOrEqual(3);
    await expect.poll(() => nekoState(page), { timeout: 30_000 }).toMatchObject(asleepInBed);
  });

  test(`taskbar clicks during a scene are honoured at its end ${size}`, async ({ page }) => {
    await openHome(page, viewport);
    // From asleep, two clicks: put to bed, then wake again.
    expect((await borrow(page)).origin).toBe("asleep");
    await page.locator(TASKBAR_NEKO).click();
    await page.locator(TASKBAR_NEKO).click();
    await walkBy(page, 80);
    await finish(page);
    await expect.poll(() => nekoState(page)).toMatchObject({ catOut: true, roaming: true });
    // From awake, one click: the cat goes to bed when the scene ends.
    expect((await borrow(page)).origin).toBe("awake");
    await page.locator(TASKBAR_NEKO).click();
    await walkBy(page, -60);
    expect(await finish(page)).toBeLessThanOrEqual(3);
    await expect.poll(() => nekoState(page), { timeout: 30_000 }).toMatchObject(asleepInBed);
  });

  test(`undo resumes Home at the last drawn position ${size}`, async ({ page }) => {
    await openHome(page, viewport);
    await wake(page, viewport);
    const result = await page.evaluate(() => {
      const lease = window.homeNeko.reserveDesktopNeko();
      const { image } = lease.begin();
      image.style.left = "45px";
      image.style.top = "65px";
      image.classList.add("is-moved-by-event");
      const drawn = image.getBoundingClientRect();
      lease.undo();
      const restored = image.getBoundingClientRect();
      return {
        moved: image.classList.contains("is-moved-by-event"),
        roaming: window.homeNeko.isDesktopNekoRoaming(),
        gap: Math.hypot(restored.x - drawn.x, restored.y - drawn.y),
      };
    });
    expect(result).toMatchObject({ moved: false, roaming: true });
    expect(result.gap).toBeLessThan(1);
  });
}
