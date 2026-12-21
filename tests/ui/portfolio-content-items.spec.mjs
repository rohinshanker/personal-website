// The newest Projects items render as the default views and their carousels
// step through every figure with real images; Writing opens on Structural
// Bioinformatics under an underlined, pinned Substack row whose view opens
// Substack in a new tab; nothing overflows at the four review viewports; and a
// scrolled view stays under its pane's sunken frame instead of painting over it.

import { expect, test } from "./deterministic.mjs";
import { openApp } from "./helpers/rendered-site.mjs";

test.setTimeout(120_000);

const viewports = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
  { name: "wide", width: 1440, height: 900 },
];

const expectContained = async (win, view) => {
  const metrics = await win.evaluate((element, viewId) => {
    // The open view is the pane's scroll container.
    const panel = element.querySelector(`.viewer-content[data-view="${viewId}"]`);
    const rect = element.getBoundingClientRect();
    return {
      viewerOverflow: panel.scrollWidth > panel.clientWidth + 1,
      windowLeft: rect.left,
      windowRight: rect.right,
      viewport: window.innerWidth,
    };
  }, view);
  expect(metrics.viewerOverflow).toBe(false);
  expect(metrics.windowLeft).toBeGreaterThanOrEqual(-1);
  expect(metrics.windowRight).toBeLessThanOrEqual(metrics.viewport + 1);
};

const stepCarousel = async (panel, captions) => {
  const image = panel.locator(".gallery-scroll > img[id$='-project-image']");
  const counter = panel.locator(".gallery-counter");
  const caption = panel.locator("[id$='-caption']");
  for (const [index, expected] of captions.entries()) {
    await expect(counter).toHaveText(`${index + 1} of ${captions.length}`);
    await expect(caption).toHaveText(expected);
    await expect
      .poll(() => image.evaluate((img) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    await panel.locator(".gallery-controls button").last().click();
  }
  await expect(counter).toHaveText(`1 of ${captions.length}`);
};

for (const viewport of viewports) {
  test(`new Projects and Writing items render and navigate at ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      Math.random = () => 0.999999;
    });
    await page
      .context()
      .route("https://rohins.substack.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<title>Substack stub</title>" }),
      );
    await page.goto("/home.html", { waitUntil: "domcontentloaded" });

    const projects = await openApp(page, "windows");
    const cyanoItem = projects.locator(
      '.selector-item[data-view="projects-cyano-gene-visualizer"]',
    );
    await expect(cyanoItem).toHaveClass(/is-active/);
    const cyano = projects.locator('.viewer-content[data-view="projects-cyano-gene-visualizer"]');
    await expect(cyano).toBeVisible();
    await expect(cyano.getByRole("link", { name: "Open the visualizer" })).toHaveAttribute(
      "href",
      "https://cyanovisualizer.rohinshankerme.workers.dev/",
    );
    await stepCarousel(cyano, [
      "Chromosome and plasmid tracks",
      "Native codon space",
      "Recoding scheme and gene search",
    ]);
    await expectContained(projects, "projects-cyano-gene-visualizer");

    await projects.locator('.selector-item[data-view="projects-win98-site-kit"]').click();
    const kit = projects.locator('.viewer-content[data-view="projects-win98-site-kit"]');
    await expect(kit).toBeVisible();
    await expect(cyano).toBeHidden();
    await expect(kit.getByRole("link", { name: "Open showcase" })).toHaveAttribute(
      "href",
      "https://rohinshanker.github.io/win98-site-kit/",
    );
    await stepCarousel(kit, ["Showcase desktop", "Components demo"]);
    await expectContained(projects, "projects-win98-site-kit");
    await projects.getByRole("button", { name: "Close" }).click();

    const writing = await openApp(page, "taskmgr");
    const bioinformatics = '[data-view="writing-structural-bioinformatics"]';
    await expect(writing.locator(`.selector-item${bioinformatics}`)).toHaveClass(/is-active/);
    await expect(writing.locator(`.viewer-content${bioinformatics}`)).toBeVisible();
    await expect(writing.locator(".selector-item.is-active")).toHaveCount(1);

    const substackRow = writing.locator(".selector-list > li").first().getByRole("button", {
      name: "Substack Latest publications.",
    });
    await expect(substackRow).toHaveClass(/selector-item--pinned/);
    await expect(substackRow).not.toHaveClass(/is-active/);
    expect(
      await substackRow.evaluate(
        (row) => getComputedStyle(row.querySelector(".selector-title")).textDecorationLine,
      ),
    ).toBe("underline");
    const icon = substackRow.locator(".selector-thumb");
    await expect
      .poll(() => icon.evaluate((img) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);

    await substackRow.click();
    const substackPanel = writing.locator('.viewer-content[data-view="writing-substack"]');
    await expect(substackPanel).toBeVisible();
    await expect(writing.locator(`.viewer-content${bioinformatics}`)).toBeHidden();
    await expect(substackRow).toHaveClass(/is-active/);
    const logo = substackPanel.locator(".pinned-view-logo");
    await expect
      .poll(() => logo.evaluate((img) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    const openSubstack = substackPanel.getByRole("link", { name: "Open Substack" });
    await expect(openSubstack).toHaveClass("button-link button-link--gold-glow");
    await expect(openSubstack).toHaveAttribute("target", "_blank");
    await expect(openSubstack).toHaveAttribute("rel", "noopener noreferrer");
    await expect(substackPanel.getByRole("link", { name: "Subscribe" })).toHaveAttribute(
      "href",
      "https://rohins.substack.com/subscribe",
    );
    await expectContained(writing, "writing-substack");

    const popupPromise = page.waitForEvent("popup");
    await openSubstack.click();
    const popup = await popupPromise;
    await popup.waitForLoadState("domcontentloaded");
    expect(popup.url()).toBe("https://rohins.substack.com/");
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    await popup.close();
    await expect(substackPanel).toBeVisible();

    // Reopening Writing resets to Structural Bioinformatics, never to the pinned view.
    await writing.getByRole("button", { name: "Close" }).click();
    await expect(writing).toBeHidden();
    await openApp(page, "taskmgr");
    await expect(writing.locator(`.selector-item${bioinformatics}`)).toHaveClass(/is-active/);
    await expect(writing.locator(`.viewer-content${bioinformatics}`)).toBeVisible();
    await expect(substackPanel).toBeHidden();
    await expectContained(writing, "writing-structural-bioinformatics");
  });
}

/** Screenshots the pane's two-pixel frame lines along its top and bottom edges. */
const frameEdges = async (page, pane) => {
  const box = await pane.boundingBox();
  const strip = (y) =>
    page.screenshot({ clip: { x: box.x + 2, y, width: box.width - 4, height: 2 } });
  return { top: await strip(box.y), bottom: await strip(box.y + box.height - 2) };
};

for (const viewport of viewports) {
  test(`a scrolled Modeling view stays under its pane's frame at ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      Math.random = () => 0.999999;
    });
    await page.goto("/home.html", { waitUntil: "domcontentloaded" });
    const modeling = await openApp(page, "modeling");
    const pane = modeling.locator(".viewer-panel");
    const image = pane.locator(".viewer-content:not(.is-hidden) .gallery-scroll > img").first();
    await expect
      .poll(() => image.evaluate((img) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);

    // Scrolls whichever element scrolls the open view and reports where it landed.
    const scroll = (top) =>
      pane.evaluate((element, to) => {
        const view = element.querySelector(".viewer-content:not(.is-hidden)");
        const scroller = [view, element].find((node) => node.scrollHeight > node.clientHeight + 1);
        scroller.scrollTop = to;
        return new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              resolve({
                top: scroller.scrollTop,
                range: scroller.scrollHeight - scroller.clientHeight,
              }),
            ),
          ),
        );
      }, top);

    // The view's top padding leaves the top edge clean at rest, and its bottom
    // padding leaves the bottom edge clean at the end of the scroll.
    const { range } = await scroll(Number.MAX_SAFE_INTEGER);
    const cleanBottom = (await frameEdges(page, pane)).bottom;
    expect((await scroll(0)).top).toBe(0);
    const cleanTop = (await frameEdges(page, pane)).top;

    // Part-way down, the heading crosses the top edge and the gallery runs past
    // the bottom one, so content sits under both frame lines.
    expect(range).toBeGreaterThan(60);
    expect((await scroll(24)).top).toBe(24);
    const scrolled = await frameEdges(page, pane);
    expect({
      top: scrolled.top.equals(cleanTop),
      bottom: scrolled.bottom.equals(cleanBottom),
    }).toEqual({ top: true, bottom: true });
  });
}
