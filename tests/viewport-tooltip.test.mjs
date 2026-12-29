import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readHomeScript } from "./helpers/home-scripts.mjs";

const source = await readHomeScript("util");

function harness() {
  let resize;
  let observed;
  let reads = 0;
  const writes = [];
  const window = {
    innerWidth: 400,
    innerHeight: 300,
    RohinMotionPreference: { query: {} },
    addEventListener: (type, handler) => {
      resize = handler;
    },
  };
  const context = vm.createContext({
    window,
    ResizeObserver: class {
      constructor(callback) {
        observed = callback;
      }
      observe() {}
    },
  });
  vm.runInContext(source, context);
  const dimensions = { width: 100, height: 25 };
  let visible = true;
  const tooltip = {
    textContent: "Notes",
    classList: { contains: () => visible },
    style: new Proxy(
      {},
      {
        set(target, name, value) {
          writes.push([name, value]);
          target[name] = value;
          return true;
        },
      },
    ),
    getBoundingClientRect() {
      reads += 1;
      return dimensions;
    },
  };
  const position = window.homeUtil.createViewportTooltipPositioner(tooltip);
  return {
    window,
    tooltip,
    dimensions,
    position,
    writes,
    reads: () => reads,
    resize: () => resize(),
    show: (value) => {
      visible = value;
    },
    observe: (width, height) =>
      observed([{ borderBoxSize: [{ inlineSize: width, blockSize: height }] }]),
  };
}

test("tooltip reads precede final writes and steady pointer moves reuse dimensions", () => {
  const h = harness();
  h.position({ clientX: 390, clientY: 295 });
  assert.equal(h.reads(), 1);
  assert.deepEqual(h.writes, [["transform", "translate(296px, 271px)"]]);
  h.observe(100, 25);
  assert.equal(h.reads(), 1, "The initial resize notification matches the measurement.");
  h.writes.length = 0;
  h.position({ clientX: 30, clientY: 40 });
  assert.equal(h.reads(), 1);
  assert.deepEqual(h.writes, [["transform", "translate(42px, 52px)"]]);
  h.writes.length = 0;
  h.position({ clientX: 30, clientY: 40 });
  assert.deepEqual(h.writes, []);
  h.position({ clientX: -50, clientY: -50 });
  assert.equal(h.tooltip.style.transform, "translate(4px, 4px)");
});

test("tooltip invalidates for text, viewport and font/style dimensions", () => {
  const h = harness();
  h.resize(); // No pointer has been supplied yet.
  h.position({ clientX: 390, clientY: 295 });
  h.tooltip.textContent = "A longer bottom card name";
  h.dimensions.width = 160;
  h.position({ clientX: 390, clientY: 295 });
  assert.equal(h.reads(), 2);
  assert.equal(h.tooltip.style.transform, "translate(236px, 271px)");
  h.window.innerWidth = 300;
  h.resize();
  assert.equal(h.tooltip.style.transform, "translate(136px, 271px)");
  h.dimensions.height = 50;
  h.observe(160, 50);
  assert.equal(h.tooltip.style.transform, "translate(136px, 246px)");
  h.show(false);
  const reads = h.reads();
  h.observe(0, 0);
  h.resize();
  assert.equal(h.reads(), reads, "Hidden tooltips do not measure.");
  h.show(true);
  h.window.innerHeight = 200;
  h.position({ clientX: 280, clientY: 190 });
  assert.equal(h.tooltip.style.transform, "translate(136px, 146px)");
});
