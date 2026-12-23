// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// The built-in cat: original 16 x 16 pixel art in the classic Neko style, drawn 2x into 32 x 32 tiles and
// laid out like oneko.gif (8 columns x 4 rows), so a person's own oneko-style sheet can replace it.
'use strict';
const zlib = require('zlib');

const VERSION = 1;

const PAL = {
  k: [28, 28, 32, 255],
  w: [255, 255, 255, 255],
  p: [255, 150, 175, 255],
  g: [205, 205, 215, 255],
};

const ART = {
  idle: [
    '................',
    '..k.........k...',
    '.kpk.......kpk..',
    '.kwpk.....kpwk..',
    '.kwwwkkkkkwwwk..',
    '.kwwwwwwwwwwwk..',
    'kwwwkwwwwwkwwwk.',
    'kwwwkwwwwwkwwwk.',
    'kwwwwwwpwwwwwwk.',
    '.kwwwwkwkwwwwk..',
    '..kkwwwwwwwkk...',
    '..kwwwwwwwwwk...',
    '.kwwwkwwwkwwwk..',
    '.kwwwkwwwkwwwkkk',
    '.kwwwkwwwkwwwwwk',
    '..kkkkkkkkkkkkk.',
  ],
  alert: [
    '..k.........k...',
    '.kpk.......kpk..',
    '.kwpk.....kpwk..',
    '.kwwwkkkkkwwwk..',
    '.kwwwwwwwwwwwk..',
    'kwwkkwwwwwkkwwk.',
    'kwwkkwwwwwkkwwk.',
    'kwwkkwwwwwkkwwk.',
    'kwwwwwwpwwwwwwk.',
    '.kwwwwkwkwwwwk..',
    '..kkwwwwwwwkk...',
    '..kwwwwwwwwwk...',
    '.kwwwkwwwkwwwk..',
    '.kwwwkwwwkwwwkkk',
    '.kwwwkwwwkwwwwwk',
    '..kkkkkkkkkkkkk.',
  ],
  tired: [
    '................',
    '..k.........k...',
    '.kpk.......kpk..',
    '.kwpk.....kpwk..',
    '.kwwwkkkkkwwwk..',
    '.kwwwwwwwwwwwk..',
    'kwwwwwwwwwwwwwk.',
    'kwwkkkwwwkkkwwk.',
    'kwwwwwwpwwwwwwk.',
    '.kwwwwkpkwwwwk..',
    '..kkwwwkwwwkk...',
    '..kwwwwwwwwwk...',
    '.kwwwkwwwkwwwk..',
    '.kwwwkwwwkwwwkkk',
    '.kwwwkwwwkwwwwwk',
    '..kkkkkkkkkkkkk.',
  ],
  self1: [
    '................',
    '..k.........k...',
    '.kpk.......kpk.k',
    '.kwpk.....kpwkkw',
    '.kwwwkkkkkwwwkwk',
    '.kwwwwwwwwwwwkwk',
    'kwwwwwwwwwkkwkwk',
    'kwwkkkwwwwwwwwk.',
    'kwwwwwwpwwwwwwk.',
    '.kwwwwkwkwwwwwk.',
    '..kkwwwwwwwwwk..',
    '..kwwwwwwwwwk...',
    '.kwwwkwwwwwwk...',
    '.kwwwkwwwwwwk...',
    '.kwwwkwwwwwwkkk.',
    '..kkkkkkkkkkkkk.',
  ],
  self2: [
    '................',
    '..k.........k...',
    '.kpk.......kpk..',
    '.kwpk.....kpwk.k',
    '.kwwwkkkkkwwwkkw',
    '.kwwwwwwwwwwwkwk',
    'kwwwwwwwwwkkwkwk',
    'kwwkkkwwwwwwwkwk',
    'kwwwwwwpwwwwwwk.',
    '.kwwwwkwkwwwwwk.',
    '..kkwwwwwwwwwk..',
    '..kwwwwwwwwwk...',
    '.kwwwkwwwwwwk...',
    '.kwwwkwwwwwwk...',
    '.kwwwkwwwwwwkkk.',
    '..kkkkkkkkkkkkk.',
  ],
  sleep1: [
    '................',
    '................',
    '................',
    '................',
    '...........kkk..',
    '............k...',
    '...........kkk..',
    '................',
    '....kkkkkkkk....',
    '..kkwwwwwwwwkk..',
    '.kwwwwwwwwwwwwk.',
    'kpwwwwwwwwwwwwwk',
    'kwkkwwwwwwkkkwwk',
    'kwwwwwwwwwwwwkwk',
    '.kkwwwwwwwwwwwk.',
    '...kkkkkkkkkkk..',
  ],
  sleep2: [
    '................',
    '..........kkkk..',
    '............k...',
    '...........k....',
    '..........kkkk..',
    '................',
    '................',
    '....kkkkkkkk....',
    '..kkwwwwwwwwkk..',
    '.kwwwwwwwwwwwwk.',
    'kpwwwwwwwwwwwwwk',
    'kwkkwwwwwwkkkwwk',
    'kwwwwwwwwwwwwkwk',
    'kwwwwwwwwwwwwwwk',
    '.kkwwwwwwwwwwkk.',
    '...kkkkkkkkkk...',
  ],
  e1: [
    '................',
    '................',
    '................',
    '...........k..k.',
    '..........kpkkpk',
    '..........kwwwwk',
    'k.........kwkwwk',
    '.k.kkkkkkkkwkwwk',
    '..kwwwwwwwwwwwpk',
    '..kwwwwwwwwwwkk.',
    '..kwwwwwwwwwk...',
    '.kwwkkkkkkwwk...',
    'kwwk.....kwwk...',
    'kkk.......kwwk..',
    '...........kkk..',
    '................',
  ],
  e2: [
    '................',
    '................',
    '................',
    '...........k..k.',
    '..........kpkkpk',
    '..........kwwwwk',
    '..........kwkwwk',
    'kk.kkkkkkkkwkwwk',
    '..kwwwwwwwwwwwpk',
    '..kwwwwwwwwwwkk.',
    '..kwwwwwwwwwk...',
    '...kwkkkkkwk....',
    '...kwk...kwk....',
    '...kwk...kwk....',
    '...kkk...kkk....',
    '................',
  ],
  n1: [
    '................',
    '...k.......k....',
    '..kpk.....kpk...',
    '..kwwkkkkkwwk...',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '...kkwwwwwkk....',
    '..kwwwwwwwwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwwwwwwwwwwk..',
    '.kwwwwwwwwwwwk..',
    '..kwwwwwwwwwk...',
    '..kwwk...kwwk...',
    '..kwwk....kkk...',
    '..kkk...........',
    '................',
  ],
  n2: [
    '................',
    '...k.......k....',
    '..kpk.....kpk...',
    '..kwwkkkkkwwk...',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '...kkwwwwwkk....',
    '..kwwwwwwwwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwwwwwwwwwwk..',
    '.kwwwwwwwwwwwk..',
    '..kwwwwwwwwwk...',
    '..kwwk...kwwk...',
    '...kkk...kwwk...',
    '..........kkk...',
    '................',
  ],
  s1: [
    '................',
    '...k.......k....',
    '..kpk.....kpk...',
    '..kwwkkkkkwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwwwwpwwwwwk..',
    '..kwwwkwkwwwk...',
    '...kkwwwwwkk....',
    '..kwwwwwwwwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwk.....kwwk..',
    '.kwwk......kkk..',
    '.kkk............',
    '................',
  ],
  s2: [
    '................',
    '...k.......k....',
    '..kpk.....kpk...',
    '..kwwkkkkkwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwwwwpwwwwwk..',
    '..kwwwkwkwwwk...',
    '...kkwwwwwkk....',
    '..kwwwwwwwwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwk.....kwwk..',
    '..kkk.....kwwk..',
    '............kkk.',
    '................',
  ],
  we1: [
    '................',
    '..........k...k.',
    '.........kpk.kpk',
    '.........kwwkwwk',
    '.........kwkwkwk',
    '........kwwwwwpk',
    '.......kwwwwwkkk',
    '......kwwwwwwkwk',
    '......kwwwwwwwwk',
    '.....kwwwwwwwk..',
    '.....kwwwwwwwk..',
    '.....kwwwwwwwk..',
    '.....kwwwwwwwk..',
    '....kwwwk.kwwk..',
    '...kkkkk..kkkk..',
    '................',
  ],
  we2: [
    '................',
    '..........k...k.',
    '.........kpk.kpk',
    '.........kwwkwwk',
    '.........kwkwkwk',
    '........kwwwwwpk',
    '.......kwwwwwk..',
    '......kwwwwwwk..',
    '......kwwwwwwkwk',
    '.....kwwwwwwwwwk',
    '.....kwwwwwwwk..',
    '.....kwwwwwwwk..',
    '.....kwwwwwwwk..',
    '....kwwwk.kwwk..',
    '...kkkkk..kkkk..',
    '................',
  ],
  wn1: [
    '.kwk.......kwk..',
    '.kwk.......kwk..',
    '.kwk.k...k.kwk..',
    '.kwkkpk.kpkkwk..',
    '..kkwwkkkwwkk...',
    '...kwwwwwwwk....',
    '...kwwwwwwwk....',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '...kwwwwwwwk....',
    '...kwwk.kwwk....',
    '...kkkk.kkkk....',
    '................',
    '................',
  ],
  wn2: [
    '...........kwk..',
    '.kwk.......kwk..',
    '.kwk.k...k.kwk..',
    '.kwkkpk.kpkkwk..',
    '.kwkwwkkkwwkk...',
    '..kkwwwwwwwk....',
    '...kwwwwwwwk....',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '..kwwwwwwwwwk...',
    '...kwwwwwwwk....',
    '...kwwk.kwwk....',
    '...kkkk.kkkk....',
    '................',
    '................',
  ],
  ws1: [
    '................',
    '................',
    '...k.......k....',
    '..kpk.....kpk...',
    '..kwwkkkkkwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwwwwpwwwwwk..',
    '..kwwwkwkwwwk...',
    '...kkwwwwwkk....',
    '..kwwwwwwwwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwk.kwwwk.kwk..',
    '.kwk..kkk..kwk..',
    '.kkk.......kkk..',
  ],
  ws2: [
    '................',
    '................',
    '...k.......k....',
    '..kpk.....kpk...',
    '..kwwkkkkkwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwkwwwwwkwwk..',
    '.kwwwwwpwwwwwk..',
    '..kwwwkwkwwwk...',
    '...kkwwwwwkk....',
    '..kwwwwwwwwwk...',
    '.kwwwwwwwwwwwk..',
    '.kwk.kwwwk.kwk..',
    '.kkk..kkk..kwk..',
    '...........kkk..',
  ],
};

// [column, row, art, mirrored] for each of oneko.gif's 32 tiles.
const LAYOUT = [
  [3, 3, 'idle'], [7, 3, 'alert'], [3, 2, 'tired'],
  [5, 0, 'self1'], [6, 0, 'self2'], [7, 0, 'self1'],
  [0, 0, 'wn1'], [0, 1, 'wn2'],
  [7, 1, 'ws1'], [6, 2, 'ws2'],
  [2, 2, 'we1'], [2, 3, 'we2'],
  [4, 0, 'we1', true], [4, 1, 'we2', true],
  [2, 0, 'sleep1'], [2, 1, 'sleep2'],
  [1, 2, 'n1'], [1, 3, 'n2'],
  [0, 2, 'e1'], [0, 3, 'e2'],
  [3, 0, 'e1'], [3, 1, 'e2'],
  [5, 1, 'e1'], [5, 2, 'e2'],
  [6, 3, 's1'], [7, 2, 's2'],
  [5, 3, 'e1', true], [6, 1, 'e2', true],
  [4, 2, 'e1', true], [4, 3, 'e2', true],
  [1, 0, 'e1', true], [1, 1, 'e2', true],
];

function rows(name, mirror) {
  const art = ART[name];
  if (!art) throw new Error('No art named ' + name);
  return art.map((r) => {
    const line = (r + '................').slice(0, 16);
    return mirror ? line.split('').reverse().join('') : line;
  });
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// The sheet as a PNG: 256 x 128, RGBA.
function sheetPng() {
  const T = 32;
  const W = 8 * T;
  const H = 4 * T;
  const px = Buffer.alloc(W * H * 4);
  for (const [col, row, name, mirror] of LAYOUT) {
    const art = rows(name, mirror);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const c = PAL[art[y][x]];
        if (!c) continue;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const X = col * T + x * 2 + dx;
            const Y = row * T + y * 2 + dy;
            c.forEach((v, i) => { px[(Y * W + X) * 4 + i] = v; });
          }
        }
      }
    }
  }
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    px.copy(raw, y * (1 + W * 4) + 1, y * W * 4, (y + 1) * W * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = { VERSION, ART, LAYOUT, sheetPng, crc32 };
