// TwinDesk plugins, Crossing animations. GPL-3.0, see LICENSE.
// The animations, as frames of plain shapes for ctx.crossing.set() (TwinDesk's docs/plugins.md). Made once, when a
// style is picked: nothing here runs at a crossing.
//
// Each style: (u, o) → shapes, for u from 0 to 1. o: leaving, spot (no edge: all round the pointer), main, light, dark
// (colours). x is how far in from the edge, y along it from the pointer; what's at x < 0 is past the edge, not seen.
'use strict';

const TAU = Math.PI * 2;
const FRAME_MS = 17;
const MAX = 195 * 1024;
const CIRCLE = 0, SHAPE = 1, LINE = 2, SOFT = 3;

const rnd = (n) => { const x = Math.sin(n * 91.17 + 47.3) * 9631.77; return x - Math.floor(x); }; // the same each time
const clamp = (v) => Math.min(1, Math.max(0, v));
const out = (u) => 1 - (1 - clamp(u)) ** 3;
const inn = (u) => clamp(u) ** 2;
const back = (u) => { const v = clamp(u) - 1; return 1 + 2.7 * v ** 3 + 1.7 * v ** 2; }; // a little too far, then there
const part = (u, a, b) => clamp((u - a) / (b - a));
const circle = (c, a, w, x, y, r) => [CIRCLE, c, a, w, x, y, Math.max(0, r)];
const soft = (c, a, x, y, r) => [SOFT, c, a, 0, x, y, Math.max(0, r)];
function oval(c, a, w, rx, ry, n = 22, wobble = () => 1) {
  const p = [];
  for (let i = 0; i < n; i++) { const t = (i / n) * TAU, k = wobble(i, t); p.push(Math.cos(t) * rx * k, Math.sin(t) * ry * k); }
  return [SHAPE, c, a, w, ...p];
}
const blend = (a, b, k) => [16, 8, 0].reduce((n, s) => n | (Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s), 0);
// n directions: into the screen from an edge, all round without one.
const way = (i, n, o) => (o.spot ? (i / n) * TAU + rnd(i) * 0.4 : ((i + 0.5) / n - 0.5) * Math.PI * 0.94 + (rnd(i) - 0.5) * 0.2);

const STYLES = {
  // Waves that wash in from the edge, or run back out to it.
  tide: { name: 'Tide', ms: 720, draw(u, o) {
    const list = [];
    for (let k = 0; k < 4; k++) {
      const v = part(u, k * 0.11, 0.67 + k * 0.11), t = o.leaving ? 1 - v : v, a = Math.sin(v * Math.PI) * (1 - k * 0.17);
      if (a < 0.02) continue;
      const far = 8 + 88 * out(t), p = [];
      if (o.spot) { list.push(oval(k === 1 ? o.light : o.main, a, 3.4 - k * 0.6, far, far, 26, (i, w) => 1 + 0.07 * Math.sin(w * 6 + u * 9 + k))); continue; }
      for (let i = 0; i <= 16; i++) { const y = -150 + i * 18.75, c = Math.cos((y / 150) * (Math.PI / 2)); p.push(far * c ** 0.6 + 7 * c * Math.sin(y / 17 + u * 9 + k * 1.7), y); }
      if (k === 0) list.push([SHAPE, o.main, a * 0.2, 0, ...p]);
      list.push([LINE, k === 1 ? o.light : o.main, a, 4 - k * 0.7, ...p]);
    }
    return list;
  } },

  // Curtains of northern light.
  aurora: { name: 'Aurora', ms: 900, draw(u, o) {
    const a = Math.sin(clamp(u) * Math.PI) ** 0.8, sway = (o.leaving ? -1 : 1) * u * 3, list = [], n = o.spot ? 15 : 12;
    for (let k = 0; k < 2; k++) {
      const foot = [], top = [];
      for (let i = 0; i <= n; i++) {
        const q = o.spot ? (i / n) * TAU : (i / n) * 2 - 1, wave = Math.sin(q * (o.spot ? 3 : 4.2) + sway + k * 2.1), fade = o.spot ? 1 : Math.cos(q * Math.PI / 2) ** 0.6;
        const x = 8 + k * 26 + 12 * wave, h = (40 + 36 * Math.abs(Math.sin(q * (o.spot ? 4 : 5) - sway + k))) * fade * a;
        foot.push([q, x * fade]); top.push([q, x * fade + h]);
      }
      const at = ([q, x]) => (o.spot ? [Math.cos(q) * (18 + x), Math.sin(q) * (18 + x)] : [x, q * 165]);
      for (const f of [1, 0.6, 0.28]) list.push([SHAPE, k === 1 ? o.light : o.main, a * (k === 1 ? 0.14 : 0.28), 0, ...foot.flatMap(at), ...top.map(([q, x], i) => at([q, foot[i][1] + (x - foot[i][1]) * f])).reverse().flat()]);
      list.push([LINE, k === 1 ? o.light : o.main, a * 0.8, 1.8, ...foot.flatMap(at)]);
    }
    return list;
  } },

  // Petals on a breeze.
  petals: { name: 'Petals', ms: 950, draw(u, o) {
    const list = [];
    for (let i = 0; i < 15; i++) {
      const v = part(u, rnd(i + 5) * 0.25, 0.75 + rnd(i + 5) * 0.25), t = o.leaving ? 1 - v : v, a = Math.min(1, 5 * v, 3.5 * (1 - v));
      if (a < 0.02) continue;
      const w = way(i, 15, o), r = 12 + (60 + 90 * rnd(i + 30)) * out(t), s = 7 + 6 * rnd(i + 70), drift = 22 * Math.sin(t * 5 + i);
      const cx = Math.cos(w) * r - Math.sin(w) * drift, cy = Math.sin(w) * r + Math.cos(w) * drift, turn = rnd(i) * TAU + t * 5 * (i % 2 ? 1 : -1), flat = 0.35 + 0.3 * Math.abs(Math.sin(t * 7 + i));
      const p = [];
      for (const [x, y] of [[1, 0], [0.55, 0.62], [-0.2, 0.7], [-0.85, 0.3], [-1, 0], [-0.85, -0.3], [-0.2, -0.7], [0.55, -0.62]]) { const y2 = y * flat; p.push(cx + s * (x * Math.cos(turn) - y2 * Math.sin(turn)), cy + s * (x * Math.sin(turn) + y2 * Math.cos(turn))); }
      list.push([SHAPE, i % 4 ? o.main : o.light, a, 0, ...p]);
    }
    return list;
  } },

  // Stars come out, and lines join them.
  stars: { name: 'Constellation', ms: 950, draw(u, o) {
    const t = o.leaving ? 1 - u : u, a = o.leaving ? 1 : 1 - inn(part(u, 0.72, 1)), n = 9, list = [];
    const at = (i) => { const w = o.spot ? (i / n) * TAU : (i / (n - 1) - 0.5) * 2.8, r = (i % 2 ? 52 : 92) + 34 * rnd(i * 3 + 2); return [Math.cos(w) * r, Math.sin(w) * r]; };
    for (let i = 1; i < n; i++) {
      const k = out(part(t, 0.12 + i * 0.05, 0.3 + i * 0.05)), [x, y] = at(i - 1), [x2, y2] = at(i);
      if (k > 0) list.push([LINE, o.main, 0.65 * a, 1.6, x, y, x + (x2 - x) * k, y + (y2 - y) * k]);
    }
    for (let i = 0; i < n; i++) {
      const k = back(part(t, i * 0.05, 0.16 + i * 0.05)), [x, y] = at(i), s = (3.2 + 3 * rnd(i + 11)) * k * (1 + 0.25 * Math.sin(u * 14 + i * 2));
      if (k <= 0) continue;
      list.push(soft(o.main, 0.7 * a, x, y, s * 3.6), [SHAPE, o.light, a, 0, x + s * 1.9, y, x + s * 0.4, y + s * 0.4, x, y + s * 1.9, x - s * 0.4, y + s * 0.4, x - s * 1.9, y, x - s * 0.4, y - s * 0.4, x, y - s * 1.9, x + s * 0.4, y - s * 0.4]);
    }
    return list;
  } },

  // Paper confetti.
  confetti: { name: 'Confetti', ms: 950, draw(u, o) {
    const list = [], t = o.leaving ? 1 - u : u, mix = o.own ? [o.main, o.light, blend(o.main, o.light, 0.33), blend(o.main, o.light, 0.67), o.main] : [o.main, o.light, 0xffc53d, 0xff5d8f, 0x3ddc97];
    for (let i = 0; i < 26; i++) {
      const w = way(i, 26, o), r = 8 + (55 + 110 * rnd(i + 20)) * out(t * 1.15), a = Math.min(1, u * 9, (1 - u) * 4), s = 4 + 3.5 * rnd(i + 90);
      const cx = Math.cos(w) * r, cy = Math.sin(w) * r + (o.spot ? 34 * t * t : 0), turn = rnd(i + 3) * TAU + t * 9 * (rnd(i + 8) - 0.5), h = s * 0.55 * Math.cos(t * 11 + i), c = Math.cos(turn), n = Math.sin(turn), p = [];
      for (const [x, y] of [[-s, -h], [s, -h], [s, h], [-s, h]]) p.push(cx + x * c - y * n, cy + x * n + y * c);
      list.push([SHAPE, mix[i % 5], a, 0, ...p]);
    }
    return list;
  } },

  // Bars along the edge, as a sound playing.
  bars: { name: 'Sound bars', ms: 760, draw(u, o) {
    const list = [], n = 21, env = Math.sin(clamp(u) * Math.PI) ** 0.7;
    for (let i = 0; i < n; i++) {
      const q = Math.abs(i - 10) / 10, beat = 0.45 + 0.55 * Math.abs(Math.sin(u * 8 * (o.leaving ? -1 : 1) + i * 1.3 + rnd(i) * 3)), h = 88 * env * beat * (1 - q * q * 0.75), a = env * (1 - q * 0.45);
      if (h < 1) continue;
      if (o.spot) { const t = (i / n) * TAU, x = Math.cos(t), y = Math.sin(t), l = 88 * env * beat * 0.7; list.push([LINE, i % 3 ? o.main : o.light, env, 5, x * 26, y * 26, x * (26 + l), y * (26 + l)]); continue; }
      const y = (i - 10) * 13;
      list.push([LINE, o.main, a, 7, 0, y, h, y], circle(o.light, a, 0, h + 9 * env, y, 2.6));
    }
    return list;
  } },

  // A crystal of frost.
  frost: { name: 'Frost', ms: 850, draw(u, o) {
    const g = o.leaving ? 1 - inn(part(u, 0.3, 1)) : out(u * 1.7), a = Math.min(1, u * 8) * (1 - inn(part(u, 0.65, 1))), list = [soft(o.main, 0.5 * a, 0, 0, 80 * g)];
    for (let i = 0; i < 6; i++) {
      const w = (i / 6) * TAU + (o.leaving ? -0.3 : 0.3) * u, c = Math.cos(w), s = Math.sin(w), len = 122 * g;
      const path = [0, 0, c * len, s * len];
      list.push([LINE, o.main, a * 0.3, 8, ...path], [LINE, o.light, a, 2.6, ...path]);
      for (const f of [0.38, 0.6, 0.82]) {
        const b = 34 * (1.15 - f) * part(g, f, Math.min(1, f + 0.18));
        if (b > 0.5) for (const d of [-1, 1]) list.push([LINE, o.light, a, 2, c * len * f, s * len * f, c * len * f + Math.cos(w + d * 0.95) * b * 1.4, s * len * f + Math.sin(w + d * 0.95) * b * 1.4]);
      }
    }
    return list;
  } },

  // Fireflies that scatter, or gather to where the pointer goes.
  fireflies: { name: 'Fireflies', ms: 1000, draw(u, o) {
    const list = [], t = o.leaving ? 1 - u : u;
    for (let i = 0; i < 16; i++) {
      const w = way(i, 16, o) + 0.5 * Math.sin(t * 4 + i * 1.9), r = 6 + (40 + 110 * rnd(i + 50)) * out(t), glow = 0.45 + 0.55 * Math.abs(Math.sin(u * 7 + i * 2.2)), a = Math.min(1, u * 7, (1 - u) * 3.5) * glow;
      const x = Math.cos(w) * r, y = Math.sin(w) * r;
      list.push(soft(i % 4 ? o.main : o.light, a, x, y, 13 + 6 * rnd(i)), circle(o.light, a, 0, x, y, 2.2));
    }
    return list;
  } },
};

// [main, light, dark]; -1 is the system's accent colour.
const COLOURS = {
  system: ['Match the system', -1, 0xffffff, 0x10131c], blue: ['Blue', 0x2f8cff, 0xd6ecff, 0x07172e], violet: ['Violet', 0x9b5cff, 0xeadcff, 0x170a2e],
  pink: ['Pink', 0xff4f9a, 0xffe0ee, 0x2c0718], ember: ['Ember', 0xff7a1a, 0xffe9a8, 0x2b0d02], lime: ['Lime', 0x58d64b, 0xeaffd6, 0x06230a], ice: ['Ice', 0x35d6e8, 0xffffff, 0x04222b],
  custom: ['Your own'], // the settings main and second
};
const SIZES = { small: 0.7, normal: 1, large: 1.3 };
const SPEEDS = { quick: 0.7, normal: 1, slow: 1.4 };

const rgb = (hex, d) => (/^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : d);
const tidy = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k || 0; }; // || 0: no -0

// → what ctx.crossing.set() takes.
function make({ style, colour = 'system', size = 'normal', speed = 'normal', main: first, second }) {
  const s = STYLES[style];
  if (!s) return null;
  const own = colour === 'custom';
  const [, main, light, dark] = own ? ['', rgb(first, 0x2f8cff), rgb(second, 0xffffff)] : COLOURS[colour] || COLOURS.system;
  const k = SIZES[size] || 1, ms = Math.round(s.ms * (SPEEDS[speed] || 1)), top = Math.min(44, Math.round(ms / FRAME_MS));
  const clip = (leaving, spot, n) => ({
    ms, frames: Array.from({ length: n }, (_, i) => s.draw(i / (n - 1), { leaving, spot, main, light, dark, own }).filter((x) => x[2] > 0.01)
      .map(([kind, c, a, w, ...p]) => [kind, c, tidy(clamp(a), 2), tidy(w * k, 1), ...p.map((v) => tidy(Math.min(199, Math.max(-199, v * k)), 0))])),
  });
  // As many frames as TwinDesk takes (200 KB in all).
  for (let n = top; ; n -= 3) {
    const a = { leave: clip(true, false, n), arrive: clip(false, false, n), leaveSpot: clip(true, true, n), arriveSpot: clip(false, true, n) };
    if (n <= 20 || JSON.stringify(a).length < MAX) return a;
  }
}

module.exports = { STYLES, COLOURS, SIZES, SPEEDS, make };
