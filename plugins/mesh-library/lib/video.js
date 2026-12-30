// Media Library. GPL-3.0, see LICENSE.
// Films and series: what a file is, by ffprobe where this computer has it, else what an MP4 says by itself; what its name
// says; its subtitles, inside it or beside it; and a picture of it.
//   tools() → Promise {ffmpeg, ffprobe}: where they are, '' without
//   index(file, size) → {l, w, h, id, z}      for the library's list
//   details(file) → {l, video, audio: [], subs: []}   for playing it now
//   guess(rel) → {t, y, sh, sn, en, a}        title, year, show, season, episode, artist (a music video's)
//   direct(d, can, audio) → can a page play the file as it is · mime(d, can) → what it gets otherwise
//   beside(file) → subtitle files with its name · subtitle(file, d, n) → WebVTT or SubRip text · thumb(file, l)
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const VIDEO = ['mp4', 'm4v', 'mkv', 'avi', 'mov', 'webm', 'wmv', 'mpg', 'mpeg', 'flv', '3gp', 'ts', 'm2ts', 'vob', 'divx', 'ogv', 'asf'];
const SUBS = ['.srt', '.vtt', '.ass', '.ssa'];
const TEXT_SUBS = ['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'];
const MAX_SUB = 4e6;

const run = (cmd, args, o = {}) => new Promise((ok, no) => execFile(cmd, args, { windowsHide: true, timeout: 20000, maxBuffer: 32e6, encoding: 'buffer', ...o }, (e, out) => (e ? no(e) : ok(out))));

let found = null;
function tools() {
  return (found ||= (async () => {
    const o = { ffmpeg: '', ffprobe: '' };
    // An app of the Mac's isn't told where Homebrew keeps its programs.
    for (const name of ['ffmpeg', 'ffprobe']) for (const dir of ['', ...(process.platform === 'win32' ? [] : ['/opt/homebrew/bin/', '/usr/local/bin/', '/usr/bin/'])]) {
      if (o[name]) break;
      await run(dir + name, ['-version'], { timeout: 8000 }).then(() => { o[name] = dir + name; }, () => {});
    }
    return o;
  })());
}

// ---- what it is ----

async function details(file) {
  const { ffprobe } = await tools();
  if (!ffprobe) return null;
  const j = JSON.parse((await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=index,codec_type,codec_name,profile,level,width,height,pix_fmt,channels,field_order:stream_tags=language,title:stream_disposition=default,attached_pic,forced', '-of', 'json', file])).toString('utf8'));
  const all = j.streams || [], text = (s) => String(s || '').slice(0, 80);
  const v = all.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const track = (s, n) => ({ n, codec: s.codec_name || '', lang: text(s.tags && s.tags.language).replace(/^und$/, ''), title: text(s.tags && s.tags.title), def: !!(s.disposition && s.disposition.default), forced: !!(s.disposition && s.disposition.forced) });
  return {
    l: Math.round(Number(j.format && j.format.duration) || 0), format: String((j.format && j.format.format_name) || ''),
    video: v ? { codec: v.codec_name || '', profile: String(v.profile || ''), level: v.level || 0, w: v.width || 0, h: v.height || 0, pix: v.pix_fmt || '', woven: /^(tt|bb|tb|bt)$/.test(v.field_order || '') } : null,
    audio: all.filter((s) => s.codec_type === 'audio').map((s, n) => ({ ...track(s, n), ch: s.channels || 2 })),
    subs: all.filter((s) => s.codec_type === 'subtitle').map(track).filter((s) => TEXT_SUBS.includes(s.codec)),
  };
}

// An MP4's own length and size, for a computer without ffprobe.
async function atoms(fd, from, to, fn, depth = 0) {
  const b = Buffer.alloc(16);
  for (let p = from, i = 0; p + 8 <= to && i < 500; i++) {
    if ((await fd.read(b, 0, 16, p)).bytesRead < 8) return;
    let n = b.readUInt32BE(0), head = 8;
    const name = b.toString('latin1', 4, 8);
    if (n === 1) { n = Number(b.readBigUInt64BE(8)); head = 16; } else if (n === 0) n = to - p;
    if (n < head || !/^[\x20-\x7e\u00a9]{4}$/.test(name)) return;
    if (['moov', 'trak'].includes(name) && depth < 3) await atoms(fd, p + head, Math.min(p + n, to), fn, depth + 1); else await fn(name, p + head, n - head);
    p += n;
  }
}
async function mp4(fd, size) {
  const o = {};
  await atoms(fd, 0, size, async (name, p, n) => {
    if (name !== 'mvhd' && name !== 'tkhd') return;
    const b = Buffer.alloc(Math.min(n, 104)); await fd.read(b, 0, b.length, p);
    const long = b[0] === 1;
    if (name === 'mvhd' && b.length >= 32) { const scale = b.readUInt32BE(long ? 20 : 12); if (scale) o.l = Math.round((long ? Number(b.readBigUInt64BE(24)) : b.readUInt32BE(16)) / scale); }
    if (name === 'tkhd' && b.length >= (long ? 96 : 84)) { const w = b.readUInt32BE(long ? 88 : 76) >>> 16, h = b.readUInt32BE(long ? 92 : 80) >>> 16; if (w && h) { o.w = w; o.h = h; } }
  });
  return o;
}

async function index(file, size, idOnly) {
  const fd = await fs.promises.open(file, 'r');
  const o = {};
  try {
    const h = crypto.createHash('sha1').update(`v${size}`), n = 16384, b = Buffer.alloc(n);
    let full = false;
    for (const p of [0, Math.floor(size / 2), Math.max(0, size - n)]) { const { bytesRead } = await fd.read(b, 0, n, p); const got = b.subarray(0, bytesRead); h.update(got); if (got.some((x) => x)) full = true; }
    o.id = h.digest('hex').slice(0, 20);
    if (idOnly) return o;
    if (!full) { o.z = 1; return o; }
    if (/\.(mp4|m4v|mov|3gp)$/i.test(file)) Object.assign(o, await mp4(fd, size));
  } finally { await fd.close(); }
  if (!(await tools()).ffprobe) return o; // it may play all the same: not called damaged
  try {
    const d = await details(file);
    if (!d.video) { o.z = 1; return o; }
    if (d.l) o.l = d.l;
    o.w = d.video.w; o.h = d.video.h;
  } catch (e) { if (e.killed) throw Object.assign(new Error('ffprobe took too long'), { code: 'EBUSY' }); o.z = 1; }
  for (const k of ['l', 'w', 'h']) if (!o[k]) delete o[k];
  return o;
}

// ---- what its name says ----

const JUNK = /\b(2160p|1440p|1080[pi]|720p|576p|480p|360p|240p|4k|uhd|hdr10?|dv|web-?dl|web-?rip|web|blu-?ray|b[dr]-?rip|brrip|dvd-?rip|dvd(?:scr|r)?|hdtv|hd-?rip|hdcam|cam-?rip|telesync|x26[45]|h\.? ?26[45]|hevc|avc|xvid|divx|10 ?bit|8 ?bit|aac(?:2 ?0)?|ac-?3|e-?ac-?3|ddp?(?: ?5 1)?|dts(?:-?hd)?|truehd|atmos|5\.1|7\.1|mp3|remux|repack|proper|extended|unrated|remastered|multi|dual(?: audio)?|latino|castellano|espa[nñ]ol|spanish|english|subs?|subtitulad[oa]|vose|lat|esp|eng|amzn|nf|hmax|dsnp|official (?:music )?video|video ?clip|videoclip(?: oficial)?|video oficial|lyrics?)\b/i;
const tidy = (s) => s.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—[(]+|[\s\-–—[(]+$/g, '').trim();
const PLAIN = /^(videos?|v[ií]deos?|pel[ií]culas?|pelis|movies?|films?|series?|tv|tv shows?|shows|temporada ?\d*|season ?\d*|s\d{1,2}|anime|clips?|videoclips?|mi m[uú]sica|music|m[uú]sica|downloads?|descargas|varios|dvd ?\d*|cd ?\d*|extras?)$/i;
function cut(s) { // up to where the technical words begin
  s = s.replace(/\[[^\]]*\]/g, ' ').replace(/\((?!\d{4}\))[^)]*\b(p|kbps|h[ ._]?26[45]|aac|video|audio|hd|hq)\b[^)]*\)/gi, ' ');
  const flat = s.replace(/[._]+/g, ' '), m = JUNK.exec(flat);
  return tidy(m && m.index > 1 ? flat.slice(0, m.index) : flat);
}
function guess(rel) {
  const parts = rel.split('/').map((x) => x.slice(-260)), name = parts.pop().replace(/\.[^.]+$/, ''), o = {}; // no name is longer
  const dirs = parts.filter((d) => !PLAIN.test(tidy(d))), near = dirs.length ? cut(dirs[dirs.length - 1]) : '';
  if (/^(img|vid|dsc|mov|pxl|gopr|whatsapp video|screen ?rec)[ _-]*\d/i.test(name)) return { t: name }; // a camera's
  const flat = name.replace(/[._]+/g, ' ');
  const n = /^(?:\[[^\]]*\]\s*)?(\D.+?) - (\d{2,3})(?:v\d)?\b(?!.*\p{L}{4})/u.exec(flat); // "Show - 012"
  if (n) return { sh: cut(n[1]), sn: 1, en: Number(n[2]), t: `Episode ${Number(n[2])}` };
  const e = /^(.*?)[\s\-[(]*\b(?:s(\d{1,2}) ?[ex](\d{1,3})|(\d{1,2})x(\d{2,3})|(?:temporada|season) ?(\d{1,2}).{0,5}?(?:cap[ií]tulo|episod[ei]o?|ep) ?(\d{1,3}))\b(.*)$/i.exec(flat);
  if (e) {
    o.sh = cut(e[1].replace(/\(?\b(19|20)\d\d\b\)?\s*$/, '')) || near.replace(/\s*\(?(19|20)\d\d\)?$/, '') || 'Series';
    o.sn = Number(e[2] || e[4] || e[6]); o.en = Number(e[3] || e[5] || e[7]);
    const t = cut(` ${e[8]}`);
    o.t = t && !JUNK.test(t) ? t : `Episode ${o.en}`;
    return o;
  }
  const y = /^(.{2,}?)[\s([]+((?:19[2-9]|20[0-2])\d)(?=[\s)\]]|$)/.exec(flat);
  if (y) { o.t = cut(y[1]); o.y = Number(y[2]); if (o.t) return o; }
  const t = cut(name) || tidy(name), bits = t.split(/\s+[-–—]\s+/);
  if (bits.length === 2 && bits.every((b) => b.length > 1)) { o.a = bits[0]; o.t = bits[1]; } else o.t = t;
  if (/^(video|movie|title|vts|dvd|cd)?[ _-]*\d*$/i.test(o.t) && near) o.t = near;
  return o;
}

// ---- how a page gets it ----

const LEVEL = (n) => Math.max(10, Math.min(62, n || 41)).toString(16).padStart(2, '0').toUpperCase();
const H264 = { 'Constrained Baseline': '42E0', Baseline: '4200', Main: '4D40', High: '6400' };
// can: what the page's player takes besides H.264: {hevc, av1, vp9}
function picture(v, can = {}) {
  if (v.codec === 'h264' && /^yuvj?420p$/.test(v.pix) && H264[v.profile] && v.level <= 52) return `avc1.${H264[v.profile]}${LEVEL(v.level)}`;
  if (v.codec === 'hevc' && can.hevc && /^yuv420p(10le)?$/.test(v.pix)) return `hvc1.${v.pix === 'yuv420p' ? '1.6' : '2.4'}.L${v.level || 120}.B0`;
  return '';
}
function direct(d, can, ext, audio) {
  const v = d.video, a = d.audio[audio];
  if (!v || (a && audio !== Math.max(0, d.audio.findIndex((x) => x.def)))) return false; // a page plays the main sound only
  if (['mp4', 'm4v', 'mov', '3gp'].includes(ext) && /mp4|mov/.test(d.format)) return !!picture(v, can) && (!a || ['aac', 'mp3', 'opus', 'flac'].includes(a.codec));
  if (ext === 'webm') return (['vp8', 'vp9'].includes(v.codec) || (v.codec === 'av1' && !!can.av1)) && (!a || ['opus', 'vorbis'].includes(a.codec));
  return false;
}

// ---- subtitles, pictures ----

async function beside(file) {
  const dir = path.dirname(file), base = path.basename(file).replace(/\.[^.]+$/, '').toLowerCase(), out = [];
  for (const [d, all] of [[dir, false], ...['Subs', 'subs', 'Subtitles', 'Subtítulos'].map((x) => [path.join(dir, x), true])]) {
    let names; try { names = await fs.promises.readdir(d); } catch (_) { continue; }
    let films = 0; if (all) films = (await fs.promises.readdir(dir)).filter((n) => VIDEO.includes(path.extname(n).slice(1).toLowerCase())).length;
    for (const n of names.sort()) {
      if (!SUBS.includes(path.extname(n).toLowerCase())) continue;
      const own = n.replace(/\.[^.]+$/, ''), low = own.toLowerCase();
      if (!(low === base || low.startsWith(`${base}.`) || low.startsWith(`${base} `) || low.startsWith(`${base}_`) || (all && films === 1))) continue;
      if (out.some((x) => path.basename(x.file) === n)) continue; // the same folder under another case
      out.push({ file: path.join(d, n), label: (low.startsWith(base) ? own.slice(base.length) : own).replace(/^[\s._-]+/, '').slice(0, 60) });
    }
    if (out.length > 40) break;
  }
  return out;
}
const strict = new TextDecoder('utf-8', { fatal: true });
function decode(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le');
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(0, b.length & ~1)).swap16().toString('utf16le');
  try { return strict.decode(b); } catch (_) { return new TextDecoder('windows-1252').decode(b); }
}
// which: 'f0' a file beside it, 's0' one inside it
async function subtitle(file, which) {
  const m = /^([fs])(\d{1,2})$/.exec(String(which));
  if (!m) return '';
  const { ffmpeg } = await tools(), n = Number(m[2]);
  const vtt = (input, map) => run(ffmpeg, ['-v', 'error', '-nostdin', '-i', input, ...map, '-f', 'webvtt', 'pipe:1'], { timeout: 180000, maxBuffer: MAX_SUB }).then((b) => b.toString('utf8'));
  if (m[1] === 's') return ffmpeg ? vtt(file, ['-map', `0:s:${n}`]) : '';
  const f = (await beside(file))[n];
  if (!f || (await fs.promises.stat(f.file)).size > MAX_SUB) return '';
  if (/\.(ass|ssa)$/i.test(f.file)) return ffmpeg ? vtt(f.file, []) : '';
  return decode(await fs.promises.readFile(f.file));
}

async function thumb(file, l) {
  const { ffmpeg } = await tools();
  if (!ffmpeg) return null;
  const at = Math.min(Math.max(2, Math.round((l || 0) * 0.12)), 900);
  for (const ss of l && l < 5 ? [0] : [at, 0]) {
    const b = await run(ffmpeg, ['-v', 'error', '-nostdin', '-ss', String(ss), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', 'thumbnail=25,scale=480:-2', '-q:v', '5', '-f', 'mjpeg', 'pipe:1'], { timeout: 25000 }).catch(() => null);
    if (b && b.length > 500) return b;
  }
  return null;
}

module.exports = { VIDEO, tools, index, details, guess, picture, direct, beside, subtitle, thumb, run };
