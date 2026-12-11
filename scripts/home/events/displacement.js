(() => {
  const MARGIN = 4;
  const WINDOW_SELECTOR = "[data-app-window], .app-window, .random-event-window";
  const EASINGS = Object.freeze({
    linear: (p) => p,
    "ease-in": (p) => p * p,
    "ease-out": (p) => 1 - (1 - p) * (1 - p),
    "ease-in-out": (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  });

  const easingFor = (easing) => (typeof easing === "function" ? easing : EASINGS[easing]);

  /** Open windows other than `element`'s own: what may be drawn over it. */
  const coveringWindows = (element) =>
    [...document.querySelectorAll(WINDOW_SELECTOR)].filter(
      (win) =>
        !win.contains(element) &&
        !win.parentElement.closest(WINDOW_SELECTOR) &&
        !win.classList.contains("is-closing") &&
        win.getClientRects().length > 0,
    );

  /** The body's own offset (a shake), so poses stay put while the page jolts. */
  const bodyOffset = () => {
    const rect = document.body.getBoundingClientRect();
    return { x: rect.left, y: rect.top };
  };

  /** The rotated box's half extents. */
  const halfExtents = (width, height, rotate) => {
    const radians = (rotate * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    return { x: (width * cos + height * sin) / 2, y: (width * sin + height * cos) / 2 };
  };

  const clampTo = (value, low, high) =>
    low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value));

  const createDisplace = (kit) => {
    /** element -> internals, for every element this run has taken and not released. */
    const live = new Map();
    let installed = false;
    /** The area a resting element must stay in: the viewport, above the taskbar unless asked. */
    const bounds = ({ onTaskbar = false } = {}) => {
      const width = document.documentElement.clientWidth;
      const height = document.documentElement.clientHeight;
      const taskbar = document.querySelector(".taskbar");
      const floor =
        onTaskbar || !taskbar ? height : taskbar.getBoundingClientRect().top - bodyOffset().y;
      return { left: MARGIN, top: MARGIN, right: width - MARGIN, bottom: floor - MARGIN };
    };

    /**
     * Only real, visible desktop icons may be displaced.
     */
    const canTake = (element) => ({
      ok:
        element instanceof HTMLElement &&
        element.matches(".desktop .desktop-icon") &&
        element.isConnected &&
        element.checkVisibility({ visibilityProperty: true }) &&
        !live.has(element),
    });

    // --- One handle --------------------------------------------------------

    const createHandle = (element) => {
      const hadStyle = element.hasAttribute("style");
      const originals = new Map();
      const classes = [...element.classList];
      const state = {
        home: null,
        pose: null,
        opacity: 1,
        token: 0,
        moving: false,
        atHome: true,
        resting: null,
        released: false,
        /** Where a fall will leave it, `[left, right, top, bottom]`, so later falls land elsewhere. */
        claim: null,
      };

      const write = (property, value) => {
        if (!originals.has(property)) {
          originals.set(property, {
            value: element.style.getPropertyValue(property),
            priority: element.style.getPropertyPriority(property),
          });
        }
        element.style.setProperty(property, value);
      };

      const putBack = (property) => {
        const original = originals.get(property);
        if (!original) return;
        if (original.value) element.style.setProperty(property, original.value, original.priority);
        else element.style.removeProperty(property);
      };

      const channelProperties = ["translate", "rotate"];

      /** The upright slot the element occupies with no displacement, in layout pixels. */
      const measureHome = () => {
        const offset = bodyOffset();
        const current = channelProperties.map((property) =>
          element.style.getPropertyValue(property),
        );
        channelProperties.forEach(putBack);
        const rect = element.getBoundingClientRect();
        channelProperties.forEach((property, index) => {
          if (originals.has(property)) element.style.setProperty(property, current[index]);
        });
        // Layout size ignores a scale still running (a window's opening); the centre does not move.
        const width = element.offsetWidth || rect.width;
        const height = element.offsetHeight || rect.height;
        return {
          left: rect.left + rect.width / 2 - width / 2 - offset.x,
          top: rect.top + rect.height / 2 - height / 2 - offset.y,
          width,
          height,
        };
      };

      const apply = () => {
        const dx = Math.round(state.pose.x - state.home.left);
        const dy = Math.round(state.pose.y - state.home.top);
        const turn = Math.round(state.pose.rotate * 100) / 100;
        write("translate", `${dx}px ${dy}px`);
        write("rotate", `${turn}deg`);
        if (state.opacity !== 1 || originals.has("opacity"))
          write("opacity", String(state.opacity));
      };

      const clampPose = (pose, options) => {
        const area = bounds(options);
        const { width, height } = state.home;
        const half = halfExtents(width, height, pose.rotate);
        const cx = clampTo(pose.x + width / 2, area.left + half.x, area.right - half.x);
        const cy = clampTo(pose.y + height / 2, area.top + half.y, area.bottom - half.y);
        return { x: cx - width / 2, y: cy - height / 2, rotate: pose.rotate };
      };

      /**
       * The pose that lands the element on the floor near `x`, turned
       * `rotate` degrees. With `findSpace`, the nearest spot that no other
       * window and no other falling or fallen element covers, so a real
       * pointer can reach it there. A full floor stacks: the element lands
       * on the row above, resting on what already lies there. Only when no
       * row has room clear of windows does it land under one (still clear
       * of every fallen element), as an icon can lie under a window.
       */
      const floorPose = (x, rotate, { findSpace, ...options }) => {
        const area = bounds(options);
        const { width, height } = state.home;
        const half = halfExtents(width, height, rotate);
        const floor = area.bottom - half.y;
        const wanted = clampTo(x + width / 2, area.left + half.x, area.right - half.x);
        const centred = (cx, cy) => ({ x: cx - width / 2, y: cy - height / 2, rotate });
        if (!findSpace) return centred(wanted, floor);
        const offset = bodyOffset();
        const windows = coveringWindows(element).map((win) => {
          const rect = win.getBoundingClientRect();
          return [
            rect.left - offset.x,
            rect.right - offset.x,
            rect.top - offset.y,
            rect.bottom - offset.y,
          ];
        });
        const fallen = [...live.values()]
          .map((entry) => entry.claim())
          .filter((claim) => claim && claim !== state.claim);
        /** The free centre nearest `wanted` on the row centred at `cy`, or undefined when it is full. */
        const spotOn = (cy, boxes) => {
          const blocked = boxes
            .filter(([, , top, bottom]) => bottom > cy - half.y && top < cy + half.y)
            .map(([left, right]) => [left - half.x, right + half.x]);
          const free = (value) =>
            value >= area.left + half.x &&
            value <= area.right - half.x &&
            !blocked.some(([low, high]) => value > low && value < high);
          return [wanted, ...blocked.flat()]
            .filter(free)
            .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
        };
        for (const boxes of [[...windows, ...fallen], fallen]) {
          for (let cy = floor; cy - half.y >= area.top; cy -= 2 * half.y) {
            const cx = spotOn(cy, boxes);
            if (cx !== undefined) return centred(cx, cy);
          }
        }
        // Wider than the resting area, or every row is full: the floor, where it aimed.
        return centred(wanted, floor);
      };

      /** The box the element covers at `pose`, `[left, right, top, bottom]`. */
      const claimAt = (pose) => {
        const reach = halfExtents(state.home.width, state.home.height, pose.rotate);
        const cx = pose.x + state.home.width / 2;
        const cy = pose.y + state.home.height / 2;
        return [cx - reach.x, cx + reach.x, cy - reach.y, cy + reach.y];
      };

      const usable = () => !state.released;

      /**
       * Runs `step(p)` for p in (0, 1] over `duration` kit ms. Resolves true
       * when it ran to the end, false when another motion or a release ended
       * it; rejects when the run stops.
       */
      const tween = (duration, step) => {
        state.token += 1;
        const token = state.token;
        state.moving = true;
        const current = () => token === state.token && usable();
        if (!(duration > 0)) {
          step(1);
          state.moving = false;
          return Promise.resolve(true);
        }
        let ended = false;
        return kit
          .frames(({ elapsed }) => {
            if (!current()) {
              ended = true;
              return false;
            }
            const p = Math.min(1, elapsed / duration);
            step(p);
            return p < 1;
          })
          .finally(() => {
            if (token === state.token) state.moving = false;
          })
          .then(() => !ended);
      };

      const setOpacity = (value) => {
        state.opacity = value;
        apply();
      };

      /** Reduced motion: fade out where it is, appear at `target`, fade in. */
      const fadeTo = async (target) => {
        const faded = await tween(140, (p) => setOpacity(1 - p));
        if (!faded) return false;
        state.pose = { ...target };
        state.atHome = false;
        return tween(140, (p) => setOpacity(p));
      };

      /**
       * Notes that it lies still (`options`: its resting area) or is on the
       * move again (null). Coming to rest clamps it once more: the viewport
       * may have changed while it was in flight.
       */
      const rest = (options) => {
        state.resting = options;
        if (!options) {
          state.claim = null;
          return;
        }
        state.pose = clampPose(state.pose, options);
        if (state.claim) state.claim = claimAt(state.pose);
        apply();
      };

      const handle = {
        element,
        kind: "icon",

        /** The element's home slot now: `{ left, top, width, height }` in layout pixels. */
        home: () => ({ ...state.home }),
        /** The current pose. */
        pose: () => ({ ...state.pose }),
        /** Where the element is drawn now (a viewport `DOMRect`, rotation included). */
        rect: () => element.getBoundingClientRect(),
        isHome: () => state.released || state.atHome,
        isReleased: () => state.released,
        /** Whether a real pointer at its drawn centre reaches it (nothing covers it). */
        isReachable: () => {
          const rect = element.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return Boolean(hit && element.contains(hit));
        },
        clampPose: (pose, options = {}) => clampPose({ rotate: 0, ...pose }, options),

        /** Puts it at `pose` at once, unclamped. For actors that carry it frame by frame. */
        setPose(pose) {
          if (!usable()) return;
          state.token += 1;
          state.pose = { rotate: 0, ...pose };
          state.atHome = false;
          rest(null);
          apply();
        },

        /**
         * Moves it to `pose`. `arc` lifts the path's middle by that many px.
         * Clamped into the resting area unless `clamp: false`. Resolves true
         * when it arrived, false when overtaken or released.
         */
        async moveTo(
          pose,
          { duration = 450, easing = "ease-in-out", arc = 0, clamp = true, onTaskbar = false } = {},
        ) {
          if (!usable()) return false;
          const target = clamp
            ? clampPose({ rotate: 0, ...pose }, { onTaskbar })
            : { rotate: 0, ...pose };
          rest(null);
          if (kit.reducedMotion) {
            const arrived = await fadeTo(target);
            if (arrived && clamp) rest({ onTaskbar });
            return arrived;
          }
          const from = { ...state.pose };
          const ease = easingFor(easing);
          state.atHome = false;
          const arrived = await tween(duration, (p) => {
            const k = ease(p);
            state.pose = {
              x: from.x + (target.x - from.x) * k,
              y: from.y + (target.y - from.y) * k - 4 * arc * p * (1 - p),
              rotate: from.rotate + (target.rotate - from.rotate) * k,
            };
            apply();
          });
          if (arrived && clamp) rest({ onTaskbar });
          return arrived;
        },

        /**
         * Drops it to the floor line (the top of the taskbar, or the screen's
         * bottom with `onTaskbar`) and bounces it to rest. An element already
         * below the floor (a taskbar button) is tossed up first. `onImpact(x,
         * y, index)` is called at each touch of the floor with the point on
         * the floor under its centre, in viewport pixels: the place for dust.
         */
        async fall({
          x = state.pose.x + kit.between(-48, 48),
          rotate = kit.pick([-1, 1]) * kit.between(8, 32),
          bounce = 0.32,
          gravity = 2600,
          toss = 60,
          onTaskbar = false,
          findSpace = true,
          onImpact = null,
        } = {}) {
          if (!usable()) return false;
          const target = floorPose(x, rotate, { onTaskbar, findSpace });
          rest(null);
          state.claim = claimAt(target);
          if (kit.reducedMotion) {
            const arrived = await fadeTo(target);
            if (arrived) rest({ onTaskbar });
            return arrived;
          }
          const g = gravity / 1e6;
          const from = { ...state.pose };
          const apex = Math.min(from.y, target.y - (target.y < from.y ? toss : 0));
          const rise = Math.sqrt((2 * (from.y - apex)) / g);
          const drop = Math.sqrt((2 * (target.y - apex)) / g);
          const fallTime = rise + drop;
          const hops = [];
          let speed = g * drop * bounce;
          for (let index = 0; index < 2 && (speed * speed) / (2 * g) > 2; index += 1) {
            hops.push((2 * speed) / g);
            speed *= bounce;
          }
          const total = fallTime + hops.reduce((sum, time) => sum + time, 0);
          let touches = 0;
          const touch = (index) => {
            if (touches > index || !onImpact) return;
            touches = index + 1;
            // The contact point: under its centre, on the floor line.
            const offset = bodyOffset();
            onImpact(
              state.pose.x + state.home.width / 2 + offset.x,
              state.claim[3] + offset.y,
              index,
            );
          };
          const height = (t) => {
            if (t < fallTime) {
              const vy = -g * rise;
              return from.y + vy * t + (g * t * t) / 2;
            }
            touch(0);
            let local = t - fallTime;
            for (let index = 0; index < hops.length; index += 1) {
              if (local < hops[index]) {
                const up = (g * hops[index]) / 2;
                return target.y - (up * local - (g * local * local) / 2);
              }
              local -= hops[index];
              touch(index + 1);
            }
            return target.y;
          };
          state.atHome = false;
          const arrived = await tween(total, (p) => {
            const t = p * total;
            const k = fallTime > 0 ? EASINGS["ease-out"](Math.min(1, t / fallTime)) : 1;
            state.pose = {
              x: from.x + (target.x - from.x) * k,
              y: height(t),
              rotate: from.rotate + (target.rotate - from.rotate) * k,
            };
            apply();
          });
          if (arrived) rest({ onTaskbar });
          return arrived;
        },

        /** Brings it home, then releases it exactly. Resolves true when it got there. */
        async restore({ duration = 450, easing = "ease-in-out", arc = 0 } = {}) {
          if (state.released) return false;
          const arrived = await handle.moveTo(
            { x: state.home.left, y: state.home.top, rotate: 0 },
            { duration, easing, arc, clamp: false },
          );
          if (arrived) handle.release();
          return arrived;
        },

        /**
         * Restore original inline properties and classes, preserving Home's
         * live state classes. Safe to call twice.
         */
        release() {
          if (state.released) return;
          state.released = true;
          state.claim = null;
          state.token += 1;
          live.delete(element);
          for (const property of originals.keys()) putBack(property);
          if (!hadStyle && !element.style.length) element.removeAttribute("style");
          const now = [...element.classList];
          for (const name of now) {
            if (!classes.includes(name) && !name.startsWith("is-")) element.classList.remove(name);
          }
          for (const name of classes) {
            if (!now.includes(name) && !name.startsWith("is-")) element.classList.add(name);
          }
        },
      };

      /** Hooks for this run's manager, kept off the public handle. */
      const internals = {
        handle,
        claim: () => state.claim,
        refresh() {
          if (!usable()) return;
          state.home = measureHome();
          if (state.atHome) {
            state.pose = { x: state.home.left, y: state.home.top, rotate: 0 };
          } else if (state.resting && !state.moving) {
            state.pose = clampPose(state.pose, state.resting);
            if (state.claim) state.claim = claimAt(state.pose);
          }
          apply();
        },
      };

      // Measure the original slot before drawing a displacement.
      write("transition", "none");
      state.home = measureHome();
      state.pose = { x: state.home.left, y: state.home.top, rotate: 0 };
      apply();
      return internals;
    };

    // --- The run's manager -------------------------------------------------

    const install = () => {
      if (installed) return;
      installed = true;
      kit.listen(window, "resize", () => {
        // Refresh slots without moving any icon in layout.
        for (const entry of live.values()) entry.refresh();
      });
      // Restore in reverse take order on interruption.
      kit.onCleanup(() => {
        for (const entry of [...live.values()].reverse()) entry.handle.release();
      });
    };

    /** Takes `element` and returns its handle. Throws when `canTake` refuses. */
    const take = (element) => {
      if (kit.isStopped()) throw new Error("Event stopped");
      const verdict = canTake(element);
      if (!verdict.ok) throw new Error("Only visible, unclaimed desktop icons may fall");
      install();
      const entry = createHandle(element);
      live.set(element, entry);
      return entry.handle;
    };

    const visible = (selector) =>
      [...new Set(document.querySelectorAll(selector))].filter((element) => canTake(element).ok);

    /**
     * Visible desktop icons only. Game controls never enter the pool.
     */
    const candidates = () => ({
      icons: visible(".desktop .desktop-icon"),
    });

    return Object.freeze({
      canTake,
      take,
      candidates,
      bounds,
      handles: () => [...live.values()].map((entry) => entry.handle),
      releaseAll: () => {
        for (const entry of [...live.values()].reverse()) entry.handle.release();
      },
    });
  };

  window.homeEventDisplacement = Object.freeze({ createDisplace, halfExtents, clampTo });
})();
