#!/usr/bin/env node
/**
 * Removes the flat background from icon art while preserving the inside of the art.
 *
 * Why flood fill and not colorkey: in the MTG Scanner icon, the background
 * (#20232A) and the card black (#000000) are too close in RGB. A global keying
 * removes the inside of the card too. What separates them is connectivity —
 * only the background TOUCHING THE IMAGE BORDER should become transparent.
 *
 * Usage:
 *   node scripts/unkey-bg.mjs <input.png> <output.png> [tolerance]
 *
 * Example:
 *   node scripts/unkey-bg.mjs assets/android-icon-foreground.png /tmp/fg.png 14
 *
 * Output: 8-bit RGBA PNG, same dimensions as the input.
 */

import fs from 'node:fs';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++)
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function readChunks(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file}: not a PNG`);
  const chunks = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    chunks.push({ type, data: buf.subarray(off + 8, off + 8 + len) });
    off += 12 + len;
  }
  return chunks;
}

/** Decodes 8-bit PNG (grayscale, RGB, RGBA, or palette) to RGBA. */
function decodePng(file) {
  const chunks = readChunks(file);
  const ihdr = chunks.find((c) => c.type === 'IHDR').data;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const bitDepth = ihdr[8];
  const colorType = ihdr[9];
  const interlace = ihdr[12];
  if (bitDepth !== 8)
    throw new Error(`bit depth ${bitDepth} not supported (use 8)`);
  if (interlace !== 0) throw new Error('interlaced PNG not supported');

  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!bpp) throw new Error(`color type ${colorType} not supported`);

  const raw = zlib.inflateSync(
    Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)),
  );
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  let pos = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev =
      y > 0
        ? pixels.subarray((y - 1) * stride, y * stride)
        : Buffer.alloc(stride);
    const cur = pixels.subarray(y * stride, (y + 1) * stride);

    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 0xff;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, o = 0; i < width * height; i++, o += bpp) {
    rgba[i * 4] = pixels[o];
    rgba[i * 4 + 1] =
      colorType === 0 || colorType === 4 ? pixels[o] : pixels[o + 1];
    rgba[i * 4 + 2] =
      colorType === 0 || colorType === 4 ? pixels[o] : pixels[o + 2];
    rgba[i * 4 + 3] =
      colorType === 6 ? pixels[o + 3] : colorType === 4 ? pixels[o + 1] : 255;
  }

  return { width, height, rgba };
}

function encodeRgbaPng(width, height, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function main() {
  const [input, output, toleranceArg] = process.argv.slice(2);
  if (!input || !output) {
    console.error(
      'usage: node scripts/unkey-bg.mjs <input.png> <output.png> [tolerance=14]',
    );
    process.exit(1);
  }
  const tolerance = Number(toleranceArg ?? 14);

  const { width, height, rgba } = decodePng(input);
  const total = width * height;

  // Background color = average of the four corners (1px inset to avoid the edge).
  const cornerIdx = [
    1 * width + 1,
    1 * width + (width - 2),
    (height - 2) * width + 1,
    (height - 2) * width + (width - 2),
  ];
  let br = 0;
  let bg = 0;
  let bb = 0;
  for (const i of cornerIdx) {
    br += rgba[i * 4];
    bg += rgba[i * 4 + 1];
    bb += rgba[i * 4 + 2];
  }
  br = Math.round(br / 4);
  bg = Math.round(bg / 4);
  bb = Math.round(bb / 4);

  // Chebyshev distance to the background: cheap and sufficient for a flat background.
  const dist = (i) =>
    Math.max(
      Math.abs(rgba[i * 4] - br),
      Math.abs(rgba[i * 4 + 1] - bg),
      Math.abs(rgba[i * 4 + 2] - bb),
    );

  // BFS from the whole border: only background connected to the outside is removed.
  // Candidates are filtered on entry, so each pixel enters the queue at most
  // once — the queue never exceeds `total` positions.
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (i) => {
    if (visited[i]) return;
    if (dist(i) > tolerance) return;
    visited[i] = 1;
    queue[tail++] = i;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }

  let cleared = 0;
  while (head < tail) {
    const i = queue[head++];
    rgba[i * 4 + 3] = 0;
    cleared++;

    const x = i % width;
    const y = (i - x) / width;
    if (x > 0) enqueue(i - 1);
    if (x < width - 1) enqueue(i + 1);
    if (y > 0) enqueue(i - width);
    if (y < height - 1) enqueue(i + width);
  }

  fs.writeFileSync(output, encodeRgbaPng(width, height, rgba));
  console.log(
    `background rgb(${br},${bg},${bb}) | tolerance ${tolerance} | ` +
      `${cleared} px cleared (${((cleared / total) * 100).toFixed(1)}%) -> ${output}`,
  );
}

main();
