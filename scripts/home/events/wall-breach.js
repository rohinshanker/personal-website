(() => {
  const Art = window.WallBreachScoutArt;
  const Sim = window.WallBreachScoutSim;
  const Smoke = window.WallBreachScoutSmoke;
  const TABLEAU = { fadeIn: 300, hold: 2600, fadeOut: 600 };
  const TABLEAU_GAP = 4;
  const api = { probe: null };
  const pixelScale = () => (innerWidth < 600 ? 1 : 2);

  /** The soot event's six blobs on an offscreen sheet, in gas white. */
  const smokeSheet = (random) =>
    window.homeEventSootSprites.renderSootPuffSheet({ random, shades: Smoke.SHADES }).canvas;

  const createScene = (kit) => {
    const layer = kit.layer("wb-scouts");
    const canvas = document.createElement("canvas");
    canvas.className = "wb-scouts-canvas";
    canvas.setAttribute("aria-hidden", "true");
    layer.append(canvas);
    const ctx = canvas.getContext("2d");
    const scale = pixelScale();
    const fit = () => {
      const w = Math.ceil(innerWidth / scale);
      const h = Math.ceil(innerHeight / scale);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${w * scale}px`;
        canvas.style.height = `${h * scale}px`;
      }
      ctx.imageSmoothingEnabled = false;
    };
    fit();
    return {
      layer,
      canvas,
      ctx,
      scale,
      fit,
      random: kit.random,
      sprites: new Map(),
      smoke: kit.reducedMotion ? null : smokeSheet(kit.random),
    };
  };

  const toCanvas = (scene, frame) => {
    const sprite = document.createElement("canvas");
    sprite.width = frame.w;
    sprite.height = frame.h;
    const ctx = sprite.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scene.images.get(frame.name), ...frame.rect, 0, 0, frame.w, frame.h);
    if (frame.name === "armin" && frame.muzzle) {
      // The sheet's red muzzle smoke is a wide bar. Keep the gun and gold
      // animation; the scene supplies the rounded burst and rising smoke.
      const pixels = ctx.getImageData(0, 0, frame.w, frame.h);
      const muzzleY = frame.oy + frame.muzzle[1];
      for (let y = 0; y < muzzleY; y++) {
        for (let x = 0; x < frame.w; x++) {
          const i = (y * frame.w + x) * 4;
          if (pixels.data[i] >= 80 && pixels.data[i + 1] <= 32 && pixels.data[i + 2] <= 32)
            pixels.data[i + 3] = 0;
        }
      }
      ctx.putImageData(pixels, 0, 0);
    }
    return { sprite, ox: frame.ox, oy: frame.oy };
  };

  const cached = (scene, frame) => {
    const key = `${frame.name}|${frame.rect}`;
    if (!scene.sprites.has(key)) scene.sprites.set(key, toCanvas(scene, frame));
    return scene.sprites.get(key);
  };

  const scoutSprite = (scene, role, pose) => cached(scene, Art.paintScout(role, pose));
  const horseSprite = (scene, gait) => cached(scene, Art.paintHorse(gait));

  const blit = (ctx, { sprite, ox, oy }, x, y) => {
    ctx.drawImage(sprite, Math.round(x) - ox, Math.round(y) - oy);
  };

  /** One straight run of wire: dark with a light edge, stepped on the grid. */
  const wireRun = (ctx, x0, y0, x1, y1) => {
    let x = x0;
    let y = y0;
    const dx = Math.abs(x1 - x);
    const dy = -Math.abs(y1 - y);
    const sx = x < x1 ? 1 : -1;
    const sy = y < y1 ? 1 : -1;
    const steep = -dy > dx;
    let error = dx + dy;
    for (let guard = 0; guard < 4000; guard += 1) {
      ctx.fillStyle = "#d4d8de";
      ctx.fillRect(steep ? x - 1 : x, steep ? y : y - 1, 1, 1);
      ctx.fillStyle = "#26252d";
      ctx.fillRect(x, y, 1, 1);
      if (x === x1 && y === y1) break;
      const doubled = 2 * error;
      if (doubled >= dy) {
        error += dy;
        x += sx;
      }
      if (doubled <= dx) {
        error += dx;
        y += sy;
      }
    }
  };

  /**
   * A wire one sprite pixel wide from the hip to its hook. Taut, it is a
   * straight line; `slack` (0 to 1, in flight and coming home) hangs its
   * middle below that line.
   */
  const drawWire = (ctx, from, to, { hooked, slack }) => {
    const chord = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const sag = Math.min(14, 0.1 * slack * chord);
    const runs = sag >= 1 ? Math.max(2, Math.ceil(chord / 8)) : 1;
    let x = Math.round(from[0]);
    let y = Math.round(from[1]);
    for (let index = 1; index <= runs; index += 1) {
      const p = index / runs;
      const nextX = Math.round(from[0] + (to[0] - from[0]) * p);
      const nextY = Math.round(from[1] + (to[1] - from[1]) * p + sag * 4 * p * (1 - p));
      wireRun(ctx, x, y, nextX, nextY);
      x = nextX;
      y = nextY;
    }
    if (hooked) {
      ctx.fillStyle = "#9aa1a8";
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  };

  const PARTICLE_COLORS = { dust: "#c2b394", flare: "#fff3c4", spark: "#ffcf6e" };

  /**
   * ODM gas, as the soot event's smoke: each puff is one blob of the sheet,
   * scaled without smoothing to the size its age gives it. The blobs scale
   * continuously, as the soot event's do; only the figures keep to whole
   * pixels. Smoke passes behind the alert (`cover`, its box while any of it
   * shows), so its words and button are never smoked over.
   */
  const drawGas = ({ ctx, canvas, smoke }, particles, cover) => {
    const { width: cellsWide, height: cellsHigh } = Smoke.SHEET;
    ctx.save();
    if (cover) {
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height);
      ctx.rect(cover.left, cover.top, cover.right - cover.left, cover.bottom - cover.top);
      ctx.clip("evenodd");
    }
    for (const p of particles) {
      if (p.kind !== "gas") continue;
      const { x, y, width, height, alpha } = Smoke.frame(p);
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        smoke,
        p.shape * cellsWide,
        0,
        cellsWide,
        cellsHigh,
        x - width / 2,
        y - height / 2,
        width,
        height,
      );
    }
    ctx.restore();
  };

  /** The side of a dust, spark or flare-smoke square at its age, in sprite pixels. */
  const sizeOf = (p) => Math.max(1, Math.round(p.size + (p.grow * p.age) / p.life));

  const drawParticles = (ctx, particles, kinds) => {
    for (const p of particles) {
      if (!kinds.includes(p.kind)) continue;
      const age = p.age / p.life;
      const shade = age + (p.shade || 0);
      // Thin out in steps, as pixel art does, rather than a smooth fade. The
      // flare's round stays bright until it has left the screen.
      ctx.globalAlpha = p.kind === "flare" || age < 0.5 ? 1 : age < 0.8 ? 0.6 : 0.3;
      const size = sizeOf(p);
      ctx.fillStyle =
        p.kind === "smoke"
          ? shade < 0.25
            ? "#e31111"
            : shade < 0.6
              ? "#9b0c0c"
              : "#530505"
          : PARTICLE_COLORS[p.kind];
      ctx.fillRect(Math.round(p.x - size / 2), Math.round(p.y - size / 2), size, size);
      if (p.kind === "flare") {
        ctx.fillStyle = "#ff5a3c";
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) + 1, 2, 1);
      }
    }
    ctx.globalAlpha = 1;
  };

  const drawMuzzleBurst = (ctx, actor) => {
    const age = actor.clock - actor.landed - Sim.FLARE_BEATS[1][1];
    if (actor.mode !== "flare" || age < 0 || age >= 0.12) return;
    const x = Math.round(actor.x + actor.muzzle.x);
    const y = Math.round(actor.y + actor.muzzle.y);
    const widths = age < 0.06 ? [2, 4, 6, 6, 4, 2] : [2, 4, 4, 2];
    ctx.fillStyle = "#e31111";
    widths.forEach((width, row) => {
      ctx.fillRect(x - width / 2, y - Math.floor(widths.length / 2) + row, width, 1);
    });
  };

  const drawScout = (scene, actor) => {
    const flaring = actor.mode === "flare";
    // Standing figures bob one pixel; the bloom's recoil lifts Armin one.
    const bob =
      actor.flarePose === "flareFire"
        ? -1
        : flaring
          ? Math.floor((actor.clock - actor.landed) / Sim.STAND_POSE) % 2
          : 0;
    blit(
      scene.ctx,
      scoutSprite(scene, actor.role, Sim.scoutFrame(actor).pose),
      actor.x,
      actor.y + bob,
    );
  };

  const drawSim = (scene, sim, cover) => {
    const { ctx, canvas } = scene;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawParticles(ctx, sim.particles, ["dust"]);
    drawGas(scene, sim.particles, cover);
    for (const actor of sim.actors) {
      if (actor.kind !== "scout") continue;
      for (const w of [actor.trailing, actor.wire]) {
        if (w)
          drawWire(ctx, [actor.x - 1, actor.y], [w.tipX, w.tipY], {
            hooked: w.state === "held",
            slack: w.slack,
          });
      }
    }
    for (const actor of Sim.drawOrder(sim.actors)) {
      if (actor.mode === "gone" || actor.mode === "wait") continue;
      if (actor.kind === "horse")
        blit(ctx, horseSprite(scene, Math.floor(actor.gait * 7)), actor.x, actor.y);
      else drawScout(scene, actor);
    }
    for (const actor of sim.actors) {
      if (actor.kind === "scout" && actor.fired) drawMuzzleBurst(ctx, actor);
    }
    drawParticles(ctx, sim.particles, ["smoke", "flare", "spark"]);
  };

  // ------------------------------------------------------------- the world

  const alertState = (win) => {
    if (win.getAttribute("aria-hidden") !== "false" || win.classList.contains("is-hidden"))
      return "closed";
    if (win.classList.contains("is-closing")) return "closing";
    if (win.classList.contains("is-opening")) return "opening";
    return "open";
  };

  /** The top of the taskbar in CSS pixels: the floor of the desktop. */
  const floorOf = () =>
    document.querySelector(".taskbar")?.getBoundingClientRect().top ?? innerHeight;

  /** The screen in sprite pixels. The alert counts only while it stands open. */
  const measure = (scene, win) => {
    const box = alertState(win) === "open" ? win.getBoundingClientRect() : null;
    const s = scene.scale;
    return {
      W: innerWidth / s,
      H: innerHeight / s,
      ground: floorOf() / s,
      win: box && {
        left: box.left / s,
        top: box.top / s,
        right: box.right / s,
        bottom: box.bottom / s,
      },
    };
  };

  /** The alert's box on whole sprite pixels while any of it is drawn, else null. */
  const coverOf = (scene, win) => {
    if (alertState(win) === "closed") return null;
    const box = win.getBoundingClientRect();
    const s = scene.scale;
    return {
      left: Math.floor(box.left / s),
      top: Math.floor(box.top / s),
      right: Math.ceil(box.right / s),
      bottom: Math.ceil(box.bottom / s),
    };
  };

  /** The highest edge of the flare's round and red smoke, or null with none in the air. */
  const flareTop = (particles) =>
    particles
      .filter((p) => p.kind === "flare" || p.kind === "smoke")
      .reduce((top, p) => Math.min(top ?? Infinity, p.y - sizeOf(p) / 2), null);

  const snapshot = (scene, sim, win) => ({
    t: sim.time,
    scale: scene.scale,
    alert: alertState(win),
    world: { ...sim.world, win: sim.world.win && { ...sim.world.win } },
    flareTop: flareTop(sim.particles),
    // The height of the flare's round while it is in the air.
    round: sim.particles.find((p) => p.kind === "flare")?.y ?? null,
    actors: sim.actors.map((a) => ({
      id: a.id,
      kind: a.kind,
      role: a.role ?? null,
      pattern: a.pattern?.letter ?? null,
      speed: a.speed ?? 1,
      special: a.special ?? null,
      mode: a.mode,
      stage: a.stage,
      x: a.x,
      y: a.y,
      vx: a.vx,
      vy: a.vy,
      pose: a.kind === "scout" ? Sim.scoutFrame(a).pose : `gallop${Math.floor(a.gait * 7)}`,
      entry: a.entry && { ...a.entry },
      surface: a.surface ?? null,
      flarePose: a.flarePose ?? null,
      wire: a.wire && {
        state: a.wire.state,
        length: a.wire.length,
        x: a.wire.x,
        y: a.wire.y,
        tipX: a.wire.tipX,
        tipY: a.wire.tipY,
        onWindow: Boolean(a.wire.win),
        swing: Boolean(a.wire.hook.swing),
      },
    })),
    particles: sim.particles.reduce((counts, p) => {
      counts[p.kind] = (counts[p.kind] ?? 0) + 1;
      return counts;
    }, {}),
    // The gas in the air, by the scout that let it out.
    gasBy: sim.particles.reduce((counts, p) => {
      if (p.kind === "gas") counts[p.by] = (counts[p.by] ?? 0) + 1;
      return counts;
    }, {}),
  });

  const feetTable = () => ({ stand: Art.footOf(Art.paintScout("armin", "stand")) });

  const createSim = (kit, scene, win) =>
    Sim.create({ world: measure(scene, win), random: kit.random, feet: feetTable() });

  /** Runs a simulation on the canvas until everyone has left and the smoke is gone. */
  const fly = (kit, scene, win, sim) =>
    kit.frames(({ dt }) => {
      const started = performance.now();
      scene.fit();
      sim.world = measure(scene, win);
      sim.advance(dt / 1000);
      sim.drain();
      drawSim(scene, sim, coverOf(scene, win));
      api.probe?.({
        ...snapshot(scene, sim, win),
        letter: null,
        work: performance.now() - started,
      });
      return !sim.done();
    });

  /** The rider and the squad, from the moment the alert opens. */
  const ride = async (kit, scene, win) => {
    const sim = createSim(kit, scene, win);
    const [mx, my] = Art.paintScout("armin", "flareFire").muzzle;
    const squad = Sim.schedule(innerWidth < 600);
    Sim.addHorse(sim);
    for (const line of squad) Sim.addScout(sim, { ...line, muzzle: { x: mx, y: my } });
    scene.layer.dataset.phase = "scouts";
    await fly(kit, scene, win, sim);
  };

  // ------------------------------------------------------- reduced motion

  /**
   * A still tableau: the rider mid-screen, the squad standing in a row between
   * the alert and the rider, and on the alert Armin with the flare up and the
   * lookout at its right end, where she stands in the event.
   */
  const drawTableau = (scene, win) => {
    const { ctx, canvas } = scene;
    const world = measure(scene, win);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const horse = Art.paintHorse(0);
    blit(ctx, horseSprite(scene, 0), world.W / 2, world.ground);
    const stand = feetTable().stand;
    const squad = Art.SCOUTS.filter((role) => role !== "armin" && role !== "mikasa");
    const tallest = Math.max(...squad.map((role) => Art.paintScout(role, "stand").oy));
    // Heads clear of the alert's lower edge where there is room, feet clear of the rider.
    const row = Math.min(
      world.ground - horse.oy - TABLEAU_GAP - stand,
      Math.max(
        world.ground - stand - 110,
        world.win ? world.win.bottom + TABLEAU_GAP + tallest : 0,
      ),
    );
    squad.forEach((role, index) => {
      blit(
        ctx,
        scoutSprite(scene, role, "stand"),
        28 + (index * (world.W - 56)) / (squad.length - 1),
        row,
      );
    });
    if (!world.win) return;
    const x = (world.win.left + world.win.right) / 2;
    const y = world.win.top - stand;
    blit(ctx, scoutSprite(scene, "mikasa", "stand"), world.win.right - Sim.LEDGE, y);
    blit(ctx, scoutSprite(scene, "armin", "flareAim"), x, y);
    const [mx, my] = Art.paintScout("armin", "flareAim").muzzle;
    if (!scene.plume) {
      // Fired once, from where the muzzle is now. Half a second on, the round
      // has left through the top of the screen and its whole trail hangs.
      const plume = Sim.create({ world, random: scene.random, feet: {} });
      Sim.fireFlare(plume, x + mx, y + my);
      for (let i = 0; i < 2; i++) plume.advance(0.25);
      scene.plume = { particles: plume.particles, x: x + mx, y: y + my };
    }
    ctx.save();
    ctx.translate(Math.round(x + mx - scene.plume.x), Math.round(y + my - scene.plume.y));
    drawParticles(ctx, scene.plume.particles, ["smoke", "flare", "spark"]);
    ctx.restore();
  };

  /** Fades the canvas in, holds it and fades it out while `draw` keeps it current. */
  const still = async (kit, scene, timing, draw) => {
    let showing = true;
    kit.spawn(async () => {
      await kit.animate(scene.canvas, [{ opacity: 0 }, { opacity: 1 }], {
        duration: timing.fadeIn,
        fill: "forwards",
      });
      await kit.wait(timing.hold);
      await kit.animate(scene.canvas, [{ opacity: 1 }, { opacity: 0 }], {
        duration: timing.fadeOut,
        fill: "forwards",
      });
      showing = false;
    });
    await kit.frames(() => {
      scene.fit();
      draw();
      return showing;
    });
  };

  const tableau = async (kit, scene, win) => {
    scene.layer.dataset.phase = "tableau";
    await still(kit, scene, TABLEAU, () => drawTableau(scene, win));
  };

  const play = async (kit, images) => {
    const win = document.getElementById("wall-breach-window");
    const scene = createScene(kit);
    scene.images = images;
    if (kit.reducedMotion) await tableau(kit, scene, win);
    else await ride(kit, scene, win);
  };
  window.homeEventWallBreach = Object.assign(api, { play });
})();
