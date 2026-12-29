import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readHomeScript } from "./helpers/home-scripts.mjs";

// Execute the production scheduler with a clock that can hold paints while
// timers fire, matching a background tab without depending on wall-clock time.
const loadScheduler = async () => {
  const source = await readHomeScript("neko");
  const extract = (start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from);
    return source.slice(from, to);
  };
  let now = 0;
  let nextId = 0;
  const frames = new Map();
  const timers = new Map();
  const steps = [];
  const context = vm.createContext({
    performance: { now: () => now },
    window: {
      requestAnimationFrame: (callback) => {
        const id = nextId++;
        frames.set(id, callback);
        return id;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
      setTimeout: (callback, delay) => {
        const id = nextId++;
        timers.set(id, { callback, due: now + delay });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
    },
    stepNekoTowardMouse: (timestamp) => steps.push(["chasing", timestamp]),
    stepNekoTowardBed: () => steps.push(["returning", now]),
  });
  vm.runInContext(
    `
    const NEKO_FRAME_INTERVAL_MS = 100;
    let nekoState = "chasing";
    let nekoAnimationFrameId = null;
    let nekoAnimationTimerId = null;
    let nekoLastFrameTimestamp = 0;
    ${extract("const cancelNekoAnimationFrame =", "const clearNekoIdleAction =")}
    ${extract("const animateNeko =", "const startNekoChasing =")}
    globalThis.scheduler = {
      start: ensureNekoAnimationFrame,
      stop: cancelNekoAnimationFrame,
      state: (value) => { nekoState = value; },
      finishOnStep: () => { stepNekoTowardBed = () => { nekoState = "sleeping"; }; },
    };
  `,
    context,
  );
  return {
    ...context.scheduler,
    frames,
    timers,
    steps,
    paint(timestamp) {
      now = timestamp;
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => {
        callback(now);
      });
    },
    time(timestamp) {
      now = timestamp;
      const pending = [...timers.entries()].filter(([, timer]) => timer.due <= now);
      pending.forEach(([id, timer]) => {
        timers.delete(id);
        timer.callback();
      });
    },
  };
};

test("roaming waits between paints and preserves the 100ms single-step gait", async () => {
  const clock = await loadScheduler();
  clock.start();
  clock.start();
  assert.equal(clock.frames.size, 1);
  clock.paint(16);
  assert.equal(clock.steps.length, 0);
  assert.equal(clock.frames.size, 0);
  clock.start();
  assert.equal(clock.timers.size, 1);
  clock.time(115);
  assert.equal(clock.frames.size, 0);
  clock.time(116);
  assert.equal(clock.frames.size, 1);
  clock.start();
  assert.equal(clock.frames.size, 1);
  clock.paint(128);
  assert.deepEqual(clock.steps, [["chasing", 128]]);
  clock.time(228);
  clock.state("returning");
  clock.paint(240);
  assert.deepEqual(clock.steps, [
    ["chasing", 128],
    ["returning", 240],
  ]);
});

test("background timers wait for paint and resume without catch-up steps", async () => {
  const clock = await loadScheduler();
  clock.start();
  clock.paint(16);
  clock.time(30_000);
  assert.equal(clock.steps.length, 0);
  assert.equal(clock.frames.size, 1);
  assert.equal(clock.timers.size, 0);
  clock.paint(60_000);
  assert.deepEqual(clock.steps, [["chasing", 60_000]]);
  clock.time(60_099);
  assert.equal(clock.frames.size, 0);
  clock.time(60_100);
  clock.paint(60_112);
  assert.equal(clock.steps.length, 2);
});

test("cleanup cancels both scheduling phases, including a zero frame handle", async () => {
  const clock = await loadScheduler();
  clock.start();
  clock.stop();
  assert.equal(clock.frames.size, 0);
  clock.start();
  clock.paint(16);
  clock.stop();
  clock.time(116);
  assert.equal(clock.frames.size, 0);
  assert.equal(clock.timers.size, 0);
  clock.start();
  clock.paint(128);
  clock.time(228);
  clock.stop();
  clock.paint(240);
  assert.equal(clock.steps.length, 0);
  clock.stop();
});

test("inactive states stop before or after a gait step", async () => {
  const clock = await loadScheduler();
  clock.start();
  clock.state("fetching");
  clock.paint(16);
  assert.equal(clock.timers.size, 0);
  clock.state("chasing");
  clock.start();
  clock.paint(32);
  clock.time(132);
  clock.state("sleeping");
  clock.paint(144);
  assert.equal(clock.steps.length, 0);
  assert.equal(clock.timers.size, 0);
});

test("early paints retain the gate and arriving at bed leaves no scheduled work", async () => {
  const clock = await loadScheduler();
  clock.start();
  clock.paint(16);
  clock.time(116);
  clock.paint(115);
  assert.equal(clock.steps.length, 0);
  clock.time(116);
  clock.paint(128);
  assert.equal(clock.steps.length, 1);
  clock.state("returning");
  clock.finishOnStep();
  clock.time(228);
  clock.paint(240);
  assert.equal(clock.frames.size, 0);
  assert.equal(clock.timers.size, 0);
});
