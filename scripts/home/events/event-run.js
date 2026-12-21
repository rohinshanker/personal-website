(() => {
  class EventStopped extends Error {}
  const isStopError = (error) => error instanceof EventStopped;
  const gameWindows =
    '[data-app-window="minesweeper"], [data-app-window="snake"], [data-app-window="solitaire"], [data-app-window="sudoku"]';

  // Every asynchronous operation belongs to one run, including decorative work.
  const createRun = ({ car = false, scene = false } = {}) => {
    const label = scene ? "Wall breach" : car ? "Onett car" : "Earthquake";
    const cleanup = [];
    const pending = new Set();
    let stopped = false;
    const kit = {
      home: { neko: window.homeNeko, windows: window.homeWindows },
      speed: 1,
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
      },
      frames(step) {
        return new Promise((resolve, reject) => {
          let frame;
          const started = performance.now();
          let previous = started;
          const cancel = () => {
            cancelAnimationFrame(frame);
            pending.delete(cancel);
            reject(new EventStopped(`${label} stopped`));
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
        if (stopped) throw new EventStopped(`${label} stopped`);
        const animation = element.animate(keyframes, timing);
        const cancel = () => animation.cancel();
        pending.add(cancel);
        try {
          await animation.finished;
        } catch (error) {
          if (stopped) throw new EventStopped(`${label} stopped`);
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
            console.error(`[Rohin OS] ${label} background work failed`, error);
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
    if (scene) return kit;
    // End before a game control handles the same input. Never consume its input.
    const protectGame = (event) => {
      if (car) return;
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
        if (
          car
            ? window.homeEventPrompts.canStartOnettCar()
            : window.homeEventPrompts.canStartEarthquake()
        )
          return true;
        kit.stop();
        return false;
      }),
    );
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

    return kit;
  };

  window.homeEventRun = Object.freeze({ createRun, isStopError });
})();
