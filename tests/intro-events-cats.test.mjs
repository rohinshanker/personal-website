import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createWorld } from "./helpers/intro-kit-world.mjs";

const source = readFileSync(
  new URL("../scripts/home/intro-events/cats.js", import.meta.url),
  "utf8",
);

// The real kit over the fake page; cats.js defines into a stub registry and
// draws from `random`: a list (then 0.5) or a function. For C08 the list is
// direction, lane, sway, wavelength, phase. `page` adds what the other gags
// read: desktop icons, open windows, the production popup and its hooks.
function setup({
  reduced = false,
  width = 1280,
  height = 800,
  random = [0.2, 0.5, 0.5, 0.5, 0],
  asleep = false,
  icons = [],
  windows = [],
  covered = () => false,
} = {}) {
  const world = createWorld({ reduced, width, height });
  world.lease.asleep = asleep;
  const defined = new Map();
  world.window.IntroEvents = {
    define: (id, run, module) => defined.set(id, { run, module }),
  };
  const draws = [...(Array.isArray(random) ? random : [])];
  const seeded = Object.create(Math);
  seeded.random = typeof random === "function" ? random : () => draws.shift() ?? 0.5;
  const page = fakePage(world, { icons, windows, covered });
  vm.runInContext(
    source,
    vm.createContext({ window: world.window, document: world.document, Math: seeded }),
  );
  const control = new AbortController();
  const ctx = world.window.createIntroScene(control, {});
  world.groomingCalls = [];
  const guest = ctx.guest;
  ctx.guest = (...args) => {
    const cat = guest(...args);
    for (const name of ["play", "exit"]) {
      const verb = cat[name];
      cat[name] = (...values) => {
        const call = { name, args: values, at: world.now };
        world.groomingCalls.push(call);
        return verb(...values).then((value) => {
          call.doneAt = world.now;
          return value;
        });
      };
    }
    return cat;
  };
  return { world, defined, ctx, control, page };
}

// A rectangle helper for fake elements.
const box = (left, top, width, height) => ({ left, top, width, height });

function fakePage(world, { icons, windows, covered }) {
  const { window, document, element } = world;
  const listeners = [];
  window.addEventListener = (type, handler, options) => listeners.push({ type, handler, options });
  window.removeEventListener = (type, handler) => {
    const index = listeners.findIndex((entry) => entry.type === type && entry.handler === handler);
    if (index >= 0) listeners.splice(index, 1);
  };
  const iconNodes = icons.map((rect) => {
    const icon = element("button");
    icon.className = "desktop-icon";
    icon.rect = rect;
    const picture = element("img");
    picture.rect = box(rect.left + 12, rect.top, 40, 40);
    icon.append(picture);
    world.body.append(icon);
    icon.querySelector = () => picture;
    icon.closest = (selector) => (selector === ".desktop-icon" ? icon : null);
    picture.closest = icon.closest;
    return icon;
  });
  const windowNodes = windows.map((rect) => {
    const win = element("div");
    win.className = "window";
    win.rect = rect;
    world.body.append(win);
    return win;
  });
  // The production "Is this popup annoying?" alert and the hooks C11 uses.
  const popup = element("div");
  popup.className = "window random-alert-window is-hidden";
  popup.rect = box(100, 500, 340, 120);
  world.body.append(popup);
  const bounds = {
    width: 340,
    height: 120,
    padding: 12,
    maxLeft: window.innerWidth - 352,
    maxTop: window.innerHeight - 180,
  };
  const hooks = { moves: [], closes: 0, singleVisit: [] };
  window.homeEventPrompts = {
    introPopup: {
      bounds: () => bounds,
      moveTo: (left, top) => {
        hooks.moves.push({ left, top });
        popup.rect = box(left, top, 340, 120);
      },
      close: () => {
        hooks.closes += 1;
        popup.classList.add("is-hidden");
      },
      singleVisit: (enabled) => hooks.singleVisit.push(enabled),
    },
  };
  window.homeEventRuntime = {
    randomEventDefinitions: [
      { id: "annoying-system-alert", run: () => popup.classList.remove("is-hidden") },
    ],
  };
  document.getElementById = (id) => (id === "random-alert-window" ? popup : null);
  document.querySelectorAll = (selector) => {
    if (selector === ".window") return [...windowNodes, popup];
    if (selector.startsWith(".desktop-icon")) return iconNodes;
    return [];
  };
  document.elementFromPoint = (x, y) => {
    const icon = iconNodes.find((node) => {
      const r = node.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    return icon && !covered(icon) ? icon.children[0] : null;
  };
  const dispatch = (type, clientX, clientY) => {
    for (const entry of [...listeners]) {
      if (entry.type === type) entry.handler({ type, clientX, clientY });
    }
  };
  return { icons: iconNodes, popup, hooks, listeners, dispatch, bounds };
}

// The visiting or borrowed cat's box and its frame.
const actorOf = (world) => world.byClass("intro-neko-actor")[0] ?? null;
const spriteOf = (world) => actorOf(world)?.children[0]?.src.split("/").pop() ?? null;
const centreOfActor = (world) => {
  const actor = actorOf(world);
  return actor
    ? { x: Number.parseFloat(actor.style.left), y: Number.parseFloat(actor.style.top) }
    : null;
};

// Runs a gag, sampling the cat each frame, until it ends or `limit` ms pass.
// `each(sample, t)` may act on the page between frames.
async function play(env, id, { limit = 60000, dt = 25, each = null } = {}) {
  const { world, defined, ctx } = env;
  const samples = [];
  let done = false;
  let error = null;
  defined
    .get(id)
    .run(ctx)
    .then(
      () => {
        done = true;
      },
      (reason) => {
        error = reason;
        done = true;
      },
    );
  for (let t = 0; t < limit && !done; t += dt) {
    await world.pump(dt, dt);
    const sample = { t: world.now, at: centreOfActor(world), sprite: spriteOf(world) };
    samples.push(sample);
    each?.(sample, t);
  }
  return { samples, done, error };
}

// A small deterministic generator for gags that draw many numbers.
function lcg(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Lease hand-backs come from the page's realm; compare them as plain data.
const finishCall = (world) =>
  JSON.parse(JSON.stringify(world.lease.calls.find(([name]) => name === "finish") ?? null));

// Measure over ten native gait ticks. A 250ms window can contain three
// 100ms strides and overstate nominal speed by 20%. Teleports are skipped.
function topSpeed(samples, { from = 0, to = Number.POSITIVE_INFINITY } = {}) {
  const span = samples.filter(({ at, t }) => at && t >= from && t <= to);
  let top = 0;
  for (let start = 0, end = 0; start < span.length; start += 1) {
    while (end < span.length && span[end].t - span[start].t < 1000) end += 1;
    if (end >= span.length) break;
    const [a, b] = [span[start].at, span[end].at];
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance > 400) continue;
    top = Math.max(top, (distance / (span[end].t - span[start].t)) * 1000);
  }
  return top;
}

const prints = (world) => world.byClass("desktop-neko-footprint");

test("the cat gags are defined in the cats module", () => {
  const { defined } = setup();
  for (const id of ["C08", "C11", "C73", "C75", "C77"]) {
    assert.equal(defined.get(id).module, "cats", id);
  }
});

test("C08 crosses at walking speed on a swaying line, leaving native prints under windows", async () => {
  for (const [first, from, to] of [
    [0.2, -42, 1322],
    [0.8, 1322, -42],
  ]) {
    const { world, defined, ctx } = setup({ random: [first, 0.5, 0.5, 0.25] });
    const xs = [];
    const ys = new Set();
    let maxPrints = 0;
    let done = false;
    defined
      .get("C08")
      .run(ctx)
      .then(() => {
        done = true;
      });
    const cat = () => world.byClass("intro-guest")[0];
    assert.equal(Number.parseFloat(cat().parentNode.style.left), from);
    for (let t = 0; t < 30000 && !done; t += 100) {
      await world.pump(100, 25);
      const actor = world.byClass("intro-neko-actor")[0];
      if (actor) {
        xs.push(Number.parseFloat(actor.style.left));
        ys.add(actor.style.top);
      }
      maxPrints = Math.max(maxPrints, prints(world).length);
    }
    assert.equal(done, true);
    // At least 1364 px at 100 px/s (the sway adds about 5%), then the nine
    // seconds the last prints need.
    assert.ok(world.now >= 13640 + 9000 && world.now <= 14700 + 9300, `${first}: ${world.now}`);
    const second = Math.abs(xs[10] - xs[0]);
    assert.ok(second >= 90 && second <= 100.5, `100 px a second along the path: ${second}`);
    assert.ok(Math.abs(xs.at(-1) - to) <= 10);
    assert.ok(ys.size > 20, "not a ruler-straight line");
    assert.ok(maxPrints > 10, `prints alive at once: ${maxPrints}`);
    assert.equal(prints(world).length, 0, "every print has faded");
    assert.equal(world.byClass("intro-guest").length, 0);
    const spacing = world.footprintCalls.slice(1, 4).map((call, index) => {
      const previous = world.footprintCalls[index];
      return Math.hypot(call.x - previous.x, call.y - previous.y);
    });
    // Prints are stamped after a whole stride crosses the displacement
    // threshold. The sway can require a fourth 10px stride to reach 30px.
    assert.ok(
      spacing.every((gap) => gap >= 30 - 1e-9 && gap <= 40.01),
      `${spacing}`,
    );
    ctx.finish(true);
  }
});

test("C08 prints use native size and triple lifetime under the window stack", async () => {
  const { world, defined, ctx } = setup();
  const run = defined.get("C08").run(ctx);
  await world.pump(2000, 50);
  const [print] = prints(world);
  assert.equal(print.style.width, undefined, "size comes from production CSS");
  assert.equal(print.style.zIndex, "1");
  assert.equal(print.style.animationDuration, "9000ms");
  ctx.finish(false);
  await assert.rejects(run, { name: "AbortError" });
  assert.equal(prints(world).length, 0, "Stop takes the trail");
  assert.equal(world.byClass("intro-neko-actor").length, 0);
});

test("C08 follows live footprint spacing and triples live lifetime without early eviction", async () => {
  const { world, defined, ctx } = setup();
  Object.assign(world.window.homeNeko.NEKO_FOOTPRINT, { spacing: 44, max: 6, ttlMs: 1800 });
  const run = defined.get("C08").run(ctx);
  await world.pump(2000, 25);
  const trail = prints(world);
  assert.ok(trail.length > 6, "the native cap cannot evict prints before their TTL");
  assert.ok(trail.every((print) => print.style.width === undefined));
  assert.ok(trail.every((print) => print.style.animationDuration === "5400ms"));
  const calls = world.footprintCalls;
  for (let i = 1; i < calls.length; i += 1) {
    const gap = Math.hypot(calls[i].x - calls[i - 1].x, calls[i].y - calls[i - 1].y);
    assert.ok(gap >= 44 - 1e-9 && gap <= 54.01, `live spacing: ${gap}`);
  }
  ctx.finish(false);
  await assert.rejects(run, { name: "AbortError" });
});

test("C08 keeps its lane above the taskbar on a phone", async () => {
  const { world, defined, ctx } = setup({ width: 375, height: 812, random: [0.2, 1, 1, 1] });
  const run = defined.get("C08").run(ctx);
  const tops = [];
  for (let t = 0; t < 5000; t += 100) {
    await world.pump(100, 50);
    const actor = world.byClass("intro-neko-actor")[0];
    if (actor) tops.push(Number.parseFloat(actor.style.top));
  }
  assert.ok(tops.every((top) => top >= 42 && top <= 812 - 52 - 42));
  ctx.finish(true);
  await assert.rejects(run, { name: "AbortError" });
});

test("calm C08 shows the trail already faded, with no run", async () => {
  const { world, defined, ctx } = setup({ reduced: true });
  let done = false;
  defined
    .get("C08")
    .run(ctx)
    .then(() => {
      done = true;
    });
  await world.flush();
  const trail = prints(world);
  assert.ok(trail.length > 10);
  assert.ok(
    trail.every((print) => print.style.opacity === "0.3" && print.style.animation === "none"),
  );
  assert.equal(world.byClass("intro-neko-actor").length, 0, "no cat crosses");
  await world.pump(8999, 100);
  assert.equal(done, false);
  assert.equal(prints(world).length, trail.length);
  await world.pump(1, 1);
  await world.pump(25, 25);
  assert.equal(done, true);
  assert.equal(prints(world).length, 0);
  ctx.finish(true);
});

// ---------------------------------------------------------------------------
// C11, Popup chase.

test("C11: the popup dodges three times, slides off, and the awake cat returns from the top", async () => {
  const env = setup({ random: lcg(7) });
  const { world, page } = env;
  const run = await play(env, "C11");
  assert.equal(run.done, true);
  assert.equal(run.error, null);
  const { moves, closes, singleVisit } = page.hooks;
  assert.equal(moves.length, 3, "three dodges");
  for (let index = 1; index < moves.length; index += 1) {
    const hop = Math.hypot(
      moves[index].left - moves[index - 1].left,
      moves[index].top - moves[index - 1].top,
    );
    assert.ok(hop > 300, `each dodge goes far: ${hop}`);
  }
  const off = world.animations.find(
    (animation) => animation.target === page.popup && animation.options.fill === "forwards",
  );
  const travel = Number.parseFloat(off.keyframes[1].translate);
  const spot = moves.at(-1);
  assert.ok(spot.left + travel > 1280 || spot.left + 340 + travel < 0, "the last slide leaves");
  assert.ok(closes >= 1 && page.popup.classList.contains("is-hidden"));
  const dodges = world.animations.filter(
    (animation) => animation.target === page.popup && animation.options.fill !== "forwards",
  );
  assert.deepEqual(
    dodges.map((animation) => [animation.options.duration, animation.options.easing]),
    Array(3).fill([360, "cubic-bezier(0.22, 0.61, 0.36, 1)"]),
  );
  // Four pounces, each with dust and a swipe of the claws.
  const chips = world.animations.filter((a) => a.target.classList.contains("intro-fx-chip"));
  assert.equal(chips.length, 20);
  assert.ok(run.samples.some(({ sprite }) => /claw/.test(sprite ?? "")));
  // It hurries while chasing, then walks home at the Neko's speed.
  const left = run.samples.findIndex(({ at }) => at && (at.x < 0 || at.x > 1280));
  const chase = topSpeed(run.samples, { to: run.samples[left].t });
  assert.ok(chase > 290 && chase <= 305, `chase ${chase}`);
  const departed = run.samples.find(({ at }) => at && (at.x <= -42 || at.x >= 1322));
  const returned = run.samples.find(({ t, at }) => t > departed.t && at?.y < 0);
  assert.ok(returned, "reenters from the top");
  assert.ok(returned.t - departed.t >= 2000, "a full two seconds offscreen");
  assert.deepEqual(finishCall(world), null, "the scene is still the registry's to end");
  env.ctx.finish(true);
  assert.deepEqual(finishCall(world).at(-1), { sleep: false, walkHome: true });
  assert.deepEqual([...singleVisit], [true, false]);
});

test("C11: Yes or No answers the visitor at once and the cat stays awake", async () => {
  for (const answer of ["is-hidden", "is-expanded"]) {
    const env = setup({ random: lcg(3) });
    const { world, page } = env;
    let at = null;
    const run = await play(env, "C11", {
      each: (sample) => {
        if (page.hooks.moves.length === 1 && !at) {
          at = sample.t;
          page.popup.classList.add(answer);
        }
      },
    });
    assert.equal(run.done, true, answer);
    assert.equal(page.hooks.moves.length, 1, "no dodge after the answer");
    assert.ok(world.now - at < 1500, `${answer}: it gives up at once (${world.now - at} ms)`);
    assert.equal(run.samples.at(-1).sprite, "awake.png");
    env.ctx.finish(true);
    assert.deepEqual(finishCall(world).at(-1), { sleep: false, walkHome: true });
  }
});

test("C11: Stop mid-chase gives the cat back where it is and closes the popup", async () => {
  const env = setup({ random: lcg(5) });
  const { world, page, defined, ctx } = env;
  const running = defined.get("C11").run(ctx);
  await world.pump(2500, 25);
  const at = centreOfActor(world);
  ctx.finish(false);
  await assert.rejects(running, { name: "AbortError" });
  const [, x, y, options] = finishCall(world);
  assert.ok(Math.abs(x - at.x) <= 1 && Math.abs(y - at.y) <= 1, "no snap");
  assert.deepEqual(options, { sleep: false, walkHome: true });
  assert.ok(page.popup.classList.contains("is-hidden"));
  assert.deepEqual([...page.hooks.singleVisit], [true, false]);
  assert.equal(world.byClass("intro-neko-actor").length, 0);
});

test("C11 leaves an alert the visitor already has open alone", async () => {
  const env = setup();
  env.page.popup.classList.remove("is-hidden");
  const run = await play(env, "C11", { limit: 1000 });
  assert.equal(run.done, true);
  assert.deepEqual(env.world.lease.calls, []);
  assert.equal(env.page.hooks.closes, 0);
});

test("calm C11 jumps the popup between its spots and preserves awake state", async () => {
  const env = setup({ reduced: true, random: lcg(11) });
  const run = await play(env, "C11");
  assert.equal(run.done, true);
  assert.equal(env.page.hooks.moves.length, 3);
  const slides = env.world.animations.filter((a) => a.target === env.page.popup);
  assert.ok(slides.every((animation) => animation.options.duration === 80));
  env.ctx.finish(true);
  assert.deepEqual(finishCall(env.world).at(-1), { sleep: false, walkHome: false });
});

// ---------------------------------------------------------------------------
// C73, Grooming cat.

// A column of desktop icons and one open window, as on the Home page.
const DESKTOP = {
  icons: Array.from({ length: 7 }, (_, row) => box(8, 8 + row * 80, 64, 68)),
  windows: [box(420, 90, 520, 420)],
};
const inflated = (rect, by) => ({
  left: rect.left - by,
  top: rect.top - by,
  right: rect.left + rect.width + by,
  bottom: rect.top + rect.height + by,
});
const inside = ({ x, y }, r) => x > r.left && x < r.right && y > r.top && y < r.bottom;

// Where the cat stood longest, and the frames it showed there.
function stay(samples) {
  let best = { length: 0 };
  for (let start = 0; start < samples.length; ) {
    let end = start;
    const key = JSON.stringify(samples[start].at);
    while (end < samples.length && JSON.stringify(samples[end].at) === key) end += 1;
    if (samples[start].at && end - start > best.length)
      best = { length: end - start, at: samples[start].at, frames: samples.slice(start, end) };
    start = end;
  }
  return best;
}

test("C73 runs on from the nearer side to open ground, grooms, and runs back off", async () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const env = setup({ random: lcg(seed), ...DESKTOP });
    const run = await play(env, "C73");
    assert.equal(run.done, true);
    const { at, frames } = stay(run.samples);
    for (const rect of [...DESKTOP.icons, ...DESKTOP.windows]) {
      assert.ok(!inside(at, inflated(rect, 30)), `seed ${seed}: clear of ${JSON.stringify(rect)}`);
    }
    assert.ok(at.y <= 800 - 52 - 48 && at.y >= (800 - 52) * 0.25, "open ground above the taskbar");
    const side = at.x < 640 ? -1 : 1;
    const seen = run.samples.filter((sample) => sample.at);
    assert.equal(Math.sign(seen[0].at.x - 640), side, "comes on the nearer side");
    assert.equal(Math.sign(seen.at(-1).at.x - 640), side, "leaves the same way");
    const shown = frames.map(({ sprite }) => sprite);
    assert.ok(shown.includes("wash1.png"), `seed ${seed} washes`);
    assert.ok(shown.includes("scratch1.png") && shown.includes("scratch2.png"));
    assert.ok(!shown.some((name) => /sleep|yawn/.test(name)), "no random nap or yawn");
    assert.equal(env.world.byClass("intro-guest").length, 0);
    assert.equal(prints(env.world).length, 0, "it waits for its prints to fade");
    env.ctx.finish(true);
  }
});

test("calm C73 grooms in place, with no run on or off", async () => {
  const env = setup({ reduced: true, random: lcg(2), ...DESKTOP });
  const run = await play(env, "C73");
  assert.equal(run.done, true);
  assert.ok(!run.samples.some(({ sprite }) => /^(left|right|up|down)/.test(sprite ?? "")));
  assert.ok(run.samples.some(({ sprite }) => sprite === "wash1.png"));
  env.ctx.finish(true);
});

test("C73 holds one genuine paw lick for 1s, scratches briskly, then exits immediately", async () => {
  for (const reduced of [false, true]) {
    const env = setup({ reduced, random: lcg(2), ...DESKTOP });
    const run = await play(env, "C73", { dt: 10 });
    assert.equal(run.error, null);
    const beats = [];
    for (let start = 0; start < run.samples.length; ) {
      let end = start + 1;
      while (end < run.samples.length && run.samples[end].sprite === run.samples[start].sprite)
        end += 1;
      if (/^(wash|scratch)/.test(run.samples[start].sprite ?? ""))
        beats.push({ name: run.samples[start].sprite, ms: (end - start) * 10, end });
      start = end;
    }
    assert.deepEqual(
      beats.slice(0, -1).map(({ name, ms }) => [name, ms]),
      [
        ["wash1.png", 1000],
        ["scratch1.png", 110],
        ["scratch2.png", 110],
        ["scratch1.png", 110],
      ],
    );
    assert.equal(beats.at(-1).name, "scratch2.png");
    const [lick, scratch, exit] = env.world.groomingCalls;
    assert.equal(lick.doneAt - lick.at, 1000);
    assert.equal(scratch.doneAt - scratch.at, 440);
    assert.equal(scratch.at, lick.doneAt);
    assert.equal(exit.at, scratch.doneAt, "exit starts as soon as scratching completes");
    assert.equal(env.world.groomingCalls.length, 3);

    env.ctx.finish(true);
  }
});

test("C73 Stop during paw lick or scratching removes the visitor in either motion mode", async () => {
  for (const reduced of [false, true]) {
    for (const frame of ["wash1.png", "scratch2.png"]) {
      const env = setup({ reduced, random: lcg(2), ...DESKTOP });
      const run = env.defined.get("C73").run(env.ctx);
      while (spriteOf(env.world) !== frame) await env.world.pump(10, 10);
      env.ctx.finish(false);
      await assert.rejects(run, { name: "AbortError" });
      await env.world.pump(2000, 10);
      assert.equal(actorOf(env.world), null);
      assert.equal(prints(env.world).length, 0);
    }
  }
});

// ---------------------------------------------------------------------------
// C75, Startled cat.

// Plays C75 and, a second after the cat dozes off, `act(cat, page)` once.
async function startle(options, act) {
  const env = setup({ random: lcg(4), ...DESKTOP, ...options });
  let asleepAt = null;
  let acted = null;
  const run = await play(env, "C75", {
    each: (sample) => {
      if (/sleep/.test(sample.sprite ?? "") && asleepAt === null) asleepAt = sample.t;
      if (asleepAt !== null && acted === null && sample.t - asleepAt >= 1000) {
        acted = { t: sample.t, at: sample.at };
        act?.(sample.at, env.page);
      }
    },
  });
  return { env, run, asleepAt, acted };
}

test("C75: a pointer coming near makes the dozing cat jump and bolt the other way", async () => {
  for (const [type, dx, away] of [
    ["pointermove", -60, 1],
    ["pointerdown", 70, -1],
  ]) {
    const { env, run, acted } = await startle({}, (at, page) =>
      page.dispatch(type, at.x + dx, at.y + 10),
    );
    assert.equal(run.done, true, type);
    const after = run.samples.filter(({ t }) => t > acted.t);
    assert.ok(after[0].sprite === "awake.png", `${type}: it wakes at once`);
    const seen = after.filter(({ at }) => at);
    const end = seen.at(-1).at;
    assert.ok(away > 0 ? end.x > 1280 : end.x < 0, `${type}: off the far side`);
    const bolt = topSpeed(after);
    assert.ok(bolt > 320 && bolt < 350, `${type}: bolts at ${bolt}`);
    assert.equal(env.page.listeners.length, 2, "still listening until the scene ends");
    env.ctx.finish(true);
    assert.equal(env.page.listeners.length, 0);
  }
});

test("C75: a pointer passing farther off, or one near before it dozes, does not wake it", async () => {
  const far = await startle({}, (at, page) => page.dispatch("pointermove", at.x - 180, at.y));
  const woke = far.run.samples.find(({ t, sprite }) => t > far.acted.t && !/sleep/.test(sprite));
  assert.ok(woke.t - far.asleepAt >= 9000, "it naps out its time");
  far.env.ctx.finish(true);

  const env = setup({ random: lcg(4), ...DESKTOP });
  let poked = false;
  const run = await play(env, "C75", {
    each: (sample) => {
      if (!poked && /^(left|right)/.test(sample.sprite ?? "")) {
        poked = true;
        env.page.dispatch("pointermove", sample.at.x, sample.at.y);
      }
    },
  });
  assert.ok(poked && run.samples.some(({ sprite }) => /sleep/.test(sprite ?? "")));
  env.ctx.finish(true);
});

test("C75 left alone naps, wakes, yawns and wanders off at walking speed", async () => {
  const { env, run, asleepAt } = await startle({});
  assert.equal(run.done, true);
  const after = run.samples.filter(({ t }) => t > asleepAt);
  const woke = after.find(({ sprite }) => !/sleep/.test(sprite));
  assert.ok(Math.abs(woke.t - asleepAt - 9000) <= 50, `naps 9 s: ${woke.t - asleepAt}`);
  assert.ok(after.some(({ sprite }) => sprite === "yawn2.png"));
  const walk = topSpeed(after.filter(({ t }) => t > woke.t + 1000));
  assert.ok(walk > 95 && walk <= 105, `wanders at ${walk}`);
  env.ctx.finish(true);
});

test("calm C75 fades out instead of bolting", async () => {
  const { env, run, acted } = await startle({ reduced: true }, (at, page) =>
    page.dispatch("pointermove", at.x - 50, at.y),
  );
  assert.equal(run.done, true);
  const fade = env.world.animations.find(
    (animation) =>
      animation.target.classList.contains("intro-neko-actor") &&
      animation.keyframes.at(-1).opacity === 0,
  );
  assert.ok(fade, "it fades");
  const moved = run.samples.filter(({ t, at }) => t > acted.t && at && at.x !== acted.at.x);
  assert.equal(moved.length, 0, "no run");
  env.ctx.finish(true);
});

// ---------------------------------------------------------------------------
// C77, Scratching post.

const POSTS = {
  icons: [box(20, 20, 64, 68), box(20, 120, 64, 68), box(1200, 300, 64, 68)],
  covered: (icon) => icon.rect.top === 120,
};
const hitsOn = (world, element) =>
  world.animations.filter((a) => a.target === element && a.options.composite === "add");
const marks = (world) =>
  world.animations.filter((a) => a.target.classList.contains("intro-fx-claw"));

test("C77: the Neko claws an icon's picture, leaves held marks, grooms and sits", async () => {
  // The last free icon sits near the right edge: the cat claws from its left.
  const env = setup({ random: [0.99], ...POSTS });
  const { world, page } = env;
  const run = await play(env, "C77");
  assert.equal(run.done, true);
  const post = page.icons[2];
  const { at } = stay(run.samples.filter(({ sprite }) => /claw/.test(sprite ?? "")));
  assert.deepEqual(at, { x: 1212 - 14, y: 320 }, "beside the picture, at its middle");
  assert.ok(
    run.samples.some(({ sprite }) => sprite === "rightclaw2.png"),
    "claws toward the icon",
  );
  assert.equal(hitsOn(world, post).length, 3, "the icon jolts under each stroke");
  assert.deepEqual(
    marks(world).map((mark) => mark.options.duration),
    [640, 640],
    "marks on the first and last strokes, held",
  );
  assert.ok(
    run.samples.some(({ sprite }) => sprite === "scratch1.png"),
    "scratches itself",
  );
  const lastMark = marks(world).at(-1);
  assert.ok(world.now >= lastMark.startedAt + 640, "it sits until the marks have gone");
  assert.ok(!page.icons[1].children.length || hitsOn(world, page.icons[1]).length === 0);
  env.ctx.finish(true);
  assert.deepEqual(finishCall(world).at(-1), { sleep: false, walkHome: true });
});

test("C77 from asleep sits up first and ends back in bed", async () => {
  const env = setup({ random: [0, 0], asleep: true, ...POSTS });
  const run = await play(env, "C77");
  assert.equal(run.done, true);
  const first = run.samples.findIndex(({ at }) => at);
  const moved = run.samples.findIndex(
    ({ at }, index) => index > first && at && at.x !== run.samples[first].at.x,
  );
  assert.ok(run.samples[moved].t - run.samples[first].t >= 1000, "sits up for a second");
  assert.ok(
    run.samples.some(({ sprite }) => sprite === "wash1.png"),
    "licks a paw",
  );
  env.ctx.finish(true);
  assert.deepEqual(finishCall(env.world).at(-1), { sleep: true, walkHome: true });
});

test("C77 stays home with no free icon, and stops raking one that goes", async () => {
  const none = setup({ icons: [box(20, 20, 64, 68)], covered: () => true });
  assert.equal((await play(none, "C77", { limit: 500 })).done, true);
  assert.deepEqual(none.world.lease.calls, []);

  const env = setup({ random: [0], ...POSTS });
  const post = env.page.icons[0];
  const run = await play(env, "C77", {
    each: () => {
      if (hitsOn(env.world, post).length === 1) post.remove();
    },
  });
  assert.equal(run.done, true);
  assert.equal(hitsOn(env.world, post).length, 1);
  env.ctx.finish(true);
});

test("C08 keeps each normal-motion print for exactly triple the native TTL", async () => {
  const { world, defined, ctx } = setup();
  const run = defined.get("C08").run(ctx);
  while (!prints(world).length) await world.pump(25, 25);
  const first = prints(world)[0];
  const stamped = world.now;
  await world.pump(8999, 1);
  assert.equal(first.isConnected, true, "not evicted by newer prints");
  assert.equal(first.style.animationDuration, "9000ms", "CSS fade shares the cleanup TTL");
  await world.pump(1, 1);
  assert.equal(world.now - stamped, 9000);
  assert.equal(first.isConnected, false);
  ctx.finish(false);
  await assert.rejects(run, { name: "AbortError" });
});

test("C11 preserves prior state, returns from above, and Stop cancels the offscreen wait", async () => {
  for (const reduced of [false, true]) {
    for (const asleep of [false, true]) {
      const env = setup({ reduced, asleep, random: lcg(7) });
      const run = await play(env, "C11");
      assert.equal(run.error, null);
      assert.equal(run.done, true);
      const departed = run.samples.find(({ at }) => at && (at.x <= -42 || at.x >= 1322));
      assert.ok(departed, "leaves the side completely");
      const returned = run.samples.find(
        ({ t, at }) => t > departed.t && at && at.x >= 0 && at.x <= 1280,
      );
      assert.ok(returned.t - departed.t >= 2000, "never returns before two seconds");
      assert.ok(returned.t - departed.t <= 2025, "starts its return promptly");
      if (!reduced) assert.ok(returned.at.y < 0, "normal motion enters through the top");
      if (asleep) assert.deepEqual(run.samples.at(-1).at, { x: 40, y: 300 });
      else assert.equal(run.samples.at(-1).at.y, 18);
      env.ctx.finish(true);
      assert.deepEqual(finishCall(env.world).at(-1), { sleep: asleep, walkHome: !reduced });

      const stopped = setup({ reduced, asleep, random: lcg(7) });
      const running = stopped.defined.get("C11").run(stopped.ctx);
      let off = false;
      for (let t = 0; t < 30000 && !off; t += 25) {
        await stopped.world.pump(25, 25);
        const at = centreOfActor(stopped.world);
        off = at && (at.x <= -42 || at.x >= 1322);
      }
      assert.ok(off);
      await stopped.world.pump(500, 25);
      stopped.ctx.finish(false);
      await assert.rejects(running, { name: "AbortError" });
      assert.deepEqual(finishCall(stopped.world).at(-1), { sleep: asleep, walkHome: !reduced });
      await stopped.world.pump(3000, 25);
      assert.equal(stopped.world.byClass("intro-neko-actor").length, 0);
      assert.equal(stopped.world.lease.calls.filter(([name]) => name === "finish").length, 1);
      assert.ok(stopped.page.popup.classList.contains("is-hidden"));
    }
  }
});
