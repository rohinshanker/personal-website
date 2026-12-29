import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const pointerSource = await readFile(
  new URL("../scripts/home/core/pointer-cursor.js", import.meta.url),
  "utf8",
);

test("window capture has its own guard and does not consume another held item's cursor", () => {
  const classes = new Set();
  const document = {
    body: {
      classList: {
        toggle(name, active) {
          if (active) classes.add(name);
          else classes.delete(name);
        },
      },
    },
  };
  const window = {};
  vm.runInNewContext(pointerSource, { document, window });
  const set = window.homePointerCursor.setPointerHeldItemCursor;
  set(null, true);
  assert.equal(classes.size, 0);
  set("window-drag", true);
  assert.deepEqual([...classes], ["is-dragging-window"]);
  set("card", true);
  assert.equal(classes.has("is-holding-pointer-item"), true);
  set("window-drag", false);
  assert.equal(classes.has("is-holding-pointer-item"), true);
  assert.equal(classes.has("is-dragging-window"), false);
  set("card", false);
  assert.equal(classes.size, 0);
  document.body = null;
  assert.doesNotThrow(() => set("window-drag", true));
});
