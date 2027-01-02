// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's Windows page, for lib/menu.js: a click brings one to the front; grabbed, all of it is a small picture of the screens, and it
// goes where it is let go. Below them the desktops. As ui/notch.js draws it (drawWindows, drawWindowFoot, dragWindow, drawDesks).
'use strict';

const { picture } = require('./kit.js');

const mainOf = (b) => b.displays.find((d) => d.primary) || b.displays[0];
const ownDesks = (b) => { const d = mainOf(b); return (b.desktops || []).filter((x) => !x.display || (d && x.display === d.id)); }; // a Mac's displays each have their own
const aspect = (b) => { const d = b && mainOf(b); return d && d.height ? Math.min(2.2, Math.max(1, d.width / d.height)) : 1.6; };
const find = (m, id) => { for (const a of (m.board && m.board.apps) || []) { const w = a.windows.find((x) => x.id === id); if (w) return [a, w]; } return [null, null]; };
const hasDesks = (m) => !!(m.L.desks && !m.off('windows', 'desks') && m.board && m.board.can && ownDesks(m.board).length);
const moves = (m) => !!(m.board.can && m.board.can.move && ownDesks(m.board).length > 1);
// An app's picture, or its first letter.
function face(k, app, url, x, y, n, letter) {
  if (picture(url)) { k.picture(`app ${app} ${url.length}`, url, x, y, n, 0); return; }
  if (letter) k.box(x, y, n, n, 9, k.key);
  k.text((app || ' ').slice(0, 1).toUpperCase(), x - 8, y, n + 16, n, letter ? 13 : 9, k.fg, { weight: letter ? 700 : 400, align: 'middle' });
}
// Where a drop puts it, as in the Deck: a corner a quarter, a side a half, the middle all of it; low in the middle, a third.
function zone(x, y) {
  const e = 0.27, l = x < e, r = x > 1 - e, t = y < e, b = y > 1 - e;
  if (b && !l && !r) return [Math.min(2, Math.floor(((x - e) / (1 - 2 * e)) * 3)) / 3, 0, 1 / 3, 1];
  return [r ? 0.5 : 0, b ? 0.5 : 0, l || r ? 0.5 : 1, (l || r) && (t || b) ? 0.5 : t ? 0.5 : 1];
}
// The desktops as small pictures, 43 high. more(x, its box) → for a click
function deskCards(k, m, x, y, { press, held = 0, over = '' } = {}) {
  const b = m.board, d = mainOf(b), dw = 43 * aspect(b);
  return ownDesks(b).map((z, i) => {
    const bx = x + i * (dw + 9), wins = (z.current ? b.apps.flatMap((a) => a.windows.map((w) => ({ ...w, icon: a.icon, app: a.name }))) : z.windows).filter((w) => w.width && d && w.display === d.id && w.id !== held).slice(0, 10).reverse(), at = (v) => Math.min(0.95, Math.max(0, v));
    const draw = (on) => {
      k.add({ box: [bx - 0.5, y - 0.5, dw + 1, 44], round: 8.5, stroke: z.current ? k.accent : k.line, width: z.current ? 1.5 : 1 }).box(bx, y, dw, 43, 8, over === z.id ? k.accent : k.key);
      k.add({ in: k.apart(() => { for (const w of wins) { const wx = bx + at(w.x) * dw, wy = y + at(w.y) * 43, ww = Math.min(1 - at(w.x), w.width) * dw, wh = Math.min(1 - at(w.y), w.height) * 43; k.box(wx, wy, ww, wh, 3, k.line).rim(wx, wy, ww, wh, 3, k.line, 1); if (picture(w.icon)) face(k, w.app, w.icon, wx + (ww - 12) / 2, wy + (wh - 12) / 2, 12); else k.text((w.app || ' ').slice(0, 1).toUpperCase(), wx - 10, wy, ww + 20, wh, 13, k.fg, { align: 'middle' }); } }), clip: { box: [bx, y, dw, 43], round: 8 }, ...(on && { seen: 1 }) });
      k.text(`${i + 1}`, bx + 4, y + 43 - 2 - 12.825, 30, 12.825, 9.5, k.soft);
    };
    if (press) k.button(`desk ${z.id}`, bx, y, dw, 43, () => press(z), draw); else draw(false);
    return { id: z.id, now: z.current, box: [bx, y, dw, 43] };
  });
}

module.exports = {
  size: () => 214,
  open(m) { m.chosen = 0; m.grab = null; },
  close(m) { m.grab = null; },
  hear(m, msg) { if (msg.t === 'windows' && !m.grab) m.lit = ''; },
  draw(k, m, x, y, w, h) {
    const apps = (m.board && m.board.apps) || [], desks = hasDesks(m), swap = desks && m.part('windows').order[0] === 'desks', { L } = m;
    if (!find(m, m.chosen)[1]) m.chosen = 0;
    if (!apps.length) k.none('No window is open', x, y, w, h - (desks ? 86 : 0)); else {
      const ay = y + (swap ? 54 : 0), ah = h - (swap ? 54 + 36 : desks ? 86 : 36), width = (a) => 52 + (a.windows.length > 1 ? Math.min(5, a.windows.length) * 122 : 0);
      const one = (a, ax, top) => {
        const many = a.windows.length > 1;
        if (many) k.box(ax, top, width(a), 52, 13, k.line);
        const win = (w2, key, wx, ww, back, draw) => {
          const on = m.lit ? m.lit === key : w2.id === m.chosen;
          const l = k.apart(() => { const over = k.over(key); if (over || on || back) k.box(wx, top + 3, ww, 46, 11, over || on ? k.key : k.line); if (on) k.rim(wx, top + 3, ww, 46, 11, k.accent); draw(); });
          k.add({ in: l, ...(w2.minimized && { seen: 0.45 }) });
          k.hit(key, wx, top + 3, ww, 46, () => { m.send('window', { a: 'front', id: w2.id }); m.isle.go(m.isle.home()); }, { over: () => { m.chosen = w2.id; m.lit = key; }, pulled: (px, py, how) => this.pulled(m, a, w2, px, py, how) });
        };
        win(a.windows[0], `app ${a.windows[0].id}`, ax + 3, 46, false, () => face(k, a.name, a.icon, ax + 9, top + 9, 34, true));
        if (many) a.windows.slice(0, 5).forEach((w2, i) => { const wx = ax + 53 + i * 122; win(w2, `win ${w2.id}`, wx, 118, true, () => { const l = k.lines(k.flat(L.private ? a.name : w2.title || a.name), 100, 11.5, 400, 2); k.para(l, wx + 9, top + 3 + (46 - l.length * 14) / 2, 100, 14, 11.5, k.fg); }); });
      };
      if (L.aside) k.scroll('apps', x, ay, w, ah, (top) => { let ax = 0, row = 0; for (const a of apps) { const aw = width(a); if (ax && ax + aw > w) { ax = 0; row++; } one(a, x + ax, top + row * 58); ax += aw + 6; } return row * 58 + 52; });
      else k.scroll('apps', x, ay, w, ah, (from) => { let ax = from; for (const a of apps) { const aw = width(a); if (k.seenX(ax, aw)) one(a, ax, ay); ax += aw + 6; } return ax - 6 - from; }, { across: true });
    }
    // What can be done with the one that is pointed at.
    const [a, w2] = find(m, m.chosen), fy = y + h - 28, act = (icon, o) => [`act ${icon}`, '', '', () => m.send('window', { id: w2.id, ...o }), { icon }], l = m.board ? ownDesks(m.board) : [];
    const keys = [...(w2 ? [m.board.displays.length > 1 && !w2.minimized && act('screen', { a: 'snap', next: true }), !w2.minimized && act('min', { a: 'minimize' }), act('x', { a: 'close' })] : []), l.length && ['fold', `${l.findIndex((d) => d.current) + 1}/${l.length}`, '', () => m.send('desks', { on: !L.desks }), { icon: 'windows', even: true }]].filter(Boolean);
    const kw = keys.reduce((n, p) => n + k.pillWide(p[1], p[4].icon, true) + 6, 0), high = keys.length ? 28 : 16.2, s = w2 ? (L.private ? a.name : [a.name, w2.title].filter((z, i, all) => z && all.indexOf(z) === i).join(', ')) : 'Click one to go there, or drag it to place it';
    k.text(s, x, y + h - high, w - kw - 2, high, 12, k.soft, k.loose); k.pills(keys, x + w - kw + 6, fy);
    if (desks) {
      const dy = swap ? y : y + h - 82, n = ownDesks(m.board).length, dw = 43 * aspect(m.board), add = m.board.can.add, all = n * (dw + 9) - 9 + (add ? 43 : 0);
      if (!m.scrolls.desks) { const i = ownDesks(m.board).findIndex((d) => d.current), at = Math.max(0, Math.min(all - w, i * (dw + 9) + dw / 2 - w / 2)); m.scrolls.desks = { at, to: at, most: 0 }; }
      k.scroll('desks', x, dy, w, 47, (from) => {
        const start = from + Math.max(0, (w - all) / 2);
        deskCards(k, m, start, dy + 1, { press: (d) => { if (!d.current) m.send('window', { a: 'desk', desk: d.id }); m.isle.inside = false; m.isle.go(m.isle.home()); } });
        if (add) { const bx = start + n * (dw + 9); k.button('desk new', bx, dy + 1, 34, 43, () => m.send('window', { a: 'desk', desk: 'new' }), () => { k.add({ box: [bx - 0.5, dy + 0.5, 35, 44], round: 8.5, stroke: k.line, width: 1 }).box(bx, dy + 1, 34, 43, 8, k.key).text('+', bx, dy + 1, 34, 43, 17, k.fg, { align: 'middle' }); }); }
        return all;
      }, { across: true });
    }
  },

  covers: (m) => !!m.grab && m.isle.v.snap === undefined, // all of it, by now

  // ---- one that is held ----
  pulled(m, app, w, x, y, how) {
    const { isle } = m;
    if (how === 'start') { m.grab = { id: w.id, app, x, y }; m.snapAt = null; isle.move.wave('snap', 140, (_t, v, k) => { v.snap = k; }); }
    const g = m.grab;
    if (!g) return;
    if (how !== 'end' || x > -9000) Object.assign(g, { x, y });
    const inBox = ([l, t, ww, h]) => x >= l && x <= l + ww && y >= t && y <= t + h, desk = (g.desks || []).find((d) => !d.now && inBox(d.box)), on = (g.screens || []).find((s) => inBox(s.box));
    g.desk = desk ? desk.id : ''; g.on = null;
    if (on) {
      const part = zone((x - on.box[0]) / on.box[2], (y - on.box[1]) / on.box[3]); g.on = { display: on.id, part };
      const key = `${on.id} ${part}`, was = m.snapAt; // it slides to where it would be
      if (!was || was.key !== key) { const from = was && was.on === on.id ? was.now : part; m.snapAt = { key, on: on.id, now: from }; const at = m.snapAt; isle.move.wave('part', 130, (_t, _v, k) => { const e = k * (2 - k); at.now = part.map((p, i) => from[i] + (p - from[i]) * e); }); isle.after('part', 140, () => { at.now = part; m.redraw(); }); }
    } else m.snapAt = null;
    if (how !== 'end') return;
    m.grab = null;
    if (x < -9000) { m.redraw(); return; }
    if (g.desk || g.on) { m.send('window', { a: g.desk ? 'desk' : 'snap', id: g.id, ...(g.desk ? { desk: g.desk } : g.on) }); isle.face.act('eat'); }
    const [pw, ph] = m.size();
    if (x < 0 || y < 0 || x > pw || y > ph) { isle.inside = true; isle.leave(); }
  },
  over(k, m, w, h) {
    const g = m.grab;
    if (!g || !m.board) return;
    const ds = m.board.displays.slice(0, 3), low = moves(m), W = 464 - 28 - 10 * (ds.length - 1), H = h - (low ? 98 : 48), s = Math.min(H / Math.max(...ds.map((d) => d.height)), W / ds.reduce((n, d) => n + d.width, 0)), v = m.isle.v.snap === undefined ? 1 : m.isle.v.snap;
    k.hits.length = 0; k.wheels.length = 0;
    k.add({ seen: v, in: k.apart(() => {
      k.box(0, 0, w, h, 0, m.isle.stuff.solid);
      const all = ds.reduce((n, d) => n + d.width * s + 10, -10), thin = Math.min(1, (w - 28 - 10 * (ds.length - 1)) / (all - 10 * (ds.length - 1))), top = 14, high = h - 14 - (low ? 84 : 34);
      let x = 14 + Math.max(0, (w - 28 - all) / 2);
      g.screens = ds.map((d) => {
        const sw = d.width * s * thin, sh = d.height * s, sx = x, sy = top + (high - sh) / 2, on = g.on && g.on.display === d.id && m.snapAt;
        k.add({ clip: { box: [sx, sy, sw, sh], round: 10 }, in: k.apart(() => {
          k.box(sx, sy, sw, sh, 10, k.key);
          for (const a of m.board.apps) for (const z of a.windows) if (z.display === d.id && z.width && z.id !== g.id) { const wx = sx + z.x * sw, wy = sy + z.y * sh, ww = z.width * sw, wh = z.height * sh; k.box(wx, wy, ww, wh, 4, k.line).rim(wx, wy, ww, wh, 4, k.line, 1); if (picture(a.icon) && ww > 26) k.add({ seen: 0.6, in: k.apart(() => face(k, a.name, a.icon, wx + (ww - 16) / 2, wy + (wh - 16) / 2, 16)) }); }
          if (on) { const [px, py, pw, ph] = on.now; k.add({ box: [sx + px * sw + 2, sy + py * sh + 2, pw * sw - 4, ph * sh - 4], round: 7, fill: k.accent, seen: 0.55 }); }
        }) });
        x += sw + 10;
        return { id: d.id, box: [sx, sy, sw, sh] };
      });
      const n = ownDesks(m.board).length, dw = 43 * aspect(m.board);
      g.desks = low ? deskCards(k, m, 14 + Math.max(0, (w - 28 - (n * (dw + 9) - 9)) / 2), h - 74, { held: g.id, over: g.desk }) : [];
      k.text('Let go where the window should be', 0, h - 9 - 16.2, w, 16.2, 12, k.soft, { align: 'middle' });
    }) });
  },
  // What the pointer holds: over everything, and past its edge.
  free(k, m) { const g = m.grab; if (g) face(k, g.app.name, g.app.icon, g.x - 19, g.y - 19, 38, true); },
};
