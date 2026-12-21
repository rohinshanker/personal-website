import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync("scripts/home/core/motion-preference.js", "utf8");
function runtime({ device = false, choice, blocked = false, legacy = false, media = true } = {}) {
  const storage = new Map(choice === undefined ? [] : [["rohin-os-reduce-motion", choice]]);
  const events = {};
  let deviceListener;
  const query = { matches: device };
  query[legacy ? "addListener" : "addEventListener"] = (...args) => {
    deviceListener = args.at(-1);
  };
  const root = {};
  const localArea = {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  };
  const sessionArea = {};
  const window = {
    matchMedia: media ? () => query : undefined,
    get localStorage() {
      if (blocked) throw new Error("blocked");
      return localArea;
    },
    addEventListener: (name, fn) => {
      events[name] = fn;
    },
  };
  vm.runInNewContext(source, {
    window,
    document: {
      documentElement: {
        setAttribute: (k, v) => {
          root[k] = v;
        },
      },
    },
  });
  return {
    motion: window.RohinMotionPreference,
    storage,
    root,
    device(value) {
      query.matches = value;
      deviceListener();
    },
    storageEvent(key, newValue, area = "local") {
      events.storage({ key, newValue, storageArea: area === "local" ? localArea : sessionArea });
    },
  };
}
test("device defaults, explicit choices, invalid persisted values and missing media", () => {
  for (const device of [false, true]) {
    for (const choice of [undefined, "invalid", "yes", "no"]) {
      const { motion, root } = runtime({ device, choice });
      const expected = choice === "yes" || (choice !== "no" && device);
      assert.equal(motion.query.matches, expected);
      assert.equal(root["data-reduce-motion"], expected ? "yes" : "no");
      assert.equal(motion.deviceReducesMotion(), device);
    }
  }
  assert.equal(runtime({ media: false }).motion.query.matches, false);
});
test("live changes, listeners, persistence, cross-tab reset and storage failures", () => {
  for (const legacy of [false, true]) {
    const env = runtime({ legacy });
    const changes = [];
    const listener = (event) => changes.push(event.matches);
    env.motion.query.addEventListener("ignored", listener);
    env.motion.query.addEventListener("change", listener);
    env.device(true);
    env.device(true);
    env.motion.setChoice("no");
    env.device(false);
    env.device(true);
    assert.equal(env.motion.query.matches, false);
    assert.deepEqual(changes, [true, false]);
    assert.equal(env.storage.get(env.motion.storageKey), "no");
    env.storageEvent("unrelated", "yes");
    assert.equal(env.motion.getChoice(), "no");
    env.storageEvent(env.motion.storageKey, "yes");
    assert.equal(env.motion.query.matches, true);
    env.motion.query.removeEventListener("change", listener);
    env.motion.query.addListener(listener);
    env.storageEvent(null, null);
    assert.equal(env.motion.getChoice(), null);
    env.device(false);
    assert.deepEqual(changes, [true, false, true, false]);
    env.motion.query.removeListener(listener);
    env.motion.query.removeEventListener("ignored", listener);
    env.motion.setChoice("yes");
    assert.equal(changes.length, 4);
    assert.throws(() => env.motion.setChoice("invalid"), /yes or no/);
  }
});
const shippedFiles = () =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .filter(
      (file) =>
        /\.(js|css|html)$/i.test(file) &&
        !file
          .split("/")
          .some((part) => part.startsWith(".") || ["tests", "docs", "node_modules"].includes(part)),
    );

test("shipped scripts and styles cannot bypass the effective motion setting", () => {
  for (const file of shippedFiles()) {
    if (file === "scripts/home/core/motion-preference.js") continue;
    assert.doesNotMatch(readFileSync(file, "utf8"), /prefers-reduced-motion/i, file);
  }
});
test("storage-area filtering preserves explicit choices and blocked storage stays safe", () => {
  const env = runtime({ device: false, choice: "yes" });
  env.storageEvent(null, null, "session");
  assert.equal(env.motion.getChoice(), "yes");
  assert.equal(env.motion.query.matches, true);
  env.storageEvent(env.motion.storageKey, "no", "session");
  assert.equal(env.motion.getChoice(), "yes");
  env.storageEvent(null, null);
  assert.equal(env.motion.getChoice(), null);
  assert.equal(env.motion.query.matches, false);
  const blocked = runtime({ device: true, blocked: true });
  blocked.motion.setChoice("no");
  assert.doesNotThrow(() => blocked.storageEvent(null, null));
  assert.equal(blocked.motion.getChoice(), "no");
  blocked.motion.setChoice("yes");
  assert.equal(blocked.motion.query.matches, true);
});
test("motion module precedes cursor runtime on every route and notice copy is exact", () => {
  for (const route of [
    "home.html",
    "index.html",
    "modeling/index.html",
    "video-editor/index.html",
  ]) {
    const html = readFileSync(route, "utf8");
    const tag = html.match(/<script[^>]*src="[^"]*motion-preference\.js[^>]*><\/script>/);
    assert.ok(tag, `${route} loads a motion script tag`);
    const motionIndex = tag.index;
    // Entry warms this URL; the other routes load it through a script tag.
    const cursorIndex = html.indexOf("cursor-mode.js");
    assert.ok(motionIndex >= 0, `${route} loads the motion module`);
    assert.ok(cursorIndex >= 0 && motionIndex < cursorIndex, `${route} motion precedes cursor`);
    const viewport = html.match(/<meta\s+name="viewport"[\s\S]*?\/>/);
    assert.ok(html.indexOf('<meta charset="utf-8"') < viewport.index, `${route} charset first`);
    assert.ok(tag.index >= viewport.index + viewport[0].length, `${route} motion follows metadata`);
    assert.equal(
      html.slice(viewport.index + viewport[0].length, tag.index).trim(),
      "",
      `${route} motion follows viewport`,
    );
    assert.equal(tag.index, html.indexOf("<script"), `${route} motion is the first script`);
    const stylesheet = html.match(/<link[^>]*rel="stylesheet"/);
    assert.ok(stylesheet && tag.index < stylesheet.index, `${route} motion precedes styles`);
    assert.doesNotMatch(html, /Cursor Settings/);
  }
  const html = readFileSync("home.html", "utf8");
  assert.ok(
    html.includes(
      "The settings on your device have reduce motion/animations enabled, which limits some of the interactive elements and animations on this website. This can be changed at any time in the Site Settings application.",
    ),
  );
  assert.match(html, /data-motion-choice="yes"/);
  assert.match(html, /data-motion-choice="no"/);
});
