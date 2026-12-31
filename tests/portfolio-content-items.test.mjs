// Portfolio order, defaults, links and gallery assets.
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const windowMarkup = (home, appId) => {
  const start = home.indexOf(`data-app-window="${appId}"`);
  assert.notEqual(start, -1, `Missing window ${appId}`);
  const end = home.indexOf('<div class="window app-window', start + 1);
  return home.slice(start, end === -1 ? undefined : end);
};

const selectorViews = (markup) =>
  [...markup.matchAll(/<button class="selector-item[^"]*" type="button" data-view="([^"]+)"/g)].map(
    (match) => match[1],
  );

const panel = (markup, view) => {
  const start = markup.indexOf(`data-view="${view}">`, markup.indexOf('class="viewer-panel"'));
  assert.notEqual(start, -1, `Missing panel ${view}`);
  const end = markup.indexOf('<div class="viewer-content', start + 1);
  return markup.slice(start, end === -1 ? undefined : end);
};

const exists = (path) =>
  access(new URL(path, root)).then(
    () => true,
    () => false,
  );

test("Projects opens on the Cyano visualizer with both courses and Pichia next and older items unchanged", async () => {
  const projects = windowMarkup(await read("home.html"), "windows");
  const views = selectorViews(projects);
  assert.deepEqual(views, [
    "projects-cyano-gene-visualizer",
    "projects-beng-4825",
    "projects-beng-4630",
    "projects-pichia-visualizer",
    "projects-pulse-oximeter",
    "projects-tcp-congestion-control",
    "projects-ekg",
    "projects-drone-navigation",
  ]);
  assert.match(
    projects,
    /class="selector-item is-active" type="button" data-view="projects-cyano-gene-visualizer"/,
  );
  assert.equal(
    (projects.match(/class="selector-item is-active"/g) || []).length,
    1,
    "Exactly one Projects item starts active.",
  );
  assert.match(projects, /<div class="viewer-content" data-view="projects-cyano-gene-visualizer">/);
  assert.match(
    projects,
    /<div class="viewer-content is-hidden" data-view="projects-pulse-oximeter">/,
  );

  const cyano = panel(projects, "projects-cyano-gene-visualizer");
  assert.match(cyano, /href="https:\/\/cyanovisualizer\.rohinshankerme\.workers\.dev\/"/);
  assert.match(cyano, /href="https:\/\/github\.com\/rohinshanker\/isaacs-cyano-gene-selection"/);
  assert.match(cyano, /button-link--gold-glow[\s\S]*?Open the visualizer/);
  assert.doesNotMatch(projects, /win98-site-kit/);
  const pichia = panel(projects, "projects-pichia-visualizer");
  const list = projects.slice(0, projects.indexOf("</ul>"));
  assert.match(
    list,
    /data-view="projects-pichia-visualizer"[\s\S]*?Isaacs Lab · Fall 2026 · Closed Beta/,
  );
  for (const section of [cyano, pichia]) {
    assert.match(section, /Isaacs Lab · Fall 2026 · Closed Beta/);
  }
  assert.match(pichia, /<h3>Pichia Visualizer<\/h3>/);
  assert.ok(pichia.includes('href="https://github.com/rohinshanker/pichia-visualizer"'));
  assert.match(
    pichia,
    /data-src="assets\/projects\/pichia-visualizer\/pca-map.webp"\s+alt="Native codon PCA map[^"]+"/,
  );
});

test("Both course projects credit the team and include complete decks in the approved order", async () => {
  const projects = windowMarkup(await read("home.html"), "windows");
  for (const [code, course, credit] of [
    ["4825", "BENG 4825/5825", "Rohin Shanker, Panos Ketonis, Stephanie Stainton"],
    ["4630", "BENG 4630/5630", "Rohin, Sophia, Leo"],
  ]) {
    const view = panel(projects, "projects-beng-" + code);
    const path = "assets/projects/beng-" + code;
    assert.ok(view.includes(course + " · Fall 2026"));
    assert.ok(view.includes('<p class="project-credit">' + credit + "</p>"));
    assert.ok(view.includes('data-pdf="' + path + '/presentation.pdf"'));
    assert.ok(view.includes('data-src="' + path + '/slide-01.webp"'));
    assert.match(view, /data-slides="19"/);
    assert.ok(await exists(path + "/presentation.pdf"));
    for (let number = 1; number <= 19; number++) {
      assert.ok(await exists(path + "/slide-" + String(number).padStart(2, "0") + ".webp"));
    }
    const [before, after] = view.split('class="gallery-frame project-deck"');
    assert.equal(before.match(/<p>/g).length, 1);
    if (code === "4825") {
      assert.ok(before.includes('href="https://github.com/pketonis/BENG5825/tree/main"'));
      assert.match(after, /Adding brain activity/);
    } else {
      assert.doesNotMatch(after, /<p>/);
    }
  }
});

test("Creative Work lists Matrix and the kit first and still opens on Pathfinder", async () => {
  const creative = windowMarkup(await read("home.html"), "paint");
  assert.deepEqual(selectorViews(creative), [
    "creative-matrix-v1-screensaver",
    "creative-win98-site-kit",
    "creative-leaving-paradise",
    "creative-my-brothers-ghost",
    "creative-pathfinder",
    "creative-poster-redesigns",
  ]);
  assert.match(
    creative,
    /class="selector-item is-active" type="button" data-view="creative-pathfinder"/,
  );
  const matrix = panel(creative, "creative-matrix-v1-screensaver");
  assert.match(matrix, /<h3>Matrix Screensaver<\/h3>/);
  assert.doesNotMatch(matrix, /captured from the live preview/);
  assert.match(
    matrix,
    /data-src="assets\/creative-work\/matrix-v1-screensaver\/matrix-default.webp"\s+alt="Glowing green characters[^"]+"/,
  );
  for (const url of [
    "https://github.com/rohinshanker/matrix-v1-screensaver",
    "https://github.com/rohinshanker/matrix-v1-screensaver#readme",
    "https://rohinshanker.github.io/matrix-v1-screensaver/",
    "https://commons.wikimedia.org/wiki/File:Digital_rain_animation_medium_letters_shine.gif",
  ]) {
    assert.ok(matrix.includes('href="' + url + '"'));
  }

  const kit = panel(creative, "creative-win98-site-kit");
  assert.match(kit, /href="https:\/\/rohinshanker\.github\.io\/win98-site-kit\/"/);
  assert.match(kit, /href="https:\/\/github\.com\/rohinshanker\/win98-site-kit"/);
  assert.match(kit, /button-link--gold-glow[\s\S]*?Open showcase/);
  for (const section of [matrix, kit]) {
    for (const link of section.matchAll(/<a\b[^>]*>/g)) {
      assert.match(link[0], /target="_blank"/);
      assert.match(link[0], /rel="noreferrer"/);
    }
  }
});

test("Writing pins an underlined Substack view first and opens on Structural Bioinformatics", async () => {
  const writing = windowMarkup(await read("home.html"), "taskmgr");
  const list = writing.slice(
    writing.indexOf('<ul class="selector-list">'),
    writing.indexOf("</ul>"),
  );
  const pinned = list.match(/<li>([\s\S]*?)<\/li>/)[1];

  assert.match(
    pinned,
    /^\s*<button class="selector-item selector-item--pinned" type="button" data-view="writing-substack">/,
    "the pinned row is a view button, never the active one",
  );
  assert.match(
    pinned,
    /<img class="selector-thumb" data-src="assets\/app-icons\/ico\/newspaper\.ico" alt="" \/>/,
    "the Substack row uses the same newspaper icon as the Socials entry",
  );
  assert.match(pinned, /<span class="selector-title">Substack<\/span>/);
  assert.match(pinned, /<span class="selector-desc">Latest publications\.<\/span>/);
  assert.equal((list.match(/selector-item--pinned/g) || []).length, 1, "only one pinned row");

  const views = selectorViews(writing);
  assert.deepEqual(views.slice(0, 2), ["writing-substack", "writing-structural-bioinformatics"]);
  assert.match(
    writing,
    /class="selector-item is-active" type="button" data-view="writing-structural-bioinformatics"/,
  );
  assert.equal((writing.match(/class="selector-item[^"]*is-active"/g) || []).length, 1);
  assert.match(
    writing,
    /<div class="viewer-content" data-view="writing-structural-bioinformatics">/,
  );

  const substack = panel(writing, "writing-substack");
  assert.match(writing, /<div class="viewer-content is-hidden" data-view="writing-substack">/);
  assert.match(
    substack,
    /class="pinned-view-logo"\s+data-src="assets\/app-icons\/ico\/newspaper\.ico"\s+width="64"\s+height="64"\s+alt=""/,
  );
  assert.match(substack, /<h3>Substack<\/h3>/);
  assert.match(substack, /<p>Read my latest publications on Substack!<\/p>/);
  const links = Array.from(substack.matchAll(/<a\b([^>]*)>\s*([^<]*?)\s*<\/a>/g));
  assert.deepEqual(
    links.map(([, , label]) => label),
    ["Open Substack", "Subscribe"],
  );
  assert.match(
    links[0][1],
    /class="button-link button-link--gold-glow"/,
    "Open Substack glows gold",
  );
  assert.match(links[0][1], /href="https:\/\/rohins\.substack\.com\/"/);
  assert.match(links[1][1], /class="button-link"/);
  assert.match(links[1][1], /href="https:\/\/rohins\.substack\.com\/subscribe"/);
  for (const [, attributes] of links) {
    assert.match(attributes, /target="_blank"/);
    assert.match(attributes, /rel="noopener noreferrer"/);
  }
});

test("the new carousels list figures that exist, and their markup shows the first figure", async () => {
  const [gallery, home] = await Promise.all([
    read("scripts/home/features/gallery.js"),
    read("home.html"),
  ]);
  for (const [name, folder, count, imageId] of [
    ["cyanoProjectFigures", "assets/projects/cyano-gene-visualizer/", 3, "cyano-project-image"],
    ["kitCreativeFigures", "assets/creative-work/win98-site-kit/", 2, "kit-creative-image"],
  ]) {
    const start = gallery.indexOf(`const ${name} = Object.freeze([`);
    assert.notEqual(start, -1, `Missing ${name}`);
    const block = gallery.slice(start, gallery.indexOf("]);", start));
    const sources = [...block.matchAll(/src: "([^"]+)"/g)].map((match) => match[1]);
    assert.equal(sources.length, count);
    for (const source of sources) {
      assert.ok(source.startsWith(folder), source);
      assert.ok(await exists(source), `${source} exists`);
    }
    assert.equal((block.match(/title: "/g) || []).length, count);
    assert.equal((block.match(/description:/g) || []).length, count);
    const image = home.match(new RegExp(`id="${imageId}"\\s+data-src="([^"]+)"`))?.[1];
    assert.equal(image, sources[0], `${imageId} starts on the first figure`);
    assert.match(
      home,
      new RegExp(`id="${imageId.replace("-image", "-counter")}"[^>]*>1 of ${count}<`),
    );
  }
  assert.match(gallery, /bindGalleryNavigation\(\s*cyanoProjectPrev,/);
  assert.match(gallery, /bindGalleryNavigation\(\s*kitCreativePrev,/);
  assert.match(gallery, /element: cyanoProjectImage,/);
  assert.match(gallery, /element: kitCreativeImage,/);
});
