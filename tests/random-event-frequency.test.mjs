import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const readScript = (path) =>
  readFile(new URL(`../scripts/home/${path}.js`, import.meta.url), "utf8");

const SOURCES = Object.fromEntries(
  await Promise.all(
    [
      "core/util",
      "core/activity",
      "events/runtime",
      "features/minesweeper",
      "features/solitaire",
      "features/neko",
    ].map(async (path) => [path, await readScript(path)]),
  ),
);

/** A numeric constant read from the script that owns it, so no value is restated here. */
const ownedNumber = (path, name) => {
  const match = SOURCES[path].match(new RegExp(`const ${name} = ([\\d.]+);`));
  assert.ok(match, `${name} should be declared in ${path}`);
  return Number(match[1]);
};

const DRAW_MEMORY_KEY = "personalSiteRandomEventDrawsV1";
const LOCKDOWN_MS = 2 * 60 * 1000;
const COOLDOWN_MS = 7.5 * 1000;
const APP_QUIET_MS = 2 * 60 * 1000;
const DESKTOP_QUIET_MS = 4 * 60 * 1000;
const INPUTS = ["pointerdown", "keydown", "wheel"];
const DESKTOP = [];
const EVENT_WINDOW = [".random-event-window"];
const gameWindow = (appId) => [`[data-app-window="${appId}"]`];

const createStorage = (entries = {}) => {
  const items = new Map(Object.entries(entries));
  return {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => {
      items.set(key, String(value));
    },
    read: (key) => JSON.parse(items.get(key) ?? "null"),
  };
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Runs the production runtime, with the real shared helpers and activity
 * channel, against a hand clock, a queue of rolls and stand-in page contracts.
 * Every roll the runtime makes must have been queued, so an unexpected roll
 * fails the test and an unused one is visible through `rollsLeft()`.
 */
const createDesktop = ({ storage = createStorage(), blockStorage = false } = {}) => {
  let now = 0;
  let nextTimer = 1;
  const timers = new Map();
  const rolls = [];
  const listeners = { click: [], pointerdown: [], keydown: [], wheel: [] };
  const windowObservers = [];
  const shown = [];
  const state = { activated: true, paused: false, nekoAwake: false, promo: false };

  class Element {
    constructor(ancestors) {
      this.ancestors = ancestors;
    }

    closest(selector) {
      const wanted = selector.split(",").map((part) => part.trim());
      return wanted.some((part) => this.ancestors.includes(part)) ? this : null;
    }
  }
  class HandClockDate extends Date {
    static now() {
      return now;
    }
  }
  const math = Object.create(Math);
  math.random = () => {
    assert.notEqual(rolls.length, 0, "the runtime made a roll the test did not expect");
    return rolls.shift();
  };
  const noop = () => {};
  const window = {
    setTimeout: (callback, delay = 0) => {
      timers.set(nextTimer, { at: now + delay, callback });
      nextTimer += 1;
      return nextTimer - 1;
    },
    clearTimeout: (id) => timers.delete(id),
    addEventListener: noop,
    RohinMotionPreference: { query: { matches: false } },
    homeDom: { byId: () => null, startButton: null },
    homeWindows: {
      applyWindowDialogSemantics: noop,
      bindWindowActivation: noop,
      isAdminControlsAppId: (appId) => appId === "admin-controls",
      isWindowVisible: (win) => Boolean(win?.visible),
      nextWindowZIndex: () => 1,
      registerActiveWindowObserver: (observer) => {
        windowObservers.push(observer);
      },
      registerWindowPlacement: noop,
      restartWindowAnimation: noop,
      wasAdminControlsResetReload: () => false,
    },
    homeActivation: {
      isHomeActivationReady: () => state.activated,
      loadDeferredMedia: noop,
      preloadDeferredMedia: () => Promise.resolve(),
      runAfterHomeActivation: noop,
      unloadDeferredImages: noop,
    },
    homeNeko: {
      NEKO_RANDOM_EVENT_PROBABILITY_BONUS: ownedNumber(
        "features/neko",
        "NEKO_RANDOM_EVENT_PROBABILITY_BONUS",
      ),
      isNekoRandomEventBoostActive: () => state.nekoAwake,
    },
    homeMedia: { mediaSourcePreloadRequests: new Map(), preloadMediaSource: noop },
    homeMinesweeper: {
      MINESWEEPER_RANDOM_EVENT_CLICK_TRIGGER_INTERVAL: ownedNumber(
        "features/minesweeper",
        "MINESWEEPER_RANDOM_EVENT_CLICK_TRIGGER_INTERVAL",
      ),
    },
    homeSolitaire: {
      SOLITAIRE_RANDOM_EVENT_CLICK_TRIGGER_INTERVAL: ownedNumber(
        "features/solitaire",
        "SOLITAIRE_RANDOM_EVENT_CLICK_TRIGGER_INTERVAL",
      ),
    },
    homeResources: {
      loadRandomEventStyles: () => Promise.resolve(),
      resourceState: () => "loaded",
    },
    rohinSystemAlerts: { definitions: [] },
    rohinAdminControlsController: {
      shouldPauseNaturalEvents: () => state.paused,
      isPromoRandomModeEnabled: () => state.promo,
      handleDocumentClick: (event) => (event.target.adminInteraction ? { handled: true } : null),
    },
  };
  const document = {
    hidden: false,
    documentElement: { contains: () => true },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type, listener) => {
      listeners[type]?.push(listener);
    },
  };
  const sandbox = {
    window,
    document,
    Element,
    Date: HandClockDate,
    Math: math,
    queueMicrotask,
    setTimeout: window.setTimeout,
    clearTimeout: window.clearTimeout,
  };
  Object.defineProperty(sandbox, "localStorage", {
    get: () => {
      if (blockStorage) throw new Error("storage is blocked");
      return storage;
    },
  });
  const context = vm.createContext(sandbox);
  for (const path of ["core/util", "core/activity", "events/runtime"]) {
    vm.runInContext(SOURCES[path], context, { filename: `scripts/home/${path}.js` });
  }
  const runtime = window.homeEventRuntime;

  const advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      const [id, timer] =
        [...timers].filter(([, entry]) => entry.at <= end).sort((a, b) => a[1].at - b[1].at)[0] ??
        [];
      if (!timer) break;
      timers.delete(id);
      now = timer.at;
      timer.callback();
      await settle();
    }
    now = end;
    await settle();
  };

  const input = (
    type,
    ancestors = DESKTOP,
    { isTrusted = true, adminInteraction = false } = {},
  ) => {
    const target = new Element(ancestors);
    target.adminInteraction = adminInteraction;
    listeners[type].forEach((listener) => {
      listener({ isTrusted, target });
    });
  };
  const click = (ancestors, options) => input("click", ancestors, options);
  const tellWindowObservers = (method, win) => {
    for (const observer of windowObservers) observer[method](win);
  };

  return {
    advance,
    click,
    input,
    document,
    /** A stand-in window as the window manager reports it to its observers. */
    appWindow: (appId, { visible = true, app = true } = {}) => ({
      visible,
      matches: (selector) => app && selector === "[data-app-window]",
      getAttribute: () => appId,
    }),
    activate: (win) => tellWindowObservers("onActivate", win),
    deactivate: () => tellWindowObservers("onDeactivate"),
    closeWindow: (win) => tellWindowObservers("onWindowClosed", win),
    clicks: (count, ancestors) => {
      for (let index = 0; index < count; index += 1) click(ancestors);
    },
    notify: window.homeActivity.notifyActivity,
    roll: (...values) => {
      rolls.push(...values);
    },
    rollsLeft: () => rolls.length,
    runtime,
    shown,
    shownIds: () => shown.map((entry) => entry.id),
    state,
    storage,
    addEvent: (id, definition = {}) =>
      runtime.registerRandomEvent({
        id,
        run: ({ triggerName }) => {
          shown.push({ id, triggerName });
        },
        ...definition,
      }),
    /** One accepted natural draw, clear of the cooldown and every lockdown. */
    draw: async (pick = 0, triggerName = "windowOpen") => {
      await advance(LOCKDOWN_MS);
      const shownBefore = shown.length;
      rolls.push(0, pick, 0);
      window.homeActivity.notifyActivity(triggerName);
      await advance(0);
      assert.equal(shown.length, shownBefore + 1, "the draw should show one event");
      return shown.at(-1).id;
    },
  };
};

const addEvents = (desktop, ...ids) => ids.map((id) => desktop.addEvent(id));

test("every event is shown once before any is shown again, across rounds", async () => {
  const desktop = createDesktop();
  addEvents(desktop, "a", "b", "c", "d", "e");

  const firstRound = [];
  for (const pick of [0.5, 0.99, 0, 0.3, 0.7]) firstRound.push(await desktop.draw(pick));
  assert.deepEqual([...firstRound].sort(), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(firstRound, ["c", "e", "a", "b", "d"], "the pick stays a weighted draw");

  const secondRound = [];
  for (const pick of [0.99, 0, 0.5, 0.99, 0]) secondRound.push(await desktop.draw(pick));
  assert.deepEqual([...secondRound].sort(), ["a", "b", "c", "d", "e"]);
  assert.notDeepEqual(secondRound, firstRound, "a new round is drawn afresh");
  assert.equal(desktop.rollsLeft(), 0);
});

test("the draw memory is saved in the browser and survives a reload", async () => {
  const storage = createStorage();
  const firstVisit = createDesktop({ storage });
  addEvents(firstVisit, "a", "b", "c");
  assert.equal(await firstVisit.draw(0), "a");
  assert.equal(await firstVisit.draw(0), "b");
  assert.deepEqual(storage.read(DRAW_MEMORY_KEY), { draws: { a: 1, b: 1 }, recent: ["a", "b"] });

  const secondVisit = createDesktop({ storage });
  addEvents(secondVisit, "a", "b", "c");
  assert.equal(await secondVisit.draw(0), "c", "the one unseen event comes first");
  assert.deepEqual(storage.read(DRAW_MEMORY_KEY), {
    draws: { a: 1, b: 1, c: 1 },
    recent: ["a", "b", "c"],
  });
});

test("a new round avoids the last twenty events shown", async () => {
  const desktop = createDesktop();
  const ids = Array.from({ length: 25 }, (_, index) => `event-${String(index).padStart(2, "0")}`);
  addEvents(desktop, ...ids);
  for (const id of ids) assert.equal(await desktop.draw(0), id);

  // Every event is level again. The last of the pool would be event-24, shown
  // one draw ago, if the round did not set the latest twenty aside.
  assert.equal(await desktop.draw(0.999), "event-04");
  assert.deepEqual(desktop.storage.read(DRAW_MEMORY_KEY).recent, [...ids.slice(6), "event-04"]);
});

test("recent events are used again when nothing else can be drawn", async () => {
  const desktop = createDesktop();
  addEvents(desktop, "a", "b");
  assert.equal(await desktop.draw(0), "a");
  assert.equal(await desktop.draw(0), "b");
  assert.equal(await desktop.draw(0.999), "b", "both are recent, so both are in the pool");
  assert.deepEqual(
    desktop.storage.read(DRAW_MEMORY_KEY).recent,
    ["a", "b"],
    "an event holds one place among the recent ones",
  );
});

test("an event that sat out earlier rounds joins the current one", async () => {
  const desktop = createDesktop();
  let lateAvailable = false;
  addEvents(desktop, "a", "b");
  desktop.addEvent("late", { canTrigger: () => lateAvailable });
  for (const expected of ["a", "b", "a", "b"]) assert.equal(await desktop.draw(0), expected);

  lateAvailable = true;
  assert.equal(await desktop.draw(0), "late", "the event shown least comes first");
  assert.deepEqual(desktop.storage.read(DRAW_MEMORY_KEY).draws, { a: 2, b: 2, late: 2 });
  assert.equal(await desktop.draw(0), "a", "it is not owed the turns it missed");
});

test("an event on its two-minute lockdown never empties the pool", async () => {
  const desktop = createDesktop({
    storage: createStorage({ [DRAW_MEMORY_KEY]: JSON.stringify({ draws: { seen: 1 } }) }),
  });
  const [unseen] = addEvents(desktop, "unseen", "seen");
  await desktop.advance(LOCKDOWN_MS);
  desktop.runtime.recordRandomEventSelection(unseen);

  desktop.roll(0, 0, 0);
  desktop.notify("windowOpen");
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["seen"]);
});

test("nothing is drawn while every candidate is on lockdown", async () => {
  const desktop = createDesktop();
  const [only] = addEvents(desktop, "only");
  desktop.runtime.recordRandomEventSelection(only);

  desktop.roll(0);
  assert.equal(desktop.notify("windowOpen"), false);
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), []);
  assert.equal(desktop.rollsLeft(), 0);
});

test("a forced Start run and an event without an id stay out of the memory", async () => {
  const desktop = createDesktop();
  desktop.addEvent("forced", {
    forceOnStart: true,
    canTrigger: ({ triggerName }) => triggerName === "startButton",
  });
  desktop.roll(0, 0);
  desktop.notify("startButton");
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["forced"]);
  assert.equal(desktop.storage.read(DRAW_MEMORY_KEY), null);

  desktop.addEvent(undefined);
  await desktop.advance(LOCKDOWN_MS);
  desktop.roll(0, 0, 0);
  desktop.notify("windowOpen");
  await desktop.advance(0);
  assert.equal(desktop.shown.length, 2);
  assert.equal(desktop.storage.read(DRAW_MEMORY_KEY), null);
});

test("an event shown outside a scheduled run is remembered through the runtime", async () => {
  const desktop = createDesktop();
  const [first] = addEvents(desktop, "a", "b");
  desktop.runtime.recordRandomEventDraw(first);
  assert.deepEqual(desktop.storage.read(DRAW_MEMORY_KEY), { draws: { a: 1 }, recent: ["a"] });
  assert.equal(await desktop.draw(0), "b", "the event already shown waits its turn");
});

test("the runtime reports an event's two-minute lockdown to a caller outside it", async () => {
  const desktop = createDesktop();
  const [first, second] = addEvents(desktop, "a", "b");
  desktop.runtime.recordRandomEventSelection(first);
  assert.equal(desktop.runtime.isRandomEventOnLockdown(first), true);
  assert.equal(desktop.runtime.isRandomEventOnLockdown(second), false);
  await desktop.advance(LOCKDOWN_MS);
  assert.equal(desktop.runtime.isRandomEventOnLockdown(first), false);
});

test("an event dropped during its delay is not remembered", async () => {
  const desktop = createDesktop();
  let available = true;
  desktop.addEvent("fickle", { canTrigger: () => available });
  desktop.roll(0, 0, 0.5);
  assert.equal(desktop.notify("windowOpen"), true);
  available = false;
  await desktop.advance(2000);
  assert.deepEqual(desktop.shownIds(), []);
  assert.equal(desktop.storage.read(DRAW_MEMORY_KEY), null);
});

test("stored counts that are not whole positive numbers are dropped", async () => {
  const desktop = createDesktop({
    storage: createStorage({
      [DRAW_MEMORY_KEY]: JSON.stringify({ draws: { a: -1, b: 1.5, c: "2", d: 3 } }),
    }),
  });
  addEvents(desktop, "a", "b", "c", "d");
  for (const expected of ["a", "b", "c"]) assert.equal(await desktop.draw(0), expected);
  assert.deepEqual(desktop.storage.read(DRAW_MEMORY_KEY), {
    draws: { a: 3, b: 3, c: 3, d: 3 },
    recent: ["a", "b", "c"],
  });
});

test("a stored recent list keeps only its last twenty event ids", async () => {
  const ids = Array.from({ length: 25 }, (_, index) => `event-${String(index).padStart(2, "0")}`);
  const desktop = createDesktop({
    storage: createStorage({
      [DRAW_MEMORY_KEY]: JSON.stringify({ recent: [...ids, 7, null] }),
    }),
  });
  addEvents(desktop, ...ids);

  // Twenty ids are set aside, so the pool is the first five and its last is
  // event-04. Counting the two stray entries, or all 25 ids, would move it.
  assert.equal(await desktop.draw(0.999), "event-04");
  assert.deepEqual(desktop.storage.read(DRAW_MEMORY_KEY).recent, [...ids.slice(6), "event-04"]);
});

test("Promo random mode picks by its own weights and still records what it shows", async () => {
  const stored = () => createStorage({ [DRAW_MEMORY_KEY]: JSON.stringify({ draws: { a: 1 } }) });
  const ordinary = createDesktop({ storage: stored() });
  addEvents(ordinary, "a", "b");
  assert.equal(
    await ordinary.draw(0),
    "b",
    "the memory steers an ordinary draw to the unseen event",
  );

  const promo = createDesktop({ storage: stored() });
  addEvents(promo, "a", "b");
  promo.state.promo = true;
  assert.equal(await promo.draw(0), "a");
  assert.deepEqual(promo.storage.read(DRAW_MEMORY_KEY), { draws: { a: 2 }, recent: ["a"] });
});

test("a very large stored memory does not stop an event", async () => {
  const draws = Object.fromEntries(
    Array.from({ length: 300_000 }, (_, index) => [`retired-${index}`, 1]),
  );
  const desktop = createDesktop({
    storage: createStorage({ [DRAW_MEMORY_KEY]: JSON.stringify({ draws }) }),
  });
  desktop.addEvent("a");
  assert.equal(await desktop.draw(0), "a");
});

for (const [name, options] of [
  ["unparseable", { storage: createStorage({ [DRAW_MEMORY_KEY]: "{not json" }) }],
  ["not an object", { storage: createStorage({ [DRAW_MEMORY_KEY]: '"text"' }) }],
  ["a list where the counts belong", { storage: createStorage({ [DRAW_MEMORY_KEY]: "[]" }) }],
  ["blocked", { blockStorage: true }],
]) {
  test(`storage that is ${name} still gives a full round on this page`, async () => {
    const desktop = createDesktop(options);
    addEvents(desktop, "a", "b", "c");
    for (const expected of ["a", "b", "c"]) assert.equal(await desktop.draw(0), expected);
  });
}

test("a click check comes one interval after the last event and its odds grow with each miss", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  const interval = ownedNumber("events/runtime", "GENERAL_RANDOM_EVENT_CLICK_TRIGGER_INTERVAL");
  assert.equal(interval, 14);

  desktop.clicks(interval - 1);
  desktop.roll(0.5);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the first check is made at 50%");

  desktop.clicks(interval - 1);
  desktop.roll(0.7);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the second at 70%, which a 0.7 roll still misses");

  desktop.clicks(interval - 1);
  desktop.roll(0.9);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the third at 90%");

  desktop.clicks(interval - 1);
  desktop.roll(0.9);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "and it stays at 90%");

  desktop.clicks(interval - 1);
  desktop.roll(0.899, 0, 0);
  desktop.click();
  await desktop.advance(0);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "generalClicks" }]);
});

test("each miss adds twenty points to the next check", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.clicks(13);
  desktop.roll(0.5);
  desktop.click();
  desktop.clicks(13);
  desktop.roll(0.699, 0, 0);
  desktop.click();
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["a"]);
});

test("with Promo random mode off a click roll can always miss, so a pinned high roll means no event", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.state.nekoAwake = true;
  for (let check = 0; check < 6; check += 1) {
    desktop.clicks(13);
    desktop.roll(0.999999);
    desktop.click();
    assert.equal(desktop.rollsLeft(), 0);
  }
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), []);
});

test("the miss bonus belongs to the click trigger that missed", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.clicks(13);
  desktop.roll(0.5);
  desktop.click();

  desktop.roll(0.15);
  assert.equal(desktop.notify("windowOpen"), false, "window opens keep their own 15%");
  desktop.clicks(21, gameWindow("sudoku"));
  desktop.roll(0.5);
  desktop.click(gameWindow("sudoku"));
  assert.equal(desktop.rollsLeft(), 0, "another counter starts from its own 50%");
});

test("any event restarts every click count and its odds", async () => {
  const desktop = createDesktop();
  addEvents(desktop, "a", "b");
  desktop.clicks(13);
  desktop.roll(0.5);
  desktop.click();
  desktop.clicks(13);
  desktop.clicks(21, gameWindow("solitaire"));

  desktop.roll(0, 0, 0);
  assert.equal(desktop.notify("windowOpen"), true);
  await desktop.advance(COOLDOWN_MS);
  assert.deepEqual(desktop.shownIds(), ["a"]);

  desktop.clicks(13);
  desktop.clicks(21, gameWindow("solitaire"));
  assert.equal(desktop.rollsLeft(), 0, "neither counter carried its earlier clicks");
  desktop.roll(0.5);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the desktop check is back to 50%");
});

for (const [hold, apply] of [
  ["the cooldown", () => {}],
  ["a gameplay lock", (desktop, held) => desktop.addEvent("fight", { isGameplayLocked: held })],
  [
    "the Administrator pause",
    (desktop, held) => {
      Object.defineProperty(desktop.state, "paused", { get: held });
    },
  ],
  [
    "start-up",
    (desktop, held) => {
      Object.defineProperty(desktop.state, "activated", { get: () => !held() });
    },
  ],
]) {
  test(`a click check that comes due during ${hold} is made on the next click`, async () => {
    const desktop = createDesktop();
    desktop.addEvent("a", { canTrigger: () => desktop.shown.length === 0 });
    let held = true;
    if (hold === "the cooldown") {
      desktop.runtime.recordRandomEventTrigger();
    } else {
      apply(desktop, () => held);
    }

    desktop.clicks(20);
    assert.equal(desktop.rollsLeft(), 0, "no roll is made while events are held back");

    held = false;
    await desktop.advance(COOLDOWN_MS);
    desktop.roll(0, 0, 0);
    desktop.click();
    await desktop.advance(0);
    assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "generalClicks" }]);
  });
}

test("a long hold leaves one overdue check, and the count then starts again", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.state.paused = true;
  desktop.clicks(140);
  desktop.state.paused = false;

  desktop.roll(0.5);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the overdue check is made once");
  desktop.clicks(13);
  desktop.roll(0.699, 0, 0);
  desktop.click();
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["a"]);
});

test("a debug event that answers a click check leaves the next check a full count away", async () => {
  const desktop = createDesktop();
  desktop.addEvent("probe", { debug: true });
  desktop.addEvent("a");
  desktop.clicks(13);
  desktop.roll(0, 0);
  desktop.click();
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["probe"]);

  // The probe skips the cooldown, so nothing but the count holds the next roll.
  // That check spends one roll on the probe, now on its lockdown, before its own.
  desktop.clicks(13);
  desktop.roll(0, 0.5);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the next check is at the starting odds");
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["probe"]);
});

test("each game counts its own clicks at its own pace", async () => {
  const paces = [
    ["minesweeper", 18],
    ["solitaire", 22],
    ["sudoku", 22],
    ["snake", 22],
  ];
  for (const [appId, interval] of paces) {
    const desktop = createDesktop();
    desktop.addEvent("a");
    desktop.clicks(interval - 1, gameWindow(appId));
    desktop.clicks(13);
    assert.equal(desktop.rollsLeft(), 0, `${appId} and the desktop count apart`);

    desktop.roll(0.499, 0, 0);
    desktop.click(gameWindow(appId));
    await desktop.advance(0);
    assert.deepEqual(desktop.shown, [{ id: "a", triggerName: `${appId}Clicks` }]);
  }
});

test("clicks inside an event window do not count towards the next event", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.clicks(40, EVENT_WINDOW);
  desktop.clicks(13);
  assert.equal(desktop.rollsLeft(), 0);

  desktop.roll(0, 0, 0);
  desktop.click();
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["a"]);
});

test("an event's own click source still decides what its presses count for", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  const { recordGeneralRandomEventClick, registerRandomEventClickSource } = desktop.runtime;
  registerRandomEventClickSource({
    matches: (target) => Boolean(target?.closest("#fight-back")),
    claim: () => recordGeneralRandomEventClick({ source: "fight-back" }),
  });
  registerRandomEventClickSource({
    matches: (target) => Boolean(target?.closest("#resist")),
    claim: () => {},
  });

  desktop.clicks(40, ["#resist", ...EVENT_WINDOW]);
  desktop.clicks(13, ["#fight-back", ...EVENT_WINDOW]);
  assert.equal(desktop.rollsLeft(), 0);
  desktop.roll(0, 0, 0);
  desktop.click(["#fight-back", ...EVENT_WINDOW]);
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["a"]);
});

test("Administrator and scripted clicks never count", () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.clicks(20, ["#admin-controls-window"]);
  desktop.clicks(20, ["#admin-controls-stand-in-window"]);
  for (let index = 0; index < 20; index += 1) {
    desktop.click(DESKTOP, { adminInteraction: true });
    desktop.click(DESKTOP, { isTrusted: false });
  }
  desktop.clicks(13);
  assert.equal(desktop.rollsLeft(), 0);
  desktop.roll(0.5);
  desktop.click();
  assert.equal(desktop.rollsLeft(), 0, "the fourteenth desktop click is the first check");
});

test("the windows a Start press closes make no rolls of their own", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");

  desktop.roll(0.25);
  assert.equal(desktop.notify("startButton"), false, "Start keeps its own 25% roll");
  assert.equal(desktop.notify("windowClose", { appId: "about" }), false);
  assert.equal(desktop.notify("windowClose", { appId: "snake" }), false);
  assert.equal(desktop.rollsLeft(), 0);

  await desktop.advance(0);
  desktop.roll(0.15);
  assert.equal(desktop.notify("windowClose", { appId: "about" }), false);
  assert.equal(desktop.rollsLeft(), 0, "a close the visitor makes afterwards rolls at 15%");

  desktop.roll(0.149, 0, 0);
  assert.equal(desktop.notify("windowClose", { appId: "about" }), true);
  await desktop.advance(0);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "windowClose" }]);
});

test("a Start press before the desktop is ready still releases window closes", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.state.activated = false;
  assert.equal(desktop.notify("startButton"), false);
  desktop.state.activated = true;
  assert.equal(desktop.notify("windowClose"), false, "held for the rest of the press");

  await desktop.advance(0);
  desktop.roll(0, 0, 0);
  assert.equal(desktop.notify("windowClose"), true);
  await desktop.advance(0);
  assert.deepEqual(desktop.shownIds(), ["a"]);
});

test("two minutes without input in an active app window make a 60% check that repeats", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.activate(desktop.appWindow("gallery"));

  await desktop.advance(APP_QUIET_MS - 1);
  desktop.roll(0.6);
  await desktop.advance(1);
  assert.equal(desktop.rollsLeft(), 0, "the check is made at 60%, which a 0.6 roll misses");

  desktop.roll(0.599, 0, 0);
  await desktop.advance(APP_QUIET_MS);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "appDwell" }]);
});

for (const type of INPUTS) {
  test(`a ${type} starts an app window's quiet wait again`, async () => {
    const desktop = createDesktop();
    desktop.addEvent("a");
    desktop.activate(desktop.appWindow("gallery"));
    await desktop.advance(APP_QUIET_MS - 1);
    desktop.input(type);
    await desktop.advance(APP_QUIET_MS - 1);
    assert.deepEqual(desktop.shownIds(), []);

    desktop.roll(0, 0, 0);
    await desktop.advance(1);
    assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "appDwell" }]);
  });
}

test("Administrator presses and scripted input do not start the wait again", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.activate(desktop.appWindow("gallery"));
  await desktop.advance(APP_QUIET_MS - 1);
  desktop.input("pointerdown", ["#admin-controls-window"]);
  for (const type of INPUTS) desktop.input(type, DESKTOP, { isTrusted: false });

  desktop.roll(0, 0, 0);
  await desktop.advance(1);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "appDwell" }]);
});

test("with no app window active, four minutes without input make the desktop's 40% check", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.input("keydown");

  await desktop.advance(DESKTOP_QUIET_MS - 1);
  desktop.roll(0.4);
  await desktop.advance(1);
  assert.equal(desktop.rollsLeft(), 0, "the check is made at 40%, which a 0.4 roll misses");

  desktop.roll(0.399, 0, 0);
  await desktop.advance(DESKTOP_QUIET_MS);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "idleInterval" }]);
});

test("the desktop's check stays out while an app window's check is running", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.runtime.scheduleRandomEventIdleTrigger();
  desktop.activate(desktop.appWindow("gallery"));

  desktop.roll(0.999, 0.999);
  await desktop.advance(DESKTOP_QUIET_MS);
  assert.equal(
    desktop.rollsLeft(),
    0,
    "the app's checks at two and four minutes are the only rolls",
  );
});

for (const [name, leave] of [
  ["a press outside the window", (desktop) => desktop.deactivate()],
  ["closing the window", (desktop, win) => desktop.closeWindow(win)],
  [
    "a press on an event window",
    (desktop) => desktop.activate(desktop.appWindow("", { app: false })),
  ],
  ["the Administrator window", (desktop) => desktop.activate(desktop.appWindow("admin-controls"))],
  [
    "a window that is not shown",
    (desktop) => desktop.activate(desktop.appWindow("paint", { visible: false })),
  ],
  [
    "the window being hidden",
    (_desktop, win) => {
      win.visible = false;
    },
  ],
]) {
  test(`${name} ends the app's check and leaves the desktop's`, async () => {
    const desktop = createDesktop();
    desktop.addEvent("a");
    desktop.runtime.scheduleRandomEventIdleTrigger();
    const win = desktop.appWindow("gallery");
    desktop.activate(win);
    leave(desktop, win);

    await desktop.advance(DESKTOP_QUIET_MS - 1);
    desktop.roll(0, 0, 0);
    await desktop.advance(1);
    assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "idleInterval" }]);
  });
}

test("leaving the browser ends the app's wait, and coming back starts it afresh", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  const win = desktop.appWindow("gallery");
  desktop.activate(win);
  await desktop.advance(APP_QUIET_MS / 2);
  // The window manager deactivates the window on blur and activates it on focus.
  desktop.deactivate();
  // Past the first wait's deadline: a check here would draw a roll nobody queued.
  await desktop.advance(APP_QUIET_MS);
  assert.deepEqual(desktop.shownIds(), [], "the wait ended with the blur");
  desktop.activate(win);

  await desktop.advance(APP_QUIET_MS - 1);
  assert.deepEqual(desktop.shownIds(), []);
  desktop.roll(0, 0, 0);
  await desktop.advance(1);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "appDwell" }]);
});

test("another window closing leaves the active app's check running", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.activate(desktop.appWindow("gallery"));
  desktop.closeWindow(desktop.appWindow("paint"));

  desktop.roll(0, 0, 0);
  await desktop.advance(APP_QUIET_MS);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "appDwell" }]);
});

test("a hidden tab makes no quiet check, and the desktop's resumes once it is shown", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.runtime.scheduleRandomEventIdleTrigger();
  desktop.activate(desktop.appWindow("gallery"));
  desktop.document.hidden = true;
  await desktop.advance(DESKTOP_QUIET_MS);
  assert.deepEqual(desktop.shownIds(), []);

  desktop.document.hidden = false;
  desktop.roll(0, 0, 0);
  await desktop.advance(DESKTOP_QUIET_MS);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "idleInterval" }]);
});

test("an app window activated in a hidden tab starts its wait at the next input", async () => {
  const desktop = createDesktop();
  desktop.addEvent("a");
  desktop.document.hidden = true;
  desktop.activate(desktop.appWindow("gallery"));
  desktop.document.hidden = false;
  await desktop.advance(APP_QUIET_MS);
  assert.deepEqual(desktop.shownIds(), []);

  desktop.input("wheel");
  desktop.roll(0, 0, 0);
  await desktop.advance(APP_QUIET_MS);
  assert.deepEqual(desktop.shown, [{ id: "a", triggerName: "appDwell" }]);
});
