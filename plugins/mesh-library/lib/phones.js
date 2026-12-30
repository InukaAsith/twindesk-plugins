// Media Library. GPL-3.0, see LICENSE.
// The library for a phone (the plugin's page there, phone/, or a Library page of the app itself): it has no files or lists of its own here, so the computer it
// is connected to answers for the whole mesh: what there is, what plays where, and what to play.
// It can play here too (an app from 3.5.1-library4 on): its own queue, the songs' bytes from this computer piece by piece.
// Then it is one more player for this computer's page, controlled with the computers' own words: ctl, queue, all.
//   new Phones(ctx, {lib, ctl, queue, all, move, cover, bytes, fresh, wentTo, state() → {me, moved, players, summary}}) ·
//   tell(): something changed · players(): the phones that play · has(dev)
// Its questions, op 'page' {op, …}, only from a phone:
//   state {} → as below, and it is told of changes for a minute    lib {call, args}   play {dev, q, from, pos, mix}
//   add {dev, q | ids, next}    ctl {dev, …}    queue {dev, at}    move {from, to}    pic {id, big} → {b, type}
//   ids {q, from, pos, mix} → what play would play    all {dev} → a whole queue    read {id, conv, at, most} → {b, size, type}
//   film {id, can, raw} → what it is, and how to play it    conv {do: open | read | close, …}    sub {from, id, k} → text
//   watched {id, at, len}: how far it was watched there
//   now {id, playing, …}: what it plays itself, as lib/player.js says it    went {from, to}: it moved what plays; itself is 'phone'
// It hears 'players' {me, moved, players, sum}: sum, the library in numbers, only when it changed.
'use strict';

const PHONE = new Set(['android', 'ios']);
const isPhone = (d) => !!d && PHONE.has(d.os);
const CALLS = new Set(['list', 'rows', 'groups', 'letters', 'home', 'fav', 'tree', 'info', 'listNew', 'listAdd', 'listRemove']);
const PAGE = new Set(['lib', 'play', 'add', 'ctl', 'queue', 'move', 'pic']); // what the plugin's own page on a phone may ask (phone/index.html)
const WATCH_MS = 70000; // it asks again each minute while its page or its controls are shown
const TELL_MS = 300;
const PIECE = 180000; // in base64 it fits one message
const obj = (a) => (a && typeof a === 'object' && !Array.isArray(a) ? a : {});

class Phones {
  constructor(ctx, o) {
    Object.assign(this, { ctx, ...o });
    this.eyes = new Map(); // phone → {until, sum}
    this.soon = null; this.last = 0;
    this.own = new Map(); // phone → what plays on it
    this.open = new Map(); // phone, song → {p, used}: its bytes, while they're asked for
    ctx.every(10000, () => { for (const [k, x] of this.open) if (Date.now() - x.used > 60000) this.open.delete(k); });
    ctx.peer.on('page', (a, from) => {
      if (!isPhone(ctx.peer.devices().find((d) => d.id === from))) throw new Error('unknown');
      return this.page(obj(a), from);
    });
    if (ctx.phonePage) { // it may be used there: TwinDesk has seen to that
      ctx.phonePage.handle('page', (a, from) => { a = obj(a); if (!PAGE.has(a.op)) throw new Error('unknown'); return this.page(a, from); });
      ctx.phonePage.state((from) => (this.off ? null : this.view(null, from)));
    }
    ctx.onStop(() => { this.off = true; this.eyes.clear(); this.own.clear(); this.open.clear(); });
  }
  sum() {
    const s = this.state().summary; if (!s) return null;
    return { rev: s.rev, songs: s.songs, films: s.films, shows: s.shows, watching: s.watching, artists: s.artists, albums: s.albums, scan: !!s.scan, lists: s.lists.slice(0, 500), devs: s.devices.map(({ id, name, n, on }) => ({ id, name, n, on })) };
  }
  phones() { return this.ctx.peer.devices().filter((d) => d.has && isPhone(d)); }
  has(dev) { return this.own.has(dev) && this.phones().some((d) => d.id === dev); }
  players() {
    return this.phones().filter((d) => this.own.has(d.id)).map((d) => { const o = this.own.get(d.id); return { ...o.s, dev: d.id, name: d.name || this.ctx.deviceName(d.id), phone: 1, pos: o.s.playing && !o.s.wait ? Math.min(o.s.len || 1e9, o.s.pos + (Date.now() - o.at) / 1000) : o.s.pos }; });
  }
  now(a, from) {
    const n = (x, hi) => Math.min(hi, Math.max(0, Number(x) || 0)), r = a.row && typeof a.row === 'object' ? a.row : null, t = (x) => String(x || '').slice(0, 300);
    this.own.set(from, { at: Date.now(), s: { id: t(a.id), playing: a.playing === true, wait: a.wait === true, film: false, pos: n(a.pos, 1e6), len: n(a.len, 1e6), vol: n(a.vol, 100), mix: a.mix === true, rep: ['all', 'one'].includes(a.rep) ? a.rep : 'off', i: n(a.i, 5000) | 0, n: n(a.n, 5000) | 0, note: t(a.note), q: n(a.q, 1e9), row: r && { i: t(r.i), t: t(r.t), a: t(r.a), b: t(r.b), l: n(r.l, 1e6), c: r.c ? 1 : 0 } } });
    this.ctx.refresh(); this.tell();
    return null;
  }
  // A song's bytes, as the computer it's on gives them; one question at a time from each phone.
  async read(a, from) {
    const id = String(a.id), k = `${from} ${id} ${a.conv === true}`, at = Number.isSafeInteger(a.at) && a.at >= 0 ? a.at : 0, most = Number.isSafeInteger(a.most) && a.most > 0 ? Math.min(a.most, PIECE) : PIECE;
    let x = this.open.get(k);
    if (!x) { x = { p: this.bytes(`song/${id}${a.conv === true ? '?conv' : ''}`), used: 0, last: Promise.resolve() }; this.open.set(k, x); if (this.open.size > 12) this.open.delete(this.open.keys().next().value); }
    x.used = Date.now();
    const mine = x.last.then(async () => {
      const s = await x.p;
      if (!s) throw new Error('No computer that has it is connected.');
      if (at >= s.size) return { size: s.size, type: s.type, b: '' };
      return { size: s.size, type: s.type, b: Buffer.from(await s.read(at, most)).toString('base64') };
    });
    x.last = mine.catch(() => {});
    try { return await mine; } catch (e) { if (this.open.get(k) === x) this.open.delete(k); throw e; }
  }
  view(eye, phone) {
    const { me, moved: m, players: l } = this.state(), its = (d) => (d === phone ? 'phone' : d), moved = m && { ...m, from: its(m.from), to: its(m.to) }, players = l.filter((p) => p.dev !== phone), sum = this.sum(), k = JSON.stringify(sum), same = eye && eye.sum === k;
    if (eye) eye.sum = k;
    return { me, moved, players, ...(same ? {} : { sum }) };
  }
  tell() {
    const page = this.ctx.phonePage;
    if (this.off || this.soon || (!this.eyes.size && !(page && page.open().length))) return;
    this.soon = this.ctx.after(Math.max(0, TELL_MS - (Date.now() - this.last)), () => {
      this.soon = null; this.last = Date.now();
      if (page) page.refresh();
      for (const [d, eye] of this.eyes) { if (eye.until < Date.now()) this.eyes.delete(d); else this.ctx.peer.send(d, 'players', this.view(eye, d)); }
    });
  }
  async page(a, from) {
    switch (a.op) {
      case 'state': { const eye = { until: Date.now() + WATCH_MS, sum: '' }; this.eyes.set(from, eye); return this.view(eye, from); }
      case 'unwatch': this.eyes.delete(from); return null;
      case 'lib': {
        if (!CALLS.has(a.call) || !Array.isArray(a.args)) throw new Error('unknown');
        const r = await this.lib(a.call, ...a.args);
        if (a.call.startsWith('list') && a.call !== 'list') this.fresh();
        return r;
      }
      case 'play': {
        const r = await this.lib('ids', { ...obj(a.q), from: a.from, pos: a.pos, mix: a.mix === true });
        if (!r.ids.length) throw new Error('Nothing that can be played now.');
        await this.ctl(String(a.dev), { do: 'play', ids: r.ids, at: r.at, mix: a.mix === true, order: r.order });
        return { n: r.ids.length };
      }
      case 'add': {
        const ids = Array.isArray(a.ids) ? a.ids : (await this.lib('ids', obj(a.q))).ids;
        await this.ctl(String(a.dev), { do: 'add', ids, next: a.next === true });
        return { n: ids.length };
      }
      case 'ctl': { const { op, dev, ...x } = a; return this.ctl(String(dev), x); }
      case 'ids': return this.lib('ids', { ...obj(a.q), from: a.from, pos: a.pos, mix: a.mix === true });
      case 'all': return this.all(String(a.dev));
      case 'read': return this.read(a, from);
      case 'film': return this.film({ id: String(a.id), can: a.can, audio: a.audio, raw: true });
      case 'conv': {
        const r = await this.conv({ do: a.do, from: a.from, id: a.id, s: a.s, at: a.at, audio: a.audio, can: a.can, again: a.again, small: a.small === true });
        return a.do === 'open' ? r : a.do === 'close' ? null : r ? { b: Buffer.from(r).toString('base64') } : { end: 1 };
      }
      case 'sub': { const t = await this.sub({ from: a.from, id: a.id, k: a.k }); return { z: require('zlib').gzipSync(t).toString('base64') }; }
      case 'watched': return this.lib('watched', String(a.id), a.at, a.len);
      case 'now': return this.now(a, from);
      case 'went': { const id = (d) => (d === 'phone' ? from : String(d)); this.wentTo(id(a.from), id(a.to)); return null; }
      case 'queue': return this.queue({ dev: String(a.dev), at: a.at });
      case 'move': return this.move({ from: String(a.from), to: String(a.to) }).then(() => null);
      case 'pic': {
        const c = await this.cover(String(a.id)); if (!c || !c.data) return { none: 1 };
        const s = this.small(c, a.big ? 480 : 144);
        return { type: s.type, b: Buffer.from(s.data).toString('base64') };
      }
      default: throw new Error('unknown');
    }
  }
  small(c, w) {
    try {
      const i = require('electron').nativeImage.createFromBuffer(Buffer.from(c.data)), z = i.getSize();
      if (!z.width) return c;
      const b = (z.width > w ? i.resize({ width: w, quality: 'good' }) : i).toJPEG(80);
      return b.length && b.length < c.data.length ? { type: 'image/jpeg', data: b } : c;
    } catch (_) { return c; } // no Electron: a test
  }
}

module.exports = { Phones, isPhone };
