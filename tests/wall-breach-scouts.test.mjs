import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { inflateSync } from "node:zlib";
import { readHomeScript } from "./helpers/home-scripts.mjs";

// The wall-breach scouts draft: its pixel-art frames and its movement
// simulation, run headless. The browser spec covers the same run in the page.
const DIR = new URL("../scripts/home/events/", import.meta.url);
const context = {};
vm.createContext(context);
for (const file of ["scout-art.js", "scout-smoke.js", "scout-sim.js"]) {
  vm.runInContext(fs.readFileSync(new URL(file, DIR), "utf8"), context, { filename: file });
}
const Art = context.WallBreachScoutArt;
const Smoke = context.WallBreachScoutSmoke;
Smoke.buildSheet = (random) => {
  const { width, height, shapes } = Smoke.SHEET;
  const { LEVEL, DITHER } = Smoke;
  const DISCS = { count: [6, 9], x: [0.22, 0.78], y: [0.3, 0.7], r: [0.2, 0.34] };
  const REACH = { core: 0.7, body: 1, rim: 1.18 };
  const between = ([lo, hi], scale = 1) => (lo + random() * (hi - lo)) * scale;
  const cells = new Uint8Array(width * shapes * height);
  for (let shape = 0; shape < shapes; shape += 1) {
    const discs = Array.from({ length: Math.round(between(DISCS.count)) }, () => ({
      x: between(DISCS.x, width),
      y: between(DISCS.y, height),
      r: between(DISCS.r, height),
    }));
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const nearest = Math.min(
          ...discs.map((disc) => Math.hypot(x + 0.5 - disc.x, y + 0.5 - disc.y) / disc.r),
        );
        let level = LEVEL.clear;
        if (nearest < REACH.core) level = LEVEL.core;
        else if (nearest < REACH.body) level = random() < DITHER.body ? LEVEL.body : LEVEL.clear;
        else if (nearest < REACH.rim) level = random() < DITHER.rim ? LEVEL.rim : LEVEL.clear;
        cells[y * width * shapes + shape * width + x] = level;
      }
    }
  }
  return cells;
};

const Sim = context.WallBreachScoutSim;
// Values built inside the vm belong to another realm: copy before comparing.
const plain = (value) => JSON.parse(JSON.stringify(value));

const STAND = Art.footOf(Art.paintScout("armin", "stand"));
const DT = 1 / 60;
const LETTERS = [...Sim.PATTERNS].map((pattern) => pattern.letter);

// Screens in CSS pixels. `desktop`, `phone`, `tablet` and `wide` are where the
// draft stands the alert (`placeAlert`, measured on the review stage); the rest
// are where a drag could leave it, the two `low-left` ones being where Home put
// it until round six.
const ALERT = { width: 340, height: 121 };
const PLACED = ["desktop", "phone", "tablet", "wide"];
const SCREENS = {
  desktop: { scale: 2, vw: 1280, vh: 800, ground: 748, alert: [470, 374, 810, 495] },
  phone: { scale: 1, vw: 375, vh: 812, ground: 760, alert: [18, 380, 358, 501] },
  tablet: { scale: 2, vw: 768, vh: 1024, ground: 972, alert: [214, 486, 554, 607] },
  wide: { scale: 2, vw: 1440, vh: 900, ground: 848, alert: [550, 424, 890, 545] },
  "desktop-low-left": { scale: 2, vw: 1280, vh: 800, ground: 748, alert: [12, 615, 352, 736] },
  "desktop-high-right": { scale: 2, vw: 1280, vh: 800, ground: 748, alert: [928, 120, 1268, 241] },
  "desktop-low-right": { scale: 2, vw: 1280, vh: 800, ground: 748, alert: [928, 615, 1268, 736] },
  "phone-low-left": { scale: 1, vw: 375, vh: 812, ground: 760, alert: [12, 627, 352, 748] },
  "phone-high": { scale: 1, vw: 375, vh: 812, ground: 760, alert: [12, 90, 352, 211] },
};
const MAIN = ["desktop", "phone"];

const alertOf = (screen, { dx = 0, dy = 0 } = {}) => {
  const { scale, alert } = SCREENS[screen];
  return {
    left: alert[0] / scale + dx,
    top: alert[1] / scale + dy,
    right: alert[2] / scale + dx,
    bottom: alert[3] / scale + dy,
  };
};

const worldOf = (screen) => {
  const { scale, vw, vh, ground } = SCREENS[screen];
  return { W: vw / scale, H: vh / scale, ground: ground / scale, win: alertOf(screen) };
};

/**
 * Flies a prepared simulation at 60 frames a second. `alertAt(time)` returns
 * "open", "closed" or an offset { dx, dy } for a dragged alert.
 */
const fly = (sim, screen, alertAt = () => "open") => {
  const frames = [];
  const events = [];
  for (let index = 0; index < 60 * 30 && !sim.done(); index += 1) {
    const state = alertAt(sim.time);
    sim.world.win = state === "closed" ? null : alertOf(screen, state === "open" ? {} : state);
    sim.advance(DT);
    events.push(...sim.drain());
    frames.push({
      t: sim.time,
      gas: sim.gasCount,
      actors: sim.actors.map((a) => ({
        id: a.id,
        kind: a.kind,
        mode: a.mode,
        x: a.x,
        y: a.y,
        vx: a.vx,
        vy: a.vy,
        // A scout's own clock, in whole steps, and how fast it runs.
        tick: Math.round((a.clock ?? 0) / Sim.STEP),
        speed: a.speed ?? 1,
        pose: a.kind === "scout" ? Sim.scoutFrame(a).pose : null,
        effort: a.gas ?? 0,
        surface: a.surface ?? null,
        wire: a.wire && {
          state: a.wire.state,
          x: a.wire.x,
          y: a.wire.y,
          tipX: a.wire.tipX,
          tipY: a.wire.tipY,
          slack: a.wire.slack,
          swing: Boolean(a.wire.hook.swing),
        },
      })),
    });
  }
  const tracks = {};
  for (const frame of frames) {
    for (const actor of frame.actors) {
      if (actor.mode === "wait" || actor.mode === "gone") continue;
      tracks[actor.id] = tracks[actor.id] ?? [];
      tracks[actor.id].push({ ...actor, t: frame.t });
    }
  }
  return { sim, frames, events, tracks, world: sim.world };
};

const newSim = (screen, seed = 7) =>
  Sim.create({ world: worldOf(screen), random: Sim.seeded(seed), feet: { stand: STAND } });

const runPattern = (letter, screen, { alertAt, seed, ...scout } = {}) => {
  const sim = newSim(screen, seed);
  Sim.addScout(sim, { id: letter, role: "eren", pattern: letter, ...scout });
  return fly(sim, screen, alertAt);
};

const runEvent = (screen, { alertAt, seed } = {}) => {
  const sim = newSim(screen, seed);
  Sim.addHorse(sim);
  for (const line of Sim.schedule(SCREENS[screen].vw < 600)) Sim.addScout(sim, line);
  return fly(sim, screen, alertAt);
};

const eventsOf = (run, type, actor) =>
  run.events.filter((event) => event.type === type && (!actor || event.actor === actor));
const onScreen = (run, id) =>
  (run.tracks[id] ?? []).filter((point) => point.x >= 0 && point.x <= run.world.W);
const patternOf = (line) => Sim.patternOf(line.pattern);
// The squad as an array of this realm.
const squadOf = (screen) => [...Sim.schedule(SCREENS[screen].vw < 600)];
// The scout who stands on the alert until the rest have passed.
const LOOKOUT = "mikasa-B";
const lastExitOf = (run) => Math.max(...eventsOf(run, "exit").map((event) => event.time));
const crossingOf = (run, id) =>
  eventsOf(run, "exit", id)[0].time - eventsOf(run, "enter", id)[0].time;
const grounded = (run) =>
  Object.values(run.tracks)
    .flat()
    .filter((point) => point.kind === "scout" && point.y + STAND > run.world.ground + 1e-6);

/** What every flight owes: in from the left, out to the right, never on the ground. */
const assertFlight = (run, id, label) => {
  const track = run.tracks[id];
  assert.equal(eventsOf(run, "enter", id).length, 1, `${label} entered`);
  assert.ok(track[0].x < 0, `${label} enters from beyond the left edge`);
  assert.equal(eventsOf(run, "exit", id).length, 1, `${label} left`);
  assert.ok(track.at(-1).x > run.world.W, `${label} leaves past the right edge`);
  assert.deepEqual(eventsOf(run, "bail", id), [], `${label} needed no rescue`);
  for (const point of track) {
    if (point.surface) continue;
    // Only a declared swing may carry a flier backwards.
    if (!(point.wire?.state === "held" && point.wire.swing))
      assert.ok(point.vx > 0, `${label} flies forward at ${point.t.toFixed(2)}`);
    // A wire lets go once its scout is past the right edge: nothing is hauled about out of sight.
    if (point.wire?.state === "held")
      assert.ok(
        point.x < run.world.W + point.vx * Sim.STEP + 1e-6,
        `${label} holds no wire off screen at ${point.t.toFixed(2)}`,
      );
  }
  for (const point of onScreen(run, id))
    assert.ok(point.y > 0, `${label} stays below the top edge at ${point.t.toFixed(2)}`);
};

// ----------------------------------------------------------------- the art

test("every sheet rectangle contains pixels and its hip or hoof anchor", () => {
  for (const [name, animations] of Object.entries(Art.FRAMES)) {
    const path = new URL(`../assets/random-events/scouts/${name}.png`, import.meta.url);
    const png = fs.readFileSync(path);
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const rgba = decodePng(png);
    assert.deepEqual(
      png,
      fs.readFileSync(
        new URL(`../docs/assets-src/random-events/scouts/${name}.png`, import.meta.url),
      ),
    );
    for (const frames of Object.values(animations))
      for (const f of frames) {
        const [x, y, w, h] = f.rect;
        assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
        assert.ok(f.anchor[0] >= 0 && f.anchor[0] < w && f.anchor[1] >= 0 && f.anchor[1] < h);
        let count = 0;
        for (let yy = y; yy < y + h; yy++)
          for (let xx = x; xx < x + w; xx++) if (rgba[(yy * width + xx) * 4 + 3]) count++;
        assert.equal(count, f.opaque);
        assert.ok(count > 0);
      }
  }
});

test("nine sheets: eight fliers with every pose, a rider who only gallops", () => {
  assert.equal(Object.keys(Art.FRAMES).length, 9);
  assert.equal(Art.SCOUTS.length, 8);
  // No rearing frame is left to draw, and no aura (landing) frame.
  assert.deepEqual(Object.keys(Art.FRAMES.erwin), ["idle", "gallop"]);
  for (const name of Art.SCOUTS) {
    const flare = name === "armin" ? ["flare"] : [];
    assert.deepEqual(Object.keys(Art.FRAMES[name]), ["idle", "stride", "air", "odm", ...flare]);
    for (const pose of Art.POSES) {
      if (pose.startsWith("flare") && name !== "armin") {
        assert.throws(() => Art.paintScout(name, pose), /Unknown scout frame/);
      } else assert.ok(Art.paintScout(name, pose).rect);
    }
  }
  assert.throws(() => Art.paintScout("nobody", "stand"), /Unknown scout frame/);
  assert.throws(() => Art.paintScout("armin", "rear"), /Unknown scout frame/);
  assert.ok(Art.paintScout("armin", "flareFire").muzzle[1] < -30);
  assert.deepEqual(plain(Art.paintHorse().rect), plain(Art.paintHorse(7).rect));
  assert.equal(STAND, 17);
});

// ------------------------------------------------------------ the patterns

test("the pattern table: lettered data, the five asked for and more", () => {
  assert.ok(Sim.PATTERNS.length >= 8);
  assert.deepEqual(LETTERS, [..."ABCDEFGHIJ"].slice(0, LETTERS.length));
  assert.equal(new Set(Sim.PATTERNS.map((p) => p.id)).size, LETTERS.length);
  for (const pattern of Sim.PATTERNS) {
    assert.match(pattern.name, /^[A-Z][A-Za-z ,-]+$/);
    // One plain sentence.
    assert.match(pattern.sentence, /^[A-Z][^.!?]*\.$/);
    assert.ok(["window", "arc", "swing", "zip"].includes(pattern.cls));
    assert.ok(pattern.hooks.length >= 1);
    assert.equal(Sim.patternOf(pattern.letter), pattern);
  }
  const [a, b, c, d, e] = Sim.PATTERNS;
  // 1 and 2: the older moves, on the alert.
  assert.ok(a.hooks[0].to.win !== undefined && a.hooks[0].swing && !a.hooks[0].to.land);
  assert.ok(b.hooks[0].to.win !== undefined && b.hooks[0].to.land);
  // 3: a high hook that sticks. 4: a swing near the top right. 5: a zip.
  assert.ok(c.hooks[0].to.top !== undefined && c.hooks[0].hold === Sim.HOLD.stick);
  assert.ok(d.hooks[0].to.top >= 0.8 && d.hooks[0].swing);
  assert.ok(e.thrust > 0 && e.hooks[0].hold === Sim.HOLD.zip);
  assert.throws(() => Sim.patternOf("Z"), /Unknown movement pattern Z/);
  assert.throws(() => Sim.addScout(newSim("desktop"), { role: "eren", pattern: "?" }), /Unknown/);
  // Zip hooks hold for about a third as long, as a zip crosses in a third of the time.
  assert.deepEqual(plain(Sim.HOLD), { stick: [1.6, 2.4], zip: [0.5, 0.9] });
});

for (const screen of Object.keys(SCREENS)) {
  test(`${screen}: each pattern alone enters left, never reverses outside a swing, leaves right`, () => {
    for (const letter of LETTERS) {
      const run = runPattern(letter, screen);
      assertFlight(run, letter, `${screen} ${letter}`);
      assert.deepEqual(grounded(run), [], `${screen} ${letter} stays off the ground`);
      assert.equal(run.sim.particles.length, 0, `${screen} ${letter} leaves no smoke behind`);
    }
  });
}

test("hooks stick: every hold that ends on screen is inside its band", () => {
  const exempt = new Set(["edge", "exit", "landed", "hand-over", "over", "alert-moved"]);
  for (const screen of Object.keys(SCREENS)) {
    for (const letter of LETTERS) {
      const run = runPattern(letter, screen);
      const pattern = Sim.patternOf(letter);
      const releases = eventsOf(run, "release", letter);
      assert.equal(releases.length, eventsOf(run, "hook", letter).length);
      releases.forEach((release, index) => {
        const [low, high] = pattern.hooks[index].hold;
        const label = `${screen} ${letter} hook ${index + 1} (${release.reason})`;
        assert.ok(release.held <= high + Sim.STEP, `${label} lets go by ${high} s`);
        if (!exempt.has(release.reason))
          assert.ok(release.held >= low - Sim.STEP, `${label} holds ${low} s`);
      });
      // Every slow pattern but the late hook keeps one hook in for well over a second.
      if (pattern.cls !== "zip" && letter !== "I")
        assert.ok(
          Math.max(...releases.map((release) => release.held)) >= 1.4,
          `${screen} ${letter} has one long hold`,
        );
    }
  }
});

test("a wire that carries its scout past the right edge lets go there", () => {
  for (const screen of ["desktop", "phone", "tablet", "wide"]) {
    for (const letter of LETTERS) {
      const run = runPattern(letter, screen);
      const last = eventsOf(run, "release", letter).at(-1);
      // Every pattern ends on a wire to the right: an edge hook, or one it leaves the screen on.
      if (!["edge", "exit"].includes(last.reason)) continue;
      // Sampled up to a frame after the step that let go; an edge hook sits a pixel inside.
      const at = run.tracks[letter].find((point) => point.t >= last.time - 1e-9);
      const past = at.x - run.world.W;
      assert.ok(past >= -1 && past < at.vx * (DT + Sim.STEP) + 1, `${screen} ${letter}: ${past}`);
    }
    // D swings out of the screen on its one wire, which has held for a second and a half.
    const [swing] = eventsOf(runPattern("D", screen), "release", "D");
    assert.equal(swing.reason, "exit");
    assert.ok(swing.held >= Sim.HOLD.stick[0], `${screen} D holds ${swing.held}`);
  }
});

test("a reel takes in no faster than its cap, so a tall screen's long wire climbs at the same rate", () => {
  const rates = {};
  for (const screen of ["desktop", "phone", "tablet"]) {
    const sim = newSim(screen);
    const scout = Sim.addScout(sim, { id: "G", role: "reiner", pattern: "G" });
    while (scout.wire?.state !== "held") sim.advance(DT);
    rates[screen] = scout.wire.reel / (sim.world.W / Sim.REF_WIDTH);
  }
  // The desktop's wire comes in over the hold; the taller screens' longer wires are capped.
  assert.ok(rates.desktop > 300 && rates.desktop < Sim.WIRE.reel, `desktop ${rates.desktop}`);
  assert.ok(Math.abs(rates.phone - Sim.WIRE.reel) < 1e-9);
  assert.ok(Math.abs(rates.tablet - Sim.WIRE.reel) < 1e-9);
  for (const screen of ["phone", "tablet"]) {
    const run = runPattern("G", screen);
    const top = Math.min(...onScreen(run, "G").map((point) => point.y));
    assert.ok(top > 60, `${screen} G stays well under the top edge (${top})`);
  }
});

for (const screen of ["tablet", "wide"]) {
  test(`${screen} event: everyone enters, flies clean and leaves in time`, () => {
    const run = runEvent(screen);
    for (const line of squadOf(screen)) assertFlight(run, line.id, `${screen} ${line.id}`);
    assert.deepEqual(grounded(run), []);
    assert.equal(run.sim.particles.length, 0);
    // The lookout leaves last, about eight seconds in, and the gas clears inside twelve.
    assert.equal(eventsOf(run, "exit").at(-1).actor, LOOKOUT);
    assert.ok(lastExitOf(run) > 7.5 && lastExitOf(run) < 8.3, `${screen}: ${lastExitOf(run)}`);
    assert.ok(run.sim.time > 10 && run.sim.time < 12, `${screen} runs ${run.sim.time} s`);
  });
}

test("a held wire's far end is fixed, the wire taut; in flight and coming home it sags", () => {
  for (const screen of MAIN) {
    for (const letter of LETTERS) {
      const track = runPattern(letter, screen).tracks[letter];
      let sagging = 0;
      for (let index = 1; index < track.length; index += 1) {
        const before = track[index - 1].wire;
        const now = track[index].wire;
        if (!now) continue;
        if (now.state !== "held") {
          if (now.slack > 0) sagging += 1;
          continue;
        }
        assert.deepEqual([now.tipX, now.tipY], [now.x, now.y], `${screen} ${letter} hook bites`);
        assert.ok(now.slack < 0.02, `${screen} ${letter} holds a straight wire`);
        if (before?.state === "held" && before.x === now.x)
          assert.deepEqual([before.tipX, before.tipY], [now.tipX, now.tipY]);
      }
      assert.ok(sagging >= 3, `${screen} ${letter} shows a slack wire`);
    }
  }
});

test("a thrown hook is lobbed: above the straight line, then down onto its target", () => {
  const sim = newSim("desktop");
  const scout = Sim.addScout(sim, { role: "eren", pattern: "C" });
  let highest = 0;
  for (let step = 0; step < 240 && scout.wire?.state !== "held"; step += 1) {
    sim.advance(Sim.STEP);
    const w = scout.wire;
    if (w?.state !== "shot") continue;
    // How far the tip sits above the chord from hip to target, at its own x.
    const along = (w.tipX - scout.x) / (w.x - scout.x);
    highest = Math.max(highest, scout.y + (w.y - scout.y) * along - w.tipY);
    assert.ok(w.slack > 0 && w.slack <= 1);
  }
  assert.equal(scout.wire.state, "held");
  assert.ok(highest > 4, `the hook rises ${highest.toFixed(1)} px above a straight throw`);
  assert.ok(highest < 0.06 * scout.wire.length + 1);
});

test("gravity: every free flight is a parabola set by the forward speed", () => {
  for (const screen of MAIN) {
    const unit = worldOf(screen).W / Sim.REF_WIDTH;
    for (const letter of LETTERS) {
      const { thrust } = Sim.patternOf(letter);
      const track = runPattern(letter, screen).tracks[letter];
      let checked = 0;
      for (let index = 1; index < track.length; index += 1) {
        const a = track[index - 1];
        const b = track[index];
        const free = (p) => p.mode === "air" && p.wire?.state !== "held";
        if (!free(a) || !free(b) || b.t - a.t > DT * 1.5) continue;
        // One downward pull, the same for all: the path bends down, never up.
        const fall = (b.vy - a.vy) / DT;
        assert.ok(Math.abs(fall - Sim.GRAVITY * unit) < 0.02 * Sim.GRAVITY * unit);
        const push = (b.vx - a.vx) / DT;
        assert.ok(Math.abs(push - thrust * unit) < 0.02 * Math.max(1, thrust * unit));
        checked += 1;
      }
      if (letter !== "E" && letter !== "J")
        assert.ok(checked > 10, `${screen} ${letter} has free flight`);
    }
  }
});

test("a slack wire lets the scout fall freely; a taut one swings it up", () => {
  const run = runPattern("C", "desktop");
  const held = run.tracks.C.filter((point) => point.wire?.state === "held");
  // It sags under the hook first (falling), is caught, and leaves rising.
  const lowest = held.reduce((best, point) => (point.y > best.y ? point : best));
  assert.ok(lowest.y - held[0].y > 20, "the arc sags below where the hook bit");
  assert.ok(held.at(-1).y < lowest.y - 15 && held.at(-1).vy < 0, "the wire lifts it out");
  assert.ok(lowest.y - held[0].y < 0.3 * run.world.H, "the arc stays shallow");
});

test("zippers accelerate forward the whole way and leave at several times their entry speed", () => {
  for (const screen of MAIN) {
    for (const pattern of Sim.PATTERNS.filter((p) => p.cls === "zip")) {
      const run = runPattern(pattern.letter, screen);
      const track = onScreen(run, pattern.letter);
      assert.ok(track.length > 40);
      for (let index = 1; index < track.length; index += 1)
        assert.ok(track[index].vx > track[index - 1].vx, `${screen} ${pattern.letter} speeds up`);
      const scout = run.sim.actors[0];
      const ratio = scout.exit.speed / scout.entry.speed;
      assert.ok(
        ratio >= 3.5 && ratio < 6,
        `${screen} ${pattern.letter} leaves ${ratio.toFixed(1)}×`,
      );
      const crossing = eventsOf(run, "exit")[0].time - eventsOf(run, "enter")[0].time;
      assert.ok(crossing > 0.9 && crossing < 1.4);
    }
  }
});

test("the two older moves hold the real alert wherever it stands", () => {
  for (const screen of Object.keys(SCREENS)) {
    const swing = runPattern("A", screen);
    const [hook] = eventsOf(swing, "hook", "A");
    const win = alertOf(screen);
    assert.equal(hook.on, "alert");
    assert.ok(hook.x > win.left && hook.x < win.right && Math.abs(hook.y - win.top - 1) < 1e-6);
    // It casts as it enters; on the stage's own screens the hook is in before
    // the scout comes into view. Then it dips under the hook.
    const cast = eventsOf(swing, "shoot", "A")[0].time - eventsOf(swing, "enter", "A")[0].time;
    assert.ok(cast <= Sim.STEP + 1e-9);
    if (MAIN.includes(screen)) assert.ok(hook.time < onScreen(swing, "A")[0].t);
    const lowest = Math.max(...swing.tracks.A.map((point) => point.y));
    assert.ok(lowest > hook.y + 20, `${screen} A dips under its hook`);
    // It lets go past the hook, on the way up.
    const letGo = eventsOf(swing, "release", "A")[0].time;
    const leaving = swing.tracks.A.find((point) => point.t >= letGo);
    assert.ok(leaving.x > hook.x && leaving.vy < 0, `${screen} A swings up past its hook`);

    const landing = runPattern("B", screen, { special: "flare" });
    const [landed] = eventsOf(landing, "land-window", "B");
    assert.ok(landed, `${screen} B lands`);
    const standing = landing.tracks.B.filter((point) => point.surface === "window");
    assert.ok(standing.length > 30);
    for (const point of standing) {
      assert.ok(Math.abs(point.y + STAND - win.top) < 1e-6, "feet on the alert's top edge");
      assert.ok(point.x > win.left && point.x < win.right);
      // The shot's burst is drawn `reach` ahead of his hip: all of it is on the screen.
      assert.ok(point.x <= landing.world.W - Sim.FLARE.reach + 1e-9, `${screen} B stands in reach`);
    }
    // It comes down onto the edge from above, fires, and hooks away.
    const before = landing.tracks.B.filter((point) => point.t < landed.time).at(-1);
    assert.ok(before.vy > 0 && before.y + STAND <= win.top + 1);
    assert.equal(eventsOf(landing, "flare").length, 1);
    assert.ok(eventsOf(landing, "hook", "B").at(-1).time > landed.time + 1);
  }
  // Only the phone's alert ends nearer the edge than that. There the flare scout
  // stops his skid at the limit, and a scout with nothing to fire runs on past it.
  const restOf = (scout) =>
    runPattern("B", "phone", scout)
      .tracks.B.filter((point) => point.surface === "window")
      .reduce((most, point) => Math.max(most, point.x), -Infinity);
  const limit = worldOf("phone").W - Sim.FLARE.reach;
  assert.ok(worldOf("phone").win.right - 6 > limit);
  assert.ok(Math.abs(restOf({ special: "flare" }) - limit) < 1e-9);
  assert.ok(restOf({}) > limit + 4, `a plain scout rests at ${restOf({})}`);
});

test("an alert too high to stand on, or none at all, sends the window patterns to the top edge", () => {
  // A standing figure is 53 px tall: an alert 100 px from the top cannot show one.
  SCREENS.top = { scale: 2, vw: 1280, vh: 800, ground: 748, alert: [12, 100, 352, 221] };
  try {
    const high = runPattern("B", "top", { special: "flare" });
    assert.equal(eventsOf(high, "hook", "B")[0].on, "top");
    assert.deepEqual(eventsOf(high, "land-window"), []);
    assert.deepEqual(eventsOf(high, "flare"), []);
    assertFlight(high, "B", "B with no room to stand");
    // The swing still takes an alert that high.
    assert.equal(eventsOf(runPattern("A", "top"), "hook", "A")[0].on, "alert");
  } finally {
    delete SCREENS.top;
  }
  for (const letter of ["A", "B"]) {
    const none = runPattern(letter, "desktop", { alertAt: () => "closed" });
    // It waits a moment for the alert, then goes without it.
    assert.ok(Math.abs(eventsOf(none, "enter")[0].time - Sim.ALERT_WAIT) < 2 * Sim.STEP);
    assert.equal(eventsOf(none, "hook", letter)[0].on, "top");
    assertFlight(none, letter, `${letter} with no alert`);
  }
  const late = runPattern("A", "desktop", { alertAt: (time) => (time < 0.26 ? "closed" : "open") });
  assert.ok(Math.abs(eventsOf(late, "enter")[0].time - 0.26) < DT + Sim.STEP);
  assert.equal(eventsOf(late, "hook", "A")[0].on, "alert");
});

test("a wire lets go of the alert the moment it is dragged or closed", () => {
  for (const screen of MAIN) {
    for (const letter of ["A", "B"]) {
      const hookAt = eventsOf(runPattern(letter, screen), "hook", letter)[0].time;
      for (const change of ["closed", { dx: 0, dy: -20 }]) {
        const at = hookAt + 0.6;
        const run = runPattern(letter, screen, {
          special: "flare",
          alertAt: (time) => (time < at ? "open" : change),
        });
        const [letGo] = eventsOf(run, "let-go", letter);
        assert.ok(letGo.time >= at && letGo.time <= at + DT + 2 * Sim.STEP, "within one frame");
        assert.deepEqual(eventsOf(run, "miss"), []);
        assert.equal(eventsOf(run, "release", letter)[0].reason, "alert-moved");
        const after = run.tracks[letter].filter((point) => point.t > letGo.time + DT);
        assert.ok(after.length > 10);
        assert.deepEqual(eventsOf(run, "land-window"), []);
        assert.equal(eventsOf(run, "exit", letter).length, 1);
        assert.deepEqual(grounded(run), []);
      }
    }
  }
});

test("a hook still in flight misses an alert that moves, and the scout goes on", () => {
  const run = runPattern("A", "desktop", {
    alertAt: (time) => (time < 0.03 ? "open" : { dx: 30, dy: 0 }),
  });
  assert.equal(eventsOf(run, "miss", "A").length, 1);
  assert.deepEqual(eventsOf(run, "let-go"), []);
  assert.equal(eventsOf(run, "exit", "A").length, 1);
});

test("a scout standing on the alert leaves at once when it moves or closes under it", () => {
  for (const change of ["closed", { dx: 0, dy: -30 }]) {
    const landed = eventsOf(runPattern("B", "desktop", { special: "flare" }), "land-window")[0];
    const at = landed.time + 0.2;
    const run = runPattern("B", "desktop", {
      special: "flare",
      alertAt: (time) => (time < at ? "open" : change),
    });
    const [bail] = eventsOf(run, "bail", "B");
    assert.ok(bail.time >= at && bail.time <= at + DT + 2 * Sim.STEP);
    assert.ok(run.tracks.B.filter((point) => point.t > bail.time + DT).every((p) => !p.surface));
    assert.equal(eventsOf(run, "exit", "B").length, 1);
  }
});

test("nobody reaches the ground: a flier about to touch it is kicked up and hooks out", () => {
  const sim = newSim("desktop");
  const scout = Sim.addScout(sim, {
    id: "low",
    role: "levi",
    pattern: "I",
    entry: { y: 0.92, vx: 150, vy: 200 },
  });
  const run = fly(sim, "desktop");
  assert.equal(eventsOf(run, "bail", "low").length, 1);
  assert.deepEqual(grounded(run), []);
  assert.equal(scout.mode, "gone");
  assert.ok(run.tracks.low.at(-1).x > run.world.W);
});

test("a flier left adrift with no hook hooks out by itself", () => {
  const sim = newSim("desktop");
  Sim.addScout(sim, {
    id: "adrift",
    role: "levi",
    pattern: "C",
    entry: { depth: 40, vx: 30, vy: -200 },
  });
  const run = fly(sim, "desktop");
  assert.ok(eventsOf(run, "bail", "adrift").length >= 1);
  assert.equal(eventsOf(run, "exit", "adrift").length, 1);
});

// ---------------------------------------------------------------- the speeds

// The table the owner approved on 2026-12-20, as round five committed it (929403b).
const APPROVED_PATTERNS = "7f46ce7602c9d16d4372a360a4bb2106639000dae15d84a25fa96b03ad2cb2aa";
// When each line would start if every scout flew at its pattern's own speed.
// Round five's, but for three: the C line, now Eren's, starts at 2.7 where
// Mikasa's started at 3.5; her line is the lookout's, at 5.3; and her zip at 7.9
// is gone, as she crosses nowhere else.
const STARTS = [0.45, 2.0, 2.3, 2.7, 3.0, 4.1, 4.7, 5.3, 5.4, 5.9, 6.6, 7.1, 8.4, 8.9, 9.6, 10.2];
// Round six's fastest launch of the flare's round, in sheet px a second.
const ROUND_SIX_FLARE = 250;

test("patterns A to J are the approved table, unchanged, and fly round five's numbers", () => {
  const table = JSON.stringify(Sim.PATTERNS);
  assert.equal(createHash("sha256").update(table).digest("hex"), APPROVED_PATTERNS);
  assert.deepEqual(LETTERS, [..."ABCDEFGHIJ"]);
  // Seconds to cross at 1280×800, as round five's README had them. A and B plan
  // their flight to the alert, so theirs moved with it.
  const crossings = { C: 3.3, D: 2.81, E: 1.09, F: 3.5, G: 2.11, H: 2.89, I: 2.23, J: 1.15 };
  for (const [letter, seconds] of Object.entries({ A: 3.43, B: 3.88, ...crossings })) {
    const run = runPattern(letter, "desktop");
    assert.ok(
      Math.abs(crossingOf(run, letter) - seconds) < 0.006,
      `${letter} crosses in ${seconds} s`,
    );
    assert.equal(
      run.sim.actors[0].speed,
      1,
      "a scout flies at its pattern's own speed unless told",
    );
  }
});

test("scout n flies at 1.5 + 0.05 (n − 1) times its pattern's speed, with no cap", () => {
  assert.deepEqual(plain(Sim.SPEED), { base: 1.5, step: 0.05 });
  assert.deepEqual(
    [1, 2, 3, 8, 16].map((n) => Sim.speedOf(n)),
    [1.5, 1.55, 1.6, 1.85, 2.25],
  );
  // One number and no second argument: nothing caps it.
  assert.equal(Sim.speedOf.length, 1);
  assert.equal(Sim.speedOf(40), 3.45);
  assert.deepEqual(plain(Sim.SQUAD.map((line) => line.at)), STARTS);
  for (const narrow of [false, true]) {
    const squad = [...Sim.schedule(narrow)];
    // One number per crossing, from its place in the order of start. The
    // lookout's landing counts in that order like any other crossing.
    assert.deepEqual(
      squad.map((line) => line.speed),
      squad.map((_, index) => Math.round((1.5 + 0.05 * index) * 1e6) / 1e6),
    );
    // The first starts when it did; every later gap is the table's, divided by
    // the speed of the scout that opens it.
    assert.equal(squad[0].delay, squad[0].at);
    for (let index = 1; index < squad.length; index += 1) {
      const gap = squad[index].delay - squad[index - 1].delay;
      const was = squad[index].at - squad[index - 1].at;
      assert.ok(gap > 0 && Math.abs(gap - was / squad[index - 1].speed) < 1e-9);
    }
  }
  assert.equal(Sim.schedule(false).at(-1).speed, 2.25);
  assert.equal(Sim.schedule(true).at(-1).speed, 2.15);
  // The multiplier reaches the scout as data; the rider has none.
  const run = runEvent("desktop");
  for (const line of squadOf("desktop"))
    assert.equal(run.sim.actors.find((actor) => actor.id === line.id).speed, line.speed);
  assert.equal(run.sim.actors[0].speed, undefined);
});

/** One scout alone, a step at a time: what it was at each tick of its own clock. */
const tickByTick = (letter, screen, options) => {
  const sim = newSim(screen);
  const scout = Sim.addScout(sim, { id: letter, role: "armin", pattern: letter, ...options });
  const ticks = [];
  let entered = null;
  while (scout.mode !== "gone" && sim.time < Sim.TIME_LIMIT - 1) {
    sim.advance(Sim.STEP);
    if (scout.mode === "wait") continue;
    entered ??= sim.time;
    ticks.push({
      tick: Math.round(scout.clock / Sim.STEP),
      since: sim.time - entered,
      at: [scout.x, scout.y, scout.vx, scout.vy, scout.mode, scout.pose, scout.wire?.state ?? null],
    });
  }
  return ticks;
};

test("a faster scout flies the same path: the same points, at the scaled times", () => {
  for (const screen of MAIN) {
    for (const letter of LETTERS) {
      const special = letter === "B" ? "flare" : null;
      const own = tickByTick(letter, screen, { special });
      const table = new Map(own.map((point) => [point.tick, point]));
      // At its own speed a scout's clock is the event's.
      for (const point of own) assert.ok(Math.abs(point.since - point.tick * Sim.STEP) < 1e-9);
      for (const speed of [1.5, 1.85, 2.25]) {
        const label = `${screen} ${letter} at ${speed}×`;
        const fast = tickByTick(letter, screen, { special, speed });
        assert.ok(fast.length > 20, label);
        for (const point of fast) {
          const same = table.get(point.tick);
          // Flight, wire and sprite frame together: nothing but the time differs.
          assert.deepEqual(point.at, same.at, `${label} at tick ${point.tick}`);
          // The stated tolerance: a point is reached no sooner than its scaled
          // time and within two steps of the simulation (8 ms) after it.
          const late = point.since - same.since / speed;
          assert.ok(late > -1e-9 && late < 2 * Sim.STEP, `${label} is ${late} s late`);
        }
        const whole = fast.at(-1).since * speed - own.at(-1).since;
        assert.ok(
          Math.abs(whole) < 2 * Sim.STEP * speed + Sim.STEP * speed,
          `${label} takes 1/${speed} as long`,
        );
      }
    }
  }
});

test("a hold shortens with its scout's speed: two seconds of the scout's own clock", () => {
  for (const letter of LETTERS) {
    const own = eventsOf(runPattern(letter, "desktop"), "release", letter);
    for (const speed of [1.5, 1.85, 2.25]) {
      const fast = eventsOf(runPattern(letter, "desktop", { speed }), "release", letter);
      assert.deepEqual(
        fast.map((release) => release.reason),
        own.map((release) => release.reason),
      );
      fast.forEach((release, index) => {
        assert.ok(
          Math.abs(release.held * speed - own[index].held) < 1e-9,
          `${letter} at ${speed}×`,
        );
      });
    }
  }
  // A two-second hold of the pattern's is 1.33 s for the first scout and 0.89 s
  // for a sixteenth; the band a hook stays bitten shrinks the same way.
  const [least, most] = Sim.HOLD.stick;
  assert.ok(
    Math.abs(2 / Sim.speedOf(1) - 1.333) < 1e-3 && Math.abs(2 / Sim.speedOf(16) - 0.889) < 1e-3,
  );
  // In the event: Armin's wire to the alert, Levi's dive at 1.95× and the last scout's swing.
  const run = runEvent("desktop");
  const held = (id) => eventsOf(run, "release", id)[0].held;
  assert.ok(Math.abs(held("armin-B") - 1.116) < 0.01, `${held("armin-B")}`);
  assert.ok(Math.abs(held("levi-H") - 0.897) < 0.01, `${held("levi-H")}`);
  assert.ok(Math.abs(held("hange-D") - 0.756) < 0.01, `${held("hange-D")}`);
  for (const line of squadOf("desktop"))
    for (const { held, reason } of eventsOf(run, "release", line.id)) {
      assert.ok(held <= most / line.speed + Sim.STEP, `${line.id} lets go by its band`);
      if (reason === "past" || reason === "near" || reason === "time")
        assert.ok(held >= least / line.speed - Sim.STEP, `${line.id} holds its band`);
    }
});

test("every placed screen flies clean, nobody twice at once, eight frames or more each", () => {
  const lengths = {};
  for (const screen of PLACED) {
    const run = runEvent(screen);
    const spans = squadOf(screen).map((line) => {
      assertFlight(run, line.id, `${screen} ${line.id}`);
      const seen = onScreen(run, line.id);
      // Sixty frames a second: no crossing is over in fewer than eight.
      assert.ok(seen.length >= 8, `${screen} ${line.id} shows for ${seen.length} frames`);
      return { ...line, from: seen[0].t, to: seen.at(-1).t, frames: seen.length };
    });
    for (const a of spans)
      for (const b of spans)
        if (a.id < b.id && a.role === b.role)
          assert.ok(a.to < b.from || b.to < a.from, `${screen}: ${a.id} and ${b.id} overlap`);
    assert.deepEqual(grounded(run), []);
    const most = Math.max(
      ...run.frames.map(
        (frame) =>
          frame.actors.filter(
            (a) =>
              a.kind === "scout" &&
              a.x >= 0 &&
              a.x <= run.world.W &&
              a.mode !== "wait" &&
              a.mode !== "gone",
          ).length,
      ),
    );
    lengths[screen] = {
      lastExit: lastExitOf(run),
      over: run.frames.at(-1).t,
      most,
      quickest: spans.reduce((best, span) => (span.frames < best.frames ? span : best)),
    };
  }
  // The figures the manifest and README give.
  const near = (value, expected) => Math.abs(value - expected) < 0.06;
  const { desktop, phone } = lengths;
  assert.ok(near(desktop.lastExit, 7.81) && near(desktop.over, 10.86), JSON.stringify(desktop));
  assert.ok(near(phone.lastExit, 8.02) && near(phone.over, 11.07), JSON.stringify(phone));
  // The seed only moves the last puff: the README's ranges, here over ten seeds.
  const RANGES = { desktop: [10.7, 11.3], phone: [10.7, 11.3] };
  for (const [screen, [least, most]] of Object.entries(RANGES)) {
    for (let seed = 1; seed <= 10; seed += 1) {
      const run = runEvent(screen, { seed });
      const over = run.frames.at(-1).t;
      assert.ok(over > least - 0.05 && over < most + 0.05, `${screen} seed ${seed}: ${over}`);
      assert.ok(near(lastExitOf(run), lengths[screen].lastExit));
    }
  }
  assert.deepEqual(
    PLACED.map((screen) => lengths[screen].most),
    [5, 5, 5, 5],
  );
  assert.deepEqual(
    [desktop.quickest.id, desktop.quickest.speed, desktop.quickest.frames],
    ["eren-E", 2, 29],
  );
});

test("whoever stands on the alert is drawn last, so a scout crossing there passes behind", () => {
  const sim = newSim("desktop");
  Sim.addHorse(sim);
  for (const line of Sim.schedule(false)) Sim.addScout(sim, line);
  const ids = (actors) => [...actors].map((actor) => actor.id);
  const added = ids(sim.actors);
  const crossed = { "armin-B": new Set(), [LOOKOUT]: new Set() };
  while (!sim.done()) {
    sim.advance(DT);
    const order = Sim.drawOrder(sim.actors);
    const standing = sim.actors.filter((actor) => actor.surface);
    // Nobody is dropped or doubled, and the simulation's own list is left alone.
    assert.deepEqual(ids(sim.actors), added);
    assert.deepEqual(ids(order).sort(), [...added].sort());
    if (!standing.length) {
      assert.deepEqual(ids(order), added, "with nobody standing, the order is the order of entry");
      continue;
    }
    // One at a time: Armin has left the alert before the lookout lands on it.
    assert.equal(standing.length, 1);
    const [stander] = standing;
    assert.equal(order.at(-1), stander);
    assert.deepEqual(
      ids(order.slice(0, -1)),
      added.filter((id) => id !== stander.id),
    );
    for (const other of sim.actors)
      if (
        other !== stander &&
        other.kind === "scout" &&
        other.mode !== "wait" &&
        other.mode !== "gone" &&
        Math.hypot(other.x - stander.x, other.y - stander.y) < 34
      )
        crossed[stander.id].add(other.id);
  }
  // Eren's arc flies through where Armin fires, and two fliers pass through where the lookout stands.
  assert.deepEqual([...crossed["armin-B"]], ["eren-C"]);
  assert.deepEqual([...crossed[LOOKOUT]], ["christa-F", "hange-D"]);
});

// ---------------------------------------------------------- the alert's place

test("the alert stands centred, its top edge half way down the desktop, clear of the taskbar", () => {
  assert.deepEqual(plain(Sim.ALERT_PLACE), { top: 0.5, band: [0.4, 0.5], gap: 12 });
  const [low, high] = Sim.ALERT_PLACE.band;
  for (const screen of PLACED) {
    const { vw, vh, ground, alert } = SCREENS[screen];
    const boxes = {
      desktop: { width: vw, height: vh },
      taskbar: { top: ground },
      alert: { ...ALERT },
    };
    const frozen = JSON.stringify(boxes);
    const { left, top } = Sim.placeAlert(boxes);
    // A pure function of the three boxes: the same answer again, and they are left alone.
    assert.deepEqual(plain(Sim.placeAlert(boxes)), { left, top });
    assert.equal(JSON.stringify(boxes), frozen);
    assert.deepEqual([left, top, left + ALERT.width, top + ALERT.height], alert, screen);
    assert.ok(Number.isInteger(left) && Number.isInteger(top));
    // Centred to the pixel, and so inside the middle third.
    assert.ok(Math.abs(left + ALERT.width / 2 - vw / 2) <= 0.5, `${screen} is centred`);
    // The top edge 40 to 50 % of the way down the space above the taskbar: at its low end.
    assert.ok(top >= low * ground && top <= high * ground, `${screen} top at ${top / ground}`);
    assert.ok(top > high * ground - 1, `${screen} is as low as the band allows`);
    // The whole window on screen, above the taskbar, with room above it to land from.
    assert.ok(left >= 12 && left + ALERT.width <= vw - 12);
    assert.ok(top + ALERT.height <= ground - 12);
    assert.ok(top / SCREENS[screen].scale >= Sim.STAND_ROOM);
  }
  const place = (alert, vw = 1280, ground = 748) =>
    plain(Sim.placeAlert({ desktop: { width: vw, height: 800 }, taskbar: { top: ground }, alert }));
  // Too tall for the band: moved up until it clears the taskbar by the gap.
  assert.deepEqual(place({ width: 340, height: 500 }), { left: 470, top: 236 });
  assert.equal(place({ width: 340, height: 362 }).top, 374);
  assert.equal(place({ width: 340, height: 363 }).top, 373);
  // Taller or wider than the desktop itself: its top left corner stays in reach.
  assert.deepEqual(place({ width: 340, height: 900 }), { left: 470, top: 12 });
  assert.deepEqual(place({ width: 1400, height: 121 }), { left: 12, top: 374 });
  // With no taskbar the floor is the bottom of the screen.
  assert.deepEqual(place({ ...ALERT }, 1280, 800), { left: 470, top: 400 });
});

/** One round fired from `y`, a step at a time: its height at each step and every red puff as born. */
const climbOf = (y) => {
  const sim = newSim("desktop");
  Sim.fireFlare(sim, 200, y);
  const heights = [];
  const puffs = new Map();
  while (sim.particles.length && sim.time < 10) {
    sim.advance(Sim.STEP);
    const round = sim.particles.find((p) => p.kind === "flare");
    if (round) heights.push(round.y);
    for (const p of sim.particles)
      if (p.kind === "smoke" && !puffs.has(p)) puffs.set(p, { y: p.y, life: p.life, at: sim.time });
  }
  return { heights, puffs: [...puffs.values()], cleared: sim.time };
};

test("the flare's round leaves the gun at three times round six's speed and goes out through the top", () => {
  assert.deepEqual(plain(Sim.FLARE), {
    speed: 750,
    lean: 6,
    every: 2.3,
    clear: 16,
    wane: 0.8,
    reach: 48,
  });
  assert.equal(Sim.FLARE.speed, 3 * ROUND_SIX_FLARE);
  const { speed, every, clear } = Sim.FLARE;
  // From a tall phone's alert down to the least room a landing leaves above it.
  for (const y of [406, 328, 300, 160, 135, 100, 70, 45, 20, 4]) {
    const { heights, puffs } = climbOf(y);
    const label = `fired at ${y}`;
    // It leaves at that speed and never slows, stops or hangs: every step climbs as far as the first.
    assert.ok(Math.abs((y - heights[0]) / Sim.STEP - speed) < 1e-6, label);
    for (let index = 1; index < heights.length; index += 1)
      assert.ok(
        Math.abs(heights[index - 1] - heights[index] - speed * Sim.STEP) < 1e-9,
        `${label}: step ${index}`,
      );
    // It is out through the top in the time that speed takes, and is kept until
    // it is more than a frame's climb past the edge, so a frame shows it gone by.
    const out = (heights.findIndex((height) => height < 0) + 1) * Sim.STEP;
    assert.ok(Math.abs(out - y / speed) <= Sim.STEP + 1e-9, `${label}: out in ${out} s`);
    assert.ok(heights.at(-1) < -speed * DT && heights.at(-1) >= -clear - 1e-9, label);
    // The trail: a puff to each `every` px of the climb, from the gun to the top edge,
    const rungs = puffs.map((puff) => puff.y).sort((a, b) => b - a);
    assert.equal(rungs.length, Math.floor(y / every) + 1, label);
    assert.ok(Math.abs(rungs[0] - (y + 2)) < 1e-9, `${label}: the trail starts at the gun`);
    for (let index = 1; index < rungs.length; index += 1)
      assert.ok(Math.abs(rungs[index - 1] - rungs[index] - every) < 1e-9, label);
    assert.ok(rungs.at(-1) - 2 < every, `${label}: the trail reaches the top edge`);
    // all of it laid while the round is in the air: nothing bursts where it ends.
    assert.ok(Math.max(...puffs.map((puff) => puff.at)) <= y / speed + 2 * Sim.STEP, label);
    // As full for the distance as round six's fullest, 0.8 s of a puff each 18 ms over 105 px.
    assert.ok(rungs.length / y >= 0.8 / 0.018 / 105, `${label}: ${rungs.length} puffs`);
    // Each puff lives its own life in the event's seconds, longer the higher it was laid.
    for (const puff of puffs) assert.ok(puff.life >= 1.1 && puff.life <= 1.1 + 0.8 * 1.7 + 0.6);
    const [low, high] = [puffs.slice(0, 20), puffs.slice(-20)].map(
      (part) => part.reduce((sum, puff) => sum + puff.life, 0) / part.length,
    );
    if (puffs.length >= 40) assert.ok(high > low + 0.5, `${label}: ${low} s low, ${high} s high`);
  }
  // Fired from beyond the top edge, which no stand allows: there is nothing to show.
  const none = climbOf(-20);
  assert.deepEqual([none.heights, none.puffs], [[], []]);
  // In the event, on every placed screen, the round leaves through the top and
  // its trail hangs from the gun to the top edge.
  for (const screen of PLACED) {
    for (const seed of [1, 2, 3, 7]) {
      const sim = newSim(screen, seed);
      const [mx, my] = Art.paintScout("armin", "flareFire").muzzle;
      for (const line of Sim.schedule(SCREENS[screen].vw < 600))
        Sim.addScout(sim, { ...line, muzzle: { x: mx, y: my } });
      const round = [];
      let top = Infinity;
      let foot = -Infinity;
      let shot = null;
      while (!sim.done()) {
        sim.advance(DT);
        for (const event of sim.drain()) if (event.type === "flare") shot = event.time;
        for (const p of sim.particles) {
          if (p.kind === "flare") round.push({ y: p.y, from: p.from, t: sim.time });
          if (p.kind !== "smoke" || p.age > DT) continue;
          top = Math.min(top, p.y);
          foot = Math.max(foot, p.y);
        }
      }
      const label = `${screen} seed ${seed}`;
      const gun = round[0].from;
      // The gun is above the alert, the round is seen past the top edge, and
      // from the shot to there takes the time 750 px a second does.
      assert.ok(gun > 100 && gun < sim.world.win.top, `${label}: fired from ${gun}`);
      assert.ok(round.at(-1).y < 0, `${label}: last seen at ${round.at(-1).y}`);
      for (let index = 1; index < round.length; index += 1)
        assert.ok(round[index].y < round[index - 1].y, `${label}: it only climbs`);
      assert.ok(round.at(-1).t - shot <= (gun + clear) / speed + DT, label);
      assert.ok(top < every + DT * 10 + 2 && foot > gun - 3 * every, `${label}: ${top} to ${foot}`);
    }
  }
});

// ---------------------------------------------------------------- the rider

test("Erwin gallops straight through: one speed, no rearing, in just after the alert opens", () => {
  for (const screen of MAIN) {
    const run = runEvent(screen);
    const track = run.tracks.rider;
    const [enter] = eventsOf(run, "enter", "rider");
    assert.ok(Math.abs(enter.time - Sim.HORSE.delay) < 2 * Sim.STEP);
    assert.ok(track[0].x < 0 && track.at(-1).x > run.world.W - Sim.HORSE.half);
    for (let index = 1; index < track.length; index += 1) {
      const speed = (track[index].x - track[index - 1].x) / DT;
      assert.ok(Math.abs(speed - Sim.HORSE.speed) < 1e-6, "his speed never drops");
      assert.equal(track[index].y, run.world.ground);
      assert.equal(track[index].mode, "run");
    }
    assert.deepEqual(
      run.events.filter((event) => event.actor === "rider").map((event) => event.type),
      ["enter", "exit"],
    );
    assert.deepEqual(plain(run.sim.actors[0].entry), {
      x: -Sim.HORSE.half - 8,
      y: run.world.ground,
      speed: Sim.HORSE.speed,
    });
    assert.equal(run.sim.actors.filter((actor) => actor.kind === "horse").length, 1);
  }
  // Round four's rate: 390 sheet px a second, seven poses of 83 ms.
  assert.deepEqual(plain(Sim.HORSE), { speed: 390, half: 26, delay: 0.2, pose: 0.083 });
});

test("the rider kicks up dust on every stride", () => {
  const sim = newSim("desktop");
  Sim.addHorse(sim);
  let strides = 0;
  let before = 0;
  while (!sim.done()) {
    sim.advance(Sim.STEP);
    const now = sim.particles.filter((p) => p.kind === "dust").length;
    if (now > before) strides += 1;
    before = now;
  }
  // 1.8 s on screen at 0.58 s a stride.
  assert.ok(strides >= 3);
});

// ---------------------------------------------------------------- the event

test("the alert opens when the flash ends, exactly as in the live event", async () => {
  const live = await readHomeScript("eventPrompts");
  assert.match(live, /await triggerWallBreachFlash\(\);/);
  assert.match(live, /showWallBreachWindow\(reducedMotion\);/);
});

for (const screen of MAIN) {
  test(`${screen} event: Eren opens on I, the flare fires among zips, all leave`, () => {
    const run = runEvent(screen);
    const squad = squadOf(screen);
    const entries = eventsOf(run, "enter").filter((event) => event.actor !== "rider");
    assert.deepEqual(
      entries.map((event) => event.actor),
      squad.map((line) => line.id),
    );
    // Eren's first crossing is the long carry with the late hook, at 1.5×; Armin
    // follows onto the alert.
    assert.deepEqual(
      squad.slice(0, 2).map((line) => [line.role, line.pattern, line.speed]),
      [
        ["eren", "I", 1.5],
        ["armin", "B", 1.55],
      ],
    );
    assert.equal(
      squad.findIndex((line) => line.role === "eren"),
      0,
    );
    assert.deepEqual(
      eventsOf(run, "hook", "eren-I").map((hook) => hook.on),
      ["edge"],
    );
    // The pattern is flown as approved: the same crossing in two thirds of the time.
    const own = crossingOf(runPattern("I", screen), "I");
    assert.ok(Math.abs(crossingOf(run, "eren-I") * 1.5 - own) < 0.02, `I takes ${own} s at 1×`);
    assert.equal(eventsOf(run, "hook", "armin-B")[0].on, "alert");
    // All ten letters are flown.
    assert.deepEqual([...new Set(squad.map((line) => line.pattern))].sort(), LETTERS);
    for (const line of squad) assertFlight(run, line.id, `${screen} ${line.id}`);
    assert.deepEqual(grounded(run), []);

    // Armin lands, fires the flare and grapples away while fast scouts pass.
    const [landed] = eventsOf(run, "land-window", "armin-B");
    const [flare] = eventsOf(run, "flare");
    const away = eventsOf(run, "hook", "armin-B").at(-1);
    // His stand and shot keep round four's beats on his own clock, at 1.55×.
    const armin = squad[1].speed;
    assert.ok(Math.abs(flare.time - landed.time - Sim.FLARE_BEATS[1][1] / armin) < 2 * Sim.STEP);
    assert.ok(away.time > flare.time + 0.8 / armin);
    const zips = squad.filter((line) => patternOf(line).cls === "zip");
    const passing = zips.filter((line) =>
      onScreen(run, line.id).some((point) => point.t > landed.time && point.t < away.time),
    );
    assert.ok(passing.length >= 1, "a zip crosses during the flare");

    // About eight seconds from the alert opening to the last scout out, and the
    // gas it leaves is gone inside twelve.
    const lastExit = lastExitOf(run);
    assert.ok(lastExit > 7.5 && lastExit < 8.3, `last exit at ${lastExit.toFixed(2)} s`);
    const over = run.frames.at(-1).t;
    assert.ok(over > lastExit + Sim.GAS.life[0] && over < 12, `over at ${over.toFixed(2)} s`);
    assert.equal(run.sim.particles.length, 0);
    assert.ok(run.sim.actors.every((actor) => actor.mode === "gone"));
  });

  test(`${screen} event: Mikasa lands on the alert once Armin has left, holds it until the rest are out, and leaves last`, () => {
    const run = runEvent(screen);
    const squad = squadOf(screen);
    const win = alertOf(screen);
    // One Mikasa, on the landing pattern: she crosses nowhere else.
    const [line, ...more] = squad.filter((scout) => scout.role === "mikasa");
    assert.deepEqual(
      [line.id, line.pattern, line.special, more.length],
      [LOOKOUT, "B", "lookout", 0],
    );
    const standing = (id) => run.tracks[id].filter((point) => point.surface === "window");
    const [enter] = eventsOf(run, "enter", LOOKOUT);
    const [landed] = eventsOf(run, "land-window", LOOKOUT);
    // She starts in as Armin jumps off, and lands with him off the screen.
    const jumped = standing("armin-B").at(-1).t;
    assert.ok(enter.time > jumped && enter.time < jumped + 0.25, `in at ${enter.time}`);
    assert.ok(landed.time > eventsOf(run, "exit", "armin-B")[0].time);
    // Her way in is the pattern's, at her place's speed.
    const way = Sim.patternOf("B").hooks[0].approach.time;
    assert.ok(Math.abs((landed.time - enter.time) * line.speed - way) < 0.06);
    assert.equal(eventsOf(run, "hook", LOOKOUT)[0].on, "alert");
    // Feet on the alert's top edge, between its sides, for the whole stand,
    const stand = standing(LOOKOUT);
    for (const point of stand) {
      assert.ok(Math.abs(point.y + STAND - win.top) < 1e-6, "feet on the alert's top edge");
      assert.ok(point.x >= win.left + Sim.LEDGE && point.x <= win.right - Sim.LEDGE);
    }
    // which ends within a frame of the last other figure leaving the screen.
    const others = eventsOf(run, "exit").filter((event) => event.actor !== LOOKOUT);
    assert.equal(others.length, squad.length);
    const lastOther = Math.max(...others.map((event) => event.time));
    const letGo = stand.at(-1).t;
    assert.ok(Math.abs(letGo - lastOther) <= DT + 1e-9, `${letGo} against ${lastOther}`);
    assert.ok(letGo - landed.time > 2.5, `she stands ${letGo - landed.time} s`);
    for (const point of run.tracks[LOOKOUT].filter((point) => point.t > letGo))
      assert.equal(point.surface, null);
    // The stand is the idle loop at the Credits window's pace: half a second a frame.
    const poses = [];
    for (const point of stand) {
      if (poses.at(-1)?.pose === point.pose) poses.at(-1).frames += 1;
      else poses.push({ pose: point.pose, frames: 1 });
    }
    assert.deepEqual(
      poses.map((held) => held.pose),
      poses.map((_, index) => (index === 0 ? "stride" : index % 2 ? "stand" : "stand2")),
    );
    assert.ok(poses.length >= 6);
    for (const held of poses.slice(2, -1)) assert.ok(Math.abs(held.frames * DT - 0.5) <= DT + 1e-9);
    // Then she hooks the right edge and is the last out, at her place's speed:
    // as long from the jump as the same scout flown alone.
    assert.equal(eventsOf(run, "hook", LOOKOUT).at(-1).on, "edge");
    const [exit] = eventsOf(run, "exit", LOOKOUT);
    assert.equal(eventsOf(run, "exit").at(-1).actor, LOOKOUT);
    const lone = runPattern("B", screen, { special: "lookout", speed: line.speed });
    const loneOut =
      eventsOf(lone, "exit")[0].time -
      lone.tracks.B.filter((point) => point.surface === "window").at(-1).t;
    assert.ok(
      Math.abs(exit.time - letGo - loneOut) <= 2 * DT,
      `${exit.time - letGo} and ${loneOut}`,
    );
  });

  test(`${screen} event: patterns and speeds are interspersed, every character has a slow pass`, () => {
    const run = runEvent(screen);
    const squad = squadOf(screen);
    const classes = squad.map((line) => patternOf(line).cls);
    for (let index = 2; index < classes.length; index += 1)
      assert.ok(
        new Set(classes.slice(index - 2, index + 1)).size > 1,
        `entries ${index - 1} to ${index + 1} are not all ${classes[index]}`,
      );
    assert.equal(new Set(squad.map((line) => line.pattern)).size, 10);
    assert.ok(classes.filter((cls) => cls === "zip").length >= 3);
    // Zips come between slower fliers, never bunched at one end.
    const zipAt = classes.flatMap((cls, index) => (cls === "zip" ? [index] : []));
    assert.ok(zipAt[0] <= 3 && zipAt.at(-1) >= classes.length - 5);
    assert.equal(new Set(squad.map((line) => line.id)).size, squad.length);

    for (const name of Art.SCOUTS) {
      const slow = squad.filter((line) => line.role === name && patternOf(line).cls !== "zip");
      assert.ok(slow.length >= 1, `${name} has a slow pass`);
      // Slow by its pattern: at its own speed the pass shows for 1.3 s of the pattern's time.
      const seen = onScreen(run, slow[0].id);
      assert.ok(
        (seen.at(-1).t - seen[0].t) * slow[0].speed > 1.3,
        `${name}'s slow pass is a slow pattern`,
      );
    }
    // Nobody is on screen twice at once, and no two fliers share a path.
    const spans = squad.map((line) => {
      const seen = onScreen(run, line.id);
      return { ...line, from: seen[0].t, to: seen.at(-1).t };
    });
    for (const a of spans)
      for (const b of spans)
        if (a.id < b.id && a.role === b.role)
          assert.ok(a.to < b.from || b.to < a.from, `${a.id} and ${b.id} overlap`);
    const close = {};
    for (const frame of run.frames) {
      const live = frame.actors.filter(
        (actor) => actor.kind === "scout" && actor.x > 0 && actor.x < run.world.W,
      );
      for (const a of live)
        for (const b of live)
          if (a.id < b.id && Math.hypot(a.x - b.x, a.y - b.y) < 34)
            close[`${a.id}~${b.id}`] = (close[`${a.id}~${b.id}`] ?? 0) + DT;
    }
    assert.deepEqual(
      Object.entries(close).filter(([, seconds]) => seconds > 0.2),
      [],
    );
  });

  test(`${screen} event: hooks bite the screen's edges and the alert, most in the top third`, () => {
    const run = runEvent(screen);
    const hooks = eventsOf(run, "hook");
    const { W, H } = run.world;
    for (const hook of hooks) {
      assert.ok(["alert", "edge", "top"].includes(hook.on));
      if (hook.on === "top") assert.equal(hook.y, 1);
      if (hook.on === "edge") assert.equal(hook.x, W - 1);
    }
    const high = hooks.filter((hook) => hook.y <= H / 3);
    // Three in four on the desktop. On the phone it is nine of eighteen where
    // round six had nine of fifteen: the three more are the lookout's two on
    // the alert and its way out, and the late low hook of Eren's I.
    const share = { desktop: 0.7, phone: 0.5 }[screen];
    assert.ok(
      high.length >= 9 && high.length / hooks.length >= share,
      `${high.length} of ${hooks.length}`,
    );
    // Two fliers hook near the top right corner and swing on it.
    const swingers = new Set(
      hooks
        .filter((hook) => hook.on === "top" && hook.x >= 0.8 * W)
        .filter((hook) => run.tracks[hook.actor].some((p) => p.wire?.swing && p.wire.x === hook.x))
        .map((hook) => hook.actor),
    );
    assert.ok(swingers.size >= 2, `${[...swingers]} swing from the top right`);
    for (const id of swingers) {
      const held = run.tracks[id].filter((point) => point.wire?.state === "held");
      const drop = Math.max(...held.map((point) => point.y)) - held[0].y;
      assert.ok(drop > 12, `${id} swings ${drop.toFixed(0)} px down under its hook`);
    }
  });
}

test("the phone flies the same squad in the same order with fewer copies", () => {
  const wide = Sim.schedule(false);
  const narrow = Sim.schedule(true);
  assert.equal(wide.length, Sim.SQUAD.length);
  assert.ok(narrow.length < wide.length && narrow.length >= 10);
  assert.deepEqual(
    narrow.map((line) => line.id),
    wide.filter((line) => !line.wide).map((line) => line.id),
  );
  assert.deepEqual(plain(Sim.schedule()), plain(wide));
  // Speeds are proportional to the screen's width: the crossings take as long.
  for (const letter of ["C", "E"]) {
    const [desktop, phone] = MAIN.map((screen) => {
      const run = runPattern(letter, screen);
      return eventsOf(run, "exit")[0].time - eventsOf(run, "enter")[0].time;
    });
    assert.ok(Math.abs(desktop - phone) < 0.35, `${letter}: ${desktop} s and ${phone} s`);
  }
});

test("the event is the same every time; a seed only changes the smoke", () => {
  const paths = (run) => run.frames.map((frame) => frame.actors.map((a) => [a.x, a.y, a.pose]));
  const first = runEvent("desktop", { seed: 7 });
  assert.deepEqual(plain(runEvent("desktop", { seed: 7 }).events), plain(first.events));
  const other = runEvent("desktop", { seed: 8 });
  const length = Math.min(first.frames.length, other.frames.length) - 200;
  assert.deepEqual(paths(other).slice(0, length), paths(first).slice(0, length));
  assert.notDeepEqual(
    other.frames.slice(0, length).map((frame) => frame.gas),
    first.frames.slice(0, length).map((frame) => frame.gas),
  );
});

test("an alert that is closed mid-run, dragged, or never opens still ends the event", () => {
  // The last three fall in the lookout's approach and her stand.
  const cases = [
    () => "closed",
    (time) => (time < 2.6 ? "open" : "closed"),
    (time) => (time < 3 ? "open" : { dx: 40, dy: -25 }),
    (time) => (time < 4.4 ? "open" : "closed"),
    (time) => (time < 5.5 ? "open" : "closed"),
    (time) => (time < 5.5 ? "open" : { dx: -30, dy: 20 }),
  ];
  for (const screen of MAIN) {
    for (const alertAt of cases) {
      const run = runEvent(screen, { alertAt });
      assert.ok(run.sim.actors.every((actor) => actor.mode === "gone"));
      assert.ok(run.frames.at(-1).t < 20);
      assert.deepEqual(grounded(run), []);
    }
  }
});

test("the lookout goes with a dragged alert, and leaves at once when it closes or leaves her no room", () => {
  for (const screen of MAIN) {
    const still = runEvent(screen);
    const landed = eventsOf(still, "land-window", LOOKOUT)[0].time;
    const lastOtherOf = (run) =>
      Math.max(
        ...eventsOf(run, "exit")
          .filter((event) => event.actor !== LOOKOUT)
          .map((event) => event.time),
      );
    const lastOther = lastOtherOf(still);
    // A second into her stand, between two frames.
    const at = landed + 1 + Sim.STEP / 2;
    const standing = (run) => run.tracks[LOOKOUT].filter((point) => point.surface === "window");
    const rest = standing(still).at(-1);

    // Dragged, twice: she keeps her place on it and her feet on its top edge.
    const shift = (time) =>
      time < at ? "open" : time < at + 0.6 ? { dx: -24, dy: 30 } : { dx: 16, dy: -40 };
    const dragged = runEvent(screen, { alertAt: shift });
    assert.deepEqual(eventsOf(dragged, "bail", LOOKOUT), [], `${screen}: she is not thrown off`);
    for (const point of standing(dragged)) {
      // A frame is flown on the alert as it stood when the frame began.
      const moved = shift(point.t - DT);
      const win = alertOf(screen, moved === "open" ? {} : moved);
      assert.ok(Math.abs(point.y + STAND - win.top) < 1e-6, `${screen}: feet at ${point.t}`);
      assert.ok(point.x >= win.left + Sim.LEDGE - 1e-9 && point.x <= win.right - Sim.LEDGE + 1e-9);
    }
    const end = standing(dragged).at(-1);
    assert.ok(Math.abs(end.x - (rest.x + 16)) < 1e-6, "she keeps her place along it");
    // She still waits for the rest, whose hooks find the alert where it now is, and leaves last.
    assert.ok(Math.abs(end.t - lastOtherOf(dragged)) <= DT + 1e-9, `${screen}: ${end.t}`);
    assert.ok(end.t - landed > 2.5);
    assert.equal(eventsOf(dragged, "exit").at(-1).actor, LOOKOUT);

    // Closed, or dragged too near the top to stand on: she hooks out within a frame.
    for (const change of ["closed", { dx: 0, dy: Sim.STAND_ROOM - 1 - alertOf(screen).top }]) {
      const run = runEvent(screen, { alertAt: (time) => (time < at ? "open" : change) });
      const [bail] = eventsOf(run, "bail", LOOKOUT);
      assert.ok(bail.time >= at && bail.time <= at + DT + 2 * Sim.STEP, `${screen}: ${bail.time}`);
      assert.ok(standing(run).at(-1).t <= at + DT);
      const [exit] = eventsOf(run, "exit", LOOKOUT);
      assert.ok(exit.time < lastOther, "she does not wait for the rest");
      assert.ok(run.sim.actors.every((actor) => actor.mode === "gone"));
      assert.deepEqual(grounded(run), []);
    }
    // With just enough room left, she stays.
    const edge = { dx: 0, dy: Sim.STAND_ROOM - alertOf(screen).top };
    const stays = runEvent(screen, { alertAt: (time) => (time < at ? "open" : edge) });
    assert.deepEqual(eventsOf(stays, "bail", LOOKOUT), []);
  }
});

test("a lookout's stand runs on the event's clock: no shorter for her speed, a beat at the least", () => {
  const { rest } = Sim.patternOf("B");
  const runs = [1, 1.85, 2.25].map((speed) => {
    const sim = newSim("desktop");
    const scout = Sim.addScout(sim, {
      id: "B",
      role: "mikasa",
      pattern: "B",
      special: "lookout",
      speed,
    });
    Sim.addScout(sim, { id: "late", role: "levi", pattern: "E", delay: 4 });
    const run = fly(sim, "desktop");
    const stand = run.tracks.B.filter((point) => point.surface === "window");
    // While she stands her clock is the event's: four steps of it to a frame.
    for (let index = 1; index < stand.length; index += 1)
      assert.equal(stand[index].tick - stand[index - 1].tick, 4, `at ${speed}×`);
    // In flight it runs `speed` times as fast.
    const flying = run.tracks.B.filter((point) => !point.surface && point.t < stand[0].t - DT);
    const pace = (flying.at(-1).tick - flying[0].tick) / (flying.length - 1) / 4;
    assert.ok(Math.abs(pace - speed) < 0.02, `flies at ${pace}`);
    assert.equal(scout.mode, "gone");
    return { end: stand.at(-1).t, gone: eventsOf(run, "exit", "late")[0].time };
  });
  // Whatever her speed, the stand ends as the other scout leaves the screen.
  for (const { end, gone } of runs)
    assert.ok(Math.abs(end - gone) <= DT + 1e-9, `${end} and ${gone}`);
  assert.ok(runs[0].gone > 4.5);
  // Alone, she stands the pattern's beat in the event's seconds, not her own.
  for (const speed of [1, 2.25]) {
    const run = runPattern("B", "desktop", { special: "lookout", speed });
    const stand = run.tracks.B.filter((point) => point.surface === "window");
    assert.ok(Math.abs(stand.length * DT - rest) <= 2 * DT, `${stand.length * DT} s at ${speed}×`);
    // A plain scout's beat shortens with its speed.
    const plainStand = runPattern("B", "desktop", { speed }).tracks.B.filter(
      (point) => point.surface,
    );
    assert.ok(Math.abs(plainStand.length * DT - rest / speed) <= 2 * DT);
  }
});

test("the sim gives up by its time limit even if nothing can leave", () => {
  const sim = newSim("desktop");
  const scout = Sim.addScout(sim, { role: "eren", pattern: "C", delay: 1000 });
  Sim.fireFlare(sim, 100, 100);
  let calls = 0;
  while (!sim.done()) {
    sim.advance(1);
    calls += 1;
    assert.ok(calls < 200);
  }
  // Half a second before the limit everything is cleared, and the run is over.
  assert.ok(sim.time > Sim.TIME_LIMIT - 0.5 && sim.time < Sim.TIME_LIMIT);
  assert.equal(scout.mode, "gone");
  assert.equal(sim.particles.length, 0);
  // One call never steps more than a quarter second, so a stalled tab cannot leap.
  assert.ok(calls > (Sim.TIME_LIMIT - 0.5) / 0.25 - 1);
  assert.equal(newSim("desktop").done(), false);
});

// ---------------------------------------------------------------- the smoke

test("gas is seeded, bounded and counted", () => {
  const gasOf = (seed) => runEvent("desktop", { seed }).frames.map((frame) => frame.gas);
  const first = gasOf(3);
  assert.deepEqual(gasOf(3), first);
  assert.notDeepEqual(gasOf(4), first);
  const most = Math.max(...first);
  assert.ok(most > 150 && most <= Sim.GAS.cap, `at most ${most} puffs at once`);

  const cap = Sim.GAS.cap;
  Sim.GAS.cap = 40;
  try {
    const sim = newSim("desktop");
    for (const line of Sim.schedule(false)) Sim.addScout(sim, line);
    let most = 0;
    while (!sim.done()) {
      sim.advance(DT);
      const gas = sim.particles.filter((p) => p.kind === "gas").length;
      assert.equal(gas, sim.gasCount);
      most = Math.max(most, gas);
    }
    assert.equal(most, 40);
    assert.equal(sim.gasCount, 0);
  } finally {
    Sim.GAS.cap = cap;
  }
});

/** Every gas puff one scout leaves, flown alone a step at a time: as born, and how long it showed. */
const puffsOf = (letter, screen, speed = 1) => {
  const sim = newSim(screen);
  Sim.addScout(sim, { id: letter, role: "levi", pattern: letter, speed });
  const seen = new Map();
  let most = 0;
  while (!sim.done()) {
    sim.advance(Sim.STEP);
    most = Math.max(most, sim.gasCount);
    for (const p of sim.particles) {
      if (p.kind !== "gas") continue;
      if (!seen.has(p)) seen.set(p, { born: { ...p, age: 0 }, first: sim.time });
      seen.get(p).last = sim.time;
    }
  }
  const puffs = [...seen.values()];
  return {
    born: puffs.map(({ born }) => born),
    shown: puffs.map(({ first, last }) => last - first),
    laid: puffs.at(-1).first - puffs[0].first,
    most,
  };
};

test("a puff is one of the soot event's blobs: a size, a drift back and a life of its own", () => {
  // The numbers the report sets against the soot event's.
  assert.deepEqual(
    plain({
      life: Sim.GAS.life,
      size: Sim.GAS.size,
      big: Sim.GAS.big,
      drift: Sim.GAS.drift,
      shapes: Sim.GAS.shapes,
      cap: Sim.GAS.cap,
    }),
    { life: [2.2, 3.4], size: [11, 22], big: [24, 32], drift: [14, 54], shapes: 6, cap: 520 },
  );
  assert.equal(Sim.GAS.shapes, Smoke.SHEET.shapes);
  const within = (value, [low, high]) => value >= low && value <= high;
  const { born } = puffsOf("E", "desktop");
  assert.ok(born.length > 40, `${born.length} puffs`);
  for (const p of born) {
    assert.deepEqual(
      Object.keys(p).sort(),
      ["age", "by", "dx", "dy", "kind", "life", "shape", "size", "x", "y"],
      "round five's square puff fields are gone",
    );
    assert.equal(p.by, "E", "a puff is marked with the scout that let it out");
    assert.ok(within(p.life, Sim.GAS.life));
    assert.ok(within(p.size, Sim.GAS.size) || within(p.size, Sim.GAS.big));
    assert.ok(Number.isInteger(p.shape) && p.shape >= 0 && p.shape < Smoke.SHEET.shapes);
    // Blown back along a flat pass to the right, lifting a little.
    assert.ok(p.dx < 0, "drifts backwards");
    assert.ok(Math.hypot(p.dx, p.dy) <= Sim.GAS.drift[1] + 12);
  }
  // One in five is a large one, as in the soot event's trail.
  const large = born.filter((p) => p.size >= Sim.GAS.big[0]).length / born.length;
  assert.ok(large > 0.08 && large < 0.35, `${(large * 100).toFixed(0)} % are large`);
  assert.equal(new Set(born.map((p) => p.shape)).size, Smoke.SHEET.shapes);
  // Seeded variation: sizes, lives and drifts all differ puff to puff.
  for (const key of ["size", "life", "dx", "dy"])
    assert.ok(new Set(born.map((p) => p[key].toFixed(3))).size > born.length / 3, key);
});

test("smoke keeps the event's clock: a faster scout leaves the same puffs, and each lives as long", () => {
  for (const letter of ["C", "E", "G"]) {
    // One scout and no rider, so nothing else draws from the seeded stream.
    const slow = puffsOf(letter, "desktop");
    for (const speed of [1.5, 1.85, 2.25]) {
      const fast = puffsOf(letter, "desktop", speed);
      const label = `${letter} at ${speed}×`;
      // Puffs for the distance flown do not fall as the speed rises: on the same
      // path, they are the very same puffs in the very same places.
      assert.deepEqual(fast.born, slow.born, `${label} leaves as full a trail`);
      // Each shows for its own life in the event's seconds, whatever the scout's speed.
      fast.shown.forEach((seconds, index) => {
        const late = fast.born[index].life - seconds;
        assert.ok(late >= -1e-9 && late <= 2 * Sim.STEP, `${label} puff ${index}: ${late}`);
      });
      // The trail is laid in that much less time, so more of it is in the air at once.
      assert.ok(Math.abs(fast.laid * speed - slow.laid) < 4 * Sim.STEP * speed, label);
      assert.ok(fast.most >= slow.most, `${label}: ${fast.most} at once, ${slow.most} at 1×`);
    }
  }
});

test("the most smoke in the air stays under the cap, so no trail is cut short", () => {
  const peaks = {};
  for (const screen of PLACED) {
    for (const seed of [1, 2, 3, 7]) {
      const most = Math.max(...runEvent(screen, { seed }).frames.map((frame) => frame.gas));
      assert.ok(most < Sim.GAS.cap, `${screen} seed ${seed}: ${most} puffs`);
      peaks[screen] = Math.max(peaks[screen] ?? 0, most);
    }
  }
  // The frame-time budget is measured against this much smoke at 1280×800.
  assert.ok(peaks.desktop > 320, `desktop peaks at ${peaks.desktop}`);
});

test("smoke animation data describes six three-level blobs with the approved white palette", () => {
  assert.deepEqual(plain(Smoke.SHEET), { width: 96, height: 48, shapes: 6 });
  assert.deepEqual(plain(Smoke.LEVEL), { clear: 0, rim: 1, body: 2, core: 3 });
  assert.deepEqual(plain(Smoke.DITHER), { body: 0.85, rim: 0.4 });
  // One look, the white the owner chose: the soot event's three steps in round five's whites.
  assert.deepEqual(plain(Smoke.SHADES), [
    [138, 148, 160, 0.55],
    [217, 222, 227, 0.8],
    [255, 255, 255, 0.95],
  ]);
  const [rim, body, core] = plain(Smoke.SHADES);
  for (const shade of [rim, body, core]) assert.ok(Math.min(...shade.slice(0, 3)) > 120);
  assert.ok(rim[3] < body[3] && body[3] < core[3] && core[3] <= 1);
  // The black look and the switch between the two are gone from the draft.
  assert.equal(Smoke.LOOKS, undefined);
  const draft = ["scout-smoke.js", "wall-breach.js", "scout-sim.js"]
    .map((file) => fs.readFileSync(new URL(file, DIR), "utf8"))
    .join("");
  assert.doesNotMatch(draft, /soot black|dataset\.smoke|dataset\.cap|Speed cap|rgba\(0, 0, 0/);
});

test("the sheet is built as the live soot event builds its own: the same cells from the same random numbers", () => {
  const live = fs.readFileSync(
    new URL("../scripts/home/events/soot-sprites.js", import.meta.url),
    "utf8",
  );
  const pick = (pattern) => {
    const found = live.match(pattern);
    assert.ok(found, `soot-sprites.js no longer has ${pattern}`);
    return found[0];
  };
  const code = [
    pick(/const SOOT_PUFF_CELLS = .*;\n/),
    pick(/const SOOT_PUFF_SHAPES = .*;\n/),
    pick(/const randomSootSpriteValue = .*;\n/),
    pick(/const renderSootPuffSheet = \([^\n]+\) => \{\n[\s\S]*?\n {2}\};\n/),
    "renderSootPuffSheet();",
  ].join("");
  const { width, height, shapes } = Smoke.SHEET;
  const levels = {
    "rgba(0, 0, 0, 0.16)": Smoke.LEVEL.rim,
    "rgba(0, 0, 0, 0.32)": Smoke.LEVEL.body,
    "rgba(0, 0, 0, 0.5)": Smoke.LEVEL.core,
  };
  const painted = new Array(width * shapes * height).fill(Smoke.LEVEL.clear);
  const canvas = {
    getContext: () => ({
      fillStyle: "",
      fillRect(x, y, w, h) {
        assert.deepEqual([w, h], [1, 1]);
        assert.ok(this.fillStyle in levels, this.fillStyle);
        painted[y * canvas.width + x] = levels[this.fillStyle];
      },
    }),
    toDataURL: () => "",
  };
  const page = { random: Sim.seeded(7), document: { createElement: () => canvas } };
  vm.createContext(page);
  vm.runInContext(`Math.random = random;\n${code}`, page, { filename: "soot-sprites.js" });
  assert.deepEqual([canvas.width, canvas.height], [width * shapes, height]);
  assert.deepEqual(painted, [...Smoke.buildSheet(Sim.seeded(7))]);
});

test("a puff swells, drifts and fades on the soot event's keyframes and easing", () => {
  const css = fs.readFileSync(new URL("../styles/home/random-events.css", import.meta.url), "utf8");
  const keyframes = css.match(/@keyframes soot-puff-drift \{[\s\S]*?\n\}/)[0];
  const stops = [...keyframes.matchAll(/(\d+)% \{([^}]*)\}/g)].map(([, at, rules]) => ({
    at: Number(at) / 100,
    opacity: Number(rules.match(/opacity: ([\d.]+)/)[1]),
    scale: Number(rules.match(/scale\(([\d.]+)\)/)?.[1]),
  }));
  assert.deepEqual(
    stops.map(({ at, opacity }) => [at, opacity]),
    plain(Smoke.DRIFT.fade),
  );
  assert.deepEqual([stops[0].scale, stops.at(-1).scale], plain(Smoke.DRIFT.scale));
  assert.deepEqual(plain(Smoke.DRIFT.scale), [0.45, 1.7]);
  assert.match(css, /animation: soot-puff-drift var\(--puff-duration\) ease-out /);
  // The soot puff is twice as wide as it is tall.
  assert.match(
    css,
    /\.soot-puff \{[^}]*height: var\(--puff-size\);[^}]*width: calc\(var\(--puff-size\) \* 2\);/,
  );

  // CSS ease-out is cubic-bezier(0, 0, 0.58, 1): found here by brute force.
  const bezier = (p) => {
    let best = 0;
    for (let s = 0; s <= 1; s += 1e-5)
      if (
        Math.abs(3 * (1 - s) * s * s * 0.58 + s ** 3 - p) <
        Math.abs(3 * (1 - best) * best * best * 0.58 + best ** 3 - p)
      )
        best = s;
    return 3 * (1 - best) * best * best + best ** 3;
  };
  assert.deepEqual(
    [Smoke.easeOut(-1), Smoke.easeOut(0), Smoke.easeOut(1), Smoke.easeOut(2)],
    [0, 0, 1, 1],
  );
  for (const p of [0.1, 0.25, 0.5, 0.75, 0.9])
    assert.ok(Math.abs(Smoke.easeOut(p) - bezier(p)) < 1e-4, `ease-out at ${p}`);
  assert.ok(Smoke.easeOut(0.5) > 0.6, "most of the swelling comes early");

  const puff = { x: 100, y: 50, dx: -40, dy: -10, life: 3, size: 20 };
  const at = (share) => plain(Smoke.frame({ ...puff, age: share * puff.life }));
  assert.deepEqual(at(0), { x: 100, y: 50, width: 18, height: 9, alpha: 0 });
  assert.deepEqual(at(1), { x: 60, y: 40, width: 68, height: 34, alpha: 0 });
  assert.deepEqual(at(2), at(1), "a puff past its life is drawn as at its end");
  assert.ok(Math.abs(at(0.14).alpha - 0.9) < 1e-9 && Math.abs(at(0.68).alpha - 0.74) < 1e-9);
  let before = at(0);
  for (let share = 0.02; share < 1; share += 0.02) {
    const now = at(share);
    assert.ok(Math.abs(now.width - 2 * now.height) < 1e-9);
    assert.ok(now.height > before.height && now.x < before.x && now.y < before.y);
    assert.ok(now.alpha > 0 && now.alpha <= 0.9 + 1e-9);
    // It brightens to the first keyframe and only thins from there.
    if (share > 0.16) assert.ok(now.alpha < before.alpha);
    else if (share < 0.14) assert.ok(now.alpha > before.alpha);
    before = now;
  }
});

test("gas follows the effort: the floor in free flight and on a slack wire, bursts on a pull", () => {
  const rate = (letter, when) => {
    const run = runPattern(letter, "desktop");
    const points = new Map(run.tracks[letter].map((point) => [point.t, point]));
    let born = 0;
    let seconds = 0;
    let flown = 0;
    for (let index = 1; index < run.frames.length; index += 1) {
      const point = points.get(run.frames[index].t);
      if (!point || !when(point)) continue;
      seconds += DT;
      flown += Math.hypot(point.vx, point.vy) * DT;
      born += Math.max(0, run.frames[index].gas - run.frames[index - 1].gas);
    }
    return { born, seconds, flown, rate: born / Math.max(seconds, DT), each: born / flown };
  };
  const { floor } = Sim.GAS;
  assert.equal(floor, 0.03);
  // With no wire and no push a scout still trails gas: the floor, a puff to 33 px, and no more.
  const free = rate("I", (p) => p.mode === "air" && !p.wire);
  assert.ok(free.seconds > 0.8 && free.flown > 300);
  assert.ok(Math.abs(free.born - floor * free.flown) <= 3, `${free.born} over ${free.flown} px`);
  const slack = rate("C", (p) => p.wire?.state === "held" && p.effort < 0.3);
  const pulled = rate("C", (p) => p.wire?.state === "held" && p.effort > 0.6);
  const zip = rate("E", (p) => p.wire?.state === "held");
  assert.ok(slack.seconds > 0.5 && pulled.seconds > 0.2);
  // A slack wire's trickle is under the floor, so it lets out the floor;
  assert.ok(Math.abs(slack.each - floor) < 0.012, `slack ${slack.each} a px`);
  // a pull and a zip let out more for the distance, well over it.
  assert.ok(pulled.each > 1.5 * floor, `pulled ${pulled.each} a px`);
  assert.ok(zip.each > 1.5 * floor, `zip ${zip.each} a px`);
  assert.ok(pulled.rate > 1.5 * slack.rate, `pulled ${pulled.rate.toFixed(0)} a second`);
  assert.ok(zip.rate > 3 * slack.rate, `zip ${zip.rate.toFixed(0)} a second`);
  // The flow surges: a zip's trail is uneven from one tenth of a second to the next.
  const run = runPattern("E", "desktop");
  const flying = run.frames.filter((frame) => frame.actors[0].mode !== "gone");
  const tenths = [];
  for (let index = 6; index < flying.length; index += 6)
    tenths.push(flying[index].gas - flying[index - 6].gas);
  assert.ok(Math.max(...tenths) > 2 * Math.max(1, Math.min(...tenths.slice(2))));
});

/**
 * The whole event a step at a time: every gas puff by the scout that let it
 * out, and each scout's path from its entry to its exit.
 */
const trailsOf = (screen, seed = 7) => {
  const sim = newSim(screen, seed);
  Sim.addHorse(sim);
  for (const line of Sim.schedule(SCREENS[screen].vw < 600)) Sim.addScout(sim, line);
  const seen = new Set();
  const puffs = {};
  const paths = {};
  while (!sim.done()) {
    sim.advance(Sim.STEP);
    for (const p of sim.particles) {
      if (p.kind !== "gas" || seen.has(p)) continue;
      seen.add(p);
      puffs[p.by] = puffs[p.by] ?? [];
      puffs[p.by].push({ x: p.x, y: p.y, t: sim.time });
    }
    for (const a of sim.actors) {
      if (a.kind !== "scout" || a.mode === "wait" || a.mode === "gone") continue;
      paths[a.id] = paths[a.id] ?? [];
      paths[a.id].push({ x: a.x, y: a.y, t: sim.time, standing: Boolean(a.surface) });
    }
  }
  return { puffs, paths, W: sim.world.W };
};

/**
 * One crossing's gas against its path: the distance flown, and of the flight
 * on screen the share within `reach` of a puff and the longest stretch that is not.
 */
const coverOf = (path, puffs, W, reach = 24) => {
  let flown = 0;
  let seen = 0;
  let covered = 0;
  let bare = 0;
  let longest = 0;
  for (let index = 1; index < path.length; index += 1) {
    const point = path[index];
    if (point.standing) continue;
    const length = Math.hypot(point.x - path[index - 1].x, point.y - path[index - 1].y);
    flown += length;
    if (point.x < 0 || point.x > W) continue;
    seen += length;
    const near = puffs.some((puff) => Math.hypot(puff.x - point.x, puff.y - point.y) <= reach);
    bare = near ? 0 : bare + length;
    if (near) covered += length;
    longest = Math.max(longest, bare);
  }
  return { flown, seen, share: covered / seen, longest };
};

test("every scout trails gas for the length of its flight: the floor for the distance, on every placed screen", () => {
  for (const screen of PLACED) {
    for (const seed of screen === "desktop" ? [7, 1, 2] : [7]) {
      const { puffs, paths, W } = trailsOf(screen, seed);
      const squad = squadOf(screen);
      // Every flier lets gas out and the rider none.
      assert.deepEqual(Object.keys(puffs).sort(), squad.map((line) => line.id).sort());
      for (const line of squad) {
        const label = `${screen} seed ${seed} ${line.id}`;
        const mine = puffs[line.id];
        const { flown, seen, share, longest } = coverOf(paths[line.id], mine, W);
        // Never fewer than the floor for the distance flown, less the last burst still owed.
        assert.ok(
          mine.length >= Sim.GAS.floor * flown - Sim.GAS.burst[1] - 1,
          `${label}: ${mine.length} puffs over ${flown.toFixed(0)} px`,
        );
        // On screen the trail runs the whole way: nine tenths of the path has a
        // puff within 24 px, and no stretch of 40 px has none.
        assert.ok(seen > 0.8 * W, label);
        assert.ok(share >= 0.9, `${label}: ${(share * 100).toFixed(0)} % of its path`);
        assert.ok(longest < 40, `${label}: ${longest.toFixed(0)} px bare`);
        // None while standing: the gas owed for the way in is let out on landing.
        const stood = paths[line.id].filter((point) => point.standing);
        if (!stood.length) continue;
        const [from, to] = [stood[0].t, stood.at(-1).t];
        assert.ok(to - from > 0.5, label);
        assert.deepEqual(
          mine.filter((puff) => puff.t > from + 2 * Sim.STEP && puff.t <= to),
          [],
          `${label} lets out no gas standing`,
        );
      }
    }
  }
  // The two who stand: Armin and the lookout.
  const { paths } = trailsOf("desktop");
  assert.deepEqual(
    Object.keys(paths).filter((id) => paths[id].some((point) => point.standing)),
    ["armin-B", LOOKOUT],
  );
});

test("poses follow the wire and each is held 70 ms or more", () => {
  for (const screen of MAIN) {
    for (const letter of LETTERS) {
      const track = runPattern(letter, screen, { special: "flare" }).tracks[letter];
      const runs = [];
      for (const point of track) {
        const state = point.surface ? "stand" : (point.wire?.state ?? "free");
        if (runs.length && runs.at(-1).pose === point.pose) runs.at(-1).to = point.t;
        else runs.push({ pose: point.pose, from: point.t, to: point.t, state });
      }
      // Sampled sixty times a second, a 70 ms pose shows for four frames or more.
      for (const run of runs.slice(1, -1))
        assert.ok(run.to - run.from + DT >= Sim.POSE_MIN - DT, `${letter} ${run.pose}`);
      const posesIn = (state) => new Set(runs.filter((r) => r.state === state).map((r) => r.pose));
      assert.ok(posesIn("shot").has("odm3"), `${screen} ${letter} fires its hooks`);
      const held = posesIn("held");
      assert.ok(held.has("odm1") && (held.has("odm0") || held.has("odm2")));
      // On a wire the gas streak flickers every 110 to 120 ms.
      const cycle = runs.filter((r) => r.state === "held").slice(1, -1);
      const spans = cycle.map((r) => r.to - r.from + DT).sort((a, b) => a - b);
      const median = spans[Math.floor(spans.length / 2)];
      assert.ok(median >= 0.07 && median <= 0.135, `${screen} ${letter} holds ${median}`);
    }
  }
  const landing = runPattern("B", "desktop", { special: "flare" }).tracks.B;
  const poses = landing.filter((point) => point.surface).map((point) => point.pose);
  assert.deepEqual([...new Set(poses)], ["stride", "stand", "flareRaise", "flareAim", "flareFire"]);
  const rest = runPattern("B", "desktop").tracks.B.filter((point) => point.surface);
  assert.deepEqual([...new Set(rest.map((point) => point.pose))], ["stride", "stand", "stand2"]);
  assert.ok(Math.abs(rest.length * DT - Sim.patternOf("B").rest) < 0.05);
  // A brief stand bobs every 134 ms; the lookout's idle loop is the Credits window's.
  assert.deepEqual([Sim.STAND_POSE, plain(Sim.LOOKOUT)], [0.134, { pose: 0.5 }]);
  const idle = runPattern("B", "desktop", { special: "lookout" }).tracks.B.filter((p) => p.surface);
  assert.deepEqual([...new Set(idle.map((point) => point.pose))], ["stride", "stand", "stand2"]);
  const count = (track) => track.filter((point, index) => point.pose !== track[index - 1]?.pose);
  assert.ok(count(rest).length >= 5 && count(idle).length === 3);
});

test("the flare: round four's beats, one round, a trail that clears", () => {
  assert.deepEqual(plain(Sim.FLARE_BEATS), [
    ["stand", 0.12],
    ["flareRaise", 0.25],
    ["flareAim", 0.38],
    ["flareFire", 0.88],
    ["flareAim", 0.99],
    ["flareRaise", 1.1],
  ]);
  const sim = newSim("desktop");
  Sim.fireFlare(sim, 200, 200);
  assert.deepEqual(plain(sim.drain().map((event) => event.type)), ["flare"]);
  let smoke = 0;
  let rounds = 0;
  let highest = 200;
  while (sim.particles.length && sim.time < 10) {
    sim.advance(DT);
    smoke = Math.max(smoke, sim.particles.filter((p) => p.kind === "smoke").length);
    rounds = Math.max(rounds, sim.particles.filter((p) => p.kind === "flare").length);
    for (const p of sim.particles) if (p.kind === "flare") highest = Math.min(highest, p.y);
  }
  assert.equal(rounds, 1);
  // The whole trail hangs at once: the round is out of the screen before the first puff thins.
  assert.equal(smoke, Math.floor(200 / Sim.FLARE.every) + 1);
  assert.ok(highest < 0, "the round climbs out of the screen");
  assert.equal(sim.particles.length, 0);
  assert.ok(sim.time > 2.5 && sim.time < 4);
});

test("seeded random is repeatable and in range", () => {
  const a = Sim.seeded(42);
  const b = Sim.seeded(42);
  const values = Array.from({ length: 200 }, () => a());
  assert.deepEqual(
    values,
    Array.from({ length: 200 }, () => b()),
  );
  assert.ok(values.every((value) => value >= 0 && value < 1));
  assert.notEqual(Sim.seeded(1)(), Sim.seeded(2)());
  assert.equal(Sim.seeded(0)(), Sim.seeded(1)());
});

function decodePng(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.equal(png[24], 8);
  const channels = png[25] === 6 ? 4 : 1;
  let palette;
  let alpha;
  const chunks = [];
  for (let i = 8; i < png.length; ) {
    const length = png.readUInt32BE(i);
    if (png.toString("ascii", i + 4, i + 8) === "IDAT")
      chunks.push(png.subarray(i + 8, i + 8 + length));
    if (png.toString("ascii", i + 4, i + 8) === "PLTE")
      palette = png.subarray(i + 8, i + 8 + length);
    if (png.toString("ascii", i + 4, i + 8) === "tRNS") alpha = png.subarray(i + 8, i + 8 + length);
    i += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const out = Buffer.alloc(width * height * channels);
  const stride = width * channels;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= channels ? out[i - channels] : 0;
      const b = y ? out[i - stride] : 0;
      const c = y && x >= channels ? out[i - stride - channels] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      const predict =
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? Math.floor((a + b) / 2)
                : pa <= pb && pa <= pc
                  ? a
                  : pb <= pc
                    ? b
                    : c;
      out[i] = (raw[y * (stride + 1) + x + 1] + predict) & 255;
    }
  }
  if (channels === 4) return out;
  const rgba = Buffer.alloc(width * height * 4);
  out.forEach((index, i) => {
    rgba[i * 4] = palette[index * 3];
    rgba[i * 4 + 1] = palette[index * 3 + 1];
    rgba[i * 4 + 2] = palette[index * 3 + 2];
    rgba[i * 4 + 3] = alpha?.[index] ?? 255;
  });
  return rgba;
}
