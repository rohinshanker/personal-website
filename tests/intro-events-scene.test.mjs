import assert from "node:assert/strict";
import test from "node:test";
import { createSceneWorld } from "./helpers/intro-kit-world.mjs";

// Lease calls come from the page's realm; compare them as plain data.
const finishCall = (world) =>
  JSON.parse(JSON.stringify(world.lease.calls.find(([name]) => name === "finish")));

test("an awake resident is taken where it stands and given back chasing from there", async () => {
  const world = createSceneWorld();
  const cat = await world.ctx.resident();
  assert.equal(cat.origin, "awake");
  assert.deepEqual([cat.x, cat.y], [300, 200], "no jump at the borrow");
  assert.equal(world.ctx.cat(), cat, "one lease per scene");
  const walk = cat.walkTo(400, 200);
  await world.pump(1300);
  await walk;
  world.ctx.finish(true);
  assert.deepEqual(finishCall(world), ["finish", 400, 200, { sleep: false, walkHome: true }]);
  assert.equal(world.lease.image.parentNode, world.body, "the real image is back");
  assert.equal(world.byClass("intro-neko-actor").length, 0);
});

test("the resident's trail fades over its own life after the scene, a guest's goes with it", async () => {
  const world = createSceneWorld();
  const cat = await world.ctx.resident();
  const visitor = world.ctx.guest({ x: 0, y: 500 });
  const walks = [cat.walkTo(500, 200), visitor.walkTo(250, 500)];
  await world.pump(3000);
  await Promise.all(walks);
  const trail = world.byClass("desktop-neko-footprint");
  const residentPrints = trail.filter((print) => Number.parseFloat(print.style.top) < 400).length;
  assert.ok(residentPrints > 0 && residentPrints < trail.length);
  world.ctx.finish(true);
  assert.equal(world.byClass("desktop-neko-footprint").length, residentPrints);
  await world.pump(3100);
  assert.equal(world.byClass("desktop-neko-footprint").length, 0);
  assert.equal(world.pendingTimers(), 0);
});

test("a sleeping resident sits up for a second, and walks home to sleep at the end", async () => {
  const world = createSceneWorld();
  world.lease.asleep = true;
  let ready = false;
  const borrowed = world.ctx.resident().then((cat) => {
    ready = true;
    return cat;
  });
  await world.pump(900);
  assert.equal(ready, false);
  assert.equal(world.ctx.cat().sprite, "awake");
  await world.pump(150);
  const cat = await borrowed;
  assert.equal(cat.origin, "asleep");
  assert.equal(await world.ctx.resident(), cat, "sits up once");
  world.ctx.finish(true);
  assert.deepEqual(finishCall(world).at(-1), { sleep: true, walkHome: true });
});

test("an interrupted scene gives the cat back where it stands, without snapping", async () => {
  for (const asleep of [false, true]) {
    const world = createSceneWorld();
    world.lease.asleep = asleep;
    const cat = world.ctx.cat();
    const walk = cat.walkTo(800, 200);
    await world.pump(500);
    world.control.abort();
    await assert.rejects(walk, { name: "AbortError" });
    const [, x, y, options] = finishCall(world);
    assert.ok(Math.abs(x - 340) <= 1 && y === 200, `${asleep}: ${x}`);
    assert.deepEqual(options, { sleep: asleep, walkHome: true });
  }
});

test("endInBed puts an awake cat to bed after a finished gag only", () => {
  for (const [success, sleep] of [
    [true, true],
    [false, false],
  ]) {
    const world = createSceneWorld();
    world.ctx.cat();
    world.ctx.endInBed();
    world.ctx.finish(success);
    assert.equal(finishCall(world).at(-1).sleep, sleep);
  }
  const roundOne = createSceneWorld();
  roundOne.ctx.cat();
  roundOne.ctx.sleepAfter();
  roundOne.ctx.finish(true);
  assert.equal(finishCall(roundOne).at(-1).sleep, true);
});

test("the calm form sends a sleeping cat straight to bed", () => {
  const world = createSceneWorld({ reduced: true });
  world.lease.asleep = true;
  world.ctx.cat();
  world.ctx.finish(true);
  assert.deepEqual(finishCall(world).at(-1), { sleep: true, walkHome: false });
});

test("a guest comes in just off a named edge or at a point, and leaves no trace", () => {
  const world = createSceneWorld({ width: 400, height: 300 });
  const places = [
    [{ side: "left", at: 120 }, [-42, 120]],
    [{ side: "right" }, [442, 150]],
    [{ side: "top", at: 60 }, [60, -42]],
    [{ side: "bottom" }, [200, 342]],
    [{ x: 10, y: 20 }, [10, 20]],
  ];
  for (const [where, expected] of places) {
    const cat = world.ctx.guest(where);
    assert.deepEqual([cat.x, cat.y], expected);
    assert.equal(cat.el.getAttribute("aria-hidden"), "true");
    assert.equal(cat.el.style.pointerEvents, "none");
    assert.equal(cat.el.dataset.part, "Visiting cat");
  }
  assert.equal(world.byClass("intro-guest").length, 5);
  world.ctx.finish(true);
  assert.equal(world.byClass("intro-guest").length, 0);
  assert.equal(world.byClass("intro-neko-actor").length, 0);
  assert.throws(() => world.ctx.guest({ x: 0, y: 0 }), { name: "AbortError" });
  assert.throws(() => world.ctx.cat(), { name: "AbortError" });
});

test("round-one shims: guest(x, y), walk at the requested pace, pose, home", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest(100, 200);
  assert.deepEqual([cat.x, cat.y], [100, 200]);
  const walk = cat.walk(400, 200, 600);
  await world.pump(300, 20);
  assert.ok(Math.abs(cat.x - 250) <= 6, `${cat.x}`);
  await world.pump(400, 20);
  await walk;
  assert.equal(cat.x, 400);
  cat.pose("sleep1");
  assert.equal(cat.sprite, "sleep1");
  await cat.walk(410, 200, 0);
  assert.equal(cat.x, 410);
  assert.equal(cat.sprite, "awake");
  assert.deepEqual(world.ctx.home(), { x: 40, y: 300 });
  assert.equal(world.ctx.asset("assets/x.png"), "assets/x.png");
  cat.remove();
  cat.remove();
  world.ctx.finish(true);
});

test("ending the scene removes prints and effects and stops the frame loop", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 100 });
  const walk = cat.walkTo(500, 100);
  world.ctx.fx.clawMarks({ left: 0, top: 0, width: 100, height: 100 }, "top");
  const glow = world.ctx.add(world.document.createElement("div"));
  const owned = world.ctx.own(glow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 9000 }));
  await world.pump(400);
  assert.ok(world.byClass("desktop-neko-footprint").length > 0);
  let cleaned = false;
  world.ctx.clean(() => {
    cleaned = true;
  });
  world.ctx.finish(true);
  await assert.rejects(walk, { name: "AbortError" });
  assert.equal(cleaned, true);
  assert.equal(world.byClass("desktop-neko-footprint").length, 0);
  assert.equal(world.byClass("intro-fx-claw").length, 0);
  assert.equal(owned.playState, "idle", "an owned animation is cancelled");
  assert.equal(world.pendingFrames(), 0);
  assert.equal(world.pendingTimers(), 0);
  let late = false;
  world.ctx.clean(() => {
    late = true;
  });
  assert.equal(late, true, "cleanup registered after the end runs at once");
});

test("settled waits for the last print to fade, and a guest's prints outlive it", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 100 });
  const walk = cat.walkTo(100, 100);
  await world.pump(1300);
  await walk;
  cat.remove();
  assert.ok(world.byClass("desktop-neko-footprint").length > 0);
  let settled = false;
  world.ctx.settled().then(() => {
    settled = true;
  });
  await world.pump(2500, 50);
  assert.equal(settled, false);
  await world.pump(1000, 50);
  assert.equal(settled, true);
  assert.equal(world.byClass("desktop-neko-footprint").length, 0);
  world.ctx.finish(true);
});

test("a finished forwards fill is cancelled at the end, and settled does not wait on it", async () => {
  const world = createSceneWorld();
  const glow = world.ctx.add(world.document.createElement("div"));
  const fill = world.ctx.own(
    glow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" }),
  );
  let settled = false;
  world.ctx.settled().then(() => {
    settled = true;
  });
  await world.pump(500, 50);
  assert.equal(fill.playState, "finished");
  assert.equal(settled, true, "a finished animation no longer holds settled");
  world.ctx.finish(true);
  assert.equal(fill.playState, "idle", "the fill stops applying when the scene ends");
});

test("a throwing frame step fails its own wait and leaves the others running", async () => {
  const world = createSceneWorld();
  let steps = 0;
  const steady = world.ctx.frames(() => {
    steps += 1;
  });
  const broken = world.ctx.frames(() => {
    throw new Error("bad step");
  });
  const cat = world.ctx.guest({ x: 0, y: 0 });
  const chase = cat.chase(
    {
      get x() {
        throw new Error("bad target");
      },
      y: 0,
    },
    { maxMs: 1000 },
  );
  await world.pump(100);
  await assert.rejects(broken, { message: "bad step" });
  await assert.rejects(chase, { message: "bad target" });
  const before = steps;
  await world.pump(100);
  assert.ok(steps > before, "the other subscriber still runs");
  world.ctx.finish(false);
  await assert.rejects(steady, { name: "AbortError" });
  assert.equal(world.pendingFrames(), 0);
});

test("verbs and helpers nobody awaits do not report a rejection when the scene ends", async () => {
  const unhandled = [];
  const listen = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", listen);
  try {
    const world = createSceneWorld();
    const { ctx } = world;
    const box = world.element("div");
    box.rect = { left: 300, top: 300, width: 100, height: 80 };
    world.body.append(box);
    const prop = (x, y) => ({ el: world.element("span"), width: 10, height: 10, x, y, place() {} });
    const resident = await ctx.resident();
    const carried = prop(0, 0);
    const carrier = ctx.guest({ x: 50, y: 50 });
    await carrier.pickUp(carried, { hop: false });
    const fresh = (x = 100, y = 100) => ctx.guest({ x, y });
    const started = {
      walkTo: fresh().walkTo(900, 100),
      walkPath: fresh().walkPath([{ x: 900, y: 100 }]),
      chase: fresh().chase({ x: 900, y: 700 }),
      hopTo: fresh().hopTo(200, 200),
      startle: fresh().startle(),
      click: fresh().click({ x: 120, y: 100 }),
      scratch: fresh().scratch("right"),
      scratchElement: fresh().scratchElement(box),
      play: fresh().play(["wash1", "awake"]),
      awake: fresh().awake(),
      yawn: fresh().yawn(),
      wash: fresh().wash(),
      sleep: fresh().sleep({ ms: 5000 }),
      pickUp: fresh().pickUp(prop(160, 160)),
      putDown: carrier.putDown(carried, 400, 400),
      exit: fresh().exit("left"),
      fadeOut: fresh().fadeOut(),
      shimWalk: ctx.cat().walk(600, 300, 2000),
      residentWalk: resident.walkTo(700, 200),
      wait: ctx.wait(5000),
      animate: ctx.animate(box, [{ opacity: 0 }, { opacity: 1 }], 5000),
      frames: ctx.frames(() => undefined),
      settled: ctx.settled(),
      scratchShut: ctx.scratchShut(fresh(), box, { isOpen: () => true, dismiss() {} }),
    };
    await world.pump(50);
    ctx.finish(false);
    for (let tick = 0; tick < 5; tick += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [], "nothing unheard");
    const awaited = Object.entries(started).filter(([, promise]) => promise);
    assert.equal(awaited.length, Object.keys(started).length);
    await assert.rejects(started.wash, { name: "AbortError" }, "an await still sees it");
    await assert.rejects(started.wait, { name: "AbortError" });
    await assert.rejects(started.scratchShut, { name: "AbortError" });
  } finally {
    process.off("unhandledRejection", listen);
  }
});

test("a lagged scene frame moves the cat only one normal stride", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 0 });
  cat.walkTo(1000, 0);
  await world.pump(5000, 5000);
  assert.equal(cat.x, 10);
  world.ctx.finish(true);
});

test("animate keeps a calm fade's time and shortens movement", async () => {
  const world = createSceneWorld({ reduced: true });
  const element = world.element("div");
  const fade = world.ctx.animate(element, [{ opacity: 0 }, { opacity: 1 }], 1800);
  const move = world.ctx.animate(element, [{ translate: "0 0" }, { translate: "20px 0" }], 1800);
  assert.deepEqual(
    world.animations.map((a) => a.options.duration),
    [1800, 80],
  );
  await world.pump(1900, 100);
  await Promise.all([fade, move]);
  world.ctx.finish(true);
});

// A window the visitor can answer, with its own close action.
function alertWindow(world, rect = { left: 500, top: 300, width: 250, height: 110 }) {
  const win = world.element("div");
  win.rect = rect;
  world.body.append(win);
  const state = { open: true, dismissed: 0 };
  return {
    win,
    state,
    options: {
      isOpen: () => state.open,
      dismiss: () => {
        state.dismissed += 1;
        state.open = false;
      },
    },
  };
}

test("scratchShut walks to the top edge, rakes it, jolts it, then runs its close action", async () => {
  const world = createSceneWorld();
  const { win, state, options } = alertWindow(world);
  const cat = world.ctx.guest({ x: 625, y: 100 });
  const sprites = new Set();
  const outcome = world.ctx.scratchShut(cat, win, options);
  for (let t = 0; t < 3000; t += 50) {
    await world.pump(50, 25);
    sprites.add(cat.sprite);
  }
  assert.equal(await outcome, "scratched");
  assert.equal(state.dismissed, 1);
  assert.deepEqual([cat.x, cat.y], [625, 288], "stands on the top edge");
  assert.ok(sprites.has("downclaw1") && sprites.has("downclaw2"), "claw frames face down");
  const hits = world.animations.filter((a) => a.target === win && a.options.composite === "add");
  assert.equal(hits.length, 2, "one jolt a stroke");
  assert.equal(
    world.animations.filter((a) => a.target.classList.contains("intro-fx-claw")).length,
    2,
  );
  assert.ok(
    world.animations.filter((a) => a.target.classList.contains("intro-fx-chip")).length >= 8,
  );
  world.ctx.finish(true);
});

test("scratchShut picks the nearer side with room when the top edge has none", async () => {
  const world = createSceneWorld();
  const { win, options } = alertWindow(world, { left: 300, top: 10, width: 250, height: 110 });
  const cat = world.ctx.guest({ x: 900, y: 200 });
  const outcome = world.ctx.scratchShut(cat, win, options);
  await world.pump(5000, 50);
  assert.equal(await outcome, "scratched");
  assert.deepEqual([cat.x, cat.y], [562, 65]);
  world.ctx.finish(true);
});

test("scratchShut follows a window the visitor drags", async () => {
  const world = createSceneWorld();
  const { win, options } = alertWindow(world);
  const cat = world.ctx.guest({ x: 625, y: 100 });
  const outcome = world.ctx.scratchShut(cat, win, options);
  await world.pump(500);
  win.rect = { ...win.rect, left: 300 };
  await world.pump(5000, 50);
  assert.equal(await outcome, "scratched");
  assert.equal(cat.x, 425);
  world.ctx.finish(true);
});

test("the visitor answering first stops the cat where it is, with no close action from it", async () => {
  for (const answerAt of [600, 2000, 2150]) {
    const world = createSceneWorld();
    const { win, state, options } = alertWindow(world);
    const cat = world.ctx.guest({ x: 625, y: 100 });
    const outcome = world.ctx.scratchShut(cat, win, options);
    await world.pump(answerAt, 25);
    state.open = false;
    const at = [cat.x, cat.y];
    await world.pump(1000, 25);
    assert.equal(await outcome, "visitor", `${answerAt}`);
    assert.equal(state.dismissed, 0);
    assert.ok(Math.abs(cat.y - at[1]) <= 2.5, "stopped where it was");
    assert.ok(
      world.animations.some((a) => a.target === cat.el && a.keyframes[1]?.translate),
      "a startled hop",
    );
    world.ctx.finish(true);
  }
  const world = createSceneWorld();
  const { win, state, options } = alertWindow(world);
  state.open = false;
  const outcome = world.ctx.scratchShut(world.ctx.guest({ x: 0, y: 0 }), win, options);
  await world.pump(700);
  assert.equal(await outcome, "visitor", "already answered");
  world.ctx.finish(true);
});

test("scratchShut reports interrupted when another verb takes the cat", async () => {
  for (const at of [300, 2050]) {
    const world = createSceneWorld();
    const { win, state, options } = alertWindow(world);
    const cat = world.ctx.guest({ x: 625, y: 100 });
    const outcome = world.ctx.scratchShut(cat, win, options);
    await world.pump(at, 25);
    cat.stop();
    await world.pump(200, 25);
    assert.equal(await outcome, "interrupted", `${at}`);
    assert.equal(state.dismissed, 0);
    world.ctx.finish(true);
  }
});
