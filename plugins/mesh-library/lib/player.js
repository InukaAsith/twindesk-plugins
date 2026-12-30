// Media Library. GPL-3.0, see LICENSE.
// What this computer plays: its queue, where it is in it, and a hidden window that makes the sound, so it goes on whatever
// page is open. It counts as this computer's sound (shareSound): sent wherever that is sent. Another computer controls it with the same words as the page here.
//   new Player(ctx, {rows(ids) → Promise, there(id) → Promise: can its bytes be had, art(id) → Promise {type, data} | null, count(), ahead(ids), changed(),
//     film(id) → Promise {v, at}: is it a film, and how far it was watched; watched(id, at, len)})
// A film gets a window that is seen, a song the hidden one; there is one or the other.
'use strict';

const fs = require('fs');
const path = require('path');
const { Saver } = require('./save.js');

const MAX = 5000;
const ID = /^[0-9a-f]{20}$/;
const IDLE_MS = 5 * 60000;
const ids = (l) => (Array.isArray(l) ? l.filter((x) => typeof x === 'string' && ID.test(x)).slice(0, MAX) : []);
// The queue as it was before it was mixed: order says which of the ids comes first, second…
const unmixed = (l, order) => (Array.isArray(order) && order.length === l.length && new Set(order).size === l.length && order.every((i) => Number.isInteger(i) && i >= 0 && i < l.length) ? order.map((i) => l[i]) : null);
const between = (x, a, b, d) => (Number.isFinite(Number(x)) ? Math.min(b, Math.max(a, Number(x))) : d);

class Player {
  constructor(ctx, o) {
    Object.assign(this, { ctx, ...o });
    this.file = path.join(ctx.dataDir(), 'player.json');
    this.saver = new Saver(this.file, () => JSON.stringify(this.s), (t) => ctx.log(t));
    this.s = { ids: [], i: 0, playing: false, pos: 0, vol: 80, mix: false, rep: 'off', was: null }; // was: the queue before it was mixed
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); Object.assign(this.s, { ids: ids(j.ids), i: between(j.i, 0, MAX, 0) | 0, pos: between(j.pos, 0, 1e6, 0), vol: between(j.vol, 0, 100, 80), mix: j.mix === true, rep: ['off', 'all', 'one'].includes(j.rep) ? j.rep : 'off', was: Array.isArray(j.was) ? ids(j.was) : null }); } catch (_) { /* the first time */ }
    if (this.s.i >= this.s.ids.length) this.s.i = 0;
    this.isFilm = false; this.noted = 0; this.loading = Promise.resolve();
    this.at = Date.now(); this.len = 0; this.row = null; this.win = null; this.seq = 0; this.bad = 0; this.note = ''; this.wait = false;
    this._name();
    ctx.onStop(() => { this.off = true; clearTimeout(this.idle); this.s.pos = this.pos(); this._seen(); this.saver.last(); });
  }
  _save() { this.saver.soon(); }
  _soon() { if (!this.saving && !this.off) this.saving = this.ctx.after(8000, () => { this.saving = null; this._save(); }); }
  get id() { return this.s.ids[this.s.i] || ''; }
  pos() { return this.s.playing && !this.wait ? Math.min(this.len || 1e9, this.s.pos + (Date.now() - this.at) / 1000) : this.s.pos; }
  // For the pages and the other computers.
  state() { return { id: this.id, playing: this.s.playing, wait: this.wait, film: this.isFilm, pos: Math.round(this.pos() * 10) / 10, len: this.len, vol: this.s.vol, mix: this.s.mix, rep: this.s.rep, i: this.s.i, n: this.s.ids.length, row: this.row, note: this.note, q: this.qv || 0 }; }
  _told() { this._soon(); this.changed(); }
  async _name() {
    const id = this.id;
    const [r] = await (id ? this.rows([id]).catch(() => []) : Promise.resolve([]));
    if (this.off || id !== this.id) return;
    this.row = r ? { i: r.i, t: r.t, a: r.a, b: r.b, l: r.l, c: r.c, ...(r.v ? { v: 1, sh: r.sh, sn: r.sn, en: r.en } : {}) } : null;
    if (!this.len && r) this.len = r.l;
    if (this.win) this.win.send({ row: this.row });
    this.changed();
  }

  // How far a film got, for every computer.
  _seen() { if (this.isFilm && this.id && this.len) { this.noted = Date.now(); this.watched(this.id, this.pos(), this.len); } }
  _close() { const w = this.win; this.win = null; if (w) w.close(); }
  _window(film) {
    if (this.win && this.winFilm === film) return this.win;
    this._close(); this.winFilm = film;
    const w = this.win = this.ctx.window.open(film ? { html: 'ui/film.html', width: 960, height: 580, focus: false, shareSound: true } : { html: 'ui/player.html', width: 300, height: 120, focus: false, shareSound: true });
    if (!film) w.hide();
    w.on('message', (m) => { if (this.win === w && m && typeof m === 'object') this._heard(m); });
    w.on('closed', () => { if (this.win === w) { this._seen(); this.win = null; if (film) this.seq++; if (this.s.playing) { this.s.pos = this.pos(); this.s.playing = false; this._told(); } } });
    w.send({ vol: this.s.vol / 100 });
    return w;
  }
  _heard(m) {
    if (m.key) return void this.do({ do: m.key, to: m.to }); // the keyboard's media keys, the system's controls
    if (m.seq !== this.seq) return; // the song before
    if (m.e === 'time') { this.wait = m.wait === true; this.s.pos = between(m.pos, 0, 1e6, 0); this.at = Date.now(); if (m.len > 0 && Math.abs(m.len - this.len) > 0.5) this.len = m.len; if (this.s.pos > 1) { this.bad = 0; this.note = ''; } if (this.isFilm && Date.now() - this.noted > 45000) this._seen(); this._told(); } else if (m.e === 'ended') { if (this.isFilm) { this.s.pos = this.len; this.s.playing = false; this._seen(); this.s.playing = true; } this._next(true); }
    else if (m.e === 'cannot') { this.note = `“${this.row ? this.row.t : 'A film'}”: ${String(m.why || 'it can’t be played').slice(0, 200)}`; this.ctx.log(this.note); this.s.playing = false; this._told(); }
    else if (m.e === 'error') this._failed();
  }
  async _failed() {
    const seq = this.seq, there = await this.there(this.id).catch(() => false);
    if (seq !== this.seq || this.off) return;
    if (there && !this.conv) return this._load(this.s.pos, true); // this player can't read it: made into another kind
    this.note = `“${this.row ? this.row.t : 'A song'}” couldn’t be played: ${there ? 'its file can’t be read' : 'no computer that has it is connected'}.`;
    this.ctx.log(this.note);
    if (++this.bad >= Math.min(5, this.s.ids.length)) { this.s.playing = false; this.bad = 0; return this._told(); }
    this._next(true, true);
  }
  // pos null: from the beginning, a film from where it was left
  _load(pos = null, conv = false) {
    clearTimeout(this.idle);
    if (this.isFilm && !conv) this.isFilm = false;
    this.conv = conv; this.seq++; this.s.pos = pos || 0; this.at = Date.now(); this.wait = true;
    if (!this.id) { this.s.playing = false; return this._told(); }
    if (!conv) { this.len = 0; this.row = null; this._name(); }
    this.loading = this._send(this.seq, this.id, pos, conv).catch((e) => { if (!this.off) this.ctx.log(e.message); });
    this._ahead(); this._told();
  }
  async _send(seq, id, pos, conv) {
    const f = await this.film(id).catch(() => null);
    if (seq !== this.seq || this.off) return;
    this.isFilm = !!(f && f.v); this.noted = Date.now();
    if (this.isFilm) {
      const from = pos === null ? f.at || 0 : pos;
      this.s.pos = from; this.at = Date.now();
      this._window(true).send({ load: id, seq, pos: from, resumed: pos === null && from > 0, play: this.s.playing, row: this.row || { t: f.t, a: f.a, sh: f.sh, sn: f.sn, en: f.en }, more: this.s.i + 1 < this.s.ids.length, vol: this.s.vol / 100 });
      return this._told();
    }
    this._window(false).send({ load: `td-stream://${this.ctx.id}/song/${id}${conv ? '?conv' : ''}`, seq, pos: pos || 0, play: this.s.playing, row: this.row });
    this.art(id).then((c) => { if (c && this.win && !this.isFilm && seq === this.seq) this.win.send({ art: new Uint8Array(c.data), type: c.type, seq }); }, () => {});
  }
  _ahead() { const { ids: l, i, rep } = this.s; const n = this.count(); let next = l.slice(i + 1, i + 1 + n); if (rep === 'all' && next.length < n) next = next.concat(l.slice(0, Math.min(i, n - next.length))); this.ahead(rep === 'one' ? [] : next, this.id); }
  _next(byItself, failed) {
    const { ids: l, rep } = this.s;
    if (byItself && !failed && rep === 'one') return this._load();
    if (this.s.i + 1 < l.length) this.s.i++; else if (rep === 'all' && l.length) this.s.i = 0; else { this.s.playing = false; this.s.pos = 0; this.s.i = byItself ? 0 : this.s.i; this.seq++; if (this.win) { if (this.isFilm) this._close(); else this.win.send({ stop: 1 }); } this.isFilm = false; this.len = 0; this._name(); return this._told(); }
    this._load();
  }
  _halt() { // paused for long: the window goes, the place stays
    clearTimeout(this.idle);
    this.idle = setTimeout(() => { if (!this.s.playing && this.win && !this.isFilm) { const w = this.win; this.win = null; w.close(); } }, IDLE_MS);
    if (this.idle.unref) this.idle.unref();
  }

  // {do: play {ids, at, pos} | toggle | pause | resume | next | prev | seek {to} | vol {to} | mix {on} | rep {how} | go {to} |
  //  add {ids, next | at} | shift {at, id, to} | take {at, id} | clear}
  do(a) {
    a = a && typeof a === 'object' ? a : {};
    const s = this.s, q = () => { this.qv = (this.qv || 0) + 1; };
    if (a.do === 'play') {
      const l = ids(a.ids);
      if (!l.length) throw new Error('There is nothing to play.');
      Object.assign(s, { ids: l, i: between(a.at, 0, l.length - 1, 0) | 0, playing: a.paused !== true }); if (typeof a.mix === 'boolean') s.mix = a.mix; s.was = s.mix ? unmixed(l, a.order) : null;
      this._seen(); this.bad = 0; this.note = ''; q(); this._load(a.pos === undefined ? null : between(a.pos, 0, 1e6, 0));
    } else if (a.do === 'toggle') this.do({ do: s.playing ? 'pause' : 'resume' });
    else if (a.do === 'resume') { if (s.playing || !this.id) return this.state(); s.playing = true; this.note = ''; if (!this.win || !this.seq) this._load(s.pos); else { this.at = Date.now(); this.win.send({ play: 1 }); this._told(); } } else if (a.do === 'pause') { if (!s.playing) return this.state(); s.pos = this.pos(); s.playing = false; if (this.win) this.win.send({ pause: 1 }); this._seen(); this._halt(); this._told(); } else if (a.do === 'next') { this._seen(); this._next(false); }
    else if (a.do === 'prev') { if (this.pos() > 4 || !s.i) this.do({ do: 'seek', to: 0 }); else { this._seen(); s.i--; this._load(); } } else if (a.do === 'seek') { s.pos = between(a.to, 0, this.len || 1e6, 0); this.at = Date.now(); if (this.win && this.seq) this.win.send({ to: s.pos }); this._told(); } else if (a.do === 'vol') { s.vol = Math.round(between(a.to, 0, 100, s.vol)); if (this.win) this.win.send({ vol: s.vol / 100 }); this._told(); } else if (a.do === 'mix') {
      s.mix = a.on === true;
      if (!s.mix && s.was) { const now = this.id; if (s.was.length === s.ids.length && s.was.includes(now)) { s.ids = s.was; s.i = s.was.indexOf(now); q(); this._ahead(); } s.was = null; }
      if (s.mix) { s.was ||= [...s.ids]; const now = this.id, rest = s.ids.slice(s.i + 1); for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; } s.ids = [...s.ids.slice(0, s.i), ...(now ? [now] : []), ...rest]; q(); this._ahead(); }
      this._told();
    } else if (a.do === 'rep') { if (['off', 'all', 'one'].includes(a.how)) s.rep = a.how; this._ahead(); this._told(); } else if (a.do === 'go') { if (!(a.to >= 0 && a.to < s.ids.length)) return this.state(); this._seen(); s.i = a.to | 0; s.playing = true; this._load(); } else if (a.do === 'add') {
      const l = ids(a.ids), empty = !s.ids.length;
      if (s.ids.length + l.length > MAX) throw new Error(`The queue holds ${MAX.toLocaleString('en')} songs at most.`);
      const to = a.next ? s.i + 1 : Number.isInteger(a.at) ? between(a.at, empty ? 0 : s.i + 1, s.ids.length, s.ids.length) : s.ids.length; // never before what plays
      s.ids.splice(to, 0, ...l); if (s.was) s.was.splice(a.next ? s.was.indexOf(this.id) + 1 : s.was.length, 0, ...l); q(); if (empty && l.length) this._name(); this._ahead(); this._told();
    } else if (a.do === 'shift') { // to: the place it has then
      const at = a.at | 0, to = between(a.to, 0, s.ids.length - 1, at) | 0; if (a.id !== s.ids[at] || at === to) return this.state();
      const [x] = s.ids.splice(at, 1); s.ids.splice(to, 0, x);
      if (at === s.i) s.i = to; else if (at < s.i && to >= s.i) s.i--; else if (at > s.i && to <= s.i) s.i++;
      q(); this._ahead(); this._told();
    } else if (a.do === 'take') { const at = a.at | 0; if (a.id !== s.ids[at] || at === s.i) return this.state(); s.ids.splice(at, 1); if (s.was && s.was.includes(a.id)) s.was.splice(s.was.indexOf(a.id), 1); if (at < s.i) s.i--; q(); this._ahead(); this._told(); } else if (a.do === 'clear') { s.was = null; s.ids = this.id && s.playing ? [this.id] : []; s.i = 0; if (!s.ids.length) { s.pos = 0; this.len = 0; this.seq++; if (this.win) { if (this.isFilm) this._close(); else this.win.send({ stop: 1 }); } this._name(); } q(); this._ahead(); this._told(); } else throw new Error('unknown');
    return this.state();
  }
  // The same, once the window was told.
  async run(a) { this.do(a); await this.loading; return this.state(); }
  queue(at, n) { return { at, total: this.s.ids.length, i: this.s.i, ids: this.s.ids.slice(at, at + n) }; }
  all() { return { ids: this.s.ids, at: this.s.i, pos: this.pos(), playing: this.s.playing, mix: this.s.mix, ...(this.s.mix && this.s.was ? { order: orderOf(this.s.ids, this.s.was) } : {}) }; }
}
function orderOf(l, was) { // the same said with numbers: a queue is long
  const at = new Map(); l.forEach((x, i) => { if (at.has(x)) at.get(x).push(i); else at.set(x, [i]); });
  return was.map((x) => (at.get(x) || []).shift() ?? -1);
}

module.exports = { Player };
