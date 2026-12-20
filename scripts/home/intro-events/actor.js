// A Neko that walks, chases, hops, scratches, clicks, carries and sleeps on the
// real desktop: the startup-animation prototype's shared/neko-actor.js ported
// to intro events, at the production Neko's walking speed and with its trail.
// README.md in this folder is the contract. A scene creates every actor, and
// coordinates are viewport px of the sprite's centre.
(() => {
  const { NEKO_GAIT, getRunDirection: directionFor } = window.homeNeko;
  const FRAME_MS = NEKO_GAIT.frameMs;
  const SLEEP_FRAME_MS = 850;
  const SPRITE_SIZE = NEKO_GAIT.spriteSize;
  const HALF = SPRITE_SIZE / 2;
  // The production Neko's NEKO_SPEED: 10 px every 100 ms frame.
  const WALK_SPEED = (NEKO_GAIT.stepPx * 1000) / FRAME_MS;
  // A chase steps exactly onto its catch distance; the square root that measures
  // it afterwards can come back a few 1e-14 px long.
  const CATCH_TOLERANCE = 0.01;
  const ARRIVE_DISTANCE = 0.5;
  const CARRY_OVERLAP = 8;
  const CARRY_STACK_GAP = 6;
  const HEAD_BOB = 2;
  // Back carry: the load line relative to the sprite centre, and how it moves.
  const BACK_SPINE_SIDE = 7;
  const BACK_SPINE_FRONT = -2;
  const BACK_SHIFT = 4;
  const BACK_TILT = 9;
  const BACK_SWAY = 2;
  const BACK_BOB = 3;
  const PICK_UP_MS = 260;
  const PICK_UP_RISE = 18;
  const PUT_DOWN_RISE = 22;
  const PUT_DOWN_SETTLE = 3;
  const PUT_DOWN_PEAK_AT = 0.5;
  const PUT_DOWN_LANDS_AT = 0.86;
  const FADE_OUT_MS = 220;
  // Prints laid in the calm form are drawn as they look late in their fade.
  const CALM_PRINT_OPACITY = "0.3";
  const PRINT_Z_INDEX = 9999;
  const ACTOR_Z_INDEX = "10000";

  const RUN = Object.freeze({
    right: ["right1", "right2"],
    downright: ["downright1", "downright2"],
    down: ["down1", "down2"],
    downleft: ["downleft1", "downleft2"],
    left: ["left1", "left2"],
    upleft: ["upleft1", "upleft2"],
    up: ["up1", "up2"],
    upright: ["upright1", "upright2"],
  });
  // Claw frames that face a surface on the given side of the cat.
  const CLAW = Object.freeze({
    top: ["upclaw1", "upclaw2"],
    right: ["rightclaw1", "rightclaw2"],
    bottom: ["downclaw1", "downclaw2"],
    left: ["leftclaw1", "leftclaw2"],
  });
  const OPPOSITE = Object.freeze({ left: "right", right: "left", top: "bottom", bottom: "top" });
  // Which way a back load leans for each facing: -1 back to the left, 1 to the right.
  const BACK_LEAN = Object.freeze({
    right: -1,
    downright: -1,
    upright: -1,
    left: 1,
    downleft: 1,
    upleft: 1,
    up: 0,
    down: 0,
  });

  const easeOut = (t) => 1 - (1 - t) ** 3;
  // Marks the promise a verb returns as handled, so a verb nobody awaits does
  // not report an unhandled rejection when the scene ends. An await still
  // sees the rejection.
  const handled =
    (verb) =>
    (...args) => {
      const result = verb(...args);
      result?.catch?.(() => {});
      return result;
    };

  // An angle in degrees as the equivalent turn in (-180, 180].
  const shortTurn = (degrees) => {
    const turn = ((((degrees + 180) % 360) + 360) % 360) - 180;
    return turn === -180 ? 180 : turn;
  };

  // One carrying motion per item across every cat on the page: the latest of
  // pickUp, putDown and release owns it, and an earlier one resolves false.
  // A motion's holder is the cat carrying the item, or null while it is in
  // the air or let go.
  const itemMotions = new WeakMap();
  function takeItem(item, holder) {
    itemMotions.get(item)?.holder?.drop(item);
    const motion = { holder };
    itemMotions.set(item, motion);
    return motion;
  }
  const movesItem = (item, motion) => itemMotions.get(item) === motion;

  /**
   * host: what the scene lends an actor.
   *   frames(step)   runs step(deltaMs) every animation frame until it returns
   *                  a value; resolves to it, rejects when the scene ends
   *   reduced        the calm form
   *   fx             the scene's effects (clawMarks, tapRing, dust)
   *   own(animation) the scene cancels it when it ends
   *   print(element, ttlMs, { lingers }) the scene shows a footprint and
   *                  removes it later; one that lingers outlives the scene
   *   sprites        sprite name to image URL (homeNeko.NEKO_SPRITES)
   *   footprintPair(x, y, direction, moveX, moveY, firstSide)
   *   viewport()     { width, height }
   * options: image (an img to animate), x, y, label, guest (adds exit, fadeOut
   *   and remove), speed, footprints
   *   ({ ttlMs, max, zIndex } or false; size and spacing are canonical).
   */
  function createActor(
    host,
    { image, x, y, label, guest = false, speed = WALK_SPEED, footprints = {} },
  ) {
    const el = document.createElement("span");
    el.className = "intro-neko-actor";
    el.setAttribute("aria-hidden", "true");
    el.dataset.part = label;
    Object.assign(el.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: `${SPRITE_SIZE}px`,
      height: `${SPRITE_SIZE}px`,
      zIndex: ACTOR_Z_INDEX,
      pointerEvents: "none",
      transform: "translate(-50%, -50%)",
    });
    if (image.isConnected) image.before(el);
    else document.body.append(el);
    el.append(image);
    Object.assign(image.style, {
      position: "absolute",
      left: "0",
      top: "0",
      transform: "none",
      pointerEvents: "none",
    });
    const names = new Map(Object.entries(host.sprites).map(([name, src]) => [src, name]));
    const prints = footprints && {
      ...window.homeNeko.NEKO_FOOTPRINT,
      zIndex: PRINT_Z_INDEX,
      ...footprints,
      spacing: window.homeNeko.NEKO_FOOTPRINT.spacing,
    };
    const trail = [];
    // Unknown when the image shows a frame outside the map: the first verb sets one.
    let sprite = names.get(image.getAttribute("src")) ?? null;
    let token = 0;
    let disposed = false;
    let frameClock = 0;
    let stride = 0;
    let lastPrint = null;
    let printSide = 1;

    const actor = {
      el,
      x,
      y,
      speed,
      facing: "down",
      carried: [],
    };

    // A verb claims the cat; it ends early, resolving false, once another
    // verb claims it, stop() is called or the cat is removed.
    const claim = () => {
      token += 1;
      return token;
    };
    const holds = (claimed) => claimed === token && !disposed;

    function setSprite(name) {
      if (disposed || sprite === name) return;
      sprite = name;
      image.src = host.sprites[name] ?? host.sprites.awake;
    }

    // Where each carried item is drawn: a stack above the head, or a load
    // leaning on the back that sways and bobs with the stride.
    function carryPose(item, stackTop, bob) {
      if (item.carry !== "back") {
        return { x: actor.x, y: stackTop - item.height / 2 + bob, rotate: 0 };
      }
      const lean = BACK_LEAN[actor.facing] ?? 0;
      const load = item.backHeight ?? item.height;
      const spine = actor.y - (lean === 0 ? BACK_SPINE_FRONT : BACK_SPINE_SIDE);
      const rotate = lean * BACK_TILT + (stride ? BACK_SWAY : -BACK_SWAY);
      // Rotate about the load line rather than the item's centre.
      const pivot = load - item.height / 2;
      const radians = (rotate * Math.PI) / 180;
      const top = spine - load - (stride ? 0 : BACK_BOB);
      return {
        x: actor.x + lean * BACK_SHIFT + pivot * Math.sin(radians),
        y: top + item.height / 2 + pivot - pivot * Math.cos(radians),
        rotate,
      };
    }

    function carryLayout(bob = 0) {
      const layout = new Map();
      let stackTop = actor.y - HALF + CARRY_OVERLAP;
      for (const item of actor.carried) {
        layout.set(item, carryPose(item, stackTop, bob));
        if (item.carry !== "back") stackTop -= item.height - CARRY_STACK_GAP;
      }
      return layout;
    }

    function syncCarried(bob = 0, except = null) {
      for (const [item, pose] of carryLayout(bob)) {
        if (item !== except) item.place(pose.x, pose.y, { rotate: pose.rotate });
      }
    }

    function place(nx, ny, bob = 0) {
      if (disposed) return;
      actor.x = nx;
      actor.y = ny;
      el.style.left = `${Math.round(nx)}px`;
      el.style.top = `${Math.round(ny)}px`;
      syncCarried(bob);
    }

    function showPrint({ src, side, x: left, y: top }, settled) {
      const print = document.createElement("img");
      print.className = `desktop-neko-footprint desktop-neko-footprint--${side < 0 ? "left" : "right"}`;
      print.src = src;
      print.alt = "";
      print.draggable = false;
      print.setAttribute("aria-hidden", "true");
      Object.assign(print.style, {
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        zIndex: String(prints.zIndex),
        animationDuration: `${prints.ttlMs}ms`,
        ...(settled ? { animation: "none", opacity: CALM_PRINT_OPACITY } : {}),
      });
      host.print(print, prints.ttlMs, { lingers: !guest });
      trail.push(print);
      while (trail.length > prints.max) trail.shift().remove();
    }

    function dropPrints(direction, moveX, moveY, settled = false) {
      if (!prints) return;
      for (const placement of host.footprintPair(
        actor.x,
        actor.y,
        direction,
        moveX,
        moveY,
        printSide,
      )) {
        showPrint(placement, settled);
      }
      printSide *= -1;
    }

    // Desktop Neko lays a pair after a step, then once its displacement
    // from the previous pair reaches the canonical spacing.
    function travel(ux, uy, length, direction, bob, settled = false) {
      place(actor.x + ux * length, actor.y + uy * length, bob);
      if (
        prints &&
        (!lastPrint ||
          Math.hypot(actor.x - lastPrint.x, actor.y - lastPrint.y) >= prints.spacing - 1e-9)
      ) {
        dropPrints(direction, ux, uy, settled);
        lastPrint = { x: actor.x, y: actor.y };
      }
    }

    // The run cycle: a new frame every 100 ms of scene time, and at most one
    // per rendered frame so a slow frame still alternates. Returns whether
    // the frame changed.
    function strideFrame(delta) {
      frameClock += delta;
      if (frameClock < FRAME_MS) return false;
      frameClock = 0;
      stride ^= 1;
      return true;
    }

    const bobFor = () => (stride ? -HEAD_BOB : 0);

    function arrive() {
      setSprite("awake");
      syncCarried();
      return true;
    }

    // Holds for `ms` of scene time; false once the claim is lost.
    function hold(claimed, ms) {
      let elapsed = 0;
      return host.frames((delta) => {
        if (!holds(claimed)) return false;
        elapsed += delta;
        return elapsed >= ms ? true : undefined;
      });
    }

    function walkPath(points, { speed: walkSpeed, until = null } = {}) {
      if (disposed) return Promise.resolve(false);
      const claimed = claim();
      frameClock = 0;
      if (host.reduced) {
        // Arrive without the run; the trail is laid already settled.
        for (const point of points) {
          const dx = point.x - actor.x;
          const dy = point.y - actor.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 0) {
            actor.facing = directionFor(dx, dy);
            let remaining = distance;
            while (remaining > 0) {
              const step = Math.min(remaining, NEKO_GAIT.stepPx);
              travel(dx / distance, dy / distance, step, actor.facing, 0, true);
              remaining -= step;
            }
          }
        }
        return Promise.resolve(arrive());
      }
      const pxPerMs = (walkSpeed ?? actor.speed) / 1000;
      let index = 0;
      return host.frames((delta) => {
        if (!holds(claimed) || until?.()) return false;
        if (!strideFrame(delta)) return undefined;
        const bob = bobFor();
        let budget = pxPerMs * FRAME_MS;
        while (index < points.length) {
          const dx = points[index].x - actor.x;
          const dy = points[index].y - actor.y;
          const distance = Math.hypot(dx, dy);
          if (distance <= ARRIVE_DISTANCE) {
            place(points[index].x, points[index].y, bob);
            index += 1;
            continue;
          }
          if (budget <= 0) break;
          const step = Math.min(distance, budget);
          actor.facing = directionFor(dx, dy);
          travel(dx / distance, dy / distance, step, actor.facing, bob);
          budget -= step;
        }
        if (index >= points.length) return arrive();
        setSprite(RUN[actor.facing][stride]);
        return undefined;
      });
    }

    function chase(
      target,
      { speed: chaseSpeed, catchDistance = 24, until = null, maxMs = 6000, bounds = null } = {},
    ) {
      if (disposed) return Promise.resolve("interrupted");
      const claimed = claim();
      frameClock = 0;
      const pxPerMs = (chaseSpeed ?? actor.speed) / 1000;
      let elapsed = 0;
      const goal = () => {
        if (!bounds) return { x: target.x, y: target.y };
        return {
          x: Math.max(bounds.left, Math.min(bounds.right, target.x)),
          y: Math.max(bounds.top, Math.min(bounds.bottom, target.y)),
        };
      };
      return host.frames((delta) => {
        if (!holds(claimed)) return "interrupted";
        if (until?.()) return "ended";
        elapsed += delta;
        if (elapsed >= maxMs) return "timeout";
        const { x: goalX, y: goalY } = goal();
        const dx = goalX - actor.x;
        const dy = goalY - actor.y;
        const distance = Math.hypot(dx, dy);
        const reach = Math.max(ARRIVE_DISTANCE, catchDistance) + CATCH_TOLERANCE;
        if (host.reduced) {
          if (distance <= reach) return arrive() && "caught";
          // Calm: kept at the catch distance with no run of its own.
          place(goalX - (dx / distance) * catchDistance, goalY - (dy / distance) * catchDistance);
          return arrive() && "caught";
        }
        if (!strideFrame(delta)) return undefined;
        if (distance <= reach) return arrive() && "caught";
        const direction = directionFor(dx, dy);
        actor.facing = direction;
        setSprite(RUN[direction][stride]);
        const step = Math.min(distance - catchDistance, pxPerMs * FRAME_MS);
        travel(dx / distance, dy / distance, step, direction, bobFor());
        return undefined;
      });
    }

    function hopTo(tx, ty, { ms = 260, rise = 18 } = {}) {
      if (disposed) return Promise.resolve(false);
      const claimed = claim();
      const fromX = actor.x;
      const fromY = actor.y;
      actor.facing = directionFor(tx - fromX, ty - fromY);
      if (host.reduced || !(ms > 0)) {
        place(tx, ty);
        return Promise.resolve(arrive());
      }
      setSprite(RUN[actor.facing][1]);
      let elapsed = 0;
      return host.frames((delta) => {
        if (!holds(claimed)) return false;
        elapsed += delta;
        const p = Math.min(1, elapsed / ms);
        place(fromX + (tx - fromX) * p, fromY + (ty - fromY) * p - 4 * rise * p * (1 - p));
        return p >= 1 ? arrive() : undefined;
      });
    }

    // A verb's own animation ends with the verb when another verb takes the cat.
    async function holdWith(claimed, ms, animation) {
      const held = await hold(claimed, ms);
      if (!held) animation?.cancel();
      return held;
    }

    async function startle({ rise = 12, ms = 240 } = {}) {
      if (disposed) return false;
      const claimed = claim();
      setSprite("awake");
      let jump = null;
      if (!host.reduced) {
        jump = host.own(
          el.animate(
            [
              { translate: "0 0" },
              { translate: `0 ${-rise}px`, offset: 0.4 },
              { translate: "0 0" },
            ],
            { duration: ms, easing: "ease-out" },
          ),
        );
      }
      return holdWith(claimed, ms, jump);
    }

    async function frames(claimed, list, frameMs) {
      for (const name of list) {
        if (!holds(claimed)) return false;
        setSprite(name);
        if (!(await hold(claimed, frameMs))) return false;
      }
      return holds(claimed);
    }

    async function play(list, { frameMs = FRAME_MS, repeat = 1 } = {}) {
      if (disposed) return false;
      const claimed = claim();
      for (let cycle = 0; cycle < repeat; cycle += 1) {
        if (!(await frames(claimed, list, frameMs))) return false;
      }
      return true;
    }

    async function click(point, { side = "left", taps = 1, frameMs = 90 } = {}) {
      if (disposed) return false;
      const claimed = claim();
      const [reach, strike] = CLAW[side];
      for (let tap = 0; tap < taps; tap += 1) {
        if (!(await frames(claimed, [reach], frameMs))) return false;
        setSprite(strike);
        if (point) host.fx.tapRing(point);
        if (!(await hold(claimed, frameMs))) return false;
      }
      setSprite("awake");
      return true;
    }

    // Scratches a surface on `side` of the cat. Each cycle marks `target` (an
    // element) on its edge facing the cat, then calls onStrike(cycle); a strike
    // that returns false stops the scratch, which then resolves false.
    async function scratch(
      side,
      { cycles = 3, target = null, frameMs = 110, onStrike = null } = {},
    ) {
      if (disposed) return false;
      const claimed = claim();
      const [reach, strike] = CLAW[side];
      for (let cycle = 0; cycle < cycles; cycle += 1) {
        if (onStrike?.(cycle) === false) return false;
        if (target?.isConnected) host.fx.clawMarks(target.getBoundingClientRect(), OPPOSITE[side]);
        if (!(await frames(claimed, [reach, strike, reach, strike], frameMs))) return false;
      }
      setSprite("awake");
      return true;
    }

    // Walks to `side` of an element and scratches it from there.
    async function scratchElement(
      element,
      { side = "right", cycles = 2, frameMs = 110, gap = 14, speed: walkSpeed } = {},
    ) {
      const rect = element.getBoundingClientRect();
      const middleX = rect.left + rect.width / 2;
      const middleY = rect.top + rect.height / 2;
      const [standX, standY] = {
        right: [rect.right + gap, middleY],
        left: [rect.left - gap, middleY],
        bottom: [middleX, rect.bottom + gap],
        top: [middleX, rect.top - gap],
      }[side];
      if (!(await walkPath([{ x: standX, y: standY }], { speed: walkSpeed }))) return false;
      return scratch(OPPOSITE[side], { cycles, target: element, frameMs });
    }

    async function awake(ms = 400) {
      if (disposed) return false;
      const claimed = claim();
      setSprite("awake");
      return hold(claimed, ms);
    }

    // Mouth closed, open, open, closed; `settle` is the frame it is left on.
    async function yawn({ frameMs = 220, settle = "awake" } = {}) {
      const done = await play(["yawn1", "yawn2", "yawn2", "yawn1"], { frameMs });
      if (done) setSprite(settle);
      return done;
    }

    const wash = () => play(["wash1", "awake", "wash1", "awake"], { frameMs: 200 });

    // The two sleeping frames until `ms` passes (true) or another verb wakes it (false).
    function sleep({ ms = Number.POSITIVE_INFINITY } = {}) {
      if (disposed) return Promise.resolve(false);
      const claimed = claim();
      let clock = 0;
      let elapsed = 0;
      let frame = 0;
      setSprite("sleep1");
      return host.frames((delta) => {
        if (!holds(claimed)) return false;
        clock += delta;
        elapsed += delta;
        if (clock >= SLEEP_FRAME_MS) {
          clock -= SLEEP_FRAME_MS;
          frame ^= 1;
          setSprite(frame ? "sleep2" : "sleep1");
        }
        return elapsed >= ms ? true : undefined;
      });
    }

    // Lifts an item with a small hop onto the stack above the head, or with
    // carry "back" onto the back, following the cat if it moves meanwhile.
    // Carrying does not claim the cat: it rides along with whatever verb moves
    // it, and stop() does not end it. Each item has one motion at a time.
    const holder = {
      drop(item) {
        const index = actor.carried.indexOf(item);
        if (index < 0) return;
        actor.carried.splice(index, 1);
        syncCarried();
      },
    };

    async function pickUp(item, { carry = "head", hop = true } = {}) {
      if (disposed) return false;
      const motion = takeItem(item, holder);
      item.carry = carry;
      actor.carried.push(item);
      if (hop && !host.reduced) {
        // From the angle it lies at, turning the short way round.
        const from = { x: item.x, y: item.y, rotate: shortTurn(item.pose?.rotate ?? 0) };
        let elapsed = 0;
        await host.frames((delta) => {
          if (disposed || !movesItem(item, motion)) return false;
          elapsed += delta;
          const p = Math.min(1, elapsed / PICK_UP_MS);
          const slot = carryLayout().get(item);
          if (!slot) return false;
          syncCarried(0, item);
          item.place(
            from.x + (slot.x - from.x) * p,
            from.y + (slot.y - from.y) * p - 4 * PICK_UP_RISE * p * (1 - p),
            { rotate: from.rotate + shortTurn(slot.rotate - from.rotate) * p },
          );
          return p >= 1 ? true : undefined;
        });
      }
      if (disposed || !movesItem(item, motion)) return false;
      syncCarried();
      return true;
    }

    // Sets an item down centred at (x, y): an arc, a small give under its
    // weight as it lands, and dust.
    async function putDown(item, x, y, { duration = 340 } = {}) {
      if (disposed || !actor.carried.includes(item)) return false;
      const motion = takeItem(item, null);
      item.carry = null;
      if (host.reduced) {
        item.place(x, y, { rotate: 0 });
        return true;
      }
      // The intro's keyframes: up over the higher end, down onto the spot by
      // PUT_DOWN_LANDS_AT of the eased time, then a give under its weight.
      const from = { x: item.x, y: item.y };
      const peak = { x: (from.x + x) / 2, y: Math.min(from.y, y) - PUT_DOWN_RISE };
      const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      let elapsed = 0;
      const landed = await host.frames((delta) => {
        if (disposed || !movesItem(item, motion)) return false;
        elapsed += delta;
        const p = Math.min(1, elapsed / duration);
        const q = easeOut(p);
        if (q < PUT_DOWN_PEAK_AT) {
          const at = lerp(from, peak, q / PUT_DOWN_PEAK_AT);
          item.place(at.x, at.y, { rotate: 0 });
        } else if (q < PUT_DOWN_LANDS_AT) {
          const at = lerp(
            peak,
            { x, y },
            (q - PUT_DOWN_PEAK_AT) / (PUT_DOWN_LANDS_AT - PUT_DOWN_PEAK_AT),
          );
          item.place(at.x, at.y, { rotate: 0 });
        } else {
          const give = Math.sin((Math.PI * (q - PUT_DOWN_LANDS_AT)) / (1 - PUT_DOWN_LANDS_AT));
          item.place(x, y + PUT_DOWN_SETTLE * give, { rotate: 0 });
        }
        return p >= 1 ? true : undefined;
      });
      if (!landed) return false;
      item.place(x, y, { rotate: 0 });
      host.fx.dust(x, y + item.height / 2 - 6, { count: 4, ms: [260, 320] });
      return true;
    }

    // Lets go of a carried item where it is drawn, upright, with no arc or dust.
    function release(item) {
      if (!actor.carried.includes(item)) return false;
      takeItem(item, null);
      item.carry = null;
      item.place(item.x, item.y, { rotate: 0 });
      return true;
    }

    // Ends the current verb where the cat stands.
    function stop() {
      claim();
    }

    // Stops every verb and leaves carried items where they are drawn. The
    // scene calls this when it ends; prints stay the scene's until they fade.
    function dispose() {
      if (disposed) return;
      claim();
      for (const item of [...actor.carried]) release(item);
      disposed = true;
    }

    // A visiting cat leaves the page; the resident is handed back instead.
    function remove() {
      dispose();
      el.remove();
    }

    // Walks off the given screen edge and is removed. Calm: it fades out where it is.
    async function exit(side = "right") {
      if (disposed) return false;
      if (host.reduced) return fadeOut();
      const { width, height } = host.viewport();
      const [tx, ty] = {
        right: [width + SPRITE_SIZE, actor.y],
        left: [-SPRITE_SIZE, actor.y],
        bottom: [actor.x, height + SPRITE_SIZE],
        top: [actor.x, -SPRITE_SIZE],
      }[side];
      const arrived = await walkPath([{ x: tx, y: ty }]);
      if (arrived) remove();
      return arrived;
    }

    async function fadeOut(ms = FADE_OUT_MS) {
      if (disposed) return false;
      const claimed = claim();
      const fade = host.own(
        el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: "forwards" }),
      );
      const faded = await holdWith(claimed, ms, fade);
      if (faded) remove();
      return faded;
    }

    const verbs = {
      ...(guest ? { exit, fadeOut, remove } : {}),
      walkTo: (tx, ty, options) => walkPath([{ x: tx, y: ty }], options),
      walkPath,
      chase,
      stop,
      hopTo,
      startle,
      click,
      scratch,
      scratchElement,
      play,
      awake,
      yawn,
      wash,
      sleep,
      pickUp,
      putDown,
      release,
      setSprite,
      place,
      dispose,
    };
    for (const [name, verb] of Object.entries(verbs)) actor[name] = handled(verb);
    Object.defineProperties(actor, {
      sprite: { get: () => sprite, enumerable: true },
      removed: { get: () => disposed, enumerable: true },
    });
    place(x, y);
    return actor;
  }

  // Every frame an actor can show is fetched before the first cat needs it,
  // so a visiting cat never blinks while a sprite loads.
  const preloaded = Object.values(window.homeNeko.NEKO_SPRITES).map((url) => {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    return image;
  });

  window.IntroActor = Object.freeze({
    createActor,
    directionFor,
    preloaded,
    RUN,
    CLAW,
    OPPOSITE,
    FRAME_MS,
    SPRITE_SIZE,
    WALK_SPEED,
  });
})();
