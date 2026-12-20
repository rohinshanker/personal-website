// A scene owns its listeners, temporary DOM, animations, footprints and the
// borrowed cat until it ends or is interrupted. README.md in this folder is
// the contract. Coordinates are viewport px; a cat's are its sprite's centre.
(() => {
  // A frame longer than this (a hidden tab, a stall) counts as this long, so a
  // cat never jumps across the screen when the page comes back.
  const MAX_FRAME_MS = 1000;
  const SIT_UP_MS = 1000;
  const SCRATCH_GAP = 12;
  const VISITOR_REACTION_MS = 320;
  const TASKBAR_HEIGHT = 52;
  const DISMISS_DUST = Object.freeze({
    count: 8,
    angle: [0, Math.PI * 2],
    reach: [24, 70],
  });

  // Marks a returned promise as handled, so a helper nobody awaits does not
  // report an unhandled rejection when the scene ends. An await still sees it.
  const handled =
    (helper) =>
    (...args) => {
      const result = helper(...args);
      result?.catch?.(() => {});
      return result;
    };

  window.createIntroScene = (control, detail) => {
    const { signal } = control;
    const pending = new AbortController();
    const cleanup = [];
    const animations = new Set();
    const prints = new Set();
    const subscribers = new Set();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sprites = window.homeNeko.NEKO_SPRITES;
    let raf = 0;
    let resident = null;
    let lease = null;
    let sleepAtEnd = false;
    let sitUp = null;
    let ended = false;

    function clean(fn) {
      if (ended) fn();
      else cleanup.push(fn);
    }

    // Refuses new work once the run was stopped or has ended.
    const live = () => {
      signal.throwIfAborted();
      pending.signal.throwIfAborted();
    };

    function add(element, parent = document.body) {
      live();
      parent.append(element);
      clean(() => element.remove());
      return element;
    }

    // Every owned animation is cancelled when the scene ends, finished or
    // not: a finished forwards fill keeps applying until it is cancelled by
    // its handle. `running` counts the ones still playing, for settled().
    let running = 0;
    function own(animation) {
      if (ended) {
        animation.cancel();
        return animation;
      }
      animations.add(animation);
      running += 1;
      const played = () => {
        running -= 1;
      };
      animation.finished.then(played, played);
      return animation;
    }

    // Settles with done(value), rejects with fail(error), or rejects when the
    // scene ends. All three detach the abort listener: a long gag can wait
    // many times on the same signal.
    function during(start) {
      const ending = pending.signal;
      ending.throwIfAborted();
      const promise = new Promise((resolve, reject) => {
        let cancel;
        const done = (value) => {
          ending.removeEventListener("abort", abort);
          resolve(value);
        };
        const fail = (error) => {
          ending.removeEventListener("abort", abort);
          reject(error);
        };
        const abort = () => {
          cancel?.();
          reject(ending.reason);
        };
        ending.addEventListener("abort", abort, { once: true });
        cancel = start(done, fail);
      });
      // A verb nobody awaits must not report an unhandled rejection at the end.
      promise.catch(() => {});
      return promise;
    }

    // One animation frame loop per scene. Each subscriber measures its own
    // elapsed time on the same rAF clock as desktop Neko. Actors use held gait
    // ticks; effects may use continuous time. A step that throws fails
    // its own promise; the others keep running until the run's own cleanup.
    function tick(now) {
      raf = 0;
      for (const subscriber of [...subscribers]) {
        const delta = Math.min(MAX_FRAME_MS, Math.max(0, now - subscriber.last));
        subscriber.last = now;
        try {
          subscriber.step(delta);
        } catch (error) {
          subscribers.delete(subscriber);
          subscriber.fail(error);
        }
      }
      if (subscribers.size) raf = window.requestAnimationFrame(tick);
    }

    function frames(step) {
      return during((done, fail) => {
        const subscriber = {
          last: performance.now(),
          fail,
          step: (delta) => {
            const result = step(delta);
            if (result === undefined) return;
            subscribers.delete(subscriber);
            done(result);
          },
        };
        subscribers.add(subscriber);
        raf ||= window.requestAnimationFrame(tick);
        return () => subscribers.delete(subscriber);
      });
    }

    const wait = (ms) =>
      during((done) => {
        const timer = window.setTimeout(done, ms);
        return () => clearTimeout(timer);
      });

    function animate(element, keyframes, ms, options = {}) {
      return during((done) => {
        // A stationary fade is the calm version of several events. Preserve
        // its viewing time while shortening any remaining spatial movement.
        const moves = keyframes.some((frame) =>
          ["transform", "translate", "rotate", "scale", "left", "top"].some((key) => key in frame),
        );
        const animation = element.animate(keyframes, {
          ...options,
          duration: reduced && moves ? Math.min(ms, 80) : ms,
        });
        // Some choreography holds the end frame. Release it with the scene.
        if (["forwards", "both"].includes(options.fill)) clean(() => animation.cancel());
        animation.onfinish = done;
        animation.oncancel = done;
        return () => animation.cancel();
      });
    }

    const fx = window.IntroFx.createFx({ add, own, reduced });

    // A footprint stays until its fade ends or the scene does. The resident's
    // trail lingers: it fades over its own life even after the scene.
    function print(element, ttlMs, { lingers = false } = {}) {
      document.body.append(element);
      const entry = { element, lingers, timer: 0 };
      entry.timer = window.setTimeout(() => {
        element.remove();
        prints.delete(entry);
      }, ttlMs);
      prints.add(entry);
    }

    const host = Object.freeze({
      frames,
      reduced,
      fx,
      own,
      print,
      sprites,
      footprintPair: window.homeNeko.getFootprintPair,
      viewport: () => ({ width: window.innerWidth, height: window.innerHeight }),
    });

    const visiting = (image, x, y, options) => {
      const cat = window.IntroActor.createActor(host, {
        ...options,
        image,
        x,
        y,
        label: "Visiting cat",
        guest: true,
      });
      clean(() => cat.remove());
      return cat;
    };

    // Borrows the desktop Neko where it is, in the pose it has.
    function cat() {
      live();
      if (!resident) {
        lease = window.homeNeko.reserveDesktopNeko();
        const { image, x, y } = lease.begin();
        resident = window.IntroActor.createActor(host, { image, x, y, label: "Desktop Neko" });
        resident.origin = lease.asleep ? "asleep" : "awake";
        clean(() => {
          resident.dispose();
          resident.el.replaceWith(image);
        });
      }
      return resident;
    }

    // The resident for a gag: a sleeping cat sits up in its bed for about a
    // second first, with no full wake-up sequence.
    async function residentCat() {
      const borrowed = cat();
      if (borrowed.origin === "asleep") {
        sitUp ??= borrowed.awake(SIT_UP_MS);
        await sitUp;
      }
      return borrowed;
    }

    // A visiting cat just off the named edge (`at` is its position along that
    // edge), or at a point. Round one passed (x, y).
    function guest(place, options = {}) {
      live();
      const where = typeof place === "number" ? { x: place, y: options } : place;
      const settings = typeof place === "number" ? {} : options;
      const image = document.createElement("img");
      image.className = "desktop-neko-cat intro-guest";
      image.alt = "";
      image.draggable = false;
      image.setAttribute("aria-hidden", "true");
      image.src = sprites.awake;
      const { width, height } = host.viewport();
      const size = window.IntroActor.SPRITE_SIZE;
      const at =
        where.at ?? (where.side === "left" || where.side === "right" ? height / 2 : width / 2);
      const [x, y] = {
        left: [-size, at],
        right: [width + size, at],
        top: [at, -size],
        bottom: [at, height + size],
      }[where.side] ?? [where.x, where.y];
      return withRoundOneShims(visiting(image, x, y, settings));
    }

    // Resolves once every footprint and effect this scene started has ended.
    async function settled() {
      while (prints.size || running) await wait(100);
    }

    // Where a cat stands to scratch `rect` from `side`, kept on screen above
    // the taskbar; `fits` says whether it needed no moving to stay there.
    function standBeside(rect, side) {
      const half = window.IntroActor.SPRITE_SIZE / 2;
      const middleX = rect.left + rect.width / 2;
      const middleY = rect.top + rect.height / 2;
      const [x, y] = {
        top: [middleX, rect.top - SCRATCH_GAP],
        right: [rect.right + SCRATCH_GAP, middleY],
        left: [rect.left - SCRATCH_GAP, middleY],
        bottom: [middleX, rect.bottom + SCRATCH_GAP],
      }[side];
      const { width, height } = host.viewport();
      const clampedX = Math.max(half, Math.min(width - half, x));
      const clampedY = Math.max(half, Math.min(height - TASKBAR_HEIGHT - half, y));
      return { x: clampedX, y: clampedY, fits: clampedX === x && clampedY === y };
    }

    // The intro's dismissal of a window by claws: the cat walks up to its top
    // edge (or the nearest side with room), rakes it with the claw frames
    // facing it while marks appear and the window jolts, throws chrome dust,
    // and only then runs `dismiss`, the window's own close action. If the
    // window closes first (the visitor answered), the cat stops where it is
    // and gives a startled look. Resolves "scratched", "visitor", or
    // "interrupted" when another verb took the cat.
    async function scratchShut(actor, element, { isOpen, dismiss, side, cycles = 2 } = {}) {
      const open = () => element.isConnected && isOpen();
      const react = async () => {
        actor.stop();
        await actor.startle();
        await actor.awake(VISITOR_REACTION_MS);
        return "visitor";
      };
      const sideFor = () => {
        const rect = element.getBoundingClientRect();
        const sides = ["left", "right"].sort(
          (a, b) =>
            Math.abs((a === "left" ? rect.left : rect.right) - actor.x) -
            Math.abs((b === "left" ? rect.left : rect.right) - actor.x),
        );
        return [side, "top", ...sides, "bottom"].find(
          (name) => name && standBeside(rect, name).fits,
        );
      };
      if (!open()) return react();
      const chosen = sideFor() ?? "top";
      // Read live, so a window the visitor drags is followed.
      const stand = {
        get x() {
          return standBeside(element.getBoundingClientRect(), chosen).x;
        },
        get y() {
          return standBeside(element.getBoundingClientRect(), chosen).y;
        },
      };
      const reached = await actor.chase(stand, {
        catchDistance: 0,
        until: () => !open(),
        maxMs: Number.POSITIVE_INFINITY,
      });
      if (!open()) return react();
      if (reached !== "caught") return "interrupted";
      actor.place(stand.x, stand.y);
      const scratched = await actor.scratch(window.IntroActor.OPPOSITE[chosen], {
        cycles,
        target: element,
        frameMs: 90,
        onStrike: () => {
          if (!open()) return false;
          fx.hit(element);
          return true;
        },
      });
      if (!open()) return react();
      if (!scratched) return "interrupted";
      const box = centreOf(element.getBoundingClientRect());
      fx.dust(box.x, box.y, { ...DISMISS_DUST, colors: window.IntroFx.CHROME_COLORS });
      dismiss();
      return "scratched";
    }

    function finish(success) {
      if (ended) return;
      ended = true;
      signal.removeEventListener("abort", cancelled);
      // Also stop concurrent walks or waits still attached to this run.
      pending.abort();
      subscribers.clear();
      if (raf) window.cancelAnimationFrame(raf);
      try {
        for (const animation of [...animations]) animation.cancel();
        for (const entry of prints) {
          if (entry.lingers) continue;
          clearTimeout(entry.timer);
          entry.element.remove();
        }
        prints.clear();
        for (const fn of cleanup.reverse()) {
          try {
            fn();
          } catch (error) {
            console.error(error);
          }
        }
      } finally {
        // The cat goes on from where it stands. One that was asleep, or that
        // a finished gag put to bed, walks home and sleeps.
        if (resident) {
          lease.finish(resident.x, resident.y, {
            sleep: resident.origin === "asleep" || (success && sleepAtEnd),
            walkHome: !reduced,
          });
        }
      }
    }
    const cancelled = () => finish(false);
    signal.addEventListener("abort", cancelled, { once: true });

    // Round one's actor surface, kept until the round-one events are replaced
    // at integration: walk(x, y, ms) with a nominal duration and pose(name).
    function withRoundOneShims(actor) {
      if (actor.walk) return actor;
      actor.walk = handled(async (x, y, ms = 650) => {
        live();
        const distance = Math.hypot(x - actor.x, y - actor.y);
        if (reduced || !(ms > 0) || distance < 1) {
          actor.place(x, y);
          actor.setSprite("awake");
          return;
        }
        await actor.walkTo(x, y, { speed: (distance / ms) * 1000 });
      });
      actor.pose = actor.setSprite;
      return actor;
    }

    const ctx = {
      signal,
      detail,
      reduced,
      fx,
      wait,
      animate,
      own,
      frames,
      add,
      clean,
      settled,
      scratchShut,
      finish,
      resident: residentCat,
      cat: () => withRoundOneShims(cat()),
      guest,
      get awake() {
        return window.homeNeko.isNekoRandomEventBoostActive();
      },
      home: () => window.homeNeko.getNekoBedCenter(),
      endInBed: () => {
        sleepAtEnd = true;
      },
      // Round-one names, kept until integration.
      sleepAfter: () => {
        sleepAtEnd = true;
      },
      asset: (path) => path,
    };
    for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(ctx))) {
      if (typeof value === "function") ctx[name] = handled(value);
    }
    return ctx;
  };

  const centreOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
})();
