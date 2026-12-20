/**
 * Regenerates the Onett car's runtime art from the two archived Melee frames.
 *
 *   node docs/assets-src/random-events/onett/build-art.mjs           # write
 *   node docs/assets-src/random-events/onett/build-art.mjs --check   # verify
 *
 * The van is cut out of the frame along a hand-traced outline (body polygon
 * and two round wheels, without the ground shadow), reduced to a few greys,
 * and mirrored for the nose-right picture with its lettering turned back.
 * The marker is a redraw: every number below was measured on the frame.
 * The horn is synthesised here; it is not a recording.
 * Pixel work runs in headless Chromium through the repo's Playwright, since
 * this Mac has no image library. `--check` compares decoded pixels, not bytes.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildSound } from "./build-sound.mjs";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const SOURCE = path.join(REPO, "docs/assets-src/random-events/onett");
export const OUTPUT = path.join(REPO, "assets/random-events/onett");

/** Van, in pixel-edge coordinates of melee-onett-black-van-frame.jpg. */
export const VAN = {
  frame: "melee-onett-black-van-frame.jpg",
  crop: { x: 461, y: 503, width: 140, height: 67 },
  body: [
    [500, 503],
    [592, 503],
    [595, 503.5],
    [597, 505.5],
    [597.5, 509],
    [597.5, 545.5],
    [598.5, 546.5],
    [598.5, 560],
    [462, 560],
    [462, 550],
    [464, 547],
    [464, 534],
    [465, 531],
    [467, 528],
    [470, 525.5],
    [475, 523],
    [481, 521],
    [489.5, 520.5],
    [490.5, 511],
    [492, 507.5],
    [494, 505.5],
    [497, 503.5],
  ],
  wheels: [
    { x: 497, y: 552.5, r: 17 },
    { x: 564, y: 552.5, r: 17 },
  ],
  // The "RUNAWAY" lettering and the flat dark panel around it.
  lettering: { x: 526, y: 525, width: 67, height: 12 },
  // Greys the van is reduced to, nearest by luma, no dithering.
  greys: [20, 34, 50, 70, 95, 130, 175, 225],
};

/** Warning marker, in pixels of melee-onett-warning-marker-frame.jpg from (844, 323.5). */
export const MARKER = {
  width: 109,
  height: 86,
  red: "#f1191e",
  yellow: "#f0e41c",
  outer: [
    [0, 0],
    [109, 0],
    [54.5, 85.6],
  ],
  inner: [
    [15.45, 7.5],
    [93.55, 7.5],
    [54.5, 70.6],
  ],
  // The stroke: a round top, straight sides, then a taper to a small round end.
  stroke: { x: 54.5, topY: 17.5, topR: 8.5, shoulderY: 22, endY: 43, endR: 3 },
  dot: { x: 54.5, y: 54.5, r: 4.4 },
};

/** One short two-tone horn beep. */
export const HORN = { rate: 22050, seconds: 0.28, tones: [330, 415], attack: 0.012, release: 0.05 };

/** The horn as a 16-bit mono WAV file. */
export const hornWav = () => {
  const { rate, seconds, tones, attack, release } = HORN;
  const count = Math.round(rate * seconds);
  const samples = Buffer.alloc(count * 2);
  for (let index = 0; index < count; index += 1) {
    const time = index / rate;
    const envelope = Math.min(1, time / attack, (seconds - time) / release);
    // A few odd harmonics per tone give the reedy edge of a horn; tanh rounds it off.
    const tone = tones.reduce(
      (sum, frequency) =>
        sum +
        [1, 3, 5].reduce(
          (partial, harmonic) =>
            partial + Math.sin(2 * Math.PI * frequency * harmonic * time) / harmonic,
          0,
        ),
      0,
    );
    samples.writeInt16LE(Math.round(Math.tanh(tone * 0.8) * envelope * 0.6 * 32767), index * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
};

const points = (list) => list.map(([x, y]) => `${x} ${y}`).join(" ");

/** The marker as a standalone SVG document. */
export const markerSvg = () => {
  const { width, height, red, yellow, outer, inner, stroke: s, dot } = MARKER;
  const left = s.x - s.topR;
  const right = s.x + s.topR;
  const stroke = [
    `M${left} ${s.topY}`,
    `A${s.topR} ${s.topR} 0 0 1 ${right} ${s.topY}`,
    `L${right} ${s.shoulderY}`,
    `L${s.x + s.endR} ${s.endY}`,
    `A${s.endR} ${s.endR} 0 0 1 ${s.x - s.endR} ${s.endY}`,
    `L${left} ${s.shoulderY}Z`,
  ].join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<polygon fill="${red}" points="${points(outer)}"/>`,
    `<polygon fill="${yellow}" points="${points(inner)}"/>`,
    `<path fill="${red}" d="${stroke}"/>`,
    `<circle fill="${red}" cx="${dot.x}" cy="${dot.y}" r="${dot.r}"/>`,
    "</svg>",
    "",
  ].join("\n");
};

/** Arrow proportions measured in the coordinator's three video crops. */
export const arrowSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 24" width="22" height="24"><polygon fill="${MARKER.red}" points="0 0 22 11 22 13 0 24"/></svg>\n`;

/** Runs in the page: returns the two van pictures as PNG data URLs. */
const cutVan = async ({ url, van }) => {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { crop, body, wheels, lettering, greys } = van;
  const canvas = new OffscreenCanvas(crop.width, crop.height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, -crop.x, -crop.y);
  const outline = new Path2D();
  body.forEach(([x, y], index) => {
    outline[index ? "lineTo" : "moveTo"](x - crop.x, y - crop.y);
  });
  outline.closePath();
  for (const wheel of wheels) {
    outline.moveTo(wheel.x - crop.x + wheel.r, wheel.y - crop.y);
    outline.arc(wheel.x - crop.x, wheel.y - crop.y, wheel.r, 0, 2 * Math.PI);
  }
  const pixels = context.getImageData(0, 0, crop.width, crop.height);
  const { data } = pixels;
  for (let y = 0; y < crop.height; y += 1) {
    for (let x = 0; x < crop.width; x += 1) {
      const index = (y * crop.width + x) * 4;
      // A pixel is kept whole when its centre is inside the outline: no soft edge.
      if (!context.isPointInPath(outline, x + 0.5, y + 0.5, "nonzero")) {
        data.fill(0, index, index + 4);
        continue;
      }
      const luma = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
      const grey = greys.reduce((best, level) =>
        Math.abs(level - luma) < Math.abs(best - luma) ? level : best,
      );
      data.fill(grey, index, index + 3);
      data[index + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  const toUrl = async (picture) => {
    const blob = await picture.convertToBlob({ type: "image/png" });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  };
  // Mirror the whole van, then mirror the lettering patch back in place, so
  // the word reads forwards where the mirror put it.
  const mirrored = new OffscreenCanvas(crop.width, crop.height);
  const mirror = mirrored.getContext("2d");
  mirror.scale(-1, 1);
  mirror.drawImage(canvas, -crop.width, 0);
  mirror.setTransform(1, 0, 0, 1, 0, 0);
  const patchX = lettering.x - crop.x;
  const patchY = lettering.y - crop.y;
  mirror.clearRect(
    crop.width - patchX - lettering.width,
    patchY,
    lettering.width,
    lettering.height,
  );
  mirror.drawImage(
    canvas,
    patchX,
    patchY,
    lettering.width,
    lettering.height,
    crop.width - patchX - lettering.width,
    patchY,
    lettering.width,
    lettering.height,
  );
  return { left: await toUrl(canvas), right: await toUrl(mirrored) };
};

/** Runs in the page: whether two PNGs decode to the same pixels. */
const samePixels = async ([first, second]) => {
  const decode = async (base64) => {
    const bitmap = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${base64}`)).blob(),
    );
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  };
  const [a, b] = await Promise.all([decode(first), decode(second)]);
  return (
    a.width === b.width && a.height === b.height && a.data.every((value, i) => value === b.data[i])
  );
};

/** Cuts both van pictures in `page`; resolves to base64 PNGs `{ left, right }`. */
export const cutVanIn = (page) => {
  const jpeg = fs.readFileSync(path.join(SOURCE, VAN.frame)).toString("base64");
  return page.evaluate(cutVan, { url: `data:image/jpeg;base64,${jpeg}`, van: VAN });
};

/** Whether two base64 PNGs decode to the same pixels, judged in `page`. */
export const samePixelsIn = (page, first, second) => page.evaluate(samePixels, [first, second]);

const main = async () => {
  const check = process.argv.includes("--check");
  buildSound(check);
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const van = await cutVanIn(page);
    const outputs = [
      ["van-nose-left.png", van.left],
      ["van-nose-right.png", van.right],
    ];
    const stale = [];
    fs.mkdirSync(OUTPUT, { recursive: true });
    for (const [name, base64] of outputs) {
      const file = path.join(OUTPUT, name);
      if (!check) fs.writeFileSync(file, Buffer.from(base64, "base64"));
      else if (
        !fs.existsSync(file) ||
        !(await samePixelsIn(page, fs.readFileSync(file).toString("base64"), base64))
      ) {
        stale.push(name);
      }
    }
    for (const [name, bytes] of [
      ["warning-marker.svg", Buffer.from(markerSvg())],
      ["warning-arrow.svg", Buffer.from(arrowSvg())],
      ["horn.wav", hornWav()],
    ]) {
      const file = path.join(OUTPUT, name);
      if (!check) fs.writeFileSync(file, bytes);
      else if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) stale.push(name);
    }
    if (stale.length) {
      console.error(`Out of date: ${stale.join(", ")}. Run without --check to rebuild.`);
      process.exitCode = 1;
    } else {
      console.log(check ? "Onett art is up to date." : `Wrote Onett art to ${OUTPUT}.`);
    }
  } finally {
    await browser.close();
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
