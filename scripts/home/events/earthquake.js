(() => {
  const isStopError = window.homeEventRun.isStopError;
  let current = null;
  const stop = () => current?.stop();

  const run = async () => {
    stop();
    if (!window.homeEventPrompts.canStartEarthquake()) return;
    const kit = window.homeEventRun.createRun();
    current = kit;
    kit.onCleanup(() => {
      if (current === kit) current = null;
    });
    try {
      kit.displace = window.homeEventDisplacement.createDisplace(kit);
      kit.crew = window.homeEventCarryingCrew.createCrew(kit);
      const scene = kit.layer("earthquake-scene");
      const pool = [...kit.displace.candidates().icons];
      const draw = () => {
        while (pool.length) {
          const element = pool.splice(Math.floor(kit.random() * pool.length), 1)[0];
          if (kit.displace.canTake(element).ok) return kit.displace.take(element);
        }
        return null;
      };
      const picks = [];
      while (picks.length < 3 && pool.length) {
        const handle = draw();
        if (handle) picks.push(handle);
      }
      /** The icons that fell, in landing order. */
      const fallen = [];
      // An icon with nowhere clear below it to land stays in its slot; another takes its turn.
      const drop = async (first) => {
        for (let handle = first; handle; handle = draw()) {
          const landed = await handle.fall({
            rotate: kit.between(-18, 18),
            onImpact: (x, y, bounce) => {
              if (bounce === 0) kit.spawn(() => kit.fx.dust(x, y));
            },
          });
          if (landed) {
            fallen.push(handle);
            return;
          }
          handle.release();
          if (!pool.length || kit.isStopped()) return;
        }
      };
      scene.dataset.phase = "quake";
      const shake = kit.reducedMotion
        ? kit.wait(0)
        : window.homeResources.shakePage({
            animate: kit.animate,
            random: kit.random,
            strength: 5,
            duration: 2800,
          });
      await Promise.all([
        shake,
        ...picks.map(async (handle, index) => {
          await kit.wait(index * 650);
          await drop(handle);
        }),
      ]);
      // Open windows left nowhere to land: the tremor was the whole event.
      if (!fallen.length) return;
      scene.dataset.phase = "rest";
      await kit.wait(3000);
      scene.dataset.phase = "carry";
      await kit.crew.dispatch(fallen, { cats: 2, speed: 350 });
      await kit.wait(800);
    } finally {
      kit.stop();
    }
  };
  window.homeEventEarthquake = Object.freeze({
    run,
    stop,
    isStopError,
    isVisible: () => current !== null,
  });
})();
