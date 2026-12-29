// Media Library. GPL-3.0, see LICENSE.
// Made-up MP3s for the tests: silence that any player takes, 64 kbit/s mono, each seed another sound; with tags of any kind.
'use strict';

const RATE = 208; // bytes of a frame of 26.12 ms
function sound(seconds, seed = 1) {
  const n = Math.round((seconds * 44100) / 1152), b = Buffer.alloc(n * RATE);
  for (let i = 0; i < n; i++) { b.writeUInt32BE(0xfffb50c4, i * RATE); for (let k = 21; k < RATE; k++) b[i * RATE + k] = (seed * 31 + i * 7 + k) % 200; }
  return b;
}
const size7 = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
// enc: 0 Latin-1, 1 UTF-16, 3 UTF-8; frames: {TIT2: 'x', APIC: Buffer}
function id3(version, enc, frames) {
  const out = [];
  for (const [k, v] of Object.entries(frames)) {
    const body = Buffer.isBuffer(v) ? (version === 2 ? Buffer.concat([Buffer.from('\0JPG\x03\0', 'latin1'), v]) : Buffer.concat([Buffer.from('\0image/jpeg\0\x03\0', 'latin1'), v]))
      : Buffer.concat([Buffer.from([enc]), enc === 1 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(v, 'utf16le')]) : Buffer.from(v, enc === 0 ? 'latin1' : 'utf8')]);
    if (version === 2) out.push(Buffer.from(k), u32(body.length).subarray(1), body); else out.push(Buffer.from(k), version === 4 ? size7(body.length) : u32(body.length), Buffer.alloc(2), body);
  }
  const all = Buffer.concat([...out, Buffer.alloc(64)]);
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([version, 0, 0]), size7(all.length), all]);
}
function id3v1(t, a, b, y, n, g) {
  const o = Buffer.alloc(128); o.write('TAG', 0); o.write(t, 3, 30, 'latin1'); o.write(a, 33, 30, 'latin1'); o.write(b, 63, 30, 'latin1'); o.write(String(y), 93, 4, 'latin1'); o[126] = n; o[127] = g; return o;
}
function xing(frames) { const b = Buffer.alloc(RATE); b.writeUInt32BE(0xfffb50c4, 0); b.write('Xing', 21, 'latin1'); b.writeUInt32BE(1, 25); b.writeUInt32BE(frames, 29); return b; }
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

module.exports = { sound, id3, id3v1, xing, JPEG };
