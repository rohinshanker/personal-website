// A small fake page for the intro-event kit (fx.js, actor.js, scene.js):
// elements with styles and children, Web Animations that finish on a virtual
// clock, requestAnimationFrame and timers driven by pump(). Each test builds
// its own world, so nothing is shared between tests.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (name) =>
  readFileSync(new URL(`../../scripts/home/intro-events/${name}.js`, import.meta.url), "utf8");
const SOURCES = { fx: read("fx"), actor: read("actor"), scene: read("scene") };

// Load the desktop's actual gait and geometry once, with no desktop activated.
const noop = () => {};
const services = {
  homeDom: { all: () => [], byId: () => null },
  homeGameStats: { registerGameStatsAvatarAnimator: noop },
  homeUtil: {},
  homeActivation: { runAfterHomeActivation: noop },
  homeWindows: { registerViewportObserver: noop, registerWindowLifecycle: noop },
  addEventListener: noop,
};
vm.runInNewContext(
  readFileSync(new URL("../../scripts/home/features/neko.js", import.meta.url), "utf8"),
  {
    window: services,
    document: { addEventListener: noop, querySelectorAll: () => [] },
    performance,
  },
);
export const desktopNeko = services.homeNeko;

export const SPRITE_NAMES = [
  "awake",
  "sleep1",
  "sleep2",
  "yawn1",
  "yawn2",
  "wash1",
  "scratch1",
  "scratch2",
  ...["up", "upright", "right", "downright", "down", "downleft", "left", "upleft"].flatMap(
    (direction) => [`${direction}1`, `${direction}2`],
  ),
  ...["up", "right", "down", "left"].flatMap((side) => [`${side}claw1`, `${side}claw2`]),
];

export function createWorld({ reduced = false, width = 1280, height = 800, scripts } = {}) {
  let now = 0;
  let nextHandle = 1;
  const frameCallbacks = new Map();
  const timers = new Map();
  const animations = [];
  const footprintCalls = [];

  class FakeAnimation {
    constructor(target, keyframes, options) {
      this.target = target;
      this.keyframes = keyframes;
      this.options = typeof options === "number" ? { duration: options } : { ...options };
      this.startedAt = now;
      this.playState = "running";
      this.finished = new Promise((resolve, reject) => {
        this.resolveFinished = resolve;
        this.rejectFinished = reject;
      });
      this.finished.catch(() => {});
    }
    get endAt() {
      return this.startedAt + (this.options.delay ?? 0) + (this.options.duration ?? 0);
    }
    finish() {
      if (this.playState !== "running") return;
      this.playState = "finished";
      this.onfinish?.();
      this.resolveFinished(this);
    }
    // As in the page, a finished animation can still be cancelled: that is
    // what ends a forwards fill. Its finished promise has already resolved.
    cancel() {
      if (this.playState === "idle") return;
      const wasRunning = this.playState === "running";
      this.playState = "idle";
      this.oncancel?.();
      if (wasRunning) {
        this.rejectFinished(Object.assign(new Error("cancelled"), { name: "AbortError" }));
      }
    }
  }

  // Selectors here are comma lists of single class names, such as ".a, .b".
  const matches = (node, selector) =>
    selector.split(",").some((part) => node.classList.contains(part.trim().slice(1)));

  function element(tagName) {
    const attributes = new Map();
    const classes = new Set();
    const node = {
      tagName: tagName.toUpperCase(),
      style: {},
      dataset: {},
      children: [],
      parentNode: null,
      rect: null,
      src: "",
      classList: {
        contains: (name) => classes.has(name),
        add: (...names) => {
          for (const name of names) classes.add(name);
        },
        remove: (...names) => {
          for (const name of names) classes.delete(name);
        },
      },
      get className() {
        return [...classes].join(" ");
      },
      set className(value) {
        classes.clear();
        for (const name of String(value).split(/\s+/).filter(Boolean)) classes.add(name);
      },
      get parentElement() {
        return node.parentNode;
      },
      closest(selector) {
        for (let at = node; at; at = at.parentNode) if (matches(at, selector)) return at;
        return null;
      },
      get isConnected() {
        let parent = node;
        while (parent.parentNode) parent = parent.parentNode;
        return parent === body;
      },
      get attributes() {
        return [...attributes].map(([name, value]) => ({ name, value }));
      },
      setAttribute(name, value) {
        if (name === "src") node.src = String(value);
        else attributes.set(name, String(value));
      },
      getAttribute(name) {
        if (name === "src") return node.src || null;
        return attributes.get(name) ?? null;
      },
      removeAttribute(name) {
        attributes.delete(name);
      },
      append(...children) {
        for (const child of children) {
          child.remove();
          child.parentNode = node;
          node.children.push(child);
        }
      },
      prepend(child) {
        child.remove();
        child.parentNode = node;
        node.children.unshift(child);
      },
      before(other) {
        other.remove();
        const siblings = node.parentNode.children;
        siblings.splice(siblings.indexOf(node), 0, other);
        other.parentNode = node.parentNode;
      },
      replaceWith(other) {
        if (!node.parentNode) return;
        other.remove();
        const siblings = node.parentNode.children;
        siblings.splice(siblings.indexOf(node), 1, other);
        other.parentNode = node.parentNode;
        node.parentNode = null;
      },
      remove() {
        if (!node.parentNode) return;
        const siblings = node.parentNode.children;
        siblings.splice(siblings.indexOf(node), 1);
        node.parentNode = null;
      },
      animate(keyframes, options) {
        const animation = new FakeAnimation(node, keyframes, options);
        animations.push(animation);
        return animation;
      },
      getBoundingClientRect() {
        const rect = node.rect ?? { left: 0, top: 0, width: 0, height: 0 };
        return { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height };
      },
      getContext: () => ({ fillRect() {} }),
      toDataURL: () => "data:image/png;base64,",
    };
    return node;
  }

  const body = element("body");
  const all = (root = body) => [root, ...root.children.flatMap((child) => all(child))];
  const sprites = Object.fromEntries(SPRITE_NAMES.map((name) => [name, `sprites/${name}.png`]));

  const lease = {
    calls: [],
    asleep: false,
    image: null,
    at: { x: 300, y: 200 },
  };
  const homeNeko = {
    NEKO_GAIT: desktopNeko.NEKO_GAIT,
    getRunDirection: desktopNeko.getRunDirection,
    NEKO_SPRITES: sprites,
    NEKO_FOOTPRINT: { spacing: 30, ttlMs: 3000, max: 10 },
    // Stands in for the production geometry: two prints a fixed step behind.
    getFootprintPair: (x, y, direction, moveX, moveY, side) => {
      footprintCalls.push({ x, y, direction, moveX, moveY, side });
      return [
        { src: `fp_${direction}.png`, side, x: Math.round(x - moveX * 12), y: Math.round(y) },
        {
          src: `fp_${direction}.png`,
          side: -side,
          x: Math.round(x - moveX * 12),
          y: Math.round(y + 8),
        },
      ];
    },
    isNekoRandomEventBoostActive: () => !lease.asleep,
    getNekoBedCenter: () => ({ x: 40, y: 300 }),
    reserveDesktopNeko: () => ({
      get asleep() {
        return lease.asleep;
      },
      begin() {
        lease.calls.push(["begin"]);
        lease.image = element("img");
        lease.image.className = "desktop-neko-cat";
        lease.image.src = sprites.awake;
        body.append(lease.image);
        return { image: lease.image, x: lease.at.x, y: lease.at.y };
      },
      finish(x, y, options) {
        lease.calls.push(["finish", x, y, options]);
      },
    }),
  };

  const window = {
    innerWidth: width,
    innerHeight: height,
    homeNeko,
    RohinMotionPreference: { query: { matches: reduced } },
    getComputedStyle: (node) => ({ ...node.style }),
    requestAnimationFrame(callback) {
      const handle = nextHandle++;
      frameCallbacks.set(handle, callback);
      return handle;
    },
    cancelAnimationFrame: (handle) => frameCallbacks.delete(handle),
    setTimeout(callback, ms = 0) {
      const handle = nextHandle++;
      timers.set(handle, { at: now + ms, callback });
      return handle;
    },
    clearTimeout: (handle) => timers.delete(handle),
  };
  const document = {
    body,
    createElement: element,
    querySelectorAll: (selector) => all().filter((node) => matches(node, selector)),
  };
  // `new Image()` in the page: a plain function may return the fake element.
  function Image() {
    return element("img");
  }
  const context = vm.createContext({
    window,
    document,
    Image,
    AbortController,
    performance: { now: () => now },
    console,
    clearTimeout: (handle) => timers.delete(handle),
  });
  for (const name of scripts ?? ["fx", "actor", "scene"]) vm.runInContext(SOURCES[name], context);

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  // Advances the virtual clock by `ms` in frames of `dt` ms: due timers fire,
  // animations past their end finish, then frame callbacks run.
  async function pump(ms, dt = 16) {
    const end = now + ms;
    while (now < end - 1e-9) {
      now = Math.min(end, now + dt);
      for (const [handle, timer] of [...timers]) {
        if (timer.at <= now + 1e-9) {
          timers.delete(handle);
          timer.callback();
        }
      }
      for (const animation of animations) if (animation.endAt <= now) animation.finish();
      const callbacks = [...frameCallbacks.values()];
      frameCallbacks.clear();
      for (const callback of callbacks) callback(now);
      await flush();
    }
    await flush();
  }

  return {
    window,
    document,
    body,
    element,
    animations,
    footprintCalls,
    lease,
    sprites,
    pump,
    flush,
    all,
    get now() {
      return now;
    },
    find: (predicate) => all().filter(predicate),
    byClass: (name) => all().filter((node) => node.classList.contains(name)),
    pendingFrames: () => frameCallbacks.size,
    pendingTimers: () => timers.size,
  };
}

// A scene over a fresh world, as the registry makes one.
export function createSceneWorld(options) {
  const world = createWorld(options);
  const control = new AbortController();
  const ctx = world.window.createIntroScene(control, {});
  return { ...world, control, ctx };
}
