// Reads the size, EXIF orientation and colour-profile presence of JPEG, PNG and
// WebP files from their headers alone, so checks run without image tools.

const ascii = (buffer, start, length) => buffer.toString("latin1", start, start + length);

/** Orientation tag 0x0112 from a TIFF block, or 1 when absent. */
const tiffOrientation = (buffer, start, end) => {
  if (end - start < 8) return 1;
  const order = ascii(buffer, start, 2);
  if (order !== "II" && order !== "MM") return 1;
  const little = order === "II";
  const u16 = (offset) => (little ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset));
  const u32 = (offset) => (little ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset));
  const directory = start + u32(start + 4);
  if (directory + 2 > end) return 1;
  const count = u16(directory);
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > end) break;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return 1;
};

const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const readJpeg = (buffer) => {
  let offset = 2;
  let orientation = 1;
  let icc = false;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) throw new Error("JPEG marker expected");
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    const body = offset + 4;
    const end = offset + 2 + length;
    if (marker === 0xe1 && ascii(buffer, body, 6) === "Exif\0\0") {
      orientation = tiffOrientation(buffer, body + 6, end);
    } else if (marker === 0xe2 && ascii(buffer, body, 12) === "ICC_PROFILE\0") {
      icc = true;
    } else if (SOF_MARKERS.has(marker)) {
      return {
        format: "jpeg",
        width: buffer.readUInt16BE(body + 3),
        height: buffer.readUInt16BE(body + 1),
        orientation,
        icc,
      };
    } else if (marker === 0xda) {
      break;
    }
    offset = end;
  }
  throw new Error("JPEG has no frame header");
};

const readPng = (buffer) => {
  let offset = 8;
  let width = 0;
  let height = 0;
  let icc = false;
  let orientation = 1;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = ascii(buffer, offset + 4, 4);
    const body = offset + 8;
    if (type === "IHDR") {
      width = buffer.readUInt32BE(body);
      height = buffer.readUInt32BE(body + 4);
    } else if (type === "iCCP") {
      icc = true;
    } else if (type === "eXIf") {
      orientation = tiffOrientation(buffer, body, body + length);
    } else if (type === "IDAT" || type === "IEND") {
      break;
    }
    offset = body + length + 4;
  }
  if (!width || !height) throw new Error("PNG has no IHDR");
  return { format: "png", width, height, orientation, icc };
};

const readWebp = (buffer) => {
  let offset = 12;
  let size = null;
  let icc = false;
  let orientation = 1;
  while (offset + 8 <= buffer.length) {
    const type = ascii(buffer, offset, 4);
    const length = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (type === "VP8X") {
      icc = (buffer[body] & 0x20) !== 0;
      size = {
        width: 1 + buffer.readUIntLE(body + 4, 3),
        height: 1 + buffer.readUIntLE(body + 7, 3),
      };
    } else if (type === "VP8 " && !size) {
      if (buffer.readUIntBE(body + 3, 3) !== 0x9d012a) throw new Error("VP8 start code missing");
      size = {
        width: buffer.readUInt16LE(body + 6) & 0x3fff,
        height: buffer.readUInt16LE(body + 8) & 0x3fff,
      };
    } else if (type === "VP8L" && !size) {
      if (buffer[body] !== 0x2f) throw new Error("VP8L signature missing");
      const bits = buffer.readUInt32LE(body + 1);
      size = { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    } else if (type === "ICCP") {
      icc = true;
    } else if (type === "EXIF") {
      const start = ascii(buffer, body, 6) === "Exif\0\0" ? body + 6 : body;
      orientation = tiffOrientation(buffer, start, body + length);
    }
    offset = body + length + (length % 2);
  }
  if (!size) throw new Error("WebP has no image chunk");
  return { format: "webp", ...size, orientation, icc };
};

/**
 * @param {Buffer} buffer the whole file.
 * @returns {{format: "jpeg"|"png"|"webp", width: number, height: number, orientation: number, icc: boolean}}
 */
export const readImageInfo = (buffer) => {
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) return readJpeg(buffer);
  if (buffer.length >= 24 && ascii(buffer, 0, 8) === "\x89PNG\r\n\x1a\n") return readPng(buffer);
  if (buffer.length >= 16 && ascii(buffer, 0, 4) === "RIFF" && ascii(buffer, 8, 4) === "WEBP") {
    return readWebp(buffer);
  }
  throw new Error("Not a JPEG, PNG or WebP file");
};
