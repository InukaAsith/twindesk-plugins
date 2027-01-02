// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's Music page, for lib/menu.js: the song, whose it is where there is more than one place, where it is, its lyrics, the keys and
// the volume. As ui/notch.js draws it (drawMusic, drawTime, drawWave, drawLines, sing).
'use strict';

const C = require('../closed.js');
const Card = require('../card.js');
const { LINE, SUB, mixed } = require('./kit.js');

const HIGHS = { time: 32, lyrics: 44, keys: 44, loud: 24 }, WAVE = 26;
const now = () => performance.now();
const picks = (m) => m.places.length > 1;
const parts = (m) => m.part('music').order.filter((k) => !m.off('music', k) && (k !== 'lyrics' || m.under));
const tall = (m) => 116 + (picks(m) ? 34 : 0) + parts(m).reduce((n, k) => n + HIGHS[k], 0) - (parts(m).includes('loud') ? 2 : 0);
const big = (m) => Math.round(Math.max(84, Math.min(220, m.isle.h - 2 * C.RIM(m.L) - 344))); // the cover at a side: what the rest of it leaves
const at = ({ isle: { music } }) => (music && Number.isFinite(music.position) ? Math.min(music.duration || Infinity, music.position + (music.playing ? (now() - music.heard) / 1000 : 0)) : null);
const farOff = (m) => picks(m) && m.placeOn !== 'here' && m.farLoud !== null;
const colour = (m) => { const { isle } = m; return isle.music && isle.music.art && !m.L.private && isle.song ? isle.song : ''; };
const waves = ({ isle }) => !!(isle.music && isle.music.playing && isle.music.duration && isle.motion()[0] && !isle.saving && isle.L.waves && !isle.hidden);

function setFar(m, v) { m.farLoud = v; clearTimeout(m.farSent); m.farSent = setTimeout(() => m.send('device', { id: m.placeOn, what: 'volume', level: v }), 80); m.redraw(); }

// The song's place: hills of its own for each song, in the colours of its cover, up to where it is; they sway while it plays.
let hillsOf = '', hills = [], beat = 0;
function wave(k, m, x, y, w, part) {
  const { music } = m.isle, name = music.title + music.artist;
  if (hillsOf !== name) {
    hillsOf = name;
    let n = 7;
    for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    const next = () => { n = (n * 1103515245 + 12345) >>> 0; return (n >>> 16) / 65536; };
    hills = [0, 1, 2].map(() => Array.from({ length: 3 }, (_, i) => ({ long: [74, 41, 23][i] * (0.8 + next() * 0.5), at: next() * 6.3, high: [0.42, 0.34, 0.24][i] })));
  }
  const own = colour(m) || m.accent, base = WAVE - 7, x1 = 7 + (w - 14) * Math.min(1, Math.max(0, part)), list = [{ path: `M2 ${base}H${w - 2}`, stroke: k.key, width: 3 }];
  hills.forEach((waves2, l) => { // pale behind, its own colour in front; low at both ends
    let d = `M2 ${base}`;
    for (let p = 2; p <= x1; p += 3) {
      const ends = Math.min(1, (p - 2) / 26) * Math.min(1, (x1 - p) / 34), up = waves2.reduce((s, q, i) => s + q.high * (0.5 + 0.5 * Math.sin(p / q.long * 6.283 / 1.6 + q.at + beat * (i + 1) * 0.45)), 0);
      d += `L${p} ${(base - up * ends * ends * (3 - 2 * ends) * (base - 1) * [1, 0.8, 0.55][l]).toFixed(2)}`;
    }
    list.push({ path: `${d}L${x1.toFixed(2)} ${base}Z`, fill: mixed(own, '#ffffff', [0.5, 0.74, 1][l]), seen: [0.7, 0.8, 0.95][l] });
  });
  list.push({ path: `M2 ${base}H${x1.toFixed(2)}`, stroke: own, width: 3 }, { circle: [x1, base, 5], fill: own }, { circle: [x1, base, 5], stroke: '#ffffff', width: 2 });
  k.add({ in: list, at: [1, 0, 0, 1, x, y] });
}
// All its lines beside it, the one that is sung in the middle and large.
function verses(k, m, x, y, w, h) {
  const { isle } = m, all = isle.words.lines, on = isle.verse === undefined ? -1 : isle.verse, c = Math.max(0, Math.min(on, all.length - 1)), mid = y + h / 2 - (isle.v.verse || 0);
  const made = (i) => { const big2 = i === on, size = big2 ? 19 : 16, l = k.lines(all[i].text || '♪', w, size, big2 ? 700 : 600), high = l.length * size * 1.24 + 10; return { i, l, size, big2, high }; };
  const l = k.apart(() => {
    const put = (v, top) => {
      const over = k.over(`verse ${v.i}`);
      v.l.forEach((s, n) => k.text(s, x, top + 5 + n * v.size * 1.24, w + 4, v.size * 1.24, v.size, k.fg, { weight: v.big2 ? 700 : 600, seen: v.big2 ? 1 : over ? 0.7 : 0.34 }));
      const had = k.clip; k.clip = [x, Math.max(0, y), x + w, y + h];
      k.hit(`verse ${v.i}`, x, top, w, v.high, () => { const { music } = isle, t = all[v.i].at; if (!music) return; music.position = t; music.heard = now(); m.send('media', { a: 'seek', pos: t }); isle.sing(); m.redraw(); });
      k.clip = had;
    };
    const one = made(c); let up = mid - one.high / 2, low = mid + one.high / 2;
    m.verseHigh = (i) => (all[i] ? made(i).high : 0);
    put(one, up);
    for (let i = c - 1; i >= 0 && up > y - 40; i--) { const v = made(i); up -= v.high; put(v, up); }
    for (let i = c + 1; i < all.length && low < y + h + 40; i++) { const v = made(i); put(v, low); low += v.high; }
  });
  k.fade(l, x, y, w + 4, h, h * 0.26, h * 0.26, true);
}

module.exports = {
  tall, at,
  size: (m) => [m.beside ? 640 : 464, tall(m)],
  spots(m, w) {
    const { L, isle } = m, top = m.headroom(), face = L.face === 'none' ? 0 : 1, { music } = isle;
    const a = !music ? [w / 2 - 20, 4, 0.2, 0] : L.aside ? [(w - big(m)) / 2, 4 + top, big(m) / 84, music.art ? 1 : 0] : [22, 2 + top, 64 / 84, music.art ? 1 : 0];
    return [a, !music ? (picks(m) ? [0, 28 + top, 1.9, face] : [0, 48 + top, 2.7, face]) : !m.beside ? [w / 2 - 54, 28 + top, 1.9, face] : [w / 2 - 46, 21.2, 1.1, face]];
  },
  open(m) { m.outs = false; m.isle.does.look(); },
  close(m) { m.outs = false; },
  tick(m) { const { music } = m.isle; if (waves(m)) { if (!(m.slid && m.slid.key === 'place')) beat += 0.125; return 125; } return music && music.playing && music.duration ? 1000 : 0; },
  // The cover's light, strongest round it, and once more from the side of the words.
  under(k, m, w, h) {
    const { isle } = m, [a] = m.spots(m.size()[0]), l = Card.glow(isle, a, w, h, { ...k.of, accent: m.accent }, 'music');
    if (!l.length || !m.beside) return l;
    const c = (isle.song || m.accent).slice(0, 7), cx = w * 0.74, cy = h * 0.56, rx = Math.max(cx, w - cx) * Math.SQRT2, ry = Math.max(cy, h - cy) * Math.SQRT2, s = rx / ry, veil = (n) => c + Math.round(255 * n / 100).toString(16).padStart(2, '0');
    l.splice(1, 0, { box: [0, 0, w / s, h], fill: { round: [cx / s, cy, ry], stops: [[0, veil(8)], [0.48, veil(3)], [1, veil(0)]] }, at: [s, 0, 0, 1, 0, 0] });
    return l;
  },
  draw(k, m, x, y, w0, h) {
    const { L, isle } = m, { music } = isle, side = L.aside, beside = m.beside, w = beside ? 262 : w0, pick = side && music ? big(m) + (picks(m) ? 34 : 0) : picks(m) ? 34 : 0, faced = L.face !== 'none', Y = {};
    { let at2 = 72; for (const p of m.part('music').order) { Y[p] = at2; if (parts(m).includes(p)) at2 += HIGHS[p]; } }
    const on = (p) => parts(m).includes(p);
    // media from the other devices
    const dx = beside ? x + 512 : !L.topClock && !faced ? x + w - 18 : x + w - 24, dy = !L.topClock && !faced ? y - 8 : y - 37, far = L.devicesMedia;
    k.button('far', dx, dy, 28, 28, () => m.send('devicesMedia', { on: !L.devicesMedia }), (over) => {
      if (over) k.add({ circle: [dx + 14, dy + 14, 14], fill: k.key });
      k.mid('devices', dx, dy, 28, 28, 15, far ? m.accent : k.soft);
      if (!far) k.add({ path: `M${dx + 14 - 6.36} ${dy + 13.75 - 6.36}L${dx + 14 + 6.36} ${dy + 13.75 + 6.36}`, stroke: k.soft, width: 1.5 });
    });
    if (picks(m)) {
      const py = y + (side && music ? big(m) + 62 : 72), n = m.places.length, pw = (w - 4 - 2 * (n - 1)) / n;
      k.box(x, py, w, 28, 14, k.line);
      m.places.forEach((p, i) => { const px = x + 2 + i * (pw + 2), is = p.id === m.placeOn; k.button(`whose ${p.id}`, px, py + 2, pw, 24, () => { if (m.placeOn === p.id) return; m.placeOn = p.id; m.farLoud = null; m.redraw(); m.send('place', { id: p.id }); }, () => { if (is) k.box(px, py + 2, pw, 24, 12, k.key); k.text(p.name, px + 10, py + 2, pw - 20, 24, 12, is ? k.fg : k.soft, { weight: 600, align: 'middle' }); }); });
    }
    if (!music) { const over = picks(m) ? 92 : 84; k.none(far ? 'Nothing is playing' : 'Nothing is playing on this computer', x, y + over, w, h - over); return; }
    const title = L.private ? 'Music' : music.title, by = L.private ? '' : [music.artist, music.from && `on ${music.from}`].filter(Boolean).join(', ') || music.app || '', said = picks(m) && !L.private ? music.artist || music.app || '' : by;
    const wx = side ? x : x + 80, wy = y + (side ? big(m) + 14 : 12), ww = side ? w : w - 80 - (faced && !beside ? 84 : 0), al = side ? { align: 'middle' } : beside ? {} : k.loose;
    k.text(title, wx, wy, ww, 20.25, 15, k.fg, { weight: 600, ...al }).text(said, wx, wy + 20.25, ww, SUB, 12, k.soft, al);
    if (on('time') && music.duration && Number.isFinite(music.position)) {
      const ty = y + Y.time + pick, held = m.slid && m.slid.key === 'place', p = held ? m.slid.v * music.duration : at(m), a = Card.clock(p), z = Card.clock(music.duration), wa = k.wide(a, 11, 400, true), wz = k.wide(z, 11, 400, true), px = x + wa + 9, pw = Math.max(20, w - wa - wz - 18);
      k.text(a, x, ty, wa + 2, WAVE, 11, k.soft, { even: true }).text(z, x + w - wz, ty, wz + 2, WAVE, 11, k.soft, { even: true });
      wave(k, m, px, ty, pw, p / music.duration);
      k.hit('place', px, ty, pw, WAVE, null, { slide: (q) => Math.min(1, Math.max(0, (q - px - 6.5) / (pw - 13))), value: p / music.duration, set: (v, done) => { if (!done) return false; music.position = v * music.duration; music.heard = now(); m.send('media', { a: 'seek', pos: music.position }); isle.sing(); return true; } });
      k.steps(px, ty, pw, WAVE, 'place', 5 / music.duration);
    }
    if (on('lyrics')) {
      const ly = y + Y.lyrics + pick, c = isle.came2 === undefined ? 1 : isle.came2, next = isle.words.lines[(isle.verse === undefined ? -1 : isle.verse) + 1];
      k.add({ in: k.apart(() => k.text(isle.line || '♪', x, ly, w, 20.25, 15, k.fg, { weight: 600, align: 'middle' })), seen: c, at: [1, 0, 0, 1, 0, 9 * (1 - c) ** 2] });
      if (next) k.text(next.text, x, ly + 22, w, SUB, 12, k.soft, { align: 'middle' });
    }
    const ky = y + Y.keys + pick;
    if (on('keys')) ['prev', 'toggle', 'next'].forEach((a, i) => { const kx = x + w / 2 - 67 + i * 50, main = a === 'toggle'; k.round(`key ${a}`, main ? (music.playing ? 'pause' : 'play') : a, kx, ky, 34, main ? 16 : 19, k.fg, () => { if (main) isle.toggles(); else isle.does.skip(a); }, { back: main ? k.key : '' }); });
    k.round('lyrics', 'words', x + w - 26, ky + 4, 26, 15, L.lyrics ? m.accent : k.soft, () => { isle.asked2 = isle.songOf; m.send('lyrics', { on: !L.lyrics }); });
    k.round('unplay', 'x', x + w - 58, ky + 4, 26, 14, k.soft, () => isle.does.unplay(), { hover: k.key, on: k.fg });
    const outs = (isle.sound && isle.sound.outputs) || [], out = outs.length > 1 && !(picks(m) && m.placeOn !== 'here');
    if (out) k.round('out', 'out', x, ky + 4, 26, 15, k.soft, () => { m.outs = !m.outs; m.redraw(); });
    if (on('loud')) {
      const { sound } = isle, off = farOff(m), own = sound && Number.isFinite(sound.level) ? sound.level : 0, v = off ? m.farLoud : own, vy = y + Y.loud + pick;
      k.button('mute', x, vy, 16, 16, () => { if (off) { if (m.farLoud) m.farWas = m.farLoud; setFar(m, m.farLoud ? 0 : m.farWas || 0.5); } else if (sound) isle.setSound(sound.level, !sound.muted); }, () => k.icon((off ? !v : sound && (sound.muted || !v)) ? 'mute' : 'loud', x, vy, 16, k.soft));
      k.slider('volume', x + 25, vy, w - 25, 16, v, (to) => { if (farOff(m)) setFar(m, to); else isle.setSound(Math.round(to * 100) / 100); }, { on: colour(m) || (L.tabColors ? m.accent : L.accent) });
      k.steps(x, vy, w, 16, 'volume');
    }
    if (beside) { k.box(x + 274, y + 4, 1, h - 8, 0, k.line); verses(k, m, x + 288, y - 8, 308, h + 14); }
    if (m.outs && out) {
      const ow = Math.min(250, Math.max(...outs.map((o) => k.wide(o.name, 12))) + 30), oh = outs.length * 29 + 8, oy = y + h - 36 - oh;
      k.add({ box: [x - 0.5, oy - 0.5, ow + 1, oh + 1], round: 13.5, stroke: k.key, width: 1 }).box(x, oy, ow, oh, 13, isle.stuff.solid);
      k.hit('outs', x, oy, ow, oh, () => {});
      outs.forEach((o, i) => { const ry = oy + 5 + i * 29; k.button(`out ${o.id}`, x + 5, ry, ow - 10, 27, () => { m.outs = false; m.send('output', { id: o.id }); m.redraw(); }, () => { if (o.on) k.box(x + 5, ry, ow - 10, 27, 9, k.key); k.text(o.name, x + 15, ry, ow - 30 + 1, 27, 12, o.on ? m.accent : k.fg); }); });
    }
  },
  picks, farOff, LINE,
};
