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
  const image = panel.locator(".gallery-scroll > img[id$='-image']");
  const counter = panel.locator(".gallery-counter");
  const caption = panel.locator("[id$='-caption']");
  for (const [index, expected] of captions.entries()) {
    await expect(counter).toHaveText(`${index + 1} of ${captions.length}`);
    await expect(caption).toHaveText(expected);
    await expect
      .poll(() => image.evaluate((img) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    await expect
      .poll(() =>
        image.evaluate((img) => {
          const { width, height } = img.getBoundingClientRect();
          return Math.max(
            Math.abs(height - img.parentElement.clientHeight),
            Math.abs(height - (width * img.naturalHeight) / img.naturalWidth),
          );
        }),
      )
      .toBeLessThan(1);
    await panel.locator(".gallery-controls button").last().click();
  }
  await expect(counter).toHaveText(`1 of ${captions.length}`);
};

for (const viewport of viewports) {
  test(`Projects, Creative Work and Writing items render and navigate at ${viewport.name}`, async ({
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

    const select = async (win, view) => {
      await win.locator(`.selector-item[data-view="${view}"]`).click();
      const content = win.locator(`.viewer-content[data-view="${view}"]`);
      await expect(content).toBeVisible();
      await expectContained(win, view);
      return content;
    };
    const reader = page.locator("#project-reader");
    for (const code of ["4825", "4630"]) {
      const panel = await select(projects, "projects-beng-" + code);
      const counter = panel.locator(".gallery-counter");
      await panel.getByRole("button", { name: "Previous slide" }).click();
      await expect(counter).toHaveText("19 of 19");
      await panel.getByRole("button", { name: "Next slide" }).click();
      await expect(counter).toHaveText("1 of 19");
      const launch = panel.getByRole("button", { name: "Open presentation" });
      await launch.click();
      await expect(reader).toBeVisible();
      const pdf = reader.getByRole("link", { name: "Save PDF" });
      await expect(pdf).toHaveAttribute(
        "href",
        "assets/projects/beng-" + code + "/presentation.pdf",
      );
      const [file] = await Promise.all([page.waitForEvent("download"), pdf.click()]);
      expect(await file.failure()).toBeNull();
      await reader.getByText("Next", { exact: true }).click();
      await expect(counter).toHaveText("2 of 19");
      await reader.getByText("Previous", { exact: true }).click();
      await expect(counter).toHaveText("1 of 19");
      await page.keyboard.press("ArrowLeft");
      await expect(counter).toHaveText("19 of 19");
      for (let i = 1; i <= 19; i++) {
        await page.keyboard.press("ArrowRight");
        await expect(reader.locator(".project-reader-pages span")).toHaveText(i + " of 19");
        const img = reader.locator("img");
        await expect(img).toHaveAttribute(
          "src",
          "assets/projects/beng-" + code + "/slide-" + String(i).padStart(2, "0") + ".webp",
        );
        await img.evaluate((image) => image.decode());
      }
      await reader.getByText("Zoom in").click();
      expect(
        await reader
          .locator(".project-reader-media")
          .evaluate((el) => el.scrollWidth > el.clientWidth),
      ).toBe(true);
      await reader.getByText("Zoom out").click();
      await page.keyboard.press("Escape");
      await expect(reader).toBeHidden();
      await expect(launch).toBeFocused();
      await panel.getByRole("button", { name: "Enlarge slide" }).click();
      await expect(reader.locator(".project-reader-pages span")).toHaveText("19 of 19");
      await reader.getByText("Back", { exact: true }).click();
    }
    const pichia = await select(projects, "projects-pichia-visualizer");
    await pichia.getByRole("button", { name: "Enlarge PCA map" }).click();
    await expect(reader).toBeVisible();
    await expect(reader.locator("a")).toBeHidden();
    await expect(reader.locator(".project-reader-pages")).toBeHidden();
    await reader.locator("img").evaluate((img) => img.decode());
    await reader.getByRole("button", { name: "Close" }).click();
    await projects.getByRole("button", { name: "Close", exact: true }).click();

    const creative = await openApp(page, "paint");
    await expect(creative.locator(".selector-item.is-active")).toHaveAttribute(
      "data-view",
      "creative-pathfinder",
    );
    const matrix = await select(creative, "creative-matrix-v1-screensaver");
    const animation = await matrix.locator(".matrix-preview").evaluate(async (img) => {
      await img.decode();
      const decoder = new ImageDecoder({
        data: await (await fetch(img.src)).arrayBuffer(),
        type: "image/webp",
      });
      await decoder.tracks.ready;
      const { frameCount, repetitionCount } = decoder.tracks.selectedTrack;
      decoder.close();
      return { frameCount, loops: repetitionCount === Infinity };
    });
    expect(animation).toEqual({ frameCount: 50, loops: true });
    const kit = await select(creative, "creative-win98-site-kit");
    await expect(kit.getByRole("link", { name: "Open showcase" })).toHaveAttribute(
      "href",
      "https://rohinshanker.github.io/win98-site-kit/",
    );
    await stepCarousel(kit, ["Showcase desktop", "Components demo"]);
    await creative.getByRole("button", { name: "Close" }).click();

    await expect(creative).toBeHidden();
    await openApp(page, "paint");
    await expect(
      creative.locator('.viewer-content[data-view="creative-pathfinder"]'),
    ).toBeVisible();
    await creative.getByRole("button", { name: "Close" }).click();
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
