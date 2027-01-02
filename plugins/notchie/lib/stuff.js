// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What Notchie is made of, where TwinDesk draws it without a page: a plain colour, Mica and Acrylic (Windows' own stand behind the window,
// elsewhere the desktop's picture shows), Liquid glass and Dynamic glass. As ui/notch.js does in the page: material(), follow(), drawLens().
'use strict';

const COLOURS = { black: '#000000', graphite: '#26262b', white: '#ffffff', plum: '#2b1738', ocean: '#0b2a3f' };
const now = () => performance.now();
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, z, k) => a + (z - a) * k;
const hex = (list, a = 1) => `#${[...list.map(Math.round), ...(a < 1 ? [Math.round(Math.max(0, a) * 255)] : [])].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
const isPale = (c) => { const [r, g, b] = rgb(c); return (r * 299 + g * 587 + b * 114) / 1000 > 150; };
const CLEAR = '#24283a'; // the tint that is the glass's own

class Stuff {
  // isle: the Island. It asks for a look at the screen (does.send('grab')), and says where Windows' or Apple's own goes ('mat', 'apple').
  constructor(isle) { Object.assign(this, { isle, kind: 'plain', light: false, bright: null, shot: null, asked: -1e9, now: null, at: 0, cover: 1, shut: false, going: false, stood: '', lastMat: '', lastOwn: '', was: null, desk: '' }); }

  get glass() { return this.kind === 'glass'; }
  get closed() { return !this.isle.mode || ['rest', 'away', 'bar'].includes(this.isle.mode); }
  // A new look.
  look(L) {
    this.L = L;
    const p = L.paint || { clear: 0, desktop: '' }, mica = ['mica', 'acrylic'].includes(L.theme), glass = ['glass', 'dynamic'].includes(L.theme);
    this.kind = L.real ? 'real' : mica ? 'mica' : glass ? 'glass' : 'plain';
    if (!this.glass) this.clear();
    if (this.kind !== 'real') this.going = false;
    this.dynamic = L.theme === 'dynamic';
    this.light = this.dynamic ? false : this.glass && L.tone === 'auto' && this.bright !== null ? this.bright : !!L.light;
    this.solid = this.kind === 'real' ? (this.light ? '#f3f3f3' : '#1c1c1c') : glass ? (this.light ? '#f3f3f3' : '#1d1e26') : mica ? (this.light ? '#f3f3f3' : '#1c1b1b') : L.theme === 'custom' ? p.colour : COLOURS[L.theme] || '#000000';
    this.shuts = this.glass && L.shut !== 'glass' ? (L.shut === 'colour' ? L.shutColour : '#000000') : '';
    this.bg = this.kind === 'plain' && p.clear ? hex(rgb(this.solid), 1 - p.clear / 100) : this.solid;
    this.turn(true);
  }
  clear() { this.shot = null; this.bright = null; this.now = null; if (this.isle.win) this.isle.picture('behind', ''); }
  // Open it may be of other stuff than closed: black, and glass under it. → the colours on it
  turn(atOnce) {
    const { shuts, glass } = this, shut = !!shuts && this.closed, m = this.isle.move;
    if (glass && shuts && shut !== this.shut && !atOnce && this.isle.win && this.isle.motion()[0]) { const from = this.cover; m.wave('cover', shut ? 160 : 220, (_t, _v, k) => { this.cover = mix(from, shut ? 1 : 0, k * (2 - k)); }); this.isle.after('cover', shut ? 180 : 240, () => { this.cover = this.shut ? 1 : 0; this.isle.redraw(); }); } else if (shut !== this.shut || atOnce) { m.calm('cover'); this.isle.stop('cover'); this.cover = shut ? 1 : 0; }
    this.shut = shut;
    this.pale = isPale(shut ? shuts : this.solid);
    const pale = this.pale, soft = glass || this.kind === 'real';
    this.fg = pale ? '#141416' : '#ffffff';
    this.key = !soft ? (pale ? '#00000014' : '#ffffff21') : glass ? (pale ? '#0000001a' : '#ffffff2e') : pale ? '#00000017' : '#ffffff26';
    this.line = !soft ? (pale ? '#0000001f' : '#ffffff1a') : glass ? (pale ? '#00000012' : '#ffffff1f') : pale ? '#0000000f' : '#ffffff1a';
  }
  // ---- what is behind it ----
  want(old = 1500) { if (this.L && this.glass && this.isle.win && !this.isle.hidden && now() - this.asked > old) { this.asked = now(); this.isle.does.send('grab', {}); } }
  // A picture of it, with Notchie itself in it unless it is whole. Only one from before it opened shows what is there.
  seen(m) {
    const { isle } = this;
    if (!this.glass || !isle.win || (!this.closed && this.shot && !m.whole)) return;
    const [w, h] = this.closed ? [isle.v.w, isle.v.h] : isle.size('rest'), [x, y] = isle.corner(w, h), gone = m.whole || isle.mode === 'away';
    const b = { x: x - m.x - 4, y: y - m.y - 4, w: w + 8, h: h + 8 }, side = w < h, parts = gone ? [[b.x, b.y, b.w, b.h]] : side ? [[b.x, b.y - 5, b.w, 4], [b.x, b.y + b.h + 1, b.w, 4]] : [[b.x - 5, b.y, 4, b.h], [b.x + b.w + 1, b.y, 4, b.h]];
    this.shot = { x: m.x, y: m.y, w: m.w, h: m.h, mend: gone ? null : [b.x, b.y, b.w, b.h] };
    isle.picture('behind', ''); isle.picture('behind', m.url);
    let n = null;
    try { n = isle.does.light(m.url, parts.map(([l, t, pw, ph]) => [l / m.w, t / m.h, pw / m.w, ph / m.h])); } catch (_) { /* as it was */ }
    if (n !== null) { const had = this.bright; this.bright = n > (had ? 150 : 175); if (had !== this.bright && this.L.tone === 'auto') { const shut = this.shut; this.look(this.L); this.shut = shut; isle.dress(); } }
    isle.redraw();
  }
  flats(w, h) {
    const { L } = this, f = L.flat;
    return L.style !== 'notch' ? [false, false, false, false] : L.aside ? [L.place === 'left', false, L.place === 'right', false] : [!!f.left, !L.place.startsWith('bottom'), !!f.right, L.place.startsWith('bottom')];
  }
  // ---- what is drawn under everything else: {items, ears: their colour or ''}; shape: the whole of it ----
  under(shape, w, h, r, x, y) {
    const { L, shuts, solid } = this, all = [0, 0, w, h], full = (fill, seen = 1) => ({ ...shape, fill, seen });
    if (this.kind === 'plain') return { items: [full(this.bg)], ears: this.bg };
    if (this.kind === 'real') { this.stand(w, h); const veil = Math.max(2, L.light !== L.sysLight ? Math.max(72, L.veil) : L.veil) / 100; return { items: [full(this.going ? solid : hex(rgb(solid), veil))], ears: '' }; }
    if (this.kind === 'mica') {
      const s = L.paint.screen, url = s && L.paint.desktop;
      this.isle.picture('desk', url || '');
      return { items: url ? [full(solid), { in: [{ image: 'desk', box: [-(s.x + x), -(s.y + y), s.w, s.h] }, { box: all, fill: hex(rgb(solid), 0.91) }], clip: shape }] : [full(solid)], ears: url ? hex(rgb(solid).map((n) => n * 0.86)) : solid };
    }
    const items = [], g = L.glass / 100, open = !this.closed, { light, dynamic, shot } = this, own = L.glassTint === CLEAR, tint = own && light ? [250, 250, 253] : rgb(L.glassTint);
    const side = L.aside ? (L.place === 'left' ? 2 : 3) : L.place.startsWith('bottom') ? 1 : 0, way = [[0, 0, 0, h], [0, h, 0, 0], [0, 0, w, 0], [w, 0, 0, 0]][side];
    if (L.apple) this.apple(w, h, r, x, y);
    if (this.cover < 1) {
      if (L.apple) items.push(...this.appleTint(full, open, g * 0.9, way));
      else if (shot) {
        // As clear and as tinted as Apple's own two kinds of glass, dark and light: the slider goes from the one to the other.
        const a = light ? mix(0.3, 0.72, g) : dynamic ? mix(this.bright ? 0.5 : 0.04, this.bright ? 0.72 : 0.6, g) : mix(0.2, 0.76, g), grey = light ? mix(222, 246, g) : dynamic ? mix(20, 38, g) : mix(70, 44, g), from = L.level * 0.0104;
        const to = [...(own ? [grey, grey, grey] : rgb(L.glassTint)), a, ...(dynamic ? [mix(0.05, 0.8, g), 0.8, open ? from : -1, open ? from + 0.48 : -0.5] : [mix(open ? 0.3 : 0.1, 1, g), light ? 1.2 : 0.9, -1, -0.5])], t = now(), near = this.now ? 1 - Math.exp(-Math.min(50, t - this.at) / 55) : 1;
        this.now = this.now ? this.now.map((v, i) => (Math.abs(to[i] - v) < 0.004 ? to[i] : v + (to[i] - v) * near)) : to; this.at = t;
        const n = this.now, turns = n.some((v, i) => v !== to[i]), m = this.isle.move, moving = turns || Math.abs(m.to.w - m.v.w) > 0.6 || Math.abs(m.to.h - m.v.h) > 0.6;
        if (turns) this.isle.after('glass', 16, () => this.isle.redraw());
        items.push({ in: [{ lens: 'behind', box: all, of: [shot.x - x, shot.y - y, shot.w, shot.h], round: r, flat: this.flats(), tint: hex(n.slice(0, 3), Math.min(0.999, n[3])), frost: n[4], light: n[5], bright: dynamic ? 1.1 : 1, ...(dynamic ? { melt: [['top', 'bottom', 'left', 'right'][side], n[6], n[7]] } : {}), ...(shot.mend ? { mend: shot.mend } : {}), rough: moving }], clip: shape });
      } else if (dynamic && open) {
        const f = L.level * 0.0106, at = (i) => Math.min(1, f + 0.48 * i); // (its own colour is under it)
        items.push(full(hex(tint, g * 0.108)), full({ line: way, stops: [[at(0), '#000000ff'], [at(0.25), '#050506e0'], [at(0.5), '#0e0e10a1'], [at(0.75), '#22222666'], [at(1), '#3c3c4245']] }));
      } else items.push(full(hex(tint, open ? 0.7 + g * 0.243 : Math.max(0.62, g * 0.9))));
      if (!shot && !L.apple) { const s = light ? ['#ffffff', '#ffffff8c', '#ffffff80', '#fffffff2'] : dynamic ? null : ['#ffffff9e', '#ffffff29', '#ffffff1a', '#ffffff6b']; items.push({ ...shape, box: [0.5, 0.5, w - 1, h - 1], stroke: s ? { line: [0, 0, w, h], stops: [[0, s[0]], [0.28, s[1]], [0.68, s[2]], [1, s[3]]] } : { line: way, stops: [[0, '#ffffff00'], [0.55, '#ffffff00'], [1, '#ffffff2b']] }, width: 1 }); }
    }
    if (shuts && this.cover > 0) items.push(full(shuts, this.cover));
    return { items, ears: shuts && this.shut ? shuts : dynamic ? '#000000' : L.apple ? '' : hex(tint, 0.5) };
  }
  // ---- Apple's own glass is behind the window (lib/apple-glass.js): here only its tint ----
  appleTint(full, open, glass, way) {
    const { L, light, dynamic } = this, own = L.glassTint !== CLEAR, c = own ? rgb(L.glassTint) : light ? [248, 248, 248] : [38, 38, 38], at = own ? glass * 0.7 + 0.12 : glass * 0.85;
    if (!dynamic || !open) return [full(hex(c, open ? at * 0.88 + 0.1 : at))];
    const f = L.level * 0.0106, p = (i) => Math.min(1, f + 0.48 * i);
    return [full(hex(c, glass * 0.7)), full({ line: way, stops: [[p(0), '#000000ff'], [p(0.25), '#000000d6'], [p(0.5), '#00000080'], [p(0.75), '#00000029'], [p(1), '#00000000']] })];
  }
  // It hears of a move a frame or two late, so it is told where that will be by then.
  apple(w, h, r) {
    const { isle, L } = this, { move } = isle, on = !!move.frame, ahead = (k) => (on ? Math.max(-60, Math.min(60, (move.speed[k] || 0) * 0.022)) : 0), n = (v) => Math.round(v * L.k * 4) / 4;
    w += ahead('w'); h += ahead('h'); r += ahead('r');
    let [x, y] = isle.corner(w, h); const gone = isle.mode === 'away' || (this.shut && !on) || w < 2 || h < 2;
    if (this.shut && w > 8 && h > 8) { x++; y++; w -= 2; h -= 2; } // all covered: not even its rim shows
    const m = { r: gone ? null : { x: n(x), y: n(y), w: n(w), h: n(h) }, round: Math.max(0, Math.min(n(r), n(w) / 2, n(h) / 2)), flat: this.flats().map(Number), light: this.light }, key = JSON.stringify(m);
    if (key !== this.lastOwn) { this.lastOwn = key; isle.does.send('apple', m); }
  }
  // ---- Windows' own, right behind the window ----
  // It shows a see-through window some 80 ms later than the one behind it, which would stick out. So while the shape changes it is one
  // solid colour; once it is still the material stands behind it and shows through.
  stand() {
    const { isle } = this, { move } = isle, there = !move.frame || ['w', 'h'].every((k) => Math.abs(move.to[k] - move.v[k]) < 0.6 && Math.abs(move.speed[k]) < 14), away = isle.mode === 'away', { w, h } = there ? move.to : move.v, [x, y] = isle.corner(w, h);
    const key = away ? '' : [x, y, w, h].map((v) => Math.round(v * 2)).join();
    if (!there) { if (key === this.stood || this.going) return; isle.stop('stood'); this.stood = ''; this.going = true; if (!isle.t.leaves) isle.after('leaves', 90, () => { if (this.going) this.mat(null); }); return; }
    isle.stop('leaves');
    const same = key === this.stood && !this.going;
    this.stood = key; this.mat(away ? null : { x, y, w, h });
    if (!same && !isle.t.stood) isle.after('stood', 50, () => { this.going = false; isle.redraw(); });
  }
  mat(b) {
    const { L } = this, up = b && !L.aside && L.place.startsWith('top') && L.flat.top && b.y === 0 ? 8 : 0, k = L.k; // its upper corners are over the edge
    const r = b && { x: b.x * k, y: b.y * k - up, w: b.w * k, h: b.h * k + up }, key = JSON.stringify(r);
    if (key !== this.lastMat) { this.lastMat = key; this.isle.does.send('mat', { r }); }
  }
  // Shown again, or another has its place: said anew.
  again() { this.lastMat = this.lastOwn = ''; this.stood = ''; }
}

module.exports = { Stuff, isPale };
