import assert from "node:assert/strict";
import test from "node:test";
import { createSceneWorld, desktopNeko } from "./helpers/intro-kit-world.mjs";

const prints = (world) => world.byClass("desktop-neko-footprint");
const spriteOf = (cat) => cat.sprite;
const shortTurn = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;

// A prop that follows the item contract and records every placement.
function prop(world, { width = 20, height = 16, x = 0, y = 0 } = {}) {
  const el = world.element("span");
  const item = {
    el,
    width,
    height,
    placed: [],
    x,
    y,
    rotate: 0,
    place(nx, ny, { rotate = 0 } = {}) {
      item.x = nx;
      item.y = ny;
      item.rotate = rotate;
      item.placed.push([nx, ny, rotate]);
    },
  };
  return item;
}

test("walking holds position and pose between 100 ms ticks and never catches up", async () => {
  for (const dt of [8, 16, 100, 300, 5000]) {
    const world = createSceneWorld();
    const cat = world.ctx.guest({ x: 100, y: 200 });
    const item = prop(world);
    await cat.pickUp(item, { hop: false });
    const walk = cat.walkTo(700, 200);
    const held = [cat.x, cat.y, cat.sprite, item.x, item.y];
    await world.pump(96, 8);
    assert.deepEqual([cat.x, cat.y, cat.sprite, item.x, item.y], held);
    await world.pump(dt, dt);
    assert.equal(cat.x, 110, `${dt} ms frame moves one stride`);
    assert.equal(item.x, cat.x);
    const stepped = [cat.x, cat.y, cat.sprite, item.x, item.y];
    await world.pump(96, 8);
    assert.deepEqual([cat.x, cat.y, cat.sprite, item.x, item.y], stepped);
    cat.stop();
    await world.pump(1, 1);
    assert.equal(await walk, false);
    world.ctx.finish(true);
  }
});

test("a walk ends on the awake frame and alternates run frames every 100 ms", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const seen = [];
  const walk = cat.walkTo(100, 100);
  for (let step = 0; step < 5; step += 1) {
    await world.pump(100, 20);
    seen.push(spriteOf(cat));
  }
  assert.deepEqual(new Set(seen), new Set(["up1", "up2"]));
  assert.notEqual(seen[0], seen[1]);
  await world.pump(600, 20);
  assert.equal(await walk, true);
  assert.equal(spriteOf(cat), "awake");
  assert.equal(cat.facing, "up");
  world.ctx.finish(true);
});

test("prints land at the same path positions at any frame rate", async () => {
  const trails = [];
  for (const dt of [16, 100, 250]) {
    const world = createSceneWorld();
    const cat = world.ctx.guest({ x: 0, y: 300 }, { footprints: { max: 100 } });
    const walk = cat.walkPath([
      { x: 200, y: 300 },
      { x: 200, y: 100 },
    ]);
    await world.pump(15000, dt);
    assert.equal(await walk, true);
    const round = (value) => Math.round(value * 1e6) / 1e6;
    trails.push(
      world.footprintCalls.map((call) => [round(call.x), round(call.y), call.direction, call.side]),
    );
    world.ctx.finish(true);
  }
  assert.deepEqual(trails[1], trails[0]);
  assert.deepEqual(trails[2], trails[0]);
  // A pair after the first step, then once 30 px from the last pair.
  const xs = trails[0].map(([x, y]) => [x, y]);
  assert.deepEqual(xs.slice(0, 3), [
    [10, 300],
    [40, 300],
    [70, 300],
  ]);
  assert.equal(trails[0].length, 13);
  assert.deepEqual(
    trails[0].map(([, , , side]) => side).slice(0, 4),
    [1, -1, 1, -1],
    "paws alternate",
  );
});

test("prints are the production trail: same art, class, spacing, life and cap", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 300 });
  const walk = cat.walkTo(600, 300);
  await world.pump(7000, 16);
  await walk;
  const trail = prints(world);
  assert.equal(trail.length, 10, "capped at the production maximum");
  for (const print of trail) {
    assert.match(print.className, /^desktop-neko-footprint desktop-neko-footprint--(left|right)$/);
    assert.equal(print.style.width, undefined, "size comes from production CSS");
    assert.equal(print.style.animationDuration, "3000ms");
    assert.equal(print.getAttribute("aria-hidden"), "true");
  }
  // The newest pair sits where getFootprintPair put it, unscaled.
  const last = world.footprintCalls.at(-1);
  assert.equal(trail.at(-1).style.left, `${Math.round(last.x - last.moveX * 12)}px`);
  await world.pump(3100, 100);
  assert.equal(prints(world).length, 0, "they fade out after their life");
  world.ctx.finish(true);
});

test("caller scale and spacing cannot change canonical print geometry", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest(
    { x: 0, y: 300 },
    { footprints: { scale: 2, spacing: 56, ttlMs: 2000, max: 99, zIndex: 1 } },
  );
  const walk = cat.walkTo(200, 300);
  await world.pump(2500, 16);
  await walk;
  assert.deepEqual(
    world.footprintCalls.map((call) => Math.round(call.x * 1e6) / 1e6),
    [10, 40, 70, 100, 130, 160, 190],
  );
  const newest = prints(world).at(-1);
  assert.equal(newest.style.width, undefined);
  assert.equal(newest.style.zIndex, "1");
  assert.equal(newest.style.animationDuration, "2000ms");
  // Canonical 12 px offset behind the last printed step.
  assert.equal(newest.style.left, "178px");
  assert.equal(prints(world).length, 10, "the first two pairs have lived out their 2 s");
  world.ctx.finish(true);
});

test("a verb ends false when another takes the cat, stop() is called, or the cat is gone", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 0 });
  const first = cat.walkTo(500, 0);
  await world.pump(200);
  const second = cat.walkTo(0, 0);
  await world.pump(50);
  assert.equal(await first, false);
  cat.stop();
  await world.pump(50);
  assert.equal(await second, false);
  const sleeping = cat.sleep();
  await world.pump(2000, 50);
  assert.deepEqual(new Set([spriteOf(cat)]).size, 1);
  cat.stop();
  await world.pump(50);
  assert.equal(await sleeping, false);
  cat.remove();
  assert.equal(await cat.walkTo(10, 10), false);
  assert.equal(await cat.chase({ x: 1, y: 1 }), "interrupted");
  for (const verb of ["hopTo", "startle", "play", "awake", "yawn", "wash", "click", "scratch"]) {
    assert.equal(await cat[verb](...(verb === "play" ? [["awake"]] : [])), false, verb);
  }
  assert.equal(await cat.sleep(), false);
  world.ctx.finish(true);
});

test("ending the scene rejects every pending verb with the abort", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 0 });
  const walk = cat.walkTo(900, 0);
  await world.pump(100);
  world.control.abort();
  await assert.rejects(walk, { name: "AbortError" });
  assert.equal(world.pendingFrames(), 0);
});

test("chase catches a moving target, ends on until, times out, and stays in bounds", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 100 });
  const target = { x: 300, y: 100 };
  const caught = cat.chase(target, { catchDistance: 20, maxMs: 10000 });
  await world.pump(1000, 16);
  target.x = 150;
  await world.pump(1000, 16);
  assert.equal(await caught, "caught");
  assert.ok(Math.abs(cat.x - 130) < 1);
  let done = false;
  const ended = cat.chase({ x: 900, y: 100 }, { until: () => done });
  await world.pump(300);
  done = true;
  await world.pump(20);
  assert.equal(await ended, "ended");
  const timeout = cat.chase(
    { x: 2000, y: 100 },
    { maxMs: 500, bounds: { left: 0, top: 0, right: 400, bottom: 800 } },
  );
  await world.pump(600);
  assert.equal(await timeout, "timeout");
  const bounded = cat.chase(
    { x: 2000, y: 100 },
    { catchDistance: 0, maxMs: 20000, bounds: { left: 0, top: 0, right: 400, bottom: 800 } },
  );
  await world.pump(6000, 50);
  assert.equal(await bounded, "caught");
  assert.equal(Math.round(cat.x), 400);
  world.ctx.finish(true);
});

test("chase re-aims only when the run frame changes", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 0 });
  const target = { x: 400, y: 0 };
  const chase = cat.chase(target, { maxMs: 600 });
  await world.pump(100, 20);
  assert.equal(cat.facing, "right");
  target.y = 400;
  await world.pump(40, 20);
  assert.equal(cat.facing, "right", "no flicker between frames");
  await world.pump(60, 20);
  assert.equal(cat.facing, "downright");
  await world.pump(600);
  assert.equal(await chase, "timeout");
  world.ctx.finish(true);
});

test("hop arcs to its landing and startle jumps on the spot", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 100 });
  const hop = cat.hopTo(100, 100, { ms: 200, rise: 20 });
  await world.pump(100, 20);
  assert.ok(cat.y < 81, `peak ${cat.y}`);
  await world.pump(120, 20);
  assert.equal(await hop, true);
  assert.deepEqual([cat.x, cat.y], [100, 100]);
  const startle = cat.startle({ rise: 12, ms: 240 });
  const jump = world.animations.at(-1);
  assert.equal(jump.target, cat.el);
  assert.equal(jump.keyframes[1].translate, "0 -12px");
  await world.pump(260);
  assert.equal(await startle, true);
  world.ctx.finish(true);
});

test("click shows the claw frames facing the point and rings it on each tap", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 100 });
  const frames = [];
  const click = cat.click({ x: 80, y: 100 }, { side: "left", taps: 2, frameMs: 90 });
  for (let step = 0; step < 8; step += 1) {
    await world.pump(45, 15);
    frames.push(spriteOf(cat));
  }
  assert.equal(await click, true);
  assert.deepEqual(new Set(frames), new Set(["leftclaw1", "leftclaw2", "awake"]));
  const chips = world.animations.filter((a) => a.target.classList.contains("intro-fx-chip"));
  assert.equal(chips.length, 16, "eight chips a tap");
  world.ctx.finish(true);
});

test("scratch marks the target's facing edge every cycle and a strike can stop it", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 100 });
  const target = world.element("div");
  target.rect = { left: 0, top: 120, width: 200, height: 100 };
  world.body.append(target);
  const strikes = [];
  const scratch = cat.scratch("bottom", {
    cycles: 3,
    target,
    frameMs: 50,
    onStrike: (n) => strikes.push(n),
  });
  await world.pump(700, 10);
  assert.equal(await scratch, true);
  assert.deepEqual(strikes, [0, 1, 2]);
  await world.pump(700, 20);
  assert.equal(world.byClass("intro-fx-claw").length, 0, "marks fade away");
  const claws = world.animations.filter((a) => a.target.classList.contains("intro-fx-claw"));
  assert.equal(claws.length, 3);
  // The cat stands above the target: marks sit inside its top edge.
  assert.ok(claws.every((a) => Number.parseFloat(a.target.style.top) < 150));
  const stopped = cat.scratch("bottom", { cycles: 3, onStrike: (n) => n < 1 });
  await world.pump(1000, 20);
  assert.equal(await stopped, false);
  world.ctx.finish(true);
});

test("scratchElement walks to the chosen side and claws toward the element", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 600, y: 300 });
  const target = world.element("div");
  target.rect = { left: 100, top: 250, width: 200, height: 100 };
  world.body.append(target);
  const seen = new Set();
  const done = cat.scratchElement(target, { side: "right", cycles: 1, frameMs: 50, gap: 14 });
  for (let step = 0; step < 70; step += 1) {
    await world.pump(50, 25);
    seen.add(spriteOf(cat));
  }
  assert.equal(await done, true);
  assert.deepEqual([cat.x, cat.y], [314, 300]);
  assert.ok(seen.has("leftclaw1") && seen.has("leftclaw2"));
  world.ctx.finish(true);
});

test("idle verbs show their frames", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 0 });
  const collect = async (promise, ms) => {
    const seen = new Set();
    for (let t = 0; t < ms; t += 50) {
      await world.pump(50, 25);
      seen.add(spriteOf(cat));
    }
    assert.equal(await promise, true);
    return seen;
  };
  assert.deepEqual(
    await collect(cat.yawn({ frameMs: 100 }), 450),
    new Set(["yawn1", "yawn2", "awake"]),
  );
  assert.deepEqual(await collect(cat.wash(), 850), new Set(["wash1", "awake"]));
  assert.deepEqual(await collect(cat.sleep({ ms: 1800 }), 1850), new Set(["sleep1", "sleep2"]));
  assert.deepEqual(
    await collect(cat.play(["scratch1", "scratch2"], { frameMs: 100, repeat: 2 }), 450),
    new Set(["scratch1", "scratch2"]),
  );
  assert.deepEqual(await collect(cat.awake(200), 250), new Set(["awake"]));
  world.ctx.finish(true);
});

test("head carry stacks items above the cat and bobs with the stride", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const low = prop(world, { x: 160, y: 220, height: 16 });
  const high = prop(world, { x: 160, y: 220, height: 10 });
  const lifted = cat.pickUp(low);
  await world.pump(120, 20);
  assert.ok(low.y < 220 && low.x < 160, "on its way up");
  await world.pump(200, 20);
  assert.equal(await lifted, true);
  assert.deepEqual([low.x, low.y], [100, 200 - 21 + 8 - 8]);
  await cat.pickUp(high, { hop: false });
  assert.deepEqual([high.x, high.y], [100, 200 - 21 + 8 - 16 + 6 - 5]);
  const walk = cat.walkTo(300, 200);
  const ys = new Set();
  for (let step = 0; step < 10; step += 1) {
    await world.pump(50, 25);
    ys.add(Math.round(low.y - cat.y));
  }
  assert.deepEqual(ys, new Set([-21, -23]), "bobs 2 px with the stride");
  await world.pump(2000, 50);
  await walk;
  assert.equal(low.x, 300);
  world.ctx.finish(true);
});

test("pickUp turns a tilted item upright from its own angle, the short way round", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  for (const [lying, path] of [
    [47, (r) => r >= 0 && r <= 47],
    [350, (r) => r >= -10 && r <= 0],
    [-200, (r) => r >= 0 && r <= 160],
  ]) {
    const item = prop(world, { x: 160, y: 220 });
    item.pose = { rotate: lying };
    const lifted = cat.pickUp(item);
    await world.pump(20, 20);
    const first = item.rotate;
    await world.pump(400, 20);
    assert.equal(await lifted, true);
    const turns = item.placed.map(([, , rotate]) => rotate);
    assert.ok(Math.abs(shortTurn(first - lying)) < 15, `${lying}: starts near its angle, ${first}`);
    assert.ok(turns.slice(0, -1).every(path), `${lying}: turns the short way, ${turns}`);
    assert.equal(shortTurn(item.rotate), 0, "upright on the head");
    cat.release(item);
  }
  // Leaning back (about -10 degrees facing right), an item lying at 175 goes
  // on past 180 rather than back through 0.
  cat.facing = "right";
  const load = prop(world, { x: 160, y: 220 });
  load.pose = { rotate: 175 };
  const shouldered = cat.pickUp(load, { carry: "back" });
  await world.pump(400, 20);
  assert.equal(await shouldered, true);
  const swing = load.placed.map(([, , rotate]) => shortTurn(rotate));
  assert.ok(
    swing.every((turn) => turn >= 170 || turn <= 0),
    `past 180: ${swing}`,
  );
  assert.ok(load.rotate < 0, "leaning back");
  cat.release(load);
  const plain = prop(world, { x: 160, y: 220 });
  const lifted = cat.pickUp(plain);
  await world.pump(400, 20);
  assert.equal(await lifted, true);
  assert.ok(
    plain.placed.every(([, , rotate]) => rotate === 0),
    "no pose counts as upright",
  );
  world.ctx.finish(true);
});

test("back carry leans back from the travel direction and sways with the stride", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const load = prop(world, { width: 30, height: 20 });
  await cat.pickUp(load, { carry: "back", hop: false });
  const walk = cat.walkTo(400, 200);
  const rotations = new Set();
  for (let step = 0; step < 10; step += 1) {
    await world.pump(100, 25);
    rotations.add(load.rotate);
  }
  assert.deepEqual(rotations, new Set([-9 - 2, -9 + 2]), "leans left, sways two degrees");
  assert.ok(load.x < cat.x, "shifted back");
  cat.stop();
  await world.pump(20);
  assert.equal(await walk, false);
  const leftward = cat.walkTo(0, 200);
  await world.pump(100, 20);
  assert.ok(load.rotate > 0, "leans the other way going left");
  cat.stop();
  await world.pump(20);
  assert.equal(await leftward, false);
  world.ctx.finish(true);
});

test("putDown arcs the item to rest, gives under its weight and raises dust", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const item = prop(world);
  await cat.pickUp(item, { hop: false });
  const setDown = cat.putDown(item, 160, 230, { duration: 300 });
  await world.pump(60, 20);
  assert.ok(item.y < 179 - 15, `rises over its start first: ${item.y}`);
  await world.pump(130, 10);
  assert.ok(item.y > 230, `gives on landing: ${item.y}`);
  await world.pump(120, 20);
  assert.equal(await setDown, true);
  assert.deepEqual([item.x, item.y, item.rotate], [160, 230, 0]);
  assert.equal(cat.carried.length, 0);
  assert.ok(world.animations.some((a) => a.target.classList.contains("intro-fx-chip")));
  assert.equal(await cat.putDown(item, 0, 0), false, "not carried any more");
  world.ctx.finish(true);
});

test("release lets go upright where the item is, and a removed cat drops its load", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const item = prop(world);
  await cat.pickUp(item, { carry: "back", hop: false });
  assert.equal(cat.release(item), true);
  assert.equal(item.rotate, 0);
  assert.equal(cat.release(item), false);
  const other = prop(world);
  await cat.pickUp(other, { hop: false });
  const at = [other.x, other.y];
  cat.remove();
  assert.deepEqual([other.x, other.y], at);
  assert.equal(other.carry, null);
  assert.equal(await cat.pickUp(item), false);
  world.ctx.finish(true);
});

test("each item has one carrying motion: the later call wins, stop() does not end it", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const item = prop(world, { x: 160, y: 220 });

  // putDown during the pickUp hop.
  const lifting = cat.pickUp(item);
  await world.pump(100, 20);
  cat.stop();
  const setDown = cat.putDown(item, 40, 260, { duration: 200 });
  await world.pump(300, 20);
  assert.equal(await lifting, false, "the hop gives way");
  assert.equal(await setDown, true);
  assert.deepEqual([item.x, item.y], [40, 260]);
  assert.equal(cat.carried.length, 0);

  // pickUp while a putDown is still in the air.
  await cat.pickUp(item, { hop: false });
  const dropping = cat.putDown(item, 200, 260, { duration: 300 });
  await world.pump(100, 20);
  const chips = () => world.animations.filter((a) => a.target.classList.contains("intro-fx-chip"));
  const dust = chips().length;
  const again = cat.pickUp(item, { hop: false });
  await world.pump(400, 20);
  assert.equal(await dropping, false, "the arc gives way");
  assert.equal(await again, true);
  assert.ok(cat.carried.length === 1 && cat.carried[0] === item);
  assert.equal(chips().length, dust, "no landing dust");
  assert.deepEqual([item.x, item.y], [100, 200 - 21 + 8 - 8]);

  // release during a pickUp hop, and stop() leaves a hop running.
  cat.release(item);
  const hop = cat.pickUp(item);
  await world.pump(60, 20);
  cat.stop();
  await world.pump(300, 20);
  assert.equal(await hop, true, "stop() does not end carrying");
  const rehop = cat.pickUp(item);
  await world.pump(60, 20);
  assert.equal(cat.release(item), true);
  await world.pump(300, 20);
  assert.equal(await rehop, false);
  assert.equal(cat.carried.length, 0);
  assert.equal(item.carry, null);

  // Across cats: another cat taking the item takes it off the first.
  const other = world.ctx.guest({ x: 400, y: 200 });
  await cat.pickUp(item, { hop: false });
  await other.pickUp(item, { hop: false });
  assert.equal(cat.carried.length, 0);
  assert.ok(other.carried.length === 1 && other.carried[0] === item);
  assert.equal(cat.release(item), false);
  assert.equal(await cat.putDown(item, 0, 0), false);
  world.ctx.finish(true);
});

test("a fade or a jump that loses the cat ends its own animation", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 100, y: 200 });
  const fade = cat.fadeOut(1000);
  const fading = world.animations.at(-1);
  await world.pump(200);
  const walk = cat.walkTo(200, 200);
  await world.pump(20);
  assert.equal(await fade, false);
  assert.equal(fading.playState, "idle", "the guest is visible again");
  assert.equal(world.byClass("intro-guest").length, 1, "and still on the page");
  cat.startle({ ms: 400 });
  const jump = world.animations.at(-1);
  await world.pump(100);
  cat.stop();
  await world.pump(20);
  assert.equal(jump.playState, "idle", "the jump ends with the verb");
  assert.equal(await walk, false, "the walk gave way to the startle");
  world.ctx.finish(true);
});

test("a guest exits off its edge and is removed; fadeOut removes it in place", async () => {
  const world = createSceneWorld({ width: 400, height: 300 });
  const cat = world.ctx.guest({ x: 350, y: 100 });
  const exit = cat.exit("right");
  await world.pump(1500, 50);
  assert.equal(await exit, true);
  assert.equal(cat.x, 442);
  assert.equal(world.byClass("intro-guest").length, 0);
  const other = world.ctx.guest({ x: 50, y: 50 });
  const fade = other.fadeOut(200);
  await world.pump(250);
  assert.equal(await fade, true);
  assert.equal(world.byClass("intro-neko-actor").length, 0);
  world.ctx.finish(true);
});

test("the calm form arrives without the run and lays a settled trail", async () => {
  const world = createSceneWorld({ reduced: true });
  const cat = world.ctx.guest({ x: 0, y: 300 });
  assert.equal(await cat.walkTo(90, 300), true);
  assert.equal(cat.x, 90);
  assert.equal(spriteOf(cat), "awake");
  const trail = prints(world);
  assert.equal(trail.length, 6);
  assert.ok(
    trail.every((print) => print.style.animation === "none" && print.style.opacity === "0.3"),
  );
  assert.equal(await cat.hopTo(0, 0), true);
  assert.deepEqual([cat.x, cat.y], [0, 0]);
  const before = world.animations.length;
  const startle = cat.startle();
  assert.equal(world.animations.length, before, "no jump");
  await world.pump(300);
  assert.equal(await startle, true);
  const chase = cat.chase({ x: 100, y: 0 }, { catchDistance: 10 });
  await world.pump(20);
  assert.equal(await chase, "caught");
  assert.equal(cat.x, 90);
  const item = prop(world);
  await cat.pickUp(item);
  assert.equal(await cat.putDown(item, 50, 60), true);
  assert.deepEqual([item.x, item.y], [50, 60]);
  assert.equal(world.byClass("intro-fx-chip").length, 0, "no dust");
  const exit = cat.exit("left");
  await world.pump(300);
  assert.equal(await exit, true, "fades where it stands");
  assert.equal(cat.x, 90);
  world.ctx.finish(true);
});

test("production direction thresholds and diagonal stride are shared", async () => {
  const world = createSceneWorld();
  const direction = world.window.IntroActor.directionFor;
  assert.equal(direction(100, 50), "right", "26.6 degrees is horizontal in production");
  assert.equal(direction(50, 100), "down");
  assert.equal(direction(-100, -60), "upleft");
  assert.equal(direction(0, 0), "down");
  const cat = world.ctx.guest({ x: 0, y: 0 });
  const target = { x: 200, y: 200 };
  const chase = cat.chase(target, { maxMs: 1000 });
  await world.pump(100, 10);
  assert.ok(Math.abs(Math.hypot(cat.x, cat.y) - 10) < 1e-9);
  assert.equal(cat.facing, "downright");
  const held = [cat.x, cat.y, cat.sprite, cat.facing];
  target.x = -200;
  target.y = 0;
  await world.pump(90, 10);
  assert.deepEqual([cat.x, cat.y, cat.sprite, cat.facing], held);
  await world.pump(10, 10);
  assert.equal(cat.facing, "left");
  cat.stop();
  await world.pump(1, 1);
  assert.equal(await chase, "interrupted");
  world.ctx.finish(true);
});

test("real production footprint geometry is identical in animated and reduced walks", async () => {
  const trails = [];
  for (const reduced of [false, true]) {
    const world = createSceneWorld({ reduced });
    const cat = world.window.IntroActor.createActor(
      {
        frames: world.ctx.frames,
        reduced,
        sprites: world.window.homeNeko.NEKO_SPRITES,
        footprintPair: desktopNeko.getFootprintPair,
        print: (element) => world.body.append(element),
      },
      { image: world.element("img"), x: 0, y: 300, footprints: { scale: 3 } },
    );
    const walk = cat.walkTo(90, 300);
    await world.pump(1000, 100);
    assert.equal(await walk, true);
    trails.push(
      prints(world).map((print) => [print.style.left, print.style.top, print.style.width]),
    );
    world.ctx.finish(true);
  }
  assert.deepEqual(trails[0], trails[1]);
  assert.deepEqual(trails[0].slice(0, 2), [
    ["5px", "307px", undefined],
    ["15px", "295px", undefined],
  ]);
});

test("polling stays responsive between gait ticks and explicit speed changes tick distance", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 0 }, { footprints: false });
  let ended = false;
  const walk = cat.walkTo(500, 0, { until: () => ended });
  await world.pump(20, 10);
  ended = true;
  await world.pump(10, 10);
  assert.equal(await walk, false);
  assert.equal(cat.x, 0);
  const timeout = cat.chase({ x: 500, y: 0 }, { maxMs: 40 });
  await world.pump(40, 10);
  assert.equal(await timeout, "timeout");
  assert.equal(cat.x, 0);
  const fast = cat.walkTo(100, 0, { speed: 500 });
  await world.pump(100, 10);
  assert.equal(cat.x, 50);
  await world.pump(50, 10);
  assert.equal(cat.x, 50);
  await world.pump(50, 10);
  assert.equal(await fast, true);
  assert.equal(cat.x, 100);
  assert.equal(prints(world).length, 0);
  world.ctx.finish(true);
});

test("walking and chasing keep the same trail across waypoints and verb changes", async () => {
  const world = createSceneWorld();
  const cat = world.ctx.guest({ x: 0, y: 20 });
  const walk = cat.walkTo(20, 20);
  await world.pump(200, 100);
  assert.equal(await walk, true);
  assert.deepEqual(
    world.footprintCalls.map((pair) => pair.x),
    [10],
  );
  const chase = cat.chase({ x: 50, y: 20 }, { catchDistance: 0 });
  await world.pump(400, 100);
  assert.equal(await chase, "caught");
  assert.deepEqual(
    world.footprintCalls.map((pair) => pair.x),
    [10, 40],
  );
  world.ctx.finish(true);
});
