// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Notchie while it is closed, without a page: TwinDesk 4 draws it from what is said here (ctx.window.draws), so no web view runs for
// it. At rest, put away, as the bar at the edge, as the small card (lib/card.js) and with news (lib/pops.js), with the same face (ui/face.js), springs and
// sizes (lib/closed.js), and the menu (lib/menu.js). What is typed in is the page's (ui/notch.js): it is fetched as it is asked for, and
// takes over once it is there.
//   const i = new Island({ shape(r, to), away(on), told(list), fetch(), give(), unplay(), play(), glance(), look(), send(t, o), move(m), cursor() });
//   i.open(window, { w, h }); i.close(); i.hear(what the page is told too); i.on(pointer event)
'use strict';

const { Face, Springs, MOVES, TWICE, COAT, kindOf, fitted, worn, parts, target, draw, picture: still } = require('../ui/face.js');
const Icons = require('../ui/icons.js');
const { tree, items } = require('./svg.js');
const C = require('./closed.js');
const Card = require('./card.js');
const Pops = require('./pops.js');
const { Menu } = require('./menu.js');
const { Stuff } = require('./stuff.js');
const { sign, hsl } = require('./signs.js');

const MOTION = { bouncy: [300, 22], smooth: [230, 29], quick: [720, 50], none: [0, 0] };
const WAVES = [[5, 13, 7, 11], [11, 6, 14, 5]];
const SOON = 2200; // a notification shows this long when more are waiting
const SLIP_MS = 1000, RIGHT_MS = 420, OLD_MS = 10000;
const HOURS = { 24: { hourCycle: 'h23' }, 12: { hour12: true } };
const ease = (x) => x * x * (3 - 2 * x);
const now = () => performance.now();

// ---- the face, drawn without a page ----
class Drawn extends Face {
  constructor(redraw) {
    const on = new Set();
    super({ classList: { add: (c) => { on.add(c); if (c === 'asleep') this.zz = now(); }, remove: (c) => on.delete(c), toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) } });
    Object.assign(this, { redraw, pale: false, fg: '#ffffff', zz: 0, reel: null, reels: 0, tree: null });
  }
  _made(svg) {
    this.tree = tree(svg); this.at = {}; this.was = {}; this.drawn = {}; this.reel = null;
    const walk = (n) => { const p = n.a['data-p']; if (p) this.at[p] = { setAttribute(k, v) { n.a[k] = String(v); }, set innerHTML(x) { n.in = tree(x).in; } }; if (n.a.class === 'zz') this.z = n; n.in.forEach(walk); };
    walk(this.tree);
  }
  _css() {
    const K = kindOf(this.kind), ink = K.bare ? this.fg : '#1b1c26', accent = this.o.accent || '#7cc4ff', coat = this.pale ? ['#eef0fb', '#cfd5ee', '#8f99c6'] : COAT;
    const line = (stroke, w, more) => ({ stroke, 'stroke-width': w, 'stroke-linecap': 'round', ...more }), none = { fill: 'none' };
    const of = {
      skin: { fill: { round: [0.36, 0.2, 0.95], stops: [[0, coat[0]], [0.52, coat[1]], [1, coat[2]]] } }, hair: { fill: '#dfe3f3' }, ball: line(ink, 0.9, { fill: ink }), shine: { fill: K.bare ? 'none' : '#ffffff' }, heart: { fill: '#ff4f79' },
      flush: { fill: '#ff3b3b' }, vein: line('#ff4545', 1.1, none), paw: { fill: '#ffffff', stroke: '#c9cfe6', 'stroke-width': 0.6 }, pad: { fill: '#ff9db3' }, line: line(ink, 1.05), 'line thin': line('#8d95b8', 0.8, none), blush: { fill: '#ff8fab' }, tongue: { fill: '#ff8fa3' },
      tear: { fill: '#5bb8ff' }, band: { ...none, stroke: accent, 'stroke-width': 2.2, 'stroke-linecap': 'butt' }, cup: { fill: accent }, zap: line('#ffd84a', 1.6, none), zz: line(this.fg, 1.3, none),
    };
    return (c) => of[c];
  }
  _draw(v) { super._draw(v); this.redraw(); }
  // z, z: twice, as it falls asleep.
  _zz() {
    if (!this.z) return;
    [[49, 15.8, 0], [53.5, 9.5, 700]].forEach(([x, y, late], i) => {
      const t = this.zz ? (now() - this.zz - late) / 2400 : -1, k = t % 1, on = t >= 0 && t < 2, go = 1 - (1 - k) ** 2;
      Object.assign(this.z.in[i].a, { opacity: on ? (k < 0.35 ? k / 0.35 : (1 - k) / 0.65) * 0.95 : 0, transform: on ? `translate(${x - 5 + 10 * go} ${y + 6 - 15 * go}) scale(${0.4 + 0.7 * go}) translate(${-x} ${-y})` : '' });
    });
  }
  async rest() { await super.rest(); if (!this.awake && this.seen && !this.idle) this.springs.wave('zz', 5600, () => {}); } // (drawn till the last z is gone)
  _up() { super._up(); this.zz = 0; }
  _live() { super._live(); if (this.reel) { this.reel = null; this.redraw(); } }
  // A round of the dance, every picture of it at once: the window turns them by itself.
  _strip(way) {
    const per = 12, n = TWICE.has(way) ? per * 2 : per, low = this.small, key = JSON.stringify([this.kind, low, this.hp, this.pale, this.o.accent, this.o.wear]);
    if (this.drawn.key !== key) this.drawn = { key };
    if (!this.drawn[way]) {
      const css = this._css(), to = { ...target(this.kind, 'groove'), hp: this.hp };
      this._zz();
      this.drawn[way] = Array.from({ length: n }, (_, i) => {
        const v = { ...to };
        MOVES[way](v, (i / per) * Math.PI * 2, 1);
        if (low) { v.dy = v.dy * 0.5 + 2.6; v.ear = 0.9; }
        for (const [p, k, x] of parts(kindOf(this.kind), fitted(v, this.o.wear))) if (this.at[p]) this.at[p].setAttribute(k, x);
        return items(this.tree, css);
      });
      this.was = {}; super._draw(this.springs.v); // as it stands
    }
    this.reel = { reel: this.drawn[way], ms: 1000 / per, name: `dance${++this.reels}` };
    this.redraw();
  }
  items() {
    if (!this.tree || this.kind === 'none') return [];
    if (this.reel) return [this.reel];
    this._zz();
    return items(this.tree, this._css());
  }
  stop() { this.springs.hold(true); this.show(false); for (const k of ['always', 'jamming', 'partying', 'turning']) clearTimeout(this[k]); }
}

// An icon of its own (ui/icons.js), in a square of that size.
const icons = new Map();
const icon = (name, x, y, size, colour, filled) => {
  const key = `${name}${filled ? 1 : 0}`;
  if (!icons.has(key)) icons.set(key, tree(Icons[name] || ''));
  return { in: items(icons.get(key), () => ({}), { fill: filled ? colour : 'none', stroke: colour, 'stroke-width': filled ? 1.2 : 2, 'stroke-linecap': 'round' }), at: [size / 24, 0, 0, size / 24, x, y] };
};
// How big a picture is, from its first bytes: a cover that isn't square shows its middle. → [w, h]
function measured(url) {
  try {
    const b = Buffer.from(String(url).slice(url.indexOf(',') + 1, url.indexOf(',') + 200001), 'base64');
    if (b.toString('latin1', 8, 12) === 'WEBP') { const kind = b.toString('latin1', 12, 16); if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]; if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
    if (b[0] === 0x89) return [b.readUInt32BE(16), b.readUInt32BE(20)];
    for (let i = 2; b[0] === 0xff && i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  } catch (_) { /* whatever it is */ }
  return [1, 1];
}
const cover = (name, [w, h], n, round) => { const k = n / Math.min(w, h) || 1; return { in: [{ image: name, box: [(n - w * k) / 2, (n - h * k) / 2, w * k, h * k] }], clip: { box: [0, 0, n, n], round } }; };

class Island {
  constructor(does) {
    Object.assign(this, { does, win: null, L: null, mode: '', music: null, stale: false, focus: null, going: [], unseen: new Map(), titled: false, turn: false, plugged: true, stepped: false, hidden: false, w: 588, h: 436 });
    Object.assign(this, { inside: false, want: '', near: false, tucking: 0, press: false, barAt: 0, barMs: 0, holding: false, cut: null, sent: 0, t: {}, art: '', artSize: [1, 1], grown: null, sizes: {} });
    Object.assign(this, { offer: null, devs: [], came: [], glance: null, count: 0, gp: 'home', row: null, greeting: false, hover: '', hits: [], from: null, wides: new Map(), asks: [], asked: false, way: 0, side: false, scrolled: [0, 0], lastWheel: 0, turned: 0, by: 0 });
    Object.assign(this, { pop: null, waiting: [], hush: false, full: false, sound: null, replied: false, louder: 0, loudAt: 0 });
    Object.assign(this, { words: null, asked2: '', line: '', lineAt: '', past: 0, came2: 1 });
    this.face = new Drawn(() => this.redraw()); this.stuff = new Stuff(this); this.menu = new Menu(this); this.hearts = [];
    this.face.kissed = () => this.heart(true); this.face.petting = () => { if (this.menu.tab === 'notchie') this.heart(false); };
    this.face.knock = () => { if (this.motion()[0]) this.move.wave('knock', 170, (_t, v, k) => { v.press *= 1 + 0.022 * (1 - Math.abs(2 * k - 1)); }); };
    this.move = new Springs({ w: 96, h: 32, r: 16, ax: 0, ay: 0, as: 0.3, fx: 0, fy: 16, fs: 0.6, on: 0, rest: 0, art: 0, face: 0, title: 0, bar: 0, card: 0, pop: 0, tray: 0, press: 1 }, (v) => { this.v = v; this.redraw(); }, (k) => {
      const [s, d] = this.motion(); return !s ? [0, 0] : k === 'h' || k === 'fy' ? [s * 0.86, d * 0.9] : ['on', 'rest', 'art', 'face', 'title', 'bar', 'card', 'pop', 'tray', 'press'].includes(k) ? [520, 46] : [s, d];
    });
    this.v = this.move.v;
    this.move.fine = { w: 0.15, h: 0.15, r: 0.15, ax: 0.1, ay: 0.1, fx: 0.1, fy: 0.1, on: 0.01, rest: 0.01, art: 0.01, face: 0.01, title: 0.01, bar: 0.01, card: 0.01, pop: 0.01, tray: 0.01 };
    this.move.still = () => { if (!this.win || !this.mode) return; if (this.stuff.kind !== 'plain') this.redraw(); if (this.mode === 'rest') this.stuff.want(4000); if (this.grown) return; const r = this.reach(this.mode); if (!this.cut || this.cut.w !== r.w || this.cut.h !== r.h) { this.cut = r; this.does.shape(r); } };
    this.move.hold(true);
  }
  motion() { return MOTION[this.L ? this.L.motion : 'smooth'] || MOTION.smooth; }
  get saving() { return !this.plugged && !!this.L && this.L.saver; }
  get newest() { const { L } = this; return L && (L.pending || L.cardNews) && !L.private && this.unseen.size ? [...this.unseen.values()].pop() : null; }
  get pend() { return !!(this.L && this.L.pending && this.newest); }
  // The small card shows here. Not with what only its page has.
  cards() { return !!this.L && !!this.L.peek && Card.can(this); }
  size(m) { return m === 'tray' ? this.menu.size() : m === 'peek' ? Card.size(this) : m === 'pop' ? Pops.size(this) : C.size(this, m); }
  spots(m, w, h) { return m === 'tray' ? this.menu.spots(w) : m === 'peek' ? Card.spots(this, w) : m === 'pop' ? Pops.spots(this, w) : C.spots(this, m, w, h); }
  reach(m) { return m === 'tray' ? this.menu.reach() : m === 'peek' ? Card.reach(this) : m === 'pop' ? Pops.reach(this) : C.reach(this, m); }
  // How wide a text is: its window knows. Till it has said so, about that.
  wide(text, size, weight, even) {
    if (!text) return 0;
    const key = JSON.stringify([text, size, weight, !!even]), had = this.wides.get(key);
    if (had !== undefined) return had;
    if (this.win && this.win.measure && !this.asks.some((x) => x.key === key)) {
      this.asks.push({ key, text, size, weight, even: !!even });
      if (!this.asked) { this.asked = true; setTimeout(() => this.measure(), 0); }
    }
    return text.length * size * 0.54;
  }
  async measure() {
    const { win } = this;
    while (this.win === win && win && this.asks.length) {
      const l = this.asks.slice(0, 64);
      let w = [];
      try { w = await win.measure(l.map(({ key, ...x }) => x)); } catch (_) { /* about that, then */ }
      if (this.win !== win || w.length !== l.length) break;
      if (this.wides.size > 4000) this.wides.clear();
      l.forEach((x, i) => this.wides.set(x.key, w[i]));
      this.asks = this.asks.filter((x) => !l.includes(x));
    }
    this.asked = false;
    if (this.win === win && (['peek', 'pop', 'tray'].includes(this.mode) || (this.mode === 'rest' && C.lined(this))) && !this.grown && !this.tucking) this.go(this.mode);
  }
  // One timer of each name.
  after(name, ms, fn) { clearTimeout(this.t[name]); this.t[name] = setTimeout(() => { this.t[name] = 0; fn(); }, ms); }
  stop(...names) { for (const n of names) { clearTimeout(this.t[n]); this.t[n] = 0; } }

  // ---- its window comes and goes; what it was told stays ----
  open(win, { w, h }, still) {
    Object.assign(this, { win, w: w / this.L.k, h: h / this.L.k, mode: '', inside: false, want: '', press: false, holding: false, cut: null, grown: null, pictures: {}, titled: false, asks: [], asked: false, hover: '', greeting: false, pop: null, hush: false });
    this.shut(); this.stuff.again(); this.stuff.clear(); this.stuff.want(0);
    this.move.hold(false);
    this.face.set({ ...this.L, still: !this.motion()[0] });
    this.go(this.home());
    if (still && this.mode === 'rest') this.face.wake();
    if (this.waiting.length) this.popShow();
  }
  close() {
    this.win = null; this.mode = ''; this.inside = false; this.want = ''; this.tucking = 0; this.pop = null; this.hush = false; this.menu.close();
    this.stop(...Object.keys(this.t));
    this.move.hold(true); this.face.stop();
  }
  hide(on) { this.hidden = on; if (!this.win) return; if (on) { this.inside = false; this.want = ''; } this.go(this.mode && !['peek', 'tray'].includes(this.mode) ? this.mode : this.home()); }

  // ---- what it is told ----
  hear(m) {
    this.heard(m);
    this.menu.hear(m);
  }
  heard(m) {
    const was = this.pend;
    switch (m.t) {
      case 'look': {
        const first = !this.L, given = this.given = m.look;
        this.L = !this.plugged && given.away ? { ...given, face: 'none', tabs: given.tabs.filter((x) => x !== 'notchie') } : given;
        if (first) this.tucked = given.tucked;
        this.stuff.look(this.L); this.dress();
        if (!this.win) return;
        this.w = this.does.size().w / this.L.k; this.h = this.does.size().h / this.L.k;
        this.face.set({ ...this.L, still: !this.motion()[0] });
        if (!this.stuff.shot) this.stuff.want(0);
        if (!this.grown) this.go(this.tucking || this.mode === 'bar' || this.mode === 'pop' || (this.mode === 'peek' && this.L.peek) || (this.mode === 'tray' && this.trays()) ? this.mode : this.home());
        return;
      }
      case 'music': {
        const old = this.music, had = C.song(this);
        this.music = m.music && { ...m.music, heard: now() - (m.music.ago || 0) };
        if (!this.music || this.music.playing) { this.stop('stale'); this.stale = false; } else if (!this.stale && !this.t.stale) this.after('stale', OLD_MS, () => { this.stale = true; this.again(); });
        if (!this.win || !this.L) return;
        const changed = !had !== !C.song(this) || !old !== !this.music || (old && this.music && (old.art !== this.music.art || old.playing !== this.music.playing || old.title !== this.music.title));
        if (changed) { this.again(); this.titles(); if (this.mode === 'peek' && old && !this.music) this.does.glance(); }
        this.sing();
        const plays = !!(this.music && this.music.playing);
        if (plays !== this.face.music) { this.face.setMusic(plays); if (plays) this.face.wake(); }
        return;
      }
      case 'focus': this.focus = m.focus && { ...m.focus, heard: now() }; this.face.settle(m.focus && m.focus.running && m.focus.kind === 'focus' ? 'focus' : 'calm'); return this.again();
      case 'going': { const n = this.going.length; this.going = m.going; if (!n !== !m.going.length || this.mode === 'peek') return this.again(); if (this.pop && this.pop.kind === 'going') Object.assign(this.pop, Pops.says(this, this.pop) || {}); return this.redraw(); }
      case 'glance': this.glance = m.list; return this.reglance();
      case 'devices': this.devs = m.devices; if (m.came) this.came = m.came; return this.reglance();
      case 'rezume': this.offer = m.offer; return this.reglance();
      case 'shelf': this.count = m.count; return this.reglance();
      case 'card': if (!this.win) return; this.untuck(); if (this.mode === 'peek') { this.inside = false; this.go(this.home()); return; } this.card(); this.after('leave', 6000, () => { if (!this.inside) this.settle(); }); return;
      case 'sound': this.sound = m.sound; this.face.setPhones(!!m.sound.phones); if (this.pop && this.pop.kind === 'volume') { Object.assign(this.pop, Pops.says(this, this.pop)); this.redraw(); } return;
      case 'lyrics': this.words = m; if (m.lines === null) this.asked2 = ''; this.sing(); if (this.win && ['rest', 'peek', 'tray'].includes(this.mode) && !this.grown && !this.tucking) this.go(this.mode); return;
      case 'glass': return this.stuff.seen(m);
      case 'front': if (this.mode === 'rest') this.stuff.want(1000); return;
      case 'mat': this.stuff.again(); return this.redraw();
      case 'pop': return this.told(m.pop);
      case 'song': if (this.music && !this.inside) this.told({ kind: 'song' }); return;
      case 'loud': if (this.sound && this.sound.level !== null && !this.tucked) this.popNow({ kind: 'volume' }); return;
      case 'unpop': this.waiting = this.waiting.filter((x) => x.kind !== m.kind); if (this.pop && this.pop.kind === m.kind) this.popNext(); return;
      case 'full': if (this.full === m.on) return; this.full = m.on; if (!m.on) { this.popShow(); return; } if (this.pop && this.pop.kind === 'notify') { this.waiting.unshift(this.pop); this.popOff(); } return;
      case 'unseen': for (const id of m.gone) this.unseen.delete(id); return this.news(was);
      case 'step':
        if (this.stepped === m.on) return; this.stepped = m.on;
        if (!this.win || this.tucked || this.inside || (this.pop && this.pop.kind === 'call') || !['rest', 'peek', 'pop', 'away'].includes(this.mode)) return; // in use it stays
        if (m.on) { if (this.pop) this.waiting.unshift(this.pop); this.popOff(); this.go('away'); } else if (this.waiting.length) this.popShow(); else this.settle();
        return;
      case 'tuckit': if (!this.win) return; if (this.tucked) { this.untuck(); this.go(this.home()); } else this.tuck(99, true); return;
      default:
    }
  }
  // ---- news: one after the other, a call first (ui/notch.js news(), popShow()…) ----
  told(p) {
    if (p.kind === 'notify') { this.unseen.delete(p.id); this.unseen.set(p.id, p); if (this.unseen.size > 30) this.unseen.delete(this.unseen.keys().next().value); this.news(); }
    if (!this.win || !this.L || !Pops.knows(p) || (this.tucked && p.kind !== 'call')) return;
    if (p.kind === 'notify' && this.full) { this.queue(p); return; }
    if (p.kind === 'call') { this.popNow(p); return; }
    if (p.kind === 'notify') {
      if (this.pop && this.pop.kind === 'notify' && this.pop.id === p.id) { this.waiting.unshift(p); this.pop = null; this.popShow(); return; }
      this.queue(p);
      if (this.pop && this.pop.kind === 'notify' && !this.inside) this.after('pop', Math.max(0, SOON - (Date.now() - this.pop.since)), () => this.popNext());
      this.popShow();
      return;
    }
    if (this.pop && this.pop.kind === p.kind && !this.pop.buttons) { this.popNow(p); return; }
    if (this.waiting.length < 4) this.waiting.push(p);
    this.popShow();
  }
  // In line for its turn: the same one again takes its own place, and of many the newest stay.
  queue(p) {
    this.waiting = this.waiting.filter((x) => x.kind !== 'notify' || x.id !== p.id);
    if (this.waiting.length > 5) { const old = this.waiting.findIndex((x) => x.kind === 'notify'); if (old < 0) return; this.waiting.splice(old, 1); }
    this.waiting.push(p);
  }
  popNow(p) {
    if (!this.win || (this.pop && this.pop.kind === 'call' && p.kind !== 'call')) return;
    this.pop = null;
    this.waiting = [p, ...this.waiting.filter((x) => x.kind !== p.kind)];
    this.popShow();
  }
  popShow() {
    if (!this.win || this.pop || !this.waiting.length || this.tucking || this.grown || this.mode === 'tray' || ((this.stepped || this.full) && this.waiting[0].kind !== 'call')) return;
    const p = this.waiting.shift(), n = Pops.says(this, p);
    if (!n) { this.popNext(); return; }
    const mine = this.pop = { ...p, ...n, since: Date.now() };
    this.replied = false; this.hover = ''; this.stop('pop', 'hush', 'leave', 'hover', 'title', 'turn'); this.titled = false;
    const stay = () => this.after('pop', n.ms || (p.kind === 'notify' && this.waiting.some((x) => x.kind === 'notify') ? SOON : this.L.stay * 1000), () => this.popNext());
    if (p.kind === 'song' && this.L.blink && this.L.face !== 'none' && this.motion()[0]) { // the face comes up first and winks, then what plays
      this.hush = true; this.go('pop');
      this.after('pop', 420, () => this.face.act('song'));
      this.after('hush', 1080, () => { if (this.pop !== mine || this.mode !== 'pop') return; this.hush = false; this.go('pop'); this.face.dance(3400); stay(); });
      return;
    }
    this.hush = false;
    this.move.calm('meter'); this.metered = 1;
    this.go('pop');
    if (n.meter && this.motion()[0]) { this.metered = 0; this.move.wave('meter', 700, (_t, _v, k) => { this.metered = 1 - (1 - k) ** 3; }); this.after('meter', 720, () => { this.metered = 1; this.redraw(); }); }
    this.face.wake();
    if (Pops.ACT[p.kind]) this.face.act(Pops.ACT[p.kind]);
    stay();
  }
  popNext(ms) {
    this.stop('pop');
    if (this.inside && this.pop && !this.pop.level && !ms && this.mode === 'pop' && !this.pop.done) { this.pop.done = true; this.after('pop', 1200, () => this.popNext()); return; } // read a little longer
    if (ms > 0) { this.after('pop', ms, () => this.popNext()); return; }
    this.popOff();
    if (this.waiting.length && !((this.stepped || this.full) && this.waiting[0].kind !== 'call')) this.popShow(); else if (this.mode === 'pop' && !this.grown) this.go(this.home());
  }
  popOff() { this.pop = null; this.hush = false; this.stop('pop', 'hush', 'meter'); }
  // For the page: what shows or waits goes on there. opens: something of it is to open, so only what was sent is still news.
  leftNews(opens) { const l = this.waiting; this.waiting = []; return opens ? l.filter((x) => x.kind === 'notify') : [...(this.pop ? [this.pop] : []), ...l].map(({ buttons, ...p }) => p); }
  keep(ids) { for (const id of [...this.unseen.keys()]) if (!ids.includes(id)) this.unseen.delete(id); }
  news() { if (this.win) { this.does.told([...this.unseen.values()].map((p) => ({ id: p.id, device: p.device || '' }))); this.again(); } }
  saw(id) { if (this.unseen.delete(id)) this.news(); }
  plug(on) { if (this.plugged === on) return; this.plugged = on; if (this.given) this.hear({ t: 'look', look: this.given }); }
  reglance() { if (this.win && this.mode === 'peek' && !this.grown) this.go('peek'); }
  again() { this.reglance(); if (this.win && !this.tucking && !this.grown && ['rest', 'away'].includes(this.mode)) this.go(this.home()); }
  settle() { if (this.grown || this.pop || (this.waiting.length && !this.stepped && !this.full) || (this.mode === 'peek' && this.inside)) return; if (this.win && !this.tucking && this.mode && this.mode !== this.home()) this.go(this.home()); else this.slipping(); }

  // ---- what it is now ----
  get idle() { return !!(this.L.live && !((this.music && this.music.playing) || this.focus || this.going.length) && !this.pend); }
  home() { return (this.tucked || this.stepped || this.L.style === 'hidden' || (this.idle && ['', 'away', 'bar'].includes(this.mode))) && !this.inside ? 'away' : 'rest'; }
  go(m) {
    const from = this.mode, { L } = this;
    this.mode = m; this.stuff.turn(); this.dress(); this.grown = null; if (m !== 'pop') this.hits = [];
    if (m !== 'peek') this.ungreet(); else if (from !== 'peek') { this.gp = Card.first(this); this.from = null; this.hello(); } else if (!Card.pages(this).includes(this.gp)) { this.gp = Card.first(this); this.ungreet(); } else if (this.greeting && Card.homeRows(this).length) this.ungreet();
    if (m !== 'tray') this.shut(); if (m === 'tray') this.menu.sized = this.menu.key();
    if (['tray', 'pop', 'peek'].includes(from) && !['tray', 'pop', 'peek'].includes(m) && this.waiting.length) this.after('late', 600, () => this.popShow()); // what came meanwhile
    this.turns();
    const [w, h, r] = this.size(m), [a, f] = this.spots(m, w, h), need = this.reach(m), rest = m === 'rest';
    if (this.cut && (need.w > this.cut.w || need.h > this.cut.h)) { this.cut = null; this.does.shape(null, need); }
    const edge = L.aside ? { w: 6, h: 40, r: 3, fx: 0, fy: 20 } : { w: 40, h: 6, r: 3, fy: -6 };
    if (from === 'away' && m === 'bar') this.move.set({ fs: 0.4, ...edge, fx: 0, press: 1 }, true);
    if (m !== 'away') this.move.calm('gone');
    this.move.set({ w, h, r, ax: a[0], ay: a[1], as: a[2], fx: f[0], fy: f[1], fs: f[2], on: m === 'away' ? 0 : 1, rest: rest ? 1 : 0, art: a[3], face: this.titled && rest ? 0 : f[3], title: this.titled && rest ? 1 : 0, bar: m === 'bar' && !this.tucking ? 1 : 0, card: m === 'peek' ? 1 : 0, pop: m === 'pop' && !this.hush ? 1 : 0, tray: m === 'tray' ? 1 : 0, ...(m === 'away' ? edge : {}) }, !from);
    const calm = L.calm && ['rest', 'away'].includes(m);
    this.face.where(m !== 'bar', this.saving || calm, m === 'tray' && this.menu.tab === 'notchie', m === 'tray' && this.menu.tab === 'music');
    this.face.show(m !== 'away' && !this.hidden && f[3] > 0);
    this.titles(); this.tick(); this.slipping(); this.slide(); this.sing(); this.redraw();
  }

  // ---- live lyrics: a timer for the next line only, and only while it is looked at (ui/notch.js sing()) ----
  get songOf() { return this.music ? `${this.music.title}/${this.music.artist}` : ''; }
  get sings() { const { words } = this; return !!(this.L.lyrics && this.music && words && words.song === this.songOf && words.lines && words.lines.length && Number.isFinite(this.music.position)); }
  sing() {
    this.stop('sung');
    const { L, music } = this, looked = this.win && music && L && L.lyrics && ((this.mode === 'peek' && this.gp === 'music') || (this.mode === 'tray' && this.menu.tab === 'music') || (this.mode === 'rest' && L.restLyrics && music.playing));
    if (!looked || this.grown) { this.line = ''; return; }
    if (this.asked2 !== this.songOf) { this.asked2 = this.songOf; this.does.send('lyrics', {}); }
    if (!this.sings || this.hidden) { this.line = ''; return; }
    const at = Math.min(music.duration || Infinity, music.position + (music.playing ? (now() - music.heard) / 1000 : 0)) + 0.15, all = this.words.lines, i = all.findLastIndex((x) => x.at <= at), next = all[i + 1], had = this.line;
    this.line = i < 0 ? '' : all[i].text;
    if (this.mode === 'tray' && this.verse !== i) { const from = this.verse; this.verse = i; if (this.motion()[0]) this.menu.sung(from, i); }
    if (this.mode === 'rest' && C.lined(this)) this.passing(`${i}${this.songOf}`, next ? next.at - at : 4);
    if (had !== this.line) this.redraw();
    if (music.playing && next) this.after('sung', Math.max(60, (next.at - at) * 1000), () => this.sing());
  }
  // One that is too long for the closed shape goes past while it is sung.
  passing(key, secs) {
    const over = this.wide(this.line || '♪', 12.5, 600) - (this.L.lineWide - 48);
    if (this.lineAt === key && this.longer === over) return;
    const fresh = this.lineAt !== key;
    Object.assign(this, { lineAt: key, longer: over, past: 0 }); this.move.calm('past');
    if (!this.motion()[0] || this.saving) return;
    if (fresh) { this.came2 = 0; this.move.wave('came', 200, (_t, _v, k) => { this.came2 = k; }); this.after('came', 220, () => { this.came2 = 1; this.redraw(); }); }
    if (over > 0) { const ms = Math.max(900, Math.min(12, secs) * 1000); this.move.wave('past', ms, (_t, _v, k) => { this.past = Math.min(1, Math.max(0, (k - 0.15) / 0.75)); }); this.after('past', ms + 20, () => { this.past = 1; this.redraw(); }); }
  }

  toggles() { const { music } = this; if (!music) return; const at = music.position + (music.playing ? (now() - music.heard) / 1000 : 0); Object.assign(music, { position: Math.min(music.duration || Infinity, at), heard: now(), playing: !music.playing }); this.does.send('media', { a: 'toggle' }); this.face.setMusic(music.playing); this.menu.again(); }
  setSound(level, muted = false) {
    const was = this.sound;
    this.sound = { ...was, level, muted };
    if (level >= 0.98 && was && was.level < 0.98) this.face.act('loud'); else if ((muted || !level) && was && !was.muted && was.level) this.face.act('hush');
    this.does.send('sound', { level, muted }); this.redraw();
  }

  // ---- the small card ----
  card() { this.stop('hover', 'leave', 'hold', 'turn', 'title'); this.titled = false; this.does.glance(); if (this.music) this.does.look(); this.go('peek'); }
  // All read and nothing on: a greeting for a moment, and Notchie comes after it.
  hello() {
    this.greeting = false; this.stop('hello');
    if (!this.L.hello || this.gp !== 'home' || Card.homeRows(this).length) return;
    this.greeting = true;
    this.after('hello', 1700, () => { this.greeting = false; if (this.mode !== 'peek' || this.grown) return; this.go('peek'); this.face.feel(Card.greet() === 'Sweet dreams' ? 'sleepy' : 'happy', 1600); });
  }
  ungreet() { this.greeting = false; this.stop('hello'); }
  // A title too long for it goes there and back, twice.
  slide() {
    const { music } = this, on = this.mode === 'peek' && !this.grown && this.gp === 'music' && music && this.motion()[0] && !this.hidden, over = on ? this.wide(Card.titled(this), 14, 600) - 242 + 24 : 0;
    if (over <= 24) { this.sliding = ''; this.move.calm('slide'); this.way = 0; return; }
    const key = `${Card.titled(this)}|${over}`;
    if (this.sliding === key) return;
    this.sliding = key;
    const ms = 2200 + over * 26;
    this.move.wave('slide', ms * 2, (t, v, k) => { const x = k * 2 <= 1 ? k * 2 : 2 - k * 2; v.way = Math.min(1, Math.max(0, (x - 0.18) / 0.64)); });
  }
  // The next page or the one before: one slides out, the other in.
  flip(by) {
    const l = Card.pages(this), to = l[l.indexOf(this.gp) + by];
    if (!to) return;
    this.ungreet(); this.from = this.motion()[0] ? { gp: this.gp, by } : null; this.gp = to; this.hover = '';
    this.go('peek');
    if (this.from) { const { from } = this; this.move.wave('flip', 260, (_t, v, k) => { v.flip = 1 - (1 - k) ** 3; }); this.after('flip', 280, () => { if (this.from === from) { this.from = null; this.redraw(); } }); }
  }
  // What of it is at that place of the window.
  hit(e) {
    if (!['peek', 'pop'].includes(this.mode) || this.grown || this.from) return null;
    const { L, v } = this, [x, y] = this.corner(v.w, v.h), px = e.x / L.k - x, py = e.y / L.k - y;
    return this.hits.find(({ box: [l, t, w, h] }) => px >= l && px <= l + w && py >= t && py <= t + h) || null;
  }
  // The card for its page, as all of it is to open: which page of it, and the line that was clicked.
  get onCard() { return this.opens || this.mode === 'peek' ? { gp: this.gp, row: this.row, ...(this.opens && { opens: this.opens }) } : null; }
  // The sound wave and Notchie take turns in a narrow one; a wide one shows the song's title now and then.
  turns() {
    if (!C.shares(this) || !this.music.playing || this.mode !== 'rest' || this.saving || this.L.calm || !this.motion()[0] || this.hidden) { this.stop('turn'); this.turn = false; return; }
    if (this.t.turn) return;
    this.after('turn', this.turn ? 6000 : 40000, () => { this.turn = !this.turn; this.go('rest'); if (!this.turn && this.L.titles && !this.L.private && !this.inside && this.L.style !== 'spot') { this.widen(true); this.after('title', 5000, () => this.widen(false)); } });
  }
  widen(on) { if (this.titled === on) return; this.titled = on; if (this.mode === 'rest') this.go('rest'); }
  titles() {
    const { L, music } = this;
    if (!L.titles || L.private || !music || !music.playing || this.mode !== 'rest' || this.inside || C.lined(this) || L.style === 'spot' || L.aside || L.narrow || L.calm || this.saving || this.hidden) { if (!L.narrow || this.mode !== 'rest' || this.inside) { this.stop('title'); this.titled = false; } this.titleOf = ''; return; }
    if (this.titleOf === music.title && this.t.title) return;
    this.titleOf = music.title;
    this.after('title', 40000, () => { this.widen(true); this.after('title', 5000, () => { this.widen(false); this.titleOf = ''; this.titles(); }); });
  }
  get left() { const f = this.focus; return !f ? 0 : Math.max(0, f.running ? f.left - (now() - f.heard) * (f.kind === 'watch' ? -1 : 1) : f.left); }
  tick() {
    this.stop('tick');
    if (this.mode === 'tray' && !this.grown && !this.hidden) { this.after('tick', this.menu.tick(), () => { if (this.mode !== 'tray' || this.grown) return; this.redraw(); this.tick(); }); return; }
    if (!['rest', 'peek'].includes(this.mode) || this.hidden) return;
    const again = (ms) => this.after('tick', ms, () => { if (this.mode === 'peek' && this.gp !== 'focus') { this.reglance(); return; } this.redraw(); this.tick(); });
    if (this.mode === 'peek') { if (this.gp === 'focus' && this.focus && this.focus.running) again(1000); else if (this.gp !== 'music') again(60050 - (Date.now() % 60000)); return; }
    if (C.clocked(this) || (C.bare(this) && C.timed(this))) again(60050 - (Date.now() % 60000));
    else if (this.focus && this.focus.running) { const l = this.left; if (this.focus.kind === 'watch') again(60000 - (l % 60000) + 50); else if (l > 0) again((l % 60000) + 50); }
  }
  // Nothing goes on any more: a second later it hops into the edge.
  slipping() {
    const slips = () => this.win && !this.grown && this.mode === 'rest' && this.idle && !this.inside && !this.tucking;
    if (!slips()) { this.stop('slip'); return; }
    if (!this.t.slip) this.after('slip', SLIP_MS, () => { if (!slips()) return; if (!this.motion()[0]) this.go('away'); else this.gone(() => this.go(this.idle && !this.inside ? 'away' : 'rest')); });
  }
  gone(then) { this.move.wave('gone', 600, (t, v) => { v.gone = Math.min(1, t / 0.42); }); this.tucking = 1; this.after('gone', this.motion()[0] ? 420 : 20, () => { this.tucking = 0; then(); this.move.calm('gone'); if (this.mode === 'away') this.move.set({ on: 0 }, true); }); }

  // ---- put away with the right button ----
  tuck(at, asked) {
    if (!this.win || (!this.L.tuck && !asked) || this.tucking || !['rest', 'peek', 'pop', 'tray'].includes(this.mode) || this.menu.grab || (this.pop && this.pop.kind === 'call')) return;
    this.popOff(); this.waiting = [];
    this.stop('hover', 'leave', 'hold', 'title', 'turn');
    Object.assign(this, { inside: false, want: '', tucked: true, near: at < 6, titled: false, tucking: 1 });
    this.does.away(true);
    this.face.watch(false);
    this.go('bar');
    if (this.L.face !== 'none') this.face.wink();
    this.after('tuck', this.motion()[0] ? 480 : 0, () => this.gone(() => this.go('away')));
  }
  untuck() { this.stop('tuck', 'gone'); this.tucking = 0; if (this.tucked) { this.tucked = false; this.does.away(false); } }

  // ---- the pointer ----
  // What it asks for: the page takes over from here. how: what the page does with it then. What opens begins to grow at once, and the
  // page goes on from where that is.
  ask(how) {
    const { L } = this, to = how === 'bar' ? (L.peek ? 'peek' : 'tray') : how === L.peek && this.mode === 'rest' ? 'peek' : how === L.open ? 'tray' : '';
    if (!to && !['files', 'wheel'].includes(how)) return;
    if (to === 'peek' && this.cards()) { this.card(); return; }
    if (to === 'tray' && this.tray()) return;
    this.want = how; this.row = this.opens = null;
    if (to) this.grow(to);
    this.does.give();
  }
  // ---- all of it: its menu, drawn here too but for the pages that are typed in (lib/menu.js) ----
  // Can it be, at that page or at the one it opens at?
  trays(id = this.menu.tab) { const to = this.menu.pick(id); return !!to && this.L.tabs.includes(to) && this.menu.can(to); }
  // What a click or the pointer on it opens next needs no page.
  get whole() { return this.L.peek && this.mode !== 'peek' ? this.cards() : this.trays(this.opensAt()[0]); }
  // → [the page it opens at, '' for the last one; the notification it opens there]
  opensAt(id = '') {
    if (!id && this.mode === 'peek') id = Card.tab(this);
    return !id && this.newest && this.L.tabs.includes('notifs') ? ['notifs', this.newest.id] : [id, ''];
  }
  // → is it done? If not it is the page's.
  tray(id, more = {}) {
    const { menu } = this, [at, told] = this.opensAt(id), to = menu.pick(at);
    if (!to) return true;
    if (!menu.can(to)) return false;
    this.untuck(); this.popOff(); this.stop('hover', 'hold', 'leave', 'title', 'turn', 'late'); this.titled = false;
    this.waiting = this.waiting.filter((x) => x.kind === 'notify');
    menu.show(to, { ...(told && { told }), ...more });
    this.go('tray'); this.face.wake();
    return true;
  }
  shut() { if (this.menu.tab) { this.menu.close(); if (!this.grown) this.does.send('tab', { id: '' }); } }
  sawAll() { this.waiting = this.waiting.filter((x) => x.kind !== 'notify'); if (this.unseen.size) { this.unseen.clear(); this.news(); } }
  // From a shortcut. → is it done?
  toggle({ tab: id, part, id: which }) {
    if (!this.win || this.grown) return false;
    const { menu } = this, there = this.mode === 'tray' && (!id || menu.tab === id);
    if (part === 'new') return false;
    if (there && !(part && menu.turn(part, which))) { this.inside = false; this.go(this.home()); return true; }
    return there || this.tray(id, { part, one: which });
  }
  // A page that is typed in: the real one goes on from there. what: {tab, id, part, one, box}
  hand(what, size) {
    const was = this.mode === 'tray' && this.inside ? this.reach('tray') : null; // (the page may be smaller than what shows, with the pointer then beside it: all of this counts till it has been on the new one)
    this.opens = was ? { ...what, was: { w: was.w, h: was.h } } : what; this.row = null; this.want = 'click'; this.inside = true; this.grow('tray', size); if (was && this.grown) this.grown = { w: Math.max(was.w, this.grown.w), h: Math.max(was.h, this.grown.h) };
    this.menu.close(); this.does.give();
  }
  grow(to, size) {
    const music = !!C.song(this), had = this.sizes[to], face = this.L.face === 'none' ? 0 : 1;
    const at = size ? { ...size, r: 30, fx: size.w / 2 - 46, fy: 21.2, fs: 1.1, art: 0, face } : had && had.music === music ? had : this.L.aside ? null : to === 'tray' ? { w: 464, h: 260, r: 30, fx: 186, fy: 21.2, fs: 1.1, art: 0, face } : music ? { w: 270, h: 118, r: 26, ax: 12, ay: 12, as: 52 / 84, fx: 0, fy: 38, fs: 1.5, art: 1, face } : { w: 206, h: 72, r: 26, fx: 59, fy: 36, fs: 1.5, art: 0, face };
    if (!at) return;
    const { music: _m, ...v } = at, more = this.L.style === 'notch' ? 24 : 0;
    this.grown = { w: v.w + more + C.besides(this.L), h: v.h + C.gap(this.L) };
    this.cut = null; this.does.shape(null, this.grown); this.move.calm('slide'); this.ungreet(); this.hover = '';
    this.stop('tick', 'slip', 'turn', 'title', 'leave', 'pop', 'hush');
    this.move.set({ ...v, rest: 0, title: 0, bar: 0, card: 0, pop: 0, tray: 0, press: 1 });
  }
  // For the page: how it stands and how fast it goes.
  get going2() { const of = (o) => Object.fromEntries(['w', 'h', 'r', 'ax', 'ay', 'as', 'fx', 'fy', 'fs'].map((k) => [k, o[k]])); return { v: of(this.move.v), speed: of(this.move.speed) }; }
  enter() {
    if (this.inside || this.tucking || this.near || this.hidden) return;
    this.inside = true; this.stuff.want(2500);
    if (this.mode === 'pop' && this.pop && this.pop.kind === 'notify') this.saw(this.pop.id);
    this.face.watch(true); this.stop('hover', 'leave', 'hold'); this.face.wake(true);
    if (this.mode === 'away') {
      this.after('hover', 60, () => { if (!this.inside || this.mode !== 'away') return; if (!this.whole) this.does.fetch(); this.barMs = Math.max(60, this.L.edge); this.barAt = now(); this.go('bar'); this.move.wave('fill', this.barMs + 60, () => {}); this.face.arrive(this.barMs); this.filling(); });
      return;
    }
    if (['peek', 'pop', 'tray'].includes(this.mode)) return;
    if (!this.whole) this.does.fetch();
    if (this.mode === 'bar') { this.filling(); return; }
    if (this.face.mood === this.face.base) { if (this.music) this.face.dance(2600); else this.face.feel('happy', 800); }
    this.point();
  }
  filling() { this.after('hover', Math.max(0, this.barMs + 30 - (now() - this.barAt)), () => { if (!this.inside || this.mode !== 'bar') return; this.untuck(); this.face.feel('happy', 900); this.ask('bar'); }); }
  point() { const { L } = this; if (this.mode === 'rest' && (L.peek || L.open) === 'hover') this.after('hover', L.peek ? 90 : L.wait, () => { if (this.inside) this.ask('hover'); }); }
  leave() {
    if (!this.inside || this.drag || this.menu.grab) return;
    this.inside = false; this.hover = ''; if (this.want !== 'click') { this.want = ''; if (this.grown) this.go(this.home()); }
    this.face.watch(false); this.stop('hover', 'hold', 'right'); this.holding = false; this.move.set({ press: 1 });
    this.face.look(0, 0);
    if (this.mode === 'bar') this.after('leave', 280, () => { if (!this.inside && this.mode === 'bar') this.go('away'); });
    else this.after('leave', this.mode === 'tray' ? 260 : 180, () => { if (this.inside) return; if (this.pop) this.popNext(1500); else this.settle(); });
  }
  over(e, r = this.grown || this.reach(this.mode)) {
    const { L } = this, beside = L.aside || L.back, wait = this.mode === 'bar' ? C.calls(L) + 16 : 0, W = this.w * L.k, H = this.h * L.k;
    const w = Math.max(r.w, beside ? 0 : wait) * L.k + 2, h = Math.max(r.h, beside ? wait : 0) * L.k + 2;
    if (L.aside) { const top = Math.min(H - h, Math.max(0, L.mid * L.k - h / 2)); return (L.place === 'left' ? e.x <= w : e.x >= W - w) && e.y >= top && e.y <= top + h; }
    return (L.place.endsWith('left') ? e.x <= w : L.place.endsWith('right') ? e.x >= W - w : Math.abs(e.x - W / 2) <= w / 2) && (L.place.startsWith('bottom') ? H - e.y : e.y) <= h;
  }
  on(e) {
    if (!this.win || !this.L || !this.mode) return;
    const { L } = this;
    const tray = this.mode === 'tray' && !this.grown, [mx, my] = tray ? this.corner(this.v.w, this.v.h) : [0, 0], menu = () => this.menu.on(e, e.x / L.k - mx, e.y / L.k - my);
    if (e.type === 'leave') { this.near = false; if (tray) this.menu.let(); this.leave(); return; }
    if (e.type === 'files') { this.inside = true; this.stop('hover'); this.untuck(); if (this.mode !== 'rest') this.go('rest'); this.ask('files'); return; }
    if (!Number.isFinite(e.x)) return;
    if (this.drag && e.type !== 'up') { this.dragged(); return; }
    if (tray && this.menu.held && ['move', 'up'].includes(e.type) && !this.over(e)) { menu(); return; } // (a slider held stays with the pointer)
    if (tray && this.menu.roomy && this.over(e, C.reach(this, 'tray', this.menu.size()))) { this.menu.roomy = null; if (!this.move.frame) this.move.still(); }
    if (e.type !== 'up' && !this.over(e)) { this.near = false; this.leave(); return; }
    if (e.type === 'move' || e.type === 'enter') {
      if (!this.inside) this.enter();
      if (this.press && this.press.at && Math.hypot(e.x - this.press.x, e.y - this.press.y) >= 6) { this.stop('hover', 'hold'); this.drag = { ...this.press.at }; this.dragged(); return; }
      if (tray) menu(); else { const on = this.hit(e), key = on ? on.key : ''; if (key !== this.hover) { this.hover = key; this.redraw(); } }
      if (this.mode !== 'rest' && this.onFace(e)) this.face.stroke();
      if (!L.looks || L.face === 'none' || now() - (this.lookAt || 0) < (this.saving || L.frames === 'saver' ? 110 : 30)) return;
      this.lookAt = now();
      const [x, y] = this.corner(this.v.w, this.v.h), dx = e.x - (x + this.v.w / 2 + this.v.fx) * L.k, dy = e.y - (y + this.v.fy) * L.k, d = Math.max(60, Math.hypot(dx, dy));
      this.face.look(dx / d, dy / d, true);
    } else if (tray && (e.type === 'wheel' || e.button === 0)) menu();
    else if (e.type === 'down' && e.button === 0 && ['rest', 'peek', 'pop'].includes(this.mode)) { // (on what grows too: the click opens all of it)
      const on = this.hit(e);
      if (this.mode === 'peek' ? !['play', 'x'].includes(on && on.go) && !this.trays(this.opensAt(on ? Card.to(on.go) : '')[0]) : this.mode === 'pop' && (on ? on.go === 'reply' : this.pop && this.pop.tab && !this.trays(this.pop.tab))) this.does.fetch(); // most likely all of it is next
      this.press = { x: e.x, y: e.y, on, at: L.moves && !on && this.mode !== 'pop' ? this.does.cursor() : null }; this.held = false; if (on) return; this.move.set({ press: 0.955 });
      if (L.moves) this.stop('hover');
      if (L.open === 'hold' || (L.peek === 'hold' && this.mode === 'rest')) this.after('hold', L.wait, () => { this.held = true; this.press = false; this.move.set({ press: 1 }); if (this.mode === 'pop') this.openPop(''); else this.ask('hold'); });
    } else if (e.type === 'up' && e.button === 0) {
      const was = this.press; this.press = false; this.stop('hold'); this.move.set({ press: 1 });
      if (this.drag) { this.dropped(); return; }
      if (!was || this.held || !['rest', 'peek', 'pop'].includes(this.mode)) return;
      this.inside = true;
      if (was.on) { const on = this.hit(e); if (on && on.key === was.on.key) this.pick(on.go); } else if (this.mode === 'pop') this.popped(e); else this.ask('click');
    } else if (e.type === 'down' && e.button === 2) {
      this.right = e;
      if (!L.tuck || !['rest', 'peek', 'pop', 'tray'].includes(this.mode) || this.grown) return;
      this.holding = true; this.barAt = now(); this.barMs = RIGHT_MS; this.move.wave('fill', RIGHT_MS + 110, () => {});
      this.after('right', RIGHT_MS + 110, () => { this.holding = false; this.right = null; this.move.calm('fill'); this.tuck(this.edgeOf(e)); });
    } else if (e.type === 'up' && e.button === 2) {
      const at = this.right; this.right = null; this.stop('right'); this.holding = false; this.move.calm('fill'); this.redraw();
      if (!at || Math.hypot(e.x - at.x, e.y - at.y) >= 12 || !['rest', 'peek', 'pop', 'tray'].includes(this.mode) || this.grown) return;
      if (tray) { this.menu.right(e.x / L.k - mx, e.y / L.k - my); return; }
      if (this.mode === 'pop') { const { pop } = this; if (!pop || pop.kind === 'call') return; if (pop.kind === 'notify') this.saw(pop.id); this.popOff(); if (this.waiting.length) this.popShow(); else { this.inside = false; this.go(this.home()); } return; }
      if (this.mode === 'peek') { const on = this.hit(at), news = (on && on.go.news) || (this.gp === 'home' && Card.unread(this)[0] && Card.unread(this)[0].id); if (news) this.saw(news); else if (this.gp === 'music' && this.music) this.does.unplay(); else this.tuck(this.edgeOf(at)); return; }
      if (this.pend && !C.song(this)) this.saw(this.newest.id); else if (C.song(this)) this.does.unplay(); else this.tuck(this.edgeOf(at));
    } else if (e.type === 'wheel' && ['rest', 'peek', 'pop'].includes(this.mode) && !this.grown) this.wheel(e);
  }
  // A click on a part of the card.
  pick(go) {
    if (go === 'play') { this.does.play(); return; }
    if (go === 'x') { this.does.unplay(); return; }
    if (go === 'reply') { this.openPop('', { ...this.pop, buttons: undefined, done: undefined }); return; }
    if (go.b) { this.does.send(go.b.t, go.b.o); this.popNext(go.b.ms || undefined); return; }
    const to = Card.to(go);
    if (this.tray(to, to === 'notifs' ? { told: go.news } : to === 'devices' ? { part: 'one', one: go.row.slice(2) } : {})) { if (go.news) this.saw(go.news); return; }
    this.opens = null; this.row = go; this.want = 'click'; this.grow('tray'); this.does.give();
  }
  // A click on news: what it is about. On Notchie itself there: it is poked.
  popped(e) {
    const { pop } = this;
    if (!pop) return;
    if (pop.tab) this.openPop(pop.tab); else if (this.onFace(e)) { if (this.L.tabs.includes('notchie')) this.openPop('notchie'); else this.face.poke(); }
  }
  openPop(tab, reply) { if (!reply && this.tray(tab, tab === 'notifs' && this.pop ? { told: this.pop.id || '' } : {})) return; this.opens = { tab, id: (this.pop && tab === 'notifs' && this.pop.id) || '', ...(reply && { reply }) }; this.row = null; this.want = 'click'; if (!reply) { this.popOff(); this.grow('tray'); } this.does.give(); }
  onFace(e) { const { L, v } = this, [x, y] = this.corner(v.w, v.h); return v.face > 0.5 && Math.abs(e.x / L.k - (x + v.w / 2 + v.fx)) < 30 * v.fs && Math.abs(e.y / L.k - (y + v.fy)) < 22 * v.fs; }
  // Notchie itself: to its own page, and there it is poked.
  pokes(e) { if (!this.onFace(e)) return; if (this.menu.tab === 'notchie' || !this.L.tabs.includes('notchie')) this.face.poke(); else this.menu.keep(() => this.menu.show('notchie')); }
  // Which way a scroll goes is settled by its first 12 px, and holds until the fingers rest.
  sideways(e, t) {
    const gone = t - this.lastWheel; this.lastWheel = t;
    if (gone > 180) this.scrolled = [0, 0];
    if (Math.max(...this.scrolled) < 12) { this.scrolled[0] += Math.abs(e.dx); this.scrolled[1] += Math.abs(e.dy); this.side = this.scrolled[0] > this.scrolled[1]; }
    return this.side;
  }
  // Scrolled on the card: from page to page; to the side on the song: the next one or the one before. With one page it is the volume.
  wheel(e) {
    const t = now(), { L } = this, gone = t - this.lastWheel;
    this.sideways(e, t);
    if (this.side && this.music && (this.mode === 'rest' || (this.mode === 'peek' && this.gp === 'music'))) {
      if (!L.wheel) return;
      if (gone > 250) this.swiped = 0;
      if (this.swiped === null) return;
      this.swiped += e.dx;
      if (Math.abs(this.swiped) > 90) { this.does.skip(this.swiped > 0 ? 'next' : 'prev'); this.swiped = null; }
      return;
    }
    if (this.mode === 'peek' && Card.pages(this).length > 1) {
      if (gone > 200) this.by = 0; else if (t - this.turned < 260) return;
      this.by += this.side ? e.dx : e.dy;
      if (Math.abs(this.by) < 50) return;
      const by = Math.sign(this.by); this.by = 0; this.turned = t; this.flip(by);
      return;
    }
    if (this.side || !L.wheel || (this.mode === 'pop' && !(this.pop && this.pop.kind === 'volume'))) return;
    const s = this.sound;
    if (!s || s.level === null) { if (t - this.loudAt > 1000) { this.loudAt = t; this.does.send('sound', {}); } return; }
    // A notch of a wheel is 4 %. A touchpad's small steps add up to it, a whole percent at a time.
    if (gone > 250 || this.louder * e.dy > 0) this.louder = 0;
    this.louder -= Math.max(-0.04, Math.min(0.04, e.dy / 2500));
    const by = Math.trunc(this.louder * 100 + Math.sign(this.louder) * 1e-6) / 100;
    if (!by) return;
    this.louder -= by;
    const level = Math.min(1, Math.max(0, s.level + by));
    if (level >= 0.98 && s.level < 0.98) this.face.act('loud'); else if (!level && !s.muted && s.level) this.face.act('hush');
    this.sound = { ...s, level, muted: false };
    this.does.send('sound', { level, muted: false });
    this.popNow({ kind: 'volume' });
  }
  edgeOf(e) { const { L } = this, out = L.aside ? L.place : L.back, W = this.w * L.k; return out === 'left' ? e.x : out === 'right' ? W - e.x : L.place.startsWith('bottom') ? this.h * L.k - e.y : e.y; }
  // Position › Custom: it goes along with the pointer (by the screen: its window moves under it).
  dragged() { const p = this.does.cursor(); if (!p || !this.drag) return; this.drag.dx = p.x - this.drag.x; this.drag.dy = p.y - this.drag.y; this.does.move({ dx: this.drag.dx, dy: this.drag.dy }); }
  dropped() {
    this.dragged();
    const { L } = this, d = this.drag, [w, h] = C.size(this, 'rest'), [x, y] = this.corner(w, h);
    this.drag = null; this.inside = false;
    this.does.move({ dx: d.dx, dy: d.dy, end: true, px: x * L.k, py: y * L.k, w: w * L.k, h: h * L.k, gap: C.gap(L) * L.k });
    this.go(this.home());
  }

  // ---- the drawing ----
  // Its left top corner, that wide and high.
  // The colours of what is on it.
  dress() { const { bg, pale, fg, key } = this.stuff; Object.assign(this, { bg, pale, fg, key }); Object.assign(this.face, { pale, fg }); }
  corner(w, h) {
    const { L } = this, g = C.gap(L), side = C.besides(L);
    return [L.place.endsWith('left') ? side : L.place.endsWith('right') ? this.w - side - w : (this.w - w) / 2, L.aside ? C.asideTop(this, h) : L.place.startsWith('bottom') ? this.h - g - h : g];
  }
  redraw() { if (!this.win || this.sent || !this.mode) return; this.sent = setTimeout(() => { this.sent = 0; if (this.win && this.mode && !this.hidden) this.win.draw(this.list()); }, 2); }
  // Notchie standing still, for its wardrobe.
  faces(kind, wear, accent) {
    const key = `${kind} ${wear} ${accent}`, had = this.stills || (this.stills = new Map());
    if (!had.has(key)) { if (had.size > 40) had.clear(); had.set(key, items(tree(still(kind, 'calm', { wear, accent })), Drawn.prototype._css.call({ kind, pale: false, fg: '#ffffff', o: { accent } }))); }
    return had.get(key);
  }
  // A kiss: a heart from its lips, at you; and one that goes up as it is petted.
  heart(kiss) { if (!this.motion()[0] || this.mode !== 'tray' || this.grown) return; const h = { kiss, at: now(), ms: kiss ? 1000 : 1100, x: kiss ? 0 : Math.random() * 74 - 46, to: Math.random() * 30 - 15 }; this.hearts.push(h); this.move.wave(`heart${h.at}`, h.ms, () => {}); setTimeout(() => { this.hearts = this.hearts.filter((z) => z !== h); this.redraw(); }, h.ms); }
  loves(w) {
    const { v, menu } = this, wide = this.wide('♥', 17, 400);
    return this.hearts.map((h) => {
      const k = Math.min(1, (now() - h.at) / h.ms), e = h.kiss ? k * k : 1 - (1 - k) ** 2, seen = h.kiss ? Math.min(1, k / 0.2, (1 - k) / 0.3) : Math.min(1, k / 0.25, (1 - k) / 0.75);
      const s = h.kiss ? 0.3 + 3.9 * e : 0.4 + 0.7 * e, x = h.kiss ? w / 2 + v.fx - 46 * e : (menu.dressing ? 22 + 92 : w / 2) + h.x + wide / 2 + h.to * e, y = h.kiss ? v.fy + 4 * v.fs + 26 * e : menu.headroom() + (this.L.aside ? 60 : 0) + 34 + 11.5 + 18 - 52 * e, a = h.kiss ? -14 * e * Math.PI / 180 : 0;
      return { in: [{ text: '♥', box: [-20, -12, 40, 24], size: 17, weight: 400, align: 'middle', fill: h.kiss ? '#ff4f79' : '#ff6b93' }], at: [s * Math.cos(a), s * Math.sin(a), -s * Math.sin(a), s * Math.cos(a), x, y], seen };
    });
  }
  // (A window holds 32: those that no longer show go first.)
  picture(name, url) {
    if (this.used) this.used.add(name);
    if (this.pictures[name] === url || (!url && !this.pictures[name])) return;
    if (url) { const l = Object.keys(this.pictures).filter((k) => this.pictures[k]); if (l.length >= 30 && !this.pictures[name]) { const old = l.find((k) => !this.used.has(k) && !['art', 'behind', 'desk'].includes(k)); if (!old) return; delete this.pictures[old]; this.win.image(old, null); } }
    if (url) this.pictures[name] = url; else delete this.pictures[name];
    this.win.image(name, url || null);
  }
  list() {
    this.used = new Set();
    const { L, v, mode } = this, W = this.w, H = this.h, low = L.place.startsWith('bottom'), notch = L.style === 'notch', r = Math.max(0, v.r), w = Math.max(1, v.w), h = Math.max(1, v.h);
    const beside = L.aside ? L.place : L.back && mode !== 'rest' ? L.back : '';
    // The system gives a pointer only to a part that isn't quite empty.
    const edge = { box: beside ? [beside === 'left' ? 0 : W - 40, 0, 40, H] : [0, low ? H - 40 : 0, W, 40], fill: '#00000003' };
    if (v.on <= 0.01 || (v.gone || 0) >= 1) { if (this.stuff.kind === 'real') this.stuff.stand(); return [{ in: [edge], at: [L.k, 0, 0, L.k, 0, 0] }]; }
    const fl = L.flat.left, fr = L.flat.right;
    const real = this.stuff.kind === 'real', round = !notch ? r : real ? (!low && !L.aside ? [0, 0, r, r] : r) : L.aside ? (L.place === 'left' ? [0, r, r, 0] : [r, 0, 0, r]) : [low && !fl ? r : 0, low && !fr ? r : 0, !low && !fr ? r : 0, !low && !fl ? r : 0], shape = { box: [0, 0, w, h], round };
    const { items: back, ears: bg } = this.stuff.under(shape, w, h, r, ...this.corner(w, h)), ears = !notch || !bg ? [] : L.aside ? ((m) => [{ path: 'M12 0 H0 V-12 C0 -4 4 0 12 0 Z', fill: bg, at: [m, 0, 0, 1, m < 0 ? w : 0, 0] }, { path: 'M12 0 H0 V12 C0 4 4 0 12 0 Z', fill: bg, at: [m, 0, 0, 1, m < 0 ? w : 0, h] }])(L.place === 'right' ? -1 : 1)
      : [!fl && { path: 'M0 12 V0 H-12 C-4 0 0 4 0 12 Z', fill: bg, at: [1, 0, 0, low ? -1 : 1, 0, low ? h : 0] }, !fr && { path: 'M0 12 V0 H12 C4 0 0 4 0 12 Z', fill: bg, at: [1, 0, 0, low ? -1 : 1, w, low ? h : 0] }].filter(Boolean);
    const inside = [];
    if (v.art > 0.01 && this.music && this.music.art) { if (this.art !== this.music.art) { this.art = this.music.art; this.artSize = measured(this.art); this.song = ''; try { this.song = C.lively(this.does.pixels(this.art) || []); } catch (_) { /* the accent, then */ } } this.picture('art', this.art); inside.push({ ...cover('art', this.artSize, 84, 18.5), at: [v.as, 0, 0, v.as, v.ax, v.ay], seen: Math.min(1, v.art) }); } else if (!this.music) this.picture('art', '');
    if (v.face > 0.01) inside.push({ in: this.face.items(), at: [v.fs, 0, 0, v.fs, w / 2 + v.fx - 30 * v.fs, v.fy - 20 * v.fs], seen: Math.min(1, v.face) });
    if (v.rest > 0.01) inside.push({ in: this.rest(w / L.q, h / L.q), at: [L.q, 0, 0, L.q, 0, 0], seen: Math.min(1, v.rest) });
    if (v.card > 0.01) { const [light, all] = this.peek(w, h, v); inside.unshift(light); inside.push(all); }
    if (v.tray > 0.01 && (this.mode === 'tray' || this.menu.last2)) { const { menu } = this, [under, all] = this.mode === 'tray' && !this.grown ? menu.last2 = menu.draw(w, h, v, this.of(v)) : menu.last2, seen = Math.min(1, v.tray); inside.unshift({ in: under, seen }); inside.push({ in: all, seen }); } else this.menu.last2 = null;
    if (v.pop > 0.01 && this.pop) inside.push({ in: this.popped2(w, h), seen: Math.min(1, v.pop) });
    if (this.holding || v.bar > 0.01) {
      const k = Math.min(1, Math.max(0, (now() - this.barAt) / (this.barMs || 1))), f = this.holding ? k : ease(k), hh = this.holding ? 3 : 4, y = h - (this.holding ? 4 : 9) - hh, x = w / 2 - 28;
      inside.push({ in: [{ box: [x, y, 56, hh], fill: this.key }, { box: [x - 56.5 * (1 - f), y, 56, hh], round: 2, fill: L.accent }], clip: { box: [x, y, 56, hh], round: 2 }, seen: this.holding ? 1 : Math.min(1, v.bar) });
    }
    if (this.hearts.length) inside.push(...this.loves(w));
    // The hop into the edge, and the press: round its middle.
    const g = v.gone || 0, e = g < 0.3 ? g / 0.3 : ((g - 0.3) / 0.7) ** 2, way = (beside ? beside === 'right' : low) ? -1 : 1, far = !g ? 0 : way * (g < 0.3 ? 7 * e : 7 - 97 * e), thin = !g ? 1 : g < 0.3 ? 1 + 0.07 * e : 1.07 - 0.72 * e, long = !g ? 1 : g < 0.3 ? 1 - 0.1 * e : 0.9 + 0.4 * e;
    const sx = v.press * (beside ? long : thin), sy = v.press * (beside ? thin : long), [x, y] = this.corner(w, h), dx = beside ? far : 0, dy = beside ? 0 : far;
    return [{ in: [edge, { in: [...ears, ...back, { in: inside, clip: shape }, ...(this.mode === 'tray' && !this.grown ? this.menu.loose || [] : [])], at: [sx, 0, 0, sy, x + dx + w / 2 * (1 - sx), y + dy + h / 2 * (1 - sy)], seen: Math.min(1, v.on) }], at: [L.k, 0, 0, L.k, 0, 0] }];
  }
  of(v) {
    const { bg, fg, key, pale } = this;
    return { icon, fg, key, pale, bg, accent: this.L.accent, soft: pale ? '#1414169e' : '#ffffff9e', line: this.stuff.line, hover: this.hover, at: v.way || 0, runs: !!this.motion()[0], meter: this.metered === undefined ? 1 : this.metered, sizeOf: measured, face: (kind, wear, a) => this.faces(kind, wear, a), picture: (name, url, n, round) => { this.picture(name, url); return cover(name, measured(url), n, round); } };
  }
  popped2(w, h) { const { items: l, hits } = Pops.page(this, w, h, this.of(this.v)); this.hits = hits; return l; }
  // The small card, under the cover and the face.
  peek(w, h, v) {
    const seen = Math.min(1, v.card), [a] = Card.spots(this, this.size('peek')[0]), of = this.of(v);
    const shows = Card.page(this, this.gp, w, h, of), k = v.flip === undefined ? 1 : v.flip, out = [];
    if (this.mode === 'peek') this.hits = shows.hits;
    if (this.from && k < 1) {
      const { gp, by } = this.from;
      out.push({ in: Card.page(this, gp, w, h, of).items, at: [1, 0, 0, 1, -by * 70 * k, 0], seen: 1 - k }, { in: shows.items, at: [1, 0, 0, 1, by * 90 * (1 - k), 0], seen: k });
    } else out.push(...shows.items);
    out.push(...Card.dots(this, w, h, of));
    return [{ in: Card.glow(this, a, w, h, of), seen }, { in: out, seen }];
  }
  hm(t) { const { L } = this, s = new Date(t).toLocaleTimeString([], { hour: L.hours === '12' ? 'numeric' : '2-digit', minute: '2-digit', ...HOURS[L.hours] }); return L.aside ? s.replace(/[^\d:.]+/g, '') : s; }
  // What is beside the cover and the face, w wide and h high: the time, the sound wave or a mark, a file on its way, an icon that waits.
  rest(w, h) {
    const { L, music, going, focus } = this, out = [], spot = L.style === 'spot', song = C.song(this), file = !spot && going[0], plays = !!(music && music.playing), mid = L.aside ? [w / 2, h - 18] : [w - 18, h / 2];
    if (file) { // round it how far it is, the arrow which way it goes
      const c = L.aside ? [w / 2, h - 18] : [w - 19, h / 2], k = 20 / 24, whole = 2 * Math.PI * 9, arrow = { path: 'M12 16V8.5M8.8 11.5L12 8.2l3.2 3.3', stroke: this.fg, width: 2 };
      out.push({ at: [k, 0, 0, k, c[0] - 10, c[1] - 10], in: [{ circle: [12, 12, 9], stroke: this.key, width: 2.6 }, { path: 'M12 3A9 9 0 0 1 12 21A9 9 0 0 1 12 3', stroke: L.accent, width: 2.6, dash: [Math.max(0.01, whole * file.part), whole * 2] }, file.out ? arrow : { ...arrow, at: [-1, 0, 0, -1, 24, 24] }] });
    }
    const kind = song ? L.right : 'none', hides = spot || file || this.pend || (L.narrow && L.face !== 'none' && (kind === 'dots' || (C.shares(this) && C.faced(this))));
    if (!hides && kind === 'bars') {
      const one = (l) => [{ path: l.map((n, i) => `M${2 + i * 4.3} ${8 - (n - 2.5) / 2}v${n - 2.5}`).join(''), stroke: (!L.private && music.art && music.art === this.art && this.song) || L.accent, width: 2.5 }], turns = plays && !this.hidden && this.motion()[0] && !this.saving && !L.calm && L.waves;
      out.push({ at: [1, 0, 0, 1, mid[0] - 8.5, mid[1] - 8], in: turns ? [{ reel: WAVES.map(one), ms: 1000, name: 'wave' }] : one(WAVES[0]) });
    } else if (!hides && kind === 'pause') out.push(icon(plays ? 'pause' : 'play', mid[0] - 7, mid[1] - 7, 14, this.fg, true));
    else if (!hides && kind === 'dots') for (let i = -1; i < 2; i++) out.push({ circle: [mid[0] + i * 7, mid[1], 1.75], fill: this.fg, seen: 0.85 });
    if (C.lined(this)) {
      const right = w - (this.pend ? 38 : 12), line = { text: this.line || '♪', size: 12.5, weight: 600, fill: this.fg, align: 'middle', seen: this.came2 }, over = this.longer > 0;
      if (!over) out.length = 0, out.push({ ...line, box: [36, 0, right - 36, h] }); else { // its ends fade
        const one = { ...line, align: 'left', box: [36 - this.past * this.longer, 0, this.longer + L.lineWide - 48 + 4, h] }, cut = (l, r, seen) => ({ in: [one], clip: { box: [l, 0, r - l, h] }, seen });
        out.length = 0;
        for (let k = 0; k < 5; k++) out.push(cut(36 + k * 2, 38 + k * 2, (k + 0.5) / 5), cut(right - 10 + k * 2, right - 8 + k * 2, 1 - (k + 0.5) / 5));
        out.push(cut(46, right - 10, 1));
      }
    } else if (!spot && C.bare(this) && !C.timed(this)) out.push(icon('music', L.aside ? w / 2 - 7 : 13, L.aside ? 11 : h / 2 - 7, 14, L.accent));
    const left = focus && this.left, says = spot ? '' : song ? (C.bare(this) && C.timed(this) ? this.hm(Date.now()) : '') : going[0] ? `${Math.round(going[0].part * 100)}%` : focus ? `${focus.kind === 'watch' ? Math.floor(left / 60000) : Math.ceil(left / 60000)}m`
      : C.clocked(this) ? [C.dated(this) && new Date().toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), this.hm(Date.now())].filter(Boolean).join('  ') : '';
    if (says && !C.lined(this)) out.push(L.aside ? { text: says, box: [0, 9, w, 15], size: 10.5, weight: 600, fill: L.accent, align: 'middle' } : { text: says, box: [12, 0, w, h], size: 11.5, weight: 600, fill: L.accent });
    if (this.v.title > 0.01 && music) out.push({ text: music.title, box: [34, 0, Math.max(0, w - 70), h], size: 12, weight: 600, fill: this.fg, align: 'middle', seen: Math.min(1, this.v.title) });
    if (this.pend) {
      const p = this.newest, x = L.aside || spot ? w / 2 - 9.5 : w - 29, y = L.aside ? h - 28.5 : h / 2 - 9.5, at = [1, 0, 0, 1, x, y], n = this.unseen.size, pic = /^data:image\/(png|jpe?g|webp)/.test(p.icon2 || '') ? p.icon2 : '';
      if (pic) { this.picture('news', pic); out.push({ ...cover('news', measured(pic), 19, 6), at }); } else {
        const [name, hue] = sign(p.app, p.pkg);
        out.push({ at, in: [{ box: [0, 0, 19, 19], round: 6, fill: this.pale ? hsl(hue, 52, 87) : hsl(hue, 34, 31) }, icon(name, 2.9, 2.9, 13.2, this.pale ? hsl(hue, 45, 34) : hsl(hue, 78, 86))] });
      }
      if (n > 1) { const t = n > 9 ? '9+' : `${n}`, ww = Math.max(12, t.length * 5.2 + 4); out.push({ box: [x + 25 - ww, y - 4, ww, 12], round: 6, fill: '#ff5a52' }, { text: t, box: [x + 25 - ww, y - 4, ww, 12], size: 8.5, weight: 700, fill: '#ffffff', align: 'middle' }); }
    }
    return out;
  }
}

module.exports = { Island };
