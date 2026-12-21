/** Build unscaled, anchor-aligned Credits strips; --check verifies decoded pixels. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { samePixelsIn } from "../onett/build-art.mjs";
import "../../../../scripts/home/events/scout-art.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
export const STRIPS = Object.entries(globalThis.WallBreachScoutArt.FRAMES).map(([name, poses]) => {
  const frames = poses.idle;
  const left = Math.max(...frames.map((f) => f.anchor[0]));
  const top = Math.max(...frames.map((f) => f.anchor[1]));
  // Even cells permit exact half-scale CSS dimensions without resampling the PNG.
  const width = 2 * Math.ceil((left + Math.max(...frames.map((f) => f.rect[2] - f.anchor[0]))) / 2);
  const height = 2 * Math.ceil((top + Math.max(...frames.map((f) => f.rect[3] - f.anchor[1]))) / 2);
  return { name, frames, left, top, width, height };
});

export async function build(check = false) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const strip of STRIPS) {
      const input = path.join(ROOT, `assets/random-events/scouts/${strip.name}.png`);
      const output = path.join(ROOT, `assets/random-events/scouts/${strip.name}-idle.png`);
      const base64 = await page.evaluate(
        async ({ strip, source }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${source}`;
          await image.decode();
          const canvas = new OffscreenCanvas(strip.width * strip.frames.length, strip.height);
          const ctx = canvas.getContext("2d");
          ctx.imageSmoothingEnabled = false;
          strip.frames.forEach((frame, index) => {
            const [x, y, w, h] = frame.rect;
            ctx.drawImage(
              image,
              x,
              y,
              w,
              h,
              index * strip.width + strip.left - frame.anchor[0],
              strip.top - frame.anchor[1],
              w,
              h,
            );
          });
          const blob = await canvas.convertToBlob({ type: "image/png" });
          return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
        },
        { strip, source: fs.readFileSync(input).toString("base64") },
      );
      if (check) {
        if (
          !fs.existsSync(output) ||
          !(await samePixelsIn(page, fs.readFileSync(output).toString("base64"), base64))
        ) {
          throw new Error(`Stale strip: ${output}`);
        }
      } else fs.writeFileSync(output, Buffer.from(base64, "base64"));
    }
  } finally {
    await browser.close();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await build(process.argv.includes("--check"));
