import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(
  new URL("../scripts/home/intro-events/registry.js", import.meta.url),
  "utf8",
);

function fixture() {
  const definitions = [];
  const dispatches = [];
  const timers = new Map();
  let serial = 0;
  const loads = [];
  const missing = new Set();
  // Files named in `hold` stay in flight until the test calls held.get(name)().
  const hold = new Set();
  const held = new Map();
  // What each fake script file does as it runs.
  const scripts = {};
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    createElement: () => ({ remove() {} }),
    head: {
      append(script) {
        const [, name, version] = script.src.match(/intro-events\/([\w-]+)\.js\?v=([\w-]+)$/);
        assert.equal(version, "site-settings-20261221");
        loads.push(name);
        const finish = () => {
          if (missing.has(name)) return script.onerror();
          scripts[name]?.();
          script.onload();
        };
        if (hold.has(name)) held.set(name, finish);
        else queueMicrotask(finish);
      },
    },
  });
  const window = Object.assign(new EventTarget(), {
    homeNeko: {
      isNekoRandomEventBoostActive: () => window.awake,
      isDesktopNekoRoaming: () => window.awake,
    },
    homeEventRuntime: {
      registerRandomEvent: (value) => definitions.push(value),
      randomEventDefinitions: definitions,
      isRandomEventGameplayLockActive: () => Boolean(window.gameLock),
      isRandomEventTriggerOnCooldown: () => Boolean(window.cooldown),
      isRandomEventOnLockdown: () => Boolean(window.lockdown),
      randomEventDeveloperModeAllows: () => !window.developerMode,
      randomEventDefinitionCanSchedule: () => !window.full,
      recordRandomEventSelection: (value) => dispatches.push(`selected ${value.id}`),
      recordRandomEventTrigger: () => dispatches.push("trigger"),
      recordRandomEventDraw: (value) => dispatches.push(`drawn ${value.id}`),
    },
    homeWindows: {
      holdDesktopLaunches: (hold) => {
        window.launchHold = hold;
      },
    },
    homeActivation: { runAfterHomeActivation: (fn) => fn() },
    homeActivity: { notifyActivity: (name) => dispatches.push(name) },
    homeResources: { loadRandomEventStyles: async () => {} },
    createIntroScene: (control, detail) => ({
      signal: control.signal,
      detail,
      finish: () => control.abort(),
    }),
    setTimeout: (callback, delay) => {
      timers.set(++serial, { callback, delay });
      return serial;
    },
  });
  vm.runInNewContext(source, {
    window,
    document,
    AbortController,
    CustomEvent,
    console,
    clearTimeout: (id) => timers.delete(id),
  });
  const fire = () => {
    const [[key, timer]] = timers;
    timers.delete(key);
    timer.callback();
  };
  return {
    window,
    document,
    api: window.IntroEvents,
    definitions,
    timers,
    fire,
    dispatches,
    loads,
    missing,
    hold,
    held,
    scripts,
  };
}

test("the bonus clock has one offset timer and only wakes the event runtime for an awake cat", () => {
  const { window, document, timers, fire, dispatches } = fixture();
  const assertClock = () => {
    assert.equal(timers.size, 1);
    const [{ delay }] = timers.values();
    assert.ok(delay >= 38000 && delay < 67000);
  };
  assertClock();
  fire();
  assert.deepEqual(dispatches, []);
  window.awake = true;
  fire();
  assert.deepEqual(dispatches, ["introNekoAwake"]);
  assertClock();
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(timers.size, 0);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  assertClock();
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(timers.size, 0);
  window.dispatchEvent(new Event("pageshow"));
  assertClock();
});

test("only the 18 resident-cat candidates can use the extra opportunity", () => {
  const { window, definitions } = fixture();
  assert.equal(definitions.length, 28);
  assert.equal(new Set(definitions.map((entry) => entry.id)).size, 28);
  assert.ok(!definitions.some((entry) => /^C(?:35|36) /.test(entry.label)));
  const allowed = new Set(
    "C01 C02 C05 C06 C09 C10 C11 C13 C15 C16 C19 C20 C21 C24 C27 C53 C76 C77".split(" "),
  );
  for (const entry of definitions) {
    const [id] = entry.label.split(" ");
    window.awake = false;
    assert.equal(entry.canTrigger({ triggerName: "introNekoAwake" }), false);
    window.awake = true;
    assert.equal(entry.canTrigger({ triggerName: "introNekoAwake" }), allowed.has(id), id);
    assert.equal(entry.awakeNekoEvent, allowed.has(id), id);
    assert.equal(entry.canTrigger({ triggerName: "idleInterval" }), id !== "C26");
    assert.equal(
      entry.canTrigger({ triggerName: "windowOpen", detail: { appId: "about" } }),
      false,
    );
  }
});

test("resident scenes yield to an existing desktop repair and release the cat on Stop", async () => {
  const { api, definitions, window } = fixture();
  let repairing = true;
  window.homeEventPrompts = { isDesktopRepairActive: () => repairing };
  const standard = { triggerName: "idleInterval" };
  const eligible = (id) =>
    definitions.find((entry) => entry.label.startsWith(id)).canTrigger(standard);
  assert.equal(eligible("C13"), false);
  assert.equal(eligible("C42"), true);

  let checkFrame;
  window.createIntroScene = (control) => ({
    frames: (step) =>
      new Promise((resolve, reject) => {
        checkFrame = () => {
          if (step()) resolve();
        };
        control.signal.addEventListener("abort", () => reject(control.signal.reason), {
          once: true,
        });
      }),
    finish() {},
  });
  let playing = 0;
  api.define("C13", () => {
    playing++;
    assert.equal(api.usesResidentNeko, true);
  });
  const cancelled = api.play("C13");
  await new Promise(setImmediate);
  checkFrame();
  assert.equal(api.usesResidentNeko, false);
  api.stop();
  assert.equal(await cancelled, false);
  assert.equal(playing, 0);

  const resumed = api.play("C13");
  await new Promise(setImmediate);
  repairing = false;
  checkFrame();
  assert.equal(await resumed, true);
  assert.equal(playing, 1);
  assert.equal(api.usesResidentNeko, false);
  assert.equal(eligible("C13"), true);
});

test("C42 registers as a noninteractive desktop event", () => {
  const { window, definitions } = fixture();
  assert.equal(window.IntroEvents.entries.find((entry) => entry.id === "C42").interactive, false);
  assert.equal(definitions.find((entry) => entry.label.startsWith("C42")).kind, "noninteractive");
});

test("the popup chase and the Lava Hound repair wait for a roaming cat", async () => {
  const { api, window, definitions } = fixture();
  const messages = [];
  window.addEventListener("intro-event-state", ({ detail }) => messages.push(detail));
  for (const id of ["C11", "C21"]) {
    const entry = definitions.find((item) => item.label.startsWith(id));
    window.awake = false;
    assert.equal(entry.canTrigger({ triggerName: "adminPreview" }), false, id);
    assert.equal(await api.play(id), false, id);
    window.awake = true;
    assert.equal(entry.canTrigger({ triggerName: "adminPreview" }), true, id);
  }
  assert.deepEqual(
    messages.map(({ id, state }) => `${id} ${state}`),
    ["C11 finished", "C21 finished"],
  );
});

test("gallery playback can return C11 to bed while natural triggers still require a roaming Neko", async () => {
  const { api, window, definitions } = fixture();
  window.introEventsBundled = true;
  window.awake = false;
  api.define("C11", () => {});
  assert.equal(await api.play("C11"), true);
  assert.equal(
    definitions
      .find((event) => event.label.startsWith("C11"))
      .canTrigger({ triggerName: "idleInterval" }),
    false,
  );
  assert.equal(await api.play("C21"), false);
});

test("define takes each event once, from its own module", async () => {
  const { api } = fixture();
  const played = [];
  api.define("C02", () => played.push("icons"), "icons");
  api.define("C05", () => played.push("windows"));
  assert.equal(await api.play("C02"), true);
  assert.equal(await api.play("C05"), true);
  assert.deepEqual(played, ["icons", "windows"]);
  assert.throws(() => api.define("C02", () => {}, "icons"), /duplicate/);
  assert.throws(() => api.define("C05", () => {}), /duplicate/);
  assert.throws(() => api.define("C16", () => {}, "icons"), /Invalid/);
  assert.throws(() => api.define("C99", () => {}, "icons"), /Invalid/);
});

test("an event loads its module once, and a failed load is fetched again", async () => {
  const { api, window, loads, missing, scripts } = fixture();
  const scene = window.createIntroScene;
  delete window.createIntroScene;
  scripts.scene = () => {
    window.createIntroScene = scene;
  };
  scripts.icons = () => api.define("C02", () => {}, "icons");
  scripts.sky = () => api.define("C29", () => {}, "sky");
  assert.equal(await api.play("C02"), true);
  // The scene kit (effects, actor, scene) loads once, beside the module.
  assert.deepEqual(loads, ["fx", "actor", "scene", "icons"]);
  assert.equal(await api.play("C02"), true);
  assert.deepEqual(loads, ["fx", "actor", "scene", "icons"]);
  missing.add("sky");
  await assert.rejects(api.play("C29"), /Could not load sky/);
  missing.delete("sky");
  assert.equal(await api.play("C29"), true);
  assert.deepEqual(loads.slice(4), ["sky", "sky"]);
});

test("a module that loads without defining its event fails by name", async () => {
  const { api, window } = fixture();
  const states = [];
  window.addEventListener("intro-event-state", (event) => states.push(event.detail.state));
  await assert.rejects(api.play("C16"), /runs does not define C16/);
  assert.deepEqual(states, ["loading", "error"]);
  assert.equal(api.activeId, null);
});

test("a play during a cold kit load waits for every kit file", async () => {
  const { api, window, loads, hold, held, scripts } = fixture();
  const scene = window.createIntroScene;
  delete window.createIntroScene;
  const ready = [];
  scripts.fx = () => ready.push("fx");
  scripts.actor = () => ready.push("actor");
  scripts.scene = () => {
    // The scene needs the effects and the actor the moment it is made.
    window.createIntroScene = (...args) => {
      assert.deepEqual(ready, ["fx", "actor"]);
      return scene(...args);
    };
  };
  api.define("C02", () => {}, "icons");
  hold.add("fx").add("actor");
  const first = api.play("C02");
  await new Promise(setImmediate);
  // The scene file has run; the other two are still on their way.
  assert.equal(typeof window.createIntroScene, "function");
  const second = api.play("C02");
  await new Promise(setImmediate);
  for (const name of ["fx", "actor"]) held.get(name)();
  assert.equal(await second, true);
  assert.equal(await first, false);
  assert.deepEqual(loads, ["fx", "actor", "scene"]);
});

test("a kit file that failed to load is fetched again on the next play", async () => {
  const { api, loads, missing } = fixture();
  api.define("C02", () => {}, "icons");
  missing.add("actor");
  await assert.rejects(api.play("C02"), /Could not load actor/);
  missing.delete("actor");
  assert.equal(await api.play("C02"), true);
  assert.deepEqual(loads, ["fx", "actor", "scene", "actor"]);
});

test("the offline bundle never requests a script", async () => {
  const { api, window, loads } = fixture();
  window.introEventsBundled = true;
  api.define("C31", () => {});
  assert.equal(await api.play("C31"), true);
  await api.load("kit");
  assert.deepEqual(loads, []);
});

test("stop and immediate replay cancel a pending run without claiming the replacement", async () => {
  const { api, window } = fixture();
  const events = [];
  let started;
  const ready = new Promise((resolve) => {
    started = resolve;
  });
  window.addEventListener("intro-event-state", ({ detail }) => events.push(detail.state));
  api.define("C02", async (ctx) => {
    started();
    await new Promise((_, reject) =>
      ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason)),
    );
  });
  api.define("C31", () => {});
  const previous = api.play("C02");
  await ready;
  assert.equal(api.activeId, "C02");
  assert.equal(await api.play("C31"), true);
  assert.equal(await previous, false);
  assert.equal(api.activeId, null);
  assert.deepEqual(events, ["loading", "playing", "stopped", "loading", "playing", "finished"]);
  assert.throws(() => api.define("C02", () => {}), /duplicate/);
  await assert.rejects(api.play("C99"), /Unknown/);
});

test("a failed scene reports its failure, releases the slot, and can be retried", async () => {
  const { api, window } = fixture();
  const states = [];
  window.addEventListener("intro-event-state", ({ detail }) => states.push(detail.state));
  let attempt = 0;
  api.define("C31", () => {
    if (!attempt++) throw new Error("window unavailable");
  });
  await assert.rejects(api.play("C31"), /window unavailable/);
  assert.equal(api.activeId, null);
  assert.equal(await api.play("C31"), true);
  assert.deepEqual(states, ["loading", "playing", "error", "loading", "playing", "finished"]);
});

test("an interrupted Lava Hound repair cleans up as a stopped event", async () => {
  const { api, window } = fixture();
  window.awake = true;
  const states = [];
  window.addEventListener("intro-event-state", ({ detail }) => states.push(detail.state));
  api.define("C21", () => {
    throw new DOMException("The visitor moved a window", "AbortError");
  });
  assert.equal(await api.play("C21"), false);
  assert.deepEqual(states, ["loading", "playing", "stopped"]);
  assert.equal(api.activeId, null);
});

test("C26 takes a desktop launch only when the runtime's gates and its chance allow", async () => {
  const { window, document, definitions, dispatches, scripts } = fixture();
  const c26 = definitions.find((entry) => entry.label.startsWith("C26"));
  c26.probability = 1;
  let release;
  scripts.soot = () =>
    window.IntroEvents.define(
      "C26",
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      "soot",
    );
  const opens = [];
  const launch = (appId) => ({ appId, icon: {}, open: () => opens.push(appId) });
  for (const [flag, value] of [
    ["gameLock", true],
    ["cooldown", true],
    ["developerMode", true],
    ["full", true],
    ["lockdown", true],
  ]) {
    window[flag] = value;
    assert.equal(window.launchHold(launch("about")), false, flag);
    window[flag] = false;
  }
  document.hidden = true;
  assert.equal(window.launchHold(launch("about")), false);
  document.hidden = false;
  c26.probability = 0;
  assert.equal(window.launchHold(launch("about")), false);
  assert.deepEqual(dispatches, []);
  c26.probability = 1;
  assert.equal(window.launchHold(launch("about")), true);
  assert.deepEqual(dispatches, [
    "selected intro-c26-soot-in-the-window",
    "trigger",
    "drawn intro-c26-soot-in-the-window",
  ]);
  // A second press on the same icon is answered; another icon opens normally.
  assert.equal(window.launchHold(launch("about")), true);
  assert.equal(window.launchHold(launch("games")), false);
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(opens, []);
  release();
  while (!opens.length) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(opens, ["about"]);
});

test("C26's held app opens even when its scene fails or never loads", async () => {
  for (const failure of ["throws", "missing"]) {
    const { window, definitions, scripts, missing } = fixture();
    definitions.find((entry) => entry.label.startsWith("C26")).probability = 1;
    if (failure === "missing") {
      missing.add("soot");
    } else
      scripts.soot = () =>
        window.IntroEvents.define(
          "C26",
          async () => {
            throw new Error("no soot");
          },
          "soot",
        );
    const errors = [];
    const opens = [];
    const original = console.error;
    console.error = (error) => errors.push(error.message);
    try {
      assert.equal(window.launchHold({ appId: "about", open: () => opens.push(1) }), true);
      while (!opens.length) await new Promise((resolve) => setImmediate(resolve));
    } finally {
      console.error = original;
    }
    assert.equal(errors.length, 1, failure);
    assert.deepEqual(opens, [1]);
  }
});
