// Scene-owned sky layers and cancellable animation frames.
(() => {
  /**
   * Calls `update(elapsedMs, dtMs)` on every animation frame for `ms`, then once
   * more with `ms`. Rejects with the run's abort reason and stops at once.
   */
  function frames(ctx, ms, update) {
    ctx.signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const start = performance.now();
      let last = start;
      let raf = 0;
      const abort = () => {
        window.cancelAnimationFrame(raf);
        reject(ctx.signal.reason);
      };
      ctx.signal.addEventListener("abort", abort, { once: true });
      const step = () => {
        const now = performance.now();
        const elapsed = Math.min(ms, now - start);
        try {
          update(elapsed, Math.max(0, now - last));
        } catch (error) {
          ctx.signal.removeEventListener("abort", abort);
          reject(error);
          return;
        }
        last = now;
        if (elapsed < ms) raf = window.requestAnimationFrame(step);
        else {
          ctx.signal.removeEventListener("abort", abort);
          resolve();
        }
      };
      raf = window.requestAnimationFrame(step);
    });
  }

  /** Adds a click-through sky layer behind desktop icons and windows. */
  function layer(ctx, element) {
    element.setAttribute("aria-hidden", "true");
    Object.assign(element.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: "0",
    });
    ctx.add(element);
    document.body.prepend(element);
    return element;
  }

  /** Rectangles of every window the visitor can see. */
  const openWindowRects = () =>
    [...document.querySelectorAll(".window")]
      .filter(
        (win) =>
          !win.classList.contains("is-hidden") &&
          win.getAttribute("aria-hidden") !== "true" &&
          !win.hidden,
      )
      .map((win) => win.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);

  window.IntroSkyFx = Object.freeze({ frames, layer, openWindowRects });
})();
