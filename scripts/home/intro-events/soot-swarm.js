// Soot sprites, star candies and smoke for the intro events, ported from the
// intro's shared/soot.js and shared/soot-trail.js. The art is the site's own:
// sprites and sheets come from scripts/home/events/soot-sprites.js. Motion runs
// on one animation-frame loop per scene, and everything a kit makes is removed
// when its scene ends.
(() => {
  const BOIL_STEP_MS = 160;
  const BLINK_MS = [2400, 4800];
  const FRAMES_PER_SPRITE = 3;
  // Tremble: a whole-cell offset every 55–115 ms, with twitches and rare hops.
  const JITTER_MS = [55, 115];
  const JITTER_REACH = 0.06;
  const TWITCH_CHANCE = 0.18;
  const HOP_CHANCE = 0.06;
  const HOP_RISE = 0.22;
  const SCURRY_SPEED = 230;
  const FLEE_SPEED = 560;
  const ZIGZAG_REACH = 9;
  const ZIGZAG_RATE = 0.019;
  // A long frame (a background tab) must not teleport anything.
  const MAX_FRAME_MS = 64;
  const CANDY_LANDING = 0.72;
  const CANDY_DROP = [18, 72];
  const PUFF_SCALE = [0.45, 1.7];
  const SHED_CANDY_PX = 18;
  const SHED_GRAVITY = 1700;
  const SHED_AIR_MS = [240, 950];
  const SOOT_COLORS = ["#000000", "#1c1c1c", "#3a3a3a"];
  const LAYER_Z = "9998";

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const between = (low, high) => low + Math.random() * (high - low);
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const settled = (promise) =>
    Promise.resolve(promise).then(
      () => true,
      () => false,
    );

  /** The ground line: the top of the taskbar, or the bottom of the viewport. */
  function floorY() {
    const bar = document.querySelector(".taskbar");
    const top = bar?.getBoundingClientRect().top;
    return top > 0 ? top : window.innerHeight;
  }

  function spriteParts(plan, image) {
    const { geometry } = plan;
    const framePx = geometry.cells * geometry.cellPx;
    const el = document.createElement("span");
    el.className = "intro-soot";
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: `${plan.size}px`,
      height: `${plan.size}px`,
      pointerEvents: "none",
    });
    const body = document.createElement("span");
    Object.assign(body.style, { position: "absolute", inset: "0", display: "block" });
    const frame = document.createElement("span");
    const inset = `${(plan.size - framePx) / 2}px`;
    Object.assign(frame.style, {
      position: "absolute",
      left: inset,
      top: inset,
      width: `${framePx}px`,
      height: `${framePx}px`,
      backgroundImage: image,
      backgroundRepeat: "no-repeat",
      backgroundSize: `${plan.sheetWidth * geometry.cellPx}px ${plan.sheetHeight * geometry.cellPx}px`,
      imageRendering: "pixelated",
    });
    const positions = [];
    for (let index = 0; index < FRAMES_PER_SPRITE; index += 1) {
      positions.push(`${-(plan.originX + index * geometry.cells) * geometry.cellPx}px 0px`);
    }
    frame.style.backgroundPosition = positions[0];
    body.append(frame);
    el.append(body);
    return { el, body, frame, positions };
  }

  /**
   * A kit for one scene: `spawn` sprites, `dropCandy`, `placeCandy`,
   * `driftPuff`, `land`, `follow` and `dust`, all on one fixed layer that the
   * scene removes. `sizes` is the range of sprite body diameters in px.
   */
  function createSootKit(
    ctx,
    { sizes = [20, 30], capacity = 8, maxCandies = 40, maxPuffs = 14 } = {},
  ) {
    const art = window.homeEventSootSprites;
    const layer = document.createElement("div");
    layer.className = "intro-soot-layer";
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, {
      position: "fixed",
      inset: "0",
      overflow: "hidden",
      pointerEvents: "none",
      zIndex: LAYER_Z,
    });
    ctx.add(layer);
    const pack = art.drawSootSpritePack(
      Array.from({ length: capacity }, () => Math.round(between(sizes[0], sizes[1]))),
    );
    const sprites = [];
    const animations = new Set();
    const tickers = new Set();
    const shown = { candy: 0, puff: 0 };
    const caps = { candy: maxCandies, puff: maxPuffs };
    let nextPlan = 0;
    let raf = 0;
    let last = 0;
    let disposed = false;

    function loop(now) {
      const delta = Math.min(MAX_FRAME_MS, Math.max(0, now - last));
      last = now;
      for (const tick of [...tickers]) tick(delta);
      raf = tickers.size && !disposed ? window.requestAnimationFrame(loop) : 0;
    }

    /** Calls `tick(deltaMs)` every frame until the returned stop is called. */
    function onFrame(tick) {
      if (disposed) return () => {};
      tickers.add(tick);
      if (!raf) {
        last = performance.now();
        raf = window.requestAnimationFrame(loop);
      }
      return () => tickers.delete(tick);
    }

    /** Web Animation whose handle is cancelled with the scene; resolves false when cut short. */
    function play(node, keyframes, options) {
      // A flow that resumes after its scene ended must not move anything.
      if (disposed) return Promise.resolve(false);
      const animation = node.animate(keyframes, options);
      animations.add(animation);
      return animation.finished.then(
        () => {
          animations.delete(animation);
          animation.cancel();
          return !disposed;
        },
        () => {
          animations.delete(animation);
          return false;
        },
      );
    }

    // --- Sprites ---------------------------------------------------------------

    const bounds = () => ({
      left: 22,
      right: window.innerWidth - 22,
      top: 26,
      bottom: floorY() - 14,
    });

    function render(sprite) {
      const half = sprite.size / 2;
      const x = Math.round(sprite.x - half + sprite.jitterX);
      const y = Math.round(sprite.y - half + sprite.jitterY - sprite.lift);
      sprite.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }

    function settle(sprite, outcome) {
      const resolve = sprite.resolveMotion;
      sprite.resolveMotion = null;
      resolve?.(outcome);
    }

    function removeSprite(sprite) {
      if (!sprite.alive) return;
      sprite.alive = false;
      sprite.mode = "gone";
      sprite.el.remove();
      sprites.splice(sprites.indexOf(sprite), 1);
      settle(sprite, "gone");
      sprite.resolveGone();
    }

    function stepBoil(sprite, delta) {
      sprite.boilClock += delta;
      if (sprite.boilClock < BOIL_STEP_MS) return;
      sprite.boilStep += Math.floor(sprite.boilClock / BOIL_STEP_MS);
      sprite.boilClock %= BOIL_STEP_MS;
      const blink = (sprite.boilStep + sprite.blinkPhase) % sprite.blinkEvery === 0;
      const frame = blink ? 2 : sprite.still ? 0 : sprite.boilStep % 2;
      sprite.frame.style.backgroundPosition = sprite.positions[frame];
    }

    function stepJitter(sprite, delta) {
      if (sprite.still) return;
      sprite.jitterClock += delta;
      const cell = sprite.plan.geometry.cellPx;
      const snap = (value) => Math.round(value / cell) * cell;
      while (sprite.jitterClock >= sprite.jitterDue) {
        sprite.jitterClock -= sprite.jitterDue;
        sprite.jitterDue = between(...JITTER_MS);
        let reach = JITTER_REACH * sprite.size;
        if (Math.random() < TWITCH_CHANCE) reach *= 2;
        sprite.jitterX = snap(between(-reach, reach));
        sprite.jitterY = snap(between(-reach, reach));
        if (Math.random() < HOP_CHANCE) sprite.jitterY = -snap(HOP_RISE * sprite.size);
      }
    }

    const offScreen = (sprite) =>
      sprite.x < -sprite.size ||
      sprite.x > window.innerWidth + sprite.size ||
      sprite.y < -sprite.size ||
      sprite.y > window.innerHeight + sprite.size;

    function stepArc(sprite, delta) {
      const arc = sprite.arc;
      arc.elapsed += delta;
      const p = Math.min(1, arc.elapsed / arc.ms);
      sprite.x = arc.fromX + (arc.toX - arc.fromX) * p;
      // A fall accelerates; a hop rises and comes down along a parabola.
      sprite.y = arc.fromY + (arc.toY - arc.fromY) * (arc.fall ? p * p : p);
      sprite.lift = 4 * arc.apex * p * (1 - p);
      if (p < 1) return;
      sprite.lift = 0;
      sprite.mode = "idle";
      settle(sprite, "landed");
    }

    function stepIdle(sprite, delta) {
      if (!sprite.wanders || sprite.held) return;
      sprite.wanderClock += delta;
      if (sprite.wanderClock < sprite.wanderDue) return;
      sprite.wanderClock = 0;
      sprite.wanderDue = between(700, 2400);
      const area = sprite.area?.() ?? bounds();
      const angle = between(0, Math.PI * 2);
      const reach = between(40, 130);
      sprite.target = {
        x: clamp(sprite.x + Math.cos(angle) * reach, area.left, area.right),
        y: clamp(sprite.y + Math.sin(angle) * reach, area.top, area.bottom),
      };
      sprite.speed = SCURRY_SPEED;
      sprite.mode = "run";
    }

    function stepRun(sprite, delta) {
      const dx = sprite.target.x - sprite.x;
      const dy = sprite.target.y - sprite.y;
      const distance = Math.hypot(dx, dy);
      const travel = (sprite.speed / 1000) * delta;
      const arrives = distance <= travel;
      if (arrives) {
        sprite.x = sprite.target.x;
        sprite.y = sprite.target.y;
      } else {
        sprite.x += (dx / distance) * travel;
        sprite.y += (dy / distance) * travel;
      }
      if (sprite.mode === "flee") {
        sprite.zigzag += delta * ZIGZAG_RATE;
        sprite.lift = Math.abs(Math.sin(sprite.zigzag)) * ZIGZAG_REACH;
        if (offScreen(sprite) || arrives) removeSprite(sprite);
        return;
      }
      if (!arrives) return;
      sprite.mode = "idle";
      sprite.wanderClock = 0;
      settle(sprite, "arrived");
    }

    function tickSprites(delta) {
      for (const sprite of [...sprites]) {
        stepBoil(sprite, delta);
        stepJitter(sprite, delta);
        if (sprite.mode === "arc") stepArc(sprite, delta);
        else if (sprite.mode === "idle") stepIdle(sprite, delta);
        else if (sprite.mode === "run" || sprite.mode === "flee") stepRun(sprite, delta);
        if (sprite.alive) render(sprite);
      }
    }

    function startMotion(sprite, mode) {
      settle(sprite, "interrupted");
      sprite.mode = mode;
      return new Promise((resolve) => {
        sprite.resolveMotion = resolve;
      });
    }

    function motions(sprite, parts) {
      return {
        /** Hops along an arc to (x, y), or drops there with `fall`; resolves "landed". */
        hopTo(x, y, { ms = 420, apex = 26, fall = false } = {}) {
          if (!sprite.alive) return Promise.resolve("gone");
          sprite.arc = {
            fromX: sprite.x,
            fromY: sprite.y,
            toX: x,
            toY: y,
            ms,
            apex,
            fall,
            elapsed: 0,
          };
          return startMotion(sprite, "arc");
        },
        /** Scurries to (x, y); resolves "arrived". */
        scurryTo(x, y, { speed = SCURRY_SPEED } = {}) {
          if (!sprite.alive) return Promise.resolve("gone");
          sprite.target = { x, y };
          sprite.speed = speed;
          return startMotion(sprite, "run");
        },
        /** Bolts straight away from `threat` and off screen, zig-zagging; resolves "gone". */
        flee(threat, { speed = FLEE_SPEED } = {}) {
          if (!sprite.alive) return Promise.resolve("gone");
          let dx = sprite.x - threat.x;
          let dy = sprite.y - threat.y;
          if (Math.hypot(dx, dy) < 1) {
            dx = sprite.x < window.innerWidth / 2 ? -1 : 1;
            dy = 0;
          }
          const length = Math.hypot(dx, dy);
          const reach = window.innerWidth + window.innerHeight;
          sprite.target = {
            x: sprite.x + (dx / length) * reach,
            y: sprite.y + (dy / length) * reach,
          };
          sprite.speed = speed;
          sprite.held = false;
          return startMotion(sprite, "flee");
        },
        /** Flattens for a moment, as if swatted. */
        squash() {
          if (!sprite.alive) return Promise.resolve(false);
          return play(
            parts.body,
            [
              { scale: "1 1" },
              { scale: "1.35 0.62", offset: 0.25 },
              { scale: "0.9 1.12", offset: 0.7 },
              { scale: "1 1" },
            ],
            { duration: 260, easing: "ease-out" },
          );
        },
        /** Squashes flat and bursts into soot and smoke; resolves when it is gone. */
        async pop() {
          if (!sprite.alive) return;
          sprite.held = true;
          sprite.mode = "idle";
          await play(
            parts.body,
            [
              { scale: "1 1" },
              { scale: "1.5 0.42", offset: 0.55 },
              { scale: "1.9 0.2", opacity: 1, offset: 0.8 },
              { scale: "2.2 0.1", opacity: 0 },
            ],
            { duration: 300, easing: "steps(6, end)" },
          );
          const { x, y, size } = sprite;
          removeSprite(sprite);
          dust(x, y, { count: 10, colors: SOOT_COLORS, angle: [0, Math.PI * 2], reach: [16, 46] });
          driftPuff({
            x,
            y,
            toX: x + between(-20, 20),
            toY: y - size,
            size: size * 1.4,
            ms: 620,
            easing: "steps(8, end)",
          });
        },
        remove() {
          removeSprite(sprite);
        },
      };
    }

    /**
     * Adds a sprite at (x, y). With `from`, it first hops in along an arc from
     * there, or drops in with `fall`; `sprite.landing` resolves when it is down.
     * Null once the kit is full or disposed.
     */
    function spawn({
      x,
      y,
      from = null,
      arcMs = 520,
      apex = 30,
      fall = false,
      wanders = true,
      area = null,
    }) {
      if (disposed || nextPlan >= pack.plans.length) return null;
      const plan = pack.plans[nextPlan];
      nextPlan += 1;
      const parts = spriteParts(plan, pack.image);
      const blinkEvery = Math.round(between(...BLINK_MS) / BOIL_STEP_MS);
      let resolveGone;
      const gone = new Promise((resolve) => {
        resolveGone = resolve;
      });
      const sprite = {
        el: parts.el,
        frame: parts.frame,
        positions: parts.positions,
        plan,
        size: plan.size,
        x,
        y,
        lift: 0,
        jitterX: 0,
        jitterY: 0,
        jitterClock: 0,
        jitterDue: between(...JITTER_MS),
        boilClock: between(0, BOIL_STEP_MS),
        boilStep: 0,
        blinkEvery,
        blinkPhase: Math.floor(between(0, blinkEvery)),
        wanders,
        area,
        wanderClock: 0,
        wanderDue: between(500, 2200),
        zigzag: between(0, Math.PI),
        mode: "idle",
        target: { x, y },
        speed: SCURRY_SPEED,
        arc: null,
        alive: true,
        held: false,
        still: ctx.reduced,
        resolveMotion: null,
        landing: Promise.resolve("landed"),
        gone,
        resolveGone,
      };
      Object.assign(sprite, motions(sprite, parts));
      layer.append(sprite.el);
      sprites.push(sprite);
      if (from) {
        sprite.x = from.x;
        sprite.y = from.y;
        sprite.landing = sprite.hopTo(x, y, { ms: arcMs, apex, fall });
      }
      render(sprite);
      onFrame(tickSprites);
      return sprite;
    }

    /** The nearest live sprite to (x, y) that passes `accept`, or null. */
    function nearest(x, y, accept = () => true) {
      let best = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const sprite of sprites) {
        const distance = Math.hypot(sprite.x - x, sprite.y - y);
        if (accept(sprite) && distance < bestDistance) {
          best = sprite;
          bestDistance = distance;
        }
      }
      return best;
    }

    // --- Candies and smoke -----------------------------------------------------

    /** A new piece on the layer, or null when its kind is at its cap. */
    function piece(kind) {
      if (disposed || shown[kind] >= caps[kind]) return null;
      const node = document.createElement("span");
      node.className = kind === "candy" ? "intro-soot-candy" : "intro-soot-puff";
      node.setAttribute("aria-hidden", "true");
      Object.assign(node.style, {
        position: "absolute",
        left: "0",
        top: "0",
        opacity: "0",
        pointerEvents: "none",
        backgroundRepeat: "no-repeat",
        imageRendering: "pixelated",
      });
      shown[kind] += 1;
      layer.append(node);
      let released = false;
      return {
        node,
        release() {
          if (released) return;
          released = true;
          shown[kind] -= 1;
          node.remove();
        },
      };
    }

    /** The site's candy path: sideways at a steady pace, down under gravity to `floor`. */
    function candyPath({ x, y, size, travel, floor, drop = CANDY_DROP, rise = 0 }) {
      const width = window.innerWidth;
      const landingY = clamp(floor - size, 0, window.innerHeight - size);
      const fromX = clamp(x, 6, width - size - 6);
      const fromY = clamp(y, 0, landingY - between(drop[0], drop[1]));
      const toX = clamp(fromX + pick([-1, 1]) * between(travel[0], travel[1]), 6, width - size - 6);
      return (p) => ({
        x: fromX + (toX - fromX) * p,
        y: fromY + (landingY - fromY) * p * p - 4 * rise * p * (1 - p),
      });
    }

    /**
     * One star candy that spins along its gravity path and lands. Resolves to a
     * handle ({ x, y, size, asItem, eat, fade }) once it is down, or null when it was
     * not shown or cut short.
     */
    async function placeCandy(spec) {
      const { size, spinReach = 620, delay = 0, fallMs } = spec;
      const point = candyPath({ ...spec, floor: spec.floor ?? floorY() });
      const spin = Math.round(between(-spinReach, spinReach) / 90) * 90;
      const sheets = art.getSootEffectSheets();
      const candy = piece("candy");
      if (!candy) return null;
      const { style } = candy.node;
      style.width = `${size}px`;
      style.height = `${size}px`;
      style.backgroundImage = sheets.candy.image;
      style.backgroundSize = `${size * sheets.candy.slots}px ${size}px`;
      style.backgroundPosition = `${-size * Math.floor(between(0, sheets.candy.slots))}px 0`;
      const pose = (p, scale) => {
        const at = point(p);
        return `translate3d(${Math.round(at.x)}px, ${Math.round(at.y)}px, 0) rotate(${Math.round(spin * p)}deg) scale(${scale})`;
      };
      const rest = pose(1, 1);
      const fell =
        (await settled(ctx.wait(delay))) &&
        (await play(
          candy.node,
          [
            { opacity: 0, transform: pose(0, 0.6) },
            { opacity: 1, offset: 0.08 },
            { transform: pose(0.25, 0.76), offset: 0.2 },
            { transform: pose(0.5, 0.9), offset: 0.4 },
            { transform: pose(0.75, 0.98), offset: 0.6 },
            { transform: rest, offset: CANDY_LANDING },
            { opacity: 1, transform: rest },
          ],
          { duration: fallMs, easing: "linear" },
        ));
      if (!fell) {
        candy.release();
        return null;
      }
      style.transform = rest;
      style.opacity = "1";
      const landed = point(1);
      return {
        x: landed.x + size / 2,
        y: landed.y + size / 2,
        size,
        /** Transfer the actual landed art to the shared carrying system. */
        asItem(items) {
          candy.release();
          style.transform = "";
          style.opacity = "1";
          return items.prop(candy.node, {
            width: size,
            height: size,
            x: landed.x + size / 2,
            y: landed.y + size / 2,
          });
        },
        /** Fades where it lies. */
        async fade(ms) {
          await play(candy.node, [{ opacity: 1 }, { opacity: 0 }], {
            duration: ms,
            easing: "ease-out",
          });
          candy.release();
        },
        /** Nibbled away in three bites. */
        async eat(ms = 360) {
          await play(
            candy.node,
            [
              { transform: rest },
              { transform: `${rest} scale(0.75)`, offset: 0.34 },
              { transform: `${rest} scale(0.45)`, offset: 0.67 },
              { transform: `${rest} scale(0)` },
            ],
            { duration: ms, easing: "steps(3, end)" },
          );
          candy.release();
        },
        release: candy.release,
      };
    }

    /** One candy let fall that rests `holdMs` and fades over `fadeMs`; resolves when gone. */
    async function dropCandy(spec) {
      const candy = await placeCandy(spec);
      if (!candy) return false;
      const held = await settled(ctx.wait(spec.holdMs));
      if (held) await candy.fade(spec.fadeMs);
      candy.release();
      return held;
    }

    /**
     * One smoke blob centred on (x, y) that swells as it drifts to (toX, toY)
     * and thins away. `size` is its height; it is twice as wide.
     */
    async function driftPuff({ x, y, toX, toY, size, delay = 0, ms, easing = "ease-out" }) {
      const sheets = art.getSootEffectSheets();
      const puff = piece("puff");
      if (!puff) return false;
      const { style } = puff.node;
      style.width = `${size * 2}px`;
      style.height = `${size}px`;
      style.backgroundImage = sheets.puff.image;
      style.backgroundSize = `${size * 2 * sheets.puff.shapes}px ${size}px`;
      style.backgroundPosition = `${-size * 2 * Math.floor(between(0, sheets.puff.shapes))}px 0`;
      const place = (px, py, scale) =>
        `translate3d(${Math.round(px - size)}px, ${Math.round(py - size / 2)}px, 0) scale(${scale})`;
      const drifted =
        (await settled(ctx.wait(delay))) &&
        (await play(
          puff.node,
          [
            { opacity: 0, transform: place(x, y, PUFF_SCALE[0]) },
            { opacity: 0.9, offset: 0.14 },
            { opacity: 0.74, offset: 0.68 },
            { opacity: 0, transform: place(toX, toY, PUFF_SCALE[1]) },
          ],
          { duration: ms, easing },
        ));
      puff.release();
      return drifted;
    }

    /**
     * What a sprite throws up where it lands: candies hopping out to either
     * side and smoke rolling along the ground. Resolves when it is all gone.
     */
    function land(
      { x, y, size },
      { candies = 3, puffs = 2, pace = 1, candySize = SHED_CANDY_PX } = {},
    ) {
      const feet = y + size / 2;
      const flows = [];
      for (let index = 0; index < puffs; index += 1) {
        const side = index % 2 ? 1 : -1;
        const blob = between(size * 0.9, size * 1.5);
        flows.push(
          driftPuff({
            x: x + side * size * 0.2,
            y: feet - blob * 0.3,
            toX: x + side * between(size * 0.7, size * 1.9),
            toY: feet - blob * between(0.45, 0.9),
            size: Math.round(blob),
            delay: index * 40 * pace,
            ms: between(620, 900) * pace,
            easing: "steps(9, end)",
          }),
        );
      }
      for (let index = 0; index < candies; index += 1) {
        flows.push(
          dropCandy({
            x: x - candySize / 2 + between(-size * 0.3, size * 0.3),
            y: y - size * 0.2,
            size: candySize,
            floor: feet + between(-4, 9),
            drop: [3, size * 0.5],
            rise: between(size * 0.5, size * 1.2),
            travel: [size * 0.5, size * 1.7],
            delay: index * 30 * pace,
            fallMs: (between(420, 620) * pace) / CANDY_LANDING,
            holdMs: between(700, 1300) * pace,
            fadeMs: 360 * pace,
          }),
        );
      }
      return Promise.all(flows);
    }

    const airMs = (height) =>
      clamp(Math.sqrt((2 * Math.max(0, height)) / SHED_GRAVITY) * 1000, ...SHED_AIR_MS);

    /** A candy let fall behind a moving sprite, and sometimes a wisp of smoke. */
    function shed(sprite, heading, { pace, candySize }) {
      const feet = (sprite.mode === "arc" ? sprite.arc.toY : sprite.y) + sprite.size / 2;
      const flows = [];
      if (Math.random() < 0.7) {
        flows.push(
          dropCandy({
            x: sprite.x - candySize / 2 + between(-6, 6),
            y: sprite.y + between(-6, 4),
            size: candySize,
            floor: feet + between(-4, 8),
            drop: [2, sprite.size * 0.4],
            rise: between(4, 16),
            travel: [8, 40],
            fallMs: (airMs(feet - sprite.y) / CANDY_LANDING) * pace,
            holdMs: between(600, 1100) * pace,
            fadeMs: 320 * pace,
          }),
        );
      }
      if (Math.random() < 0.55) {
        flows.push(
          driftPuff({
            x: sprite.x - heading.x * sprite.size * 0.4,
            y: sprite.y - heading.y * sprite.size * 0.4,
            toX: sprite.x - heading.x * between(18, 50),
            toY: sprite.y - heading.y * between(18, 50) - between(6, 22),
            size: Math.round(between(sprite.size * 0.8, sprite.size * 1.3)),
            ms: between(560, 820) * pace,
            easing: "steps(8, end)",
          }),
        );
      }
      return flows;
    }

    /** A small blob of smoke rising off a sprite that stands still. */
    function smoulder(sprite, pace) {
      if (Math.random() >= 0.5) return [];
      const fromX = sprite.x + between(-sprite.size * 0.35, sprite.size * 0.35);
      return [
        driftPuff({
          x: fromX,
          y: sprite.y - sprite.size * 0.25,
          toX: fromX + between(-12, 12),
          toY: sprite.y - sprite.size * between(0.9, 1.5),
          size: Math.round(between(sprite.size * 0.6, sprite.size * 0.95)),
          ms: between(800, 1200) * pace,
          easing: "steps(8, end)",
        }),
      ];
    }

    /**
     * Has a sprite shed candies and smoke for as long as it lives: smoke rising
     * while it stands, candies and wisps behind it while it moves. Resolves when
     * it is gone and everything it shed is gone too.
     */
    async function follow(sprite, { pace = 1, gap = [170, 380], candySize = SHED_CANDY_PX } = {}) {
      const flows = [];
      let lastAt = { x: sprite.x, y: sprite.y };
      while (sprite.alive && !disposed) {
        if (!(await settled(ctx.wait(between(gap[0], gap[1]) * pace)))) break;
        if (!sprite.alive || disposed) break;
        const dx = sprite.x - lastAt.x;
        const dy = sprite.y - lastAt.y;
        const distance = Math.hypot(dx, dy);
        lastAt = { x: sprite.x, y: sprite.y };
        flows.push(
          ...(sprite.mode === "idle" || distance < 1
            ? smoulder(sprite, pace)
            : shed(sprite, { x: dx / distance, y: dy / distance }, { pace, candySize })),
        );
      }
      await Promise.all(flows);
    }

    /** Square chips of soot or dust thrown out of (x, y), stepped, falling as they fade. */
    function dust(
      x,
      y,
      {
        count = 6,
        colors = SOOT_COLORS,
        reach = [16, 42],
        angle = [Math.PI * 1.08, Math.PI * 1.92],
        spread = 0,
        size = [4, 6],
        ms = [300, 460],
        drop = 12,
      } = {},
    ) {
      if (disposed) return;
      for (let index = 0; index < count; index += 1) {
        const theta = between(angle[0], angle[1]);
        const distance = between(reach[0], reach[1]);
        const edge = Math.round(between(size[0], size[1]) / 2) * 2;
        const dx = Math.round(Math.cos(theta) * distance);
        const dy = Math.round(Math.sin(theta) * distance);
        const chip = document.createElement("span");
        Object.assign(chip.style, {
          position: "absolute",
          left: `${Math.round(x + between(-spread, spread) - edge / 2)}px`,
          top: `${Math.round(y - edge / 2)}px`,
          width: `${edge}px`,
          height: `${edge}px`,
          background: pick(colors),
          pointerEvents: "none",
        });
        layer.append(chip);
        play(
          chip,
          [
            { translate: "0 0", opacity: 1 },
            { translate: `${dx}px ${dy}px`, opacity: 1, offset: 0.68 },
            { translate: `${Math.round(dx * 1.12)}px ${dy + drop}px`, opacity: 0 },
          ],
          { duration: between(ms[0], ms[1]), easing: "steps(6, end)" },
        ).then(() => chip.remove());
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      raf = 0;
      tickers.clear();
      for (const sprite of [...sprites]) removeSprite(sprite);
      for (const animation of [...animations]) animation.cancel();
      animations.clear();
      layer.remove();
    }
    ctx.clean(dispose);

    return {
      layer,
      sprites,
      spawn,
      nearest,
      placeCandy,
      dropCandy,
      driftPuff,
      land,
      follow,
      dust,
      play,
      onFrame,
      bounds,
      floor: floorY,
      counts: () => ({ sprites: sprites.length, candies: shown.candy, puffs: shown.puff }),
      dispose,
    };
  }

  window.IntroSoot = Object.freeze({ createSootKit, floorY, between, clamp, pick, SOOT_COLORS });
})();
