// Taskbar runs, the toy, the chase and the sign crew: C16, C17, C19, C20 and
// C50, ported beat for beat from the startup animation's cameos
// (shared/scenes/cameos.js: infinityBladeRun, gemPickup, dstCarry;
// shared/scenes/cameos-chase.js: evilEye, locustChase) and Draft C's crew
// (draft-c.js: carryWord). Cats, carrying and effects are the intro event kit
// (README.md); props and real icons are the items library (README-items.md).
(() => {
  /** The production Neko's walking speed, px/s. */
  const WALK = 100;
  /** A Neko's feet are this far below the centre its position names. */
  const CAT_FEET = 16;
  /** items.bounds().ground sits this far above the taskbar's top edge. */
  const GROUND_INSET = 4;
  /** How far off screen a cat starts and ends a run, px. */
  const EDGE = 36;
  const COMPACT_WIDTH = 640;
  const FADE_MS = 300;
  const STYLE_ID = "intro-runs-style";
  const CHROME_COLORS = Object.freeze(["#ffffff", "#c0c0c0", "#808080"]);

  // The intro's looks, ported from its cameos.css and cameos-chase.css. One
  // element, kept after the run: the gems by the bed need it until reload.
  const STYLES = `
.intro-runs-blade {
  object-fit: contain;
  filter: drop-shadow(0 0 3px rgba(255, 224, 137, 0.5)) drop-shadow(0 3px 0 rgba(0, 0, 0, 0.35));
}
.intro-runs-gem { display: block; }
.intro-runs-gem img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: var(--intro-runs-tint) drop-shadow(0 0 2px var(--intro-runs-glow));
}
.intro-runs-gem[data-armory-color="ruby"] {
  --intro-runs-tint: sepia(1) saturate(9) hue-rotate(-50deg) brightness(1.15);
  --intro-runs-glow: rgba(255, 83, 99, 0.9);
}
.intro-runs-gem[data-armory-color="sapphire"] {
  --intro-runs-tint: sepia(1) saturate(9) hue-rotate(175deg) brightness(1.3);
  --intro-runs-glow: rgba(78, 177, 255, 0.9);
}
.intro-runs-gem[data-armory-color="jade"] {
  --intro-runs-tint: sepia(1) saturate(9) hue-rotate(80deg) brightness(1.15);
  --intro-runs-glow: rgba(78, 235, 151, 0.9);
}
.intro-runs-gem[data-armory-color="amber"] {
  --intro-runs-tint: sepia(1) saturate(9) hue-rotate(5deg) brightness(1.25);
  --intro-runs-glow: rgba(255, 189, 65, 0.9);
}
.intro-runs-gem[data-armory-color="violet"] {
  --intro-runs-tint: sepia(1) saturate(9) hue-rotate(230deg) brightness(1.2);
  --intro-runs-glow: rgba(190, 102, 255, 0.9);
}
.intro-runs-gem.is-resting img { animation: intro-runs-glint 900ms steps(2, end) infinite alternate; }
@keyframes intro-runs-glint { from { opacity: 1; } to { opacity: 0.78; } }
.intro-runs-gem-pile .intro-runs-gem { position: absolute; width: 16px; height: 16px; }
.intro-runs-dst-token {
  display: flex;
  gap: 6px;
  align-items: center;
  box-sizing: border-box;
  padding: 4px 6px;
  color: #f9e4b8;
  font: bold 14px Georgia, "Times New Roman", serif;
  background: #4a3522;
  border: 2px solid #1a120c;
  box-shadow: inset 1px 1px 0 #8b6b42, inset -1px -1px 0 #160f0a;
}
.intro-runs-dst-token img { display: block; width: 34px; height: 34px; object-fit: contain; }
.intro-runs-locust { filter: drop-shadow(0 4px 0 rgba(0, 0, 0, 0.5)); }
.intro-runs-locust img { display: block; width: 100%; height: 100%; }
.intro-runs-locust.is-facing-right img { scale: -1 1; }
.intro-runs-locust-meter {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  width: 100%;
  height: 4px;
  background: #9d1b17;
  box-shadow: 0 0 0 1px #140403;
}
.intro-runs-lancer img {
  display: block;
  width: 100%;
  height: 100%;
  filter: drop-shadow(0 2px 0 rgba(0, 0, 0, 0.4));
  scale: -1 1;
}
.intro-runs-muzzle {
  position: absolute;
  left: -6px;
  width: 4px;
  height: 4px;
  margin-top: -2px;
  background: #fff;
  box-shadow: -4px 0 0 #fff7b8, 4px 0 0 #fff7b8, 0 -4px 0 #fff7b8, 0 4px 0 #fff7b8,
    -8px 0 0 #ffd24a, -4px -4px 0 #ffd24a, -4px 4px 0 #ffd24a, 0 -8px 0 #ff9b2f,
    0 8px 0 #ff9b2f, -12px 0 0 #ff9b2f, -8px -4px 0 #ff9b2f, -8px 4px 0 #ff9b2f;
  opacity: 0;
}
.intro-runs-bullet { position: fixed; left: 0; top: 0; z-index: 9999; pointer-events: none; }
.intro-runs-bullet span {
  position: absolute;
  width: 6px;
  height: 6px;
  box-shadow: 1px 1px 0 rgba(0, 0, 0, 0.45);
}
.intro-runs-smoke {
  position: fixed;
  z-index: 9999;
  pointer-events: none;
  background: rgba(214, 214, 214, 0.85);
  border-radius: 50%;
}
.intro-runs-letter {
  color: #fff;
  font-weight: bold;
  font-family: "Pixelated MS Sans Serif", Arial, sans-serif;
  line-height: 1.1;
  text-align: center;
  white-space: nowrap;
  -webkit-font-smoothing: none;
  text-shadow: 3px 3px 0 #000080, 0 0 28px rgba(255, 200, 120, 0.55);
}
@media (prefers-reduced-motion: reduce) {
  .intro-runs-gem.is-resting img { animation: none; }
}`;

  // --- Shared -----------------------------------------------------------------

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const easeOut = (t) => 1 - (1 - t) ** 3;
  const easeIn = (t) => t * t;
  /** Rounds a height to whole 2-px steps, so it moves like the sprites around it. */
  const stepped = (value) => Math.round(value / 2) * 2;
  const centreOf = (el) => {
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };
  const abortError = () => Object.assign(new Error("The cat was taken"), { name: "AbortError" });
  const claws = () => window.IntroActor.CLAW;

  /**
   * Marks a flow that runs beside the main one and is awaited later: when the
   * scene ends first, its rejection is already handled.
   */
  function aside(promise) {
    promise.catch(() => {});
    return promise;
  }

  /** A verb that resolves false lost its cat: end the run as the scene would. */
  async function must(verb) {
    if (!(await verb)) throw abortError();
  }

  function addStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLES;
    document.head.append(style);
  }

  async function loadItems(ctx) {
    await window.IntroEvents.load("items");
    addStyles();
    return window.IntroItems(ctx);
  }

  /** `ms` of `step(p)`, p eased from 0 to 1, on the scene's frame clock. */
  function tween(ctx, ms, step, ease = (t) => t) {
    let elapsed = 0;
    return ctx.frames((delta) => {
      elapsed += delta;
      const p = ms > 0 ? Math.min(1, elapsed / ms) : 1;
      step(ease(p));
      return p >= 1 ? true : undefined;
    });
  }

  /** Where a cat stands with its feet on the taskbar's top edge. */
  const laneY = (items) => items.bounds().ground + GROUND_INSET - CAT_FEET;
  const compact = () => window.innerWidth < COMPACT_WIDTH;

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function art(src) {
    const image = node("img");
    image.src = src;
    image.alt = "";
    image.draggable = false;
    return image;
  }

  /** Fades elements in (`to` 1) or out (`to` 0) and leaves them at that opacity. */
  function fade(ctx, elements, to, ms = FADE_MS) {
    return Promise.all(
      elements.map((el) => {
        el.style.opacity = String(to);
        return ctx.animate(el, [{ opacity: 1 - to }, { opacity: to }], ms);
      }),
    );
  }

  // --- C16 · Infinity Blade run ----------------------------------------------

  const BLADE_ART = "assets/random-events/ib-assets/infinity-blade.webp";
  const GEM_ART = Object.freeze([
    "assets/random-events/ib-assets/ib-gem-square.webp",
    "assets/random-events/ib-assets/ib-gem-circle.webp",
    "assets/random-events/ib-assets/ib-gem-triangle.webp",
  ]);
  /** Three of the intro's colours and two more of the armory's. */
  const GEM_COLORS = Object.freeze(["ruby", "sapphire", "jade", "amber", "violet"]);
  const GEM_COUNT = Object.freeze({ min: 4, max: 7 });
  /** The pile on the cat's back and by the bed, and its 16 px gems, bottom row middle out. */
  const PILE = Object.freeze({ width: 46, height: 26 });
  const PILE_GEM = 16;
  const PILE_SLOTS = Object.freeze([
    [10, 10],
    [20, 10],
    [0, 10],
    [30, 10],
    [15, 1],
    [5, 1],
    [25, 1],
  ]);
  /** Where the delivered pile rests from the bed's centre: in the basket's corner. */
  const PILE_BY_BED = Object.freeze({ x: 24, y: 18 });
  const SCOOP_MS = 220;
  const SCOOP_RISE = 16;
  const SCOOP_HOLD_MS = 160;

  /** 4 to 7 drops, spread along the run with random spacing, colour and cut. */
  function planGems(rng, width) {
    const count = GEM_COUNT.min + Math.floor(rng() * (GEM_COUNT.max - GEM_COUNT.min + 1));
    const left = width * 0.12;
    const share = (width * 0.76) / count;
    return Array.from({ length: count }, (_, index) => ({
      x: left + share * (index + rng.between(0.2, 0.8)),
      color: GEM_COLORS[Math.floor(rng() * GEM_COLORS.length)],
      src: GEM_ART[Math.floor(rng() * GEM_ART.length)],
      throwBack: rng.between(34, 58),
    }));
  }

  function gemNode(drop) {
    const gem = node("span", "intro-runs-gem");
    gem.dataset.armoryColor = drop.color;
    gem.append(art(drop.src));
    return gem;
  }

  const pileNode = () => node("span", "intro-runs-gem-pile");

  /** The blade carried by one cat but seated between two: its pose, shifted by `dx`. */
  function seated(item, dx, backHeight) {
    return {
      el: item.el,
      width: item.width,
      height: item.height,
      backHeight,
      carry: null,
      get x() {
        return item.x - dx;
      },
      get y() {
        return item.y;
      },
      place: (x, y, options) => item.place(x + dx, y, options),
    };
  }

  /** One gem shakes loose off the blade's tail: a small hop, a rock and a skid. */
  async function dropGem(ctx, items, drop, from, size) {
    const gem = items.prop(gemNode(drop), { width: size, height: size, x: from.x, y: from.y });
    if (ctx.reduced) gem.el.style.opacity = "0";
    const rest = await gem.toss({
      preset: "drop",
      near: drop.x - drop.throwBack,
      away: { x: from.x + 40, y: from.y },
    });
    if (!rest) {
      await gem.remove();
      return null;
    }
    gem.el.classList.add("is-resting");
    return { item: gem, drop };
  }

  /**
   * The intro's crew lugs the Infinity Blade along the taskbar, the middle cat
   * carrying it on its back (two cats on a phone, the blade seated between
   * them), and the gems shake loose behind it. Resolves with the gems that landed.
   */
  async function bladeRun(ctx, items, plan) {
    const width = window.innerWidth;
    const bladeWidth = compact() ? 168 : 240;
    const bladeHeight = bladeWidth / 4;
    const spacing = Math.round(bladeWidth * 0.34);
    const slots = compact() ? [-0.5, 0.5] : [-1, 0, 1];
    const y = laneY(items);
    const startX = -EDGE - bladeWidth / 2 - spacing;
    const endX = width + EDGE + bladeWidth / 2 + spacing;
    const gemSize = compact() ? 18 : 22;
    const cats = slots.map((slot) =>
      ctx.guest({ x: startX + slot * spacing, y }, { speed: WALK * 2.5, footprints: false }),
    );
    const carrier = cats[Math.floor((cats.length - 1) / 2)];
    const seat = cats.length % 2 ? 0 : spacing / 2;
    const blade = items.prop(BLADE_ART, {
      width: bladeWidth,
      height: bladeHeight,
      x: carrier.x + seat,
      y,
    });
    blade.el.classList.add("intro-runs-blade");
    await carrier.pickUp(seated(blade, seat, bladeHeight * 0.66), { carry: "back", hop: false });

    const gems = [];
    let next = 0;
    let running = true;
    const tail = () => blade.x - bladeWidth * 0.3;
    const drops = ctx.frames(() => {
      while (next < plan.length && tail() >= plan[next].x) {
        gems.push(aside(dropGem(ctx, items, plan[next], { x: tail(), y: blade.y }, gemSize)));
        next += 1;
      }
      return next >= plan.length || !running ? true : undefined;
    });
    await Promise.all(cats.map((cat, index) => must(cat.walkTo(endX + slots[index] * spacing, y))));
    running = false;
    await drops;
    for (const cat of cats) cat.remove();
    await blade.remove();
    return (await Promise.all(gems)).filter(Boolean);
  }

  /** Calm form: no crew, the gems fade in where they would have landed. */
  async function calmGems(ctx, items, plan) {
    const size = compact() ? 18 : 22;
    const ground = items.bounds().ground;
    const gems = [];
    for (const drop of plan) {
      const gem = await dropGem(ctx, items, drop, { x: drop.x, y: ground - size / 2 }, size);
      if (gem) gems.push(gem);
    }
    return gems;
  }

  /** The gem hops off the ground into its place in the pile on the cat's back. */
  async function scoop(ctx, cat, gem, pile, index, side) {
    cat.setSprite(claws()[side][0]);
    const [slotX, slotY] = PILE_SLOTS[index];
    const target = () => ({
      x: pile.x - PILE.width / 2 + slotX + PILE_GEM / 2,
      y: pile.y - PILE.height / 2 + slotY + PILE_GEM / 2,
    });
    const from = { x: gem.item.x, y: gem.item.y };
    if (!ctx.reduced) {
      await tween(ctx, SCOOP_MS, (p) => {
        const q = Math.ceil(p * 5) / 5;
        const to = target();
        gem.item.place(
          from.x + (to.x - from.x) * q,
          from.y + (to.y - from.y) * q - 4 * SCOOP_RISE * q * (1 - q),
        );
      });
    }
    ctx.fx.tapRing(target(), { count: 4, reach: 11 });
    await gem.item.remove();
    const kept = gemNode(gem.drop);
    kept.style.left = `${slotX}px`;
    kept.style.top = `${slotY}px`;
    pile.el.append(kept);
    cat.setSprite(claws()[side][1]);
    await ctx.wait(SCOOP_HOLD_MS);
    cat.setSprite("awake");
  }

  /** Every gem onto the cat's back, sweeping from the far end toward the bed. */
  async function collectGems(ctx, items, cat, gems) {
    const home = ctx.home();
    const middle = gems.reduce((sum, gem) => sum + gem.item.x, 0) / gems.length;
    const toward = home.x < middle ? -1 : 1;
    const side = toward < 0 ? "left" : "right";
    const order = [...gems].sort((a, b) => (a.item.x - b.item.x) * toward);
    const y = laneY(items);
    const pile = items.prop(pileNode(), { ...PILE, x: cat.x, y: cat.y });
    await cat.pickUp(pile, { carry: "back", hop: false });
    for (const [index, gem] of order.entries()) {
      await must(cat.walkTo(gem.item.x - toward * (gem.item.width / 2 + 14), y));
      await scoop(ctx, cat, gem, pile, index, side);
    }
    return pile;
  }

  /**
   * The pile set down in the bed stays until reload, under the windows and out
   * of every click. One pile at most: a new delivery takes the last one's place.
   */
  async function keepPile(items, pile, spot) {
    for (const old of document.querySelectorAll(".intro-runs-gem-pile.is-kept")) old.remove();
    const kept = pileNode();
    kept.classList.add("is-kept");
    kept.append(...pile.el.children);
    items.prop(kept, { ...PILE, x: spot.x, y: spot.y, persist: true });
    await pile.remove();
  }

  async function deliverPile(ctx, items, cat, pile) {
    const home = ctx.home();
    const spot = { x: home.x + PILE_BY_BED.x, y: home.y + PILE_BY_BED.y };
    await must(cat.walkTo(spot.x + PILE.width / 2 + 18, spot.y + 4));
    await must(cat.putDown(pile, spot.x, spot.y));
    await keepPile(items, pile, spot);
  }

  async function infinityBladeRun(ctx) {
    const items = await loadItems(ctx);
    const plan = planGems(items.random(ctx.detail?.seed), window.innerWidth);
    // Owner, 2026-12-11: the cat ends asleep in its bed whatever it was doing.
    ctx.endInBed();
    const gems = ctx.reduced ? await calmGems(ctx, items, plan) : await bladeRun(ctx, items, plan);
    const cat = await ctx.resident();
    cat.speed = WALK * 1.7;
    if (gems.length) await deliverPile(ctx, items, cat, await collectGems(ctx, items, cat, gems));
    const home = ctx.home();
    await must(cat.walkTo(home.x, home.y));
    await cat.yawn();
  }

  // --- C17 · Supply run --------------------------------------------------------

  /**
   * The intro's Don't Starve tokens, adding up to its campfire recipe (two logs,
   * three grass). Two cats set off together, a third a little after, a fourth
   * a bit after that (owner, 2026-12-11). `lag` puts the second just behind the first.
   */
  const SUPPLY = Object.freeze([
    { src: "assets/random-events/dst-log.webp", count: 1, delay: 0, lag: 0 },
    { src: "assets/random-events/dst-grass.webp", count: 2, delay: 0, lag: 80 },
    { src: "assets/random-events/dst-log.webp", count: 1, delay: 2600, lag: 0 },
    { src: "assets/random-events/dst-grass.webp", count: 1, delay: 5200, lag: 0 },
  ]);
  const TOKEN = Object.freeze({ width: 74, height: 46 });
  const CALM_HOLD_MS = 2600;

  function tokenNode({ src, count }) {
    const token = node("span", "intro-runs-dst-token");
    token.append(art(src), node("span", null, `${count}x`));
    return token;
  }

  /** One cat runs right to left along the taskbar with a token on its back. */
  async function carrySupply(ctx, items, entry, index) {
    await ctx.wait(entry.delay);
    const y = laneY(items);
    const width = window.innerWidth;
    const startX = ctx.reduced ? width * (0.2 + 0.2 * index) : width + EDGE + entry.lag;
    const cat = ctx.guest({ x: startX, y }, { speed: WALK * 1.7, footprints: false });
    const token = items.prop(tokenNode(entry), { ...TOKEN, x: startX, y: y - TOKEN.height });
    await cat.pickUp(token, { carry: "back", hop: false });
    if (ctx.reduced) {
      await fade(ctx, [cat.el, token.el], 1);
      await ctx.wait(CALM_HOLD_MS);
      await fade(ctx, [token.el], 0);
      await cat.fadeOut();
    } else {
      await must(cat.walkTo(-EDGE - TOKEN.width, y));
      cat.remove();
    }
    await token.remove();
  }

  async function supplyRun(ctx) {
    const items = await loadItems(ctx);
    await Promise.all(SUPPLY.map((entry, index) => carrySupply(ctx, items, entry, index)));
    await ctx.settled();
  }

  // --- C19 · Evil eye toy ------------------------------------------------------

  const NAZAR_ART = "assets/random-events/nazar.png";
  /** The intro's eye turns in steps of this many degrees as it rolls. */
  const ROLL_STEP = 15;
  // Opaque radius of the 298 × 299 nazar.png, within 0.4 CSS px at either size
  // over every 15° roll step. Its transparent border must not hold it aloft.
  const EYE_RADIUS = 0.474;
  /** The intro's beat for this gag: its 6.25 s budget over 100. */
  const BEAT = 62.5;
  /** The play's dashes and pounces hurry, within these speeds (px/s). */
  const DASH = Object.freeze({ min: WALK, max: 260 });

  /**
   * The intro's evil-eye geometry, written for an eye that comes in from the
   * right; `mirror` flips it when the cat is on the left half, so the eye
   * rolls in on the cat's side and the cat has a short walk to it.
   */
  function eyeField(items, catX, rng) {
    const width = window.innerWidth;
    const small = compact();
    const barTop = items.bounds().ground + GROUND_INSET;
    const size = small ? 34 : 42;
    const y = barTop - size * EYE_RADIUS;
    const zone = small ? { left: 44, right: width - 44 } : { left: width * 0.6, right: width - 58 };
    const span = zone.right - zone.left;
    const stops = [
      { x: zone.left + span * rng.between(0.72, 0.84), y },
      { x: zone.left + span * rng.between(0.06, 0.18), y },
      { x: zone.left + span * rng.between(0.46, 0.58), y },
    ];
    const flip = catX < width / 2;
    const opposite = window.IntroActor.OPPOSITE;
    return {
      size,
      reach: size / 2 + 15,
      leap: small ? 54 : 84,
      rise: small ? 22 : 30,
      offX: width + EDGE + size,
      stops,
      exitY: y,
      mirror: (x) => (flip ? width - x : x),
      side: (name) => (flip ? opposite[name] : name),
    };
  }

  /** The nazar as a prop that turns as far as it rolls. */
  function createEye(items, field) {
    const item = items.prop(NAZAR_ART, {
      width: field.size,
      x: field.mirror(field.offX),
      y: field.stops[0].y,
    });
    let turn = 0;
    let base = { x: item.x, y: item.y };
    const show = (degrees, lift = 0) => {
      item.place(base.x, base.y - lift, {
        rotate: Math.round(degrees / ROLL_STEP) * ROLL_STEP,
      });
    };
    return {
      item,
      get x() {
        return base.x;
      },
      get y() {
        return base.y;
      },
      roll(x, y, lift = 0) {
        turn += ((x - base.x) / (field.size / 2)) * (180 / Math.PI);
        base = { x, y };
        show(turn, lift);
      },
      rock: (p) => show(turn + 20 * (1 - p) * Math.sin(p * Math.PI * 3)),
      bump: (lift) => show(turn, lift),
    };
  }

  /** The eye slides to `to` (intro coordinates), losing speed, then rocks to a stop. */
  async function slideEye(ctx, eye, field, to, ms) {
    const from = { x: eye.x, y: eye.y };
    const x = field.mirror(to.x);
    await tween(
      ctx,
      ms,
      (p) => eye.roll(from.x + (x - from.x) * p, from.y + (to.y - from.y) * p),
      easeOut,
    );
    await tween(ctx, 4 * BEAT, (p) => eye.rock(p));
  }

  /** The eye leaves by the edge it came in at, in two shrinking skips. */
  async function skipOff(ctx, eye, field) {
    const from = { x: eye.x, y: eye.y };
    const x = field.mirror(field.offX);
    await tween(ctx, 10 * BEAT, (p) => {
      const skip = Math.abs(Math.sin(p * Math.PI * 2)) * (p < 0.5 ? 18 : 10);
      eye.roll(from.x + (x - from.x) * p, from.y + (field.exitY - from.y) * p, stepped(skip));
    });
    await eye.item.remove();
  }

  /** A swat at the eye, which is on `side` of the cat; resolves as the paw lands. */
  async function bat(ctx, cat, eye, field, side, power) {
    cat.setSprite(claws()[side][0]);
    await ctx.wait(2 * BEAT);
    cat.setSprite(claws()[side][1]);
    const edge = side === "left" ? field.size / 2 : -field.size / 2;
    ctx.fx.tapRing({ x: eye.x + edge, y: eye.y }, { count: 4, reach: 11 });
    ctx.fx.dust(eye.x, eye.y + field.size / 2 - 2, {
      count: 2 + power * 2,
      reach: [10, 22 + power * 8],
      size: [2, 4],
    });
  }

  /** The cat watches the eye go, dashes after it and pounces to `landAt` beside it. */
  async function pounce(ctx, cat, eye, field, sliding, { runTo, landAt, y, watch }) {
    await ctx.wait(2 * BEAT);
    cat.setSprite("awake");
    await ctx.wait((watch - 2) * BEAT);
    const x = field.mirror(runTo);
    const speed = clamp(Math.abs(x - cat.x) / ((8 * BEAT) / 1000), DASH.min, DASH.max);
    await must(cat.walkTo(x, y, { speed }));
    await must(cat.hopTo(field.mirror(landAt), y, { ms: 5 * BEAT, rise: field.rise }));
    ctx.fx.dust(cat.x, cat.y + CAT_FEET, { count: 4, reach: [10, 24], size: [2, 4] });
    await sliding;
    // The landing jolts the eye: up 6 px and back in four steps.
    await tween(ctx, 3 * BEAT, (p) => {
      const q = Math.ceil(p * 4) / 4;
      eye.bump(stepped(q < 0.4 ? (6 * q) / 0.4 : (6 * (1 - q)) / 0.6));
    });
  }

  /**
   * The intro's play, after the eye has rolled in: a swat sends it across and
   * the cat pounces clean over it, a swat back and it lands beside it, then
   * the big one skips it off the screen and the cat starts at what it did.
   */
  async function playWithEye(ctx, cat, eye, field) {
    const { stops, reach, leap, side } = field;
    await must(cat.walkTo(field.mirror(stops[0].x + reach), stops[0].y + 4));
    await ctx.wait(3 * BEAT);
    await bat(ctx, cat, eye, field, side("left"), 1);
    await pounce(ctx, cat, eye, field, aside(slideEye(ctx, eye, field, stops[1], 13 * BEAT)), {
      runTo: stops[1].x + reach + leap,
      landAt: stops[1].x - reach,
      y: stops[1].y + 4,
      watch: 4,
    });
    await ctx.wait(2 * BEAT);
    await bat(ctx, cat, eye, field, side("right"), 1);
    await pounce(ctx, cat, eye, field, aside(slideEye(ctx, eye, field, stops[2], 12 * BEAT)), {
      runTo: stops[2].x - reach - leap,
      landAt: stops[2].x - reach,
      y: stops[2].y + 4,
      watch: 3,
    });
    cat.setSprite(claws()[side("right")][0]);
    await ctx.wait(2 * BEAT);
    cat.setSprite("awake");
    await ctx.wait(2 * BEAT);
    await bat(ctx, cat, eye, field, side("right"), 3);
    const gone = aside(skipOff(ctx, eye, field));
    await ctx.wait(2 * BEAT);
    cat.setSprite("awake");
    await ctx.wait(3 * BEAT);
    await must(cat.startle({ rise: 12, ms: 4 * BEAT }));
    await gone;
    await must(cat.awake(600));
  }

  /** Calm form: the eye fades in by the cat, two bats, and it fades away. */
  async function calmPlay(ctx, cat, eye, field) {
    const { stops, reach, side } = field;
    eye.item.place(field.mirror(stops[0].x), stops[0].y);
    await fade(ctx, [eye.item.el], 1);
    await must(cat.walkTo(field.mirror(stops[0].x + reach), stops[0].y + 4));
    const [reachOut, strike] = claws()[side("left")];
    await must(cat.play([reachOut, strike], { frameMs: 2 * BEAT, repeat: 2 }));
    await fade(ctx, [eye.item.el], 0);
    await eye.item.remove();
    await must(cat.awake(600));
  }

  async function evilEyeToy(ctx) {
    const items = await loadItems(ctx);
    const cat = await ctx.resident();
    const field = eyeField(items, cat.x, items.random(ctx.detail?.seed));
    const eye = createEye(items, field);
    if (ctx.reduced) {
      await calmPlay(ctx, cat, eye, field);
      return;
    }
    // The eye rolls in on its own; the cat sits and watches it come.
    cat.setSprite("awake");
    await slideEye(ctx, eye, field, field.stops[0], 22 * BEAT);
    await playWithEye(ctx, cat, eye, field);
  }

  // --- C20 · Locust chase ------------------------------------------------------

  const LOCUST_ART = "assets/random-events/gears-nest/locust-drone.webp";
  const LANCER_ART = "assets/random-events/gears-nest/lancer.webp";
  /** `lancer.webp` is 250 × 93 with the muzzle at its left end once turned, this far down. */
  const LANCER_ASPECT = 93 / 250;
  const LANCER_MUZZLE = 0.4;
  /** How much of the gun sits above the spine: held at the side, then carried on the back. */
  const LANCER_SEAT = Object.freeze({ held: 0.5, carried: 0.88 });
  /** A chase is a hurry: the cat flees at this speed, and is slowed by the gun. */
  const CHASE_SPEED = 300;
  const ARMED_SHARE = 0.7;
  const TURN_PAUSE_MS = 600;
  const AIM_RANGE = Object.freeze({ min: -8, max: 64 });
  /** Where a shot with no icon to hit points, in degrees above level. */
  const STRAY_AIMS = Object.freeze([10, 30, 50]);
  const KICK_MS = 180;
  const SHOT_GAP_MS = 320;
  const RECOIL = 6;
  const FALL_MS = 400;
  const BULLET_COLORS = Object.freeze(["#fff7b8", "#ffd24a", "#ff9b2f"]);
  const MUZZLE_FLASH = Object.freeze([
    { opacity: 1, scale: "1.25" },
    { opacity: 1, scale: "0.75" },
  ]);
  /** Where the resident stands, from an icon's slot centre and lower edge, to set it down (Draft C). */
  const SET_DOWN = Object.freeze({ x: 32, y: 13 });
  const TUCK_MS = 380;

  function chaseField(items) {
    const width = window.innerWidth;
    const small = compact();
    const barTop = items.bounds().ground + GROUND_INSET;
    const card = small ? 54 : 66;
    // Along the taskbar's top edge, as the other runs, rather than the intro's
    // lawn 100 px up: on the real desktop that height crosses open windows.
    const lane = barTop - CAT_FEET;
    const gunWidth = small ? 70 : 88;
    return {
      width,
      card,
      lane,
      cardY: lane + CAT_FEET - card / 2,
      lead: small ? 100 : 150,
      stopX: Math.round(width * (small ? 0.74 : 0.58)),
      gunWidth,
      gunHeight: Math.round(gunWidth * LANCER_ASPECT),
      shots: 3,
    };
  }

  /** The Locust Drone card as the Gears nest event draws an enemy, under its health meter. */
  function buildLocust(items, field) {
    const card = node("span", "intro-runs-locust");
    card.append(art(LOCUST_ART), node("span", "intro-runs-locust-meter"));
    return items.prop(card, {
      width: field.card,
      height: field.card,
      x: -EDGE - field.card,
      y: field.cardY,
    });
  }

  /** Runs the card along `y`, rocking corner to corner and leaning `lean` degrees into the run. */
  function runLocust(ctx, locust, { fromX, toX, y, ms, strideMs, lean, limitX }) {
    let elapsed = 0;
    return ctx.frames((delta) => {
      elapsed += delta;
      const planned = elapsed >= ms ? toX : fromX + (toX - fromX) * (elapsed / ms);
      const x = limitX ? Math.min(planned, limitX()) : planned;
      const stride = Math.floor(elapsed / strideMs) % 2;
      locust.place(x, y - (stride ? 4 : 0), { rotate: lean + (stride ? 3 : -3) });
      return x === toX ? true : undefined;
    });
  }

  /** The Lancer pointing left, with its muzzle flash, as a prop a cat carries. */
  function buildLancer(items, field) {
    const gun = node("span", "intro-runs-lancer");
    const flash = node("span", "intro-runs-muzzle");
    flash.style.top = `${Math.round(field.gunHeight * LANCER_MUZZLE)}px`;
    gun.append(art(LANCER_ART), flash);
    const item = items.prop(gun, {
      width: field.gunWidth,
      height: field.gunHeight,
      x: field.width + EDGE + field.gunWidth,
      y: field.lane,
    });
    item.backHeight = Math.round(field.gunHeight * LANCER_SEAT.held);
    let swing = 0;
    /** Swings the muzzle to `degrees` above level; returns where the muzzle now is. */
    item.aim = (degrees) => {
      swing = clamp(degrees, AIM_RANGE.min, AIM_RANGE.max) - item.rotate;
      gun.style.transform = `rotate(${swing.toFixed(1)}deg)`;
      return centreOf(flash);
    };
    /** The flash at the muzzle and the kick up and back along the barrel. */
    item.kick = (ctx) => {
      const aimed = `rotate(${swing.toFixed(1)}deg)`;
      const kicked = `rotate(${(swing + 14).toFixed(1)}deg) translate(7px, 0)`;
      ctx.own(flash.animate(MUZZLE_FLASH, { duration: KICK_MS * 0.66, easing: "steps(2, end)" }));
      ctx.own(
        gun.animate(
          [{ transform: aimed }, { transform: kicked, offset: 0.25 }, { transform: aimed }],
          {
            duration: KICK_MS,
            easing: "steps(4, end)",
          },
        ),
      );
    };
    item.unaim = () => {
      swing = 0;
      gun.style.transform = "";
    };
    item.muzzle = () => centreOf(flash);
    return item;
  }

  /** Where a stray shot heading left `degrees` above level leaves the screen. */
  function strayEnd(from, degrees) {
    const margin = 24;
    const radians = (degrees * Math.PI) / 180;
    const reach = Math.min(
      (from.x + margin) / Math.cos(radians),
      (from.y + margin) / Math.max(1e-6, Math.sin(radians)),
    );
    return { x: from.x - Math.cos(radians) * reach, y: from.y - Math.sin(radians) * reach };
  }

  /** One pixel bullet with a two-square tracer, flown from `from` to `to`. */
  async function flyBullet(ctx, from, to, ms) {
    const distance = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const bullet = node("span", "intro-runs-bullet");
    bullet.setAttribute("aria-hidden", "true");
    BULLET_COLORS.forEach((color, index) => {
      const square = node("span");
      square.style.background = color;
      square.style.left = `${Math.round(((from.x - to.x) / distance) * 7 * index) - 3}px`;
      square.style.top = `${Math.round(((from.y - to.y) / distance) * 7 * index) - 3}px`;
      bullet.prepend(square);
    });
    const fly = (p) => {
      bullet.style.left = `${Math.round(from.x + (to.x - from.x) * p)}px`;
      bullet.style.top = `${Math.round(from.y + (to.y - from.y) * p)}px`;
    };
    fly(0);
    ctx.add(bullet);
    await tween(ctx, ms, fly);
    bullet.remove();
  }

  /** Knocks a real icon off its slot onto a clear spot on the ground; null if it stays. */
  async function knock(items, icon, from) {
    const item = items.real(icon);
    const spot = items.landing(item);
    const rest = spot && (await item.toss({ preset: "knock", to: spot, away: from }));
    if (rest) return item;
    item.release();
    return null;
  }

  /** A shot: the bullet flies, and one meant for an icon lands with chips and knocks it loose. */
  async function shoot(ctx, items, { from, to, ms, icon }) {
    await flyBullet(ctx, from, to, ms);
    if (!icon) return null;
    ctx.fx.tapRing(to, { count: 4, reach: 11 });
    ctx.fx.dust(to.x, to.y, {
      count: 5,
      colors: CHROME_COLORS,
      angle: [0, Math.PI * 2],
      reach: [10, 28],
      size: [2, 4],
    });
    return knock(items, icon, from);
  }

  /** The gun goes off by itself: each shot at the next icon up, kicking the cat back. */
  async function fire(ctx, items, field, cat, gun, rng) {
    const pivot = { x: gun.x, y: gun.y };
    const aimed = items
      .pickIcons({ count: field.shots })
      .map((icon) => {
        const point = centreOf(icon);
        const aim = (Math.atan2(pivot.y - point.y, pivot.x - point.x) * 180) / Math.PI;
        return { icon, point, aim };
      })
      .sort((a, b) => a.aim - b.aim);
    const flights = [];
    for (let shot = 0; shot < field.shots; shot += 1) {
      const target = aimed[shot];
      const from = gun.aim(target ? target.aim : STRAY_AIMS[shot] + rng.between(-4, 4));
      const to = target ? target.point : strayEnd(from, STRAY_AIMS[shot]);
      const ms = clamp(Math.hypot(to.x - from.x, to.y - from.y) / 1.4, 180, 520);
      flights.push(aside(shoot(ctx, items, { from, to, ms, icon: target?.icon })));
      gun.kick(ctx);
      // The final shot startles it immediately; flights land while it flees.
      if (shot === field.shots - 1) break;
      const kickedFrom = cat.x;
      await tween(ctx, KICK_MS, (p) => {
        cat.place(kickedFrom + RECOIL * easeOut(p), field.lane - stepped(16 * p * (1 - p)));
      });
      await ctx.wait(SHOT_GAP_MS);
    }
    return flights;
  }

  /** Thrown down: it tumbles level as it falls to `rest`, lands with dust and bounces once. */
  async function throwDown(ctx, gun, rest) {
    const from = { x: gun.x, y: gun.y, rotate: gun.rotate };
    await tween(ctx, FALL_MS, (p) => {
      gun.place(
        from.x + (rest.x - from.x) * p,
        from.y + (rest.y - from.y) * easeIn(p) - stepped(72 * p * (1 - p)),
        { rotate: from.rotate * (1 - p) },
      );
    });
    ctx.fx.dust(rest.x, rest.y + gun.height / 2, { count: 5 });
    await tween(ctx, FALL_MS / 2, (p) => gun.place(rest.x, rest.y - stepped(20 * p * (1 - p))));
  }

  /** Three puffs drift up off the barrel where it lies. */
  function smoke(ctx, at) {
    for (let index = 0; index < 3; index += 1) {
      const size = 14 + index * 3;
      const puff = node("span", "intro-runs-smoke");
      puff.setAttribute("aria-hidden", "true");
      Object.assign(puff.style, {
        left: `${Math.round(at.x - size / 2)}px`,
        top: `${Math.round(at.y - size / 2)}px`,
        width: `${size}px`,
        height: `${size}px`,
        opacity: "0",
      });
      ctx.add(puff);
      const drift = ctx.own(
        puff.animate(
          [
            { translate: "0 0", scale: "0.6", opacity: 0.85 },
            { translate: `${-8 - index * 6}px ${-34 - index * 8}px`, scale: "1.5", opacity: 0 },
          ],
          { duration: 760, delay: index * 220, easing: "steps(8, end)" },
        ),
      );
      drift.finished.then(
        () => puff.remove(),
        () => puff.remove(),
      );
    }
  }

  /**
   * The intro's chase with a visiting cat: the Locust chases it across, it
   * comes back after the Locust with the Lancer, washes, the gun goes off and
   * knocks icons loose, and it throws the gun down and bolts. Resolves with
   * the knocked icons and the gun where it lies.
   */
  async function chase(ctx, items, field, rng) {
    const { width, card, lead, lane, stopX } = field;
    const cat = ctx.guest({ x: -EDGE, y: lane }, { speed: CHASE_SPEED });
    const locust = buildLocust(items, field);
    locust.el.classList.add("is-facing-right");
    const chasedTo = width + EDGE + card + lead / 2;
    // Leave room for the rocking card while the fleeing cat holds each step.
    const trailingGap = lead * 0.6;
    await Promise.all([
      must(cat.walkTo(chasedTo, lane)),
      runLocust(ctx, locust, {
        fromX: -EDGE - lead - card / 2,
        toX: chasedTo - trailingGap,
        limitX: () => cat.x - trailingGap,
        y: field.cardY,
        ms: ((chasedTo + EDGE) / CHASE_SPEED) * 1000,
        strideMs: 110,
        lean: 7,
      }),
    ]);

    // Back they come: the Locust in front now, the cat after it with the gun.
    await ctx.wait(TURN_PAUSE_MS);
    locust.el.classList.remove("is-facing-right");
    const fleeFrom = width + EDGE + card / 2;
    const fleeTo = -EDGE - card;
    const fleeMs = ((fleeFrom - fleeTo) / CHASE_SPEED) * 1000;
    const fled = aside(
      runLocust(ctx, locust, {
        fromX: fleeFrom,
        toX: fleeTo,
        y: field.cardY,
        ms: fleeMs,
        strideMs: 80,
        lean: -12,
      }),
    );
    const armedAt = width + EDGE + field.gunWidth / 2;
    const armedSpeed = CHASE_SPEED * ARMED_SHARE;
    await ctx.wait(Math.max(0, fleeMs - ((armedAt - stopX) / armedSpeed) * 1000));
    cat.place(armedAt, lane);
    const gun = buildLancer(items, field);
    await cat.pickUp(gun, { carry: "back", hop: false });
    await must(cat.walkTo(stopX, lane, { speed: armedSpeed }));
    await fled;
    await locust.remove();

    // The Locust is gone: the cat sits back to wash, and the gun goes off by itself.
    await must(cat.awake(300));
    await must(cat.play(["wash1", "awake", "wash1", "awake"], { frameMs: 200 }));
    const flights = await fire(ctx, items, field, cat, gun, rng);
    cat.setSprite("awake");

    // It takes fright: a jump that throws the gun down, and it bolts.
    cat.release(gun);
    gun.unaim();
    const rest = { x: cat.x - 8, y: lane + CAT_FEET + 4 - field.gunHeight / 2 };
    const dropped = aside(throwDown(ctx, gun, rest));
    const jumpFrom = cat.x;
    await tween(ctx, 220, (p) => cat.place(jumpFrom + 10 * p, lane - stepped(72 * p * (1 - p))));
    const bolted = aside(cat.exit("right"));
    await dropped;
    smoke(ctx, gun.muzzle());
    await bolted;
    const icons = (await Promise.all(flights)).filter(Boolean);
    return { icons, gun };
  }

  /** Calm form: the card and the armed cat appear, the icons fade off their slots, the cat goes. */
  async function calmChase(ctx, items, field) {
    const { lane, stopX } = field;
    const cat = ctx.guest({ x: stopX, y: lane });
    const locust = buildLocust(items, field);
    locust.place(stopX - 120, field.cardY);
    const gun = buildLancer(items, field);
    await cat.pickUp(gun, { carry: "back", hop: false });
    await fade(ctx, [cat.el, locust.el, gun.el], 1);
    await ctx.wait(900);
    await fade(ctx, [locust.el], 0);
    await locust.remove();
    const from = { x: cat.x, y: cat.y };
    const icons = [];
    for (const icon of items.pickIcons({ count: field.shots })) {
      const item = await knock(items, icon, from);
      if (item) icons.push(item);
    }
    cat.release(gun);
    gun.place(cat.x - 8, lane + CAT_FEET + 4 - field.gunHeight / 2);
    await cat.fadeOut();
    return { icons, gun };
  }

  /**
   * Draft C's carryStack: the resident gathers every loose icon into a stack
   * on its head, nearest first, then walks the stack home and sets each into
   * its slot from the top down, so the trip across the desktop is made once.
   */
  async function fixIcons(ctx, items, cat, icons) {
    const loose = [...icons];
    const stack = [];
    while (loose.length) {
      const item = nearest(cat, loose);
      loose.splice(loose.indexOf(item), 1);
      const side = cat.x < item.x ? -1 : 1;
      await must(cat.walkTo(item.x + side * (item.width / 2 + 12), laneY(items)));
      await must(cat.pickUp(item));
      stack.push(item);
    }
    for (const item of stack.reverse()) {
      const { slot } = item;
      await must(cat.walkTo(slot.x + SET_DOWN.x, slot.y + item.height / 2 + SET_DOWN.y));
      // home owns the single landing arc; putDown would add another hop.
      cat.release(item);
      await must(item.home({ ms: 160 }));
      ctx.fx.dust(slot.x, slot.y + item.height / 2 - 6, { count: 4, ms: [260, 320] });
    }
  }

  /** A wary paw at the gun, onto the back, into the bed, tucked away. */
  async function stashLancer(ctx, cat, gun) {
    await must(cat.walkTo(gun.x - gun.width / 2 - 18, gun.y + gun.height / 2 - 10));
    await must(cat.click({ x: gun.x - gun.width / 2 + 6, y: gun.y }, { side: "right" }));
    gun.backHeight = Math.round(gun.height * LANCER_SEAT.carried);
    await must(cat.pickUp(gun, { carry: "back", hop: true }));
    const home = ctx.home();
    await must(cat.walkTo(home.x + gun.width / 2 + 8, home.y + 8));
    await must(cat.putDown(gun, home.x, home.y + 6));
    gun.el.style.opacity = "0";
    await ctx.animate(
      gun.el,
      [
        { opacity: 1, scale: "1" },
        { opacity: 0, scale: "0.5" },
      ],
      TUCK_MS,
    );
    await gun.remove();
    await must(cat.walkTo(home.x, home.y));
    await must(cat.awake(300));
  }

  const nearest = (cat, list) =>
    list.reduce((best, item) =>
      Math.hypot(item.x - cat.x, item.y - cat.y) < Math.hypot(best.x - cat.x, best.y - cat.y)
        ? item
        : best,
    );

  async function locustChase(ctx) {
    const items = await loadItems(ctx);
    const field = chaseField(items);
    const { icons, gun } = ctx.reduced
      ? await calmChase(ctx, items, field)
      : await chase(ctx, items, field, items.random(ctx.detail?.seed));
    // The resident fixes the apps, then stashes the gun in its bed and goes on
    // as it was: back to chasing if it was awake, asleep if it was asleep.
    const cat = await ctx.resident();
    await fixIcons(ctx, items, cat, icons);
    await stashLancer(ctx, cat, gun);
    await ctx.settled();
  }

  // --- C50 · Water reminder ----------------------------------------------------

  const MESSAGE = "Don't forget to drink water!";
  const WORDS = Object.freeze(MESSAGE.split(" "));
  /** Words per line, most preferred first. */
  const LINE_BREAKS = Object.freeze([[5], [2, 3], [3, 2], [2, 2, 1], [1, 1, 1, 1, 1]]);
  const LETTER_SIZES = Object.freeze([44, 38, 32, 26, 22, 18]);
  /** The pile's rows from the ground up; they hold every letter. */
  const HEAP_ROWS = Object.freeze([8, 7, 5, 3, 1]);
  const HEAP_RISE = 0.7;
  const LETTER_FALL_MS = Object.freeze([520, 720]);
  const LETTER_STAGGER_MS = 55;
  /** Six on a phone too: there the message sits far from the heap. */
  const CREW_SIZE = 6;
  const CREW_STAGGER_MS = 480;
  const READ_MS = 3200;
  const CREW_READ_MS = 2000;
  const MESSAGE_FADE_MS = 700;
  const LAYOUT_STEP = 12;
  const LAYOUT_MARGIN = 10;

  /** Width of one letter in the tile font; a fixed share of the size without a canvas. */
  function letterWidth(measure, letter, size) {
    const measured = measure?.(letter, size);
    return Math.ceil(measured > 0 ? measured : size * 0.6) + 2;
  }

  function canvasMeasure() {
    const context = document.createElement("canvas").getContext?.("2d");
    if (!context?.measureText) return null;
    return (letter, size) => {
      context.font = `bold ${size}px "Pixelated MS Sans Serif", Arial, sans-serif`;
      return context.measureText(letter).width;
    };
  }

  /**
   * The message as lines of letter tiles at `size`: each tile's offset from
   * the block's top left, and the block's size.
   */
  function layoutMessage(breaks, size, measure) {
    const height = Math.round(size * 1.1);
    const wordGap = Math.round(size * 0.45);
    const lineGap = Math.round(size * 0.25);
    const lines = [];
    let word = 0;
    for (const count of breaks) {
      const tiles = [];
      let x = 0;
      for (const text of WORDS.slice(word, word + count)) {
        if (x > 0) x += wordGap;
        for (const letter of text) {
          const w = letterWidth(measure, letter, size);
          tiles.push({ letter, dx: x + w / 2, width: w, height });
          x += w;
        }
      }
      lines.push({ tiles, width: x });
      word += count;
    }
    const width = Math.max(...lines.map((line) => line.width));
    // Each line centred in the block.
    const tiles = lines.flatMap((line, index) =>
      line.tiles.map((tile) => ({
        ...tile,
        dx: tile.dx + (width - line.width) / 2,
        dy: index * (height + lineGap) + height / 2,
      })),
    );
    return { tiles, width, height: lines.length * height + (lines.length - 1) * lineGap, size };
  }

  const heapHeight = (size) => Math.round(size * 1.1 * (1 + HEAP_RISE * (HEAP_ROWS.length - 1)));

  /** Open windows, outermost only, as boxes. */
  function windowBoxes() {
    return [...document.querySelectorAll(".window, [data-app-window]")]
      .filter(
        (win) =>
          !win.parentElement?.closest(".window, [data-app-window]") &&
          !win.classList.contains("is-hidden") &&
          !win.classList.contains("is-closing") &&
          win.getClientRects().length > 0,
      )
      .map((win) => win.getBoundingClientRect());
  }

  const iconBoxes = () =>
    [...document.querySelectorAll(".desktop .desktop-icon")]
      .filter((icon) => icon.getClientRects().length > 0)
      .map((icon) => icon.getBoundingClientRect());

  /** The free spot nearest the middle of `area` for a `width`×`height` block, or null. */
  function freeSpot(width, height, area, boxes) {
    const cx = (area.left + area.right) / 2;
    const cy = (area.top + area.bottom) / 2;
    const m = LAYOUT_MARGIN;
    let best = null;
    for (let y = area.top; y + height <= area.bottom; y += LAYOUT_STEP) {
      for (let x = area.left; x + width <= area.right; x += LAYOUT_STEP) {
        const blocked = boxes.some(
          (b) =>
            x < b.right + m && x + width > b.left - m && y < b.bottom + m && y + height > b.top - m,
        );
        if (blocked) continue;
        const distance = (x + width / 2 - cx) ** 2 + (y + height / 2 - cy) ** 2;
        if (!best || distance < best.distance) best = { x, y, distance };
      }
    }
    return best;
  }

  /**
   * The biggest layout that fits clear of open windows and desktop icons, then
   * of windows alone; failing both, the smallest one-word-a-line layout in the
   * middle of the desktop. Its block stays above the heap on the ground.
   */
  function placeMessage(ground) {
    const width = window.innerWidth;
    const measure = canvasMeasure();
    const windows = windowBoxes();
    for (const boxes of [[...windows, ...iconBoxes()], windows]) {
      for (const size of LETTER_SIZES) {
        const area = { left: 8, top: 8, right: width - 8, bottom: ground - heapHeight(size) - 12 };
        for (const breaks of LINE_BREAKS) {
          const block = layoutMessage(breaks, size, measure);
          const spot = freeSpot(block.width, block.height, area, boxes);
          if (spot) return { ...block, x: spot.x, y: spot.y };
        }
      }
    }
    const size = LETTER_SIZES.at(-1);
    const block = layoutMessage(LINE_BREAKS.at(-1), size, measure);
    const bottom = ground - heapHeight(size) - 12;
    return {
      ...block,
      x: Math.max(8, (width - block.width) / 2),
      y: Math.max(8, (bottom - block.height) / 2),
    };
  }

  /** Heap slots on the ground under the message, bottom row first, each a little askew. */
  function heapSlots(message, ground, rng) {
    const { size } = message;
    const height = Math.round(size * 1.1);
    const step = size * 0.62;
    const width = window.innerWidth;
    const centre = clamp(message.x + message.width / 2, step * 5, width - step * 5);
    const slots = [];
    HEAP_ROWS.forEach((count, row) => {
      for (let index = 0; index < count; index += 1) {
        slots.push({
          x: centre + (index - (count - 1) / 2) * step + rng.between(-3, 3),
          y: ground - height / 2 - row * height * HEAP_RISE,
          rotate: rng.between(-28, 28),
        });
      }
    });
    return slots;
  }

  function letterNode(tile, size) {
    const letter = node("span", "intro-runs-letter", tile.letter);
    letter.style.fontSize = `${size}px`;
    return letter;
  }

  /** A letter falls from above the screen, spinning, onto its slot in the heap. */
  async function fallLetter(ctx, letter, slot, rng, delay) {
    await ctx.wait(delay);
    const from = {
      x: slot.x + rng.between(-40, 40),
      y: -letter.height - rng.between(0, 120),
      rotate: rng.between(-180, 180),
    };
    letter.place(from.x, from.y, { rotate: from.rotate });
    letter.el.style.opacity = "";
    await tween(ctx, rng.between(...LETTER_FALL_MS), (p) => {
      letter.place(from.x + (slot.x - from.x) * p, from.y + (slot.y - from.y) * easeIn(p), {
        rotate: from.rotate + (slot.rotate - from.rotate) * p,
      });
    });
    ctx.fx.dust(slot.x, slot.y + letter.height / 2, { count: 3, reach: [8, 20], size: [2, 4] });
    await tween(ctx, 120, (p) =>
      letter.place(slot.x, slot.y - stepped(8 * p * (1 - p)), { rotate: slot.rotate }),
    );
  }

  /** One of the crew fetches the next reading-order letter and carries it into place. */
  async function crewWorker(ctx, items, cat, queue, assembly) {
    const y = laneY(items);
    while (queue.length) {
      const { letter, target, index } = queue.shift();
      const side = cat.x < letter.x ? -1 : 1;
      await must(cat.walkTo(letter.x + side * (letter.width / 2 + 14), y));
      await must(cat.pickUp(letter));
      await must(cat.walkTo(target.x, target.y + letter.height / 2 + 13));
      // Travel stays concurrent, but contact follows the message reading order.
      await ctx.frames(() => (assembly.next === index ? true : undefined));
      await must(cat.putDown(letter, target.x, target.y));
      assembly.next += 1;
      ctx.fx.tapRing(target, { count: 8, reach: Math.round(letter.height * 0.7) });
    }
  }

  /** A status line for screen readers: the message itself, not the letters. */
  function announce(ctx) {
    const status = node("span", null, MESSAGE);
    status.setAttribute("role", "status");
    Object.assign(status.style, {
      position: "fixed",
      width: "1px",
      height: "1px",
      overflow: "hidden",
      clipPath: "inset(50%)",
      whiteSpace: "nowrap",
    });
    ctx.add(status);
  }

  async function crewBuild(ctx, items, letters, slots, rng) {
    // Scramble both the arrival sequence and the positions in the heap.
    const falling = rng.shuffle(letters);
    await Promise.all(
      falling.map((letter, index) =>
        fallLetter(ctx, letter, slots[index], rng, index * LETTER_STAGGER_MS),
      ),
    );
    const queue = letters.map((letter, index) => ({ letter, target: letter.target, index }));
    const assembly = { next: 0 };
    const entryCentre = clamp(
      slots.reduce((sum, slot) => sum + slot.x, 0) / slots.length,
      124,
      window.innerWidth - 124,
    );
    const crew = [];
    await Promise.all(
      Array.from({ length: CREW_SIZE }, async (_, index) => {
        await ctx.wait(index * CREW_STAGGER_MS);
        const cat = ctx.guest({ side: "bottom", at: entryCentre + (index - 2.5) * 40 });
        crew.push(cat);
        await crewWorker(ctx, items, cat, queue, assembly);
      }),
    );
    await ctx.wait(CREW_READ_MS);
    await Promise.all(
      crew.map(async (cat) => {
        const angle = rng.between(0, Math.PI * 2);
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        // Intersect the ray with the viewport expanded beyond a whole sprite.
        const reach = Math.min(
          dx === 0
            ? Number.POSITIVE_INFINITY
            : (dx > 0 ? window.innerWidth + EDGE - cat.x : -EDGE - cat.x) / dx,
          dy === 0
            ? Number.POSITIVE_INFINITY
            : (dy > 0 ? window.innerHeight + EDGE - cat.y : -EDGE - cat.y) / dy,
        );
        await must(cat.walkTo(cat.x + dx * reach, cat.y + dy * reach, { speed: WALK * 2 }));
        cat.remove();
      }),
    );
  }

  async function waterReminder(ctx) {
    const items = await loadItems(ctx);
    const rng = items.random(ctx.detail?.seed);
    const ground = items.bounds().ground;
    const message = placeMessage(ground);
    announce(ctx);
    const slots = heapSlots(message, ground, rng);
    const letters = message.tiles.map((tile) => {
      const letter = items.prop(letterNode(tile, message.size), {
        width: tile.width,
        height: tile.height,
        x: message.x + tile.dx,
        y: message.y + tile.dy,
      });
      letter.target = { x: message.x + tile.dx, y: message.y + tile.dy };
      letter.el.style.opacity = "0";
      return letter;
    });
    const elements = letters.map((letter) => letter.el);
    if (ctx.reduced) {
      await fade(ctx, elements, 1, MESSAGE_FADE_MS);
      await ctx.wait(READ_MS);
    } else {
      await crewBuild(ctx, items, letters, slots, rng);
    }
    await fade(ctx, elements, 0, MESSAGE_FADE_MS);
    await ctx.settled();
  }

  window.IntroEvents.define("C16", infinityBladeRun, "runs");
  window.IntroEvents.define("C17", supplyRun, "runs");
  window.IntroEvents.define("C19", evilEyeToy, "runs");
  window.IntroEvents.define("C20", locustChase, "runs");
  window.IntroEvents.define("C50", waterReminder, "runs");
})();
