// Visiting and resident cat gags: C08, C11, C73, C75, C77. Each is defined as
// window.IntroEvents.define(id, run, "cats").
(() => {
  const TASKBAR_HEIGHT = 52;
  const COMPACT_WIDTH = 640;
  // The registry loads the kit alongside this module: read it when a gag runs.
  const actorKit = () => window.IntroActor;

  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const between = (random, low, high) => low + random() * (high - low);
  const centreOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  const visible = (element) =>
    Boolean(
      element?.isConnected &&
        !element.classList.contains("is-hidden") &&
        !element.classList.contains("is-closing"),
    );
  // Where a cat may stand: on screen and clear of the taskbar.
  const roamOf = ({ width, height }, margin = 18) => ({
    left: margin,
    top: margin,
    right: width - margin,
    bottom: height - TASKBAR_HEIGHT - margin,
  });
  const nearerSide = (x) => (x < window.innerWidth / 2 ? "left" : "right");
  const offscreenX = (side) => {
    const size = actorKit().SPRITE_SIZE;
    return side === "left" ? -size : window.innerWidth + size;
  };

  // The rectangles a visiting cat should not settle on: open top-level
  // windows and the desktop icons.
  function obstacles() {
    const windows = [...document.querySelectorAll(".window")].filter(
      (win) => visible(win) && !win.parentElement?.closest(".window"),
    );
    const icons = [...document.querySelectorAll(".desktop-icon")];
    return [...windows, ...icons]
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
  }

  // A spot of open ground in the lower three quarters of the desktop: the
  // first of a few samples clear of windows, icons and `avoid` by `keep` px,
  // else the one with the fewest of them.
  const GROUND_CLEARANCE = 30;
  function openGround(random, { avoid = null, keep = 0 } = {}) {
    const { width, height } = viewport();
    const floor = height - TASKBAR_HEIGHT;
    const margin = 48;
    const blocked = obstacles();
    let best = null;
    for (let sample = 0; sample < 24; sample += 1) {
      const x = between(random, margin, width - margin);
      const y = between(random, floor * 0.25, floor - margin);
      let score = blocked.filter(
        (rect) =>
          x > rect.left - GROUND_CLEARANCE &&
          x < rect.right + GROUND_CLEARANCE &&
          y > rect.top - GROUND_CLEARANCE &&
          y < rect.bottom + GROUND_CLEARANCE,
      ).length;
      if (avoid && Math.hypot(x - avoid.x, y - avoid.y) < keep) score += 1;
      if (!best || score < best.score) best = { x, y, score };
      if (score === 0) break;
    }
    return { x: Math.round(best.x), y: Math.round(best.y) };
  }

  // Adds a page listener for the rest of the scene.
  function listen(ctx, type, handler) {
    const options = { capture: true, passive: true };
    window.addEventListener(type, handler, options);
    ctx.clean(() => window.removeEventListener(type, handler, options));
  }

  // ---------------------------------------------------------------------------
  // C08, Pawprints: a visiting cat crosses the desktop at the Neko's walking
  // speed on a gently wandering line with the live Neko trail, drawn under
  // open windows.
  // Over the desktop icons and under main.window-stack (z-index 2), which
  // holds every window.
  const PRINT_Z_INDEX = 1;
  const PATH_STEP = 24;

  // The crossing as points about PATH_STEP px apart from just off one edge
  // to just off the other: a lane across the middle of the desktop with a slow sway.
  function crossingPath({ width, height }, fromLeft, random) {
    const compact = width < COMPACT_WIDTH;
    const margin = 42;
    const floor = height - TASKBAR_HEIGHT;
    const lane = floor * (0.3 + random() * 0.4);
    const sway = compact ? 14 + random() * 12 : 24 + random() * 24;
    const wavelength = compact ? 260 + random() * 120 : 380 + random() * 240;
    const phase = random() * Math.PI * 2;
    const span = width + margin * 2;
    const steps = Math.ceil(span / PATH_STEP);
    const points = [];
    for (let step = 0; step <= steps; step += 1) {
      const travelled = (span * step) / steps;
      const x = fromLeft ? travelled - margin : width + margin - travelled;
      const y = lane + sway * Math.sin((travelled / wavelength) * Math.PI * 2 + phase);
      points.push({ x, y: Math.max(margin, Math.min(floor - margin, y)) });
    }
    return points;
  }

  async function pawprints(ctx, random = Math.random) {
    const fromLeft = random() < 0.5;
    const path = crossingPath(viewport(), fromLeft, random);
    const cat = ctx.guest(
      { side: fromLeft ? "left" : "right", at: path[0].y },
      {
        footprints: {
          zIndex: PRINT_Z_INDEX,
          ttlMs: window.homeNeko.NEKO_FOOTPRINT.ttlMs * 3,
          // Every print gets its full lifetime, even during a long crossing.
          max: Number.POSITIVE_INFINITY,
        },
      },
    );
    await cat.walkPath(path.slice(1));
    cat.remove();
    // The event ends when the last print has faded.
    await ctx.settled();
  }

  // ---------------------------------------------------------------------------
  // C11, Popup chase: the production "Is this popup annoying?" alert dodges
  // the running Neko three times, as the intro's annoyingPopup does, then
  // slides off the screen with the cat after it. After two seconds it returns
  // from the top, resuming its prior awake/asleep state. Yes and No
  // answer the visitor throughout; an answer ends the chase where it is.
  const CHASE_SPEED = 300;
  // The production dodging popup's slide (.dodging-popup-window.is-dodging).
  const DODGE_MS = 360;
  const DODGE_EASING = "cubic-bezier(0.22, 0.61, 0.36, 1)";
  const DODGES = 3;
  const DODGE_SAMPLES = 12;
  const POUNCE_OVERSHOOT = 30;
  const CLAW_FRAME_MS = 90;
  // In the calm form the popup jumps; this pause lets each dodge be read.
  const CALM_BEAT_MS = 700;
  const VISITOR_REACTION_MS = 320;

  // Each dodge goes to the farthest of a dozen spots sampled where the alert
  // may stand, as on the site and in the intro.
  function dodgeSpots({ padding, maxLeft, maxTop }, start, random) {
    const spotAt = (fx, fy) => ({
      left: Math.round(padding + (maxLeft - padding) * fx),
      top: Math.round(padding + (maxTop - padding) * fy),
    });
    const spots = [];
    let from = start;
    for (let dodge = 0; dodge < DODGES; dodge += 1) {
      let farthest = null;
      let farthestDistance = -1;
      for (let sample = 0; sample < DODGE_SAMPLES; sample += 1) {
        const spot = spotAt(random(), random());
        const distance = Math.hypot(spot.left - from.left, spot.top - from.top);
        if (distance > farthestDistance) {
          farthest = spot;
          farthestDistance = distance;
        }
      }
      spots.push(farthest);
      from = farthest;
    }
    return spots;
  }

  // Moves the alert to `spot` and slides it there from where it was drawn.
  function slideTo(ctx, win, popup, spot) {
    const before = win.getBoundingClientRect();
    popup.moveTo(spot.left, spot.top);
    const after = win.getBoundingClientRect();
    const dx = Math.round(before.left - after.left);
    const dy = Math.round(before.top - after.top);
    return ctx.animate(win, [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], DODGE_MS, {
      easing: DODGE_EASING,
    });
  }

  // The last dodge carries the alert off the `side` edge, where it stays drawn.
  function slideOff(ctx, win, side) {
    const rect = win.getBoundingClientRect();
    const dx = side === "left" ? -(rect.right + 30) : window.innerWidth - rect.left + 30;
    return ctx.animate(
      win,
      [{ translate: "0 0" }, { translate: `${Math.round(dx)}px 0` }],
      DODGE_MS * 1.2,
      {
        easing: DODGE_EASING,
        fill: "forwards",
      },
    );
  }

  async function openAnnoyingAlert(ctx, win) {
    const event = window.homeEventRuntime?.randomEventDefinitions.find(
      (definition) => definition.id === "annoying-system-alert",
    );
    if (!event) return false;
    event.run();
    // A cold production event waits for its stylesheet before it opens.
    for (let attempt = 0; attempt < 100 && !visible(win); attempt += 1) await ctx.wait(50);
    return visible(win);
  }

  async function popupChase(ctx, random = Math.random) {
    const win = document.getElementById("random-alert-window");
    const popup = window.homeEventPrompts?.introPopup;
    if (!win || !popup || visible(win)) return;
    popup.singleVisit(true);
    ctx.clean(() => {
      popup.close();
      popup.singleVisit(false);
    });
    if (!(await openAnnoyingAlert(ctx, win))) return;
    // Yes, No or Maximize hand the alert to the visitor.
    const isOpen = () => visible(win) && !win.classList.contains("is-expanded");
    const cat = await ctx.resident();
    const roam = roamOf(viewport());
    const box = win.getBoundingClientRect();
    const spots = dodgeSpots(popup.bounds(), { left: box.left, top: box.top }, random);
    const exitSide = nearerSide(spots.at(-1).left + box.width / 2);
    const prey = {
      get x() {
        return centreOf(win.getBoundingClientRect()).x;
      },
      get y() {
        return centreOf(win.getBoundingClientRect()).y;
      },
    };
    const reach = window.innerWidth < COMPACT_WIDTH ? 96 : box.width / 2 + 34;
    const answered = async () => {
      if (!(await cat.startle())) return;
      await cat.awake(VISITOR_REACTION_MS);
    };
    let slide = Promise.resolve();
    for (let leg = 0; leg <= DODGES; leg += 1) {
      const closed = await cat.chase(prey, {
        speed: CHASE_SPEED,
        catchDistance: reach,
        until: () => !isOpen(),
        maxMs: Number.POSITIVE_INFINITY,
        bounds: roam,
      });
      if (closed === "ended") return answered();
      if (closed !== "caught") return;
      // It has to have landed before it can dodge again; then it is off the
      // moment the cat is close, and the pounce lands where it was.
      await slide;
      if (!isOpen()) return answered();
      const here = { x: prey.x, y: prey.y };
      slide = leg < DODGES ? slideTo(ctx, win, popup, spots[leg]) : slideOff(ctx, win, exitSide);
      const pounce = {
        x: clamp(here.x + Math.sign(cat.x - here.x) * POUNCE_OVERSHOOT, roam.left, roam.right),
        y: clamp(here.y + 10, roam.top, roam.bottom),
      };
      const landed = await cat.walkTo(pounce.x, pounce.y, {
        speed: CHASE_SPEED,
        until: () => !isOpen(),
      });
      if (!landed) return isOpen() ? undefined : answered();
      const side = cat.x > here.x ? "left" : "right";
      ctx.fx.dust(here.x, here.y + 14, { count: 5, reach: [14, 34] });
      if (!(await cat.play(actorKit().CLAW[side], { frameMs: CLAW_FRAME_MS }))) return;
      cat.setSprite("awake");
      if (ctx.reduced) await ctx.wait(CALM_BEAT_MS);
    }
    await slide;
    if (!visible(win)) return answered();
    popup.close();
    // Beaten, it pulls up at the edge, hops in outrage and tears off after it.
    const lookout = exitSide === "left" ? roam.left + 14 : roam.right - 14;
    if (!(await cat.walkTo(lookout, cat.y, { speed: CHASE_SPEED }))) return;
    if (!(await cat.startle({ rise: 10, ms: 200 }))) return;
    await ctx.wait(120);
    if (!(await cat.walkTo(offscreenX(exitSide), cat.y, { speed: CHASE_SPEED }))) return;
    // Remain entirely offscreen for a full two seconds before returning.
    await ctx.wait(2000);
    const returnX = clamp(cat.x, roam.left, roam.right);
    cat.place(returnX, -actorKit().SPRITE_SIZE);
    const destination = cat.origin === "asleep" ? ctx.home() : { x: returnX, y: roam.top };
    if (!(await cat.walkTo(destination.x, destination.y))) return;
    await cat.yawn();
  }

  // ---------------------------------------------------------------------------
  // C73, Grooming cat: a visitor runs on from the nearer side to open ground,
  // licks one paw for a second, scratches itself briskly, and runs back off.
  const SIT_MS = [500, 900];
  const GROOMING = Object.freeze({
    wash: (cat) => cat.wash(),
    scratch: (cat) => cat.play(["scratch1", "scratch2", "scratch1", "scratch2"], { frameMs: 110 }),
    yawn: (cat) => cat.yawn(),
  });

  async function grooming(ctx, random = Math.random) {
    const spot = openGround(random);
    const side = nearerSide(spot.x);
    const cat = ctx.guest({ side, at: spot.y });
    if (!(await cat.walkTo(spot.x, spot.y))) return;
    if (!(await cat.awake(between(random, SIT_MS[0], SIT_MS[1])))) return;
    if (!(await cat.play(["wash1"], { frameMs: 1000 }))) return;
    if (!(await GROOMING.scratch(cat))) return;
    await cat.exit(side);
    await ctx.settled();
  }

  // ---------------------------------------------------------------------------
  // C75, Startled cat: a visitor walks in and dozes on open ground. When the
  // pointer comes near, or a tap lands near it, it jumps and bolts off the
  // far side. Left alone, it wakes, stretches and wanders off.
  const STARTLE_RADIUS = 104;
  const BOLT_SPEED = 340;
  const NAP_MS = 9000;

  async function startledCat(ctx, random = Math.random) {
    let pointer = null;
    let cat = null;
    let dozing = false;
    let startledBy = null;
    // The page's pointer is only read; nothing is caught or prevented.
    const notice = (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      if (!dozing || startledBy) return;
      if (Math.hypot(pointer.x - cat.x, pointer.y - cat.y) > STARTLE_RADIUS) return;
      startledBy = pointer;
      cat.stop();
    };
    listen(ctx, "pointermove", notice);
    listen(ctx, "pointerdown", notice);
    const spot = openGround(random, { avoid: pointer, keep: STARTLE_RADIUS * 2 });
    const from = nearerSide(spot.x);
    cat = ctx.guest({ side: from, at: spot.y });
    if (!(await cat.walkTo(spot.x, spot.y))) return;
    if (!(await cat.awake(between(random, SIT_MS[0], SIT_MS[1])))) return;
    if (!(await cat.yawn())) return;
    dozing = true;
    const slept = await cat.sleep({ ms: NAP_MS });
    dozing = false;
    if (startledBy) {
      await cat.startle();
      const away = startledBy.x < cat.x ? "right" : "left";
      if (ctx.reduced) await cat.fadeOut();
      else if (await cat.walkTo(offscreenX(away), cat.y, { speed: BOLT_SPEED })) cat.remove();
    } else if (slept) {
      if (!(await cat.awake(400))) return;
      if (!(await cat.yawn())) return;
      await cat.exit(random() < 0.5 ? "left" : "right");
    }
    await ctx.settled();
  }

  // ---------------------------------------------------------------------------
  // C77, Scratching post: the desktop Neko claws a desktop icon, which jolts
  // under each stroke and briefly keeps the marks. Then it licks a paw
  // (the Neko set's wash frame) or scratches itself, sits, and goes on as the
  // resident does: back to bed if it was asleep, chasing the pointer if not.
  const POST_GAP = 14;
  const POST_CYCLES = 3;
  const MARK_HOLD_MS = 0;
  const POST_SIT_MS = 900;

  // The icon's picture, which the cat claws at; the label hangs below it.
  const faceOf = (icon) => icon.querySelector("img") ?? icon;

  // A desktop icon wholly on the desktop, not under a window, with room for
  // the cat beside its picture; the side is where the cat stands.
  function scratchingPost(random) {
    const { width, height } = viewport();
    const floor = height - TASKBAR_HEIGHT;
    const room = actorKit().SPRITE_SIZE / 2 + POST_GAP;
    const posts = [];
    for (const icon of document.querySelectorAll(
      '.desktop-icon[data-app]:not([data-app="neko"])',
    )) {
      const rect = icon.getBoundingClientRect();
      if (!rect.width || rect.top < 0 || rect.bottom > floor || rect.left < 0 || rect.right > width)
        continue;
      const face = faceOf(icon).getBoundingClientRect();
      const { x, y } = centreOf(face);
      if (document.elementFromPoint(x, y)?.closest(".desktop-icon") !== icon) continue;
      const sides = ["right", "left"].filter((side) =>
        side === "right" ? face.right + room <= width : face.left - room >= 0,
      );
      if (sides.length) posts.push({ icon, side: sides[0] });
    }
    return posts.length ? posts[Math.floor(random() * posts.length)] : null;
  }

  async function scratchingPostGag(ctx, random = Math.random) {
    const post = scratchingPost(random);
    if (!post) return;
    const { icon, side } = post;
    const cat = await ctx.resident();
    const face = faceOf(icon).getBoundingClientRect();
    const standX = side === "right" ? face.right + POST_GAP : face.left - POST_GAP;
    if (!(await cat.walkTo(standX, face.top + face.height / 2))) return;
    const raked = await cat.scratch(actorKit().OPPOSITE[side], {
      cycles: POST_CYCLES,
      onStrike: (cycle) => {
        if (!icon.isConnected) return false;
        // Marks on the first and last strokes; a stack of three reads as a smudge.
        if (cycle % 2 === 0) {
          ctx.fx.clawMarks(faceOf(icon).getBoundingClientRect(), side, { hold: MARK_HOLD_MS });
        }
        ctx.fx.hit(icon);
        return true;
      },
    });
    if (!raked) return;
    const groom = random() < 0.5 ? GROOMING.wash : GROOMING.scratch;
    if (!(await groom(cat, random))) return;
    if (!(await cat.awake(POST_SIT_MS))) return;
    // It sits on until the marks have gone.
    await ctx.settled();
  }

  window.IntroEvents.define("C08", (ctx) => pawprints(ctx), "cats");
  window.IntroEvents.define("C11", (ctx) => popupChase(ctx), "cats");
  window.IntroEvents.define("C73", (ctx) => grooming(ctx), "cats");
  window.IntroEvents.define("C75", (ctx) => startledCat(ctx), "cats");
  window.IntroEvents.define("C77", (ctx) => scratchingPostGag(ctx), "cats");
})();
