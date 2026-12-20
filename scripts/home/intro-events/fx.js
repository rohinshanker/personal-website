// The intro stage's effects for intro events on the real desktop: pixel claw
// marks, the tap ring, landing dust, a struck window's jolt, the capped ground
// shake and the flash. Ported from the startup-animation prototype's
// shared/scenes/cameos.js (clawMarks, dust, spark, APOSTLE_HIT), whose cats
// dismiss its alert windows, and shared/stage.js (shake, washScreen). A scene
// makes one set per run with createFx; the scene removes whatever is still
// drawn when it ends.
(() => {
  const CHROME_COLORS = Object.freeze(["#ffffff", "#c0c0c0", "#808080"]);
  const DUST_COLORS = Object.freeze(["#ffffff", "#e8f6c8", "#b9de86"]);
  // Claw marks: three chunky slashes with a one-cell shadow on a 15-cell grid.
  const CLAW_CELLS = 15;
  const CLAW_SCALE = 3;
  const CLAW_MS = 640;
  const CLAW_INSET_MAX = 26;
  const CLAW_SLIDE = 0.2;
  const HIT = Object.freeze([
    { translate: "0 0" },
    { translate: "-4px 2px" },
    { translate: "4px -2px" },
    { translate: "-3px -1px" },
    { translate: "0 0" },
  ]);
  // Rule 7 of the round-two brief, kept page-wide here so no event can break it.
  const FLASH_GAP_MS = 350;
  const FLASH_PEAK_MAX = 0.35;
  const FLASH_MS_MAX = 400;
  const SHAKE_AMPLITUDE_MAX = 6;
  const SHAKE_MS_MAX = 400;
  // The ground's decaying steps, as shares of the amplitude; y is half of x.
  const SHAKE_STEPS = Object.freeze([1, -0.75, 0.6, -0.45, 0.32, -0.2, 0.1, 0]);
  // What a shake moves: the desktop layer (icons, the bed), cats and their
  // trail. Windows are never moved, so a game in progress holds still.
  const GROUND = ".desktop, .desktop-neko-cat, .intro-neko-actor, .desktop-neko-footprint";
  const GROUND_Z_INDEX = "0";
  const FX_Z_INDEX = "9999";
  const FLASH_Z_INDEX = "10003";

  let clawArt = null;
  let lastFlashAt = Number.NEGATIVE_INFINITY;
  let flashLit = false;
  // The page's running shake: a new one from any effect host replaces it.
  let groundShake = null;

  // One canvas cell per pixel of the claw-mark drawing, as a CSS image.
  function drawClaw() {
    const canvas = document.createElement("canvas");
    canvas.width = CLAW_CELLS;
    canvas.height = CLAW_CELLS;
    const context = canvas.getContext("2d");
    const cells = [];
    for (let slash = 0; slash < 3; slash += 1) {
      for (let step = 0; step < 11; step += 1) {
        const x = 6 + slash * 3 - Math.floor(step * 0.5);
        cells.push([x, 2 + step]);
        if (step >= 2 && step <= 8) cells.push([x + 1, 2 + step]);
      }
    }
    context.fillStyle = "rgba(0, 0, 0, 0.6)";
    for (const [x, y] of cells) context.fillRect(x + 1, y + 1, 1, 1);
    context.fillStyle = "#fff";
    for (const [x, y] of cells) context.fillRect(x, y, 1, 1);
    return `url("${canvas.toDataURL("image/png")}")`;
  }

  const between = (random, min, max) => min + random() * (max - min);

  // host: { add(element), own(animation), reduced, random }.
  function createFx(host) {
    const { reduced, random = Math.random } = host;

    function node(className, styles) {
      const element = document.createElement("span");
      element.className = className;
      element.setAttribute("aria-hidden", "true");
      Object.assign(element.style, {
        position: "fixed",
        left: "0",
        top: "0",
        pointerEvents: "none",
        zIndex: FX_Z_INDEX,
        ...styles,
      });
      return host.add(element);
    }

    // Runs keyframes on a node the effect owns and removes the node at the end.
    function play(element, keyframes, options) {
      const animation = host.own(element.animate(keyframes, options));
      animation.finished.then(
        () => element.remove(),
        () => element.remove(),
      );
      return animation;
    }

    // Pixel claw marks raked into a viewport rectangle on the side a cat
    // scratches from: drawn top to bottom in hard steps, held, then faded.
    // In the calm form they appear already drawn. `hold` keeps them drawn
    // that many ms longer before the fade.
    function clawMarks(rect, side, { hold = 0 } = {}) {
      const size = CLAW_CELLS * CLAW_SCALE;
      const slide = between(random, -CLAW_SLIDE, CLAW_SLIDE);
      const inset = Math.min(CLAW_INSET_MAX, rect.width / 4);
      const [x, y] = {
        right: [rect.right - inset, rect.top + rect.height * (0.5 + slide)],
        left: [rect.left + inset, rect.top + rect.height * (0.5 + slide)],
        top: [rect.left + rect.width * (0.5 + slide), rect.top + inset],
        bottom: [rect.left + rect.width * (0.5 + slide), rect.bottom - inset],
      }[side];
      clawArt ??= drawClaw();
      const mark = node("intro-fx-claw", {
        left: `${Math.round(x - size / 2)}px`,
        top: `${Math.round(y - size / 2)}px`,
        width: `${size}px`,
        height: `${size}px`,
        backgroundImage: clawArt,
        backgroundRepeat: "no-repeat",
        backgroundSize: "100% 100%",
        imageRendering: "pixelated",
        scale: side === "left" ? "-1 1" : "1 1",
      });
      // The cameo's eight hard steps of CLAW_MS: two to draw, four held, two
      // fading. A hold lengthens the held part only.
      const step = CLAW_MS / 8;
      const duration = CLAW_MS + hold;
      const at = (ms) => ms / duration;
      const keyframes = reduced
        ? [
            { opacity: 1, offset: 0 },
            { opacity: 1, offset: at(CLAW_MS * 0.7 + hold), easing: "step-end" },
            { opacity: 0 },
          ]
        : [
            { clipPath: "inset(0 0 100% 0)", opacity: 1, easing: "steps(2, end)" },
            { clipPath: "inset(0 0 0 0)", opacity: 1, offset: at(step * 2), easing: "step-end" },
            { opacity: 5 / 6, offset: at(step * 6 + hold), easing: "step-end" },
            { opacity: 5 / 12, offset: at(step * 7 + hold), easing: "step-end" },
            { clipPath: "inset(0 0 0 0)", opacity: 0 },
          ];
      play(mark, keyframes, { duration, fill: "forwards" });
      return mark;
    }

    // Square chips thrown out of (x, y), stepped, falling as they fade.
    function dust(
      x,
      y,
      {
        count = 6,
        colors = DUST_COLORS,
        reach = [16, 42],
        angle = [Math.PI * 1.08, Math.PI * 1.92],
        size = [4, 6],
        ms = [300, 460],
        drop = 12,
      } = {},
    ) {
      if (reduced) return;
      for (let index = 0; index < count; index += 1) {
        const theta = between(random, angle[0], angle[1]);
        const distance = between(random, reach[0], reach[1]);
        const edge = Math.round(between(random, size[0], size[1]) / 2) * 2;
        const dx = Math.round(Math.cos(theta) * distance);
        const dy = Math.round(Math.sin(theta) * distance);
        const chip = node("intro-fx-chip", {
          left: `${Math.round(x - edge / 2)}px`,
          top: `${Math.round(y - edge / 2)}px`,
          width: `${edge}px`,
          height: `${edge}px`,
          background: colors[Math.floor(random() * colors.length) % colors.length],
          boxShadow: "1px 1px 0 rgba(0, 0, 0, 0.35)",
        });
        play(
          chip,
          [
            { translate: "0 0", opacity: 1 },
            { translate: `${dx}px ${dy}px`, opacity: 1, offset: 0.68 },
            { translate: `${Math.round(dx * 1.12)}px ${dy + drop}px`, opacity: 0 },
          ],
          { duration: between(random, ms[0], ms[1]), easing: "steps(6, end)", fill: "forwards" },
        );
      }
    }

    // A small ring of chips flying apart where a paw tapped.
    function tapRing(point, { count = 8, reach = 14 } = {}) {
      if (reduced) return;
      for (let index = 0; index < count; index += 1) {
        const theta = (index / count) * Math.PI * 2;
        const chip = node("intro-fx-chip", {
          left: `${Math.round(point.x - 1.5)}px`,
          top: `${Math.round(point.y - 1.5)}px`,
          width: "3px",
          height: "3px",
          background: CHROME_COLORS[0],
          boxShadow: "1px 1px 0 rgba(0, 0, 0, 0.45)",
        });
        play(
          chip,
          [
            { translate: "0 0", opacity: 1 },
            {
              translate: `${Math.round(Math.cos(theta) * reach)}px ${Math.round(Math.sin(theta) * reach)}px`,
              opacity: 0,
            },
          ],
          { duration: 200, easing: "steps(4, end)", fill: "forwards" },
        );
      }
    }

    // A struck window or icon jolts on top of whatever transform it already has.
    function hit(element) {
      if (reduced || !element?.isConnected) return null;
      return host.own(
        element.animate(HIT, { duration: 160, easing: "steps(4, end)", composite: "add" }),
      );
    }

    // A copy of the body's wallpaper behind the desktop layer, so the ground
    // itself can move while the body and its windows stay put.
    function wallpaperCopy() {
      const element = document.createElement("div");
      const body = window.getComputedStyle(document.body);
      element.className = "intro-fx-ground";
      element.setAttribute("aria-hidden", "true");
      Object.assign(element.style, {
        position: "fixed",
        inset: "0",
        pointerEvents: "none",
        zIndex: GROUND_Z_INDEX,
        backgroundImage: body.backgroundImage,
        backgroundSize: body.backgroundSize,
        backgroundPosition: body.backgroundPosition,
        backgroundRepeat: body.backgroundRepeat,
      });
      host.add(element);
      document.body.prepend(element);
      return element;
    }

    // A short decaying rumble of the ground: the wallpaper, the desktop layer
    // with its icons, the cats and their prints. Windows and the body never
    // move. Capped in size and length; one at a time page-wide, the latest
    // replacing a running one. Returns the wallpaper's animation, or null in
    // the calm form.
    function shake({ amplitude = 4, duration = 180 } = {}) {
      if (reduced) return null;
      groundShake?.stop();
      const a = Math.min(SHAKE_AMPLITUDE_MAX, Math.max(0, amplitude));
      const keyframes = [
        { translate: "0 0", easing: "step-end" },
        ...SHAKE_STEPS.map((share, index) => ({
          translate: `${Math.round(a * share)}px ${Math.round(a * share * (index % 2 ? 0.5 : -0.5))}px`,
          easing: "step-end",
        })),
      ];
      const options = {
        duration: Math.min(SHAKE_MS_MAX, duration),
        easing: "linear",
        composite: "add",
      };
      const ground = wallpaperCopy();
      const nested = (element) => element.parentElement?.closest(GROUND);
      const targets = [
        ground,
        ...Array.from(document.querySelectorAll(GROUND)).filter((element) => !nested(element)),
      ];
      const animations = targets.map((target) => host.own(target.animate(keyframes, options)));
      const current = {
        stop() {
          for (const animation of animations) animation.cancel();
        },
      };
      groundShake = current;
      const settle = () => {
        ground.remove();
        if (groundShake === current) groundShake = null;
      };
      animations[0].finished.then(settle, settle);
      return animations[0];
    }

    // A low white wash of the screen. Left out, returning null, in the calm form
    // and when any intro event lit one less than FLASH_GAP_MS ago or one is lit.
    function flash({ peak = 0.25, duration = 220 } = {}) {
      const now = performance.now();
      if (reduced || flashLit || now - lastFlashAt < FLASH_GAP_MS) return null;
      lastFlashAt = now;
      flashLit = true;
      const wash = node("intro-fx-flash", {
        inset: "0",
        width: "100vw",
        height: "100vh",
        background: "#ffffff",
        opacity: "0",
        zIndex: FLASH_Z_INDEX,
      });
      const animation = play(
        wash,
        [{ opacity: 0 }, { opacity: Math.min(FLASH_PEAK_MAX, peak), offset: 0.15 }, { opacity: 0 }],
        { duration: Math.min(FLASH_MS_MAX, duration), easing: "ease-out" },
      );
      const unlit = () => {
        flashLit = false;
      };
      animation.finished.then(unlit, unlit);
      return animation;
    }

    return Object.freeze({ clawMarks, dust, tapRing, hit, shake, flash });
  }

  window.IntroFx = Object.freeze({
    createFx,
    CHROME_COLORS,
    DUST_COLORS,
    FLASH_GAP_MS,
    FLASH_PEAK_MAX,
  });
})();
