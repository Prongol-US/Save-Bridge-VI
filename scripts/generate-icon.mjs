import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve(process.cwd(), 'build');
fs.mkdirSync(BUILD_DIR, { recursive: true });

// ---- Minimal pure-Node PNG encoder (RGBA 8-bit) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- Exact SDF geometry matching build/icon.svg (1024x1024 logical canvas) ----
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendPixel(dst, color, alpha) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0) return;
  const outA = a + dst[3] * (1 - a);
  if (outA <= 0) return;
  dst[0] = (color[0] * a + dst[0] * dst[3] * (1 - a)) / outA;
  dst[1] = (color[1] * a + dst[1] * dst[3] * (1 - a)) / outA;
  dst[2] = (color[2] * a + dst[2] * dst[3] * (1 - a)) / outA;
  dst[3] = outA;
}

function aaCoverage(sd, aaWidth) {
  return clamp(0.5 - sd / aaWidth, 0, 1);
}

function sampleLogo(x, y, aa) {
  // Normalized logical coordinates [0, 1024]
  const out = [0, 0, 0, 0];

  // Outer dark rounded tile
  const tileSd = sdRoundedRect(x, y, 512, 512, 464, 464, 208);
  const tGrad = clamp((y - 48) / 928, 0, 1);
  const bg = [
    lerp(0x18, 0x0b, tGrad),
    lerp(0x1f, 0x0d, tGrad),
    lerp(0x2a, 0x11, tGrad),
  ];
  blendPixel(out, bg, aaCoverage(tileSd, aa));

  // Crisp slate outer border (stroke-width 26)
  const borderSd = Math.abs(tileSd) - 13;
  blendPixel(out, [0x2f, 0x3a, 0x4c], aaCoverage(borderSd, aa));

  // Subtle emerald inner hairline rim
  const innerSd = Math.abs(sdRoundedRect(x, y, 512, 512, 424, 424, 174)) - 5;
  blendPixel(out, [0x10, 0xb9, 0x81], aaCoverage(innerSd, aa) * 0.22);

  // Subtle soft glow behind center emerald arrows
  const dCenter = Math.hypot((x - 512) / 1.15, y - 512);
  if (dCenter < 310 && tileSd < 0) {
    const glow = Math.pow(1 - dCenter / 310, 2) * 0.14;
    blendPixel(out, [0x10, 0xb9, 0x81], glow);
  }

  // Left container bracket (Save Garage)
  const lw = 34; // half stroke-width
  const leftBracket = Math.min(
    sdSegment(x, y, 276, 268, 198, 268),
    sdSegment(x, y, 198, 268, 198, 756),
    sdSegment(x, y, 198, 756, 276, 756)
  ) - lw;
  blendPixel(out, [0xe6, 0xed, 0xf3], aaCoverage(leftBracket, aa));

  // Right container bracket (Port save)
  const rightBracket = Math.min(
    sdSegment(x, y, 748, 268, 826, 268),
    sdSegment(x, y, 826, 268, 826, 756),
    sdSegment(x, y, 826, 756, 748, 756)
  ) - lw;
  blendPixel(out, [0xe6, 0xed, 0xf3], aaCoverage(rightBracket, aa));

  // Top bridge arrow (left -> right, bright emerald gradient)
  const arrowHalfW = 35;
  const topArrow = Math.min(
    sdSegment(x, y, 316, 412, 688, 412),
    sdSegment(x, y, 594, 314, 698, 412),
    sdSegment(x, y, 594, 510, 698, 412)
  ) - arrowHalfW;
  const gTop = clamp((x - 316) / 382, 0, 1);
  const topColor = [
    lerp(0x10, 0x34, gTop),
    lerp(0xb9, 0xd3, gTop),
    lerp(0x81, 0x99, gTop),
  ];
  blendPixel(out, topColor, aaCoverage(topArrow, aa));

  // Bottom bridge arrow (right -> left, rich emerald)
  const bottomArrow = Math.min(
    sdSegment(x, y, 708, 612, 336, 612),
    sdSegment(x, y, 430, 514, 326, 612),
    sdSegment(x, y, 430, 710, 326, 612)
  ) - arrowHalfW;
  const gBot = clamp((708 - x) / 382, 0, 1);
  const botColor = [
    lerp(0x05, 0x10, gBot),
    lerp(0x96, 0xb9, gBot),
    lerp(0x69, 0x81, gBot),
  ];
  blendPixel(out, botColor, aaCoverage(bottomArrow, aa));

  return out;
}

function renderLogo(size) {
  const rgba = Buffer.alloc(size * size * 4);
  // 2x2 supersampling for crisp edges even at 16px
  const samples = size <= 48 ? 4 : 2;
  const logicalStep = 1024 / size;
  const aa = Math.max(logicalStep * 0.9, 1.2);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const lx = (px + (sx + 0.5) / samples) * logicalStep;
          const ly = (py + (sy + 0.5) / samples) * logicalStep;
          const c = sampleLogo(lx, ly, aa);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const n = samples * samples;
      const avgA = a / n;
      const idx = (py * size + px) * 4;
      if (avgA > 0) {
        rgba[idx] = Math.round(clamp(r / a, 0, 255));
        rgba[idx + 1] = Math.round(clamp(g / a, 0, 255));
        rgba[idx + 2] = Math.round(clamp(b / a, 0, 255));
        rgba[idx + 3] = Math.round(clamp(avgA * 255, 0, 255));
      }
    }
  }
  return encodePng(size, size, rgba);
}

// ---- Multi-size Windows ICO packer (PNG-compressed entries, Vista-Win11 native) ----
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirBuffers = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size; // width (0 means 256)
    dir[1] = size >= 256 ? 0 : size; // height (0 means 256)
    dir[2] = 0; // color count
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bit count (32-bit RGBA)
    dir.writeUInt32LE(png.length, 8); // size of image data
    dir.writeUInt32LE(offset, 12); // offset of image data
    dirBuffers.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...entries.map((e) => e.png)]);
}

const sizes = [16, 32, 48, 64, 128, 256];
const entries = sizes.map((size) => ({ size, png: renderLogo(size) }));

const png256 = entries.find((e) => e.size === 256).png;
const icoBuf = buildIco(entries);

const iconPngPath = path.join(BUILD_DIR, 'icon.png');
const iconIcoPath = path.join(BUILD_DIR, 'icon.ico');
fs.writeFileSync(iconPngPath, png256);
fs.writeFileSync(iconIcoPath, icoBuf);

console.log(`Generated ${iconPngPath} (${png256.length} bytes)`);
console.log(`Generated ${iconIcoPath} (${icoBuf.length} bytes, sizes: ${sizes.join(', ')})`);
