import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const load = async (path, window = {}) => {
  vm.runInNewContext(await readFile(new URL(`../${path}`, import.meta.url), "utf8"), { window });
  return window;
};

test("displacement bounds account for rotated corners", async () => {
  const { halfExtents, clampTo } = (await load("scripts/home/events/displacement.js"))
    .homeEventDisplacement;
  for (const [angle, x, y] of [
    [0, 40, 20],
    [90, 20, 40],
    [180, 40, 20],
  ]) {
    const actual = halfExtents(80, 40, angle);
    assert.ok(Math.abs(actual.x - x) < 1e-9);
    assert.ok(Math.abs(actual.y - y) < 1e-9);
  }
  assert.equal(clampTo(0, 4, 100), 4);
  assert.equal(clampTo(120, 4, 100), 100);
  assert.equal(clampTo(50, 4, 100), 50);
  assert.equal(clampTo(0, 20, 10), 15);
});

test("carrying directions follow all eight octants", async () => {
  const { directionFor } = (await load("scripts/home/events/carrying-crew.js"))
    .homeEventCarryingCrew;
  const names = ["right", "downright", "down", "downleft", "left", "upleft", "up", "upright"];
  for (let index = 0; index < names.length; index += 1) {
    const angle = (index * Math.PI) / 4;
    assert.equal(directionFor(Math.cos(angle), Math.sin(angle)), names[index]);
  }
});

test("Neko lease queues clicks, prevents concurrent borrowing and restores state", async () => {
  const source = await readFile(
    new URL("../scripts/home/features/neko.js", import.meta.url),
    "utf8",
  );
  const lease = source.slice(
    source.indexOf("  let nekoBedLease = null;"),
    source.indexOf("  const toggleNeko = (event) =>"),
  );
  for (const state of ["sleeping", "chasing"]) {
    const context = vm.createContext({ assert });
    vm.runInContext(
      `
      const makeImage = () => ({
        attributes: [{ name: "class", value: "desktop-neko-cat" }],
        removeAttribute(name) { this.attributes = this.attributes.filter((entry) => entry.name !== name); },
        setAttribute(name, value) { this.removeAttribute(name); this.attributes.push({ name, value }); },
      });
      let nekoState = ${JSON.stringify(state)};
      let desktopNekoCat = nekoState === "sleeping" ? null : makeImage();
      let nekoPosX = 40, nekoPosY = 80, nekoLastMouseMoveAt = 0, clicks = 0;
      const nekoFootprints = [], NEKO_WAKE_SEQUENCE = [], NEKO_VERTICAL_OFFSET = 4;
      const wakeNeko = () => { desktopNekoCat = makeImage(); nekoState = "waking"; };
      const returnNekoToBed = () => { nekoState = "sleeping"; desktopNekoCat = null; };
      const clearNekoWakeTimer = () => {}, cancelNekoAnimationFrame = () => {}, stopNekoSleepBreathing = () => {};
      const updateNekoPointerTarget = () => {}, handleNekoPointerExit = () => {}, clearNekoActiveInterruptions = () => {};
      const renderDesktopNekoCat = () => {}, setNekoTaskbarActionIcon = () => {}, ensureNekoAnimationFrame = () => {};
      const document = { addEventListener() {} }, performance = { now: () => 10 };
      const toggleNeko = () => { clicks += 1; };
      ${lease}
      const borrowed = reserveDesktopNeko();
      assert.equal(borrowed.asleep, ${state === "sleeping"});
      borrowed.begin();
      assert.equal(nekoState, "fetching");
      assert.throws(() => borrowed.begin(), /already borrowed/);
      nekoBedLease(); nekoBedLease();
      borrowed.finish(100, 120);
      assert.equal(clicks, 2);
      assert.equal(nekoState, ${JSON.stringify(state)});
      assert.equal(nekoBedLease, null);
      borrowed.finish(100, 120);
      assert.equal(clicks, 2);
      const interrupted = reserveDesktopNeko();
      interrupted.begin();
      nekoBedLease();
      interrupted.undo();
      assert.equal(nekoBedLease, null);
      assert.equal(clicks, 2);
      assert.equal(nekoState, ${JSON.stringify(state)});
    `,
      context,
    );
  }
});
