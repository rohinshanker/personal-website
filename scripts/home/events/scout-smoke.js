((root) => {
  // SOOT_PUFF_CELLS and SOOT_PUFF_SHAPES: six blobs side by side.
  const SHEET = { width: 96, height: 48, shapes: 6 };
  // What a cell holds, and the share of body and rim cells that are filled.
  const LEVEL = { clear: 0, rim: 1, body: 2, core: 3 };
  const DITHER = { body: 0.85, rim: 0.4 };
  // A puff over its life: its scale, and its opacity at each keyframe.
  const DRIFT = {
    scale: [0.45, 1.7],
    fade: [
      [0, 0],
      [0.14, 0.9],
      [0.68, 0.74],
      [1, 0],
    ],
  };
  /**
   * Gas white, the owner's choice: red, green, blue and alpha for the rim, the
   * body and the core. The soot event's blobs in round five's whites and
   * greys, the rim a grey edge that keeps a white puff readable on a pale
   * desktop.
   */
  const SHADES = [
    [138, 148, 160, 0.55],
    [217, 222, 227, 0.8],
    [255, 255, 255, 0.95],
  ];

  /** CSS `ease-out`, cubic-bezier(0, 0, 0.58, 1): progress at a share `p` of the time. */
  const easeOut = (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let pass = 0; pass < 24; pass += 1) {
      const s = (lo + hi) / 2;
      if (1.74 * s * s - 0.74 * s * s * s < p) lo = s;
      else hi = s;
    }
    const s = (lo + hi) / 2;
    return 3 * s * s - 2 * s * s * s;
  };

  /** A puff's opacity at a share `t` of its life: eased from keyframe to keyframe. */
  const fadeAt = (t) => {
    const next = Math.max(
      1,
      DRIFT.fade.findIndex(([at]) => at >= t),
    );
    const [from, a] = DRIFT.fade[next - 1];
    const [to, b] = DRIFT.fade[next];
    return a + (b - a) * easeOut((t - from) / (to - from));
  };

  /**
   * Where a puff is drawn now and how: its centre, its size (twice as wide as
   * tall) and its opacity. A puff is `{ x, y, dx, dy, age, life, size }`: born
   * at `x`, `y`, carried `dx`, `dy` over its life, and `size` tall before the
   * drift's scale, as the soot event's `--puff-size` is.
   */
  const frame = (puff) => {
    const t = Math.max(0, Math.min(1, puff.age / puff.life));
    const along = easeOut(t);
    const height = puff.size * (DRIFT.scale[0] + (DRIFT.scale[1] - DRIFT.scale[0]) * along);
    return {
      x: puff.x + puff.dx * along,
      y: puff.y + puff.dy * along,
      width: 2 * height,
      height,
      alpha: fadeAt(t),
    };
  };

  root.WallBreachScoutSmoke = { SHEET, LEVEL, DITHER, DRIFT, SHADES, easeOut, frame };
})(typeof window === "undefined" ? globalThis : window);
