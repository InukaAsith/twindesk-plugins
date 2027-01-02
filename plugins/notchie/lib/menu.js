// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu without a page, for lib/island.js: its tabs along the bottom, the date, the time and the ring, and the pages themselves
// (lib/menu/*.js), as ui/notch.js has them; test/menu.js holds the two together. What is typed (notes, Ask, a search, a task, an
// answer, a time of one's own) needs the page: a click there opens it on that spot.
//   A page: {size(m) → how high it is, or [wide, high], open(m, more), draw(kit, m, x, y, w, h), tick(m) → ms till it is drawn again}
'use strict';

const C = require('./closed.js');
const Card = require('./card.js');
const { Kit } = require('./menu/kit.js');

const PAGES = { music: require('./menu/music.js'), ...require('./menu/board.js'), ...require('./menu/small.js'), notifs: require('./menu/news.js'), devices: require('./menu/devices.js'), shelf: require('./menu/shelf.js'), windows: require('./menu/windows.js'), today: require('./menu/today.js'), notchie: require('./menu/wardrobe.js') };
delete PAGES.slide;
const NAMES = { home: 'Home', music: 'Music', shelf: 'File shelf', windows: 'Windows', devices: 'Devices', notifs: 'Notifications', today: 'Today', ask: 'Ask', clips: 'Clipboard', note: 'Note', rezume: 'ReZume', focus: 'Focus timer', power: 'Batteries', notchie: 'Notchie' };
const COLOURS = { home: '#a9c1ff', music: '#ff8fb1', shelf: '#ffd166', windows: '#7cc4ff', devices: '#8ce99a', notifs: '#ff9d8a', power: '#5fd98a', today: '#ffa27a', ask: '#c3a6ff', notchie: '#ffb0e0', clips: '#6fe0d2', note: '#ffe28a', rezume: '#8fb4ff', focus: '#ff8a80' };
const now = () => performance.now();
const two = (n) => String(n).padStart(2, '0');

class Menu {
  constructor(isle) {
    Object.assign(this, { isle, tab: '', last: '', hover: '', down: null, held: null, slid: null, scrolls: {}, hits: [], wheels: [], shown: null, from: null, roomy: null, turnAt: -999, turned: -999, turning: 0, pulls: null, told: '' });
    // what it is told and the closed one doesn't need
    Object.assign(this, { places: [], placeOn: 'here', farLoud: null, items: [], board: null, blue: null, mixer: null, one: null, alerts: null, cells: [], power: null, hasBattery: false, day: null, rezumeOn: true, own: {}, copies: null, joining: '', targets: [], share: '' });
  }
  get L() { return this.isle.L; }
  get x() { return this.isle; }
  get open2() { return this.isle.mode === 'tray' && !this.isle.grown; }
  get accent() { return (this.L.tabColors && COLOURS[this.tab]) || this.L.accent; }
  ownPage(id) { return this.L.layout.pages.find((p) => p.id === id) || null; }
  name(id) { return this.L.layout.names[id] || NAMES[id] || (this.ownPage(id) || {}).name || ''; }
  sign(id) { return (this.ownPage(id) || {}).icon || this.L.layout.icons[id] || id; }
  part(id) { return this.L.layout.parts[id] || { order: [], off: [] }; }
  off(id, part) { return this.part(id).off.includes(part); }
  page(id = this.tab) { return Object.hasOwn(PAGES, id) ? PAGES[id] : this.ownPage(id) ? PAGES.board : undefined; }
  // Is that one drawn here?
  can(id) { return !!this.page(id); }
  send(t, o = {}) { this.isle.does.send(t, o); }
  redraw() { this.isle.redraw(); }

  // ---- which tab ----
  tabs() { const { offer } = this.isle; return this.L.tabs.filter((id) => this.tab === id || (id === 'rezume' ? !!offer : !['power', 'notchie'].includes(id))); }
  // The one it opens at, as the page picks it.
  pick(id) { const { going, music, offer, count, L } = this.isle; return [id, this.last || L.last, going.length ? 'shelf' : '', music ? 'music' : '', offer ? 'rezume' : '', count ? 'shelf' : '', L.tabs[0]].find((x) => x && L.tabs.includes(x)) || ''; }
  // more: {told (a notification), part, one (a device)}
  show(id, more = {}) {
    const { isle } = this;
    if (!this.can(id)) { this.away(id, more); return; }
    if (more.told !== undefined) this.told = more.told;
    if (id === 'notifs') isle.sawAll();
    if (this.tab === id && !more.again) { if (this.page().open && (more.part || more.told)) this.page().open(this, more); this.redraw(); return; }
    if (!['rezume', 'notchie', 'power'].includes(id)) this.last = id;
    const moves = isle.mode === 'tray' && this.shown && isle.motion()[0];
    this.from = moves ? this.shown : null;
    if (this.page() && this.page().close) this.page().close(this);
    Object.assign(this, { tab: id, hover: '', down: null, slid: null, shown: null });
    for (const k of Object.keys(this.scrolls)) if (k !== 'tabs') delete this.scrolls[k];
    isle.verse = undefined;
    if (moves) { isle.move.wave('turned', 300, (t, v) => { v.turned = t; }); isle.after('turned', 310, () => { this.from = null; this.redraw(); }); }
    this.send('tab', { id });
    if (id !== 'today' && this.L.topClock && this.L.ring === 'tasks' && !this.day) this.days();
    if (this.page().open) this.page().open(this, more);
    this.inView();
    if (isle.mode === 'tray') this.again();
  }
  // The pill may be smaller than it was, with the pointer now beside it: all of the old size counts till it has been on the new one.
  keep(fn) {
    const { isle } = this, was = isle.mode === 'tray' ? isle.reach('tray') : null;
    fn();
    if (!was || isle.mode !== 'tray' || isle.grown) return;
    this.roomy = null;
    const is = isle.reach('tray');
    this.roomy = was.w > is.w || was.h > is.h ? { w: Math.max(was.w, is.w), h: Math.max(was.h, is.h) } : null;
  }
  // That one is the page's: it takes over there.
  away(id, more = {}) { this.isle.hand({ tab: id, ...more }, this.L.aside ? null : { w: 464, h: this.headroom() + 214 + (['today', 'notchie', 'notifs', 'devices'].includes(id) ? 44 : 0) }); }
  close() { if (this.page() && this.page().close) this.page().close(this); Object.assign(this, { tab: '', hover: '', down: null, held: null, slid: null, shown: null, from: null, roomy: null, hits: [], wheels: [], pulls: null }); this.scrolls = {}; }
  // Something in it is another way: drawn again, and another size only when it needs one.
  again() { const { isle } = this; if (isle.mode !== 'tray' || isle.grown) return; if (this.key() !== this.sized) isle.go('tray'); else { isle.tick(); isle.sing(); isle.redraw(); } }

  // ---- sizes, as the page's sizeOf() and spots() ----
  headroom() { return this.L.topClock || this.L.face !== 'none' ? 46 : 14; }
  get beside() { const { isle, L } = this; return !!(isle.sings && !L.aside && !this.off('music', 'lyrics') && (L.beside || L.high)); }
  get under() { return this.isle.sings && !this.beside && !this.off('music', 'lyrics'); }
  size() {
    const { L } = this, at = this.page().size(this), [w, h] = Array.isArray(at) ? at : [464, at];
    if (L.aside) return [436, this.isle.h - 2 * C.RIM(L), 30];
    const high = L.high ? Math.max(L.high, this.tab === 'music' ? h : 0) : h;
    return [w, this.headroom() + high, 30];
  }
  spots(w) {
    const { L } = this, face = L.face === 'none' ? 0 : 1, page = this.page(), own = page.spots && page.spots(this, w);
    return own || [[w / 2 - 20, 4, 0.2, 0], [w / 2 - 46, 21.2, 1.1, face]];
  }
  reach() { return this.roomy || C.reach(this.isle, 'tray', this.size()); }

  key() { const s = this.size(); return JSON.stringify([s, this.spots(s[0])]); }
  // A shortcut to a part of the page that is open. → did it turn?
  turn(part, one) { const p = this.page(); return !!(p.turn && p.turn(this, part, one)); }
  // The next line is sung: under the cover it comes up, beside it all of them move.
  sung(from, to) {
    const { isle } = this;
    if (this.beside) { const d = this.verseHigh && from !== undefined && from !== null ? (this.verseHigh(from) + this.verseHigh(to)) / 2 * Math.sign(to - from) : 0; isle.move.wave('verse', 460, (_t, v, k) => { v.verse = -d * (1 - k) ** 3; }); } else { isle.came2 = 0; isle.move.wave('came', 260, (_t, _v, k) => { isle.came2 = 1 - (1 - k) ** 3; }); isle.after('came', 280, () => { isle.came2 = 1; isle.redraw(); }); }
  }

  // ---- the drawing ----
  // → [what is under the cover and the face, what is over them]; w and h as they are now
  draw(w, h, v, of) {
    const k = new Kit(this, { ...of, accent: this.accent }), { L } = this, top = this.headroom(), page = this.page(), t = v.turned === undefined ? 1 : v.turned;
    const at = [22, top, w - 44, h - top - 46];
    k.clip = [0, 0, w, h];
    k.add(...(page.under ? page.under(k, this, w, h) : []));
    const under = k.items; k.items = [];
    const covered = !!(page.covers && page.covers(this)), inside = covered ? [] : k.apart(() => page.draw(k, this, ...at));
    this.shown = inside;
    if (this.from && t < 1) {
      if (t < 0.12) k.add({ in: this.from, seen: 1 - t / 0.12 });
      const go = 1 - Math.min(1, t / 0.26);
      k.add({ in: inside, at: [1, 0, 0, 1, 0, 6 * go * go], seen: Math.min(1, Math.max(0, (t - 0.04) / 0.2)) });
    } else k.add(...inside);
    if (!covered) { this.strip(k, w, h); if (L.topClock) this.clock(k, w); if (L.custom) this.lock(k, w, h); }
    if (page.over) page.over(k, this, w, h);
    this.hits = k.hits; this.wheels = k.wheels; this.loose = page.free ? k.apart(() => page.free(k, this)) : [];
    return [under, k.items];
  }
  strip(k, w, h) {
    const { L } = this, { stuff } = this.isle, l = this.tabs(), x = 22, y = h - 38, wide = w - 44 - (L.custom ? 24 : 0);
    const sizes = l.map((id) => (id === this.tab ? 16 + 6 + k.wide(this.name(id), 12, 600) + 22 : 34)), all = sizes.reduce((n, s) => n + s + 4, -4), glass = stuff.glass && (stuff.shot || L.apple) && !k.pale;
    this.stripAt = { left: sizes.slice(0, Math.max(0, l.indexOf(this.tab))).reduce((n, s) => n + s + 4, 0), w: sizes[l.indexOf(this.tab)] || 0, wide, all };
    const s = this.scrolls.tabs; if (s && this.placed) { s.at = s.to = this.middle(); }
    k.scroll('tabs', x, y, wide, 28, (from) => {
      let at = from + Math.max(0, (wide - all) / 2);
      l.forEach((id, i) => {
        const on = id === this.tab, sw = sizes[i], l2 = at, ink = glass ? (on ? '#ffffff' : '#ffffffeb') : !on ? k.soft : L.tabColors && !k.pale ? this.accent : k.fg;
        if (k.seenX(l2, sw)) k.button(`tab ${id}`, l2, y, sw, 28, () => this.keep(() => this.show(id)), () => {
          if (on) { k.box(l2, y, sw, 28, 14, glass ? '#12121680' : k.key); if (glass) k.rim(l2, y, sw, 28, 14, '#ffffff24', 1); k.icon(this.sign(id), l2 + 10, y + 6, 16, ink).text(this.name(id), l2 + 32, y, sw - 43, 28, 12, ink, { weight: 600 }); } else k.mid(this.sign(id), l2, y, 34, 28, 16, ink);
          if (id === 'rezume' && this.isle.offer) k.add({ circle: [l2 + sw - 10, y + 7, 3], fill: this.accent });
        }, { tab: id });
        at += sw + 4;
      });
      return all;
    }, { across: true });
    k.wheels[k.wheels.length - 1].tabs = true;
  }
  // The strip is short, and scrolls: the open one stands in its middle.
  middle() { const a = this.stripAt; return a ? Math.max(0, Math.min(a.all - a.wide, a.left - (a.wide - a.w) / 2)) : 0; }
  inView() { this.placed = true; this.isle.after('strip', 400, () => { this.placed = false; }); }
  lock(k, w, h) { const on = this.L.locked; k.round('lock', on ? 'lock' : 'unlock', w - 42, h - 38, 28, 15, on ? this.accent : k.soft, () => this.send('lock', { on: !this.L.locked }), { hover: k.key }); }
  // The date, the time and what its ring shows.
  clock(k) {
    const { L, isle } = this, d = new Date(), cell = L.ring === 'battery', own = this.battery()[0], any = own || this.cells[0], x0 = 24;
    let x = x0;
    if (L.ring !== 'off' && !(cell && !any)) {
      const charging = cell && any.charging, low = cell && !any.charging && any.level <= 0.2, n = charging ? 19 : 17, s = n / 20, whole = 2 * Math.PI * 7.5, width = charging ? 2.2 : 3;
      const l = L.ring === 'tasks' ? this.tasksOn(this.dayKey(d)) : [], part = cell ? any.level : L.ring === 'tasks' ? (l.length ? l.filter((z) => z.done).length / l.length : 0) : (d.getHours() * 60 + d.getMinutes()) / 1440;
      k.add({ at: [s, 0, 0, s, x, 23 - n / 2], in: [{ circle: [10, 10, 7.5], stroke: k.key, width }, part > 0.002 && { path: 'M10 2.5A7.5 7.5 0 0 1 10 17.5A7.5 7.5 0 0 1 10 2.5', stroke: charging ? '#37c871' : low ? '#ff5a52' : this.accent, width, ends: 'flat', dash: [whole * Math.min(1, part), whole * 2] },
        cell && !own && { circle: [10, 23, 2], fill: k.fg }, charging && { path: 'M11.3 4.8 6.8 10.9h2.7l-.8 4.3 4.5-6.1h-2.7z', fill: '#ffd84a' }].filter(Boolean) });
      x += n + 6;
    }
    const date = Card.dateOf(d), dw = k.wide(date, 12.5, 400, true);
    k.text(date, x, 0, dw + 2, 46, 12.5, k.fg, { even: true }); x += dw + 9;
    for (const [s, small] of Card.timed(isle, d)) { const n = small ? 9.5 : 12.5, tw = k.wide(s, n, 600, true); k.text(s, x, 0, tw + 2, 46, n, k.fg, { weight: 600, even: true, ...(small && { seen: 0.7 }) }); x += tw; }
    if (cell && any) k.hit('now', x0, 0, x - x0, 46, () => this.keep(() => this.show(this.tab === 'power' ? (L.tabs.includes(this.last) ? this.last : L.tabs[0]) : 'power')));
  }

  // This computer's own, where it has one.
  battery() { return this.hasBattery && this.power ? [{ name: 'This computer', level: this.power.level / 100, charging: !!this.power.charging }] : []; }
  // The app's picture of a notification on its page.
  iconOf(x) { return ((this.alerts && this.alerts.icons) || {})[x.device ? x.app : x.id] || ''; }

  // ---- days, for Today and the ring ----
  dayKey(t) { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }
  tasksOn(key) { const today = this.dayKey(Date.now()); return ((this.day && this.day.tasks) || []).filter((x) => x.day === key || (key === today && !x.done && x.day < today)); }
  firstDay() { const { week } = this.L; if (week !== 'auto') return { mon: 1, sun: 0, sat: 6 }[week]; try { const l = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale), w = l.getWeekInfo ? l.getWeekInfo() : l.weekInfo; return w.firstDay % 7; } catch (_) { return 1; } }
  grid(by = 0) {
    const n = new Date(), first = new Date(n.getFullYear(), n.getMonth() + by, 1), back = (first.getDay() - this.firstDay() + 7) % 7, many = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return { first, days: Array.from({ length: Math.ceil((back + many) / 7) * 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i + 1 - back)) };
  }
  days(by = 0) { const { days: l } = this.grid(by), end = l[l.length - 1]; this.send('days', { from: +l[0], to: +new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1) }); }

  // ---- what it is told ----
  hear(m) {
    switch (m.t) {
      case 'music': if (m.places) { this.places = m.places; this.placeOn = m.on; if (!(this.slid && this.slid.key === 'volume')) this.farLoud = Number.isFinite(m.level) ? m.level : null; } break;
      case 'shelf': if (m.items) this.items = m.items; else if (!m.count) this.items = []; break;
      case 'windows': this.board = m.board; break;
      case 'bluetooth': this.blue = m; break;
      case 'mixer': this.mixer = m; break;
      case 'notifs': this.alerts = m; if (!m.list.some((x) => x.id === this.told)) this.told = ''; break;
      case 'cells': this.cells = m.cells; break;
      case 'battery': this.hasBattery = m.has; if (m.now !== undefined) this.power = m.now; break;
      case 'today': this.day = m; break;
      case 'rezume': if (m.on !== undefined) this.rezumeOn = m.on; break;
      case 'board': if (m.id !== this.tab) return; this.own = m.now; break;
      case 'clips': this.copies = m; break;
      case 'joining': this.joining = m.id; break;
      case 'targets': this.targets = m.devices; this.share = m.share; break;
      case 'look': if (m.look.last) this.last = m.look.last; break;
      case 'sound': case 'going': case 'focus': case 'devices': case 'glance': case 'lyrics': break;
      default: if (!['detail', 'said'].includes(m.t)) return;
    }
    const page = this.open2 && this.page();
    if (!page) return;
    if (page.hear) page.hear(this, m);
    this.soon();
  }
  soon() { if (this.later) return; this.later = setTimeout(() => { this.later = 0; if (this.open2 && this.isle.win) this.again(); }, 0); }
  tick() { const p = this.page(); return (p && p.tick && p.tick(this)) || 60050 - (Date.now() % 60000); }

  // ---- the pointer: x and y from the menu's corner ----
  at(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) { const { box: [l, t, w, h] } = this.hits[i]; if (x >= l && x < l + w && y >= t && y < t + h) return this.hits[i]; } return null; }
  in(k, x, y) { const [l, t, w, h] = k.box; return x >= l && x < l + w && y >= t && y < t + h; }
  on(e, x, y) {
    if (e.type === 'move' || e.type === 'enter') {
      if (this.held) { this.pull(x, y, e); return; }
      const on = this.at(x, y), key = on ? on.key : '';
      if (key !== this.hover) { this.hover = key; if (on && on.over) on.over(); if (on && on.tab && !this.can(on.tab)) this.isle.does.fetch(); this.redraw(); }
    } else if (e.type === 'down' && e.button === 0) {
      const on = this.at(x, y);
      this.held = { on, x, y, moved: false };
      if (on) { this.down = on.key; if (on.slide) this.slideTo(on, on.slide(x), false); this.redraw(); }
    } else if (e.type === 'up' && e.button === 0) {
      const h = this.held; this.held = null; this.down = null;
      if (!h) return;
      if (h.on && h.on.slide) { this.slideTo(h.on, this.slid ? this.slid.v : h.on.value, true); return; }
      if (h.moved && h.on && h.on.pulled) { h.on.pulled(x, y, 'end'); this.redraw(); return; }
      const on = this.at(x, y);
      this.redraw();
      if (h.on ? on && on.key === h.on.key && on.go : !on) { if (h.on) on.go(e, x, y); else this.isle.pokes(e); }
    } else if (e.type === 'wheel') this.wheel(e, x, y);
  }
  // Held and moved: a slider, or what can be pulled out of its place.
  pull(x, y, e) {
    const h = this.held, { on } = h;
    if (!on) return;
    if (on.slide) { this.slideTo(on, on.slide(x), false); return; }
    if (!h.moved && Math.hypot(x - h.x, y - h.y) < 6) return;
    if (on.pulled) { const first = !h.moved; h.moved = true; this.down = null; on.pulled(x, y, first ? 'start' : 'move', e); this.redraw(); }
  }
  let() { const h = this.held; this.held = null; this.down = null; if (h && h.moved && h.on && h.on.pulled) h.on.pulled(-1e4, -1e4, 'end'); }
  // It shows where it was put till what it moves has said so itself.
  slideTo(on, v, done) {
    this.slid = { key: on.key, v };
    const so = on.set(v, done) === true; // (done for good)
    if (so) { this.slid = null; this.isle.stop('slid'); } else if (done) this.isle.after('slid', 900, () => { this.slid = null; this.redraw(); }); else this.isle.stop('slid');
    this.redraw();
  }
  // Over a slider it is that one; up and down a list's own, which stops at its ends; over the strip of icons, or to the side, the next tab.
  wheel(e, x, y) {
    const { isle } = this, t = now(), side = isle.sideways(e, t), by = side ? e.dx : e.dy, here = this.wheels.filter((w) => this.in(w, x, y)).reverse(), slider = !side && here.find((w) => w.slider);
    if (!side) {
      const on = slider ? this.hits.find((z) => z.key === slider.slider) : this.at(x, y);
      if (on && on.slide && by) {
        const was = this.slid && this.slid.key === on.key ? this.slid.v : on.value, v = Math.min(1, Math.max(0, was - Math.sign(by) * ((slider && slider.by) || Math.min(0.05, Math.max(0.01, Math.abs(by) / 2000)))));
        if (v === was) return;
        this.slid = { key: on.key, v }; on.set(v, false); isle.after('rolled', 180, () => { if (on.set(v, true) === true) this.slid = null; this.redraw(); }); isle.after('slid', 900, () => { this.slid = null; this.redraw(); }); this.redraw();
        return;
      }
      const own = here.find((w) => w.roll);
      if (own) { own.roll(by, t); return; }
    }
    for (const w of here) {
      const s = w.scroll && !w.tabs && this.scrolls[w.scroll];
      if (!s || s.most < 1 || (side && !s.across) || (by > 0 ? s.to >= s.most - 1 : s.to <= 0)) continue;
      this.turnAt = t; this.scroll(w.scroll, s.to + by, Math.abs(by) >= 40);
      return;
    }
    const parts = here.find((w) => w.next);
    if (!side && !here.some((w) => w.tabs) && !parts) return;
    if (!here.some((w) => w.tabs) && this.page().reads && this.page().reads(this)) return;
    const pause = t - this.turnAt; this.turnAt = t;
    if (pause > 200) this.turning = 0; else if (t - this.turned < 260) return; // one flick of a touchpad is one tab
    this.turning += by;
    if (Math.abs(this.turning) < 50) return;
    const way = Math.sign(this.turning), l = this.tabs(); this.turning = 0;
    if (parts) { this.turned = t; this.keep(() => parts.next(way)); return; }
    const to = l[l.indexOf(this.tab) + way]; this.turned = t;
    if (to) this.keep(() => this.show(to));
  }
  scroll(id, to, smooth) {
    const s = this.scrolls[id], { isle } = this;
    if (!s) return;
    s.to = Math.min(s.most, Math.max(0, to));
    const from = s.at, name = `scroll ${id}`;
    if (!smooth || !isle.motion()[0]) { isle.move.calm(name); s.at = s.to; this.redraw(); return; }
    isle.move.wave(name, 170, (_t, _v, k) => { s.at = from + (s.to - from) * (1 - (1 - k) ** 3); });
    isle.after(name, 190, () => { s.at = s.to; this.redraw(); });
  }
  // The right button: what is under it goes, or the song. True when there was something.
  right(x, y) { const on = this.at(x, y); for (let i = this.hits.length - 1; i >= 0; i--) if (this.hits[i].right && this.in(this.hits[i], x, y)) { this.hits[i].right(); return true; } if (on && on.right) return true; if (this.tab === 'music' && this.isle.music) { this.isle.does.unplay(); return true; } return false; }
}

module.exports = { Menu, PAGES, NAMES, COLOURS };
