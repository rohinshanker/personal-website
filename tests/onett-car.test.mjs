import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { onettBreaks } from "./helpers/onett-mutations.mjs";

const readHomeScript = (file) =>
  readFile(new URL(`../scripts/home/${file}.js`, import.meta.url), "utf8");
const fault = onettBreaks[process.env.ONETT_BREAK];
if (process.env.ONETT_BREAK && !fault)
  throw new Error(`Unknown ONETT_BREAK: ${process.env.ONETT_BREAK}`);
// Applies the selected fault when it targets this script; a stale marker fails loudly.
const readFaulted = async (file) => {
  const source = await readHomeScript(file);
  if (fault?.[0] !== file) return source;
  const parts = source.split(fault[1]);
  assert.equal(parts.length, 2, "fault marker must occur exactly once");
  return parts.join(fault[2]);
};

const window = {};
vm.runInNewContext(await readFaulted("events/onett-car"), { window });
const car = window.homeEventOnettCar;
test("every regression fault changes a marker that occurs exactly once", async () => {
  for (const [name, [file, marker, replacement]] of Object.entries(onettBreaks)) {
    const source = await readHomeScript(file);
    assert.equal(source.split(marker).length, 2, `${name}: marker occurrences`);
    assert.notEqual(replacement, marker, `${name}: replacement`);
  }
});
test("integer van scale reaches exposed rows within the phone cap", () => {
  for (const [road, row, width, expected] of [
    [744, 700, 1280, 2],
    [744, 570, 1280, 3],
    [744, 0, 375, 2],
    [744, 0, 599, 2],
    [744, 0, 600, 3],
  ])
    assert.equal(car.vanScale(road, row, width), expected);
});
test("warning placement mirrors and leaves the outer arrow eight pixels from entry", () => {
  for (const viewportWidth of [375, 768, 1280, 1440]) {
    const left = car.markerBox({ viewportWidth, side: "left", roof: 600, scale: 2 });
    const right = car.markerBox({ viewportWidth, side: "right", roof: 600, scale: 2 });
    assert.ok(Math.abs(left.left + right.left + left.width - viewportWidth) <= 1);
    assert.ok(left.width >= 72 && left.width <= 132);
    assert.ok(Math.abs(left.left - (left.width * 83) / 104 - 8) <= 0.5);
  }
  assert.equal(car.WARNING_FRAMES, 199);
  assert.equal(car.WARNING_MS, (199 * 1000) / 59.94);
  assert.equal(car.ENGINE_PEAK, 0.495);
  const runs = [];
  const onsets = [];
  let lastVisible = false;
  for (let frame = 0; frame < car.WARNING_FRAMES; frame++) {
    const pose = car.arrowFrame(frame);
    const last = runs.at(-1);
    if (last && last.visible === pose.visible) last.count++;
    else runs.push({ visible: pose.visible, count: 1 });
    if (pose.visible && !lastVisible) onsets.push(frame * car.FRAME_MS);
    lastVisible = pose.visible;
  }
  assert.deepEqual(
    JSON.parse(JSON.stringify(runs)),
    [12, 11, 13, 11, 12, 11, 12, 11, 13, 11, 12, 11, 12, 11, 13, 11, 12].map((count, i) => ({
      count,
      visible: i % 2 === 0,
    })),
  );
  for (const onset of onsets)
    assert.ok(onsets.filter((time) => time >= onset && time < onset + 1000).length <= 3);
  const gate = car.createArrowLimiter();
  assert.equal(gate({ visible: true, step: 0 }, 0), true);
  assert.equal(gate({ visible: true, step: 1 }, 400), true);
  assert.equal(gate({ visible: true, step: 2 }, 800), true);
  assert.equal(gate({ visible: true, step: 0 }, 900), false);
  assert.equal(gate({ visible: true, step: 0 }, 1001), true);
  assert.equal(gate({ visible: false, step: 0 }, 1010), false);
});
test("hit plan reserves taskbar places, fills shortages and follows travel direction", () => {
  const node = (left) => ({ getBoundingClientRect: () => ({ left }) });
  const icons = [0, 20, 40, 60, 80, 100, 120].map(node),
    buttons = [10, 30, 50].map(node),
    kit = { random: () => 0 };
  for (const direction of [-1, 1]) {
    const hits = car.chooseHits(kit, icons, buttons, direction);
    assert.equal(hits.length, 6);
    assert.equal(hits.filter((n) => buttons.includes(n)).length, 2);
    for (let i = 1; i < hits.length; i++)
      assert.ok(
        direction *
          (hits[i].getBoundingClientRect().left - hits[i - 1].getBoundingClientRect().left) >=
          0,
      );
  }
  assert.equal(car.chooseHits(kit, [], buttons, 1).length, 3);
  assert.equal(car.chooseHits(kit, [], [], 1).length, 0);
});

test("car claw poses face the repair surface while ties face vertically", async () => {
  const window = {};
  vm.runInNewContext(
    await readFile(new URL("../scripts/home/events/carrying-crew.js", import.meta.url), "utf8"),
    { window },
  );
  const { clawSideFor } = window.homeEventCarryingCrew;
  for (const [dx, dy, side] of [
    [20, 1, "right"],
    [-20, 1, "left"],
    [1, 20, "bottom"],
    [1, -20, "top"],
    [1, 1, "bottom"],
    [0, 0, "top"],
  ])
    assert.equal(clawSideFor(dx, dy), side);
});

test("engine delay puts its peak at the pass midpoint", () => {
  for (const width of [375, 768, 1280, 1440])
    for (const vanWidth of [280, 420]) {
      const delay = car.engineDelayFor({ viewportWidth: width, vanWidth });
      assert.ok(
        Math.abs(delay + car.ENGINE_PEAK * 1000 - (car.WARNING_MS + 250 + (width + vanWidth) / 4)) <
          1e-9,
      );
    }
  assert.equal(
    car.engineDelayFor({ viewportWidth: 375, vanWidth: 280 }, true),
    car.WARNING_MS + 250 - 495,
  );
});

test("game hosts include idle desktop games and interactive event hosts", () => {
  for (const app of ["minesweeper", "solitaire", "sudoku", "snake"])
    assert.equal(car.hostsGame({ dataset: { appWindow: app } }), true);
  assert.equal(car.hostsGame({ dataset: {}, id: "fate-window" }), true);
  assert.equal(car.hostsGame({ dataset: { appWindow: "about" } }), false);
  assert.equal(
    car.describeHit({
      classList: { contains: () => true },
      dataset: {},
      getAttribute: () => "GitHub",
      textContent: "",
    }),
    "icon:GitHub",
  );
});

test("run cancellation and background failures carry the event's label", async () => {
  for (const car of [false, true]) {
    const errors = [];
    const target = { addEventListener() {}, removeEventListener() {} };
    const window = {
      ...target,
      homeEventPrompts: {},
      RohinMotionPreference: { query: { matches: false } },
    };
    vm.runInNewContext(await readFaulted("events/event-run"), {
      window,
      document: {
        ...target,
        body: { append() {} },
        createElement: () => ({
          style: { setProperty() {} },
          setAttribute() {},
          remove() {},
        }),
      },
      performance: { now: () => 0 },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame() {},
      console: { error: (...args) => errors.push(args[0]) },
    });
    const label = car ? "Onett car" : "Earthquake";
    const kit = window.homeEventRun.createRun({ car });
    const frame = kit.frames(() => true);
    let rejectAnimation;
    const animation = kit.animate(
      {
        animate: () => ({
          finished: new Promise((_resolve, reject) => {
            rejectAnimation = reject;
          }),
          cancel: () => rejectAnimation(new Error("cancelled")),
        }),
      },
      [],
      {},
    );
    kit.stop();
    await assert.rejects(frame, { message: `${label} stopped` });
    await assert.rejects(animation, { message: `${label} stopped` });
    await assert.rejects(kit.animate({}, [], {}), { message: `${label} stopped` });
    const failing = window.homeEventRun.createRun({ car });
    failing.spawn(() => {
      throw new Error("fault");
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(errors, [`[Rohin OS] ${label} background work failed`]);
  }
});
