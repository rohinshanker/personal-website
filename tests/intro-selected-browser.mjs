/** File-only rendered regression checks. No webServer or listening sockets.
 * INTRO_SITE_ROOT selects an immutable integration snapshot; INTRO_BROWSER_OUTPUT
 * keeps screenshots and diagnostics outside the repository. Run with node.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(process.env.INTRO_SITE_ROOT || fileURLToPath(new URL("../", import.meta.url)));
const require = createRequire(
  pathToFileURL(resolve(process.env.INTRO_NODE_MODULE_ROOT || root, "package.json")),
);
const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const output = process.env.INTRO_BROWSER_OUTPUT || "/private/tmp/intro-selected-browser";
await mkdir(output, { recursive: true });
const results = [];
const browser = await chromium.launch({ headless: true, args: ["--allow-file-access-from-files"] });

async function boot(width, height, reducedMotion = "no-preference") {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("requestfailed", (req) => {
    // Changing a Neko pose can cancel an in-flight image load during stop().
    if (
      req.failure()?.errorText === "net::ERR_ABORTED" &&
      req.url().includes("/assets/neko-assets/sprites/")
    )
      return;
    errors.push(`${req.url()}: ${req.failure()?.errorText}`);
  });
  // File fetch is unsupported by Chromium. Bridge bytes only, preserving the
  // shipped cursor loader and other local fetch clients rather than stubbing them.
  await page.exposeBinding("__introReadFile", async (_, url) => {
    const path = fileURLToPath(url);
    assert.ok(path.startsWith(root + sep), `Out-of-root file fetch: ${path}`);
    return (await readFile(path)).toString("base64");
  });
  await page.addInitScript(() => {
    Math.random = () => 0.999999; // Close natural probability gates.
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      if (url.protocol !== "file:") return fetchOriginal(input, init);
      const bytes = Uint8Array.from(atob(await window.__introReadFile(url.href)), (c) =>
        c.charCodeAt(0),
      );
      return new Response(bytes);
    };
    window.__introStates = [];
    window.addEventListener("intro-event-state", (e) => window.__introStates.push(e.detail));
  });
  // No external network dependency; no server is used even for mocks.
  await page.route(/^https?:/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
  );
  await page.goto(pathToFileURL(resolve(root, "home.html")).href, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForFunction(() => window.IntroEvents && window.homeNeko);
  await page.locator('[data-close="about"]').click();
  await page.waitForFunction(() =>
    document.querySelector('[data-app-window="about"]').classList.contains("is-hidden"),
  );
  return { page, errors };
}
// These play only for a cat that is already up and running around.
const ROAMING_ONLY = ["C11", "C21"];
async function start(page, id) {
  if (ROAMING_ONLY.includes(id)) {
    if (!(await page.evaluate(() => window.homeNeko.isDesktopNekoRoaming()))) {
      await page.locator('.desktop-icon[data-app="neko"]').click();
      await page.waitForFunction(() => window.homeNeko.isDesktopNekoRoaming());
    }
  }
  await page.evaluate((id) => {
    window.__introResult = undefined;
    window.__introPromise = window.IntroEvents.play(id).then(
      (result) => (window.__introResult = result),
    );
  }, id);
  try {
    await page.waitForFunction(
      (id) =>
        window.__introStates.some((s) => s.id === id && ["playing", "error"].includes(s.state)),
      id,
    );
  } catch (error) {
    console.error("STATES", await page.evaluate(() => window.__introStates));
    throw error;
  }
  const state = await page.evaluate(
    (id) => window.__introStates.filter((s) => s.id === id).at(-1),
    id,
  );
  assert.notEqual(state.state, "error", JSON.stringify(state));
}
async function stop(page) {
  await page.evaluate(async () => {
    window.IntroEvents.stop();
    await window.__introPromise;
  });
  assert.equal(await page.evaluate(() => window.IntroEvents.activeId), null);
}
async function complete(page, timeout = 45000) {
  await page.waitForFunction(() => window.__introResult !== undefined, null, { timeout });
  assert.equal(await page.evaluate(() => window.__introResult), true);
}

// Sample painted positions so an actor that covers the right distance by
// sliding a few pixels on every display frame still fails this comparison.
async function sampleRun(page, selector) {
  return await page.evaluate(async (selector) => {
    const cat = document.querySelector(selector);
    let previous = cat.getBoundingClientRect();
    const steps = [];
    const started = performance.now();
    await new Promise((resolve, reject) => {
      function sample(time) {
        const next = cat.getBoundingClientRect();
        const distance = Math.hypot(next.x - previous.x, next.y - previous.y);
        if (distance) steps.push({ time, distance });
        previous = next;
        if (steps.length === 6) resolve();
        else if (time - started > 5000) reject(new Error("Could not observe six running steps"));
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    const middle = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
    const print = document.querySelector(".desktop-neko-footprint").getBoundingClientRect();
    return {
      stride: middle(steps.map((step) => step.distance)),
      interval: middle(steps.slice(1).map((step, i) => step.time - steps[i].time)),
      paw: [print.width, print.height],
    };
  }, selector);
}
async function check(name, fn) {
  if (process.env.INTRO_CASE && !new RegExp(process.env.INTRO_CASE).test(name)) return;
  try {
    await fn();
    results.push({ name, passed: true });
    console.log("PASS", name);
  } catch (error) {
    results.push({ name, passed: false, error: error.stack });
    console.error("FAIL", name, error.message);
  }
}

try {
  await check("C13 and desktop repairs take turns using the real Neko", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await page.evaluate(() => {
        const quake = window.homeEventRuntime.randomEventDefinitions.find(
          (event) => event.id === "earthquake",
        );
        quake.run();
        window.__introPromise = window.IntroEvents.play("C13");
      });
      await page.waitForFunction(() => window.homeEventEarthquake?.isVisible());
      assert.equal(await page.evaluate(() => window.IntroEvents.usesResidentNeko), false);
      await page.evaluate(() => window.homeEventEarthquake.stop());
      await page.waitForFunction(() => window.IntroEvents.usesResidentNeko);
      assert.deepEqual(
        await page.evaluate(() => [
          window.homeEventPrompts.canStartEarthquake(),
          window.homeEventPrompts.canStartOnettCar(),
        ]),
        [false, false],
      );
      await stop(page);
      assert.deepEqual(
        await page.evaluate(() => [
          window.homeEventPrompts.canStartEarthquake(),
          window.homeEventPrompts.canStartOnettCar(),
        ]),
        [true, true],
      );
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C08 uses the desktop Neko's step cadence and footprint size", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await page.locator('.desktop-icon[data-app="neko"]').click();
      await page.waitForFunction(() => window.homeNeko.isDesktopNekoRoaming());
      const native = "body > .desktop-neko-cat";
      const box = await page.locator(native).boundingBox();
      await page.mouse.move(box.x < 640 ? 1230 : 50, box.y + box.height / 2);
      const reference = await sampleRun(page, native);
      await page.locator('.desktop-icon[data-app="neko"]').click();
      await page.locator(native).waitFor({ state: "detached" });
      // Wait out the native trail so the next print belongs to C08.
      await page.locator(".desktop-neko-footprint").first().waitFor({ state: "detached" });
      await start(page, "C08");
      const actor = ".intro-neko-actor";
      await page.locator(actor).waitFor({ state: "attached" });
      const guest = await sampleRun(page, actor);
      // Pixel rounding on diagonals and scheduling on the next display frame.
      assert.ok(Math.abs(guest.stride - reference.stride) < 1.5);
      assert.ok(Math.abs(guest.interval - reference.interval) < 35);
      assert.deepEqual(guest.paw, reference.paw);
      const trail = await page.evaluate(async () => {
        const print = document.querySelector(".desktop-neko-footprint");
        const animation = print.getAnimations()[0];
        const duration = animation.effect.getComputedTiming().duration;
        const nativeTTL = window.homeNeko.NEKO_FOOTPRINT.ttlMs;
        await new Promise((resolve) => setTimeout(resolve, nativeTTL + 200));
        const survivesNativeTTL = print.isConnected && Number(getComputedStyle(print).opacity) > 0;
        await new Promise((resolve) => setTimeout(resolve, duration - nativeTTL + 150));
        return { duration, nativeTTL, survivesNativeTTL, removed: !print.isConnected };
      });
      assert.equal(trail.duration, trail.nativeTTL * 3);
      assert.ok(trail.survivesNativeTTL && trail.removed);
      await stop(page);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  const matrix = [
    [375, 812],
    [768, 1024],
    [1280, 800],
    [1440, 900],
  ].flatMap(([width, height]) =>
    ["reduce", "no-preference"].map((motion) => [width, height, motion]),
  );
  for (const [width, height, motion] of matrix) {
    await check(`all 28 start/stop ${width} ${motion}`, async () => {
      const { page, errors } = await boot(width, height, motion);
      try {
        const ids = await page.evaluate(() => window.IntroEvents.entries.map((e) => e.id));
        assert.equal(ids.length, 28);
        for (const id of ids) {
          await start(page, id);
          await page.waitForTimeout(100);
          await stop(page);
          assert.equal(await page.locator(".intro-guest").count(), 0, id);
        }
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        await page.screenshot({ path: resolve(output, `home-${width}-${motion}.png`) });
        await writeFile(
          resolve(output, `home-${width}-${motion}.txt`),
          await page.locator("body").ariaSnapshot(),
        );
        assert.deepEqual(errors, []);
      } finally {
        await page.context().close();
      }
    });
  }
  // The icon these events knock loose is random, so the case finds the one
  // that left its slot, waits until it lies still on the ground, then uses the
  // real pointer on it there.
  const iconSlots = (page) =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".desktop .desktop-icon[data-app]")].map((el) => {
          const r = el.getBoundingClientRect();
          return [el.dataset.app, { x: r.x, y: r.y }];
        }),
      ),
    );
  const restingLoose = (page, slots) =>
    page
      .waitForFunction(
        (slots) => {
          window.__introLoose ??= {};
          const seen = window.__introLoose;
          for (const el of document.querySelectorAll(".desktop .desktop-icon[data-app]")) {
            const r = el.getBoundingClientRect();
            const slot = slots[el.dataset.app];
            if (!slot || Math.hypot(r.x - slot.x, r.y - slot.y) <= 20) continue;
            const key = `${Math.round(r.x)},${Math.round(r.y)}`;
            const last = seen[el.dataset.app];
            seen[el.dataset.app] = { key, frames: last?.key === key ? last.frames + 1 : 0 };
            // Still for 10 frames: it has landed and the cat has not lifted it yet.
            if (seen[el.dataset.app].frames >= 10) {
              return { app: el.dataset.app, x: r.x + r.width / 2, y: r.y + r.height / 2 };
            }
          }
          return false;
        },
        slots,
        { polling: "raf", timeout: 20000 },
      )
      .then((handle) => handle.jsonValue());
  for (const id of ["C02", "C53"]) {
    await check(`${id} pointer opens displaced icon`, async () => {
      const { page, errors } = await boot(1280, 800);
      try {
        const slots = await iconSlots(page);
        await start(page, id);
        const loose = await restingLoose(page, slots);
        const icon = page.locator(`.desktop .desktop-icon[data-app="${loose.app}"]`);
        assert.equal(
          await page.evaluate(
            ({ x, y, app }) =>
              document.elementFromPoint(x, y)?.closest(".desktop-icon")?.dataset.app === app,
            loose,
          ),
          true,
          "the displaced icon itself is under the pointer",
        );
        await page.mouse.move(loose.x, loose.y);
        assert.equal(await icon.evaluate((el) => el.matches(":hover")), true);
        await page.screenshot({ path: resolve(output, `${id}-displaced.png`) });
        await page.mouse.click(loose.x, loose.y);
        await page.waitForFunction(
          (app) =>
            !document.querySelector(`[data-app-window="${app}"]`).classList.contains("is-hidden"),
          loose.app,
        );
        await stop(page);
        assert.deepEqual(
          await icon.evaluate((el) => [el.style.translate, el.style.rotate, el.style.scale]),
          ["", "", ""],
          "back in its slot, unstyled",
        );
        const back = await icon.boundingBox();
        assert.ok(Math.hypot(back.x - slots[loose.app].x, back.y - slots[loose.app].y) < 1);
        assert.deepEqual(errors, []);
      } finally {
        await page.context().close();
      }
    });
  }
  await check("C53 thrown and carried icon shows above an open window", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await page.evaluate(() => {
        window.homeWindows.setWindowOpen("about", true);
        const about = window.homeWindows.getAppWindow("about");
        // The fixed random throws the first icon straight up beside the icon
        // column, left of About's usual spot; move About over that column.
        Object.assign(about.style, { left: "40px", top: "60px", width: "800px", height: "640px" });
        const slots = new Map(
          [...document.querySelectorAll(".desktop .desktop-icon[data-app]")].map((el) => [
            el,
            el.getBoundingClientRect(),
          ]),
        );
        const log = { flight: 0, carry: 0, hidden: [] };
        window.__introAloft = log;
        const still = new Map();
        const isCat = (el) =>
          el.closest(".intro-neko-actor, .desktop-neko-cat, .desktop-neko-footprint");
        // A ResizeObserver runs after the frame's animation callbacks and
        // layout, so each sample sees what that frame paints.
        const pulse = document.createElement("div");
        Object.assign(pulse.style, { position: "fixed", width: "1px", visibility: "hidden" });
        document.body.append(pulse);
        const tick = () => {
          if (window.__introResult !== undefined) return;
          pulse.style.height = pulse.style.height === "1px" ? "2px" : "1px";
          requestAnimationFrame(tick);
        };
        new ResizeObserver(() => {
          const copies = [...document.querySelectorAll(".intro-items-aloft")];
          const win = about.getBoundingClientRect();
          for (const [el, slot] of slots) {
            const r = el.getBoundingClientRect();
            if (Math.hypot(r.x - slot.x, r.y - slot.y) < 2) continue;
            // Before it first lies still for 10 frames it is in flight; after, carried.
            const key = `${Math.round(r.x)},${Math.round(r.y)}`;
            const last = still.get(el) ?? { key: "", frames: 0, rested: false };
            const frames = last.key === key ? last.frames + 1 : 0;
            still.set(el, { key, frames, rested: last.rested || frames >= 10 });
            const x = r.left + r.width / 2;
            const y = r.top + r.height / 2;
            if (frames > 0 || x < win.left || x > win.right || y < win.top || y > win.bottom)
              continue;
            log[last.rested ? "carry" : "flight"] += 1;
            // Hit testing skips the inert, pointer-less copy; let it be hit for
            // this one synchronous read (nothing paints or takes input meanwhile).
            const lift = (on) => {
              for (const copy of copies) {
                copy.inert = !on;
                copy.style.pointerEvents = on ? "auto" : "none";
              }
            };
            lift(true);
            const top = document.elementsFromPoint(x, y).find((hit) => !isCat(hit));
            lift(false);
            if (!top?.closest(".intro-items-aloft")) log.hidden.push(top?.className);
          }
        }).observe(pulse);
        requestAnimationFrame(tick);
      });
      await start(page, "C53");
      await complete(page);
      const log = await page.evaluate(() => ({
        ...window.__introAloft,
        left: document.querySelectorAll(".intro-items-aloft").length,
      }));
      assert.ok(log.flight > 5, `flight frames over About: ${log.flight}`);
      assert.ok(log.carry > 5, `carry frames over About: ${log.carry}`);
      assert.deepEqual(log.hidden, [], "the About window hid the moving icon");
      assert.equal(log.left, 0, "no copy left after the event");
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C06 blocked desktop aborts without opening an app", async () => {
    const { page, errors } = await boot(375, 812, "reduce");
    try {
      await page.evaluate(() => {
        window.homeWindows.setWindowOpen("about", true);
        const win = window.homeWindows.getAppWindow("about");
        Object.assign(win.style, {
          left: "0px",
          top: "0px",
          width: "375px",
          height: "760px",
          translate: "0 0",
          transform: "none",
        });
      });
      await page.waitForTimeout(350);
      const before = await page.locator(".app-window:not(.is-hidden)").count();
      await start(page, "C06");
      await complete(page);
      assert.equal(await page.locator(".app-window:not(.is-hidden)").count(), before);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C06 launch remains open and clickable after completion", async () => {
    const { page, errors } = await boot(1440, 900, "reduce");
    try {
      // Leave the local Video Editor launch dialog as the one available app.
      await page
        .locator('.desktop-icon[data-app]:not([data-app="video-editor"])')
        .evaluateAll((icons) => {
          for (const icon of icons) icon.disabled = true;
        });
      await start(page, "C06");
      await complete(page);
      await page.waitForTimeout(650);
      const win = page.locator(".app-window:not(.is-hidden):not(.is-closing)").first();
      assert.equal(await win.getAttribute("data-app-window"), "video-editor");
      assert.equal(page.context().pages().length, 1, "only the visitor can open the editor tab");
      await page.screenshot({ path: resolve(output, "C06-open.png") });
      await win.locator("[data-close]").first().click();
      await win.waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  for (const [app, content] of [
    ["solitaire", ".sol-tableau-col"],
    ["study-resources", ".study-file-pane"],
  ]) {
    await check(`C06 fits ${app} at its natural size`, async () => {
      for (const [width, height] of [
        [768, 1024],
        [1440, 900],
      ]) {
        const { page, errors } = await boot(width, height, "reduce");
        const natural = await boot(width, height, "reduce");
        try {
          await page
            .locator(`.desktop-icon[data-app]:not([data-app="${app}"])`)
            .evaluateAll((icons) => {
              for (const icon of icons) icon.disabled = true;
            });
          await start(page, "C06");
          await complete(page);
          const win = page.locator(`[data-app-window="${app}"]`);
          await win.locator(content).first().waitFor({ state: "visible" });
          const size = (el) => [el.clientWidth, el.clientHeight];
          const placed = await win.evaluate(size);
          await page.screenshot({ path: resolve(output, `C06-${app}-${width}.png`) });
          assert.ok(
            await win.evaluate(
              (el) =>
                el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
            ),
          );
          await natural.page.locator(`.desktop-icon[data-app="${app}"]`).click();
          const ordinary = natural.page.locator(`[data-app-window="${app}"]`);
          await ordinary.locator(content).first().waitFor({ state: "visible" });
          assert.deepEqual(await ordinary.evaluate(size), placed);
          // Ordinary Solitaire can cancel the first metadata read of its hidden win video.
          const winVideo = pathToFileURL(
            resolve(root, "assets/solitaire-cards/victory-royale.webm"),
          ).href;
          assert.deepEqual(
            [...errors, ...natural.errors].filter(
              (message) => message !== `${winVideo}: net::ERR_ABORTED`,
            ),
            [],
          );
        } finally {
          await Promise.all([page.context().close(), natural.page.context().close()]);
        }
      }
    });
  }
  await check("C06 places app beside an open window without overlap", async () => {
    const { page, errors } = await boot(1440, 900, "reduce");
    try {
      await page.evaluate(() => {
        window.homeWindows.setWindowOpen("about", true);
        const win = window.homeWindows.getAppWindow("about");
        Object.assign(win.style, { left: "12px", top: "12px", translate: "0 0" });
      });
      await page.waitForTimeout(650);
      await start(page, "C06");
      await complete(page);
      await page.waitForTimeout(350);
      const windows = await page
        .locator(".app-window:not(.is-hidden):not(.is-closing)")
        .evaluateAll((nodes) =>
          nodes.map((el) => {
            const r = el.getBoundingClientRect();
            return { app: el.dataset.appWindow, x: r.x, y: r.y, right: r.right, bottom: r.bottom };
          }),
        );
      assert.equal(windows.length, 2, JSON.stringify(windows));
      const [a, b] = windows;
      assert.ok(
        a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y,
        JSON.stringify(windows),
      );
      await page.screenshot({ path: resolve(output, "C06-beside-open-window.png") });
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("cold alert cancellation does not reopen a dialog", async () => {
    for (const id of ["C01", "C13"]) {
      const { page, errors } = await boot(375, 812, "reduce");
      try {
        await start(page, id);
        await page.waitForTimeout(100);
        await stop(page);
        await page.waitForTimeout(1000);
        assert.equal(
          await page
            .locator("#debug-system-alert-window")
            .evaluate((el) => el.classList.contains("is-hidden")),
          true,
          id,
        );
        await page.screenshot({ path: resolve(output, `${id}-post-stop-phone.png`) });
        assert.deepEqual(errors, []);
      } finally {
        await page.context().close();
      }
    }
  });
  for (const awake of [false, true]) {
    await check(`C13 ${awake ? "awake auto-dismiss" : "asleep manual dismissal"}`, async () => {
      const { page, errors } = await boot(1280, 800, "reduce");
      try {
        if (awake) await page.locator('.desktop-icon[data-app="neko"]').click();
        assert.equal(
          await page.evaluate(() => window.homeNeko.isNekoRandomEventBoostActive()),
          awake,
        );
        await start(page, "C13");
        const win = page.locator("#debug-system-alert-window");
        await win.waitFor({ state: "visible" });
        if (!awake) {
          await page.waitForTimeout(1800);
          assert.equal(await win.evaluate((el) => el.classList.contains("is-hidden")), false);
          await win.locator(".random-alert-actions button").first().click();
        }
        await complete(page);
        assert.deepEqual(errors, []);
      } finally {
        await page.context().close();
      }
    });
  }
  // An awake cat watches the prompt for a second or more before it sets off,
  // so the visitor's own press on Later comes first.
  await check("C09 visitor can answer before Neko", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await page.locator('.desktop-icon[data-app="neko"]').click();
      await page.waitForFunction(() => window.homeNeko.isNekoRandomEventBoostActive());
      await page.evaluate(() => {
        const seen = { presses: [], from: null, across: 0, rose: 0 };
        window.__c09 = seen;
        document
          .getElementById("rohin-update-later")
          .addEventListener("click", (event) => seen.presses.push(event.isTrusted), true);
        const sample = () => {
          const cat = document.querySelector(".intro-neko-actor");
          if (cat) {
            const { x, y } = cat.getBoundingClientRect();
            seen.from ??= { x, y };
            seen.across = Math.max(seen.across, Math.abs(x - seen.from.x));
            seen.rose = Math.max(seen.rose, seen.from.y - y);
          }
          if (window.__introResult === undefined) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await start(page, "C09");
      await page.locator("#rohin-update-window:not(.is-opening)").waitFor({ state: "visible" });
      const later = await page.locator("#rohin-update-later").boundingBox();
      await page.mouse.click(later.x + later.width / 2, later.y + later.height / 2);
      await complete(page);
      await page.waitForFunction(() =>
        document.getElementById("rohin-update-window").classList.contains("is-hidden"),
      );
      const seen = await page.evaluate(() => window.__c09);
      assert.deepEqual(seen.presses, [true], "only the visitor's press on Later");
      assert.ok(seen.from, "the cat watched the prompt");
      assert.ok(seen.across < 2, `the cat never set off for Later (${seen.across} px)`);
      assert.ok(seen.rose >= 6, `the visitor's answer startled the cat (${seen.rose} px)`);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  for (const [id, awake] of [
    ["C11", true],
    ["C24", false],
  ]) {
    await check(`${id} finishes with resident ${awake ? "roaming" : "asleep at bed"}`, async () => {
      const { page, errors } = await boot(1280, 800, "reduce");
      try {
        await start(page, id);
        await complete(page);
        assert.equal(
          await page.evaluate(() => window.homeNeko.isNekoRandomEventBoostActive()),
          awake,
        );
        assert.equal(await page.locator(".intro-guest").count(), 0);
        assert.deepEqual(errors, []);
      } finally {
        await page.context().close();
      }
    });
  }
  await check("C24 first visible fall frame starts above the phone screen", async () => {
    const { page, errors } = await boot(375, 812);
    try {
      await page.evaluate(() => {
        const note = document.getElementById("rohin-note-window");
        function sample() {
          const style = getComputedStyle(note);
          if (
            style.display !== "none" &&
            style.visibility === "visible" &&
            Number(style.opacity) > 0
          ) {
            window.__firstNoteBottom = note.getBoundingClientRect().bottom;
          } else {
            requestAnimationFrame(sample);
          }
        }
        sample();
      });
      await start(page, "C24");
      await page.waitForFunction(() => window.__firstNoteBottom !== undefined);
      const bottom = await page.evaluate(() => window.__firstNoteBottom);
      assert.ok(bottom <= 0, `First painted note extends to y=${bottom}`);
      await stop(page);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  for (const id of ["C29", "C42", "C50"]) {
    await check(`${id} rendered content and dismissal`, async () => {
      const { page, errors } = await boot(375, 812, "reduce");
      try {
        await start(page, id);
        if (id === "C29") {
          const win = page.locator(
            "#debug-system-alert-window[data-alert-id='make-a-wish'][aria-hidden='false']",
          );
          await win.waitFor({ state: "visible" });
          assert.equal(
            await win.locator("img").first().getAttribute("src"),
            "assets/app-icons/ico/world_star.ico",
          );
          assert.match(await win.textContent(), /Make a wish!/);
          await page.screenshot({ path: resolve(output, "C29-alert-phone.png") });
          const accessibility = await new AxeBuilder({ page })
            .include("#debug-system-alert-window")
            .analyze();
          await writeFile(
            resolve(output, "C29-axe.json"),
            JSON.stringify(accessibility.violations, null, 2),
          );
          assert.deepEqual(accessibility.violations, []);
          await win.getByRole("button", { name: "OK" }).click();
        } else if (id === "C42") {
          // In bare file mode the terminal uses excerpts from loaded Home functions.
          const windows = page.locator(".intro-terminal[data-program]");
          await windows.nth(2).waitFor({ state: "visible" });
          const paths = new Set();
          for (const terminal of await windows.all()) {
            const path = await terminal.getAttribute("data-source-path");
            paths.add(path);
            const rect = await terminal.boundingBox();
            const size = page.viewportSize();
            assert.ok(rect.x >= -1 && rect.y >= -1, JSON.stringify(rect));
            assert.ok(
              rect.x + rect.width <= size.width + 1 && rect.y + rect.height <= size.height + 1,
              JSON.stringify(rect),
            );
            const source = await readFile(resolve(root, path), "utf8");
            const rows = terminal.locator(".source-row[data-source-line]");
            await rows.first().waitFor({ state: "attached" });
            for (const line of await rows.allTextContents()) {
              assert.ok(source.includes(line.trim()), path);
            }
          }
          assert.equal(paths.size, 3);
          await page.screenshot({ path: resolve(output, "C42-source-phone.png") });
        } else {
          const status = page
            .getByRole("status")
            .filter({ hasText: "Don't forget to drink water!" });
          await status.waitFor({ state: "attached" });
          assert.equal(await status.textContent(), "Don't forget to drink water!");
          await page.screenshot({ path: resolve(output, "C50-water-phone.png") });
        }
        await complete(page);
        assert.deepEqual(errors, []);
      } finally {
        await page.context().close();
      }
    });
  }
  await check("C21 awake card uses real art and leaves launcher clickable", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await start(page, "C21");
      const card = page.locator(".intro-icons-card");
      await card.waitFor({ state: "visible" });
      await page.waitForFunction(() => {
        const img = document.querySelector(".intro-icons-card .intro-icons-card-art");
        return (
          img?.complete &&
          img.naturalWidth > 0 &&
          img.getAttribute("src").endsWith("assets/random-events/intro/lava-hound-card.png")
        );
      });
      await page.screenshot({ path: resolve(output, "C21-active-card.png") });
      await complete(page);
      assert.equal(await card.count(), 0, "the card is pushed back in");
      const launcher = page.locator('.desktop .desktop-icon[data-app="clash-royale"]');
      assert.deepEqual(
        await launcher.evaluate((el) => [el.style.translate, el.style.rotate, el.style.scale]),
        ["", "", ""],
      );
      const box = await launcher.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForFunction(
        () =>
          !document
            .querySelector('[data-app-window="clash-royale"]')
            .classList.contains("is-hidden"),
      );
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C16 real gems appear and are collected", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await start(page, "C16");
      // Sample every frame in the page: the most loose gems seen at once, with real art.
      await page.evaluate(() => {
        window.__runsGems = { loose: 0, srcs: new Set() };
        const sample = () => {
          const loose = [...document.querySelectorAll(".intro-runs-gem")].filter(
            (gem) => !gem.closest(".intro-runs-gem-pile"),
          );
          for (const gem of loose) {
            const img = gem.querySelector("img");
            if (img?.complete && img.naturalWidth > 0)
              window.__runsGems.srcs.add(img.getAttribute("src"));
          }
          window.__runsGems.loose = Math.max(window.__runsGems.loose, loose.length);
          if (window.__introResult === undefined) requestAnimationFrame(sample);
        };
        sample();
      });
      // The crew walks the blade along the whole taskbar while the gems drop.
      await page.waitForFunction(() => window.__runsGems.loose >= 4, null, { timeout: 30000 });
      await page.screenshot({ path: resolve(output, "C16-gems.png") });
      await complete(page, 90000);
      const seen = await page.evaluate(() => ({
        loose: window.__runsGems.loose,
        srcs: [...window.__runsGems.srcs],
      }));
      assert.ok(seen.loose >= 4 && seen.loose <= 7, `4 to 7 gems: ${seen.loose}`);
      for (const src of seen.srcs) {
        assert.match(
          src,
          /^assets\/random-events\/ib-assets\/ib-gem-(square|circle|triangle)\.webp$/,
        );
      }
      // Every gem was collected into the one pile kept by the bed, and none is loose.
      const pile = page.locator(".intro-runs-gem-pile.is-kept");
      assert.equal(await pile.count(), 1);
      assert.equal(await pile.locator(".intro-runs-gem").count(), seen.loose);
      assert.equal(await page.locator(".intro-runs-gem").count(), seen.loose);
      const box = await pile.boundingBox();
      const bed = await page.locator('.desktop-icon[data-app="neko"]').boundingBox();
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      assert.ok(
        Math.hypot(centre.x - (bed.x + bed.width / 2), centre.y - (bed.y + bed.height / 2)) < 80,
        `pile by the bed: ${JSON.stringify({ box, bed })}`,
      );
      // The pile is out of the way of clicks: a real click there reaches what is under it.
      const under = await page.evaluate(({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        window.__runsClick = null;
        window.addEventListener("click", (event) => (window.__runsClick = event.target), {
          capture: true,
          once: true,
        });
        return { inPile: !!hit?.closest(".intro-runs-gem-pile"), tag: hit?.tagName };
      }, centre);
      assert.equal(under.inPile, false);
      await page.mouse.click(centre.x, centre.y);
      assert.equal(
        await page.evaluate(
          () => !!window.__runsClick && !window.__runsClick.closest(".intro-runs-gem-pile"),
        ),
        true,
      );
      assert.equal(await page.locator(".intro-guest").count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C20 chase precedes gun and completes repair", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      // Record each icon's home and, every frame, how far it strays and when each prop shows.
      await page.evaluate(() => {
        const icons = [...document.querySelectorAll(".desktop .desktop-icon")];
        const homes = icons.map((icon) => icon.getBoundingClientRect());
        window.__runsChase = {
          strayed: 0,
          awayAtStash: null,
          locustAt: null,
          lancerAt: null,
          homes,
          icons,
        };
        const shown = (selector) =>
          [...document.querySelectorAll(selector)].some(
            (img) => img.getBoundingClientRect().width > 0,
          );
        const sample = () => {
          const log = window.__runsChase;
          const now = performance.now();
          if (log.locustAt === null && shown('img[src*="locust-drone"]')) log.locustAt = now;
          if (log.lancerAt === null && shown('img[src*="lancer.webp"]')) log.lancerAt = now;
          let farthest = 0;
          icons.forEach((icon, index) => {
            const r = icon.getBoundingClientRect();
            const away = Math.hypot(r.x - homes[index].x, r.y - homes[index].y);
            farthest = Math.max(farthest, away);
            if (away > 20) log.strayed = Math.max(log.strayed, away);
          });
          // The cat stashes the gun after it repairs the icons and before the run
          // ends, so the frame the gun is gone shows the cat's repair, not the
          // scene's cleanup at the end.
          const gunGone = log.lancerAt !== null && !shown('img[src*="lancer.webp"]');
          if (gunGone && log.awayAtStash === null) log.awayAtStash = farthest;
          if (window.__introResult === undefined) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await start(page, "C20");
      await page.locator('img[src*="locust-drone"]').waitFor({ state: "visible" });
      await page.locator('img[src*="lancer.webp"]').waitFor({ state: "visible", timeout: 30000 });
      await page.screenshot({ path: resolve(output, "C20-gun-chase.png") });
      // The misfire knocks at least one real icon loose before the repair.
      await page.waitForFunction(() => window.__runsChase.strayed > 20, null, { timeout: 30000 });
      await complete(page, 120000);
      const log = await page.evaluate(() => ({
        awayAtStash: window.__runsChase.awayAtStash,
        locustAt: window.__runsChase.locustAt,
        lancerAt: window.__runsChase.lancerAt,
        away: window.__runsChase.icons.map((icon, index) => {
          const r = icon.getBoundingClientRect();
          const home = window.__runsChase.homes[index];
          return Math.hypot(r.x - home.x, r.y - home.y);
        }),
      }));
      assert.ok(log.locustAt !== null && log.lancerAt !== null && log.locustAt < log.lancerAt);
      assert.ok(
        log.awayAtStash !== null && log.awayAtStash < 1,
        `the cat put every icon home before stashing the gun: ${log.awayAtStash}`,
      );
      assert.ok(
        log.away.every((distance) => distance < 1),
        `icons home: ${log.away.filter((d) => d >= 1)}`,
      );
      assert.equal(
        await page.locator('img[src*="locust-drone"],img[src*="lancer.webp"]').count(),
        0,
      );
      assert.equal(await page.locator(".intro-guest").count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C15 uses production fight attacks and Puck", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await page.locator('.desktop-icon[data-app="neko"]').click();
      await start(page, "C15");
      await page.waitForFunction(() => window.homeEventBrandBurns.introCombat.stage() === "fight");
      await page.evaluate(() => {
        const combat = window.homeEventBrandBurns.introCombat;
        window.__attackTimes = [];
        document.addEventListener(
          "click",
          (event) => {
            if (combat.attackButtons().includes(event.target)) {
              window.__attackTimes.push(performance.now() - combat.startedAt());
            }
          },
          true,
        );
      });
      await page.waitForFunction(() => window.__attackTimes.length >= 2, null, { timeout: 13000 });
      const [first, second] = await page.evaluate(() => window.__attackTimes);
      assert.ok(Math.abs(first - 5000) <= 300, `first attack at ${first} ms`);
      assert.ok(Math.abs(second - 10000) <= 300, `second attack at ${second} ms`);
      await page
        .locator(".brand-puck-window:not(.is-hidden)")
        .waitFor({ state: "visible", timeout: 25000 });
      await page.screenshot({ path: resolve(output, "C15-real-fight.png") });
      await stop(page);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C15 normal combat preempts intro and releases at a real loss", async () => {
    const { page, errors } = await boot(1440, 900);
    try {
      await page.locator('.desktop-icon[data-app="neko"]').click();
      await page.waitForFunction(() => window.homeNeko.isDesktopNekoRoaming());
      await start(page, "C76");
      // Trigger the shipped event prompt, then use its genuine player control.
      await page.evaluate(() =>
        window.homeEventRuntime.randomEventDefinitions
          .find((event) => event.id === "brand-burns")
          .run(),
      );
      await page.getByRole("button", { name: "Fight them off!", exact: true }).click();
      await page.waitForFunction(() => window.IntroEvents.activeId === "C15");
      assert.ok(
        await page.evaluate(() =>
          window.__introStates.some((state) => state.id === "C76" && state.state === "stopped"),
        ),
      );
      // Let production enemy timers and damage produce the loss. No health,
      // thresholds, action handlers or clock values are changed by the test.
      await page.waitForFunction(
        () => document.querySelector("#brand-burns-health-value").textContent === "0/4000",
        null,
        { timeout: 60000 },
      );
      await page.waitForFunction(() => window.IntroEvents.activeId === null, null, {
        timeout: 10000,
      });
      assert.ok(
        await page.evaluate(() =>
          window.__introStates.some((state) => state.id === "C15" && state.state === "finished"),
        ),
      );
      assert.notEqual(
        await page.evaluate(() => window.homeEventBrandBurns.introCombat.stage()),
        "fight",
      );
      assert.equal(await page.locator('.intro-neko-actor[data-part="Desktop Neko"]').count(), 0);
      const result = page.locator("#brand-burns-window");
      assert.equal(await result.evaluate((el) => el.classList.contains("is-hidden")), false);
      assert.ok(
        (await page.locator("#brand-burns-status").textContent()).includes(
          "You have been overwhelmed.",
        ),
      );
      await page.waitForTimeout(1200);
      assert.equal(await result.evaluate((el) => el.classList.contains("is-hidden")), false);
      await page.screenshot({ path: resolve(output, "C15-natural-loss-after-release.png") });
      // Raise the surviving player's result through the title bar before answering.
      await result.locator(".title-bar").click({ position: { x: 8, y: 8 } });
      await page.screenshot({ path: resolve(output, "C15-natural-loss-raised-result.png") });
      await page.getByRole("button", { name: "Give Up", exact: true }).click();
      await page.waitForFunction(() =>
        document.querySelector("#brand-burns-window").classList.contains("is-hidden"),
      );
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
  await check("C76 pointer response and 30-second resident intervention", async () => {
    const { page, errors } = await boot(1280, 800);
    try {
      await start(page, "C76");
      const before = await page.locator('.intro-neko-actor[data-part="Desktop Neko"]').count();
      assert.equal(before, 0);
      await page.mouse.move(320, 650);
      await page.waitForTimeout(500);
      await page.screenshot({ path: resolve(output, "C76-pointer.png") });
      await page.waitForTimeout(28000);
      assert.equal(
        await page.locator('.intro-neko-actor[data-part="Desktop Neko"]').count(),
        before,
      );
      await page.waitForTimeout(2200);
      assert.equal(await page.locator('.intro-neko-actor[data-part="Desktop Neko"]').count(), 1);
      await page.screenshot({ path: resolve(output, "C76-resident.png") });
      await stop(page);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
} finally {
  await browser.close();
  await writeFile(resolve(output, "results.json"), JSON.stringify({ root, results }, null, 2));
}
if (results.some((r) => !r.passed)) process.exitCode = 1;
