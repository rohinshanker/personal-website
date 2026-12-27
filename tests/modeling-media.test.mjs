import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import {
  buildModelingMedia,
  checkModelingMedia,
  cwebpEncoder,
  DATA_PATH,
  displayedSize,
  expectedWidths,
  listSources,
  MANIFEST_PATH,
  normalizeSegment,
  OUTPUT_DIRECTORY,
  REPOSITORY_ROOT,
  readManifest,
  renderData,
} from "../scripts/build-modeling-media.mjs";
import { readImageInfo } from "../scripts/lib/image-headers.mjs";

/* ------------------------------------------------------------------ */
/* Synthetic image files: headers only, enough for readImageInfo. */

const tiff = (orientation, { bigEndian = false } = {}) => {
  const block = Buffer.alloc(26);
  const u16 = (value, at) =>
    bigEndian ? block.writeUInt16BE(value, at) : block.writeUInt16LE(value, at);
  const u32 = (value, at) =>
    bigEndian ? block.writeUInt32BE(value, at) : block.writeUInt32LE(value, at);
  block.write(bigEndian ? "MM" : "II", 0, "latin1");
  u16(42, 2);
  u32(8, 4);
  u16(1, 8);
  u16(0x0112, 10);
  u16(3, 12);
  u32(1, 14);
  u16(orientation, 18);
  return block;
};

const jpegSegment = (marker, body) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};

const jpeg = ({ width, height, orientation = 1, icc = false, bigEndian = false, filler = 0 }) => {
  const frame = Buffer.alloc(6);
  frame[0] = 8;
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, Buffer.from("JFIF\0", "latin1")),
    orientation === 1
      ? Buffer.alloc(0)
      : jpegSegment(
          0xe1,
          Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff(orientation, { bigEndian })]),
        ),
    icc ? jpegSegment(0xe2, Buffer.from("ICC_PROFILE\0\x01\x01", "latin1")) : Buffer.alloc(0),
    jpegSegment(0xc0, frame),
    jpegSegment(0xda, Buffer.alloc(2)),
    Buffer.alloc(filler, 7),
    Buffer.from([0xff, 0xd9]),
  ]);
};

const pngChunk = (type, body) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body, Buffer.alloc(4)]);
};

const png = ({ width, height, icc = false, orientation = 1, filler = 0 }) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    pngChunk("IHDR", header),
    icc ? pngChunk("iCCP", Buffer.from("icc\0\0", "latin1")) : Buffer.alloc(0),
    orientation === 1 ? Buffer.alloc(0) : pngChunk("eXIf", tiff(orientation)),
    pngChunk("IDAT", Buffer.alloc(4 + filler)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};

const riffChunk = (type, body) => {
  const head = Buffer.alloc(8);
  head.write(type, 0, "latin1");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
};

const riff = (chunks) => {
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
};

/** An extended WebP, as cwebp writes when it keeps a colour profile. */
const webpExtended = ({ width, height, icc = false, payload = "" }) => {
  const header = Buffer.alloc(10);
  header[0] = icc ? 0x20 : 0;
  header.writeUIntLE(width - 1, 4, 3);
  header.writeUIntLE(height - 1, 7, 3);
  const lossless = Buffer.alloc(5);
  lossless[0] = 0x2f;
  return riff([
    riffChunk("VP8X", header),
    icc ? riffChunk("ICCP", Buffer.from("icc", "latin1")) : Buffer.alloc(0),
    riffChunk("VP8L", Buffer.concat([lossless, Buffer.from(payload, "latin1")])),
  ]);
};

const webpLossy = ({ width, height }) => {
  const body = Buffer.alloc(10);
  body.writeUIntBE(0x9d012a, 3, 3);
  body.writeUInt16LE(width, 6);
  body.writeUInt16LE(height, 8);
  return riff([riffChunk("VP8 ", body)]);
};

const webpLossless = ({ width, height, orientation = 1 }) => {
  const body = Buffer.alloc(5);
  body[0] = 0x2f;
  body.writeUInt32LE((width - 1) | ((height - 1) << 14), 1);
  return riff([
    riffChunk("VP8L", body),
    orientation === 1
      ? Buffer.alloc(0)
      : riffChunk("EXIF", Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff(orientation)])),
  ]);
};

/* ------------------------------------------------------------------ */
/* A throwaway repository with three photos and a clip. */

const writeFile = (root, relative, contents) => {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
};

const portfolioSource = (files) =>
  `window.rohinModelingPortfolio = ${JSON.stringify({
    shoots: [
      {
        id: "modeling-shoot-a",
        title: "Shoot A",
        date: "2026",
        icon: "assets/icon.png",
        folder: "assets/modeling/Shoot A",
        files,
      },
      { id: "modeling-unlisted", title: "", date: "", icon: "", folder: "x", files: [] },
    ],
  })};`;

const SOURCES = Object.freeze({
  "Wide 1.JPG": jpeg({ width: 3000, height: 2000, icc: true, filler: 4000 }),
  "turned.jpg": jpeg({ width: 2000, height: 1500, orientation: 6, filler: 4000 }),
  "small.png": png({ width: 700, height: 1000, filler: 4000 }),
});
const FILES = ["Wide 1.JPG", "turned.jpg", "small.png", "clip.mp4"];

/** Writes WebP headers sized as cwebp would, and records each call. */
const fakeEncoder = ({ icc = true, fullWidthPadding = 0 } = {}) => {
  const calls = [];
  return {
    calls,
    version: () => "fake-cwebp 1.0",
    encode: ({ input, output, width, rotation }) => {
      calls.push({ input: path.basename(input), width, rotation });
      const shown = displayedSize(readImageInfo(fs.readFileSync(input)));
      const height = Math.round((shown.height * width) / shown.width);
      const padding = width === shown.width ? "x".repeat(fullWidthPadding) : "";
      fs.writeFileSync(
        output,
        webpExtended({ width, height, icc, payload: `${path.basename(input)}:${width}${padding}` }),
      );
    },
  };
};

const makeRepository = (t, { files = FILES } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "modeling-media-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeFile(root, "scripts/home/modeling-portfolio.js", portfolioSource(files));
  for (const [name, bytes] of Object.entries(SOURCES)) {
    writeFile(root, `assets/modeling/Shoot A/${name}`, bytes);
  }
  writeFile(root, "assets/modeling/Shoot A/clip.mp4", "clip");
  return root;
};

const builtRepository = (t, options) => {
  const root = makeRepository(t);
  const encoder = fakeEncoder(options);
  buildModelingMedia({ root, encoder });
  return { root, encoder };
};

const editManifest = (root, edit) => {
  const manifest = readManifest(root);
  edit(manifest);
  writeFile(root, MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  writeFile(root, DATA_PATH, renderData(manifest));
};

const SOURCE = (name) => `assets/modeling/Shoot A/${name}`;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/* ------------------------------------------------------------------ */
/* The shipped tree */

test("the tracked display versions match every published photo", () => {
  assert.deepEqual(checkModelingMedia(REPOSITORY_ROOT), []);
});

test("the check command passes on the tracked tree", () => {
  const result = spawnSync(process.execPath, ["scripts/build-modeling-media.mjs", "--check"], {
    cwd: REPOSITORY_ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "Modeling display media is current.\n");
});

test("every shipped photo offers a preview no wider than 480 and nothing above its own width", () => {
  const { sources } = readManifest(REPOSITORY_ROOT);
  for (const [source, record] of Object.entries(sources)) {
    assert.ok(record.variants[0].width <= 480, source);
    assert.ok(record.variants.at(-1).width <= record.width, source);
    assert.ok(!record.variants[0].original || record.variants.length === 1, source);
  }
});

/* ------------------------------------------------------------------ */
/* Pure rules */

test("widths stop at the source width and at 2400", () => {
  assert.deepEqual(expectedWidths(300), [300]);
  assert.deepEqual(expectedWidths(480), [480]);
  assert.deepEqual(expectedWidths(1179), [480, 960, 1179]);
  assert.deepEqual(expectedWidths(2400), [480, 960, 1600, 2400]);
  assert.deepEqual(expectedWidths(3600), [480, 960, 1600, 2400]);
});

test("names become lowercase kebab-case", () => {
  assert.equal(normalizeSegment("Garb Means Business_Jan 2025"), "garb-means-business-jan-2025");
  assert.equal(normalizeSegment("--DSC 0001--"), "dsc-0001");
});

test("orientations 5 to 8 swap the displayed width and height", () => {
  assert.deepEqual(displayedSize({ width: 4, height: 3, orientation: 1 }), { width: 4, height: 3 });
  assert.deepEqual(displayedSize({ width: 4, height: 3, orientation: 3 }), { width: 4, height: 3 });
  assert.deepEqual(displayedSize({ width: 4, height: 3, orientation: 6 }), { width: 3, height: 4 });
});

test("sources skip clips and fail on names that normalise alike", () => {
  const portfolio = (files) => ({
    shoots: [{ id: "s", title: "S", date: "d", icon: "i", folder: "assets/Shoot", files }],
  });
  assert.deepEqual(listSources(portfolio(["A 1.jpg", "b.mov"])), [
    { source: "assets/Shoot/A 1.jpg", folder: "shoot", stem: "a-1" },
  ]);
  assert.throws(
    () => listSources(portfolio(["A 1.jpg", "a-1.png"])),
    /assets\/Shoot\/a-1\.png and assets\/Shoot\/A 1\.jpg both normalize to shoot\/a-1/,
  );
});

test("the runtime table is sorted and stable", () => {
  const manifest = {
    sources: {
      b: { width: 2, height: 1, variants: [{ width: 2, file: "b.webp" }] },
      a: { width: 4, height: 3, variants: [{ width: 1, file: "a1.webp" }] },
    },
  };
  const data = renderData(manifest);
  assert.equal(data, renderData(structuredClone(manifest)));
  assert.ok(data.indexOf('"a"') < data.indexOf('"b"'));
  const context = { window: {} };
  vm.runInNewContext(data, context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.window.rohinModelingMediaData)), {
    a: [4, 3, [[1, "a1.webp"]]],
    b: [2, 1, [[2, "b.webp"]]],
  });
});

/* ------------------------------------------------------------------ */
/* Header reader */

test("JPEG headers give size, orientation in either byte order and the colour profile", () => {
  assert.deepEqual(readImageInfo(jpeg({ width: 30, height: 20 })), {
    format: "jpeg",
    width: 30,
    height: 20,
    orientation: 1,
    icc: false,
  });
  assert.deepEqual(readImageInfo(jpeg({ width: 30, height: 20, orientation: 8, icc: true })), {
    format: "jpeg",
    width: 30,
    height: 20,
    orientation: 8,
    icc: true,
  });
  assert.equal(
    readImageInfo(jpeg({ width: 30, height: 20, orientation: 6, bigEndian: true })).orientation,
    6,
  );
});

test("JPEG padding bytes, restart markers and odd EXIF blocks are tolerated", () => {
  const plain = jpeg({ width: 5, height: 6 });
  const padded = Buffer.concat([
    plain.subarray(0, 2),
    Buffer.from([0xff, 0xd0]),
    plain.subarray(2),
  ]);
  padded[2] = 0xff;
  assert.equal(
    readImageInfo(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), plain.subarray(2)])).width,
    5,
  );
  assert.equal(readImageInfo(padded).height, 6);

  const exif = (block) =>
    Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      jpegSegment(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), block])),
      jpeg({ width: 5, height: 6 }).subarray(2),
    ]);
  assert.equal(readImageInfo(exif(Buffer.from("II"))).orientation, 1, "too short");
  assert.equal(readImageInfo(exif(Buffer.from("XX\0\0\0\0\0\0", "latin1"))).orientation, 1);
  const farDirectory = tiff(6);
  farDirectory.writeUInt32LE(400, 4);
  assert.equal(readImageInfo(exif(farDirectory)).orientation, 1, "directory past the block");
  const otherTag = tiff(6);
  otherTag.writeUInt16LE(0x0100, 10);
  assert.equal(readImageInfo(exif(otherTag)).orientation, 1, "no orientation tag");
  const truncated = tiff(6);
  truncated.writeUInt16LE(3, 8);
  assert.equal(readImageInfo(exif(truncated)).orientation, 6, "stops at the block's end");
});

test("broken JPEGs fail", () => {
  assert.throws(() => readImageInfo(Buffer.from([0xff, 0xd8, 0x00, 0x00, 0, 0])), /marker/);
  const noFrame = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xda, Buffer.alloc(2)),
    Buffer.alloc(4),
  ]);
  assert.throws(() => readImageInfo(noFrame), /no frame header/);
});

test("PNG headers give size, profile and orientation", () => {
  assert.deepEqual(readImageInfo(png({ width: 9, height: 7, icc: true, orientation: 3 })), {
    format: "png",
    width: 9,
    height: 7,
    orientation: 3,
    icc: true,
  });
  const noHeader = Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    pngChunk("tEXt", Buffer.alloc(8)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  assert.throws(() => readImageInfo(noHeader), /no IHDR/);
});

test("WebP headers give size for extended, lossy and lossless files", () => {
  assert.deepEqual(readImageInfo(webpExtended({ width: 480, height: 640, icc: true })), {
    format: "webp",
    width: 480,
    height: 640,
    orientation: 1,
    icc: true,
  });
  assert.deepEqual(readImageInfo(webpLossy({ width: 961, height: 721 })), {
    format: "webp",
    width: 961,
    height: 721,
    orientation: 1,
    icc: false,
  });
  assert.deepEqual(readImageInfo(webpLossless({ width: 33, height: 17, orientation: 6 })), {
    format: "webp",
    width: 33,
    height: 17,
    orientation: 6,
    icc: false,
  });
  const bareExif = riff([
    riffChunk("VP8L", webpLossless({ width: 2, height: 2 }).subarray(20)),
    riffChunk("EXIF", tiff(8)),
  ]);
  assert.equal(readImageInfo(bareExif).orientation, 8);
});

test("broken WebPs and other files fail", () => {
  const lossy = webpLossy({ width: 4, height: 4 });
  lossy[23] = 0;
  assert.throws(() => readImageInfo(lossy), /start code/);
  const lossless = webpLossless({ width: 4, height: 4 });
  lossless[20] = 0;
  assert.throws(() => readImageInfo(lossless), /signature/);
  assert.throws(() => readImageInfo(riff([riffChunk("ALPH", Buffer.alloc(2))])), /no image/);
  assert.throws(() => readImageInfo(Buffer.from("GIF89a-not-supported")), /Not a JPEG/);
});

/* ------------------------------------------------------------------ */
/* Build */

test("a build writes fingerprinted versions, a manifest and a data file that pass the check", (t) => {
  const { root, encoder } = builtRepository(t);
  assert.deepEqual(checkModelingMedia(root), []);

  const { recipe, sources } = readManifest(root);
  assert.equal(recipe.encoderVersion, "fake-cwebp 1.0");
  assert.deepEqual(Object.keys(sources).sort(), [
    SOURCE("Wide 1.JPG"),
    SOURCE("small.png"),
    SOURCE("turned.jpg"),
  ]);
  const wide = sources[SOURCE("Wide 1.JPG")];
  assert.deepEqual(
    wide.variants.map(({ width, height }) => [width, height]),
    [
      [480, 320],
      [960, 640],
      [1600, 1067],
      [2400, 1600],
    ],
  );
  assert.match(
    wide.variants[0].file,
    /^assets\/optimized\/modeling\/shoot-a\/wide-1-480-[0-9a-f]{8}\.webp$/,
  );
  assert.deepEqual(
    sources[SOURCE("small.png")].variants.map(({ width }) => width),
    [480, 700],
  );

  const turned = sources[SOURCE("turned.jpg")];
  assert.deepEqual([turned.width, turned.height], [1500, 2000], "shown upright");
  assert.ok(
    encoder.calls
      .filter(({ input }) => input === "turned.jpg")
      .every(({ rotation }) => rotation === 90),
  );
  assert.ok(
    encoder.calls
      .filter(({ input }) => input !== "turned.jpg")
      .every(({ rotation }) => rotation === 0),
  );
});

test("an unchanged source is not encoded again, and a changed one is", (t) => {
  const { root } = builtRepository(t);
  const again = fakeEncoder();
  assert.deepEqual(buildModelingMedia({ root, encoder: again }), {
    encoded: 0,
    removed: 0,
    sources: 3,
  });
  assert.equal(again.calls.length, 0);
  assert.equal(readManifest(root).recipe.encoderVersion, "fake-cwebp 1.0");

  const before = readManifest(root).sources[SOURCE("small.png")].variants.map(({ file }) => file);
  writeFile(root, SOURCE("small.png"), png({ width: 600, height: 900, filler: 4000 }));
  const result = buildModelingMedia({ root, encoder: fakeEncoder() });
  assert.deepEqual(result, { encoded: 1, removed: 2, sources: 3 });
  for (const file of before) assert.equal(fs.existsSync(path.join(root, file)), false, file);
  assert.deepEqual(checkModelingMedia(root), []);
});

test("a missing output or a new recipe re-encodes the source", (t) => {
  const { root } = builtRepository(t);
  const { file } = readManifest(root).sources[SOURCE("small.png")].variants[0];
  fs.rmSync(path.join(root, file));
  const repair = fakeEncoder();
  buildModelingMedia({ root, encoder: repair });
  assert.deepEqual([...new Set(repair.calls.map(({ input }) => input))], ["small.png"]);

  editManifest(root, (manifest) => {
    manifest.recipe.version = 0;
  });
  assert.equal(buildModelingMedia({ root, encoder: fakeEncoder() }).encoded, 3);
});

test("a full-size version no smaller than an upright original lists the original instead", (t) => {
  const { root } = builtRepository(t, { fullWidthPadding: 20000 });
  const small = readManifest(root).sources[SOURCE("small.png")].variants.at(-1);
  assert.equal(small.original, true);
  assert.equal(small.file, SOURCE("small.png"));
  const turned = readManifest(root).sources[SOURCE("turned.jpg")].variants.at(-1);
  assert.equal(turned.original, undefined, "a rotated original is never shown as is");
  assert.deepEqual(checkModelingMedia(root), []);
});

test("a build refuses a mirrored orientation", (t) => {
  const root = makeRepository(t);
  writeFile(root, SOURCE("small.png"), png({ width: 70, height: 100, orientation: 2 }));
  assert.throws(
    () => buildModelingMedia({ root, encoder: fakeEncoder() }),
    /small\.png has unsupported EXIF orientation 2/,
  );
});

test("an orphaned output is deleted", (t) => {
  const { root } = builtRepository(t);
  writeFile(root, `${OUTPUT_DIRECTORY}/shoot-a/stale-480-00000000.webp`, "old");
  assert.equal(buildModelingMedia({ root, encoder: fakeEncoder() }).removed, 1);
  assert.deepEqual(checkModelingMedia(root), []);
});

/* ------------------------------------------------------------------ */
/* Check */

test("the check reports an empty tree", (t) => {
  const root = makeRepository(t);
  assert.deepEqual(checkModelingMedia(root), [
    `${MANIFEST_PATH} records a stale recipe`,
    `${SOURCE("Wide 1.JPG")} has no derivatives`,
    `${SOURCE("turned.jpg")} has no derivatives`,
    `${SOURCE("small.png")} has no derivatives`,
    `${DATA_PATH} is out of date; run node scripts/build-modeling-media.mjs`,
  ]);
});

const CORRUPTIONS = [
  {
    name: "a changed source",
    corrupt: (root) => writeFile(root, SOURCE("small.png"), png({ width: 70, height: 100 })),
    problem: `${SOURCE("small.png")} changed since its derivatives were built`,
  },
  {
    name: "a missing output",
    corrupt: (root, manifest) =>
      fs.rmSync(path.join(root, manifest.sources[SOURCE("small.png")].variants[0].file)),
    problem: /small-480-[0-9a-f]{8}\.webp is missing$/,
  },
  {
    name: "edited output bytes",
    corrupt: (root, manifest) =>
      fs.appendFileSync(
        path.join(root, manifest.sources[SOURCE("small.png")].variants[0].file),
        "!",
      ),
    problem: /small-480-[0-9a-f]{8}\.webp does not match its recorded bytes$/,
  },
  {
    name: "an orphaned output",
    corrupt: (root) => writeFile(root, `${OUTPUT_DIRECTORY}/shoot-a/extra.webp`, "x"),
    problem: `${OUTPUT_DIRECTORY}/shoot-a/extra.webp is not in the manifest`,
  },
  {
    name: "an edited data file",
    corrupt: (root) => fs.appendFileSync(path.join(root, DATA_PATH), "// edit\n"),
    problem: `${DATA_PATH} is out of date; run node scripts/build-modeling-media.mjs`,
  },
  {
    name: "a stale recipe",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        manifest.recipe.flags = ["-q", "90"];
      }),
    problem: `${MANIFEST_PATH} records a stale recipe`,
  },
  {
    name: "an unpublished photo",
    corrupt: (root) =>
      writeFile(
        root,
        "scripts/home/modeling-portfolio.js",
        portfolioSource(FILES.filter((file) => file !== "small.png")),
      ),
    problem: `${MANIFEST_PATH} lists unpublished ${SOURCE("small.png")}`,
  },
  {
    name: "a wrong recorded size",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        manifest.sources[SOURCE("turned.jpg")].width = 2000;
      }),
    problem: `${SOURCE("turned.jpg")} is recorded at the wrong size`,
  },
  {
    name: "a missing width",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        manifest.sources[SOURCE("Wide 1.JPG")].variants.splice(2, 1);
      }),
    problem: `${SOURCE("Wide 1.JPG")} ships widths 480,960,2400, expected 480,960,1600,2400`,
  },
  {
    name: "an output named without its fingerprint",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        const variant = manifest.sources[SOURCE("small.png")].variants[0];
        const renamed = `${OUTPUT_DIRECTORY}/shoot-a/small-480.webp`;
        fs.renameSync(path.join(root, variant.file), path.join(root, renamed));
        variant.file = renamed;
      }),
    problem: `${OUTPUT_DIRECTORY}/shoot-a/small-480.webp is not named by its fingerprint`,
  },
  {
    name: "a header that disagrees with the manifest",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        manifest.sources[SOURCE("small.png")].variants[0].height = 700;
      }),
    problem: /small-480-[0-9a-f]{8}\.webp is 480x686, not 480 wide at the source's shape$/,
  },
  {
    name: "a mirrored source",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        const bytes = png({ width: 700, height: 1000, orientation: 4 });
        writeFile(root, SOURCE("small.png"), bytes);
        manifest.sources[SOURCE("small.png")].sha256 = sha256(bytes);
      }),
    problem: `${SOURCE("small.png")} has unsupported EXIF orientation 4`,
  },
  {
    name: "an original listed for a rotated photo",
    corrupt: (root) =>
      editManifest(root, (manifest) => {
        const record = manifest.sources[SOURCE("turned.jpg")];
        Object.assign(record.variants.at(-1), { original: true, file: SOURCE("turned.jpg") });
      }),
    problem: `${SOURCE("turned.jpg")} lists an invalid original variant`,
  },
];

for (const { name, corrupt, problem } of CORRUPTIONS) {
  test(`the check fails on ${name}`, (t) => {
    const { root } = builtRepository(t);
    corrupt(root, readManifest(root));
    const problems = checkModelingMedia(root);
    assert.ok(
      problems.some((found) =>
        typeof problem === "string" ? found === problem : problem.test(found),
      ),
      `${problem} not in ${JSON.stringify(problems)}`,
    );
  });
}

test("the check fails on an output that lost its colour profile", (t) => {
  const { root } = builtRepository(t, { icc: false });
  assert.ok(
    checkModelingMedia(root).some((problem) =>
      /wide-1-480-[0-9a-f]{8}\.webp lost its colour profile$/.test(problem),
    ),
  );
});

test("the command line reports problems and exits with failure", (t) => {
  const root = makeRepository(t);
  for (const script of [
    "scripts/build-modeling-media.mjs",
    "scripts/build-modeling-markup.mjs",
    "scripts/lib/image-headers.mjs",
  ]) {
    writeFile(root, script, fs.readFileSync(path.join(REPOSITORY_ROOT, script)));
  }
  const result = spawnSync(process.execPath, ["scripts/build-modeling-media.mjs", "--check"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Wide 1\.JPG has no derivatives/);
});

const hasTool = (command, args) => spawnSync(command, args).status === 0;

test("the default encoder rotates with sips and resizes with cwebp", {
  skip: !(hasTool("cwebp", ["-version"]) && hasTool("sips", ["--help"])) && "needs cwebp and sips",
}, (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "modeling-media-encoder-"));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const input = path.join(scratch, "in.png");
  const turned = spawnSync("sips", [
    "-s",
    "format",
    "png",
    "-z",
    "30",
    "40",
    path.join(REPOSITORY_ROOT, "assets/optimized/minesweeper-you-lose-640.png"),
    "--out",
    input,
  ]);
  assert.equal(turned.status, 0, String(turned.stderr));
  const source = readImageInfo(fs.readFileSync(input));
  assert.match(cwebpEncoder.version(), /^\d+\.\d+/);
  for (const rotation of [0, 90]) {
    const output = path.join(scratch, `out-${rotation}.webp`);
    cwebpEncoder.encode({ input, output, width: 20, rotation });
    const info = readImageInfo(fs.readFileSync(output));
    const tall = rotation ? source.width / source.height : source.height / source.width;
    assert.equal(info.width, 20);
    assert.ok(Math.abs(info.height - Math.round(20 * tall)) <= 1, `${rotation}: ${info.height}`);
  }
  assert.throws(
    () =>
      cwebpEncoder.encode({
        input: path.join(scratch, "missing.png"),
        output: "x",
        width: 2,
        rotation: 0,
      }),
    /cwebp .* failed/,
  );
});

/* ------------------------------------------------------------------ */
/* Runtime helper */

const loadHelper = ({ table, Image, getComputedStyle, devicePixelRatio = 1 } = {}) => {
  const window = { rohinModelingMediaData: table, devicePixelRatio };
  const context = { window, Image, getComputedStyle };
  vm.runInNewContext(
    fs.readFileSync(path.join(REPOSITORY_ROOT, "scripts/home/modeling-media.js"), "utf8"),
    context,
    { filename: path.join(REPOSITORY_ROOT, "scripts/home/modeling-media.js") },
  );
  return window.rohinModelingMedia;
};

const PORTRAIT = [
  2700,
  3600,
  [
    [480, "p-480.webp"],
    [960, "p-960.webp"],
    [1600, "p-1600.webp"],
    [2400, "p-2400.webp"],
  ],
];
const LANDSCAPE = [
  3600,
  2700,
  [
    [480, "l-480.webp"],
    [960, "l-960.webp"],
    [1600, "l-1600.webp"],
    [2400, "l-2400.webp"],
  ],
];

const widthFor = (media, entry, ...box) => media.choose(entry, ...box).width;

test("the helper looks photos up and offers the smallest version as the preview", () => {
  const media = loadHelper({ table: { "assets/p.jpg": PORTRAIT } });
  const entry = media.lookup("assets/p.jpg");
  assert.equal(entry.width, 2700);
  assert.equal(entry.height, 3600);
  assert.equal(media.preview(entry).url, "p-480.webp");
  assert.equal(media.lookup("assets/missing.jpg"), null);
  assert.equal(loadHelper().lookup("assets/p.jpg"), null, "no table means no versions");
});

test("the helper picks the smallest version that covers the drawn width", () => {
  const media = loadHelper({ table: { p: PORTRAIT, l: LANDSCAPE } });
  const portrait = media.lookup("p");
  const landscape = media.lookup("l");
  // A phone carousel: 386 x 556 CSS px at three device pixels, capped at two.
  assert.equal(widthFor(media, portrait, 386, 556, 3), 960);
  assert.equal(widthFor(media, portrait, 386, 556, 1), 480);
  // The height limits a portrait photo in a wide box.
  assert.equal(widthFor(media, portrait, 1400, 800, 2), 1600);
  // A landscape photo on a wide screen at two device pixels needs the largest.
  assert.equal(widthFor(media, landscape, 1400, 900, 2), 2400);
  // Never above the source: a huge box still ends at the largest version.
  assert.equal(widthFor(media, landscape, 9000, 9000, 2), 2400);
  // Below one device pixel counts as one; a missing ratio counts as one.
  assert.equal(widthFor(media, portrait, 400, 600, 0.5), 480);
  assert.equal(widthFor(media, portrait, 400, 600, undefined), 480);
  assert.equal(widthFor(media, portrait, 481, 2000), 960);
});

test("an unmeasured box gets the 960 version or the nearest larger one", () => {
  const media = loadHelper({
    table: {
      p: PORTRAIT,
      s: [
        700,
        900,
        [
          [480, "s-480.webp"],
          [700, "s-700.webp"],
        ],
      ],
    },
  });
  assert.equal(widthFor(media, media.lookup("p"), 0, 500), 960);
  assert.equal(widthFor(media, media.lookup("p"), 500, Number.NaN), 960);
  assert.equal(widthFor(media, media.lookup("s"), 0, 0), 700);
});

test("chooseFor measures the content box and the screen's pixel ratio", () => {
  const style = {
    paddingLeft: "2px",
    paddingRight: "2px",
    paddingTop: "4px",
    paddingBottom: "4px",
  };
  const media = loadHelper({
    table: { p: PORTRAIT },
    getComputedStyle: () => style,
    devicePixelRatio: 2,
  });
  assert.deepEqual(
    { ...media.contentBox({ clientWidth: 404, clientHeight: 608 }) },
    { width: 400, height: 600 },
  );
  assert.deepEqual({ ...media.contentBox(null) }, { width: 0, height: 0 });
  assert.equal(
    media.chooseFor(media.lookup("p"), { clientWidth: 404, clientHeight: 608 }).width,
    960,
  );
  assert.equal(media.chooseFor(media.lookup("p"), null).width, 960);
});

/** A stand-in for HTMLImageElement whose outcome each test sets. */
const imageStub = (outcome) =>
  class {
    set src(url) {
      this.url = url;
      queueMicrotask(() => {
        if (outcome.load) this.onload();
        else this.onerror();
      });
    }
    decode() {
      return outcome.decode === "reject" ? Promise.reject(new Error("decode")) : Promise.resolve();
    }
  };

test("fetchDecoded resolves after decoding and rejects when loading or decoding fails", async () => {
  const loaded = loadHelper({ Image: imageStub({ load: true }) });
  await loaded.fetchDecoded("a.webp");
  const undecodable = loadHelper({ Image: imageStub({ load: true, decode: "reject" }) });
  await assert.rejects(undecodable.fetchDecoded("c.webp"), /Could not decode c\.webp/);
  const NoDecode = imageStub({ load: true });
  NoDecode.prototype.decode = undefined;
  await loadHelper({ Image: NoDecode }).fetchDecoded("a.webp");
  await assert.rejects(
    loadHelper({ Image: imageStub({ load: false }) }).fetchDecoded("b.webp"),
    /Could not load b\.webp/,
  );
});

/* ------------------------------------------------------------------ */
/* Page wiring */

test("pages load the table, then the helper, then the code that reads them", () => {
  const read = (file) => fs.readFileSync(path.join(REPOSITORY_ROOT, file), "utf8");
  const order = (source, names) => {
    const positions = names.map((name) => source.indexOf(name));
    positions.forEach((position, index) => {
      assert.ok(position >= 0, `${names[index]} missing`);
    });
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b),
      names.join(" before "),
    );
  };
  order(read("home.html"), [
    'src="scripts/home/modeling-media-data.js?v=',
    'src="scripts/home/modeling-media.js?v=',
    'src="scripts/home/features/gallery.js?v=',
  ]);
  order(read("modeling/index.html"), [
    'src="../scripts/home/core/media.js?v=',
    'src="../scripts/home/modeling-media-data.js?v=',
    'src="../scripts/home/modeling-media.js?v=',
    'src="script.js?v=',
  ]);
  order(read("index.html"), [
    '["scripts/home/modeling-media-data.js?v=',
    '["scripts/home/modeling-media.js?v=',
    '["scripts/home/features/gallery.js?v=',
  ]);
});

test("the command line builds real versions that then pass its check", {
  skip: !hasTool("cwebp", ["-version"]) && "needs cwebp",
}, (t) => {
  const root = makeRepository(t, { files: ["tiny.png"] });
  writeFile(
    root,
    SOURCE("tiny.png"),
    fs.readFileSync(path.join(REPOSITORY_ROOT, "assets/optimized/minesweeper-you-lose-640.png")),
  );
  for (const script of [
    "scripts/build-modeling-media.mjs",
    "scripts/build-modeling-markup.mjs",
    "scripts/lib/image-headers.mjs",
  ]) {
    writeFile(root, script, fs.readFileSync(path.join(REPOSITORY_ROOT, script)));
  }
  const run = (...args) =>
    spawnSync(process.execPath, ["scripts/build-modeling-media.mjs", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  const build = run();
  assert.equal(build.status, 0, build.stderr);
  assert.match(build.stdout, /^Modeling display media: 1 photos, 1 encoded, 0 removed\.\n$/);
  const check = run("--check");
  assert.equal(check.status, 0, check.stderr);
  assert.ok(readManifest(root).sources[SOURCE("tiny.png")].variants.length >= 1);
});
