import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import "../scripts/home/events/scout-art.js";

const ROOT = new URL("../", import.meta.url).pathname;
const STRIPS = Object.entries(globalThis.WallBreachScoutArt.FRAMES).map(([name, poses]) => {
  const frames = poses.idle;
  const left = Math.max(...frames.map((f) => f.anchor[0]));
  const top = Math.max(...frames.map((f) => f.anchor[1]));
  return {
    name,
    frames,
    left,
    top,
    width: 2 * Math.ceil((left + Math.max(...frames.map((f) => f.rect[2] - f.anchor[0]))) / 2),
    height: 2 * Math.ceil((top + Math.max(...frames.map((f) => f.rect[3] - f.anchor[1]))) / 2),
  };
});

const html = fs.readFileSync(path.join(ROOT, "home.html"), "utf8");
const rows = [
  ...html.matchAll(
    /<p class="credits-line credits-art-line" data-art-credit="([^"]+)">([\s\S]*?)<\/p>/g,
  ),
];

test("nine scout credits have idle strips and the source attribution", () => {
  for (const strip of STRIPS) {
    const row = rows.find((r) => r[1] === strip.name)?.[2];
    assert.ok(row);
    assert.ok(row.includes("Senran no Samurai Kingdom, Characters - Attack on Titan"));
    assert.ok(
      row.includes(
        'href="https://www.spriters-resource.com/mobile/senransamuraikingdom/" target="_blank" rel="noreferrer"',
      ),
    );
    assert.ok(fs.existsSync(path.join(ROOT, `assets/random-events/scouts/${strip.name}-idle.png`)));
  }
});

test("strips contain every full frame aligned to one anchor, in equal even cells", () => {
  for (const strip of STRIPS) {
    const bytes = fs.readFileSync(
      path.join(ROOT, `assets/random-events/scouts/${strip.name}-idle.png`),
    );
    assert.equal(bytes.readUInt32BE(16), strip.width * strip.frames.length);
    assert.equal(bytes.readUInt32BE(20), strip.height);
    assert.equal(strip.width % 2, 0);
    assert.equal(strip.height % 2, 0);
    for (const frame of strip.frames) {
      const x = strip.left - frame.anchor[0];
      const y = strip.top - frame.anchor[1];
      assert.ok(x >= 0 && y >= 0);
      assert.ok(x + frame.rect[2] <= strip.width);
      assert.ok(y + frame.rect[3] <= strip.height);
    }
  }
});
