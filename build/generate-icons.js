#!/usr/bin/env node
// Dependency-free PNG icon generator for Doe Ads (dev-only, never run at extension runtime).
// No image libraries are installed in this environment (no PIL/sharp), so this hand-rolls a
// minimal PNG encoder (raw RGBA scanlines + zlib deflate, filter type "None") and draws a
// stop-sign-style "blocked" mark (red/grey octagon + white diagonal bar) directly in pixel
// space. Two color variants are generated — active (red) and paused (grey) — so the toolbar
// icon can reflect protection state at a glance.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgbaBuffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type: RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  const rawWithFilterBytes = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const srcStart = y * width * 4;
    const dstStart = y * (1 + width * 4);
    rawWithFilterBytes[dstStart] = 0; // filter type: None
    rgbaBuffer.copy(rawWithFilterBytes, dstStart + 1, srcStart, srcStart + width * 4);
  }

  const idatData = zlib.deflateSync(rawWithFilterBytes);

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdrData),
    chunk('IDAT', idatData),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Icon drawing --------------------------------------------------------------------

const RED = [220, 38, 38, 255]; // #DC2626 — active/protecting
const GREY = [148, 163, 184, 255]; // #94A3B8 — paused
const WHITE = [255, 255, 255, 255];

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  let t = abLenSq === 0 ? 0 : ((px - ax) * abx + (py - ay) * aby) / abLenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  return Math.hypot(px - cx, py - cy);
}

// Regular octagon inscribed in a square, corners cut at the standard ratio
// (1 - 1/(1+sqrt(2))) — the same proportions as a real stop sign.
function octagonPoints(size, margin) {
  const box = size - margin * 2;
  const k = box / (2 + Math.SQRT2); // ≈ 0.2929 · box — the regular-octagon corner-cut ratio
  const x0 = margin;
  const y0 = margin;
  const x1 = margin + box;
  const y1 = margin + box;
  return [
    [x0 + k, y0],
    [x1 - k, y0],
    [x1, y0 + k],
    [x1, y1 - k],
    [x1 - k, y1],
    [x0 + k, y1],
    [x0, y1 - k],
    [x0, y0 + k],
  ];
}

function drawDoeAdsIcon(size, { active }) {
  const buffer = Buffer.alloc(size * size * 4);
  const fillColor = active ? RED : GREY;
  const octagon = octagonPoints(size, size * 0.04);

  // The universal "blocked" bar: a thick, rounded-end diagonal stroke from bottom-left to
  // top-right, matching the standard "no entry" / prohibition-sign convention.
  const barA = [0.26 * size, 0.74 * size];
  const barB = [0.74 * size, 0.26 * size];
  const barWidth = Math.max(1.8, size * 0.14);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let color = [0, 0, 0, 0];

      if (pointInPolygon(px, py, octagon)) {
        color = fillColor;
        if (distanceToSegment(px, py, barA[0], barA[1], barB[0], barB[1]) < barWidth / 2) {
          color = WHITE;
        }
      }

      const idx = (y * size + x) * 4;
      buffer[idx] = color[0];
      buffer[idx + 1] = color[1];
      buffer[idx + 2] = color[2];
      buffer[idx + 3] = color[3];
    }
  }

  return buffer;
}

const OUTPUT_DIR = path.join(__dirname, '..', 'src', 'icons');
const SIZES = [16, 32, 48, 128];

if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

for (const size of SIZES) {
  for (const [suffix, active] of [['', true], ['-paused', false]]) {
    const rgba = drawDoeAdsIcon(size, { active });
    const png = encodePng(size, size, rgba);
    const outPath = path.join(OUTPUT_DIR, `icon${size}${suffix}.png`);
    fs.writeFileSync(outPath, png);
    console.log(`wrote ${outPath} (${png.length} bytes)`);
  }
}
