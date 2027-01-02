// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Notchie's own page, for lib/menu.js: petted, watched as it dances, dressed, as ui/notch.js has it (drawWardrobe).
'use strict';

const { WEAR } = require('../../ui/face.js');

const EARS = ['notchie', 'cat', 'bunny', 'eyes'];

module.exports = {
  size: () => 258,
  spots(m, w) { const { L } = m; return [[w / 2 - 20, 4, 0.2, 0], [m.dressing ? -w / 2 + 114 : 0, (L.aside ? 150 : 90) + m.headroom(), 3.6, L.face === 'none' ? 0 : 1]]; },
  open(m) { m.dressing = false; m.robe = 0; },
  close(m) { m.dressing = false; m.robe = 0; },
  hear(m, msg) { if (msg.t === 'look' && !m.L.tabs.includes('notchie') && m.L.tabs.length) m.show(m.L.tabs[0]); },
  draw(k, m, x, y0, w, h0) {
    const { L, isle } = m, down = L.aside ? 60 : 0, y = y0 + down, h = h0 - down;
    k.round('dress', 'dress', x, y + h - 32, 30, 16, m.dressing ? m.accent : k.soft, () => {
      const on = m.dressing = !m.dressing, from = m.robe;
      isle.move.wave('robe', on ? 240 : 140, (_t, _v, n) => { m.robe = on ? from + (1 - from) * n : from * (1 - n); }); isle.after('robe', 250, () => { m.robe = m.dressing ? 1 : 0; m.redraw(); });
      m.again();
    }, { back: k.key });
    const seen = m.robe;
    if (seen <= 0.01) return;
    const hits = k.hits.length, l = k.apart(() => this.robe(k, m, x + 204, y, w - 204));
    if (!m.dressing) k.hits.length = hits;
    k.add(seen < 1 ? { in: l, seen, at: [1, 0, 0, 1, 14 * (1 - seen) ** 2, 0] } : { in: l });
  },
  robe(k, m, x, y, w) {
    const { L } = m, cw = (w - 15) / 4, s = 38 / 36;
    const one = (id, on, face, wear, to, bx, by) => k.button(`wear ${id}`, bx, by, cw, 44, () => m.send('dress', to), () => { k.box(bx, by, cw, 44, 13, k.line); if (on) k.rim(bx, by, cw, 44, 13, m.accent, 2); k.add({ in: k.of.face(face, wear, L.accent), at: [s, 0, 0, s, bx + cw / 2 - 30 * s, by + 3] }); });
    k.text('Ears', x + 2, y, w - 2, 14.85, 11, k.soft, k.loose);
    EARS.forEach((id, i) => one(id, L.face === id, id, [], { face: id }, x + i * (cw + 5), y + 18.85));
    k.text('Wears', x + 2, y + 70.85, w - 2, 14.85, 11, k.soft, k.loose);
    const bare = L.face === 'eyes', hits = k.hits.length, l = k.apart(() => Object.entries(WEAR).forEach(([id, z], i) => {
      const on = L.wear.includes(id), same = (q) => (WEAR[q].at || 'top') === (z.at || 'top'); // one thing on its head, one round its eyes
      one(`on ${id}`, on, bare ? 'notchie' : L.face, [id], { wear: on ? L.wear.filter((q) => q !== id) : [...L.wear.filter((q) => !same(q)), id] }, x + (i % 4) * (cw + 5), y + 89.7 + Math.floor(i / 4) * 49);
    }));
    if (bare) k.hits.length = hits;
    k.add(bare ? { in: l, seen: 0.35 } : { in: l });
  },
};
