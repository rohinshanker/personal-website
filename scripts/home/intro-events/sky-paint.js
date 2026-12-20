// Pixel painters for the comet and shooting stars.
(() => {
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  /** Progress of `value` through [from, to], clamped to 0..1. */
  const ramp = (from, to, value) => clamp((value - from) / (to - from), 0, 1);

  const BAYER = Object.freeze([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
  /** Ordered-dither threshold in (0, 1) for an art pixel. */
  const threshold = (x, y) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
  /** Noise in [0, 1) from an integer, for per-frame texture. */
  const hash = (value) => {
    let h = Math.imul(value | 0, 0x9e3779b1) ^ 0x85ebca6b;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  };
  const hash2 = (x, y) => hash(Math.imul(x, 73856093) ^ Math.imul(y, 19349663));
  const fray = (x, y) => 0.5 * threshold(x, y) + 0.5 * hash2(x, y);

  /** A seeded generator (mulberry32) so one run's plan is repeatable. */
  const createRandom = (seed) => {
    let state = seed >>> 0;
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { next, between: (low, high) => low + (high - low) * next() };
  };

  /** "#rrggbb" as the little-endian word an ImageData Uint32 view stores. */
  const word = (color, alpha = 255) => {
    const value = Number.parseInt(color.slice(1), 16);
    return ((alpha << 24) | ((value & 0xff) << 16) | (value & 0xff00) | (value >> 16)) >>> 0;
  };

  const canvasElement = (cols, rows, px) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cols));
    canvas.height = Math.max(1, Math.round(rows));
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "fixed",
      width: `${canvas.width * px}px`,
      height: `${canvas.height * px}px`,
      imageRendering: "pixelated",
      pointerEvents: "none",
    });
    return canvas;
  };

  /** A canvas painted through a 32-bit pixel view and pushed with one putImageData. */
  const createPixelSurface = ({ cols, rows, px }) => {
    const canvas = canvasElement(cols, rows, px);
    const context = canvas.getContext("2d");
    const image = context.createImageData(canvas.width, canvas.height);
    return {
      canvas,
      pixels: new Uint32Array(image.data.buffer),
      cols: canvas.width,
      rows: canvas.height,
      flush: () => context.putImageData(image, 0, 0),
    };
  };

  /**
   * A canvas over a viewport box, each canvas pixel `px` CSS px. Drawing helpers
   * take CSS coordinates relative to the viewport.
   */
  const createSurface = ({ left = 0, top = 0, width, height, px }) => {
    const canvas = canvasElement(Math.ceil(width / px), Math.ceil(height / px), px);
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const { width: w, height: h } = canvas;
    return {
      canvas,
      ctx,
      px,
      w,
      h,
      left,
      top,
      clear: () => ctx.clearRect(0, 0, w, h),
    };
  };

  // --- Comet (Draft E's "small arcing comet") ---------------------------------

  const COMET_TONES = Object.freeze(
    ["#3c3296", "#5a52cc", "#468cec", "#7adcfa", "#c8f5ff", "#ffffff"].map((c) => word(c)),
  );
  /** A dark rim under the coma so the comet reads against the bright day sky. */
  const COMET_RIM = word("#1d1850", 150);
  const COMET_SAMPLES = 256;

  /**
   * The comet's arc in art pixels of a surface whose top-left is CSS (`left`,
   * `top`): a quadratic curve through three screen fractions, measured by arc
   * length so the head flies at an even speed, with a tail of a quarter of it.
   */
  const createCometPath = ({ width, height, px, left, top, points }) => {
    const [from, over, to] = points.map(([x, y]) => ({
      x: (x * width - left) / px,
      y: (y * height - top) / px,
    }));
    const curve = (t) => ({
      x: (1 - t) ** 2 * from.x + 2 * t * (1 - t) * over.x + t * t * to.x,
      y: (1 - t) ** 2 * from.y + 2 * t * (1 - t) * over.y + t * t * to.y,
    });
    const lengths = new Float32Array(COMET_SAMPLES + 1);
    for (let index = 1; index <= COMET_SAMPLES; index += 1) {
      const a = curve((index - 1) / COMET_SAMPLES);
      const b = curve(index / COMET_SAMPLES);
      lengths[index] = lengths[index - 1] + Math.hypot(b.x - a.x, b.y - a.y);
    }
    const span = lengths[COMET_SAMPLES];
    const tail = span * 0.24;
    /** The point `distance` along the arc, with the unit direction of flight there. */
    const along = (distance) => {
      let index = 1;
      while (index < COMET_SAMPLES && lengths[index] < distance) index += 1;
      const t = (index - 1 + ramp(lengths[index - 1], lengths[index], distance)) / COMET_SAMPLES;
      const here = curve(t);
      const ahead = curve(Math.min(1, t + 1 / COMET_SAMPLES));
      const behind = curve(Math.max(0, t - 1 / COMET_SAMPLES));
      const length = Math.hypot(ahead.x - behind.x, ahead.y - behind.y) || 1;
      return { ...here, dx: (ahead.x - behind.x) / length, dy: (ahead.y - behind.y) / length };
    };
    return {
      span,
      tail,
      along,
      /** The head's distance along the arc at `progress`; it flies on past the end by its tail. */
      headAt: (progress) => clamp(progress, 0, 1) * (span + tail),
      /** Progress at which the head tops the arc. */
      apexAt: (() => {
        const apexT = clamp((from.y - over.y) / (from.y - 2 * over.y + to.y), 0, 1);
        return lengths[Math.round(apexT * COMET_SAMPLES)] / (span + tail);
      })(),
    };
  };

  /** Paints the comet at `progress` (0–1): a fraying wedge of tail, sparks and a twinkling coma. */
  const paintComet = (surface, path, progress) => {
    const { pixels, cols, rows } = surface;
    pixels.fill(0);
    const plot = (x, y, color) => {
      const col = Math.round(x);
      const row = Math.round(y);
      if (col >= 0 && row >= 0 && col < cols && row < rows) pixels[row * cols + col] = color;
    };
    const head = path.headAt(progress);
    const tick = Math.floor(progress * 60);
    for (let behind = Math.min(path.tail, head); behind >= 0; behind -= 0.5) {
      const distance = head - behind;
      if (distance > path.span) continue;
      const age = behind / path.tail;
      const at = path.along(distance);
      const half = 0.6 + 2.6 * (1 - age) ** 0.8;
      for (let across = -Math.ceil(half); across <= Math.ceil(half); across += 1) {
        const edge = Math.abs(across) / half;
        if (edge > 1) continue;
        const col = Math.round(at.x - at.dy * across);
        const row = Math.round(at.y + at.dx * across);
        const density = (1 - edge ** 1.5) * (1 - age) ** 0.9;
        if (density * 1.3 <= fray(col, row)) continue;
        const heat = (1 - edge * 0.7) * (1 - age) ** 0.7;
        plot(
          col,
          row,
          COMET_TONES[clamp(Math.floor(heat * 5 + threshold(col + 2, row + 1)), 0, 4)],
        );
      }
      const spark = Math.floor(distance);
      if (hash(spark * 7 + 13) < 0.05 && hash(spark + tick * 31) < 0.6 * (1 - age)) {
        const side = (hash(spark + 97) - 0.5) * 2 * (half + 2);
        plot(at.x - at.dy * side, at.y + at.dx * side, COMET_TONES[5]);
      }
    }
    if (head <= path.span) {
      const centre = path.along(head);
      const x0 = Math.round(centre.x);
      const y0 = Math.round(centre.y);
      for (let dy = -5; dy <= 5; dy += 1) {
        for (let dx = -5; dx <= 5; dx += 1) {
          const distance = Math.hypot(dx, dy);
          if (distance > 4.2 && distance <= 5.2) plot(x0 + dx, y0 + dy, COMET_RIM);
          else if (distance <= 1.5) plot(x0 + dx, y0 + dy, COMET_TONES[5]);
          else if (distance <= 2.3) plot(x0 + dx, y0 + dy, COMET_TONES[4]);
          else if (distance <= 4.2 && 1 - (distance - 2.3) / 1.9 > threshold(x0 + dx, y0 + dy)) {
            plot(x0 + dx, y0 + dy, COMET_TONES[3]);
          }
        }
      }
      const arm = 4 + (tick & 1);
      for (let step = 2; step <= arm; step += 1) {
        const color = COMET_TONES[step > 3 ? 4 : 5];
        plot(x0 + step, y0, color);
        plot(x0 - step, y0, color);
        plot(x0, y0 + step, color);
        plot(x0, y0 - step, color);
      }
    }
    surface.flush();
  };

  // --- Shooting stars ----------------------------------------------------------

  const METEOR_TONES = Object.freeze(["#ffffff", "#e6f6ff", "#9fd4ff", "#6f86e8"]);
  /** The lowest a streak may get, as a share of the viewport height: the upper sky only. */
  const STREAK_FLOOR = 0.55;
  const STREAK_TRIES = 24;
  /** How much of the shortest streak must burn in open sky before it passes behind a window. */
  const OPEN_SHARE = 0.5;
  /** The step, in CSS px, at which a streak's path is checked against open windows. */
  const CLEAR_STEP = 6;

  /** How far a streak from (x, y) along (dx, dy) runs before `blocked`, up to `limit`. */
  const clearRun = (x, y, dx, dy, limit, blocked) => {
    let clear = 0;
    for (let run = 0; run < limit + CLEAR_STEP; run += CLEAR_STEP) {
      const at = Math.min(run, limit);
      if (blocked(x + dx * at, y + dy * at)) return clear;
      clear = at;
    }
    return clear;
  };

  /**
   * Plans every streak of the given showers ({ at, count, near }) up front. A
   * streak kindles at one point, runs down and sideways for `burn` ms and its
   * train then closes up on the spot. Its whole path lies in the upper viewport.
   * It kindles in open sky, clear of `blocked` points (the open windows), and
   * may then cross behind a window: down-left first, mirrored when that has no
   * open room.
   */
  const planStreaks = ({ width, height }, random, showers, blocked = () => false) => {
    const unit = Math.max(width, height * 0.9);
    const shortest = 0.09 * unit;
    const streaks = [];
    for (const shower of showers) {
      const heading = (random.between(142, 160) * Math.PI) / 180;
      const originX = random.between(0.3, 0.92);
      const originY = random.between(0.05, 0.2);
      const scale = shower.near ? 1.4 : 1;
      let delay = 0;
      for (let index = 0; index < shower.count; index += 1) {
        for (let attempt = 0; attempt < STREAK_TRIES; attempt += 1) {
          const x = clamp(originX + random.between(-0.3, 0.3), 0.06, 0.96) * width;
          const y = clamp(originY + random.between(-0.04, 0.1), 0.03, 0.3) * height;
          const speed = random.between(0.5, 0.75) * scale * (unit / 1280);
          const length = random.between(56, 96) * scale;
          const reach = random.between(0.17, 0.3) * scale * unit;
          const angle = heading + random.between(-0.05, 0.05);
          const flight = [angle, Math.PI - angle]
            .map((theta) => {
              const dx = Math.cos(theta);
              const dy = Math.sin(theta);
              const edge = dx < 0 ? (x - 0.04 * width) / -dx : (0.96 * width - x) / dx;
              const limit = Math.min(edge, (STREAK_FLOOR * height - y) / dy, reach);
              return { dx, dy, limit, open: clearRun(x, y, dx, dy, limit, blocked) };
            })
            .find((option) => option.limit >= shortest && option.open >= shortest * OPEN_SHARE);
          if (!flight) continue;
          streaks.push({
            x,
            y,
            dx: flight.dx,
            dy: flight.dy,
            speed,
            length: Math.min(flight.limit * 0.8, length),
            burn: flight.limit / speed,
            start: shower.at + delay,
            big: Boolean(shower.near),
          });
          delay += random.between(140, 420);
          break;
        }
      }
    }
    return streaks;
  };

  /** When the last train has closed up, in ms from the plan's start. */
  const streaksEnd = (streaks) =>
    streaks.reduce((end, s) => Math.max(end, s.start + s.burn + s.length / s.speed), 0);

  /** Draws the streaks alive at `now` ms on an art-pixel canvas of `px` CSS px per pixel. */
  const drawStreaks = (ctx, streaks, now, px) => {
    for (const streak of streaks) {
      const age = now - streak.start;
      if (age < 0 || age >= streak.burn + streak.length / streak.speed) continue;
      const speed = streak.speed / px;
      const length = streak.length / px;
      const flown = speed * Math.min(age, streak.burn);
      const shed = Math.min(flown, Math.max(0, speed * age - length));
      const spent = age > streak.burn;
      const headX = streak.x / px + streak.dx * flown;
      const headY = streak.y / px + streak.dy * flown;
      for (let step = Math.round(flown - shed); step >= 0; step -= 1) {
        const along = step / length;
        // The train thins toward its far end: every pixel, then every second, then every third.
        if (along > 0.7 && step % 3 !== 0) continue;
        if (along > 0.38 && along <= 0.7 && step % 2 !== 0) continue;
        const head = step === 0 && !spent;
        ctx.fillStyle = METEOR_TONES[head ? 0 : along < 0.22 && !spent ? 1 : along < 0.55 ? 2 : 3];
        const size = head && age > 90 && streak.big ? 2 : 1;
        ctx.fillRect(
          Math.round(headX - streak.dx * step),
          Math.round(headY - streak.dy * step),
          size,
          size,
        );
      }
    }
  };

  window.IntroSkyPaint = Object.freeze({
    clamp,
    lerp,
    ramp,
    createRandom,
    createPixelSurface,
    createSurface,
    createCometPath,
    paintComet,
    planStreaks,
    streaksEnd,
    drawStreaks,
  });
})();
