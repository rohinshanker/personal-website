(() => {
  class EventStopped extends Error {}
  const isStopError = (error) => error instanceof EventStopped;
  const gameWindows =
    '[data-app-window="minesweeper"], [data-app-window="snake"], [data-app-window="solitaire"], [data-app-window="sudoku"]';
  let current = null;
  const stop = () => current?.stop();

  // Every asynchronous operation belongs to one run, including decorative work.
  const createRun = () => {
    const cleanup = [];
    const pending = new Set();
    let stopped = false;
    const kit = {
      home: { neko: window.homeNeko },
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      random: () => Math.random(),
      between: (low, high) => low + Math.random() * (high - low),
      pick: (values) => values[Math.floor(Math.random() * values.length)],
      onCleanup: (callback) => cleanup.push(callback),
      isStopped: () => stopped,
      listen(target, type, callback, options) {
        target.addEventListener(type, callback, options);
        cleanup.push(() => target.removeEventListener(type, callback, options));
      },
      stop() {
        if (stopped) return;
        stopped = true;
        for (const cancel of pending) cancel();
        for (const callback of cleanup.reverse()) callback();
        if (current === kit) current = null;
      },
      frames(step) {
        return new Promise((resolve, reject) => {
          let frame;
          const started = performance.now();
          let previous = started;
          const cancel = () => {
            cancelAnimationFrame(frame);
            pending.delete(cancel);
            reject(new EventStopped("Earthquake stopped"));
          };
          const tick = (now) => {
            if (stopped) return cancel();
            try {
              if (step({ elapsed: now - started, dt: Math.min(50, now - previous) }) === false) {
                pending.delete(cancel);
                resolve();
                return;
              }
            } catch (error) {
              pending.delete(cancel);
              reject(error);
              return;
            }
            previous = now;
            frame = requestAnimationFrame(tick);
          };
          pending.add(cancel);
          frame = requestAnimationFrame(tick);
        });
      },
      wait: (duration) => kit.frames(({ elapsed }) => elapsed < duration),
      async animate(element, keyframes, timing) {
        if (stopped) throw new EventStopped("Earthquake stopped");
        const animation = element.animate(keyframes, timing);
        const cancel = () => animation.cancel();
        pending.add(cancel);
        try {
          await animation.finished;
        } catch (error) {
          if (stopped) throw new EventStopped("Earthquake stopped");
          throw error;
        } finally {
          pending.delete(cancel);
          animation.cancel();
        }
      },
      spawn(callback) {
        Promise.resolve()
          .then(() => {
            if (!stopped) return callback();
          })
          .catch((error) => {
            if (isStopError(error)) return;
            kit.stop();
            console.error("[Rohin OS] Earthquake background work failed", error);
          });
      },
      layer(className) {
        const layer = document.createElement("div");
        layer.className = `earthquake-layer ${className}`;
        layer.setAttribute("aria-hidden", "true");
        document.body.append(layer);
        cleanup.push(() => layer.remove());
        return layer;
      },
    };
    kit.listen(window, "pagehide", kit.stop);
    kit.listen(window, "resize", kit.stop);
    // End before a game control handles the same input. Never consume its input.
    const protectGame = (event) => {
      if (
        event.target.closest?.(gameWindows) ||
        (event.type === "keydown" && window.homeWindows.getActiveWindow()?.matches(gameWindows))
      )
        kit.stop();
    };
    kit.listen(document, "pointerdown", protectGame, true);
    kit.listen(document, "keydown", protectGame, true);
    kit.spawn(() =>
      kit.frames(() => {
        if (window.homeEventPrompts.canStartEarthquake()) return true;
        kit.stop();
        return false;
      }),
    );
    return kit;
  };

  const run = async () => {
    stop();
    if (!window.homeEventPrompts.canStartEarthquake()) return;
    const kit = createRun();
    current = kit;
    try {
      kit.displace = window.homeEventDisplacement.createDisplace(kit);
      kit.crew = window.homeEventCarryingCrew.createCrew(kit);
      const scene = kit.layer("earthquake-scene");
      const dustLayer = kit.layer("earthquake-dust-layer");
      dustLayer.style.setProperty("--earthquake-layer-z", "9400");
      kit.fx = {
        dust: async (x, y, { count = 6 } = {}) => {
          await Promise.all(
            Array.from({ length: kit.reducedMotion ? 1 : count }, async () => {
              const grain = document.createElement("span");
              grain.className = "earthquake-dust";
              grain.style.left = `${Math.round(x - 2)}px`;
              grain.style.top = `${Math.round(y - 2)}px`;
              grain.style.background = kit.pick(["#d8cdb8", "#b9ad97", "#f1ead9", "#8f8676"]);
              dustLayer.append(grain);
              try {
                if (kit.reducedMotion) {
                  grain.style.scale = "2";
                  await kit.animate(grain, [{ opacity: 0.8 }, { opacity: 0 }], { duration: 260 });
                } else {
                  const dx = Math.round(kit.between(-1, 1) * 22);
                  const dy = Math.round(-kit.between(0.2, 1) * 22 * 0.7);
                  const size = kit.pick([1, 1, 2]);
                  await kit.animate(
                    grain,
                    [
                      { translate: "0px 0px", scale: String(size), opacity: 0.95 },
                      { translate: `${dx}px ${dy}px`, scale: String(size + 1), opacity: 0 },
                    ],
                    {
                      duration: 520 * kit.between(0.7, 1),
                      easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
                    },
                  );
                }
              } finally {
                grain.remove();
              }
            }),
          );
        },
      };
      const pool = [...kit.displace.candidates().icons];
      const draw = () =>
        kit.displace.take(pool.splice(Math.floor(kit.random() * pool.length), 1)[0]);
      const picks = [];
      while (picks.length < 3 && pool.length) picks.push(draw());
      /** The icons that fell, in landing order. */
      const fallen = [];
      // An icon with nowhere clear below it to land stays in its slot; another takes its turn.
      const drop = async (first) => {
        for (let handle = first; ; handle = draw()) {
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
