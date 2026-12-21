(() => {
  const HOME_RESOURCE_URLS = Object.freeze({
    randomEventStyles: "styles/home/random-events.css?v=wikipedia-20261211",
    adminStyles: "styles/home/admin-controls.css?v=admin-seed-counts-20261018",
    adminOrchestrator: "scripts/home/admin/orchestrator.js?v=dialog-semantics-20261012",
    adminControls: "scripts/home/admin-controls.js?v=scouts-fix1-20261220",
  });

  const resourceStates = new Map();

  const resourceState = (key) => resourceStates.get(key)?.status || "idle";

  const startResourceLoad = (key, createElement, validate = () => true) => {
    const current = resourceStates.get(key);
    if (current?.status === "loaded" || current?.status === "loading") {
      return current.promise;
    }

    const element = createElement();
    const promise = new Promise((resolve, reject) => {
      const finish = () => {
        if (!validate()) {
          fail();
          return;
        }
        resourceStates.set(key, {
          element,
          promise: Promise.resolve(element),
          status: "loaded",
        });
        resolve(element);
      };
      const fail = () => {
        element.remove();
        resourceStates.delete(key);
        reject(new Error(`Failed to load Home resource: ${key}`));
      };
      element.addEventListener("load", finish, { once: true });
      element.addEventListener("error", fail, { once: true });
    });

    resourceStates.set(key, { element, promise, status: "loading" });
    document.head.append(element);
    return promise;
  };

  const loadStylesheet = (key, href) =>
    startResourceLoad(key, () => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.dataset.homeResource = key;
      return link;
    });

  const loadClassicScript = (key, src, validate) =>
    startResourceLoad(
      key,
      () => {
        const script = document.createElement("script");
        script.async = false;
        script.src = src;
        script.dataset.homeResource = key;
        return script;
      },
      validate,
    );

  const adminOrchestratorReady = () =>
    ["listEvents", "resetScene", "runEvent"].every(
      (name) => typeof window.rohinAdminOrchestrator?.[name] === "function",
    );

  const adminControllerReady = () =>
    Boolean(
      window.rohinAdminControls &&
        typeof window.rohinAdminControlsController?.getState === "function",
    );

  const loadRandomEventStyles = () =>
    loadStylesheet("random-event-styles", HOME_RESOURCE_URLS.randomEventStyles);

  let explosionPromise = null;
  const loadMinesweeperExplosion = () => {
    if (explosionPromise) return explosionPromise;
    explosionPromise = Promise.all([
      loadStylesheet(
        "minesweeper-explosion-styles",
        "styles/home/minesweeper-explosion.css?v=ms-blast-lock-20261220",
      ),
      loadClassicScript(
        "minesweeper-explosion",
        "scripts/home/features/minesweeper-explosion.js?v=ms-blast-lock-resize-20261220",
        () => Boolean(window.homeMinesweeperExplosion),
      ),
    ])
      .then(() => window.homeMinesweeperExplosion.prepare())
      .catch(() => {
        explosionPromise = null;
        return false;
      });
    return explosionPromise;
  };

  let adminResourcesPromise = null;

  let adminResourceGeneration = 0;

  const assertAdminResourceRequestActive = (generation) => {
    if (generation === adminResourceGeneration) return;
    const error = new Error("Admin resource loading was cancelled.");
    error.code = "home-resource-load-cancelled";
    throw error;
  };

  const loadAdminResources = () => {
    if (adminResourcesPromise) return adminResourcesPromise;
    const generation = adminResourceGeneration;
    const request = Promise.all([
      loadRandomEventStyles(),
      loadStylesheet("admin-styles", HOME_RESOURCE_URLS.adminStyles),
    ])
      .then(() => {
        assertAdminResourceRequestActive(generation);
        return loadClassicScript(
          "admin-orchestrator",
          HOME_RESOURCE_URLS.adminOrchestrator,
          adminOrchestratorReady,
        );
      })
      .then(() => {
        assertAdminResourceRequestActive(generation);
        return loadClassicScript(
          "admin-controls",
          HOME_RESOURCE_URLS.adminControls,
          adminControllerReady,
        );
      })
      .catch((error) => {
        if (adminResourcesPromise === request) adminResourcesPromise = null;
        throw error;
      });
    adminResourcesPromise = request;
    return request;
  };

  const cancelAdminResourceLoad = () => {
    adminResourceGeneration += 1;
    adminResourcesPromise = null;
  };

  // The tremor's seeded, decaying offsets; its caller owns the animation.
  const shakePage = ({ duration, animate, random = Math.random, strength = 5 }) => {
    const count = Math.max(2, Math.round(duration / 45));
    const frames = [{ translate: "0px 0px", easing: "steps(1, end)" }];
    for (let index = 1; index < count; index += 1) {
      const extent = strength * (1 - index / count);
      frames.push({
        translate: `${Math.round((random() * 2 - 1) * extent)}px ${Math.round((random() * 2 - 1) * extent)}px`,
        offset: index / count,
        easing: "steps(1, end)",
      });
    }
    frames.push({ translate: "0px 0px" });
    return animate(document.body, frames, { duration, composite: "add" });
  };

  const EVENT_RUN_URL = "scripts/home/events/event-run.js?v=scouts-fix1-20261220";
  const loadEventScript = (name, namespace, version) =>
    loadClassicScript(
      name,
      name === "event-run" ? EVENT_RUN_URL : `scripts/home/events/${name}.js?v=${version}`,
      () => Boolean(window[namespace]),
    );

  const loadEarthquakeResources = async () => {
    await loadStylesheet("earthquake-styles", "styles/home/earthquake.css?v=earthquake-20261210");
    for (const [name, namespace] of [
      ["displacement", "homeEventDisplacement"],
      ["carrying-crew", "homeEventCarryingCrew"],
      ["event-run", "homeEventRun"],
      ["earthquake", "homeEventEarthquake"],
    ]) {
      await loadEventScript(name, namespace, "onett-r4-20261220");
    }
  };

  const onettAudio = new Map();
  const loadOnettCarResources = async () => {
    await loadStylesheet("earthquake-styles", "styles/home/earthquake.css?v=earthquake-20261210");
    await loadStylesheet("onett-car-styles", "styles/home/onett-car.css?v=onett-r4-20261220");
    for (const [name, namespace] of [
      ["displacement", "homeEventDisplacement"],
      ["carrying-crew", "homeEventCarryingCrew"],
      ["event-run", "homeEventRun"],
      ["onett-car", "homeEventOnettCar"],
    ]) {
      await loadEventScript(name, namespace, "onett-r4-20261220");
    }
    await Promise.all(
      ["van-nose-left.png", "van-nose-right.png", "warning-marker.svg", "warning-arrow.svg"].map(
        (file) =>
          startResourceLoad(`onett-${file}`, () => {
            const image = document.createElement("img");
            image.hidden = true;
            image.src = `assets/random-events/onett/${file}`;
            return image;
          }),
      ),
    );
    // Audio is best effort: neither a stalled preload nor an error owns the event gate.
    for (const file of ["horn.wav", "engine.mp3"]) {
      if (onettAudio.get(file)?.error) {
        onettAudio.get(file).remove();
        onettAudio.delete(file);
      }
      if (onettAudio.has(file)) continue;
      const audio = document.createElement("audio");
      audio.hidden = true;
      audio.preload = "auto";
      audio.src = `assets/random-events/onett/${file}`;
      onettAudio.set(file, audio);
      document.head.append(audio);
    }
  };

  const loadWallBreachResources = async () => {
    await loadStylesheet(
      "wall-breach-styles",
      "styles/home/wall-breach.css?v=scouts-fix1-20261220",
    );
    for (const [name, namespace] of [
      ["event-run", "homeEventRun"],
      ["scout-sim", "WallBreachScoutSim"],
      ["scout-art", "WallBreachScoutArt"],
      ["scout-smoke", "WallBreachScoutSmoke"],
      ["wall-breach", "homeEventWallBreach"],
    ])
      await loadEventScript(
        name,
        namespace,
        name === "wall-breach" ? "scouts-fix1-20261220" : "scouts-20261220",
      );
    const entries = await Promise.all(
      ["erwin", ...window.WallBreachScoutArt.SCOUTS].map(async (name) => {
        const image = await startResourceLoad(`scout-${name}`, () => {
          const image = document.createElement("img");
          image.hidden = true;
          image.src = `assets/random-events/scouts/${name}.png`;
          image.dataset.homeResource = `scout-${name}`;
          return image;
        });
        return [name, image];
      }),
    );
    return new Map(entries);
  };

  window.homeResources = Object.freeze({
    loadEarthquakeResources,
    loadOnettCarResources,
    loadWallBreachResources,
    getOnettAudio: (file) => onettAudio.get(file),
    shakePage,
    HOME_RESOURCE_URLS,
    cancelAdminResourceLoad,
    loadAdminResources,
    loadRandomEventStyles,
    loadMinesweeperExplosion,
    resourceState,
  });
})();
