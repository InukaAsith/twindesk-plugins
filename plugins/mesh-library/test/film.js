// Media Library. GPL-3.0, see LICENSE.
// Films: names, subtitles, and with ffmpeg here real little films, on two computers: listed, played as they are or
// converted from a moment on, their sounds and subtitles, how far they were watched. node plugins/mesh-library/test/film.js
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const V = require('../lib/video.js');
const Cues = require('../ui/cues.js');
const { sound } = require('./mp3.js');
const { tmp, wait, until, put, all, computer, link, body } = require('./mesh.js');

function names() {
  for (const [rel, w] of [
    ['Series/Casa.de.Prueba.S01E02.1080p.WEB-DL.x264.mkv', { sh: 'Casa de Prueba', sn: 1, en: 2, t: 'Episode 2' }], ['Breaking Bad/Season 2/2x05 - Breakage.avi', { sh: 'Breaking Bad', sn: 2, en: 5, t: 'Breakage' }],
    ['Movies/The.Matrix.1999.1080p.BluRay.x264-GRP.mkv', { t: 'The Matrix', y: 1999 }], ['P/Amores Perros (2000) [1080p].mp4', { t: 'Amores Perros', y: 2000 }], ['P/2001 A Space Odyssey 1968 720p.mkv', { t: '2001 A Space Odyssey', y: 1968 }],
    ['Mi Música/X/Division Minusculas - Cursi.avi', { a: 'Division Minusculas', t: 'Cursi' }], ['DVD/Shrek/VTS_01.vob', { t: 'Shrek' }], ['El Chavo/Temporada 3 Capitulo 12 - La Fiesta.mp4', { sh: 'El Chavo', sn: 3, en: 12, t: 'La Fiesta' }],
    ['Anime/Naruto - 012.mkv', { sh: 'Naruto', sn: 1, en: 12, t: 'Episode 12' }], ['x/IMG_2031.mov', { t: 'IMG_2031' }], ['x/Best Mix 2014(360p_H.264-AAC).mp4', { t: 'Best Mix 2014' }],
  ]) assert.deepStrictEqual(V.guess(rel), w, rel);
  for (const odd of ['.mkv', 'a/.mp4', '(((((.avi', 'S01E01.mkv', `${'x'.repeat(5000)}.mp4`, `${'1x'.repeat(3000)}.mp4`, `${'( '.repeat(3000)}.mp4`]) { const t = Date.now(); const g = V.guess(odd); assert.ok(typeof g === 'object' && Date.now() - t < 300, odd.slice(0, 20)); }
  const h = (o) => ({ codec: 'h264', pix: 'yuv420p', profile: 'High', level: 40, ...o }), aac = [{ codec: 'aac', def: true }];
  assert.strictEqual(V.picture(h()), 'avc1.640028'); assert.strictEqual(V.picture(h({ pix: 'yuv420p10le', profile: 'High 10' })), ''); assert.strictEqual(V.picture({ codec: 'hevc', pix: 'yuv420p', level: 120 }), ''); assert.strictEqual(V.picture({ codec: 'hevc', pix: 'yuv420p', level: 120 }, { hevc: true }), 'hvc1.1.6.L120.B0');
  const d = (o) => ({ format: 'mov,mp4', video: h(), audio: aac, ...o });
  assert.ok(V.direct(d(), {}, 'mp4', 0)); assert.ok(!V.direct(d(), {}, 'mkv', 0)); assert.ok(!V.direct(d({ audio: [{ codec: 'ac3', def: true }] }), {}, 'mp4', 0)); assert.ok(!V.direct(d({ audio: [{ codec: 'aac', def: true }, { codec: 'aac' }] }), {}, 'mp4', 1), 'another sound'); assert.ok(V.direct(d({ audio: [] }), {}, 'mp4', 0), 'without sound');
  const c = Cues.parse('\ufeff1\r\n00:00:01,000 --> 00:00:04,000\r\nHola <b>tú</b>\r\n{\\an8}arriba\r\n\r\n2\r\n00:00:03,5 --> 00:00:06,000\r\n<script>alert(1)</script>\r\n\r\nbasura\r\n\r\n3\r\n00:00:09,000 --> 00:00:08,000\r\nal revés');
  assert.deepStrictEqual(c, [{ from: 1, to: 4, text: 'Hola tú\narriba' }, { from: 3.5, to: 6, text: 'alert(1)' }]);
  assert.deepStrictEqual([0, 2, 3.7, 5, 7].map((t) => Cues.at(c, t)), ['', 'Hola tú\narriba', 'Hola tú\narriba\nalert(1)', 'alert(1)', '']);
  assert.strictEqual(Cues.parse('WEBVTT\n\nNOTE x\n\n01:02.500 --> 01:03.000 align:start\nHi')[0].from, 62.5); assert.deepStrictEqual(Cues.parse(''), []);
}

const boxes = (b) => { const o = []; for (let p = 0; p + 8 <= b.length;) { const n = b.readUInt32BE(p); o.push(b.toString('latin1', p + 4, p + 8)); if (n < 8) break; p += n; } return o; };
async function films() {
  const F = path.join(tmp, 'F', 'Películas'), S = path.join(tmp, 'S'); fs.mkdirSync(F, { recursive: true }); fs.mkdirSync(S);
  const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]);
  ff('-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25:d=40', '-f', 'lavfi', '-i', 'sine=440:d=40', '-f', 'lavfi', '-i', 'sine=880:d=40', '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '100', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata:s:a:0', 'language=spa', '-metadata:s:a:1', 'language=eng', '-disposition:a:0', 'default', path.join(S, 'b.mkv'));
  put(path.join(S, 'in.srt'), Buffer.from('1\n00:00:02,000 --> 00:00:03,000\nInside\n'));
  ff('-i', path.join(S, 'b.mkv'), '-i', path.join(S, 'in.srt'), '-map', '0', '-map', '1', '-c', 'copy', '-metadata:s:s:0', 'language=eng', path.join(F, 'Mi.Serie.S01E02.720p.mkv'));
  ff('-i', path.join(S, 'b.mkv'), '-map', '0:v', '-map', '0:a:0', '-c', 'copy', '-movflags', '+faststart', path.join(F, 'Directa (2010).mp4'));
  ff('-i', path.join(S, 'b.mkv'), '-map', '0:v', '-map', '0:a:0', '-c:v', 'mpeg4', '-c:a', 'mp2', path.join(F, 'Vieja 1987.avi'));
  put(path.join(F, 'Directa (2010).es.srt'), Buffer.from('1\n00:00:01,000 --> 00:00:02,000\n¿Qué tal?\n', 'latin1')); put(path.join(F, 'Otra.srt'), Buffer.from('x'));
  put(path.join(F, 'rota.mkv'), Buffer.alloc(9000, 5)); put(path.join(F, 'vacia.mp4'), Buffer.alloc(9000)); put(path.join(F, 'programa.ts'), Buffer.from('export const a = 1;')); put(path.join(F, 'Grupo - Canción.mp3'), sound(3, 1));

  const a = computer('a').start(), b = computer('b').start();
  await until('ready', () => a.sum() && b.sum()); await a.lib('addFolder', path.dirname(F));
  await until('read', () => a.sum().all === 6 && !a.sum().scan);
  assert.deepStrictEqual([a.sum().songs, a.sum().films, a.sum().shows, a.sum().fix.bad], [1, 5, 1, 2]);
  assert.deepStrictEqual(await a.titles({}), ['Canción'], 'songs are songs'); link('a', 'b'); await until('b has them', () => b.sum().films === 5);
  const list = await b.list({ by: { video: 1 } }), get = (t) => list.find((x) => x.t === t);
  assert.deepStrictEqual(list.filter((x) => !x.z).map((x) => [x.t, x.y, x.l, x.w, x.h, x.sh, x.sn, x.en]), [['Directa', 2010, 40, 320, 180, '', 0, 0], ['Episode 2', 0, 40, 320, 180, 'Mi Serie', 1, 2], ['Vieja', 1987, 40, 320, 180, '', 0, 0]]);
  assert.deepStrictEqual((await b.lib('groups', { kind: 'show' })).rows.map((x) => [x.name, x.n]), [['Mi Serie', 1]]);
  assert.deepStrictEqual((await b.list({ q: 'serie', by: { video: 1 } })).map((x) => x.en), [2]);
  const T = await b.stream(`cover/${get('Vieja').i}`); assert.strictEqual(T.type, 'image/jpeg', 'a picture of it, from the other computer');

  // ---- as it is ----
  const D = get('Directa').i, E = get('Episode 2').i, O = get('Vieja').i;
  const d = await b.call('film', { id: D, can: {} }); assert.deepStrictEqual([d.direct, d.from, d.subs.map((x) => x.title)], [true, 'a', ['es']]);
  assert.ok((await body(await b.stream(`song/${D}`))).equals(fs.readFileSync(path.join(F, 'Directa (2010).mp4'))), 'every byte');
  assert.ok((await b.call('sub', { from: 'a', id: D, k: 'f0' })).includes('¿Qué tal?'), 'an old file’s accents');

  // ---- converted ----
  const get1 = async (c, o) => { const s = await c.call('conv', { do: 'open', can: {}, audio: 0, at: 0, ...o }), bits = []; for (;;) { const x = await c.call('conv', { do: 'read', from: o.from, s: s.s }); if (!x) break; bits.push(Buffer.from(x)); } return { ...s, b: Buffer.concat(bits) }; };
  const length = (x) => { const f = path.join(S, `o${Math.random()}.mp4`); fs.writeFileSync(f, x); const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name', '-of', 'json', f])); return [Math.round(Number(j.format.duration)), j.streams.map((s) => s.codec_name).join()]; };
  const e = await b.call('film', { id: E, can: {} }); assert.deepStrictEqual([e.direct, e.audio.map((x) => x.lang), e.subs.map((x) => [x.k, x.lang])], [false, ['spa', 'eng'], [['s0', 'eng']]]);
  assert.ok((await b.call('sub', { from: 'a', id: E, k: 's0' })).includes('Inside'));
  for (const [c, from] of [[a, 'a'], [b, 'a']]) {
    const x = await get1(c, { from, id: E }); assert.ok(x.copy && x.start === 0 && /^video\/mp4; codecs="avc1\.\w{6},mp4a\.40\.2"$/.test(x.mime)); assert.deepStrictEqual(boxes(x.b).slice(0, 4), ['ftyp', 'moov', 'moof', 'mdat']); assert.deepStrictEqual(length(x.b), [40, 'h264,aac']);
  }
  const y = await get1(b, { from: 'a', id: E, at: 23.7, audio: 1 }); assert.ok(y.copy && y.start > 19 && y.start <= 23.7, `from a whole frame: ${y.start}`); assert.strictEqual(length(y.b)[0], Math.round(40 - y.start));
  const o = await get1(b, { from: 'a', id: O, at: 31 }); assert.deepStrictEqual([o.copy, o.start, length(o.b)], [false, 31, [9, 'h264,aac']]);
  assert.strictEqual((await get1(a, { from: 'a', id: E, at: 9999 })).start <= 39, true, 'past its end');
  // Left alone, closed, too many: no ffmpeg stays behind.
  const s = await a.call('conv', { do: 'open', from: 'a', id: O, at: 0, audio: 0, can: {} }); await a.call('conv', { do: 'read', from: 'a', s: s.s }); await a.call('conv', { do: 'close', from: 'a', s: s.s }); await assert.rejects(a.call('conv', { do: 'read', from: 'a', s: s.s }), /over/);
  const many = []; for (let i = 0; i < 5; i++) { many.push(await a.call('conv', { do: 'open', from: 'a', id: O, at: 0, audio: 0, can: {} })); await wait(5); } await assert.rejects(a.call('conv', { do: 'read', from: 'a', s: many[0].s }), /over/); assert.ok(await a.call('conv', { do: 'read', from: 'a', s: many[4].s }));
  // What can't be: refused, with a reason.
  const bad = list.filter((x) => x.z).map((x) => x.i); for (const id of bad) await assert.rejects(b.call('film', { id, can: {} }).then((x) => { if (!x.direct) return b.call('conv', { do: 'open', from: x.from, id, at: 0 }); throw new Error('no'); }), /./);
  for (const id of ['x', '../../etc/passwd', '0'.repeat(20), null]) await assert.rejects(b.call('film', { id }), /no computer/); for (const k of ['f9', 's9', 'x', '../x', 'f-1']) assert.ok(!(await b.call('sub', { from: 'a', id: D, k }).catch(() => '')).length, k);
  await assert.rejects(b.call('conv', { do: 'open', from: 'z', id: E }), /isn’t connected/);

  // ---- a phone, through the computer that hasn't got them ----
  const p = { id: 'p', os: 'android', on: new Map(), changes: [], off: false }; all.set('p', p); link('b', 'p');
  const ask = (op, x = {}) => Promise.resolve().then(() => b.on.get('page')({ op, ...x }, 'p')).then((r) => (r === undefined ? null : JSON.parse(JSON.stringify(r))));
  const f = await ask('film', { id: E }); assert.deepStrictEqual([f.from, f.raw.x, f.raw.codec, f.raw.audio, f.l, f.at], ['a', 'mkv', 'h264', ['aac', 'aac'], 40, 0]); assert.ok(!JSON.stringify(f).includes(tmp));
  const whole = fs.readFileSync(path.join(F, 'Directa (2010).mp4')), mid = await ask('read', { id: D, at: 5000, most: 4000 }); assert.deepStrictEqual([mid.size, Buffer.from(mid.b, 'base64').equals(whole.subarray(5000, 9000))], [whole.length, true]);
  const c = await ask('conv', { do: 'open', from: 'a', id: O, at: 30, audio: 0 }), got = []; for (;;) { const x = await ask('conv', { do: 'read', from: 'a', s: c.s }); if (x.end) break; got.push(Buffer.from(x.b, 'base64')); } assert.deepStrictEqual(length(Buffer.concat(got)), [10, 'h264,aac']);
  const sm = await ask('conv', { do: 'open', from: 'a', id: E, small: true }), few = []; assert.strictEqual(sm.copy, false, 'made again, smaller'); for (;;) { const x = await ask('conv', { do: 'read', from: 'a', s: sm.s }); if (x.end) break; few.push(Buffer.from(x.b, 'base64')); } assert.deepStrictEqual(length(Buffer.concat(few)), [40, 'h264,aac']);
  const c2 = await ask('conv', { do: 'open', from: 'a', id: O }); assert.strictEqual(await ask('conv', { do: 'close', from: 'a', s: c2.s }), null); await wait(50); await assert.rejects(ask('conv', { do: 'read', from: 'a', s: c2.s }), /over/);
  assert.ok(require('zlib').gunzipSync(Buffer.from((await ask('sub', { from: 'a', id: D, k: 'f0' })).z, 'base64')).toString().includes('¿Qué tal?'));
  await assert.rejects(ask('film', { id: '../x' }), /no computer/); await assert.rejects(ask('conv', { do: 'open', from: 'z', id: E }), /isn’t connected/);
  await ask('watched', { id: E, at: 21, len: 40 }); await until('kept', async () => (await ask('film', { id: E })).at === 21); await b.lib('seen', E, false); await until('not begun', async () => (await ask('film', { id: E })).at === 0 && (await a.call('film', { id: E, can: {} })).at === 0);

  // ---- played: a window of its own, from where it was left on any computer ----
  await b.call('ctl', { dev: 'b', do: 'play', ids: [D] }); const w = b.wins.at(-1), last = () => w.sent.filter((m) => m.load).at(-1);
  assert.strictEqual(w.o.html, 'ui/film.html'); assert.deepStrictEqual([last().load, last().pos, last().resumed], [D, 0, false]);
  w.fns.message({ e: 'time', seq: last().seq, pos: 17, len: 40 }); await b.call('ctl', { dev: 'b', do: 'pause' });
  await until('a knows how far', async () => (await a.list({ by: { watch: 1, video: 1 } })).map((x) => [x.i, x.at]).join() === `${D},17`);
  w.fns.closed(); await a.call('ctl', { dev: 'a', do: 'play', ids: [D] }); const wa = a.wins.at(-1), la = wa.sent.filter((m) => m.load).at(-1); assert.deepStrictEqual([la.pos, la.resumed], [17, true]);
  wa.fns.message({ e: 'time', seq: la.seq, pos: 39.5, len: 40 }); wa.fns.message({ e: 'ended', seq: la.seq }); assert.ok(wa.closed, 'over: its window goes');
  await until('seen, on both', async () => (await b.list({ by: { video: 1 }, q: 'directa' }))[0].done === 1 && !(await b.list({ by: { watch: 1, video: 1 } })).length);
  await b.lib('seen', D, false); await until('not seen', async () => !(await a.list({ by: { video: 1 }, q: 'directa' }))[0].done);
  const song = (await a.list({}))[0].i; await a.call('ctl', { dev: 'a', do: 'play', ids: [song, E, song] }); assert.strictEqual(a.wins.at(-1).o.html, 'ui/player.html');
  await a.call('ctl', { dev: 'a', do: 'next' }); assert.strictEqual(a.wins.at(-1).o.html, 'ui/film.html'); assert.ok(a.wins.at(-2).closed, 'one or the other'); assert.ok(a.state().players[0].film);
  a.wins.at(-1).fns.closed(); assert.strictEqual(a.state().players[0].playing, false, 'closing its window stops it');
  await a.stop(); await b.stop(); await wait(200);
  const left = process.platform === 'win32' ? '' : execFileSync('sh', ['-c', `ps -eo args | grep -F '${tmp}' | grep ffmpeg | grep -v grep || true`]).toString(); assert.strictEqual(left, '', 'no ffmpeg left');
  assert.ok(![...a.logs, ...b.logs].some((x) => /stopped:|TypeError|undefined/.test(x)), [...a.logs, ...b.logs].join('\n'));
}

// How much is loaded ahead, as its window counts it. WebKit says 0 to Infinity before the film's header is read.
function loaded() {
  const line = /^  const ahead = (.+);$/m.exec(fs.readFileSync(path.join(__dirname, '../ui/film.js'), 'utf8'))[1];
  const ahead = (readyState, currentTime, ...r) => new Function('v', `return (${line})()`)({ readyState, currentTime, buffered: { length: r.length, start: (i) => r[i][0], end: (i) => r[i][1] } }); // eslint-disable-line no-new-func
  assert.deepStrictEqual([ahead(0, 0, [0, Infinity]), ahead(1, 0, [0, 12]), ahead(4, 5, [0, 3], [4, 12]), ahead(4, 20, [0, 12]), ahead(0, 0)], [0, 12, 7, 0, 0]);
}

(async () => {
  names(); loaded();
  const t = await V.tools();
  if (t.ffmpeg && t.ffprobe) await films(); else console.log('(without ffmpeg here: names and subtitles only)');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library films: ok'); process.exit(0);
})().catch((e) => { console.error(e); for (const c of all.values()) console.error(c.id, c.logs.slice(-6)); process.exit(1); });
