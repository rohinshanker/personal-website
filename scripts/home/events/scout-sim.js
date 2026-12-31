/**
 * Wall-breach scouts: the movement, as a pure fixed-step simulation.
 *
 * No DOM. The draft feeds it the screen each frame (`world`) and draws what it
 * holds; Node tests run it headless. Units are sheet pixels and seconds.
 * Lengths, speeds and accelerations in the tables are for a screen 640 sheet
 * pixels wide and scale with the real width, so a crossing takes as long on a
 * phone as on a desktop.
 *
 * A scout is a point under one constant downward pull. A hook flies out, bites
 * and sticks. While it holds, the wire is a rope that can only pull: it takes
 * up slack, reels in or keeps its length, and a winch may pull along it.
 * Between wires the scout is in free flight, so every carry is a parabola set
 * by its forward speed.
 *
 * Each scout flies its pattern on a clock of its own, `speed` times the
 * event's: the flight, the wire and the poses all take that much less time and
 * the path keeps its shape. Smoke keeps the event's clock, and so does a
 * lookout while she stands.
 */
((root) => {
  const STEP = 1 / 240;
  const REF_WIDTH = 640;
  const GRAVITY = 120;
  const MAX_SPEED = 1700;
  // How far past an edge a hip must be for the whole figure to be off screen.
  const EXIT = { left: 20, right: 68 };
  const TIME_LIMIT = 26;
  // `reel` is the most a winch takes in, in sheet px a second.
  const WIRE = { speed: 2400, minFlight: 0.1, loft: 0.05, retract: 0.16, reel: 360 };
  const ROPE = { stiffness: 900, damping: 60, maxPull: 3200 };
  // Seconds a hook stays bitten. Zippers cross in about a third of the time.
  const HOLD = { stick: [1.6, 2.4], zip: [0.5, 0.9] };
  const POSE_MIN = 0.07;
  // A flier bound for the alert waits this long for it to stand open.
  const ALERT_WAIT = 1;
  // A planned approach keeps the hip this far below the top of the screen as
  // it casts, and the feet this far above the taskbar under the hook.
  const CEILING = 24;
  const FLOOR_GAP = 8;
  // A landing needs this much of the screen above the alert's top edge, and
  // keeps the hip this far inside the alert's sides.
  const STAND_ROOM = 56;
  const LEDGE = 6;
  // A swing lets go before its free arc would rise past this.
  const APEX = 16;
  const HORSE = { speed: 390, half: 26, delay: 0.2, pose: 0.083 };
  // The round leaves the gun at `speed`, three times round six's 250, and never
  // slows: straight up, drifting `lean` a second, and out through the top of
  // the screen. It is kept until it is `clear` past the edge, more than it
  // climbs in a frame, so a frame shows it beyond the edge before it is gone.
  // Its red trail is laid by the distance climbed, a puff to each `every` sheet
  // px: round six's average at 1280×800, where its trail was fullest. `wane`
  // is the age round six's round reached at the top of its climb, which set
  // how its trail thinned and wavered. `reach` is how far ahead of the hip the
  // shot's burst is drawn: he stands that far inside the screen's right edge.
  const FLARE = { speed: 750, lean: 6, every: 2.3, clear: 16, wane: 0.8, reach: 48 };
  // Seconds from landing: stand, raise, aim and fire, bloom, aim, raise.
  const FLARE_BEATS = [
    ["stand", 0.12],
    ["flareRaise", 0.25],
    ["flareAim", 0.38],
    ["flareFire", 0.88],
    ["flareAim", 0.99],
    ["flareRaise", 1.1],
  ];
  // Gas: puffs a second of the scout's own clock and a sheet pixel at full
  // effort, the push (px/s²) that counts as full effort, and the most effort a
  // hard pull can reach. `floor` is the least any scout in flight lets out, in
  // puffs a sheet pixel flown. A puff is one of the soot event's blobs
  // (`scout-smoke.js`): `size` is its height before the drift's scale (one in
  // five takes `big`), `drift` how far it is blown back over its `life`, which
  // is in the event's seconds.
  const GAS = {
    cap: 520,
    perSecond: 7,
    perPixel: 0.026,
    floor: 0.03,
    // The flow surges and falters: a new strength every so many seconds.
    surge: [0.3, 1.7],
    surgeEvery: [0.06, 0.24],
    full: 600,
    most: 1.5,
    life: [2.2, 3.4],
    burst: [1, 3],
    size: [11, 22],
    big: [24, 32],
    drift: [14, 54],
    shapes: 6,
  };
  // After the lookout launches, the remaining scouts pick up speed faster.
  const SPEED = { base: 1.5, step: 0.05, lateStep: 0.15 };
  // The lookout holds each of her two idle frames this long, the pace of the
  // same loop in the Credits window; a brief stand bobs at `STAND_POSE`.
  const LOOKOUT = { pose: 0.5 };
  const STAND_POSE = 0.134;
  // The alert stands centred, its top edge this share of the way down the
  // desktop above the taskbar, and `gap` clear of the screen's edges and the
  // taskbar. `band` is the range the owner's "lower" was read as.
  const ALERT_PLACE = { top: 0.5, band: [0.4, 0.5], gap: 12 };

  /**
   * Movement patterns. One entry each, run by the one simulation, so a scout
   * is given a pattern by naming its letter in `SQUAD`.
   *
   * entry: where and how fast it comes in. `depth` is below the top edge, `y`
   *   a share of the screen height.
   * thrust: forward gas, on for the whole crossing.
   * hooks, in order:
   *   to: the target. `top` is a share along the top edge; `right` is the
   *     right edge, that far above the scout as it casts. `win` is a point on
   *     the alert's top edge that far from the left of the screen (kept
   *     inside the alert); with no alert standing open, or no room to stand
   *     on one it would `land` on, it falls back to `else`.
   *   approach: for an alert hook, the planned flight to it. The scout casts
   *     as it enters, at no less than `speed`, and reaches the hook `time`
   *     later on one free arc. A swing starts `dy` from the hook's height and
   *     ends `drop` below it, or as far as the taskbar leaves room; a landing
   *     tops out `fall` above the edge, or as high as the screen allows, and
   *     comes down with its feet on it. So the move fits wherever Home puts
   *     the alert, and the hook is already holding it as the scout comes into
   *     view.
   *   when: delays the cast until `x` (a share of the width) or `after` so
   *     many seconds from the last release.
   *   hold: the band the hook stays bitten. The rope takes up slack as the
   *     scout closes and never pays out; `reel` also shortens it to `end`
   *     over the hold, no faster than `WIRE.reel`. `pull` is a winch along the
   *     wire and `lift` the share of the scout's weight its gas carries
   *     meanwhile.
   *   release: ends the hold once its minimum has passed: `past` the hook by
   *     that share of the rope and rising, or `near` it. A hook on the right
   *     edge lets go as the scout reaches the edge, and every wire lets go
   *     once its scout is past the right edge of the screen.
   *   swing: declares a pendulum. A `land` target is stood on: the scout
   *     comes down onto the alert's top edge.
   */
  const PATTERNS = [
    {
      letter: "A",
      id: "window-swing",
      cls: "window",
      name: "Window hook, swing past",
      sentence:
        "Hooks the alert's top edge from off screen, comes in along the wire, dips under the hook and swings up past the window, then hooks the right edge to leave.",
      entry: { depth: 60, vx: 205, vy: 30 },
      thrust: 0,
      hooks: [
        {
          to: { win: 300, else: { top: 0.45 } },
          approach: { time: 1.9, speed: 205, dy: 15, drop: 122 },
          hold: HOLD.stick,
          release: { past: 0.7 },
          swing: true,
          gas: 0.5,
        },
        { to: { right: 120 }, when: { after: 0.12 }, hold: HOLD.stick, pull: 260, gas: 1 },
      ],
    },
    {
      letter: "B",
      id: "window-land",
      cls: "window",
      name: "Land on the alert",
      sentence:
        "Hooks the alert's top edge, arcs down the wire and lands on top of the window, stands a beat, then hooks the right edge and leaves.",
      entry: { depth: 70, vx: 180, vy: 40 },
      thrust: 0,
      rest: 0.7,
      hooks: [
        {
          to: { win: 1000, land: true, else: { top: 0.4 } },
          approach: { time: 1.9, speed: 180, fall: 106 },
          hold: HOLD.stick,
          release: { past: 0.7 },
          gas: 0.6,
        },
        { to: { right: 60 }, hold: HOLD.stick, pull: 300, gas: 1 },
      ],
    },
    {
      letter: "C",
      id: "high-arc",
      cls: "arc",
      name: "High hook, shallow arc",
      sentence:
        "Hooks the top edge ahead and flies a shallow arc under it for two seconds; the wire catches the sag, lifts and lets go.",
      entry: { depth: 150, vx: 235, vy: -70 },
      thrust: 0,
      hooks: [{ to: { top: 0.52 }, hold: HOLD.stick, release: { past: 0.55 }, gas: 0.4 }],
    },
    {
      letter: "D",
      id: "corner-swing",
      cls: "swing",
      name: "Top-right swing",
      sentence:
        "Carries in on a free arc, hooks near the top right corner and swings on it, down and out past the right edge.",
      entry: { depth: 210, vx: 250, vy: -90 },
      thrust: 0,
      hooks: [
        {
          to: { top: 0.85 },
          when: { x: 0.24 },
          hold: HOLD.stick,
          release: { past: 0.8 },
          swing: true,
          gas: 0.5,
        },
      ],
    },
    {
      letter: "E",
      id: "zip",
      cls: "zip",
      name: "Zip",
      sentence:
        "A flat, fast pass that accelerates the whole way on a wire to the right edge and leaves at four times its entry speed.",
      entry: { depth: 170, vx: 260, vy: -45 },
      thrust: 640,
      hooks: [{ to: { right: 75 }, hold: HOLD.zip, pull: 200, gas: 1 }],
    },
    {
      letter: "F",
      id: "chain",
      cls: "arc",
      name: "Two-hook chain",
      sentence:
        "Two sticking hooks along the top edge, one after the other, with a free carry that sags between them.",
      entry: { depth: 130, vx: 200, vy: -50 },
      thrust: 0,
      hooks: [
        { to: { top: 0.44 }, hold: HOLD.stick, release: { past: 0.2 }, gas: 0.4 },
        {
          to: { top: 0.95 },
          when: { after: 0.45 },
          hold: HOLD.stick,
          release: { past: 0.5 },
          gas: 0.4,
        },
      ],
    },
    {
      letter: "G",
      id: "climb",
      cls: "arc",
      name: "Climb",
      sentence:
        "Starts low on the left and is reeled up one long wire to the top right on gas, sagging a little first and rising faster as the wire shortens.",
      entry: { y: 0.72, vx: 250, vy: -60 },
      thrust: 0,
      hooks: [
        {
          to: { top: 0.9 },
          hold: HOLD.stick,
          reel: true,
          end: 110,
          lift: 0.75,
          release: { near: 130 },
          gas: 1,
        },
      ],
    },
    {
      letter: "H",
      id: "dive",
      cls: "swing",
      name: "Dive and pull up",
      sentence:
        "Comes in high and dives; the wire on the top edge catches the fall and swings it back up and out.",
      entry: { depth: 30, vx: 215, vy: 120 },
      thrust: 0,
      hooks: [
        { to: { top: 0.5 }, hold: HOLD.stick, release: { past: 0.8 }, swing: true, gas: 0.5 },
      ],
    },
    {
      letter: "I",
      id: "late-hook",
      cls: "arc",
      name: "Long carry, late hook",
      sentence:
        "Lobs in on a long free arc with no wire, then hooks the right edge late and is pulled out along it.",
      entry: { y: 0.8, vx: 300, vy: -150 },
      thrust: 0,
      hooks: [{ to: { right: 110 }, when: { x: 0.6 }, hold: HOLD.stick, pull: 300, gas: 1 }],
    },
    {
      letter: "J",
      id: "zip-climb",
      cls: "zip",
      name: "Rising zip",
      sentence: "A fast pass from lower down that accelerates up a wire to the top right corner.",
      entry: { depth: 260, vx: 250, vy: 20 },
      thrust: 260,
      hooks: [{ to: { top: 0.97 }, hold: HOLD.zip, pull: 900, release: { near: 120 }, gas: 1 }],
    },
  ];

  /**
   * The event's fliers in entry order: sheet, pattern, a lane (an `entry`
   * override) and `at`, the second after the alert opens at which the line
   * would start if every scout flew at its pattern's own speed. Who flies
   * which pattern is an agent's choice, but for three lines the owner set:
   * Eren opens on I, Armin fires the flare from the alert, and Mikasa, the
   * lookout, lands on it once he has left and crosses nowhere else. Every
   * character has a slow pass and most a zip as well; `wide` lines are left
   * out on a narrow screen, which still flies all ten letters.
   */
  const SQUAD = [
    { role: "eren", pattern: "I", at: 0.45 },
    { role: "armin", pattern: "B", at: 2.0, special: "flare" },
    { role: "levi", pattern: "E", at: 2.3, entry: { y: 0.17 } },
    { role: "eren", pattern: "C", at: 2.7 },
    { role: "christa", pattern: "J", at: 3.0, wide: true },
    { role: "hange", pattern: "E", at: 4.1, entry: { y: 0.6 } },
    { role: "annie", pattern: "D", at: 4.7 },
    { role: "mikasa", pattern: "B", at: 5.3, special: "lookout" },
    { role: "reiner", pattern: "J", at: 5.4, entry: { depth: 190 }, wide: true },
    { role: "levi", pattern: "H", at: 5.9 },
    { role: "eren", pattern: "E", at: 6.6, entry: { y: 0.7 } },
    { role: "christa", pattern: "F", at: 7.1 },
    { role: "annie", pattern: "J", at: 8.4, entry: { depth: 310 } },
    { role: "reiner", pattern: "G", at: 8.9 },
    { role: "armin", pattern: "A", at: 9.6 },
    { role: "hange", pattern: "D", at: 10.2, entry: { depth: 140 } },
  ];

  const lookoutIndex = (lines) => lines.findIndex((line) => line.special === "lookout");

  /** Speed of the nth launch. The lookout moves one place earlier on a phone. */
  const speedOf = (n, lookout = lookoutIndex(SQUAD)) => {
    const early = Math.min(n - 1, lookout);
    const late = n - 1 - early;
    return Math.round((SPEED.base + SPEED.step * early + SPEED.lateStep * late) * 1e6) / 1e6;
  };

  /**
   * The squad for a screen, each with an id (the sheet, then its pattern), its
   * `speed` and its `delay`, the seconds after the alert opens at which it
   * starts. Each scout starts at the same point in the crossing before it as
   * in round five: every gap is round five's, divided by the speed of the
   * scout that opens it.
   */
  const schedule = (narrow = false) => {
    const lines = SQUAD.filter((line) => !(narrow && line.wide));
    const lookout = lookoutIndex(lines);
    let delay = 0;
    return lines.map((line, index) => {
      const before = lines[index - 1];
      delay = before ? delay + (line.at - before.at) / speedOf(index, lookout) : line.at;
      return {
        ...line,
        id: `${line.role}-${line.pattern}`,
        speed: speedOf(index + 1, lookout),
        delay,
      };
    });
  };

  /**
   * Where the alert stands, as the left and top of its box in CSS pixels:
   * centred on the desktop, its top edge `ALERT_PLACE.top` of the way down the
   * space above the taskbar, and higher only when it is too tall to stay clear
   * of the taskbar there. `desktop` and `alert` are sizes, `taskbar` the top
   * of the taskbar.
   */
  const placeAlert = ({ desktop, taskbar, alert }) => {
    const { top, gap } = ALERT_PLACE;
    const lowest = Math.max(gap, taskbar.top - gap - alert.height);
    return {
      left: Math.max(gap, Math.round((desktop.width - alert.width) / 2)),
      top: Math.min(Math.floor(taskbar.top * top), Math.floor(lowest)),
    };
  };

  /**
   * The actors in the order to draw them: whoever stands on the alert last, so
   * a scout that crosses him passes behind and his shot is never hidden.
   */
  const drawOrder = (actors) => [...actors].sort((a, b) => Boolean(a.surface) - Boolean(b.surface));

  const patternOf = (letter) => {
    const pattern = PATTERNS.find((p) => p.letter === letter);
    if (!pattern) throw new Error(`Unknown movement pattern ${letter}`);
    return pattern;
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const seeded = (seed) => {
    let state = seed >>> 0 || 1;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
  };
  const emit = (sim, type, actor, detail) =>
    sim.events.push({ type, actor: actor?.id ?? null, time: sim.time, ...detail });
  const unitOf = (sim) => sim.world.W / REF_WIDTH;

  const create = ({ world, random, feet }) => {
    const sim = {
      time: 0,
      world,
      random,
      feet,
      actors: [],
      particles: [],
      events: [],
      carry: 0,
      gasCount: 0,
    };
    sim.advance = (seconds) => {
      sim.carry += clamp(seconds, 0, 0.25);
      while (sim.carry >= STEP) {
        step(sim);
        sim.carry -= STEP;
      }
    };
    sim.drain = () => sim.events.splice(0);
    sim.done = () =>
      sim.time > TIME_LIMIT ||
      (sim.actors.length > 0 &&
        sim.actors.every((a) => a.mode === "gone") &&
        !sim.particles.length);
    return sim;
  };

  // ---------------------------------------------------------------- particles

  const puff = (sim, x, y, { count = 3, vx = 0, vy = 0, kind = "dust", spread = 30 } = {}) => {
    for (let index = 0; index < count; index += 1) {
      sim.particles.push({
        kind,
        x,
        y,
        vx: vx + (sim.random() - 0.5) * spread,
        vy: vy + (sim.random() - 0.5) * spread,
        age: 0,
        life: 0.4 + sim.random() * 0.25,
        size: 1,
        grow: 2,
        drag: 3,
        gravity: -10,
      });
    }
  };

  /**
   * ODM gas: a cluster of the soot event's smoke blobs behind the hip. Each is
   * born at `x`, `y`, is blown back by `dx`, `dy` over its life and swells and
   * fades as `scout-smoke.js` says; here it only ages.
   */
  const gasBurst = (sim, s, count, trail = 0) => {
    const between = ([lo, hi]) => lo + sim.random() * (hi - lo);
    // Gas leaves the gear backwards along the flight, strung out over the
    // `trail` flown since the last burst, a puff to each share of it, so no
    // stretch of the path is left bare.
    const back = Math.atan2(s.vy, s.vx) + Math.PI;
    for (let index = 0; index < count && sim.gasCount < GAS.cap; index += 1) {
      const angle = back + between([-0.6, 0.6]);
      const drift = between(GAS.drift);
      const behind = ((index + sim.random()) / count) * trail;
      sim.gasCount += 1;
      sim.particles.push({
        kind: "gas",
        by: s.id,
        x: s.x - 7 + Math.cos(back) * behind + between([-4, 4]),
        y: s.y + 2 + Math.sin(back) * behind + between([-4, 4]),
        dx: Math.cos(angle) * drift,
        // Gas is light: it lifts a little as it spreads.
        dy: Math.sin(angle) * drift - between([2, 12]),
        age: 0,
        life: between(GAS.life),
        // One puff in five is a large one, as in the soot event's trail.
        size: between(sim.random() < 0.2 ? GAS.big : GAS.size),
        shape: Math.floor(sim.random() * GAS.shapes),
      });
    }
  };

  /** Lets out the puffs a scout owes, strung back along what it has flown since its last burst. */
  const spendGas = (s, sim) => {
    const count = Math.round(s.gasDebt);
    gasBurst(sim, s, count, s.gasTrail);
    // What a burst leaves owed is carried on, so the floor is kept to the puff.
    s.gasDebt -= count;
    s.gasTrail = 0;
  };

  /**
   * Runs up a scout's gas and spends it as irregular bursts: more of it the
   * harder it is pushed, and never less than `GAS.floor` for the distance
   * flown, so every scout in flight trails gas the whole way.
   */
  const stepGas = (s, sim, moved) => {
    if (s.clock >= s.gasSurgeUntil) {
      s.gasSurge = GAS.surge[0] + sim.random() * (GAS.surge[1] - GAS.surge[0]);
      s.gasSurgeUntil =
        s.clock + GAS.surgeEvery[0] + sim.random() * (GAS.surgeEvery[1] - GAS.surgeEvery[0]);
    }
    const flow = s.gas * s.gasSurge * (GAS.perSecond * STEP + GAS.perPixel * moved);
    s.gasDebt += Math.max(flow, GAS.floor * moved);
    s.gasTrail += moved;
    if (s.gasDebt < s.gasNext) return;
    spendGas(s, sim);
    s.gasNext = GAS.burst[0] + sim.random() * (GAS.burst[1] - GAS.burst[0]);
  };

  const fireFlare = (sim, x, y) => {
    // The round lives until it has left through the top of the screen.
    sim.particles.push({
      kind: "flare",
      x,
      y,
      vx: FLARE.lean,
      vy: -FLARE.speed,
      age: 0,
      life: Math.max(0, y + FLARE.clear) / FLARE.speed,
      size: 2,
      grow: 0,
      drag: 0,
      gravity: 0,
      from: y,
      laid: 0,
    });
    puff(sim, x, y, { kind: "spark", count: 4, spread: 25 });
    emit(sim, "flare");
  };

  const stepParticles = (sim) => {
    const born = [];
    for (const p of sim.particles) {
      p.age += STEP;
      if (p.kind === "gas") continue;
      p.vy += p.gravity * STEP;
      p.vx *= 1 - p.drag * STEP;
      p.vy *= 1 - p.drag * STEP;
      p.x += p.vx * STEP;
      p.y += p.vy * STEP;
      if (p.kind !== "flare") continue;
      // The trail is laid by the distance climbed, up to the top edge.
      const climbed = Math.min(p.from, p.from - p.y);
      for (; p.laid * FLARE.every <= climbed; p.laid += 1) {
        const up = p.laid * FLARE.every;
        // Round six's age of the round at this share of its climb: the trail
        // wavers as it did, and thins from the foot up.
        const was = (FLARE.wane * up) / Math.max(1, p.from);
        born.push({
          kind: "smoke",
          x: p.x + (sim.random() - 0.5) * 5,
          y: p.from - up + 2,
          vx: 6 + Math.sin(was * 8) * 10 + (sim.random() - 0.5) * 32,
          vy: -4 + (sim.random() - 0.5) * 12,
          age: 0,
          life: 1.1 + was * 1.7 + sim.random() * 0.6,
          size: 3 + sim.random() * 4,
          grow: 8 + sim.random() * 10,
          shade: sim.random() * 0.25,
          drag: 0.3,
          gravity: 0,
        });
      }
    }
    sim.particles = sim.particles
      .filter((p) => {
        if (p.age < p.life) return true;
        if (p.kind === "gas") sim.gasCount -= 1;
        return false;
      })
      .concat(born);
  };

  // ------------------------------------------------------------------- wires

  const winKey = (win) => win && { left: win.left, top: win.top };
  const winStill = (sim, key) =>
    Boolean(
      sim.world.win &&
        Math.abs(sim.world.win.left - key.left) < 0.5 &&
        Math.abs(sim.world.win.top - key.top) < 0.5,
    );

  /** The point a hook is thrown at, resolved on the screen as it is now. */
  const anchorOf = (to, s, sim) => {
    const { W, win } = sim.world;
    const unit = unitOf(sim);
    if (to.win !== undefined && win && !(to.land && win.top < STAND_ROOM)) {
      const inset = (win.right - win.left) * 0.15;
      return {
        x: clamp(to.win * unit, win.left + inset, win.right - inset),
        y: win.top + 1,
        win: winKey(win),
      };
    }
    const edge = to.win !== undefined ? to.else : to;
    return edge.right !== undefined
      ? { x: W - 1, y: Math.max(4, s.y - edge.right * unit), win: null, edge: true }
      : { x: W * edge.top, y: 1, win: null };
  };

  /** How long a wire has held, in the event's seconds. */
  const heldFor = (s, w) => (s.clock - w.heldAt) / s.speed;

  const release = (s, sim, reason) => {
    const w = s.wire;
    if (!w || w.state === "retract") return;
    if (w.state === "held") emit(sim, "release", s, { held: heldFor(s, w), reason });
    w.state = "retract";
    w.t = 0;
    w.from = { x: w.tipX, y: w.tipY };
    s.releasedAt = s.clock;
    if (s.mode === "rope") s.mode = "air";
  };

  const cast = (s, sim, hook, anchor) => {
    const unit = unitOf(sim);
    if (s.wire) {
      // Hand-over: the old wire comes home while the new one flies.
      release(s, sim, "hand-over");
      s.trailing = s.wire;
    }
    const distance = Math.hypot(anchor.x - s.x, anchor.y - s.y);
    s.wire = {
      state: "shot",
      hook,
      x: anchor.x,
      y: anchor.y,
      win: anchor.win,
      edge: Boolean(anchor.edge),
      land: Boolean(anchor.win && hook.to.land),
      t: 0,
      flight: Math.max(WIRE.minFlight, distance / (WIRE.speed * unit)),
      tipX: s.x,
      tipY: s.y,
      length: distance,
      slack: 0,
      heldAt: null,
      from: null,
    };
    s.above = false;
    gasBurst(sim, s, 5);
    emit(sim, "shoot", s);
  };

  const stepRetract = (w, s) => {
    w.t += STEP;
    const p = Math.min(1, w.t / WIRE.retract);
    w.tipX = lerp(w.from.x, s.x, p);
    w.tipY = lerp(w.from.y, s.y, p);
    w.slack = p;
    return p >= 1;
  };

  const stepWire = (s, sim) => {
    if (s.trailing && stepRetract(s.trailing, s)) s.trailing = null;
    const w = s.wire;
    if (!w) return;
    if (w.state === "retract") {
      if (stepRetract(w, s)) s.wire = null;
      return;
    }
    if (w.win && !winStill(sim, w.win)) {
      // The alert moved or closed: the hook has nothing to hold.
      s.wireLost = true;
      emit(sim, w.state === "held" ? "let-go" : "miss", s);
      release(s, sim, "alert-moved");
      return;
    }
    if (w.state === "held") return;
    w.t += STEP;
    const p = Math.min(1, w.t / w.flight);
    // A thrown hook is lobbed a little and drops onto its target.
    w.tipX = lerp(s.x, w.x, p);
    w.tipY = lerp(s.y, w.y, p) - WIRE.loft * w.length * 4 * p * (1 - p);
    w.slack = 1 - p;
    if (p < 1) return;
    const unit = unitOf(sim);
    const distance = Math.hypot(w.x - s.x, w.y - s.y);
    const { hook } = w;
    w.state = "held";
    w.heldAt = s.clock;
    w.tipX = w.x;
    w.tipY = w.y;
    w.slack = 0;
    w.length = distance;
    w.end = (hook.end ?? 0) * unit;
    w.reel = hook.reel
      ? Math.min(WIRE.reel * unit, Math.max(0, distance - w.end) / hook.hold[0])
      : 0;
    s.mode = "rope";
    emit(sim, "hook", s, { x: w.x, y: w.y, on: w.win ? "alert" : w.edge ? "edge" : "top" });
  };

  // ------------------------------------------------------------------ scouts

  const integrate = (s, sim) => {
    const unit = unitOf(sim);
    let ax = s.pattern.thrust * unit;
    let ay = 0;
    let effort = 0;
    const w = s.wire;
    if (w?.state === "held") {
      const dx = w.x - s.x;
      const dy = w.y - s.y;
      const distance = Math.hypot(dx, dy) || 1;
      const ux = dx / distance;
      const uy = dy / distance;
      // The reel takes up slack as the scout closes and never pays out.
      w.length = Math.max(w.end, Math.min(w.length - w.reel * STEP, distance));
      ay -= (w.hook.lift ?? 0) * GRAVITY * unit;
      if (w.hook.pull) {
        ax += ux * w.hook.pull * unit;
        ay += uy * w.hook.pull * unit;
      }
      const stretch = distance - w.length;
      w.slack = clamp(-stretch / Math.max(1, w.length), 0, 1);
      if (stretch > 0) {
        const outward = -(s.vx * ux + s.vy * uy);
        const tension = clamp(
          ROPE.stiffness * stretch + ROPE.damping * outward,
          0,
          ROPE.maxPull * unit,
        );
        ax += ux * tension;
        ay += uy * tension;
      }
      effort = (w.hook.gas ?? 0) / 2;
    }
    // Gas is spent by the push: a little on a slack wire, a burst as it bites.
    const push = Math.hypot(ax, ay) / (GAS.full * unit);
    s.gas = push > 0 || effort > 0 ? Math.min(GAS.most, effort + push) : 0;
    ay += GRAVITY * unit;
    s.vx += ax * STEP;
    s.vy += ay * STEP;
    const speed = Math.hypot(s.vx, s.vy);
    const limit = MAX_SPEED * unit;
    if (speed > limit) {
      s.vx *= limit / speed;
      s.vy *= limit / speed;
    }
    s.x += s.vx * STEP;
    s.y += s.vy * STEP;
    stepGas(s, sim, Math.hypot(s.vx, s.vy) * STEP);
  };

  const land = (s, sim) => {
    const { win } = sim.world;
    release(s, sim, "landed");
    // The gas owed for the way in is let out here, not strung back from the way out.
    spendGas(s, sim);
    s.mode = "crouch";
    s.surface = "window";
    s.surfaceKey = winKey(win);
    s.surfaceTop = win.top;
    s.y = win.top - sim.feet.stand;
    s.vy = 0;
    s.modeTime = 0;
    s.landed = s.clock;
    s.gas = 0;
    puff(sim, s.x, win.top - 1, { count: 4, vy: -8, spread: 40 });
    emit(sim, "land-window", s);
  };

  // A landing skids briefly, then the feet hold on the alert's top edge.
  const stepGrounded = (s, sim) => {
    const { W, win } = sim.world;
    if (!winStill(sim, s.surfaceKey)) {
      // The lookout goes with an alert that is dragged. Anyone else leaves,
      // and so does she once it closes or leaves her no room to stand.
      if (s.special !== "lookout" || !win || win.top < STAND_ROOM) {
        s.surfaceLost = true;
        return;
      }
      s.x += win.left - s.surfaceKey.left;
      s.surfaceKey = winKey(win);
      s.surfaceTop = win.top;
    }
    s.vx -= Math.sign(s.vx) * Math.min(Math.abs(s.vx), 900 * unitOf(sim) * STEP);
    const room = s.special === "flare" ? W - FLARE.reach : W;
    s.x = clamp(s.x + s.vx * STEP, win.left + LEDGE, Math.min(win.right - LEDGE, room));
    s.y = s.surfaceTop - sim.feet.stand;
  };

  const jump = (s, sim) => {
    const unit = unitOf(sim);
    // As high as the screen has room for.
    const rise = Math.sqrt(2 * GRAVITY * unit * Math.max(0, s.y - CEILING));
    Object.assign(s, {
      mode: "air",
      vx: 90 * unit,
      vy: -Math.min(150 * unit, rise),
      surface: null,
      flarePose: null,
      modeTime: 0,
    });
  };

  /** A wire to the right edge above the scout: the way out when a plan fails. */
  const BAIL = { hold: HOLD.stick, pull: 420, gas: 1, bail: true };
  const bail = (s, sim) => {
    if (s.mode !== "air" && s.mode !== "rope") jump(s, sim);
    cast(s, sim, BAIL, anchorOf({ right: 90 }, s, sim));
    s.stage = "leave";
    s.stageTime = 0;
    emit(sim, "bail", s);
  };

  const enter = (s, sim) => {
    const { H, ground } = sim.world;
    const unit = unitOf(sim);
    const gravity = GRAVITY * unit;
    const { entry } = s;
    const first = s.pattern.hooks[0];
    const anchor = anchorOf(first.to, s, sim);
    let x = -EXIT.left;
    let y = clamp(entry.y !== undefined ? H * entry.y : entry.depth * unit, 24, ground - 40);
    let vx = entry.vx * unit;
    let vy = entry.vy * unit;
    if (anchor.win && first.approach) {
      // One free arc from the cast to the hook, solved for where it must end.
      const { time, speed, dy, drop, fall } = first.approach;
      vx = Math.max(speed * unit, (anchor.x + EXIT.left) / time);
      x = anchor.x - vx * time;
      if (first.to.land) {
        // Up to a top, then down onto the edge.
        const end = anchor.y - 1 - sim.feet.stand;
        const top = Math.max(CEILING, end - fall * unit);
        const rise = Math.max(0, time - Math.sqrt((2 * (end - top)) / gravity));
        y = top + 0.5 * gravity * rise * rise;
        vy = -gravity * rise;
      } else {
        const floor = ground - sim.feet.stand - FLOOR_GAP;
        y = Math.max(CEILING, anchor.y + dy * unit);
        vy = (Math.min(anchor.y + drop * unit, floor) - y) / time - 0.5 * gravity * time;
      }
    }
    Object.assign(s, {
      mode: "air",
      stage: "seek",
      stageTime: 0,
      modeTime: 0,
      x,
      y,
      vx,
      vy,
      clock: 0,
      since: 0,
    });
    s.entry = { x, y, speed: Math.hypot(vx, vy) };
    emit(sim, "enter", s);
  };

  const due = (hook, s, sim) => {
    const when = hook.when ?? {};
    if (when.x !== undefined && s.x < sim.world.W * when.x) return false;
    if (when.after !== undefined && s.clock - s.since < when.after) return false;
    return true;
  };

  const shouldRelease = (s, sim, w) => {
    const { hook } = w;
    const held = s.clock - w.heldAt;
    if (held >= hook.hold[1]) return "time";
    // A hook on the right edge has done its work when the scout reaches it,
    if (w.edge) return s.x >= w.x ? "edge" : null;
    // and any wire has once its scout is past the edge of the screen.
    if (s.x >= sim.world.W) return "exit";
    // Past and above its hook a rope is slack: let go rather than loop over it.
    if (!w.land && s.x > w.x && s.y < w.y - 6 && s.vy < 0) return "over";
    if (held < hook.hold[0] || !hook.release) return null;
    const distance = Math.hypot(w.x - s.x, w.y - s.y);
    if (hook.release.near !== undefined)
      return distance <= hook.release.near * unitOf(sim) ? "near" : null;
    // Let go once past the hook, or sooner if the arc from here would leave the top.
    const apex = s.y - (s.vy * s.vy) / (2 * GRAVITY * unitOf(sim));
    return s.vy < 0 && (s.x - w.x > hook.release.past * distance || apex < APEX) ? "past" : null;
  };

  const flareBeat = (s, sim) => {
    const shot = s.clock - s.landed;
    s.mode = "flare";
    s.flarePose = (FLARE_BEATS.find(([, until]) => shot < until) ?? FLARE_BEATS.at(-1))[0];
    if (shot >= FLARE_BEATS[1][1] && !s.fired) {
      s.fired = true;
      fireFlare(sim, s.x + s.muzzle.x, s.y + s.muzzle.y);
    }
    return shot >= FLARE_BEATS.at(-1)[1];
  };

  /** Whether every other figure has left the screen. */
  const alone = (s, sim) => sim.actors.every((actor) => actor === s || actor.mode === "gone");

  /** Moves a scout through its pattern; physics does the moving. */
  const brain = (s, sim) => {
    s.stageTime += STEP;
    if (s.surface) {
      if (s.surfaceLost) {
        s.surfaceLost = false;
        bail(s, sim);
        return;
      }
      // A flare scout fires and goes, a lookout stays until everyone else
      // has left, and anyone else stands a beat.
      const over =
        s.special === "flare"
          ? flareBeat(s, sim)
          : s.clock - s.landed >= s.pattern.rest && (s.special !== "lookout" || alone(s, sim));
      if (s.mode === "crouch" && s.clock - s.landed >= 0.1) s.mode = "stand";
      if (!over) return;
      jump(s, sim);
      s.since = s.clock;
    }
    const w = s.wire;
    if (s.wireLost) {
      s.wireLost = false;
      if (s.stage !== "leave") {
        s.hookIndex += 1;
        s.stage = "seek";
        s.since = s.clock;
      }
    }
    if (s.stage === "seek") {
      const hook = s.pattern.hooks[s.hookIndex];
      if (!hook) {
        s.stage = "leave";
        s.stageTime = 0;
      } else if (due(hook, s, sim)) {
        cast(s, sim, hook, anchorOf(hook.to, s, sim));
        s.stage = "hold";
      }
    } else if (w?.state === "held") {
      const { win } = sim.world;
      if (w.land && win) {
        // A landing is the feet coming down through the alert's top edge.
        const feet = s.y + sim.feet.stand;
        if (s.above && feet >= win.top && s.x > win.left + LEDGE && s.x < win.right - LEDGE) {
          land(s, sim);
          s.hookIndex += 1;
          s.stage = "seek";
          return;
        }
        s.above = feet < win.top;
      }
      const reason = shouldRelease(s, sim, w);
      if (reason) {
        release(s, sim, reason);
        // A pattern's hook hands on to its next; the way out has none.
        if (s.stage === "hold") {
          s.hookIndex += 1;
          s.stage = "seek";
          s.since = s.clock;
        }
      }
    }
    // Nobody touches the ground or is left adrift: a kick up and a wire out.
    if (s.mode !== "air" && s.mode !== "rope") return;
    const sinking = s.vy > 0 && s.y + sim.feet.stand > sim.world.ground - 2;
    if (sinking) s.vy = -150 * unitOf(sim);
    if (!s.wire?.hook.bail && (sinking || (s.stage === "leave" && s.stageTime > 3))) bail(s, sim);
  };

  const wantPose = (s) => {
    if (s.mode === "flare") return s.flarePose;
    if (s.mode === "crouch") return "stride";
    if (s.mode === "stand") {
      const hold = s.special === "lookout" ? LOOKOUT.pose : STAND_POSE;
      return Math.floor(s.modeTime / hold) % 2 ? "stand2" : "stand";
    }
    const beat = (period, poses) => poses[Math.floor(s.modeTime / period) % poses.length];
    const w = s.wire;
    if (w?.state === "shot") return "odm3";
    if (w?.state === "held")
      return s.gas > 0.45 ? beat(0.11, ["odm0", "odm1"]) : beat(0.12, ["odm1", "odm2"]);
    if (s.clock - s.releasedAt < 0.1) return "odm2";
    return "odm4";
  };

  /** One step of a scout's own clock: its pattern, wire, flight and pose. */
  const tickScout = (s, sim) => {
    s.clock += STEP;
    s.modeTime += STEP;
    brain(s, sim);
    stepWire(s, sim);
    if (s.mode === "air" || s.mode === "rope") integrate(s, sim);
    else stepGrounded(s, sim);
    s.poseTime += STEP;
    const pose = wantPose(s);
    if (pose !== s.pose && (s.poseTime >= POSE_MIN || s.pose === null)) {
      s.pose = pose;
      s.poseTime = 0;
    }
    if (s.x - EXIT.right > sim.world.W) {
      if (s.wire?.state === "held")
        emit(sim, "release", s, { held: heldFor(s, s.wire), reason: "exit" });
      s.mode = "gone";
      s.wire = null;
      s.trailing = null;
      s.exit = { speed: Math.hypot(s.vx, s.vy) };
      emit(sim, "exit", s);
    }
  };

  const stepScout = (s, sim) => {
    if (s.mode === "gone") return;
    if (s.mode === "wait") {
      const late = sim.time - s.delay;
      const ready = s.pattern.hooks[0].to.win === undefined || sim.world.win;
      if (late >= 0 && (ready || late >= ALERT_WAIT)) enter(s, sim);
      return;
    }
    // `speed` steps of its own clock to each of the event's, so the path is
    // the pattern's own and only takes less time. A lookout's stand is as long
    // as it needs to be: while she stands, her clock is the event's.
    const pace = s.surface && s.special === "lookout" ? 1 : s.speed;
    for (s.owed += pace; s.owed >= 1 && s.mode !== "gone"; s.owed -= 1) tickScout(s, sim);
  };

  /**
   * Adds a scout. `role` names its sheet, `pattern` its movement letter;
   * `entry` overrides parts of the pattern's entry (a lane), `delay` counts
   * from the alert opening in the event's seconds, and `speed` is how many
   * times faster than the event's its own clock runs. `special` is "flare"
   * for the scout who fires one from the alert, or "lookout" for the one who
   * stands on it until everyone else has left.
   */
  const addScout = (
    sim,
    {
      id,
      role,
      pattern,
      delay = 0,
      speed = 1,
      entry = {},
      special = null,
      muzzle = { x: -11, y: -35 },
    },
  ) => {
    const plan = patternOf(pattern);
    const scout = {
      kind: "scout",
      id: id ?? role,
      role,
      pattern: plan,
      entry: { ...plan.entry, ...entry },
      delay,
      speed,
      clock: 0,
      owed: 0,
      special,
      muzzle,
      mode: "wait",
      stage: "wait",
      stageTime: 0,
      modeTime: 0,
      hookIndex: 0,
      x: -EXIT.left,
      y: -40,
      vx: 0,
      vy: 0,
      facing: 1,
      wire: null,
      trailing: null,
      wireLost: false,
      surface: null,
      surfaceLost: false,
      above: false,
      flarePose: null,
      fired: false,
      releasedAt: -1,
      pose: null,
      poseTime: 0,
      gas: 0,
      gasDebt: 0,
      gasTrail: 0,
      gasSurge: 1,
      gasSurgeUntil: 0,
      gasNext: GAS.burst[0],
    };
    sim.actors.push(scout);
    return scout;
  };

  // ------------------------------------------------------------------- horse

  /** The rider: one straight gallop along the taskbar line, never slowing. */
  const addHorse = (sim) => {
    const horse = {
      kind: "horse",
      id: "rider",
      mode: "wait",
      stage: "ride",
      x: -HORSE.half - 8,
      y: sim.world.ground,
      vx: HORSE.speed,
      vy: 0,
      gait: 0,
    };
    horse.entry = { x: horse.x, y: horse.y, speed: HORSE.speed };
    sim.actors.push(horse);
    return horse;
  };

  const stepHorse = (h, sim) => {
    if (h.mode === "gone") return;
    h.y = sim.world.ground;
    if (h.mode === "wait") {
      if (sim.time < HORSE.delay) return;
      h.mode = "run";
      emit(sim, "enter", h);
    }
    h.x += h.vx * STEP;
    const before = Math.floor(h.gait * 7);
    h.gait = (h.gait + STEP / (7 * HORSE.pose)) % 1;
    // A kick of dust each time the hind hooves strike.
    if (before === 6 && Math.floor(h.gait * 7) === 0)
      puff(sim, h.x - 12, sim.world.ground - 1, { count: 2, vx: -20, vy: -12 });
    if (h.x - HORSE.half - 10 > sim.world.W) {
      h.mode = "gone";
      emit(sim, "exit", h);
    }
  };

  const step = (sim) => {
    sim.time += STEP;
    for (const actor of sim.actors) {
      if (actor.kind === "horse") stepHorse(actor, sim);
      else stepScout(actor, sim);
    }
    // Fail-safe: nothing outlives the limit, whatever happened on screen.
    if (sim.time > TIME_LIMIT - 0.5) {
      for (const actor of sim.actors) actor.mode = "gone";
      sim.particles = [];
    }
    stepParticles(sim);
  };

  root.WallBreachScoutSim = {
    STEP,
    REF_WIDTH,
    GRAVITY,
    MAX_SPEED,
    EXIT,
    TIME_LIMIT,
    WIRE,
    HOLD,
    POSE_MIN,
    ALERT_WAIT,
    HORSE,
    FLARE,
    FLARE_BEATS,
    GAS,
    SPEED,
    LOOKOUT,
    STAND_POSE,
    ALERT_PLACE,
    STAND_ROOM,
    LEDGE,
    PATTERNS,
    SQUAD,
    speedOf,
    schedule,
    placeAlert,
    drawOrder,
    patternOf,
    create,
    addScout,
    addHorse,
    scoutFrame: (s) => ({ pose: s.pose ?? "odm4", tilt: 0 }),
    seeded,
    fireFlare,
  };
})(typeof window === "undefined" ? globalThis : window);
