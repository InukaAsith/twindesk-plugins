// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's Notifications page, for lib/menu.js: each a card with its app, as ui/notch.js draws them (drawAlerts). An answer is typed on
// the page.
'use strict';

const Card = require('../card.js');
const { LINE, lit, mixed, picture } = require('./kit.js');

const ago = (isle, at) => { const n = Math.max(0, Math.round((Date.now() - at) / 60000)); return n < 1 ? 'Now' : n < 60 ? `${n} min` : n < 1440 ? Card.hm(isle, at) : Card.dateOf(at); };
// The picture it came with: asked for once, as its card is first drawn. → its address, '' for none, null while it is on its way
const photos = new Map();
function photo(m, x) {
  const key = `${x.device}|${x.id}|${x.at}`;
  if (!photos.has(key)) {
    photos.set(key, null);
    if (photos.size > 40) photos.delete(photos.keys().next().value);
    Promise.resolve().then(() => m.isle.does.photo(x.id, x.device)).catch(() => '').then((url) => { photos.set(key, picture(url) ? url : ''); if (m.told === x.id) unfold(m); m.redraw(); });
  }
  return photos.get(key);
}
// The picture of the card just opened unfolds.
function unfold(m) { const { isle } = m; if (m.unfolds !== m.told || !isle.motion()[0]) return; m.unfolds = ''; isle.move.wave('unfold', 220, (_t, v, k) => { v.unfold = 1 - (1 - k) ** 3; }); }
function turn(m, id) { m.told = m.told === id ? '' : id; m.unfolds = m.told; m.near = true; const x = m.alerts && m.alerts.list.find((z) => z.id === m.told); if (x && x.picture && photo(m, x)) unfold(m); m.redraw(); }

module.exports = {
  size: () => [560, 258],
  open(m, more) { m.near = true; if (!more.again && !more.told) m.onlyApp = m.onlyApp || ''; },
  hear(m, msg) { if (msg.t === 'notifs') m.near = true; },
  draw(k, m, x, y, w, h) {
    const { L, isle, alerts } = m, every = (alerts && !L.private && alerts.list) || [], apps = [...new Map(every.map((a) => [a.appName, a])).values()];
    if (m.onlyApp && !apps.some((a) => a.appName === m.onlyApp)) m.onlyApp = '';
    const list = m.onlyApp ? every.filter((a) => a.appName === m.onlyApp) : every;
    if (!every.length) {
      const s = L.private ? 'Hidden in Privacy mode' : !alerts ? '' : alerts.system ? alerts.why || 'No notifications' : !alerts.phones ? 'Connect a phone to see its notifications' : alerts.off ? 'Your phone’s notifications don’t show on this computer' : 'Nothing new on your phone', on = alerts && alerts.off && !alerts.system && !L.private;
      const low = k.none(s, x, y, w, h - (on ? 40 : 0)); if (on) { const pw = k.pillWide('Open in TwinDesk') + 8; k.pill('on', 'Open in TwinDesk', 'go', x + (w - pw) / 2, low + 12, () => m.send('alert', { a: 'on' }), { w: pw, pad: 16 }); }
      return;
    }
    // At the top: which app, and all of them away at once.
    const chips = !m.off('notifs', 'apps') && apps.length > 1, wipe = every.length > 1 && !m.off('notifs', 'clear'), ww = wipe ? k.wide('Clear all', 12, 600) + 16 : 0, top = chips || wipe ? 34 : 0;
    if (chips) k.scroll('chips', x, y, w - (wipe ? ww + 8 : 0), 28, (from) => {
      let at = from;
      for (const a of [null, ...apps]) {
        const name = a ? a.appName : 'All', is = (m.onlyApp || '') === (a ? name : ''), lead = a ? 5 + 17 + 6 : 11, cw = Math.min(140, lead + k.wide(name, 12, 600) + 11), cx = at;
        if (k.seenX(cx, cw)) k.button(`chip ${name}${a ? '' : ' '}`, cx, y + 1, cw, 26, () => { m.onlyApp = is || !a ? '' : name; m.redraw(); }, () => {
          k.box(cx, y + 1, cw, 26, 13, is ? k.key : k.line);
          if (a) k.app(`chip ${name}`, name, m.iconOf(a), a.app, cx + 5, y + 5.5, 17, 5, 11.5);
          k.text(name, cx + lead, y + 1, cw - lead - 11 + 0.5, 26, 12, is ? k.fg : k.soft, { weight: 600 });
        });
        at += cw + 5;
      }
      return at - 5 - from;
    }, { across: true });
    if (wipe) k.button('wipe', x + w - ww, y + 1, ww, 26, () => m.send('alert', { a: 'clear' }), (over) => k.text('Clear all', x + w - ww + 8, y + 1, ww - 14, 26, 12, over ? k.fg : k.soft, { weight: 600 }));

    // Each card: what is in it, and how high that makes it.
    const cards = list.map((a) => {
      const open = a.id === m.told, url = a.picture ? photo(m, a) : '', small = a.picture && url !== '' && !open, bw = w - 22 - 45 - (small ? 69 : 0), time = ago(isle, a.at), tw = k.wide(time, 11, 400, true), from = [a.title ? a.appName : '', a.from].filter(Boolean).join(' · ');
      const c = { a, open, url, small, bw, time, tw, from, title: [a.title || a.appName], said: a.text ? k.lines(open ? a.text : k.flat(a.text), bw, 12.5, 400, open ? 200 : 2) : [] };
      c.saidHigh = Math.min(open ? 130 : 1e4, c.said.length * 17.25);
      c.head = c.title.length * 18.225 + (c.said.length ? 1 + c.saidHigh : 0) + (from ? 1 + 14.85 : 0);
      c.body = c.head;
      if (open) {
        if (url) { const [iw, ih] = k.of.sizeOf(url), s = Math.min(1, bw / iw, 210 / ih); c.pic = [iw * s, ih * s * (isle.v.unfold === undefined ? 1 : isle.v.unfold)]; c.body += 8 + c.pic[1]; }
        if (a.reply) c.body += 8 + 32;
        c.acts = []; let ax = 0, ay = 0;
        for (const z of a.actions.filter((q) => !(a.reply && /^reply$/i.test(q.label)))) { const pw = Math.min(bw, k.pillWide(z.label)); if (ax && ax + pw > bw + 0.01) { ax = 0; ay += 34; } c.acts.push({ z, x: ax, y: ay, w: pw }); ax += pw + 6; }
        if (c.acts.length) c.body += 8 + ay + 28;
      }
      c.high = 18 + Math.max(35, c.body, small ? 44 : 0);
      return c;
    });
    if (m.near) { // the open one is to be seen
      m.near = false;
      let at = 0; const s = m.scrolls.page || (m.scrolls.page = { at: 0, to: 0, most: 0 }), high = h - top;
      for (const c of cards) { if (c.open) { if (at < s.at || c.high > high) s.at = at; else if (at + c.high > s.at + high) s.at = at + c.high - high; s.to = s.at; } at += c.high + 5; }
    }
    k.scroll('page', x, y + top, w, h - top, (start) => {
      let cy = start;
      cards.forEach((c, i) => { if (k.seen(cy, c.high)) this.card(k, m, c, i, x, cy, w); cy += c.high + 5; });
      return cy - 5 - start;
    }, { round: 14 });
  },
  card(k, m, c, i, x, y, w) {
    const { a, open, bw } = c, id = `n${i}`, over = m.hover.split(' ')[0] === id, bx = x + 55, off = () => { if (m.told === a.id) m.told = ''; m.send('alert', { a: 'dismiss', id: a.id, device: a.device }); }, answer = () => m.away('notifs', { id: a.id, box: 'reply' });
    k.box(x, y, w, c.high, 15, over || open ? k.key : k.line).hit(`${id} card`, x, y, w, c.high, null, { right: off });
    k.app(`n ${a.device}${a.device ? a.app : a.id}`, a.appName, m.iconOf(a), a.app, x + 10, y + 10, 34, 9.5, 19.2);
    let at = y + 9;
    k.hit(`${id} head`, bx, at, bw, c.head, () => turn(m, a.id));
    k.para(c.title, bx, at, bw - c.tw - 10, 18.225, 13.5, k.fg, { weight: 600 });
    if (!over) k.text(c.time, bx + bw - c.tw, at + 0.9, c.tw + 2, 18.225, 11, k.soft, { even: true });
    at += c.title.length * 18.225;
    if (c.said.length) {
      at += 1;
      if (open && c.said.length * 17.25 > 130) { const sy = at; k.scroll(`said ${a.id}`, bx, sy, bw, 130, (from) => { c.said.forEach((s, n) => { if (k.seen(from + n * 17.25, 17.25)) k.text(s, bx, from + n * 17.25, bw + 1, 17.25, 12.5, k.fg); }); return c.said.length * 17.25; }); } else k.para(c.said, bx, at, bw, 17.25, 12.5, k.fg, open ? {} : { seen: 0.86 });
      at += c.saidHigh;
    }
    if (c.from) { k.text(c.from, bx, at + 1, bw, 14.85, 11, k.soft); at += 15.85; }
    const pic = (px, py, pw, ph, r) => k.button(`${id} photo`, px, py, pw, ph, () => turn(m, a.id), () => {
      if (!c.url) { k.box(px, py, pw, ph, r, k.key); return; }
      const [iw, ih] = k.of.sizeOf(c.url), s = open ? c.pic[0] / iw : Math.max(pw / iw, ph / ih), name = `photo ${a.device}|${a.id}`;
      m.isle.picture(name, c.url); k.add({ in: [{ image: name, box: [px + (pw - iw * s) / 2, open ? py : py + (ph - ih * s) / 2, iw * s, ih * s] }], clip: { box: [px, py, pw, ph], round: r } });
    });
    if (c.small) pic(x + w - 12 - 58, y + (c.high - 44) / 2, 58, 44, 9);
    if (c.pic) { at += 8; if (c.pic[1] > 1) pic(bx, at, c.pic[0], c.pic[1], 9); at += c.pic[1]; }
    if (open && a.reply) {
      at += 8;
      k.box(bx, at, bw - 38, 32, 16, k.key).text(`Reply to ${a.title || a.appName || a.app}`, bx + 13, at, bw - 38 - 26, 32, 13, k.soft).hit(`${id} answer`, bx, at, bw - 38, 32, answer, { types: true });
      k.button(`${id} send`, bx + bw - 32, at, 32, 32, answer, (on) => { const fill = mixed(m.accent.slice(0, 7), '#ffffff', k.pale ? 0.62 : 0.46); k.add({ circle: [bx + bw - 16, at + 16, 16], fill: on ? lit(fill) : fill }); k.mid('send', bx + bw - 32, at, 32, 32, 16, '#1a1a20'); });
      at += 32;
    }
    if (open && c.acts.length) for (const z of c.acts) k.pill(`${id} act ${z.z.i}`, z.z.label, '', bx + z.x, at + 8 + z.y, () => m.send('alert', { a: 'act', id: a.id, device: a.device, i: z.z.i }), { w: z.w });
    if (over) {
      let qx = x + w - 9 - 24 - (c.small ? 69 : 0);
      for (const [name, go] of [['x', off], a.reply && !open && ['reply', answer]].filter(Boolean)) { const px = qx; k.round(`${id} ${name}`, name, px, y + 7, 24, 13, k.fg, go, { back: k.key }); qx -= 28; }
    }
  },
  LINE,
};
