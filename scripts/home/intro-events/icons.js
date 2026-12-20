// Desktop icon mishaps: C02, C21, C45, C53, after the startup animation's
// ground crew (shared/scenes/ground.js: knockLoose, tumble, requestCarry,
// flickerArt, wobble, repair) and its Clash Royale cameo (clashRoyaleFix in
// shared/scenes/cameos.js). Every displaced icon is the real element, moved
// by the items library, so it stays clickable and hoverable where it is drawn.
(() => {
  const TASKBAR_HEIGHT = 52;
  const CAT_HALF = 21;
  // How far from an icon's artwork a cat stands to scratch it (the intro's gap).
  const SCRATCH_GAP = 20;
  const SCRATCH_FRAME_MS = 90;
  // Where a cat stands, from an icon's slot centre, to set it down off its back
  // (the intro's BACK_STAND).
  const BACK_STAND = Object.freeze({ x: 30, y: 50 });
  // How many random icons C02 and C53 weigh, and how far from its slot an
  // icon may land before another is preferred.
  const LOOSE_CANDIDATES = 6;
  const KNOCK_REACH = 320;
  const BLAST_REACH = 480;
  const GEM_COLORS = Object.freeze(["#ffffff", "#ffe08a", "#9fd8ff"]);
  const BLAST_COLORS = Object.freeze(["#fff6c8", "#ffcf5a", "#d9822b", "#6b3a12"]);

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const centreOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const abort = () => new DOMException("The icon gag was interrupted", "AbortError");

  /**
   * Awaits a cat verb. One that resolves false lost the cat to someone
   * else, which ends the run like a Stop.
   */
  async function must(verb) {
    if (!(await verb)) throw abort();
  }

  // --- Shared pieces ----------------------------------------------------------

  /** An icon's picture: its <img>, or the icon itself when it has none. */
  const artOf = (icon) => icon.querySelector("img") ?? icon;

  /** Open windows: what a gag must not act under. */
  function openWindows() {
    return [...document.querySelectorAll(".window, [data-app-window]")].filter((win) => {
      if (!win.isConnected || win.classList.contains("is-hidden")) return false;
      const rect = win.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }

  const overlaps = (a, b) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  const covered = (element) => {
    const rect = element.getBoundingClientRect();
    return openWindows().some((win) => overlaps(rect, win.getBoundingClientRect()));
  };

  /** The screen edge a cat at (x, y) reaches soonest (the intro's nearEdge). */
  function nearEdge({ x, y }) {
    const { width } = viewport();
    if (y < Math.min(x, width - x)) return "top";
    return x < width / 2 ? "left" : "right";
  }

  /** `ctx.guest` arguments for a cat entering by the edge nearest `point`. */
  const entryNear = (point) => {
    const side = nearEdge(point);
    return { side, at: side === "top" ? point.x : point.y };
  };

  /**
   * Where a cat stands to scratch an icon's artwork: on its right when the
   * screen has room, else on its left. `claw` is the side of the cat the
   * artwork is on.
   */
  function scratchSpot(rect) {
    const { width, height } = viewport();
    const right = rect.right + SCRATCH_GAP;
    const fromRight = right + CAT_HALF <= width;
    const x = fromRight ? right : rect.left - SCRATCH_GAP;
    const y = clamp(rect.top + rect.height * 0.55, CAT_HALF, height - TASKBAR_HEIGHT - CAT_HALF);
    return { x: clamp(x, CAT_HALF, width - CAT_HALF), y, claw: fromRight ? "left" : "right" };
  }

  /** `ms` of `step(p)`, p in (0, 1], on the scene's frames; at once when ms is 0. */
  function tween(ctx, ms, step) {
    if (!(ms > 0)) {
      step(1);
      return Promise.resolve(true);
    }
    let elapsed = 0;
    return ctx.frames((delta) => {
      elapsed += delta;
      const p = Math.min(1, elapsed / ms);
      step(p);
      return p >= 1 ? true : undefined;
    });
  }

  /**
   * A promise the run awaits later, after other steps: if the scene ends
   * first and nobody gets to await it, its rejection is not reported.
   */
  function later(promise) {
    promise.catch(() => {});
    return promise;
  }

  /**
   * The intro's requestCarry: the cat walks to a fallen icon, lifts it onto
   * its back, carries it home and sets it down in its slot with the arc and
   * dust.
   */
  async function carryHome(ctx, cat, item) {
    const side = cat.x < item.x ? -1 : 1;
    const { width, height } = viewport();
    const stand = (x, y) => [
      clamp(x, CAT_HALF, width - CAT_HALF),
      clamp(y, CAT_HALF, height - TASKBAR_HEIGHT - CAT_HALF),
    ];
    await must(cat.walkTo(...stand(item.x + side * 8, item.y + 24)));
    // The kit's hop turns an item from the angle it came to rest at.
    await must(cat.pickUp(item, { carry: "back" }));
    const { slot } = item;
    await must(cat.walkTo(...stand(slot.x + BACK_STAND.x, slot.y + BACK_STAND.y)));
    await must(cat.putDown(item, slot.x, slot.y, { duration: 300 }));
    item.release();
    ctx.fx.tapRing({ x: slot.x, y: slot.y }, { count: 8, reach: 18 });
    await must(cat.awake(140));
  }

  /** The intro's impact where something is struck: a ring of chips and chrome dust. */
  function impact(ctx, point, strength = 1) {
    ctx.fx.tapRing(point, { count: Math.round(12 * strength), reach: Math.round(26 * strength) });
    ctx.fx.dust(point.x, point.y, {
      count: Math.round(7 * strength),
      colors: window.IntroFx.CHROME_COLORS,
      angle: [0, Math.PI * 2],
      reach: [18, 46],
    });
  }

  /**
   * A random icon whose free landing spot is close to it, so it tumbles a
   * short way (the intro's knock is a hop off the slot): of a few random
   * icons, the first that lands within `reach` px, else the one that lands
   * nearest. Returns `{ item, spot }` with the spot reserved, or null.
   */
  function looseIcon(items, reach) {
    const probed = [];
    let best = null;
    for (const icon of items.pickIcons({ count: LOOSE_CANDIDATES })) {
      const item = items.real(icon);
      probed.push(item);
      const spot = items.landing(item);
      if (!spot) continue;
      const distance = Math.abs(spot.x - item.slot.x);
      if (!best || distance < best.distance) best = { item, spot, distance };
      if (distance <= reach) break;
    }
    // The others go back exactly as they were and give up their claims.
    for (const item of probed) if (item !== best?.item) item.release();
    return best;
  }

  async function itemsFor(ctx) {
    await window.IntroEvents.load("items");
    return window.IntroItems(ctx);
  }

  // --- C02 · Loose app ----------------------------------------------------------

  /**
   * A visiting cat walks in to a random icon and rakes it with the intro's
   * claws until it comes loose and tumbles to the ground, then leaves. The
   * desktop Neko fetches it on its back and sets it home.
   */
  async function looseApp(ctx) {
    const items = await itemsFor(ctx);
    const loose = looseIcon(items, KNOCK_REACH);
    if (!loose) return;
    const { item } = loose;
    const icon = item.el;
    const art = artOf(icon);
    const spot = scratchSpot(art.getBoundingClientRect());
    const visitor = ctx.guest(entryNear(spot));
    await must(visitor.walkTo(spot.x, spot.y));
    // The visitor may have opened a window over it or its landing meanwhile.
    const landing = covered(icon) ? null : items.landing(item);
    if (!landing) {
      await visitor.exit(nearEdge(visitor));
      return;
    }
    await must(
      visitor.scratch(spot.claw, {
        cycles: 2,
        target: art,
        frameMs: SCRATCH_FRAME_MS,
        onStrike: () => {
          ctx.fx.hit(icon);
        },
      }),
    );
    await item.wobble({ ms: 340, angle: 6 });
    // Watch the mishap in the awake pose, even when borrowed mid-stride.
    const watcher = ctx.cat();
    const resident = later(
      watcher.awake(1000).then((ok) => {
        if (!ok) throw abort();
        return watcher;
      }),
    );
    impact(ctx, centreOf(art.getBoundingClientRect()));
    const startled = later(visitor.startle({ rise: 12, ms: 200 }));
    const rest = await item.toss({
      preset: "knock",
      to: landing,
      away: { x: visitor.x, y: visitor.y },
    });
    await startled;
    const leaving = later(visitor.exit(nearEdge(visitor)));
    if (!rest) {
      item.release();
      await leaving;
      return;
    }
    const cat = await resident;
    await carryHome(ctx, cat, item);
    await leaving;
  }

  // --- C53 · Exploding icon -----------------------------------------------------

  // The Minesweeper loss explosion's sprite: 17 frames of 200×282 in one row
  // over 680 ms, drawn here at half size.
  const BLAST = Object.freeze({
    src: "assets/random-events/minesweeper/explosion-frames.png",
    frames: 17,
    width: 100,
    height: 141,
    ms: 680,
  });
  // Under main.window-stack (z-index 2), as the icon it blows out of.
  const BLAST_Z_INDEX = "1";

  /**
   * The blast's frame strip, loading from the moment it is made. It is an
   * <img> rather than a CSS background so the offline review gallery can swap
   * in its packaged copy of the picture.
   */
  function blastStrip() {
    const strip = document.createElement("img");
    strip.setAttribute("alt", "");
    strip.setAttribute("src", BLAST.src);
    Object.assign(strip.style, {
      position: "absolute",
      left: "0px",
      top: "0px",
      width: `${BLAST.frames * BLAST.width}px`,
      height: `${BLAST.height}px`,
      maxWidth: "none",
      imageRendering: "pixelated",
    });
    return strip;
  }

  /** The explosion over `point`: the strip's frames in a clipping box, one low flash, debris chips. */
  function explode(ctx, point, strip) {
    const sprite = document.createElement("span");
    sprite.className = "intro-icons-blast";
    sprite.setAttribute("aria-hidden", "true");
    Object.assign(sprite.style, {
      position: "fixed",
      left: `${Math.round(point.x - BLAST.width / 2)}px`,
      top: `${Math.round(point.y - BLAST.height / 2)}px`,
      width: `${BLAST.width}px`,
      height: `${BLAST.height}px`,
      overflow: "hidden",
      pointerEvents: "none",
      zIndex: BLAST_Z_INDEX,
    });
    sprite.append(strip);
    ctx.add(sprite);
    // Whole frames only, as the production blast draws them on its canvas.
    let elapsed = 0;
    let shown = -1;
    ctx
      .frames((delta) => {
        elapsed += delta;
        const frame = Math.min(BLAST.frames - 1, Math.floor((elapsed / BLAST.ms) * BLAST.frames));
        if (frame !== shown) {
          shown = frame;
          strip.style.translate = `${-frame * BLAST.width}px 0px`;
        }
        return elapsed >= BLAST.ms ? true : undefined;
      })
      .then(
        () => sprite.remove(),
        () => sprite.remove(),
      );
    ctx.fx.flash({ peak: 0.18, duration: 220 });
    ctx.fx.dust(point.x, point.y, {
      count: 10,
      colors: BLAST_COLORS,
      angle: [0, Math.PI * 2],
      reach: [30, 80],
      size: [4, 8],
      ms: [380, 560],
    });
  }

  /**
   * A random icon shivers, blows up with the Minesweeper loss explosion and
   * is thrown off its slot: it flies, bounces off the ground and the edges,
   * spins and lands somewhere on the page. The desktop Neko carries it home.
   */
  async function explodingIcon(ctx) {
    const items = await itemsFor(ctx);
    const loose = looseIcon(items, BLAST_REACH);
    if (!loose) return;
    const { item, spot } = loose;
    // The picture loads during the shiver, as production's prepare() decodes it first.
    const strip = ctx.reduced ? null : blastStrip();
    await item.wobble({ ms: 420, angle: 4 });
    const resident = later(ctx.resident());
    if (strip) explode(ctx, centreOf(artOf(item.el).getBoundingClientRect()), strip);
    const rest = await item.toss({ preset: "blast", to: spot });
    if (!rest) {
      item.release();
      return;
    }
    const cat = await resident;
    await carryHome(ctx, cat, item);
  }

  // --- C21 · Clash Royale repair -------------------------------------------------

  const CARD = Object.freeze({ name: "Lava Hound", elixir: 7, width: 72, height: 100 });
  const CARD_ART = "assets/random-events/intro/lava-hound-card.png";
  const ELIXIR_ART = "assets/pixelarticons/potion.svg";
  // The intro's beats for its 4 s budget: claw frames, flight, bounce, a look,
  // and the handoff back into the launcher.
  const CLASH = Object.freeze({
    frameMs: 80,
    flightMs: 480,
    bounceMs: 200,
    lookMs: 120,
    putDownMs: 240,
  });
  // Space above the cat for the carried card.
  const PUT_DOWN_RISE = 22;
  const STYLE_ID = "intro-icons-style";
  // styles/home/portfolio.css's .cr-deck-card at the intro's cameo size
  // (shared/scenes/cameos.css, .spc-cr-card): a grey raised 98 tile.
  const CARD_CSS = `
.intro-icons-card{display:grid;grid-template-rows:auto 64px auto;justify-items:center;box-sizing:border-box;padding:3px;overflow:hidden;color:#222;font:11px/1.1 "Pixelated MS Sans Serif",Arial,sans-serif;background:var(--surface,#c0c0c0);box-shadow:inset -1px -1px #0a0a0a,inset 1px 1px #dfdfdf,inset -2px -2px #808080,inset 2px 2px #fff}
.intro-icons-card-name{font-weight:700;text-align:center;white-space:nowrap;min-height:14px}
.intro-icons-card-media{display:flex;align-items:center;justify-content:center;width:100%;height:64px;filter:drop-shadow(0 0 5px #299f87)}
.intro-icons-card-art{width:42px;height:62px;object-fit:contain}
.intro-icons-card-elixir{display:inline-flex;gap:3px;align-items:center;color:#333;font-size:10px;font-weight:700}
.intro-icons-card-elixir img{width:12px;height:12px;image-rendering:pixelated}`;

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CARD_CSS;
    document.head.append(style);
  }

  function part(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** The Lava Hound as the Clash Royale Stats app shows a card. */
  function buildCard() {
    ensureStyle();
    const card = part("span", "intro-icons-card");
    const media = part("span", "intro-icons-card-media");
    const art = part("img", "intro-icons-card-art");
    art.src = CARD_ART;
    art.alt = "";
    media.append(art);
    const elixir = part("span", "intro-icons-card-elixir", String(CARD.elixir));
    const drop = part("img", "");
    drop.src = ELIXIR_ART;
    drop.alt = "";
    elixir.append(drop);
    card.append(part("span", "intro-icons-card-name", CARD.name), media, elixir);
    return card;
  }

  /**
   * Where the card comes to rest: beside the icon on the side with room,
   * below it, clear of open windows and above the taskbar; null when no
   * such spot exists.
   */
  function cardRest(app, random) {
    const { width, height } = viewport();
    const reach = 78 + random() * 26;
    const fall = 66 + random() * 26;
    const halfW = CARD.width / 2 + 8;
    const halfH = CARD.height / 2 + 8;
    const windows = openWindows().map((win) => win.getBoundingClientRect());
    const preferred = app.x + reach + halfW <= width ? 1 : -1;
    for (const direction of [preferred, -preferred]) {
      const x = clamp(app.x + direction * reach, halfW, width - halfW);
      const y = clamp(app.y + fall, halfH, height - TASKBAR_HEIGHT - halfH);
      const box = { left: x - halfW, right: x + halfW, top: y - halfH, bottom: y + halfH };
      if (!windows.some((win) => overlaps(box, win))) return { x, y, direction };
    }
    return null;
  }

  /** The window stack as geometry, to notice the visitor changing it. */
  const stackSignature = () =>
    openWindows()
      .map((win) => {
        const r = win.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height, window.getComputedStyle(win).zIndex].join(":");
      })
      .join("|");

  /**
   * The intro's clashRoyaleFix with the desktop Neko as the actor, while it is
   * roaming: it rakes the Clash Royale Stats icon twice, a grey Lava Hound
   * card pops out and lands on the desktop, and the cat carries it back on
   * its back and sets it directly into the launcher. It yields
   * to a fight, never starts on a covered icon, and stops when the visitor
   * changes the window stack or sends the cat to bed.
   */
  async function clashRepair(ctx, random = Math.random) {
    const runtime = window.homeEventRuntime;
    const locked = () => Boolean(runtime?.isRandomEventGameplayLockActive?.());
    const icon = document.querySelector('.desktop .desktop-icon[data-app="clash-royale"]');
    if (!icon || locked() || !window.homeNeko.isDesktopNekoRoaming()) return;
    const art = artOf(icon);
    const artBox = art.getBoundingClientRect();
    if (!(artBox.width > 0) || covered(icon)) return;
    const app = centreOf(artBox);
    const stand = scratchSpot(artBox);
    const rest = cardRest(app, random);
    if (!rest) return;
    const stack = stackSignature();
    let bedRequested = false;
    const onClick = (event) => {
      if (event.target?.closest?.('[data-app="neko"]')) bedRequested = true;
    };
    document.addEventListener("click", onClick, true);
    ctx.clean(() => document.removeEventListener("click", onClick, true));
    const broken = () => bedRequested || locked() || covered(icon) || stackSignature() !== stack;
    const guard = (ok = true) => {
      if (broken() || !ok) throw abort();
    };
    const until = broken;

    const cat = await ctx.resident();
    guard(await cat.walkTo(stand.x, stand.y, { until }));
    guard(
      await cat.scratch(stand.claw, {
        cycles: 2,
        target: art,
        frameMs: CLASH.frameMs,
        onStrike: () => !broken(),
      }),
    );

    // The second rake shakes the card loose.
    const items = await itemsFor(ctx);
    const card = items.prop(buildCard(), {
      width: CARD.width,
      height: CARD.height,
      x: app.x,
      y: app.y,
    });
    ctx.fx.tapRing(app, { count: 4, reach: 12 });
    impact(ctx, app);
    const apex = Math.min(40 + random() * 18, Math.max(8, app.y - 30));
    const spin = (random() < 0.5 ? -1 : 1) * (360 + random() * 90);
    const lie = (random() < 0.5 ? -1 : 1) * (8 + random() * 8);
    const fly = (p) => {
      card.place(
        app.x + (rest.x - app.x) * p,
        app.y + (rest.y - app.y) * p * p - 4 * apex * p * (1 - p),
        { rotate: Math.round((spin * p) / 30) * 30 },
      );
      card.el.style.scale = String(Math.min(1, 0.3 + p * 2.4));
    };
    // Posed small at the icon in the same task it was attached, so it never shows full size there.
    fly(0);
    const jump = later(cat.startle({ rise: 12, ms: 200 }));
    await tween(ctx, ctx.reduced ? 0 : CLASH.flightMs, fly);
    await jump;
    card.place(rest.x, rest.y, { rotate: lie });
    ctx.fx.dust(rest.x, rest.y + CARD.height / 2 - 4, { count: 5, reach: [12, 30] });
    await ctx.animate(
      card.el,
      [
        { translate: "0 0" },
        { translate: "0 -9px", offset: 0.4 },
        { translate: "0 0", offset: 0.8 },
        { translate: "0 -3px", offset: 0.9 },
        { translate: "0 0" },
      ],
      CLASH.bounceMs,
      { easing: "steps(6, end)", composite: "add" },
    );
    guard();

    // It looks at what fell out, fetches it and carries it back on its back.
    guard(await cat.awake(CLASH.lookMs));
    guard(await cat.walkTo(rest.x - rest.direction * 6, rest.y + 12, { until }));
    guard(await cat.pickUp(card, { carry: "back" }));
    const carryY = Math.max(stand.y, CARD.height + PUT_DOWN_RISE + 14);
    guard(await cat.walkTo(stand.x, carryY, { until }));

    // Shrink the card into the launcher during the same motion that releases it.
    await Promise.all([
      cat.putDown(card, app.x, app.y, { duration: CLASH.putDownMs }).then(guard),
      ctx.animate(
        card.el,
        [
          { scale: "1", opacity: 1 },
          { scale: "0.1", opacity: 0 },
        ],
        CLASH.putDownMs,
        { easing: "steps(6, end)", fill: "forwards" },
      ),
    ]);
    guard();
    await card.remove();
    ctx.fx.dust(app.x, app.y, {
      count: 4,
      colors: GEM_COLORS,
      angle: [0, Math.PI * 2],
      reach: [10, 16],
      size: [4, 4],
      ms: [200, 200],
    });
  }

  // --- C45 · Icon identity crisis --------------------------------------------------

  // At most three picture changes a second per icon.
  const FLICKER_GAP_MS = [340, 480];
  // The share of changes that show the icon's own picture for a moment (the intro's 0.16).
  const OWN_PICTURE_SHARE = 0.16;
  const CALM_SWAP_MS = 900;
  // Over the desktop icons and under main.window-stack (z-index 2).
  const GLITCH_Z_INDEX = "1";

  /** The intro's broken selection box (startGlitch, .sp-gnd-hoverbox) over an icon. */
  function glitchBox(ctx, icon) {
    const rect = icon.getBoundingClientRect();
    const box = document.createElement("span");
    box.className = "intro-icons-glitch";
    box.setAttribute("aria-hidden", "true");
    Object.assign(box.style, {
      position: "fixed",
      left: `${Math.round(rect.left - 2)}px`,
      top: `${Math.round(rect.top - 2)}px`,
      width: `${Math.round(rect.width + 4)}px`,
      height: `${Math.round(rect.height + 4)}px`,
      outline: "1px dotted #fff",
      background: "rgba(0, 0, 128, 0.35)",
      pointerEvents: "none",
      zIndex: GLITCH_Z_INDEX,
    });
    return ctx.add(box);
  }

  /** Order targets by a walk that always goes to the nearest one next. */
  function nearestFirst(start, targets) {
    const left = [...targets];
    const order = [];
    let at = start;
    while (left.length) {
      left.sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y));
      at = left.shift();
      order.push(at);
    }
    return order;
  }

  /**
   * Two or three random icons lose track of who they are: each flickers
   * through other apps' pictures in place. A visiting cat goes to each and scratches it
   * back into its own picture (the intro's repair), then leaves. Only the
   * picture changes; the label, the app it opens, hover and focus do not.
   */
  async function identityCrisis(ctx) {
    const items = await itemsFor(ctx);
    const rng = items.random();
    const count = ctx.reduced ? 1 : 2 + (rng() < 0.5 ? 1 : 0);
    const icons = items.pickIcons({ count });
    if (!icons.length) return;
    const pictures = [
      ...new Set(
        [...document.querySelectorAll(".desktop .desktop-icon img")].map((img) =>
          img.getAttribute("src"),
        ),
      ),
    ];
    const confused = icons
      .map((icon) => {
        const img = icon.querySelector("img");
        const own = img?.getAttribute("src");
        const others = pictures.filter((src) => src && src !== own);
        return { icon, img, own, others, fixed: false };
      })
      .filter((entry) => entry.img && entry.others.length);
    if (!confused.length) return;
    for (const entry of confused) {
      ctx.clean(() => entry.img.setAttribute("src", entry.own));
    }
    const pick = (list) => list[Math.floor(rng() * list.length) % list.length];
    const show = (entry, src) => {
      if (entry.img.getAttribute("src") !== src) entry.img.setAttribute("src", src);
    };

    const flicker = async (entry) => {
      entry.box = glitchBox(ctx, entry.icon);
      while (!entry.fixed) {
        show(entry, rng() < OWN_PICTURE_SHARE ? entry.own : pick(entry.others));
        entry.box.style.visibility = rng() < 0.28 ? "hidden" : "visible";
        await ctx.wait(rng.between(...FLICKER_GAP_MS));
      }
    };
    if (ctx.reduced) show(confused[0], pick(confused[0].others));
    const flickering = ctx.reduced ? [] : confused.map((entry) => later(flicker(entry)));
    await ctx.wait(ctx.reduced ? CALM_SWAP_MS : 1200);

    const targets = confused.map((entry) => ({
      entry,
      ...centreOf(artOf(entry.icon).getBoundingClientRect()),
    }));
    const first = targets.reduce((a, b) => (a.x + a.y < b.x + b.y ? a : b));
    const visitor = ctx.guest(entryNear(first));
    for (const target of nearestFirst(visitor, targets)) {
      const { entry } = target;
      const art = artOf(entry.icon);
      // A window the visitor opened over it: it settles by itself.
      if (!covered(entry.icon)) {
        const spot = scratchSpot(art.getBoundingClientRect());
        await must(visitor.walkTo(spot.x, spot.y));
        await must(visitor.scratch(spot.claw, { cycles: 1, target: art, frameMs: 85 }));
      }
      entry.fixed = true;
      show(entry, entry.own);
      if (entry.box) {
        // The intro's repairGlitch: the box settles, blinks twice and goes.
        const { box } = entry;
        box.style.visibility = "visible";
        later(
          ctx
            .animate(
              box,
              [{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }, { opacity: 0 }, { opacity: 1 }],
              320,
              {
                easing: "steps(4, end)",
              },
            )
            .then(() => box.remove()),
        );
      }
      ctx.fx.tapRing(centreOf(art.getBoundingClientRect()), { count: 12, reach: 24 });
      await must(visitor.awake(200));
    }
    await Promise.all(flickering);
    await must(visitor.exit(nearEdge(visitor)));
    // The run ends once the visitor's last prints have faded.
    await ctx.settled();
  }

  window.IntroEvents.define("C02", (ctx) => looseApp(ctx), "icons");
  window.IntroEvents.define("C21", (ctx) => clashRepair(ctx), "icons");
  window.IntroEvents.define("C45", (ctx) => identityCrisis(ctx), "icons");
  window.IntroEvents.define("C53", (ctx) => explodingIcon(ctx), "icons");
})();
