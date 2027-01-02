// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The small card without a page: its pages, sizes, what is on them and what a click there does. The same as the page has it (ui/notch.js:
// gpages, firstPage, cardSize, drawGlance…), for lib/island.js; test/closed.js holds the two together. The shelf's page
// needs the real one (can()).
// x: {L, music, focus, left, going, unseen, offer, devs, came, glance, count, gp, greeting, wide(text, size, weight, even), …}
'use strict';

const C = require('./closed.js');
const { sign, hsl } = require('./signs.js');

const GP = ['home', 'music', 'focus', 'live'];
const HOURS = { 24: { hourCycle: 'h23' }, 12: { hour12: true } };
const HUE = { going: 44, rezume: 250, clock: 12, devices: 152 };
const can = (x) => !(x.L.cardShelf && x.count && x.L.tabs.includes('shelf'));

const hm = (x, t) => new Date(t).toLocaleTimeString([], { hour: x.L.hours === '12' ? 'numeric' : '2-digit', minute: '2-digit', ...HOURS[x.L.hours] });
const dateOf = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const clock = (sec) => { const s = Math.max(0, Math.round(sec)), two = (n) => String(n).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`; };
const greet = (h = new Date().getHours()) => (h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 22 ? 'Good evening' : 'Sweet dreams');
// The time and its AM or PM, which is small beside it: [text, small?][]
function timed(x, t) {
  const s = hm(x, t), p = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', ...HOURS[x.L.hours] }).formatToParts(t).find((y) => y.type === 'dayPeriod'), at = p ? s.indexOf(p.value) : -1;
  if (at < 0) return [[s, false]];
  const a = s.slice(0, at), z = s.slice(at + p.value.length), l = a.trimEnd(), r = z.trimStart();
  return [[l, false], [a.slice(l.length) + p.value + z.slice(0, z.length - r.length), true], [r, false]].filter(([y]) => y);
}

// ---- its lines: {id, part, title, text, icon | app} ----
const nextIn = (x, n) => { const now = Date.now(), mins = Math.round((n.at - now) / 60000); return !n.at ? 'To do' : mins > 0 ? (mins < 60 ? `In ${mins} min` : `At ${hm(x, n.at)}`) : n.end > now ? `Now, until ${hm(x, n.end)}` : `Since ${hm(x, n.at)}`; };
const unread = (x) => (x.L.cardNews && !x.L.private ? [...x.unseen.values()].reverse() : []);
const newsRow = (p) => ({ id: 'notif', news: p.id, part: 'notif', app: p, title: p.title, text: `${p.text || p.app || ''}`.replace(/\s+/g, ' ') });
function nextRow(x) { const n = x.glance && x.glance[0], more = x.glance ? x.glance.length - 1 : 0; return n && { id: 'next', part: 'clock', icon: 'today', title: x.L.private ? (n.task ? 'A task' : 'An event') : n.title, text: [nextIn(x, n), more > 0 && `${more} more today`].filter(Boolean).join(', ') }; }
const goingRow = (x, g) => ({ id: `g-${g.id}`, part: 'going', icon: g.out ? 'share' : 'keep', title: `${x.L.private ? (g.out ? 'Sending' : 'Receiving') : g.files > 1 ? `${g.files} files` : g.name}, ${Math.round(g.part * 100)}%`, text: [g.to && `${g.out ? 'To' : 'From'} ${g.to}`, g.left && (g.left < 60 ? `${g.left} s left` : `${Math.round(g.left / 60)} min left`)].filter(Boolean).join(', ') || (g.out ? 'Sending' : 'Receiving') });
const offerRow = (x) => ({ id: 'rezume', part: 'rezume', icon: 'rezume', title: x.L.private ? 'Go on here' : x.offer.title, text: x.offer.app ? `Go on here, from ${x.offer.app}` : 'Go on here' });
const deviceRow = (d) => ({ id: `d-${d.id}`, part: 'devices', icon: d.phone ? 'phone' : 'computer', title: d.name, text: [d.battery !== null && `${d.battery}%`, d.charging ? 'charging' : 'connected'].filter(Boolean).join(', ').replace(/^c/, 'C') });
const homeRows = (x) => { const l = unread(x).slice(0, 2).map(newsRow), n = nextRow(x); return l.length ? l : n ? [n] : []; };
const titled = (x) => (x.L.private ? 'Music' : x.music.title);
const liveRows = (x) => (x.L.cardLive ? [...x.going.map((g) => goingRow(x, g)), ...(x.offer ? [offerRow(x)] : []), ...x.devs.filter((d) => d.connected && x.came.includes(d.id)).map(deviceRow)].slice(0, 3) : []);

const pages = (x) => GP.filter((k) => ({ home: !x.music || unread(x).length, music: x.music, focus: x.focus && x.L.cardLive, live: liveRows(x).length })[k]);
// What it opens at, the most pressing first.
function first(x) { const l = pages(x); return x.focus && x.focus.running && l.includes('focus') ? 'focus' : l.includes('live') && x.going.some((g) => g.left > 0 && g.left <= 30) ? 'live' : unread(x).length ? 'home' : x.music ? 'music' : 'home'; }

const timeWide = (x, size) => timed(x, Date.now()).reduce((n, [t, small]) => n + x.wide(t, small ? Math.max(size / 2, 9.5) : size, 600, true), 0);
function size(x) {
  const d = pages(x).length > 1 ? 11 : 0, l = homeRows(x), { gp } = x;
  const [w, h] = gp === 'music' ? [270, 118] : gp === 'focus' ? [286, 88] : gp === 'live' ? [316, 16 + liveRows(x).length * 42]
    : l.length && l[0].news ? [372, l.length > 1 ? 104 : 72] : l.length ? [270, 122]
      : x.greeting ? [Math.max(206, 16 + Math.max(x.wide(hm(x, Date.now()), 27, 600), x.wide(dateOf(Date.now()), 12, 400)) + 20 + x.wide(greet(), 16, 600) + 24), 72] : [x.L.face === 'none' ? 142 : 206, 72];
  return [w, h + d, 26];
}
// Where the cover and the face are: x, y, scale, seen.
function spots(x, w) {
  const { gp } = x, face = x.L.face === 'none' ? 0 : 1, big = gp === 'home' && !unread(x).length;
  const a = gp === 'music' ? [12, 12, 52 / 84, x.music && x.music.art ? 1 : 0] : [gp === 'home' ? w + 12 : -64, 12, 52 / 84, 0];
  return [a, gp === 'music' ? [0, 38, 1.5, face] : big ? [w / 2 - 44, 36, x.greeting ? 0.8 : 1.5, x.greeting ? 0 : face] : [w / 2 - 31, 25, 1.1, face]];
}

// ---- the drawing ----
// of: {icon(name, x, y, size, colour, filled), picture(name, url, size, round), fg, soft, key, line, pale, bg, hover, at (the title's way, 0–1)}
// → {items, hits: [{key, box, round, go}]}, from its left top corner. go: play, x, or the line's own {row}.
const text = (s, box, fontSize, fill, more) => ({ text: s, box, size: fontSize, weight: 400, fill, ...more });
function rows(l, left, top, w, of, out, hits) {
  l.forEach((r, i) => {
    const y = top + i * 42, key = `${r.id}${r.news || ''}`, sx = left + 8, sy = y + 5;
    if (of.hover === key) out.push({ box: [left, y, w, 40], round: 12, fill: of.line });
    const pic = r.app && /^data:image\/(png|jpe?g|webp)/.test(r.app.icon2 || '') ? r.app.icon2 : '';
    if (pic) out.push({ ...of.picture(`row${i}`, pic, 30, 9), at: [1, 0, 0, 1, sx, sy] }); else {
      const [name, hue] = r.app ? sign(r.app.app, r.app.pkg) : [r.icon, HUE[r.part]], n = r.app ? 18 : 15;
      out.push({ box: [sx, sy, 30, 30], round: 9, fill: of.pale ? hsl(hue, 52, 87) : hsl(hue, 34, 31) }, of.icon(name, sx + 15 - n / 2, sy + 15 - n / 2, n, of.pale ? hsl(hue, 45, 34) : hsl(hue, 78, 86)));
    }
    const wide = Math.max(0, w - 56);
    out.push(text(r.title, [left + 48, y + 4, wide, 17], 13, of.fg, { weight: 600 }), text(r.text, [left + 48, y + 21, wide, 15], 11.5, of.soft));
    hits.push({ key, box: [left, y, w, 40], go: { row: r.id, news: r.news || '' } });
  });
}
function time(x, left, top, high, fontSize, of, out) {
  let at = left;
  for (const [t, small] of timed(x, Date.now())) { // on one line: small ones lower, by how much less of them is over it
    const n = small ? Math.max(fontSize / 2, 9.5) : fontSize, w = x.wide(t, n, 600, true);
    out.push(text(t, [at, top + (small ? 0.365 * (fontSize - n) : 0), w + 2, high], n, of.fg, { weight: 600, even: true, seen: small ? 0.7 : 1 }));
    at += w;
  }
}
function page(x, gp, w, h, of) {
  const out = [], hits = [], d = pages(x).length > 1 ? 11 : 0, faced = x.L.face !== 'none', now = Date.now();
  if (gp === 'home') {
    const l = homeRows(x);
    if (l.length && l[0].news) {
      const high = l.length * 42 - 2, tall = Math.max(high, 43), col = Math.max(timeWide(x, 23), x.wide(dateOf(now), 12, 400)), top = 11 + (tall - 43) / 2;
      time(x, 16, top, 27, 23, of, out); out.push(text(dateOf(now), [16, top + 27, col + 2, 16], 12, of.soft));
      rows(l, 24 + col, 11 + (tall - high) / 2, w - (faced ? 52 : 16) - 24 - col, of, out, hits);
    } else {
      time(x, 16, 11, 32, 27, of, out); out.push(text(dateOf(now), [16, 43, w - 32, 16], 12, of.soft));
      rows(l, 8, 67, w - 16, of, out, hits);
    }
    if (x.greeting) out.push(text(greet(), [0, 0, w - 20, 70], 16, of.fg, { weight: 600, align: 'right' }));
  } else if (gp === 'music' && x.music) {
    const m = x.music, name = titled(x), by = x.L.private ? '' : [m.artist, m.from && `on ${m.from}`].filter(Boolean).join(', ') || m.app || '', line = x.L.private ? '' : x.line, over = x.wide(name, 14, 600), low = h - d, y = low - 26 - 19, runs = over > 242;
    out.push({ circle: [w - 29, 29, 17], fill: of.key }, of.icon(m.playing ? 'pause' : 'play', w - 36.5, 21.5, 15, of.fg, true));
    if (of.hover === 'x') out.push({ circle: [w - 66, 29, 13], fill: of.key });
    out.push(of.icon('x', w - 72.5, 22.5, 13, of.hover === 'x' ? of.fg : of.soft));
    const title = text(name, [14 - (runs ? of.at * (over - 242 + 24) : 0), y, runs && of.runs ? over + 4 : w - 28, 19], 14, of.fg, { weight: 600, align: runs ? 'left' : 'middle' });
    // Sliding, its ends fade: cut into narrow pieces there, each a little paler than the one before.
    if (runs && of.runs) {
      const cut = (l, r, seen) => out.push({ in: [title], clip: { box: [l, y - 2, r - l, 23] }, ...(seen < 1 && { seen }) }), right = w - 14, from = right * 0.88;
      for (let k = 0; k < 6; k++) cut(2 + k * 2, 4 + k * 2, (k + 0.5) / 6);
      cut(14, from, 1);
      for (let k = 0; k < 8; k++) cut(from + (k * (right - from)) / 8, from + ((k + 1) * (right - from)) / 8, 1 - (k + 0.5) / 8);
    } else out.push(title);
    out.push(text(line || by, [14, low - 9 - 16, w - 28, 16], 12, of.soft, { align: 'middle' }));
    hits.push({ key: 'play', box: [w - 46, 12, 34, 34], go: 'play' }, { key: 'x', box: [w - 79, 16, 26, 26], go: 'x' });
  } else if (gp === 'focus' && x.focus) {
    const f = x.focus, { left } = x, watch = f.kind === 'watch', part = watch ? (left % 60000) / 60000 : left / f.whole, whole = 2 * Math.PI * 52, k = 64 / 120;
    out.push({ at: [k, 0, 0, k, 14, 12], in: [{ circle: [60, 60, 52], stroke: of.key, width: 11 }, part > 0.001 && { path: 'M60 8A52 52 0 0 1 60 112A52 52 0 0 1 60 8', stroke: x.L.accent, width: 11, dash: [whole * Math.min(1, part), whole * 2] }].filter(Boolean) });
    out.push(text(watch ? 'Stopwatch' : f.kind === 'focus' ? 'Focus timer' : 'Break', [92, 11, w - 92, 17], 12, of.soft), text(clock(left / 1000), [92, 28, w - 92, 30], 24, of.fg, { weight: 600, even: true }),
      text(!f.running ? 'Paused' : watch ? `Since ${hm(x, now - left)}` : `Ends at ${hm(x, now + left)}`, [92, 58, w - 92, 17], 12, of.soft));
  } else if (gp === 'live') rows(liveRows(x), 8, 9, w - 8 - (faced ? 52 : 14), of, out, hits);
  return { items: out.filter((i) => i.text !== ''), hits };
}
// Which page shows, along the bottom.
function dots(x, w, h, of) {
  const l = pages(x);
  if (l.length < 2) return [];
  let at = (w - (l.length * 9 + 6)) / 2;
  return l.map((k) => { const on = k === x.gp, n = on ? 15 : 5, i = { box: [at, h - 12, n, 5], round: 2.5, fill: of.fg, seen: on ? 1 : 0.28 }; at += n + 4; return i; });
}
// The light of the cover, round it.
function glow(x, a, w, h, of, gp = x.gp) {
  if (!x.L.glow || gp !== 'music' || !x.music || !x.music.art) return [];
  const c = (/^#.{6}$/.test(x.song || '') ? x.song : of.accent || x.L.accent).slice(0, 7), gx = a[0] + 42 * a[2], gy = a[1] + 42 * a[2], far = Math.hypot(Math.max(gx, w - gx), Math.max(gy, h - gy)), veil = (n) => c + Math.round(255 * n / 100).toString(16).padStart(2, '0');
  const out = [{ box: [0, 0, w, h], fill: { round: [gx, gy, far], stops: [[0, veil(17)], [0.32, veil(9)], [0.68, veil(5)], [1, veil(3)]] } }];
  if (x.L.style === 'notch' && !x.L.aside && /^#.{6}$/.test(of.bg)) { const low = x.L.place.startsWith('bottom'); out.push({ box: [0, 0, w, h], fill: { line: [0, low ? h : 0, 0, low ? h - 80 : 80], stops: [[0, of.bg], [1, `${of.bg}00`]] } }); } // none of it at the edge
  return out;
}
function reach(x) { return C.reach(x, 'peek', size(x)); }

// Where a line of it leads, and where all of it does.
const to = (go) => { const { row: id, news } = go || {}; return !id ? '' : news ? 'notifs' : id.startsWith('d-') ? 'devices' : id === 'next' ? 'today' : id === 'rezume' ? 'rezume' : id.startsWith('g-') ? 'shelf' : ''; };
const tab = (x) => ({ music: 'music', focus: 'focus', live: x.going.length ? 'shelf' : x.offer ? 'rezume' : 'devices' })[x.gp] || (!unread(x).length && x.L.tabs.includes('home') ? 'home' : '');

module.exports = { to, tab, hm, dateOf, timed, clock, nextIn, can, pages, first, size, spots, reach, page, dots, glow, unread, homeRows, liveRows, greet, titled };
