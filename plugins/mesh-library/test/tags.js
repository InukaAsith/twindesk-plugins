// Media Library. GPL-3.0, see LICENSE.
// Reading what files say, and guessing it from their names. node plugins/mesh-library/test/tags.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const T = require('../lib/tags.js');
const { sound, id3, id3v1, xing, JPEG } = require('./mp3.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-tags-'));
let n = 0;
const read = async (...bits) => { const f = path.join(tmp, `${n++}.mp3`); fs.writeFileSync(f, Buffer.concat(bits)); const o = await T.read(f); o.pic = await T.picture(f); return o; };
const has = (o, want, what) => { for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(o[k], v, `${what}: ${k}`); };

(async () => {
  const s = sound(9, 5);
  const bare = await read(s);
  has(bare, { l: 9, k: 64, t: undefined, z: undefined, pic: null }, 'no tags');
  const full = { TIT2: 'Rayando el Sol', TPE1: 'Maná', TPE2: 'Maná y más', TALB: 'Falta Amor', TRCK: '3/10', TPOS: '2/2', TYER: '1990', TCON: '(17)' };
  const want = { t: 'Rayando el Sol', a: 'Maná', A: 'Maná y más', b: 'Falta Amor', n: 3, d: 2, y: 1990, g: 'Rock', l: 9, id: bare.id };
  for (const [v, enc] of [[3, 0], [3, 1], [4, 3], [4, 1]]) has(await read(id3(v, enc, full), s), want, `ID3v2.${v}, encoding ${enc}`);
  has(await read(id3(2, 0, { TT2: 'Dos', TP1: 'Uno', PIC: JPEG }), s), { t: 'Dos', a: 'Uno', c: 1, pic: { type: 'image/jpeg', data: JPEG }, id: bare.id }, 'ID3v2.2');
  has(await read(id3(3, 1, { ...full, APIC: JPEG }), s), { ...want, c: 1, pic: { type: 'image/jpeg', data: JPEG } }, 'a picture');
  has(await read(s, id3v1('Título', 'Quién', 'Álbum', 1985, 7, 13)), { t: 'Título', a: 'Quién', b: 'Álbum', y: 1985, n: 7, g: 'Pop', id: bare.id }, 'ID3v1');
  has(await read(id3(3, 0, { TIT2: Buffer.from('Canción', 'utf8').toString('latin1') }), s), { t: 'Canción' }, 'UTF-8 that says it is Latin-1');
  has(await read(id3(4, 3, { TIT2: 'a\0b', TDRC: '2004-05-01', TCON: 'Salsa' }), s), { t: 'a', y: 2004, g: 'Salsa' }, 'more than one value, a full date');
  has(await read(xing(1000), s), { l: 26 }, 'length from the VBR header');
  assert.notStrictEqual((await read(sound(9, 6))).id, bare.id, 'another sound, another id');
  const two = Buffer.alloc(731 * 40); for (let i = 0; i < 40; i++) two.writeUInt32BE(0xfffdb000, i * 731); // 224 kbit/s, layer II
  has(await read(two), { l: 1, k: 224, z: undefined }, 'an old layer II file');
  const wv = Buffer.alloc(44 + 16000); wv.write('RIFF', 0); wv.write('WAVEfmt ', 8); wv.writeUInt32LE(16, 16); wv.writeUInt32LE(8000, 28); wv.write('data', 36); wv.writeUInt32LE(16000, 40);
  has(await read(wv), { l: 2, z: undefined }, 'a WAV called .mp3');
  // Damaged, cut short or not music: said so, never a crash.
  for (const [b, what] of [[Buffer.alloc(0), 'empty'], [Buffer.from('hello'), 'text'], [Buffer.alloc(9000, 7), 'noise'], [id3(3, 1, full), 'tags only']]) assert.strictEqual((await read(b)).z, 1, what);
  const cut = id3(3, 1, { ...full, APIC: Buffer.concat([JPEG, Buffer.alloc(5000)]) });
  for (let i = 1; i < cut.length; i += 97) assert.ok((await read(cut.subarray(0, i))).id);
  for (let i = 0; i < 300; i++) { const b = Buffer.concat([id3(4, 3, full), sound(0.5)]); for (let k = 0; k < 6; k++) b[(i * 131 + k * 977) % b.length] = (i * 7 + k * 53) % 256; assert.ok((await read(b)).id); }
  for (const ext of ['flac', 'm4a', 'ogg', 'opus', 'wav', 'wma', 'aac']) for (const b of [Buffer.alloc(0), Buffer.from('nothing'), Buffer.alloc(5000, 255), Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(900, 3)]), Buffer.concat([Buffer.from('OggS'), Buffer.alloc(900, 9)]), Buffer.concat([Buffer.from('\0\0\0\x20moov\0\0\0\x08moov'), Buffer.alloc(99)])]) {
    const f = path.join(tmp, `${n++}.${ext}`); fs.writeFileSync(f, b); assert.strictEqual((await T.read(f)).z, 1, `${ext}: damaged`); assert.strictEqual(await T.picture(f), null);
  }
  await assert.rejects(T.read(path.join(tmp, 'none.mp3')), /ENOENT/, 'the disk’s errors aren’t the file’s');

  // ---- names ----
  const g = (rel, o = {}) => { const { G, ...x } = T.guess(rel, o); return x; };
  for (const [rel, o, w] of [
    ['Shakira/Pies Descalzos (1995)/03 - Estoy Aquí.mp3', {}, { t: 'Estoy Aquí', a: 'Shakira', b: 'Pies Descalzos', y: 1995, n: 3 }],
    ['Varios/Maná - Rayando el Sol.mp3', {}, { t: 'Rayando el Sol', a: 'Maná' }],
    ['Rock/01. Soda Stereo - De Música Ligera (Official Video).mp3', { t: 'Track 01' }, { t: 'De Música Ligera', a: 'Soda Stereo', n: 1 }],
    ['Queen - A Night at the Opera [1975]/CD1/11 Bohemian Rhapsody.mp3', { a: 'Queen' }, { t: 'Bohemian Rhapsody', a: 'Queen', b: 'A Night at the Opera', y: 1975, n: 11 }],
    ['X/Persiana Americana - Soda Stereo.mp3', { a: 'Soda Stereo' }, { t: 'Persiana Americana', a: 'Soda Stereo' }],
    ['Mp3/50 Cent - In Da Club.mp3', {}, { t: 'In Da Club', a: '50 Cent' }], ['99 Luftballons.mp3', {}, { t: '99 Luftballons' }],
    ['Banda/04 ME ESTOY ENAMORANDO.mp3', { t: '04 ME ESTOY ENAMORANDO', a: '04 ME ESTOY ENAMORANDO' }, { t: 'ME ESTOY ENAMORANDO', a: 'Banda', n: 4 }],
    ['MP3/A/song_name_here.mp3', {}, { t: 'song name here' }],
  ]) { const x = g(rel, o); for (const k of ['t', 'a', 'b', 'y', 'n']) if (k !== 'b' || w.b) assert.strictEqual(x[k], w[k], `${rel}: ${k}`); }
  assert.strictEqual(T.guess('A/B/x.mp3', { t: 'T', a: 'A', b: 'B' }).G, undefined, 'nothing guessed');
  assert.strictEqual(T.norm('  Canción – ÑANDÚ (2) '), 'cancion nandu 2');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library tags: ok');
})().catch((e) => { console.error(e); process.exit(1); });
