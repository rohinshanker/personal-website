// Soot sprite events: C24, C26, C27, C76. The sprites, candies and smoke are
// the site's own soot art, driven by soot-swarm.js as the intro drives them.
(() => {
  const { define, load } = window.IntroEvents;
  const TAU = Math.PI * 2;
  const compact = () => window.innerWidth < 560;
  const runtime = () => window.homeEventRuntime;
  const visible = (win) =>
    Boolean(
      win?.isConnected &&
        !win.classList.contains("is-hidden") &&
        !win.classList.contains("is-closing"),
    );

  async function kitFor(ctx, options) {
    await load("soot-swarm");
    return window.IntroSoot.createSootKit(ctx, options);
  }

  function centreOf(node) {
    const rect = node?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function once(fn) {
    let pending = true;
    return () => {
      if (!pending) return;
      pending = false;
      fn();
    };
  }

  /** Restores inline style properties of a real element when the scene ends. */
  function keepStyle(ctx, el, keys) {
    const before = keys.map((key) => [key, el.style.getPropertyValue(key)]);
    const restore = () => {
      for (const [key, value] of before) {
        if (value) el.style.setProperty(key, value);
        else el.style.removeProperty(key);
      }
    };
    ctx.clean(restore);
    return restore;
  }

  /** A sprite hitting the ground: it flattens, kicks up soot and sheds candy and smoke. */
  function impact(kit, sprite, weight = 1) {
    if (!sprite?.alive) return Promise.resolve();
    sprite.squash();
    const { SOOT_COLORS } = window.IntroSoot;
    kit.dust(sprite.x, sprite.y + sprite.size / 2, {
      count: Math.round(4 + 5 * weight),
      colors: SOOT_COLORS,
      reach: [10, 30],
      size: [2, 4],
    });
    return kit.land(sprite, { candies: Math.round(1 + 2 * weight), puffs: weight > 0.6 ? 2 : 1 });
  }

  /** Fades a sprite where it sits, for the calm forms. */
  async function fadeOut(kit, sprite, ms) {
    if (!sprite?.alive) return;
    await kit.play(sprite.el, [{ opacity: 1 }, { opacity: 0 }], {
      duration: ms,
      easing: "ease-out",
    });
    sprite.remove();
  }

  // --- C26 · Soot in the window ------------------------------------------------

  const OPEN_DELAY_MS = 1000;
  const HAND_APP = "about";

  /** The held launch, or About when the event is started by hand. */
  function launchFor(ctx) {
    const { appId, icon, open } = ctx.detail ?? {};
    if (appId && open) return { icon, open };
    // Closed first, so a preview shows the delayed open.
    if (visible(window.homeWindows.getAppWindow(HAND_APP)))
      window.homeWindows.closeAppWindow(HAND_APP);
    return {
      icon: document.querySelector(`.desktop-icon[data-app="${HAND_APP}"]`),
      open: () => window.homeWindows.setWindowOpen(HAND_APP, true),
    };
  }

  function launchOrigin(icon) {
    const art = icon?.querySelector("img") ?? icon;
    const floor = window.IntroSoot.floorY();
    return centreOf(art) ?? { x: window.innerWidth / 2, y: floor / 2 };
  }

  /** The icon shudders as the soot bursts out of it. */
  function shudder(kit, icon) {
    if (!icon) return;
    kit.play(
      icon,
      [
        { translate: "0 0" },
        { translate: "-3px 1px", offset: 0.2 },
        { translate: "3px -2px", offset: 0.4 },
        { translate: "-2px 0", offset: 0.6 },
        { translate: "1px -1px", offset: 0.8 },
        { translate: "0 0" },
      ],
      { duration: 260, easing: "steps(5, end)" },
    );
  }

  /** Where each sprite comes down: a fan around the icon, kept on the desktop. */
  function fanOut(kit, from, count) {
    const { between, clamp } = window.IntroSoot;
    const area = kit.bounds();
    return Array.from({ length: count }, (_, index) => {
      const angle = TAU * ((index + between(-0.3, 0.3)) / count);
      const reach = between(compact() ? 48 : 64, compact() ? 96 : 130);
      return {
        x: clamp(from.x + Math.cos(angle) * reach, area.left, area.right),
        y: clamp(from.y + Math.abs(Math.sin(angle)) * reach * 0.6 + 18, area.top, area.bottom),
      };
    });
  }

  async function calmLaunch(ctx, kit, from, open) {
    open();
    const sprites = [-1, 1].map((side) =>
      kit.spawn({ x: from.x + side * 30, y: from.y + 18, wanders: false }),
    );
    await ctx.wait(900);
    await Promise.all(sprites.map((sprite) => fadeOut(kit, sprite, 600)));
  }

  define(
    "C26",
    async (ctx) => {
      const launch = launchFor(ctx);
      // A stop, an error or the end of the scene opens the app at once.
      const open = once(launch.open);
      ctx.clean(open);
      const kit = await kitFor(ctx, { sizes: compact() ? [18, 24] : [20, 28], capacity: 5 });
      const from = launchOrigin(launch.icon);
      if (ctx.reduced) return calmLaunch(ctx, kit, from, open);
      const { between } = window.IntroSoot;
      const started = performance.now();
      const flows = [];
      shudder(kit, launch.icon);
      kit.dust(from.x, from.y, { count: 8, angle: [0, TAU], reach: [14, 34] });
      const sprites = fanOut(kit, from, compact() ? 3 : 5).map((spot, index) => {
        const sprite = kit.spawn({
          ...spot,
          from,
          arcMs: between(380, 520) + index * 50,
          apex: between(30, 60),
          wanders: false,
        });
        if (!sprite) return null;
        flows.push(kit.follow(sprite));
        flows.push(sprite.landing.then(() => impact(kit, sprite, 0.6)));
        return sprite;
      });
      await ctx.wait(Math.max(0, OPEN_DELAY_MS - (performance.now() - started)));
      open();
      // They scatter away from the icon and out of sight.
      await Promise.all(
        sprites.map(async (sprite, index) => {
          if (!sprite) return;
          await ctx.wait(index * between(40, 110));
          await sprite.flee(from, { speed: between(420, 560) });
        }),
      );
      await Promise.all(flows);
    },
    "soot",
  );

  // --- C24 · Thank-you crash -----------------------------------------------------

  const NOTE_MS = 4000;

  /** The intro's crash landing: it drops tumbling, hits with dust and a jolt, hops and rests askew. */
  async function crashLand(ctx, kit, win, tilt) {
    const rest = `rotate(${tilt.toFixed(1)}deg)`;
    const rect = win.getBoundingClientRect();
    const drop = rect.bottom + Math.hypot(rect.width, rect.height) + 90;
    win.style.transformOrigin = "50% 100%";
    const start = `translate(${Math.round(-tilt * 8)}px, ${-Math.ceil(drop)}px) rotate(${(-tilt * 3).toFixed(1)}deg)`;
    win.style.transform = start;
    const falling = kit.play(
      win,
      [
        {
          transform: start,
        },
        { transform: `translate(0, 0) ${rest}` },
      ],
      { duration: NOTE_MS * 0.11, easing: "cubic-bezier(0.55, 0, 1, 0.6)" },
    );
    // Shown only once the fall has started, so it never appears at rest first.
    win.style.visibility = "";
    if (!(await falling)) return;
    win.style.transform = rest;
    const box = win.getBoundingClientRect();
    kit.dust(box.left + box.width / 2, box.bottom - 2, {
      count: 14,
      colors: ["#c0c0c0", "#808080", "#ffffff"],
      spread: box.width / 2,
      reach: [18, 52],
    });
    ctx.fx.shake({ amplitude: 6, duration: 240 });
    ctx.fx.flash({ peak: 0.18, duration: 180 });
    await kit.play(
      win,
      [
        { transform: `${rest} scale(1.07, 0.88)` },
        { transform: `translate(0, -13px) ${rest} scale(0.98, 1.03)`, offset: 0.42 },
        { transform: `${rest} scale(1.03, 0.95)`, offset: 0.76 },
        { transform: rest },
      ],
      { duration: NOTE_MS * 0.07, easing: "steps(7, end)" },
    );
  }

  /**
   * The cat scratches the note shut, unless the visitor closes it first.
   * Resolves with the cat and the note's last open box, where the soot spills from.
   */
  async function dismissal(ctx, kit, win, ok, cat) {
    let box = win.getBoundingClientRect();
    const track = kit.onFrame(() => {
      if (visible(win)) box = win.getBoundingClientRect();
    });
    try {
      await ctx.scratchShut(cat, win, { isOpen: () => visible(win), dismiss: () => ok.click() });
      // Only reached open when another verb took the cat: the note still goes.
      if (visible(win)) ok.click();
      return { cat, box };
    } finally {
      track();
    }
  }

  /** The note bursts: smoke, candies, and sprites hopping out in a ring. */
  function burst(ctx, kit, box, flows) {
    const { between, clamp, SOOT_COLORS } = window.IntroSoot;
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const area = kit.bounds();
    ctx.fx.shake({ amplitude: 3, duration: 160 });
    kit.dust(centre.x, centre.y, {
      count: 12,
      colors: SOOT_COLORS,
      angle: [0, TAU],
      reach: [34, 96],
      ms: [320, 520],
    });
    for (let index = 0; index < (compact() ? 3 : 4); index += 1) {
      const size = between(index === 0 ? 70 : 34, index === 0 ? 104 : 70);
      const x = box.left + between(-10, box.width + 10);
      const y = box.top + between(-8, box.height + 10);
      flows.push(
        kit.driftPuff({
          x,
          y,
          toX: x + between(-130, 130),
          toY: y + between(-90, 40),
          size,
          delay: between(0, NOTE_MS * 0.03),
          ms: between(0.5, 0.62) * NOTE_MS,
        }),
      );
    }
    for (let index = 0; index < (compact() ? 6 : 10); index += 1) {
      flows.push(
        kit.dropCandy({
          x: box.left + between(8, Math.max(10, box.width - 16)),
          y: box.top + between(8, Math.max(10, box.height - 12)),
          size: Math.round(between(8, 14)),
          travel: [44, compact() ? 150 : 250],
          spinReach: 820,
          delay: between(0.01, 0.045) * NOTE_MS,
          fallMs: between(0.34, 0.42) * NOTE_MS,
          holdMs: NOTE_MS * 0.06,
          fadeMs: NOTE_MS * 0.09,
        }),
      );
    }
    const count = compact() ? 5 : 8;
    return Array.from({ length: count }, (_, index) => {
      const angle = (TAU * (index + between(-0.3, 0.3))) / count;
      const reach = between(compact() ? 56 : 80, compact() ? 120 : 170);
      return kit.spawn({
        x: clamp(centre.x + Math.cos(angle) * reach, area.left, area.right),
        y: clamp(centre.y + Math.sin(angle) * reach * 0.8, area.top, area.bottom),
        from: centre,
        arcMs: between(0.1, 0.13) * NOTE_MS,
        apex: between(34, 70),
        wanders: false,
      });
    }).filter(Boolean);
  }

  /** Each sprite bolts from `threat`, dropping two candies and a wisp of smoke. */
  async function bolt(ctx, kit, sprite, threat, speed, flows) {
    const { between } = window.IntroSoot;
    const gone = sprite.flee(threat, { speed });
    const startX = sprite.x;
    for (let drop = 0; drop < 2 && sprite.alive; drop += 1) {
      await ctx.wait(between(0.012, 0.035) * NOTE_MS);
      if (!sprite.alive) break;
      flows.push(
        kit.dropCandy({
          x: sprite.x + between(-12, 12),
          y: sprite.y + between(-10, 14),
          size: Math.round(between(6, 11)),
          travel: [36, compact() ? 110 : 176],
          fallMs: between(0.23, 0.27) * NOTE_MS,
          holdMs: NOTE_MS * 0.03,
          fadeMs: NOTE_MS * 0.08,
        }),
      );
      if (drop > 0) continue;
      const direction = sprite.x < startX ? 1 : -1;
      flows.push(
        kit.driftPuff({
          x: sprite.x + direction * between(4, 28),
          y: sprite.y + between(-10, 18),
          toX: sprite.x + direction * between(50, 150),
          toY: sprite.y + between(-40, 30),
          size: between(26, 58),
          ms: between(0.3, 0.38) * NOTE_MS,
        }),
      );
    }
    await gone;
  }

  // The sprite the cat goes after runs at a pace a cat can be seen chasing;
  // the cat hurries, well above its 100 px/s walk, and never quite catches it.
  const PREY_SPEED = 300;
  const HURRY_SPEED = 270;
  const OFFSTAGE_MS = 700;
  const COME_BACK_PX = 90;

  /**
   * The cat chases the sprite nearest to it off the side of the screen it is
   * running for, follows it out, and walks back on.
   */
  async function chaseOff(ctx, kit, cat, prey, flows) {
    const width = window.innerWidth;
    const side = prey.x <= cat.x ? -1 : 1;
    // A threat level with it and on the cat's side sends it straight sideways.
    const fled = bolt(ctx, kit, prey, { x: prey.x - side * 80, y: prey.y }, PREY_SPEED, flows);
    const [outcome] = await Promise.all([
      cat.chase(prey, {
        speed: HURRY_SPEED,
        catchDistance: 0,
        until: () => !prey.alive,
        maxMs: 12000,
      }),
      fled,
    ]);
    if (outcome !== "ended") return;
    const offstage =
      side < 0 ? -window.IntroActor.SPRITE_SIZE : width + window.IntroActor.SPRITE_SIZE;
    if (!(await cat.walkTo(offstage, cat.y, { speed: HURRY_SPEED }))) return;
    await ctx.wait(OFFSTAGE_MS);
    await cat.walkTo(side < 0 ? COME_BACK_PX : width - COME_BACK_PX, cat.y);
  }

  async function calmBurst(ctx, kit, box) {
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const sprites = [-1, 0, 1].map((step) =>
      kit.spawn({ x: centre.x + step * 44, y: centre.y + 10, wanders: false }),
    );
    await ctx.wait(900);
    await Promise.all(sprites.map((sprite) => fadeOut(kit, sprite, 700)));
  }

  define(
    "C24",
    async (ctx) => {
      const win = document.getElementById("rohin-note-window");
      const ok = document.getElementById("rohin-note-ok");
      const note = runtime().randomEventDefinitions.find((item) => item.id === "rohin-os-note");
      if (!win || !ok || !note || visible(win)) return "The thank-you note is already open.";
      const kit = await kitFor(ctx, {
        sizes: compact() ? [18, 26] : [20, 30],
        capacity: compact() ? 5 : 8,
        maxCandies: 48,
        maxPuffs: 24,
      });
      const { between, clamp } = window.IntroSoot;
      keepStyle(ctx, win, ["visibility", "transform", "transform-origin", "opacity"]);
      ctx.clean(() => {
        if (!win.classList.contains("is-closing")) runtime().closeManagedRandomEventWindow(win);
      });
      // The managed opening scales the whole window, including our falling
      // translation. Suppress it before even a cold open can start or measure.
      const restoreAnimation = keepStyle(ctx, win, ["animation-name"]);
      win.style.setProperty("animation-name", "none");
      win.style.visibility = "hidden";
      // Claim the real resident before the first reveal, cancelling any run or
      // sleep verb. Keep it still until dismissal takes over.
      const watcher = ctx.cat();
      watcher.stop();
      watcher.setSprite("awake");
      note.run();
      // A cold production event waits for its stylesheet before it opens.
      for (let attempt = 0; attempt < 100 && !visible(win); attempt += 1) await ctx.wait(50);
      if (!visible(win)) return "The thank-you note could not open.";
      // Cancel its opening class before releasing the override, so normal
      // closing remains available throughout the rest of the event.
      win.classList.remove("is-opening");
      restoreAnimation();
      if (!ctx.reduced)
        await crashLand(ctx, kit, win, (Math.random() < 0.5 ? -1 : 1) * between(4, 7));
      else {
        win.style.opacity = "0";
        win.style.visibility = "";
        await kit.play(win, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
        win.style.opacity = "1";
      }
      const { cat, box } = await dismissal(ctx, kit, win, ok, watcher);
      if (ctx.reduced) return calmBurst(ctx, kit, box);
      const flows = [];
      const sprites = burst(ctx, kit, box, flows);
      for (const sprite of sprites) flows.push(kit.follow(sprite, { gap: [260, 520] }));
      await Promise.all([
        cat.startle({ rise: 14, ms: 260 }),
        ...sprites.map((sprite) => sprite.landing),
      ]);
      await ctx.wait(NOTE_MS * 0.07);
      const threat = centreOf(ok) ?? { x: box.left + box.width / 2, y: box.bottom };
      const speed = clamp(
        (Math.max(window.innerWidth, window.innerHeight) * 0.75) / (NOTE_MS * 0.00026),
        560,
        900,
      );
      const prey = kit.nearest(cat.x, cat.y);
      await Promise.all([
        ...sprites
          .filter((sprite) => sprite !== prey)
          .map((sprite) => bolt(ctx, kit, sprite, threat, speed, flows)),
        prey && chaseOff(ctx, kit, cat, prey, flows),
      ]);
      await Promise.all(flows);
    },
    "soot",
  );

  // --- C27 · Candy trail -----------------------------------------------------------

  /** The row the sprite runs along, just above the taskbar. */
  const laneY = (size) => window.IntroSoot.floorY() - size / 2 - 4;

  /** Tosses a candy up from the sprite's feet; it comes down just behind it. */
  function tossCandy(kit, sprite) {
    const { between } = window.IntroSoot;
    const size = 18;
    const feet = sprite.y + sprite.size / 2;
    kit.driftPuff({
      x: sprite.x - 8,
      y: feet - 6,
      toX: sprite.x - between(24, 44),
      toY: feet - between(14, 26),
      size: Math.round(sprite.size * 0.9),
      ms: between(560, 760),
      easing: "steps(8, end)",
    });
    return kit.placeCandy({
      x: sprite.x - size / 2 - between(10, 24),
      y: sprite.y - 4,
      size,
      floor: feet + 2,
      drop: [2, 6],
      rise: between(14, 26),
      travel: [0, 6],
      fallMs: between(420, 560),
    });
  }

  /** Collect the landed trail, then carry the stack to the real Neko bed. */
  async function collectTrail(ctx, cat, candies) {
    await load("items");
    const items = window.IntroItems(ctx);
    const bed = document.querySelector("[data-neko-icon]");
    if (!bed) return;
    const carried = [];
    for (const candy of candies) {
      if (!candy) continue;
      const speed = ctx.reduced ? 100 : carried.length ? 130 : 200;
      if (!(await cat.walkTo(candy.x, candy.y - 18, { speed }))) return;
      const item = candy.asItem(items);
      if (!(await cat.pickUp(item))) return;
      carried.push(item);
    }
    if (!carried.length) return;
    const home = ctx.home();
    const half = window.IntroActor.SPRITE_SIZE / 2;
    const x = Math.max(half, Math.min(window.innerWidth - half, home.x));
    const y = Math.max(half, Math.min(window.IntroSoot.floorY() - half, home.y - 32));
    if (!(await cat.walkTo(x, y, { speed: ctx.reduced ? 100 : 130 }))) return;
    // Replace the last delivery only once this one actually reaches the bed.
    for (const old of document.querySelectorAll(".intro-soot-kept")) old.remove();
    for (const [index, item] of carried.entries()) {
      const home = ctx.home();
      const at = {
        x: Math.max(
          12,
          Math.min(window.innerWidth - 12, home.x + (index - (carried.length - 1) / 2) * 20),
        ),
        y: Math.max(12, Math.min(window.IntroSoot.floorY() - 12, home.y + 22)),
      };
      if (!(await cat.putDown(item, at.x, at.y))) return;
      const kept = item.el.cloneNode(true);
      kept.className = "intro-soot-kept";
      items.prop(kept, { width: item.width, height: item.height, ...at, persist: true });
      // The real bed art is already positioned. Relative decorations follow
      // its layout and icon movement without timers or resize subscriptions.
      const rect = bed.getBoundingClientRect();
      Object.assign(kept.style, {
        position: "absolute",
        left: `calc(50% + ${at.x - rect.left - rect.width / 2}px)`,
        top: `calc(50% + ${at.y - rect.top - rect.height / 2}px)`,
        translate: "-50% -50%",
      });
      bed.append(kept);
      await item.remove();
    }
  }

  async function calmTrail(ctx, kit) {
    const sprite = kit.spawn({ x: window.innerWidth / 2, y: laneY(24), wanders: false });
    const candies = [];
    for (const offset of [-90, -60, -30]) {
      candies.push(
        await kit.placeCandy({
          x: sprite.x + offset,
          y: sprite.y,
          size: 18,
          floor: sprite.y + sprite.size / 2 + 2,
          drop: [2, 4],
          travel: [0, 4],
          fallMs: 160,
        }),
      );
    }
    await ctx.wait(800);
    await fadeOut(kit, sprite, 600);
    await collectTrail(ctx, await ctx.resident(), candies);
  }

  define(
    "C27",
    async (ctx) => {
      const kit = await kitFor(ctx, { sizes: [24, 28], capacity: 1 });
      if (ctx.reduced) return calmTrail(ctx, kit);
      const size = 26;
      const sprite = kit.spawn({ x: -30, y: laneY(size), wanders: false });
      if (!sprite) return;
      const catReady = ctx.resident();
      catReady.catch(() => {});
      const candies = [];
      const count = compact() ? 4 : 5;
      const speed = compact() ? 110 : 200;
      const running = sprite.scurryTo(window.innerWidth + 40, laneY(sprite.size), { speed });
      const interval = (window.innerWidth / speed / count) * 1000;
      for (let index = 0; index < count; index += 1) {
        await ctx.wait(interval);
        candies.push(tossCandy(kit, sprite));
      }
      await running;
      sprite.remove();
      await collectTrail(ctx, await catReady, await Promise.all(candies));
    },
    "soot",
  );

  // --- C76 · Soot flees the cursor ---------------------------------------------------

  const LINGER_MS = 30000;
  const NOTICE_PX = 110;
  const CORNERED_PX = 36;
  const TAP_MS = 700;

  /** The strip above the taskbar the sprites live on. */
  function lawn() {
    const floor = window.IntroSoot.floorY();
    return {
      left: 22,
      right: window.innerWidth - 22,
      top: Math.max(26, floor - (compact() ? 200 : 250)),
      bottom: floor - 16,
    };
  }

  /** The visitor's pointer, as seen from the page; a tap counts for a moment. */
  function trackPointer(ctx) {
    const pointer = { at: null };
    const record = (event) => {
      pointer.at = {
        x: event.clientX,
        y: event.clientY,
        until:
          event.pointerType === "touch" ? performance.now() + TAP_MS : Number.POSITIVE_INFINITY,
      };
    };
    const forget = () => {
      pointer.at = null;
    };
    const options = { passive: true, capture: true };
    window.addEventListener("pointermove", record, options);
    window.addEventListener("pointerdown", record, options);
    document.documentElement.addEventListener("pointerleave", forget);
    ctx.clean(() => {
      window.removeEventListener("pointermove", record, options);
      window.removeEventListener("pointerdown", record, options);
      document.documentElement.removeEventListener("pointerleave", forget);
    });
    return () => (pointer.at && performance.now() < pointer.at.until ? pointer.at : null);
  }

  /**
   * A sprite the pointer comes near dashes away with a puff of smoke; one pushed
   * off a side edge leaves, one with nowhere to go squashes flat and pops.
   */
  function react(kit, sprite, point) {
    const { between, clamp } = window.IntroSoot;
    let dx = sprite.x - point.x;
    let dy = sprite.y - point.y;
    const distance = Math.hypot(dx, dy) || 1;
    dx /= distance;
    dy /= distance;
    // Shorter on a phone, so a narrow screen is not crossed in one dash.
    const reach = compact() ? between(70, 100) : between(110, 160);
    const aimX = sprite.x + dx * reach;
    const heading = { x: -dx, y: -dy };
    kit.driftPuff({
      x: sprite.x + heading.x * sprite.size * 0.4,
      y: sprite.y + heading.y * sprite.size * 0.4,
      toX: sprite.x + heading.x * between(30, 60),
      toY: sprite.y - between(10, 24),
      size: Math.round(sprite.size * 1.2),
      ms: between(560, 760),
      easing: "steps(8, end)",
    });
    if (aimX < 0 || aimX > window.innerWidth) return sprite.flee(point);
    const area = lawn();
    const x = clamp(aimX, area.left, area.right);
    const y = clamp(sprite.y + dy * reach, area.top, area.bottom);
    if (Math.hypot(x - sprite.x, y - sprite.y) < CORNERED_PX) return sprite.pop();
    return sprite.scurryTo(x, y, { speed: 520 });
  }

  /** Sprites fall out of the sky onto the lawn, each landing with an impact. */
  function rain(kit, count, flows) {
    const { between } = window.IntroSoot;
    const area = lawn();
    return Array.from({ length: count }, (_, index) => {
      const x = area.left + ((index + between(0.2, 0.8)) / count) * (area.right - area.left);
      const y = between(area.top + 30, area.bottom);
      const sprite = kit.spawn({
        x,
        y,
        from: { x: x + between(-70, 70), y: -34 },
        arcMs: 380 + y * 0.45 + index * 120,
        apex: 0,
        fall: true,
        area: lawn,
      });
      if (!sprite) return null;
      flows.push(kit.follow(sprite));
      flows.push(sprite.landing.then(() => impact(kit, sprite, 1)));
      return sprite;
    }).filter(Boolean);
  }

  // The cat stalks to this distance before the soot near it bolts; it then
  // pounces after the one it was stalking for a moment, staying on screen.
  // On its last run everything still there takes fright.
  const STALK_PX = 86;
  const STALK_MS = 3000;
  const STALK_SPEED = 200;
  const SCATTER_PX = 260;
  const POUNCE_SPEED = 270;
  const POUNCE_MS = 900;
  const RUNS = 2;

  /** Bolts sideways, away from the cat, with a puff where it set off. */
  function scatter(kit, sprite, cat) {
    const { between } = window.IntroSoot;
    const away = sprite.x < cat.x ? -1 : 1;
    kit.driftPuff({
      x: sprite.x - away * sprite.size * 0.4,
      y: sprite.y,
      toX: sprite.x - away * between(30, 60),
      toY: sprite.y - between(10, 24),
      size: Math.round(sprite.size * 1.2),
      ms: between(560, 760),
      easing: "steps(8, end)",
    });
    return sprite.flee({ x: sprite.x - away * 80, y: sprite.y }, { speed: between(380, 480) });
  }

  /** After the linger time the resident cat chases the stragglers off the screen. */
  async function runOff(ctx, kit, sprites) {
    const staying = () => sprites.filter((sprite) => sprite.alive && sprite.mode !== "flee");
    if (!staying().length) return;
    const cat = await ctx.resident();
    const floor = window.IntroSoot.floorY();
    const half = window.IntroActor.SPRITE_SIZE / 2;
    const onScreen = {
      left: half,
      right: window.innerWidth - half,
      top: half,
      bottom: floor - half,
    };
    const flights = [];
    for (let run = 1; run <= RUNS && staying().length; run += 1) {
      const prey = kit.nearest(cat.x, cat.y, (sprite) => staying().includes(sprite));
      const stalked = await cat.chase(prey, {
        speed: STALK_SPEED,
        catchDistance: STALK_PX,
        maxMs: STALK_MS,
        until: () => !staying().includes(prey),
        bounds: onScreen,
      });
      if (stalked === "interrupted") break;
      const near = staying().filter(
        (sprite) =>
          run === RUNS ||
          sprite === prey ||
          Math.hypot(sprite.x - cat.x, sprite.y - cat.y) < SCATTER_PX,
      );
      for (const sprite of near) flights.push(scatter(kit, sprite, cat));
      const pounced = await cat.chase(prey, {
        speed: POUNCE_SPEED,
        catchDistance: 0,
        maxMs: POUNCE_MS,
        until: () => !prey.alive,
        bounds: onScreen,
      });
      if (pounced === "interrupted") break;
    }
    // Any left when the cat was taken from the chase run off by themselves.
    for (const sprite of staying()) flights.push(sprite.flee(cat));
    await Promise.all(flights);
  }

  async function calmLawn(ctx, kit, count) {
    const { between } = window.IntroSoot;
    const area = lawn();
    const sprites = Array.from({ length: count }, (_, index) =>
      kit.spawn({
        x: area.left + ((index + 0.5) / count) * (area.right - area.left),
        y: between(area.top + 30, area.bottom),
        wanders: false,
      }),
    );
    await ctx.wait(6000);
    await Promise.all(sprites.map((sprite) => fadeOut(kit, sprite, 800)));
  }

  define(
    "C76",
    async (ctx) => {
      const count = compact() ? 5 : 7;
      const kit = await kitFor(ctx, { sizes: compact() ? [18, 26] : [22, 32], capacity: count });
      if (ctx.reduced) return calmLawn(ctx, kit, count);
      const pointer = trackPointer(ctx);
      const flows = [];
      const sprites = rain(kit, count, flows);
      const busy = new Set();
      const watch = kit.onFrame(() => {
        const point = pointer();
        if (!point) return;
        for (const sprite of sprites) {
          if (!sprite.alive || busy.has(sprite) || sprite.mode === "arc" || sprite.mode === "flee")
            continue;
          if (Math.hypot(sprite.x - point.x, sprite.y - point.y) > NOTICE_PX) continue;
          busy.add(sprite);
          Promise.resolve(react(kit, sprite, point)).then(() => busy.delete(sprite));
        }
      });
      ctx.clean(watch);
      const everyoneGone = Promise.all(sprites.map((sprite) => sprite.gone));
      await Promise.race([everyoneGone, ctx.wait(LINGER_MS)]);
      watch();
      await runOff(ctx, kit, sprites);
      await Promise.all(flows);
    },
    "soot",
  );
})();
