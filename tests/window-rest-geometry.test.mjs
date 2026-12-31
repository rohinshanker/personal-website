import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readHomeScript } from "./helpers/home-scripts.mjs";
import { plain, sourceBetween } from "./helpers/source-runtime.mjs";

const REST = Object.freeze({ left: 100, top: 50, width: 400, height: 200 });
const TITLE_BAR = Object.freeze({ left: 103, top: 53, width: 394, height: 20 });
const TITLE_BAR_GEOMETRY = Object.freeze({ height: 20, offsetX: 3, offsetY: 3, width: 394 });

/** A rectangle as the browser reports it once its window is scaled about its centre. */
const scaled = (rect, scaleX, scaleY) => {
  const centreX = REST.left + REST.width / 2;
  const centreY = REST.top + REST.height / 2;
  return {
    left: centreX + (rect.left - centreX) * scaleX,
    top: centreY + (rect.top - centreY) * scaleY,
    width: rect.width * scaleX,
    height: rect.height * scaleY,
  };
};

/** Runs the window manager's measuring functions against one stand-in window. */
const measure = async ({ scale, scaleX = 1, scaleY = 1, titleBar = true }) => {
  const context = vm.createContext({
    computedScale: scale,
    outline: scaled(REST, scaleX, scaleY),
    titleBar: titleBar ? scaled(TITLE_BAR, scaleX, scaleY) : null,
  });
  vm.runInContext(
    [
      "const getComputedStyle = () => ({ scale: computedScale });",
      "const win = {",
      "  getBoundingClientRect: () => outline,",
      "  querySelector: () => titleBar && { getBoundingClientRect: () => titleBar },",
      "};",
      sourceBetween(
        await readHomeScript("windows"),
        "const readWindowScale =",
        "\n\n// Use the same reachable title-bar limits",
      ),
      "globalThis.measured = {",
      "  scale: readWindowScale(win),",
      "  rest: readWindowRestRect(win),",
      "  geometry: readWindowTitleBarClampGeometry(win),",
      "  withoutWindow: readWindowTitleBarClampGeometry(null),",
      "};",
    ].join("\n"),
    context,
  );
  return plain(context.measured);
};

const assertClose = (actual, expected) => {
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
  for (const [key, value] of Object.entries(expected)) {
    assert.ok(Math.abs(actual[key] - value) < 1e-9, `${key}: ${actual[key]} is not ${value}`);
  }
};

test("a window at rest is measured as the browser reports it", async () => {
  const measured = await measure({ scale: "none" });

  assert.deepEqual(measured.scale, { scaleX: 1, scaleY: 1 });
  assert.deepEqual(measured.rest, REST);
  assert.deepEqual(measured.geometry, TITLE_BAR_GEOMETRY);
});

test("one scale number applies to both axes", async () => {
  const finished = await measure({ scale: "1" });
  const halved = await measure({ scale: "0.5", scaleX: 0.5, scaleY: 0.5 });

  assert.deepEqual(finished.scale, { scaleX: 1, scaleY: 1 });
  assert.deepEqual(finished.rest, REST);
  assert.deepEqual(halved.scale, { scaleX: 0.5, scaleY: 0.5 });
  assert.deepEqual(halved.rest, REST);
  assert.deepEqual(halved.geometry, TITLE_BAR_GEOMETRY);
});

for (const [stage, scaleX, scaleY] of [
  ["its first opening frame", 0.04, 0.02],
  ["its flat opening frame", 1, 0.04],
  ["its opening overshoot", 1.03, 1.02],
]) {
  test(`a window at ${stage} is measured where it will rest`, async () => {
    const measured = await measure({ scale: `${scaleX} ${scaleY}`, scaleX, scaleY });

    assert.deepEqual(measured.scale, { scaleX, scaleY });
    assertClose(measured.rest, REST);
    assertClose(measured.geometry, TITLE_BAR_GEOMETRY);
  });
}

test("a window without a title bar, or no window, has no title-bar geometry", async () => {
  const measured = await measure({ scale: "none", titleBar: false });

  assert.equal(measured.geometry, null);
  assert.equal(measured.withoutWindow, null);
});
