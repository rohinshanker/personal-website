// Comet, shooting stars and simulated repository terminals.
(() => {
  const { define, load } = window.IntroEvents;
  const WISH_ALERT = Object.freeze({
    id: "make-a-wish",
    label: "Make a wish",
    icon: "assets/app-icons/ico/world_star.ico",
    body: "Make a wish!",
  });
  /** The comet's arc as screen fractions: in from the right, over the top, out to the left. */
  const COMET_ARCS = Object.freeze({
    wide: [
      [1.08, 0.3],
      [0.52, -0.06],
      [-0.1, 0.26],
    ],
    compact: [
      [1.16, 0.2],
      [0.5, -0.03],
      [-0.16, 0.18],
    ],
  });
  /** Shooting stars in ones and twos, the near ones larger (intro `SHOWERS`). */
  const WISH_SHOWERS = Object.freeze([
    { at: 0, count: 2 },
    { at: 750, count: 2, near: true },
    { at: 1600, count: 3 },
    { at: 2500, count: 2, near: true },
  ]);
  async function kit(ctx) {
    await Promise.all([load("sky-paint"), load("sky-fx")]);
    ctx.signal.throwIfAborted();
    return { paint: window.IntroSkyPaint, fx: window.IntroSkyFx };
  }
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const freshSeed = () => Math.floor(Math.random() * 0xffffffff);

  /** Fades `element` in, holds it, and fades it out: the calm form of a pass. */
  async function glimmer(ctx, element, ms, peak = 1) {
    await ctx.animate(
      element,
      [
        { opacity: 0 },
        { opacity: peak, offset: 0.3 },
        { opacity: peak, offset: 0.7 },
        { opacity: 0 },
      ],
      ms,
    );
    element.style.opacity = "0";
  }

  // --- C29 · Distant comet ------------------------------------------------------

  async function distantComet(ctx) {
    const { paint, fx } = await kit(ctx);
    const { width, height } = viewport();
    const compact = width < 600;
    const px = compact ? 2 : 3;
    const left = -Math.round(width * 0.16);
    const surface = paint.createPixelSurface({
      cols: Math.ceil((width * 1.32) / px),
      rows: Math.ceil((height * 0.42) / px),
      px,
    });
    Object.assign(surface.canvas.style, { left: `${left}px`, top: "0px" });
    surface.canvas.dataset.part = "Distant comet";
    fx.layer(ctx, surface.canvas);
    const path = paint.createCometPath({
      width,
      height,
      px,
      left,
      top: 0,
      points: compact ? COMET_ARCS.compact : COMET_ARCS.wide,
    });
    if (ctx.reduced) {
      paint.paintComet(surface, path, path.apexAt);
      await glimmer(ctx, surface.canvas, 3200, 0.9);
    } else {
      const ms = compact ? 6000 : 7500;
      await fx.frames(ctx, ms, (elapsed) => paint.paintComet(surface, path, elapsed / ms));
    }
    surface.canvas.remove();
    return wish(ctx);
  }

  // --- Wish dialog and C31 · Shooting stars --------------------------------------

  /** Opens the production system alert and waits for the visitor to clear it. */
  async function wish(ctx) {
    const prompts = window.homeEventPrompts;
    const win = prompts?.debugSystemAlertWindow;
    if (!win || prompts.isDebugSystemAlertVisible()) return "Another system alert is open.";
    const [alert] = window.rohinSystemAlerts.normalizeDefinitions([WISH_ALERT]);
    const prior = prompts.getDebugSystemAlertSession();
    if (!prompts.showDebugSystemAlert(alert)) return "The system alert could not open.";
    ctx.clean(() => {
      const session = prompts.getDebugSystemAlertSession();
      const visible = prompts.isDebugSystemAlertVisible();
      const ownsVisible = session === prior + 1 && win.dataset.alertId === alert.id && visible;
      const ownsPending = session === prior && !visible;
      if (ownsVisible || ownsPending) prompts.closeDebugSystemAlert();
    });
    // A cold page loads the event stylesheet before the alert shows.
    for (let attempt = 0; attempt < 100 && !prompts.isDebugSystemAlertVisible(); attempt += 1) {
      await ctx.wait(50);
    }
    while (prompts.isDebugSystemAlertVisible() && win.dataset.alertId === alert.id) {
      await ctx.wait(100);
    }
    return "";
  }

  async function makeAWish(ctx) {
    const { paint, fx } = await kit(ctx);
    const { width, height } = viewport();
    const px = width < 600 ? 3 : 4;
    const surface = paint.createSurface({ width, height: Math.ceil(height * 0.6), px });
    surface.canvas.dataset.part = "Shooting stars";
    fx.layer(ctx, surface.canvas);
    const random = paint.createRandom(freshSeed());
    const windows = fx.openWindowRects();
    const behindWindow = (x, y) =>
      windows.some(
        (rect) =>
          x > rect.left - 10 && x < rect.right + 10 && y > rect.top - 10 && y < rect.bottom + 10,
      );
    // Open sky first; a sky the windows cover entirely still gets its streaks.
    const planned = paint.planStreaks({ width, height }, random, WISH_SHOWERS, behindWindow);
    const streaks = planned.length
      ? planned
      : paint.planStreaks({ width, height }, random, WISH_SHOWERS);
    let stars;
    if (ctx.reduced) {
      // Every streak at its full length, still; the sky glimmers once.
      for (const streak of streaks) {
        const fullAt = streak.start + Math.min(streak.burn, streak.length / streak.speed);
        paint.drawStreaks(surface.ctx, [streak], fullAt, px);
      }
      stars = glimmer(ctx, surface.canvas, 1800);
    } else {
      stars = fx.frames(ctx, paint.streaksEnd(streaks), (elapsed) => {
        surface.clear();
        paint.drawStreaks(surface.ctx, streaks, elapsed, px);
      });
    }
    await stars;
    return "";
  }

  // --- C42 · Source terminal ------------------------------------------------------

  async function sourceTerminal(ctx) {
    await load("sky-terminal");
    ctx.signal.throwIfAborted();
    const terminal = window.IntroSkyTerminal;
    const programs = terminal.choosePrograms(Math.random);
    const runs = programs.map(async (program, index) => {
      await ctx.wait(index * terminal.OPEN_OFFSET_MS);
      ctx.signal.throwIfAborted();
      await terminal.runProgram(ctx, program, index, programs.length);
    });
    await Promise.all(runs);
    return "";
  }

  window.IntroSkyCometSource = distantComet.toString();

  define("C29", distantComet, "sky");
  define("C31", makeAWish, "sky");
  define("C42", sourceTerminal, "sky");
})();
