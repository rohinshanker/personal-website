(() => {
  const SPRITE_BASE = "assets/neko-assets/sprites";
  const SIZE = 42;
  const FRAME_MS = 100;
  const SPEED = 300;
  const RUN_FACTOR = 1.6;
  const FOOTPRINT_SPACING = 30;
  const FOOTPRINT_MS = 1600;
  /**
   * Desktop level: above icons and the taskbar, under every window. A cat
   * carrying an icon past a window goes behind it together with its load.
   */
  const CREW_LAYER_Z = "1";
  /** Larger than this in either direction, an element is nudged home, not carried. */
  const CARRY_LIMIT = 160;
  /** Back carry: the load line relative to the sprite centre, and how it moves with the stride. */
  const BACK = Object.freeze({ side: 7, front: -2, shift: 4, tilt: 9, sway: 2, bob: 3 });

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
  /** Claw frames facing a surface on the given side of the cat. */
  const CLAW = Object.freeze({
    top: ["upclaw1", "upclaw2"],
    right: ["rightclaw1", "rightclaw2"],
    bottom: ["downclaw1", "downclaw2"],
    left: ["leftclaw1", "leftclaw2"],
  });
  const OCTANTS = Object.freeze(Object.keys(RUN));
  /** Which way a back load leans for each facing: -1 back to the left, 1 to the right. */
  const LEAN = Object.freeze({
    right: -1,
    downright: -1,
    upright: -1,
    left: 1,
    downleft: 1,
    upleft: 1,
    up: 0,
    down: 0,
  });
  const FOOTPRINT_OFFSETS = Object.freeze({
    right: [-12, 6],
    left: [12, 6],
    down: [6, -12],
    up: [6, 12],
    downright: [-8, -8],
    downleft: [8, -8],
    upright: [-8, 8],
    upleft: [8, 8],
  });

  const directionFor = (dx, dy) => {
    const octant = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
    return OCTANTS[octant];
  };

  /**
   * Each frame decoded once into a data URL, so a cat changing sprite ten
   * times a second makes no requests even when the HTTP cache is off (a
   * routed test page). Until a frame decodes it falls back to its file.
   */
  const decoded = new Map();
  let preloaded = false;
  const spriteUrl = (name) => `${SPRITE_BASE}/${name}.png`;
  const spriteSource = (name) => decoded.get(name) ?? spriteUrl(name);
  const preload = () => {
    if (preloaded) return;
    preloaded = true;
    const names = [
      "awake",
      "scratch1",
      "scratch2",
      ...Object.values(RUN).flat(),
      ...Object.values(CLAW).flat(),
      ...OCTANTS.map((direction) => `fp_${direction}`),
    ];
    for (const name of names) {
      const image = new Image();
      image.addEventListener(
        "load",
        () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          canvas.getContext("2d").drawImage(image, 0, 0);
          decoded.set(name, canvas.toDataURL("image/png"));
        },
        { once: true },
      );
      image.src = spriteUrl(name);
    }
  };

  const viewport = () => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  });

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  const createCrew = (kit) => {
    const cats = new Set();
    let layer = null;
    let bedLease = null;
    let bedUsed = false;
    kit.onCleanup(() => {
      if (bedUsed) bedLease.undo();
    });

    const crewLayer = () => {
      if (!layer?.isConnected) {
        layer = kit.layer("earthquake-crew-layer");
        layer.style.setProperty("--earthquake-layer-z", CREW_LAYER_Z);
      }
      return layer;
    };

    /** The y of a cat's centre standing on the floor line (the top of the taskbar). */
    const floorY = () => kit.displace.bounds().bottom - SIZE / 2 + 4;

    /**
     * A cat standing just off `edge` ("left", "right", "top", "bottom") at
     * `at` along it (default: the floor line, or the middle). `speed` is in px
     * per kit second.
     */
    const cat = ({ edge = "right", at, speed = SPEED, borrowed } = {}) => {
      preload();
      const size = viewport();
      const start = {
        left: [-SIZE, at ?? floorY()],
        right: [size.width + SIZE, at ?? floorY()],
        top: [at ?? size.width / 2, -SIZE],
        bottom: [at ?? size.width / 2, size.height + SIZE],
      }[edge];
      if (!start) throw new Error(`kit.crew.cat: unknown edge ${edge}`);

      const image = borrowed?.image ?? document.createElement("img");
      image.classList.add(borrowed ? "earthquake-bed-neko" : "earthquake-crew-cat");
      image.alt = "";
      image.draggable = false;
      if (borrowed) {
        Object.assign(image.style, {
          transform: "none",
          position: "fixed",
          zIndex: "1",
          pointerEvents: "none",
        });
      } else crewLayer().append(image);

      let token = 0;
      let stride = 0;
      let travelled = 0;
      let removed = false;
      let lifting = false;
      const neko = {
        el: image,
        x: borrowed?.x ?? start[0],
        y: borrowed?.y ?? start[1],
        speed,
        facing: edge === "right" ? "left" : "right",
        /** The handle on its back, or null. */
        carrying: null,
      };

      const setSprite = (name) => {
        if (image.dataset.sprite === name) return;
        image.dataset.sprite = name;
        image.src = spriteSource(name);
      };

      /** Seats the load on the spine: leaning back when running sideways, swaying with the stride. */
      const seatLoad = () => {
        const handle = neko.carrying;
        if (!handle) return;
        const { width, height } = handle.home();
        const lean = LEAN[neko.facing];
        const spine = neko.y - (lean === 0 ? BACK.front : BACK.side);
        handle.setPose({
          x: neko.x - width / 2 + lean * BACK.shift,
          y: spine - height - (stride ? 0 : BACK.bob),
          rotate: lean * BACK.tilt + (stride ? BACK.sway : -BACK.sway),
        });
      };

      const place = (x, y) => {
        neko.x = x;
        neko.y = y;
        image.style.left = `${Math.round(x - SIZE / 2)}px`;
        image.style.top = `${Math.round(y - SIZE / 2)}px`;
        seatLoad();
      };

      const dropFootprint = (direction) => {
        const print = document.createElement("img");
        print.className = "earthquake-crew-print";
        print.alt = "";
        const [ox, oy] = FOOTPRINT_OFFSETS[direction];
        print.style.left = `${Math.round(neko.x + ox - 16)}px`;
        print.style.top = `${Math.round(neko.y + oy - 6)}px`;
        print.src = spriteSource(`fp_${direction}`);
        crewLayer().prepend(print);
        kit.spawn(async () => {
          try {
            await kit.animate(print, [{ opacity: 0.72 }, { opacity: 0 }], {
              duration: FOOTPRINT_MS,
            });
          } finally {
            print.remove();
          }
        });
      };

      Object.assign(neko, {
        /**
         * Runs in a straight line to (x, y). Resolves true on arrival, false
         * when `halt()`, another move or `remove()` ended it. Under reduced
         * motion there is no run: the cat, and its load, are simply there.
         */
        walkTo(x, y, { speed: walkSpeed = neko.speed } = {}) {
          token += 1;
          const mine = token;
          const direction = directionFor(x - neko.x, y - neko.y);
          neko.facing = direction;
          let clock = 0;
          let frame = 0;
          let arrived = false;
          stride = 0;
          setSprite(RUN[direction][0]);
          if (kit.reducedMotion) {
            if (removed) return Promise.resolve(false);
            place(x, y);
            return Promise.resolve(true);
          }
          return kit
            .frames(({ dt }) => {
              if (mine !== token || removed) return false;
              const remaining = Math.hypot(x - neko.x, y - neko.y);
              const step = Math.min(remaining, (walkSpeed / 1000) * dt);
              clock += dt;
              if (clock >= FRAME_MS) {
                clock %= FRAME_MS;
                frame ^= 1;
                stride = frame;
                setSprite(RUN[direction][frame]);
              }
              if (remaining > 0) {
                place(
                  neko.x + ((x - neko.x) * step) / remaining,
                  neko.y + ((y - neko.y) * step) / remaining,
                );
                travelled += step;
                if (travelled >= FOOTPRINT_SPACING) {
                  travelled = 0;
                  dropFootprint(direction);
                }
              }
              if (Math.hypot(x - neko.x, y - neko.y) <= 0.5) {
                place(x, y);
                arrived = true;
                return false;
              }
              return true;
            })
            .then(() => arrived);
        },
        runTo(x, y) {
          return neko.walkTo(x, y, { speed: neko.speed * RUN_FACTOR });
        },
        /** Ends the current walk where the cat stands. */
        halt() {
          token += 1;
          stride = 0;
          setSprite("awake");
          seatLoad();
        },
        /**
         * Hops `handle`'s element onto its back. Resolves false if it could
         * not: it carries or is lifting another, or the handle is released.
         */
        async pickUp(handle) {
          if (neko.carrying || lifting || handle.isReleased()) return false;
          lifting = true;
          try {
            neko.halt();
            const { width, height } = handle.home();
            const lean = LEAN[neko.facing];
            const seat = {
              x: neko.x - width / 2 + lean * BACK.shift,
              y: neko.y - (lean === 0 ? BACK.front : BACK.side) - height - BACK.bob,
              rotate: lean * BACK.tilt - BACK.sway,
            };
            const lifted = await handle.moveTo(seat, {
              duration: 260,
              easing: "ease-out",
              arc: 18,
              clamp: false,
            });
            if (!lifted) return false;
            neko.carrying = handle;
            seatLoad();
            return true;
          } finally {
            lifting = false;
          }
        },
        /**
         * Sets the load down in its home slot with an arc and a puff of dust,
         * and releases its handle exactly. Resolves false if it was not home.
         */
        async putDown({ duration = 340 } = {}) {
          const handle = neko.carrying;
          if (!handle) return false;
          neko.carrying = null;
          const home = handle.home();
          const landed = await handle.restore({ duration, easing: "ease-out", arc: 22 });
          if (landed && kit.fx) {
            kit.spawn(() =>
              kit.fx.dust(home.left + home.width / 2, home.top + home.height - 4, { count: 4 }),
            );
          }
          return landed;
        },
        /** A small fix gesture: claws at `target` (a handle, or `{ x, y }`) twice. */
        async fix(target, { cycles = 2, frameMs = 90 } = {}) {
          neko.halt();
          let point = target;
          if (typeof target?.rect === "function") {
            const rect = target.rect();
            point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          }
          const dx = point.x - neko.x;
          const dy = point.y - neko.y;
          const side =
            Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "bottom" : "top";
          for (let cycle = 0; cycle < cycles; cycle += 1) {
            for (const name of CLAW[side]) {
              setSprite(name);
              await kit.wait(frameMs);
            }
          }
          setSprite("awake");
        },
        /** Runs off `edge` (default: the nearer side) and leaves. */
        async exit(edge) {
          const size = viewport();
          const side = edge ?? (neko.x < size.width / 2 ? "left" : "right");
          const goal = {
            left: [-SIZE, neko.y],
            right: [size.width + SIZE, neko.y],
            top: [neko.x, -SIZE],
            bottom: [neko.x, size.height + SIZE],
          }[side];
          await neko.runTo(goal[0], goal[1]);
          neko.remove();
        },
        /** Takes the cat away at once. A load still on its back stays where it is. */
        remove() {
          removed = true;
          token += 1;
          neko.carrying = null;
          if (!borrowed) image.remove();
          cats.delete(neko);
        },
      });

      setSprite(RUN[neko.facing][0]);
      place(neko.x, neko.y);
      cats.add(neko);
      return neko;
    };

    /** A stand point kept on screen, with room for a load as wide as `width` on its back. */
    const onScreen = (x, y, width) => {
      const size = viewport();
      const halfWidth = Math.max(SIZE, width) / 2;
      return {
        x: clamp(x, halfWidth, size.width - halfWidth),
        y: clamp(y, SIZE / 2, size.height - SIZE / 2),
      };
    };

    /** Where a cat stands to lift an element drawn at `rect`: beside it, on its floor. */
    const pickupStand = (neko, rect) => {
      const side = neko.x < rect.left + rect.width / 2 ? -1 : 1;
      return onScreen(
        rect.left + rect.width / 2 + side * (rect.width / 2 + SIZE / 2 - 12),
        rect.bottom - SIZE / 2 + 4,
        rect.width,
      );
    };

    /** Where a cat stands to set an element down in `home`: under the slot, so the drop is short. */
    const homeStand = (home) =>
      onScreen(home.left + home.width / 2, home.top + home.height - 13, home.width);

    /**
     * One cat returns one handle: it runs to the element, lifts it onto its
     * back, walks it to its slot, sets it down and gives it a pat. A window
     * (or anything larger than a cat can carry) gets a pat and slides home.
     */
    const isBed = (handle) => handle.element.matches('.desktop-icon[data-app="neko"]');
    const fetchBed = async (handle) => {
      if (handle.isReleased()) return false;
      if (kit.reducedMotion) return handle.restore();
      bedLease = kit.home.neko.reserveDesktopNeko();
      const borrowed = bedLease.begin();
      bedUsed = true;
      const neko = cat({ borrowed, speed: 350 });
      try {
        neko.el.dataset.bedPhase = "waking";
        if (bedLease.asleep) {
          for (const step of bedLease.wakeSequence) {
            neko.el.src = spriteSource(step.sprite);
            await kit.wait(step.duration);
          }
        }
        neko.el.dataset.bedPhase = "pickup";
        await carryHome(neko, handle, { fix: false, ownBed: true });
        const slot = handle.home();
        neko.el.dataset.bedPhase = "climb";
        await neko.walkTo(slot.left + slot.width / 2, slot.top + slot.height / 2);
        const { x, y } = neko;
        neko.remove();
        bedLease.finish(x, y);
        bedUsed = false;
        return true;
      } finally {
        neko.remove();
      }
    };
    const carryHome = async (neko, handle, { fix = true, ownBed = false } = {}) => {
      if (isBed(handle) && !ownBed) return fetchBed(handle);
      if (handle.isReleased()) return false;
      const reach = pickupStand(neko, handle.rect());
      if (!(await neko.runTo(reach.x, reach.y)) || handle.isReleased()) return false;
      const { width, height } = handle.home();
      if (width > CARRY_LIMIT || height > CARRY_LIMIT) {
        await neko.fix(handle, { cycles: 1 });
        return handle.restore({ duration: 520, arc: 12 });
      }
      if (!(await neko.pickUp(handle))) return false;
      if (ownBed) neko.el.dataset.bedPhase = "carry";
      const slot = handle.home();
      const stand = homeStand(slot);
      await neko.walkTo(stand.x, stand.y);
      const landed = await neko.putDown();
      if (landed && fix) {
        await neko.fix(
          { x: slot.left + slot.width / 2, y: slot.top + slot.height / 2 },
          { cycles: 1 },
        );
      }
      return landed;
    };

    /**
     * Sends `cats` cats (default up to three, never more than the items) to
     * return every handle. They share one queue, each taking the item
     * nearest to it, enter from alternating edges, and resolve when the last
     * cat has left. Under reduced motion no cat runs: each item fades back.
     */
    const dispatch = async (
      handles,
      { cats: count = 3, edges = ["right", "left"], speed = SPEED, fix = true } = {},
    ) => {
      for (const handle of handles) {
        if (handle.isHome()) handle.release();
      }
      const beds = handles.filter((handle) => !handle.isReleased() && isBed(handle));
      const queue = handles.filter((handle) => !handle.isReleased() && !isBed(handle));
      const bedWork = Promise.all(beds.map(fetchBed));
      if (kit.reducedMotion) {
        for (const handle of queue) await handle.restore();
        await bedWork;
        return;
      }
      const nearest = (neko) => {
        let best = 0;
        let bestDistance = Number.POSITIVE_INFINITY;
        queue.forEach((handle, index) => {
          const rect = handle.rect();
          const distance = Math.hypot(rect.left + rect.width / 2 - neko.x, rect.bottom - neko.y);
          if (distance < bestDistance) {
            best = index;
            bestDistance = distance;
          }
        });
        return queue.splice(best, 1)[0];
      };
      const worker = async (index) => {
        await kit.wait(index * 260);
        const neko = cat({ edge: edges[index % edges.length], speed });
        while (queue.length) {
          const handle = nearest(neko);
          if (!handle.isReleased()) await carryHome(neko, handle, { fix });
        }
        await neko.exit();
      };
      const crewSize = Math.max(0, Math.min(count, queue.length));
      await Promise.all([
        bedWork,
        ...Array.from({ length: crewSize }, (_, index) => worker(index)),
      ]);
    };

    return Object.freeze({
      cat,
      carryHome,
      dispatch,
      floorY,
      /** The cats on screen now. */
      cats: () => [...cats],
      SIZE,
    });
  };

  window.homeEventCarryingCrew = Object.freeze({ createCrew, directionFor });
})();
