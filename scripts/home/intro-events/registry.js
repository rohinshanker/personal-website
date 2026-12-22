// Keep the selection pool small on the ordinary desktop clock. Only a selected
// event loads its choreography, sprite helpers and event stylesheet.
(() => {
  const implementations = new Map();
  const scriptLoads = new Map();
  const entries = [];
  let current = null;
  let bonusTimer = 0;

  // id, module, title, uses the resident Neko, interactive.
  const ROWS = [
    ["C01", "windows", "Neko dismisses it for you", true, true],
    ["C02", "icons", "Loose app", true],
    ["C05", "windows", "Crooked window", true],
    ["C06", "windows", "Neko opens an app", true],
    ["C08", "cats", "Pawprints"],
    ["C09", "windows", "Neko presses Later", true, true],
    ["C10", "windows", "John Pork gets declined", true, true],
    ["C11", "cats", "Popup chase", true, true],
    ["C13", "windows", "Unsupported operation", true, true],
    ["C15", "windows", "Apostle fight", true, true],
    ["C16", "runs", "Infinity Blade run", true],
    ["C17", "runs", "Supply run"],
    ["C19", "runs", "Evil eye toy", true],
    ["C20", "runs", "Locust chase", true],
    ["C21", "icons", "Clash Royale repair", true],
    ["C24", "soot", "Thank-you crash", true, true],
    ["C26", "soot", "Soot in the window"],
    ["C27", "soot", "Candy trail", true],
    ["C29", "sky", "Distant comet · Make a wish", false, true],
    ["C31", "sky", "Shooting stars"],
    ["C42", "sky", "Source terminals"],
    ["C45", "icons", "Icon identity crisis"],
    ["C50", "runs", "Water reminder"],
    ["C53", "icons", "Exploding icon", true],
    ["C73", "cats", "Grooming cat"],
    ["C75", "cats", "Startled cat"],
    ["C76", "soot", "Soot flees the cursor", true],
    ["C77", "cats", "Scratching post", true],
  ];
  for (const [id, module, title, resident, interactive] of ROWS) {
    entries.push({ id, title, module, resident: !!resident, interactive: !!interactive });
  }
  // These need a cat that is already up and running around the desktop.
  const ROAMING_ONLY = new Set(["C11", "C21"]);
  const needsRoamingNeko = (id) => ROAMING_ONLY.has(id) && !window.homeNeko.isDesktopNekoRoaming();

  const repairActive = () => window.homeEventPrompts?.isDesktopRepairActive?.() === true;

  const KIT = ["fx", "actor", "scene"];

  function loadScript(name) {
    // The offline review bundle already holds every module inline.
    if (window.introEventsBundled) return Promise.resolve();
    if (scriptLoads.has(name)) return scriptLoads.get(name);
    const request = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const version = "site-settings-20261221";
      script.src = `scripts/home/intro-events/${name}.js?v=${version}`;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        scriptLoads.delete(name);
        reject(new Error(`Could not load ${name}.`));
      };
      document.head.append(script);
    });
    scriptLoads.set(name, request);
    return request;
  }

  // A module may name itself as the third argument; it must then be the
  // event's own module.
  const define = (id, run, module) => {
    const entry = entries.find((item) => item.id === id);
    if (!entry || (module && module !== entry.module) || implementations.has(id)) {
      throw new Error(`Invalid or duplicate intro event: ${id}`);
    }
    implementations.set(id, run);
  };

  function stop() {
    // A new scene must acquire the cat only after the previous lease is free.
    if (current) {
      const stopped = current;
      current = null;
      stopped.abort();
      report(stopped.id, "stopped");
    }
  }

  function report(id, state, message) {
    window.dispatchEvent(new CustomEvent("intro-event-state", { detail: { id, state, message } }));
  }

  async function play(id, detail = {}) {
    const entry = entries.find((item) => item.id === id);
    if (!entry) throw new Error(`Unknown candidate ${id}`);
    stop();
    // Manual gallery playback can exercise both C11 hand-back states.
    // Natural selection below keeps its roaming requirement.
    if (needsRoamingNeko(id) && !(id === "C11" && window.introEventsBundled)) {
      report(id, "finished", "Wake Neko and wait for it to start running.");
      return false;
    }
    const control = new AbortController();
    control.id = id;
    control.appId = detail.appId;
    current = control;
    let succeeded = false;
    let context;
    try {
      report(id, "loading");
      await Promise.all([
        window.homeResources.loadRandomEventStyles(),
        // The scene kit: effects, the cat actor and the scene that lends them.
        // Asked for on every play, so a second play during a cold load waits
        // for all three files and a failed one is fetched again.
        Promise.all(KIT.map(loadScript)),
        implementations.has(id) ? null : loadScript(entry.module),
      ]);
      control.signal.throwIfAborted();
      const run = implementations.get(id);
      if (!run) throw new Error(`${entry.module} does not define ${id}.`);
      context = window.createIntroScene(control, detail);
      if (entry.resident) {
        // A repair can start during a delayed draw or cold load. Let it finish
        // with the resident before this scene claims the cat.
        if (repairActive()) await context.frames(() => (repairActive() ? undefined : true));
        control.signal.throwIfAborted();
        control.usesResidentNeko = true;
      }
      report(id, "playing");
      const result = await run(context);
      control.signal.throwIfAborted();
      succeeded = true;
      report(id, "finished", typeof result === "string" ? result : "");
      return true;
    } catch (error) {
      if (control.signal.aborted) {
        return false;
      }
      if (error?.name === "AbortError") {
        stop();
        return false;
      }
      report(id, "error", error.message);
      throw error;
    } finally {
      context?.finish(succeeded);
      if (current === control) current = null;
    }
  }

  const awake = () => window.homeNeko.isNekoRandomEventBoostActive();
  const bonusTrigger = "introNekoAwake";
  function register(entry) {
    const { id, title, resident, interactive } = entry;
    const appOpen = id === "C26";
    window.homeEventRuntime.registerRandomEvent({
      id: `intro-${id.toLowerCase()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label: `${id} · ${title}`,
      kind: interactive ? "interactive" : "noninteractive",
      // A lower weight per candidate leaves room for the existing event pool.
      probability: 0.012,
      probabilities: { [bonusTrigger]: 0.24 },
      awakeNekoEvent: resident,
      isVisible: () => current?.id === id,
      canTrigger: ({ triggerName } = {}) => {
        if (current || document.hidden) return false;
        if (needsRoamingNeko(id) || (resident && repairActive())) return false;
        if (triggerName === bonusTrigger) return resident && awake();
        if (triggerName?.startsWith("admin")) return true;
        // C26 starts from a held desktop launch instead (holdLaunch below).
        if (appOpen) return false;
        return ["idleInterval", "generalClicks", "startButton"].includes(triggerName);
      },
      run: ({ detail = {} } = {}) => {
        if (current) return;
        play(id, detail).catch(console.error);
      },
    });
  }

  // C26 now and then takes a desktop launch: soot spills out of the icon and
  // the app opens after it. The runtime's own gates and probability still apply.
  const LAUNCH_EVENT = "intro-c26-soot-in-the-window";
  function launchSelected() {
    const runtime = window.homeEventRuntime;
    const definition = runtime.randomEventDefinitions.find((item) => item.id === LAUNCH_EVENT);
    if (!definition || current || document.hidden) return false;
    if (runtime.isRandomEventGameplayLockActive() || runtime.isRandomEventTriggerOnCooldown())
      return false;
    if (window.rohinAdminControlsController?.shouldPauseNaturalEvents?.()) return false;
    if (!runtime.randomEventDeveloperModeAllows(definition)) return false;
    if (!runtime.randomEventDefinitionCanSchedule(definition)) return false;
    if (runtime.isRandomEventOnLockdown(definition)) return false;
    if (Math.random() >= definition.probability) return false;
    runtime.recordRandomEventSelection(definition);
    runtime.recordRandomEventTrigger();
    // The scene is played next, the point at which a scheduled run is recorded.
    runtime.recordRandomEventDraw(definition);
    return true;
  }
  function holdLaunch(launch) {
    // A second press on the same icon while its soot is out is already answered.
    if (current?.id === "C26") return current.appId === launch.appId;
    if (!launchSelected()) return false;
    // Whatever happens to the scene, the app opens.
    play("C26", launch)
      .catch(console.error)
      .finally(() => launch.open());
    return true;
  }

  // Check from an independent jittered clock. The normal runtime still owns
  // probability, the fight lock, capacity and per-event/global cooldowns.
  function armBonusClock() {
    clearTimeout(bonusTimer);
    if (document.hidden) return;
    bonusTimer = window.setTimeout(
      () => {
        if (!current && awake() && !document.hidden)
          window.homeActivity.notifyActivity(bonusTrigger);
        armBonusClock();
      },
      38000 + Math.random() * 29000,
    );
  }

  window.IntroEvents = Object.freeze({
    entries,
    define,
    load: loadScript,
    play,
    stop,
    get usesResidentNeko() {
      return current?.usesResidentNeko === true;
    },
    get activeId() {
      return current?.id ?? null;
    },
  });
  entries.forEach(register);
  window.homeWindows.holdDesktopLaunches(holdLaunch);
  window.homeActivation.runAfterHomeActivation(armBonusClock);
  document.addEventListener("visibilitychange", armBonusClock);
  window.addEventListener("pagehide", () => {
    clearTimeout(bonusTimer);
    stop();
  });
  window.addEventListener("pageshow", armBonusClock);
})();
