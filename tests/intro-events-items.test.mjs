import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const source = readFileSync(
  new URL("../scripts/home/intro-events/items.js", import.meta.url),
  "utf8",
);

// --- A small fake DOM: enough layout, style and selector support for items.js.

const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Shorthands expand to longhands, and read as empty unless all are set, as in the CSSOM. */
const SHORTHANDS = {
  margin: ["margin-top", "margin-right", "margin-bottom", "margin-left"],
  transition: [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
  ],
};
const TRANSITION_INITIAL = ["", "0s", "ease", "0s"];

function fakeStyle() {
  const values = new Map();
  const longhands = (name, value) => {
    if (name === "transition") return TRANSITION_INITIAL.map((initial) => initial || value);
    const [top, right = top, bottom = top, left = right] = value.split(/\s+/);
    return [top, right, bottom, left];
  };
  const api = {
    setProperty(name, value, priority = "") {
      const parts = SHORTHANDS[name];
      if (parts) {
        const expanded = value === "" || value === null ? [] : longhands(name, String(value));
        parts.forEach((part, i) => {
          api.setProperty(part, expanded[i] ?? "", priority);
        });
      } else if (value === "" || value === null) values.delete(name);
      else values.set(name, [String(value), priority]);
    },
    getPropertyValue(name) {
      const parts = SHORTHANDS[name];
      if (!parts) return values.get(name)?.[0] ?? "";
      if (!parts.every((part) => values.has(part))) return "";
      return parts.map((part) => values.get(part)[0]).join(" ");
    },
    getPropertyPriority(name) {
      const parts = SHORTHANDS[name];
      return values.get(parts ? parts[0] : name)?.[1] ?? "";
    },
    removeProperty(name) {
      for (const part of SHORTHANDS[name] ?? [name]) values.delete(part);
    },
    get length() {
      return values.size;
    },
    entries: () => Object.fromEntries([...values].map(([k, [v, p]]) => [k, p ? `${v} !${p}` : v])),
  };
  return new Proxy(api, {
    get: (target, key) => (key in target ? target[key] : target.getPropertyValue(kebab(key))),
    set: (target, key, value) => {
      target.setProperty(kebab(key), value);
      return true;
    },
  });
}

/** `.a .b[data-x="y"]`, `[attr]`, comma lists: all items.js asks for. */
function matchesCompound(el, compound) {
  for (const [, cls] of compound.matchAll(/\.([\w-]+)/g))
    if (!el.classList.contains(cls)) return false;
  for (const [, name, value] of compound.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    if (!el.hasAttribute(name)) return false;
    if (value !== undefined && el.getAttribute(name) !== value) return false;
  }
  return true;
}
function matches(el, selector) {
  return selector.split(",").some((alternative) => {
    const parts = alternative.trim().split(/\s+/);
    if (!matchesCompound(el, parts.at(-1))) return false;
    let node = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (node && !matchesCompound(node, parts[i])) node = node.parentElement;
      if (!node) return false;
      node = node.parentElement;
    }
    return true;
  });
}

function setup({ reduced = false, width = 1280, height = 800, icons = 4 } = {}) {
  const frames = new Map();
  const timers = new Map();
  let serial = 0;
  let now = 0;
  const listeners = new Map();
  const animations = [];

  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.style = fakeStyle();
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.dataset = {};
      this.layout = { left: 0, top: 0, width: 0, height: 0 };
      this.shown = true;
      this.overflow = "visible";
      const classes = new Set();
      this.classList = {
        contains: (c) => classes.has(c),
        add: (...names) => {
          for (const name of names) classes.add(name);
        },
        values: () => [...classes],
      };
    }
    cloneNode(deep) {
      const copy = new Element(this.tagName);
      copy.classList.add(...this.classList.values());
      for (const [name, value] of this.attributes) copy.setAttribute(name, value);
      for (const [name, value] of Object.entries(this.style.entries()))
        copy.style.setProperty(name, value);
      if (deep) copy.append(...this.children.map((child) => child.cloneNode(true)));
      return copy;
    }
    getAttributeNames() {
      return [...this.attributes.keys()];
    }
    querySelectorAll(selector) {
      return [...this.walk()].filter((el) => selector === "*" || el.matches(selector));
    }
    get isConnected() {
      let node = this;
      while (node.parentElement) node = node.parentElement;
      return node === document.documentElement;
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name.startsWith("data-")) this.dataset[name.slice(5)] = String(value);
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    hasAttribute(name) {
      return name === "style"
        ? this.style.length > 0 || this.attributes.has(name)
        : this.attributes.has(name);
    }
    removeAttribute(name) {
      this.attributes.delete(name);
    }
    append(...nodes) {
      for (const node of nodes) {
        node.remove();
        node.parentElement = this;
        this.children.push(node);
      }
    }
    before(node) {
      node.remove();
      node.parentElement = this.parentElement;
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 0, node);
      node.layout = { ...this.layout };
    }
    remove() {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
    }
    matches(selector) {
      return matches(this, selector);
    }
    closest(selector) {
      for (let node = this; node; node = node.parentElement)
        if (node.matches(selector)) return node;
      return null;
    }
    get offsetWidth() {
      return this.layout.width || Number.parseFloat(this.style.width) || 0;
    }
    get offsetHeight() {
      return this.layout.height || Number.parseFloat(this.style.height) || 0;
    }
    getBoundingClientRect() {
      const [dx = 0, dy = 0] = this.style.translate
        .split(" ")
        .map((v) => Number.parseFloat(v) || 0);
      const { left, top } = this.layout;
      const w = this.offsetWidth;
      const h = this.offsetHeight;
      return {
        left: left + dx,
        top: top + dy,
        right: left + dx + w,
        bottom: top + dy + h,
        width: w,
        height: h,
      };
    }
    getClientRects() {
      return this.shown ? [this.getBoundingClientRect()] : [];
    }
    checkVisibility() {
      return this.shown;
    }
    animate(keyframes, options) {
      const animation = { keyframes, options, target: this };
      animations.push(animation);
      return animation;
    }
    *walk() {
      for (const child of this.children) {
        yield child;
        yield* child.walk();
      }
    }
  }

  const html = new Element("html");
  const body = new Element("body");
  html.append(body);
  const document = {
    documentElement: Object.assign(html, { clientWidth: width, clientHeight: height }),
    body,
    createElement: (tag) => new Element(tag),
    querySelectorAll: (selector) => [...html.walk()].filter((el) => el.matches(selector)),
    querySelector: (selector) => document.querySelectorAll(selector)[0] ?? null,
  };
  const make = (tag, { classes = [], attrs = {}, layout, parent = body } = {}) => {
    const el = new Element(tag);
    el.classList.add(...classes);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (layout) el.layout = layout;
    parent.append(el);
    return el;
  };
  const desktop = make("div", { classes: ["desktop"] });
  const taskbar = make("div", {
    classes: ["taskbar"],
    layout: { left: 0, top: height - 52, width, height: 52 },
  });
  const strip = make("div", { classes: ["taskbar-apps"], parent: taskbar });
  strip.overflow = "auto";
  const apps = ["about", "windows", "paint", "snake", "sudoku", "solitaire", "minesweeper"];
  const iconList = Array.from({ length: icons }, (_, i) =>
    make("button", {
      classes: ["desktop-icon"],
      attrs: { "data-app": apps[i] },
      layout: { left: 16, top: 16 + i * 76, width: 64, height: 68 },
      parent: desktop,
    }),
  );
  const bed = make("button", {
    classes: ["desktop-icon", "desktop-icon--neko"],
    attrs: { "data-app": "neko" },
    layout: { left: 86, top: 16, width: 64, height: 68 },
    parent: desktop,
  });
  const button = make("button", {
    classes: ["taskbar-icon"],
    attrs: { "data-app": "about" },
    layout: { left: 120, top: height - 46, width: 40, height: 40 },
    parent: strip,
  });

  const window = {
    requestAnimationFrame(callback) {
      frames.set(++serial, callback);
      return serial;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout(callback, delay) {
      timers.set(++serial, { callback, delay });
      return serial;
    },
    clearTimeout: (id) => timers.delete(id),
    getComputedStyle: (el) => ({
      overflowX: el.overflow,
      overflowY: el.overflow,
      margin: "0px",
      translate: el.cssTranslate ?? "none",
      transformOrigin: "32px 34px",
      opacity: el.style.opacity || "1",
      backgroundColor: el.hovered ? "rgba(0, 0, 128, 0.35)" : "rgba(0, 0, 0, 0)",
      outlineWidth: el.hovered ? "1px" : "0px",
      outlineStyle: el.hovered ? "dotted" : "none",
      outlineColor: "rgb(255, 255, 255)",
      outlineOffset: el.hovered ? "2px" : "0px",
    }),
    addEventListener: (type, fn) => listeners.set(fn, type),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  };
  vm.runInNewContext(
    source,
    { window, document, HTMLElement: Element, DOMException },
    { filename: fileURLToPath(new URL("../scripts/home/intro-events/items.js", import.meta.url)) },
  );

  // The scene object the events hand in: its signal, cleanup list and calm flag.
  const control = new AbortController();
  const cleanup = [];
  let finished = false;
  const ctx = {
    signal: control.signal,
    reduced,
    clean: (fn) => (finished ? fn() : cleanup.push(fn)),
    add(element) {
      control.signal.throwIfAborted();
      body.append(element);
      ctx.clean(() => element.remove());
      return element;
    },
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    for (const fn of cleanup.reverse()) fn();
  };
  control.signal.addEventListener("abort", finish);

  /** Runs animation frames `dt` ms apart until `done()` or `limit` frames. */
  async function pump(dt = 16, limit = 2000, done = () => frames.size === 0) {
    for (let i = 0; i < limit && !done(); i += 1) {
      now += dt;
      const due = [...frames];
      frames.clear();
      for (const [, callback] of due) callback(now);
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return {
    api: window.IntroItems,
    items: window.IntroItems(ctx),
    ctx,
    control,
    finish,
    pump,
    frames,
    timers,
    listeners,
    animations,
    document,
    body,
    desktop,
    icons: iconList,
    bed,
    button,
    strip,
    make,
    window,
  };
}

const world = { left: 4, top: 4, right: 1276, ground: 744 };

/** Values from the vm realm as plain host values, so deepEqual compares content. */
const plain = (value) => {
  if (Array.isArray(value)) return Array.from(value, plain);
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value)?.constructor?.name === "Object"
  ) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
};
const same = (actual, expected, message) =>
  assert.deepEqual(plain(actual), plain(expected), message);
/** Dust clouds the library has on the page. */
const clouds = (env) => env.body.children.filter((el) => el.style.zIndex === "1190");
const copies = (env) => env.document.querySelectorAll(".intro-items-aloft");
/** The copy's drawn pose next to the element's, which it must match. */
const looks = (el) => [
  el.style.translate,
  el.style.rotate,
  el.style.scale,
  el.style.opacity || "1",
];
const size = { width: 64, height: 68 };

// --- Physics ------------------------------------------------------------------

test("a seeded random source repeats and shuffles into a permutation", () => {
  const { api } = setup();
  const a = api.random(11);
  const b = api.random(11);
  const draws = Array.from({ length: 5 }, () => a());
  same(
    draws,
    Array.from({ length: 5 }, () => b()),
  );
  assert.ok(draws.every((d) => d >= 0 && d < 1));
  same(api.random(3).shuffle([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);
  assert.ok(api.random(5).between(10, 20) >= 10);
  assert.ok([1, -1].includes(api.random(5).sign()));
  assert.equal(typeof api.random()(), "number");
});

test("angles and extents", () => {
  const { api } = setup();
  same(api.halfExtents(64, 68, 0), { x: 32, y: 34 });
  const turned = api.halfExtents(64, 68, 90);
  assert.ok(Math.abs(turned.x - 34) < 1e-9 && Math.abs(turned.y - 32) < 1e-9);
  assert.equal(api.normalAngle(372), 12);
  assert.equal(api.normalAngle(-180), 180);
  assert.equal(api.normalAngle(-190), 170);
  assert.ok(api.reach(64, 68) > 34);
});

test("a knocked icon falls to the ground, bounces and rests on a face", () => {
  const { api } = setup();
  const preset = api.PRESETS.knock;
  const start = { x: 48, y: 200, vx: 260, vy: -300, a: 0, w: 400 };
  const flight = api.simulate(start, size, world, preset, 10);
  const again = api.simulate(start, size, world, preset, 10);
  same([...flight.path], [...again.path]);
  assert.ok(flight.impacts.length >= 1);
  assert.ok(flight.impacts[0].strength > 0.5);
  assert.equal(flight.rest.rotate % 90, 10);
  const half = api.halfExtents(64, 68, flight.rest.rotate);
  assert.ok(Math.abs(flight.rest.y - (world.ground - half.y)) < 1e-9);
  // Never below the ground line on the way.
  for (let k = 0; k < flight.steps; k += 1) {
    const extent = api.halfExtents(64, 68, flight.path[k * 3 + 2]).y;
    assert.ok(flight.path[k * 3 + 1] <= world.ground - extent + 1e-6);
  }
});

test("walls and the ceiling bounce a blast; a weightless body is laid down after the time limit", () => {
  const { api } = setup();
  const blast = api.PRESETS.blast;
  const flight = api.simulate(
    { x: 640, y: 300, vx: 4000, vy: -3000, a: 0, w: 0 },
    size,
    world,
    blast,
    0,
  );
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  for (let k = 0; k < flight.steps; k += 1) {
    minX = Math.min(minX, flight.path[k * 3]);
    maxX = Math.max(maxX, flight.path[k * 3]);
    minY = Math.min(minY, flight.path[k * 3 + 1]);
  }
  assert.ok(maxX <= world.right - 32 + 1e-6 && minX >= world.left);
  assert.ok(minY >= world.top + 34 - 1e-6);
  const floating = { ...api.PRESETS.knock, gravity: 0 };
  const stuck = api.simulate(
    { x: 640, y: 300, vx: 0, vy: 0, a: 30, w: 0 },
    size,
    world,
    floating,
    0,
  );
  assert.equal(stuck.steps, Math.ceil(6 / api.STEP) + 2);
  same(stuck.rest, { x: 640, y: world.ground - 34, rotate: 0 });
});

test("a taskbar button starting below the ground rises clear before it can land", () => {
  const { api } = setup();
  const preset = api.PRESETS.knock;
  const from = { x: 140, y: 776, rotate: 0 };
  const launch = api.launchFrom({
    from,
    size: { width: 40, height: 40 },
    world,
    preset,
    rng: api.random(1),
    direction: 1,
  });
  assert.ok(-launch.vy > preset.lift[1]);
  const flight = api.simulate(launch, { width: 40, height: 40 }, world, preset, launch.tip);
  assert.ok(flight.path[4] > 744 - 20, "no jump on the first step");
  assert.ok(
    Math.abs(flight.rest.y - (world.ground - api.halfExtents(40, 40, flight.rest.rotate).y)) < 1e-6,
  );
});

test("a planned toss rests exactly at its target, mirrored when the target lies behind", () => {
  const { api } = setup();
  for (const [preset, targetX, direction] of [
    ["knock", 300, 1],
    ["knock", 300, -1],
    ["blast", 900, 1],
    ["drop", 160, 1],
  ]) {
    const numbers = api.PRESETS[preset];
    const launch = api.launchFrom({
      from: { x: 100, y: 400, rotate: 0 },
      size,
      world,
      preset: numbers,
      rng: api.random(4),
      direction,
    });
    const flight = api.plan({ launch, size, world, preset: numbers, targetX });
    assert.equal(flight.rest.x, targetX);
    assert.equal(flight.path[(flight.steps - 1) * 3], targetX);
    assert.equal(Math.sign(flight.launch.vx), 1);
    assert.equal(Math.sign(flight.launch.tip), 1);
    if (numbers.turns !== null) {
      // The intro's somersault: whole turns before the first touch.
      const k = flight.impacts[0].step;
      const angle = flight.path[k * 3 + 2];
      const goal = numbers.turns * 360 + Math.abs(flight.launch.tip);
      assert.ok(Math.abs(angle - goal) < 25, `${preset} lands at ${angle}°`);
    }
  }
});

test("a given spin is kept, and an unreachable target takes the nearest speed", () => {
  const { api } = setup();
  const numbers = api.PRESETS.drop;
  const launch = api.launchFrom({
    from: { x: 100, y: 690, rotate: 0 },
    size,
    world,
    preset: numbers,
    rng: api.random(2),
    direction: 1,
    spin: 90,
    lift: 200,
  });
  assert.equal(launch.vy, -200);
  const flight = api.plan({ launch, size, world, preset: numbers, targetX: 1200 });
  assert.equal(flight.launch.w, 90);
  assert.equal(flight.rest.x, 1200);
  // Nothing rests that far left: the grid speed that comes nearest wins.
  const speed = api.solveSpeed(launch, size, world, numbers, 5, -5000, 0);
  const restX = (vx) => api.simulate({ ...launch, vx }, size, world, numbers, 5).rest.x;
  const grid = Array.from({ length: 21 }, (_, i) => -numbers.reach + (numbers.reach * i) / 10);
  assert.equal(restX(speed), Math.min(...grid.map(restX)));
});

test("free spots avoid boxes on the ground row, stay inside the area and run out", () => {
  const { api } = setup();
  const area = { left: 4, right: 371, ground: 756 };
  assert.equal(api.freeSpot([], area, 42, 200), 200);
  assert.equal(api.freeSpot([], area, 42, 0), 46);
  // Above the row: ignored.
  assert.equal(api.freeSpot([[150, 250, 0, 600]], area, 42, 200), 200);
  const spot = api.freeSpot([[150, 250, 600, 760]], area, 42, 200);
  assert.ok(spot === 100 || spot === 300);
  assert.equal(api.freeSpot([[0, 375, 700, 760]], area, 42, 200), undefined);
});

test("a hard landing squashes briefly", () => {
  const { api } = setup();
  same(api.squashAt(-1, 1), [1, 1]);
  same(api.squashAt(400, 1), [1, 1]);
  const [sx, sy] = api.squashAt(66, 1);
  assert.ok(sy < 0.8 && sx > 1.2);
  assert.ok(api.squashAt(120, 1)[1] > sy);
  assert.ok(api.squashAt(180, 1)[1] > 1);
});

// --- Real elements -------------------------------------------------------------

test("a real icon is moved only by transform and given back with its own inline styles", async () => {
  const env = setup();
  const [icon] = env.icons;
  icon.style.setProperty("translate", "1px 2px", "important");
  icon.cssTranslate = "1px 2px";
  icon.style.setProperty("color", "red");
  const parent = icon.parentElement;
  const item = env.items.real(icon);
  assert.equal(env.items.real(icon), item);
  same(item.slot, { x: 49, y: 52 });
  assert.equal(item.x, 49);
  item.place(300, 500, { rotate: 20 });
  assert.equal(icon.parentElement, parent);
  // Drawn centre = layout centre + own translate + ours: (48 + 252, 50 + 450).
  assert.equal(icon.style.translate, "252px 450px");
  assert.equal(icon.style.rotate, "20deg");
  assert.equal(item.rotate, 20);
  env.finish();
  same(icon.style.entries(), { translate: "1px 2px !important", color: "red" });
  assert.equal(item.live(), false);
  item.place(1, 1);
  assert.equal(icon.style.translate, "1px 2px");
});

test("an icon that had no style attribute loses the one it was given", () => {
  const env = setup();
  const [icon] = env.icons;
  const item = env.items.real(icon);
  assert.ok(icon.hasAttribute("style"));
  item.release();
  item.release();
  assert.equal(icon.style.length, 0);
});

test("only visible elements become items, and only one scene holds each", () => {
  const env = setup();
  const [icon, other] = env.icons;
  other.shown = false;
  assert.throws(() => env.items.real(other), /visible/);
  assert.throws(() => env.items.real({}), /visible/);
  env.items.real(icon);
  const second = env.api({ ...env.ctx, clean: () => {} });
  assert.throws(() => second.real(icon), /Another scene/);
  env.control.abort();
  assert.throws(() => env.items.real(env.icons[2]), { name: "AbortError" });
  assert.throws(() => env.items.prop("a.png", { width: 10 }), { name: "AbortError" });
});

test("a toss flies the same path at 60 and at 10 frames a second", async () => {
  const sample = async (dt) => {
    const env = setup();
    const item = env.items.real(env.icons[1]);
    const points = new Map();
    const tossed = item.toss({ preset: "knock", seed: 9 });
    // The first frame after the call is time zero of the flight.
    let elapsed = -dt;
    await env.pump(dt, 400, () => {
      if (elapsed >= 0 && elapsed % 100 === 0) points.set(elapsed, [item.x, item.y, item.rotate]);
      elapsed += dt;
      return env.frames.size === 0;
    });
    return { rest: await tossed, points };
  };
  const fast = await sample(20);
  const slow = await sample(100);
  same(fast.rest, slow.rest);
  for (const [t, point] of slow.points) {
    if (fast.points.has(t)) same(point, fast.points.get(t), `at ${t} ms`);
  }
  assert.ok(slow.points.size > 5);
});

test("a toss lands clear, raises dust on hard hits, reports impacts and claims its spot", async () => {
  const env = setup();
  const item = env.items.real(env.icons[2]);
  const hits = [];
  const tossed = item.toss({
    preset: "knock",
    seed: 3,
    away: { x: 0, y: 0 },
    onImpact: (hit) => hits.push(hit),
  });
  await env.pump();
  const rest = await tossed;
  assert.ok(rest.x > 48, "knocked away from the blow");
  assert.ok(Math.abs(rest.rotate) <= 180);
  assert.ok(hits.length >= 1 && hits[0].index === 0);
  const dust = clouds(env);
  assert.ok(dust.length >= 1);
  assert.equal(dust[0].getAttribute("aria-hidden"), "true");
  assert.equal(dust[0].style.pointerEvents, "none");
  assert.ok(env.animations.length > 0);
  assert.ok(item.claim[0] < rest.x && item.claim[1] > rest.x);
  // The dust's own timer clears it; the scene's end clears the timer.
  const [[id, timer]] = env.timers;
  timer.callback();
  env.timers.delete(id);
  assert.equal(clouds(env).length, dust.length - 1);
  env.finish();
  assert.equal(env.timers.size, 0);
  assert.equal(env.frames.size, 0);
});

test("ending the scene mid-flight rejects, cancels the frame and returns the icon", async () => {
  for (const end of ["finish", "abort"]) {
    const env = setup();
    const item = env.items.real(env.icons[0]);
    const tossed = item.toss({ preset: "blast", seed: 1 });
    await env.pump(16, 20, () => false);
    assert.equal(env.frames.size, 2, "the flight, and its copy above the windows");
    if (end === "finish") env.finish();
    else env.control.abort();
    await assert.rejects(tossed, { name: "AbortError" });
    assert.equal(env.frames.size, 0);
    assert.equal(env.icons[0].style.length, 0);
    assert.equal(env.timers.size, 0);
    assert.equal(clouds(env).length, 0);
    assert.equal(env.listeners.size, 0);
    await assert.rejects(item.toss(), { name: "AbortError" });
    await assert.rejects(item.wobble(), { name: "AbortError" });
  }
});

test("a carrier's place takes an icon over in flight; the toss resolves null", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  const tossed = item.toss({ preset: "knock", seed: 2 });
  await env.pump(16, 10, () => false);
  item.place(400, 600);
  assert.equal(await tossed, null);
  assert.equal(item.claim, null);
  assert.equal(item.x, 400);
  // Only the copy follows on, until the carrier has stopped placing it.
  assert.equal(env.frames.size, 1);
  await env.pump();
  assert.equal(env.frames.size, 0);
  assert.equal(copies(env).length, 0);
});

test("no clear ground means no toss, and the icon keeps its slot", async () => {
  const env = setup();
  env.make("div", { classes: ["window"], layout: { left: 0, top: 600, width: 1280, height: 200 } });
  const item = env.items.real(env.icons[0]);
  assert.equal(env.items.landing(item), null);
  assert.equal(await item.toss({ preset: "knock" }), null);
  same([item.x, item.y], [48, 50]);
  assert.equal(env.frames.size, 0);
});

test("unknown presets are refused", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  await assert.rejects(item.toss({ preset: "fling" }), /Unknown toss preset/);
});

test("home hops back into the slot and releases", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  item.place(500, 700, { rotate: 372 });
  const home = item.home({ ms: 300 });
  await env.pump();
  assert.equal(await home, true);
  assert.equal(env.icons[0].style.length, 0);
  same([item.x, item.y, item.rotate], [48, 50, 0]);
  env.finish();
  assert.equal(await item.home(), false);
});

test("homeMs scales with distance within 300 to 900 ms", () => {
  const { api } = setup();
  same(api.HOME, { perPx: 0.6, min: 300, max: 900 });
  same([0, 100, 500, 1000, 1500, 4000].map(api.homeMs), [300, 300, 300, 600, 900, 900]);
});

test("home with no ms takes longer from further away; an explicit ms wins", async () => {
  const frames = async (dx, options) => {
    const env = setup();
    const item = env.items.real(env.icons[0]);
    item.place(48 + dx, 50);
    let settled = false;
    const home = item.home(options).then((value) => {
      settled = true;
      return value;
    });
    let count = 0;
    await env.pump(16, 200, () => {
      count += 1;
      return settled;
    });
    assert.equal(await home, true);
    return count;
  };
  const near = await frames(100);
  const mid = await frames(1000);
  const far = await frames(3000);
  const fixed = await frames(3000, { ms: 160 });
  assert.ok(Math.abs(near - 300 / 16) <= 3, `near ${near}`);
  assert.ok(Math.abs(mid - 600 / 16) <= 3, `mid ${mid}`);
  assert.ok(Math.abs(far - 900 / 16) <= 3, `far ${far}`);
  assert.ok(Math.abs(fixed - 160 / 16) <= 3, `fixed ${fixed}`);
});

test("a home interrupted by a carrier does not release", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  item.place(500, 700);
  const home = item.home();
  await env.pump(16, 5, () => false);
  item.place(300, 300);
  assert.equal(await home, false);
  assert.equal(env.icons[0].style.translate, "252px 250px");
});

test("reduced motion fades instead of flying, spinning or bouncing", async () => {
  const env = setup({ reduced: true });
  const item = env.items.real(env.icons[0]);
  assert.equal(await item.wobble(), true);
  const tossed = item.toss({ preset: "blast", seed: 5 });
  const opacities = [];
  await env.pump(16, 100, () => {
    opacities.push(env.icons[0].style.opacity);
    return env.frames.size === 0;
  });
  const rest = await tossed;
  assert.equal(rest.rotate, 0);
  assert.equal(rest.y, 744 - 34);
  assert.ok(opacities.includes("0"));
  assert.equal(env.animations.length, 0, "no dust");
  assert.equal(env.icons[0].style.rotate, "0deg");
  const home = item.home();
  await env.pump();
  assert.equal(await home, true);
  assert.equal(env.icons[0].style.length, 0);
});

test("a reduced toss or home cut short by a carrier resolves without finishing", async () => {
  const env = setup({ reduced: true });
  const item = env.items.real(env.icons[0]);
  const tossed = item.toss({ preset: "knock" });
  await env.pump(16, 2, () => false);
  item.place(200, 200);
  assert.equal(await tossed, null);
  const second = item.toss({ preset: "knock" });
  await env.pump(16, 12, () => false);
  item.place(200, 200);
  assert.equal(await second, null);
  const home = item.home();
  await env.pump(16, 2, () => false);
  item.place(200, 200);
  assert.equal(await home, false);
  const again = item.home();
  await env.pump(16, 12, () => false);
  item.place(200, 200);
  assert.equal(await again, false);
});

test("a wobble shivers in place and settles back", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  const rotations = new Set();
  const wobble = item.wobble({ ms: 200, angle: 8 });
  await env.pump(16, 100, () => {
    rotations.add(env.icons[0].style.rotate);
    return env.frames.size === 0;
  });
  assert.equal(await wobble, true);
  assert.ok(rotations.size > 3);
  assert.equal(item.rotate, 0);
});

test("a clipped taskbar button is lifted out of its strip with a spacer, then put back", () => {
  const env = setup();
  env.button.style.setProperty("width", "40px");
  const item = env.items.real(env.button);
  const spacer = env.strip.children[0];
  assert.equal(spacer.getAttribute("aria-hidden"), "true");
  assert.equal(env.strip.children[1], env.button);
  assert.equal(env.button.style.position, "fixed");
  assert.equal(env.button.style.left, "120px");
  same(item.slot, { x: 140, y: 774 });
  item.place(140, 600);
  assert.equal(env.button.style.translate, "0px -174px");
  env.listeners.keys().next().value();
  same(item.slot, { x: 140, y: 774 });
  env.finish();
  same(env.strip.children, [env.button]);
  same(env.button.style.entries(), { width: "40px" });
});

test("a resize measures the slot again", () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  item.place(200, 200);
  env.icons[0].layout = { left: 30, top: 16, width: 64, height: 68 };
  for (const [listener, type] of env.listeners) if (type === "resize") listener();
  same(item.slot, { x: 62, y: 50 });
  // Still drawn where its coordinates say, so a cat walks to where it is.
  same([item.x, item.y], [200, 200]);
  assert.equal(env.icons[0].style.translate, "138px 150px");
  item.place(200, 200);
  assert.equal(env.icons[0].style.translate, "138px 150px");
});

test("a resize moves an item still in its slot along with the slot", () => {
  const env = setup();
  const item = env.items.real(env.icons[1]);
  env.icons[1].layout = { left: 30, top: 100, width: 64, height: 68 };
  for (const [listener, type] of env.listeners) if (type === "resize") listener();
  same([item.x, item.y, item.rotate], [62, 134, 0]);
  assert.equal(env.icons[1].style.translate, "0px 0px");
});

test("a resize does not take back a released item or redraw one in motion", async () => {
  const env = setup();
  const kept = env.items.real(env.icons[0]);
  kept.release();
  const moving = env.items.real(env.icons[1]);
  const wobble = moving.wobble({ ms: 160 });
  await env.pump(16, 2, () => false);
  const before = env.icons[1].style.rotate;
  for (const [listener, type] of env.listeners) if (type === "resize") listener();
  assert.equal(env.icons[0].hasAttribute("style"), false);
  assert.equal(env.icons[1].style.rotate, before);
  await env.pump();
  assert.equal(await wobble, true);
});

test("a released taskbar button is lifted out of its strip again when taken", async () => {
  const env = setup();
  const item = env.items.real(env.button);
  item.release();
  same(env.strip.children, [env.button]);
  item.place(140, 600);
  assert.equal(env.strip.children[0].getAttribute("aria-hidden"), "true");
  assert.equal(env.strip.children[1], env.button);
  assert.equal(env.button.style.position, "fixed");
  assert.equal(env.button.style.left, "120px");
  assert.equal(env.button.style.translate, "0px -174px");
  item.release();
  const tossed = item.toss({ preset: "drop", seed: 2 });
  await env.pump(16, 1, () => false);
  assert.equal(env.button.style.position, "fixed");
  assert.equal(env.strip.children.length, 2);
  await env.pump();
  assert.ok(await tossed);
  env.finish();
  same(env.strip.children, [env.button]);
  assert.equal(env.button.hasAttribute("style"), false);
});

test("an element's own transition and margin longhands come back exactly", () => {
  const env = setup();
  env.button.style.setProperty("transition-duration", "2s");
  env.button.style.setProperty("margin-left", "3px", "important");
  env.items.real(env.button);
  assert.equal(env.button.style.getPropertyValue("transition-property"), "none");
  assert.equal(env.button.style.getPropertyValue("margin-left"), "0");
  env.finish();
  same(env.button.style.entries(), {
    "transition-duration": "2s",
    "margin-left": "3px !important",
  });
});

// --- Landing ------------------------------------------------------------------

test("a landing keeps clear of windows, icons, the bed, other items and kept props", async () => {
  const env = setup({ width: 375, height: 812, icons: 7 });
  const item = env.items.real(env.icons[0]);
  // Something resting on the ground row's left, and a window over its middle.
  env.make("div", {
    classes: ["window"],
    layout: { left: 140, top: 640, width: 120, height: 120 },
  });
  const hidden = env.make("div", {
    classes: ["window", "is-closing"],
    layout: { left: 0, top: 0, width: 375, height: 812 },
  });
  hidden.shown = true;
  const spot = env.items.landing(item, { near: 0 });
  assert.ok(spot);
  const radius = env.api.reach(64, 68);
  // Clear of the icon column's bottom icon (16..80 × 472..540) is not on the row;
  // the window blocks 140..260; the left side is free.
  assert.ok(spot.x - radius >= 4 && spot.x + radius <= 371);
  assert.ok(spot.x + radius <= 140 || spot.x - radius >= 260);
  same(item.claim, spot.claim);
  const other = env.items.real(env.icons[1]);
  const next = env.items.landing(other, { near: spot.x });
  assert.ok(next.x - radius >= spot.claim[1] || next.x + radius <= spot.claim[0]);
  const gem = env.items.prop("assets/gem.png", { width: 20, x: 330, y: 740, persist: true });
  env.finish();
  assert.equal(gem.el.isConnected, true);
  assert.equal(gem.el.style.zIndex, "1");
  // A later scene's landings still keep clear of the kept gem.
  const later = env.api({ signal: new AbortController().signal, reduced: false, clean() {} });
  const third = later.real(env.icons[3]);
  const thirdSpot = later.landing(third, { near: 330 });
  assert.ok(thirdSpot.x + radius <= 320 - 8 || thirdSpot.x - radius >= 340 + 8);
  gem.el.remove();
  assert.equal(later.landing(third, { near: 330 }).x, 371 - radius);
});

test("a held icon blocks its own slot, not where it is drawn, and a moving prop counts where it is", () => {
  const env = setup();
  env.icons.push(
    env.make("button", {
      classes: ["desktop-icon"],
      attrs: { "data-app": "low" },
      layout: { left: 400, top: 690, width: 64, height: 54 },
      parent: env.desktop,
    }),
  );
  const low = env.items.real(env.icons.at(-1));
  low.place(900, 100);
  const item = env.items.real(env.icons[0]);
  const spot = env.items.landing(item, { near: 432 });
  assert.ok(Math.abs(spot.x - 432) > 60);
  const prop = env.items.prop("assets/gem.png", { width: 20, x: 700, y: 730 });
  const beside = env.items.landing(item, { near: 700 });
  assert.ok(Math.abs(beside.x - 700) > 40);
  prop.el.remove();
  assert.ok(env.items.landing(item, { near: 1000 }));
});

// --- Props, pickers, the bed ------------------------------------------------

test("a prop is decorative, posed before it is attached, and removed at scene end", async () => {
  const env = setup();
  const realAppend = env.body.append.bind(env.body);
  let poseAtAttach;
  env.body.append = (node) => {
    poseAtAttach ??= node.style.translate;
    realAppend(node);
  };
  const gem = env.items.prop("assets/random-events/ib-assets/ib-gem-square.webp", {
    width: 28,
    x: 300,
    y: 400,
    rotate: 15,
  });
  assert.equal(poseAtAttach, "286px 386px");
  assert.equal(gem.el.tagName, "IMG");
  assert.equal(gem.el.getAttribute("aria-hidden"), "true");
  assert.equal(gem.el.style.pointerEvents, "none");
  assert.equal(gem.el.style.rotate, "15deg");
  assert.equal(gem.height, 28);
  const node = env.document.createElement("span");
  const sign = env.items.prop(node, { width: 40, height: 20 });
  assert.equal(sign.el, node);
  assert.throws(() => env.items.prop("a.png"), /width/);
  const tossed = gem.toss({ preset: "drop", seed: 4 });
  await env.pump();
  const rest = await tossed;
  assert.ok(rest.y > 700);
  env.finish();
  assert.equal(gem.el.isConnected, false);
  assert.equal(node.isConnected, false);
});

test("a prop can be faded out and removed during the scene", async () => {
  const env = setup();
  const gem = env.items.prop("assets/gem.png", { width: 20, x: 100, y: 100, persist: true });
  const removal = gem.remove({ ms: 100 });
  await env.pump();
  assert.equal(await removal, true);
  assert.equal(gem.el.isConnected, false);
  env.finish();
  assert.equal(gem.el.isConnected, false);
  const quick = setup({ reduced: true });
  const shard = quick.items.prop("assets/gem.png", { width: 20 });
  assert.equal(await shard.remove({ ms: 100 }), true);
  assert.equal(quick.frames.size, 0);
});

test("pickers draw random icons, never the bed, a covered one, an excluded one or a held one", () => {
  const env = setup({ icons: 7 });
  const all = env.items.pickIcons({ count: 20, seed: 1 });
  assert.equal(all.length, 7);
  assert.ok(!all.includes(env.bed));
  assert.ok(env.items.pickIcons({ count: 20, seed: 1, bed: true }).includes(env.bed));
  same(env.items.pickIcons({ count: 3, seed: 8 }), env.items.pickIcons({ count: 3, seed: 8 }));
  const firsts = new Set(Array.from({ length: 12 }, (_, seed) => env.items.pickIcons({ seed })[0]));
  assert.ok(firsts.size > 2, "not the same icon every time");
  env.make("div", { classes: ["window"], layout: { left: 0, top: 0, width: 200, height: 100 } });
  env.items.real(env.icons[2]);
  const picked = env.items.pickIcons({ count: 20, exclude: ["minesweeper", env.icons[4]] });
  // 0 and 1 are under the window, 2 is held, 4 and 6 are excluded.
  assert.deepEqual(
    plain(picked).sort((a, b) => a.layout.top - b.layout.top),
    [env.icons[3], env.icons[5]],
  );
  same(env.items.pickIcons({ count: -1 }), []);
});

test("the Neko bed is recognised", () => {
  const env = setup();
  assert.equal(env.items.isBed(env.bed), true);
  assert.equal(env.items.isBed(env.icons[0]), false);
  assert.equal(env.items.isBed(null), false);
});

test("bounds put the ground on the taskbar top", () => {
  const env = setup({ width: 375, height: 812 });
  same(env.items.bounds(), { left: 4, top: 4, right: 371, ground: 756 });
  env.document.querySelector(".taskbar").remove();
  assert.equal(env.items.bounds().ground, 808);
});

test("an impact handler that takes the item over leaves it there and stops the flight", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  let taken = false;
  const tossed = item.toss({
    preset: "knock",
    seed: 6,
    onImpact: () => {
      if (taken) return;
      taken = true;
      item.place(600, 300, { rotate: 5 });
    },
  });
  await env.pump(16, 2000, () => taken);
  assert.equal(await tossed, null);
  await env.pump();
  assert.equal(env.frames.size, 0, "no frame after the takeover settles");
  same([item.x, item.y, item.rotate], [600, 300, 5]);
  assert.equal(env.icons[0].style.translate, "552px 250px");
  assert.equal(clouds(env).length, 0, "no dust for the impact it was taken at");
});

test("an impact handler that ends the scene leaves nothing written afterwards", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  const tossed = item.toss({ preset: "knock", seed: 6, onImpact: () => env.finish() });
  const failed = assert.rejects(tossed, { name: "AbortError" });
  await env.pump();
  await failed;
  assert.equal(env.frames.size, 0);
  assert.equal(env.icons[0].hasAttribute("style"), false);
  assert.equal(clouds(env).length, 0);
});

test("a handler that hands the item to a new motion and then throws leaves that motion running", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  let wobble = null;
  const tossed = item.toss({
    preset: "knock",
    seed: 6,
    onImpact: () => {
      if (wobble) return;
      wobble = item.wobble({ ms: 100 });
      throw new Error("too late to matter");
    },
  });
  await env.pump(16, 2000, () => wobble !== null);
  assert.equal(await tossed, null);
  assert.ok(item.current, "the wobble still owns the item");
  await env.pump();
  assert.equal(await wobble, true);
});

// The test runner fails a test on any unhandled rejection, so passing is the proof.
test("promises nobody awaits report nothing when the scene ends; an awaited one still rejects", async () => {
  const env = setup();
  const tossed = env.items.real(env.icons[0]);
  const going = env.items.real(env.icons[1]);
  going.place(500, 700);
  const shaking = env.items.real(env.icons[2]);
  const gem = env.items.prop("assets/gem.webp", { width: 20, x: 100, y: 100 });
  tossed.toss({ preset: "knock", seed: 6 });
  going.home();
  shaking.wobble();
  gem.remove({ ms: 300 });
  const watched = env.items.real(env.icons[3]);
  const awaited = assert.rejects(watched.toss({ preset: "drop", seed: 2 }), { name: "AbortError" });
  await env.pump(16, 3, () => false);
  env.finish();
  await awaited;
  // Called after the end, they reject at once, unheard.
  tossed.toss();
  tossed.wobble();
  await assert.rejects(watched.toss(), { name: "AbortError" });
  await new Promise((resolve) => setTimeout(resolve, 20));
});

test("an impact handler that throws stops the toss with its error", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  const tossed = item.toss({
    preset: "knock",
    seed: 6,
    onImpact: () => {
      throw new Error("thud failed");
    },
  });
  const failed = assert.rejects(tossed, /thud failed/);
  await env.pump();
  await failed;
  assert.equal(env.frames.size, 0);
  assert.equal(item.current, null);
});

// --- Above open windows ----------------------------------------------------------

test("a real icon in the air is drawn again above windows, matched every frame, until it rests", async () => {
  const env = setup();
  const icon = env.icons[0];
  const item = env.items.real(icon);
  assert.equal(copies(env).length, 0, "no copy in its slot");
  const tossed = item.toss({ preset: "blast", seed: 3 });
  let frames = 0;
  await env.pump(16, 2000, () => {
    const [copy, ...more] = copies(env);
    if (!copy) return true;
    frames += 1;
    assert.equal(more.length, 0);
    assert.equal(copy.parentElement, env.body);
    same(
      [copy.style.position, copy.style.left, copy.style.top, copy.style.zIndex],
      ["fixed", "16px", "16px", "1200"],
    );
    same([copy.style.width, copy.style.height], ["64px", "68px"]);
    same(looks(copy), looks(icon));
    return false;
  });
  assert.ok(frames > 20, `${frames} frames aloft`);
  const rest = await tossed;
  assert.ok(rest);
  assert.equal(copies(env).length, 0, "gone the moment it rests");
  assert.equal(env.frames.size, 0);
  assert.ok(icon.style.translate, "the icon itself still lies where it landed");
});

test("the copy keeps none of the icon's hooks, takes no pointer or focus, and is never picked", async () => {
  const env = setup();
  const icon = env.icons[0];
  for (const [name, value] of Object.entries({
    id: "about-icon",
    "aria-label": "About",
    tabindex: "0",
    "data-tooltip": "About",
  }))
    icon.setAttribute(name, value);
  const picture = env.make("img", {
    attrs: { id: "about-art", src: "about.png", "data-src": "x" },
    parent: icon,
  });
  const label = env.make("span", { classes: ["desktop-icon-label"], parent: icon });
  label.setAttribute("aria-hidden", "false");
  const item = env.items.real(icon);
  item.toss({ preset: "knock", seed: 2 });
  await env.pump(16, 3);
  const [copy] = copies(env);
  same(copy.getAttributeNames().sort(), ["aria-hidden", "inert"]);
  assert.equal(copy.getAttribute("aria-hidden"), "true");
  assert.equal(copy.style.pointerEvents, "none");
  assert.ok(copy.classList.contains("desktop-icon"), "laid out as an icon");
  const [art, text] = copy.children;
  same(art.getAttributeNames(), ["src"]);
  assert.equal(art.getAttribute("src"), picture.getAttribute("src"));
  same(text.getAttributeNames(), []);
  for (const selector of [".desktop .desktop-icon", "[data-app]", "[id]", "[tabindex]"])
    assert.ok(!env.document.querySelectorAll(selector).includes(copy), selector);
  const picked = env.items.pickIcons({ count: 10 });
  assert.ok(picked.length > 0 && !picked.some((el) => el.classList.contains("intro-items-aloft")));
  assert.equal(icon.getAttribute("id"), "about-icon", "the icon keeps its own");
});

test("a carried icon has one copy from pick-up until it is set down, whoever carries it", async () => {
  const env = setup();
  const icon = env.icons[1];
  const item = env.items.real(icon);
  // A cat lifts it: the copy is there before the first place.
  item.carry = "back";
  assert.equal(copies(env).length, 1);
  for (let i = 0; i < 5; i += 1) {
    item.place(300 + i * 10, 500, { rotate: -10 });
    await env.pump(16, 1);
    same(looks(copies(env)[0]), looks(icon));
  }
  // A second cat takes it over: still one copy.
  item.carry = "head";
  item.place(360, 480);
  assert.equal(copies(env).length, 1);
  // Standing still with it: no place, still carried, still drawn above.
  await env.pump(16, 5, () => false);
  assert.equal(copies(env).length, 1);
  // The put-down arc clears carry first and keeps placing it.
  item.carry = null;
  for (let i = 0; i < 4; i += 1) {
    item.place(360, 600 + i * 20);
    await env.pump(16, 1);
    assert.equal(copies(env).length, 1, "in the air on the way down");
  }
  await env.pump();
  assert.equal(copies(env).length, 0, "set down: no copy");
  assert.equal(env.frames.size, 0);
  assert.equal(item.carry, null);
});

test("a shake of the desktop moves the copy with the icon; a resize in flight measures again", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  item.toss({ preset: "blast", seed: 3 });
  await env.pump(16, 5);
  env.desktop.style.translate = "3px -2px";
  await env.pump(16, 1);
  const [copy] = copies(env);
  same([copy.style.left, copy.style.top], ["19px", "14px"]);
  same(looks(copy), looks(env.icons[0]));
  env.desktop.style.translate = "";
  env.icons[0].layout = { left: 30, top: 40, width: 64, height: 68 };
  for (const [listener, type] of env.listeners) if (type === "resize") listener();
  await env.pump(16, 1);
  same([copy.style.left, copy.style.top], ["30px", "40px"]);
  same(looks(copy), looks(env.icons[0]));
});

test("the copy shows the icon's hover and press and its fade", async () => {
  const env = setup();
  const item = env.items.real(env.icons[0]);
  item.carry = "back";
  item.place(300, 500);
  const [copy] = copies(env);
  assert.equal(copy.style.backgroundColor, "rgba(0, 0, 0, 0)");
  env.icons[0].hovered = true;
  await env.pump(16, 1);
  same(
    [copy.style.backgroundColor, copy.style.outline, copy.style.outlineOffset],
    ["rgba(0, 0, 128, 0.35)", "1px dotted rgb(255, 255, 255)", "2px"],
  );
  item.fade(0.5);
  assert.equal(copy.style.opacity, "0.5");
});

test("a lifted taskbar button's copy sits on its spacer, and an icon's own translate is allowed for", async () => {
  const env = setup();
  const button = env.items.real(env.button);
  button.carry = "head";
  same([copies(env)[0].style.left, copies(env)[0].style.top], ["120px", "754px"]);
  button.carry = null;
  button.release();
  env.icons[2].cssTranslate = "4px 2px";
  const icon = env.items.real(env.icons[2]);
  icon.carry = "back";
  const [copy] = copies(env);
  same([copy.style.left, copy.style.top], ["12px", "166px"]);
});

test("no copy is left after the end, a Stop in flight or in a carry, a release or disposal", async () => {
  const exits = {
    "the toss ends": async (_env, item) => {
      await item.toss({ preset: "knock", seed: 2 });
    },
    "Stop in flight": async (env, item) => {
      const tossed = item.toss({ preset: "blast", seed: 3 });
      await env.pump(16, 5, () => false);
      env.control.abort();
      await assert.rejects(tossed, { name: "AbortError" });
    },
    "Stop in a carry": async (env, item) => {
      item.carry = "back";
      item.place(300, 500);
      await env.pump(16, 3, () => false);
      env.control.abort();
    },
    "a release": async (_env, item) => {
      item.carry = "back";
      item.place(300, 500);
      item.carry = null;
      item.release();
    },
    "the scene is disposed": async (env, item) => {
      item.toss({ preset: "blast", seed: 3 });
      await env.pump(16, 5, () => false);
      env.finish();
    },
    "a hop home": async (env, item) => {
      item.place(500, 700);
      await env.pump();
      const home = item.home();
      await env.pump(16, 3, () => false);
      assert.equal(copies(env).length, 1, "in the air on the way home");
      await home;
    },
  };
  for (const [name, run] of Object.entries(exits)) {
    const env = setup();
    const icon = env.icons[0];
    icon.style.setProperty("color", "red");
    const item = env.items.real(icon);
    const pending = run(env, item);
    await env.pump();
    await pending;
    await env.pump();
    assert.equal(copies(env).length, 0, name);
    assert.equal(env.frames.size, 0, name);
    if (name !== "the toss ends") same(icon.style.entries(), { color: "red" }, name);
    assert.equal(icon.parentElement, env.desktop, name);
  }
});

test("under reduced motion a toss or a hop home fades with no copy; a carry still has one", async () => {
  const env = setup({ reduced: true });
  const item = env.items.real(env.icons[0]);
  const tossed = item.toss({ preset: "blast", seed: 3 });
  let seen = 0;
  await env.pump(16, 2000, () => {
    seen += copies(env).length;
    return env.frames.size === 0;
  });
  assert.ok(await tossed);
  const home = item.home();
  await env.pump(16, 2000, () => {
    seen += copies(env).length;
    return env.frames.size === 0;
  });
  assert.equal(await home, true);
  assert.equal(seen, 0);
  item.carry = "back";
  assert.equal(copies(env).length, 1);
});
