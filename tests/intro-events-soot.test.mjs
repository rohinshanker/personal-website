import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createSceneWorld } from "./helpers/intro-kit-world.mjs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const swarmSource = read("../scripts/home/intro-events/soot-swarm.js");
const eventSource = read("../scripts/home/intro-events/soot.js");
const FRAME_MS = 16;

/** One clock for timers, animation frames and Web Animations. */
function createClock() {
  let now = 0;
  let serial = 0;
  const timers = new Map();
  const frames = new Map();
  const animations = new Set();
  return {
    get now() {
      return now;
    },
    animations,
    timer(callback, ms) {
      timers.set(++serial, { at: now + ms, callback });
      return serial;
    },
    clearTimer: (id) => timers.delete(id),
    frame(callback) {
      frames.set(++serial, callback);
      return serial;
    },
    clearFrame: (id) => frames.delete(id),
    step() {
      now += FRAME_MS;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.callback();
      }
      for (const animation of [...animations]) animation.advance(now);
      const due = [...frames];
      frames.clear();
      for (const [, callback] of due) callback(now);
    },
    pending: () => timers.size + frames.size + animations.size,
  };
}

class FakeAnimation {
  constructor(clock, target, keyframes, options) {
    this.clock = clock;
    this.target = target;
    this.keyframes = keyframes;
    this.options = options;
    this.end = clock.now + (options.delay ?? 0) + (options.duration ?? 0);
    this.playState = "running";
    this.finished = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    clock.animations.add(this);
  }
  advance(now) {
    if (now < this.end) return;
    this.playState = "finished";
    this.clock.animations.delete(this);
    this.resolve(this);
  }
  cancel() {
    if (this.playState !== "running") return;
    this.playState = "idle";
    this.clock.animations.delete(this);
    this.reject(new DOMException("Cancelled", "AbortError"));
  }
}

class Element extends EventTarget {
  constructor(clock, tag = "div") {
    super();
    this.clock = clock;
    this.tagName = tag;
    this.children = [];
    this.parent = null;
    this.attributes = new Map();
    this.classes = new Set();
    this.rect = { left: 0, top: 0, width: 0, height: 0 };
    this.clicks = 0;
    const values = {};
    this.style = new Proxy(values, {
      get(target, key) {
        if (key === "setProperty") return (name, value) => (target[name] = value);
        if (key === "getPropertyValue") return (name) => target[name] ?? "";
        if (key === "removeProperty") return (name) => delete target[name];
        return target[key] ?? "";
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    });
    this.classList = {
      contains: (name) => this.classes.has(name),
      add: (name) => this.classes.add(name),
      remove: (name) => this.classes.delete(name),
    };
  }
  cloneNode() {
    const copy = new Element(this.clock, this.tagName);
    Object.assign(copy.style, this.style);
    copy.className = this.className;
    return copy;
  }
  get isConnected() {
    let node = this;
    while (node.parent) node = node.parent;
    return node.root === true;
  }
  set className(value) {
    this.classes = new Set(value.split(" ").filter(Boolean));
  }
  get className() {
    return [...this.classes].join(" ");
  }
  append(...children) {
    for (const child of children) {
      child.remove();
      child.parent = this;
      this.children.push(child);
    }
  }
  remove() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  querySelector(selector) {
    return selector === "img"
      ? (this.children.find((child) => child.tagName === "img") ?? null)
      : null;
  }
  getBoundingClientRect() {
    const { left, top, width, height } = this.rect;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  animate(keyframes, options) {
    return new FakeAnimation(this.clock, this, keyframes, options);
  }
  click() {
    this.clicks += 1;
    this.dispatchEvent(new Event("click"));
  }
  /** Every descendant, depth first. */
  all() {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }
}

/**
 * The resident cat's verbs on the test clock: it moves at its given speed
 * every frame, and a new verb (or stop) ends the one before.
 */
function createCat(clock, origin) {
  let claim = 0;
  // The verb in progress gives up at once when the cat is claimed again.
  let release = () => {};
  const cat = { x: 40, y: 300, origin, log: [], speeds: [], carried: [] };
  /** Runs `step` each frame until it returns a value; `lost` if another verb claims the cat. */
  let ended = false;
  const verb = (name, lost, step) => {
    // As the kit's actor once its run has ended: nothing more happens.
    if (ended) return Promise.reject(new DOMException("Stopped", "AbortError"));
    release();
    const mine = ++claim;
    cat.log.push(name);
    return new Promise((resolve) => {
      release = () => resolve(lost);
      const tick = () => {
        if (mine !== claim) return;
        const result = step();
        if (result === undefined) clock.frame(tick);
        else resolve(result);
      };
      clock.frame(tick);
    });
  };
  /** One frame's move toward (x, y); true once there. */
  const towards = (x, y, speed, gap = 0) => {
    const dx = x - cat.x;
    const dy = y - cat.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= gap + 2) return true;
    const step = Math.min(distance - gap, (speed / 1000) * FRAME_MS);
    cat.x += (dx / distance) * step;
    cat.y += (dy / distance) * step;
    for (const item of cat.carried) item.place(cat.x, cat.y - 30);
    return false;
  };
  const hold = (name, ms) => {
    let left = ms;
    return verb(name, false, () => {
      left -= FRAME_MS;
      return left <= 0 ? true : undefined;
    });
  };
  Object.assign(cat, {
    setSprite(name) {
      cat.sprite = name;
      cat.log.push(`setSprite:${name}`);
    },
    walkTo(x, y, { speed = 100 } = {}) {
      cat.speeds.push(["walkTo", speed]);
      return verb("walkTo", false, () => towards(x, y, speed) || undefined);
    },
    chase(target, { speed = 100, catchDistance = 24, until, maxMs = 6000, bounds } = {}) {
      cat.speeds.push(["chase", speed]);
      let elapsed = 0;
      return verb("chase", "interrupted", () => {
        if (until?.()) return "ended";
        elapsed += FRAME_MS;
        if (elapsed >= maxMs) return "timeout";
        const x = bounds ? Math.max(bounds.left, Math.min(bounds.right, target.x)) : target.x;
        const y = bounds ? Math.max(bounds.top, Math.min(bounds.bottom, target.y)) : target.y;
        return towards(x, y, speed, catchDistance) ? "caught" : undefined;
      });
    },
    async pickUp(item) {
      cat.carried.push(item);
      item.place(cat.x, cat.y - 30);
      cat.log.push("pickUp");
      return true;
    },
    async putDown(item, x, y) {
      cat.carried.splice(cat.carried.indexOf(item), 1);
      item.place(x, y);
      cat.log.push("putDown");
      return true;
    },
    startle: ({ ms = 240 } = {}) => hold("startle", ms),
    play: (list, { frameMs = 100 } = {}) => hold(`play:${list.join(",")}`, list.length * frameMs),
    stop() {
      claim += 1;
      release();
    },
    end() {
      ended = true;
      cat.stop();
    },
  });
  return cat;
}

function setup({
  width = 1280,
  height = 800,
  reduced = false,
  detail = {},
  noteOpen = false,
  random,
  catOrigin = "asleep",
  scratch = "scratched",
} = {}) {
  const clock = createClock();
  const make = (tag) => new Element(clock, tag);
  const root = make("html");
  root.root = true;
  const body = make("body");
  root.append(body);
  const taskbar = make("div");
  taskbar.rect = { left: 0, top: height - 40, width, height: 40 };
  const desktop = make("div");
  const icon = make("button");
  const iconArt = make("img");
  icon.rect = { left: 10, top: 10, width: 60, height: 70 };
  iconArt.rect = { left: 24, top: 14, width: 32, height: 32 };
  icon.append(iconArt);
  desktop.append(icon);
  const bed = make("span");
  bed.className = "neko-icon-image";
  bed.setAttribute("data-neko-icon", "");
  bed.style.position = "relative";
  bed.rect = { left: 68, top: height - 122, width: 64, height: 44 };
  desktop.append(bed);
  const about = make("section");
  about.classList.add("is-hidden");
  const note = make("section");
  note.rect = { left: 500, top: 200, width: 290, height: 120 };
  if (!noteOpen) note.classList.add("is-hidden");
  const ok = make("button");
  note.append(ok);
  body.append(taskbar, desktop, about, note);
  const log = [];
  ok.addEventListener("click", () => {
    log.push("ok");
    note.classList.add("is-closing");
  });
  const definitions = new Map();
  const loads = [];
  const window = new EventTarget();
  Object.assign(window, {
    innerWidth: width,
    innerHeight: height,
    requestAnimationFrame: (callback) => clock.frame(callback),
    cancelAnimationFrame: (id) => clock.clearFrame(id),
    IntroActor: { SPRITE_SIZE: 42 },
    IntroEvents: {
      define: (id, run, module) => {
        assert.equal(module, "soot");
        definitions.set(id, run);
      },
      load: async (name) => {
        loads.push(name);
      },
    },
    homeEventSootSprites: {
      drawSootSpritePack: (sizes) => {
        log.push(["pack", sizes.length]);
        return {
          image: 'url("data:sheet")',
          plans: sizes.map((size, index) => ({
            size,
            originX: index * 60,
            sheetWidth: 60 * sizes.length,
            sheetHeight: 20,
            geometry: { cells: 20, cellPx: size / 12 },
          })),
        };
      },
      getSootEffectSheets: () => ({
        candy: { image: 'url("data:candy")', slots: 10 },
        puff: { image: 'url("data:puff")', shapes: 6 },
      }),
    },
    homeWindows: {
      getAppWindow: (app) => (app === "about" ? about : null),
      closeAppWindow: (app) => {
        log.push(["close", app]);
        about.classList.add("is-hidden");
      },
      setWindowOpen: (app, open) => {
        log.push(["open", app, open]);
        about.classList.remove("is-hidden");
      },
    },
    homeEventRuntime: {
      randomEventDefinitions: [
        {
          id: "rohin-os-note",
          run: () => {
            log.push("note");
            note.classList.remove("is-hidden");
          },
        },
      ],
      closeManagedRandomEventWindow: (win) => {
        log.push("closeNote");
        win.classList.add("is-hidden");
      },
    },
  });
  const listeners = { added: 0, removed: 0 };
  const addListener = window.addEventListener.bind(window);
  const removeListener = window.removeEventListener.bind(window);
  window.addEventListener = (...args) => {
    listeners.added += 1;
    addListener(...args);
  };
  window.removeEventListener = (...args) => {
    listeners.removed += 1;
    removeListener(...args);
  };
  const document = {
    body,
    documentElement: root,
    createElement: make,
    getElementById: (id) => ({ "rohin-note-window": note, "rohin-note-ok": ok })[id] ?? null,
    querySelectorAll: (selector) =>
      body.all().filter((node) => node.classList.contains(selector.slice(1))),
    querySelector: (selector) =>
      ({
        ".taskbar": taskbar,
        ".desktop": desktop,
        "[data-neko-icon]": bed,
        '.desktop-icon[data-app="about"]': icon,
      })[selector] ?? null,
  };
  const performance = { now: () => clock.now };
  const context = {
    window,
    document,
    performance,
    console,
    DOMException,
    Promise,
    setTimeout: (callback, ms) => clock.timer(callback, ms),
  };
  if (random) context.Math = Object.assign(Object.create(Math), { random });
  vm.runInNewContext(swarmSource, context);
  vm.runInNewContext(eventSource, context);

  // A scene context like scene.js: waits on the clock, owns cleanup, aborts on stop.
  const pending = new AbortController();
  const cleanups = [];
  let ended = false;
  const ctx = {
    reduced,
    detail,
    add(element, parent = body) {
      if (ended) throw new DOMException("Stopped", "AbortError");
      parent.append(element);
      cleanups.push(() => element.remove());
      return element;
    },
    clean(fn) {
      if (ended) fn();
      else cleanups.push(fn);
    },
    wait(ms) {
      const { signal } = pending;
      if (signal.aborted) return Promise.reject(signal.reason);
      return new Promise((resolve, reject) => {
        const id = clock.timer(() => {
          signal.removeEventListener("abort", abort);
          resolve();
        }, ms);
        const abort = () => {
          clock.clearTimer(id);
          reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
      });
    },
  };
  window.IntroItems = () => ({
    prop(el, { width, height = width, x, y, persist = false }) {
      const item = {
        el,
        width,
        height,
        x,
        y,
        place(px, py) {
          this.x = px;
          this.y = py;
        },
        async remove() {
          el.remove();
        },
      };
      el.style.pointerEvents = "none";
      el.setAttribute("aria-hidden", "true");
      body.append(el);
      ctx.clean(() => {
        if (!persist) el.remove();
      });
      return item;
    },
  });
  ctx.home = () => ({
    x: bed.rect.left + bed.rect.width / 2,
    y: bed.rect.top + bed.rect.height / 2,
  });
  const cat = createCat(clock, catOrigin);
  let sitUp = null;
  Object.assign(ctx, {
    fx: {
      shake: (options) => log.push(["shake", options]),
      flash: (options) => log.push(["flash", options]),
    },
    cat() {
      cat.log.push("cat");
      return cat;
    },
    /** The kit's resident: a sleeping cat sits up for a second first. */
    async resident() {
      cat.log.push("resident");
      if (cat.origin === "asleep") {
        sitUp ??= ctx.wait(1000);
        await sitUp;
      }
      return cat;
    },
    /** The kit's dismissal, reduced to its contract: walk up, scratch, dismiss. */
    async scratchShut(actor, element, { isOpen, dismiss }) {
      cat.log.push("scratchShut");
      if (!isOpen()) return "visitor";
      const rect = element.getBoundingClientRect();
      const stand = { x: rect.left + rect.width / 2, y: rect.top - 30 };
      await actor.chase(stand, { catchDistance: 0, until: () => !isOpen(), maxMs: Infinity });
      if (!isOpen()) return "visitor";
      if (scratch !== "scratched") return scratch;
      await ctx.wait(600);
      if (!isOpen()) return "visitor";
      dismiss();
      return "scratched";
    },
  });
  function finish() {
    if (ended) return;
    ended = true;
    cat.end();
    pending.abort();
    for (const fn of cleanups.reverse()) fn();
  }

  /** Runs an event to completion (or `stopAt` ms), with `onFrame` called each step. */
  async function run(id, { stopAt = Number.POSITIVE_INFINITY, limit = 60000, onFrame } = {}) {
    let settled = false;
    let outcome;
    const started = definitions
      .get(id)(ctx)
      .then(
        (value) => ({ value }),
        (error) => ({ error }),
      )
      .then((value) => {
        settled = true;
        outcome = value;
      });
    while (!settled && clock.now < limit) {
      await new Promise((resolve) => setImmediate(resolve));
      if (settled) break;
      if (clock.now >= stopAt) {
        finish();
        await started;
        break;
      }
      onFrame?.(clock.now);
      clock.step();
    }
    assert.ok(settled, `${id} did not settle within ${limit} ms`);
    if (outcome.error?.name !== "AbortError" && outcome.error) throw outcome.error;
    finish();
    return { ...outcome, at: clock.now };
  }

  const soot = () => body.all().filter((node) => node.classList.contains("intro-soot"));
  const layer = () => body.all().find((node) => node.classList.contains("intro-soot-layer"));
  const pieces = (name) => body.all().filter((node) => node.classList.contains(name));
  return {
    window,
    document,
    clock,
    ctx,
    run,
    finish,
    log,
    loads,
    definitions,
    icon,
    about,
    note,
    ok,
    desktop,
    taskbar,
    bed,
    body,
    soot,
    layer,
    pieces,
    listeners,
    cat,
  };
}

/** Every sprite element's centre, from its transform and size. */
function centres(nodes) {
  return nodes.map((node) => {
    const [, x, y] = node.style.transform.match(/translate3d\((-?\d+)px, (-?\d+)px/).map(Number);
    const size = Number.parseFloat(node.style.width);
    return { node, x: x + size / 2, y: y + size / 2 };
  });
}

function assertClean(world) {
  assert.equal(world.layer(), undefined, "soot layer removed");
  assert.equal(
    world.clock.animations.size,
    0,
    `no animation left running: ${[...world.clock.animations].map((a) => JSON.stringify(a.keyframes[0]))}`,
  );
  assert.equal(world.about.style.translate, "");
  assert.equal(world.desktop.style.translate, "");
}

test("every soot event is defined by the soot module and loads its helper", async () => {
  const world = setup();
  assert.deepEqual([...world.definitions.keys()].sort(), ["C24", "C26", "C27", "C76"]);
  await world.run("C27", { stopAt: 100 });
  assert.deepEqual(world.loads, ["soot-swarm"]);
});

test("C26 by hand: soot bursts from About's icon at once and About opens after a second", async () => {
  const world = setup();
  world.about.classList.remove("is-hidden");
  let firstSoot = null;
  let opened = null;
  const { at } = await world.run("C26", {
    onFrame: (now) => {
      if (firstSoot === null && world.soot().length) firstSoot = now;
      if (opened === null && world.log.some((entry) => entry[0] === "open")) opened = now;
    },
  });
  assert.deepEqual(world.log[0], ["close", "about"], "a preview closes About first");
  assert.ok(firstSoot <= FRAME_MS, `soot shows on the press (${firstSoot} ms)`);
  assert.ok(opened >= 1000 && opened < 1100, `opens after the delay (${opened} ms)`);
  assert.equal(world.log.filter((entry) => entry[0] === "open").length, 1);
  assert.ok(at < 8000, `scatter finishes (${at} ms)`);
  assertClean(world);
});

test("C26 opens a held launch exactly once, and at once when stopped during the delay", async () => {
  const world = setup();
  let opens = 0;
  world.ctx.detail = { appId: "projects", icon: world.icon, open: () => (opens += 1) };
  await world.run("C26", { stopAt: 400 });
  assert.equal(opens, 1);
  assertClean(world);
  assert.equal(world.icon.style.translate, "", "the icon is back in place");
});

test("C26 opens the app even when the scene cannot draw its soot", async () => {
  const world = setup();
  let opens = 0;
  world.ctx.detail = { appId: "projects", icon: world.icon, open: () => (opens += 1) };
  world.window.homeEventSootSprites.drawSootSpritePack = () => {
    throw new Error("no art");
  };
  await assert.rejects(world.run("C26"), /no art/);
  world.finish();
  assert.equal(opens, 1);
});

test("C26 reduced motion opens at once and two sprites fade beside the icon", async () => {
  const world = setup({ reduced: true });
  let opens = 0;
  let most = 0;
  world.ctx.detail = { appId: "projects", icon: world.icon, open: () => (opens += 1) };
  await world.run("C26", {
    onFrame: (now) => {
      if (now === FRAME_MS) assert.equal(opens, 1);
      most = Math.max(most, world.soot().length);
    },
  });
  assert.equal(most, 2);
  assertClean(world);
});

test("C26 without a visible icon bursts from the middle of the desktop", async () => {
  const world = setup();
  world.icon.querySelector("img").rect = { left: 0, top: 0, width: 0, height: 0 };
  world.icon.rect = { left: 0, top: 0, width: 0, height: 0 };
  let seen = [];
  await world.run("C26", {
    stopAt: 200,
    onFrame: () => {
      if (!seen.length) seen = centres(world.soot());
    },
  });
  assert.ok(
    seen.every(({ x }) => Math.abs(x - 640) < 4),
    "starts from the middle",
  );
});

const count = (list, name) => list.filter((entry) => entry === name).length;

test("C24 crashes the note, the cat scratches it shut, soot spills, and the cat chases one off and back", async () => {
  const world = setup();
  let firstShown = null;
  let mostSoot = 0;
  let candies = 0;
  let puffs = 0;
  let offscreen = false;
  await world.run("C24", {
    onFrame: () => {
      // It never shows at rest before its fall: the first visible frame is falling.
      if (
        firstShown === null &&
        world.log.includes("note") &&
        world.note.style.visibility !== "hidden"
      ) {
        firstShown = [...world.clock.animations].find(
          (animation) => animation.target === world.note,
        );
      }
      offscreen ||= world.cat.x < 0 || world.cat.x > 1280;
      mostSoot = Math.max(mostSoot, world.soot().length);
      candies = Math.max(candies, world.pieces("intro-soot-candy").length);
      puffs = Math.max(puffs, world.pieces("intro-soot-puff").length);
    },
  });
  assert.match(firstShown.keyframes[0].transform, /^translate\(-?\d+px, -\d+px\) rotate/);
  // The kit's capped shake and flash, not a home-made jolt or wash.
  assert.deepEqual(
    JSON.parse(JSON.stringify(world.log.filter((entry) => ["shake", "flash"].includes(entry[0])))),
    [
      ["shake", { amplitude: 6, duration: 240 }],
      ["flash", { peak: 0.18, duration: 180 }],
      ["shake", { amplitude: 3, duration: 160 }],
    ],
  );
  assert.deepEqual(
    world.log.filter((entry) => typeof entry === "string"),
    ["note", "ok"],
  );
  assert.deepEqual(world.cat.log.slice(0, 5), [
    "cat",
    "setSprite:awake",
    "scratchShut",
    "chase",
    "startle",
  ]);
  assert.ok(offscreen, "the cat follows its sprite off the screen");
  assert.ok(
    Math.min(Math.abs(world.cat.x - 90), Math.abs(world.cat.x - 1190)) < 3,
    `and walks back on (${world.cat.x})`,
  );
  assert.deepEqual(world.cat.speeds.at(-1), ["walkTo", 100], "at its walking speed");
  assert.equal(mostSoot, 8);
  assert.ok(candies >= 10, `candies ${candies}`);
  assert.ok(puffs >= 4, `puffs ${puffs}`);
  assert.equal(world.note.style.transform, "", "the note's tilt is undone");
  assert.equal(world.note.style.visibility, "");
  assertClean(world);
});

test("C24 first falling pose keeps every rotated corner above the viewport", async () => {
  for (const width of [375, 768, 1280, 1440]) {
    for (const roll of [0.1, 0.9]) {
      const world = setup({ width, random: () => roll });
      let checked = false;
      await world.run("C24", {
        stopAt: 300,
        onFrame: () => {
          const animation = [...world.clock.animations].find(
            (entry) => entry.target === world.note,
          );
          if (!animation || checked) return;
          const transform = animation.keyframes[0].transform;
          assert.equal(world.note.style.transform, transform, "inline pose also starts offscreen");
          const [, , dy, angle] = transform
            .match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\) rotate\((-?[\d.]+)deg\)/)
            .map(Number);
          const rect = world.note.getBoundingClientRect();
          const radians = (angle * Math.PI) / 180;
          for (const x of [-rect.width / 2, rect.width / 2]) {
            for (const y of [-rect.height, 0]) {
              assert.ok(rect.bottom + dy + x * Math.sin(radians) + y * Math.cos(radians) < 0);
            }
          }
          checked = true;
        },
      });
      assert.ok(checked);
      assertClean(world);
    }
  }
});

test("C24 suppresses managed opening scale before warm or cold open, then releases it before reveal and close", async () => {
  for (const width of [375, 1280]) {
    for (const delay of [0, 120]) {
      for (const reduced of [false, true]) {
        const world = setup({ width, reduced });
        const definition = world.window.homeEventRuntime.randomEventDefinitions[0];
        const open = definition.run;
        let prepared = false;
        let revealed = false;
        let closed = false;
        definition.run = () => {
          assert.equal(
            world.note.style.getPropertyValue("animation-name"),
            "none",
            "override precedes native open",
          );
          const show = () => {
            assert.equal(
              world.note.style.visibility,
              "hidden",
              "cold styles cannot reveal at rest",
            );
            assert.equal(world.note.style.getPropertyValue("animation-name"), "none");
            world.note.classList.add("is-opening");
            open();
            prepared = true;
          };
          if (delay) world.clock.timer(show, delay);
          else show();
        };
        const rect = world.note.getBoundingClientRect.bind(world.note);
        world.note.getBoundingClientRect = () => {
          // Reproduce the managed opening's independently scaled layout.
          // Even a correct translate can paint in view if scale remains active.
          assert.ok(
            !world.note.classList.contains("is-opening") ||
              world.note.style.getPropertyValue("animation-name") === "none",
            "never measure an opening-scaled window",
          );
          return rect();
        };
        world.ok.addEventListener("click", () => {
          assert.equal(
            world.note.style.getPropertyValue("animation-name"),
            "",
            "normal closing animation is available",
          );
          closed = true;
        });
        await world.run("C24", {
          onFrame: () => {
            if (!prepared || world.note.style.visibility === "hidden") return;
            assert.equal(world.note.classList.contains("is-opening"), false);
            assert.equal(world.note.style.getPropertyValue("animation-name"), "");
            if (!revealed && !reduced) {
              const falling = [...world.clock.animations].find(
                (entry) => entry.target === world.note,
              );
              assert.equal(world.note.style.transform, falling.keyframes[0].transform);
            }
            revealed = true;
          },
        });
        assert.ok(prepared && revealed && closed);
        assert.equal(world.note.style.getPropertyValue("animation-name"), "");
        assertClean(world);
      }
    }
  }
});

test("C24 stopping during a cold open cancels the pending managed request and restores animation", async () => {
  const world = setup();
  const definition = world.window.homeEventRuntime.randomEventDefinitions[0];
  const open = definition.run;
  let pending;
  let cancelled = false;
  definition.run = () => {
    pending = world.clock.timer(open, 1000);
  };
  world.window.homeEventRuntime.closeManagedRandomEventWindow = () => {
    world.clock.clearTimer(pending);
    cancelled = true;
  };
  await world.run("C24", { stopAt: 200 });
  assert.ok(cancelled);
  assert.equal(world.note.classList.contains("is-hidden"), true);
  assert.equal(world.note.style.getPropertyValue("animation-name"), "");
  assertClean(world);
});

test("C24 when the visitor closes the note first, the soot still spills and the cat still gives chase", async () => {
  const world = setup({ catOrigin: "awake" });
  let mostSoot = 0;
  await world.run("C24", {
    onFrame: (now) => {
      if (now === 1504) world.ok.click();
      mostSoot = Math.max(mostSoot, world.soot().length);
    },
  });
  assert.equal(world.ok.clicks, 1, "only the visitor's press");
  assert.equal(mostSoot, 8);
  assert.ok(world.cat.log.includes("startle"));
  assert.equal(count(world.cat.log, "chase"), 2, "walking up, then after the soot");
  assertClean(world);
});

test("C24 closes the note itself when the cat is taken mid-scratch; phones get a smaller ring", async () => {
  const world = setup({ width: 375, height: 812, scratch: "interrupted" });
  let most = 0;
  await world.run("C24", {
    onFrame: () => {
      most = Math.max(most, world.soot().length);
    },
  });
  assert.equal(world.ok.clicks, 1);
  assert.equal(most, 5);
  assertClean(world);
});

test("C24 stops chasing when the cat is taken mid-chase or on its way out", async () => {
  for (const [verb, nth] of [
    ["chase", 2],
    ["walkTo", 1],
  ]) {
    const world = setup();
    let taken = false;
    await world.run("C24", {
      onFrame: () => {
        if (!taken && count(world.cat.log, verb) === nth) {
          taken = true;
          world.cat.stop();
        }
      },
    });
    assert.ok(taken, verb);
    assert.equal(world.soot().length, 0);
    assert.ok(world.cat.x > 0 && world.cat.x < 1280, `${verb}: left where it stood`);
    assert.equal(count(world.cat.log, "walkTo"), verb === "walkTo" ? 1 : 0);
    assertClean(world);
  }
});

test("C24 leaves an open note alone and closes its own note when stopped", async () => {
  const busy = setup({ noteOpen: true });
  const { value } = await busy.run("C24");
  assert.match(value, /already open/);
  assert.equal(busy.layer(), undefined);

  const world = setup();
  await world.run("C24", { stopAt: 300 });
  assert.ok(world.log.includes("closeNote"));
  assert.equal(world.note.style.transform, "");
  assertClean(world);
});

test("C24 reports a note that never opens", async () => {
  const world = setup();
  world.window.homeEventRuntime.randomEventDefinitions[0].run = () => {};
  const { value } = await world.run("C24");
  assert.match(value, /could not open/);
  assertClean(world);
});

test("C24 reduced motion: fade entrance without fall, shake or flash; the cat scratches it shut and three sprites fade", async () => {
  const world = setup({ reduced: true });
  let most = 0;
  await world.run("C24", {
    onFrame: () => {
      assert.equal(world.note.style.transform, "");
      most = Math.max(most, world.soot().length);
    },
  });
  assert.equal(most, 3);
  assert.deepEqual(
    world.log.filter((entry) => typeof entry !== "string" && entry[0] !== "pack"),
    [],
  );
  assert.deepEqual(world.cat.log, ["cat", "setSprite:awake", "scratchShut", "chase"]);
  assert.equal(world.ok.clicks, 1);
  assertClean(world);
});

test("C27 runs continuously, drops several candies and smoke, and carries every candy to bed", async () => {
  for (const width of [375, 768, 1280, 1440]) {
    const world = setup({ width, random: () => 0.5 });
    let previous = null;
    let moving = 0;
    let puffs = 0;
    let carried = 0;
    await world.run("C27", {
      onFrame: () => {
        const sprite = centres(world.soot())[0];
        if (sprite && previous && sprite.x > 0 && sprite.x < width - 20) {
          assert.ok(sprite.x > previous.x, "no stop or stationary hop during the run");
          moving += 1;
        }
        previous = sprite;
        puffs = Math.max(puffs, world.pieces("intro-soot-puff").length);
        carried = Math.max(carried, world.cat.carried.length);
        for (const item of world.cat.carried) assert.equal(item.y, world.cat.y - 30);
      },
    });
    const expected = width < 560 ? 4 : 5;
    assert.ok(moving > 30);
    assert.ok(puffs > 0);
    assert.equal(carried, expected);
    assert.equal(count(world.cat.log, "pickUp"), expected);
    assert.equal(count(world.cat.log, "putDown"), expected);
    assert.equal(
      world.pieces("intro-soot-kept").length,
      expected,
      "delivery survives scene cleanup",
    );
    assert.equal(world.cat.carried.length, 0);
    assertClean(world);
  }
});

test("C27 cancellation or a cat interrupted while collecting leaves no undelivered props", async () => {
  for (const stopAt of [1000, 6500, 10000, 16000]) {
    const world = setup();
    await world.run("C27", { stopAt });
    assert.equal(world.pieces("intro-soot-kept").length, 0);
    assert.equal(world.pieces("intro-soot-candy").length, 0);
    assertClean(world);
  }
  const world = setup();
  let interrupted = false;
  await world.run("C27", {
    onFrame: () => {
      if (!interrupted && world.cat.log.includes("walkTo")) {
        interrupted = true;
        world.cat.stop();
      }
    },
  });
  assert.ok(interrupted);
  assert.equal(world.pieces("intro-soot-kept").length, 0);
  assertClean(world);
});

test("C27 reduced motion keeps a still vignette then delivers its three candies to bed", async () => {
  for (const width of [375, 768, 1280, 1440]) {
    const world = setup({ reduced: true, width });
    let candies = 0;
    let spriteAt = null;
    await world.run("C27", {
      onFrame: () => {
        candies = Math.max(candies, world.pieces("intro-soot-candy").length);
        const sprite = centres(world.soot())[0];
        if (sprite) {
          spriteAt ??= { x: sprite.x, y: sprite.y };
          assert.deepEqual({ x: sprite.x, y: sprite.y }, spriteAt, "the calm sprite stays still");
        }
        if (world.cat.log.includes("resident"))
          assert.equal(world.soot().length, 0, "delivery follows the vignette");
      },
    });
    assert.equal(candies, 3);
    assert.equal(count(world.cat.log, "resident"), 1);
    assert.equal(count(world.cat.log, "pickUp"), 3);
    assert.equal(count(world.cat.log, "putDown"), 3);
    assert.equal(world.cat.carried.length, 0);
    assert.equal(world.pieces("intro-soot-kept").length, 3);
    assertClean(world);
  }
});

test("C27 reduced-motion cancellation preserves the previous delivery and clears undelivered candy", async () => {
  for (const stopAt of [400, 1400, 3000, 6500]) {
    const world = setup({ reduced: true });
    const previous = world.document.createElement("span");
    previous.className = "intro-soot-kept";
    world.bed.append(previous);
    await world.run("C27", { stopAt });
    assert.equal(previous.isConnected, true, "the old delivery survives cancellation before bed");
    assert.equal(world.pieces("intro-soot-kept").length, 1);
    assert.equal(world.pieces("intro-soot-candy").length, 0);
    assertClean(world);
  }
});

test("C27 replay replaces the previous bed delivery across both motion settings", async () => {
  for (const reduced of [false, true]) {
    const first = setup({ reduced: !reduced });
    await first.run("C27");
    const previous = first.pieces("intro-soot-kept");
    const replay = setup({ reduced });
    // A new scene context on the same desktop inherits the kept decorations.
    replay.bed.append(...previous);
    await replay.run("C27");
    assert.ok(previous.every((node) => !node.isConnected));
    assert.equal(replay.pieces("intro-soot-kept").length, reduced ? 3 : 5);
    assertClean(replay);
  }
});

test("C27 kept candy anchors to the bed through resize, orientation and icon reflow without listeners", async () => {
  for (const reduced of [false, true]) {
    const world = setup({ reduced });
    const original = { ...world.bed.rect };
    await world.run("C27");
    const kept = world.pieces("intro-soot-kept");
    const styles = kept.map((node) => ({ left: node.style.left, top: node.style.top }));
    for (const node of kept) {
      assert.equal(node.parent, world.bed);
      assert.equal(node.style.position, "absolute");
      assert.match(node.style.left, /^calc\(50% \+ -?[\d.]+px\)$/);
      assert.match(node.style.top, /^calc\(50% \+ -?[\d.]+px\)$/);
      assert.equal(node.style.translate, "-50% -50%");
      assert.equal(node.style.pointerEvents, "none");
      assert.equal(node.getAttribute("aria-hidden"), "true");
    }
    for (const [width, height, left, top] of [
      [375, 812, 230, 500],
      [812, 375, 100, 120],
      [1280, 800, 500, 90],
    ]) {
      world.window.innerWidth = width;
      world.window.innerHeight = height;
      world.bed.rect = { ...original, left, top };
      world.window.dispatchEvent(new Event("resize"));
      world.window.dispatchEvent(new Event("orientationchange"));
      assert.ok(kept.every((node) => node.parent === world.bed && node.isConnected));
      assert.deepEqual(
        kept.map((node) => ({ left: node.style.left, top: node.style.top })),
        styles,
        "only the bed moves; its child offsets stay relative",
      );
      assert.deepEqual(
        world.bed.rect,
        { ...original, left, top },
        "delivery does not rewrite the bed geometry",
      );
    }
    assert.equal(world.listeners.added, 0, "CSS anchoring adds no window subscriptions");
    assert.equal(world.clock.pending(), 0, "no layout tracking loop survives the scene");
    assertClean(world);
  }
});

test("C27 without a real bed clears the trail without leaving an unanchored delivery", async () => {
  const world = setup({ reduced: true });
  const query = world.document.querySelector;
  world.document.querySelector = (selector) =>
    selector === "[data-neko-icon]" ? null : query(selector);
  await world.run("C27");
  assert.equal(count(world.cat.log, "pickUp"), 0);
  assert.equal(world.pieces("intro-soot-candy").length, 0);
  assert.equal(world.pieces("intro-soot-kept").length, 0);
  assertClean(world);
});

/** Points the page's pointer at a spot, as a real pointer event would. */
function point(world, type, x, y, pointerType = "mouse") {
  const event = new Event(type);
  Object.assign(event, { clientX: x, clientY: y, pointerType });
  world.window.dispatchEvent(event);
}

test("C76 sprites rain in, run from the pointer, and the cat chases those left off after 30 seconds", async () => {
  const world = setup();
  let landed = 0;
  let dashed = null;
  let catFrom = null;
  const catSpan = { left: Infinity, right: -Infinity, bottom: -Infinity };
  const { at } = await world.run("C76", {
    limit: 45000,
    onFrame: (now) => {
      if (world.cat.log.length) {
        catFrom ??= now;
        catSpan.left = Math.min(catSpan.left, world.cat.x);
        catSpan.right = Math.max(catSpan.right, world.cat.x);
        catSpan.bottom = Math.max(catSpan.bottom, world.cat.y);
      }
      if (now === 4000) {
        const [first] = centres(world.soot());
        landed = world.soot().length;
        dashed = { from: first, node: first.node };
        point(world, "pointermove", first.x + 50, first.y);
      }
      if (now === 4800) {
        const after = centres(world.soot()).find((sprite) => sprite.node === dashed.node);
        dashed.distance = after
          ? Math.hypot(after.x - dashed.from.x, after.y - dashed.from.y)
          : 999;
        point(world, "pointermove", -500, -500);
      }
    },
  });
  assert.equal(landed, 7);
  assert.ok(catFrom >= 30000, `the cat is not called before 30 s (${catFrom})`);
  assert.equal(world.cat.log[0], "resident");
  assert.ok(count(world.cat.log, "chase") <= 4, "two runs at most");
  assert.ok(
    catSpan.left >= 21 && catSpan.right <= 1259 && catSpan.bottom <= 739,
    `the cat stays on screen above the taskbar: ${JSON.stringify(catSpan)}`,
  );
  assert.ok(at < 40000, `done soon after (${at} ms)`);
  assert.ok(dashed.distance > 60, `dashed ${dashed.distance} px away`);
  assert.equal(world.soot().length, 0);
  assert.equal(world.listeners.added, world.listeners.removed, "pointer listeners removed");
  assertClean(world);
});

/** A sprite's distance from where it was, or Infinity once it is gone. */
function moved(world, sprite) {
  const now = centres(world.soot()).find((item) => item.node === sprite.node);
  return now ? Math.hypot(now.x - sprite.x, now.y - sprite.y) : Number.POSITIVE_INFINITY;
}

test("C76 a sprite pushed into the taskbar pops; one pushed past a side edge leaves", async () => {
  const world = setup();
  const outcomes = {};
  await world.run("C76", {
    limit: 40000,
    onFrame: (now) => {
      if (now === 4000) {
        outcomes.low = centres(world.soot()).reduce((a, b) => (b.y > a.y ? b : a)).node;
      }
      // Chased from straight above until it has nowhere to go but into the taskbar.
      const low = centres(world.soot()).find((item) => item.node === outcomes.low);
      if (now >= 4000 && now < 6000 && low) point(world, "pointermove", low.x, low.y - 30);
      if (now === 6000) {
        outcomes.popped = !outcomes.low.isConnected;
        point(world, "pointermove", -500, -500);
      }
      if (now === 6400) {
        const target = centres(world.soot())[0];
        outcomes.edge = target.node;
        // Its dash would end past the right edge of a narrow screen, so it leaves.
        world.window.innerWidth = target.x + 60;
        point(world, "pointerdown", target.x - 40, target.y, "touch");
      }
      if (now === 6416) world.window.innerWidth = 1280;
      if (now === 9504) outcomes.left = !outcomes.edge.isConnected;
    },
  });
  assert.equal(outcomes.popped, true);
  assert.equal(outcomes.left, true);
  assertClean(world);
});

test("C76 a tap sends a sprite dashing; a pointer that leaves the page is forgotten", async () => {
  const world = setup();
  const seen = {};
  await world.run("C76", {
    stopAt: 9000,
    onFrame: (now) => {
      if (now === 4000) {
        seen.tapped = centres(world.soot())[0];
        point(world, "pointerdown", seen.tapped.x + 40, seen.tapped.y, "touch");
      }
      // A dash covers 520 px/s; a wander at most 230 px/s.
      if (now === 4208) seen.dash = moved(world, seen.tapped);
      if (now === 6000) {
        seen.left = centres(world.soot())[0];
        point(world, "pointermove", seen.left.x + 40, seen.left.y);
        world.document.documentElement.dispatchEvent(new Event("pointerleave"));
      }
      if (now === 6208) seen.stayed = moved(world, seen.left);
    },
  });
  assert.ok(seen.dash > 80, `dashed ${seen.dash}`);
  assert.ok(seen.stayed < 60, `stayed ${seen.stayed}`);
  assertClean(world);
});

test("C76 needs no cat when the visitor has chased every sprite off", async () => {
  const world = setup();
  const { at } = await world.run("C76", {
    onFrame: (now) => {
      // A screen too narrow to dash across: each sprite the pointer nears leaves.
      if (now === 4000) world.window.innerWidth = 10;
      const sprite = centres(world.soot())[0];
      if (now >= 4000 && sprite) point(world, "pointermove", sprite.x - 40, sprite.y);
      if (now === 4800) world.window.innerWidth = 1280;
    },
  });
  assert.ok(at < 10000, `ends when the lawn is empty (${at} ms)`);
  assert.deepEqual(world.cat.log, []);
  assertClean(world);
});

test("C76 sprites run off by themselves when the cat is taken mid-stalk or mid-pounce", async () => {
  for (const nth of [1, 2]) {
    const world = setup();
    let taken = false;
    await world.run("C76", {
      limit: 45000,
      onFrame: () => {
        if (!taken && count(world.cat.log, "chase") === nth) {
          taken = true;
          world.cat.stop();
        }
      },
    });
    assert.ok(taken);
    assert.equal(count(world.cat.log, "chase"), nth, "it is not sent again");
    assert.equal(world.soot().length, 0);
    assertClean(world);
  }
});

test("C76 reduced motion: still sprites that fade, no pointer listeners", async () => {
  const world = setup({ reduced: true });
  let most = 0;
  const { at } = await world.run("C76", {
    onFrame: () => {
      most = Math.max(most, world.soot().length);
      for (const sprite of world.soot()) {
        const body = sprite.children[0];
        assert.equal(body.style.translate, "");
      }
    },
  });
  assert.equal(most, 7);
  assert.equal(world.listeners.added, 0);
  assert.ok(at >= 6800 && at < 7200, `calm form ends (${at} ms)`);
  assertClean(world);
});

test("the kit caps candies and smoke, refuses sprites past capacity, and clears on dispose", async () => {
  const world = setup();
  const kit = world.window.IntroSoot.createSootKit(world.ctx, {
    capacity: 2,
    maxCandies: 3,
    maxPuffs: 2,
  });
  assert.equal(world.layer().getAttribute("aria-hidden"), "true");
  assert.equal(world.layer().style.pointerEvents, "none");
  const first = kit.spawn({ x: 100, y: 100, wanders: false });
  kit.spawn({ x: 200, y: 100, wanders: false });
  assert.equal(kit.spawn({ x: 300, y: 100 }), null);
  assert.equal(first.el.getAttribute("aria-hidden"), "true");
  const spec = { x: 100, y: 100, size: 12, travel: [0, 10], fallMs: 200, holdMs: 50, fadeMs: 50 };
  const drops = [1, 2, 3, 4].map(() => kit.dropCandy(spec));
  const smoke = [1, 2, 3].map(() =>
    kit.driftPuff({ x: 1, y: 1, toX: 2, toY: 2, size: 20, ms: 100 }),
  );
  assert.equal(JSON.stringify(kit.counts()), JSON.stringify({ sprites: 2, candies: 3, puffs: 2 }));
  assert.equal(await drops[3], false);
  assert.equal(await smoke[2], false);
  kit.dispose();
  assert.equal(world.layer(), undefined);
  assert.equal(world.clock.animations.size, 0);
  assert.equal(first.alive, false);
  assert.equal(await first.gone, undefined);
  assert.equal(kit.spawn({ x: 1, y: 1 }), null);
  assert.equal(await first.hopTo(1, 1), "gone");
  assert.equal(await first.scurryTo(1, 1), "gone");
  assert.equal(await first.flee({ x: 0, y: 0 }), "gone");
  assert.equal(await first.squash(), false);
  await first.pop();
  world.finish();
});

test("the kit's ground line falls back to the viewport without a taskbar", () => {
  const world = setup({ height: 700 });
  assert.equal(world.window.IntroSoot.floorY(), 660);
  world.taskbar.rect = { left: 0, top: 0, width: 0, height: 0 };
  assert.equal(world.window.IntroSoot.floorY(), 700);
});

test("a sprite on the move sheds candies and smoke; a still one smoulders; a fleeing one is removed off screen", async () => {
  const world = setup();
  const kit = world.window.IntroSoot.createSootKit(world.ctx, { capacity: 3, maxCandies: 400 });
  const runner = kit.spawn({ x: 100, y: 600, wanders: false });
  const sitter = kit.spawn({ x: 600, y: 600, wanders: true });
  const shed = kit.follow(runner, { gap: [30, 30] });
  const smoulder = kit.follow(sitter, { gap: [30, 30] });
  const arrived = runner.scurryTo(900, 600, { speed: 400 });
  let candies = 0;
  let puffs = 0;
  let settled = false;
  arrived.then(() => (settled = true));
  for (let index = 0; index < 200 && !settled; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    world.clock.step();
    candies = Math.max(candies, world.pieces("intro-soot-candy").length);
    puffs = Math.max(puffs, world.pieces("intro-soot-puff").length);
  }
  assert.equal(await arrived, "arrived");
  assert.ok(candies > 0 && puffs > 0);
  const gone = runner.flee({ x: runner.x, y: runner.y });
  for (let index = 0; index < 400 && runner.alive; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    world.clock.step();
  }
  assert.equal(await gone, "gone");
  const placed = kit.placeCandy({ x: 10, y: 10, size: 12, travel: [0, 0], fallMs: 32 });
  for (let index = 0; index < 4; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    world.clock.step();
  }
  const candy = await placed;
  const eaten = candy.eat(48);
  for (let index = 0; index < 6; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    world.clock.step();
  }
  await eaten;
  // The scene ending aborts the trails' waits as well as the kit.
  world.finish();
  await Promise.all([shed, smoulder]);
  assert.equal(world.layer(), undefined);
});

test("a Stop anywhere in a cat event leaves nothing behind and no unheard rejection", async () => {
  const unheard = [];
  const listen = (reason) => unheard.push(reason);
  process.on("unhandledRejection", listen);
  try {
    const sweeps = {
      C24: { from: 400, to: 13000, step: 640 },
      C27: { from: 400, to: 20000, step: 976 },
      C76: { from: 29504, to: 37000, step: 496 },
    };
    for (const [id, { from, to, step }] of Object.entries(sweeps)) {
      for (let stopAt = from; stopAt <= to; stopAt += step) {
        const world = setup({ catOrigin: stopAt % 2 ? "awake" : "asleep" });
        await world.run(id, { stopAt, limit: 45000 });
        // Unhandled rejections are reported after the microtasks drain.
        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.deepEqual(unheard, [], `${id} stopped at ${stopAt} ms`);
        assertClean(world);
      }
    }
  } finally {
    process.off("unhandledRejection", listen);
  }
});

test("C76 adds exactly two sprites on phones, tablets and wide desktops in both motion modes", async () => {
  for (const width of [375, 768, 1280, 1440]) {
    for (const reduced of [false, true]) {
      const world = setup({ width, reduced });
      let most = 0;
      await world.run("C76", {
        stopAt: 5000,
        onFrame: () => {
          most = Math.max(most, world.soot().length);
        },
      });
      assert.equal(most, width < 560 ? 5 : 7);
      assertClean(world);
    }
  }
});

test("C24 claims the real actor awake before opening and throughout the fall, cancelling run and sleep", async () => {
  for (const asleep of [false, true]) {
    for (const reduced of [false, true]) {
      for (const cold of [false, true]) {
        const world = createSceneWorld({ reduced });
        world.lease.asleep = asleep;
        const { window, document, ctx } = world;
        const note = world.element("section");
        note.className = "window is-hidden";
        note.rect = { left: 100, top: 80, width: 280, height: 180 };
        note.style.getPropertyValue = (key) => note.style[key] ?? "";
        note.style.setProperty = (key, value) => (note.style[key] = value);
        note.style.removeProperty = (key) => delete note.style[key];
        document.body.append(note);
        const ok = world.element("button");
        document.getElementById = (id) => (id === "rohin-note-window" ? note : ok);
        const cat = ctx.cat();
        const previous = asleep || reduced ? cat.sleep() : cat.walkTo(900, 200);
        await world.pump(112);
        assert.notEqual(cat.sprite, "awake", "starts with a competing verb and pose");
        const from = [cat.x, cat.y];
        let opened = false;
        window.homeEventRuntime = {
          randomEventDefinitions: [
            {
              id: "rohin-os-note",
              run() {
                assert.equal(cat.sprite, "awake", "awake before the managed open");
                if (cold) window.setTimeout(() => note.classList.remove("is-hidden"), 120);
                else note.classList.remove("is-hidden");
                opened = true;
              },
            },
          ],
          closeManagedRandomEventWindow: () => note.classList.add("is-hidden"),
        };
        let run;
        window.IntroEvents = {
          define(id, handler) {
            if (id === "C24") run = handler;
          },
          load: async () => {},
        };
        window.IntroSoot = {
          between: (a, b) => (a + b) / 2,
          createSootKit: () => ({
            onFrame: () => {
              ctx.signal.throwIfAborted();
              return () => {};
            },
            play: (el, frames, options) =>
              ctx.animate(el, frames, options.duration, options).then(() => !ctx.signal.aborted),
          }),
        };
        vm.runInNewContext(eventSource, { window, document });
        const pending = run(ctx);
        const checked = pending.catch((error) => {
          if (error.name !== "AbortError") throw error;
        });
        for (let frame = 0; frame < (reduced ? (cold ? 12 : 4) : 20); frame += 1) {
          await world.pump(16);
          assert.equal(cat.sprite, "awake");
          assert.deepEqual([cat.x, cat.y], from, "no competing movement during entrance");
        }
        assert.ok(opened);
        assert.equal(note.style.visibility, "", "entrance is visible before stop");
        assert.equal(await previous, false, "previous verb lost its claim");
        world.control.abort();
        await checked;
        assert.equal(world.lease.image.parentNode, world.body);
        const finish = world.lease.calls.find(([name]) => name === "finish");
        assert.equal(finish[3].sleep, asleep, "handback retains the original bed/follow mode");
      }
    }
  }
});

test("C27 uses 200 px/s to the first actual candy, then 130 px/s including bed; calm stays at 100", async () => {
  for (const reduced of [false, true]) {
    for (const width of [375, 1280]) {
      const world = setup({ reduced, width });
      const create = world.window.IntroSoot.createSootKit;
      world.window.IntroSoot = {
        ...world.window.IntroSoot,
        createSootKit: (...args) => {
          const kit = create(...args);
          const place = kit.placeCandy;
          let calls = 0;
          kit.placeCandy = (...spec) => (++calls === 1 ? Promise.resolve(null) : place(...spec));
          return kit;
        },
      };
      await world.run("C27");
      const walks = world.cat.speeds
        .filter(([verb]) => verb === "walkTo")
        .map(([, speed]) => speed);
      const count = (reduced ? 3 : width < 560 ? 4 : 5) - 1;
      assert.deepEqual(walks, [reduced ? 100 : 200, ...Array(count).fill(reduced ? 100 : 130)]);
      assert.equal(world.pieces("intro-soot-kept").length, count);
      assertClean(world);
    }
  }
});
