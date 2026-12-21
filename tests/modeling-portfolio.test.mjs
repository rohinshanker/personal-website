import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { loadModelingPortfolio } from "../scripts/build-modeling-markup.mjs";
import { readHomeScript, readHomeScriptText } from "./helpers/home-scripts.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const isFile = async (path) => {
  try {
    return (await stat(new URL(path, root))).isFile();
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
};

const DATA_PATH = "scripts/home/modeling-portfolio.js";
const loadPortfolio = async () => loadModelingPortfolio(await read(DATA_PATH));

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };
const decodeEntities = (value) =>
  value.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);

/** The Home Modeling window's selector rows, in document order. */
const homeSelectorRows = (home) =>
  Array.from(
    home.matchAll(
      /data-view="(modeling-[^"]+)">\s*<img class="selector-thumb" data-src="([^"]+)" alt="" \/>\s*<span>\s*<span class="selector-title">([^<]+)<\/span>\s*<span class="selector-desc">([^<]+)<\/span>/g,
    ),
    ([, id, icon, title, date]) => ({ id, icon, title: decodeEntities(title), date }),
  );

/** The Home Modeling viewer panels keyed by view id. */
const homeViewerPanels = (home) => {
  const modelingWindow = home.slice(
    home.indexOf('data-app-window="modeling"'),
    home.indexOf('data-app-window="mec-pdf"'),
  );
  const panels = {};
  for (const [, id, body] of modelingWindow.matchAll(
    /<div class="viewer-content(?: is-hidden)?" data-view="(modeling-[^"]+)">([\s\S]*?)<\/div>\s*(?=<div class="viewer-content|<\/div>)/g,
  )) {
    panels[id] = {
      heading: decodeEntities(body.match(/<h3>([^<]+)<\/h3>/)?.[1] ?? ""),
      date: body.match(/<p class="project-view-subtitle">([^<]+)<\/p>/)?.[1] ?? "",
      credits: Array.from(body.matchAll(/<p>([^<]+)<\/p>/g), ([, line]) => decodeEntities(line)),
    };
  }
  return panels;
};

/** Checks every shoot's identity, files, and optional links and credits against the disk. */
const assertShootsComplete = async (portfolio) => {
  const ids = portfolio.shoots.map((shoot) => shoot.id);
  assert.equal(new Set(ids).size, ids.length, "shoot ids are unique");
  for (const shoot of portfolio.shoots) {
    assert.match(shoot.id, /^modeling-[a-z0-9-]+$/);
    assert.ok(shoot.title.trim().length, `${shoot.id} needs a title`);
    assert.match(shoot.date, /^[A-Z][a-z]+ \d{4}$/, `${shoot.id} date reads "Month YYYY"`);
    assert.ok(await isFile(shoot.icon), `${shoot.id} icon ${shoot.icon} must exist`);
    assert.ok(
      (await stat(new URL(`${shoot.folder}/`, root))).isDirectory(),
      `${shoot.id} folder ${shoot.folder} must exist even before its photos are listed`,
    );
    for (const filename of shoot.files) {
      assert.ok(
        await isFile(`${shoot.folder}/${filename}`),
        `${shoot.folder}/${filename} must exist`,
      );
    }
    assert.equal(new Set(shoot.files).size, shoot.files.length, `${shoot.id} files are unique`);
    for (const field of ["links", "credits"]) {
      assert.ok(
        shoot[field] === undefined || Array.isArray(shoot[field]),
        `${shoot.id} ${field} is an optional list`,
      );
    }
    for (const link of shoot.links ?? []) {
      assert.match(link.href, /^https:\/\//, `${shoot.id} link ${link.label} uses https`);
      assert.ok(link.label.trim().length, `${shoot.id} links carry labels`);
      assert.ok(link.type in portfolio.linkIcons, `${shoot.id} link type ${link.type} has an icon`);
    }
    for (const line of shoot.credits ?? []) {
      assert.ok(line.trim().length, `${shoot.id} credits have no blank lines`);
    }
  }
};

/** Parses Home independently of the generator and compares it with the shared data. */
const assertHomeMatchesPortfolio = (portfolio, home) => {
  const rows = homeSelectorRows(home);
  const panels = homeViewerPanels(home);
  const published = portfolio.shoots.filter((shoot) => shoot.files.length > 0);

  assert.deepEqual(
    rows.map((row) => row.id),
    published.map((shoot) => shoot.id),
    "selector order matches the published shared order",
  );
  for (const shoot of portfolio.shoots) {
    if (!shoot.files.length) {
      assert.ok(!panels[shoot.id], `${shoot.id} is unpublished and must have no Home panel`);
      continue;
    }
    const row = rows.find((candidate) => candidate.id === shoot.id);
    assert.equal(row.title, shoot.title, `${shoot.id} selector title`);
    assert.equal(row.date, shoot.date, `${shoot.id} selector date`);
    assert.equal(row.icon, shoot.icon, `${shoot.id} selector icon`);
    const panel = panels[shoot.id];
    assert.ok(panel, `${shoot.id} has a viewer panel`);
    assert.equal(panel.heading, shoot.title, `${shoot.id} viewer heading`);
    assert.equal(panel.date, shoot.date, `${shoot.id} viewer date`);
    assert.deepEqual(panel.credits, shoot.credits ?? [], `${shoot.id} viewer credits`);
  }
};

test("the shared modeling data is complete and every referenced file exists", async () => {
  const portfolio = await loadPortfolio();

  assert.equal(portfolio.title, "Rohin Shanker Modeling Portfolio");
  assert.equal(portfolio.instagram.handle, "@rrohinss");
  assert.equal(portfolio.instagram.href, "https://www.instagram.com/rrohinss/");
  assert.deepEqual(Object.keys(portfolio.dropbox).sort(), ["digitals", "highlights"]);
  for (const href of Object.values(portfolio.dropbox)) {
    assert.match(href, /^(?:https:\/\/\S+)?$/, "Dropbox links are empty or https URLs");
  }
  assert.deepEqual(portfolio.measurements, [
    { label: "Height", inches: 74, feetInches: true },
    { label: "Weight", pounds: 135 },
    { label: "Shoe", regional: { us: "US 11", eu: "EU 45" } },
    { label: "Chest/Bust", inches: 33.5 },
    { label: "Waist", inches: 26.6 },
    { label: "Pant Waist", inches: 28.2 },
    { label: "Hips", inches: 34 },
    { label: "Inseam", inches: 32 },
    { label: "Suit", regional: { us: "US 38R", eu: "EU 48" } },
    { label: "Collar", inches: 15.5 },
    { label: "Sleeve", regional: { us: '32/33"', eu: "81/84 cm" } },
  ]);
  for (const item of portfolio.measurements) {
    const sources = ["inches", "pounds", "regional"].filter((key) => key in item);
    assert.deepEqual(sources.length, 1, `${item.label} has exactly one source value`);
  }
  for (const icon of Object.values(portfolio.linkIcons)) {
    assert.ok(await isFile(icon), `${icon} must exist`);
  }

  assert.equal(portfolio.shoots.length, 25);
  // The three New Haven Fashion Week shoots lead, each under its own logo.
  assert.deepEqual(
    portfolio.shoots.slice(0, 3).map(({ id, title, date, icon, folder, files }) => ({
      id,
      title,
      date,
      icon,
      folder,
      count: files.length,
    })),
    [
      {
        id: "modeling-nhfw-threads-by-tea",
        title: "Threads by Tea at NHFW",
        date: "October 2026",
        icon: "assets/modeling-icons/threads-by-tea-logo.png",
        folder: "assets/modeling/nhfw-threads-by-tea-oct2026",
        count: 10,
      },
      {
        id: "modeling-nhfw-luxury-leather-and-fur",
        title: "Luxury Leather and Fur at NHFW",
        date: "October 2026",
        icon: "assets/modeling-icons/luxury-leather-and-fur-logo.jpg",
        folder: "assets/modeling/nhfw-luxury-leather-and-fur-oct2026",
        count: 11,
      },
      {
        id: "modeling-nhfw-runway-shows",
        title: "Runway Shows at NHFW",
        date: "October 2026",
        icon: "assets/modeling-icons/nhfw-logo.png",
        folder: "assets/modeling/nhfw-runway-shows-oct2026",
        count: 11,
      },
    ],
  );
  assert.deepEqual(portfolio.shoots.slice(3, 5), [
    {
      id: "modeling-digitals-miffy-sep2026",
      title: "Digitals",
      date: "September 2026",
      icon: "assets/app-icons/ico/camera.ico",
      folder: "assets/modeling/digitals-miffy-sep2026",
      files: ["1.jpg", "2.jpg", "3.jpg", "4.jpg", "5.jpg", "6.jpg", "7.jpg"],
      links: [
        {
          type: "camera",
          label: "Miffy Wang Instagram",
          href: "https://www.instagram.com/photography_miffy/",
          title: "Photographer Instagram",
        },
      ],
      credits: ["Talent: Rohin Shanker", "Photographer: Miffy Wang"],
    },
    {
      id: "modeling-digitals-kehinde-sep2026",
      title: "Digitals",
      date: "September 2026",
      icon: "assets/app-icons/ico/camera.ico",
      folder: "assets/modeling/digitals-kehinde-sep2026",
      files: [
        "1.jpg",
        "2.jpg",
        "3.jpg",
        "4.jpg",
        "5.jpg",
        "6.jpg",
        "7.jpg",
        "8.jpg",
        "9.jpg",
        "10.jpg",
      ],
      links: [
        {
          type: "camera",
          label: "Kehinde Sowemimo Instagram",
          href: "https://www.instagram.com/kapturedbykehinde/",
          title: "Photographer Instagram",
        },
      ],
      credits: ["Talent: Rohin Shanker", "Photographer: Kehinde Sowemimo"],
    },
  ]);
  await assertShootsComplete(portfolio);
  assert.equal(portfolio.shoots.filter((shoot) => shoot.autoplay).length, 1);
  assert.equal(portfolio.shoots[5].id, "modeling-stand-still-drop");
});

test("the Home Modeling window matches the shared data in order, titles, dates, and credits", async () => {
  const [portfolio, home] = await Promise.all([loadPortfolio(), read("home.html")]);
  assertHomeMatchesPortfolio(portfolio, home);
});

test("a shoot that omits its optional links and credits passes generation, the check, and parity", async (t) => {
  const copy = await mkdtemp(path.join(tmpdir(), "modeling-optional-"));
  t.after(() => rm(copy, { recursive: true, force: true }));
  await mkdir(path.join(copy, "scripts/home"), { recursive: true });
  await copyFile(
    new URL("scripts/build-modeling-markup.mjs", root),
    path.join(copy, "scripts/build-modeling-markup.mjs"),
  );
  const run = (...args) =>
    promisify(execFile)(process.execPath, ["scripts/build-modeling-markup.mjs", ...args], {
      cwd: copy,
    });

  const [source, home] = await Promise.all([read(DATA_PATH), read("home.html")]);
  const entry = source.indexOf('id: "modeling-garb-garbage-runway",');
  const edited =
    source.slice(0, entry) +
    source
      .slice(entry)
      .replace("    links: brandLinks.garb,\n", "")
      .replace('    credits: ["Talent: Rohin Shanker", "Designer: Nora"],\n', "");
  const portfolio = loadModelingPortfolio(edited);
  const shoot = portfolio.shoots.find(
    (candidate) => candidate.id === "modeling-garb-garbage-runway",
  );
  assert.ok(!("links" in shoot) && !("credits" in shoot), "the probe omits both optional lists");
  await writeFile(path.join(copy, DATA_PATH), edited);
  await writeFile(path.join(copy, "home.html"), home);

  await assertShootsComplete(portfolio);
  assert.throws(
    () => assertHomeMatchesPortfolio(portfolio, home),
    /modeling-garb-garbage-runway viewer credits/,
  );
  await assert.rejects(run("--check"), (error) => error.code === 1);

  await run();
  assert.equal((await run("--check")).stdout, "Home modeling markup is current.\n");
  const generated = await readFile(path.join(copy, "home.html"), "utf8");
  const removed =
    "              <p>Talent: Rohin Shanker</p>\n              <p>Designer: Nora</p>\n";
  assert.equal(home.split(removed).length, 2);
  assert.equal(generated, home.replace(removed, ""), "only the omitted credit lines leave Home");
  assertHomeMatchesPortfolio(portfolio, generated);
});

test("Home derives its modeling galleries from the shared data instead of duplicating it", async () => {
  const [home, main] = await Promise.all([read("home.html"), readHomeScript("gallery")]);

  const dataTag = "scripts/home/modeling-portfolio.js?v=";
  assert.match(
    home,
    /<script src="scripts\/home\/modeling-portfolio\.js\?v=[^"]+" defer><\/script>/,
    "Home loads the shared data",
  );
  assert.ok(
    home.indexOf(dataTag) < home.indexOf("scripts/home/features/gallery.js?v="),
    "the shared data loads before the gallery that reads it",
  );
  assert.match(main, /const modelingPortfolio = window\.rohinModelingPortfolio/);
  assert.match(main, /const modelingLinkIconPaths = modelingPortfolio\.linkIcons/);
  assert.match(main, /modelingPortfolio\.shoots\.map\(\(shoot\) => \[shoot\.id, shoot\.links\]\)/);
  assert.match(
    main,
    /media: shoot\.files\.map\(\(filename\) => `\$\{shoot\.folder\}\/\$\{filename\}`\)/,
  );
  assert.doesNotMatch(main, /const modelingBrandLinks/);
  assert.doesNotMatch(main, /assets\/modeling\/[a-z0-9-]+"\s*,\s*\[/);
});

/** The Home Modeling window's markup, from its root to the next window. */
const homeModelingWindow = (home) =>
  home.slice(home.indexOf('data-app-window="modeling"'), home.indexOf('data-app-window="mec-pdf"'));

test("Home pins an underlined Modeling Portfolio view above the shoots and opens on the newest shoot", async () => {
  const [home, portfolio] = await Promise.all([read("home.html"), loadPortfolio()]);
  const modelingWindow = homeModelingWindow(home);
  const list = modelingWindow.slice(
    modelingWindow.indexOf('<ul class="selector-list">'),
    modelingWindow.indexOf("</ul>"),
  );
  const rows = Array.from(list.matchAll(/<li>([\s\S]*?)<\/li>/g), ([, row]) => row);
  const pinned = rows[0];

  assert.ok(
    list.indexOf(pinned) < list.indexOf("<!-- BEGIN generated modeling selector rows"),
    "the pinned row sits outside the generated block, so regeneration keeps it first",
  );
  assert.match(
    pinned,
    /^\s*<button class="selector-item selector-item--pinned" type="button" data-view="pinned-modeling-portfolio">/,
    "the pinned row is a view button, never the active one",
  );
  assert.match(
    pinned,
    /<img class="selector-thumb" data-src="assets\/app-icons\/ico\/accessibility_window_objs\.ico" alt="" \/>/,
  );
  assert.match(pinned, /<span class="selector-title">Modeling Portfolio<\/span>/);
  assert.match(pinned, /<span class="selector-desc">Full Portfolio<\/span>/);
  assert.equal(
    rows.filter((row) => row.includes("selector-item--pinned")).length,
    1,
    "only one pinned row",
  );

  const viewer = modelingWindow.slice(modelingWindow.indexOf('class="viewer-panel"'));
  const panelStart = viewer.indexOf(
    '<div class="viewer-content is-hidden" data-view="pinned-modeling-portfolio">',
  );
  assert.notEqual(panelStart, -1, "the pinned view has a hidden panel");
  assert.ok(
    panelStart < viewer.indexOf("<!-- BEGIN generated modeling viewer panels"),
    "the pinned panel sits outside the generated block",
  );
  const panel = viewer.slice(
    panelStart,
    viewer.indexOf("<!-- BEGIN generated modeling viewer panels"),
  );
  assert.match(
    panel,
    /class="pinned-view-logo"\s+data-src="assets\/app-icons\/ico\/accessibility_window_objs\.ico"\s+width="64"\s+height="64"\s+alt=""/,
  );
  assert.match(panel, /<h3>Modeling Portfolio<\/h3>/);
  const links = Array.from(panel.matchAll(/<a\b([^>]*)>\s*([^<]*?)\s*<\/a>/g));
  assert.equal(links.length, 1, "one button in the pinned panel");
  const [, attributes, label] = links[0];
  assert.equal(label, "Open in separate tab");
  assert.match(attributes, /class="button-link button-link--gold-glow"/, "the button glows gold");
  assert.match(attributes, /href="\/modeling\/"/);
  assert.match(attributes, /target="_blank"/);
  assert.match(attributes, /rel="noopener noreferrer"/);

  const firstShoot = portfolio.shoots.find((shoot) => shoot.files.length).id;
  assert.match(
    rows[1],
    new RegExp(`class="selector-item is-active" type="button" data-view="${firstShoot}"`),
  );
  assert.equal((modelingWindow.match(/selector-item[^"]*is-active/g) || []).length, 1);
  assert.match(
    modelingWindow,
    new RegExp(`<div class="viewer-content" data-view="${firstShoot}">`),
  );
});

test("pinned selector titles are underlined and pinned panels show a 64px logo", async () => {
  const css = await read("styles/home/portfolio.css");
  assert.match(
    css,
    /\.selector-item--pinned \.selector-title \{\s*text-decoration: underline;\s*\}/,
  );
  assert.match(
    css,
    /\.pinned-view-logo \{[^}]*height: 64px;[^}]*image-rendering: pixelated;[^}]*width: 64px;/,
  );
});

test("Opening Modeling shows no prompt; the first tab skips pinned rows", async () => {
  const [home, windows] = await Promise.all([read("home.html"), readHomeScriptText("windows")]);
  assert.doesNotMatch(home, /modeling-launch/);
  assert.match(home, /class="desktop-icon" data-app="modeling"/);
  assert.match(home, /class="taskbar-icon" data-app="modeling"/);
  assert.doesNotMatch(windows, /modeling-launch|openModelingLaunchPrompt|MODELING_LAUNCH/);
  assert.match(
    windows,
    /const resetWindowToFirstTab = \(win\) => \{[\s\S]*?win\.querySelector\("\.selector-item\[data-view\]:not\(\.selector-item--pinned\)"\)/,
  );
});

test("the Modeling portfolio random event offers a Sure! new-tab link and a Close control", async () => {
  const [home, prompts] = await Promise.all([
    read("home.html"),
    readHomeScriptText("eventPrompts"),
  ]);
  const start = home.indexOf('id="modeling-portfolio-alert-window"');
  assert.notEqual(start, -1, "the event window exists");
  const section = home.slice(home.lastIndexOf("<div", start), home.indexOf("\n    <div", start));

  assert.match(
    section,
    /class="window random-event-window random-alert-window modeling-portfolio-alert-window is-hidden"/,
  );
  assert.doesNotMatch(section, /data-app-window/, "a random event, not an app window");
  assert.match(section, /aria-hidden="true"/);
  assert.match(section, /aria-describedby="modeling-portfolio-alert-message"/);
  assert.match(
    section,
    /<button type="button" aria-label="Close" id="modeling-portfolio-alert-close"><\/button>/,
  );
  assert.match(
    section,
    /data-src="assets\/app-icons\/ico\/accessibility_window_objs\.ico"\s+width="48"\s+height="48"\s+alt=""/,
  );
  assert.match(
    section,
    /id="modeling-portfolio-alert-message">Check out my modeling portfolio!<\/p>/,
  );
  const sure = section.match(/<a\b[^>]*id="modeling-portfolio-alert-sure"[^>]*>([^<]*)<\/a>/);
  assert.ok(sure, "Sure! is a link");
  assert.equal(sure[1], "Sure!");
  assert.match(sure[0], /href="\/modeling\/"/);
  assert.match(sure[0], /target="_blank"/);
  assert.match(sure[0], /rel="noopener noreferrer"/);
  assert.match(sure[0], /class="button-link button-link--gold-glow"/, "Sure! glows gold");
  assert.equal((section.match(/<(?:button|a)\b/g) || []).length, 2, "only Close and Sure!");

  const registration = prompts.slice(prompts.indexOf('id: "modeling-portfolio-alert"'));
  assert.match(
    registration,
    /^id: "modeling-portfolio-alert",\s*preloadTargets: \(\) => \[modelingPortfolioAlertWindow\],\s*kind: RANDOM_EVENT_KIND_INTERACTIVE,/,
  );
  assert.match(
    registration,
    /bindRandomEventButton\(modelingPortfolioAlertClose, closeModelingPortfolioAlert\)/,
  );
  assert.match(
    registration,
    /modelingPortfolioAlertSure\?\.addEventListener\("click", closeModelingPortfolioAlert\)/,
  );
  assert.match(
    registration,
    /bindManagedRandomEventWindowAnimation\(modelingPortfolioAlertWindow\)/,
  );
  assert.match(
    prompts,
    /registerRandomEventWindows\(\(\) => \[[\s\S]*?modelingPortfolioAlertWindow,[\s\S]*?\]\)/,
  );
});

test("the button-link styles live in base.css, which the Admin event preview loads", async () => {
  const [base, portfolio, admin] = await Promise.all([
    read("styles/home/base.css"),
    read("styles/home/portfolio.css"),
    read("scripts/home/admin-controls.js"),
  ]);
  for (const rule of [
    ".button-link {",
    ".button-link--gold-glow {",
    ".button-link--gold-glow::after {",
    ".button-link:active {",
    "@keyframes gold-button-halo {",
  ]) {
    assert.equal(base.split(rule).length - 1, 1, `base.css defines ${rule} once`);
    assert.ok(!portfolio.includes(rule), `portfolio.css does not redefine ${rule}`);
  }
  assert.match(
    admin,
    /const EVENT_PREVIEW_STYLESHEETS = Object\.freeze\(\[[^\]]*"styles\/home\/base\.css\?v=/,
  );
});

test("the /modeling/ route publishes its metadata, shared assets, and blank Dropbox slots", async () => {
  const [html, css, script] = await Promise.all([
    read("modeling/index.html"),
    read("modeling/style.css"),
    read("modeling/script.js"),
  ]);

  assert.match(html, /<html\b[^>]*\blang="en"/);
  assert.match(
    html,
    /<meta\b[^>]*\bname="viewport"[^>]*content="width=device-width, initial-scale=1, viewport-fit=cover"/,
  );
  assert.doesNotMatch(html, /user-scalable=no|maximum-scale/);
  assert.match(html, /<title>Modeling Portfolio \| Rohin Shanker<\/title>/);
  assert.match(
    html,
    /<meta\b[^>]*\bname="description"[^>]*content="[^"]*modeling portfolio[^"]*"/i,
  );
  assert.match(html, /<link rel="canonical" href="https:\/\/rohin\.shanker\.me\/modeling\/" \/>/);
  assert.match(
    html,
    /<meta property="og:url" content="https:\/\/rohin\.shanker\.me\/modeling\/" \/>/,
  );
  assert.match(html, /<meta property="og:title" content="Rohin Shanker Modeling Portfolio" \/>/);
  assert.match(
    html,
    /<meta name="twitter:image" content="https:\/\/rohin\.shanker\.me\/assets\/optimized\/bio-pic-720\.jpg" \/>/,
  );
  assert.match(html, /<meta name="theme-color" content="#c0c0c0" \/>/);
  assert.match(
    html,
    /<link rel="icon" href="\/assets\/favicon-96\.png" type="image\/png" sizes="96x96" \/>/,
  );
  assert.match(
    html,
    /<link rel="apple-touch-icon" href="\/assets\/apple-touch-icon-180\.png" sizes="180x180" \/>/,
  );
  assert.match(html, /href="\.\.\/style\.css\?v=[^"]+"/);
  assert.match(html, /href="style\.css\?v=[^"]+"/);
  assert.match(html, /src="\.\.\/scripts\/home\/modeling-portfolio\.js\?v=[^"]+"/);
  assert.match(html, /<script src="script\.js\?v=[^"]+" defer><\/script>/);
  assert.ok(
    html.indexOf("modeling-portfolio.js") < html.indexOf("script.js?v="),
    "the shared data loads before the route script",
  );
  assert.match(
    html,
    /Tap or click any photo to view it fullscreen\. Press the download button to download the\s+current image from the carousel\./,
  );
  assert.doesNotMatch(html, /newest first/);

  assert.match(
    html,
    /<h1 class="portfolio-title" id="portfolio-title">Rohin Shanker Modeling Portfolio<\/h1>/,
  );
  const titleEnd = html.indexOf("</h1>");
  const measurementsStart = html.indexOf("data-portfolio-measurements");
  const summaryStart = html.indexOf('class="portfolio-summary"');
  assert.ok(
    titleEnd < measurementsStart && measurementsStart < summaryStart,
    "the measurements block sits between the title and the summary",
  );
  assert.match(
    html,
    /aria-label="Measurement units"[\s\S]*?data-unit="us" aria-pressed="true">\s*US\s*<\/button>[\s\S]*?data-unit="eu" aria-pressed="false">\s*EU\s*<\/button>/,
  );
  assert.doesNotMatch(html, /data-unit="(?:in|cm)"/);
  assert.match(
    html,
    /<dl class="portfolio-measurements__list" data-portfolio-measurements-list><\/dl>/,
  );
  assert.match(script, /const INCH_IN_CM = 2\.54;/);
  assert.match(script, /const POUND_IN_KG = 0\.45359237;/);
  assert.match(script, /apply\("us"\);/);
  assert.match(script, /renderMeasurements\(\);/);
  assert.match(css, /\.unit-toggle__button\[aria-pressed="true"\] \{[\s\S]*?border-sunken-outer/);
  assert.match(
    html,
    /data-portfolio-instagram[\s\S]*?href="https:\/\/www\.instagram\.com\/rrohinss\/"[\s\S]*?target="_blank"[\s\S]*?rel="noreferrer"/,
  );
  assert.match(html, /data-portfolio-instagram-handle>@rrohinss</);
  for (const slot of ["highlights", "digitals"]) {
    assert.match(
      html,
      new RegExp(
        `data-portfolio-dropbox="${slot}"[\\s\\S]*?<button[\\s\\S]*?aria-describedby="portfolio-${slot}-note"[\\s\\S]*?disabled[\\s\\S]*?id="portfolio-${slot}-note">Link coming soon</small>`,
      ),
      `${slot} renders as a disabled button with a note`,
    );
  }
  assert.match(html, />Highlights<\/strong>/);
  assert.match(html, />Digitals<\/strong>/);
  assert.match(html, /<nav class="portfolio-nav" aria-label="Shoots">/);
  assert.match(
    html,
    /<main class="portfolio-shoots" id="shoots" data-portfolio-shoots aria-label="Shoots">/,
  );
  assert.match(html, /<noscript>/);
  assert.match(html, /href="\/">Back to Rohin OS<\/a>/);
  assert.doesNotMatch(html, /\bdesktop-icon\b|\btaskbar\b/);

  assert.match(
    css,
    /--portfolio-wallpaper: url\("\.\.\/assets\/optimized\/background-2200\.jpg"\)/,
  );
  assert.match(css, /html\.is-lightbox-open body\.modeling-page \{[\s\S]*?position: fixed/);
  assert.match(css, /\.carousel__strip \{[\s\S]*?scroll-snap-type: x mandatory/);
  assert.match(css, /@media \(min-width: 900px\)[\s\S]*?"gallery date"/);
  assert.doesNotMatch(css, /!important/);

  assert.match(script, /assets\/app-icons\/ico\/download\.ico/);
  assert.match(
    script,
    /link\.setAttribute\("download", downloadName\(shoot, item, index, media\.length\)\)/,
  );
  assert.match(script, /fullscreen\.textContent = "Expand"/);
  assert.match(css, /\.carousel__download,\s*\.lightbox__download \{/);
  assert.match(css, /button\[aria-label\]\.close \{[\s\S]*?background-size: contain/);
  assert.match(script, /createLoadingIndicator, isVideoSource, setLoading: setMediaLoading/);
  assert.match(html, /core\/media\.js\?v=[^"]+" defer/);
  assert.ok(html.indexOf("core/media.js") < html.indexOf('src="script.js'));
  assert.match(script, /new IntersectionObserver\(/);
  assert.match(script, /rootMargin: "0px 50% 0px 50%"/);
  assert.match(script, /classList\.add\("is-lightbox-open"\)/);
  assert.match(script, /window\.scrollTo\(0, lockedScrollY\)/);
  assert.match(script, /setAttribute\("inert", ""\)/);
  assert.doesNotMatch(script, /history\.(?:pushState|replaceState)|location\.(?:hash|href) =/);
  assert.doesNotMatch(script, /\b(?:TODO|FIXME)\b/);
});

test("the release packages the /modeling/ route and the sitemap lists it once", async () => {
  const [workflow, sitemap] = await Promise.all([
    read(".github/workflows/game-stats-worker-release.yml"),
    read("sitemap.xml"),
  ]);

  assert.match(
    workflow,
    /cp -R assets styles video-editor modeling "\$RUNNER_TEMP\/personal-site\/"/,
  );
  assert.equal(sitemap.match(/<loc>https:\/\/rohin\.shanker\.me\/modeling\/<\/loc>/g)?.length, 1);
});
