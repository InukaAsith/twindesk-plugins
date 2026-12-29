// Media Library. GPL-3.0, see LICENSE.
// What a music file says about itself, read without loading it whole: MP3 (ID3v1, v2.2 to v2.4), FLAC, M4A/AAC, Ogg and Opus,
// WAV and WMA. Never writes.
//   read(file, size) → {t, a, A, b, y, n, d, g, l, k, c, z, id}   only what there is:
//     title, artist, album artist, album, year, track, disc, genre, length (s), kbit/s, c: has a picture, z: damaged,
//     id: the sound's own name, the same for the same recording file on any computer, whatever its name or its tags
//   picture(file) → {type, data} | null
//   guess(rel, tags) → tags with what is missing taken from the names of the file and its folders, and G: 1 if any was
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BLOCK = 32 * 1024;
const MAX_PICTURE = 12 * 1024 * 1024;
const SOUND = ['mp3', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'wma'];

// Small reads through one block, as the parsers hop from header to header.
class Reader {
  constructor(fd, size) { this.fd = fd; this.size = size; this.at = -1; this.b = Buffer.alloc(0); }
  async get(pos, n) {
    if (pos < 0 || pos >= this.size || n <= 0) return Buffer.alloc(0);
    n = Math.min(n, this.size - pos);
    if (this.at < 0 || pos < this.at || pos + n > this.at + this.b.length) {
      const b = Buffer.allocUnsafe(Math.min(Math.max(n, BLOCK), this.size - pos));
      const { bytesRead } = await this.fd.read(b, 0, b.length, pos);
      this.at = pos; this.b = b.subarray(0, bytesRead);
    }
    return this.b.subarray(pos - this.at, pos - this.at + n);
  }
}

const clean = (s) => String(s || '').replace(/[\u0000-\u001f\u007f\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
const num = (s) => { const n = parseInt(s, 10); return n > 0 && n < 10000 ? n : 0; };
const year = (s) => { const m = /(?:^|\D)((?:19|20)\d\d)(?:\D|$)/.exec(String(s || '')); return m ? Number(m[1]) : 0; };
const strict = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('windows-1252');
// "Latin-1" in old tags is whatever the program that wrote them had: UTF-8 when it reads as such, else Windows' Western.
function old(b) {
  if (b.some((c) => c > 127)) try { return strict.decode(b); } catch (_) { return latin.decode(b); }
  return b.toString('latin1');
}
function text(b, enc) {
  if (enc === 1 || enc === 2) {
    const big = enc === 2 ? !(b[0] === 0xff && b[1] === 0xfe) : b[0] === 0xfe && b[1] === 0xff;
    if (b.length % 2) b = b.subarray(0, b.length - 1);
    return (big ? Buffer.from(b).swap16() : b).toString('utf16le');
  }
  return enc === 3 ? b.toString('utf8') : old(b);
}
const first = (s) => clean(String(s).replace(/^\ufeff/, '').split('\0').find((x) => clean(x)) || '');

const GENRES = 'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|AlternRock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock|Folk|Folk-Rock|National Folk|Swing|Fast Fusion|Bebob|Latin|Revival|Celtic|Bluegrass|Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Porn Groove|Satire|Slow Jam|Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|Euro-House|Dance Hall'.split('|');
function genre(s) {
  s = clean(s);
  const m = /^\(?(\d{1,3})\)?$/.exec(s) || /^\((\d{1,3})\)/.exec(s);
  if (!m) return s.slice(0, 60);
  const rest = s.slice(m[0].length).trim();
  return (rest || GENRES[Number(m[1])] || '').slice(0, 60);
}

const put = (o, k, v) => { if (v && !o[k]) o[k] = v; };

// ---- MP3 ----

const syncsafe = (b, i) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
const V2 = { TT2: 'TIT2', TP1: 'TPE1', TP2: 'TPE2', TAL: 'TALB', TYE: 'TYER', TRK: 'TRCK', TPA: 'TPOS', TCO: 'TCON', TLE: 'TLEN', PIC: 'APIC' };
const WANT = { TIT2: 't', TPE1: 'a', TPE2: 'A', TALB: 'b', TCON: 'g' };

// Its frames, one by one: fn(name, position of the body, length). → where the sound starts
async function id3(r, fn, base = 0) {
  const h = await r.get(base, 10);
  if (h.length < 10 || h.toString('latin1', 0, 3) !== 'ID3' || h[3] > 4) return base;
  const v = h[3], flags = h[5], end = base + 10 + syncsafe(h, 6) + (v === 4 && flags & 16 ? 10 : 0);
  let p = base + 10;
  if (v > 2 && flags & 64) { const x = await r.get(p, 4); if (x.length === 4) p += v === 4 ? syncsafe(x, 0) : x.readUInt32BE(0) + 4; }
  const head = v === 2 ? 6 : 10, stop = Math.min(end, r.size);
  for (let i = 0; i < 500 && p + head < stop; i++) {
    const f = await r.get(p, head);
    const name = f.toString('latin1', 0, v === 2 ? 3 : 4);
    if (f.length < head || !/^[A-Z][A-Z0-9 ]+$/.test(name)) break;
    let n = v === 2 ? f.readUIntBE(3, 3) : v === 4 ? syncsafe(f, 4) : f.readUInt32BE(4);
    if (v === 4 && f.readUInt32BE(4) !== n) { // iTunes wrote plain sizes in 2.4: believed when a frame follows there
      const next = await r.get(p + head + f.readUInt32BE(4), 4);
      if (/^[A-Z][A-Z0-9]{3}$/.test(next.toString('latin1'))) n = f.readUInt32BE(4);
    }
    if (n <= 0 || p + head + n > stop) break;
    const odd = v === 3 ? f[9] & 0xc0 : v === 4 ? f[9] & 0x0c : 0; // packed or encrypted
    const skip = v === 4 && f[9] & 1 ? 4 : 0;
    if (!odd) await fn(v === 2 ? V2[name] || name : name, p + head + skip, n - skip, flags & 128 || (v === 4 && f[9] & 2));
    p += head + n;
  }
  return end;
}

const RATES = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const RATES2 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384]; // layer II, as some old .mp3 files are
const HZ = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
function frame(b, i) { // an MPEG layer III or II header
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const v = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, br = b[i + 2] >> 4, sr = (b[i + 2] >> 2) & 3;
  if (v === 1 || (layer !== 1 && layer !== 2) || br === 0 || br === 15 || sr === 3) return null;
  const two = layer === 2, rate = two && v === 3 ? RATES2[br] : RATES[v === 3 ? 1 : 2][br], hz = HZ[v][sr], samples = v === 3 || two ? 1152 : 576;
  return { rate, hz, samples, layer, mono: b[i + 3] >> 6 === 3, v, len: Math.floor((samples / 8 * rate * 1000) / hz) + ((b[i + 2] >> 1) & 1) };
}

async function mp3(r, o) {
  let start = await id3(r, async (name, p, n) => {
    if (name === 'APIC') { o.c = 1; return; }
    if (name[0] !== 'T' || name === 'TXXX') return;
    const b = await r.get(p, Math.min(n, 4000)), s = first(text(b.subarray(1), b[0]));
    if (WANT[name]) put(o, WANT[name], name === 'TCON' ? genre(s) : s);
    else if (name === 'TRCK') put(o, 'n', num(s)); else if (name === 'TPOS') put(o, 'd', num(s));
    else if (/^(TYER|TDRC|TDRL|TDOR)$/.test(name)) put(o, 'y', year(s));
  });
  if (start) start = await id3(r, async () => {}, start); // a second one after it, seen now and then
  let end = r.size;
  const last = await r.get(r.size - 128, 128);
  if (last.length === 128 && last.toString('latin1', 0, 3) === 'TAG') {
    end -= 128;
    const s = (a, b) => first(old(last.subarray(a, b)));
    put(o, 't', s(3, 33)); put(o, 'a', s(33, 63)); put(o, 'b', s(63, 93)); put(o, 'y', year(s(93, 97)));
    if (!last[125] && last[126]) put(o, 'n', last[126]);
    if (last[127] < GENRES.length) put(o, 'g', GENRES[last[127]]);
  }
  // The first frame that another follows.
  let f = null, at = start;
  const b = await r.get(start, 128 * 1024);
  for (let i = 0; i + 4 < b.length && !f; i++) {
    const x = frame(b, i);
    if (!x) continue;
    const y = i + x.len + 4 <= b.length ? frame(b, i + x.len) : null;
    if ((y && y.hz === x.hz && y.layer === x.layer) || start + i + x.len >= end - 4) { f = x; at = start + i; }
  }
  if (!f) { o.z = 1; return [start, end]; }
  const x = await r.get(at, 200), side = f.v === 3 ? (f.mono ? 17 : 32) : f.mono ? 9 : 17, tag = x.toString('latin1', 4 + side, 8 + side);
  let frames = 0;
  if ((tag === 'Xing' || tag === 'Info') && x[11 + side] & 1) frames = x.readUInt32BE(12 + side);
  else if (x.toString('latin1', 36, 40) === 'VBRI') frames = x.readUInt32BE(50);
  o.l = frames ? (frames * f.samples) / f.hz : ((end - at) * 8) / (f.rate * 1000);
  o.k = frames && o.l ? ((end - at) * 8) / o.l / 1000 : f.rate;
  return [start, end];
}

// ---- FLAC, Ogg, Opus ----

const VORBIS = { TITLE: 't', ARTIST: 'a', ALBUMARTIST: 'A', 'ALBUM ARTIST': 'A', ALBUM: 'b' };
function comments(b, o) {
  let p = 4 + b.readUInt32LE(0);
  const n = b.readUInt32LE(p);
  p += 4;
  for (let i = 0; i < Math.min(n, 1000) && p + 4 <= b.length; i++) {
    const len = b.readUInt32LE(p), s = b.toString('utf8', p + 4, Math.min(p + 4 + Math.min(len, 4000), b.length)), eq = s.indexOf('=');
    p += 4 + len;
    if (eq < 1) continue;
    const k = s.slice(0, eq).toUpperCase(), v = clean(s.slice(eq + 1));
    if (VORBIS[k]) put(o, VORBIS[k], v);
    else if (k === 'GENRE') put(o, 'g', genre(v)); else if (k === 'DATE' || k === 'YEAR') put(o, 'y', year(v));
    else if (k === 'TRACKNUMBER') put(o, 'n', num(v)); else if (k === 'DISCNUMBER') put(o, 'd', num(v));
    else if (k === 'METADATA_BLOCK_PICTURE') o.c = 1;
  }
}

async function flacBlocks(r, fn) {
  let p = await id3(r, async () => {});
  if ((await r.get(p, 4)).toString('latin1') !== 'fLaC') return false;
  p += 4;
  for (let i = 0; i < 200; i++) {
    const h = await r.get(p, 4);
    if (h.length < 4) return false;
    const n = h.readUIntBE(1, 3);
    await fn(h[0] & 127, p + 4, n);
    p += 4 + n;
    if (h[0] & 128) return true;
  }
  return true;
}
async function flac(r, o) {
  const ok = await flacBlocks(r, async (type, p, n) => {
    if (type === 0) {
      const b = await r.get(p, 34);
      if (b.length < 34) return;
      const hz = b.readUIntBE(10, 3) >> 4, total = (b[13] & 15) * 2 ** 32 + b.readUInt32BE(14);
      if (hz) o.l = total / hz;
    } else if (type === 4) comments(await r.get(p, Math.min(n, 1 << 20)), o);
    else if (type === 6) o.c = 1;
  });
  if (!ok) o.z = 1;
}

async function ogg(r, o) {
  // The first pages' packets: the codec's header, then its comments.
  let p = 0, packet = [], packets = 0, hz = 0, skip = 0;
  for (let i = 0; i < 400 && packets < 2; i++) {
    const h = await r.get(p, 27);
    if (h.length < 27 || h.toString('latin1', 0, 4) !== 'OggS') break;
    const segs = Buffer.from(await r.get(p + 27, h[26]));
    let q = p + 27 + segs.length;
    for (const s of segs) {
      if (packets < 2) packet.push(Buffer.from(await r.get(q, s)));
      q += s;
      if (s === 255 || packets >= 2) continue;
      const b = Buffer.concat(packet); packet = [];
      if (packets++ === 0) {
        if (b.toString('latin1', 1, 7) === 'vorbis') hz = b.readUInt32LE(12);
        else if (b.toString('latin1', 0, 8) === 'OpusHead') { hz = 48000; skip = b.readUInt16LE(10); }
      } else if (b.toString('latin1', 1, 7) === 'vorbis') comments(b.subarray(7), o);
      else if (b.toString('latin1', 0, 8) === 'OpusTags') comments(b.subarray(8), o);
    }
    p = q;
  }
  if (!hz) { o.z = 1; return; }
  const tail = await r.get(Math.max(0, r.size - 65536), 65536), at = tail.lastIndexOf('OggS');
  if (at >= 0 && at + 14 <= tail.length) { const g = Number(tail.readBigInt64LE(at + 6)); if (g > skip) o.l = (g - skip) / hz; }
}

// ---- M4A ----

const HOLD = new Set(['moov', 'udta', 'meta', 'ilst', 'trak', 'mdia']);
async function atoms(r, from, to, fn, trail = '') {
  for (let p = from, i = 0; p + 8 <= to && i < 2000; i++) {
    const h = await r.get(p, 16);
    if (h.length < 8) return;
    let n = h.readUInt32BE(0), head = 8;
    const name = h.toString('latin1', 4, 8);
    if (n === 1 && h.length === 16) { n = Number(h.readBigUInt64BE(8)); head = 16; } else if (n === 0) n = to - p;
    if (n < head) return;
    const where = `${trail}/${name}`;
    if (HOLD.has(name)) await atoms(r, p + head + (name === 'meta' && (await r.get(p + head + 4, 4)).toString('latin1') !== 'hdlr' ? 4 : 0), Math.min(p + n, to), fn, where);
    else await fn(where, p + head, n - head);
    p += n;
  }
}
const ILST = { '\u00a9nam': 't', '\u00a9ART': 'a', aART: 'A', '\u00a9alb': 'b' };
async function m4a(r, o) {
  let seen = false;
  await atoms(r, 0, r.size, async (where, p, n) => {
    const name = where.slice(-4);
    if (where === '/moov/mvhd') {
      const b = await r.get(p, 32); seen = true;
      if (b.length < 32) return;
      const [scale, len] = b[0] === 1 ? [b.readUInt32BE(20), Number(b.readBigUInt64BE(24))] : [b.readUInt32BE(12), b.readUInt32BE(16)];
      if (scale) o.l = len / scale;
    } else if (where.includes('/ilst/')) {
      if (name === 'covr') { o.c = 1; return; }
      const b = await r.get(p, Math.min(n, 4000));
      if (b.length < 17) return;
      const v = b.subarray(16), s = clean(v.toString('utf8'));
      if (ILST[name]) put(o, ILST[name], s); else if (name === '\u00a9gen') put(o, 'g', genre(s));
      else if (name === 'gnre' && v.length > 1) put(o, 'g', GENRES[v.readUInt16BE(0) - 1]); else if (name === '\u00a9day') put(o, 'y', year(s));
      else if (name === 'trkn' && v.length > 3) put(o, 'n', v.readUInt16BE(2)); else if (name === 'disk' && v.length > 3) put(o, 'd', v.readUInt16BE(2));
    }
  });
  if (!seen) o.z = 1;
}

// ---- WAV, WMA, plain AAC ----

async function wav(r, o) {
  const h = await r.get(0, 12);
  if (h.toString('latin1', 0, 4) !== 'RIFF') { o.z = 1; return; }
  let bytes = 0;
  for (let p = 12, i = 0; p + 8 <= r.size && i < 100; i++) {
    const c = await r.get(p, 8);
    if (c.length < 8) break;
    const name = c.toString('latin1', 0, 4), n = c.readUInt32LE(4);
    if (name === 'fmt ') { const b = await r.get(p + 8, 16); if (b.length === 16) bytes = b.readUInt32LE(8); }
    if (name === 'data' && bytes) o.l = Math.min(n, r.size - p) / bytes;
    if (name === 'LIST' && (await r.get(p + 8, 4)).toString('latin1') === 'INFO') {
      const b = await r.get(p + 12, Math.min(n - 4, 20000));
      for (let q = 0; q + 8 <= b.length;) {
        const k = b.toString('latin1', q, q + 4), len = b.readUInt32LE(q + 4), s = first(old(b.subarray(q + 8, q + 8 + len)));
        if (k === 'INAM') put(o, 't', s); else if (k === 'IART') put(o, 'a', s); else if (k === 'IPRD') put(o, 'b', s); else if (k === 'IGNR') put(o, 'g', s); else if (k === 'ICRD') put(o, 'y', year(s));
        q += 8 + len + (len % 2);
      }
    }
    p += 8 + n + (n % 2);
  }
  if (!o.l) o.z = 1;
}

const G = { top: '3026b2758e66cf11a6d900aa0062ce6c', props: 'a1dcab8c47a9cf118ee400c00c205365', desc: '3326b2758e66cf11a6d900aa0062ce6c', ext: '40a4d0d207e3d21197f000a0c95ea850' };
async function wma(r, o) {
  const h = await r.get(0, 30);
  if (h.toString('hex', 0, 16) !== G.top) { o.z = 1; return; }
  const u16 = (b) => first(b.toString('utf16le'));
  for (let p = 30, i = 0, n = h.readUInt32LE(24); i < Math.min(n, 100); i++) {
    const x = await r.get(p, 24);
    if (x.length < 24) break;
    const id = x.toString('hex', 0, 16), len = Number(x.readBigUInt64LE(16));
    if (len < 24) break;
    const b = Object.values(G).includes(id) ? await r.get(p + 24, Math.min(len - 24, 1 << 20)) : null;
    if (id === G.props && b.length >= 64) o.l = Number(b.readBigUInt64LE(40)) / 1e7 - Number(b.readBigUInt64LE(56)) / 1000;
    if (id === G.desc && b.length >= 10) { const a = b.readUInt16LE(0), c = b.readUInt16LE(2); put(o, 't', u16(b.subarray(10, 10 + a))); put(o, 'a', u16(b.subarray(10 + a, 10 + a + c))); }
    if (id === G.ext && b.length > 2) {
      let q = 2;
      for (let k = b.readUInt16LE(0); k > 0 && q + 6 < b.length; k--) {
        const nl = b.readUInt16LE(q), name = u16(b.subarray(q + 2, q + 2 + nl)); q += 2 + nl;
        const type = b.readUInt16LE(q), vl = b.readUInt16LE(q + 2), v = b.subarray(q + 4, q + 4 + vl); q += 4 + vl;
        const s = type === 0 ? u16(v) : type === 3 && v.length >= 4 ? String(v.readUInt32LE(0)) : '';
        const key = { 'WM/AlbumTitle': 'b', 'WM/AlbumArtist': 'A' }[name];
        if (key) put(o, key, s); else if (name === 'WM/Genre') put(o, 'g', genre(s)); else if (name === 'WM/Year') put(o, 'y', year(s)); else if (name === 'WM/TrackNumber') put(o, 'n', num(s));
      }
    }
    p += len;
  }
}

async function aac(r, o) { // ADTS: no length in it, and too long to count: from the first second's frames
  const at = await id3(r, async () => {}), b = await r.get(at, 30000);
  let p = 0, n = 0, hz = 0;
  while (p + 7 < b.length && b[p] === 0xff && (b[p + 1] & 0xf6) === 0xf0) { hz = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000][(b[p + 2] >> 2) & 15]; p += ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5); n++; if (n > 5000) break; }
  if (!n || !hz) o.z = 1; else o.l = ((r.size - at) / (p / n)) * (1024 / hz);
}

// What it is by its first bytes, for one whose name says something else.
async function real(r) {
  const h = await r.get(0, 16), s = h.toString('latin1');
  return s.startsWith('fLaC') ? flac : s.startsWith('OggS') ? ogg : s.slice(4, 8) === 'ftyp' ? m4a : s.startsWith('RIFF') ? wav : h.toString('hex') === G.top ? wma : s.startsWith('ID3') || frame(h, 0) ? mp3 : null;
}

const PARSERS = { mp3, flac, m4a, ogg, oga: ogg, opus: ogg, wav, wma, aac };

// The same sound has the same id wherever it is: its length in bytes and three samples of it, without an MP3's tags.
async function soundId(r, from, to) {
  const h = crypto.createHash('sha1').update(String(to - from));
  const n = 16384, mid = from + Math.floor((to - from) / 2);
  for (const p of [from, mid, Math.max(from, to - n)]) h.update(await r.get(p, Math.min(n, to - p)));
  return h.digest('hex').slice(0, 20);
}

async function read(file, size, as) { // as: its kind, when its name doesn't say
  const fd = await fs.promises.open(file, 'r');
  try {
    if (size === undefined) size = (await fd.stat()).size;
    const r = new Reader(fd, size), o = {}, ext = as || path.extname(file).slice(1).toLowerCase();
    let part = null;
    if (!size) o.z = 1;
    else {
      const go = async (fn) => { try { part = await fn(r, o); } catch (e) { if (e.code) throw e; o.z = 1; } }; // the disk's error isn't the file's
      await go(PARSERS[ext]);
      const other = o.z ? await real(r) : null;
      if (other && other !== PARSERS[ext]) { delete o.z; await go(other); }
    }
    const [from, to] = part && part[1] > part[0] ? part : [0, size];
    o.id = await soundId(r, from, to);
    if (!(o.l > 0 && o.l < 1e6)) { delete o.l; if (!o.z && ext !== 'wma') o.z = 1; }
    if (o.l) { o.l = Math.round(o.l); o.k = Math.round(o.k || (size * 8) / Math.max(1, o.l) / 1000); }
    for (const k of Object.keys(o)) if (o[k] === '' || o[k] === 0 || o[k] === undefined) delete o[k];
    if (o.A === o.a) delete o.A;
    return o;
  } finally { await fd.close(); }
}

const kind = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.toString('latin1', 0, 4) === 'GIF8' ? 'image/gif' : b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '');
async function picture(file) {
  const fd = await fs.promises.open(file, 'r');
  try {
    const r = new Reader(fd, (await fd.stat()).size), ext = path.extname(file).slice(1).toLowerCase();
    let data = null;
    const take = async (p, n) => { if (!data && n > 32 && n <= MAX_PICTURE) data = Buffer.from(await r.get(p, n)); };
    // Past its small header, wherever the picture itself begins.
    const inside = async (p, n) => {
      const h = await r.get(p, Math.min(n, 1024));
      for (let i = 0; i < h.length - 12; i++) if (kind(h.subarray(i, i + 12))) return take(p + i, n - i);
    };
    if (ext === 'mp3') await id3(r, async (name, p, n, unsync) => { if (name === 'APIC' && !data) { await inside(p, n); if (data && unsync) data = undo(data); } });
    else if (ext === 'flac') await flacBlocks(r, async (type, p, n) => { if (type === 6) await inside(p, n); });
    else if (ext === 'm4a') await atoms(r, 0, r.size, async (where, p, n) => { if (where.endsWith('/ilst/covr')) await inside(p, n); });
    return data && kind(data) ? { type: kind(data), data } : null;
  } finally { await fd.close(); }
}
function undo(b) { const o = Buffer.allocUnsafe(b.length); let n = 0; for (let i = 0; i < b.length; i++) { o[n++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0) i++; } return o.subarray(0, n); }

// ---- names, where the tags say nothing ----

const JUNK = /^(track|pista|audio ?track|unknown( artist| album)?|artista desconocido|[aá]lbum desconocido|desconocido|various|untitled|sin t[ií]tulo|new artist|no artist|artist|title|www\..*|.*\.(com|net|org)( .*)?)$/i;
const empty = (s) => !s || JUNK.test(s) || /^(track|pista|audiotrack)[ _-]*\d+$/i.test(s) || /^\d{1,3}$/.test(s);
const words = (s) => clean(s.replace(/_/g, ' ').replace(/\s*[[(](official.*?|video.*?|lyrics?.*?|letra.*?|audio.*?|hd|hq|4k|\d{3,4}p.*?|\d{2,3} ?kbps|www\..*?)[\])]/gi, ' '));
// Folders that sort music and don't name an artist or an album.
const SHELF = /^(m[uú]sica?|mi m[uú]sica|my music|musik|mp3s?|songs?|canciones|albums?|[aá]lbum(e?s)?|artists?|artistas?|downloads?|descargas|varios|various.*|soundtracks?|otros?|other|new folder.*|nueva carpeta.*|cd ?\d*|dis[ck]o? ?\d*|\d{1,2}|[a-z]|[a-z] ?- ?[a-z])$/i;

function guess(rel, o) {
  const parts = rel.split('/'), file = parts.pop(), out = { ...o };
  for (const k of ['t', 'a', 'b', 'A']) if (empty(out[k])) delete out[k];
  if (out.t && out.a && /^\d/.test(out.t) && norm(out.t) === norm(out.a)) { delete out.t; delete out.a; } // the file's name, written in both
  let name = words(file.replace(/\.[^.]+$/, '')), n = 0;
  const dirs = parts.map(words), near = [...dirs];
  while (near.length && /^(cd|dis[ck]o?) ?\d+$/i.test(near[near.length - 1])) near.pop();
  // A track number: '03 - ', '3. ', '07 ' or, in a folder that names an album, '11 '. Not the 50 of '50 Cent - …'.
  const m = /^(?:cd ?\d+[ .-]+)?(\d{1,3})(\s*[.)]\s*|\s*-\s*|\s+)(.+)$/i.exec(name);
  if (m && Number(m[1]) <= 199 && /\p{L}/u.test(m[3]) && (m[2].trim() || m[1][0] === '0' || (Number(m[1]) <= 40 && near.length && !SHELF.test(near[near.length - 1]) && !/ - /.test(m[3])))) { n = Number(m[1]); name = m[3]; }
  const last = near[near.length - 1] || '', up = near[near.length - 2] || '';
  const y = year(last), album = clean(last.replace(/[[(]?\b(19|20)\d\d\b[\])]?/, '').replace(/^[\s-]+|[\s-]+$/g, ''));
  let G = 0;
  const say = (k, v) => { if (v && !out[k]) { out[k] = v; if (k !== 'n') G = 1; } };
  const bits = name.split(/\s+[-–—]\s+|\s+[-–—](?=\S)|(?<=\S)[-–—]\s+/).map(clean).filter(Boolean);
  const pair = album.split(/\s+[-–—]\s+/).map(clean).filter(Boolean); // "Artist - Album"
  const same = (a, b) => norm(a) === norm(b);
  let artist = '', title = name;
  if (bits.length >= 2) {
    const known = out.a || (pair.length > 1 ? pair[0] : '');
    if (known && same(bits[bits.length - 1], known)) { artist = known; title = bits.slice(0, -1).join(' - '); } // "Title - Artist"
    else { artist = bits[0]; title = bits.slice(1).join(' - '); if (/^\d{1,3}$/.test(bits[1]) && bits[2]) { n = n || Number(bits[1]); title = bits.slice(2).join(' - '); } }
  }
  if (out.t && !out.a && bits.length >= 2 && same(out.t, artist)) { artist = title; } // the title is known: the other part is the artist
  say('t', title);
  say('a', artist || (pair.length > 1 ? pair[0] : last && up && !SHELF.test(up) && !SHELF.test(last) ? up : last && !SHELF.test(last) && !y ? last : ''));
  if (last && !SHELF.test(last) && !(out.a && same(album, out.a))) say('b', pair.length > 1 ? pair.slice(1).join(' - ') : up && !SHELF.test(up) ? album : '');
  if (y && out.b) say('y', y);
  if (n) say('n', n);
  if (G) out.G = 1; // some of it is a guess
  return out;
}

// For comparing and searching: small letters, no accents, no signs.
function norm(s) { return String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }

const READER = 2; // raised when it can read more: what it couldn't is tried again

module.exports = { READER, read, picture, guess, norm, SOUND, kind };
