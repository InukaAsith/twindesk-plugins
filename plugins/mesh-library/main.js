// Media Library. GPL-3.0, see LICENSE.
// The music of every computer that has this plugin on, as one library. Each keeps its own files where they are and only
// says what it has; a song is played from wherever it is, here or on another of them.
//   lib/worker.js   the library (lib/library.js), in a thread of its own: folders, search, playlists, details, sync
//   lib/player.js   what plays here, controlled from here or from another computer
//   lib/bytes.js    songs and pictures, from this computer's files or the others'
//   lib/flow.js     what comes from the others, a little at a time: the pointer and the keyboard share the line
//   lib/phones.js   a phone's Library page: this computer answers it for all of them
//   lib/keep.js     songs brought here: downloads, and the next ones to play
// Between computers: sums, news, part (lists), read (bytes), film, copen, cread, cclose, sub (videos), ctl, now, queue, all, changed, moved. From a phone: page; to it: players, and ctl, queue, all when it plays.
'use strict';

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const Theme = require('./theme.js');
const { Player } = require('./lib/player.js');
const { Bytes } = require('./lib/bytes.js');
const { Keep } = require('./lib/keep.js');
const { Convert } = require('./lib/convert.js');
const { Flow } = require('./lib/flow.js');
const { Phones, isPhone } = require('./lib/phones.js');
const { Saver } = require('./lib/save.js');
const Tags = require('./lib/tags.js');
const Video = require('./lib/video.js');

const PREFS = { ahead: 5, limit: 20, aud: '', sub: '' }; // aud, sub: the languages last chosen in a film
// What the page may ask the library.
const CALLS = new Set(['look', 'addFolder', 'changeFolder', 'removeFolder', 'skip', 'scanAll', 'forget', 'list', 'ids', 'rows', 'groups', 'letters', 'home', 'fav', 'tree', 'info', 'listNew', 'listName', 'listDelete', 'listAdd', 'listRemove', 'listMove', 'seen', 'edit', 'undoFound', 'net.start', 'net.halt', 'net.allow', 'net.reviews', 'net.pick']);

exports.activate = (ctx) => {
  if (!ctx.stream) throw new Error('Media Library needs a newer TwinDesk: this one can’t play what a plugin streams.');
  try { if (!fs.existsSync(process.cwd())) throw new Error('gone'); } catch (_) { try { process.chdir(require('os').homedir()); } catch (_e) { /* as it is */ } } // started from a folder that is gone: a thread wouldn't start
  const dir = ctx.dataDir(), me = String(ctx.system.id() || 'here');
  let off = false;

  const flow = new Flow(ctx);

  // ---- the library's thread ----
  const waiting = new Map();
  let seq = 0, summary = null;
  const worker = new Worker(path.join(__dirname, 'lib', 'worker.js'), { workerData: { dir, me, test: ctx.test }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
  const lib = (call, ...args) => new Promise((ok, no) => { if (off) return no(new Error('off')); const q = ++seq; waiting.set(q, [ok, no]); worker.postMessage({ q, call, args }); });
  const quiet = (p) => p.catch((e) => { if (!off) ctx.log(e.message); });
  worker.on('message', (m) => {
    if (m.q) { const w = waiting.get(m.q); waiting.delete(m.q); if (w) w[m.error ? 1 : 0](m.error ? new Error(m.error) : m.value); return; }
    if (m.ask) { flow.get(m.dev, m.op, m.data, { prio: 3, ms: 45000 }).then((value) => { if (!off) worker.postMessage({ answer: m.ask, value }); }, (e) => { if (!off) worker.postMessage({ answer: m.ask, error: e.message }); }); return; }
    if (off) return;
    if (m.event === 'changed') ctx.peer.send('*', 'changed', { what: m.data }); else if (m.event === 'log') ctx.log(m.data); else if (m.event === 'note') { note = m.data; ctx.refresh(); } else fresh();
  });
  worker.on('error', (e) => { ctx.log(`The library stopped: ${e.stack || e}`); broken = 'The library stopped. Turn the plugin off and on.'; for (const [, no] of waiting.values()) no(new Error(broken)); waiting.clear(); if (!off) ctx.refresh(); });
  let broken = '', note = '';
  ctx.onStop(() => { off = true; for (const [, no] of waiting.values()) no(new Error('off')); waiting.clear(); worker.postMessage({ stop: 1 }); const t = setTimeout(() => worker.terminate(), 3000); worker.once('exit', () => clearTimeout(t)); });
  let busy = false, more = false;
  function fresh() { // its numbers, at most every 300 ms
    if (off) return;
    if (busy) { more = true; return; }
    busy = true; more = false;
    lib('summary').then((s) => { if (off) return; const was = summary; summary = s; ctx.refresh(); phones.tell(); if (!was || was.rev !== s.rev) player._name(); }).catch(() => {}).then(() => { if (!off) ctx.after(300, () => { busy = false; if (more) fresh(); }); });
  }

  // ---- playing, and what it plays ----
  let prefs = { ...PREFS };
  const prefsFile = path.join(dir, 'prefs.json'), prefSaver = new Saver(prefsFile, () => JSON.stringify(prefs), (t) => ctx.log(t));
  const cleanPrefs = (p) => { const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d); return { ahead: n(p.ahead, 0, 50, prefs.ahead), limit: n(p.limit, 1, 2000, prefs.limit), aud: typeof p.aud === 'string' ? p.aud.slice(0, 20) : prefs.aud, sub: typeof p.sub === 'string' ? p.sub.slice(0, 20) : prefs.sub }; };
  try { prefs = cleanPrefs(JSON.parse(fs.readFileSync(prefsFile, 'utf8'))); } catch (_) { /* the usual */ }
  // A whole one is the song it was asked for: its sound says so. One converted on its way has no such name.
  const whole = async (id, file, x) => { const s = (await fs.promises.stat(file)).size; const o = Video.VIDEO.includes(x) ? await Video.index(file, s, true) : await Tags.read(file, s, x); return x === 'm4a' || o.id === id; };
  const where = async (id) => { const [w, f] = await Promise.all([lib('where', id), lib('file', id)]); return w && { ...w, devs: f ? [] : w.devs.filter((d) => { const x = ctx.peer.devices().find((y) => y.id === d); return !!x; }), here: !!f }; };
  let kept = '';
  const keep = new Keep(ctx, { flow, whole, where, limit: () => prefs.limit, changed: (small) => { if (!small) { const k = keep ? keep.ids() : []; const s = k.join(); if (s !== kept) { kept = s; quiet(lib('setKept', k)); fresh(); } } ctx.refresh(); } });
  kept = keep.ids().join(); if (kept) quiet(lib('setKept', keep.ids()));
  const small = (c) => { try { const i = require('electron').nativeImage.createFromBuffer(c.data), z = i.getSize(); if (!z.width) return null; const b = (z.width > 480 ? i.resize({ width: z.width > z.height * 1.4 ? 480 : 320, quality: 'good' }) : i).toJPEG(78); return b.length && b.length < c.data.length ? { type: 'image/jpeg', data: b } : null; } catch (_) { return null; } };
  const bytes = new Bytes(ctx, { lib, keep, flow, small });
  const convert = new Convert(ctx);
  ctx.stream((what) => bytes.stream(what));
  const others = new Map(); // device → what plays there
  let told = 0, moved = null; // moved: the last time what plays went on on another computer, for the pages that show it
  const tell = () => { ctx.peer.send('*', 'now', player.state()); told = Date.now(); };
  const player = new Player(ctx, {
    rows: (l) => lib('rows', l), there: async (id) => !!(await bytes.stream(`song/${id}`)), art: (id) => bytes.cover(id), count: () => prefs.ahead,
    ahead: (l, now) => { keep.playing = now; quiet(lib('sounds', l).then((x) => keep.ready(x))); }, // a film is too big to fetch unasked
    film: (id) => lib('where', id), watched: (id, at, len) => { if (!off) quiet(lib('watched', id, at, len)); else worker.postMessage({ q: 0, call: 'watched', args: [id, at, len] }); },
    changed: () => { if (off) return; heard(); ctx.refresh(); phones.tell(); if (Date.now() - told > 250) tell(); else if (!telling) telling = ctx.after(250, () => { telling = null; tell(); }); },
  });
  let telling = null;
  // What was played here last: once it has played for a while.
  const recentFile = path.join(dir, 'recent.json'); let recent = [], recentN = 0, hearing = '';
  try { recent = JSON.parse(fs.readFileSync(recentFile, 'utf8')).filter((x) => typeof x === 'string' && /^[0-9a-f]{20}$/.test(x)).slice(0, 100); } catch (_) { /* nothing yet */ }
  const recentSaver = new Saver(recentFile, () => JSON.stringify(recent), (t) => ctx.log(t));
  function heard() {
    const id = player && player.s.playing ? player.id : ''; if (id === hearing) return;
    hearing = id; if (!id) return;
    ctx.after(ctx.test ? 30 : 10000, () => { if (off || hearing !== id || recent[0] === id) return; recent = [id, ...recent.filter((x) => x !== id)].slice(0, 100); recentN++; recentSaver.soon(); ctx.refresh(); });
  }
  const phones = new Phones(ctx, { lib: (c, ...a) => lib(c, ...a), ctl: (d, a) => ctl(d, a), queue: (a) => queueOf(a), all: (d) => allOf(d), move: (a) => move(a), bytes: (w) => bytes.stream(w), film: (a) => filmOf(a), conv: (a) => convOf(a), sub: (a) => subOf(a), wentTo: (a, b) => wentTo(a, b), cover: (id) => bytes.cover(id), fresh: () => fresh(), state: () => ({ me, moved, players: players(), summary }) });
  keep.playing = player.id;

  // ---- the other computers ----
  const devs = () => ctx.peer.devices().filter((d) => d.has && !isPhone(d) && (!ctx.peer.allowed || ctx.peer.allowed(d.id)));
  let known = new Set();
  function peers() {
    const l = devs(), now = new Set(l.map((d) => d.id));
    for (const d of others.keys()) if (!now.has(d)) others.delete(d);
    const fresher = [...now].filter((d) => !known.has(d));
    known = now;
    quiet(lib('peers', l.map((d) => ({ id: d.id, name: d.name || ctx.deviceName(d.id) }))));
    for (const d of fresher) ctx.peer.send(d, 'now', player.state());
    if (fresher.length) keep.again();
    ctx.refresh();
  }
  const wentTo = (from, to) => { moved = { n: (moved ? moved.n : 0) + 1, from, to }; ctx.refresh(); phones.tell(); };
  const obj = (a) => (a && typeof a === 'object' ? a : {});
  ctx.peer.on('hello', () => null);
  ctx.peer.on('sums', () => lib('answer', 'sums'));
  ctx.peer.on('part', (a) => lib('answer', 'part', a));
ctx.peer.on('news', (a) => lib('answer', 'news', a));
  ctx.peer.on('changed', (a, from) => { quiet(lib('heard', from, ctx.deviceName(from), obj(a).what === 'own' ? 'own' : 'shared')); });
  ctx.peer.on('read', (a) => bytes.give(obj(a)));
  ctx.peer.on('now', (a, from) => { a = obj(a); if (!devs().some((d) => d.id === from)) return; others.set(from, { ...a, row: a.row && typeof a.row === 'object' ? a.row : null, at: Date.now() }); ctx.refresh(); phones.tell(); });
  ctx.peer.on('moved', (a) => { a = obj(a); if (typeof a.from === 'string' && typeof a.to === 'string') wentTo(a.from, a.to); });
  ctx.peer.on('film', (a) => filmHere(obj(a)));
  ctx.peer.on('copen', (a) => convertHere(obj(a)));
  ctx.peer.on('cread', async (a) => { const t = performance.now(), b = await convert.read(String(obj(a).s), obj(a).most, 400), w = Math.round(performance.now() - t); return !b ? { end: 1, w } : b.length ? { b: b.toString('base64'), w } : { none: 1, w }; });
  ctx.peer.on('cclose', (a) => { convert.close(String(obj(a).s)); });
  ctx.peer.on('sub', (a) => subHere(obj(a)));
  ctx.peer.on('ctl', (a) => player.run(a));
  ctx.peer.on('queue', (a) => player.queue(Math.max(0, obj(a).at | 0), Math.min(200, obj(a).n | 0 || 100)));
  ctx.peer.on('all', () => player.all());
  ctx.peer.onChange(peers);
  if (ctx.peer.onRevoke) ctx.peer.onRevoke(peers);
  peers();
  quiet(lib('start'));
  fresh();

  // ---- films: what one is, from the computer that plays it best; its conversion and subtitles from the same ----
  const mine = async (id) => (/^[0-9a-f]{20}$/.test(id) && (keep.get(id) || await lib('file', id))) || null;
  const canOf = (c) => ({ hevc: obj(c).hevc === true, av1: obj(c).av1 === true });
  async function filmHere(a) {
    const f = await mine(String(a.id));
    if (!f) return { none: 1 };
    const d = await Video.details(f.path).catch(() => null), files = keep.get(String(a.id)) ? [] : await Video.beside(f.path).catch(() => []);
    if (d && !d.video) throw new Error('There is no picture in this file.');
    const easy = ['mp4', 'm4v', 'webm', 'mov'].includes(f.x), at = d ? Math.max(0, d.audio.findIndex((x) => x.def)) : 0;
    return {
      l: d ? d.l : 0, first: at, tools: !!(await Video.tools()).ffmpeg, audio: d ? d.audio.map(({ n, lang, title, ch }) => ({ n, lang, title, ch })) : [],
      subs: [...files.map((x, n) => ({ k: `f${n}`, lang: '', title: x.label })), ...(d ? d.subs.map((x) => ({ k: `s${x.n}`, lang: x.lang, title: x.title, forced: x.forced })) : [])].slice(0, 60),
      direct: d ? Video.direct(d, canOf(a.can), f.x, Number.isInteger(a.audio) ? a.audio : at) : easy,
      ...(a.raw === true ? { raw: { x: f.x, codec: d ? d.video.codec : '', pix: d ? d.video.pix : '', w: d ? d.video.w : 0, h: d ? d.video.h : 0, audio: d ? d.audio.map((x) => x.codec) : [] } } : {}), // for a phone: it knows itself what it plays
    };
  }
  async function convertHere(a) { const f = await mine(String(a.id)); if (!f) throw new Error('It isn’t there any more.'); return convert.open(f.path, { at: a.at, audio: a.audio, can: canOf(a.can), again: a.again === true, small: a.small === true }); }
  async function subHere(a) { const f = await mine(String(a.id)); const t = f ? await Video.subtitle(f.path, a.k) : ''; if (t.length > 1.2e6) throw new Error('These subtitles are too long.'); return { z: require('zlib').gzipSync(t).toString('base64') }; }
  const at = (dev, op, here, a, ms) => (dev === me ? here(a) : ctx.peer.ask(there(dev), op, a, ms));
  const filmOf = async (a) => {
    a = obj(a);
    const w = await lib('where', String(a.id)), devs = [me, ...(w ? w.devs.filter((d) => d !== me) : [])];
    let first = null, why = null;
    for (const dev of devs) {
      try {
        const r = await at(dev, 'film', filmHere, { id: a.id, can: a.can, audio: a.audio, raw: a.raw === true }, 30000);
        if (r.none) continue;
        const x = { ...r, from: dev, name: dev === me ? '' : ctx.deviceName(dev), aud: prefs.aud, sub: prefs.sub, at: (w && w.at) || 0 };
        if (a.raw === true || r.direct || r.tools) return x; // one that can give it as it has to be
        first ||= x;
      } catch (e) { why = e; }
    }
    if (first) return first;
    throw why || new Error('no computer that has it is connected');
  };
  ctx.handle('film', filmOf);
  const convOf = async (a) => {
    a = obj(a); const dev = String(a.from);
    if (a.do === 'open') return at(dev, 'copen', convertHere, { id: a.id, at: a.at, audio: a.audio, can: a.can, again: a.again, small: a.small === true }, 40000);
    if (a.do === 'close') { if (dev === me) convert.close(String(a.s)); else if (known.has(dev)) ctx.peer.send(dev, 'cclose', { s: a.s }); return null; }
    if (dev === me) { const b = await convert.read(String(a.s)); return b ? new Uint8Array(b) : null; }
    for (;;) { const r = await flow.get(there(dev), 'cread', { s: a.s }, { prio: 0, ms: 30000 }); if (r.end) return null; if (!r.none) return new Uint8Array(Buffer.from(String(r.b), 'base64')); }
  };
  ctx.handle('conv', convOf);
  const subOf = async (a) => { a = obj(a); const r = await at(String(a.from), 'sub', subHere, { id: a.id, k: a.k }, 120000); return require('zlib').gunzipSync(Buffer.from(String(r.z), 'base64'), { maxOutputLength: 5e6 }).toString('utf8'); };
  ctx.handle('sub', subOf);

  // ---- the page ----
  ctx.state(() => ({
    me, name: String(ctx.system.name() || ''), moved, summary, broken, note, prefs, down: keep.state(), can: { files: true },
    players: players(), recent: recentN,
  }));
  const players = () => [{ dev: me, name: String(ctx.system.name() || 'This computer'), ...player.state() }, ...devs().map((d) => { const o = others.get(d.id); return { dev: d.id, name: d.name || ctx.deviceName(d.id), ...(o ? { ...o, pos: o.playing && !o.wait ? Math.min(o.len || 1e9, o.pos + (Date.now() - o.at) / 1000) : o.pos } : { n: 0 }) }; }), ...phones.players()];
  const there = (dev) => { if (!devs().some((d) => d.id === dev) && !phones.has(dev)) throw new Error('That computer isn’t connected.'); return dev; };
  const ctl = (dev, a) => (dev === me ? player.run(a) : ctx.peer.ask(there(dev), 'ctl', a, 15000));
  ctx.handle('theme', () => Theme.of(ctx.log));
  ctx.handle('lib', async (a) => {
    a = obj(a);
    if (!CALLS.has(a.call) || !Array.isArray(a.args)) throw new Error('unknown');
    note = '';
    const r = await lib(a.call, ...a.args);
    if (!['list', 'rows', 'groups', 'letters', 'home', 'tree', 'info', 'ids', 'look', 'net.reviews'].includes(a.call)) fresh();
    return r;
  });
  ctx.handle('pick', async () => { const l = await ctx.pickFiles({ folders: true }); return Array.isArray(l) ? l[0] || '' : l || ''; });
  ctx.handle('ctl', (a) => ctl(obj(a).dev, { ...obj(a), dev: undefined }));
  const queueOf = async (a) => {
    a = obj(a);
    const r = a.dev === me ? player.queue(Math.max(0, a.at | 0), 100) : await ctx.peer.ask(there(a.dev), 'queue', { at: a.at | 0, n: 100 });
    return { ...r, rows: await lib('rows', r.ids) };
  };
  ctx.handle('queue', queueOf);
  ctx.handle('recent', () => lib('rows', recent));
  ctx.handle('queueIds', async (a) => { a = obj(a); return (a.dev === me ? player.all() : await ctx.peer.ask(there(a.dev), 'all', {})).ids; });
  const allOf = (dev) => (dev === me ? player.all() : ctx.peer.ask(there(dev), 'all', {}));
  // What plays on one goes on on another, from the same moment.
  const move = async (a) => {
    a = obj(a);
    const q = await allOf(a.from);
    if (!q.ids.length) throw new Error('Nothing is playing there.');
    await ctl(a.to, { do: 'play', ids: q.ids, at: q.at, pos: q.pos, paused: !q.playing, mix: q.mix, order: q.order });
    await ctl(a.from, { do: 'pause' });
    wentTo(a.from, a.to); if (!phones.has(a.from) && !phones.has(a.to)) ctx.peer.send('*', 'moved', { from: a.from, to: a.to });
  };
  ctx.handle('move', move);
  ctx.handle('down', async (a) => {
    a = obj(a);
    if (a.do === 'add') return keep.add(a.ids || []);
    if (a.do === 'remove') return keep.remove(a.ids || []);
    if (a.do === 'removeAll') return keep.remove(keep.ids());
    if (a.do === 'cancel') return keep.cancel();
    throw new Error('unknown');
  });
  ctx.handle('prefs', (a) => { prefs = cleanPrefs(obj(a)); prefSaver.soon(); player._ahead(); ctx.refresh(); return prefs; });
};
