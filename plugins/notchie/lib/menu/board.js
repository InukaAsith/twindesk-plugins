// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's Home page and the pages of one's own, for lib/menu.js: the Deck's widgets and actions on four columns, as ui/notch.js
// draws them (BOARD, drawHome, drawBoard).
'use strict';

const Card = require('../card.js');
const { LINE, SUB, picture } = require('./kit.js');
const { sign, hsl } = require('../signs.js');

const ROW = 52, GAP = 6, HUE = { rezume: 250 };
const flat = (s) => String(s || '').replace(/\s+/g, ' ');
const quiet = (k, s, x, y, w, h, more) => k.text(s, x, y + (h - SUB) / 2, w, SUB, 12, k.soft, more);
// A bold line over a small one, in the middle.
function pair(k, a, b, x, y, w, h) { const top = y + (h - LINE - (b ? SUB : 0)) / 2; k.text(a, x, top, w, LINE, 13, k.fg, { weight: 600 }).text(b, x, top + LINE, w, SUB, 12, k.soft); }
// A slider with its sign, in a line of its own.
function slide(k, key, name, icon, level, set, x, y, w, h, { pad = 12, what = 0, on = k.accent, by } = {}) {
  k.icon(icon, x + pad, y + (h - 16) / 2, 16, k.fg);
  let at = x + pad + 26; const end = x + w - pad;
  if (name) { const nw = what || Math.min(k.wide(name, 12.5), Math.max(0, (end - at - 10) / 2)); k.text(name, at, y, nw, h, 12.5, k.fg); at += nw + 10; }
  k.slider(key, at, y + (h - 16) / 2, end - at, 16, level, set, { on });
  k.steps(x, y, w, h, key, by);
}

const BITS = {
  clock(k, m, x, y, w, h) {
    const now = Date.now(), top = y + (h - 25 - SUB) / 2; let at = x + 13;
    for (const [s, small] of Card.timed(m.isle, now)) { const n = small ? 10.5 : 21, tw = k.wide(s, n, 600, true); k.text(s, at, top + (small ? 0.365 * (21 - n) : 0), tw + 2, 25, n, k.fg, { weight: 600, even: true, ...(small && { seen: 0.7 }) }); at += tw; }
    k.text(Card.dateOf(now), x + 13, top + 25, w - 26, SUB, 12, k.soft);
  },
  media(k, m, x, y, w, h) {
    const { music } = m.isle, { L } = k;
    if (!music) { quiet(k, 'Nothing is playing', x + 13, y, w - 26, h); return; }
    if (picture(music.art) && !L.private) k.picture('art', music.art, x + 9, y + 7, 38, 9); else k.box(x + 9, y + 7, 38, 38, 9, k.key).mid('music', x + 9, y + 7, 38, 38, 18, k.fg);
    pair(k, L.private ? 'Music' : music.title, L.private ? '' : music.artist || music.app || '', x + 57, y, w - 57 - 9 - 3 * 42, h);
    ['prev', 'toggle', 'next'].forEach((a, i) => k.round(`media ${a}`, a === 'toggle' ? (music.playing ? 'pause' : 'play') : a, x + w - 9 - 32 - (2 - i) * 42, y + 10, 32, 16, k.fg, () => { if (a === 'toggle') m.isle.toggles(); else m.isle.does.skip(a); }, { hover: k.key }));
  },
  cpu: (k, m, ...at) => gauge(k, m.own.load && m.own.load.cpu, 'CPU', ...at),
  memory: (k, m, ...at) => gauge(k, m.own.load && m.own.load.memory, 'Memory', ...at),
  battery(k, m, x, y, w, h) {
    const l = [...m.battery(), ...m.cells].slice(0, 2);
    if (!l.length) { quiet(k, 'No battery to show', x + 13, y, w - 26, h); return; }
    l.forEach((c, i) => { const top = y + (h - l.length * 19) / 2 + i * 19, wide = k.cell(c.level, c.charging, x + w - 13, top, 19); k.text(c.name, x + 13, top, w - 26 - wide - 8, 19, 12, k.fg); });
  },
  volume(k, m, x, y, w, h) { const { sound } = m.isle; if (sound && sound.level !== null) slide(k, 'volume', '', 'loud', sound.level, (v) => m.isle.setSound(v), x, y, w, h); else quiet(k, 'No volume here', x + 13, y, w - 26, h); },
  brightness(k, m, x, y, w, h) { const l = m.own.bright || []; if (l.length) slide(k, 'bright', '', 'sun', l[0].level, (level) => { for (const d of l) { d.level = level; m.send('bright', { id: d.id, level }); } }, x, y, w, h); else quiet(k, m.own.bright ? 'No screen to dim' : 'Brightness', x + 13, y, w - 26, h); },
  mixer(k, m, x, y, w, h) {
    const l = m.own.mixer || [], cw = (w - 22) / 2, rows = Math.ceil(l.length / 2), top = y + (h - rows * 36) / 2;
    if (!l.length) { quiet(k, 'No app is playing sound', x + 14, y, cw - 8, h); return; }
    l.forEach((a, i) => slide(k, `mix ${a.name}`, a.name, 'loud', a.level, (level) => { a.level = level; m.send('mix', { name: a.name, level }); }, x + 6 + (i % 2) * (cw + 10), top + Math.floor(i / 2) * 36, cw, 36, { pad: 7, what: (cw - 14) * 0.38 }));
  },
  event(k, m, x, y, w, h) { const n = m.isle.glance && m.isle.glance[0]; pair(k, n ? (k.L.private ? 'An event' : n.title) : 'Nothing planned', n ? Card.nextIn(m.isle, n) : Card.dateOf(Date.now()), x + 13, y, w - 26, h); },
  focus: {
    go: (m) => { const { focus } = m.isle; m.send('focus', { a: !focus ? 'start' : focus.running ? 'pause' : 'go' }); },
    draw(k, m, x, y, w, h) { const { focus, left } = m.isle; pair(k, focus ? Card.clock(left / 1000) : 'Focus', !focus ? `${k.L.minutes.focus} minutes` : focus.running ? 'Pause' : 'Go on', x + 13, y, w - 26, h); },
  },
  devices(k, m, x, y, w, h) {
    const l = m.isle.devs.filter((d) => d.connected);
    if (!l.length) { quiet(k, 'No device is connected', x + 9, y, w - 18, h); return; }
    k.scroll('chips', x, y, w, h, (from) => {
      let at = from + 9;
      for (const d of l) {
        const has = d.battery !== null, s = `${d.battery}%`, tail = has ? 6 + k.wide(s, 12, 600) : 0, icon = d.phone ? 'phone' : 'computer', wide = k.pillWide(d.name, icon) + tail;
        k.pill(`chip ${d.id}`, d.name, '', at, y + 12, () => m.keep(() => m.show('devices', { part: 'one', one: d.id })), { icon, w: wide, tail: has && ((tx) => k.text(s, tx, y + 12, 60, 28, 12, k.soft, { weight: 600 })) });
        at += wide + 6;
      }
      return at - 6 + 9 - from;
    }, { across: true, round: 14 });
  },
  note: {
    go: (m) => m.keep(() => m.show('note')),
    draw(k, m, x, y, w, h) { const l = k.lines(k.L.private ? 'Hidden in Privacy mode' : m.own.note || 'No note yet', w - 26, 12.5, 400, 2); k.para(l, x + 13, y + (h - l.length * 16.875) / 2, w - 26, 16.875, 12.5, k.fg); },
  },
};
function gauge(k, v, label, x, y, w, h) {
  const part = Math.min(1, (v || 0) / 100), whole = 2 * Math.PI * 15, s = 34 / 36;
  k.add({ at: [s, 0, 0, s, x + 8, y + (h - 34) / 2], in: [{ circle: [18, 18, 15], stroke: k.key, width: 4 }, part > 0.001 && { path: 'M18 3A15 15 0 0 1 18 33A15 15 0 0 1 18 3', stroke: k.accent, width: 4, dash: [whole * part, whole * 2] }].filter(Boolean) });
  k.text(v === null || v === undefined ? '–' : `${v}`, x + 8, y, 34, h, 11.5, k.fg, { weight: 600, align: 'middle', even: true }).text(label, x + 49, y, w - 57, h, 11.5, k.soft);
}

// A line of Home: an app's or its own sign, and two lines beside it.
function brief(k, m, r, x, y, w, h) {
  const sy = y + (h - 30) / 2;
  if (r.app) k.app(`h-${r.id}`, r.app.app, r.app.icon2, r.app.pkg, x + 11, sy, 30, 9, 18); else k.signed(r.icon, HUE[r.id], x + 11, sy, 30, 9, 15);
  k.text(r.title, x + 51, y + (h - 32) / 2, w - 62, 17, 13, k.fg, { weight: 600 }).text(r.text, x + 51, y + (h - 32) / 2 + 17, w - 62, 15, 11.5, k.soft);
}
const HOME = {
  clock: (m) => [{ w: 2, draw: BITS.clock }, { w: 2, draw: BITS.event, go: () => m.keep(() => m.show('today')) }],
  rezume: ({ isle, L }) => (isle.offer ? [{ w: 4, press: true, row: { id: 'rezume', icon: 'rezume', title: L.private ? 'Go on here' : isle.offer.title, text: isle.offer.app ? `Go on here, from ${isle.offer.app}` : 'Go on here' }, tab: 'rezume' }] : []),
  notif(m) {
    const p = m.isle.newest, last = m.alerts && !m.L.private && m.alerts.list && m.alerts.list[0];
    if (p) return [{ w: 4, press: true, row: { id: 'notif', app: p, title: p.title, text: flat(p.text || p.app) }, tab: 'notifs', told: p.id, news: p.id }];
    return last ? [{ w: 4, press: true, row: { id: 'notif', app: { app: last.appName, icon2: m.iconOf(last), pkg: last.app }, title: last.title || last.appName, text: flat(last.text || last.appName) }, tab: 'notifs', told: last.id }] : [];
  },
  media: (m) => (m.isle.music ? [{ w: 4, draw: BITS.media }] : []),
  focus: (m) => (m.isle.focus ? [{ w: 4, draw: BITS.focus.draw, press: true, go: BITS.focus.go }] : []),
  devices: (m) => (m.isle.devs.some((d) => d.connected) ? [{ w: 4, draw: BITS.devices }] : []),
};
const homes = (m) => m.part('home').order.filter((p) => !m.off('home', p)).flatMap((p) => HOME[p](m));
function owns(m) {
  const p = m.ownPage(m.tab);
  return (p ? p.items : []).map((x) => {
    const w = Math.min(4, x.w), bit = x.k === 'widget' && BITS[x.what];
    if (!bit) return { w, press: true, action: x, go: () => m.send('press', { page: p.id, item: x.id }) };
    return { w, ...(bit.draw ? { press: true, draw: bit.draw, go: bit.go } : { draw: bit }), ...(x.what === 'mixer' && { high: Math.max(1, Math.ceil(((m.own.mixer || []).length || 1) / 2)) }) };
  });
}
// Where each goes, as a page's grid puts them: on from the last one, where there is room. → [column, row]
function places(l) {
  const taken = new Set(); let c = 0, r = 0;
  return l.map(({ w, high = 1 }) => {
    const free = () => { for (let i = 0; i < w; i++) for (let n = 0; n < high; n++) if (taken.has(`${c + i},${r + n}`)) return false; return true; };
    while (c + w > 4 || !free()) { c++; if (c + w > 4) { c = 0; r++; } }
    const at = [c, r];
    for (let i = 0; i < w; i++) for (let n = 0; n < high; n++) taken.add(`${c + i},${r + n}`);
    c += w;
    return at;
  });
}
const rows = (l) => { let n = 0, at = 4; for (const { w, high } of l) { if (at + w > 4) { n++; at = 0; } at += w; if (high) { n += high - 1; at = 4; } } return n; };
const size = (l) => 46 + Math.min(4, Math.max(2, rows(l))) * 58 + 4;
function draw(k, m, l, x, y, w, h) {
  const at = places(l), col = (w - 3 * GAP) / 4, all = l.reduce((n, b, i) => Math.max(n, at[i][1] + (b.high || 1)), 0);
  k.scroll('page', x, y, w, h, (top) => {
    l.forEach((b, i) => {
      const bx = x + at[i][0] * (col + GAP), by = top + at[i][1] * (ROW + GAP), bw = b.w * col + (b.w - 1) * GAP, bh = (b.high || 1) * (ROW + GAP) - GAP, key = `bit ${i}`;
      if (!k.seen(by, bh)) return;
      const inside = (over) => {
        k.box(bx, by, bw, bh, 14, over && b.press ? k.key : k.line);
        if (b.row) brief(k, m, b.row, bx, by, bw, bh); else if (b.draw) b.draw(k, m, bx, by, bw, bh); else {
          const name = b.action.label || b.action.action, t2 = by + (bh - 18 - 3 - 15.525) / 2, tw = Math.min(bw - 12, k.wide(name, 11.5, 600));
          k.icon(b.action.icon || 'bolt', bx + bw / 2 - 9, t2, 18, k.accent).text(name, bx + (bw - tw) / 2, t2 + 21, tw + 1, 15.525, 11.5, k.fg, { weight: 600 });
        }
      };
      const go = b.tab ? () => m.keep(() => { m.show(b.tab, { told: b.told }); if (b.news) m.isle.saw(b.news); }) : b.go && (() => b.go(m));
      if (b.press) k.button(key, bx, by, bw, bh, go, inside, b.news && { right: () => m.isle.saw(b.news) }); else { if (go) k.hit(key, bx, by, bw, bh, go); inside(false); }
    });
    return Math.max(0, all * (ROW + GAP) - GAP);
  });
}
const counts = (m, l) => (m.isle.focus && m.isle.focus.running && l ? 1000 : 0);

module.exports = {
  home: { size: (m) => size(homes(m)), draw: (k, m, ...at) => draw(k, m, homes(m), ...at), tick: (m) => counts(m, !m.off('home', 'focus')) },
  board: {
    size: (m) => size(owns(m)), open(m) { m.own = {}; }, tick: (m) => counts(m, owns(m).some((b) => b.draw === BITS.focus.draw)),
    draw(k, m, x, y, w, h) { const l = owns(m); if (l.length) draw(k, m, l, x, y, w, h); else k.none('Add widgets and actions in Notchie’s settings, under Pages', x, y, w, h); },
  },
  slide,
};
