import { readFile } from "node:fs/promises";
import vm from "node:vm";

import { expect, test } from "./deterministic.mjs";
import {
  consumeDiagnostics,
  installStubbedModelingMedia,
  modelingPhotoVersion,
  openApp,
  settleFrames,
  settleRender,
} from "./helpers/rendered-site.mjs";

// Photos load as a small preview, then the version their box needs. These
// specs serve the real display versions and stub the originals, so a request
// for an original is visible and costs nothing.

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const portfolio = await (async () => {
  const context = { window: {} };
  vm.runInNewContext(
    await readFile(new URL("../../scripts/home/modeling-portfolio.js", import.meta.url), "utf8"),
    context,
  );
  return JSON.parse(JSON.stringify(context.window.rohinModelingPortfolio));
})();
const CIRQUE = portfolio.shoots.find(
  (shoot) => shoot.id === "modeling-garb-cirque-du-moi-runway-show",
);
/** Widths of each photo's versions, smallest first, from the generated table. */
const versionWidths = await (async () => {
  const context = { window: {} };
  vm.runInNewContext(
    await readFile(new URL("../../scripts/home/modeling-media-data.js", import.meta.url), "utf8"),
    context,
  );
  return (source) => context.window.rohinModelingMediaData[source][2].map(([width]) => width);
})();
const anchorId = (id) => id.replace(/^modeling-/, "");
const sourceOf = (shoot, index) => `${shoot.folder}/${shoot.files[index]}`;
const versionOf = (shoot, index) => modelingPhotoVersion(sourceOf(shoot, index));
const widthOf = (url) => Number(url.match(/-(\d+)-[0-9a-f]{8}\.webp$/)?.[1] || 0);

/**
 * Routes every modeling photo. Originals answer as a one-pixel PNG unless
 * `rule` fails them; display versions come from the real files unless `rule`
 * holds or fails them. Held requests wait until `release(pattern)`.
 *
 * @param {import("@playwright/test").Page} page
 * @param {(url: string, kind: "original" | "version") => "pass" | "hold" | "fail"} rule
 */
const servePhotos = async (page, rule = () => "pass") => {
  const log = { originals: [], versions: [], failed: [] };
  const held = [];
  const answer = (kind, respond) => async (route) => {
    const url = new URL(route.request().url()).pathname;
    log[kind === "original" ? "originals" : "versions"].push(url);
    const decision = rule(url, kind);
    if (decision === "hold") {
      await new Promise((resolve) => {
        held.push({ url, resolve });
      });
    }
    if (decision === "fail") {
      log.failed.push(url);
      await route.abort("failed");
      return;
    }
    await respond(route);
  };
  await installStubbedModelingMedia(page);
  await page.route(
    /\/assets\/modeling\/.+\.(?:jpe?g|png|webp)$/i,
    answer("original", (route) => route.fallback()),
  );
  await page.route(
    /\/assets\/optimized\/modeling\/.+\.webp$/,
    answer("version", (route) => route.continue()),
  );
  return {
    log,
    /** Lets every held request whose path matches go on, in the order given. */
    release(pattern) {
      for (let index = held.length - 1; index >= 0; index -= 1) {
        if (!pattern.test(held[index].url)) continue;
        held[index].resolve();
        held.splice(index, 1);
      }
    },
    heldCount: (pattern) => held.filter(({ url }) => pattern.test(url)).length,
  };
};

/** Every failure the page saw is one that `servePhotos` provoked, consumed one for one. */
const consumeProvokedFailures = (diagnostics, log) => {
  consumeDiagnostics(diagnostics, {
    requestFailures: log.failed.map((url) => url),
  });
  const failed = new Set(log.failed);
  for (let index = diagnostics.consoleErrors.length - 1; index >= 0; index -= 1) {
    const entry = diagnostics.consoleErrors[index];
    if (/Failed to load resource: net::ERR_FAILED/.test(entry) || failed.has(entry)) {
      diagnostics.consoleErrors.splice(index, 1);
    }
  }
};

const openRoute = async (page) => {
  await page.goto("/modeling/", { waitUntil: "domcontentloaded" });
  await page.locator(`#${anchorId(CIRQUE.id)}`).scrollIntoViewIfNeeded();
};

const shoot = (page) => page.locator(`#${anchorId(CIRQUE.id)}`);
const slide = (page, index) => shoot(page).locator(`[data-carousel-slide="${index}"]`);
const slideImage = (page, index) => slide(page, index).locator(".carousel__image");
const viewer = (page) => page.locator("[data-lightbox]");
const viewerImage = (page) => viewer(page).locator(".lightbox__image");
const stage = (page) => page.locator("[data-lightbox-stage]");

/** The image's source, whether its current file has finished, and its CSS box. */
const imageState = (locator) =>
  locator.evaluate((image) => {
    const box = image.getBoundingClientRect();
    return {
      src: new URL(image.getAttribute("src") || "", location.href).pathname,
      ready: image.complete && image.naturalWidth > 0,
      naturalWidth: image.naturalWidth,
      box: [Math.round(box.width), Math.round(box.height)],
    };
  });

test("the route shows a preview first, upgrades only the selected photo and never fetches an original", async ({
  page,
}) => {
  const photos = await servePhotos(page);
  await openRoute(page);
  await settleRender(page);

  // The image points at the display size before that file has loaded in it.
  await expect
    .poll(async () => {
      const state = await imageState(slideImage(page, 0));
      return [widthOf(state.src), state.ready];
    })
    .toEqual([960, true]);
  const [selected, neighbour] = await Promise.all([
    imageState(slideImage(page, 0)),
    imageState(slideImage(page, 1)),
  ]);
  expect(selected).toMatchObject({ ready: true, naturalWidth: 960 });
  expect(selected.src).toMatch(versionOf(CIRQUE, 0));
  expect(neighbour.src).toMatch(versionOf(CIRQUE, 1));
  expect(widthOf(neighbour.src)).toBe(480);
  // Routing disables the cache, so the swap may fetch the decoded file again; order is what counts.
  const previewFirst = photos.log.versions.filter((url) => versionOf(CIRQUE, 0).test(url));
  expect([...new Set(previewFirst.map(widthOf))]).toEqual([480, 960]);

  await shoot(page).getByRole("button", { name: "Next photo" }).click();
  await expect.poll(async () => widthOf((await imageState(slideImage(page, 1))).src)).toBe(960);

  // The download control still saves the full original.
  await expect(shoot(page).locator(".carousel__download")).toHaveAttribute(
    "href",
    new RegExp(`${CIRQUE.files[1].replace(".", "\\.")}$`),
  );
  expect(photos.log.originals).toEqual([]);
});

test("a held upgrade leaves the preview on screen, and the viewer opens on it without the hourglass", async ({
  page,
}) => {
  // A stage taller than the preview's own pixels, where a box sized by the file would jump.
  await page.setViewportSize({ width: 1600, height: 1000 });
  const photos = await servePhotos(page, (url) => (widthOf(url) > 480 ? "hold" : "pass"));
  await openRoute(page);

  await expect.poll(async () => (await imageState(slideImage(page, 0))).ready).toBe(true);
  await expect(slide(page, 0)).not.toHaveAttribute("aria-busy", "true");
  await expect(slide(page, 0).locator(".media-loading")).toBeHidden();
  expect(widthOf((await imageState(slideImage(page, 0))).src)).toBe(480);
  await expect.poll(() => photos.heldCount(versionOf(CIRQUE, 0))).toBe(1);

  // Any moment of hourglass counts, however short, so watch the stage from before the click.
  await stage(page).evaluate((element) => {
    window.stageWentBusy = false;
    new MutationObserver(() => {
      if (element.getAttribute("aria-busy") === "true") window.stageWentBusy = true;
    }).observe(element, { attributes: true, attributeFilter: ["aria-busy"] });
  });
  await slide(page, 0).locator(".carousel__photo").click();
  await expect(viewer(page)).toBeVisible();
  await expect.poll(async () => (await imageState(viewerImage(page))).ready).toBe(true);
  const opened = await imageState(viewerImage(page));
  expect(widthOf(opened.src)).toBe(480);
  await expect(stage(page)).not.toHaveAttribute("aria-busy", "true");
  await expect(stage(page).locator(":scope > .media-loading")).toBeHidden();
  expect(await page.evaluate(() => window.stageWentBusy)).toBe(false);

  photos.release(/./);
  // The tall stage needs the largest version Cirque has.
  const largest = versionWidths(sourceOf(CIRQUE, 0)).at(-1);
  await expect.poll(async () => widthOf((await imageState(viewerImage(page))).src)).toBe(largest);
  const upgraded = await imageState(viewerImage(page));
  expect(upgraded.box).toEqual(opened.box);
  expect(upgraded.src).toMatch(versionOf(CIRQUE, 0));
  expect(await page.evaluate(() => window.stageWentBusy)).toBe(false);
  expect(photos.log.originals).toEqual([]);
});

test("replies that arrive out of order leave the viewer on the photo it moved to", async ({
  page,
}) => {
  const later = [versionOf(CIRQUE, 1), versionOf(CIRQUE, 2)];
  let holding = false;
  const photos = await servePhotos(page, (url) =>
    holding && later.some((pattern) => pattern.test(url)) ? "hold" : "pass",
  );
  await openRoute(page);
  await expect.poll(async () => (await imageState(slideImage(page, 0))).ready).toBe(true);
  holding = true;

  await slide(page, 0).locator(".carousel__photo").click();
  await expect(viewer(page)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page).locator("[data-lightbox-counter]")).toHaveText("3 of 5");
  await expect(stage(page)).toHaveAttribute("aria-busy", "true");

  // The photo the viewer left answers first: nothing on screen may change.
  photos.release(versionOf(CIRQUE, 1));
  await expect.poll(() => photos.heldCount(versionOf(CIRQUE, 1))).toBe(0);
  await settleFrames(page);
  await expect(stage(page)).toHaveAttribute("aria-busy", "true");
  expect((await imageState(viewerImage(page))).src).toMatch(versionOf(CIRQUE, 2));

  holding = false;
  photos.release(versionOf(CIRQUE, 2));
  await expect(stage(page)).not.toHaveAttribute("aria-busy", "true");
  await expect.poll(async () => (await imageState(viewerImage(page))).ready).toBe(true);
  expect((await imageState(viewerImage(page))).src).toMatch(versionOf(CIRQUE, 2));
  await expect(viewerImage(page)).toHaveAttribute("alt", `${CIRQUE.title}, photo 3 of 5`);
  expect(photos.log.originals).toEqual([]);
});

test("a slide left during its upgrade keeps its preview until it is selected again", async ({
  page,
}) => {
  let holding = true;
  const photos = await servePhotos(page, (url) =>
    holding && widthOf(url) > 480 && versionOf(CIRQUE, 0).test(url) ? "hold" : "pass",
  );
  await openRoute(page);
  await expect.poll(async () => (await imageState(slideImage(page, 0))).ready).toBe(true);
  await expect.poll(() => photos.heldCount(versionOf(CIRQUE, 0))).toBe(1);

  await shoot(page).getByRole("button", { name: "Next photo" }).click();
  await expect(shoot(page).locator(".carousel__counter")).toHaveText("2 of 5");
  holding = false;
  photos.release(versionOf(CIRQUE, 0));
  await expect.poll(() => photos.heldCount(versionOf(CIRQUE, 0))).toBe(0);
  await settleFrames(page);
  await settleFrames(page);
  expect(widthOf((await imageState(slideImage(page, 0))).src)).toBe(480);

  await shoot(page).getByRole("button", { name: "Previous photo" }).click();
  await expect.poll(async () => widthOf((await imageState(slideImage(page, 0))).src)).toBe(960);
});

test("a failed upgrade keeps the preview without a notice", async ({ page, diagnostics }) => {
  const photos = await servePhotos(page, (url) => (widthOf(url) > 480 ? "fail" : "pass"));
  await openRoute(page);
  await expect
    .poll(() => photos.log.failed.some((url) => versionOf(CIRQUE, 0).test(url)))
    .toBe(true);
  await settleRender(page);

  const state = await imageState(slideImage(page, 0));
  expect(state).toMatchObject({ ready: true, naturalWidth: 480 });
  await expect(slide(page, 0)).not.toHaveAttribute("aria-busy", "true");
  await expect(slide(page, 0).locator(".carousel__unavailable")).toHaveCount(0);
  expect(photos.log.originals).toEqual([]);
  consumeProvokedFailures(diagnostics, photos.log);
});

test("a failed preview falls back to the original once", async ({ page, diagnostics }) => {
  const photos = await servePhotos(page, (url, kind) =>
    kind === "version" && versionOf(CIRQUE, 0).test(url) ? "fail" : "pass",
  );
  await openRoute(page);

  await expect
    .poll(async () => (await imageState(slideImage(page, 0))).src)
    .toBe(`/${sourceOf(CIRQUE, 0)}`);
  await expect.poll(async () => (await imageState(slideImage(page, 0))).ready).toBe(true);
  await expect(slide(page, 0)).not.toHaveAttribute("aria-busy", "true");
  await expect(slide(page, 0).locator(".carousel__unavailable")).toHaveCount(0);
  expect(photos.log.originals).toEqual([`/${sourceOf(CIRQUE, 0)}`]);
  consumeProvokedFailures(diagnostics, photos.log);
});

test("a photo with no version and no original shows the notice in the carousel and the viewer", async ({
  page,
  diagnostics,
}) => {
  const original = `/${sourceOf(CIRQUE, 0)}`;
  const photos = await servePhotos(page, (url) =>
    url === original || versionOf(CIRQUE, 0).test(url) ? "fail" : "pass",
  );
  await openRoute(page);

  await expect(slide(page, 0).locator(".carousel__unavailable")).toHaveText(
    "This photo could not be loaded.",
  );
  await expect(slide(page, 0)).not.toHaveAttribute("aria-busy", "true");

  await shoot(page)
    .getByRole("button", { name: `Expand ${CIRQUE.title} fullscreen` })
    .click();
  await expect(viewer(page).locator(".lightbox__unavailable")).toHaveText(
    "This photo could not be loaded.",
  );
  await expect(stage(page)).not.toHaveAttribute("aria-busy", "true");

  // The next photo replaces the notice.
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page).locator(".lightbox__unavailable")).toHaveCount(0);
  await expect.poll(async () => (await imageState(viewerImage(page))).ready).toBe(true);
  consumeProvokedFailures(diagnostics, photos.log);
});

test("Home's Modeling window shows and preloads display versions, never originals", async ({
  page,
}) => {
  const photos = await servePhotos(page);
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.goto("/home.html", { waitUntil: "domcontentloaded" });
  await openApp(page, "modeling");
  await page.locator(`.selector-item[data-view="${CIRQUE.id}"]`).click();

  const image = page.locator(`[data-modeling-gallery="${CIRQUE.id}"] .gallery-scroll > img`);
  await expect.poll(async () => (await imageState(image)).ready).toBe(true);
  expect((await imageState(image)).src).toMatch(versionOf(CIRQUE, 0));
  // Its successors are warmed at the same size, in order.
  await expect
    .poll(
      () =>
        photos.log.versions.filter((url) =>
          CIRQUE.files.some((_, index) => versionOf(CIRQUE, index).test(url)),
        ).length,
    )
    .toBeGreaterThanOrEqual(CIRQUE.files.length);
  await page
    .locator(`[data-modeling-gallery="${CIRQUE.id}"]`)
    .getByRole("button", { name: "Next item" })
    .click();
  await expect.poll(async () => (await imageState(image)).src).toMatch(versionOf(CIRQUE, 1));
  await expect.poll(async () => (await imageState(image)).ready).toBe(true);

  // A maximised window gives the photo a larger box: a sharper version swaps in, never a smaller one.
  const before = widthOf((await imageState(image)).src);
  await page
    .locator('[data-app-window="modeling"] .title-bar button[aria-label="Maximize"]')
    .click();
  await expect(page.locator('[data-app-window="modeling"]')).toHaveClass(/is-window-expanded/);
  await expect.poll(async () => widthOf((await imageState(image)).src)).toBeGreaterThan(before);
  expect((await imageState(image)).src).toMatch(versionOf(CIRQUE, 1));
  expect(photos.log.originals).toEqual([]);
});

test.describe("at one device pixel", () => {
  test.use({ deviceScaleFactor: 1 });

  test("a Home gallery that closes never upgrades its photo", async ({ page }) => {
    const photos = await servePhotos(page);
    await page.addInitScript(() => {
      Math.random = () => 0.999999;
    });
    await page.goto("/home.html", { waitUntil: "domcontentloaded" });
    await openApp(page, "modeling");
    await page.locator(`.selector-item[data-view="${CIRQUE.id}"]`).click();
    const image = page.locator(`[data-modeling-gallery="${CIRQUE.id}"] .gallery-scroll > img`);
    await expect.poll(async () => (await imageState(image)).ready).toBe(true);
    expect(widthOf((await imageState(image)).src)).toBe(480);

    // A hidden box measures zero, which would otherwise ask for the 960 fallback.
    await page.locator('[data-app-window="modeling"] button[data-close="modeling"]').click();
    await expect(page.locator('[data-app-window="modeling"]')).toBeHidden();
    await settleFrames(page);
    await settleFrames(page);
    const sharper = photos.log.versions.filter(
      (url) => versionOf(CIRQUE, 0).test(url) && widthOf(url) > 480,
    );
    expect(sharper).toEqual([]);
    expect(photos.log.originals).toEqual([]);
  });
});
