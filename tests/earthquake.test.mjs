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

test("Neko lease resumes at its drawn position, preserves trail expiry and applies queued clicks once", async () => {
  const source = await readFile(
    new URL("../scripts/home/features/neko.js", import.meta.url),
    "utf8",
  );
  const lease = source.slice(
    source.indexOf("  let nekoBedLease = null;"),
    source.indexOf("  const toggleNeko = (event) =>"),
  );
  for (const state of ["sleeping", "returning", "chasing"]) {
    const context = vm.createContext({ assert });
    vm.runInContext(
      `
      const makeImage = () => ({
        isConnected: true, removed: false, style: { left: "100px", top: "200px" },
        attributes: [{ name: "class", value: "desktop-neko-cat" }],
        getBoundingClientRect() { return { left: 100, top: 200, width: this.isConnected ? 42 : 0, height: this.isConnected ? 42 : 0 }; },
        remove() { this.removed = true; this.isConnected = false; },
        removeAttribute(name) { this.attributes = this.attributes.filter((entry) => entry.name !== name); },
        setAttribute(name, value) { this.removeAttribute(name); this.attributes.push({ name, value }); },
      });
      let nekoState = ${JSON.stringify(state)}, desktopNekoCat = ${state === "sleeping"} ? null : makeImage();
      let nekoPosX = 40, nekoPosY = 80, nekoLastMouseMoveAt = 0, clicks = 0, appended = 0;
      const expired = { element: { isConnected: false } }, live = { element: { isConnected: true } };
      const nekoFootprints = [expired, live], NEKO_WAKE_SEQUENCE = [], NEKO_VERTICAL_OFFSET = 10;
      const wakeNeko = () => { desktopNekoCat = makeImage(); nekoState = "waking"; };
      const startNekoReturnToBed = () => { nekoState = "returning"; };
      const clearNekoWakeTimer = () => {}, cancelNekoAnimationFrame = () => {}, stopNekoSleepBreathing = () => {};
      const updateNekoPointerTarget = () => {}, handleNekoPointerExit = () => {}, clearNekoActiveInterruptions = () => {};
      let spacingResets = 0, actionIcon = "wake";
      const renderDesktopNekoCat = () => {}, ensureNekoAnimationFrame = () => {};
      const resetNekoFootprintSpacing = () => { spacingResets++; };
      const setNekoTaskbarActionIcon = (action) => { actionIcon = action; };
      const returnNekoToBed = () => { nekoState = "sleeping"; desktopNekoCat.remove(); desktopNekoCat = null; };
      const document = { addEventListener() {}, body: { append(image) { appended++; image.isConnected = true; } } }, performance = { now: () => 10 };
      const toggleNeko = () => { clicks += 1; };
      ${lease}
      const unstarted = reserveDesktopNeko(); unstarted.undo();
      assert.equal(nekoPosX, 40);
      const borrowed = reserveDesktopNeko();
      assert.equal(borrowed.asleep, ${state !== "chasing"});
      borrowed.begin();
      assert.equal(nekoState, "fetching");
      assert.throws(() => borrowed.begin(), /already borrowed/);
      nekoBedLease(); nekoBedLease();
      const image = desktopNekoCat;
      const replacement = makeImage(); desktopNekoCat = replacement; image.isConnected = false;
      borrowed.undo();
      assert.equal(desktopNekoCat, image);
      assert.equal(replacement.removed, true);
      assert.equal(appended, 1);
      assert.equal(clicks, 2);
      assert.equal(nekoPosX, 121); assert.equal(nekoPosY, 231);
      assert.equal(nekoState, ${JSON.stringify(state === "chasing" ? "chasing" : "returning")});
      assert.equal(nekoFootprints.length, 2); assert.equal(expired.element.isConnected, false); assert.equal(live.element.isConnected, true);
      assert.equal(nekoBedLease, null);
      borrowed.undo(); borrowed.finish(0, 0);
      assert.equal(clicks, 2); assert.equal(nekoPosX, 121);
      const completed = reserveDesktopNeko(); completed.begin(); nekoBedLease(); completed.finish(300, 400);
      assert.equal(clicks, 3); assert.equal(nekoPosX, 300); assert.equal(nekoPosY, 410);
      // Intro options select sleep/walk-home explicitly. Visitor clicks refer
      // to the awake cat visible during the scene, regardless of its origin.
      for (const sleep of [false, true]) {
        for (const walkHome of [false, true]) {
          for (const count of [0, 1, 2, 3]) {
            nekoState = ${JSON.stringify(state)};
            desktopNekoCat = nekoState === "sleeping" ? null : makeImage();
            const intro = reserveDesktopNeko();
            intro.begin();
            assert.equal(intro.asleep, ${state !== "chasing"});
            assert.equal(actionIcon, "sleep");
            assert.equal(nekoBedLease.awake(), true);
            for (let index = 0; index < count; index++) nekoBedLease();
            assert.equal(nekoBedLease.awake(), count % 2 === 0);
            assert.equal(actionIcon, count % 2 ? "wake" : "sleep");
            const resets = spacingResets;
            intro.finish(450, 550, { sleep, walkHome });
            const requestedSleep = count ? count % 2 === 1 : sleep;
            assert.equal(nekoState, requestedSleep ? walkHome ? "returning" : "sleeping" : "chasing");
            assert.equal(nekoPosX, 450); assert.equal(nekoPosY, 560);
            assert.equal(spacingResets, resets + Number(walkHome));
            assert.equal(clicks, 3, "intro requests are applied once without replaying native toggles");
            assert.equal(nekoBedLease, null);
            intro.undo(); intro.finish(0, 0, { sleep: !sleep });
            assert.equal(nekoPosX, 450);
            assert.equal(expired.element.isConnected, false);
          }
        }
      }
      // Reservation does not freeze the state: origin is sampled at begin.
      nekoState = "chasing"; desktopNekoCat = makeImage();
      const delayed = reserveDesktopNeko();
      nekoState = "returning";
      delayed.begin(); assert.equal(delayed.asleep, true);
      delayed.finish(600, 700, { walkHome: true });
      assert.equal(nekoState, "returning");
    `,
      context,
    );
  }
});

test("earthquake safely exhausts candidates that become unavailable before replacement", async () => {
  const candidates = ["first", "second", "third", "closed", "moving"];
  const taken = [];
  const cleanups = [];
  let stopped = false;
  const kit = {
    isStopped: () => stopped,
    onCleanup: (fn) => cleanups.push(fn),
    stop() {
      stopped = true;
      for (const fn of cleanups.reverse()) fn();
    },
    reducedMotion: true,
    layer: () => ({ dataset: {} }),
    random: () => 0,
    between: () => 0,
    wait: async () => {},
  };
  const window = {
    homeEventRun: { isStopError: () => false, createRun: () => kit },
    homeEventPrompts: { canStartEarthquake: () => true },
    homeEventDisplacement: {
      createDisplace: () => ({
        candidates: () => ({ icons: candidates }),
        canTake: (element) => ({ ok: !["closed", "moving"].includes(element) }),
        take(element) {
          assert.ok(!["closed", "moving"].includes(element));
          taken.push(element);
          return { fall: async () => false, release() {} };
        },
      }),
    },
    homeEventCarryingCrew: {
      createCrew: () => ({
        dispatch() {
          assert.fail("nothing landed");
        },
      }),
    },
  };
  await load("scripts/home/events/earthquake.js", window);
  await window.homeEventEarthquake.run();
  assert.deepEqual(taken, ["first", "second", "third"]);
  assert.equal(stopped, true);
});
