/**
 * Kit extension `kit.displace`: moves real desktop elements (icons, taskbar
 * buttons, windows, title-bar buttons) and puts them back exactly unless the
 * visitor takes ownership of a window.
 * Contract: README.md, "Kit extensions".
 *
 * The element is never cloned or re-parented. Home binds its click handlers
 * directly on each button, and hover, focus and tooltips belong to the node,
 * so the node itself is drawn elsewhere with inline `translate` and `rotate`
 * (a window uses `transform`, because Home's drag rewrites `translate`). An
 * element whose container clips it (the scrolling taskbar strip) is first
 * lifted to `position: fixed` over its own slot, with a hidden spacer keeping
 * the slot, which takes it out of the clip without moving it in the DOM.
 *
 * Poses are `{ x, y, rotate }`: the top-left corner of the element's upright
 * box in layout pixels (the viewport with any body shake taken out) and a
 * rotation in degrees about its centre.
 */
(() => {
  const MARGIN = 4;
  const MIN_DROP = 12;
  const WINDOW_SELECTOR = "[data-app-window], .app-window, .random-event-window";
  const SPACER_ATTRIBUTE = "data-event-spacer";
  const GAME_WINDOWS = new Set(["minesweeper", "solitaire", "snake", "sudoku"]);
  /** Computed values under which an ancestor becomes the box `position: fixed` resolves against. */
  const ANCHOR_WILL_CHANGE = /transform|translate|rotate|scale|perspective|filter/;
  const CONTAINS_PAINT = /paint|strict|content|layout/;

  const EASINGS = Object.freeze({
    linear: (p) => p,
    "ease-in": (p) => p * p,
    "ease-out": (p) => 1 - (1 - p) * (1 - p),
    "ease-in-out": (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  });

  const easingFor = (easing) => (typeof easing === "function" ? easing : EASINGS[easing]);

  const isNone = (value) => value === "none" || value === "";

  const clipsContent = (style) =>
    style.overflowX !== "visible" ||
    style.overflowY !== "visible" ||
    !isNone(style.clipPath) ||
    CONTAINS_PAINT.test(style.contain);

  const anchorsFixed = (style) =>
    !isNone(style.transform) ||
    !isNone(style.translate) ||
    !isNone(style.rotate) ||
    !isNone(style.scale) ||
    !isNone(style.perspective) ||
    !isNone(style.filter) ||
    !isNone(style.backdropFilter) ||
    ANCHOR_WILL_CHANGE.test(style.willChange) ||
    CONTAINS_PAINT.test(style.contain);

  const describe = (element) =>
    element.id ? `#${element.id}` : [element.localName, ...element.classList].join(".");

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

  const kindOf = (element) => {
    if (element.matches(WINDOW_SELECTOR)) return "window";
    if (element.matches(".desktop-icon")) return "icon";
    if (element.closest(".taskbar")) return "taskbar";
    if (element.closest(WINDOW_SELECTOR)) return "window-button";
    return "element";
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

  const createDisplace = (kit, { car = false } = {}) => {
    /** element -> internals, for every element this run has taken and not released. */
    const live = new Map();
    const surrendered = new WeakSet();
    let installed = false;
    let hideWatcher = null;
    let slotWatcher = null;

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
     * Whether `element` can be displaced, and how. `{ ok: true, kind, lift,
     * channel }` or `{ ok: false, reason }`.
     */
    const canTake = (element) => {
      const refuse = (reason) => ({ ok: false, reason });
      if (!(element instanceof HTMLElement)) return refuse("not an HTML element");
      if (!element.isConnected) return refuse("not in the document");
      if (element === document.body || element.closest(".earthquake-layer, [data-event-spacer]")) {
        return refuse("not a desktop element");
      }
      if (surrendered.has(element)) return refuse("handed to visitor");
      if (element.closest(".is-window-dragging, .is-manual-resizing")) {
        return refuse("visitor is moving window");
      }
      if (live.has(element)) return refuse("already displaced");
      const rect = element.getBoundingClientRect();
      if (!element.checkVisibility({ visibilityProperty: true }) || !rect.width || !rect.height) {
        return refuse("not visible");
      }
      const kind = kindOf(element);
      const style = getComputedStyle(element);
      let channel = "translate";
      if (kind === "window" || !isNone(style.translate) || !isNone(style.rotate)) {
        channel = "transform";
      }
      if (channel === "transform" && !isNone(style.transform)) {
        return refuse("already transformed by the page");
      }
      if (style.position === "fixed") return { ok: true, kind, lift: false, channel };

      let clipper = null;
      for (
        let node = element.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        if (clipsContent(getComputedStyle(node))) {
          clipper = node;
          break;
        }
      }
      if (!clipper) return { ok: true, kind, lift: false, channel };

      const box = clipper.getBoundingClientRect();
      const inside =
        rect.left >= box.left - 1 &&
        rect.right <= box.right + 1 &&
        rect.top >= box.top - 1 &&
        rect.bottom <= box.bottom + 1;
      if (!inside) return refuse(`clipped: scrolled out of ${describe(clipper)}`);
      if (style.position !== "static" && style.position !== "relative") {
        return refuse(`clipped by ${describe(clipper)} and positioned ${style.position}`);
      }
      for (
        let node = element.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        if (anchorsFixed(getComputedStyle(node))) {
          return refuse(`clipped by ${describe(clipper)} inside ${describe(node)}`);
        }
      }
      return { ok: true, kind, lift: true, channel };
    };

    // --- One handle --------------------------------------------------------

    const createHandle = (element, { kind, lift, channel }) => {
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
        grabbed: false,
        closed: false,
        /** Where a fall will leave it, `[left, right, top, bottom]`, so later falls land elsewhere. */
        claim: null,
        spacer: null,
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

      const channelProperties = channel === "transform" ? ["transform"] : ["translate", "rotate"];

      /** The upright slot the element occupies with no displacement, in layout pixels. */
      const measureHome = () => {
        const offset = bodyOffset();
        if (state.spacer) {
          const rect = state.spacer.getBoundingClientRect();
          return {
            left: rect.left - offset.x,
            top: rect.top - offset.y,
            width: rect.width,
            height: rect.height,
          };
        }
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
        if (channel === "transform") {
          write("transform", `translate(${dx}px, ${dy}px) rotate(${turn}deg)`);
        } else {
          write("translate", `${dx}px ${dy}px`);
          write("rotate", `${turn}deg`);
        }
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
       * With `underWindows`, search only against falling/fallen claims.
       */
      const floorPose = (x, rotate, { underWindows = false } = {}) => {
        const area = bounds();
        const { width, height } = state.home;
        const half = halfExtents(width, height, rotate);
        const floor = area.bottom - half.y;
        const wanted = clampTo(x + width / 2, area.left + half.x, area.right - half.x);
        const centred = (cx, cy) => ({ x: cx - width / 2, y: cy - height / 2, rotate });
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
        const lowestCentre = underWindows
          ? area.top + half.y
          : state.pose.y + MIN_DROP + height / 2;
        const boxes = underWindows ? fallen : [...windows, ...fallen];
        for (let cy = floor; cy >= lowestCentre; cy -= 2 * half.y) {
          const cx = spotOn(cy, boxes);
          if (cx !== undefined) return centred(cx, cy);
        }
        return null;
      };

      /** The box the element covers at `pose`, `[left, right, top, bottom]`. */
      const claimAt = (pose) => {
        const reach = halfExtents(state.home.width, state.home.height, pose.rotate);
        const cx = pose.x + state.home.width / 2;
        const cy = pose.y + state.home.height / 2;
        return [cx - reach.x, cx + reach.x, cy - reach.y, cy + reach.y];
      };

      // A resize may begin after take without a title-bar press. Yield before
      // any subsequent effect write or cleanup, including between frames.
      const usable = () => {
        if (!state.released && element.closest(".is-window-dragging, .is-manual-resizing")) {
          surrender();
        }
        return !state.released && !state.grabbed;
      };

      const surrender = () => {
        if (state.released || kind !== "window") return;
        const style = getComputedStyle(element);
        const left = Number.parseFloat(style.left) + (state.pose.x - state.home.left);
        const top = Number.parseFloat(style.top) + (state.pose.y - state.home.top);
        state.grabbed = true;
        surrendered.add(element);
        // These coordinates now belong to Home. Cleanup must never restore
        // them, touch its independent translate channel, or cancel its pointer.
        element.style.left = `${Math.round(left)}px`;
        element.style.top = `${Math.round(top)}px`;
        handle.release();
      };

      /**
       * Runs `step(p)` for p in (0, 1] over `duration` kit ms. Resolves true
       * when it ran to the end, false when another motion or a release ended
       * it; rejects with DraftAborted when the run stops.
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
        kind,
        mode: lift ? "lift" : channel,

        /** The element's home slot now: `{ left, top, width, height }` in layout pixels. */
        home: () => ({ ...state.home }),
        /** The current pose. */
        pose: () => ({ ...state.pose }),
        /** Where the element is drawn now (a viewport `DOMRect`, rotation included). */
        rect: () => element.getBoundingClientRect(),
        isHome: () => state.released || state.atHome,
        isReleased: () => state.released,
        /** True once the visitor dragged this window; the kit then leaves it to them. */
        isGrabbed: () => state.grabbed,
        /** True when its window was closed or hidden: it was released on the spot. */
        isClosed: () => state.closed,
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
         * when it arrived, false when overtaken, released or grabbed.
         */
        async moveTo(
          pose,
          {
            duration = 450,
            easing = car ? "ease-in-out" : "ease-out",
            arc = 0,
            clamp = car,
            onTaskbar = false,
          } = {},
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
         * below the floor (a taskbar button) is tossed up first. With
         * `findSpace`, `underWindows` permits covered landings while still
         * keeping falling and fallen apps apart. `onImpact(x,
         * y, index)` is called at each touch of the floor with the point on
         * the floor under its centre, in viewport pixels: the place for dust.
         */
        async fall({
          x = state.pose.x + kit.between(-48, 48),
          rotate = 0,
          bounce = 0.32,
          gravity = 2600,
          toss = 60,
          onTaskbar = false,
          findSpace = true,
          underWindows = false,
          onImpact = null,
        } = {}) {
          if (!usable()) return false;
          const target = floorPose(x, rotate, { underWindows });
          if (!target) return false;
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
        async restore({ duration = 450, easing = car ? "ease-in-out" : "ease-out", arc = 0 } = {}) {
          if (!usable()) return false;
          const arrived = await handle.moveTo(
            { x: state.home.left, y: state.home.top, rotate: 0 },
            { duration, easing, arc, clamp: false },
          );
          if (arrived) handle.release();
          return arrived;
        },

        /**
         * Exact restore at once: original inline styles and classes (the
         * page's own `is-*` state classes excepted, so a closed window stays
         * closed), spacer gone. A grabbed window keeps the visitor's placement.
         * Safe to call twice and on a closed window.
         */
        release() {
          if (state.released) return;
          if (
            !state.grabbed &&
            kind === "window" &&
            element.closest(".is-window-dragging, .is-manual-resizing")
          ) {
            surrender();
            return;
          }
          state.released = true;
          state.claim = null;
          state.token += 1;
          live.delete(element);
          for (const property of originals.keys()) putBack(property);
          state.spacer?.remove();
          // Materialize Chromium's lazy style attribute before removing one we added.
          if (!hadStyle && !element.style.length && element.hasAttribute("style"))
            element.removeAttribute("style");
          // Home may have removed centering or changed other placement classes
          // during a resize. They belong to the visitor after handoff too.
          if (state.grabbed) return;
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
          if (lift) {
            write("left", `${state.home.left}px`);
            write("top", `${state.home.top}px`);
          }
          if (state.atHome) {
            state.pose = { x: state.home.left, y: state.home.top, rotate: 0 };
          } else if (state.resting && !state.moving) {
            state.pose = clampPose(state.pose, state.resting);
            if (state.claim) state.claim = claimAt(state.pose);
          }
          apply();
        },
        /** The visitor takes this window, by its title bar or resize gesture. */
        grab() {
          surrender();
        },
        closeIfHidden() {
          if (state.released || element.getClientRects().length) return;
          state.closed = true;
          handle.release();
        },
      };

      // Take: measure first, then lift out of the clip over the same slot.
      write("transition", "none");
      state.home = measureHome();
      if (lift) {
        const style = getComputedStyle(element);
        const spacer = document.createElement("span");
        spacer.setAttribute(SPACER_ATTRIBUTE, "");
        spacer.setAttribute("aria-hidden", "true");
        spacer.style.cssText = `display: inline-block; flex: none; visibility: hidden;
          width: ${state.home.width}px; height: ${state.home.height}px; margin: ${style.margin};`;
        element.before(spacer);
        state.spacer = spacer;
        write("position", "fixed");
        write("left", `${state.home.left}px`);
        write("top", `${state.home.top}px`);
        write("width", `${state.home.width}px`);
        write("height", `${state.home.height}px`);
        write("margin", "0");
        write("box-sizing", "border-box");
      }
      state.pose = { x: state.home.left, y: state.home.top, rotate: 0 };
      apply();
      return internals;
    };

    // --- The run's manager -------------------------------------------------

    const install = () => {
      if (installed) return;
      installed = true;
      kit.listen(window, "resize", () => {
        // A lifted element's slot is measured from its spacer, so refresh
        // in place order: nothing here moves another element's slot.
        for (const entry of live.values()) entry.refresh();
      });
      kit.listen(
        document,
        "pointerdown",
        (event) => {
          const win = event.target.closest?.(WINDOW_SELECTOR);
          if (
            !win ||
            event.button !== 0 ||
            event.isPrimary === false ||
            !event.target.closest(".title-bar, .portfolio-resize-handle, .panel-divider") ||
            event.target.closest(".title-bar-controls")
          ) {
            return;
          }
          live.get(win)?.grab();
        },
        { capture: true },
      );
      // A window that is dragged, resized or re-placed takes its children's
      // slots along. Re-measuring them keeps an element lying on the floor
      // where it lies, instead of riding off with the window.
      slotWatcher = new MutationObserver((records) => {
        const changed = new Set(records.map((record) => record.target));
        for (const [element, entry] of [...live]) {
          for (const win of changed) {
            if (win !== element && win.contains(element)) {
              entry.refresh();
              break;
            }
          }
        }
      });
      kit.onCleanup(() => slotWatcher.disconnect());
      hideWatcher = new MutationObserver(() => {
        for (const entry of [...live.values()]) {
          if (entry.handle.element.closest(".is-window-dragging, .is-manual-resizing")) {
            entry.grab();
          } else entry.closeIfHidden();
        }
      });
      hideWatcher.observe(document.body, {
        attributes: true,
        attributeFilter: ["class", "hidden"],
        subtree: true,
      });
      kit.onCleanup(() => hideWatcher.disconnect());
      // Registered after the watcher, so it runs first: stop releases in reverse take order.
      kit.onCleanup(() => {
        for (const entry of [...live.values()].reverse()) entry.handle.release();
      });
    };

    /** Takes `element` and returns its handle. Throws when `canTake` refuses. */
    const take = (element) => {
      if (kit.isStopped()) throw new Error("Event stopped");
      const verdict = canTake(element);
      if (!verdict.ok) throw new Error(`kit.displace.take: ${verdict.reason}`);
      install();
      const entry = createHandle(element, verdict);
      live.set(element, entry);

      for (
        let win = element.parentElement.closest(WINDOW_SELECTOR);
        win;
        win = win.parentElement.closest(WINDOW_SELECTOR)
      ) {
        slotWatcher.observe(win, { attributes: true, attributeFilter: ["style", "class"] });
      }
      return entry.handle;
    };

    const visible = (selector) =>
      [...new Set(document.querySelectorAll(selector))].filter((element) => canTake(element).ok);

    /**
     * What can be displaced on the desktop right now, grouped. Game windows'
     * buttons are left out: an event never costs a game a click.
     */
    const candidates = () => ({
      icons: visible(".desktop .desktop-icon"),
      taskbar: visible(".taskbar .start-button, .taskbar-apps .taskbar-icon"),
      windows: visible(WINDOW_SELECTOR).filter(
        (element) => !element.parentElement.closest(WINDOW_SELECTOR),
      ),
      windowButtons: visible(".title-bar-controls button").filter(
        (button) => !GAME_WINDOWS.has(button.closest("[data-app-window]")?.dataset.appWindow),
      ),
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
