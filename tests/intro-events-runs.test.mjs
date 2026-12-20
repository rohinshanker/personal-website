import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createWorld } from "./helpers/intro-kit-world.mjs";

const source = readFileSync(
  new URL("../scripts/home/intro-events/runs.js", import.meta.url),
  "utf8",
);
const TASKBAR_TOP = (height) => height - 52;

// A repeatable random source with the items library's helpers.
function seeded(seed = 1) {
  let state = Math.imul(seed, 2654435761) >>> 0;
  const rng = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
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

// The items library's contract over the fake page: props and real icons that
// record their poses, tosses that land after a short flight, and a ground row
// that can be made full. Everything a scene made goes at its end unless kept.
function fakeItems(world, page) {
  return (ctx) => {
    const made = [];
    let ended = false;
    ctx.clean(() => {
      ended = true;
      for (const item of made) item.end();
    });
    const ground = TASKBAR_TOP(world.window.innerHeight) - 4;
    const bounds = () => ({ left: 4, top: 4, right: world.window.innerWidth - 4, ground });

    function base(el, real, width, height, x, y) {
      const item = {
        el,
        real,
        width,
        height,
        pose: { x, y, rotate: 0 },
        get x() {
          return item.pose.x;
        },
        get y() {
          return item.pose.y;
        },
        get rotate() {
          return item.pose.rotate;
        },
        place(px, py, { rotate = 0 } = {}) {
          if (ended) return;
          item.pose = { x: px, y: py, rotate };
          el.style.translate = `${Math.round(px)}px ${Math.round(py)}px`;
          el.style.rotate = `${Math.round(rotate * 100) / 100}deg`;
        },
        async toss(options = {}) {
          page.tosses.push({ item, ...options });
          const spot = options.to ?? landing(item, { near: options.near });
          if (!spot) return null;
          await ctx.wait(ctx.reduced ? 280 : 400);
          item.place(spot.x, spot.y);
          page.landings.push({ item, at: world.now });
          return { x: spot.x, y: spot.y, rotate: 0 };
        },
      };
      made.push(item);
      return item;
    }

    function landing(item, { near = item.x } = {}) {
      if (page.groundFull) return null;
      const area = bounds();
      return {
        x: Math.min(area.right - 30, Math.max(area.left + 30, near)),
        y: ground - item.height / 2,
      };
    }

    function prop(src, { width, height = width, x = 0, y = 0, persist = false } = {}) {
      let el = src;
      if (typeof src === "string") {
        el = world.document.createElement("img");
        el.src = src;
      }
      el.dataset.prop = "1";
      el.style.zIndex = "1200";
      const item = base(el, false, width, height, x, y);
      item.place(x, y);
      world.body.append(el);
      item.remove = async () => {
        el.remove();
        return true;
      };
      item.end = () => {
        if (persist && el.isConnected) el.style.zIndex = "1";
        else el.remove();
      };
      return item;
    }

    function real(icon) {
      const rect = icon.getBoundingClientRect();
      const slot = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const item = base(icon, true, rect.width, rect.height, slot.x, slot.y);
      item.slot = slot;
      item.home = async ({ ms } = {}) => {
        await ctx.wait(ctx.reduced ? 280 : ms);
        page.homes.push({ icon, ms, at: world.now });
        item.release();
        return true;
      };
      item.release = () => {
        item.pose = { ...slot, rotate: 0 };
        delete icon.style.translate;
      };
      item.end = () => item.release();
      return item;
    }

    return Object.freeze({
      prop,
      real,
      landing,
      bounds,
      random: (seed) => seeded(seed ?? page.seed),
      pickIcons: ({ count = 1 } = {}) => page.icons.slice(0, count),
    });
  };
}

function setup({
  reduced = false,
  width = 1280,
  height = 800,
  asleep = false,
  at = { x: 300, y: 200 },
  seed = 7,
  icons = 3,
  windows = [],
} = {}) {
  const world = createWorld({ reduced, width, height });
  // Track ownership at the print boundary: guests and the resident now share
  // the same native footprint geometry.
  world.guestPrints = new WeakSet();
  world.guestPrintCount = 0;
  world.runActors = [];
  world.verbs = [];
  world.dust = [];
  world.tapRings = [];
  const fxKit = world.window.IntroFx;
  world.window.IntroFx = {
    ...fxKit,
    createFx(host) {
      const fx = fxKit.createFx(host);
      return {
        ...fx,
        tapRing(point, options) {
          world.tapRings.push({ point, at: world.now });
          return fx.tapRing(point, options);
        },
        dust(x, y, options) {
          world.dust.push({ x, y, at: world.now });
          return fx.dust(x, y, options);
        },
      };
    },
  };
  const kit = world.window.IntroActor;
  world.window.IntroActor = {
    ...kit,
    createActor(host, options) {
      const actor = kit.createActor(
        {
          ...host,
          print(element, ttlMs, settings) {
            if (options.guest) {
              world.guestPrints.add(element);
              world.guestPrintCount += 1;
            }
            return host.print(element, ttlMs, settings);
          },
        },
        options,
      );
      for (const name of ["putDown", "walkTo", "exit", "release", "setSprite"]) {
        const verb = actor[name];
        actor[name] = (...args) => {
          const call = { actor, name, args, at: world.now, from: { x: actor.x, y: actor.y } };
          world.verbs.push(call);
          const result = verb(...args);
          if (name !== "walkTo" && name !== "putDown") return result;
          return result.then((value) => {
            call.doneAt = world.now;
            call.to = { x: actor.x, y: actor.y };
            return value;
          });
        };
      }
      world.runActors.push({ actor, options, at: world.now });
      return actor;
    },
  };
  world.lease.asleep = asleep;
  world.lease.at = at;
  const page = {
    seed,
    tosses: [],
    landings: [],
    homes: [],
    loads: [],
    groundFull: false,
    icons: [],
  };
  const { document } = world;
  const create = document.createElement;
  // The page methods runs.js reaches for beyond the kit's fake.
  document.createElement = (tag) => {
    const el = create(tag);
    el.prepend = (child) => {
      child.remove();
      child.parentNode = el;
      el.children.unshift(child);
    };
    el.getClientRects = () => [el.getBoundingClientRect()];
    return el;
  };
  document.head = create("head");
  document.getElementById = (id) => world.all(document.head).find((el) => el.id === id) ?? null;
  const hasAll = (el, names) => names.every((name) => el.classList.contains(name));
  document.querySelectorAll = (selector) => {
    if (selector.includes("gem-pile"))
      return world.find((el) => hasAll(el, ["intro-runs-gem-pile", "is-kept"]));
    if (selector.includes("window")) return windows;
    if (selector.includes("desktop-icon")) return page.icons;
    return [];
  };
  for (let index = 0; index < icons; index += 1) {
    const icon = document.createElement("span");
    icon.dataset.app = `app${index}`;
    icon.rect = { left: 16, top: 16 + index * 76, width: 75, height: 68 };
    page.icons.push(icon);
  }
  const windowNodes = windows.map((rect) => {
    const win = document.createElement("div");
    win.rect = rect;
    return win;
  });
  windows.splice(0, windows.length, ...windowNodes);

  const defined = new Map();
  world.window.IntroEvents = {
    define: (id, run, module) => defined.set(id, { run, module }),
    load: async (name) => page.loads.push(name),
  };
  world.window.IntroItems = fakeItems(world, page);
  vm.runInContext(source, vm.createContext({ window: world.window, document, Math }));
  const control = new AbortController();
  const ctx = world.window.createIntroScene(control, { seed });
  return { world, page, defined, ctx, control };
}

// Plays an event to its end (or `stopAt` ms, as Stop does), sampling every frame.
async function play(
  fixture,
  id,
  { stopAt = Number.POSITIVE_INFINITY, limit = 120000, dt = 32, sample } = {},
) {
  const { world, defined, ctx, control } = fixture;
  let outcome = "running";
  const run = defined
    .get(id)
    .run(ctx)
    .then(
      () => {
        outcome = "finished";
      },
      (error) => {
        outcome = error.name === "AbortError" ? "aborted" : `threw ${error.stack}`;
      },
    );
  while (outcome === "running" && world.now < limit) {
    if (world.now >= stopAt) {
      control.abort();
      break;
    }
    await world.pump(dt, dt);
    sample?.(world.now);
  }
  if (outcome === "running" && world.now < limit) await world.flush();
  ctx.finish(outcome === "finished");
  await run;
  await world.flush();
  return { outcome, ms: world.now };
}

const cats = (world) => world.byClass("intro-neko-actor");
const guests = (world) => world.byClass("intro-guest");
const props = (world) => world.find((el) => el.dataset?.prop === "1" && el.style.zIndex === "1200");
const keptPiles = (world) => world.find((el) => el.classList.contains("is-kept"));
const byClass = (world, name) => world.byClass(name);
// The kit lets the resident's trail fade over its own life after a scene ends;
// a guest's prints go with the scene. Ownership is recorded as each print is made.
const PRINT_LIFE_MS = 3000;
const prints = (world) => byClass(world, "desktop-neko-footprint");
const leftover = (world) => ({
  cats: cats(world).length,
  props: props(world).length,
  bullets: byClass(world, "intro-runs-bullet").length,
  smoke: byClass(world, "intro-runs-smoke").length,
  guestPrints: prints(world).filter((print) => world.guestPrints.has(print)).length,
  frames: world.pendingFrames(),
});
const clean = { cats: 0, props: 0, bullets: 0, smoke: 0, guestPrints: 0, frames: 0 };

/** Straight after the end only the resident's trail is left; once its life has passed, nothing. */
async function assertClean(world, message) {
  assert.deepEqual(leftover(world), clean, message);
  await world.pump(PRINT_LIFE_MS + 100, 100);
  assert.equal(
    prints(world).length,
    0,
    `the resident's trail fades out${message ? `: ${message}` : ""}`,
  );
}
// The scene's objects come from the vm realm: compare plain copies.
const finishCall = (world) =>
  JSON.parse(JSON.stringify(world.lease.calls.find(([name]) => name === "finish") ?? null));

test("runs.js defines its five events in the runs module and loads the items library", async () => {
  const fixture = setup();
  assert.deepEqual([...fixture.defined.keys()], ["C16", "C17", "C19", "C20", "C50"]);
  for (const { module } of fixture.defined.values()) assert.equal(module, "runs");
  await play(fixture, "C17");
  assert.deepEqual(fixture.page.loads, ["items"]);
  const style = fixture.world.document.getElementById("intro-runs-style");
  assert.ok(style.textContent.includes(".intro-runs-gem"));
});

// --- C16 ---------------------------------------------------------------------

test("C16: the crew runs the blade along the taskbar and 4 to 7 gems shake loose", async () => {
  const counts = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    const fixture = setup({ seed });
    const { world, page } = fixture;
    let crew = 0;
    const bladeYs = new Set();
    const result = await play(fixture, "C16", {
      sample: () => {
        crew = Math.max(crew, guests(world).length);
        const blade = world.find((el) => el.classList.contains("intro-runs-blade"))[0];
        if (blade) bladeYs.add(blade.style.translate.split(" ")[1]);
      },
    });
    assert.equal(result.outcome, "finished");
    const drops = page.tosses.filter((toss) => toss.preset === "drop");
    counts.add(drops.length);
    assert.ok(drops.length >= 4 && drops.length <= 7, `${drops.length}`);
    assert.equal(crew, 3);
    assert.ok(bladeYs.size >= 2, "the load bobs with the stride");
    for (const drop of drops) {
      assert.ok(drop.away.x > drop.item.x, "thrown back off the blade's tail");
      assert.ok(drop.near < drop.away.x);
    }
    const [pile] = keptPiles(world);
    assert.equal(pile.children.length, drops.length, "every gem is delivered");
    for (const gem of pile.children) {
      assert.ok(["ruby", "sapphire", "jade", "amber", "violet"].includes(gem.dataset.armoryColor));
      assert.match(
        gem.children[0].src,
        /^assets\/random-events\/ib-assets\/ib-gem-(square|circle|triangle)\.webp$/,
      );
    }
    await assertClean(world);
  }
  assert.ok(counts.size >= 3, `gem counts vary: ${[...counts]}`);
});

test("C16: an awake resident collects the gems and ends asleep in its bed", async () => {
  const fixture = setup({ asleep: false, at: { x: 600, y: 300 } });
  const { world } = fixture;
  const xs = [];
  const result = await play(fixture, "C16", {
    sample: () => {
      const resident = cats(world).find((cat) => cat.dataset.part === "Desktop Neko");
      if (resident) xs.push(Number.parseFloat(resident.style.left));
    },
  });
  assert.equal(result.outcome, "finished");
  const [, x, y, options] = finishCall(world);
  assert.deepEqual(options, { sleep: true, walkHome: true }, "endInBed");
  assert.deepEqual([x, y], [40, 300], "the walk ends on the bed");
  const [pile] = keptPiles(world);
  assert.equal(pile.style.translate, "64px 318px", "set down in the basket's corner");
  assert.equal(pile.style.zIndex, "1", "kept under the windows");
  // Retrieval travels at 1.7 times the ordinary 100 px/s pace.
  for (let index = 32; index < xs.length; index += 1) {
    assert.ok(Math.abs(xs[index] - xs[index - 31]) <= 171, `${xs[index - 31]} -> ${xs[index]}`);
  }
  assert.ok(result.ms > 15000 && result.ms < 45000, `${result.ms}`);
});

test("C16: two cats seat the blade between them on a phone", async () => {
  const fixture = setup({ width: 375, height: 812 });
  const { world } = fixture;
  let crew = 0;
  let offset = null;
  await play(fixture, "C16", {
    stopAt: 3000,
    sample: () => {
      const list = guests(world).map((guest) => Number.parseFloat(guest.parentNode.style.left));
      crew = Math.max(crew, list.length);
      const blade = world.find((el) => el.classList.contains("intro-runs-blade"))[0];
      if (blade && list.length === 2) {
        offset = Number.parseFloat(blade.style.translate) - (list[0] + list[1]) / 2;
      }
    },
  });
  assert.equal(crew, 2);
  assert.ok(Math.abs(offset) <= 6, `blade centred between the two: ${offset}`);
  await assertClean(world);
});

test("C16: a second delivery replaces the pile by the bed, and Stop keeps a delivered one", async () => {
  const first = setup({ seed: 3 });
  await play(first, "C16");
  assert.equal(keptPiles(first.world).length, 1);
  // Another run on the same page: Stop before it delivers leaves the old pile alone.
  const ctx = first.world.window.createIntroScene(new AbortController(), { seed: 4 });
  const again = { ...first, ctx, control: new AbortController() };
  again.ctx = first.world.window.createIntroScene(again.control, { seed: 4 });
  await play(again, "C16", { stopAt: 9000 });
  ctx.finish(false);
  assert.equal(keptPiles(first.world).length, 1);
  await assertClean(first.world, "crew, blade and loose gems are gone");
  const third = { ...first, control: new AbortController() };
  third.ctx = first.world.window.createIntroScene(third.control, { seed: 5 });
  await play(third, "C16");
  const piles = keptPiles(first.world);
  assert.equal(piles.length, 1, "one pile at most");
});

test("C16: Stop at any stage leaves nothing but a delivered pile", async () => {
  for (const stopAt of [500, 2000, 6000, 10000, 14000]) {
    const fixture = setup({ seed: 2 });
    const { outcome } = await play(fixture, "C16", { stopAt });
    assert.equal(outcome, "aborted", `${stopAt}`);
    await assertClean(fixture.world, `${stopAt}`);
    assert.ok(keptPiles(fixture.world).length <= 1);
    const finish = finishCall(fixture.world);
    if (finish) assert.equal(finish[3].sleep, false, "Stop does not put an awake cat to bed");
  }
});

test("C16: with nowhere for gems to land the cat just goes back to bed", async () => {
  const fixture = setup();
  fixture.page.groundFull = true;
  const { outcome } = await play(fixture, "C16");
  assert.equal(outcome, "finished");
  assert.equal(keptPiles(fixture.world).length, 0);
  await assertClean(fixture.world);
});

test("calm C16: no crew runs, the gems fade in and are still carried to bed", async () => {
  const fixture = setup({ reduced: true, asleep: true });
  let crew = 0;
  const { outcome, ms } = await play(fixture, "C16", {
    sample: () => {
      crew = Math.max(crew, guests(fixture.world).length);
    },
  });
  assert.equal(outcome, "finished");
  assert.equal(crew, 0);
  assert.equal(keptPiles(fixture.world)[0].children.length, fixture.page.tosses.length);
  assert.ok(ms < 8000, `${ms}`);
  assert.deepEqual(finishCall(fixture.world)[3], { sleep: true, walkHome: false });
});

// --- C17 ---------------------------------------------------------------------

test("C17: two cats set off together, then one a little after, then one more, along the taskbar", async () => {
  const fixture = setup();
  const { world } = fixture;
  const firstSeen = new Map();
  const departures = new Map();
  const entries = new Map();
  const ys = new Set();
  const { outcome, ms } = await play(fixture, "C17", {
    sample: (now) => {
      const active = guests(world);
      for (const guest of active) {
        if (!firstSeen.has(guest)) {
          firstSeen.set(guest, now);
          entries.set(guest, Number.parseFloat(guest.parentNode.style.left));
        }
        ys.add(guest.parentNode.style.top);
      }
      for (const guest of firstSeen.keys()) {
        if (!active.includes(guest) && !departures.has(guest)) departures.set(guest, now);
      }
    },
  });
  assert.equal(outcome, "finished");
  const starts = [...firstSeen.values()];
  assert.equal(starts.length, 4);
  assert.equal(starts[0], starts[1]);
  assert.ok(starts[2] - starts[0] >= 2500 && starts[2] - starts[0] <= 2700);
  assert.ok(starts[3] - starts[0] >= 5100 && starts[3] - starts[0] <= 5300);
  assert.deepEqual([...ys], [`${TASKBAR_TOP(800) - 16}px`], "feet on the taskbar's top edge");
  // At 32ms rendering intervals the 100ms gait ticks every four frames.
  // Supply runners cover 17px per tick (1.7 times the ordinary pace).
  for (const [guest, started] of firstSeen) {
    const ticks = Math.ceil((entries.get(guest) + 36 + 74) / 17);
    const expected = ticks * 128;
    const actual = departures.get(guest) - started;
    assert.ok(Math.abs(actual - expected) <= 64, `native traversal: ${actual} vs ${expected}`);
  }
  const finalExit = Math.max(...departures.values());
  assert.ok(ms - finalExit <= 64, "no visitor trail remains to wait for");
  await assertClean(world);
});

test("C17: tokens carry the intro's campfire recipe on the cats' backs", async () => {
  const fixture = setup();
  const { world } = fixture;
  const tokens = new Map();
  await play(fixture, "C17", {
    stopAt: 6000,
    sample: () => {
      for (const token of byClass(world, "intro-runs-dst-token")) {
        tokens.set(token, `${token.children[0].src}|${token.children[1].textContent}`);
      }
    },
  });
  const totals = { log: 0, grass: 0 };
  for (const text of tokens.values()) {
    const [src, count] = text.split("|");
    totals[src.includes("log") ? "log" : "grass"] += Number.parseInt(count, 10);
  }
  assert.deepEqual(totals, { log: 2, grass: 3 });
  await assertClean(world, "Stop takes cats and tokens");
});

test("calm C17: the cats appear in place with their tokens, wait and fade, without running", async () => {
  const fixture = setup({ reduced: true });
  const { world } = fixture;
  const lefts = new Map();
  const { outcome } = await play(fixture, "C17", {
    sample: () => {
      for (const guest of guests(world)) {
        const set = lefts.get(guest) ?? new Set();
        set.add(guest.parentNode.style.left);
        lefts.set(guest, set);
      }
    },
  });
  assert.equal(outcome, "finished");
  assert.equal(lefts.size, 4);
  for (const set of lefts.values()) assert.equal(set.size, 1, "no travel");
  await assertClean(world);
});

// --- C19 ---------------------------------------------------------------------

function eyeTrace(world) {
  const eye = () => world.find((el) => el.src === "assets/random-events/nazar.png")[0];
  const xs = [];
  const turns = new Set();
  return {
    xs,
    turns,
    sample: () => {
      const el = eye();
      if (!el) return;
      xs.push(Number.parseFloat(el.style.translate));
      turns.add(el.style.rotate);
    },
  };
}

test("C19: the eye rolls in on the side of a cat on the left, the cat bats and pounces, and goes back to bed", async () => {
  const fixture = setup({ asleep: true, at: { x: 40, y: 300 } });
  const { world } = fixture;
  const trace = eyeTrace(world);
  const sprites = new Set();
  const { outcome, ms } = await play(fixture, "C19", {
    sample: () => {
      trace.sample();
      for (const img of world.find((el) => el.classList.contains("desktop-neko-cat")))
        sprites.add(img.src);
    },
  });
  assert.equal(outcome, "finished");
  assert.ok(trace.xs[0] < 0, `enters from the left edge: ${trace.xs[0]}`);
  assert.ok(Math.min(...trace.xs) < 0 && Math.max(...trace.xs) > 1280 * 0.25);
  assert.ok(trace.turns.size > 6, "it rolls in 15 degree steps");
  for (const turn of trace.turns) assert.equal(Number.parseFloat(turn) % 15, 0);
  for (const frame of ["leftclaw1", "leftclaw2", "rightclaw1", "rightclaw2"]) {
    assert.ok(sprites.has(`sprites/${frame}.png`), frame);
  }
  assert.equal(finishCall(world)[3].sleep, true, "it was asleep: back to bed");
  assert.ok(ms > 6000 && ms < 20000, `${ms}`);
  await assertClean(world);
});

test("C19: for a cat on the right the eye comes from the right, and an awake cat resumes chasing", async () => {
  const fixture = setup({ asleep: false, at: { x: 1000, y: 600 } });
  const { world } = fixture;
  const trace = eyeTrace(world);
  const { outcome } = await play(fixture, "C19", { sample: trace.sample });
  assert.equal(outcome, "finished");
  assert.ok(trace.xs[0] > 1280, `${trace.xs[0]}`);
  assert.equal(finishCall(world)[3].sleep, false);
  await assertClean(world);
});

test("C19: Stop at any stage takes the eye away", async () => {
  for (const stopAt of [300, 1500, 3000, 5000, 7000, 9000]) {
    const fixture = setup({ at: { x: 40, y: 300 } });
    await play(fixture, "C19", { stopAt });
    await assertClean(fixture.world, `${stopAt}`);
  }
});

test("calm C19: the eye fades in by the cat, two bats, and it fades out without a pounce", async () => {
  const fixture = setup({ reduced: true, at: { x: 40, y: 300 } });
  const { world } = fixture;
  const trace = eyeTrace(world);
  const fades = () => world.animations.filter((a) => a.keyframes.some((k) => "opacity" in k));
  const { outcome, ms } = await play(fixture, "C19", { sample: trace.sample });
  assert.equal(outcome, "finished");
  assert.equal(new Set(trace.xs).size, 1, "the eye does not travel");
  assert.equal(fades().length, 2);
  assert.ok(ms < 3000, `${ms}`);
  await assertClean(world);
});

// --- C20 ---------------------------------------------------------------------

test("C20: a visiting cat plays the chase, its shots knock icons loose and the resident fixes them", async () => {
  const fixture = setup({ asleep: true });
  const { world, page } = fixture;
  let bullets = 0;
  let locustSeen = false;
  let muzzleFlashes = 0;
  const { outcome, ms } = await play(fixture, "C20", {
    sample: () => {
      bullets = Math.max(bullets, byClass(world, "intro-runs-bullet").length);
      locustSeen ||= byClass(world, "intro-runs-locust").length > 0;
      muzzleFlashes = world.animations.filter((a) =>
        a.target.classList.contains("intro-runs-muzzle"),
      ).length;
    },
  });
  assert.equal(outcome, "finished");
  assert.ok(locustSeen);
  assert.ok(bullets >= 1);
  assert.equal(muzzleFlashes, 3, "three shots");
  const knocks = page.tosses.filter((toss) => toss.preset === "knock");
  assert.equal(knocks.length, 3);
  for (const knock of knocks)
    assert.equal(typeof knock.away.x, "number", "flies away from the shot");
  assert.deepEqual(page.homes.map(({ icon, ms: homeMs }) => [icon.dataset.app, homeMs]).sort(), [
    ["app0", 160],
    ["app1", 160],
    ["app2", 160],
  ]);
  for (const icon of page.icons) assert.equal(icon.style.translate, undefined, "home");
  assert.equal(byClass(world, "intro-runs-lancer").length, 0, "the gun is stashed in the bed");
  assert.equal(finishCall(world)[3].sleep, true);
  assert.ok(ms > 20000 && ms < 70000, `${ms}`);
  await assertClean(world);
});

test("C20 keeps the Locust behind the fleeing cat on slow frames", async () => {
  for (const width of [375, 1280]) {
    const fixture = setup({ width });
    const { world } = fixture;
    const cardSize = width === 375 ? 54 : 66;
    let samples = 0;
    await play(fixture, "C20", {
      dt: 32,
      sample: () => {
        const locust = byClass(world, "intro-runs-locust")[0];
        const cat = cats(world)[0];
        if (!cat || !locust?.classList.contains("is-facing-right")) return;
        const x = Number.parseFloat(locust.style.translate);
        const angle = (Number.parseFloat(locust.style.rotate) * Math.PI) / 180;
        const right = x + (cardSize / 2) * (Math.cos(angle) + Math.abs(Math.sin(angle)));
        const left = Number.parseFloat(cat.style.left) - Number.parseFloat(cat.style.width) / 2;
        if (right <= 0 || left >= width) return;
        samples++;
        assert.ok(right <= left, `Locust edge ${right} overlaps cat at ${left}`);
      },
    });
    assert.ok(samples >= 10, "both appear together in the first chase");
  }
});

test("C20: with fewer icons than shots the rest fly off the screen, and a full ground leaves icons home", async () => {
  const fixture = setup({ icons: 1 });
  const { outcome } = await play(fixture, "C20");
  assert.equal(outcome, "finished");
  assert.equal(fixture.page.homes.length, 1);

  const full = setup({ icons: 2 });
  full.page.groundFull = true;
  const result = await play(full, "C20");
  assert.equal(result.outcome, "finished");
  assert.equal(full.page.homes.length, 0, "nothing to carry");
  for (const icon of full.page.icons) assert.equal(icon.style.translate, undefined);
});

test("C20: three distinct apps are shot on a phone", async () => {
  const fixture = setup({ width: 375, height: 812 });
  await play(fixture, "C20");
  assert.equal(fixture.page.tosses.length, 3);
  assert.equal(new Set(fixture.page.tosses.map((toss) => toss.item.el)).size, 3);
  await assertClean(fixture.world);
});

test("C20: Stop at any stage puts the icons home and takes the gun and the cats", async () => {
  for (const stopAt of [800, 6000, 12000, 15000, 18000, 22000, 30000, 40000]) {
    const fixture = setup();
    await play(fixture, "C20", { stopAt });
    await assertClean(fixture.world, `${stopAt}`);
    for (const icon of fixture.page.icons)
      assert.equal(icon.style.translate, undefined, `${stopAt}`);
  }
});

test("calm C20: no chase or bullets; icons fade off and the resident still fixes them", async () => {
  const fixture = setup({ reduced: true, asleep: false });
  const { world, page } = fixture;
  let bullets = 0;
  const { outcome } = await play(fixture, "C20", {
    sample: () => {
      bullets += byClass(world, "intro-runs-bullet").length;
    },
  });
  assert.equal(outcome, "finished");
  assert.equal(bullets, 0);
  assert.equal(page.homes.length, 3);
  assert.equal(finishCall(world)[3].sleep, false, "an awake cat goes back to chasing");
  await assertClean(world);
});

// --- C50 ---------------------------------------------------------------------

const letters = (world) => byClass(world, "intro-runs-letter");
const lettersText = (placed) => placed.map((el) => el.textContent).join("");

test("C50: letters fall into a heap, the crew carries each to its place, it holds and fades", async () => {
  const fixture = setup();
  const { world } = fixture;
  let crew = 0;
  let heapTops = 0;
  const progress = new Map();
  let steps = 0;
  const { outcome, ms } = await play(fixture, "C50", {
    sample: () => {
      crew = Math.max(crew, guests(world).length);
      for (const cat of cats(world)) {
        const x = Number.parseFloat(cat.style.left);
        const y = Number.parseFloat(cat.style.top);
        const previous = progress.get(cat);
        if (previous && (x !== previous.x || y !== previous.y)) {
          const distance = Math.hypot(x - previous.x, y - previous.y);
          const scattering = world.verbs.some(
            (v) => v.name === "walkTo" && v.args[2]?.speed === 200,
          );
          assert.ok(distance <= (scattering ? 20 : 10) + Math.SQRT2, `crew stride: ${distance}`);
          assert.ok(world.now - previous.at >= 100, "crew holds each position for a gait tick");
          progress.set(cat, { x, y, at: world.now });
          steps += 1;
        } else if (!previous) progress.set(cat, { x, y, at: world.now });
      }
      if (world.now > 2600 && world.now < 2700) {
        heapTops = letters(world).filter(
          (el) => Number.parseFloat(el.style.translate.split(" ")[1]) > TASKBAR_TOP(800) - 200,
        ).length;
      }
    },
  });
  assert.equal(outcome, "finished");
  assert.equal(crew, 6);
  assert.equal(heapTops, 24, "every letter lies in the heap first");
  assert.ok(steps > 200, "the crew walks each letter through the assembly");
  // The six-cat route normally fits in a minute. A 32 ms frame makes a
  // 100 ms movement tick take 128 ms in this fixture.
  assert.ok(ms <= (60000 * 128) / 100, `crew took ${ms} ms to finish`);
  await assertClean(world);
});

test("C50: the message is laid out clear of open windows and spelled in order", async () => {
  const about = { left: 280, top: 35, width: 720, height: 674 };
  const fixture = setup({ windows: [about] });
  const { world } = fixture;
  let placed = [];
  await play(fixture, "C50", {
    sample: () => {
      if (!guests(world).length && letters(world).length === 24) placed = letters(world);
    },
  });
  assert.equal(lettersText(placed), "Don'tforgettodrinkwater!");
  for (const el of placed) {
    const [x] = el.style.translate.split(" ").map(Number.parseFloat);
    assert.ok(x > about.left + about.width, `right of the window: ${x}`);
  }
});

test("C50: on a phone with no free space it falls back to the middle, still on screen", async () => {
  const cover = { left: 0, top: 0, width: 375, height: 760 };
  const fixture = setup({ width: 375, height: 812, windows: [cover] });
  const { world } = fixture;
  let xs = [];
  let crew = 0;
  await play(fixture, "C50", {
    sample: () => {
      crew = Math.max(crew, guests(world).length);
      if (letters(world).length)
        xs = letters(world).map((el) => Number.parseFloat(el.style.translate));
    },
  });
  assert.equal(crew, 6);
  assert.ok(
    xs.every((x) => x >= 0 && x <= 375),
    `${Math.min(...xs)} ${Math.max(...xs)}`,
  );
});

test("C50: Stop at any stage takes every letter and cat; the status line names the message", async () => {
  for (const stopAt of [100, 1500, 4000, 9000, 15000, 20000, 45000, 65000]) {
    const fixture = setup();
    let status = null;
    await play(fixture, "C50", {
      stopAt,
      sample: () => {
        status ??= fixture.world.find((el) => el.getAttribute("role") === "status")[0];
      },
    });
    assert.equal(status?.textContent, "Don't forget to drink water!");
    await assertClean(fixture.world, `${stopAt}`);
    assert.equal(letters(fixture.world).length, 0);
  }
});

test("calm C50: the message fades in, holds and fades out with no crew or falling", async () => {
  const fixture = setup({ reduced: true });
  const { world } = fixture;
  let crew = 0;
  const { outcome, ms } = await play(fixture, "C50", {
    sample: () => {
      crew = Math.max(crew, guests(world).length);
    },
  });
  assert.equal(outcome, "finished");
  assert.equal(crew, 0);
  const fades = world.animations.filter((a) => a.keyframes.some((k) => "opacity" in k));
  assert.equal(fades.length, 48, "each letter fades in and out");
  assert.ok(ms >= 4600 && ms < 5200, `${ms}`);
  await assertClean(world);
});

test("C16/C17: requested paces, no visitor prints, and native resident geometry at every size", async () => {
  for (const width of [375, 640, 1280]) {
    for (const reduced of [false, true]) {
      for (const id of ["C16", "C17"]) {
        const fixture = setup({ width, reduced });
        const residentPrints = new Set();
        const { outcome } = await play(fixture, id, {
          sample: () => {
            for (const print of prints(fixture.world)) residentPrints.add(print);
          },
        });
        assert.equal(outcome, "finished");
        assert.equal(fixture.world.guestPrintCount, 0, `${id}/${width}/${reduced}`);
        for (const { actor, options } of fixture.world.runActors) {
          assert.equal(actor.speed, options.guest && id === "C16" ? 250 : 170);
          if (options.guest) assert.equal(options.footprints, false);
        }
        if (id === "C16") {
          assert.ok(residentPrints.size > 0);
          for (const print of residentPrints) {
            assert.equal(print.style.width, undefined, "native CSS footprint width");
            assert.equal(print.style.height, undefined, "native CSS footprint height");
            assert.equal(print.style.scale, undefined, "no footprint scaling");
          }
        }
        await assertClean(fixture.world);
      }
    }
  }
});

test("C19: ground radius stays calibrated to the reviewed transparent artwork", () => {
  // Browser canvas measurements over all 24 roll orientations give support
  // radii 0.465398..0.478802: 0.474 differs by <0.4px even at 42px.
  // A new image needs a new alpha-support measurement, not a blind hash update.
  const artwork = readFileSync(new URL("../assets/random-events/nazar.png", import.meta.url));
  assert.equal(
    createHash("sha256").update(artwork).digest("hex"),
    "2a42896b8948e6689f80f782d68fdcdbfdb8ef00c3a5622bf04972f76f5ad86f",
  );
});

test("C19: both artwork sizes settle on the taskbar, including reduced motion", async () => {
  for (const width of [375, 639, 640, 1280, 1440]) {
    for (const reduced of [false, true]) {
      const fixture = setup({ width, reduced });
      let seen = 0;
      const size = width < 640 ? 34 : 42;
      const restingY = TASKBAR_TOP(800) - size * 0.474;
      const { outcome } = await play(fixture, "C19", {
        sample: () => {
          const eye = fixture.world.find((el) => el.src === "assets/random-events/nazar.png")[0];
          if (!eye) return;
          const y = Number.parseFloat(eye.style.translate.split(" ")[1]);
          assert.ok(y <= Math.round(restingY), "only deliberate hops rise off the ground");
          if (y === Math.round(restingY)) seen += 1;
        },
      });
      assert.equal(outcome, "finished");
      assert.ok(seen > 10, `rests on the ground: ${width}/${reduced}`);
      await assertClean(fixture.world);
    }
  }
});

test("C20: fright starts at the final shot, before its icon lands", async () => {
  for (const width of [375, 1280]) {
    const fixture = setup({ width });
    const { world } = fixture;
    const { outcome } = await play(fixture, "C20");
    assert.equal(outcome, "finished");
    const flashes = world.animations.filter((a) =>
      a.target.classList.contains("intro-runs-muzzle"),
    );
    assert.equal(flashes.length, 3);
    const finalShot = flashes.at(-1).startedAt;
    const release = world.verbs.find(
      (v) => v.name === "release" && v.args[0].el.classList.contains("intro-runs-lancer"),
    );
    assert.ok(release.at - finalShot <= 32, "drops the gun immediately on the final shot");
    assert.ok(fixture.page.landings.at(-1).at > release.at, "does not await the final fallen icon");
    const fright = world.verbs.find((v) => v.name === "setSprite" && v.at >= finalShot);
    assert.equal(fright.args[0], "awake");
    const exit = world.verbs.find((v) => v.name === "exit");
    assert.ok(exit.at - finalShot <= 256, "bolts as soon as the 220ms startled jump ends");
    await assertClean(world);
  }
});

test("C20: each returned icon has one home arc and one landing dust emission", async () => {
  for (const reduced of [false, true]) {
    for (const icons of [1, 3]) {
      const fixture = setup({ reduced, icons });
      const { world, page } = fixture;
      const { outcome } = await play(fixture, "C20");
      assert.equal(outcome, "finished");
      assert.equal(page.homes.length, icons);
      assert.equal(
        world.verbs.filter((v) => v.name === "putDown" && v.args[0].real).length,
        0,
        "no settling give followed by a second home hop",
      );
      for (const { icon, at } of page.homes) {
        const r = icon.getBoundingClientRect();
        const dust = world.dust.filter(
          (d) => d.x === r.left + r.width / 2 && d.y === r.top + r.height - 6,
        );
        assert.equal(dust.length, 1);
        assert.equal(dust[0].at, at, "dust occurs at home completion");
      }
      await assertClean(world);
    }
  }
});

test("C50: scrambled falls, separate staggered entries, ordered assembly and varied seeded exits", async () => {
  const exitPlans = [];
  for (const width of [375, 1280]) {
    for (const seed of [7, 21]) {
      const fixture = setup({ width, seed });
      const { world } = fixture;
      const falls = new Map();
      const strides = new Map();
      const { outcome } = await play(fixture, "C50", {
        sample() {
          for (const call of world.verbs.filter(
            (v) => v.name === "walkTo" && v.args[2]?.speed === 200,
          )) {
            const previous = strides.get(call.actor) ?? { ...call.from, at: call.at, ticks: 0 };
            const { x, y } = call.actor;
            const distance = Math.hypot(x - previous.x, y - previous.y);
            if (!distance || call.doneAt) continue;
            if (previous.ticks === 0) call.firstStrideAt = world.now;
            assert.ok(Math.abs(distance - 20) < 1e-6, `double-speed stride: ${distance}`);
            assert.ok(world.now - previous.at >= 100, "native gait cadence is preserved");
            const [tx, ty] = call.args;
            const cross =
              (x - call.from.x) * (ty - call.from.y) - (y - call.from.y) * (tx - call.from.x);
            assert.ok(Math.abs(cross) < 1e-5, "each stride follows the continuous-angle ray");
            strides.set(call.actor, { x, y, at: world.now, ticks: previous.ticks + 1 });
          }
          for (const letter of letters(world)) {
            if (letter.style.opacity !== "0" && !falls.has(letter)) falls.set(letter, world.now);
          }
        },
      });
      assert.equal(outcome, "finished");
      assert.equal(falls.size, 24);
      const fallText = lettersText([...falls.keys()]);
      assert.notEqual(fallText, "Don'tforgettodrinkwater!");
      assert.notEqual(fallText, "!retawknirdottegroft'noD");
      const entries = world.runActors;
      assert.equal(entries.length, 6);
      for (let i = 1; i < entries.length; i += 1) {
        assert.ok(entries[i].at - entries[i - 1].at >= 448);
        assert.ok(
          Math.abs(entries[i].options.x - entries[i - 1].options.x) >= 40,
          "different entry lanes are wider than a native sprite",
        );
      }
      const placements = world.verbs.filter((v) => v.name === "putDown");
      assert.equal(placements.length, 24);
      assert.equal(
        placements.map((v) => v.args[0].el.textContent).join(""),
        "Don'tforgettodrinkwater!",
      );
      for (let i = 1; i < placements.length; i += 1) {
        const previous = placements[i - 1];
        const current = placements[i];
        assert.ok(
          current.at - previous.at >= 340,
          "previous letter lands before next placement starts",
        );
        const [, px, py] = previous.args;
        const [, x, y] = current.args;
        assert.ok(y > py || (y === py && x > px), "reading order across lines");
      }
      const exits = world.verbs.filter((v) => v.name === "walkTo" && v.args[2]?.speed === 200);
      assert.equal(exits.length, 6);
      assert.equal(strides.size, 6);
      assert.ok([...strides.values()].every(({ ticks }) => ticks > 1));
      assert.equal(world.tapRings.length, 24);
      const assembledAt = world.tapRings.at(-1).at;
      assert.equal(assembledAt, placements.at(-1).doneAt, "last tap ring marks full assembly");
      const angles = [];
      for (const exit of exits) {
        assert.ok(
          exit.at - assembledAt >= 2000 && exit.at - assembledAt <= 2032,
          "scatter begins 2000ms after the final tap ring, within one scene frame",
        );
        assert.ok(
          exit.firstStrideAt - exit.at >= 100 && exit.firstStrideAt - exit.at <= 132,
          "first exit stride follows the group hold on the native gait clock",
        );
        const [x, y] = exit.args;
        assert.ok(x <= -35.99 || x >= width + 35.99 || y <= -35.99 || y >= 835.99);
        const dx = x - exit.from.x;
        const dy = y - exit.from.y;
        assert.ok(Math.abs(dx) > 1 && Math.abs(dy) > 1, "oblique ray");
        assert.deepEqual(exit.to, { x, y }, "walk reaches the fully offscreen target");
        angles.push(Math.atan2(dy, dx));
      }
      assert.equal(new Set(angles.map((angle) => angle.toFixed(6))).size, 6);
      exitPlans.push(angles.join(","));
      await assertClean(world);
    }
  }
  assert.notEqual(exitPlans[0], exitPlans[1], "different seeds change the dispersal plan");
});

test("C50: Stop during the assembled hold or scattering cancels every cat and letter", async () => {
  for (const stage of ["hold", "scatter"]) {
    const fixture = setup({ seed: 7 });
    let stopped = false;
    const { outcome } = await play(fixture, "C50", {
      sample() {
        const { world } = fixture;
        const placed = world.verbs.filter((v) => v.name === "putDown");
        const scattering = world.verbs.some((v) => v.name === "walkTo" && v.args[2]?.speed === 200);
        if (stopped || placed.length !== 24 || !placed.at(-1).doneAt) return;
        if (stage === "scatter" ? scattering : world.now - placed.at(-1).doneAt >= 500) {
          stopped = true;
          fixture.control.abort();
        }
      },
    });
    assert.equal(stopped, true, stage);
    assert.equal(outcome, "aborted", stage);
    await assertClean(fixture.world);
    await fixture.world.pump(5000, 25);
    await assertClean(fixture.world);
  }
});
