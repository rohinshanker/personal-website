/** Regenerate the shipping engine cut locally; --check compares encoded bytes. */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const ENGINE = { name: "engine", start: 16.499187, end: 17.868646, gain: -3.8, peak: 0.495 };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
export const engineBytes = (clip) =>
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    path.join(root, "docs/assets-src/random-events/onett/brawl-onett-stage-sounds-source.webm"),
    "-af",
    `atrim=start=${clip.start}:end=${clip.end},asetpts=PTS-STARTPTS,volume=${clip.gain}dB`,
    "-c:a",
    "libmp3lame",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-f",
    "mp3",
    "-",
  ]);
export const buildSound = (check) => {
  for (const clip of [ENGINE]) {
    const file = path.join(root, `assets/random-events/onett/${clip.name}.mp3`);
    const bytes = engineBytes(clip);
    if (check) {
      if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes))
        throw new Error(`Stale ${file}`);
    } else fs.writeFileSync(file, bytes);
  }
};
if (process.argv[1] === fileURLToPath(import.meta.url))
  buildSound(process.argv.includes("--check"));
