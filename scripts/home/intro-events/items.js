// Things the intro events knock, throw and carry: real desktop icons and
// taskbar buttons moved only by transform, decorative props, ballistic tosses
// that land clear of everything, and the way home. Usage: README-items.md.
(() => {
  /** Fixed integration step, in seconds. A path never depends on frame rate. */
  const STEP = 1 / 240;
  const STEP_MS = STEP * 1000;
  /** A toss is put to rest after this many seconds of flight. */
  const MAX_FLIGHT = 6;
  /** Viewport margin a resting item keeps, in px. */
  const MARGIN = 4;
  /** Space a resting item keeps from anything beside it, in px. */
  const GAP = 8;
  /** Below this landing speed (px/s) an item stops bouncing and sits. */
  const SIT_SPEED = 150;
  /** Landing speed (px/s) that counts as the hardest possible hit. */
  const HARDEST = 1600;
  /** A hit at least this hard (0..1) squashes the item and raises dust. */
  const HARD = 0.25;
  /** Friction while an item skids along the ground, px/s². */
  const SKID = 1500;
  /** The spring that rights an item onto a face once it has touched down. */
  const SETTLE = Object.freeze({ stiffness: 320, damping: 30 });
  const SQUASH_MS = 220;
  const FADE_MS = 140;
  /** A hop home with no `ms` takes 0.6 ms per px, within 300 to 900 ms. */
  const HOME = Object.freeze({ perPx: 0.6, min: 300, max: 900 });
  const WINDOW_SELECTOR = ".window, [data-app-window]";
  const ICON_SELECTOR = ".desktop .desktop-icon";
  const BED_SELECTOR = '.desktop .desktop-icon[data-app="neko"]';
  /** Props fly above windows and below cats; kept props drop under the windows. */
  const PROP_Z = "1200";
  const KEPT_Z = "1";
  /** Pale earth and grit that read on a lawn, sky or dark wallpaper alike. */
  const DUST_COLORS = ["#f4eedd", "#d9cdb0", "#b3a382", "#7d6f57"];
  /** Inline properties that draw a real element away from its slot. */
  const MOVE_PROPERTIES = ["translate", "rotate", "scale", "opacity"];
  /** Marks the decorative copy of a real item drawn above open windows. */
  const ALOFT_CLASS = "intro-items-aloft";
  /** A carrier that has not placed its item for this many frames has set it down. */
  const SETTLE_FRAMES = 2;
  /** Attributes a copy must not keep: hooks the site, tests or focus use. */
  const HOOK_ATTRIBUTE = /^(id|name|for|tabindex|accesskey|autofocus|href|data-.*|aria-.*)$/;

  // Each preset is one call with different numbers. Speeds in px/s, spin in
  // degrees/s, gravity in px/s². `turns` fixes the somersaults before the first
  // touch (null: free spin); `tip` is the lean, in degrees, it settles at.
  const PRESETS = Object.freeze({
    // Pushed off its slot: a short hop sideways, one somersault, a small bounce.
    knock: Object.freeze({
      speed: [160, 320],
      lift: [260, 360],
      spin: [320, 480],
      turns: 1,
      gravity: 2800,
      bounce: 0.3,
      friction: 0.5,
      wall: 0.45,
      ceiling: false,
      reach: 1400,
      tip: [8, 14],
    }),
    // Thrown by an explosion: fast and high, off the walls and the top, bounces.
    // Heavier than a knock, after the Minesweeper loss explosion's pieces.
    blast: Object.freeze({
      speed: [600, 1100],
      lift: [1600, 2000],
      spin: [800, 1300],
      turns: null,
      gravity: 4600,
      bounce: 0.4,
      friction: 0.6,
      wall: 0.5,
      ceiling: true,
      reach: 2000,
      tip: [0, 16],
    }),
    // Dropped by a running cat: a small hop, a rock forward and a skid.
    drop: Object.freeze({
      speed: [80, 180],
      lift: [160, 240],
      spin: [90, 160],
      turns: 0,
      gravity: 2800,
      bounce: 0.22,
      friction: 0.7,
      wall: 0.45,
      ceiling: false,
      reach: 700,
      tip: [4, 10],
    }),
  });

  // --- Pure helpers (exported for tests) ------------------------------------

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  /** A repeatable random source: `rng()` in [0, 1), plus helpers. */
  function random(seed = Math.floor(Math.random() * 2 ** 32)) {
    let state = seed >>> 0;
    const rng = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    rng.seed = seed >>> 0;
    rng.between = (low, high) => low + (high - low) * rng();
    rng.sign = () => (rng() < 0.5 ? -1 : 1);
    rng.shuffle = (list) => {
      const copy = [...list];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    return rng;
  }

  /** Half the width and height of the box that holds a w×h item turned `deg`. */
  function halfExtents(width, height, deg) {
    const radians = (deg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    return { x: (width * cos + height * sin) / 2, y: (width * sin + height * cos) / 2 };
  }

  /** The same angle in (-180, 180]. */
  const normalAngle = (deg) => {
    const turned = ((((deg + 180) % 360) + 360) % 360) - 180;
    return turned === -180 ? 180 : turned;
  };

  /** Nearest whole quarter turn: the face an item comes to rest on. */
  const face = (deg) => Math.round(deg / 90) * 90;
  /** The angle a preset settles at from `deg`: upright after planned turns, else any face. */
  const settleAngle = (preset, deg, tip) =>
    preset.turns === null ? face(deg - tip) + tip : Math.round((deg - tip) / 360) * 360 + tip;

  /** Radius of the square that holds an item at any face with its largest lean. */
  function reach(width, height, tip = 16) {
    const side = Math.max(width, height);
    return halfExtents(side, side, tip).x;
  }

  /**
   * One fixed step of a body `{ x, y, vx, vy, a, w, touched, rest }` inside
   * `world` `{ left, right, top, ground }`. Hits harder than a sit are pushed
   * to `impacts` as `{ step, x, y, strength }`.
   */
  function advance(body, size, world, preset, tip, impacts, step) {
    const b = body;
    b.vy += preset.gravity * STEP;
    b.x += b.vx * STEP;
    b.y += b.vy * STEP;
    b.a += b.w * STEP;
    const half = halfExtents(size.width, size.height, b.a);
    const low = world.left + half.x;
    const high = world.right - half.x;
    if (b.x < low || b.x > high) {
      b.x = clamp(b.x, low, high);
      b.vx = -b.vx * preset.wall;
      b.w *= 0.7;
    }
    if (preset.ceiling && b.vy < 0 && b.y < world.top + half.y) {
      b.y = world.top + half.y;
      b.vy = -b.vy * 0.4;
    }
    const floor = world.ground - half.y;
    // Something starting below the ground line (a taskbar button) rises clear first.
    if (b.y <= floor) b.cleared = true;
    const grounded = b.cleared && b.y >= floor - 0.5;
    if (grounded) {
      b.y = floor;
      if (b.vy > SIT_SPEED) {
        impacts.push({ step, x: b.x, y: world.ground, strength: Math.min(1, b.vy / HARDEST) });
        b.vy = -b.vy * preset.bounce;
        b.vx *= preset.friction;
        b.w *= 0.35;
        b.touched = true;
      } else {
        b.vy = Math.min(0, b.vy);
        b.vx -= Math.sign(b.vx) * Math.min(Math.abs(b.vx), SKID * STEP);
        b.touched = true;
      }
    }
    if (!b.touched) return;
    // Once down, it rights itself onto a face, leaning by `tip`.
    const target = settleAngle(preset, b.a, tip);
    b.w += (-(b.a - target) * SETTLE.stiffness - b.w * SETTLE.damping) * STEP;
    const still = Math.abs(b.vx) < 6 && Math.abs(b.w) < 8 && Math.abs(b.a - target) < 0.5;
    if (grounded && b.vy === 0 && still) {
      b.a = target;
      b.y = world.ground - halfExtents(size.width, size.height, target).y;
      Object.assign(b, { vx: 0, vy: 0, w: 0, rest: true });
    }
  }

  /**
   * The whole flight of an item from `start` `{ x, y, vx, vy, a, w }`.
   * Returns `{ path, steps, impacts, rest }`: `path` holds x, y and angle for
   * every step, `rest` the pose it ends in.
   */
  function simulate(start, size, world, preset, tip) {
    const body = { ...start, touched: false, cleared: false, rest: false };
    const limit = Math.ceil(MAX_FLIGHT / STEP);
    const path = [body.x, body.y, body.a];
    const impacts = [];
    for (let step = 1; step <= limit && !body.rest; step += 1) {
      advance(body, size, world, preset, tip, impacts, step);
      path.push(body.x, body.y, body.a);
    }
    if (!body.rest) {
      // Out of time: lay it down where it is.
      const angle = settleAngle(preset, body.a, tip);
      body.a = angle;
      body.y = world.ground - halfExtents(size.width, size.height, angle).y;
      path.push(body.x, body.y, body.a);
    }
    return {
      path: Float64Array.from(path),
      steps: path.length / 3,
      impacts,
      rest: { x: body.x, y: body.y, rotate: body.a },
    };
  }

  /**
   * The sideways speed in [-limit, limit] whose flight rests nearest `targetX`,
   * choosing the solution closest to `preferred` when there are several.
   */
  function solveSpeed(launch, size, world, preset, tip, targetX, preferred) {
    const restX = (vx) => simulate({ ...launch, vx }, size, world, preset, tip).rest.x;
    const limit = preset.reach;
    const count = 20;
    const grid = Array.from({ length: count + 1 }, (_, i) => -limit + (2 * limit * i) / count);
    const misses = grid.map((vx) => restX(vx) - targetX);
    let best = null;
    for (let i = 0; i < count; i += 1) {
      if (Math.sign(misses[i]) === Math.sign(misses[i + 1]) && misses[i] !== 0) continue;
      const middle = (grid[i] + grid[i + 1]) / 2;
      if (!best || Math.abs(middle - preferred) < Math.abs(best.middle - preferred)) {
        best = { low: grid[i], high: grid[i + 1], miss: misses[i], middle };
      }
    }
    if (!best) {
      const index = misses.reduce(
        (at, miss, i) => (Math.abs(miss) < Math.abs(misses[at]) ? i : at),
        0,
      );
      return grid[index];
    }
    let { low, high, miss } = best;
    for (let i = 0; i < 14; i += 1) {
      const middle = (low + high) / 2;
      const next = restX(middle) - targetX;
      if (Math.sign(next) === Math.sign(miss)) {
        low = middle;
        miss = next;
      } else high = middle;
    }
    return (low + high) / 2;
  }

  /**
   * Launch numbers for a toss from `from` `{ x, y, rotate }` heading
   * `direction` (-1 or 1), drawn from `preset` with `rng`. `lift` and `spin`
   * replace the drawn numbers. Something starting below the ground line (a
   * taskbar button) gets enough lift to clear it.
   */
  function launchFrom({ from, size, world, preset, rng, direction, lift, spin }) {
    const below = from.y - (world.ground - halfExtents(size.width, size.height, from.rotate).y);
    const clearing = below > 0 ? Math.sqrt(2 * preset.gravity * (below + 24)) : 0;
    return {
      x: from.x,
      y: from.y,
      a: from.rotate,
      vx: direction * rng.between(...preset.speed),
      vy: -Math.max(lift ?? rng.between(...preset.lift), clearing),
      w: spin ?? direction * rng.between(...preset.spin),
      tip: direction * rng.between(...preset.tip),
      spun: spin !== undefined,
    };
  }

  /**
   * Aims `launch` to rest at `targetX`: the sideways speed solved (mirrored
   * when the target lies behind it), the spin tuned to `turns`, and any last
   * miss spread along the path. Returns the flight with its `launch`.
   */
  function plan({ launch: drawn, size, world, preset, targetX }) {
    const launch = { ...drawn };
    if (Math.sign(targetX - launch.x) === -Math.sign(launch.vx)) {
      launch.vx = -launch.vx;
      launch.w = -launch.w;
      launch.tip = -launch.tip;
    }
    const direction = Math.sign(launch.vx) || 1;
    const { tip } = launch;
    launch.vx = solveSpeed(launch, size, world, preset, tip, targetX, launch.vx);
    let flight = simulate(launch, size, world, preset, tip);
    if (preset.turns !== null && !launch.spun) {
      // Somersault a whole number of times before the first touch, as the intro
      // does. The spin barely moves the path; the last miss is spread below.
      for (let i = 0; i < 2 && flight.impacts.length; i += 1) {
        const seconds = flight.impacts[0].step * STEP;
        const goal = face(launch.a) + direction * (preset.turns * 360 + Math.abs(tip));
        launch.w = (goal - launch.a) / seconds;
        flight = simulate(launch, size, world, preset, tip);
      }
    }
    const miss = targetX - flight.rest.x;
    const last = flight.steps - 1;
    for (let k = 0; k <= last; k += 1) flight.path[k * 3] += (miss * k) / Math.max(1, last);
    flight.rest.x = targetX;
    for (const hit of flight.impacts) hit.x += (miss * hit.step) / Math.max(1, last);
    return { ...flight, launch };
  }

  /**
   * The free centre-x nearest `near` for a square of radius `radius` resting
   * with its bottom on `area.ground`, clear of `boxes` `[left, right, top,
   * bottom]`; undefined when the ground row is full.
   */
  function freeSpot(boxes, area, radius, near) {
    const top = area.ground - 2 * radius;
    const blocked = boxes
      .filter(([, , boxTop, boxBottom]) => boxBottom > top && boxTop < area.ground)
      .map(([left, right]) => [left - radius - GAP, right + radius + GAP]);
    const low = area.left + radius;
    const high = area.right - radius;
    const free = (x) => x >= low && x <= high && !blocked.some(([a, b]) => x > a && x < b);
    return [clamp(near, low, high), ...blocked.flat()]
      .filter(free)
      .sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0];
  }

  /** How long a hop home over `distance` px takes when no `ms` is given. */
  function homeMs(distance) {
    return clamp(HOME.perPx * distance, HOME.min, HOME.max);
  }

  /** A short squash and stretch after a hit at `t` ms of `strength`: [sx, sy]. */
  function squashAt(t, strength) {
    if (t < 0 || t >= SQUASH_MS) return [1, 1];
    const depth = 0.24 * strength;
    const u = t / SQUASH_MS;
    const sy =
      u < 0.3
        ? 1 - depth * (u / 0.3)
        : u < 0.65
          ? 1 - depth + 1.3 * depth * ((u - 0.3) / 0.35)
          : 1 + 0.3 * depth * (1 - (u - 0.65) / 0.35);
    return [Math.round((1 / sy) * 1000) / 1000, Math.round(sy * 1000) / 1000];
  }

  // --- Page state shared by every scene -------------------------------------

  /** element -> item, for every real element or prop a live scene holds. */
  const held = new Map();
  /** Props left on the page after their scene; they still take up ground. */
  const kept = new Set();

  const visible = (el) =>
    el.isConnected &&
    (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : true) &&
    el.getClientRects().length > 0;
  const box = (rect) => [rect.left, rect.right, rect.top, rect.bottom];
  const overlaps = (a, b) => a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2];

  /** Open windows, outermost only. */
  const windows = () =>
    [...document.querySelectorAll(WINDOW_SELECTOR)].filter(
      (win) =>
        !win.parentElement?.closest(WINDOW_SELECTOR) &&
        !win.classList.contains("is-closing") &&
        !win.classList.contains("is-hidden") &&
        visible(win),
    );

  /** The area items move in: the viewport, with the taskbar top as the ground. */
  function bounds() {
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const taskbar = document.querySelector(".taskbar");
    const ground = taskbar ? taskbar.getBoundingClientRect().top : height;
    return { left: MARGIN, top: MARGIN, right: width - MARGIN, ground: ground - MARGIN };
  }

  /** What a landing must keep clear of, as boxes, ignoring `except`. */
  function obstacles(except) {
    const boxes = windows().map((win) => box(win.getBoundingClientRect()));
    for (const icon of document.querySelectorAll(ICON_SELECTOR)) {
      if (!visible(icon)) continue;
      const item = held.get(icon);
      boxes.push(item ? item.slotBox() : box(icon.getBoundingClientRect()));
    }
    for (const item of held.values()) {
      if (item === except) continue;
      if (item.claim) boxes.push(item.claim);
      else if (!item.real) boxes.push(box(item.el.getBoundingClientRect()));
    }
    for (const el of kept) {
      if (el.isConnected) boxes.push(box(el.getBoundingClientRect()));
      else kept.delete(el);
    }
    return boxes;
  }

  /** The nearest ancestor whose overflow would clip a displaced element. */
  function clipper(el) {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") return node;
    }
    return null;
  }

  /** The element's own translate in px (percentages are of its own box). */
  function ownTranslate(el) {
    const value = window.getComputedStyle(el).translate;
    if (!value || value === "none") return { x: 0, y: 0 };
    const [x = "0", y = "0"] = value.split(/\s+/);
    const px = (part, size) =>
      part.endsWith("%") ? (Number.parseFloat(part) * size) / 100 : Number.parseFloat(part) || 0;
    return { x: px(x, el.offsetWidth), y: px(y, el.offsetHeight) };
  }

  const abortError = () => new DOMException("The scene ended", "AbortError");

  // --- Items for one scene ---------------------------------------------------

  function createItems(ctx) {
    const mine = [];
    let ended = false;
    const onResize = () => {
      for (const item of mine) item.remeasure?.();
    };
    window.addEventListener("resize", onResize);
    ctx.clean(() => {
      ended = true;
      window.removeEventListener("resize", onResize);
      for (const item of [...mine].reverse()) item.end();
    });

    /**
     * The promise itself, marked handled: one that nobody awaits reports no
     * unhandled rejection; a caller who awaits it still sees the rejection.
     */
    function quiet(promise) {
      promise.catch(() => {});
      return promise;
    }
    /** `fn` with every promise it returns made quiet. */
    const quietly =
      (fn) =>
      (...args) =>
        quiet(fn(...args));

    /**
     * Drives `frame(elapsedMs, running)` every animation frame until it
     * returns false, then resolves true. Another motion or a carrier's `place`
     * taking the item over resolves `interrupted`; the scene ending rejects.
     * A frame whose callbacks did either sees `running()` false and must not
     * draw again; nothing is scheduled after it.
     */
    function motion(item, frame, interrupted) {
      if (ended || ctx.signal.aborted) return quiet(Promise.reject(abortError()));
      item.stop();
      let raf = 0;
      let started = null;
      let cancelled = false;
      const running = () => !cancelled;
      const promise = new Promise((resolve, reject) => {
        const stop = (outcome) => {
          cancelled = true;
          window.cancelAnimationFrame(raf);
          item.current = null;
          if (outcome === "end") reject(abortError());
          else resolve(interrupted);
        };
        item.current = { stop };
        const tick = (now) => {
          started ??= now;
          let more;
          try {
            more = frame(now - started, running);
          } catch (error) {
            if (cancelled) return;
            item.current = null;
            reject(error);
            return;
          }
          if (cancelled) return;
          if (more) raf = window.requestAnimationFrame(tick);
          else {
            item.current = null;
            resolve(true);
          }
        };
        raf = window.requestAnimationFrame(tick);
      });
      return quiet(promise);
    }

    /** `ms` of `step(p)` for p in (0, 1]; resolves true at the end. */
    const tween = (item, ms, step) =>
      motion(
        item,
        (elapsed) => {
          const p = ms > 0 ? Math.min(1, elapsed / ms) : 1;
          step(p);
          return p < 1;
        },
        false,
      );

    /** Pixel dust kicked up from the ground at (x, y). */
    function dust(x, y, strength, rng) {
      const cloud = document.createElement("div");
      cloud.setAttribute("aria-hidden", "true");
      Object.assign(cloud.style, {
        position: "fixed",
        left: `${Math.round(x)}px`,
        top: `${Math.round(y)}px`,
        width: "0",
        height: "0",
        pointerEvents: "none",
        zIndex: "1190",
      });
      let longest = 0;
      const count = 5 + Math.round(9 * strength);
      for (let i = 0; i < count; i += 1) {
        const grain = document.createElement("i");
        const size = rng() < 0.45 ? 4 : 3;
        Object.assign(grain.style, {
          position: "absolute",
          left: "0",
          top: "0",
          width: `${size}px`,
          height: `${size}px`,
          background: DUST_COLORS[Math.floor(rng() * DUST_COLORS.length)],
        });
        cloud.append(grain);
        const vx = rng.between(-150, 150) * (0.5 + strength);
        const vy = -rng.between(60, 210) * (0.5 + strength);
        const life = rng.between(220, 420);
        longest = Math.max(longest, life);
        const at = (u) => {
          const t = (u * life) / 1000;
          return `${Math.round(vx * t)}px ${Math.round(vy * t + 350 * t * t)}px`;
        };
        grain.animate(
          [
            { translate: at(0), opacity: 1 },
            { translate: at(0.33), opacity: 1 },
            { translate: at(0.66), opacity: 0.8 },
            { translate: at(1), opacity: 0 },
          ],
          { duration: life, fill: "both" },
        );
      }
      ctx.add(cloud);
      const timer = window.setTimeout(() => cloud.remove(), longest + 50);
      ctx.clean(() => window.clearTimeout(timer));
    }

    /** The parts real elements and props share. `draw` writes a pose. */
    function base(el, kind, width, height) {
      const item = {
        el,
        real: kind === "real",
        width,
        height,
        claim: null,
        current: null,
        pose: { x: 0, y: 0, rotate: 0 },
        get x() {
          return item.pose.x;
        },
        get y() {
          return item.pose.y;
        },
        get rotate() {
          return item.pose.rotate;
        },
        stop() {
          item.current?.stop("interrupt");
        },
        /** Draws it centred at (x, y), turned `rotate` degrees. For carriers. */
        place(x, y, { rotate = 0 } = {}) {
          if (!item.live()) return;
          item.stop();
          item.claim = null;
          item.draw(x, y, rotate);
        },
        /** A shiver in place, as something coming loose. Resolves true when done. */
        wobble({ ms = 360, angle = 6 } = {}) {
          if (ctx.reduced) return Promise.resolve(true);
          const { x, y, rotate } = item.pose;
          return tween(item, ms, (p) => {
            const swing = Math.sin(p * Math.PI * 6) * angle * (1 - p);
            item.draw(x, y + Math.abs(swing) * 0.3, rotate + swing);
          });
        },
        /**
         * Throws it: a preset (`knock`, `blast`, `drop`) with optional `to`
         * (a landing), `near`, `away` (the point it was hit from), `seed`,
         * `lift`, `spin` and `onImpact(hit)`. Resolves with the pose it rests
         * in, or null when it has nowhere to land or another call took it
         * over in flight.
         */
        toss: quietly(
          async ({ preset = "knock", to, near, away, seed, lift, spin, onImpact } = {}) => {
            if (ended || ctx.signal.aborted) throw abortError();
            const numbers = PRESETS[preset];
            if (!numbers) throw new Error(`Unknown toss preset: ${preset}`);
            const rng = random(seed);
            item.stop();
            const from = { ...item.pose };
            const world = bounds();
            const size = { width: item.width, height: item.height };
            const direction = (away && Math.sign(from.x - away.x)) || rng.sign();
            const launch = launchFrom({
              from,
              size,
              world,
              preset: numbers,
              rng,
              direction,
              lift,
              spin,
            });
            // Unless told, it lands at the free spot nearest where it would fall by itself.
            const free = () => simulate(launch, size, world, numbers, launch.tip).rest.x;
            const spot = to ?? landing(item, { near: near ?? free() });
            if (!spot) return null;
            item.claim = spot.claim ?? claimAt(item, spot.x);
            if (ctx.reduced) return calmToss(item, spot, world);
            const flight = plan({ launch, size, world, preset: numbers, targetX: spot.x });
            // The planned path, for probes that compare it with what was drawn.
            item.flight = flight;
            const last = flight.steps - 1;
            const end = last * STEP_MS + SQUASH_MS;
            let next = 0;
            let hit = null;
            item.airborne(true);
            const done = await motion(
              item,
              (elapsed, running) => {
                const k = Math.min(last, Math.floor(elapsed / STEP_MS));
                while (next < flight.impacts.length && flight.impacts[next].step <= k) {
                  const impact = flight.impacts[next];
                  next += 1;
                  onImpact?.({ ...impact, index: next - 1 });
                  // The handler took it over or ended the scene: draw nothing more.
                  if (!running()) return false;
                  if (impact.strength >= HARD) {
                    hit = impact;
                    dust(impact.x, impact.y, impact.strength, rng);
                  }
                }
                const [sx, sy] = hit
                  ? squashAt(elapsed - hit.step * STEP_MS, hit.strength)
                  : [1, 1];
                const path = flight.path;
                item.draw(path[k * 3], path[k * 3 + 1], path[k * 3 + 2], sx, sy);
                return elapsed < end;
              },
              null,
            ).finally(() => item.airborne(false));
            if (done === null) return null;
            const rest = { ...flight.rest, rotate: normalAngle(flight.rest.rotate) };
            item.draw(rest.x, rest.y, rest.rotate);
            return rest;
          },
        ),
        live: () => !ended && held.get(el) === item,
        /** Told when a flight starts and ends; a real item draws a copy above windows. */
        airborne() {},
      };
      return item;
    }

    /** The box an item claims resting at `x` on the ground. */
    function claimAt(item, x) {
      const area = bounds();
      const radius = reach(item.width, item.height);
      return [x - radius, x + radius, area.ground - 2 * radius, area.ground];
    }

    /** Reduced motion: fade out, appear upright at the spot, fade in. */
    async function calmToss(item, spot, world) {
      const y = world.ground - item.height / 2;
      if (!(await tween(item, FADE_MS, (p) => item.fade(1 - p)))) return null;
      item.draw(spot.x, y, 0);
      if (!(await tween(item, FADE_MS, (p) => item.fade(p)))) return null;
      return { x: spot.x, y, rotate: 0 };
    }

    /**
     * Where `item` can come to rest on the ground row near `near` (default:
     * under where it is), clear of windows, icons, the Neko bed and other
     * resting things: `{ x, y, claim }`, reserved for it, or null.
     */
    function landing(item, { near = item.x } = {}) {
      const area = bounds();
      const radius = reach(item.width, item.height);
      const x = freeSpot(obstacles(item), area, radius, near);
      if (x === undefined) return null;
      const spot = { x, y: area.ground - item.height / 2, claim: claimAt(item, x) };
      item.claim = spot.claim;
      return spot;
    }

    function track(item) {
      held.set(item.el, item);
      mine.push(item);
      return item;
    }

    /** A desktop icon or taskbar button, still itself, moved by transform. */
    function real(el) {
      if (ended || ctx.signal.aborted) throw abortError();
      const owner = held.get(el);
      if (owner) {
        if (mine.includes(owner)) return owner;
        throw new Error("Another scene holds this element");
      }
      if (!(el instanceof HTMLElement) || !visible(el)) {
        throw new Error("Only a visible element can become an item");
      }
      const hadStyle = el.hasAttribute("style");
      const saved = new Map();
      const write = (property, value) => {
        if (!saved.has(property)) {
          saved.set(property, [
            el.style.getPropertyValue(property),
            el.style.getPropertyPriority(property),
          ]);
        }
        el.style.setProperty(property, value);
      };
      const restore = () => {
        for (const [property, [value, priority]] of saved) {
          if (value) el.style.setProperty(property, value, priority);
          else el.style.removeProperty(property);
        }
        saved.clear();
        if (!hadStyle && !el.style.length) {
          // Chromium syncs the attribute lazily after removeProperty; unless it
          // is read first, removing it leaves an empty style="" behind.
          el.getAttribute("style");
          el.removeAttribute("style");
        }
      };
      const strip = clipper(el);
      // Our translate replaces the element's own, so carry that one along.
      const own = ownTranslate(el);
      let spacer = null;
      let slot;
      /** Its home slot: the centre and box with nothing of ours applied. */
      const measure = () => {
        if (spacer) return spacer.getBoundingClientRect();
        const ours = MOVE_PROPERTIES.filter((p) => saved.has(p));
        const values = ours.map((p) => el.style.getPropertyValue(p));
        for (const p of ours) {
          const [value, priority] = saved.get(p);
          if (value) el.style.setProperty(p, value, priority);
          else el.style.removeProperty(p);
        }
        const rect = el.getBoundingClientRect();
        ours.forEach((p, i) => {
          el.style.setProperty(p, values[i]);
        });
        return rect;
      };
      const remeasure = () => {
        const pose = item.pose;
        const home = slot && pose.x === slot.x && pose.y === slot.y && pose.rotate === 0;
        const rect = measure();
        slot = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, rect };
        const { left, top } = reference().getBoundingClientRect();
        anchor = { left, top };
        if (spacer) {
          write("left", `${rect.left}px`);
          write("top", `${rect.top}px`);
        }
        // A taken item at rest is redrawn so the picture matches its
        // coordinates: in its slot if it was there, else where it lies.
        if (saved.has("translate") && !item.current) {
          if (home) item.draw(slot.x, slot.y, 0);
          else item.draw(pose.x, pose.y, pose.rotate);
        }
      };
      const width = el.offsetWidth || el.getBoundingClientRect().width;
      const height = el.offsetHeight || el.getBoundingClientRect().height;
      const item = base(el, "real", width, height);
      let opacity = 1;

      // In the air or on a cat's back it is drawn again above open windows,
      // which its own stacking context keeps it under: a decorative copy on
      // <body> in the prop layer, matched to it every frame. The element
      // itself stays where it is and answers a real pointer wherever no window
      // covers it. At rest there is no copy and a window may cover it.
      let copy = null;
      let copyFrame = 0;
      let flying = false;
      let carry = null;
      // Frames since a carrier last placed it (a put-down arc clears `carry` first).
      let sincePlace = SETTLE_FRAMES;
      // Where the element's containing box was when the slot was measured;
      // a shake of the desktop moves it, and the copy moves with it.
      let anchor = { left: 0, top: 0 };
      const reference = () => spacer ?? el.parentElement;
      const aloft = () => flying || Boolean(carry) || sincePlace < SETTLE_FRAMES;
      const makeCopy = () => {
        const node = el.cloneNode(true);
        for (const part of [node, ...node.querySelectorAll("*")]) {
          for (const name of part.getAttributeNames()) {
            if (HOOK_ATTRIBUTE.test(name)) part.removeAttribute(name);
          }
        }
        node.removeAttribute("style");
        node.classList.add(ALOFT_CLASS);
        node.setAttribute("aria-hidden", "true");
        node.setAttribute("inert", "");
        return node;
      };
      const syncCopy = () => {
        const now = reference().getBoundingClientRect();
        const look = window.getComputedStyle(el);
        // The element's layout box: the slot less its own translate, which
        // ours replaces (a lifted element sits exactly on its spacer).
        const left = slot.rect.left - (spacer ? 0 : own.x) + now.left - anchor.left;
        const top = slot.rect.top - (spacer ? 0 : own.y) + now.top - anchor.top;
        Object.assign(copy.style, {
          position: "fixed",
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          height: `${height}px`,
          margin: "0",
          boxSizing: "border-box",
          transitionProperty: "none",
          pointerEvents: "none",
          zIndex: PROP_Z,
          translate: el.style.translate,
          rotate: el.style.rotate,
          scale: el.style.scale,
          transformOrigin: look.transformOrigin,
          opacity: look.opacity,
          // Hover, press and focus show on the element; the copy shows them too.
          backgroundColor: look.backgroundColor,
          outline: `${look.outlineWidth} ${look.outlineStyle} ${look.outlineColor}`,
          outlineOffset: look.outlineOffset,
        });
      };
      const dropCopy = () => {
        window.cancelAnimationFrame(copyFrame);
        copy?.remove();
        copy = null;
      };
      const follow = () => {
        sincePlace += 1;
        if (!aloft()) {
          dropCopy();
          return;
        }
        syncCopy();
        copyFrame = window.requestAnimationFrame(follow);
      };
      const showCopy = () => {
        if (!aloft()) {
          dropCopy();
          return;
        }
        if (copy) return;
        copy = makeCopy();
        syncCopy();
        document.body.append(copy);
        copyFrame = window.requestAnimationFrame(follow);
      };
      item.airborne = (on) => {
        flying = on && !ctx.reduced;
        showCopy();
      };
      // A cat sets `carry` as it lifts the item and clears it to set it down.
      Object.defineProperty(item, "carry", {
        get: () => carry,
        set(value) {
          carry = value;
          showCopy();
        },
      });
      const carrierPlace = item.place;
      item.place = (x, y, options) => {
        if (!item.live()) return;
        sincePlace = 0;
        carrierPlace(x, y, options);
        showCopy();
      };

      item.draw = (x, y, rotate, sx = 1, sy = 1) => {
        // Taken again after a release: out of its clipping strip once more.
        if (strip && !spacer) {
          lift();
          remeasure();
        }
        item.pose = { x, y, rotate };
        // Squash about the bottom edge, which stays on the ground.
        const drop = (height / 2) * (1 - sy);
        // Longhands, so an element's own inline longhands are saved exactly.
        write("transition-property", "none");
        // Above its neighbours in its own row or column, so it is drawn and hit there.
        write("z-index", "1");
        const dx = Math.round(own.x + x - slot.x);
        const dy = Math.round(own.y + y + drop - slot.y);
        write("translate", `${dx}px ${dy}px`);
        write("rotate", `${Math.round(rotate * 100) / 100}deg`);
        if (sx !== 1 || sy !== 1 || saved.has("scale")) write("scale", `${sx} ${sy}`);
        if (copy) syncCopy();
      };
      item.fade = (value) => {
        opacity = value;
        write("opacity", String(Math.round(value * 1000) / 1000));
        if (copy) syncCopy();
      };
      item.remeasure = remeasure;
      item.slotBox = () => box(slot.rect);
      Object.defineProperty(item, "slot", { get: () => ({ x: slot.x, y: slot.y }) });
      /** Puts it back in its slot exactly as it was. Safe to call twice. */
      item.release = () => {
        item.stop();
        item.claim = null;
        flying = false;
        sincePlace = SETTLE_FRAMES;
        dropCopy();
        restore();
        spacer?.remove();
        spacer = null;
        item.pose = { x: slot.x, y: slot.y, rotate: 0 };
        opacity = 1;
      };
      /**
       * Back into its slot: a short hop home (`ms`, by default scaled to the
       * distance by homeMs), or under reduced motion a plain fade. Released
       * at the end. Resolves true once home.
       */
      item.home = quietly(async ({ ms } = {}) => {
        if (!item.live()) return false;
        if (ctx.reduced) {
          const shown = opacity;
          if (!(await tween(item, FADE_MS, (p) => item.fade(shown * (1 - p))))) return false;
          item.draw(slot.x, slot.y, 0);
          if (!(await tween(item, FADE_MS, (p) => item.fade(p)))) return false;
          item.release();
          return true;
        }
        const from = { ...item.pose, rotate: normalAngle(item.pose.rotate) };
        const distance = Math.hypot(slot.x - from.x, slot.y - from.y);
        const arc = Math.min(40, 10 + 0.08 * distance);
        item.airborne(true);
        const arrived = await tween(item, ms ?? homeMs(distance), (p) => {
          const k = 1 - (1 - p) * (1 - p);
          item.draw(
            from.x + (slot.x - from.x) * k,
            from.y + (slot.y - from.y) * k - 4 * arc * p * (1 - p),
            from.rotate * (1 - k),
          );
        }).finally(() => item.airborne(false));
        if (arrived) item.release();
        return arrived;
      });
      item.end = () => {
        item.current?.stop("end");
        item.release();
        held.delete(el);
      };
      const lift = () => {
        // A clipping strip (the taskbar's) would hide it in flight: take it out
        // of the flow at its own spot and hold the space with a spacer.
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        spacer = document.createElement("span");
        spacer.setAttribute("aria-hidden", "true");
        Object.assign(spacer.style, {
          display: "inline-block",
          flex: "none",
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          margin: style.margin,
          pointerEvents: "none",
        });
        el.before(spacer);
        write("position", "fixed");
        for (const side of ["top", "right", "bottom", "left"]) write(`margin-${side}`, "0");
        write("box-sizing", "border-box");
        write("width", `${rect.width}px`);
        write("height", `${rect.height}px`);
      };
      track(item);
      remeasure();
      item.draw(slot.x, slot.y, 0);
      return item;
    }

    /**
     * A decorative prop from an image path or a node, `width`×`height`,
     * centred at (x, y). Removed at scene end unless `persist`.
     */
    function prop(
      source,
      { width, height = width, x = 0, y = 0, rotate = 0, persist = false } = {},
    ) {
      if (ended || ctx.signal.aborted) throw abortError();
      if (!(width > 0)) throw new Error("A prop needs a width");
      let el = source;
      if (typeof source === "string") {
        el = document.createElement("img");
        el.src = source;
        el.alt = "";
        el.draggable = false;
      }
      el.setAttribute("aria-hidden", "true");
      Object.assign(el.style, {
        position: "fixed",
        left: "0",
        top: "0",
        width: `${width}px`,
        height: `${height}px`,
        maxWidth: "none",
        margin: "0",
        pointerEvents: "none",
        zIndex: PROP_Z,
        imageRendering: "pixelated",
      });
      const item = base(el, "prop", width, height);
      item.draw = (px, py, turn, sx = 1, sy = 1) => {
        item.pose = { x: px, y: py, rotate: turn };
        const drop = (height / 2) * (1 - sy);
        el.style.translate = `${Math.round(px - width / 2)}px ${Math.round(py + drop - height / 2)}px`;
        el.style.rotate = `${Math.round(turn * 100) / 100}deg`;
        el.style.scale = sx === 1 && sy === 1 ? "" : `${sx} ${sy}`;
      };
      item.fade = (value) => {
        el.style.opacity = String(Math.round(value * 1000) / 1000);
      };
      /** Fades it out over `ms` and takes it off the page. */
      item.remove = quietly(async ({ ms = 0 } = {}) => {
        if (ms > 0 && item.live() && !ctx.reduced) await tween(item, ms, (p) => item.fade(1 - p));
        item.stop();
        held.delete(el);
        kept.delete(el);
        el.remove();
        return true;
      });
      item.end = () => {
        item.current?.stop("end");
        held.delete(el);
        el.style.scale = "";
        if (persist && el.isConnected) {
          el.style.opacity = "";
          el.style.zIndex = KEPT_Z;
          kept.add(el);
        } else el.remove();
      };
      // Pose first, then attach: nothing is ever drawn at the corner.
      item.draw(x, y, rotate);
      document.body.append(el);
      track(item);
      return item;
    }

    /** True for the Neko bed's desktop icon. */
    const isBed = (el) => !!el?.matches?.(BED_SELECTOR);

    /**
     * `count` random visible desktop icons, never one held by a scene or
     * covered by an open window, nor the Neko bed unless `bed`, nor one in
     * `exclude` (elements or app ids). Repeatable for a `seed`.
     */
    function pickIcons({ count = 1, exclude = [], seed, bed = false } = {}) {
      const covers = windows().map((win) => box(win.getBoundingClientRect()));
      const pool = [...document.querySelectorAll(ICON_SELECTOR)].filter((icon) => {
        if (!visible(icon) || held.has(icon) || (!bed && isBed(icon))) return false;
        if (exclude.includes(icon) || exclude.includes(icon.dataset.app)) return false;
        const own = box(icon.getBoundingClientRect());
        return !covers.some((cover) => overlaps(own, cover));
      });
      return random(seed).shuffle(pool).slice(0, Math.max(0, count));
    }

    return Object.freeze({
      real,
      prop,
      landing,
      isBed,
      pickIcons,
      bounds,
      random,
      PRESETS,
    });
  }

  window.IntroItems = Object.freeze(
    Object.assign(createItems, {
      PRESETS,
      STEP,
      random,
      halfExtents,
      normalAngle,
      reach,
      simulate,
      solveSpeed,
      launchFrom,
      plan,
      freeSpot,
      squashAt,
      HOME,
      homeMs,
    }),
  );
})();
