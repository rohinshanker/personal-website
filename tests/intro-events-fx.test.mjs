import assert from "node:assert/strict";
import test from "node:test";
import { createWorld } from "./helpers/intro-kit-world.mjs";

function fxWorld({ reduced = false } = {}) {
  const world = createWorld({ reduced, scripts: ["fx"] });
  const owned = [];
  const fx = world.window.IntroFx.createFx({
    add: (element) => {
      world.body.append(element);
      return element;
    },
    own: (animation) => {
      owned.push(animation);
      return animation;
    },
    reduced,
    random: () => 0.5,
  });
  return { ...world, fx, owned };
}

const rect = { left: 100, top: 200, width: 300, height: 120, right: 400, bottom: 320 };

test("claw marks sit inside the scratched edge, draw in steps and leave", async () => {
  const world = fxWorld();
  // Whole-pixel placement of a 45 px mark: its centre is within half a pixel.
  const centre = (mark) => [
    Math.floor(Number.parseFloat(mark.style.left) + 22.5),
    Math.floor(Number.parseFloat(mark.style.top) + 22.5),
  ];
  const top = world.fx.clawMarks(rect, "top");
  assert.deepEqual(centre(top), [250, 226]);
  assert.deepEqual(centre(world.fx.clawMarks(rect, "right")), [374, 260]);
  assert.deepEqual(centre(world.fx.clawMarks(rect, "bottom")), [250, 294]);
  const left = world.fx.clawMarks(rect, "left");
  assert.deepEqual(centre(left), [126, 260]);
  assert.equal(left.style.scale, "-1 1", "mirrored when raked from the left");
  assert.equal(top.style.width, "45px");
  assert.equal(top.getAttribute("aria-hidden"), "true");
  assert.equal(top.style.pointerEvents, "none");
  const animation = world.owned[0];
  assert.equal(animation.keyframes[0].clipPath, "inset(0 0 100% 0)");
  // The cameo's eight 80 ms steps: drawn in two, held to the sixth, two fading.
  assert.equal(animation.options.duration, 640);
  assert.deepEqual(stepTimes(animation), [0, 160, 480, 560]);
  assert.equal(animation.keyframes[0].easing, "steps(2, end)");
  await world.pump(700);
  assert.equal(world.byClass("intro-fx-claw").length, 0);
});

// Where each keyframe but the last falls, in ms.
const stepTimes = (animation) =>
  Array.from(animation.keyframes.slice(0, -1), (frame) =>
    Math.round((frame.offset ?? 0) * animation.options.duration),
  );

test("claw marks with a hold stay drawn that much longer, then fade the same way", async () => {
  const world = fxWorld();
  world.fx.clawMarks(rect, "top", { hold: 3000 });
  const [animation] = world.owned;
  assert.equal(animation.options.duration, 3640);
  assert.deepEqual(stepTimes(animation), [0, 160, 3480, 3560]);
  await world.pump(3000);
  assert.equal(world.byClass("intro-fx-claw").length, 1);
  await world.pump(700);
  assert.equal(world.byClass("intro-fx-claw").length, 0);
});

test("calm claw marks appear already drawn and hold before they go", () => {
  const world = fxWorld({ reduced: true });
  world.fx.clawMarks(rect, "top");
  const [animation] = world.owned;
  assert.ok(animation.keyframes.every((frame) => !("clipPath" in frame)));
  assert.equal(animation.keyframes[0].opacity, 1);
});

test("dust and the tap ring throw stepped chips, and none in the calm form", async () => {
  const world = fxWorld();
  world.fx.dust(50, 60, { count: 5, colors: ["#123456"] });
  world.fx.tapRing({ x: 10, y: 10 });
  const chips = world.byClass("intro-fx-chip");
  assert.equal(chips.length, 13);
  assert.ok(chips.slice(0, 5).every((chip) => chip.style.background === "#123456"));
  assert.ok(world.owned.every((a) => /^steps\(/.test(a.options.easing)));
  await world.pump(600);
  assert.equal(world.byClass("intro-fx-chip").length, 0);
  const calm = fxWorld({ reduced: true });
  calm.fx.dust(50, 60);
  calm.fx.tapRing({ x: 10, y: 10 });
  assert.equal(calm.byClass("intro-fx-chip").length, 0);
});

test("a struck element jolts on top of its own transform", () => {
  const world = fxWorld();
  const win = world.element("div");
  world.body.append(win);
  const jolt = world.fx.hit(win);
  assert.equal(jolt.options.composite, "add");
  assert.equal(jolt.keyframes.length, 5);
  assert.equal(world.fx.hit(world.element("div")), null, "not on a detached element");
  assert.equal(fxWorld({ reduced: true }).fx.hit(win), null);
});

// A page with the ground layers a shake moves and a game window it must not.
function groundWorld() {
  const world = fxWorld();
  const part = (className, parent = world.body) => {
    const node = world.element("div");
    node.className = className;
    parent.append(node);
    return node;
  };
  world.body.style.backgroundImage = 'url("wallpaper.png")';
  world.body.style.backgroundSize = "cover";
  const desktop = part("desktop");
  const icon = part("desktop-icon", desktop);
  const resident = part("desktop-neko-cat");
  const actor = part("intro-neko-actor");
  const borrowed = part("desktop-neko-cat", actor);
  const print = part("desktop-neko-footprint");
  const stack = part("window-stack");
  const game = part("window", stack);
  return { ...world, desktop, icon, resident, actor, borrowed, print, stack, game };
}

const shaken = (world, from = 0) => world.animations.slice(from).map((a) => a.target);

test("shake moves the ground and its cats, never the body or a window", () => {
  const world = groundWorld();
  const shake = world.fx.shake({ amplitude: 40, duration: 2000 });
  const ground = world.body.children[0];
  assert.equal(shake.target, ground, "returns the wallpaper's animation");
  assert.ok(ground.classList.contains("intro-fx-ground"));
  assert.equal(ground.style.backgroundImage, 'url("wallpaper.png")');
  assert.equal(ground.style.zIndex, "0", "behind the desktop layer");
  assert.equal(ground.style.pointerEvents, "none");
  const targets = shaken(world);
  assert.deepEqual(
    Array.from(targets, (target) => target.className),
    [
      "intro-fx-ground",
      "desktop",
      "desktop-neko-cat",
      "intro-neko-actor",
      "desktop-neko-footprint",
    ],
  );
  for (const still of [world.body, world.icon, world.borrowed, world.stack, world.game]) {
    assert.ok(!targets.includes(still), `${still.className || "body"} is not moved on its own`);
  }
  // Capped, decaying in hard steps, on top of whatever each part already has.
  assert.equal(shake.options.duration, 400);
  assert.equal(shake.options.composite, "add");
  assert.deepEqual(
    Array.from(shake.keyframes, (frame) => frame.translate),
    [
      "0 0",
      "6px -3px",
      "-4px -2px",
      "4px -2px",
      "-3px -1px",
      "2px -1px",
      "-1px -1px",
      "1px 0px",
      "0px 0px",
    ],
  );
  assert.ok(shake.keyframes.every((frame) => frame.easing === "step-end"));
  assert.equal(fxWorld({ reduced: true }).fx.shake(), null, "none in the calm form");
});

test("a new shake from any module replaces the running one", async () => {
  const world = groundWorld();
  const first = world.fx.shake({ amplitude: 6, duration: 400 });
  const firstAll = world.animations.slice();
  await world.pump(100);
  const other = world.window.IntroFx.createFx({
    add: (element) => {
      world.body.append(element);
      return element;
    },
    own: (animation) => animation,
    reduced: false,
  });
  const count = world.animations.length;
  const second = other.shake({ amplitude: 6, duration: 400 });
  assert.ok(
    firstAll.every((a) => a.playState === "idle"),
    "the first stops at once",
  );
  assert.equal(first.playState, "idle");
  await world.pump(0);
  assert.equal(world.byClass("intro-fx-ground").length, 1, "one wallpaper copy");
  assert.equal(shaken(world, count).length, 5);
  await world.pump(450);
  assert.equal(second.playState, "finished");
  assert.equal(world.byClass("intro-fx-ground").length, 0, "the copy goes when it settles");
  // A shake after a settled one starts as normal.
  assert.ok(world.fx.shake());
});

test("flashes keep 350 ms apart page-wide, a low white peak, and none in the calm form", async () => {
  const world = fxWorld();
  const first = world.fx.flash({ peak: 0.9, duration: 1000 });
  assert.ok(first);
  assert.equal(first.keyframes[1].opacity, 0.35, "peak capped");
  assert.equal(first.options.duration, 400, "length capped");
  assert.equal(first.target.style.background, "#ffffff");
  // A second module on the same page is held to the same gap.
  const other = world.window.IntroFx.createFx({
    add: (element) => element,
    own: (animation) => animation,
    reduced: false,
  });
  assert.equal(other.flash(), null, "while the first is lit");
  await world.pump(400);
  await world.flush();
  assert.equal(world.fx.flash({ duration: 100 }) !== null, true, "after 350 ms and unlit");
  await world.pump(120);
  await world.flush();
  assert.equal(world.fx.flash(), null, "less than 350 ms after the last one started");
  await world.pump(300);
  await world.flush();
  assert.notEqual(world.fx.flash(), null);
  assert.equal(fxWorld({ reduced: true }).fx.flash(), null);
});
