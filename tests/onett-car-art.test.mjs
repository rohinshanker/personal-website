import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  arrowSvg,
  HORN,
  hornWav,
  MARKER,
  markerSvg,
  OUTPUT,
  REPO,
  VAN,
} from "../docs/assets-src/random-events/onett/build-art.mjs";
import { ENGINE } from "../docs/assets-src/random-events/onett/build-sound.mjs";

test("the shipped marker and horn are what build-art.mjs writes", () => {
  assert.equal(fs.readFileSync(path.join(OUTPUT, "warning-marker.svg"), "utf8"), markerSvg());
  assert.ok(fs.readFileSync(path.join(OUTPUT, "horn.wav")).equals(hornWav()));
  assert.equal(fs.readFileSync(path.join(OUTPUT, "warning-arrow.svg"), "utf8"), arrowSvg());
});

test("the marker is a flat downward triangle, symmetric about its exclamation", () => {
  const [left, right, apex] = MARKER.outer;
  assert.equal(left[1], right[1]);
  assert.equal(apex[0], (left[0] + right[0]) / 2);
  assert.ok(apex[1] < right[0] - left[0], "flatter than it is wide");
  for (const centre of [MARKER.inner[2][0], MARKER.stroke.x, MARKER.dot.x]) {
    assert.equal(centre, apex[0]);
  }
  const svg = markerSvg();
  assert.doesNotMatch(svg, /gradient|<text|stroke=/);
  assert.match(svg, new RegExp(`viewBox="0 0 ${MARKER.width} ${MARKER.height}"`));
});

test("the horn is one short 16-bit mono beep that fades in and out", () => {
  const wav = hornWav();
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), HORN.rate);
  const samples = (wav.length - 44) / 2;
  assert.equal(samples, Math.round(HORN.rate * HORN.seconds));
  assert.ok(HORN.seconds < 0.5);
  assert.equal(wav.readInt16LE(44), 0);
  assert.ok(Math.abs(wav.readInt16LE(wav.length - 2)) < 1000);
  let peak = 0;
  for (let offset = 44; offset < wav.length; offset += 2) {
    peak = Math.max(peak, Math.abs(wav.readInt16LE(offset)));
  }
  assert.ok(peak > 10000 && peak < 32767, `peak ${peak}`);
});

test("the van's lettering patch and wheels lie inside its crop", () => {
  const { crop, lettering, wheels } = VAN;
  assert.ok(lettering.x >= crop.x && lettering.x + lettering.width <= crop.x + crop.width);
  assert.ok(lettering.y >= crop.y && lettering.y + lettering.height <= crop.y + crop.height);
  for (const wheel of wheels) {
    assert.ok(Math.abs(wheel.y + wheel.r - (crop.y + crop.height)) <= 1, "wheels meet the bottom");
  }
});

test("the production engine peak and source cut agree", () => {
  const source = fs.readFileSync(
    path.join(REPO, "docs/assets-src/random-events/onett/SOURCE.md"),
    "utf8",
  );
  const event = fs.readFileSync(path.join(REPO, "scripts/home/events/onett-car.js"), "utf8");
  for (const value of [ENGINE.start, ENGINE.end, ENGINE.gain, ENGINE.peak])
    assert.ok(source.includes(String(value)));
  assert.ok(event.includes(`peak: ${ENGINE.peak}`));
});
