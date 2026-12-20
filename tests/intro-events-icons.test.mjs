import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createWorld } from "./helpers/intro-kit-world.mjs";

const sourceUrl = new URL("../scripts/home/intro-events/icons.js", import.meta.url);
const source = readFileSync(sourceUrl, "utf8");

const GROUND = 748;

/**
 * The real kit (fx, actor, scene) over the fake page, with a fake items
 * library: icons are fake elements with rects, items record what is asked of
 * them. `icons` is a list of { app, left, top, landing } (landing: the x the
 * library would land it at, or null for nowhere).
 */
function setup({
  reduced = false,
  width = 1280,
  height = 800,
  asleep = true,
  icons = [{ app: "about", left: 20, top: 20, landing: 300 }],
  windows = [],
  roaming = true,
  locked = false,
  clash = null,
  random = () => 0.3,
  rotateRest = 0,
} = {}) {
  const world = createWorld({ reduced, width, height });
  world.lease.asleep = asleep;
  world.lease.at = { x: 400, y: 500 };
  const { window, document } = world;
  const log = [];
  const listeners = new Map();

  const makeIcon = ({ app, left, top, picture = true }) => {
    const icon = world.element("button");
    icon.className = "desktop-icon";
    icon.dataset.app = app;
    icon.rect = { left, top, width: 64, height: 70 };
    const img = world.element("img");
    img.setAttribute("src", `assets/app-icons/${app}.ico`);
    img.rect = { left: left + 16, top: top + 4, width: 32, height: 32 };
    if (picture) icon.append(img);
    icon.querySelector = () => (picture ? img : null);
    document.body.append(icon);
    return icon;
  };
  const iconEls = icons.map((spec) => makeIcon(spec));
  const specOf = (el) => icons[iconEls.indexOf(el)];
  const clashIcon = clash ? makeIcon({ app: "clash-royale", ...clash }) : null;
  const windowEls = windows.map(({ hidden, detached, ...rect }) => {
    const win = world.element("section");
    win.className = hidden ? "window is-hidden" : "window";
    win.rect = rect;
    if (!detached) document.body.append(win);
    return win;
  });

  document.head = world.element("head");
  document.querySelectorAll = (selector) => {
    if (selector === ".window, [data-app-window]") return windowEls;
    if (selector === ".desktop .desktop-icon img")
      return [...iconEls, ...(clashIcon ? [clashIcon] : [])]
        .map((icon) => icon.children[0])
        .filter(Boolean);
    throw new Error(`Unexpected selector ${selector}`);
  };
  document.querySelector = (selector) =>
    selector === '.desktop .desktop-icon[data-app="clash-royale"]' ? clashIcon : null;
  document.getElementById = (id) =>
    [...world.all(), ...world.all(document.head)].find((node) => node.id === id) ?? null;
  document.addEventListener = (type, fn) => listeners.set(type, fn);
  document.removeEventListener = (type, fn) => {
    if (listeners.get(type) === fn) listeners.delete(type);
  };
  window.getComputedStyle = (el) => ({ zIndex: el.style.zIndex ?? "auto" });
  window.homeNeko.isDesktopNekoRoaming = () => roaming;
  window.homeEventRuntime = { isRandomEventGameplayLockActive: () => locked };

  const items = new Map();
  const realItem = (el, kind = "real", size = { width: 64, height: 70 }) => {
    const box = el.getBoundingClientRect();
    const slot = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    let pose = { ...slot, rotate: 0 };
    const item = {
      el,
      real: kind === "real",
      ...size,
      claim: null,
      get x() {
        return pose.x;
      },
      get y() {
        return pose.y;
      },
      get pose() {
        return pose;
      },
      get rotate() {
        return pose.rotate;
      },
      slot,
      place(x, y, { rotate = 0 } = {}) {
        pose = { x, y, rotate };
        log.push(["place", el, rotate, item.carry ?? null, x]);
      },
      wobble: async (options) => {
        log.push(["wobble", el, options]);
        return true;
      },
      toss: async (options) => {
        log.push(["toss", el, options]);
        await world.window.__ctx.wait(800);
        if (!options.to) return null;
        pose = { x: options.to.x, y: options.to.y, rotate: rotateRest };
        return { ...pose };
      },
      release() {
        log.push(["release", el]);
        pose = { ...slot, rotate: 0 };
        item.claim = null;
      },
      remove: async () => {
        log.push(["remove", el]);
        el.remove();
        return true;
      },
    };
    return item;
  };
  window.IntroItems = (ctx) => ({
    pickIcons: ({ count = 1 } = {}) => iconEls.filter((el) => !items.has(el)).slice(0, count),
    real: (el) => {
      if (!items.has(el)) items.set(el, realItem(el));
      return items.get(el);
    },
    prop: (node, { width, height, x, y }) => {
      node.rect = { left: x - width / 2, top: y - height / 2, width, height };
      ctx.add(node);
      const item = realItem(node, "prop", { width, height });
      log.push(["prop", node]);
      return item;
    },
    landing: (item) => {
      const x = specOf(item.el)?.landing;
      if (x === null || x === undefined) return null;
      const spot = { x, y: GROUND - item.height / 2, claim: [x - 40, x + 40, 0, GROUND] };
      item.claim = spot.claim;
      log.push(["landing", item.el, x]);
      return spot;
    },
    bounds: () => ({ left: 0, top: 0, right: width, ground: GROUND }),
    random: () => Object.assign(() => random(), { between: (a, b) => a + random() * (b - a) }),
  });

  const defined = new Map();
  window.IntroEvents = {
    define: (id, run, module) => defined.set(id, { run, module }),
    load: async () => {},
  };
  const draws = Object.create(Math);
  draws.random = random;
  vm.runInContext(source, vm.createContext({ window, document, Math: draws, DOMException }), {
    filename: fileURLToPath(sourceUrl),
  });
  const control = new AbortController();
  const ctx = window.createIntroScene(control, {});
  window.__ctx = ctx;

  // Runs an event, pumping the clock until it settles or `maxMs` passes.
  async function run(id, { maxMs = 60000, step = 50, during } = {}) {
    let outcome = null;
    const started = defined
      .get(id)
      .run(ctx)
      .then(
        (value) => {
          outcome = { value };
        },
        (error) => {
          outcome = { error };
        },
      );
    for (let t = 0; t < maxMs && !outcome; t += step) {
      await world.pump(step, 25);
      await during?.(world.now);
    }
    await started;
    if (outcome?.error) throw outcome.error;
    assert.ok(outcome, `${id} did not finish within ${maxMs} ms`);
    return outcome.value;
  }

  return {
    world,
    window,
    document,
    defined,
    ctx,
    control,
    log,
    listeners,
    iconEls,
    clashIcon,
    windowEls,
    items,
    run,
  };
}

const guests = (world) => world.byClass("intro-guest");
const actors = (world) => world.byClass("intro-neko-actor");
const kinds = (log, kind) => log.filter(([name]) => name === kind);

/** Records every sprite any actor shows, in order. */
function watchSprites(world) {
  const shown = [];
  const names = new Map(Object.entries(world.sprites).map(([name, src]) => [src, name]));
  const step = () => {
    for (const actor of actors(world)) {
      const name = names.get(actor.children[0]?.src);
      if (name && shown.at(-1) !== name) shown.push(name);
    }
  };
  return { shown, step };
}

test("all four candidates are defined in the icons module", () => {
  const { defined } = setup();
  assert.deepEqual([...defined.keys()].sort(), ["C02", "C21", "C45", "C53"]);
  for (const { module } of defined.values()) assert.equal(module, "icons");
});

// --- C02 ---------------------------------------------------------------------------

test("C02: a visitor rakes an icon loose, and the asleep resident carries it home", async () => {
  const env = setup({ icons: [{ app: "about", left: 20, top: 300, landing: 300 }] });
  const sprites = watchSprites(env.world);
  const xs = [];
  await env.run("C02", {
    during: () => {
      sprites.step();
      const guest = guests(env.world)[0];
      if (guest) xs.push(Number.parseFloat(guest.parentNode.style.left));
    },
  });
  const [icon] = env.iconEls;
  // It came in from the nearest (left) edge at walking speed.
  assert.ok(xs[0] < 0, `${xs[0]}`);
  const second = xs[20] - xs[0];
  assert.ok(second >= 90 && second <= 101, `100 px a second: ${second}`);
  // Rakes facing the icon (it stands on the icon's right), then the knock.
  assert.ok(sprites.shown.includes("leftclaw1") && sprites.shown.includes("leftclaw2"));
  assert.ok(env.world.animations.some((a) => a.target === icon && a.options.composite === "add"));
  const [, , wobble] = kinds(env.log, "wobble")[0];
  assert.deepEqual(JSON.parse(JSON.stringify(wobble)), { ms: 340, angle: 6 });
  const [, , toss] = kinds(env.log, "toss")[0];
  assert.equal(toss.preset, "knock");
  assert.equal(toss.to.x, 300);
  assert.ok(toss.away.x > 52, "knocked away from the visitor on its right");
  // The resident took it on its back and set it into its slot, then let go.
  assert.equal(kinds(env.log, "release").at(-1)[1], icon, "given back exactly as it was");
  assert.equal(env.items.get(icon).x, 52);
  assert.equal(env.items.get(icon).carry, null);
  assert.equal(guests(env.world).length, 0, "the visitor left");
  env.ctx.finish(true);
  const [, , , options] = env.world.lease.calls.at(-1);
  assert.equal(options.sleep, true, "an asleep cat goes back to bed");
});

test("C02: an awake resident is handed back where it stands, still chasing", async () => {
  const env = setup({ asleep: false });
  await env.run("C02");
  env.ctx.finish(true);
  const [, , , options] = env.world.lease.calls.at(-1);
  assert.equal(options.sleep, false);
});

test("C02: visiting cats use production footprint CSS without a size override", async () => {
  const env = setup();
  const sizes = new Set();
  await env.run("C02", {
    during: () => {
      for (const print of env.world.byClass("desktop-neko-footprint")) sizes.add(print.style.width);
    },
  });
  assert.deepEqual([...sizes], [undefined], "native CSS owns print size");
});

test("C02: prefers an icon that lands close, else the closest landing", async () => {
  const near = setup({
    icons: [
      { app: "far", left: 20, top: 20, landing: 1100 },
      { app: "near", left: 20, top: 120, landing: 200 },
    ],
  });
  await near.run("C02");
  assert.equal(kinds(near.log, "toss")[0][1], near.iconEls[1]);

  const allFar = setup({
    icons: [
      { app: "farther", left: 20, top: 20, landing: 1200 },
      { app: "far", left: 20, top: 120, landing: 900 },
      { app: "nowhere", left: 20, top: 220, landing: null },
    ],
  });
  await allFar.run("C02");
  assert.equal(kinds(allFar.log, "toss")[0][1], allFar.iconEls[1]);
});

test("C02: no icon, or nowhere to land, does nothing", async () => {
  for (const icons of [[], [{ app: "a", left: 20, top: 20, landing: null }]]) {
    const env = setup({ icons });
    await env.run("C02");
    assert.equal(kinds(env.log, "toss").length, 0);
    assert.equal(env.world.lease.calls.length, 0);
    assert.equal(guests(env.world).length, 0);
  }
});

test("C02: a window opened over the icon sends the visitor away without a knock", async () => {
  const env = setup();
  let opened = false;
  await env.run("C02", {
    during: () => {
      if (!opened && guests(env.world).length) {
        opened = true;
        const win = env.world.element("section");
        win.className = "window";
        win.rect = { left: 0, top: 0, width: 400, height: 400 };
        env.windowEls.push(win);
        env.document.body.append(win);
      }
    },
  });
  assert.equal(kinds(env.log, "toss").length, 0);
  assert.equal(env.world.lease.calls.length, 0);
  assert.equal(guests(env.world).length, 0);
});

test("C02: a toss taken over in flight puts the icon back and borrows no carry", async () => {
  const env = setup();
  env.window.IntroItems = ((make) => (ctx) => {
    const lib = make(ctx);
    return {
      ...lib,
      real: (el) => {
        const item = lib.real(el);
        item.toss = async () => null;
        return item;
      },
    };
  })(env.window.IntroItems);
  await env.run("C02");
  assert.equal(kinds(env.log, "release").at(-1)[1], env.iconEls[0]);
  assert.equal(guests(env.world).length, 0);
});

test("C02: a turned icon is lifted from the angle it came to rest at, never snapped upright", async () => {
  const env = setup({ rotateRest: 170 });
  await env.run("C02");
  const places = kinds(env.log, "place").filter(([, el]) => el === env.iconEls[0]);
  const lifted = places.findIndex(([, , , carry]) => carry === "back");
  // The toss leaves it at rest at 170 degrees; nothing places it before the lift.
  assert.equal(lifted, 0, "nothing turns it before the lift");
  // The hop turns it the short way round, through 180, a step at a time.
  const hop = places.slice(lifted, lifted + 6).map(([, , rotate]) => rotate);
  for (const [i, rotate] of hop.entries()) {
    const from = i ? hop[i - 1] : 170;
    const turn = Math.abs(((((rotate - from + 180) % 360) + 360) % 360) - 180);
    assert.ok(turn < 60, `no snap: ${hop.join()}`);
  }
});

/** Who left each footprint: the cat nearest to it when it appeared. */
function watchPrints(world) {
  const owner = new Map();
  return {
    owner,
    sample() {
      const cats = actors(world).map((el) => ({
        guest: el.children.some((child) => child.classList.contains("intro-guest")),
        x: Number.parseFloat(el.style.left),
        y: Number.parseFloat(el.style.top),
      }));
      for (const print of world.byClass("desktop-neko-footprint")) {
        if (owner.has(print) || !cats.length) continue;
        const x = Number.parseFloat(print.style.left);
        const y = Number.parseFloat(print.style.top);
        const near = cats.reduce((a, b) =>
          Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b,
        );
        owner.set(print, near.guest ? "guest" : "resident");
      }
    },
  };
}

test("C02: Stop at any moment takes every cat and effect; only the resident's trail fades out after", async () => {
  const residentTrails = [];
  for (const stopAt of [500, 2000, 3500, 6000, 9000]) {
    const env = setup();
    const prints = watchPrints(env.world);
    await assert.rejects(
      env.run("C02", {
        during: (now) => {
          prints.sample();
          if (now >= stopAt && !env.control.signal.aborted) {
            env.control.abort();
          }
        },
      }),
      { name: "AbortError" },
    );
    assert.equal(guests(env.world).length, 0, `${stopAt}`);
    assert.equal(actors(env.world).length, 0, `${stopAt}`);
    assert.equal(env.world.byClass("intro-fx-chip").length, 0);
    assert.ok([...prints.owner.values()].includes("guest"), `${stopAt}: the visitor walked`);
    const left = env.world.byClass("desktop-neko-footprint");
    assert.deepEqual(
      left.map((print) => prints.owner.get(print)).filter((who) => who !== "resident"),
      [],
      `${stopAt}: only the resident's prints outlive the scene`,
    );
    residentTrails.push(left.length);
    // Every print lives 3 s at most.
    await env.world.pump(3100);
    assert.equal(env.world.byClass("desktop-neko-footprint").length, 0, `${stopAt}: faded`);
  }
  assert.ok(
    residentTrails.some((count) => count > 0),
    "a stop while the resident walks leaves its trail fading",
  );
});

test("C02 and C21: Stop while a startle, an exit or a sit-up is still pending reports nothing", async () => {
  const cases = [
    ["C02", (env) => kinds(env.log, "toss").length > 0],
    ["C02", (env) => guests(env.world).length > 0 && env.world.lease.calls.length > 0],
    ["C21", (env) => env.world.byClass("intro-icons-card").length > 0],
  ];
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    for (const [id, when] of cases) {
      const env = setup({ asleep: id === "C02", clash: CLASH });
      await assert.rejects(
        env.run(id, {
          step: 10,
          during: () => {
            if (!env.control.signal.aborted && when(env)) env.control.abort();
          },
        }),
        { name: "AbortError" },
      );
      await env.world.pump(500);
      await new Promise((resolve) => setImmediate(resolve));
    }
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepEqual(unhandled, []);
});

test("C02 calm: the same outcome with no hit, startle or long travel", async () => {
  const env = setup({ reduced: true });
  await env.run("C02");
  assert.equal(kinds(env.log, "toss").length, 1);
  assert.equal(env.items.get(env.iconEls[0]).x, 52);
  assert.equal(
    env.world.animations.filter((a) => a.target === env.iconEls[0]).length,
    0,
    "no jolt",
  );
});

// --- C53 ---------------------------------------------------------------------------

test("C53: a shiver, the Minesweeper blast in whole frames, a flash, a blast toss, carried home", async () => {
  const env = setup();
  const positions = [];
  let blastSeen = false;
  await env.run("C53", {
    step: 20,
    during: () => {
      const [blast] = env.world.byClass("intro-icons-blast");
      if (!blast) return;
      blastSeen = true;
      const [strip] = blast.children;
      if (positions.at(-1) !== strip.style.translate) positions.push(strip.style.translate);
    },
  });
  assert.ok(blastSeen);
  const [blast] = env.world.find((n) => n.className === "intro-icons-blast");
  assert.equal(blast, undefined, "the sprite is gone after its 680 ms");
  const offsets = positions.map((p) => Number.parseFloat(p));
  assert.ok(offsets.length >= 12, `${offsets.length} frames shown`);
  assert.ok(
    offsets.every((x) => x <= 0 && x % 100 === 0),
    offsets.join(),
  );
  assert.ok(
    offsets.every((x, i) => i === 0 || x < offsets[i - 1]),
    "always forward",
  );
  assert.equal(offsets.at(-1), -1600);
  assert.deepEqual(JSON.parse(JSON.stringify(kinds(env.log, "wobble")[0][2])), {
    ms: 420,
    angle: 4,
  });
  const [, , toss] = kinds(env.log, "toss")[0];
  assert.equal(toss.preset, "blast");
  assert.equal(toss.to.x, 300);
  assert.equal(env.items.get(env.iconEls[0]).x, 52);
  assert.ok(
    env.world.animations.some((a) => a.target.className === "intro-fx-flash"),
    "one low flash",
  );
  const flash = env.world.animations.find((a) => a.target.className === "intro-fx-flash");
  assert.ok(flash.keyframes[1].opacity <= 0.2);
});

test("C53: the blast sprite is the Minesweeper frames at half size under the window stack", async () => {
  const env = setup();
  let blast = null;
  await env.run("C53", {
    during: () => {
      blast ??= env.world.byClass("intro-icons-blast")[0] ?? null;
    },
  });
  const [strip] = blast.children;
  assert.equal(strip.tagName, "IMG");
  assert.equal(strip.getAttribute("src"), "assets/random-events/minesweeper/explosion-frames.png");
  assert.equal(strip.getAttribute("alt"), "");
  assert.equal(blast.style.width, "100px");
  assert.equal(blast.style.height, "141px");
  assert.equal(blast.style.overflow, "hidden");
  assert.equal(strip.style.width, "1700px");
  assert.equal(strip.style.height, "141px");
  assert.equal(strip.style.maxWidth, "none");
  assert.equal(blast.style.zIndex, "1");
  assert.equal(blast.getAttribute("aria-hidden"), "true");
  assert.equal(blast.style.pointerEvents, "none");
});

test("C53 calm: no blast, no flash, and the icon still goes home", async () => {
  const env = setup({ reduced: true });
  let blasts = 0;
  await env.run("C53", {
    during: () => {
      blasts += env.world.byClass("intro-icons-blast").length;
    },
  });
  assert.equal(blasts, 0);
  assert.ok(!env.world.animations.some((a) => a.target.className === "intro-fx-flash"));
  assert.equal(env.items.get(env.iconEls[0]).x, 52);
});

test("C53: no icon or a toss with nowhere to go ends quietly", async () => {
  const none = setup({ icons: [] });
  await none.run("C53");
  assert.equal(none.log.length, 0);
  const lost = setup();
  lost.window.IntroItems = ((make) => (ctx) => {
    const lib = make(ctx);
    return {
      ...lib,
      real: (el) => {
        const item = lib.real(el);
        item.toss = async () => null;
        return item;
      },
    };
  })(lost.window.IntroItems);
  await lost.run("C53");
  assert.equal(kinds(lost.log, "release").at(-1)[1], lost.iconEls[0]);
});

test("C53: Stop mid-blast removes the sprite at once", async () => {
  const env = setup();
  await assert.rejects(
    env.run("C53", {
      step: 20,
      during: () => {
        if (env.world.byClass("intro-icons-blast").length && !env.control.signal.aborted)
          env.control.abort();
      },
    }),
    { name: "AbortError" },
  );
  assert.equal(env.world.byClass("intro-icons-blast").length, 0);
  assert.equal(env.world.byClass("intro-fx-flash").length, 0);
});

// --- C21 ---------------------------------------------------------------------------

const CLASH = { left: 160, top: 20 };

test("C21: a fight, a sleeping cat, a covered or missing icon never borrow the cat", async () => {
  for (const options of [
    { clash: CLASH, locked: true },
    { clash: CLASH, roaming: false },
    { clash: CLASH, windows: [{ left: 100, top: 0, width: 300, height: 300 }] },
    { clash: null },
  ]) {
    const env = setup({ asleep: false, ...options });
    await env.run("C21");
    assert.equal(env.world.lease.calls.length, 0, JSON.stringify(options));
  }
});

test("C21: no clear spot for the card beside the icon means no gag", async () => {
  const env = setup({
    asleep: false,
    clash: CLASH,
    windows: [
      { left: 230, top: 0, width: 1050, height: 800 },
      { left: 0, top: 100, width: 230, height: 700 },
    ],
  });
  await env.run("C21");
  assert.equal(env.world.lease.calls.length, 0);
});

test("C21: two rakes, the Lava Hound pops out, rides back on the cat and is pushed in", async () => {
  const env = setup({ asleep: false, clash: CLASH });
  const sprites = watchSprites(env.world);
  let card = null;
  const cardScales = new Set();
  let beforeCard;
  await env.run("C21", {
    step: 20,
    during: () => {
      sprites.step();
      card ??= env.world.byClass("intro-icons-card")[0] ?? null;
      if (card?.isConnected) {
        beforeCard ??= sprites.shown.length;
        cardScales.add(card.style.scale);
      }
    },
  });
  assert.ok(card, "a card was shown");
  assert.equal(card.isConnected, false, "pushed back in and gone");
  const texts = env.world
    .all(card)
    .map((node) => node.textContent)
    .filter(Boolean);
  assert.ok(texts.includes("Lava Hound"));
  assert.ok(texts.includes("7"));
  const art = env.world.all(card).find((node) => node.className === "intro-icons-card-art");
  assert.equal(art.src, "assets/random-events/intro/lava-hound-card.png");
  // It starts small as it leaves the icon (the intro's 0.3 to 1).
  assert.ok(cardScales.has("0.3"));
  // The icon has room on its right, so the cat claws leftward.
  const claws = sprites.shown.filter((name) => name.includes("claw"));
  assert.equal(claws.length, 8, "only the two opening rakes");
  assert.ok(!sprites.shown.slice(beforeCard).some((name) => name.includes("claw")));
  assert.ok(claws.every((name) => name.startsWith("leftclaw")));
  // The bounce adds to the card's own translate; the push-in shrinks it in steps.
  const bounce = env.world.animations.find(
    (a) => a.target === card && a.options.composite === "add",
  );
  assert.ok(bounce);
  const push = env.world.animations.find((a) => a.target === card && a.keyframes[0].scale === "1");
  assert.equal(push.options.easing, "steps(6, end)");
  // The style element is added once.
  assert.equal(env.document.head.children.filter((n) => n.id === "intro-icons-style").length, 1);
  env.ctx.finish(true);
  assert.equal(env.world.lease.calls.at(-1)[3].sleep, false, "back to chasing, not to bed");
});

test("C21: an icon at the right edge is scratched from its left", async () => {
  const env = setup({ asleep: false, clash: { left: 1210, top: 20 } });
  const sprites = watchSprites(env.world);
  await env.run("C21", { during: sprites.step });
  const claws = sprites.shown.filter((name) => name.includes("claw"));
  assert.ok(claws.length && claws.every((name) => name.startsWith("rightclaw")), claws.join());
});

test("C21: window changes, a bed click or a fight stop it and clean up", async () => {
  const changes = [
    (env) => {
      const win = env.world.element("section");
      win.className = "window";
      win.rect = { left: 800, top: 500, width: 200, height: 100 };
      env.windowEls.push(win);
      env.document.body.append(win);
    },
    (env) => env.listeners.get("click")({ target: { closest: () => ({}) } }),
  ];
  for (const at of [500, 3000, 6000]) {
    for (const change of changes) {
      const env = setup({ asleep: false, clash: CLASH });
      let done = false;
      await assert.rejects(
        env.run("C21", {
          during: (now) => {
            if (!done && now >= at) {
              done = true;
              change(env);
            }
          },
        }),
        { name: "AbortError" },
      );
      env.ctx.finish(false);
      assert.equal(env.world.byClass("intro-icons-card").length, 0);
      assert.equal(env.listeners.has("click"), false, "its listener is gone");
    }
  }
  let locked = false;
  const env = setup({ asleep: false, clash: CLASH });
  env.window.homeEventRuntime.isRandomEventGameplayLockActive = () => locked;
  await assert.rejects(
    env.run("C21", {
      during: (now) => {
        if (now > 2500) locked = true;
      },
    }),
    { name: "AbortError" },
  );
});

test("C21: a click elsewhere does not stop it", async () => {
  const env = setup({ asleep: false, clash: CLASH });
  let clicked = false;
  await env.run("C21", {
    during: () => {
      if (!clicked && env.listeners.has("click")) {
        clicked = true;
        env.listeners.get("click")({ target: { closest: () => null } });
      }
    },
  });
  assert.ok(clicked);
});

test("C21 calm: the card appears and is put back without a tumble", async () => {
  const env = setup({ asleep: false, clash: CLASH, reduced: true });
  const scales = new Set();
  await env.run("C21", {
    during: () => {
      const [card] = env.world.byClass("intro-icons-card");
      if (card) scales.add(card.style.scale);
    },
  });
  assert.ok(!scales.has("0.3"), "no flight from small");
});

// --- C45 ---------------------------------------------------------------------------

const GRID = [
  { app: "a", left: 20, top: 20, landing: 300 },
  { app: "b", left: 20, top: 120, landing: 300 },
  { app: "c", left: 20, top: 220, landing: 300 },
  { app: "d", left: 20, top: 320, landing: 300 },
];

function srcLog(env) {
  const changes = new Map();
  for (const icon of env.iconEls) {
    const img = icon.children[0];
    const set = img.setAttribute.bind(img);
    changes.set(img, []);
    img.setAttribute = (name, value) => {
      if (name === "src") changes.get(img).push([env.world.now, value]);
      set(name, value);
    };
  }
  return changes;
}

test("C45: two or three icons flicker no faster than three a second and are scratched back", async () => {
  for (const [draw, count] of [
    [0.3, 3],
    [0.7, 2],
  ]) {
    const env = setup({ icons: GRID, random: () => draw });
    const changes = srcLog(env);
    const own = env.iconEls.map((icon) => icon.children[0].getAttribute("src"));
    const sprites = watchSprites(env.world);
    await env.run("C45", { during: sprites.step });
    const touched = [...changes.values()].filter((list) => list.length > 0);
    assert.equal(touched.length, count);
    for (const list of touched) {
      for (let i = 1; i < list.length; i += 1)
        assert.ok(list[i][0] - list[i - 1][0] >= 330, `${list[i][0] - list[i - 1][0]} ms`);
    }
    // Every icon shows its own picture again, and a cat scratched each.
    env.iconEls.forEach((icon, i) => {
      assert.equal(icon.children[0].getAttribute("src"), own[i]);
    });
    assert.ok(sprites.shown.filter((name) => name.endsWith("claw1")).length >= count);
    assert.equal(guests(env.world).length, 0);
    assert.equal(env.world.byClass("desktop-neko-footprint").length, 0, "waits for the prints");
    assert.equal(env.world.lease.calls.length, 0, "the resident takes no part");
  }
});

test("C45: art and its selection box stay in place until repair", async () => {
  // Exercise varied pictures and selection-box flickers.
  const rolls = [0.7, 0.3, 0.95, 0.6, 0.1, 0.8];
  let turn = 0;
  const env = setup({ icons: GRID, random: () => rolls[turn++ % rolls.length] });
  const seen = new Map();
  await env.run("C45", {
    during: () => {
      for (const box of env.world.byClass("intro-icons-glitch")) {
        if (!seen.has(box)) seen.set(box, new Set());
        seen.get(box).add(box.style.translate ?? "");
        assert.ok(!box.style.scale);
        for (const icon of env.iconEls) assert.ok(!icon.style.rotate && !icon.style.translate);
      }
    },
  });
  assert.ok(seen.size >= 2);
  for (const [box, moves] of seen) {
    assert.equal(box.getAttribute("aria-hidden"), "true");
    assert.equal(box.style.pointerEvents, "none");
    assert.equal(box.style.zIndex, "1");
    assert.deepEqual([...moves], [""]);
  }
  assert.equal(env.world.byClass("intro-icons-glitch").length, 0, "gone after the blink");
  const blink = env.world.animations.find((a) => a.target.className === "intro-icons-glitch");
  assert.equal(blink.options.easing, "steps(4, end)");
});

test("C45: a wrong picture is always another icon's, never a made-up one", async () => {
  const env = setup({ icons: GRID, random: () => 0.7 });
  const changes = srcLog(env);
  await env.run("C45");
  const known = new Set(env.iconEls.map((icon) => `assets/app-icons/${icon.dataset.app}.ico`));
  for (const list of changes.values()) for (const [, src] of list) assert.ok(known.has(src), src);
});

test("C45: an icon a window now covers settles without a visit", async () => {
  const env = setup({ icons: GRID.slice(0, 2), random: () => 0.7 });
  let opened = false;
  const sprites = watchSprites(env.world);
  await env.run("C45", {
    during: () => {
      sprites.step();
      if (!opened && env.world.now > 600) {
        opened = true;
        const win = env.world.element("section");
        win.className = "window";
        win.rect = { left: 0, top: 0, width: 300, height: 400 };
        env.windowEls.push(win);
        env.document.body.append(win);
      }
    },
  });
  assert.equal(sprites.shown.filter((name) => name.endsWith("claw1")).length, 0);
  for (const icon of env.iconEls)
    assert.equal(icon.children[0].getAttribute("src"), `assets/app-icons/${icon.dataset.app}.ico`);
});

test("C45 calm: one icon swaps once and swaps back", async () => {
  const env = setup({ icons: GRID, reduced: true });
  const changes = srcLog(env);
  await env.run("C45");
  const touched = [...changes.values()].filter((list) => list.length > 0);
  assert.equal(touched.length, 1);
  assert.equal(touched[0].length, 2);
  assert.equal(kinds(env.log, "wobble").length, 0);
  assert.equal(env.world.byClass("intro-icons-glitch").length, 0, "no broken box when calm");
});

test("C45: Stop restores every picture", async () => {
  for (const stopAt of [300, 1500, 4000]) {
    const env = setup({ icons: GRID, random: () => 0.3 });
    await assert.rejects(
      env.run("C45", {
        during: (now) => {
          if (now >= stopAt && !env.control.signal.aborted) env.control.abort();
        },
      }),
      { name: "AbortError" },
    );
    for (const icon of env.iconEls)
      assert.equal(
        icon.children[0].getAttribute("src"),
        `assets/app-icons/${icon.dataset.app}.ico`,
      );
    assert.equal(guests(env.world).length, 0);
  }
});

test("C45: no icons, or icons with no other picture to borrow, do nothing", async () => {
  for (const icons of [[], [GRID[0]]]) {
    const env = setup({ icons });
    await env.run("C45");
    assert.equal(guests(env.world).length, 0);
  }
});

test("asset paths are complete literals the gallery builder can find", () => {
  for (const path of [
    "assets/random-events/minesweeper/explosion-frames.png",
    "assets/random-events/intro/lava-hound-card.png",
    "assets/pixelarticons/potion.svg",
  ])
    assert.ok(source.includes(`"${path}"`), path);
});

// --- Branches the main scenarios do not reach ------------------------------------------

test("C02: an icon on the right comes from the right edge; an icon with no picture is raked whole", async () => {
  const env = setup({ icons: [{ app: "r", left: 1180, top: 300, landing: 1000, picture: false }] });
  let firstX = null;
  await env.run("C02", {
    during: () => {
      const guest = guests(env.world)[0];
      if (guest && firstX === null) firstX = Number.parseFloat(guest.parentNode.style.left);
    },
  });
  assert.ok(firstX > 1280, `${firstX}`);
  assert.equal(env.items.get(env.iconEls[0]).x, 1212);
});

test("C02: a cat taken away mid-carry ends the run like a Stop", async () => {
  const env = setup();
  let taken = false;
  let carriedAt = null;
  await assert.rejects(
    env.run("C02", {
      during: (now) => {
        const item = env.items.get(env.iconEls[0]);
        if (item?.carry === "back") carriedAt ??= now;
        // Once the hop onto its back is over and the walk home has begun.
        if (!taken && carriedAt !== null && now > carriedAt + 500) {
          taken = true;
          env.ctx.cat().stop();
        }
      },
    }),
    { name: "AbortError" },
  );
  assert.ok(taken);
});

test("C21: a hidden or removed window is not in the way, and the card style is not added twice", async () => {
  const env = setup({
    asleep: false,
    clash: CLASH,
    windows: [
      { left: 100, top: 0, width: 300, height: 300, hidden: true },
      { left: 100, top: 0, width: 300, height: 300, detached: true },
    ],
  });
  const style = env.world.element("style");
  style.id = "intro-icons-style";
  env.document.head.append(style);
  await env.run("C21");
  assert.equal(env.document.head.children.length, 1);
  assert.ok(env.world.lease.calls.length > 0);
});

test("C21: the other spin and lean, onto the lawn left of an icon near the right edge", async () => {
  const env = setup({ asleep: false, clash: { left: 1150, top: 20 }, random: () => 0.7 });
  let card = null;
  await env.run("C21", {
    during: () => {
      card ??= env.world.byClass("intro-icons-card")[0] ?? null;
    },
  });
  const places = kinds(env.log, "place").filter(([, el]) => el === card);
  // At 0.3 the card spins and lies to the left (negative); here to the right.
  const landed = places.find(([, , rotate, carry]) => carry === null && rotate > 0 && rotate % 30);
  assert.ok(Math.abs(landed[2] - 13.6) < 1e-9, `${landed[2]}`);
  // On the lawn left of the icon's centre (x 1182): no room on its right.
  assert.ok(landed[4] < 1182, `${landed[4]}`);
});

test("C45: icons listed bottom first, and a flicker that shows its own picture", async () => {
  const env = setup({ icons: [...GRID].reverse(), random: () => 0.1 });
  const changes = srcLog(env);
  await env.run("C45");
  const touched = [...changes.values()].filter((list) => list.length > 0);
  // At 0.1 a change is the icon's own picture, which is already showing.
  assert.equal(touched.length, 0);
  assert.equal(guests(env.world).length, 0);
});

test("C02 promptly shows awake through the watch pause even when borrowed mid-stride", async () => {
  for (const asleep of [false, true]) {
    for (const reduced of [false, true]) {
      const env = setup({ asleep, reduced });
      const reserve = env.window.homeNeko.reserveDesktopNeko;
      env.window.homeNeko.reserveDesktopNeko = () => {
        const lease = reserve();
        return {
          ...lease,
          begin() {
            const result = lease.begin();
            result.image.src = env.world.sprites.right1;
            return result;
          },
        };
      };
      let borrowedAt = null;
      let firstMove = null;
      await env.run("C02", {
        during: () => {
          if (!env.world.lease.image) return;
          const resident = env.world.lease.image.parentNode;
          borrowedAt ??= env.world.now;
          if (
            Number.parseFloat(resident.style.left) !== 400 ||
            Number.parseFloat(resident.style.top) !== 500
          ) {
            firstMove ??= env.world.now;
          }
          if (env.world.now - borrowedAt < 950) {
            assert.equal(env.world.lease.image.src, env.world.sprites.awake);
            assert.equal(firstMove, null, "watches in place");
          }
        },
      });
      assert.ok(firstMove - borrowedAt >= 950, "watches for about a second before fetching");
      env.ctx.finish(true);
    }
  }
});

test("C21 credits the bundled Lava Hound artwork in Home", () => {
  const home = readFileSync(new URL("../home.html", import.meta.url), "utf8");
  const credit = home.match(/data-art-credit="supercell">([\s\S]*?)<\/p>/)?.[1];
  assert.ok(credit);
  assert.ok(credit.includes('data-src="assets/random-events/intro/lava-hound-card.png"'));
  assert.ok(credit.includes("This material is unofficial and is not endorsed by Supercell."));
  assert.ok(credit.includes('href="https://www.supercell.com/fan-content-policy"'));
});
