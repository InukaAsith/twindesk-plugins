// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// The cat's looks: the classic, public domain sheets of The Neko Archive (https://bomvel.neocities.org/neko/), in sheets/
// as PNG files so they work offline, and a person's own sheet. Every sheet is turned into the layout the cat's
// windows read (oneko.gif's: 8 x 4 frames of the same size, transparent background).
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { crc32 } = require('./sprites.js');

const DIR = path.join(__dirname, 'sheets');
const VERSION = 3;

// The Neko Archive's sheets: 32 x 32 frames with a 1-pixel gap. As drawn (checked frame by frame on neko.png):
//   row 0: mati2 jare2 kaki1 kaki2 mati3 sleep1 sleep2 awake
//   row 1: down1 down2 dwright1 dwright2 right1 right2 upright1 upright2
//   row 2: up1 up2 upleft1 upleft2 left1 left2 dwleft1 dwleft2
//   row 3: dtogi1 dtogi2 rtogi1 rtogi2 utogi1 utogi2 ltogi1 ltogi2
// (down: the cat's face; up: its back and tail; dtogi: claws at the bottom; utogi: claws at the top.)
// [oneko column, oneko row, archive column, archive row]
const ARCHIVE_TO_ONEKO = [
  [3, 3, 0, 0], // idle: mati2
  [7, 3, 7, 0], // alert: awake
  [5, 0, 2, 0], [6, 0, 3, 0], [7, 0, 2, 0], // scratchSelf: kaki
  [3, 2, 4, 0], // tired: mati3
  [2, 0, 5, 0], [2, 1, 6, 0], // sleeping
  [1, 2, 0, 2], [1, 3, 1, 2], // N: up
  [0, 2, 6, 1], [0, 3, 7, 1], // NE: upright
  [3, 0, 4, 1], [3, 1, 5, 1], // E: right
  [5, 1, 2, 1], [5, 2, 3, 1], // SE: dwright
  [6, 3, 0, 1], [7, 2, 1, 1], // S: down
  [5, 3, 6, 2], [6, 1, 7, 2], // SW: dwleft
  [4, 2, 4, 2], [4, 3, 5, 2], // W: left
  [1, 0, 2, 2], [1, 1, 3, 2], // NW: upleft
  [0, 0, 4, 3], [0, 1, 5, 3], // scratchWallN: utogi
  [2, 2, 2, 3], [2, 3, 3, 3], // scratchWallE: rtogi
  [7, 1, 0, 3], [6, 2, 1, 3], // scratchWallS: dtogi
  [4, 0, 6, 3], [4, 1, 7, 3], // scratchWallW: ltogi
];

// Running directions clockwise from up, as [column, row] of their first frame in the archive's layout.
const RING = [[0, 2], [6, 1], [4, 1], [2, 1], [0, 1], [6, 2], [4, 2], [2, 2]];
// Frames that are each other's mirror image (left / right): right-left, dwright-dwleft, upright-upleft, rtogi-ltogi.
const MIRROR = { '4,1': [4, 2], '2,1': [6, 2], '6,1': [2, 2], '2,3': [6, 3] };
for (const k of Object.keys(MIRROR)) MIRROR[MIRROR[k].join(',')] = k.split(',').map(Number);

let indexCache = null;
function index() {
  if (!indexCache) {
    try { indexCache = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')); } catch (e) { indexCache = { sheets: [] }; }
  }
  return indexCache;
}

function list() {
  return index().sheets || [];
}

function find(id) {
  return list().find((s) => s.id === id) || null;
}

function archivePng(id) {
  if (!find(id) || !/^[a-z0-9-]+$/.test(id)) throw new Error('No sheet named ' + id);
  return fs.readFileSync(path.join(DIR, id + '.png'));
}

// ---- PNG ----
function decodePng(b) {
  if (!Buffer.isBuffer(b) || b.length < 33 || b.toString('ascii', 1, 4) !== 'PNG') throw new Error('Not a PNG picture');
  let p = 8; let w = 0; let h = 0; let bit = 8; let type = 6; let interlace = 0;
  const pal = []; let trns = null; const idat = [];
  while (p + 8 <= b.length) {
    const len = b.readUInt32BE(p);
    const t = b.toString('ascii', p + 4, p + 8);
    const d = b.slice(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bit = d[8]; type = d[9]; interlace = d[12]; }
    else if (t === 'PLTE') for (let i = 0; i + 2 < d.length; i += 3) pal.push([d[i], d[i + 1], d[i + 2]]);
    else if (t === 'tRNS') trns = d;
    else if (t === 'IDAT') idat.push(d);
    else if (t === 'IEND') break;
    p += 12 + len;
  }
  if (!w || !h || w * h > 16e6) throw new Error('A picture of an odd size');
  if (interlace) throw new Error('Interlaced PNGs aren’t read: save it again without interlacing');
  const chans = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!chans || (type !== 3 && type !== 0 && bit !== 8)) throw new Error('This PNG’s colour format isn’t read: save it as 8-bit RGBA');
  const bitsPP = chans * bit;
  const stride = Math.ceil(w * bitsPP / 8);
  const pb = Math.max(1, bitsPP >> 3);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < h * (stride + 1)) throw new Error('The PNG is cut short');
  const out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = Buffer.from(raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= pb ? line[i - pb] : 0;
      const up = prev[i];
      const c = i >= pb ? prev[i - pb] : 0;
      if (f === 1) line[i] = (line[i] + a) & 255;
      else if (f === 2) line[i] = (line[i] + up) & 255;
      else if (f === 3) line[i] = (line[i] + ((a + up) >> 1)) & 255;
      else if (f === 4) {
        const q = a + up - c; const pa = Math.abs(q - a); const pq = Math.abs(q - up); const pc = Math.abs(q - c);
        line[i] = (line[i] + (pa <= pq && pa <= pc ? a : pq <= pc ? up : c)) & 255;
      }
    }
    const sample = (x) => {
      if (bit === 8) return line[x];
      const per = 8 / bit;
      return (line[Math.floor(x / per)] >> (8 - bit * ((x % per) + 1))) & ((1 << bit) - 1);
    };
    for (let x = 0; x < w; x++) {
      let px;
      if (type === 6) px = [line[x * 4], line[x * 4 + 1], line[x * 4 + 2], line[x * 4 + 3]];
      else if (type === 2) px = [line[x * 3], line[x * 3 + 1], line[x * 3 + 2], 255];
      else if (type === 4) px = [line[x * 2], line[x * 2], line[x * 2], line[x * 2 + 1]];
      else if (type === 0) { const v = Math.round(sample(x) * 255 / ((1 << bit) - 1)); px = [v, v, v, 255]; }
      else { const i = sample(x); const c = pal[i] || [0, 0, 0]; px = [c[0], c[1], c[2], trns && i < trns.length ? trns[i] : 255]; }
      out[(y * w + x) * 4] = px[0]; out[(y * w + x) * 4 + 1] = px[1]; out[(y * w + x) * 4 + 2] = px[2]; out[(y * w + x) * 4 + 3] = px[3];
    }
    prev = line;
  }
  return { w, h, px: out };
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePng({ w, h, px }) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) px.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Laid out like The Neko Archive's sheets: 32 x 32 frames 33 pixels apart, 8 across, at least 4 down.
function isArchiveLayout(img) {
  return img.w === 263 && img.h >= 32 * 4 + 3;
}

// Any sheet → the cat windows' layout (8 x 4 frames, transparent background).
function toCatLayout(img) {
  if (!isArchiveLayout(img)) {
    if (img.w % 8 || img.h % 4 || img.w < 8) throw new Error('The sheet isn’t laid out in 8 × 4 frames');
    return img;
  }
  const T = 32;
  // The archive's sheets have a solid background: the colour of the first frame's corner is see-through.
  const key = img.px[3] === 255 ? [img.px[0], img.px[1], img.px[2]] : null;
  const pixel = (c, r, x, y) => {
    const s = ((r * 33 + y) * img.w + c * 33 + x) * 4;
    const keyed = key && img.px[s] === key[0] && img.px[s + 1] === key[1] && img.px[s + 2] === key[2];
    return [img.px[s], img.px[s + 1], img.px[s + 2], keyed ? 0 : img.px[s + 3]];
  };
  const filled = new Map();
  const has = (c, r) => {
    const k = c + ',' + r;
    if (!filled.has(k)) {
      let n = 0;
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (pixel(c, r, x, y)[3] > 127) n += 1;
      filled.set(k, n >= 30);
    }
    return filled.get(k);
  };
  // A frame the sheet doesn't have: its pair, the other side's frame turned round, the nearest way of running,
  // sitting, awake, then anything it has.
  const partner = (c, r) => (r > 0 ? [c ^ 1, r] : c === 2 ? [3, 0] : c === 3 ? [2, 0] : c === 5 ? [6, 0] : c === 6 ? [5, 0] : null);
  const source = (c, r) => {
    const tries = [[c, r, false]];
    const p = partner(c, r);
    if (p) tries.push([p[0], p[1], false]);
    for (const [cc, rr] of [[c, r], p].filter(Boolean)) {
      const m = MIRROR[(cc & ~1) + ',' + rr];
      if (m) tries.push([m[0] + (cc & 1), m[1], true], [m[0] + ((cc & 1) ^ 1), m[1], true]);
    }
    const ring = RING.findIndex(([rc, rr]) => rr === r && rc === (c & ~1));
    if (ring >= 0) {
      for (let d = 1; d <= 4; d++) {
        for (const i of [(ring + d) % 8, (ring + 8 - d) % 8]) tries.push([RING[i][0], RING[i][1], false], [RING[i][0] + 1, RING[i][1], false]);
      }
    }
    tries.push([0, 0, false], [7, 0, false]);
    for (let rr = 0; rr < 4; rr++) for (let cc = 0; cc < 8; cc++) tries.push([cc, rr, false]);
    return tries.find(([tc, tr]) => has(tc, tr)) || [c, r, false];
  };
  const out = { w: 8 * T, h: 4 * T, px: Buffer.alloc(8 * T * 4 * T * 4) };
  for (const [oc, or, ac, ar] of ARCHIVE_TO_ONEKO) {
    const [sc, sr, flip] = source(ac, ar);
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const v = pixel(sc, sr, flip ? T - 1 - x : x, y);
        const d = ((or * T + y) * out.w + oc * T + x) * 4;
        out.px[d] = v[0]; out.px[d + 1] = v[1]; out.px[d + 2] = v[2]; out.px[d + 3] = v[3];
      }
    }
  }
  return out;
}

// The file the cat's windows load for this sheet, made once in `dir` (the plugin's data folder).
function catSheet(dir, id) {
  const file = path.join(dir, 'skin-' + id + '-' + VERSION + '.png');
  if (!fs.existsSync(file)) fs.writeFileSync(file, encodePng(toCatLayout(decodePng(archivePng(id)))));
  return file;
}

// A person's own file: a PNG is turned into the windows' layout; a GIF is given as it is (oneko.gif's layout).
function ownSheet(dir, src) {
  if (/\.gif$/i.test(src)) return src;
  const st = fs.statSync(src);
  const file = path.join(dir, 'own-' + VERSION + '-' + Math.round(st.mtimeMs) + '-' + st.size + '.png');
  if (!fs.existsSync(file)) fs.writeFileSync(file, encodePng(toCatLayout(decodePng(fs.readFileSync(src)))));
  return file;
}

module.exports = { list, find, index, archivePng, decodePng, encodePng, toCatLayout, isArchiveLayout, catSheet, ownSheet, ARCHIVE_TO_ONEKO };
