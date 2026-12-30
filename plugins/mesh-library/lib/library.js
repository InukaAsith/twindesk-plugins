// Media Library. GPL-3.0, see LICENSE.
// The library itself: this computer's folders and what is in them, the lists of the other computers, playlists and
// corrections, and every question the page asks. Runs in a thread of its own (worker.js), so that reading 30,000 songs never
// holds up the pointer. Music files are only ever read.
//   new Library({dir, me, ask(dev, op, data) → Promise, say(event, data), fetch})
// New files are noticed as they come (watch.js): only the folders that changed are read.
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFile } = require('child_process');
const Tags = require('./tags.js');
const { Shared, sum, str, int, MAX_LIST } = require('./shared.js');
const { Online } = require('./online.js');
const { Watch } = require('./watch.js');
const Video = require('./video.js');

const PARTS = 256; // a computer's list is compared in this many parts, by the first two letters of the songs' ids
const CHUNK = 180000; // bytes of an answer to another computer, in base64 under 256 KB
const EVERY_MS = 30 * 60 * 1000; // looking at everything, whatever the watching missed
const SETTLE_MS = 8000; // a file that changed later than this may still be on its way
const IMAGES = ['cover', 'folder', 'front', 'album', 'albumart', 'portada', 'caratula'];
const CLOUD = /pcloud|onedrive|dropbox|google ?drive|googledrive|mi unidad|icloud|mega(sync)?|box sync|nextcloud|rclone|cloudstorage/i;
const SKIP = /^(\.|\$|System Volume Information$|node_modules$|__MACOSX$)/i;
const { norm } = Tags;
const FAV = 'favorites'; // the playlist of the songs a person likes
const SOUND = new Set(Tags.SOUND.map((x) => `.${x}`));
const FILM = new Set(Video.VIDEO.map((x) => `.${x}`));
const FIELDS = ['t', 'a', 'A', 'b', 'y', 'n', 'd', 'g', 'sh', 'sn', 'en'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pack = (o) => zlib.gzipSync(JSON.stringify(o));
const MANY = 60000; // characters of an answer about several parts
const LOOKS = [1500, 5000, 12000, 25000]; // ms between two looks at another computer's songs, while they go on changing
const HEX20 = /^[0-9a-f]{20}$/;

function load(file, d) { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(file))); } catch (e) { return d; } }
function save(file, o) { const tmp = `${file}.new`; fs.writeFileSync(tmp, pack(o)); fs.renameSync(tmp, file); }

// A song's line in a list, in 8 letters: which of them another computer has already. The same from its own list and from ours.
function markOf(r) { if (!r.mk) Object.defineProperty(r, 'mk', { value: sum(JSON.stringify(foreign(r))).slice(0, 8), writable: true, enumerable: false }); return r.mk; }

// Another computer's song, as it may be kept.
function foreign(r) {
  if (!r || typeof r !== 'object' || !HEX20.test(r.i)) return null;
  const o = { i: r.i, f: str(r.f, 1000), F: str(r.F, 300), x: str(r.x, 5) };
  for (const k of ['t', 'a', 'A', 'b', 'g', 'sh']) if (r[k]) o[k] = str(r[k], 300);
  for (const [k, max] of [['v', 1], ['w', 20000], ['h', 20000], ['sn', 9999], ['en', 9999], ['y', 9999], ['n', 9999], ['d', 9999], ['l', 1e6], ['k', 1e5], ['s', 1e13], ['m', 1e11], ['c', 1], ['z', 1], ['G', 1]]) if (int(r[k], max)) o[k] = int(r[k], max);
  return o;
}

class Library {
  constructor(o) {
    Object.assign(this, { dir: o.dir, me: o.me, ask: o.ask, say: o.say, wait: o.wait || wait });
    fs.mkdirSync(path.join(o.dir, 'peers'), { recursive: true });
    fs.mkdirSync(path.join(o.dir, 'covers'), { recursive: true });
    this.folders = []; // {id, path, skip: [folders in it left out], off: not there now}
    this.own = new Map(); // path → {p, r: folder id, s, m, ...tags}
    this.lists = new Map(); // device id → {name, parts: [sum], recs: Map(part → [song])}
    this.online = new Set(); // devices there now
    this.kept = new Set(); // songs downloaded here
    this.scan = null; this.stopped = false; this.rev = 0; this.views = new Map(); this.songs = new Map(); this.dirty = false; this.syncing = new Map();
    const f = this._json('folders.json', {});
    for (const x of Array.isArray(f.folders) ? f.folders : []) if (x && typeof x.path === 'string') this.folders.push({ id: String(x.id), path: x.path, skip: Array.isArray(x.skip) ? x.skip : [] });
    for (const r of load(path.join(o.dir, 'own.gz'), [])) this.own.set(r.p, r);
    this.shared = new Shared({ me: o.me, changed: (key) => { this._later('shared', 1500); if (key[0] === 'p') this._listed(); else this.rebuildSoon(); this._tell(1500, 'shared'); } });
    this.shared.load(load(path.join(o.dir, 'shared.gz'), []));
    for (const n of fs.readdirSync(path.join(o.dir, 'peers'))) {
      const x = n.endsWith('.gz') && load(path.join(o.dir, 'peers', n), null);
      if (x && x.id) this.lists.set(x.id, { name: x.name, parts: x.parts, recs: new Map(x.recs) });
    }
    this.lookMs = o.look;
    this.settle = o.settle === undefined ? SETTLE_MS : o.settle;
    this.parts = new Map(); // folder id → what changed in it, to look at: null (all of it) or {dirs, trees}
    this.watch = new Watch({ ...o.watch, log: (t) => this.say('log', t), skip: (f, rel) => this._skipped(f, rel), found: (f, c) => this._changed(f.id, c), back: () => this.scanAll(true) });
    this.net = new Online({ lib: this, dir: o.dir, fetch: o.fetch, wait: this.wait, pace: o.pace });
    this.rebuild();
  }

  _json(name, d) { try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')); } catch (_) { return d; } }
  _saveFolders() { const f = path.join(this.dir, 'folders.json'); fs.writeFileSync(`${f}.new`, JSON.stringify({ folders: this.folders.map(({ id, path: p, skip }) => ({ id, path: p, skip })) })); fs.renameSync(`${f}.new`, f); }
  _later(what, ms) { this.timers ||= {}; if (this.timers[what] || this.stopped) return; this.timers[what] = setTimeout(() => { this.timers[what] = null; this._save(what); }, ms); }
  _save(what) {
    try {
      if (what === 'own') save(path.join(this.dir, 'own.gz'), [...this.own.values()].map(({ pub, ...r }) => r));
      else if (what === 'shared') save(path.join(this.dir, 'shared.gz'), this.shared.dump());
      else { const x = this.lists.get(what); if (x) save(this._peerFile(what), { id: what, name: x.name, parts: x.parts, recs: [...x.recs] }); }
    } catch (e) { this.say('log', `Couldn’t save ${what}: ${e.message}`); }
  }
  _peerFile(dev) { return path.join(this.dir, 'peers', `${sum(dev)}.gz`); }
  // The other computers: that the songs here changed ('own'), or a playlist, a correction, a film's place.
  _tell(ms = 1500, what = 'own') { const t = this.tells ||= {}; if (t[what] || this.stopped) return; t[what] = setTimeout(() => { t[what] = null; this.say('changed', what); }, ms); }

  start() { Video.tools().then((t) => { if (!t.ffmpeg || this.stopped) return; this.shots = true; for (const r of this.own.values()) if (r.v) r.pub = null; this.mine = null; this.rebuildSoon(); this._tell(); }); this.watch.set(this.folders); this.scanAll(); this.timer = setInterval(() => this.scanAll(), EVERY_MS); }
  stop() {
    this.stopped = true;
    for (const t of (this.later || new Map()).values()) clearTimeout(t);
    clearInterval(this.timer); for (const t of Object.values(this.tells || {})) clearTimeout(t); clearTimeout(this.soon); this.net.stop(); this.watch.stop();
    for (const [k, t] of Object.entries(this.timers || {})) if (t) { clearTimeout(t); this._save(k); }
  }

  // ---- folders ----

  // Before one is added: is it there, how it looks, and whether it's a cloud's or a network's drive.
  async look(p) {
    p = path.resolve(String(p || ''));
    const st = await fs.promises.stat(p);
    if (!st.isDirectory()) throw new Error('That isn’t a folder.');
    let label = '';
    if (process.platform === 'win32' && /^[a-z]:/i.test(p)) label = await new Promise((r) => execFile('cmd.exe', ['/d', '/c', 'vol', p.slice(0, 2)], { windowsHide: true, timeout: 5000 }, (e, out) => r(String(out || ''))));
    const near = this.folders.find((f) => inside(f.path, p) || inside(p, f.path)); 
    return { path: p, cloud: CLOUD.test(p) || CLOUD.test(label), network: p.startsWith('\\\\'), already: near ? near.path : '', holds: this.folders.filter((f) => f.path !== p && inside(p, f.path)).map((f) => f.path) }; // holds: the library's folders inside it
  }
  // instead: in place of the library's folders inside it
  async addFolder(p, instead) {
    const x = await this.look(p);
    const over = instead === true ? this.folders.filter((y) => x.holds.includes(y.path)) : [];
    if (x.already && !over.length) throw new Error(x.already === x.path ? 'That folder is in the library already.' : `${x.already} is in the library already, and one is inside the other.`);
    this._place(over, x.path); this.scanAll(true);
  }
  // Another place for one: moved to another disk, or chosen wrongly.
  async changeFolder(id, p) {
    const f = this.folders.find((x) => x.id === id);
    if (!f) throw new Error('No such folder.');
    const others = this.folders; this.folders = others.filter((x) => x !== f);
    let x;
    try { x = await this.look(p); if (x.already) throw new Error(`${x.already} is in the library already, and one is inside the other.`); } finally { this.folders = others; }
    if (x.path === f.path) return;
    this._place([f], x.path); this.scanAll(true);
  }
  // A new folder, in place of some: the files of theirs that are in it too needn't be read again.
  _place(over, to) {
    const f = { id: crypto.randomBytes(4).toString('hex'), path: to, skip: [] }, gone = new Set(over.map((x) => x.id));
    this.folders = [...this.folders.filter((x) => !gone.has(x.id)), f];
    for (const id of gone) this.parts.delete(id);
    for (const [p, r] of this.own) if (gone.has(r.r)) { if (inside(to, p)) r.r = f.id; else this.own.delete(p); }
    this._saveFolders(); this.watch.set(this.folders); if (gone.size) this._ownChanged();
  }
  removeFolder(id) {
    this.folders = this.folders.filter((f) => f.id !== id); this.parts.delete(id);
    for (const [p, r] of this.own) if (r.r === id) this.own.delete(p);
    this._saveFolders(); this.watch.set(this.folders); this._ownChanged(); if (this.scan) this.scanAll(true);
  }
  // A folder inside one, left out of the library or taken back.
  skip(id, rel, on) {
    const f = this.folders.find((x) => x.id === id);
    rel = String(rel || '').split(/[\\/]+/).filter((x) => x && x !== '.' && x !== '..').join('/');
    if (!f || !rel) throw new Error('No such folder.');
    f.skip = f.skip.filter((x) => x !== rel); if (on) f.skip.push(rel);
    if (on) for (const [p, r] of this.own) if (r.r === id && `${this._rel(f, p)}/`.startsWith(`${rel}/`)) this.own.delete(p);
    this._saveFolders(); this._ownChanged(); this.scanAll(true);
  }
  _rel(f, p) { return path.relative(f.path, p).split(path.sep).join('/'); }

  // ---- reading them ----

  // In a folder left out, or one of the system's.
  _skipped(f, rel) { const bits = rel.split('/'); return bits.some((x) => SKIP.test(x)) || f.skip.some((x) => `${rel}/`.startsWith(`${x}/`)); }

  scanAll(again) {
    if (this.stopped) return;
    if (this.scan) { if (again) this.scan.again = true; else for (const f of this.folders) this.parts.set(f.id, null); return; }
    this.parts.clear();
    this._run((s) => this._scan(s, this.folders.map((f) => [f, null])));
  }
  // Some of a folder changed: only that is looked at, after what is being read now.
  _changed(id, c) {
    const had = this.parts.get(id);
    this.parts.set(id, !c || had === null ? null : had ? { dirs: [...had.dirs, ...c.dirs], trees: [...had.trees, ...c.trees] } : c);
    this._next();
  }
  _next() {
    if (this.scan || this.stopped || !this.parts.size) return;
    const l = [...this.parts].map(([id, c]) => [this.folders.find((f) => f.id === id), c]).filter(([f]) => f);
    this.parts.clear();
    if (l.length) this._run((s) => this._scan(s, l));
  }
  _run(fn) {
    const s = this.scan = { done: 0, total: 0, now: '', again: false };
    fn(s).catch((e) => this.say('log', `Reading the folders stopped: ${e.stack}`)).then(() => {
      this.scan = null; this.say('scan', null);
      if (s.again) this.scanAll(); else this._next();
    });
  }
  // l: [[folder, null (all of it) or {dirs, trees}]]
  async _scan(s, l) {
    const work = [], young = new Map(); // folder id → the folders of files that aren't finished
    const later = (f, p) => { if (!young.has(f.id)) young.set(f.id, new Set()); young.get(f.id).add(this._rel(f, path.dirname(p))); };
    for (const [f, c] of l) {
      if (this.stopped || s.again) return;
      const found = new Map(), closed = [], seen = new Set(), gone = [];
      let there = true;
      try { there = (await fs.promises.readdir(f.path)).length > 0; } catch (_) { there = false; }
      if (there && !c) await this._walk(f, [f.path], true, found, closed, seen, s);
      else if (there) {
        const trees = [];
        for (const rel of new Set(c.trees)) {
          const p = path.join(f.path, ...rel.split('/'));
          try { if ((await fs.promises.stat(p)).isDirectory()) trees.push(p); } catch (e) { if (e.code === 'ENOENT') gone.push(p); }
        }
        await this._walk(f, trees, true, found, closed, seen, s);
        await this._walk(f, [...new Set(c.dirs)].map((d) => path.join(f.path, ...d.split('/').filter(Boolean))).filter((d) => !seen.has(d)), false, found, closed, seen, s);
      }
      if (s.again || this.stopped) return;
      const had = [...this.own.values()].filter((r) => r.r === f.id);
      // A disk that isn't connected, or an empty folder where it was: what was there is only away.
      const off = there ? !c && !found.size && had.length > 0 : c ? !!f.off || had.length > 0 : true;
      if (off !== !!f.off) { f.off = off; this.mine = null; this.rebuildSoon(); this._tell(); this.watch.set(this.folders); }
      if (off || !there) continue;
      let less = 0;
      for (const r of had) {
        if (found.has(r.p) || closed.some((d) => inside(d, r.p))) continue;
        if (!c || seen.has(path.dirname(r.p)) || gone.some((d) => inside(d, r.p))) { this.own.delete(r.p); less++; }
      }
      let pics = 0;
      for (const [p, st] of found) {
        const r = this.own.get(p);
        if (!r || r.s !== st.s || r.m !== st.m || (r.z && (r.rd !== Tags.READER || r.ct !== Math.round(st.c)))) { // a damaged one copied again has the same size and date
          if (st.young) later(f, p); else work.push([f, p, st]);
        } else if ((r.j || 0) !== st.j) { r.j = st.j; r.pub = null; pics++; }
      }
      if (less || pics) this._ownChanged();
    }
    s.total = work.length;
    let last = Date.now();
    for (const [f, p, st] of work) {
      if (this.stopped || s.again) return;
      s.now = path.basename(path.dirname(p));
      try {
        const o = await (st.v ? Video.index(p, st.s) : Tags.read(p, st.s)), now = await fs.promises.stat(p);
        if (now.size !== st.s || Math.round(now.mtimeMs / 1000) !== st.m) later(f, p); // it grew meanwhile
        else this.own.set(p, { ...o, p, r: f.id, s: st.s, m: st.m, j: st.j, ...(st.v ? { v: 1 } : {}), ...(o.z ? { rd: Tags.READER, ct: Math.round(now.ctimeMs) } : {}) });
      } catch (e) { if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code) && Date.now() - st.c < 3600e3) later(f, p); else if (e.code !== 'ENOENT') { this.bad = (this.bad || 0) + 1; if (this.bad < 20) this.say('log', `Couldn’t read a file: ${e.code || e.message}`); } }
      s.done++;
      if (Date.now() - last > 4000) { last = Date.now(); this._ownChanged(20000); }
      if (s.done % 10 === 0) { this.say('scan', this.scanState()); await this.wait(4); } // others want the disk too
    }
    if (work.length) this._ownChanged();
    // Those still being copied: again when they had time to finish.
    if (young.size) { const t = setTimeout(() => { for (const [id, dirs] of young) this.watch.again(id, dirs); }, this.settle); if (t.unref) t.unref(); }
  }
  // deep: the folders in them too. seen: the folders that were listed
  async _walk(f, dirs, deep, found, closed, seen, s) {
    const todo = [...dirs];
    while (todo.length) {
      if (this.stopped || s.again) return;
      const d = todo.pop();
      let list;
      try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { if (e.code !== 'ENOENT') closed.push(d); else seen.add(d); continue; } // can't be read now: nothing in it is taken off
      seen.add(d);
      s.now = path.basename(d);
      const j = list.some((e) => /\.(jpe?g|png|webp)$/i.test(e.name) && (IMAGES.includes(plain(e.name)) || /^albumart/i.test(e.name))) ? 1 : 0; // a picture for all of them
      for (const e of list) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (deep && !SKIP.test(e.name) && !f.skip.includes(this._rel(f, p))) todo.push(p); } else if (e.isFile() && !e.name.startsWith('._') && (SOUND.has(path.extname(e.name).toLowerCase()) || FILM.has(path.extname(e.name).toLowerCase()))) {
          const v = FILM.has(path.extname(e.name).toLowerCase());
          try { const st = await fs.promises.stat(p); if (v && /\.ts$/i.test(e.name) && st.size < 1e6) continue; // a program's source, not a film
            found.set(p, { s: st.size, m: Math.round(st.mtimeMs / 1000), j: v ? 0 : j, v, c: st.ctimeMs, young: Math.abs(Date.now() - st.ctimeMs) < this.settle }); } catch (_) { closed.push(p); }
        }
      }
      if (found.size - (s.said || 0) > 500) { s.said = found.size; s.found = found.size; this.say('scan', this.scanState()); }
    }
  }
  scanState() { const s = this.scan; return s && { done: s.done, total: s.total, found: s.found || 0, now: s.now }; }

  _ownChanged(ms = 1500) { this.mine = null; this._later('own', ms); this.rebuildSoon(); this._tell(Math.min(ms, 15000)); }

  // This computer's songs as the others get them.
  _pub(r) {
    if (r.pub) return r.pub;
    const f = this.folders.find((x) => x.id === r.r);
    const rel = f ? `${path.basename(f.path) || f.path.replace(/[\\/:]+/g, '')}/${this._rel(f, r.p)}` : path.basename(r.p);
    const { p, r: _r, s, m, j, rd, ct, id, pub, ...tags } = r;
    const cut = rel.lastIndexOf('/');
    if (j) tags.c = 1;
    if (r.v && !r.z && this.shots) tags.c = 1; // ffmpeg takes a picture of it when asked
    return (r.pub = { ...(r.v ? { ...tags, ...Video.guess(rel) } : Tags.guess(rel, tags)), i: id, s, m, x: path.extname(p).slice(1).toLowerCase(), f: rel.slice(0, Math.max(0, cut)), F: rel.slice(cut + 1) });
  }
  _parts() {
    if (this.mine) return this.mine;
    const recs = Array.from({ length: PARTS }, () => []);
    const off = new Set(this.folders.filter((f) => f.off).map((f) => f.id));
    for (const r of this.own.values()) if (!off.has(r.r)) recs[parseInt(r.id.slice(0, 2), 16)].push(this._pub(r));
    for (const l of recs) l.sort((a, b) => (`${a.i}${a.f}/${a.F}` < `${b.i}${b.f}/${b.F}` ? -1 : 1));
    return (this.mine = { recs, sums: recs.map((l) => (l.length ? sum(JSON.stringify(l)) : '')) });
  }

  // ---- the other computers ----

  // Their questions. Big answers go in parts, packed.
  answer(op, a) {
    a = a && typeof a === 'object' ? a : {};
    if (op === 'news') return this._news(a.parts);
    if (op === 'sums') return { v: 2, own: this._parts().sums, shared: this.shared.check() };
    if (op !== 'part') throw new Error('unknown');
    const n = Number(a.n), what = a.what === 'shared' ? 'shared' : 'own';
    const list = what === 'shared' ? this.shared.bucket(n) : this._parts().recs[n];
    if (!list) throw new Error('unknown');
    const b = pack(list), at = int(a.at, 1e9);
    return { b: b.subarray(at, at + Math.min(CHUNK, int(a.most, CHUNK) || CHUNK)).toString('base64'), size: b.length };
  }
  // Several parts at once, only what the other hasn't got: parts [[n, its songs' marks, 8 letters each]] → [[n, new songs, marks gone]]
  _news(parts) {
    const out = []; let size = 0;
    for (const x of Array.isArray(parts) ? parts.slice(0, PARTS) : []) {
      const list = Array.isArray(x) && this._parts().recs[Number(x[0])];
      if (!list || size > MANY * 4) continue;
      const had = new Set(String(x[1] || '').match(/.{8}/g) || []), now = new Set(), fresh = [];
      for (const r of list) { const k = markOf(r); now.add(k); if (!had.has(k)) fresh.push(r); }
      const one = [Number(x[0]), fresh, [...had].filter((k) => !now.has(k)).join('')];
      size += JSON.stringify(one).length;
      out.push(one);
    }
    return { b: pack(out).toString('base64') };
  }
  async _part(dev, what, n) {
    const bits = [];
    for (let at = 0, size = 1; at < size;) {
      const r = await this.ask(dev, 'part', { what, n, at });
      const b = Buffer.from(String(r && r.b), 'base64');
      size = Number(r.size);
      if (!b.length || !(size <= 64e6)) throw new Error('a part didn’t arrive');
      bits.push(b); at += b.length;
    }
    const list = JSON.parse(zlib.gunzipSync(Buffer.concat(bits), { maxOutputLength: 256e6 }));
    if (!Array.isArray(list)) throw new Error('not a list');
    return list;
  }
  // devs: [{id, name}] that have the library on, now
  peers(devs) {
    const now = new Set(devs.map((d) => d.id));
    const same = now.size === this.online.size && [...now].every((x) => this.online.has(x));
    for (const d of devs) { const l = this.lists.get(d.id); if (l && d.name) l.name = d.name; }
    const fresh = devs.filter((d) => !this.online.has(d.id));
    this.online = now;
    if (!same) this.rebuildSoon();
    for (const d of fresh) this.sync(d.id, d.name);
  }
  // Its songs changed: looked at soon, but not over and over while a disk is being filled. Playlists at once.
  heard(dev, name, what) {
    const t = this.looked ||= new Map(), k = this.steps ||= new Map(), now = Date.now(), last = k.get(dev) || { n: 0, at: 0 };
    if (what === 'own') { if (now - last.at > 60000) last.n = 0; last.at = now; k.set(dev, last); }
    const due = what === 'own' ? (t.get(dev) || 0) + (this.lookMs === undefined ? LOOKS[Math.min(last.n, LOOKS.length - 1)] : this.lookMs) - now : 0;
    if (what === 'own' && !(this.later && this.later.has(dev))) last.n++;
    if (due <= 0) return this.sync(dev, name);
    this.later ||= new Map();
    if (!this.later.has(dev)) this.later.set(dev, setTimeout(() => { this.later.delete(dev); if (!this.stopped && this.online.has(dev)) this.sync(dev, name); }, due));
    return null;
  }
  sync(dev, name) {
    const had = this.syncing.get(dev);
    if (had) { had.again = true; return had.done; }
    const s = { again: false }; this.syncing.set(dev, s);
    s.done = (async () => {
      do { s.again = false; await this._sync(dev, name); } while (s.again && !this.stopped);
    })().catch((e) => { if (!this.stopped) this.say('log', `Couldn’t get ${name || dev}’s list: ${e.message}`); }).then(() => { this.syncing.delete(dev); this.say('state'); });
    return s.done;
  }
  async _sync(dev, name) {
    const r = await this.ask(dev, 'sums', {});
    if (!r || !Array.isArray(r.own) || !Array.isArray(r.shared)) throw new Error('unexpected answer');
    let l = this.lists.get(dev);
    if (!l) this.lists.set(dev, l = { name: name || '', parts: new Array(PARTS).fill(''), recs: new Map() });
    if (name) l.name = name;
    const mine = this.shared.check();
    for (let n = 0; n < mine.length; n++) {
      if (r.shared[n] === mine[n] || !r.shared[n]) continue;
      if (this.shared.merge(await this._part(dev, 'shared', n))) { this._later('shared', 1500); this.rebuildSoon(); this._tell(1500, 'shared'); }
      if (this.stopped) return;
    }
    (this.looked ||= new Map()).set(dev, Date.now());
    let changed = 0;
    const want = (n) => (typeof r.own[n] === 'string' ? r.own[n] : ''), todo = [];
    for (let n = 0; n < PARTS; n++) if (want(n) !== l.parts[n]) { if (want(n)) todo.push(n); else { l.recs.delete(n); l.parts[n] = ''; changed++; } }
    if (r.v >= 2) while (todo.length) { // what is new in each, many parts to a question
      const some = [];
      for (let size = 0; todo.length && size < 30000; ) { const n = todo.shift(), k = (l.recs.get(n) || []).map(markOf).join(''); some.push([n, k]); size += k.length + 400; }
      const got = JSON.parse(zlib.gunzipSync(Buffer.from(String((await this.ask(dev, 'news', { parts: some })).b), 'base64'), { maxOutputLength: 64e6 }));
      if (this.stopped) return;
      const seen = new Set();
      for (const [n, fresh, gone] of Array.isArray(got) ? got : []) {
        if (!some.some((x) => x[0] === n) || !Array.isArray(fresh)) continue;
        const off = new Set(String(gone || '').match(/.{8}/g) || []);
        const list = [...(l.recs.get(n) || []).filter((x) => !off.has(markOf(x))), ...fresh.map(foreign).filter(Boolean)];
        l.recs.set(n, list); l.parts[n] = want(n); seen.add(n); changed++;
      }
      todo.push(...some.map((x) => x[0]).filter((n) => !seen.has(n)));
      if (!seen.size) throw new Error('unexpected answer');
      this.rebuildSoon();
    } else for (const n of todo) {
      l.recs.set(n, (await this._part(dev, 'own', n)).map(foreign).filter(Boolean));
      if (this.stopped) return;
      l.parts[n] = want(n);
      if (++changed % 32 === 0) this.rebuildSoon();
    }
    if (changed) { this._later(dev, 1500); this.rebuildSoon(); }
  }
  forget(dev) { if (this.online.has(dev)) throw new Error('That computer is connected.'); this.lists.delete(dev); fs.rmSync(this._peerFile(dev), { force: true }); this.rebuildSoon(); }
  setKept(ids) { this.kept = new Set(ids); this.views.clear(); this.rev++; }

  // ---- everything together ----

  // A playlist changed: the songs are as they were, so it shows at once, however many there are.
  _listed() { for (const k of this.views.keys()) if (k.includes('"list":')) this.views.delete(k); this.rev++; if (this.told || this.stopped) return; this.told = setTimeout(() => { this.told = null; if (!this.stopped) this.say('state'); }, 10); }
  rebuildSoon() { if (this.soon || this.stopped) return; this.soon = setTimeout(() => { this.soon = null; this.rebuild(); this.say('state'); }, 400); }
  rebuild() {
    const songs = new Map();
    const add = (dev, r) => {
      const copy = { dev, f: r.f, F: r.F, x: r.x, k: r.k, s: r.s };
      const had = songs.get(r.i);
      if (had) { had.copies.push(copy); if (had.G && !r.G) Object.assign(had, { t: r.t, a: r.a, A: r.A, b: r.b, y: r.y, n: r.n, d: r.d, g: r.g, G: 0 }); had.c ||= r.c; had.l ||= r.l; if (!r.z) had.z = 0; return; }
      songs.set(r.i, { i: r.i, t: r.t, a: r.a, A: r.A, b: r.b, y: r.y, n: r.n, d: r.d, g: r.g, l: r.l, m: r.m, G: r.G, c: r.c, z: r.z, v: r.v, w: r.w, h: r.h, sh: r.sh, sn: r.sn, en: r.en, copies: [copy] });
    };
    for (const l of this._parts().recs) for (const r of l) add(this.me, r);
    for (const [dev, l] of this.lists) for (const part of l.recs.values()) for (const r of part) add(dev, r);
    for (const [id, v] of this.shared.of('e')) {
      const x = songs.get(id);
      if (!x) continue;
      x.was = { G: x.G }; for (const k of FIELDS) x.was[k] = x[k];
      for (const k of [...FIELDS, 'cv']) if (v[k] !== undefined) x[k] = v[k];
      if (v.t && v.a) x.G = 0;
      x.e = 1;
    }
    for (const [id, v, t] of this.shared.of('w')) { const x = songs.get(id); if (x) { x.at = v.at; x.done = v.done; x.wt = t; } }
    for (const x of songs.values()) {
      x.t ||= x.copies[0].F.replace(/\.[^.]+$/, '');
      const who = x.A || x.a || '';
      x.kt = norm(x.t); x.ka = norm(x.a); x.kw = norm(who); x.kb = norm(x.b); x.kg = norm(x.g);
      x.ks = norm(x.sh);
      x.al = x.b ? `${x.kb}|${x.A ? x.kw : norm(x.copies[0].f)}` : '';
      x.q = ` ${x.kt} ${x.ka} ${x.A ? x.kw : ''} ${x.kb} ${x.kg} ${x.ks} ${x.y || ''} ${norm(`${x.copies[0].f} ${x.copies[0].F}`)}`;
    }
    this.songs = songs; this.views.clear(); this.rev++;
  }

  here(x) { return this.kept.has(x.i) || x.copies.some((c) => c.dev === this.me); }
  there(x) { return this.here(x) || x.copies.some((c) => this.online.has(c.dev)); }
  row(x) {
    return { i: x.i, t: x.t, a: x.a || '', A: x.A || '', b: x.b || '', y: x.y || 0, n: x.n || 0, d: x.d || 0, g: x.g || '', l: x.l || 0, G: x.G ? 1 : 0, z: x.z ? 1 : 0, e: x.e || 0,
      ...(x.v ? { v: 1, w: x.w || 0, h: x.h || 0, sh: x.sh || '', sn: x.sn || 0, en: x.en || 0, at: x.done ? 0 : x.at || 0, done: x.done ? 1 : 0 } : {}),
      c: x.c || x.cv ? 1 : 0, ...(this._liked().has(x.i) ? { fv: 1 } : {}), on: this.there(x), dl: this.kept.has(x.i), mine: x.copies.some((c) => c.dev === this.me), dev: x.copies[0].dev, x: x.copies[0].x, al: x.al };
  }
  rows(ids) { return ids.map((i) => { const x = this.songs.get(i); return x ? this.row(x) : { i, t: 'Not in the library now', a: '', b: '', on: this.kept.has(i), dl: this.kept.has(i), gone: 1 }; }); }

  // The songs a view shows, in its order; kept until something changes.
  _find(o) {
    o = o && typeof o === 'object' ? o : {};
    const key = JSON.stringify([o.q, o.by, o.sort, o.down]);
    const had = this.views.get(key);
    if (had) return had;
    const by = o.by && typeof o.by === 'object' ? o.by : {};
    const words = norm(o.q).split(' ').filter(Boolean);
    const list = by.list ? (this.shared.get(`p:${by.list}`) || { ids: [] }).ids.map((i) => this.songs.get(i) || { i, q: '', copies: [], gone: 1 }) : this.songs.values();
    const fix = { dups: (x) => this._twice(x), guess: (x) => x.G, bad: (x) => x.z, cover: (x) => !x.c && !x.cv && !x.z && !x.v }[by.fix];
    const out = [];
    const what = by.video ? 1 : by.list || by.in || by.under || by.dl || by.fix || by.all ? null : 0; // songs, unless films were asked for or it's a place with both
    for (const x of list) {
      if (what !== null && (x.v ? 1 : 0) !== what) continue;
      if (by.show !== undefined && x.ks !== by.show) continue;
      if (by.watch && !(x.at > 0 && !x.done)) continue;
      if (by.artist !== undefined && x.kw !== by.artist && x.ka !== by.artist) continue;
      if (by.album !== undefined && x.al !== by.album) continue;
      if (by.genre !== undefined && x.kg !== by.genre) continue;
      if (by.year !== undefined && (x.y || 0) !== by.year) continue;
      if (by.dev && !x.copies.some((c) => c.dev === by.dev)) continue;
      if (by.in && !x.copies.some((c) => c.dev === by.in[0] && c.f === by.in[1])) continue;
      if (by.under && !x.copies.some((c) => c.dev === by.under[0] && (!by.under[1] || `${c.f}/`.startsWith(`${by.under[1]}/`)))) continue;
      if (by.dl && !this.kept.has(x.i)) continue;
      if (by.on && !(x.gone ? this.kept.has(x.i) : this.there(x))) continue;
      if (fix && !fix(x)) continue;
      if (words.length && !words.every((w) => x.q.includes(w))) continue;
      out.push(x);
    }
    const S = { title: ['kt', 'ka'], artist: ['ka', 'kb', 'd', 'n', 'kt'], album: ['kb', 'al', 'd', 'n', 'kt'], year: ['y', 'ka', 'kb', 'd', 'n'], length: ['l'], added: ['m'], track: ['d', 'n', 'kt'], file: ['ff'], show: ['sn', 'en', 'kt'], film: ['kt', 'y'], watch: ['wx'] };
    if (by.watch) for (const x of out) x.wx = -x.wt; // the last one first
    let sort = (Object.hasOwn(S, String(o.sort)) && S[o.sort]) || (by.list ? null : by.watch ? S.watch : by.show !== undefined ? S.show : by.album !== undefined ? S.track : by.in ? S.file : by.under ? ['fp'] : by.artist !== undefined ? ['kb', 'd', 'n', 'kt'] : words.length ? null : by.video ? S.film : S.artist);
    if (!sort && words.length && !by.list) { // the best first: in the title or the artist's name, from their beginning
      const all = words.join(' ');
      const rank = (x) => (x.kt === all || x.ka === all ? 0 : x.kt.startsWith(all) || x.ka.startsWith(all) ? 1 : words.every((w) => ` ${x.kt} ${x.ka}`.includes(` ${w}`)) ? 2 : words.every((w) => x.kt.includes(w) || x.ka.includes(w)) ? 3 : 4);
      for (const x of out) x.rk = rank(x);
      sort = ['rk', 'ka', 'kt'];
    }
    if (sort) {
      if (sort[0] === 'fp') for (const x of out) x.fp = norm(`${x.copies[0].f}/${x.copies[0].F}`);
      if (sort === S.file) for (const x of out) x.ff = norm(x.copies[0].F);
      const v = (x, k) => { const y = x[k]; return y === undefined || y === '' ? null : y; };
      out.sort((a, b) => {
        for (const k of sort) { const p = v(a, k), q = v(b, k); if (p === q) continue; if (p === null) return 1; if (q === null) return -1; return p < q ? -1 : 1; } // nothing there: last
        return a.i < b.i ? -1 : 1;
      });
      if (o.down) out.reverse();
    }
    if (this.views.size > 30) this.views.clear();
    this.views.set(key, out);
    return out;
  }
  // The same sound more than once on one computer.
  _twice(x) { const s = new Set(); for (const c of x.copies) { if (s.has(c.dev)) return true; s.add(c.dev); } return false; }

  list(o) {
    const l = this._find(o), at = int(o.at, 1e7), n = Math.min(500, int(o.n, 500) || 100);
    return { rev: this.rev, total: l.length, length: l.reduce((s, x) => s + (x.l || 0), 0), at, rows: l.slice(at, at + n).map((x) => (x.gone ? this.rows([x.i])[0] : this.row(x))) };
  }
  // Their ids, to play or to add to a playlist. from: the one it starts with; mix: in any order
  ids(o) {
    let l = this._find({ ...o, by: { ...o.by, ...(o.all ? {} : { on: 1 }) } }).filter((x) => o.all || !x.z).map((x) => x.i);
    if (o.mix) {
      const place = new Map(l.map((x, i) => [x, i]));
      for (let i = l.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [l[i], l[j]] = [l[j], l[i]]; }
      if (o.from && l.includes(o.from)) l = [o.from, ...l.filter((x) => x !== o.from)];
      const total = l.length; l = l.slice(0, MAX_LIST);
      return { ids: l, at: 0, total, order: l.map((x, i) => i).sort((a, b) => place.get(l[a]) - place.get(l[b])) }; // order: as they'd be unmixed
    }
    let at = Math.max(0, o.pos !== undefined && l[o.pos] === o.from ? o.pos : l.indexOf(o.from));
    const total = l.length;
    if (l.length > MAX_LIST) { const start = Math.min(at, l.length - MAX_LIST); l = l.slice(start, start + MAX_LIST); at -= start; }
    return { ids: l, at, total };
  }
  // Where each letter begins in what a view shows, in its order: [{l, i}]. Years by year, the newest files by month; nothing
  // for an order without either.
  letters(o) {
    o = o && typeof o === 'object' ? o : {};
    const none = o.kind ? '#' : '…'; // without a name: groups have those first, songs last
    const of = (s) => { const c = [...String(s || '')][0]; return !c ? none : /[a-z]/.test(c) ? c.toUpperCase() : /[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c) ? '…' : /\p{L}/u.test(c) ? c.toUpperCase() : '#'; }; // scripts without an alphabet to jump by are together
    const month = (m) => { const d = new Date(m * 1000); return m > 0 ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '…'; };
    let l, name;
    if (o.kind) { if (o.kind === 'year') return []; l = this._groups(o); name = o.sort === 'year' ? (g) => String(g.y || '…') : (g) => of(g.q); } else {
      const by = o.by && typeof o.by === 'object' ? o.by : {}, words = norm(o.q);
      const k = o.sort || (by.list || by.watch || by.show !== undefined || by.album !== undefined || by.in || by.under || by.artist !== undefined || words ? '' : by.video ? 'title' : 'artist');
      name = { title: (x) => of(x.kt), film: (x) => of(x.kt), artist: (x) => of(x.ka), album: (x) => of(x.kb), year: (x) => String(x.y || '…'), added: (x) => month(x.m) }; name = Object.hasOwn(name, String(k)) ? name[k] : null;
      if (!name) return [];
      l = this._find(o);
    }
    const out = [];
    for (let i = 0; i < l.length; i++) { const c = name(l[i]); if (!out.length || out[out.length - 1].l !== c) { out.push({ l: c, i }); if (out.length > 400) break; } }
    return out;
  }
  // The first page: the albums whose files are the newest, a few of the day from the rest, and the videos begun.
  home() {
    const m = new Map();
    for (const x of this.songs.values()) {
      if (x.v || x.z || !x.al || !this.there(x)) continue;
      let g = m.get(x.al);
      if (!g) m.set(x.al, g = { k: x.al, name: x.b, who: x.A || x.a || '', y: x.y || 0, n: 0, c: '', m: 0 });
      g.n++; if (x.m > g.m) g.m = x.m; if (!g.c && (x.c || x.cv)) g.c = x.i;
    }
    const all = [...m.values()].filter((g) => g.n > 1), day = new Date().toISOString().slice(0, 10), fresh = all.slice().sort((a, b) => b.m - a.m || (a.k < b.k ? -1 : 1)).slice(0, 20), had = new Set(fresh.map((g) => g.k));
    const luck = all.filter((g) => g.c && !had.has(g.k)).map((g) => [crypto.createHash('md5').update(day + g.k).digest('hex'), g]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 20).map((x) => x[1]);
    return { rev: this.rev, fresh, luck, watch: this._find({ by: { video: 1, watch: 1 } }).slice(0, 20).map((x) => this.row(x)) };
  }
  // Artists, albums, genres or years, with how many songs.
  groups(o) {
    const l = this._groups(o), at = int(o.at, 1e7), n = Math.min(500, int(o.n, 500) || 100);
    return { rev: this.rev, total: l.length, at, rows: l.slice(at, at + n).map(({ k, name, who, y, n: c, al, c: cover }) => ({ k, name, who, y, n: c, al, c: cover })) };
  }
  _groups(o) {
    const kind = ['artist', 'album', 'genre', 'year', 'show'].includes(o.kind) ? o.kind : 'artist', key = `G${JSON.stringify([kind, o.q, o.by, o.sort])}`;
    let l = this.views.get(key);
    if (!l) {
      const m = new Map(), words = norm(o.q).split(' ').filter(Boolean);
      for (const x of this._find({ by: kind === 'show' ? { ...o.by, video: 1 } : o.by, sort: kind === 'show' ? 'show' : 'title' })) {
        const k = kind === 'show' ? x.ks : kind === 'artist' ? x.kw : kind === 'album' ? x.al : kind === 'genre' ? x.kg : x.y || 0;
        if (!k) continue;
        let g = m.get(k);
        if (!g) m.set(k, g = { k, name: kind === 'show' ? x.sh : kind === 'artist' ? x.A || x.a : kind === 'album' ? x.b : kind === 'genre' ? x.g : String(x.y), who: kind === 'album' ? x.A || x.a || '' : '', kw: x.kw, y: x.y || 0, n: 0, al: new Set(), c: '' });
        g.n++; if (x.al) g.al.add(x.al);
        if (kind === 'album' && g.kw !== x.kw) g.who = 'Various artists';
        if (!g.c && (x.c || x.cv) && this.there(x)) g.c = x.i;
      }
      l = [...m.values()].map((g) => ({ ...g, al: g.al.size, q: norm(`${g.name} ${g.who}`) })).filter((g) => words.every((w) => g.q.includes(w)));
      l.sort((a, b) => (kind === 'year' ? b.k - a.k : o.sort === 'year' && a.y !== b.y ? b.y - a.y : o.sort === 'most' && a.n !== b.n ? b.n - a.n : a.q < b.q ? -1 : a.q > b.q ? 1 : 0));
      this.views.set(key, l);
    }
    return l;
  }
  // One folder: those in it, and how many songs each has all the way down. dev '': the computers themselves
  tree(dev, at) {
    if (!dev) return { rows: [this.me, ...this.lists.keys()].map((d) => ({ dev: d, n: [...this.songs.values()].reduce((n, x) => n + x.copies.filter((c) => c.dev === d).length, 0) })).filter((d) => d.n), songs: 0 };
    at = String(at || '');
    const m = new Map(), lead = at ? `${at}/` : '';
    let songs = 0;
    for (const x of this.songs.values()) for (const c of x.copies) {
      if (c.dev !== dev) continue;
      if (c.f === at) { songs++; continue; }
      if (!c.f.startsWith(lead)) continue;
      const name = c.f.slice(lead.length).split('/')[0];
      m.set(name, (m.get(name) || 0) + 1);
    }
    return { rows: [...m].map(([name, n]) => ({ name, n })).sort((a, b) => (norm(a.name) < norm(b.name) ? -1 : 1)), songs };
  }
  info(id) {
    const x = this.songs.get(id);
    if (!x) throw new Error('That song isn’t in the library any more.');
    const v = this.shared.get(`e:${id}`);
    return { ...this.row(x), was: x.was || null, me: (v && v.me) || [], copies: x.copies, lists: [...this.shared.of('p')].filter(([, p]) => p.ids.includes(id)).map(([k, p]) => ({ id: k, name: p.name })) };
  }
  summary() {
    let length = 0, guess = 0, bad = 0, dups = 0, cover = 0, here = 0, films = 0, watching = 0, shows = 0;
    const who = new Set(), al = new Set();
    for (const x of this.songs.values()) {
      if (x.v) { films++; if (x.ks) shows++; if (x.at > 0 && !x.done) watching++; if (x.z) bad++; if (x.copies.length > 1 && this._twice(x)) dups++; if (this.here(x)) here++; continue; }
      length += x.l || 0; if (x.G) guess++; if (x.z) bad++; if (x.copies.length > 1 && this._twice(x)) dups++; if (!x.c && !x.cv && !x.z) cover++;
      if (x.kw) who.add(x.kw); if (x.al) al.add(x.al); if (this.here(x)) here++;
    }
    const count = (l) => [...l.recs.values()].reduce((n, r) => n + r.length, 0);
    const files = new Map(), seen = new Map(); for (const r of this.own.values()) { const m = r.v ? seen : files; m.set(r.r, (m.get(r.r) || 0) + 1); }
    return {
      rev: this.rev, all: this.songs.size, songs: this.songs.size - films, films, shows, watching, artists: who.size, albums: al.size, length, here, fix: { guess, bad, dups, cover },
      folders: this.folders.map((f) => ({ id: f.id, path: f.path, skip: f.skip, off: !!f.off, watched: this.watch.ok(f.id), n: files.get(f.id) || 0, v: seen.get(f.id) || 0 })), scan: this.scanState(),
      devices: [...this.lists].map(([id, l]) => ({ id, name: l.name, n: count(l), on: this.online.has(id), syncing: this.syncing.has(id) })),
      lists: [...this.shared.of('p')].map(([id, p]) => ({ id, name: p.name, n: p.ids.length, at: p.at })).sort((a, b) => (norm(a.name) < norm(b.name) ? -1 : 1)),
      online: this.net.state(),
    };
  }

  // ---- playlists ----

  _list(id) { const p = this.shared.get(`p:${id}`); if (!p) throw new Error('That playlist isn’t there any more.'); return p; }
  listNew(name, ids = []) { const id = crypto.randomBytes(6).toString('hex'); this.shared.set(`p:${id}`, { name: str(name, 100) || 'New playlist', ids: [...new Set(ids)], at: Date.now() }); return id; }
  listName(id, name) { this.shared.set(`p:${id}`, { ...this._list(id), name: str(name, 100) || this._list(id).name }); }
  // The songs a person likes: a playlist as the others, with a name of its own in the page, the same on every computer.
  fav(ids, on) {
    ids = (Array.isArray(ids) ? ids : []).filter((x) => HEX20.test(x)); if (!ids.length) return;
    const was = this.shared.get(`p:${FAV}`) || { name: 'Favorites', ids: [], at: Date.now() }, off = new Set(ids), rest = was.ids.filter((x) => !off.has(x));
    this.shared.set(`p:${FAV}`, { ...was, ids: on ? [...ids, ...rest].slice(0, MAX_LIST) : rest }); // the last one first
  }
  _liked() { const p = this.shared.get(`p:${FAV}`); if (this.liked === undefined || this.likedOf !== p) { this.likedOf = p; this.liked = new Set(p ? p.ids : []); } return this.liked; }
  listDelete(id) { this._list(id); this.shared.set(`p:${id}`, null); }
  listAdd(id, ids) {
    const p = this._list(id), had = new Set(p.ids), more = ids.filter((x) => !had.has(x));
    if (p.ids.length + more.length > MAX_LIST) throw new Error(`A playlist holds ${MAX_LIST.toLocaleString('en')} songs at most.`);
    if (more.length) this.shared.set(`p:${id}`, { ...p, ids: [...p.ids, ...more] });
    return { added: more.length, already: ids.length - more.length };
  }
  listSet(id, ids) { this.shared.set(`p:${id}`, { ...this._list(id), ids }); }
  listRemove(id, ids) { const off = new Set(ids), p = this._list(id); this.shared.set(`p:${id}`, { ...p, ids: p.ids.filter((x) => !off.has(x)) }); }
  listMove(id, song, to) { const p = this._list(id), ids = p.ids.filter((x) => x !== song); ids.splice(Math.max(0, Number(to) || 0), 0, song); if (p.ids.includes(song)) this.listSet(id, ids); }

  // ---- details ----

  // By a person: kept in the library, never in the files. '' takes the file's own back.
  edit(ids, patch) {
    for (const id of ids.slice(0, MAX_LIST)) {
      if (!HEX20.test(id)) continue;
      const v = { ...(this.shared.get(`e:${id}`) || {}) }, me = new Set(v.me || []);
      for (const k of FIELDS) {
        if (patch[k] === undefined) continue;
        const x = ['y', 'n', 'd', 'sn', 'en'].includes(k) ? int(patch[k], 9999) : str(patch[k], 300);
        if (x) { v[k] = x; me.add(k); } else { delete v[k]; me.delete(k); }
      }
      v.me = [...me];
      this.shared.set(`e:${id}`, v);
    }
  }
  // Found online: never over what a person wrote.
  found(id, patch) {
    const v = { ...(this.shared.get(`e:${id}`) || {}) }, me = v.me || [];
    for (const [k, x] of Object.entries(patch)) if (x && !me.includes(k)) v[k] = x;
    this.shared.set(`e:${id}`, v);
  }
  // Back to what the files say, but for what a person wrote.
  undoFound(ids) {
    let n = 0;
    for (const [id, v] of [...this.shared.of('e')]) {
      if (ids && !ids.includes(id)) continue;
      const o = { me: v.me || [] };
      for (const k of o.me) o[k] = v[k];
      if (Object.keys(v).some((k) => k !== 'me' && !o.me.includes(k))) { this.shared.set(`e:${id}`, o.me.length ? o : null); n++; }
    }
    return n;
  }

  // ---- the files ----

  // This computer's file of a song: → {path, size, x} | null
  file(id) {
    const off = new Set(this.folders.filter((f) => f.off).map((f) => f.id));
    for (const r of this.own.values()) if (r.id === id && !off.has(r.r)) return { path: r.p, size: r.s, x: path.extname(r.p).slice(1).toLowerCase() };
    return null;
  }
  where(id) { const x = this.songs.get(id); return x ? { devs: x.copies.map((c) => c.dev).filter((d) => this.online.has(d)), x: x.copies[0].x, cv: x.cv || '', t: x.t, a: x.a || '', b: x.b || '', l: x.l || 0, c: x.c || 0, v: x.v || 0, at: x.done ? 0 : x.at || 0, sh: x.sh || '', sn: x.sn || 0, en: x.en || 0 } : null; }
  sounds(ids) { return ids.filter((i) => { const x = this.songs.get(i); return x && !x.v; }); }
  // How far a film was watched, on every computer. Near its end it's seen; a glance doesn't count.
  watched(id, at, len) {
    if (!HEX20.test(id) || !(len > 0)) return;
    const done = at > len - Math.min(180, len * 0.08), was = this.shared.get(`w:${id}`);
    if (!done && at < Math.min(60, len * 0.05) && !was) return;
    if (was && !!was.done === done && Math.abs(was.at - at) < 5) return;
    this.shared.set(`w:${id}`, { at: Math.max(1, Math.round(at)), len: Math.round(len), done });
  }
  seen(id, yes) { const x = this.songs.get(id); if (x) this.shared.set(`w:${id}`, yes ? { at: x.l || 1, len: x.l || 1, done: true } : null); }
  // A song's picture from its file here, or one lying in its folder.
  async cover(id) {
    const f = this.file(id);
    if (!f) return null;
    if (FILM.has(`.${f.x}`)) return this._shot(id, f);
    const p = await Tags.picture(f.path).catch(() => null);
    if (p) return p;
    const dir = path.dirname(f.path);
    let names = [];
    try { names = await fs.promises.readdir(dir); } catch (_) { return null; }
    const pics = names.filter((n) => /\.(jpe?g|png|webp)$/i.test(n) && !n.startsWith('.'));
    const name = IMAGES.map((k) => pics.find((n) => plain(n) === k)).find(Boolean) || pics.find((n) => /^albumart.*large/i.test(n)) || (pics.length === 1 && this._oneAlbum(dir) ? pics[0] : '');
    if (!name) return null;
    const st = await fs.promises.stat(path.join(dir, name));
    if (st.size > 12e6) return null;
    const data = await fs.promises.readFile(path.join(dir, name)), type = Tags.kind(data);
    return type ? { type, data } : null;
  }
  // A film's: one lying beside it with its name, or a moment of it, kept.
  async _shot(id, f) {
    const kept = path.join(this.dir, 'covers', `v-${id}`);
    try { const data = await fs.promises.readFile(kept); return data.length ? { type: Tags.kind(data), data } : null; } catch (_) { /* not yet */ }
    const base = f.path.replace(/\.[^.]+$/, '');
    let data = null;
    for (const x of ['.jpg', '-poster.jpg', '.png', '-thumb.jpg']) { try { const b = await fs.promises.readFile(base + x); if (Tags.kind(b) && b.length < 12e6) { data = b; break; } } catch (_) { /* none */ } }
    if (!data) { const x = this.songs.get(id); data = await (this.shooting = (this.shooting || Promise.resolve()).then(() => Video.thumb(f.path, x && x.l)).catch(() => null)); } // one after the other
    await fs.promises.writeFile(kept, data || '').catch(() => {});
    return data ? { type: Tags.kind(data), data } : null;
  }
  _oneAlbum(dir) { const b = new Set(); for (const r of this.own.values()) if (path.dirname(r.p) === dir) b.add(norm(r.b)); return b.size === 1; }
}

function plain(n) { return norm(n.replace(/\.[^.]+$/, '')).replace(/ /g, ''); }
function inside(dir, p) { const r = path.relative(dir, p); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); }

module.exports = { Library, PARTS, foreign };
