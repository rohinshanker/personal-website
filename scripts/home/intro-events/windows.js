// Window and alert gags the desktop Neko plays on the real desktop: C01, C05,
// C06, C09, C10, C13 and C15. Each ports its gag from the startup intro
// (docs/prototypes/startup-animation/shared/scenes/ground.js and cameos.js)
// onto the production windows, and every control a cat "presses" runs that
// control's own action, which the visitor can always run first.
(() => {
  const TASKBAR_HEIGHT = 52;
  const CAT_HALF = 21;
  const { frameMs, stepPx } = window.homeNeko.NEKO_GAIT;
  const ticksPerSecond = 1000 / frameMs;
  const WALK_SPEED = stepPx * ticksPerSecond;
  // A 30 Hz display can paint the next step one frame past its nominal tick.
  // Reserve an additional tick for the chase to confirm arrival.
  const TRAVEL_TICK_MS = frameMs + 1000 / 30;
  const travelMs = (pixels, speed = WALK_SPEED) =>
    (Math.ceil((pixels * ticksPerSecond) / speed) + 1) * TRAVEL_TICK_MS;
  const speedForTrip = (pixels, milliseconds) => {
    const steps = Math.floor(milliseconds / TRAVEL_TICK_MS) - 1;
    return steps > 0 ? Math.max(WALK_SPEED, (pixels * ticksPerSecond) / steps) : Infinity;
  };

  // The kit's sit-up for a resident taken from its bed (scene.js SIT_UP_MS).
  const SIT_UP_MS = 1000;
  // How long a cat looks on after the visitor answered first (scene.js).
  const REACTION_MS = 320;
  const POLL_MS = 100;
  const byId = (id) => document.getElementById(id);
  const visible = (win) =>
    Boolean(
      win?.isConnected &&
        !win.classList.contains("is-hidden") &&
        !win.classList.contains("is-closing"),
    );
  const runtime = () => window.homeEventRuntime;
  const definition = (id) => runtime()?.randomEventDefinitions.find((event) => event.id === id);
  const now = () => performance.now();
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const between = (low, high) => low + Math.random() * (high - low);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const centreOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  const nekoAwake = () => window.homeNeko.isNekoRandomEventBoostActive();
  const floor = () => window.innerHeight - TASKBAR_HEIGHT;

  // A spot a cat can stand on: inside the viewport and above the taskbar.
  const onScreen = ({ x, y }) => ({
    x: clamp(x, CAT_HALF, window.innerWidth - CAT_HALF),
    y: clamp(y, CAT_HALF, floor() - CAT_HALF),
  });
  const fitsOnScreen = (point) => distance(point, onScreen(point)) < 1;

  // Both take a window's tracker (stillOurs below).
  const untilClosed = async (ctx, ours) => {
    while (ours.open()) await ctx.wait(POLL_MS);
  };
  // Until its close animation has played too, for a window drawn moved.
  const untilHidden = async (ctx, ours) => {
    while (!ours.hidden()) await ctx.wait(POLL_MS);
  };
  // Waits until `at` (performance time) or until `going()` turns false.
  const waitUntil = async (ctx, at, going) => {
    while (going() && now() < at) await ctx.wait(Math.min(POLL_MS, at - now()));
  };
  // Runs a verb or loop nobody waits for alongside the gag: the next verb
  // cuts it short, and the end of the run rejects it, which is not an error.
  const meanwhile = (promise) => {
    promise.catch(() => {});
  };

  // A point read live, so a cat chasing it follows a window the visitor drags.
  const live = (read) => ({
    get x() {
      return read().x;
    },
    get y() {
      return read().y;
    },
  });

  // Runs the cat at `speed` to spot(), re-aimed by the actor so it follows a
  // moving window, and puts it exactly there. Resolves false when going()
  // turned false first or another verb took the cat.
  const reach = async (cat, spot, going, speed) => {
    const outcome = await cat.chase(live(spot), {
      speed,
      catchDistance: 0,
      until: () => !going(),
      maxMs: Number.POSITIVE_INFINITY,
    });
    if (outcome !== "caught" || !going()) return false;
    const at = spot();
    cat.place(at.x, at.y);
    return true;
  };

  // The intro's look when the visitor answered first: a start, then a stare.
  const startled = async (cat) => {
    cat.stop();
    await cat.startle();
    await cat.awake(REACTION_MS);
    return "visitor";
  };

  // Where a cat stands to paw at a button from its `from` side, and which
  // claw frames face it (the intro's standBy).
  const standBy = (button, from) => {
    const rect = button.getBoundingClientRect();
    const point = centreOf(rect);
    const offset = clamp(rect.width / 2 + 18, 26, 36);
    const spot = onScreen({ x: point.x + (from === "right" ? offset : -offset), y: point.y + 12 });
    return { ...spot, point, claw: from === "right" ? "left" : "right" };
  };

  // Paws at a button with the claw frames facing it and a tap ring, then runs
  // the button's own action unless the visitor answered meanwhile.
  // beforeAction resolves false only once the window has closed.
  const press = async (cat, button, { from, taps = 1, isOpen, beforeAction = null }) => {
    const { point, claw } = standBy(button, from);
    if (!(await cat.click(point, { side: claw, taps }))) return "interrupted";
    if (!isOpen() || button.disabled) return startled(cat);
    if (beforeAction && !(await beforeAction())) return startled(cat);
    button.click();
    return "pressed";
  };

  // A window the visitor grabs by its title bar (or by a resize corner) is
  // theirs: onGrab runs before the window manager measures it for the drag.
  const watchGrab = (ctx, win, onGrab) => {
    const grab = (event) => {
      const bar = event.target?.closest?.(".title-bar");
      const corner = win.classList.contains("is-resize-hover");
      if ((bar && !event.target.closest(".title-bar-controls")) || corner) onGrab();
    };
    win.addEventListener("pointerdown", grab, true);
    ctx.clean(() => win.removeEventListener("pointerdown", grab, true));
  };

  // Saves the inline styles a gag moves and puts them back exactly at the end.
  const keepStyles = (ctx, element, names) => {
    const saved = Object.fromEntries(names.map((name) => [name, element.style[name]]));
    const restore = () => Object.assign(element.style, saved);
    ctx.clean(restore);
    return restore;
  };

  // The site reuses its prompt, alert and app windows. Call once the event's
  // own window is open. open() stays true until that window first starts to
  // close and hidden() turns true once it has been hidden, so a cat never
  // answers, and a gag never waits on, a later window in the same element.
  // `same` checks the content's own identity as well.
  const CLOSING = /\bis-(closing|hidden)\b/;
  const HIDDEN = /\bis-hidden\b/;
  const stillOurs = (ctx, win, same = () => true) => {
    let closed = false;
    let hidden = false;
    // Old values catch a close and reopen that happened between two checks.
    // Records reach the callback at the next microtask; takeRecords() reads
    // any still queued.
    const note = (records) => {
      for (const { oldValue } of records) {
        if (CLOSING.test(oldValue)) closed = true;
        if (HIDDEN.test(oldValue)) hidden = true;
      }
    };
    const observer = new MutationObserver(note);
    observer.observe(win, {
      attributes: true,
      attributeFilter: ["class"],
      attributeOldValue: true,
    });
    const update = () => {
      note(observer.takeRecords());
      if (!win.isConnected || win.classList.contains("is-hidden") || !same()) hidden = true;
      if (hidden || !visible(win)) closed = true;
    };
    // Disconnecting drops queued records, so they are read first.
    ctx.clean(() => {
      update();
      observer.disconnect();
    });
    return {
      open: () => {
        update();
        return !closed;
      },
      hidden: () => {
        update();
        return hidden;
      },
    };
  };

  // Opens a production random event's window and returns its tracker
  // (stillOurs), or null if it did not open. The clean-up closes only a
  // pending open, or the window it opened while that is still open: the site
  // restarts the close of a window closed twice.
  const ALERT_EVENT = "debug-system-alert-operation-unsupported";
  const ALERT_ID = "operation-unsupported";
  const openEvent = async (ctx, id, win) => {
    const event = definition(id);
    if (!win || visible(win) || !event) return null;
    let ours = null;
    if (id === ALERT_EVENT) {
      const owner = window.homeEventPrompts;
      const priorSession = owner.getDebugSystemAlertSession();
      ctx.clean(() => {
        const session = owner.getDebugSystemAlertSession();
        const ownsVisibleAlert =
          session === priorSession + 1 && win.dataset.alertId === ALERT_ID && visible(win);
        const ownsPendingOpen = session === priorSession && !visible(win);
        if (ownsVisibleAlert || ownsPendingOpen) owner.closeDebugSystemAlert();
      });
    } else {
      ctx.clean(() => {
        if (!ours || ours.open()) runtime().closeManagedRandomEventWindow(win);
      });
    }
    event.run();
    // A cold production event waits for its stylesheet before it opens.
    for (let attempt = 0; attempt < 100 && !visible(win); attempt += 1) await ctx.wait(50);
    if (!visible(win)) return null;
    if (id !== ALERT_EVENT) ours = stillOurs(ctx, win);
    else {
      // Another alert may reuse the window: it is ours only for this session.
      const owner = window.homeEventPrompts;
      const session = owner.getDebugSystemAlertSession();
      ours = stillOurs(
        ctx,
        win,
        () => owner.getDebugSystemAlertSession() === session && win.dataset.alertId === ALERT_ID,
      );
    }
    return ours;
  };

  // Opens the operation-unsupported alert.
  const alert = async (ctx) => {
    const win = byId("debug-system-alert-window");
    const ours = await openEvent(ctx, ALERT_EVENT, win);
    return ours && { win, ours };
  };

  // C01, Neko dismisses it for you. Long enough to read the alert before the
  // cat answers it, as the intro's Later press waits (updateLater in its cameos).
  const C01_READ_MS = 800;
  window.IntroEvents.define(
    "C01",
    async (ctx) => {
      const opened = await alert(ctx);
      if (!opened) return;
      const { win, ours } = opened;
      const ok = win.querySelector(
        ".debug-system-alert-actions button, .random-alert-actions button",
      );
      await ctx.wait(C01_READ_MS);
      if (!ok || !ours.open()) return;
      const cat = await ctx.resident();
      const isOpen = () => ours.open() && !ok.disabled;
      const outcome = await ctx.scratchShut(cat, win, {
        isOpen,
        dismiss: () => {
          if (isOpen()) ok.click();
        },
      });
      // The run ends once the alert's own close has played.
      if (outcome === "scratched") await untilClosed(ctx, ours);
    },
    "windows",
  );

  // --- Launching apps clear of every open window (C05, C06) ----------

  const overlap = (a, b) =>
    a.left < b.right + 12 &&
    a.right + 12 > b.left &&
    a.top < b.bottom + 12 &&
    a.bottom + 12 > b.top;
  const appPlan = (ids = ["image-tools"]) => {
    const windows = [...document.querySelectorAll(".window")].filter(
      (win) =>
        win.isConnected &&
        !win.classList.contains("is-hidden") &&
        !win.parentElement?.closest(".window"),
    );
    // Mid-open/close bounds are smaller than the eventual app: prediction is unsafe.
    if (
      windows.some(
        (win) => win.classList.contains("is-opening") || win.classList.contains("is-closing"),
      )
    )
      return null;
    const obstacles = windows.map((win) => win.getBoundingClientRect());
    const inertDocument = document.createElement("template").content.ownerDocument;
    for (const id of ids) {
      const win = window.homeWindows?.getAppWindow(id);
      if (!win || visible(win) || win.classList.contains("is-closing")) continue;
      // Measure without changing the real app, active window, or focus.
      const probe = inertDocument.importNode(win, true);
      probe.classList.remove("is-hidden", "is-opening", "app-window--center");
      probe.setAttribute("aria-hidden", "true");
      probe.inert = true;
      Object.assign(probe.style, {
        visibility: "hidden",
        pointerEvents: "none",
        left: "0px",
        top: "0px",
        translate: "0 0",
        transform: "none",
      });
      // Detached clones must never navigate or fetch media during preflight.
      for (const media of probe.querySelectorAll("[src], [srcset], [poster], [data]"))
        for (const attribute of ["src", "srcset", "poster", "data"])
          media.removeAttribute(attribute);
      win.parentElement.append(probe);
      const rect = probe.getBoundingClientRect();
      probe.remove();
      const { width, height } = rect;
      if (
        !(width > 0 && height > 0) ||
        width > window.innerWidth - 24 ||
        height > window.innerHeight - 64
      )
        continue;
      const xs = [12, ...obstacles.map((r) => r.right + 12), window.innerWidth - width - 12];
      const ys = [12, ...obstacles.map((r) => r.bottom + 12), window.innerHeight - height - 52];
      for (const left of xs)
        for (const top of ys) {
          const box = { left, top, right: left + width, bottom: top + height };
          if (
            left < 12 ||
            top < 12 ||
            box.right > window.innerWidth - 12 ||
            box.bottom > window.innerHeight - 52
          )
            continue;
          if (!obstacles.some((r) => overlap(box, r))) return { id, win, left, top, width, height };
        }
    }
    return null;
  };
  const launchSizes = new WeakMap();
  const restoreSizeAfterClose = (win) => {
    if (launchSizes.has(win)) return;
    const original = {};
    for (const key of ["width", "height", "maxWidth", "maxHeight", "overflow", "boxSizing"])
      original[key] = win.style[key];
    const observer = new MutationObserver(() => {
      if (!win.classList.contains("is-hidden")) return;
      Object.assign(win.style, original);
      observer.disconnect();
      launchSizes.delete(win);
    });
    launchSizes.set(win, observer);
    observer.observe(win, { attributes: true, attributeFilter: ["class"] });
  };
  // Opens the app with the site's own retro open at the planned rectangle,
  // and closes it again if the run is stopped.
  const launchApp = (ctx, plan) => {
    // Keep later media/content inside the rectangle reserved by the preflight.
    window.homeWindows.setWindowOpen(plan.id, true, (win) => {
      restoreSizeAfterClose(win);
      Object.assign(win.style, {
        translate: "0 0",
        left: `${plan.left}px`,
        top: `${plan.top}px`,
        boxSizing: "border-box",
        width: `${plan.width}px`,
        height: `${plan.height}px`,
        maxWidth: `${plan.width}px`,
        maxHeight: `${plan.height}px`,
        overflow: "auto",
      });
    });
    ctx.clean(() => {
      if (ctx.signal.aborted) window.homeWindows.closeAppWindow(plan.id);
    });
  };
  const untilOpened = async (ctx, win) => {
    while (visible(win) && win.classList.contains("is-opening")) await ctx.wait(50);
  };

  // --- C06 · Neko opens an app -------------------------------------------------

  // The intro's nekoOpensAbout: the cat stands beside the icon, taps it twice
  // with a tap ring while it shows selected, and the app opens.
  const C06_TAPS = 2;
  const C06_TAP_FRAME_MS = 80;
  const C06_GAP = 18;
  // The desktop icon's own hover look (styles/home/base.css), held while tapped.
  const SELECTED_ICON = Object.freeze({
    background: "rgba(0, 0, 128, 0.35)",
    outline: "1px dotted #fff",
    outlineOffset: "2px",
  });

  const iconStand = (icon) => {
    const art = icon.querySelector("img") ?? icon;
    const rect = icon.getBoundingClientRect();
    const point = centreOf(art.getBoundingClientRect());
    const right = { x: rect.right + C06_GAP, y: point.y + 8, claw: "left" };
    const left = { x: rect.left - C06_GAP, y: point.y + 8, claw: "right" };
    const side = fitsOnScreen(right) ? right : left;
    return { ...onScreen(side), claw: side.claw, point };
  };

  window.IntroEvents.define("C06", async (ctx) => {
    // Select a local window through the manager. The Video Editor prompt fits
    // here too: only a user click inside it opens a new tab. Admin redirects
    // to a different window and cannot use the measured rectangle.
    const ids = [...document.querySelectorAll(".desktop-icon[data-app]")]
      .filter((icon) => !icon.disabled && icon.isConnected)
      .map((icon) => icon.getAttribute("data-app"))
      .filter((id) => id && id !== "admin-controls");
    const offset = Math.floor(Math.random() * ids.length);
    const plan = appPlan([...ids.slice(offset), ...ids.slice(0, offset)]);
    if (!plan)
      return "No safe space: no desktop launcher has a closed local app that fits clear of the open windows.";
    const icon = document.querySelector(`.desktop-icon[data-app="${plan.id}"]`);
    if (!icon) return "The chosen app has no desktop launcher.";
    const cat = await ctx.resident();
    const stand = iconStand(icon);
    if (!(await cat.walkTo(stand.x, stand.y))) return "The cat was called away.";
    // Recheck after walking: the visitor may have opened, moved or resized a window.
    const fresh = appPlan([plan.id]);
    if (!fresh || fresh.id !== plan.id)
      return "Launch cancelled: the desktop changed and no safe space remains.";
    const restore = keepStyles(ctx, icon, Object.keys(SELECTED_ICON));
    Object.assign(icon.style, SELECTED_ICON);
    const tapped = await cat.click(stand.point, {
      side: stand.claw,
      taps: C06_TAPS,
      frameMs: C06_TAP_FRAME_MS,
    });
    restore();
    if (!tapped) return "The cat was called away.";
    const latest = appPlan([plan.id]);
    if (!latest || latest.id !== plan.id)
      return "Launch cancelled: the desktop changed and no safe space remains.";
    launchApp(ctx, latest);
    await untilOpened(ctx, latest.win);
    await cat.awake(400);
    return `Opened ${icon.getAttribute("aria-label") || plan.id} without overlapping an open window.`;
  });

  // --- C05 · Crooked window ---------------------------------------------------

  // Apps the gag never tilts: games and their companions, and system dialogs.
  const UNTILTED_APPS = new Set([
    "minesweeper",
    "minesweeper-controls",
    "solitaire",
    "solitaire-rules",
    "snake",
    "snake-rules",
    "sudoku",
    "clash-royale",
    "administrator-alert",
    "admin-controls-stand-in",
  ]);
  // The intro's dangle (ground.js): a top corner gives way and the window
  // swings down past its rest, back and forth, then hangs off-level and creaks.
  const C05_PIVOT_INSET = Object.freeze({ x: 12, y: 8 });
  const C05_TILT = Object.freeze({ min: 9, max: 14, least: 4, calm: 3, step: 0.5 });
  const C05_SWING = Object.freeze([
    [0, "ease-in"],
    [1.5, "ease-in-out", 0.3],
    [0.7, "ease-in-out", 0.52],
    [1.18, "ease-in-out", 0.72],
    [0.93, "ease-in-out", 0.88],
    [1],
  ]);
  const C05_SWING_PEAK = 1.5;
  const C05_SWING_MS = 940;
  const C05_CREAK = Object.freeze({ gap: [1200, 2300], ms: 560 });
  const C05_SETTLE_MS = 500;
  // The calm form's cat arrives at once, so the window is seen crooked first.
  const C05_CALM_SEEN_MS = 1500;
  const C05_SCRATCH = Object.freeze({ cycles: 2, frameMs: 85 });
  const C05_REPAIR_MS = 340;
  const C05_MARK_BOX = 60;
  const C05_EDGE_AT = 0.7;
  const C05_CORNER_IN = 0.15;

  const tiltable = (win) =>
    visible(win) &&
    !win.classList.contains("is-opening") &&
    !win.parentElement?.closest(".window") &&
    !win.classList.contains("random-event-window") &&
    !UNTILTED_APPS.has(win.getAttribute("data-app-window"));

  // The window's corners turned `degrees` about its pivot, in viewport px.
  const corners = (box, pivotRight, degrees) => {
    const radians = (degrees * Math.PI) / 180;
    const pivot = {
      x: pivotRight ? box.width - C05_PIVOT_INSET.x : C05_PIVOT_INSET.x,
      y: C05_PIVOT_INSET.y,
    };
    const turn = ([x, y]) => {
      const dx = x - pivot.x;
      const dy = y - pivot.y;
      return {
        x: box.left + pivot.x + dx * Math.cos(radians) - dy * Math.sin(radians),
        y: box.top + pivot.y + dx * Math.sin(radians) + dy * Math.cos(radians),
      };
    };
    const [tl, tr, br, bl] = [
      [0, 0],
      [box.width, 0],
      [box.width, box.height],
      [0, box.height],
    ].map(turn);
    return { tl, tr, br, bl };
  };
  const insideViewport = (points) =>
    points.every(
      ({ x, y }) => x >= 0 && x <= window.innerWidth && y >= 0 && y <= window.innerHeight,
    );
  // The largest tilt up to `want`, and no less than the least tilt that still
  // reads as crooked, whose swing (to `peak` times it) stays on screen.
  const fitTilt = (box, pivotRight, want, peak) => {
    const least = Math.min(want, C05_TILT.least);
    for (let tilt = want; tilt >= least; tilt -= C05_TILT.step) {
      const signed = pivotRight ? -tilt : tilt;
      if (insideViewport(Object.values(corners(box, pivotRight, signed * peak)))) return signed;
    }
    return 0;
  };
  // A random hang for `win` (which corner holds and how far it turns), or null.
  const planHang = (win, reduced) => {
    const rect = win.getBoundingClientRect();
    const box = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      styleLeft: Number.parseFloat(win.style.left),
      styleTop: Number.parseFloat(win.style.top),
    };
    const want = reduced ? C05_TILT.calm : between(C05_TILT.min, C05_TILT.max);
    const peak = reduced ? 1 : C05_SWING_PEAK;
    const first = Math.random() < 0.5;
    for (const pivotRight of [first, !first]) {
      const tilt = fitTilt(box, pivotRight, want, peak);
      if (tilt) return { win, box, pivotRight, tilt };
    }
    return null;
  };
  const pickCrooked = (reduced) => {
    const candidates = [...document.querySelectorAll(".window.app-window[data-app-window]")]
      .filter(tiltable)
      .map((win) => planHang(win, reduced))
      .filter(Boolean);
    return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
  };

  // Where the cat stands to scratch the hanging side: beside the low edge, or
  // under the low corner when that side has no room. `edge` is the point on
  // the window it rakes and `claw` the side of the cat the window is on.
  const crookedStand = (hang) => {
    const { tl, tr, br, bl } = corners(hang.box, hang.pivotRight, hang.tilt);
    const radians = (hang.tilt * Math.PI) / 180;
    const out = hang.pivotRight ? -1 : 1;
    const [top, bottom] = hang.pivotRight ? [tl, bl] : [tr, br];
    const edge = {
      x: top.x + (bottom.x - top.x) * C05_EDGE_AT,
      y: top.y + (bottom.y - top.y) * C05_EDGE_AT,
    };
    const reachOut = CAT_HALF + 4;
    const side = {
      x: edge.x + out * Math.cos(radians) * reachOut,
      y: edge.y + out * Math.sin(radians) * reachOut,
    };
    if (fitsOnScreen(side)) return { ...side, edge, claw: hang.pivotRight ? "right" : "left" };
    // Under the low corner, a little in along the bottom edge so the marks
    // land on the window.
    const across = hang.pivotRight ? br : bl;
    const corner = {
      x: bottom.x + (across.x - bottom.x) * C05_CORNER_IN,
      y: bottom.y + (across.y - bottom.y) * C05_CORNER_IN,
    };
    const below = { x: corner.x, y: corner.y + reachOut };
    if (fitsOnScreen(below)) return { ...below, edge: corner, claw: "top" };
    return { ...onScreen(side), edge, claw: hang.pivotRight ? "right" : "left" };
  };
  // A small box just inside the raked edge for the claw marks.
  const markBox = ({ edge, claw }) => {
    const size = C05_MARK_BOX;
    const left = { left: edge.x - size, top: edge.y - size / 2 };
    const box = {
      left: { left: edge.x, top: edge.y - size / 2 },
      right: left,
      top: { left: edge.x - size / 2, top: edge.y - size },
    }[claw];
    const markSide = { left: "left", right: "right", top: "bottom" }[claw];
    return {
      rect: { ...box, right: box.left + size, bottom: box.top + size, width: size, height: size },
      side: markSide,
    };
  };

  const swingFrames = (tilt) =>
    C05_SWING.map(([factor, easing, offset]) => ({
      rotate: `${(tilt * factor).toFixed(2)}deg`,
      ...(easing ? { easing } : {}),
      ...(offset === undefined ? {} : { offset }),
    }));

  // The creak: a small swing about the rest every second or two until fixed.
  const creak = async (ctx, win, tilt, hanging) => {
    while (hanging()) {
      await ctx.wait(between(...C05_CREAK.gap));
      if (!hanging()) return;
      await ctx.animate(
        win,
        [
          { rotate: `${tilt}deg` },
          { rotate: `${tilt * 1.16}deg`, offset: 0.3 },
          { rotate: `${tilt * 0.9}deg`, offset: 0.65 },
          { rotate: `${tilt}deg` },
        ],
        C05_CREAK.ms,
        { easing: "ease-in-out" },
      );
    }
  };

  // The intro's repairDangle: it snaps level past zero and settles.
  const repairFrames = (tilt) => [
    { rotate: `${tilt}deg` },
    { rotate: `${-tilt * 0.32}deg`, offset: 0.5 },
    { rotate: `${tilt * 0.12}deg`, offset: 0.78 },
    { rotate: "0deg" },
  ];

  async function crookedWindow(ctx) {
    let hang = pickCrooked(ctx.reduced);
    if (!hang) {
      const plan = appPlan();
      if (!plan) return "No window to tilt and no clear space to open Image Tools.";
      launchApp(ctx, plan);
      await untilOpened(ctx, plan.win);
      hang = planHang(plan.win, ctx.reduced);
      if (!hang) return "Image Tools has no room to hang.";
    }
    const { win, tilt } = hang;
    const restore = keepStyles(ctx, win, ["rotate", "transformOrigin"]);
    let grabbed = false;
    let fixed = false;
    const ours = stillOurs(ctx, win);
    const hanging = () => ours.open() && !grabbed && !fixed;
    watchGrab(ctx, win, () => {
      if (!hanging()) return;
      // Level before the drag code measures it: the visitor fixed it first.
      grabbed = true;
      for (const animation of win.getAnimations()) {
        if (animation.effect?.getKeyframes?.().some((frame) => "rotate" in frame))
          animation.cancel();
      }
      restore();
    });
    win.style.transformOrigin = `${hang.pivotRight ? hang.box.width - C05_PIVOT_INSET.x : C05_PIVOT_INSET.x}px ${C05_PIVOT_INSET.y}px`;
    if (ctx.reduced) win.style.rotate = `${tilt}deg`;
    else {
      win.style.rotate = `${tilt}deg`;
      await ctx.animate(win, swingFrames(tilt), C05_SWING_MS);
    }
    if (!ctx.reduced) meanwhile(creak(ctx, win, tilt, hanging));

    const cat = await ctx.resident();
    // The visitor got there first: closed it (it stays crooked while its close
    // plays) or took hold of it (already level).
    const ending = async () => {
      if (hanging()) return "interrupted";
      await startled(cat);
      if (!grabbed) await untilHidden(ctx, ours);
      return "visitor";
    };
    if (!hanging()) return ending();
    await ctx.wait(ctx.reduced ? C05_CALM_SEEN_MS : C05_SETTLE_MS);
    const stand = () => crookedStand({ ...hang, box: liveBox(win, hang.box) });
    if (!(await reach(cat, stand, hanging, WALK_SPEED * 2))) return ending();
    const scratched = await cat.scratch(stand().claw, {
      ...C05_SCRATCH,
      onStrike: () => {
        if (!hanging()) return false;
        const mark = markBox(stand());
        ctx.fx.clawMarks(mark.rect, mark.side);
        ctx.fx.hit(win);
        return true;
      },
    });
    if (!scratched || !hanging()) return ending();
    fixed = true;
    for (const animation of win.getAnimations()) {
      if (animation.effect?.getKeyframes?.().some((frame) => "rotate" in frame)) animation.cancel();
    }
    const { edge } = stand();
    await ctx.animate(win, repairFrames(tilt), C05_REPAIR_MS, { easing: "ease-out" });
    restore();
    ctx.fx.tapRing(edge, { count: 12, reach: 26 });
    await cat.awake(REACTION_MS);
    return `Straightened ${win.getAttribute("data-app-window")}.`;
  }

  // The hang's box where the window is drawn now: a window the manager moves
  // (a viewport clamp) moves by its inline left and top.
  const liveBox = (win, box) => {
    const left = Number.parseFloat(win.style.left);
    const top = Number.parseFloat(win.style.top);
    if (!Number.isFinite(left + top + box.styleLeft + box.styleTop)) return box;
    return { ...box, left: box.left + left - box.styleLeft, top: box.top + top - box.styleTop };
  };

  window.IntroEvents.define("C05", crookedWindow);

  // --- C09 · Neko presses Later -------------------------------------------------

  // The owner's timing: the cat sets off after a couple of seconds and walks
  // over at the normal speed, expected at Later four seconds after the prompt
  // opened. A short walk sets off at two seconds and sits until four; a long
  // one sets off earlier, never before one second; one longer still arrives
  // late rather than sprints.
  const C09_ARRIVE_MS = 4000;
  const C09_SET_OFF_MS = Object.freeze({ earliest: 1000, latest: 2000 });
  const laterSetOff = (walkMs) =>
    clamp(C09_ARRIVE_MS - walkMs, C09_SET_OFF_MS.earliest, C09_SET_OFF_MS.latest);

  async function pressLater(ctx) {
    const win = byId("rohin-update-window");
    const later = byId("rohin-update-later");
    const ours = later && (await openEvent(ctx, "rohin-os-update", win));
    if (!ours) return;
    const opened = now();
    // Measured once its retro open has played.
    await untilOpened(ctx, win);
    const isOpen = () => ours.open() && !later.disabled;
    const spot = () => standBy(later, "right");
    // An awake cat stops to watch the prompt; a sleeping one stays in bed
    // until it has to sit up and go.
    let cat = nekoAwake() ? await ctx.resident() : null;
    cat?.setSprite("awake");
    const walk = distance(cat ?? ctx.home(), spot());
    const walkMs = travelMs(walk);
    const setOff = opened + laterSetOff(walkMs);
    await waitUntil(ctx, setOff - (cat ? 0 : SIT_UP_MS), isOpen);
    if (!isOpen()) return cat ? startled(cat) : "visitor";
    cat ??= await ctx.resident();
    const lost = () => (isOpen() ? "interrupted" : startled(cat));
    if (!(await reach(cat, spot, isOpen))) return lost();
    const arrived = now() - opened;
    // It sits facing the button until four seconds, keeping up if the prompt moves.
    while (isOpen() && now() < opened + C09_ARRIVE_MS) {
      if (distance(cat, spot()) >= 1 && !(await reach(cat, spot, isOpen))) return lost();
      await cat.awake(Math.max(1, Math.min(POLL_MS, opened + C09_ARRIVE_MS - now())));
    }
    if (!isOpen()) return startled(cat);
    const pressed = await press(cat, later, { from: "right", isOpen });
    if (pressed !== "pressed") return pressed;
    await untilClosed(ctx, ours);
    return `The cat reached Later ${Math.round(arrived)} ms after the prompt opened, from ${Math.round(walk)} px away.`;
  }
  window.IntroEvents.define("C09", pressLater);

  // --- C10 · John Pork gets declined ---------------------------------------------

  // The intro's johnPorkCall with redial: the call rings with the handset
  // buzzing, the resident presses Decline once it has rung about a second, the
  // call shows its verdict and closes; while the cat washes a paw it rings
  // again, the same frightened resident jumps aside and declines it twice.
  const C10_RING_MS = 1300;
  const C10_VERDICT_MS = 340;
  const C10_REDIAL_MS = 400;
  const C10_BACK_OFF_PX = 36;
  const C10_BUZZ_MS = 168;
  // The production status ticks a dot every 420 ms; the handset buzzes with each.
  const C10_BUZZ_EVERY_MS = 420;
  const PHONE_BUZZ = Object.freeze([
    { translate: "0 0" },
    { translate: "-2px 0" },
    { translate: "2px 0" },
    { translate: "-2px 0" },
    { translate: "2px 0" },
    { translate: "0 0" },
  ]);

  const buzz = async (ctx, phone, ringing) => {
    while (ringing()) {
      ctx.own(phone.animate(PHONE_BUZZ, { duration: C10_BUZZ_MS, easing: "steps(5, end)" }));
      await ctx.wait(C10_BUZZ_EVERY_MS);
    }
  };

  // Opens the production call; it rings until answered. Resolves once its
  // retro open has played, so the call is measured where it is drawn.
  const ring = async (ctx, win, parts) => {
    const ours = await openEvent(ctx, "john-pork", win);
    if (!ours) return null;
    const call = { ...parts, rang: now(), ours, isOpen: ours.open };
    await untilOpened(ctx, win);
    if (!ctx.reduced && parts.phone) meanwhile(buzz(ctx, parts.phone, call.isOpen));
    return call;
  };

  // "Call declined", held long enough to read before the call's own Decline.
  const verdict = async (ctx, call) => {
    const shown = now() + C10_VERDICT_MS;
    return ctx.frames(() => {
      if (!call.isOpen()) return false;
      call.status.textContent = "Call declined";
      return now() >= shown ? true : undefined;
    });
  };

  // A cat runs to Decline, waits until the call has rung about a second and
  // presses it.
  const answer = async (ctx, cat, call, { from, taps, speed }) => {
    const spot = () => standBy(call.decline, from);
    if (!(await reach(cat, spot, call.isOpen, speed)))
      return call.isOpen() ? "interrupted" : startled(cat);
    await waitUntil(ctx, call.rang + C10_RING_MS, call.isOpen);
    if (!call.isOpen()) return startled(cat);
    return press(cat, call.decline, {
      from,
      taps,
      isOpen: call.isOpen,
      beforeAction: () => verdict(ctx, call),
    });
  };

  async function declineCalls(ctx) {
    const win = byId("john-pork-window");
    const parts = {
      decline: byId("john-pork-decline"),
      status: byId("john-pork-status"),
      phone: win?.querySelector(".john-pork-phone"),
    };
    if (!win || !parts.decline || !parts.status || visible(win)) return;
    const first = await ring(ctx, win, parts);
    if (!first) return;
    const cat = await ctx.resident();
    const firstOutcome = await answer(ctx, cat, first, { from: "left", taps: 1 });
    if (firstOutcome !== "pressed") return firstOutcome;
    await untilClosed(ctx, first.ours);
    // It washes a paw over its work, and the phone rings again.
    meanwhile(cat.wash());
    await ctx.wait(C10_REDIAL_MS);
    const second = await ring(ctx, win, parts);
    if (!second) return;
    const away = cat.x < centreOf(win.getBoundingClientRect()).x ? -1 : 1;
    await cat.startle({ rise: 14, ms: 200 });
    await cat.hopTo(onScreen({ x: cat.x + away * C10_BACK_OFF_PX, y: cat.y }).x, cat.y);
    const side = cat.x < centreOf(win.getBoundingClientRect()).x ? "left" : "right";
    const outcome = await answer(ctx, cat, second, { from: side, taps: 2 });
    if (outcome === "pressed") await untilClosed(ctx, second.ours);
    return outcome === "pressed" ? "Both calls declined." : outcome;
  }
  window.IntroEvents.define("C10", declineCalls);

  // --- C13 · Unsupported operation -----------------------------------------------

  // The intro's operationUnsupported with one alert: it falls from above the
  // screen turning, lands askew with dust and a capped thud, squashes and
  // settles. An awake cat scratches it shut through the alert's own OK. A
  // sleeping cat stays asleep and the alert waits for the visitor.
  const C13_FALL = Object.freeze({ ms: 490, settleMs: 245, clearance: 90, drift: 8, spin: 3 });
  const C13_TILT = Object.freeze({ min: 2, max: 4 });
  const C13_THUD = Object.freeze({ amplitude: 4, duration: 220 });
  const C13_FADE_MS = 300;
  // The calm form's cat arrives at once, so the alert waits to be read first.
  const C13_CALM_READ_MS = 1500;
  const OPEN_PLAIN = Object.freeze({ scale: "1", opacity: 1, clipPath: "none", filter: "none" });

  const scripted = (win) => win.getAnimations().filter((animation) => !animation.animationName);
  const playOn = (ctx, element, keyframes, options) =>
    ctx.own(element.animate(keyframes, options)).finished.then(
      () => true,
      () => false,
    );

  // The intro's crashLand, from above the screen down to the taskbar.
  async function fall(ctx, win, tilt, place) {
    win.style.transformOrigin = "50% 100%";
    win.style.rotate = `${tilt}deg`;
    place();
    if (ctx.reduced) return playOn(ctx, win, [{ opacity: 0 }, { opacity: 1 }], C13_FADE_MS);
    const top = Number.parseFloat(getComputedStyle(win).top) || 0;
    const drop = top + win.offsetHeight + C13_FALL.clearance;
    const fell = await playOn(
      ctx,
      win,
      [
        {
          translate: `${Math.round(-tilt * C13_FALL.drift)}px ${-Math.round(drop)}px`,
          rotate: `${-tilt * C13_FALL.spin}deg`,
          ...OPEN_PLAIN,
        },
        { translate: "0px 0px", rotate: `${tilt}deg`, ...OPEN_PLAIN },
      ],
      { duration: C13_FALL.ms, easing: "cubic-bezier(0.55, 0, 1, 0.6)" },
    );
    if (!fell || !visible(win)) return false;
    const box = win.getBoundingClientRect();
    const grass = box.bottom > floor() - 40;
    ctx.fx.dust(box.left + box.width / 2, box.bottom - 2, {
      count: 10,
      colors: grass ? window.IntroFx.DUST_COLORS : window.IntroFx.CHROME_COLORS,
      reach: [18, 52],
    });
    ctx.fx.shake(C13_THUD);
    return playOn(
      ctx,
      win,
      [
        { scale: "1.07 0.88" },
        { translate: "0px -13px", scale: "0.98 1.03", offset: 0.42 },
        { scale: "1.03 0.95", offset: 0.76 },
        { scale: "1" },
      ],
      { duration: C13_FALL.settleMs, easing: "steps(7, end)" },
    );
  }

  // Starts the fall in the same task the alert is shown, before it is painted
  // where it opened, and stops it if the alert closes on the way down.
  const dropIn = (ctx, win, tilt, place) =>
    new Promise((resolve) => {
      let falling = false;
      const observer = new MutationObserver(() => {
        if (!falling && !win.classList.contains("is-hidden")) {
          falling = true;
          fall(ctx, win, tilt, place).then(resolve, resolve);
        }
        if (falling && !visible(win)) for (const animation of scripted(win)) animation.cancel();
      });
      observer.observe(win, { attributes: true, attributeFilter: ["class"] });
      ctx.clean(() => {
        observer.disconnect();
        resolve(false);
      });
    });

  async function unsupportedOperation(ctx) {
    const win = byId("debug-system-alert-window");
    if (!win || visible(win)) return;
    const awake = nekoAwake();
    const tilt = ctx.reduced
      ? 0
      : (Math.random() < 0.5 ? -1 : 1) * between(C13_TILT.min, C13_TILT.max);
    const restoreTurn = keepStyles(ctx, win, ["rotate", "transformOrigin"]);
    let grabbed = false;
    let restoreLanding = () => {};
    ctx.clean(() => restoreLanding());
    let placed = false;
    const place = () => {
      const session = window.homeEventPrompts.getDebugSystemAlertSession();
      const savedTop = win.style.top;
      const savedAnimation = win.style.animation;
      // Measure the tilted resting bounds, without the retro opening scale.
      win.style.animation = "none";
      const box = win.getBoundingClientRect();
      const top = Number.parseFloat(getComputedStyle(win).top) || 0;
      const taskbarTop = document.querySelector(".taskbar").getBoundingClientRect().top;
      win.style.top = `${top + taskbarTop - box.bottom}px`;
      win.style.animation = savedAnimation;
      if (!placed) {
        placed = true;
        restoreLanding = () => {
          if (!grabbed && window.homeEventPrompts.getDebugSystemAlertSession() === session)
            win.style.top = savedTop;
        };
      }
    };
    const landed = dropIn(ctx, win, tilt, place);
    const opened = await alert(ctx);
    if (!opened) return;
    const { ours } = opened;
    // Saved once open: the site places the alert with its own inline translate,
    // and the window manager's drag measures the alert with it.
    const restoreShift = keepStyles(ctx, win, ["translate"]);
    const ok = win.querySelector(
      ".debug-system-alert-actions button, .random-alert-actions button",
    );
    watchGrab(ctx, win, () => {
      // Where the visitor took hold of it is where it stays, level.
      for (const animation of scripted(win)) animation.cancel();
      restoreTurn();
      restoreShift();
      grabbed = true;
    });
    // Hold the destination through the owner's deferred media clamps (360 ms),
    // so they cannot pull the falling window up before impact.
    const landingTop = win.style.top;
    const placementUntil = now() + 400;
    const held = ctx.frames(() => {
      if (!ours.open() || grabbed) return true;
      win.style.top = landingTop;
      return now() >= placementUntil ? true : undefined;
    });
    meanwhile(held);
    await landed;
    await held;
    if (ours.open() && !grabbed) place();
    if (!ok || !ours.open()) return;
    if (!awake) {
      await untilClosed(ctx, ours);
      await untilHidden(ctx, ours);
      return "The visitor dismissed the alert.";
    }
    const cat = await ctx.resident();
    if (ctx.reduced) await waitUntil(ctx, now() + C13_CALM_READ_MS, ours.open);
    const isOpen = () => ours.open() && !ok.disabled && !grabbed;
    const outcome = await ctx.scratchShut(cat, win, {
      isOpen,
      dismiss: () => {
        if (isOpen()) ok.click();
      },
    });
    // The alert keeps its drawn place until its close has played; one the
    // visitor took hold of stays theirs until they close it.
    await untilHidden(ctx, ours);
    return outcome === "scratched" ? "The cat scratched the alert shut." : "visitor";
  }
  window.IntroEvents.define("C13", unsupportedOperation);

  // --- C15 · Apostle fight ---------------------------------------------------------

  // The owner's rules: an awake Neko lands one hit every five seconds on the
  // fight's own deadlines by pressing the same Attack control a visitor does,
  // never catching up a missed turn, and presses Puck's Heal now and then. The
  // look is the intro's apostle gag: each turn it goes to a different apostle
  // from the last and rakes it with the claw frames facing it while marks
  // appear and the panel takes its own hit.
  const C15_TURN_MS = 5000;
  const C15_ON_TIME_MS = 250;
  // It stands ready beside the apostle this long before its deadline.
  const C15_READY_MS = 250;
  const C15_STRIKE = Object.freeze({ cycles: 1, frameMs: 90 });
  const C15_HEAL_EVERY = 3;
  // A turn too far to walk in time is run, up to this speed.
  const C15_RUN_LIMIT = 400;
  const combatReach = async (cat, spot, going, speed) => {
    cat.setSprite("awake");
    const reached = await reach(cat, spot, going, speed);
    cat.setSprite("awake");
    return reached;
  };
  const C15_GAP = 14;
  // A one-tap press of Heal, with the reaction before it.
  const C15_PRESS_MS = 400;

  // Beside an apostle's panel on a side with room, nearest the cat.
  const apostleSide = (rect, cat) => {
    const sides = ["left", "right", "bottom"]
      .map((side) => ({ side, spot: besidePanel(rect, side) }))
      .filter(({ spot }) => fitsOnScreen(spot));
    sides.sort((a, b) => distance(a.spot, cat) - distance(b.spot, cat));
    return sides[0]?.side ?? "bottom";
  };
  const besidePanel = (rect, side) => {
    const middle = centreOf(rect);
    return {
      left: { x: rect.left - C15_GAP - CAT_HALF / 2, y: middle.y },
      right: { x: rect.right + C15_GAP + CAT_HALF / 2, y: middle.y },
      bottom: { x: middle.x, y: rect.bottom + C15_GAP + CAT_HALF / 2 },
    }[side];
  };
  const FACING = Object.freeze({ left: "right", right: "left", bottom: "top" });

  // The next apostle to rake: one still standing, other than the last if it can.
  const standingApostles = (combat) =>
    combat
      .attackButtons()
      .filter((button) => !button.disabled && visible(button.closest(".window")))
      .map((button) => ({ button, win: button.closest(".window") }));
  const nextApostle = (combat, last) => {
    const standing = standingApostles(combat);
    const fresh = standing.filter(({ win }) => win !== last);
    const pool = fresh.length ? fresh : standing;
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  };

  // Walks to `spot` so it is there by `by`, idling first if there is time;
  // runs when walking would be late.
  const arriveBy = async (ctx, cat, spot, by, going) => {
    const walkMs = travelMs(distance(cat, spot()));
    const spare = by - now() - walkMs;
    if (spare > 0) {
      cat.stop();
      cat.setSprite("awake");
      await waitUntil(ctx, now() + spare, going);
      return combatReach(cat, spot, going);
    }
    const left = Math.max(1, by - now());
    const speed = clamp(speedForTrip(distance(cat, spot()), left), WALK_SPEED, C15_RUN_LIMIT);
    return combatReach(cat, spot, going, speed);
  };

  // Presses Puck's Heal if the trip there, the press and a run back to the
  // farthest apostle still fit before `by`, so a heal never costs a hit. It
  // walks when it can and runs, up to the run limit, when it must.
  // Resolves true once Heal was pressed.
  const healTurn = async (cat, heal, apostles, going, by) => {
    const win = heal?.closest(".window");
    const ready = () => going() && heal && !heal.disabled && visible(win) && now() < by;
    if (!ready()) return false;
    const from = cat.x >= centreOf(heal.getBoundingClientRect()).x ? "right" : "left";
    const spot = () => standBy(heal, from);
    const healSpot = spot();
    const back = Math.max(
      0,
      ...apostles.map(({ win: panel }) => {
        const rect = panel.getBoundingClientRect();
        return distance(healSpot, onScreen(besidePanel(rect, apostleSide(rect, healSpot))));
      }),
    );
    const spare = by - now() - C15_PRESS_MS - travelMs(back, C15_RUN_LIMIT);
    const speed = speedForTrip(distance(cat, healSpot), spare);
    if (spare <= 0 || speed > C15_RUN_LIMIT) return false;
    if (!(await combatReach(cat, spot, ready, speed))) return false;
    return (await press(cat, heal, { from, isOpen: ready })) === "pressed";
  };

  async function apostleFight(ctx) {
    const combat = window.homeEventBrandBurns?.introCombat;
    if (!combat || (ctx.detail?.joinExisting && combat.stage() !== "fight")) return;
    const owned = !combat.visible();
    let session = combat.session?.();
    if (owned) {
      definition("brand-burns")?.run();
      session = combat.session?.();
      ctx.clean(() => {
        const stage = combat.stage();
        if (
          combat.session?.() === session &&
          stage !== "won" &&
          stage !== "lost" &&
          (ctx.signal.aborted || combat.visible())
        )
          combat.close();
      });
      for (let i = 0; i < 100 && !combat.visible(); i += 1) await ctx.wait(50);
      if (!combat.visible() || combat.session?.() !== session) return;
      combat.claimAssistance?.();
      combat.start();
    } else combat.claimAssistance?.();
    const fighting = () =>
      combat.session?.() === session && combat.visible() && combat.stage() === "fight";
    const able = () => nekoAwake() && !document.hidden;
    let deadline = (combat.startedAt?.() ?? now()) + C15_TURN_MS;
    let cat = null;
    let last = null;
    let landedHits = 0;
    let healDue = false;
    while (fighting()) {
      // A late join or a throttled timer skips the turns it missed. Never catch up.
      if (now() > deadline - C15_READY_MS)
        deadline += Math.ceil((now() + C15_READY_MS - deadline) / C15_TURN_MS) * C15_TURN_MS;
      const target = able() ? nextApostle(combat, last) : null;
      if (!target) {
        // Put to bed mid-fight, it sleeps where it stands until woken again.
        // A cat woken mid-turn, or one whose apostles have only just appeared,
        // still makes that turn's deadline if it can.
        const wasAble = able();
        if (cat && wasAble) {
          cat.stop();
          cat.setSprite("awake");
        }
        if (cat && !wasAble && !cat.sprite?.startsWith("sleep")) meanwhile(cat.sleep());
        await waitUntil(
          ctx,
          deadline,
          () => fighting() && able() === wasAble && !(wasAble && standingApostles(combat).length),
        );
        continue;
      }
      cat ??= await ctx.resident();
      last = target.win;
      const going = () => fighting() && able() && !target.button.disabled && visible(target.win);
      const side = apostleSide(target.win.getBoundingClientRect(), cat);
      const spot = () => onScreen(besidePanel(target.win.getBoundingClientRect(), side));
      const ready = await arriveBy(ctx, cat, spot, deadline - C15_READY_MS, going);
      cat.setSprite("awake");
      if (ready) await waitUntil(ctx, deadline, going);
      if (ready && going() && distance(cat, spot()) < 1 && now() - deadline < C15_ON_TIME_MS) {
        let landed = false;
        await cat.scratch(FACING[side], {
          ...C15_STRIKE,
          target: target.win,
          onStrike: () => {
            if (!going()) return false;
            target.button.click();
            landed = true;
            return true;
          },
        });
        if (landed) {
          landedHits += 1;
          if (landedHits % C15_HEAL_EVERY === 0) healDue = true;
        }
      }
      cat.setSprite("awake");
      deadline += C15_TURN_MS;
      // A due heal waits for a turn with time to spare.
      if (healDue && able()) {
        const by = deadline - C15_READY_MS;
        const apostles = standingApostles(combat);
        if (await healTurn(cat, combat.healButton(), apostles, fighting, by)) healDue = false;
      }
    }
  }
  window.IntroEvents.define("C15", apostleFight);
})();
