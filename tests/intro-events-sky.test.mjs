import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** A page script with its path, so stack traces and coverage name the file. */
const read = (path) => {
  const url = new URL(`../${path}`, import.meta.url);
  return { code: fs.readFileSync(url, "utf8"), filename: url.pathname };
};
const MODULES = {
  "sky-paint": read("scripts/home/intro-events/sky-paint.js"),
  "sky-fx": read("scripts/home/intro-events/sky-fx.js"),
  "sky-terminal": read("scripts/home/intro-events/sky-terminal.js"),
};
const SKY = read("scripts/home/intro-events/sky.js");
const ICON_MANIFEST = read("scripts/home/app-icon-manifest.js");
const SYSTEM_ALERTS = read("scripts/home/system-alerts.js");

// --- A small DOM: enough for the sky helpers, with every call observable. ---

const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

class FakeText {
  constructor(text) {
    this.textContent = String(text);
  }
}

class FakeContext2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.calls = [];
    this.fillStyle = "#000000";
    this.globalAlpha = 1;
    this.imageSmoothingEnabled = true;
  }
  fillRect(...args) {
    this.calls.push(["fillRect", this.fillStyle, ...args]);
  }
  clearRect(...args) {
    this.calls.push(["clearRect", ...args]);
  }
  drawImage(...args) {
    this.calls.push(["drawImage", ...args]);
  }
  createImageData(width, height) {
    return { data: new Uint8ClampedArray(width * height * 4), width, height };
  }
  putImageData(image) {
    this.calls.push(["putImageData"]);
    this.image = image;
  }
  /** An opaque square inset by four pixels: what an icon's outline is drawn from. */
  getImageData(_x, _y, width, height) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < width * height; index += 1) {
      const col = index % width;
      const row = Math.floor(index / width);
      if (col >= 4 && col < width - 4 && row >= 4 && row < height - 4) data[index * 4 + 3] = 255;
    }
    return { data };
  }
  createPattern() {
    return { pattern: true };
  }
  count(name) {
    return this.calls.filter(([call]) => call === name).length;
  }
}

function matchesCompound(element, compound) {
  let rest = compound;
  const not = /:not\(([^)]+)\)/g;
  for (const [, inner] of rest.matchAll(not)) if (matchesCompound(element, inner)) return false;
  rest = rest.replace(not, "");
  const tag = /^[a-z]+/.exec(rest)?.[0];
  if (tag && element.tagName.toLowerCase() !== tag) return false;
  for (const [, name] of rest.matchAll(/\.([\w-]+)/g))
    if (!element.classList.contains(name)) return false;
  for (const [, name] of rest.matchAll(/\[([\w-]+)\]/g))
    if (!element.hasAttribute(name)) return false;
  return true;
}

class FakeElement extends EventTarget {
  constructor(tag, doc) {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.className = "";
    this.rect = null;
    this.animations = [];
    const style = {};
    Object.defineProperties(style, {
      setProperty: { value: (key, value) => (style[key] = value) },
      removeProperty: { value: (key) => delete style[key] },
      getPropertyValue: { value: (key) => style[key] ?? "" },
    });
    this.style = style;
  }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    const write = (list) => {
      this.className = list.join(" ");
    };
    return {
      contains: (name) => names().includes(name),
      add: (...add) => write([...new Set([...names(), ...add])]),
      remove: (...drop) => write(names().filter((name) => !drop.includes(name))),
    };
  }
  get children() {
    return this.childNodes.filter((node) => node instanceof FakeElement);
  }
  get childElementCount() {
    return this.children.length;
  }
  get firstElementChild() {
    return this.children[0] ?? null;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node === this.ownerDocument.documentElement;
  }
  get textContent() {
    return this.childNodes.map((node) => node.textContent).join("");
  }
  set textContent(value) {
    for (const node of this.childNodes) node.parentNode = null;
    this.childNodes = [];
    if (String(value) !== "") this.append(new FakeText(value));
  }
  adopt(node) {
    const child = typeof node === "string" ? new FakeText(node) : node;
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    return child;
  }
  append(...nodes) {
    for (const node of nodes) {
      const child = this.adopt(node);
      this.childNodes = [...this.childNodes, child];
    }
  }
  prepend(...nodes) {
    const children = nodes.map((node) => this.adopt(node));
    this.childNodes = [...children, ...this.childNodes];
  }
  removeChild(node) {
    this.childNodes = this.childNodes.filter((child) => child !== node);
    node.parentNode = null;
  }
  remove() {
    this.parentNode?.removeChild(this);
  }
  replaceChildren(...nodes) {
    this.textContent = "";
    this.append(...nodes);
  }
  setAttribute(name, value) {
    if (name.startsWith("data-")) this.dataset[camel(name.slice(5))] = String(value);
    else if (name === "id") this.id = String(value);
    else this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    if (name.startsWith("data-")) return this.dataset[camel(name.slice(5))] ?? null;
    if (name === "id") return this.id ?? null;
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name) {
    if (name === "src") return Boolean(this.src);
    return this.getAttribute(name) !== null;
  }
  removeAttribute(name) {
    if (name.startsWith("data-")) delete this.dataset[camel(name.slice(5))];
    else if (name === "id") delete this.id;
    else this.attributes.delete(name);
  }
  matches(selector) {
    return selector.split(",").some((part) => matchesCompound(this, part.trim()));
  }
  closest(selector) {
    let node = this;
    while (node instanceof FakeElement) {
      if (node.matches(selector)) return node;
      node = node.parentNode;
    }
    return null;
  }
  descendants() {
    return this.children.flatMap((child) => [child, ...child.descendants()]);
  }
  querySelectorAll(selector) {
    return this.descendants().filter((node) => node.matches(selector));
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  cloneNode(deep) {
    const copy = new FakeElement(this.tagName.toLowerCase(), this.ownerDocument);
    copy.className = this.className;
    copy.dataset = { ...this.dataset };
    copy.attributes = new Map(this.attributes);
    if (this.id) copy.id = this.id;
    if (this.src) copy.src = this.src;
    copy.rect = this.rect;
    if (deep)
      copy.append(
        ...this.childNodes.map((node) => node.cloneNode?.(true) ?? new FakeText(node.textContent)),
      );
    return copy;
  }
  getBoundingClientRect() {
    return this.rect ?? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  animate(frames, options) {
    const animation = { frames, options, cancel() {} };
    this.animations.push(animation);
    return animation;
  }
  getContext() {
    this.context ??= new FakeContext2D(this);
    return this.context;
  }
  click() {
    this.dispatchEvent(new Event("click"));
  }
  setPointerCapture() {}
}

const box = (left, top, width, height) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

/** A page, a window and a scene clock for one test. */
function createWorld({ width = 640, height = 400, bundled = false, imageFails = [] } = {}) {
  const doc = {};
  const create = (tag) => new FakeElement(tag, doc);
  doc.documentElement = create("html");
  doc.head = create("head");
  doc.body = create("body");
  doc.documentElement.append(doc.head, doc.body);
  doc.createElement = (tag) => (tag === "img" ? new FakeImage() : create(tag));
  doc.createTextNode = (text) => new FakeText(text);
  doc.getElementById = (id) =>
    doc.documentElement.descendants().find((node) => node.id === id) ?? null;
  doc.querySelector = (selector) => doc.documentElement.querySelector(selector);
  doc.querySelectorAll = (selector) => doc.documentElement.querySelectorAll(selector);

  // One clock for frames and waits: each turn of the event loop is a 16 ms frame.
  let now = 0;
  const frames = new Map();
  const timers = new Set();
  let frameId = 0;
  let ticking = false;
  const tick = () => {
    if (!frames.size && !timers.size) {
      ticking = false;
      return;
    }
    now += 16;
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback(now);
    for (const timer of [...timers]) {
      if (timer.at > now) continue;
      timers.delete(timer);
      timer.fn();
    }
    setImmediate(tick);
  };
  const pump = () => {
    if (ticking) return;
    ticking = true;
    setImmediate(tick);
  };
  class FakeImage extends FakeElement {
    constructor() {
      super("img", doc);
      this.complete = false;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
    }
    set src(value) {
      this.source = value;
      if (!this.onload && !this.onerror) return;
      setImmediate(() => {
        if (imageFails.includes(value)) this.onerror?.();
        else {
          this.complete = true;
          this.naturalWidth = 32;
          this.naturalHeight = 32;
          this.onload?.();
        }
      });
    }
    get src() {
      return this.source;
    }
  }

  const world = {
    doc,
    create,
    defs: new Map(),
    loads: [],
    fetches: [],
    responses: new Map(),
    advance: (ms) => {
      now += ms;
    },
    after: (ms, fn) => {
      const timer = { at: now + ms, fn };
      timers.add(timer);
      pump();
      return timer;
    },
    cancel: (timer) => timers.delete(timer),
    get now() {
      return now;
    },
  };
  const window = {
    innerWidth: width,
    innerHeight: height,
    location: { protocol: "http:", origin: "http://site.test", href: "http://site.test/home.html" },
    introEventsBundled: bundled,
    requestAnimationFrame: (callback) => {
      frameId += 1;
      frames.set(frameId, callback);
      pump();
      return frameId;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    getComputedStyle: () => ({
      backgroundImage: 'url("wallpaper.jpg")',
      backgroundSize: "cover",
      backgroundPosition: "50% 50%",
      backgroundRepeat: "no-repeat",
    }),
    IntroEvents: {
      define: (id, run, module) => {
        assert.equal(module, "sky");
        world.defs.set(id, run);
      },
      load: async (name) => {
        world.loads.push(name);
        if (name === "items") {
          throw new Error("Withdrawn event requested items");
        }
        if (!world[`ran-${name}`]) {
          world[`ran-${name}`] = true;
          world.run(MODULES[name]);
        }
      },
    },
  };
  window.window = window;
  Object.assign(window, {
    document: doc,
    performance: { now: () => now },
    Image: FakeImage,
    URL,
    TextEncoder,
    AbortController,
    console: { ...console, warn: (...args) => world.warnings.push(args) },
    fetch: async (url, options) => {
      world.fetches.push(url);
      options?.signal?.throwIfAborted();
      const response = world.responses.get(url);
      if (response instanceof Error) throw response;
      return response ?? { ok: false, status: 404, text: async () => "" };
    },
    setTimeout,
    clearTimeout,
  });
  world.warnings = [];
  const context = vm.createContext(window);
  world.window = window;
  world.context = context;
  world.run = (script) => vm.runInContext(script.code, context, { filename: script.filename });
  return world;
}

function addWindow(world, rect, { hidden = false } = {}) {
  const win = world.create("div");
  win.className = `window${hidden ? " is-hidden" : ""}`;
  win.rect = rect;
  world.doc.body.append(win);
  return win;
}

/** The scene context the registry hands an event: waits and animations on the world clock. */
function createScene(world, { reduced = false } = {}) {
  const control = new AbortController();
  const cleanups = [];
  let ended = false;
  const settle = (ms) =>
    new Promise((resolve, reject) => {
      control.signal.throwIfAborted();
      const timer = world.after(ms, resolve);
      control.signal.addEventListener(
        "abort",
        () => {
          world.cancel(timer);
          reject(control.signal.reason);
        },
        { once: true },
      );
    });
  const animations = [];
  const flashes = [];
  const shakes = [];
  const guests = [];
  const ctx = {
    signal: control.signal,
    reduced,
    detail: {},
    waits: [],
    animations,
    flashes,
    shakes,
    guests,
    fx: {
      flash: (options) => {
        flashes.push(options);
        return reduced ? null : { options };
      },
      shake: (options) => {
        shakes.push(options);
        return reduced ? null : { options };
      },
    },
    own: (animation) => animation,
    guest: (where) => {
      control.signal.throwIfAborted();
      guests.push(where);
      return where;
    },
    wait: (ms) => {
      ctx.waits.push(ms);
      return settle(ms);
    },
    animate: (element, frames, ms, options = {}) => {
      animations.push({ element, frames, ms, options });
      return settle(ms);
    },
    add: (element, parent = world.doc.body) => {
      control.signal.throwIfAborted();
      parent.append(element);
      cleanups.push(() => element.remove());
      return element;
    },
    clean: (fn) => {
      if (ended) fn();
      else cleanups.push(fn);
    },
    finish: () => {
      ended = true;
      for (const fn of cleanups.reverse()) fn();
    },
  };
  return { ctx, control };
}

function loadSky(world) {
  world.run(SKY);
  return world.defs;
}

async function loadKit(world) {
  for (const name of Object.keys(MODULES)) await world.window.IntroEvents.load(name);
  return {
    paint: world.window.IntroSkyPaint,
    fx: world.window.IntroSkyFx,
    terminal: world.window.IntroSkyTerminal,
  };
}

/** Plays `id` to its end, then runs the scene's cleanup as the registry does. */
async function play(world, id, options = {}) {
  const { ctx, control } = createScene(world, options);
  try {
    return { result: await world.defs.get(id)(ctx), ctx, control };
  } finally {
    ctx.finish();
  }
}

/** Plays `id`, aborts it once `when()` holds, and reports how it ended. */
async function playAndStop(world, id, when, options = {}) {
  const { ctx, control } = createScene(world, options);
  const run = world.defs
    .get(id)(ctx)
    .then(
      () => "finished",
      (error) => (control.signal.aborted ? "aborted" : Promise.reject(error)),
    );
  for (let turn = 0; turn < 5000 && !when(); turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(when(), "the stop point was reached");
  control.abort(new DOMException("Stopped", "AbortError"));
  ctx.finish();
  const outcome = await run;
  // A turn of the event loop, so a rejection nobody handled is reported here.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { outcome, ctx };
}

/** Copies a value out of the page's realm so strict deep equality compares content only. */
const plain = (value) => JSON.parse(JSON.stringify(value));

const leftovers = (world) =>
  world.doc.body
    .descendants()
    .filter((node) => node.dataset.part || node.className.includes("intro-terminal"));

// --- sky-paint ---------------------------------------------------------------

test("the seeded generator repeats and stays in range", async () => {
  const world = createWorld();
  const { paint } = await loadKit(world);
  const a = paint.createRandom(7);
  const b = paint.createRandom(7);
  const values = Array.from({ length: 20 }, () => a.next());
  assert.deepEqual(
    values,
    Array.from({ length: 20 }, () => b.next()),
  );
  assert.ok(values.every((value) => value >= 0 && value < 1));
  const between = paint.createRandom(3).between(5, 6);
  assert.ok(between >= 5 && between < 6);
  assert.equal(paint.clamp(5, 0, 2), 2);
  assert.equal(paint.ramp(0, 10, 5), 0.5);
  assert.equal(paint.lerp(2, 4, 0.5), 3);
});

test("the comet flies its arc at an even speed, tops it and leaves an empty sky", async () => {
  const world = createWorld();
  const { paint } = await loadKit(world);
  const points = [
    [1.08, 0.3],
    [0.52, -0.06],
    [-0.1, 0.26],
  ];
  const path = paint.createCometPath({
    width: 640,
    height: 400,
    px: 3,
    left: -100,
    top: 0,
    points,
  });
  assert.ok(path.span > 200);
  assert.ok(Math.abs(path.tail - path.span * 0.24) < 1e-6);
  assert.ok(path.apexAt > 0.3 && path.apexAt < 0.5, `apex at ${path.apexAt}`);
  assert.equal(path.headAt(-1), 0);
  assert.equal(path.headAt(2), path.span + path.tail);
  const start = path.along(0);
  const end = path.along(path.span);
  assert.ok(start.x > end.x, "flies right to left");
  assert.ok(Math.abs(Math.hypot(start.dx, start.dy) - 1) < 1e-6);
  const apex = path.along(path.apexAt * (path.span + path.tail));
  assert.ok(apex.y < start.y && apex.y < end.y, "over the top");

  const surface = paint.createPixelSurface({ cols: 300, rows: 60, px: 3 });
  assert.equal(surface.canvas.style.width, "900px");
  assert.equal(surface.canvas.getAttribute("aria-hidden"), "true");
  paint.paintComet(surface, path, path.apexAt);
  const lit = surface.pixels.filter(Boolean).length;
  assert.ok(lit > 60, `${lit} pixels lit at the apex`);
  paint.paintComet(surface, path, 0.5 * (path.span / (path.span + path.tail)) + 0.01);
  assert.ok(surface.pixels.some(Boolean));
  paint.paintComet(surface, path, 1);
  assert.equal(surface.pixels.filter(Boolean).length, 0, "nothing is left at the end");
  assert.equal(surface.canvas.context.count("putImageData"), 3);
});

test("shooting stars keep to the upper open sky and mirror when the left has no room", async () => {
  const world = createWorld();
  const { paint } = await loadKit(world);
  const view = { width: 1280, height: 800 };
  const showers = [
    { at: 0, count: 2 },
    { at: 900, count: 1, near: true },
  ];
  const streaks = paint.planStreaks(view, paint.createRandom(11), showers);
  assert.equal(streaks.length, 3);
  for (const streak of streaks) {
    const endX = streak.x + streak.dx * streak.speed * streak.burn;
    const endY = streak.y + streak.dy * streak.speed * streak.burn;
    assert.ok(endY <= 0.55 * 800 + 1 && endX >= 0.04 * 1280 - 1 && endX <= 0.96 * 1280 + 1);
    assert.ok(streak.dy > 0, "falls");
    assert.ok(streak.length <= streak.speed * streak.burn);
  }
  assert.equal(streaks[2].big, true);
  assert.ok(streaks[1].start > streaks[0].start, "staggered");
  // A window over everything left of x = 900: streaks kindle in open sky and
  // burn there for a stretch before they may cross behind it; the ones that
  // start too near it fly the mirrored way instead.
  const shortest = 0.09 * 1280;
  const open = Array.from({ length: 20 }, (_, seed) =>
    paint.planStreaks(view, paint.createRandom(seed), showers, (x) => x < 900),
  ).flat();
  assert.ok(open.length > 0);
  for (const streak of open) {
    assert.ok(streak.x >= 900 && streak.x + streak.dx * shortest * 0.5 >= 900);
  }
  assert.ok(
    open.some((streak) => streak.dx > 0),
    "some streaks mirror",
  );
  assert.ok(
    open.some((streak) => streak.dx < 0),
    "the rest keep the shower's heading",
  );
  assert.ok(
    open.some((streak) => streak.x + streak.dx * streak.speed * streak.burn < 900),
    "some cross behind the window",
  );
  // A sky entirely behind windows plans nothing.
  assert.equal(paint.planStreaks(view, paint.createRandom(4), showers, () => true).length, 0);
  const end = paint.streaksEnd(streaks);
  assert.ok(end > streaks[2].start);
  assert.equal(paint.streaksEnd([]), 0);
});

test("a streak draws its head and thinning train, then closes up", async () => {
  const world = createWorld();
  const { paint } = await loadKit(world);
  const surface = paint.createSurface({ width: 400, height: 200, px: 4 });
  assert.equal(surface.canvas.style.left, "0px");
  const streak = {
    x: 300,
    y: 20,
    dx: -0.8,
    dy: 0.6,
    speed: 0.6,
    length: 80,
    burn: 300,
    start: 100,
    big: true,
  };
  const draws = (now) => {
    surface.ctx.calls = [];
    paint.drawStreaks(surface.ctx, [streak], now, 4);
    return surface.ctx.calls.filter(([call]) => call === "fillRect");
  };
  assert.equal(draws(50).length, 0, "not yet kindled");
  const early = draws(150);
  assert.ok(early.length > 2);
  assert.equal(early.at(-1)[1], "#ffffff", "white head");
  const kindled = draws(250);
  assert.equal(kindled.at(-1)[4], 2, "a near streak's head grows once kindled");
  const spent = draws(100 + 300 + 50);
  assert.ok(spent.length > 0 && spent.every(([, color]) => color !== "#ffffff"), "burnt out");
  assert.equal(draws(100 + 300 + 80 / 0.6 + 1).length, 0, "closed up");
  surface.clear();
  assert.equal(surface.ctx.calls.at(-1)[0], "clearRect");
});

test("the frame clock runs to its length, stops on abort and surfaces errors", async () => {
  const world = createWorld();
  const { fx } = await loadKit(world);
  const { ctx, control } = createScene(world);
  const seen = [];
  await fx.frames(ctx, 100, (elapsed, delta) => seen.push([elapsed, delta]));
  assert.equal(seen.at(-1)[0], 100);
  assert.ok(seen.length >= 7);
  await assert.rejects(
    fx.frames(ctx, 100, () => {
      throw new Error("paint failed");
    }),
    /paint failed/,
  );
  const stopped = fx.frames(ctx, 10_000, () => {});
  control.abort(new DOMException("Stopped", "AbortError"));
  await assert.rejects(stopped, { name: "AbortError" });
  assert.throws(() => fx.frames(ctx, 10, () => {}), { name: "AbortError" });
});

test("C29 arcs a comet behind everything and removes it", async () => {
  const world = createWorld();
  const defs = loadSky(world);
  assert.deepEqual([...defs.keys()].sort(), ["C29", "C31", "C42"]);
  world.doc.body.append(world.create("div"));
  let canvas;
  const { ctx } = createScene(world);
  const run = defs.get("C29")(ctx);
  for (let turn = 0; turn < 50 && !canvas; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    canvas =
      world.doc.body.firstChild?.dataset?.part === "Distant comet"
        ? world.doc.body.firstChild
        : null;
  }
  assert.ok(canvas, "the comet is the first thing in the page, behind the desktop");
  assert.equal(canvas.style.left, `${-Math.round(640 * 0.16)}px`);
  await run;
  ctx.finish();
  assert.ok(canvas.context.count("putImageData") > 100);
  assert.equal(world.now >= 7500, true);
  assert.equal(leftovers(world).length, 0);
  assert.deepEqual(world.loads.slice(0, 2), ["sky-paint", "sky-fx"]);
});

test("C29 on a phone is quicker, and calm it fades in place", async () => {
  const phone = createWorld({ width: 375, height: 812 });
  loadSky(phone);
  await play(phone, "C29");
  assert.ok(phone.now >= 6000 && phone.now < 7000);
  const calm = createWorld();
  loadSky(calm);
  const { ctx } = await play(calm, "C29", { reduced: true });
  assert.deepEqual(plain(ctx.animations[0].frames.map((frame) => frame.opacity)), [0, 0.9, 0.9, 0]);
  assert.equal(ctx.animations[0].element.style.opacity, "0", "stays hidden until removed");
});

test("C29 stopped mid-flight leaves nothing behind", async () => {
  const world = createWorld();
  loadSky(world);
  const { outcome } = await playAndStop(world, "C29", () => world.now > 2000);
  assert.equal(outcome, "aborted");
  assert.equal(leftovers(world).length, 0);
});

function addAlerts(world, { busy = false, refuse = false } = {}) {
  world.run(ICON_MANIFEST);
  world.run(SYSTEM_ALERTS);
  const win = world.create("div");
  const prompts = {
    debugSystemAlertWindow: win,
    visible: busy,
    session: 0,
    shown: [],
    closed: 0,
    isDebugSystemAlertVisible: () => prompts.visible,
    getDebugSystemAlertSession: () => prompts.session,
    showDebugSystemAlert: (alert) => {
      prompts.shown.push(alert);
      if (refuse) return false;
      setImmediate(() => {
        prompts.visible = true;
        prompts.session += 1;
        win.dataset.alertId = alert.id;
      });
      return true;
    },
    closeDebugSystemAlert: () => {
      prompts.closed += 1;
      prompts.visible = false;
    },
  };
  world.window.homeEventPrompts = prompts;
  return prompts;
}

function addRuntime(world) {
  world.run({ code: "Math.random = () => 0.75;", filename: "terminal-random-fixture.js" });
  const runtime = {
    shows: [],
    closes: 0,
    bindManagedRandomEventWindowAnimation: (win, { onClose }) => {
      win.onCloseHook = onClose;
    },
    showManagedRandomEventWindow: (win, options) => {
      runtime.shows.push([win, options.isVisible()]);
      setImmediate(() => {
        win.classList.remove("is-hidden");
        win.setAttribute("aria-hidden", "false");
      });
      return true;
    },
    closeManagedRandomEventWindow: (win) => {
      runtime.closes += 1;
      win.setAttribute("aria-hidden", "true");
      setImmediate(() => win.onCloseHook());
      return true;
    },
  };
  const moves = [];
  world.window.homeEventRuntime = runtime;
  world.window.homeWindows = {
    setWindowTitleBarClampedPosition: (_win, left, top) => moves.push([left, top]),
  };
  return { runtime, moves };
}

test("C29 opens the wish only after the comet and waits for OK; Stop clears it", async () => {
  for (const reduced of [false, true]) {
    const world = createWorld();
    loadSky(world);
    const prompts = addAlerts(world);
    const { ctx } = createScene(world, { reduced });
    const run = world.defs.get("C29")(ctx);
    for (let turn = 0; turn < 5000 && !prompts.visible; turn += 1) await new Promise(setImmediate);
    assert.ok(prompts.visible);
    assert.ok(world.now >= (reduced ? 3200 : 7500));
    assert.equal(world.doc.body.querySelector("canvas"), null);
    assert.equal(prompts.shown[0].body, "Make a wish!");
    assert.equal(prompts.shown[0].buttons[0].label, "OK");
    prompts.visible = false;
    assert.equal(await run, "");
    ctx.finish();
    assert.equal(prompts.closed, 0);
  }
  const world = createWorld();
  loadSky(world);
  const prompts = addAlerts(world);
  const { outcome } = await playAndStop(world, "C29", () => prompts.visible);
  assert.equal(outcome, "aborted");
  assert.equal(prompts.closed, 1);
});

test("C29 leaves other alerts alone and reports unavailable prompts", async () => {
  for (const options of [{ busy: true }, { refuse: true }]) {
    const world = createWorld();
    loadSky(world);
    const prompts = addAlerts(world, options);
    const result = await play(world, "C29", { reduced: true });
    assert.match(result.result, /alert/);
    assert.equal(prompts.closed, 0);
  }
});

test("C31 keeps shooting stars without opening any alert, including reduced motion and covered sky", async () => {
  for (const reduced of [false, true]) {
    const world = createWorld();
    loadSky(world);
    addWindow(world, box(0, 0, 640, 400));
    const prompts = addAlerts(world);
    const { ctx } = await play(world, "C31", { reduced });
    assert.equal(prompts.shown.length, 0);
    assert.equal(leftovers(world).length, 0);
    if (reduced)
      assert.deepEqual(plain(ctx.animations[0].frames.map((frame) => frame.opacity)), [0, 1, 1, 0]);
  }
});

const installSources = (world, terminal) => {
  world.window.introTerminalSources = {};
  for (const program of terminal.PROGRAMS)
    world.window.introTerminalSources[program.path] = read(program.path).code;
};

// The final source row is the terminal's final visible output.
const hasFinalLine = (screen, source) =>
  Number(screen.children.at(-1)?.dataset.sourceLine) === source.trimEnd().split("\n").length;

test("C42 chooses 1, 2 or 3 distinct programs in drawn order without replacement", async () => {
  const { terminal } = await loadKit(createWorld());
  for (const [draws, expected] of [
    [[0, 0], ["file"]],
    [
      [0.4, 0.99, 0],
      ["stats", "file"],
    ],
    [
      [0.99, 0.5, 0.99, 0],
      ["inspect", "stats", "file"],
    ],
  ]) {
    let index = 0;
    assert.deepEqual(
      plain(terminal.choosePrograms(() => draws[index++]).map((p) => p.id)),
      expected,
    );
  }
});

test("C42 reads exact current files from only allowlisted same-origin URLs, and bundled text offline", async () => {
  const world = createWorld();
  const { terminal } = await loadKit(world);
  const { ctx, control } = createScene(world);
  for (const program of terminal.PROGRAMS) {
    const text = read(program.path).code;
    const url = `http://site.test/${program.path}`;
    world.responses.set(url, { ok: true, text: async () => text });
    assert.equal((await terminal.readSource(ctx, program)).text, text);
  }
  assert.equal(world.fetches.length, 3);
  installSources(world, terminal);
  world.window.location.protocol = "file:";
  for (const program of terminal.PROGRAMS)
    assert.equal((await terminal.readSource(ctx, program)).text, read(program.path).code);
  assert.equal(world.fetches.length, 3);
  delete world.window.introTerminalSources;
  world.run(SKY);
  world.run(ICON_MANIFEST);
  world.run(SYSTEM_ALERTS);
  assert.match((await terminal.readSource(ctx, terminal.PROGRAMS[0])).text, /distantComet/);
  assert.equal(
    (await terminal.readSource(ctx, terminal.PROGRAMS[1])).text,
    world.window.rohinSystemAlerts.normalizeDefinitions.toString(),
  );
  control.abort(new Error("stopped"));
  await assert.rejects(terminal.readSource(ctx, terminal.PROGRAMS[0]), /stopped/);
  ctx.finish();
});

test("three C42 windows open at visible offsets, stream distinct real programs and finish independently", async () => {
  for (const reduced of [false, true]) {
    const world = createWorld({ width: 375, height: 812, bundled: true });
    loadSky(world);
    const { terminal } = await loadKit(world);
    installSources(world, terminal);
    const { runtime } = addRuntime(world);
    const show = runtime.showManagedRandomEventWindow;
    const opened = [];
    const finished = new Map();
    const closed = new Map();
    const close = runtime.closeManagedRandomEventWindow;
    runtime.closeManagedRandomEventWindow = (win) => {
      closed.set(win.dataset.program, world.now);
      return close(win);
    };
    runtime.showManagedRandomEventWindow = (win, options) => {
      opened.push({ win, at: world.now });
      const screen = win.querySelector(".intro-terminal-screen");
      const append = screen.append.bind(screen);
      screen.append = (...nodes) => {
        append(...nodes);
        if (hasFinalLine(screen, world.window.introTerminalSources[win.dataset.sourcePath]))
          finished.set(win.dataset.program, world.now);
      };
      options.position();
      return show(win, options);
    };
    const programs = [...terminal.PROGRAMS].reverse();
    world.window.IntroSkyTerminal = { ...terminal, choosePrograms: () => programs };
    await play(world, "C42", { reduced });
    assert.equal(opened.length, 3);
    assert.ok(opened[1].at - opened[0].at >= 1000);
    assert.ok(opened[2].at - opened[1].at >= 1000);
    assert.deepEqual(
      opened.map(({ win }) => win.dataset.program),
      ["stats", "inspect", "file"],
    );
    for (const { win } of opened) {
      const screen = win.querySelector(".intro-terminal-screen");
      assert.equal(win.inert, true);
      assert.equal(win.getAttribute("role"), "presentation");
      assert.equal(screen.hasAttribute("tabindex"), false);
      assert.notEqual(screen.tabIndex, 0);
      assert.equal(win.querySelector("button"), null);
      assert.ok(screen.querySelectorAll(".source-row").length > 0);
      assert.equal(win.querySelector(".intro-terminal-status"), null);
      assert.doesNotMatch(
        win.textContent,
        /Simulated · read only|Streaming source…|Reading source…|\[Finished/,
      );
      assert.equal(win.dataset.reduced, String(reduced));
      const hold = closed.get(win.dataset.program) - finished.get(win.dataset.program);
      // The harness advances its timers in 16 ms frames.
      assert.ok(
        hold >= 2000 && hold <= 2016,
        `${win.dataset.program}: independent two-second hold`,
      );
    }
    assert.equal(new Set(finished.values()).size, 3, "programs finish at distinct times");
    assert.equal(runtime.closes, 3);
    assert.equal(leftovers(world).length, 0);
  }
});

test("C42 ignores clicks, title-bar drags and Escape while code continues to scroll", async () => {
  const world = createWorld({ bundled: true });
  const { terminal } = await loadKit(world);
  installSources(world, terminal);
  const { runtime, moves } = addRuntime(world);
  const { ctx } = createScene(world);
  const run = terminal.runProgram(ctx, terminal.PROGRAMS[0], 0, 1);
  let win;
  for (let turn = 0; turn < 500 && !win?.querySelector(".source-row"); turn += 1) {
    await new Promise(setImmediate);
    win = runtime.shows[0]?.[0];
  }
  const screen = win.querySelector(".intro-terminal-screen");
  const bar = win.querySelector(".title-bar");
  const placed = moves.length;
  bar.dispatchEvent(new Event("pointerdown"));
  bar.dispatchEvent(new Event("pointermove"));
  bar.dispatchEvent(new Event("pointerup"));
  win.click();
  win.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  assert.equal(runtime.closes, 0);
  assert.equal(moves.length, placed);
  await run;
  assert.ok(hasFinalLine(screen, world.window.introTerminalSources[win.dataset.sourcePath]));
  assert.equal(runtime.closes, 1);
  ctx.finish();
});

test("Stop cancels C42 pending offsets, source fetch and open windows", async () => {
  for (const after of [0, 1400]) {
    const world = createWorld({ bundled: true });
    loadSky(world);
    const { terminal } = await loadKit(world);
    installSources(world, terminal);
    addRuntime(world);
    world.window.IntroSkyTerminal = { ...terminal, choosePrograms: () => [...terminal.PROGRAMS] };
    const { outcome } = await playAndStop(world, "C42", () => world.now > after);
    assert.equal(outcome, "aborted");
    assert.equal(leftovers(world).length, 0);
  }
});

test("C42 source rows preserve source text safely and programs have distinct output", async () => {
  const { terminal } = await loadKit(createWorld());
  const text = 'const html = "<script>"; // 123';
  const row = terminal.sourceRow(text);
  assert.equal(row.textContent, text);
  assert.ok(row.querySelector(".is-keyword"));
  assert.ok(row.querySelector(".is-string"));
  assert.ok(row.querySelector(".is-comment"));
  const source = {
    text: "const x = 2;\nfunction normalizeDefinitions() {}",
    origin: "repository file",
  };
  const outputs = terminal.PROGRAMS.map((p) => JSON.stringify(terminal.outputRows(p, source)));
  assert.equal(new Set(outputs).size, 3);
  assert.deepEqual(
    plain(terminal.PROGRAMS.map((program) => terminal.outputRows(program, source)[0].text)),
    [
      "$ cat -n scripts/home/intro-events/sky.js",
      "$ rg -n 'normalizeDefinitions' scripts/home/system-alerts.js; cat -n scripts/home/system-alerts.js",
      "$ wc -l -c scripts/home/core/static-noise.js && cat -n scripts/home/core/static-noise.js",
    ],
  );
});

test("C42 Stop aborts a pending source request", async () => {
  const world = createWorld();
  const { terminal } = await loadKit(world);
  addRuntime(world);
  let requestSignal;
  world.window.fetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      requestSignal = signal;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  const { ctx, control } = createScene(world);
  const run = terminal.runProgram(ctx, terminal.PROGRAMS[0], 0, 1);
  for (let turn = 0; turn < 100 && !requestSignal; turn += 1) await new Promise(setImmediate);
  assert.ok(requestSignal);
  control.abort(new Error("stopped"));
  await assert.rejects(run, /stopped/);
  ctx.finish();
  assert.ok(requestSignal.aborted);
  assert.equal(leftovers(world).length, 0);
});

test("C42 placement keeps each title in view on phone, tablet and desktop", async () => {
  for (const width of [375, 768, 1280]) {
    const world = createWorld({ width, height: 812 });
    const { terminal } = await loadKit(world);
    const { moves } = addRuntime(world);
    for (let index = 0; index < 3; index += 1) terminal.place(world.create("div"), index, 3);
    assert.equal(new Set(moves.map(([, y]) => y)).size, 3);
    for (const [x, y] of moves) {
      assert.ok(x >= 8 && x < width - 100);
      assert.ok(y >= 0 && y < 812 - 100);
    }
  }
});

test("C42 source failure uses labeled loaded excerpts and never invents code", async () => {
  const world = createWorld();
  const { terminal } = await loadKit(world);
  const { ctx } = createScene(world);
  const result = await terminal.readSource(ctx, terminal.PROGRAMS[2]);
  assert.equal(result.origin, "loaded function excerpt");
  assert.equal(result.text, "");
  assert.match(terminal.outputRows(terminal.PROGRAMS[2], result).at(-1).text, /unavailable/);
  world.window.homeStaticNoise = { drawStatic: () => "actual loaded function" };
  assert.equal(
    (await terminal.readSource(ctx, terminal.PROGRAMS[2])).text,
    world.window.homeStaticNoise.drawStatic.toString(),
  );
  await assert.rejects(
    terminal.readSource(ctx, { path: "https://other.test/source.js" }),
    /allowlisted/,
  );
  ctx.finish();
});

test("C29 cancels a pending cold prompt", async () => {
  const world = createWorld();
  loadSky(world);
  const prompts = addAlerts(world);
  prompts.showDebugSystemAlert = (alert) => {
    prompts.shown.push(alert);
    return true;
  };
  const { outcome } = await playAndStop(world, "C29", () => prompts.shown.length > 0, {
    reduced: true,
  });
  assert.equal(outcome, "aborted");
  assert.equal(prompts.closed, 1);
});

test("C42 opens exactly one or two chosen windows in order with the same offset contract", async () => {
  for (const count of [1, 2]) {
    const world = createWorld({ bundled: true });
    loadSky(world);
    const { terminal } = await loadKit(world);
    installSources(world, terminal);
    const { runtime } = addRuntime(world);
    const chosen = [...terminal.PROGRAMS].reverse().slice(0, count);
    world.window.IntroSkyTerminal = { ...terminal, choosePrograms: () => chosen };
    const opened = [];
    const show = runtime.showManagedRandomEventWindow;
    runtime.showManagedRandomEventWindow = (win, options) => {
      opened.push(world.now);
      return show(win, options);
    };
    await play(world, "C42", { reduced: true });
    assert.equal(runtime.shows.length, count);
    assert.deepEqual(
      runtime.shows.map(([win]) => win.dataset.program),
      chosen.map((p) => p.id),
    );
    if (count === 2) assert.ok(opened[1] - opened[0] >= 1000);
    assert.equal(runtime.closes, count);
  }
});

test("C42 follows each new output batch through the final source line", async () => {
  const world = createWorld();
  const { terminal } = await loadKit(world);
  const view = terminal.buildWindow();
  let top = 0;
  let writes = 0;
  Object.defineProperties(view.screen, {
    clientHeight: { value: 60 },
    scrollHeight: { get: () => view.screen.children.length * 20 },
    scrollTop: {
      get: () => top,
      set: (value) => {
        top = Math.max(0, Math.min(value, view.screen.scrollHeight - 60));
        writes += 1;
      },
    },
  });
  let burst = 0;
  const ctx = {
    reduced: false,
    wait: async () => {
      if (hasFinalLine(view.screen, source.text)) return;
      if (view.screen.scrollHeight <= 80) return;
      burst += 1;
      assert.equal(top, view.screen.scrollHeight - 60);
      assert.ok(writes >= burst);
      top = 0; // A layout or viewport change may shift the previous scroll position.
    },
  };
  const source = {
    text: Array.from({ length: 24 }, (_, index) => `const row${index} = ${index};`).join("\n"),
    origin: "repository file",
  };
  await terminal.stream(ctx, view, terminal.PROGRAMS[0], source, () => true);
  assert.ok(burst >= 3);
  assert.equal(top, view.screen.scrollHeight - 60, "final source line follows too");
  assert.deepEqual(
    view.screen.querySelectorAll(".source-row").map((row) => Number(row.dataset.sourceLine)),
    Array.from({ length: 24 }, (_, index) => index + 1),
  );
});

test("C42 reduced motion advances readable pages without smooth movement", async () => {
  const world = createWorld();
  const { terminal } = await loadKit(world);
  const view = terminal.buildWindow();
  let writes = 0;
  Object.defineProperties(view.screen, {
    clientHeight: { value: 60 },
    scrollHeight: { get: () => view.screen.children.length * 20 },
    scrollTop: {
      get: () => Math.max(0, view.screen.scrollHeight - 60),
      set: () => {
        writes += 1;
      },
    },
  });
  const waits = [];
  await terminal.stream(
    {
      reduced: true,
      wait: async (ms) => {
        waits.push(ms);
      },
    },
    view,
    terminal.PROGRAMS[0],
    { text: "one\ntwo\nthree\nfour\nfive\nsix\n", origin: "repository file" },
    () => true,
  );
  assert.ok(writes >= 2, "pages advance by discrete scroll writes");
  assert.ok(waits.includes(900), "pages remain readable before advancing");
  assert.ok(!waits.includes(55), "no rapid output cadence");
  assert.equal(view.screen.querySelectorAll(".source-row").length, 6);
});

test("C42 wc counts newline characters and source numbering has no trailing phantom row", async () => {
  const { terminal } = await loadKit(createWorld());
  for (const [text, newlines, rowCount] of [
    ["one\ntwo\n", 2, 2],
    ["one\ntwo", 1, 2],
    ["one", 0, 1],
    ["\n\n", 2, 2],
  ]) {
    const rows = terminal.outputRows(terminal.PROGRAMS[2], { text, origin: "repository file" });
    assert.equal(
      rows[2].text,
      `${newlines} lines · ${new TextEncoder().encode(text).length} bytes`,
    );
    const sourceRows = rows.filter((row) => row.number);
    assert.equal(sourceRows.length, rowCount);
    assert.deepEqual(
      plain(sourceRows.map((row) => row.number)),
      Array.from({ length: rowCount }, (_, index) => index + 1),
    );
    assert.equal(
      sourceRows.map((row) => row.text).join("\n") + (text.endsWith("\n") ? "\n" : ""),
      text,
    );
  }
});

test("C42 top-left placement keeps complete windows in the stage for 1/2/3 phone and desktop windows", async () => {
  for (const [width, height] of [
    [375, 812],
    [1280, 800],
  ]) {
    for (const count of [1, 2, 3]) {
      const world = createWorld({ width, height });
      const { terminal } = await loadKit(world);
      world.window.homeWindows = {
        setWindowTitleBarClampedPosition: (win, left, top) => {
          win.style.left = `${left}px`;
          win.style.top = `${top}px`;
        },
      };
      for (let index = 0; index < count; index += 1) {
        const view = terminal.buildWindow(terminal.PROGRAMS[index], index);
        // The inherited random-event centering must be cancelled before the
        // position helper supplies viewport top-left coordinates.
        assert.equal(view.win.style.translate, "0 0");
        terminal.place(view.win, index, count);
        const left = Number.parseFloat(view.win.style.left);
        const top = Number.parseFloat(view.win.style.top);
        const winWidth = Math.min(540, width - 16);
        const winHeight = Math.min(1.7 * (Math.min(180, height * 0.36) + 59), height - 64);
        assert.equal(Number.parseFloat(view.screen.style.height) + 80, winHeight);
        assert.ok(
          left >= 0 && left + winWidth <= width,
          `${width}px stage: window ${index} horizontal bounds`,
        );
        assert.ok(
          top >= 0 && top + winHeight <= height - 56,
          `${width}px stage: window ${index} vertical bounds above taskbar`,
        );
      }
    }
  }
});

test("C42 actual files and loaded fallbacks overflow every viewport with genuine numbered code", async () => {
  for (const fallback of [false, true]) {
    for (const [width, height] of [
      [375, 812],
      [768, 1024],
      [1280, 800],
      [1440, 900],
    ]) {
      const world = createWorld({ width, height, bundled: true });
      loadSky(world);
      const { terminal } = await loadKit(world);
      if (fallback) {
        world.run(ICON_MANIFEST);
        world.run(SYSTEM_ALERTS);
        world.window.homeUtil = {
          clampNumber: (value, min, max) => Math.min(max, Math.max(min, value)),
        };
        world.run(read("scripts/home/core/static-noise.js"));
      } else installSources(world, terminal);
      const { ctx } = createScene(world);
      for (const program of terminal.PROGRAMS) {
        const source = await terminal.readSource(ctx, program);
        const expected = source.text.trimEnd().split("\n");
        const rows = terminal.outputRows(program, source);
        const code = rows.filter((row) => row.number);
        assert.deepEqual(plain(code.map((row) => row.text)), expected);
        assert.ok(
          code.length * Math.max(17.4, 362 / (rows.length / 2)) > 362,
          `${program.id} ${fallback}: genuine code overflows`,
        );
        const view = terminal.buildWindow(program);
        let top = 0;
        let scrolls = 0;
        Object.defineProperties(view.screen, {
          clientHeight: { value: 362 },
          scrollHeight: {
            get: () =>
              view.screen.children.length *
              (Number.parseFloat(view.screen.style.lineHeight) || 17.4),
          },
          scrollTop: {
            get: () => top,
            set: (value) => {
              const next = Math.max(
                0,
                Math.min(value, view.screen.scrollHeight - view.screen.clientHeight),
              );
              if (next > top) scrolls += 1;
              top = next;
            },
          },
        });
        let elapsed = 0;
        let finishedAt;
        await terminal.stream(
          {
            reduced: false,
            wait: async (ms) => {
              if (hasFinalLine(view.screen, source.text) && finishedAt === undefined)
                finishedAt = elapsed;
              elapsed += ms;
            },
          },
          view,
          program,
          source,
          () => true,
        );
        assert.ok(scrolls >= 5, `${program.id} ${fallback}: repeatedly scrolls actual output`);
        assert.ok(
          Math.abs(elapsed - finishedAt - 2000) < 0.001,
          "hold starts at this stream's last scroll",
        );
        assert.ok(hasFinalLine(view.screen, source.text));
        assert.equal(view.screen.children.length, rows.length, "no appended status message");
        if (fallback) assert.equal(rows[0].text, `$ ${program.excerptCommand}`);
        if (fallback && program.id === "stats")
          assert.equal(rows[2].number, 1, "the function expression prints only its source");
        const calmView = terminal.buildWindow(program);
        const waits = [];
        await terminal.stream(
          { reduced: true, wait: async (ms) => waits.push(ms) },
          calmView,
          program,
          source,
          () => true,
        );
        const advances = waits.filter((ms) => ms === 900).length;
        assert.ok(advances >= 3 && advances <= 5, "reduced motion finishes within 4.5 seconds");
        assert.equal(calmView.screen.querySelectorAll(".source-row").length, expected.length);
      }
      ctx.finish();
    }
  }
});

test("C42 cancellation stops advancing code and completion holds promptly in either motion mode", async () => {
  for (const reduced of [false, true]) {
    for (const duringHold of [false, true]) {
      const { terminal } = await loadKit(createWorld());
      const view = terminal.buildWindow();
      let open = true;
      let waits = 0;
      let countAtClose;
      await terminal.stream(
        {
          reduced,
          wait: async () => {
            waits += 1;
            if (hasFinalLine(view.screen, SKY.code) === duringHold) {
              open = false;
              countAtClose = view.screen.children.length;
            }
          },
        },
        view,
        terminal.PROGRAMS[0],
        { text: SKY.code, origin: "repository file" },
        () => open,
      );
      assert.equal(view.screen.children.length, countAtClose);
      assert.ok(waits > 0);
      assert.equal(hasFinalLine(view.screen, SKY.code), duringHold);
    }
  }
});

test("C42 offset endpoints interrupt output or hold from the genuine final scroll", async () => {
  for (const reduced of [false, true]) {
    const { terminal } = await loadKit(createWorld());
    const durations = [];
    for (const offset of [0, -1000, -500, 1250, 3000]) {
      const view = terminal.buildWindow();
      let elapsed = 0;
      let finishedAt;
      await terminal.stream(
        {
          reduced,
          wait: async (ms) => {
            if (hasFinalLine(view.screen, SKY.code) && finishedAt === undefined)
              finishedAt = elapsed;
            elapsed += ms;
          },
        },
        view,
        terminal.PROGRAMS[0],
        { text: SKY.code, origin: "repository file" },
        () => true,
        offset,
      );
      durations.push(elapsed);
      if (offset < 0) {
        assert.equal(finishedAt, undefined);
        assert.ok(
          view.screen.querySelectorAll(".source-row").length < SKY.code.split("\n").length - 1,
        );
      } else if (offset > 0) assert.ok(Math.abs(elapsed - finishedAt - offset) < 0.001);
      assert.ok(Math.abs(elapsed - durations[0] - offset) < 0.001);
    }
  }
});

test("C42 independently draws close offsets and waits for Home exit completion despite duplicate animation callbacks", async () => {
  const world = createWorld({ bundled: true });
  const { terminal } = await loadKit(world);
  installSources(world, terminal);
  const { runtime } = addRuntime(world);
  world.run({
    code: "var draws = [0, 0.5, 0.999999]; Math.random = () => draws.shift();",
    filename: "offset-draws.js",
  });
  const pending = [];
  runtime.closeManagedRandomEventWindow = (win) => {
    pending.push(win);
    win.setAttribute("aria-hidden", "true");
    return true;
  };
  // Home's exit ends each window here. The scene also arms a recovery timer in
  // real time at each close, and three closes can take longer than it to
  // arrive on a busy machine, so the timers are held and only counted.
  const recoveries = [];
  world.window.setTimeout = (_callback, delay) => {
    recoveries.push(delay);
    return 0;
  };
  const { ctx } = createScene(world);
  let settled = false;
  const run = Promise.all(terminal.PROGRAMS.map((p, i) => terminal.runProgram(ctx, p, i, 3))).then(
    () => {
      settled = true;
    },
  );
  for (let turn = 0; turn < 2000 && pending.length < 3; turn += 1) await new Promise(setImmediate);
  assert.equal(pending.length, 3);
  assert.equal(settled, false);
  const interrupted = pending.filter(
    (win) =>
      !hasFinalLine(
        win.querySelector(".intro-terminal-screen"),
        world.window.introTerminalSources[win.dataset.sourcePath],
      ),
  );
  assert.equal(interrupted.length, 1);
  for (const win of pending) {
    assert.ok(win.isConnected, "exit animation keeps its node");
    win.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    win.onCloseHook();
    win.onCloseHook();
  }
  await run;
  assert.equal(pending.length, 3, "duplicate callbacks never restart exit");
  assert.equal(recoveries.length, 3, "each close arms one recovery");
  assert.equal(leftovers(world).length, 0);
  ctx.finish();
});

test("C42 Stop removes a closing window immediately; missing animationend cannot hang", async () => {
  for (const stop of [false, true]) {
    const world = createWorld({ bundled: true });
    const { terminal } = await loadKit(world);
    installSources(world, terminal);
    const { runtime } = addRuntime(world);
    let win;
    runtime.closeManagedRandomEventWindow = (node) => {
      win = node;
      return true;
    };
    const { ctx, control } = createScene(world);
    const run = terminal.runProgram(ctx, terminal.PROGRAMS[0], 0, 1);
    for (let turn = 0; turn < 2000 && !win; turn += 1) await new Promise(setImmediate);
    assert.ok(win?.isConnected);
    if (stop) {
      control.abort(new Error("stopped"));
      assert.equal(win.isConnected, false);
      await assert.rejects(run, /stopped/);
    } else await run;
    assert.equal(win.isConnected, false);
    ctx.finish();
  }
});

test("C42 Stop settles a source load that ignores abort and discards its late result", async () => {
  const world = createWorld();
  const { terminal } = await loadKit(world);
  addRuntime(world);
  let respond;
  world.window.fetch = () =>
    new Promise((resolve) => {
      respond = resolve;
    });
  const { ctx, control } = createScene(world);
  const run = terminal.runProgram(ctx, terminal.PROGRAMS[0], 0, 1);
  for (let turn = 0; turn < 100 && !respond; turn += 1) await new Promise(setImmediate);
  const win = world.doc.body.querySelector(".intro-terminal");
  control.abort(new Error("stopped"));
  await assert.rejects(run, /stopped/);
  respond({ ok: true, text: async () => SKY.code });
  await new Promise(setImmediate);
  assert.equal(win.querySelectorAll(".source-row").length, 0);
  assert.equal(leftovers(world).length, 0);
  ctx.finish();
});

test("C42 scales the measured 239px whole box by 1.7 and caps short viewports above the taskbar", async () => {
  for (const [width, height] of [
    [375, 812],
    [768, 1024],
    [1280, 800],
    [375, 320],
    [718, 452],
  ]) {
    const world = createWorld({ width, height });
    const { terminal } = await loadKit(world);
    const { moves } = addRuntime(world);
    const view = terminal.buildWindow();
    const screenHeight = Math.min(180, height * 0.36);
    const oldHeight = screenHeight + 59;
    // The title and borders now occupy 34px; all remaining space is source output.
    view.win.rect = box(0, 0, Math.min(540, width - 16), screenHeight + 34);
    view.screen.rect = box(0, 0, Math.min(540, width - 16), screenHeight);
    terminal.place(view.win, 2, 3);
    const wholeHeight = Number.parseFloat(view.screen.style.height) + 34;
    assert.ok(Math.abs(wholeHeight - Math.min(oldHeight * 1.7, height - 64)) < 0.001);
    assert.ok(moves[0][1] + wholeHeight <= height - 56);
    view.win.style.left = "20px";
    view.win.style.top = "64px";
    terminal.place(view.win, 2, 3, true);
    assert.deepEqual(moves.at(-1), [
      Math.min(20, width - Math.min(540, width - 16)),
      Math.min(64, height - wholeHeight - 56),
    ]);
  }
});

test("C42 exit recovery respects the computed Home animation duration and delay", async () => {
  const world = createWorld({ bundled: true });
  const { terminal } = await loadKit(world);
  installSources(world, terminal);
  const { runtime } = addRuntime(world);
  runtime.closeManagedRandomEventWindow = () => true;
  world.window.getComputedStyle = () => ({
    animationDuration: "0.4s, 100ms",
    animationDelay: "100ms",
  });
  const delays = [];
  world.window.setTimeout = (callback, delay) => {
    delays.push(delay);
    return setTimeout(callback, 0);
  };
  const { ctx } = createScene(world);
  await terminal.runProgram(ctx, terminal.PROGRAMS[0], 0, 1);
  assert.deepEqual(delays, [600]);
  assert.equal(leftovers(world).length, 0);
  ctx.finish();
});
