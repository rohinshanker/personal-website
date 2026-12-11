import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readProductionScript } from "./helpers/home-scripts.mjs";

const context = { window: {} };
vm.runInNewContext(
  await readProductionScript(
    new URL("../scripts/home/features/minesweeper-explosion.js", import.meta.url),
  ),
  context,
);
const { shouldExplode, selectPiece, stepPiece, LOSS_CHANCE } =
  context.window.homeMinesweeperExplosionMath;
test("loss probability has an exact 0.33 boundary and force override", () => {
  assert.equal(LOSS_CHANCE, 0.33);
  assert.equal(shouldExplode(0), true);
  assert.equal(shouldExplode(0.32999), true);
  assert.equal(shouldExplode(0.33), false);
  assert.equal(shouldExplode(1), false);
  assert.equal(shouldExplode(1, true), true);
});
test("local blast selects neighbours, clips at board edges and tapers extras", () => {
  for (let i = 0; i < 81; i++) {
    const x = i % 9,
      y = Math.floor(i / 9);
    const distance = Math.hypot(x - 4, y - 4);
    assert.equal(
      selectPiece(i, 40, 9, () => 0),
      distance <= 3,
    );
    assert.equal(
      selectPiece(i, 40, 9, () => 1),
      Math.max(Math.abs(x - 4), Math.abs(y - 4)) <= 1,
    );
  }
  assert.equal(
    selectPiece(8, 0, 9, () => 0),
    false,
  );
});
test("fixed-step physics bounces from every wall and rests above taskbar", () => {
  const bounds = { left: 0, right: 375, top: 0, bottom: 770 };
  for (const start of [
    { x: -20, y: 30, vx: -1000, vy: -1000 },
    { x: 400, y: -20, vx: 1000, vy: -1000 },
    { x: 100, y: 800, vx: 0, vy: 20 },
    { x: 100, y: 50, vx: 1500, vy: -2000 },
  ]) {
    const p = { ...start, radius: 20, angle: 0, spin: 900, bounces: 0, rest: false };
    for (let i = 0; i < 2400; i++) stepPiece(p, bounds, 1 / 240);
    assert.equal(p.rest, true);
    assert.ok(p.x >= 20 && p.x <= 355);
    assert.equal(p.y, 750);
    assert.ok(p.bounces > 0);
    const before = JSON.stringify(p);
    stepPiece(p, bounds, 1 / 240);
    assert.equal(JSON.stringify(p), before);
  }
});
