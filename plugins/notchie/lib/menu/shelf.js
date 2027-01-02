// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's File shelf, for lib/menu.js: the files, those on their way, and where they can be sent, as ui/notch.js draws it (drawShelf,
// drawFoot, drawGoing).
'use strict';

const { SUB, picture } = require('./kit.js');

// A file's own picture, small: asked for once, as it is first seen.
const thumbs = new Map();
function thumb(m, f) {
  if (!thumbs.has(f.id)) {
    thumbs.set(f.id, '');
    if (thumbs.size > 80) thumbs.delete(thumbs.keys().next().value);
    Promise.resolve().then(() => m.isle.does.shelved(f.id)).catch(() => '').then((url) => { if (picture(url)) { thumbs.set(f.id, url); m.redraw(); } });
  }
  return thumbs.get(f.id);
}
const many = (n) => `${n} file${n === 1 ? '' : 's'}`;

module.exports = {
  size: () => 214,
  open(m) { m.picked = m.picked || new Set(); m.sent = {}; m.send('targets'); },
  // How far they are goes there in half a second, not at once.
  hear(m, msg) {
    if (msg.t !== 'going') return;
    const from = { ...m.sent }; m.isle.move.wave('sent', 500, (_t, _v, k) => { for (const g of m.isle.going) m.sent[g.id] = (from[g.id] || 0) + (g.part - (from[g.id] || 0)) * k; });
  },
  draw(k, m, x, y, w, h) {
    const { isle, items, picked, targets, share } = m, going = isle.going.slice(0, 2), foot = !m.off('shelf', 'foot');
    if (!items.length && !going.length) { k.none('Drop files here to keep them at hand', x, y, w, h); return; }
    for (const id of picked) if (!items.some((f) => f.id === id)) picked.delete(id);
    const row = Math.max(1, Math.floor((w + 6) / 82));
    k.scroll('page', x, y, w, h - (foot ? 38 + going.length * 35 : 0), (top) => {
      items.forEach((f, i) => { const fy = top + Math.floor(i / row) * 80; if (k.seen(fy, 74)) this.file(k, m, f, i, x + (i % row) * 82, fy); });
      return Math.ceil(items.length / row) * 80 - 6;
    });
    going.forEach((g, i) => {
      const gy = y + h - 36 - (going.length - i) * 35 + 5, part = m.sent[g.id] === undefined ? g.part : m.sent[g.id], left = `${Math.round(g.part * 100)}%${g.left ? `, ${g.left < 60 ? `${g.left} s` : `${Math.round(g.left / 60)} min`} left` : ''}`, end = x + w - 10 - (g.stop ? 25 : 0), lw = k.wide(left, 12, 600);
      k.box(x, gy, w, 30, 10, k.line).icon(g.out ? 'share' : 'keep', x + 10, gy + 9, 12, k.fg);
      k.text(`${g.name}${g.to ? ` ${g.out ? 'to' : 'from'} ${g.to}` : ''}`, x + 31, gy, end - lw - 9 - x - 31, 30, 12, k.fg, k.loose).text(left, end - lw, gy, lw + 1, 30, 12, k.fg, { weight: 600 });
      if (g.stop) k.round(`stop ${g.id}`, 'x', x + w - 26, gy + 4.5, 21, 13, k.fg, () => m.send('transfer', { op: 'cancel', id: g.id }));
      if (part > 0) k.add({ in: [{ box: [x, gy + 27.5, w * Math.min(1, part), 2.5], fill: k.accent }], clip: { box: [x, gy, w, 30], round: 10 } });
    });
    if (!foot) return;
    const ids = picked.size ? [...picked] : items.map((f) => f.id), fy = y + h - 28, s = targets.length || share ? `Send ${picked.size || 'all'} to` : many(items.length);
    const l = [...targets.slice(0, share ? 2 : 3).map((d) => [`to ${d.id}`, d.name, 'go', () => m.send('send', { ids, to: d.id }), { icon: d.phone ? 'phone' : 'computer' }]), share && ['share', share, '', () => m.send('send', { ids, to: 'share' }), { icon: share === 'AirDrop' ? 'airdrop' : 'share' }]].filter(Boolean), cw = k.pillWide('Clear');
    const sw = Math.max(0, Math.min(k.wide(s, 12), w - cw - 8 - l.reduce((n, p) => n + k.pillWide(p[1], p[4].icon) + 6, 0))); // (the words give way)
    k.cut(x, fy, w, 28, () => {
      k.text(s, x, fy + (28 - SUB) / 2, sw + 1, SUB, 12, k.soft);
      const at = k.pills(l, x + sw + 8, fy);
      k.pill('clear', 'Clear', '', Math.max(at, x + w - cw), fy, () => m.send('clear'));
    });
  },
  file(k, m, f, i, x, y) {
    const id = `f${i}`, over = m.hover.split(' ')[0] === id, on = m.picked.has(f.id), url = f.picture ? thumb(m, f) : '', px = x + 18, py = y + 7.575;
    if (over || on) k.box(x, y, 76, 74, 12, k.key);
    if (on) k.rim(x, y, 76, 74, 12, k.accent);
    k.hit(id, x, y, 76, 74, () => {
      if (!m.picked.delete(f.id)) m.picked.add(f.id);
      const t = performance.now(); if (m.tapped === f.id && t - m.tappedAt < 450) { m.tapped = ''; m.send('open', { id: f.id }); } else { m.tapped = f.id; m.tappedAt = t; }
      m.redraw();
    }, { pulled: (_x, _y, how) => { if (how === 'start') { m.held = null; m.down = null; m.send('drag', { ids: m.picked.has(f.id) ? [...m.picked] : [f.id] }); } } });
    if (url) k.picture(`file ${f.id}`, url, px, py, 40, 9); else { k.box(px, py, 40, 40, 9, k.key); if (f.folder || !f.ext) k.mid(f.folder ? 'folder' : 'file', px, py, 40, 40, 20, k.soft); else k.text(f.ext, px, py, 40, 40, 10, k.soft, { weight: 700, align: 'middle' }); }
    const nw = Math.min(68, k.wide(f.name, 11));
    k.text(f.name, x + 38 - nw / 2, py + 44, nw + 0.5, 14.85, 11, k.fg);
    if (over) k.round(`${id} x`, 'x', x + 56, y + 2, 18, 10, k.of.bg, () => m.send('remove', { id: f.id }), { back: k.fg });
  },
};
