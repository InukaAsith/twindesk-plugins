// Media Library. GPL-3.0, see LICENSE.
// Songs brought here from the other computers: the ones the person downloaded, kept until taken off; and the next ones to
// play, fetched a little before and thrown away when room is needed. One at a time, piece by piece through flow.js, and the
// next ones to play slowly: there is time, and the line is everybody's.
//   new Keep(ctx, {flow, where(id) → Promise {devs, x}, whole(id, file, x) → Promise: is it that song, all of it, limit(), changed()})
'use strict';

const fs = require('fs');
const path = require('path');
const { pace } = require('./flow.js');
const { Saver } = require('./save.js');

const AHEAD_MAX = 600e6;
const AHEAD_RATE = 350000; // bytes a second for the next ones to play
const AHEAD_AFTER = 6000; // ms: the one that plays first
const ID = /^[0-9a-f]{20}$/, EXT = /^[a-z0-9]{2,5}$/;

class Keep {
  constructor(ctx, o) {
    Object.assign(this, { ctx, ...o });
    this.dir = path.join(ctx.dataDir(), 'songs');
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(ctx.dataDir(), 'songs.json');
    this.saver = new Saver(this.file, () => JSON.stringify({ songs: Object.fromEntries(this.all), queue: this.queue }), (t) => ctx.log(t));
    this.all = new Map(); // id → {x, s, keep, at}
    let j = {};
    try { j = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { /* none yet */ }
    const there = new Set(fs.readdirSync(this.dir));
    for (const [id, e] of Object.entries(j.songs || {})) if (ID.test(id) && e && EXT.test(e.x) && there.has(`${id}.${e.x}`)) this.all.set(id, e);
    for (const n of there) if (!this.all.has(n.split('.')[0])) fs.rmSync(path.join(this.dir, n), { force: true });
    this.queue = (Array.isArray(j.queue) ? j.queue : []).filter((x) => ID.test(x)); // to keep
    this.ahead = []; // to have ready
    this.now = null; // {id, dev, got, size, done, fail}
    this.failed = new Map(); // id → when
    ctx.onStop(() => { this.off = true; clearTimeout(this.soon); this.saver.last(); });
  }

  _save() { this.saver.soon(); }
  get(id) { const e = this.all.get(id); return e ? { path: path.join(this.dir, `${id}.${e.x}`), size: e.s, x: e.x } : null; }
  ids() { return [...this.all.keys()]; }
  used(keep) { let n = 0; for (const e of this.all.values()) if (!!e.keep === keep) n += e.s; return n; }
  state() { return { n: [...this.all.values()].filter((e) => e.keep).length, bytes: this.used(true), waiting: this.queue.length, now: this.now && this.queue.includes(this.now.id) ? { id: this.now.id, got: this.now.got, size: this.now.size } : null, note: this.note || '' }; }

  // Room for one more: of those fetched ahead the oldest go first; downloads stop at the person's limit.
  _room(size) {
    if (this.now && this.queue.includes(this.now.id)) { if (this.used(true) + size <= this.limit() * 1e9) return true; this.full = true; return false; }
    const old = [...this.all].filter(([id, e]) => !e.keep && id !== this.playing).sort((a, b) => a[1].at - b[1].at);
    let n = this.used(false) + size;
    while (n > AHEAD_MAX && old.length) { const [id, e] = old.shift(); this._drop(id); n -= e.s; }
    return true;
  }
  _drop(id) { const f = this.get(id); this.all.delete(id); if (f) fs.rm(f.path, { force: true }, () => {}); }

  // To keep. → how many were new
  add(ids) {
    let n = 0; const waiting = new Set(this.queue);
    for (const id of ids) {
      const e = this.all.get(id);
      if (e) { if (!e.keep) { e.keep = 1; n++; } } else if (ID.test(id) && !waiting.has(id)) { this.queue.push(id); waiting.add(id); this.failed.delete(id); n++; }
    }
    this.note = ''; this._save(); this.changed(); this._run();
    return n;
  }
  remove(ids) {
    const off = new Set(ids);
    this.queue = this.queue.filter((x) => !off.has(x));
    for (const id of off) if (id !== this.playing) this._drop(id); else if (this.all.has(id)) this.all.get(id).keep = 0;
    if (this.now && off.has(this.now.id)) this.now.stop = true;
    this._save(); this.changed();
  }
  cancel() { const n = this.now; const mine = n && this.queue.includes(n.id); this.queue = []; if (mine) n.stop = true; this._save(); this.changed(); }
  ready(ids) {
    this.ahead = ids.filter((x) => !this.all.has(x));
    if (this.now && !this.queue.includes(this.now.id) && !this.ahead.includes(this.now.id)) this.now.stop = true; // not next any more
    clearTimeout(this.soon); this.soon = setTimeout(() => this._run(), AHEAD_AFTER); if (this.soon.unref) this.soon.unref();
  }

  // One, from that computer, into a file of its own until it's whole.
  async _fetch(id, dev) {
    const n = this.now = { id, dev, got: 0, size: 0, stop: false }, kept = () => this.queue.includes(id), tmp = path.join(this.dir, `${id}.part`);
    const slow = pace(AHEAD_RATE);
    let fd = null, x = '', told = 0;
    try {
      for (;;) {
        const r = await this.flow.get(dev, 'read', { id, at: n.got }, { prio: 2, ms: 60000 });
        if (n.stop || this.off) throw new Error('cancelled');
        if (!r || r.none || !(r.size > 0) || r.size > 60e9 || (n.size && r.size !== n.size) || !EXT.test(r.x || '')) throw new Error('it isn’t there any more');
        if (!fd) { n.size = r.size; x = r.x; if (!this._room(r.size)) throw new Error('full'); fd = await fs.promises.open(tmp, 'w', 0o600); }
        const b = Buffer.from(String(r.b), 'base64');
        if (!b.length || n.got + b.length > n.size) throw new Error('it didn’t arrive whole');
        await fd.write(b); n.got += b.length;
        if (Date.now() - told > 500) { told = Date.now(); this.changed(true); }
        if (n.got === n.size) break;
        if (!kept()) await slow(b.length);
      }
      await fd.close(); fd = null;
      if (!(await this.whole(id, tmp, x))) throw new Error('it didn’t arrive whole');
      if (n.stop || this.off) throw new Error('cancelled');
      await fs.promises.rename(tmp, path.join(this.dir, `${id}.${x}`));
      this.all.set(id, { x, s: n.size, keep: kept() ? 1 : 0, at: Date.now() });
    } finally { if (fd) await fd.close().catch(() => {}); await fs.promises.rm(tmp, { force: true }).catch(() => {}); }
  }
  async _run() {
    if (this.running || this.off) return;
    this.running = true;
    try {
      for (;;) {
        const old = Date.now() - 10 * 60000, may = (x) => !((this.failed.get(x) || 0) > old);
        const id = this.ahead.find(may) || this.queue.find(may);
        if (!id || this.off) break;
        if (this.all.has(id)) { this._done(id); continue; }
        const w = await this.where(id).catch(() => null), dev = w && w.devs[0];
        if (this.off) break;
        if (!dev) { this.failed.set(id, w && w.here ? Infinity : Date.now()); if (w && w.here) this._done(id); continue; }
        try {
          await this._fetch(id, dev);
          this._done(id);
        } catch (e) {
          if (this.off) break;
          if (this.full) { this.full = false; this.note = 'The downloads reached their limit. Raise it, or take some off.'; this.queue = []; } else if (e.message !== 'cancelled') { this.failed.set(id, Date.now()); this.ctx.log(`Couldn't bring a song: ${e.message}`); }
        } finally { this.now = null; }
        this.changed();
      }
    } finally { this.running = false; if (!this.off) { this._save(); this.changed(); } }
  }
  _done(id) { this.ahead = this.ahead.filter((x) => x !== id); if (this.queue.includes(id)) { this.queue = this.queue.filter((x) => x !== id); const e = this.all.get(id); if (e) e.keep = 1; } this._save(); }
  // A computer came back: what failed is tried again.
  again() { for (const [k, t] of this.failed) if (t !== Infinity) this.failed.delete(k); this._run(); }
}

module.exports = { Keep };
