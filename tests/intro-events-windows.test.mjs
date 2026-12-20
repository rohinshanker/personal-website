import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { desktopNeko } from "./helpers/intro-kit-world.mjs";

const sourceUrl = new URL("../scripts/home/intro-events/windows.js", import.meta.url);
const source = await readFile(sourceUrl, "utf8");

const FRAME_MS = 16;
const CLOSE_MS = 180;
const TIME_LIMIT_MS = 120000;
// Lets queued microtasks, such as mutation observer callbacks, run.
const tick = () => new Promise((resolve) => setImmediate(resolve));
// A JSON copy, so values made in the vm compare with deepEqual.
const plain = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const abortError = () => Object.assign(new Error("cancel"), { name: "AbortError" });

/**
 * windows.js in a vm context with a fake desktop, a fake scene and fake cats.
 * Time is fake and driven in order: every wait, frame and animation is a
 * timer, and run() fires the earliest timer once the event's microtasks have
 * settled. A window closed by the site plays a CLOSE_MS close before it is
 * hidden. `schedule(t, fn)` runs fn at time t (a visitor acting mid-gag).
 */
function fixture({
  awake = true,
  reduced = false,
  abortAt = Number.POSITIVE_INFINITY,
  dismissAt = Number.POSITIVE_INFINITY,
  random = 0.5,
  catAt = { x: 300, y: 300 },
  nativeMovement = false,
  movementTickMs = 700 / 6,
} = {}) {
  const events = new Map();
  const nodes = new Map();
  const actions = [];
  const cleanups = [];
  const observers = new Map();
  const timers = [];
  const enders = [];
  const closing = new Map();
  const state = { awake, ended: false };
  let time = 0;
  let order = 0;
  let alertSession = 0;
  let resident = null;

  const log = (...entry) => actions.push(entry);
  // Queues a class record on each observer of node, delivered as a microtask.
  const notify = (node, oldValue) => {
    for (const observer of [...(observers.get(node) ?? [])]) observer.record({ oldValue });
  };
  const at = (when, resolve, reject = () => {}) =>
    timers.push({ when, order: order++, resolve, reject });
  const settleClosing = () => {
    for (const [node, since] of closing) {
      if (time < since + CLOSE_MS) continue;
      closing.delete(node);
      node.classList.remove("is-closing");
      node.classList.add("is-hidden");
    }
  };
  // The kit's end: everything still pending rejects, as its verbs do.
  const end = () => {
    for (const timer of timers.splice(0)) timer.reject(abortError());
    for (const reject of enders.splice(0)) reject(abortError());
  };
  // As the kit's finish, clean-ups run once, newest first.
  const cleanUp = () => {
    for (const fn of cleanups.splice(0).reverse()) fn();
  };
  // The kit's Stop runs the clean-ups synchronously, in the same task.
  const abort = () => {
    ctx.signal.aborted = true;
    end();
    cleanUp();
  };
  // After the run has ended a leftover loop just stops.
  const frame = (ms) => {
    if (state.ended) return new Promise(() => {});
    if (ctx.signal.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => at(time + Math.max(0, ms), resolve, reject));
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const drive = async (promise) => {
    const outcome = { done: false };
    promise.then(
      (value) => Object.assign(outcome, { done: true, value }),
      (error) => Object.assign(outcome, { done: true, error }),
    );
    for (;;) {
      await flush();
      if (outcome.done) break;
      if (!timers.length) throw new Error("event stalled");
      timers.sort((a, b) => a.when - b.when || a.order - b.order);
      const next = timers.shift();
      time = Math.max(time, next.when);
      if (time > TIME_LIMIT_MS) throw new Error("event did not terminate");
      settleClosing();
      if (time >= dismissAt) {
        for (const node of nodes.values())
          if (node.isWindow && !node.classList.contains("is-hidden"))
            node.classList.add("is-closing");
      }
      next.resolve();
    }
    if ("error" in outcome) throw outcome.error;
    return outcome.value;
  };
  if (Number.isFinite(abortAt)) at(abortAt, abort);
  if (Number.isFinite(dismissAt)) at(dismissAt, () => {});

  function animation(target, keyframes, options) {
    const entry = {
      target,
      keyframes,
      options,
      cancelled: false,
      effect: { getKeyframes: () => keyframes },
      cancel() {
        entry.cancelled = true;
        entry.fail?.(abortError());
        log("cancel", target.id);
      },
    };
    const duration = typeof options === "number" ? options : (options?.duration ?? 0);
    entry.finished = new Promise((resolve, reject) => {
      entry.fail = reject;
      at(time + duration, resolve, reject);
    });
    entry.finished.catch(() => {});
    target.animations.push(entry);
    log("animate", target.id, plain(keyframes), plain(options));
    return entry;
  }

  function element(
    id,
    {
      width = 260,
      height = 140,
      left = 60,
      top = 100,
      hidden = true,
      app = null,
      classes = [],
      isWindow = true,
    } = {},
  ) {
    const classSet = new Set([...(hidden ? ["is-hidden"] : []), ...classes]);
    const attrs = new Map(app ? [["data-app-window", app]] : []);
    const listeners = [];
    const node = {
      id,
      app,
      isWindow,
      isConnected: true,
      offsetHeight: height,
      style: {},
      dataset: {},
      disabled: false,
      animations: [],
      classList: {
        contains: (key) => classSet.has(key),
        add: (...keys) => {
          const oldValue = [...classSet].join(" ");
          for (const key of keys) {
            if (key === "is-closing" && !classSet.has(key)) {
              closing.set(node, time);
              at(time + CLOSE_MS, () => {});
            }
            classSet.add(key);
          }
          notify(node, oldValue);
        },
        remove: (...keys) => {
          const oldValue = [...classSet].join(" ");
          for (const key of keys) {
            classSet.delete(key);
            if (key === "is-closing") closing.delete(node);
          }
          notify(node, oldValue);
        },
      },
      parentElement: { closest: () => null, append: () => {} },
      getBoundingClientRect: () => {
        const x = Number.parseFloat(node.style.left);
        const y = Number.parseFloat(node.style.top);
        const l = Number.isFinite(x) ? x : left;
        const t = Number.isFinite(y) ? y : top;
        return { width, height, left: l, top: t, right: l + width, bottom: t + height };
      },
      getAttribute: (key) => attrs.get(key) ?? null,
      hasAttribute: (key) => attrs.has(key),
      setAttribute: (key, value) => attrs.set(key, value),
      removeAttribute: (key) => attrs.delete(key),
      querySelectorAll: () => [],
      querySelector: (selector) => {
        if (selector === ".john-pork-phone") return phone;
        if (selector === "img" || node.noButton) return null;
        return button;
      },
      closest: () => node,
      cloneNode: () => element("probe", { width, height, left: 0, top: 0 }),
      remove: () => {},
      addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
      removeEventListener: (type, fn) => {
        const index = listeners.findIndex((entry) => entry.type === type && entry.fn === fn);
        if (index >= 0) listeners.splice(index, 1);
      },
      dispatch: (type, event) => {
        for (const entry of [...listeners]) if (entry.type === type) entry.fn(event);
      },
      listeners,
      animate: (keyframes, options) => animation(node, keyframes, options),
      getAnimations: () => node.animations.filter((entry) => !entry.cancelled),
    };
    const button = {
      id: `${id}-button`,
      disabled: false,
      getBoundingClientRect: node.getBoundingClientRect,
      closest: () => node,
      click: () => {
        log("click", id, time);
        node.classList.add("is-closing");
      },
    };
    const phone = {
      id: `${id}-phone`,
      animations: [],
      animate: (keyframes, options) => animation(phone, keyframes, options),
    };
    node.button = button;
    node.titleBar = { closest: (selector) => (selector === ".title-bar" ? node.titleBar : null) };
    node.controls = { closest: () => node.controls };
    nodes.set(id, node);
    return node;
  }
  for (const id of ["debug-system-alert-window", "rohin-update-window", "john-pork-window"])
    element(id);
  const status = { textContent: "Incoming call" };
  const icon = {
    id: "icon",
    getAttribute: () => null,
    style: {},
    rect: { left: 20, top: 400, width: 64, height: 70 },
    getBoundingClientRect: () => {
      const { left, top, width, height } = icon.rect;
      return { left, top, width, height, right: left + width, bottom: top + height };
    },
    querySelector: () => null,
  };
  let iconPresent = true;

  function makeCat(name, x, y, origin) {
    let token = 0;
    const claim = () => {
      token += 1;
      return token;
    };
    const cat = { name, x, y, origin, sprite: "awake", removed: false };
    const holds = (claimed) => claimed === token && !cat.removed;
    const moveTowards = (target, speed, until, done) => async (claimed) => {
      for (;;) {
        if (!holds(claimed)) return done.interrupted;
        if (until?.()) return done.ended;
        const dx = target().x - cat.x;
        const dy = target().y - cat.y;
        const distance = Math.hypot(dx, dy);
        if (distance <= 0.5) {
          if (nativeMovement && !reduced) await frame(movementTickMs);
          return done.arrived;
        }
        // Native movement discards excess time after each 100ms tick.
        if (nativeMovement && !reduced) await frame(movementTickMs);
        const step =
          nativeMovement && reduced
            ? distance
            : Math.min(distance, (speed * (nativeMovement ? 100 : FRAME_MS)) / 1000);
        cat.x += (dx / distance) * step;
        cat.y += (dy / distance) * step;
        if (!nativeMovement) await frame(FRAME_MS);
      }
    };
    Object.assign(cat, {
      chase: (target, { speed = 100, until } = {}) => {
        log("chase", name, speed, time);
        return moveTowards(() => target, speed, until, {
          interrupted: "interrupted",
          ended: "ended",
          arrived: "caught",
        })(claim());
      },
      walkTo: (tx, ty, { speed = 100, until } = {}) => {
        log("walkTo", name, tx, ty);
        return moveTowards(() => ({ x: tx, y: ty }), speed, until, {
          interrupted: false,
          ended: false,
          arrived: true,
        })(claim());
      },
      place: (px, py) => {
        cat.x = px;
        cat.y = py;
      },
      setSprite: (sprite) => {
        cat.sprite = sprite;
      },
      stop: () => {
        claim();
      },
      startle: async () => {
        const claimed = claim();
        log("startle", name, time);
        await frame(240);
        return holds(claimed);
      },
      awake: async (ms = 400) => {
        const claimed = claim();
        cat.sprite = "awake";
        await frame(ms);
        return holds(claimed);
      },
      click: async (_point, { side, taps = 1, frameMs = 90 } = {}) => {
        const claimed = claim();
        log("paw", name, side, taps, time);
        await frame(taps * 2 * frameMs);
        return holds(claimed);
      },
      scratch: async (side, { cycles = 3, frameMs = 110, onStrike, target } = {}) => {
        const claimed = claim();
        log("scratch", name, side, cycles, time);
        for (let cycle = 0; cycle < cycles; cycle += 1) {
          if (onStrike?.(cycle) === false) return false;
          if (target) ctx.fx.clawMarks(target.getBoundingClientRect(), side);
          await frame(4 * frameMs);
          if (!holds(claimed)) return false;
        }
        return true;
      },
      play: async (list, { frameMs = 100 } = {}) => {
        const claimed = claim();
        log("play", name, list.join());
        await frame(list.length * frameMs);
        return holds(claimed);
      },
      wash: async () => {
        const claimed = claim();
        log("wash", name);
        await frame(800);
        return holds(claimed);
      },
      hopTo: async (hx, hy) => {
        const claimed = claim();
        log("hop", name, hx, hy);
        cat.x = hx;
        cat.y = hy;
        await frame(260);
        return holds(claimed);
      },
      sleep: () => {
        const claimed = claim();
        const alternate = () => {
          if (!holds(claimed)) return;
          cat.sprite = cat.sprite === "sleep1" ? "sleep2" : "sleep1";
          at(time + 500, alternate);
        };
        at(time + 500, alternate);
        cat.sprite = "sleep1";
        log("sleep", name, time);
        // Sleeps until another verb or the end of the run.
        return new Promise((_, reject) => enders.push(reject));
      },
      exit: async (side) => {
        log("exit", name, side);
        cat.removed = true;
        return true;
      },
    });
    return cat;
  }

  const ctx = {
    reduced,
    detail: {},
    signal: { aborted: false },
    wait: async (ms) => frame(Math.max(0, ms)),
    animate: async (target, keyframes, ms, options) => {
      animation(target, keyframes, options);
      await frame(ms);
    },
    own: (entry) => entry,
    frames: async (step) => {
      for (;;) {
        await frame(FRAME_MS);
        const result = step(FRAME_MS);
        if (result !== undefined) return result;
      }
    },
    clean: (fn) => cleanups.push(fn),
    add: (node) => node,
    home: () => ({ x: 100, y: 700 }),
    resident: async () => {
      log("resident", time);
      if (!resident) {
        const asleep = !state.awake;
        resident = asleep
          ? makeCat("resident", 100, 700, "asleep")
          : makeCat("resident", catAt.x, catAt.y, "awake");
        if (asleep) await frame(1000);
      }
      return resident;
    },
    guest: (where) => {
      log("guest", where.side, where.at);
      return makeCat("guest", where.side === "left" ? -42 : 1322, where.at, "guest");
    },
    fx: {
      clawMarks: (rect, side) => log("marks", side, plain(rect)),
      tapRing: (point) => log("ring", point),
      dust: (x, y, options) => log("dust", x, y, plain(options?.colors)),
      hit: (node) => log("hit", node.id),
      shake: (options) => log("shake", plain(options)),
    },
    // The kit's walk-up-and-scratch takes three seconds, then runs the close.
    scratchShut: async (_cat, win, { isOpen, dismiss }) => {
      log("scratchShut", win.id, time);
      await ctx.wait(3000);
      if (!isOpen()) return "visitor";
      dismiss();
      return "scratched";
    },
  };
  const eventIds = {
    "debug-system-alert-operation-unsupported": "debug-system-alert-window",
    "rohin-os-update": "rohin-update-window",
    "john-pork": "john-pork-window",
  };
  const window = {
    innerWidth: 1280,
    innerHeight: 800,
    IntroEvents: { define: (id, fn) => events.set(id, fn) },
    IntroFx: { CHROME_COLORS: ["chrome"], DUST_COLORS: ["dust"] },
    homeNeko: { NEKO_GAIT: desktopNeko.NEKO_GAIT, isNekoRandomEventBoostActive: () => state.awake },
    homeEventRuntime: {
      randomEventDefinitions: Object.entries(eventIds).map(([id, target]) => ({
        id,
        run: () => {
          log("open", id, time);
          const node = nodes.get(target);
          if (id === "debug-system-alert-operation-unsupported") {
            alertSession += 1;
            node.dataset.alertId = "operation-unsupported";
            // The site places it with an inline translate as it opens.
            node.style.translate = "0 0";
          }
          node.classList.remove("is-hidden", "is-closing");
        },
      })),
      closeManagedRandomEventWindow: (node) => node.classList.add("is-closing"),
    },
    homeEventPrompts: {
      getDebugSystemAlertSession: () => alertSession,
      closeDebugSystemAlert: () => {
        log("owner-alert-close");
        const win = nodes.get("debug-system-alert-window");
        win.classList.remove("is-closing");
        win.classList.add("is-hidden");
        delete win.dataset.alertId;
      },
    },
    homeWindows: {
      getAppWindow: (id) => nodes.get(id),
      setWindowOpen: (id, _open, placement) => {
        const win = nodes.get(id);
        placement(win);
        win.classList.remove("is-hidden");
        log("launch", id);
      },
      closeAppWindow: (id) => nodes.get(id).classList.add("is-closing"),
    },
  };
  const document = {
    createElement: () => ({
      content: { ownerDocument: { importNode: (win) => win.cloneNode(true) } },
    }),
    hidden: false,
    getElementById: (id) => {
      if (id === "rohin-update-later") return nodes.get("rohin-update-window").button;
      if (id === "john-pork-decline") return nodes.get("john-pork-window").button;
      if (id === "john-pork-status") return status;
      return nodes.get(id) ?? null;
    },
    querySelectorAll: (selector) =>
      selector === ".desktop-icon[data-app]"
        ? iconPresent
          ? [...nodes.values()]
              .filter(
                (node) =>
                  node.id !== "probe" &&
                  node.isWindow &&
                  ![
                    "debug-system-alert-window",
                    "john-pork-window",
                    "rohin-update-window",
                  ].includes(node.id),
              )
              .map((node) => ({
                disabled: false,
                isConnected: true,
                getAttribute: (key) => (key === "data-app" ? node.id : null),
              }))
          : []
        : [...nodes.values()].filter(
            (node) => node.id !== "probe" && (selector === ".window" || node.app),
          ),
    querySelector: (selector) =>
      selector === ".taskbar"
        ? (nodes.get("taskbar") ?? {
            getBoundingClientRect: () => ({ top: window.innerHeight - 52 }),
          })
        : iconPresent
          ? icon
          : null,
  };
  vm.runInNewContext(
    source,
    {
      window,
      document,
      performance: { now: () => time },
      getComputedStyle: (node) => ({
        top: node.computedTop ?? `${node.getBoundingClientRect().top}px`,
      }),
      Math: Object.assign(Object.create(Math), { random: () => random }),
      MutationObserver: class {
        constructor(callback) {
          this.callback = callback;
          this.queue = [];
        }
        observe(node) {
          this.node = node;
          if (!observers.has(node)) observers.set(node, new Set());
          observers.get(node).add(this);
        }
        record(entry) {
          this.queue.push(entry);
          if (this.queue.length === 1)
            queueMicrotask(() => {
              if (this.queue.length) this.callback(this.takeRecords());
            });
        }
        takeRecords() {
          return this.queue.splice(0);
        }
        disconnect() {
          observers.get(this.node)?.delete(this);
          this.queue = [];
        }
      },
    },
    { filename: fileURLToPath(sourceUrl) },
  );
  return {
    ctx,
    window,
    document,
    nodes,
    actions,
    element,
    icon,
    status,
    state,
    removeIcon: () => {
      iconPresent = false;
    },
    schedule: (when, fn) => at(when, fn),
    abort,
    resident: () => resident,
    kinds: () => actions.map((entry) => entry[0]),
    count: (kind) => actions.filter((entry) => entry[0] === kind).length,
    find: (kind) => actions.find((entry) => entry[0] === kind),
    run: async (id) => {
      try {
        return await drive(events.get(id)(ctx));
      } finally {
        end();
        state.ended = true;
        cleanUp();
        await flush();
      }
    },
    events,
    now: () => time,
  };
}

const appWindow = (f, id, options = {}) =>
  f.element(id, { app: id, classes: ["app-window"], hidden: false, ...options });

test("registers exactly the seven stream W candidates", () => {
  assert.deepEqual([...fixture().events.keys()], ["C01", "C06", "C05", "C09", "C10", "C13", "C15"]);
});

// --- C01 ---------------------------------------------------------------------

test("C01 lets the alert be read, then the resident scratches it shut with its own OK", async () => {
  for (const awake of [true, false]) {
    const f = fixture({ awake });
    await f.run("C01");
    assert.deepEqual(f.kinds(), ["open", "resident", "scratchShut", "click"]);
    assert.equal(f.find("resident")[1], 800);
    assert.equal(f.find("scratchShut")[1], "debug-system-alert-window");
    assert.equal(f.find("click")[1], "debug-system-alert-window");
  }
});
test("C01 leaves the cat alone when the visitor answers before it stirs", async () => {
  const f = fixture({ dismissAt: 500 });
  await f.run("C01");
  assert.equal(f.count("resident") + f.count("click"), 0);
});
test("C01 never presses OK after the visitor answered during the scratch", async () => {
  const f = fixture({ dismissAt: 2000 });
  await f.run("C01");
  assert.equal(f.count("scratchShut"), 1);
  assert.equal(f.count("click"), 0);
});
test("C01 treats a disabled OK as answered", async () => {
  const f = fixture();
  f.nodes.get("debug-system-alert-window").button.disabled = true;
  await f.run("C01");
  assert.equal(f.count("click"), 0);
});

test("C01 gives up an alert that never opens and still closes it on the way out", async () => {
  const f = fixture();
  f.window.homeEventRuntime.randomEventDefinitions[0].run = () => {};
  assert.equal(await f.run("C01"), undefined);
  assert.equal(f.now(), 5000);
  assert.equal(f.count("resident"), 0);
  assert.equal(f.count("owner-alert-close"), 1);
});
test("C01 and C13 leave an alert with no OK to the visitor", async () => {
  for (const id of ["C01", "C13"]) {
    const f = fixture();
    alertWin(f).noButton = true;
    assert.equal(await f.run(id), undefined);
    assert.equal(f.count("resident"), 0);
  }
});

// --- C06 ---------------------------------------------------------------------

test("C06 aborts before the cat sets off when all space is occupied", async () => {
  const f = fixture();
  f.element("image-tools");
  f.element("obstacle", { width: 1280, height: 800, left: 0, top: 0, hidden: false });
  assert.match(await f.run("C06"), /No safe space/);
  assert.equal(f.count("launch") + f.count("resident"), 0);
});
test("C06 needs a desktop launcher", async () => {
  const f = fixture();
  f.element("image-tools");
  f.removeIcon();
  assert.match(await f.run("C06"), /No safe space/);
  assert.equal(f.count("resident"), 0);
});
test("C06 walks beside the icon, taps it twice while it shows selected, and opens the app clear", async () => {
  for (const awake of [true, false]) {
    const f = fixture({ awake });
    const win = f.element("image-tools");
    f.element("obstacle", { width: 600, height: 650, left: 0, top: 0, hidden: false });
    f.icon.style.background = "kept";
    const seen = [];
    const resident = f.ctx.resident;
    f.ctx.resident = async () => {
      const cat = await resident();
      const click = cat.click;
      cat.click = async (...args) => {
        seen.push({ ...f.icon.style });
        return click(...args);
      };
      return cat;
    };
    assert.match(await f.run("C06"), /Opened image-tools/);
    const walk = f.find("walkTo");
    assert.equal(walk[2], 20 + 64 + 18);
    const paw = f.find("paw");
    assert.deepEqual(paw.slice(2, 4), ["left", 2]);
    assert.equal(seen[0].background, "rgba(0, 0, 128, 0.35)");
    assert.equal(seen[0].outline, "1px dotted #fff");
    assert.deepEqual(f.icon.style, {
      background: "kept",
      outline: undefined,
      outlineOffset: undefined,
    });
    assert.ok(f.kinds().indexOf("launch") > f.kinds().indexOf("paw"));
    assert.ok(Number.parseFloat(win.style.left) >= 612);
    assert.equal(f.count("walkTo"), 1, "the kit, not the event, walks the cat home");
  }
});
test("C06 stands left of an icon at the right edge and taps with the right paw", async () => {
  const f = fixture();
  f.element("image-tools");
  f.icon.rect.left = 1210;
  await f.run("C06");
  assert.equal(f.find("walkTo")[2], 1210 - 18);
  assert.equal(f.find("paw")[2], "right");
});
test("C06 rechecks the desktop after the walk and after the taps", async () => {
  for (const when of ["walk", "tap"]) {
    const f = fixture();
    f.element("image-tools");
    const resident = f.ctx.resident;
    f.ctx.resident = async () => {
      const cat = await resident();
      const verb = when === "walk" ? "walkTo" : "click";
      const original = cat[verb];
      cat[verb] = async (...args) => {
        const result = await original(...args);
        f.element("new-user-window", { width: 1280, height: 800, left: 0, top: 0, hidden: false });
        return result;
      };
      return cat;
    };
    assert.match(await f.run("C06"), /desktop changed/);
    assert.equal(f.count("launch"), 0);
  }
});
test("C06 gives up when the cat is taken mid-walk or mid-tap", async () => {
  for (const verb of ["walkTo", "click"]) {
    const f = fixture();
    f.element("image-tools");
    const resident = f.ctx.resident;
    f.ctx.resident = async () => {
      const cat = await resident();
      cat[verb] = async () => false;
      return cat;
    };
    assert.match(await f.run("C06"), /called away/);
    assert.equal(f.count("launch"), 0);
  }
});
test("C06 waits for the retro open and closes its app on Stop", async () => {
  const f = fixture();
  const win = f.element("image-tools");
  const open = f.window.homeWindows.setWindowOpen;
  f.window.homeWindows.setWindowOpen = (...args) => {
    open(...args);
    win.classList.add("is-opening");
  };
  const run = f.run("C06");
  f.schedule(6000, f.abort);
  await assert.rejects(run, { name: "AbortError" });
  assert.equal(f.count("launch"), 1);
  assert.equal(win.classList.contains("is-closing"), true);
});
test("C06 conservatively refuses a mid-opening user window", async () => {
  const f = fixture();
  f.element("image-tools");
  f.element("moving-user-window", { hidden: false, classes: ["is-opening"] });
  assert.match(await f.run("C06"), /No safe space/);
  assert.equal(f.count("launch") + f.count("resident"), 0);
});

test("C06 refuses an app too big for the screen", async () => {
  const f = fixture();
  f.element("image-tools", { width: 1270 });
  assert.match(await f.run("C06"), /No safe space/);
});
test("C06 keeps the first recorded sizing when the manager places the app twice", async () => {
  const f = fixture();
  const win = f.element("image-tools");
  win.style.width = "auto";
  f.window.homeWindows.setWindowOpen = (_id, _open, placement) => {
    placement(win);
    placement(win);
    win.classList.remove("is-hidden");
  };
  await f.run("C06");
  assert.equal(win.style.width, "260px");
  win.classList.add("is-hidden");
  await tick();
  assert.equal(win.style.width, "auto");
});

// --- C05 ---------------------------------------------------------------------

const rotateOf = (frame) => Number.parseFloat(frame.rotate);
const animationsOn = (f, id) => f.actions.filter((a) => a[0] === "animate" && a[1] === id);

test("C05 hangs an open app window by a top corner, swings it, and a scratch snaps it level", async () => {
  const f = fixture();
  const win = appWindow(f, "paint", { left: 400, top: 200, width: 360, height: 240 });
  win.style.rotate = "1deg";
  win.style.transformOrigin = "kept";
  assert.equal(await f.run("C05"), "Straightened paint.");
  const [swing, ...rest] = animationsOn(f, "paint");
  const tilt = rotateOf(swing[2].at(-1));
  // Math.random 0.5: wants 11.5 degrees, hanging from the top left (right side drops).
  assert.equal(tilt, 11.5);
  assert.deepEqual(
    swing[2].map(rotateOf),
    [0, 1.5, 0.7, 1.18, 0.93, 1].map((k) => Number((tilt * k).toFixed(2))),
  );
  const repair = rest.at(-1)[2].map(rotateOf);
  assert.deepEqual(repair, [tilt, -tilt * 0.32, tilt * 0.12, 0]);
  const scratch = f.find("scratch");
  assert.deepEqual(scratch.slice(2, 4), ["left", 2]);
  assert.equal(f.count("marks"), 2);
  assert.equal(f.count("hit"), 2);
  assert.equal(f.count("ring"), 1);
  assert.equal(win.style.rotate, "1deg");
  assert.equal(win.style.transformOrigin, "kept");
  assert.equal(f.count("walkTo"), 0, "the kit, not the event, ends the cat");
});
const UNTILTED = ["minesweeper", "snake-rules", "clash-royale", "administrator-alert"];
test("C05 never tilts games, their companions, dialogs or alerts", async () => {
  const f = fixture();
  for (const id of UNTILTED) appWindow(f, id);
  appWindow(f, "alert-like", { classes: ["app-window", "random-event-window"] });
  f.element("image-tools", { app: "image-tools" });
  assert.equal(await f.run("C05"), "Straightened image-tools.");
  assert.equal(f.count("launch"), 1);
  for (const id of [...UNTILTED, "alert-like"]) assert.equal(animationsOn(f, id).length, 0, id);
});
test("C05 leaves a window that is still opening alone", async () => {
  const f = fixture();
  appWindow(f, "opening", { classes: ["app-window", "is-opening"] });
  f.element("image-tools", { app: "image-tools" });
  assert.match(await f.run("C05"), /No window to tilt/);
  assert.equal(animationsOn(f, "opening").length, 0);
});
test("C05 opens Image Tools clear of everything when no app window is open, and keeps it", async () => {
  const f = fixture();
  const win = f.element("image-tools", { app: "image-tools" });
  assert.equal(await f.run("C05"), "Straightened image-tools.");
  assert.equal(f.count("launch"), 1);
  assert.equal(win.classList.contains("is-hidden"), false);
  assert.equal(win.classList.contains("is-closing"), false);
});
test("C05 reports when there is nothing to tilt and no room to open one", async () => {
  const f = fixture();
  f.element("image-tools");
  f.element("obstacle", { width: 1280, height: 800, left: 0, top: 0, hidden: false });
  assert.match(await f.run("C05"), /No window to tilt/);
  assert.equal(f.count("resident"), 0);
});
test("C05 reports an Image Tools too big to hang", async () => {
  const f = fixture();
  const win = f.element("image-tools", { width: 1256, height: 736, left: 12, top: 12 });
  const open = f.window.homeWindows.setWindowOpen;
  f.window.homeWindows.setWindowOpen = (id, flag, placement) => {
    open(id, flag, placement);
    // The site fills the screen with it regardless of the plan.
    win.style.left = "0px";
    win.style.top = "0px";
  };
  assert.match(await f.run("C05"), /no room to hang/);
});
test("C05 keeps the whole swing on screen, hanging from whichever corner fits", async () => {
  for (const random of [0.1, 0.5, 0.9])
    for (const left of [0, 300, 1280 - 360]) {
      const f = fixture({ random });
      const win = appWindow(f, "paint", { left, top: 300, width: 360, height: 240 });
      let origin = null;
      f.schedule(100, () => {
        origin = win.style.transformOrigin;
      });
      await f.run("C05");
      const swing = animationsOn(f, "paint")[0][2];
      const peak = swing.map(rotateOf).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
      // A clockwise tilt hangs from the top left; an anticlockwise one from the top right.
      assert.equal(origin, peak > 0 ? "12px 8px" : "348px 8px");
      assert.ok(Math.abs(rotateOf(swing.at(-1))) >= 4, `tilt ${random} ${left}`);
      const radians = (peak * Math.PI) / 180;
      const pivotX = left + (peak > 0 ? 12 : 360 - 12);
      const pivotY = 308;
      for (const [x, y] of [
        [left, 300],
        [left + 360, 300],
        [left + 360, 540],
        [left, 540],
      ]) {
        const dx = x - pivotX;
        const dy = y - pivotY;
        const px = pivotX + dx * Math.cos(radians) - dy * Math.sin(radians);
        const py = pivotY + dx * Math.sin(radians) + dy * Math.cos(radians);
        assert.ok(px >= -0.01 && px <= 1280.01 && py >= -0.01 && py <= 800.01, `${random} ${left}`);
      }
    }
});
test("C05 creaks while it waits for the cat, and the calm form only sits a little off-level", async () => {
  const far = fixture({ catAt: { x: 1200, y: 700 } });
  appWindow(far, "paint", { left: 20, top: 20 });
  await far.run("C05");
  const creaks = animationsOn(far, "paint").filter(
    (a) => a[2].length === 4 && a[2][1].offset === 0.3,
  );
  assert.ok(creaks.length >= 1);

  const calm = fixture({ reduced: true, catAt: { x: 1200, y: 700 } });
  const win = appWindow(calm, "paint", { left: 20, top: 20 });
  const seen = [];
  const resident = calm.ctx.resident;
  calm.ctx.resident = async () => {
    seen.push(win.style.rotate);
    return resident();
  };
  await calm.run("C05");
  assert.deepEqual(seen, ["3deg"]);
  assert.ok(calm.find("chase")[3] >= 1500, "seen crooked before the cat comes");
  const moves = animationsOn(calm, "paint");
  assert.equal(moves.length, 1, "only the snap back, which the scene shortens");
});
test("C05 stands under the low corner when the low side has no room beside it", async () => {
  // Hanging from the top left, the right side drops against the screen's right edge.
  const f = fixture();
  appWindow(f, "paint", { left: 980, top: 100, width: 300, height: 200 });
  await f.run("C05");
  assert.ok(rotateOf(animationsOn(f, "paint")[0][2].at(-1)) >= 4);
  assert.equal(f.find("scratch")[2], "top");
  assert.equal(f.find("marks")[1], "bottom");
});
test("C05 stands as near as the screen allows when neither spot fits", async () => {
  // Random 0.1 hangs it from the top right, so its left side drops.
  for (const [left, random, claw] of [
    [980, 0.5, "left"],
    [0, 0.1, "right"],
  ]) {
    const f = fixture({ random });
    appWindow(f, "paint", { left, top: 548, width: 300, height: 200 });
    await f.run("C05");
    assert.equal(f.find("scratch")[2], claw);
    const { x, y } = f.resident();
    assert.ok(x >= 21 && x <= 1280 - 21 && y <= 800 - 52 - 21);
  }
});
test("C05 leaves the cat in bed while it sits up if the visitor closes the window", async () => {
  const f = fixture({ awake: false });
  const win = appWindow(f, "paint", { left: 20, top: 20 });
  f.schedule(1500, () => win.classList.add("is-closing"));
  assert.equal(await f.run("C05"), "visitor");
  assert.equal(f.count("chase") + f.count("scratch"), 0);
});
test("C05 stops raking when the visitor closes the window between strikes", async () => {
  const f = fixture({ catAt: { x: 300, y: 260 } });
  const win = appWindow(f, "paint", { left: 20, top: 20 });
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    const scratch = cat.scratch;
    cat.scratch = (...args) => {
      f.schedule(f.now() + 100, () => win.classList.add("is-closing"));
      return scratch(...args);
    };
    return cat;
  };
  assert.equal(await f.run("C05"), "visitor");
  assert.equal(f.count("marks"), 1);
  assert.equal(f.count("ring"), 0);
});
test("C05 lets the visitor straighten it first by taking its title bar", async () => {
  const f = fixture({ catAt: { x: 1200, y: 700 } });
  const win = appWindow(f, "paint", { left: 20, top: 20 });
  win.style.rotate = "";
  f.schedule(2000, () => {
    win.dispatch("pointerdown", { target: win.controls });
    assert.notEqual(win.style.rotate, "", "the close button does not count");
    win.dispatch("pointerdown", { target: win.titleBar });
    assert.equal(win.style.rotate, "");
    // Once it is the visitor's, a second grab changes nothing.
    win.style.rotate = "2deg";
    win.dispatch("pointerdown", { target: win.titleBar });
    assert.equal(win.style.rotate, "2deg");
    win.style.rotate = "";
  });
  assert.equal(await f.run("C05"), "visitor");
  assert.equal(f.count("scratch"), 0);
  assert.equal(f.count("startle"), 1);
  assert.equal(win.listeners.length, 0);
});
test("C05 lets the visitor take a resize corner too", async () => {
  const f = fixture({ catAt: { x: 1200, y: 700 } });
  const win = appWindow(f, "paint", {
    left: 20,
    top: 20,
    classes: ["app-window", "is-resize-hover"],
  });
  f.schedule(2000, () => win.dispatch("pointerdown", { target: {} }));
  assert.equal(await f.run("C05"), "visitor");
});
test("C05 stays crooked while a window the visitor closed plays its close, then restores it", async () => {
  const f = fixture({ catAt: { x: 1200, y: 700 } });
  const win = appWindow(f, "paint", { left: 20, top: 20 });
  let duringClose = null;
  f.schedule(2000, () => win.classList.add("is-closing"));
  f.schedule(2100, () => {
    duringClose = win.style.rotate;
  });
  assert.equal(await f.run("C05"), "visitor");
  assert.notEqual(duringClose, undefined);
  assert.equal(win.style.rotate, undefined);
  assert.equal(f.count("startle"), 1);
});
test("C05 is stopped mid-scratch without the snap, and restores the window", async () => {
  const f = fixture({ catAt: { x: 300, y: 260 } });
  const win = appWindow(f, "paint", { left: 20, top: 20 });
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    const scratch = cat.scratch;
    cat.scratch = async (...args) => {
      f.abort();
      return scratch(...args);
    };
    return cat;
  };
  await assert.rejects(f.run("C05"), { name: "AbortError" });
  assert.equal(f.count("ring"), 0);
  assert.equal(win.style.rotate, undefined);
  assert.equal(win.style.transformOrigin, undefined);
});
test("C05 follows a window the manager moves", async () => {
  const f = fixture({ catAt: { x: 1200, y: 700 } });
  const win = appWindow(f, "paint", { left: 20, top: 20 });
  win.style.left = "20px";
  win.style.top = "20px";
  f.schedule(1500, () => {
    win.style.left = "220px";
  });
  await f.run("C05");
  assert.ok(f.resident().x > 220, "the cat stands by the moved window");
});
test("C05 is interrupted if the cat is taken from it", async () => {
  const f = fixture();
  appWindow(f, "paint", { left: 20, top: 20 });
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    cat.scratch = async () => false;
    return cat;
  };
  assert.equal(await f.run("C05"), "interrupted");
});

// --- C09 ---------------------------------------------------------------------

const update = (f) => f.nodes.get("rohin-update-window");
// Later's stand: 36 px right of and 12 px below the button's centre (190, 170).
const LATER_STAND = { x: 226, y: 182 };

test("C09: an awake cat watches, sets off at two seconds, sits, and presses Later at four", async () => {
  const f = fixture({ catAt: { x: 300, y: 300 } });
  const message = await f.run("C09");
  assert.equal(f.find("resident")[1], 0);
  assert.ok(Math.abs(f.find("chase")[3] - 2000) < 0.001);
  assert.equal(f.find("chase")[2], 100, "normal walking speed");
  const paw = f.find("paw");
  assert.deepEqual(paw.slice(2, 4), ["left", 1]);
  assert.ok(paw[4] >= 4000 && paw[4] < 4100, `pressed at ${paw[4]}`);
  assert.ok(f.find("click")[2] > paw[4]);
  assert.match(message, /reached Later \d+ ms after the prompt opened, from 139 px away\./);
  assert.equal(update(f).classList.contains("is-closing"), true, "it ends as the close starts");
});
test("C09 keeps feasible native walks on time with a human head start", async () => {
  for (const movementTickMs of [100, 700 / 6, 400 / 3, 1300 / 12])
    for (const reduced of [false, true]) {
      const f = fixture({
        nativeMovement: true,
        movementTickMs,
        reduced,
        catAt: { x: LATER_STAND.x + 200, y: LATER_STAND.y },
      });
      await f.run("C09");
      assert.ok(f.find("chase")[3] >= 1000);
      assert.equal(f.find("chase")[2], 100);
      assert.ok(Math.abs(f.find("paw")[4] - 4000) < 0.001);
    }
});
test("C09: a long walk sets off earlier, never before one second, and is late rather than fast", async () => {
  for (const [from, setOff] of [
    [{ x: LATER_STAND.x + 200, y: LATER_STAND.y }, 1200],
    [{ x: 1200, y: 700 }, 1000],
  ]) {
    const f = fixture({ catAt: from });
    await f.run("C09");
    assert.ok(Math.abs(f.find("chase")[3] - setOff) < 0.001);
    assert.ok(f.actions.filter((a) => a[0] === "chase").every((a) => a[2] === 100));
  }
});
test("C09: a sleeping cat stays in bed until it must sit up and go", async () => {
  const f = fixture({ awake: false });
  const message = await f.run("C09");
  // From the bed (100, 700) the walk is about 5.3 s: it sits up at once and sets off at one second.
  assert.equal(f.find("resident")[1], 0);
  assert.equal(f.find("chase")[3], 1000);
  assert.match(message, /reached Later (6[0-9]{3}) ms/);
  const near = fixture({ awake: false });
  update(near).style.top = "600px";
  update(near).style.left = "0px";
  await near.run("C09");
  assert.equal(near.find("resident")[1], 1000);
  assert.equal(near.find("chase")[3], 2000);
});
test("C09: the visitor answering first leaves a sleeping cat in bed and startles an awake one", async () => {
  // Near the bed it would only sit up at one second.
  const asleep = fixture({ awake: false, dismissAt: 500 });
  update(asleep).style.top = "600px";
  update(asleep).style.left = "0px";
  assert.equal(await asleep.run("C09"), "visitor");
  assert.equal(asleep.count("resident"), 0);
  for (const at of [500, 2500, 3600]) {
    const f = fixture({ dismissAt: at });
    assert.equal(await f.run("C09"), "visitor");
    assert.equal(f.count("startle"), 1, `at ${at}`);
    assert.equal(f.count("paw"), 0);
  }
});
test("C09 and C10 never close again a window the visitor is closing, which would restart its close", async () => {
  for (const [id, win, awake] of [
    ["C09", "rohin-update-window", false],
    ["C09", "rohin-update-window", true],
    ["C10", "john-pork-window", true],
  ]) {
    for (const [options, closes] of [
      [{ dismissAt: 500 }, 0],
      [{ abortAt: 500 }, 1],
    ]) {
      const f = fixture({ awake, ...options });
      // Away from the bed, a sleeping cat is still in it when the visitor answers,
      // and the run ends while the prompt plays its close.
      Object.assign(f.nodes.get(win).style, { top: "600px", left: "0px" });
      const runtime = f.window.homeEventRuntime;
      const close = runtime.closeManagedRandomEventWindow;
      let calls = 0;
      runtime.closeManagedRandomEventWindow = (node) => {
        calls += 1;
        close(node);
      };
      await f.run(id).catch((error) => assert.equal(error.name, "AbortError"));
      const label = `${id} awake ${awake} ${JSON.stringify(options)}`;
      assert.equal(calls, closes, label);
      if (!awake && closes === 0) assert.ok(f.now() < 500 + CLOSE_MS, `${label}: ended mid-close`);
      const { classList } = f.nodes.get(win);
      assert.ok(classList.contains("is-closing") || classList.contains("is-hidden"), label);
    }
  }
});
test("C09: a disabled Later counts as answered, and a press the visitor beats is not repeated", async () => {
  const f = fixture();
  update(f).button.disabled = true;
  await f.run("C09");
  assert.equal(f.count("click"), 0);
  const beaten = fixture({ dismissAt: 4050 });
  assert.equal(await beaten.run("C09"), "visitor");
  assert.equal(beaten.count("paw"), 1);
  assert.equal(beaten.count("click"), 0);
});
test("C09: the cat follows a prompt the visitor drags while it waits", async () => {
  const f = fixture({ catAt: { x: 300, y: 300 } });
  f.schedule(3700, () => {
    update(f).style.left = "460px";
  });
  await f.run("C09");
  assert.ok(f.count("chase") >= 2);
  assert.ok(f.resident().x > 600);
});
test("C09 Stop closes the prompt and presses nothing", async () => {
  const f = fixture({ abortAt: 1000 });
  await assert.rejects(f.run("C09"), { name: "AbortError" });
  assert.equal(update(f).classList.contains("is-closing"), true);
  assert.equal(f.count("click"), 0);
});
test("C09 does nothing when the prompt is already up", async () => {
  const f = fixture();
  update(f).classList.remove("is-hidden");
  assert.equal(await f.run("C09"), undefined);
  assert.equal(f.count("open"), 0);
});

test("C09 ends when the cat is taken from it on the way or while it sits", async () => {
  for (const failing of [1, 2]) {
    const f = fixture({ catAt: { x: 300, y: 300 } });
    // The second walk only happens because the prompt moves while it sits.
    f.schedule(3700, () => {
      update(f).style.left = "460px";
    });
    const resident = f.ctx.resident;
    f.ctx.resident = async () => {
      const cat = await resident();
      const chase = cat.chase;
      let chases = 0;
      cat.chase = (...args) => {
        chases += 1;
        return chases === failing ? Promise.resolve("interrupted") : chase(...args);
      };
      return cat;
    };
    assert.equal(await f.run("C09"), "interrupted");
    assert.equal(f.count("paw"), 0);
  }
});
test("C09 ends when the cat is taken mid-press", async () => {
  const f = fixture();
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    cat.click = async () => false;
    return cat;
  };
  assert.equal(await f.run("C09"), "interrupted");
  assert.equal(f.count("click"), 0);
});

// --- C10 ---------------------------------------------------------------------

const call = (f) => f.nodes.get("john-pork-window");

test("C10: the resident declines, the call rings again, and the same resident declines it", async () => {
  const f = fixture();
  const texts = [];
  const decline = call(f).button;
  const click = decline.click;
  decline.click = () => {
    texts.push(f.status.textContent);
    click();
  };
  assert.equal(await f.run("C10"), "Both calls declined.");
  assert.equal(f.count("open"), 2);
  assert.equal(f.count("click"), 2);
  assert.deepEqual(texts, ["Call declined", "Call declined"]);
  const paws = f.actions.filter((a) => a[0] === "paw");
  assert.deepEqual(
    paws.map((a) => [a[1], a[3]]),
    [
      ["resident", 1],
      ["resident", 2],
    ],
  );
  const opens = f.actions.filter((a) => a[0] === "open").map((a) => a[2]);
  assert.ok(paws[0][4] >= opens[0] + 1300, "it lets the call ring about a second");
  assert.equal(f.count("wash"), 1);
  assert.ok(f.actions.some((a) => a[0] === "startle" && a[1] === "resident"));
  assert.equal(f.count("hop"), 1);
  assert.equal(f.count("guest"), 0);
  assert.equal(f.resident().removed, false);
});
test("C10: the handset buzzes while it rings, except in the calm form", async () => {
  const f = fixture();
  await f.run("C10");
  assert.ok(
    f.actions.filter((a) => a[0] === "animate" && a[1] === "john-pork-window-phone").length > 4,
  );
  const calm = fixture({ reduced: true });
  await calm.run("C10");
  assert.equal(calm.actions.filter((a) => a[1] === "john-pork-window-phone").length, 0);
});
test("C10 keeps the same resident for a call on the right half", async () => {
  const f = fixture();
  call(f).style.left = "900px";
  await f.run("C10");
  assert.equal(f.count("guest"), 0);
  assert.ok(f.actions.filter((a) => a[0] === "paw").every((a) => a[1] === "resident"));
});
test("C10: the visitor answering the first call ends it there", async () => {
  // Ringing, as the cat waits at Decline, and as it paws at it.
  for (const at of [300, 1000, 1400]) {
    const f = fixture({ dismissAt: at });
    assert.equal(await f.run("C10"), "visitor");
    assert.equal(f.count("open"), 1);
    assert.equal(f.count("click"), 0);
  }
});
test("C10: the visitor answering the second call leaves the resident startled", async () => {
  const f = fixture();
  const opens = [];
  const run = f.window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === "john-pork");
  const open = run.run;
  run.run = () => {
    open();
    opens.push(f.now());
    if (opens.length === 2) f.schedule(f.now() + 300, () => call(f).classList.add("is-closing"));
  };
  assert.equal(await f.run("C10"), "visitor");
  assert.equal(f.count("click"), 1);
  assert.ok(f.actions.some((a) => a[0] === "startle" && a[1] === "resident"));
  assert.equal(f.count("guest"), 0);
});
test("C10 does nothing over a call already ringing, and Stop hangs up", async () => {
  const f = fixture();
  call(f).classList.remove("is-hidden");
  assert.equal(await f.run("C10"), undefined);
  const stopped = fixture({ abortAt: 800 });
  await assert.rejects(stopped.run("C10"), { name: "AbortError" });
  assert.equal(call(stopped).classList.contains("is-closing"), true);
  assert.equal(stopped.count("click"), 0);
});

test("C10 does nothing without the call, and stops if the redial does not ring", async () => {
  const missing = fixture();
  const events = missing.window.homeEventRuntime.randomEventDefinitions;
  events.splice(
    events.findIndex((e) => e.id === "john-pork"),
    1,
  );
  assert.equal(await missing.run("C10"), undefined);
  assert.equal(missing.count("resident"), 0);

  const once = fixture();
  const event = once.window.homeEventRuntime.randomEventDefinitions.find(
    (e) => e.id === "john-pork",
  );
  const open = event.run;
  let rings = 0;
  event.run = () => {
    rings += 1;
    if (rings === 1) open();
  };
  assert.equal(await once.run("C10"), undefined);
  assert.equal(once.count("click"), 1);
  assert.equal(once.count("guest"), 0);
});
test("C10 lets the visitor answer while the verdict shows", async () => {
  const f = fixture();
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    const click = cat.click;
    cat.click = async (...args) => {
      const done = await click(...args);
      f.schedule(f.now() + 100, () => call(f).classList.add("is-closing"));
      return done;
    };
    return cat;
  };
  assert.equal(await f.run("C10"), "visitor");
  assert.equal(f.count("click"), 0);
  assert.equal(f.count("startle"), 1);
  assert.equal(f.status.textContent, "Call declined");
});
test("C10 reports a cat taken on its way to Decline", async () => {
  const f = fixture();
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    cat.chase = async () => "interrupted";
    return cat;
  };
  assert.equal(await f.run("C10"), "interrupted");
});
test("C10: a cat already at Decline waits for the ring and is startled when the visitor answers", async () => {
  const f = fixture({ catAt: { x: 154, y: 182 }, dismissAt: 1000 });
  assert.equal(await f.run("C10"), "visitor");
  assert.equal(f.count("paw"), 0);
  assert.equal(f.count("startle"), 1);
});
test("C10: the resident backs off away from a call that rang again further left", async () => {
  const f = fixture();
  const event = f.window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === "john-pork");
  const open = event.run;
  let rings = 0;
  event.run = () => {
    rings += 1;
    if (rings === 2) call(f).style.left = "0px";
    open();
  };
  await f.run("C10");
  const hop = f.find("hop");
  // It stood at x 154, left of the first call's middle; the redial's middle is at 130.
  assert.equal(hop[2], 190);
});

test("C10 measures a call where it lands once its retro open has played", async () => {
  const f = fixture();
  const event = f.window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === "john-pork");
  const open = event.run;
  event.run = () => {
    open();
    // Mid-open the call is drawn shrunk toward the middle of the screen.
    const win = call(f);
    win.classList.add("is-opening");
    win.style.left = "560px";
    f.schedule(f.now() + 250, () => {
      win.style.left = "0px";
      win.classList.remove("is-opening");
    });
  };
  assert.equal(await f.run("C10"), "Both calls declined.");
  assert.equal(f.count("guest"), 0);
  assert.ok(f.find("chase")[3] >= 250, "the cat sets off for where the call landed");
});
test("C09 and C10 stop waiting on an open the visitor cut short", async () => {
  for (const [id, target] of [
    ["C09", "rohin-os-update"],
    ["C10", "john-pork"],
  ]) {
    const f = fixture();
    const event = f.window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === target);
    const open = event.run;
    event.run = () => {
      open();
      const win = id === "C09" ? update(f) : call(f);
      win.classList.add("is-opening");
      f.schedule(f.now() + 100, () => win.classList.add("is-closing"));
    };
    assert.ok(["visitor", undefined].includes(await f.run(id)), id);
    assert.ok(f.now() < 3000, id);
    assert.equal(f.count("click"), 0, id);
  }
});

// --- C13 ---------------------------------------------------------------------

const alertWin = (f) => f.nodes.get("debug-system-alert-window");

test("C13: the alert falls from above askew, lands with dust and a capped thud, and settles", async () => {
  const f = fixture({ awake: false, dismissAt: 3000 });
  assert.equal(await f.run("C13"), "The visitor dismissed the alert.");
  const [fall, settle] = animationsOn(f, "debug-system-alert-window");
  assert.match(fall[2][0].translate, /^-?\d+px -\d+px$/);
  // Taskbar top 748 + 90 clearance.
  assert.equal(fall[2][0].translate.split(" ")[1], "-838px");
  assert.equal(fall[2][1].translate, "0px 0px");
  assert.equal(fall[2][0].scale, "1", "the site's retro open is held off");
  assert.equal(fall[3].easing, "cubic-bezier(0.55, 0, 1, 0.6)");
  assert.equal(settle[2][0].scale, "1.07 0.88");
  assert.deepEqual(f.find("shake")[1], { amplitude: 4, duration: 220 });
  assert.equal(f.count("dust"), 1);
  assert.equal(f.count("resident"), 0, "a sleeping cat stays in bed");
  assert.equal(alertWin(f).style.rotate, undefined, "restored once its close has played");
});
test("C13 calm form fades the alert in, level, with no thud", async () => {
  const f = fixture({ reduced: true, awake: false, dismissAt: 2000 });
  await f.run("C13");
  const [fade] = animationsOn(f, "debug-system-alert-window");
  assert.deepEqual(fade[2], [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(f.count("shake") + f.count("dust"), 0);
});
test("C13: the visitor's OK on the way down stops the fall so the close shows", async () => {
  const f = fixture({ awake: true });
  const ok = alertWin(f).button;
  const run = f.window.homeEventRuntime.randomEventDefinitions[0];
  const open = run.run;
  run.run = () => {
    open();
    ok.click();
  };
  await f.run("C13");
  assert.ok(f.count("cancel") >= 1);
  assert.equal(f.count("resident"), 0);
});
test("C13 awake resident scratches the same alert shut through its OK", async () => {
  for (const reduced of [false, true]) {
    const f = fixture({ reduced });
    const win = alertWin(f);
    let atClick;
    const click = win.button.click;
    win.button.click = () => {
      atClick = {
        id: win.dataset.alertId,
        translate: win.style.translate,
        bottom: win.getBoundingClientRect().bottom,
      };
      click();
    };
    assert.equal(await f.run("C13"), "The cat scratched the alert shut.");
    assert.equal(f.count("scratchShut"), 1);
    assert.deepEqual(atClick, { id: "operation-unsupported", translate: "0 0", bottom: 748 });
    assert.equal(f.count("click"), 1);
    assert.equal(f.count("walkTo"), 0);
  }
});
test("C13 user dismissal during scratching prevents a second OK", async () => {
  const f = fixture();
  f.schedule(2000, () => alertWin(f).button.click());
  assert.equal(await f.run("C13"), "visitor");
  assert.equal(f.count("click"), 1);
});
test("C13 visitor grab keeps the alert for the visitor", async () => {
  const f = fixture();
  const win = alertWin(f);
  f.schedule(2000, () => win.dispatch("pointerdown", { target: win.titleBar }));
  f.schedule(5000, () => win.button.click());
  assert.equal(await f.run("C13"), "visitor");
  assert.equal(f.count("click"), 1);
  assert.equal(f.count("owner-alert-close"), 0);
});
test("C13 does nothing over an alert already up", async () => {
  const f = fixture();
  alertWin(f).classList.remove("is-hidden");
  assert.equal(await f.run("C13"), undefined);
});
test("C01 and C13 Stop use the owner close and synchronously hide reduced-motion alerts", async () => {
  for (const id of ["C01", "C13"]) {
    const f = fixture({ reduced: true, awake: false, abortAt: 100 });
    // After Stop the kit ignores how the run ends.
    await f.run(id).catch((error) => assert.equal(error.name, "AbortError", id));
    const win = alertWin(f);
    assert.equal(win.classList.contains("is-hidden"), true);
    assert.equal(win.classList.contains("is-closing"), false);
    assert.equal(win.dataset.alertId, undefined);
    assert.equal(f.count("owner-alert-close"), 1);
  }
});
test("C01 cleanup leaves a newly reopened alert alone, even with the same operation id", async () => {
  for (const nextAlert of ["operation-unsupported", "ram-prices"]) {
    const f = fixture();
    const win = alertWin(f);
    win.button.click = () => f.window.homeEventPrompts.closeDebugSystemAlert();
    // Another alert opens after the cat closed this one and before the scene
    // cleans up (cleanup runs newest first).
    f.ctx.scratchShut = async (_cat, _win, { dismiss }) => {
      dismiss();
      f.ctx.clean(() => {
        f.window.homeEventRuntime.randomEventDefinitions[0].run();
        win.dataset.alertId = nextAlert;
      });
      return "scratched";
    };
    await f.run("C01");
    assert.equal(win.classList.contains("is-hidden"), false);
    assert.equal(win.dataset.alertId, nextAlert);
    assert.equal(f.count("owner-alert-close"), 1);
  }
});

// --- Window identity ------------------------------------------------------------

// The visitor closes an event's window and the site opens it again in the same
// element: at once, between two of the event's checks, or once its close has
// played. The alert's owner close starts a new alert session.
const EVENT_WINDOWS = {
  "debug-system-alert-operation-unsupported": "debug-system-alert-window",
  "rohin-os-update": "rohin-update-window",
  "john-pork": "john-pork-window",
};
const reopen = (f, eventId, { played = false } = {}) => {
  const win = f.nodes.get(EVENT_WINDOWS[eventId]);
  const { run } = f.window.homeEventRuntime.randomEventDefinitions.find((e) => e.id === eventId);
  const close = () =>
    eventId === "debug-system-alert-operation-unsupported"
      ? f.window.homeEventPrompts.closeDebugSystemAlert()
      : win.classList.add("is-hidden");
  if (!played) {
    close();
    run();
    return;
  }
  win.classList.add("is-closing");
  f.schedule(f.now() + CLOSE_MS + 50, () => {
    close();
    run();
  });
};
const IDENTITY_CASES = [
  ["C01", "debug-system-alert-operation-unsupported", 2000],
  ["C09", "rohin-os-update", 3000],
  ["C10", "john-pork", 1000],
  ["C13", "debug-system-alert-operation-unsupported", 2500],
];

test("a cat never answers a window reopened in its event's element, and the clean-up leaves it open", async () => {
  for (const [id, eventId, when] of IDENTITY_CASES) {
    for (const played of [false, true]) {
      const f = fixture();
      const win = f.nodes.get(EVENT_WINDOWS[eventId]);
      f.schedule(when, () => reopen(f, eventId, { played }));
      const outcome = await f.run(id);
      const label = `${id}${played ? " after its close" : " at once"}`;
      assert.equal(outcome, id === "C01" ? undefined : "visitor", label);
      assert.equal(f.count("open"), 2, label);
      assert.equal(f.count("click"), 0, label);
      assert.equal(win.classList.contains("is-hidden"), false, label);
      assert.equal(win.classList.contains("is-closing"), false, label);
      if (eventId.startsWith("debug-system-alert")) {
        assert.equal(win.dataset.alertId, "operation-unsupported", label);
        assert.equal(f.count("owner-alert-close"), 1, `${label}: only the visitor's close`);
      }
    }
  }
});
test("Stop in the same task as a close and reopen leaves the reopened window open", async () => {
  for (const [id, eventId, when] of IDENTITY_CASES) {
    const f = fixture();
    const win = f.nodes.get(EVENT_WINDOWS[eventId]);
    f.schedule(when, () => {
      reopen(f, eventId);
      f.abort();
    });
    await f.run(id).catch((error) => assert.equal(error.name, "AbortError", id));
    assert.equal(f.count("click"), 0, id);
    assert.equal(win.classList.contains("is-hidden"), false, id);
    assert.equal(win.classList.contains("is-closing"), false, id);
  }
});
test("C01 and C13 leave an alert alone once another alert session takes the window in place", async () => {
  for (const [id, when] of [
    ["C01", 2000],
    ["C13", 2500],
  ]) {
    const f = fixture();
    const win = alertWin(f);
    f.schedule(when, () => f.window.homeEventRuntime.randomEventDefinitions[0].run());
    await f.run(id);
    assert.equal(f.count("click"), 0, id);
    assert.equal(f.count("owner-alert-close"), 0, id);
    assert.equal(win.classList.contains("is-hidden"), false, id);
  }
});
test("C05 stops at a window closed and reopened in place and leaves it level", async () => {
  const f = fixture();
  const win = appWindow(f, "paint", { left: 400, top: 200, width: 360, height: 240 });
  f.schedule(2000, () => {
    win.classList.add("is-hidden");
    win.classList.remove("is-hidden");
  });
  assert.equal(await f.run("C05"), "visitor");
  assert.equal(f.count("scratch"), 0);
  assert.equal(win.style.rotate, undefined);
  assert.equal(win.classList.contains("is-hidden"), false);
});

test("C13 falls from its own height when the alert's top is not in pixels", async () => {
  const f = fixture({ awake: false, dismissAt: 3000 });
  alertWin(f).computedTop = "auto";
  await f.run("C13");
  const [fall] = animationsOn(f, "debug-system-alert-window");
  assert.equal(fall[2][0].translate.split(" ")[1], "-230px");
});
test("C13 always lands with grass-coloured dust at the taskbar", async () => {
  for (const [top, colors] of [
    [100, ["dust"]],
    [620, ["dust"]],
  ]) {
    const f = fixture({ awake: false, dismissAt: 3000 });
    alertWin(f).style.top = `${top}px`;
    await f.run("C13");
    assert.deepEqual(f.find("dust")[3], colors);
  }
});
test("C13 tilts either way", async () => {
  const f = fixture({ awake: false, dismissAt: 3000, random: 0.1 });
  await f.run("C13");
  const [fall] = animationsOn(f, "debug-system-alert-window");
  assert.ok(Number.parseFloat(fall[2][1].rotate) < 0);
});
test("C13 Stop while scratching restores and closes the alert", async () => {
  const f = fixture({ abortAt: 2000 });
  await assert.rejects(f.run("C13"), { name: "AbortError" });
  assert.equal(alertWin(f).style.translate, "0 0");
  assert.equal(alertWin(f).style.rotate, undefined);
  assert.equal(alertWin(f).classList.contains("is-hidden"), true);
});

// --- C15 ---------------------------------------------------------------------

function fight(
  f,
  {
    enemies = 1,
    puck = true,
    puckAt = { left: 900, top: 500 },
    stage = () => "fight",
    startedAt = 0,
  } = {},
) {
  const hits = [];
  const heals = [];
  const wins = Array.from({ length: enemies }, (_, index) => {
    const win = f.element(`apostle-${index}`, { hidden: false, left: 100 + index * 400, top: 200 });
    win.button.click = () => hits.push([f.now(), win.id]);
    return win;
  });
  const healWin = puck ? f.element("puck", { hidden: false, ...puckAt }) : null;
  if (healWin) healWin.button.click = () => heals.push(f.now());
  f.window.homeEventBrandBurns = {
    introCombat: {
      visible: () => true,
      stage: () => stage(hits, heals),
      startedAt: () => startedAt,
      attackButtons: () => wins.map((win) => win.button),
      healButton: () => healWin?.button ?? null,
    },
  };
  return { hits, heals, wins, healWin };
}

test("C15 lands hits on five-second deadlines, a different apostle each turn, and heals every third hit", async () => {
  for (const reduced of [false, true]) {
    const f = fixture({ reduced, random: 0.4 });
    // Puck's panel sits under the middle apostle.
    const { hits, heals } = fight(f, {
      enemies: 3,
      puckAt: { left: 500, top: 420 },
      stage: (h) => (h.length === 8 ? "won" : "fight"),
    });
    await f.run("C15");
    assert.deepEqual(
      hits.map(([at]) => at),
      [5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000],
    );
    for (let i = 1; i < hits.length; i += 1) assert.notEqual(hits[i][1], hits[i - 1][1]);
    // Due after the third and sixth hits, each before the next hit.
    assert.equal(heals.length, 2);
    assert.ok(heals[0] > 15000 && heals[0] < 20000);
    assert.ok(heals[1] > 30000 && heals[1] < 35000);
    const speeds = f.actions.filter((a) => a[0] === "chase").map((a) => a[2]);
    assert.ok(speeds.every((speed) => speed >= 100 && speed <= 400));
    const scratches = f.actions.filter((a) => a[0] === "scratch");
    assert.ok(scratches.every((a) => a[3] === 1));
    assert.ok(f.actions.filter((a) => a[0] === "marks").length >= 8);
  }
});
test("C15 budgets 30–120Hz discrete movement for departure, wide approaches and healing", async () => {
  for (const movementTickMs of [100, 700 / 6, 400 / 3, 1300 / 12])
    for (const reduced of [false, true]) {
      for (const catAt of [
        { x: 600, y: 270 },
        { x: 1270, y: 740 },
      ]) {
        const f = fixture({ nativeMovement: true, movementTickMs, reduced, random: 0.4, catAt });
        const { hits, heals } = fight(f, {
          enemies: 3,
          puckAt: { left: 500, top: 420 },
          stage: (h) => (h.length === 6 ? "won" : "fight"),
        });
        await f.run("C15");
        assert.deepEqual(
          hits.map(([at]) => at),
          [5000, 10000, 15000, 20000, 25000, 30000],
        );
        assert.equal(heals.length, 1);
        assert.ok(heals[0] > 15000 && heals[0] < 20000);
        const trips = f.actions.filter((a) => a[0] === "chase");
        assert.ok(trips.every((trip) => trip[2] >= 100 && trip[2] <= 400));
        if (catAt.x === 600 && !reduced) {
          const first = trips[0];
          assert.equal(first[2], 100);
          assert.ok(first[3] < 3700, `leaves before a nominal-speed plan: ${first[3]}`);
        }
      }
    }
});

test("C15 skips a heal that would cost the next hit", async () => {
  const f = fixture({ random: 0.4 });
  const { hits, heals } = fight(f, {
    enemies: 3,
    puckAt: { left: 1000, top: 620, width: 200, height: 100 },
    stage: (h) => (h.length === 6 ? "won" : "fight"),
  });
  await f.run("C15");
  assert.equal(hits.length, 6);
  assert.ok(hits.every(([at], i) => at === (i + 1) * 5000));
  assert.equal(heals.length, 0);
});
test("C15 stands on a side of the panel with room and rakes it facing it", async () => {
  const f = fixture({ catAt: { x: 20, y: 270 } });
  fight(f, { stage: (h) => (h.length ? "won" : "fight"), puck: false });
  await f.run("C15");
  assert.equal(f.find("scratch")[2], "right", "from the left side it faces right");
});
test("C15 runs, faster than walking, only when a walk would miss the deadline", async () => {
  const f = fixture({ catAt: { x: 1270, y: 780 } });
  const { hits } = fight(f, {
    stage: (h) => (h.length ? "won" : "fight"),
    puck: false,
    startedAt: -2000,
  });
  await f.run("C15");
  assert.deepEqual(
    hits.map(([at]) => at),
    [3000],
  );
  const speed = f.find("chase")[2];
  assert.ok(speed > 100 && speed <= 400, `speed ${speed}`);
  const near = fixture({ catAt: { x: 60, y: 270 } });
  fight(near, { stage: (h) => (h.length ? "won" : "fight"), puck: false });
  await near.run("C15");
  assert.equal(near.find("chase")[2], 100);
  assert.equal(near.count("wash"), 0, "it waits awake before setting off");
});
test("C15 assists an existing live fight without starting or closing it", async () => {
  const f = fixture();
  const { hits } = fight(f, { stage: (h) => (h.length ? "won" : "fight") });
  f.window.homeEventBrandBurns.introCombat.start = () => assert.fail("reset");
  f.window.homeEventBrandBurns.introCombat.close = () => assert.fail("close");
  await f.run("C15");
  assert.equal(hits.length, 1);
});
test("C15 sleeps through combat and never attacks", async () => {
  const f = fixture({ awake: false });
  let calls = 0;
  f.window.homeEventBrandBurns = {
    introCombat: {
      visible: () => calls++ < 3,
      stage: () => "fight",
      attackButtons: () => assert.fail("attack while asleep"),
    },
  };
  await f.run("C15");
  assert.equal(f.count("resident"), 0);
});
test("C15 makes the first deadline for apostles that appear after the fight starts", async () => {
  const f = fixture();
  const { hits } = fight(f, { stage: (h) => (h.length ? "won" : "fight"), puck: false });
  const combat = f.window.homeEventBrandBurns.introCombat;
  const buttons = combat.attackButtons;
  combat.attackButtons = () => (f.now() < 800 ? [] : buttons());
  await f.run("C15");
  assert.deepEqual(
    hits.map(([at]) => at),
    [5000],
  );
});
test("C15 never presses a disabled attack and stops when the fight ends", async () => {
  const f = fixture();
  let checks = 0;
  const { wins } = fight(f, { stage: () => (checks++ > 4 ? "won" : "fight") });
  wins[0].button.disabled = true;
  await f.run("C15");
  assert.equal(f.count("scratch") + f.count("resident"), 0);
});
test("C15 creates a real new fight and closes only its own fight on Stop", async () => {
  const f = fixture({ abortAt: 5000 });
  let opened = false;
  let started = false;
  let closed = false;
  f.window.homeEventRuntime.randomEventDefinitions.push({
    id: "brand-burns",
    run: () => {
      opened = true;
    },
  });
  f.window.homeEventBrandBurns = {
    introCombat: {
      visible: () => opened,
      stage: () => (started ? "fight" : "prompt"),
      start: () => {
        started = true;
      },
      attackButtons: () => [],
      close: () => {
        closed = true;
      },
    },
  };
  await assert.rejects(f.run("C15"), { name: "AbortError" });
  assert.equal(opened && started && closed, true);
});
test("C15 gives up a turn when put to bed on the way, and sleeps where it stands", async () => {
  const f = fixture({ catAt: { x: 1200, y: 700 } });
  let checks = 0;
  const { hits } = fight(f, { stage: () => (checks++ < 400 ? "fight" : "won") });
  f.schedule(2000, () => {
    f.state.awake = false;
  });
  await f.run("C15");
  assert.equal(hits.length, 0);
  assert.equal(f.count("sleep"), 1, "it does not restart its sleep every turn");
});
test("C15 waking from mid-fight sleep holds awake until the next run", async () => {
  for (const waitForTarget of [false, true]) {
    const f = fixture({ catAt: { x: 600, y: 300 } });
    const { wins } = fight(f, { enemies: 1, stage: () => (f.now() < 14000 ? "fight" : "won") });
    f.schedule(5750, () => {
      f.state.awake = false;
    });
    f.schedule(6400, () => {
      assert.match(f.resident().sprite, /^sleep/);
      wins[0].button.disabled = waitForTarget;
      f.state.awake = true;
    });
    f.schedule(8100, () => {
      assert.equal(f.resident().sprite, "awake");
      wins[0].button.disabled = false;
    });
    await f.run("C15");
  }
});

test("C15 normal join starts sleeping and assists after the resident wakes", async () => {
  const f = fixture({ awake: false });
  f.ctx.detail = { joinExisting: true };
  const { hits } = fight(f, { stage: (h) => (h.length ? "won" : "fight") });
  f.schedule(6000, () => {
    f.state.awake = true;
  });
  await f.run("C15");
  assert.deepEqual(
    hits.map(([at]) => at),
    [10000],
  );
});
test("C15 skips background-throttled turns without a catch-up burst", async () => {
  const f = fixture();
  const { hits } = fight(f, { stage: (h) => (h.length === 2 ? "won" : "fight"), puck: false });
  const wait = f.ctx.wait;
  let throttled = false;
  f.ctx.wait = async (ms) => {
    if (!throttled) {
      throttled = true;
      await wait(ms + 20000);
    } else await wait(ms);
  };
  await f.run("C15");
  const times = hits.map(([at]) => at);
  assert.equal(times.length, 2);
  assert.ok(times[0] > 20000);
  assert.equal(times[1] - times[0], 5000);
  assert.ok(times.every((at) => at % 5000 === 0));
});
test("C15 skips a heal the fight no longer allows", async () => {
  const f = fixture();
  const { heals, healWin } = fight(f, { stage: (h) => (h.length === 3 ? "won" : "fight") });
  healWin.button.disabled = true;
  await f.run("C15");
  assert.equal(heals.length, 0);
});
test("C15 normal join never opens a replacement after its fight has closed", async () => {
  const f = fixture();
  f.ctx.detail = { joinExisting: true };
  f.window.homeEventBrandBurns = {
    introCombat: {
      visible: () => false,
      stage: () => "idle",
      start: () => assert.fail("replacement fight"),
    },
  };
  await f.run("C15");
  assert.equal(f.count("open"), 0);
});

test("C15 stands under a panel with no room beside it", async () => {
  const f = fixture();
  const { wins } = fight(f, { stage: (h) => (h.length ? "won" : "fight"), puck: false });
  Object.assign(wins[0].style, { left: "0px", top: "560px" });
  wins[0].getBoundingClientRect = () => ({
    left: 0,
    top: 560,
    width: 1280,
    height: 188,
    right: 1280,
    bottom: 748,
  });
  await f.run("C15");
  assert.equal(f.find("scratch")[2], "top");
});
test("C15 heals from whichever side of Puck it comes, and keeps the heal due if Puck goes", async () => {
  for (const [puckLeft, puckGoes, claw] of [
    [300, false, "right"],
    [100, false, "left"],
    [300, true, null],
  ]) {
    const f = fixture();
    const { hits, heals, healWin } = fight(f, {
      puckAt: { left: puckLeft, top: 400 },
      stage: (h) => (h.length === 5 ? "won" : "fight"),
    });
    if (puckGoes) f.schedule(15500, () => healWin.classList.add("is-hidden"));
    await f.run("C15");
    assert.ok(hits.every(([at], i) => at === (i + 1) * 5000));
    if (puckGoes) assert.equal(heals.length, 0);
    else {
      assert.equal(heals.length, 1);
      assert.equal(f.actions.filter((a) => a[0] === "paw").at(-1)[2], claw, "it faces Puck");
    }
  }
});
test("C15 walks to a near Heal, runs when it fits and skips an over-budget trip", async () => {
  for (const [puckAt, runs] of [
    [{ left: 280, top: 380 }, false],
    [{ left: 650, top: 520 }, true],
    [{ left: 900, top: 520 }, null],
  ]) {
    const f = fixture();
    const { hits, heals } = fight(f, { puckAt, stage: (h) => (h.length === 4 ? "won" : "fight") });
    await f.run("C15");
    assert.ok(hits.every(([at], i) => at === (i + 1) * 5000));
    assert.equal(heals.length, runs === null ? 0 : 1);
    if (runs === null) continue;
    const trip = f.actions
      .filter((a) => a[0] === "chase" && a[3] > 15000 && a[3] < heals[0])
      .at(-1);
    assert.equal(trip[2] > 100, runs, `speed ${trip[2]}`);
    assert.ok(trip[2] <= 400);
  }
});
test("C15 never claims a hit on an apostle that fell before its strike", async () => {
  const f = fixture();
  let checks = 0;
  const { hits, wins } = fight(f, { stage: () => (checks++ < 200 ? "fight" : "won"), puck: false });
  const resident = f.ctx.resident;
  f.ctx.resident = async () => {
    const cat = await resident();
    const scratch = cat.scratch;
    cat.scratch = (...args) => {
      wins[0].button.disabled = true;
      return scratch(...args);
    };
    return cat;
  };
  await f.run("C15");
  assert.equal(hits.length, 0);
  assert.equal(f.count("scratch"), 1);
});
test("C15 leaves its own fight open when the visitor closed it", async () => {
  const f = fixture();
  let opened = false;
  let closes = 0;
  f.window.homeEventRuntime.randomEventDefinitions.push({
    id: "brand-burns",
    run: () => {
      opened = true;
    },
  });
  f.window.homeEventBrandBurns = {
    introCombat: {
      visible: () => opened,
      stage: () => "fight",
      start: () =>
        f.schedule(2000, () => {
          opened = false;
        }),
      attackButtons: () => [],
      close: () => {
        closes += 1;
      },
    },
  };
  await f.run("C15");
  assert.equal(closes, 0);
});
test("C15 gives up a fight that never opens", async () => {
  const f = fixture();
  let started = false;
  f.window.homeEventRuntime.randomEventDefinitions.push({ id: "brand-burns", run: () => {} });
  f.window.homeEventBrandBurns = {
    introCombat: {
      visible: () => false,
      stage: () => "idle",
      start: () => {
        started = true;
      },
      close: () => {},
    },
  };
  assert.equal(await f.run("C15"), undefined);
  assert.equal(f.now(), 5000);
  assert.equal(started, false);
});

// --- Stop at any moment ------------------------------------------------------

test("Stop at any moment ends every event cleanly, awake or asleep", async () => {
  for (const id of ["C01", "C05", "C06", "C09", "C10", "C13", "C15"])
    for (const awake of [true, false])
      for (let abortAt = 250; abortAt <= 24000; abortAt += 250) {
        const f = fixture({ awake, abortAt });
        if (id === "C05") appWindow(f, "paint", { left: 400, top: 200 });
        if (id === "C06") f.element("image-tools", { app: "image-tools" });
        if (id === "C15")
          fight(f, { enemies: 2, puckAt: { left: 300, top: 400 }, stage: () => "fight" });
        const label = `${id} ${awake ? "awake" : "asleep"} stopped at ${abortAt}`;
        // A run that ends on its own first is fine too; a rejection must be the Stop.
        await f.run(id).catch((error) => assert.equal(error.name, "AbortError", label));
        for (const node of f.nodes.values()) {
          assert.ok(!node.style.rotate, `${label}: ${node.id} left turned`);
          assert.ok(
            [undefined, "0 0"].includes(node.style.translate),
            `${label}: ${node.id} left moved`,
          );
        }
        for (const win of ["debug-system-alert-window", "rohin-update-window", "john-pork-window"])
          assert.ok(!f.nodes.get(win).classList.contains("is-opening"), label);
      }
});

// --- Production hooks ------------------------------------------------------

const brandSource = await readFile(
  new URL("../scripts/home/events/brand-burns.js", import.meta.url),
  "utf8",
);
const fightStartSource = brandSource.slice(
  brandSource.indexOf("  const startBrandBurnsFight ="),
  brandSource.indexOf("  const closeBrandBurnsWindow ="),
);
test("normal production fight start enlists C15 once and preserves active lifecycle ownership", async () => {
  for (const activeId of [null, "C15", "C01", "C21", "stale-C15", "reject"]) {
    const joins = [];
    const errors = [];
    const failure = new Error("assistance script failed");
    let stops = 0;
    const context = {
      brandBurnsWindow: {},
      brandBurnsStage: "prompt",
      brandBurnsFightStartedAt: 0,
      brandBurnsSession: 1,
      brandBurnsAssistedSession: activeId === "C15" ? 1 : 0,
      brandBurnsTitle: {},
      brandBurnsClose: {},
      brandBurnsPromptStage: {},
      brandBurnsFightStage: {},
      clearBrandBurnsOmenEffect() {},
      setBrandBurnsStageHidden() {},
      updateBrandBurnsActionButton() {},
      loadDeferredMedia() {},
      clampRandomEventWindowAfterMediaLoad() {},
      startBrandBurnsStaminaRecovery() {},
      spawnBrandBurnsEnemies() {},
      performance: { now: () => 1234 },
      console: {
        error: (error) => {
          errors.push(error);
        },
      },
      window: {
        IntroEvents: {
          activeId: activeId === "reject" ? null : activeId === "stale-C15" ? "C15" : activeId,
          stop() {
            stops += 1;
            this.activeId = null;
          },
          play: (id, detail) => {
            joins.push([id, detail.joinExisting]);
            return activeId === "reject" ? Promise.reject(failure) : Promise.resolve();
          },
        },
      },
    };
    vm.runInNewContext(
      `${fightStartSource}\nstartBrandBurnsFight(); startBrandBurnsFight();`,
      context,
    );
    await Promise.resolve();
    assert.deepEqual(errors, activeId === "reject" ? [failure] : []);
    assert.equal(stops, ["C21", "C01", "stale-C15"].includes(activeId) ? 1 : 0);
    assert.equal(context.brandBurnsFightStartedAt, 1234);
    assert.equal(context.brandBurnsStage, "fight");
    assert.deepEqual(joins, activeId === "C15" ? [] : [["C15", true]]);
  }
});

const managerSource = await readFile(
  new URL("../scripts/home/core/windows.js", import.meta.url),
  "utf8",
);
const managerLaunch = managerSource.slice(
  managerSource.indexOf("  const setWindowOpen ="),
  managerSource.indexOf("  const toggleWindow ="),
);
const managerRegistration = managerSource.slice(
  managerSource.indexOf("  const registerWindowPlacement ="),
  managerSource.indexOf("  const mediaPauseGuards ="),
);
const managerLookup = managerSource.slice(
  managerSource.indexOf("  const windowPlacementFor ="),
  managerSource.indexOf("  const windowVisualInsets ="),
);

function realManager(f) {
  const placements = [];
  const context = {
    window: f.window,
    windowPlacements: placements,
    getAppWindow: f.window.homeWindows.getAppWindow,
    NEW_TAB_LAUNCH_PROMPTS: {},
    ADMIN_CONTROLS_APP_ID: "admin-controls",
    windowLifecycle: () => ({}),
    isAdminControlsAppId: () => false,
    resetWindowToFirstTab() {},
    bringWindowToFront: () => {
      f.actions.push(["focus"]);
    },
    activateVisibleContent() {},
    setPortfolioResponsiveState() {},
    restartWindowAnimation() {},
    notifyActivity: () => {
      f.actions.push(["launch"]);
    },
  };
  vm.runInNewContext(
    `${managerRegistration}\n${managerLookup}\n${managerLaunch}\nglobalThis.open = setWindowOpen; globalThis.register = registerWindowPlacement;`,
    context,
  );
  f.window.homeWindows.setWindowOpen = context.open;
  // Reproduce the broad runtime owner registered before event-specific owners.
  context.register({
    owns: (win) => win.hasAttribute("data-random-viewport-position"),
    position: (win) => {
      f.actions.push(["broad-placement"]);
      Object.assign(win.style, { left: "0px", top: "0px" });
    },
  });
  context.register({
    owns: () => true,
    position: () => {
      f.actions.push(["late-placement"]);
    },
  });
  return context;
}
test("C06 explicit measured placement wins against actual manager first-owner priority", async () => {
  const f = fixture();
  const win = f.element("image-tools");
  win.dataset = {};
  win.setAttribute("data-random-viewport-position", "");
  win.classList.add("home-window", "app-window--center");
  f.element("user-window", { width: 600, height: 650, left: 0, top: 0, hidden: false });
  realManager(f);
  await f.run("C06");
  assert.equal(win.classList.contains("app-window--center"), false);
  assert.equal(
    f.actions.some((a) => a[0] === "broad-placement" || a[0] === "late-placement"),
    false,
  );
  assert.ok(Number.parseFloat(win.style.left) >= 612);
  assert.equal(win.style.width, "260px");
  assert.equal(win.style.maxWidth, "260px");
  assert.equal(win.style.height, "140px");
  assert.equal(win.style.maxHeight, "140px");
  assert.equal(win.style.boxSizing, "border-box");
  assert.equal(win.style.overflow, "auto");
});
test("ordinary app launches retain actual manager first registered owner priority", () => {
  const f = fixture();
  const win = f.element("image-tools");
  win.dataset = {};
  win.setAttribute("data-random-viewport-position", "");
  const manager = realManager(f);
  manager.open("image-tools", true);
  assert.deepEqual(
    f.actions.filter((a) => a[0].endsWith("placement")),
    [["broad-placement"]],
  );
});
test("C06 no-space result explains refusal and never focuses an app", async () => {
  const f = fixture();
  const win = f.element("image-tools");
  win.dataset = {};
  f.element("user-window", { width: 1280, height: 800, left: 0, top: 0, hidden: false });
  realManager(f);
  assert.match(await f.run("C06"), /No safe space/);
  assert.equal(
    f.actions.some((a) => a[0] === "focus" || a[0] === "launch"),
    false,
  );
  assert.equal(win.classList.contains("is-hidden"), true);
});
test("C06 can select variable-media local apps inside their measured rectangle", async () => {
  const f = fixture();
  f.element("credits");
  f.element("about");
  assert.match(await f.run("C06"), /Opened about/);
  assert.equal(f.find("launch")[1], "about");
});

test("C05 and C06 restore original responsive sizing only after the real app closes", async () => {
  for (const id of ["C05", "C06"]) {
    const f = fixture();
    const win = f.element("image-tools", { app: "image-tools" });
    const original = {
      width: "",
      height: "",
      maxWidth: "88vw",
      maxHeight: "",
      overflow: "",
      boxSizing: "content-box",
    };
    Object.assign(win.style, original);
    win.setAttribute("data-random-viewport-position", "");
    const manager = realManager(f);
    await f.run(id);
    assert.equal(win.style.width, "260px");
    win.classList.add("is-closing");
    await tick();
    assert.equal(win.style.width, "260px");
    win.classList.add("is-hidden");
    await tick();
    for (const [key, value] of Object.entries(original)) assert.equal(win.style[key], value, key);
    win.classList.remove("is-closing");
    manager.open("image-tools", true);
    for (const [key, value] of Object.entries(original))
      assert.equal(win.style[key], value, `reopen ${key}`);
  }
});

test("reduced Stop executes the production debug-owner synchronous hide/reset path", async () => {
  const f = fixture({ reduced: true, awake: false, abortAt: 100 });
  const promptSource = await readFile(
    new URL("../scripts/home/events/prompts.js", import.meta.url),
    "utf8",
  );
  const closeSource = promptSource.slice(
    promptSource.indexOf("  const closeDebugSystemAlert ="),
    promptSource.indexOf("  const isNekoStreamAlertVisible ="),
  );
  const win = f.nodes.get("debug-system-alert-window");
  let resets = 0;
  const context = {
    debugSystemAlertWindow: win,
    debugSystemAlertReducedMotionQuery: { matches: true },
    closeManagedRandomEventWindow: () => {
      win.classList.add("is-closing");
    },
    resetDebugSystemAlert: () => {
      resets += 1;
      delete win.dataset.alertId;
    },
  };
  vm.runInNewContext(`${closeSource}\nglobalThis.close = closeDebugSystemAlert;`, context);
  f.window.homeEventPrompts.closeDebugSystemAlert = context.close;
  await f.run("C13").catch((error) => assert.equal(error.name, "AbortError"));
  assert.equal(win.classList.contains("is-hidden"), true);
  assert.equal(win.classList.contains("is-closing"), false);
  assert.equal(win.dataset.alertId, undefined);
  assert.equal(resets, 1);
});

const combatAdapterExpression = brandSource
  .slice(
    brandSource.indexOf("introCombat: ") + "introCombat: ".length,
    brandSource.indexOf(
      "\n    BRAND_BURNS_RANDOM_EVENT_BUTTON_CLICK_RATIO,",
      brandSource.indexOf("introCombat: "),
    ),
  )
  .trim()
  .replace(/,$/, "");
function productionCombat({ owned = true, abortAt = Infinity } = {}) {
  const f = fixture({ awake: false, abortAt });
  let closes = 0;
  const state = {
    brandBurnsOutcome: null,
    brandBurnsStage: owned ? "idle" : "fight",
    brandBurnsSession: owned ? 0 : 1,
    brandBurnsAssistedSession: -1,
    brandBurnsFightStartedAt: 0,
    brandBurnsEnemyWindows: [],
    brandBurnsPuckHealButton: null,
    opened: !owned,
    isBrandBurnsVisible: () => state.opened,
    startBrandBurnsFight: () => {
      state.brandBurnsStage = "fight";
      state.brandBurnsFightStartedAt = f.now();
    },
    closeBrandBurnsWindow: () => {
      closes += 1;
      state.opened = false;
      state.brandBurnsStage = "idle";
    },
  };
  vm.runInNewContext(`globalThis.adapter = ${combatAdapterExpression};`, state);
  f.window.homeEventBrandBurns = { introCombat: state.adapter };
  const open = () => {
    state.brandBurnsSession += 1;
    state.brandBurnsStage = "prompt";
    state.brandBurnsOutcome = null;
    state.opened = true;
  };
  f.window.homeEventRuntime.randomEventDefinitions.push({ id: "brand-burns", run: open });
  return { f, state, open, closes: () => closes };
}
test("production outcome adapter releases C15 within a deadline and preserves won/lost results", async () => {
  for (const owned of [false, true])
    for (const outcome of ["won", "lost"]) {
      const { f, state, closes } = productionCombat({ owned });
      const wait = f.ctx.wait;
      f.ctx.wait = async (ms) => {
        await wait(ms);
        state.brandBurnsOutcome = outcome;
      };
      await f.run("C15");
      assert.ok(f.now() <= 5000);
      assert.equal(
        state.brandBurnsStage,
        "fight",
        "real production stage intentionally remains fight",
      );
      assert.equal(state.adapter.stage(), outcome);
      assert.equal(state.opened, true, "visitor keeps the result window");
      assert.equal(closes(), 0);
    }
});
test("Stop after a real outcome preserves an event-created result window", async () => {
  for (const outcome of ["won", "lost"]) {
    const { f, state, closes } = productionCombat({ abortAt: 100 });
    const wait = f.ctx.wait;
    f.ctx.wait = async (ms) => {
      state.brandBurnsOutcome = outcome;
      await wait(ms);
    };
    await assert.rejects(f.run("C15"), { name: "AbortError" });
    assert.equal(state.opened, true);
    assert.equal(closes(), 0);
  }
});
test("Stop before resolution closes only its event-created production fight", async () => {
  const { f, state, closes } = productionCombat({ abortAt: 100 });
  await assert.rejects(f.run("C15"), { name: "AbortError" });
  assert.equal(state.opened, false);
  assert.equal(closes(), 1);
});
test("old C15 exits without touching a second fight opened before its deadline", async () => {
  for (const outcome of ["won", "lost"])
    for (const stop of [false, true]) {
      const { f, state, open, closes } = productionCombat({ abortAt: stop ? 100 : Infinity });
      const wait = f.ctx.wait;
      f.ctx.wait = async (ms) => {
        state.brandBurnsOutcome = outcome;
        state.opened = false;
        open();
        state.startBrandBurnsFight();
        await wait(ms);
      };
      if (stop) await assert.rejects(f.run("C15"), { name: "AbortError" });
      else await f.run("C15");
      assert.equal(state.brandBurnsSession, 2);
      assert.equal(state.opened, true);
      assert.equal(state.adapter.stage(), "fight");
      assert.equal(closes(), 0);
      assert.equal(
        f.actions.some((a) => a[0] === "resident" || a[0] === "click"),
        false,
      );
    }
});
test("old event cleanup cannot close a rapidly reopened prompt before its next fight starts", async () => {
  const { f, state, open, closes } = productionCombat({ abortAt: 100 });
  const wait = f.ctx.wait;
  f.ctx.wait = async (ms) => {
    state.opened = false;
    open();
    await wait(ms);
  };
  await assert.rejects(f.run("C15"), { name: "AbortError" });
  assert.equal(state.brandBurnsSession, 2);
  assert.equal(state.adapter.stage(), "prompt");
  assert.equal(state.opened, true);
  assert.equal(closes(), 0);
});

test("production combat sessions advance only for accepted opens, including rapid reopen", () => {
  const showSource = brandSource.slice(
    brandSource.indexOf("  const showBrandBurnsWindow ="),
    brandSource.indexOf("  const startBrandBurnsFight ="),
  );
  const context = {
    brandBurnsWindow: {},
    brandBurnsSession: 0,
    acceptNext: true,
    isBrandBurnsVisible: () => false,
    resetBrandBurnsWindow() {},
    showManagedRandomEventWindow: () => context.acceptNext,
  };
  vm.runInNewContext(`${showSource}\nglobalThis.show = showBrandBurnsWindow;`, context);
  context.show();
  assert.equal(context.brandBurnsSession, 1);
  context.acceptNext = false;
  context.show();
  assert.equal(context.brandBurnsSession, 1);
  context.acceptNext = true;
  context.show();
  assert.equal(context.brandBurnsSession, 2);
});

test("C05 approaches its repair at twice ordinary speed", async () => {
  const f = fixture();
  appWindow(f, "paint", { left: 400, top: 200 });
  await f.run("C05");
  assert.equal(f.find("chase")[2], 200);
});

test("C06 skips redirected Admin and windowless controls without opening or focusing", async () => {
  const f = fixture();
  f.element("admin-controls");
  realManager(f);
  assert.match(await f.run("C06"), /No safe space/);
  assert.equal(f.count("launch"), 0);
  assert.equal(f.count("focus"), 0);
  assert.equal(f.count("resident"), 0);
});

test("C06 can open the Video Editor’s local launch dialog", async () => {
  const f = fixture();
  f.element("video-editor");
  realManager(f);
  assert.match(await f.run("C06"), /Opened video-editor/);
  assert.equal(f.count("launch"), 1);
});

test("C06 skips an oversized local app and selects another real launcher", async () => {
  const f = fixture({ random: 0 });
  f.element("about", { width: 2000 });
  const target = f.element("paint", { width: 420, height: 310 });
  realManager(f);
  assert.match(await f.run("C06"), /Opened paint/);
  assert.equal(target.style.width, "420px");
  assert.equal(target.style.height, "310px");
});

test("C06 preflight strips resource attributes before attaching measuring clones", async () => {
  const f = fixture();
  const win = f.element("about");
  const clone = win.cloneNode;
  const removed = [];
  win.cloneNode = () => {
    const probe = clone();
    probe.querySelectorAll = () => [{ removeAttribute: (key) => removed.push(key) }];
    return probe;
  };
  win.parentElement.append = () =>
    assert.deepEqual(removed.slice(-4), ["src", "srcset", "poster", "data"]);
  await f.run("C06");
  assert.ok(removed.length >= 4);
});

test("C15 pauses awake after running, including target loss, and before departure", async () => {
  for (const loseTarget of [false, true]) {
    const f = fixture();
    const { hits, wins } = fight(f, {
      stage: (h) => (h.length === 2 ? "won" : "fight"),
      puck: false,
    });
    const resident = f.ctx.resident;
    let trips = 0;
    f.ctx.resident = async () => {
      const cat = await resident();
      const chase = cat.chase;
      cat.chase = async (...args) => {
        const result = await chase(...args);
        cat.setSprite("right1"); // Reproduce a movement verb leaving its last stride.
        trips += 1;
        if (loseTarget && trips === 1) {
          wins[0].button.disabled = true;
          f.schedule(f.now() + 100, () => {
            wins[0].button.disabled = false;
          });
        }
        return result;
      };
      return cat;
    };
    const wait = f.ctx.wait;
    f.ctx.wait = async (ms) => {
      if (f.resident()) assert.equal(f.resident().sprite, "awake", "stationary wait shows awake");
      return wait(ms);
    };
    await f.run("C15");
    assert.equal(hits.length, 2);
    assert.ok(hits.every(([at]) => at % 5000 === 0));
    assert.equal(f.resident().sprite, "awake");
  }
});

test("C13 lands on the measured taskbar in both motion modes and restores its prior top", async () => {
  for (const reduced of [false, true]) {
    const f = fixture({ reduced, awake: false, dismissAt: 3000 });
    const win = alertWin(f);
    win.style.top = "167px";
    f.window.innerHeight = 812;
    f.element("taskbar", { top: 730, isWindow: false });
    // The production media owner clamps position again while the fall plays.
    f.schedule(360, () => {
      win.style.top = "200px";
    });
    let restingBottom;
    f.schedule(1200, () => {
      restingBottom = win.getBoundingClientRect().bottom;
    });
    await f.run("C13");
    assert.equal(restingBottom, 730);
    assert.equal(win.style.top, "167px");
    assert.equal(win.style.animation, undefined);
  }
});

test("C13 cleanup preserves the visitor's dragged top and another alert's placement", async () => {
  for (const takeover of ["drag", "new-session"]) {
    const f = fixture({ awake: false, dismissAt: 4000 });
    const win = alertWin(f);
    f.schedule(1200, () => {
      if (takeover === "drag") win.dispatch("pointerdown", { target: win.titleBar });
      else f.window.homeEventRuntime.randomEventDefinitions[0].run();
      win.style.top = "231px";
    });
    await f.run("C13");
    assert.equal(win.style.top, "231px", takeover);
  }
});
