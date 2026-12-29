// Media Library. GPL-3.0, see LICENSE.
// A song's bytes and a picture's, for the player here and for the other computers: from the file, from what was brought
// here, or piece by piece from a computer that has it.
//   new Bytes(ctx, {lib(call, ...args) → Promise, keep, flow, small(picture) → a smaller one})
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pace } = require('./flow.js');

const TYPES = { mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', wma: 'audio/x-ms-wma', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', '3gp': 'video/mp4', webm: 'video/webm' };
const CHUNK = 180000; // in base64 it fits one message
const ID = /^[0-9a-f]{20}$/;
const kind = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.toString('latin1', 0, 4) === 'GIF8' ? 'image/gif' : 'image/webp');

class Bytes {
  constructor(ctx, o) {
    Object.assign(this, { ctx, ...o });
    this.open = new Map(); // key → {fd, size, type, at}
    this.pics = path.join(ctx.dataDir(), 'covers');
    fs.mkdirSync(this.pics, { recursive: true });
    this.slim = new Map(); // pictures made small for the others, the last ones
    this.none = new Map(); this.getting = new Map(); this.busy = 0; this.line = []; this.making = new Map();
    ctx.every(5000, () => this._tidy()); // Windows renames no folder with an open file in it
    ctx.onStop(() => { this.off = true; for (const p of this.open.values()) p.then((f) => f && f.fd.close(), () => {}); for (const m of this.making.values()) if (m.child) m.child.kill(); });
  }
  _tidy() { for (const [k, p] of this.open) p.then((f) => { if (!f || Date.now() - f.used > 10000) { this.open.delete(k); if (f) f.fd.close().catch(() => {}); } }, () => this.open.delete(k)); }

  // The song's file on this computer: what's in its folders, or brought here. conv: as a player that can't read it needs it.
  async file(id, conv) {
    if (!ID.test(id)) return null;
    const f = this.keep.get(id) || await this.lib('file', id);
    return f && (conv || f.x === 'wma') ? this.convert(id, f.path) : f;
  }
  // By ffmpeg, once, into what is thrown away first.
  convert(id, from) {
    const to = path.join(this.keep.dir, '..', 'made'), out = path.join(to, `${id}.m4a`);
    if (this.making.has(id)) return this.making.get(id).done;
    const m = { child: null };
    m.done = (async () => {
      await fs.promises.mkdir(to, { recursive: true });
      const had = await fs.promises.stat(out).catch(() => null);
      if (had) { fs.promises.utimes(out, new Date(), new Date()).catch(() => {}); return { path: out, size: had.size, x: 'm4a' }; }
      const all = await Promise.all((await fs.promises.readdir(to)).map(async (n) => ({ n, st: await fs.promises.stat(path.join(to, n)).catch(() => null) })));
      let sum = 0;
      for (const x of all.filter((y) => y.st).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)) { sum += x.st.size; if (sum > 500e6) await fs.promises.rm(path.join(to, x.n), { force: true }); }
      await new Promise((ok, no) => {
        m.child = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', from, '-vn', '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', `${out}.new`], { windowsHide: true, stdio: 'ignore' });
        m.child.on('error', () => no(new Error('This kind of file needs ffmpeg on the computer that has it.')));
        m.child.on('exit', (c) => (c === 0 ? ok() : no(new Error('This file can’t be played.'))));
      });
      await fs.promises.rename(`${out}.new`, out);
      return { path: out, size: (await fs.promises.stat(out)).size, x: 'm4a' };
    })().finally(() => this.making.delete(id));
    this.making.set(id, m);
    return m.done;
  }
  _open(id, conv) {
    const key = `${id}${conv ? '+' : ''}`;
    let p = this.open.get(key);
    if (!p) {
      p = this.file(id, conv).then(async (f) => { if (!f) return null; const fd = await fs.promises.open(f.path, 'r'); return { fd, size: (await fd.stat()).size, type: TYPES[f.x] || 'audio/mpeg', x: f.x, used: Date.now() }; });
      this.open.set(key, p);
      p.then((f) => { if (!f) this.open.delete(key); }, () => this.open.delete(key));
    }
    return p;
  }
  async piece(id, conv, at, n) {
    const f = await this._open(id, conv);
    if (!f) return null;
    f.used = Date.now();
    const b = Buffer.allocUnsafe(Math.max(0, Math.min(n, f.size - at)));
    const { bytesRead } = b.length ? await f.fd.read(b, 0, b.length, at) : { bytesRead: 0 };
    return { b: b.subarray(0, bytesRead), size: f.size, type: f.type, x: f.x };
  }

  // Another computer asks: {id, conv, at}
  async give(a) {
    const at = Number.isSafeInteger(a.at) && a.at >= 0 ? a.at : 0, n = Number.isSafeInteger(a.most) && a.most > 0 ? Math.min(a.most, CHUNK) : CHUNK, from = performance.now();
    if (a.what === 'cover') {
      const c = await this._slim(a.id);
      return c ? { b: c.data.subarray(at, at + n).toString('base64'), size: c.data.length, type: c.type, w: Math.round(performance.now() - from) } : { none: 1, w: Math.round(performance.now() - from) };
    }
    const r = await this.piece(a.id, a.conv === true, at, n);
    return r ? { b: r.b.toString('base64'), size: r.size, type: r.type, x: r.x, w: Math.round(performance.now() - from) } : { none: 1 };
  }

  // A picture for another computer: lists show it small, so it goes small.
  async _slim(id) {
    if (!ID.test(id)) return null;
    const had = this.slim.get(id);
    if (had) return had;
    const c = await this._mine(id);
    if (!c) return null;
    const s = c.data.length > 30000 && this.small ? this.small(c) || c : c;
    if (this.slim.size > 60) this.slim.delete(this.slim.keys().next().value);
    this.slim.set(id, s);
    return s;
  }

  // ---- for this computer's pages: td-stream://mesh-library/… ----

  async stream(what) {
    const m = /^(song|cover)\/([0-9a-f]{20})(\?conv)?/.exec(what);
    if (!m) return null;
    if (m[1] === 'cover') { const c = await this.cover(m[2]); return c && { size: c.data.length, type: c.type, read: (at, n) => c.data.subarray(at, at + n) }; }
    const [, , id, conv] = m, here = await this.piece(id, !!conv, 0, 0);
    if (here) return { size: here.size, type: here.type, read: async (at, n) => (await this.piece(id, !!conv, at, n)).b };
    return this._far(id, !!conv);
  }
  async _far(id, conv) {
    const w = await this.lib('where', id);
    let devs = w ? w.devs.filter((d) => d !== this.ctx.system.id()) : [], size = 0, type = '';
    if (!devs.length) return null;
    const ask = async (at) => {
      for (let e = null; ;) {
        if (!devs.length) throw e || new Error('No computer that has it is connected.');
        try {
          const r = await this.flow.get(devs[0], 'read', { id, conv, at }, { prio: 0, ms: conv ? 120000 : 20000 });
          if (!r || r.none) throw new Error('It isn’t there any more.');
          if (size && r.size !== size) throw new Error('It changed.');
          size = r.size; type = r.type;
          const b = Buffer.from(String(r.b), 'base64');
          if (!b.length) throw new Error('Nothing came.');
          return { at, b };
        } catch (x) { e = x; devs = devs.slice(1); } // the next computer that has it
      }
    };
    let have = await ask(0), next = null; // the piece there is, and the one after it, on its way
    if (!Object.values(TYPES).includes(type) || !(size > 0)) return null;
    // A player takes all it's given, at once: no faster than it plays, and a little ahead.
    const real = w.l > 0 ? size / w.l : 40000, wait = pace(Math.max(16000, real * (w.v ? 1.6 : 2.5)), real * 12 + 200000);
    const inside = (p, at) => p && at >= p.at && at < p.at + p.b.length;
    return {
      size, type, read: async (at, n) => {
        if (!inside(have, at)) {
          if (next && next.at === at) have = await next.p; else have = await ask(at);
          next = null;
        }
        const b = have.b.subarray(at - have.at, at - have.at + n), end = have.at + have.b.length;
        await wait(b.length);
        if (!next && end < size && at + b.length >= end) { next = { at: end, p: ask(end) }; next.p.catch(() => { next = null; }); }
        return b;
      },
    };
  }

  // ---- pictures ----

  async _kept(name) { try { const data = await fs.promises.readFile(path.join(this.pics, name)); return data.length ? { type: kind(data), data } : null; } catch (_) { return null; } }
  _keep(name, c) { fs.promises.writeFile(path.join(this.pics, name), c.data).catch(() => {}); } // not kept: asked for again, then
  // From this computer alone: the file's own, or one found online and kept.
  async _mine(id) {
    if (!ID.test(id)) return null;
    const c = await this.lib('cover', id);
    if (c) return { type: c.type, data: Buffer.from(c.data) };
    const w = await this.lib('where', id);
    if (!w || !w.cv) return null;
    const had = await this._kept(`mb-${w.cv}`);
    if (had) return had;
    const r = await this.lib('net.art', w.cv);
    if (!r) return null;
    const x = { type: r.type, data: Buffer.from(r.data) };
    this._keep(`mb-${w.cv}`, x);
    return x;
  }
  async cover(id) {
    if (Date.now() - (this.none.get(id) || 0) < 10 * 60000) return null;
    if (this.getting.has(id)) return this.getting.get(id);
    const p = (async () => {
      const had = await this._kept(id);
      if (had) return had;
      if (this.busy >= 4) await new Promise((r) => this.line.push(r));
      this.busy++;
      try {
        let c = await this._mine(id);
        const w = c ? null : await this.lib('where', id);
        for (const dev of w && (w.c || w.cv) ? w.devs : []) {
          const bits = [];
          try { for (let at = 0, size = 1; at < size;) { const r = await this.flow.get(dev, 'read', { what: 'cover', id, at }, { prio: 1, ms: 40000 }); if (!r || r.none || !(r.size <= 12e6)) break; size = r.size; const b = Buffer.from(String(r.b), 'base64'); if (!b.length) break; bits.push(b); at += b.length; } } catch (_) { continue; }
          if (bits.length) { c = { data: Buffer.concat(bits) }; c.type = kind(c.data); this._keep(id, c); break; }
        }
        if (!c) this.none.set(id, Date.now());
        return c;
      } finally { this.busy--; const n = this.line.shift(); if (n) n(); }
    })().finally(() => this.getting.delete(id));
    this.getting.set(id, p);
    return p;
  }
}

module.exports = { Bytes, TYPES };
