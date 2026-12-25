// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Notchie's face, drawn from a few numbers (how open the eyes are, how much the mouth smiles…), each on a spring of its own:
// a mood is only a set of them, so any mood flows into any other. The springs run while something moves and stop when it's
// still: asleep, or not to be seen, nothing runs and no timer waits.
'use strict';

// ---- springs ----
class Springs {
  // of: {name: value}; draw(values); feel(name) → [stiffness, damping]
  constructor(of, draw, feel) {
    this.v = { ...of }; this.to = { ...of }; this.speed = Object.fromEntries(Object.keys(of).map((k) => [k, 0]));
    Object.assign(this, { draw, feel, frame: 0, last: 0, waves: [], still: null });
  }
  set(to, snap) { Object.assign(this.to, to); if (snap) for (const k of Object.keys(to)) { this.v[k] = to[k]; this.speed[k] = 0; } this.go(); }
  kick(by) { for (const k of Object.keys(by)) this.speed[k] += by[k]; this.go(); }
  // For ms, fn(seconds, values, how far 0–1) moves the values it is given, on top of the springs.
  wave(name, ms, fn) { this.waves = this.waves.filter((w) => w.name !== name); this.waves.push({ name, ms, fn, at: performance.now() }); this.go(); }
  calm(name) { this.waves = this.waves.filter((w) => name && w.name !== name); }
  go() { if (!this.frame && !this.held) { this.last = performance.now(); this.frame = requestAnimationFrame((t) => this._step(t)); } }
  // least: ms between two drawings, for what needn't follow the display. A timer waits, not frames: those cost as much as drawing.
  _next(now) {
    const ms = this.least ? this.least(this) : 0;
    this.last = now;
    if (ms) { this.frame = -1; this.timer = setTimeout(() => { this.frame = requestAnimationFrame((t) => this._step(t)); }, ms - 8); } else this.frame = requestAnimationFrame((t) => this._step(t));
  }
  hold(yes) { this.held = yes; if (yes) { cancelAnimationFrame(this.frame); clearTimeout(this.timer); this.frame = 0; this.waves = []; } else this.go(); }
  _step(now) {
    this.frame = 0;
    let dt = Math.min(0.07, Math.max(0.001, (now - this.last) / 1000)), moving = false;
    this.last = now;
    const n = Math.ceil(dt / 0.006);
    dt /= n;
    for (const k of Object.keys(this.v)) {
      let x = this.v[k], s = this.speed[k];
      const to = this.to[k];
      if (x === to && !s) continue;
      const [stiff, damp] = this.feel(k), near = Math.max(0.002, this.fine && this.fine[k] ? this.fine[k] : 0.002);
      if (!stiff) { x = to; s = 0; } else for (let i = 0; i < n; i++) { s += ((to - x) * stiff - s * damp) * dt; x += s * dt; }
      if (Math.abs(to - x) < near && Math.abs(s) < near * 12) { x = to; s = 0; } else moving = true;
      this.v[k] = x; this.speed[k] = s;
    }
    let shown = this.v;
    if (this.waves.length) {
      shown = { ...this.v };
      this.waves = this.waves.filter((w) => now - w.at < w.ms);
      for (const w of this.waves) w.fn((now - w.at) / 1000, shown, (now - w.at) / w.ms);
      moving = true;
    }
    this.draw(shown);
    if (moving && !this.held) this._next(now); else if (this.still) this.still();
  }
}

// ---- how it is drawn ----
// A soft little body with a notch in the top of its head. The bumps beside the notch are its ears: they perk up, hang, and
// grow into a cat's or a rabbit's. The eyes slide round the body as it turns; asleep it melts.
const BASE = {
  open: 1, up: 0, down: 0, tilt: 0, eye: 1, shutL: 0, shutR: 0, heart: 0, px: 0, py: 0, lx: 0, ly: 0, // the eyes and where it turns
  mouth: 0, smile: 0.6, gap: 0, mw: 2, skew: 0, tongue: 0, blush: 0, tear: 0,
  ear: 1, earL: 0, earR: 0, point: 0, long: 0, dip: 1, melt: 0, fat: 0, // the body
  hp: 0, zap: 0, spiky: 0, wisk: 0, dx: 0, dy: 0, rot: 0, sx: 1, sy: 1,
};
const KINDS = {
  notchie: {},
  cat: { always: { point: 1, ear: 2.1, wisk: 1 } },
  bunny: { always: { long: 1, ear: 2.2 } },
  eyes: { bare: true }, // no body: two eyes on the dark
};
const MOODS = {
  calm: {},
  happy: { up: 1, mouth: 1, smile: 0.8, blush: 0.7, ear: 1.5 },
  joy: { up: 1, mouth: 1, smile: 0.7, gap: 0.7, mw: 2.5, blush: 0.9, ear: 2, dy: -1.5 },
  love: { mouth: 1, smile: 0.8, blush: 1, heart: 1, ear: 1.4, eye: 1.2 },
  curious: { open: 1.1, eye: 1.1, rot: 12, px: 0.35, py: -0.35, earR: 1.3, ear: 1.1 },
  surprised: { open: 1.2, eye: 1.22, mouth: 1, smile: 0, gap: 0.5, mw: 1.3, ear: 2, sy: 1.12, sx: 0.92 },
  scream: { up: 0.7, tilt: 0.5, mouth: 1, smile: 0, gap: 1.7, mw: 3.4, ear: 2.4, sy: 1.26, sx: 0.88, py: -0.4 },
  naughty: { down: 0.4, tilt: 0.35, px: 0.65, mouth: 1, smile: 0.8, skew: 0.7, mw: 1.9, rot: -8, ear: 1.2, earL: 1.2, point: 0.5 },
  cheeky: { shutR: 1, mouth: 1, smile: 0.8, tongue: 1, mw: 2.4, rot: -12, blush: 0.6, ear: 1.4 },
  sad: { tilt: -0.5, py: 0.55, mouth: 1, smile: -0.7, mw: 1.7, ear: 0.2, melt: 0.35, dip: 0.5 },
  cry: { tilt: -0.5, py: 0.35, mouth: 1, smile: -0.9, mw: 1.9, tear: 1, ear: 0.1, melt: 0.5, dip: 0.5 },
  bored: { down: 0.5, px: -0.6, py: 0.3, rot: -7, ear: 0.6, melt: 0.35 },
  sleepy: { down: 0.66, py: 0.4, ear: 0.4, melt: 0.55, sy: 0.92 },
  yawn: { down: 1, mouth: 1, smile: 0, gap: 1.15, mw: 2.1, ear: 0.7, sy: 1.1, py: -0.3 },
  asleep: { down: 1, py: 0.35, ear: 0.15, dip: 0.35, melt: 1.5, sy: 0.7, sx: 1.12, blush: 0.4 },
  focus: { down: 0.3, tilt: 0.25, py: 0.15, ear: 0.9 },
  dizzy: { eye: 0.9, mouth: 1, smile: -0.2, mw: 1.7, ear: 0.7 },
  zapped: { open: 1.1, eye: 0.75, mouth: 1, smile: 0, gap: 0.5, mw: 2.6, zap: 1, spiky: 1, ear: 2 },
  hungry: { open: 1.1, eye: 1.15, mouth: 1, smile: 0.5, gap: 1.8, mw: 4, ear: 1.6, py: -0.55, sy: 1.08 },
  chew: { up: 1, mouth: 1, smile: 0.3, mw: 1.8, blush: 0.8, fat: 1, ear: 1.2 },
  groove: { up: 1, mouth: 1, smile: 0.8, blush: 0.6, ear: 1.6 },
  cat: { point: 1, ear: 2.1, wisk: 1, mouth: 1, smile: 0.7 },
  bunny: { long: 1, ear: 2.2, mouth: 1, smile: 0.6, blush: 0.5 },
};
const r2 = (n) => Math.round(n * 100) / 100;
const mix = (a, b, k) => a + (b - a) * k;
const EW = 2.15, EH = 3.1; // an eye, half of it

function eye(v, side) {
  const shut = Math.min(1, Math.max(0, side < 0 ? v.shutL : v.shutR)), W = EW * v.eye * mix(1, 1.16, Math.max(v.up, v.down, shut)), H = EH * v.eye, line = 1.15;
  let top = mix(mix(-H * v.open, line, v.down), -line - 0.3, v.up), low = mix(mix(H * v.open, line + 0.3, v.down ** 4), -line, v.up);
  if (low < top + 0.3) { const m = (low + top) / 2; low = m + 0.15; top = m - 0.15; }
  top = mix(top, line - 0.2, shut); low = mix(low, line + 0.1, shut);
  const ends = (0.9 * Math.max(0, v.up) - 0.7 * v.down ** 2) * (1 - shut) - shut * 0.5, lean = v.tilt * H * 0.75 * (1 - shut) * -side; // the inner end lower: a frown
  const L = r2(-W), R = r2(W), l = r2(ends - lean * 0.35), r = r2(ends + lean * 0.35), t = 4 / 3, tl = r2(top * t - ends / 3 - lean), tr = r2(top * t - ends / 3 + lean), b = r2(low * t - ends / 3);
  return `M${L} ${l}C${L} ${tl} ${R} ${tr} ${R} ${r}C${R} ${b} ${L} ${b} ${L} ${l}Z`;
}
// Its outline, round (0, 0): a pebble, wider below as it melts, with two ears and the notch between them.
function outline(v) {
  const A = 12.6 + v.fat * 2.2, foot = A + v.melt * 3.4, T = -10.4, B = 11.6, P = Math.min(1, Math.max(0, v.point)), Q = Math.min(1, Math.max(0, v.long));
  const half = (side, extra) => {
    const up = T - Math.max(0, v.ear + extra) * mix(1.9, 3.6, Math.max(P * 0.55, Q)), x = mix(mix(7.4, 8.8, P), 5.6, Q), k = mix(mix(3.6, 0.9, P), 2.5, Q), wide = mix(1, 0.72, Q);
    return { x: x * side, up, in: (x - k) * side, out: (x + k * 0.95) * side, side: A * side * (Q > 0 ? 1 : wide), shoulder: mix(T * 0.45, T * 0.62, Math.max(P, Q)) };
  };
  const R = half(1, v.earR), L = half(-1, v.earL), dip = T + v.dip * mix(2.1, 1.1, Math.max(P, Q)), n = [];
  const p = (...a) => n.push(a.map((x) => (typeof x === 'number' ? r2(x) : x)).join(' '));
  p('M', 0, B); p('C', foot * 0.7, B, foot, B * 0.8, mix(A, foot, 0.7), 2.4); p('C', A * 0.98, R.shoulder, R.out, R.up, R.x, R.up);
  p('C', R.in, R.up, 3.1, dip, 0, dip); p('C', -3.1, dip, L.in, L.up, L.x, L.up); p('C', L.out, L.up, -A * 0.98, L.shoulder, -mix(A, foot, 0.7), 2.4); p('C', -foot, B * 0.8, -foot * 0.7, B, 0, B);
  return `${n.join('')}Z`;
}
// What each part of the drawing is, from the numbers: [part, attribute, value].
function parts(K, v) {
  const out = [], on = (id, k, x) => out.push([id, k, x]), seen = (id, x) => on(id, 'opacity', r2(Math.min(1, Math.max(0, x)))), bare = K.bare;
  // It stands on its foot: squashed, it sits lower instead of floating.
  on('body', 'transform', `translate(${r2(30 + v.dx + v.lx * 0.4)} ${r2(33.6 + v.dy + v.ly * 0.3)}) rotate(${r2(v.rot)}) scale(${r2(v.sx * (bare ? 1.5 : 1))} ${r2(v.sy * (bare ? 1.5 : 1))}) translate(0 ${bare ? -8 : -11.6})`);
  if (!bare) on('skin', 'd', outline(v));
  const turn = Math.max(-1.1, Math.min(1.1, v.px)), nod = Math.max(-1.1, Math.min(1.1, v.py)), ey = 0.4 + nod * 3.6 + v.melt * 1.4;
  for (const [n, side] of [['L', -1], ['R', 1]]) {
    const x = side * 4.5 + turn * 5, near = Math.sqrt(Math.max(0.12, 1 - (x / 12.4) ** 2)); // narrower towards the edge of the body: it is round
    on(`eye${n}`, 'transform', `translate(${r2(x)} ${r2(ey)}) scale(${r2(bare ? 1 : 0.35 + near * 0.7)} 1)`); on(`ball${n}`, 'd', eye(v, side));
    const shut = side < 0 ? v.shutL : v.shutR;
    seen(`shine${n}`, (1 - Math.max(v.up * 2.5, v.down * 1.5, shut * 2)) * (1 - v.heart)); on(`shine${n}`, 'transform', `scale(${r2(v.eye)})`);
    on(`ball${n}`, 'opacity', r2(1 - Math.min(1, v.heart))); seen(`heart${n}`, v.heart);
    on(`blush${n}`, 'transform', `translate(${r2(side * 8 + turn * 3.4)} ${r2(ey + 4.6)})`);
    if (!bare) seen(`blush${n}`, v.blush * 0.8); else seen(`blush${n}`, 0);
  }
  const w = v.mw, x = turn * 5.6 + v.skew * 0.9, y = ey + 4.5, a = v.smile * 1.7, g = v.gap * 3.4, cat = Math.max(0, Math.min(1, v.wisk - v.gap * 2));
  if (g > 0.25) { // open: glad, flat on top; else as round as an egg
    const c = Math.min(1, Math.max(0, v.smile * 2)), mid = y + g * 0.45, half = g * 0.62, roof = r2(mix(mid - half, mid - half * 0.35, c)), side = mix(mid, mid - half * 0.45, c), low = r2(mid + half), k = half * 0.56;
    on('mouth', 'd', `M${r2(x - w)} ${r2(side)}C${r2(x - w)} ${r2(mix(side - k, side, c))} ${r2(x - w * 0.56)} ${roof} ${r2(x)} ${roof}C${r2(x + w * 0.56)} ${roof} ${r2(x + w)} ${r2(mix(side - k, side, c))} ${r2(x + w)} ${r2(side)}C${r2(x + w)} ${r2(mix(side + k, low, c * 0.8))} ${r2(x + w * 0.56)} ${low} ${r2(x)} ${low}C${r2(x - w * 0.56)} ${low} ${r2(x - w)} ${r2(mix(side + k, low, c * 0.8))} ${r2(x - w)} ${r2(side)}Z`);
  } else {
    const dip = r2(y + a * (1 + cat * 0.25)), mid = r2(mix(y + a, y - a * 0.3, cat));
    on('mouth', 'd', `M${r2(x - w)} ${r2(y)}Q${r2(x - w / 2)} ${dip} ${r2(x)} ${mid}Q${r2(x + w / 2)} ${dip} ${r2(x + w)} ${r2(y - v.skew * 1.1)}`);
  }
  on('mouth', 'fill', g > 0.25 ? '#8c3246' : 'none');
  seen('mouth', bare ? 0 : v.mouth);
  on('tongue', 'transform', `translate(${r2(x + 0.5)} ${r2(y + a * 0.75)}) scale(1 ${r2(Math.max(0.01, v.tongue))})`); seen('tongue', bare ? 0 : v.tongue * 2);
  seen('wisk', bare ? 0 : v.wisk); on('wisk', 'transform', `translate(${r2(turn * 2.4)} ${r2(ey + 3.4)})`);
  seen('tear', bare ? 0 : v.tear); on('tear', 'transform', `translate(${r2(-4.8 + turn * 5)} ${r2(ey + 2.6 + Math.max(0, v.tear) * 2.6)})`);
  on('hp', 'transform', `translate(0 ${r2((1 - v.hp) * -26)})`); seen('hp', v.hp * 2);
  seen('zap', v.zap); seen('spiky', bare ? 0 : v.spiky * 1.4); on('spiky', 'transform', `translate(0 -10) scale(1 ${r2(Math.max(0.01, v.spiky))})`);
  return out;
}
const HEART = 'M0 2.700C-4.500-.3-3-3.300-1.260-3.150-.45-3.090 0-2.400 0-1.800 0-2.400.45-3.090 1.260-3.150 3-3.300 4.500-.3 0 2.700Z';
const draw = (id) => {
  const one = (n) => `<g data-p="eye${n}"><path class="ball" data-p="ball${n}"/><g data-p="shine${n}" opacity="0"><circle class="shine" cx="-.55" cy="-1.150" r=".72"/></g><path class="heart" data-p="heart${n}" opacity="0" d="${HEART}"/></g>`;
  return `<svg viewBox="0 0 60 40"><defs><radialGradient id="${id}s" cx=".36" cy=".2" r=".95"><stop class="s1" offset="0"/><stop class="s2" offset=".52"/><stop class="s3" offset="1"/></radialGradient></defs><g data-p="body"><path class="hair" data-p="spiky" opacity="0" d="M-10 3l-2.500-5 4 1.500-.5-5.500 4 3.500L-3.500-8 0-3.500 3.500-8 5-2.500 9-6l-.5 5.500 4-1.500L10 3"/><path class="skin" data-p="skin" fill="url(#${id}s)"/>${['L', 'R'].map((n) => `<ellipse class="blush" data-p="blush${n}" opacity="0" rx="1.900" ry="1.150"/>`).join('')}${one('L')}${one('R')}<path class="line" data-p="mouth" opacity="0"/><path class="tongue" data-p="tongue" opacity="0" d="M-1.200 0h2.400v1.500a1.200 1.200 0 0 1-2.400 0z"/><path class="line thin" data-p="wisk" opacity="0" d="M-9.500-.5l-5-.9M-9.500 1.300l-5 .9M9.500-.5l5-.9M9.500 1.300l5 .9"/><path class="tear" data-p="tear" opacity="0" d="M0-2q2.300 2.900 0 4q-2.300-1.100 0-4"/><g data-p="hp" opacity="0"><path class="band" d="M-13.600 0C-15-21 15-21 13.600 0"/><rect class="cup" x="-16.200" y="-4.500" width="5.600" height="10" rx="2.800"/><rect class="cup" x="10.600" y="-4.500" width="5.600" height="10" rx="2.800"/></g></g><g data-p="zap" opacity="0"><path class="zap" d="M9 9l3.500 3.500-3 1 3.500 4.500M51 9l-3.500 3.500 3 1-3.500 4.500M8 25l3.500 1.500-2.500 2 3.500 2.500M52 25l-3.500 1.500 2.500 2-3.500 2.500"/></g><g class="zz"><path d="M45 15h3.400l-3.400 4h3.400"/><path d="M50 7.500h4.400l-4.400 5.200h4.400"/></g></svg>`;
};
const kindOf = (id) => KINDS[id] || KINDS.notchie;
const target = (kind, mood) => { const a = kindOf(kind).always || {}, m = MOODS[mood] || {}, o = { ...BASE, ...a, ...m }; if (a.ear) o.ear = a.ear * Math.min(1.25, 0.55 + (m.ear === undefined ? 1 : m.ear) * 0.4); if (a.point) o.point = 1; return o; };

// Where there's no page: a picture of it, for its settings page and the tests.
const COAT = ['#ffffff', '#e4e7f5', '#aab2d4'];
const picture = (kind, mood, { id = 'n', extra = {}, coat = COAT, eyes = '#fff', accent = '#7cc4ff' } = {}) => {
  let s = draw(id);
  const K = kindOf(kind), put = new Map(), ink = K.bare ? eyes : '#1b1c26';
  for (const [p, k, x] of parts(K, { ...target(kind, mood), ...extra })) { if (!put.has(p)) put.set(p, {}); put.get(p)[k] = x; }
  s = s.replace(/data-p="(\w+)"( opacity="0")?/g, (all, p) => Object.entries(put.get(p) || {}).map(([k, x]) => `${k}="${x}"`).join(' '));
  const css = `.s1{stop-color:${coat[0]}}.s2{stop-color:${coat[1]}}.s3{stop-color:${coat[2]}}.i-${id} .ball{fill:${ink};stroke:${ink};stroke-width:.9;stroke-linejoin:round}.shine{fill:${K.bare ? 'none' : '#fff'}}.heart{fill:#ff4f79}.line{stroke:#1b1c26;stroke-width:1.050;stroke-linecap:round;stroke-linejoin:round}.thin{stroke:#8d95b8;stroke-width:.8}.blush{fill:#ff8fab}.tongue{fill:#ff8fa3}.tear{fill:#5bb8ff}.band{fill:none;stroke:${accent};stroke-width:2.2}.cup{fill:${accent}}.hair{fill:#dfe3f3}.zap{fill:none;stroke:#ffd84a;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}.zz{fill:none;stroke:#fff;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;opacity:${mood === 'asleep' ? 0.8 : 0}}`;
  return `<style>${css}</style><g class="i-${id}">${s.replace(/<svg viewBox="0 0 60 40">|<\/svg>/g, '')}</g>`;
};

// ---- how it behaves ----
const FEEL = { open: [420, 24], shutL: [1500, 62], shutR: [1500, 62], px: [330, 28], py: [330, 28], lx: [190, 21], ly: [190, 21], rot: [150, 13], dy: [260, 15], dx: [260, 17], sx: [330, 15], sy: [330, 15], ear: [260, 11], earL: [240, 10], earR: [240, 10], point: [190, 17], long: [190, 15], melt: [90, 15], fat: [200, 12], hp: [170, 14], gap: [340, 22], smile: [260, 19], spiky: [420, 16], tear: [40, 11], heart: [260, 22] };
// Its moves, at a of the beat (a turn is one there and back), e strong: bounce, sway, twirl, shuffle. Another one each time.
const ears = (v, a, e) => { v.earL += Math.max(0, a) * 1.3 * e; v.earR += Math.max(0, -a) * 1.3 * e; }; // they keep time
const MOVES = [
  (v, at, e) => { const a = Math.sin(at), b = Math.abs(a); ears(v, a, e); v.dy -= b * 5.5 * e; v.sy += (b - 0.45) * 0.24 * e; v.sx -= (b - 0.45) * 0.2 * e; },
  (v, at, e) => { const a = Math.sin(at); ears(v, a, e); v.rot += a * 17 * e; v.dx += a * 3 * e; v.px += a * 0.5 * e; },
  (v, at, e) => { const a = Math.sin(at); ears(v, a, e); v.px += Math.sin(at / 2) * 1.05 * e; v.sx *= 1 - (1 - Math.abs(Math.cos(at / 2))) * 0.16 * e; v.dy -= Math.abs(a) * 2.5 * e; },
  (v, at, e) => { const a = Math.sin(at); ears(v, a, e); v.dx += Math.sign(a) * Math.min(1, Math.abs(a) * 3) * 3.6 * e; v.dy -= Math.abs(Math.sin(at * 2)) * 2 * e; v.rot -= a * 6 * e; },
];
// One slow clock for all ready-made pictures (the dance, the song's wave), so what moves moves in the same drawing.
const Beat = {
  of: new Map(), n: 0, timer: 0,
  add(name, fn) { this.of.set(name, fn); fn(this.n); if (!this.timer) this.timer = setInterval(() => { this.n += 1; for (const f of this.of.values()) f(this.n); }, 125); },
  drop(name) { if (this.of.delete(name) && !this.of.size) { clearInterval(this.timer); this.timer = 0; } },
};
const LIVE_MS = 40; // between two drawings when it is drawn as it goes
const BORED_MS = 14000, SLEEP_MS = 30000;
const rand = (a, b) => a + Math.random() * (b - a);
const later = (ms) => new Promise((r) => { setTimeout(r, ms); });

class Face {
  constructor(el) {
    Object.assign(this, { el, kind: '', o: {}, seen: false, awake: true, base: 'calm', mood: 'calm', turn: 0, music: false, phones: false, pokes: 0, poked: 0, pet: 0 });
    this.springs = new Springs(BASE, (v) => this._draw(v), (k) => (this.o.none ? [0, 0] : FEEL[k] || [250, 22]));
    this.springs.least = () => LIVE_MS;
    this.springs.hold(true);
  }
  _draw(v) {
    for (const [p, k, x] of parts(kindOf(this.kind), v)) { const n = this.at[p], key = `${p}/${k}`; if (n && this.was[key] !== x) { this.was[key] = x; n.setAttribute(k, x); } }
  }

  // o: main.js's look: face, looks, blink, wink, sleep, acts, shift, dance
  set(o) {
    this.o = { ...o, none: o.still };
    if (o.face !== this.kind) {
      this.kind = o.face;
      this.el.innerHTML = this.kind === 'none' ? '' : draw('f');
      this.strip = document.createElement('i'); this.strip.className = 'pictures'; this.strip.append(document.createElement('canvas')); this.el.append(this.strip);
      this.at = Object.fromEntries([...this.el.querySelectorAll('[data-p]')].map((n) => [n.dataset.p, n]));
      this.was = {};
      this.turn += 1;
      this.springs.set({ ...target(this.kind, this.base), hp: this.phones ? 1 : 0 }, true);
      if (this.kind !== 'none') this._draw(this.springs.v);
    }
    this.springs.hold(!this.seen || this.kind === 'none');
    this.wake();
  }
  watch(on) { this.watched = on; } // the pointer is on it
  show(on) { if (this.seen === on) return; this.seen = on; this.springs.hold(!on || this.kind === 'none'); if (on) this.wake(); else { this._stop(); this._live(); } }
  _stop() { for (const k of ['next', 'night', 'dull', 'back']) { clearTimeout(this[k]); this[k] = 0; } }
  get on() { return this.seen && this.kind !== 'none'; }

  _be(mood, x, snap) { this._live(); this.mood = mood; const { px, py, lx, ly } = this.springs.to, to = { ...target(this.kind, mood), hp: this.phones ? 1 : 0, ...x }; if (this.eyes && !(MOODS[mood] || {}).px) Object.assign(to, { px, py, lx, ly }); this.springs.set(to, snap); }
  // A mood for a while, then back to what it was.
  feel(mood, ms = 1400, x, snap) {
    if (!this.on) return Promise.resolve();
    const mine = ++this.turn;
    if (!this.awake) this._up();
    this._be(mood, x, snap);
    clearTimeout(this.back);
    return new Promise((done) => { this.back = setTimeout(() => { if (mine === this.turn) this._be(this.base); done(mine === this.turn); }, ms); });
  }
  settle(mood) { if (this.base === mood) return; this.base = mood; if (this.awake && this.on) { this.turn += 1; this._be(mood); } }

  // ---- awake, bored, asleep ----
  _up() { this.awake = true; this.el.classList.remove('asleep'); }
  wake(startled) {
    const slept = !this.awake;
    this._up();
    for (const k of ['next', 'night', 'dull']) { clearTimeout(this[k]); this[k] = 0; }
    if (!this.on) return;
    if (slept && startled && this.o.acts) { this.springs.kick({ dy: -150, sy: 3 }); this.feel('surprised', 520).then((mine) => mine && this.feel('happy', 900)); } else if (slept || this.mood === 'bored' || this.mood === 'sleepy') this._be(this.base);
    if (this.small && this.saving) { if (this.o.sleep) this.night = setTimeout(() => this.rest(), SLEEP_MS); return; }
    if (this.o.acts) this.dull = setTimeout(() => this._bored(), BORED_MS);
    if (this.o.sleep) this.night = setTimeout(() => this.rest(), SLEEP_MS);
    if (this.o.blink || this.o.acts || this.o.shift) this._later();
  }
  async _bored() {
    if (this.base !== 'calm' || this.music) return;
    if (!await this.feel('bored', 2600)) return;
    this.springs.kick({ dy: 22, sy: -1.2 }); // a sigh
    await this.feel('bored', 1500, { px: 0.6 });
  }
  async rest() {
    clearTimeout(this.next); clearTimeout(this.dull);
    // Not asleep while you work or listen, but as still: it listens with its eyes closed until something happens.
    if (this.base === 'focus' || this.music) { if (!this.partying && this.o.dance !== 'always') { this.eyes = false; this.look(0, 0); this._be(this.music && this.base === 'calm' ? 'groove' : this.base); } return; }
    const quiet = this.small && this.saving;
    if (!quiet && this.o.acts && (!await this.feel('sleepy', 900) || !await this.feel('yawn', 1300) || !await this.feel('sleepy', 1100))) return;
    if (!this.seen) return;
    this.awake = false;
    this._stop();
    this.eyes = false;
    this._be('asleep', { px: 0, py: 0, lx: 0, ly: 0 }, quiet);
    this.el.classList.toggle('quiet', quiet);
    if (quiet) return;
    this.springs.wave('breathe', 3600, (t, v, k) => { const b = Math.sin(t * 1.75) * (1 - k); v.sy += b * 0.045; v.dy -= b * 0.9; });
    this.el.classList.add('asleep'); // z, z: twice, then all is still
  }

  // Now and then: a blink, a look around, and sometimes it is a cat, or has a face.
  _later() { this.next = setTimeout(() => { this._idle(); this._later(); }, this.small ? rand(9000, 18000) : rand(2800, 7000)); }
  _idle() {
    if (this.mood !== this.base) return;
    const n = Math.random();
    if (this.music && this.o.dance !== 'off' && n < 0.09) this.dance(2400); // about once a minute
    else if (this.o.shift && this.base === 'calm' && this.kind === 'notchie' && n < 0.24) this.shift();
    else if (this.o.acts && !this.eyes && n < 0.5) this._glance();
    else if (this.o.blink) { this.blink(); if (n > 0.86) setTimeout(() => this.blink(), 210); }
  }
  async _glance() {
    const x = Math.random() < 0.5 ? -1 : 1;
    this.look(x * rand(0.6, 1), rand(-0.4, 0.3));
    await later(rand(500, 1000));
    if (this.eyes) return;
    if (Math.random() < 0.5) { this.look(-x * 0.8, 0); await later(600); }
    if (!this.eyes) this.look(0, 0);
  }
  shift(to = Math.random() < 0.55 ? 'cat' : 'bunny') { this.springs.kick({ sy: -2.4, sx: 1.8 }); return this.feel(to, rand(5200, 9000)); }

  // Two drawings do: shut, open.
  blink() { if (!this.on) return; this.springs.set({ shutL: 1, shutR: 1 }, true); setTimeout(() => this.springs.set({ shutL: target(this.kind, this.mood).shutL, shutR: target(this.kind, this.mood).shutR }, true), 130); }
  wink() { this.springs.kick({ rot: 70 }); return this.feel('happy', 460, { up: 0, shutR: 1, rot: 8, earL: 1 }); }
  // Where it looks: -1 to 1 each way.
  // At the pointer it looks one of a few ways, each drawn once.
  look(x, y, held) {
    this.eyes = held === true;
    if (held) { x = Math.round(x * 3) / 3; y = Math.round(y * 2) / 2; if (x === this.springs.to.px && y === this.springs.to.py) return; }
    this.springs.set({ px: x, py: y, lx: x * 2.6, ly: y * 1.8 }, held === true);
  }

  // ---- things that happen ----
  // Ready-made pictures (_strip), but drawn as it goes when it was just clicked.
  dance(ms, asked, live) {
    if (!this.on || (this.o.dance === 'off' && !asked) || (this.small && this.saving && !asked)) return;
    this.step = ((this.step === undefined ? -1 : this.step) + 1) % 4;
    const way = this.step;
    if (!live || this.small) { this.feel('groove', ms, undefined, true); if (!this.small || !this.saving) this._strip(way); return; }
    this.feel('groove', ms);
    const beat = 5.6 + Math.random();
    this.springs.wave('dance', ms, (t, v, k) => MOVES[way](v, t * beat, Math.min(1, t * 3, (1 - k) * 6)));
  }
  // A round of the dance drawn once, as a strip of pictures, and the strip shifted: nothing is drawn again, whatever it lasts.
  async _strip(way) {
    const mine = this.turn, n = way === 2 ? 16 : 8, W = 84, H = 66, k = Math.min(3, this.el.getBoundingClientRect().width / 60 * devicePixelRatio || 1);
    const css = getComputedStyle(this.el), white = document.body.classList.contains('t-white');
    const look = { coat: white ? ['#eef0fb', '#cfd5ee', '#8f99c6'] : COAT, eyes: css.getPropertyValue('--fg').trim() || '#fff', accent: this.o.accent || '#7cc4ff' };
    const low = this.small; // there's no room above its ears in the closed shape
    const key = JSON.stringify([this.kind, way, low, this.phones, Math.round(k * 20), look]);
    if (this.strip.key !== key) {
      const to = { ...target(this.kind, 'groove'), hp: this.phones ? 1 : 0 };
      const all = Array.from({ length: n }, (_, i) => { const extra = { ...to }; MOVES[way](extra, (i / 8) * Math.PI * 2, 1); if (low) { extra.dy = extra.dy * 0.5 + 2.6; extra.ear = 0.9; } return `<g transform="translate(${i * W + 12} 16)">${picture(this.kind, 'groove', { id: `n${i}`, extra, ...look })}</g>`; }).join('');
      const img = new Image(), w = Math.ceil(W * k), h = Math.ceil(H * k);
      img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * n}" height="${h}" viewBox="0 0 ${W * n} ${H}" preserveAspectRatio="none">${all}</svg>`)}`;
      try { await img.decode(); } catch (_) { return; }
      const c = this.strip.firstChild;
      c.width = w * n; c.height = h; c.style.width = `${W * n}px`;
      c.getContext('2d').drawImage(img, 0, 0);
      this.strip.key = key;
    }
    if (mine !== this.turn || !this.on) return;
    this.el.classList.add('strip');
    const c = this.strip.firstChild;
    Beat.add('dance', (i) => { c.style.transform = `translateX(${-W * (i % n)}px)`; });
  }
  _live() { Beat.drop('dance'); this.el.classList.remove('strip'); }
  // Small at the edge, or where someone looks; and whether to spare the battery: then nothing moves by itself.
  where(small, saving) {
    if (this.small === small && this.saving === saving) return;
    const danced = this.mood === 'groove' && !this.partying;
    this.small = small; this.saving = saving;
    this._live();
    this.springs.calm('dance');
    if (this.partying) this.party(true); else if (danced && this.on && this.awake) { this.turn += 1; this._be(this.base); }
    if (this.on && this.awake) this.wake();
  }
  // Clicked while music plays: it dances until the song is over, or it's clicked again.
  party(on, clicked) {
    clearTimeout(this.partying); this.partying = 0;
    if (!on) { this.springs.calm('dance'); this.turn += 1; this._be(this.base); return; }
    const go = (live) => {
      this.partying = 0;
      if (!this.music) return;
      const ms = live ? 2600 : 8000;
      if (this.on) { this.wake(); this.dance(ms, true, live); }
      if (live || this.small || !this.saving) this.partying = setTimeout(go, ms - 200); // open on battery: one round for a click
    };
    if (clicked) return void go(true);
    go();
  }
  async act(what) {
    if (!this.on) return;
    if (!this.o.acts) { if (what === 'song' && this.o.wink) this.wink(); return; }
    this.wake();
    const S = this.springs, shake = (ms, by) => S.wave('shake', ms, (t, v, k) => { v.dx += Math.sin(t * 74) * by * (1 - k); v.rot += Math.sin(t * 61) * by * (1 - k); });
    switch (what) {
      case 'hello': S.kick({ dy: -150 }); if (await this.feel('joy', 900) && await this.wink()) this.feel('happy', 900); break;
      case 'charge': // the plug: a shock, then full of it
        S.wave('zap', 900, (t, v) => { v.dx += rand(-2.2, 2.2); v.dy += rand(-1.6, 1.6); v.rot += rand(-7, 7); v.zap = Math.random() < 0.3 ? 0 : 1; v.eye = rand(0.6, 1.1); v.earL = rand(-0.5, 1); v.earR = rand(-0.5, 1); });
        if (await this.feel('zapped', 900) && await this.feel('dizzy', 700, { spiky: 0.7 })) { S.kick({ dy: -160 }); this.feel('joy', 1500); }
        break;
      case 'unplugged': this.feel('sad', 1600); break;
      case 'low': this.feel('cry', 3000); break;
      case 'phones': S.kick({ dy: 40 }); if (await this.feel('surprised', 420)) this.dance(3200); break;
      case 'bare': this.feel('curious', 1200); break;
      case 'loud': shake(900, 3); this.feel('scream', 1000); break;
      case 'hush': this.feel('sleepy', 1200, { mouth: 1, smile: 0, mw: 1.4 }); break;
      case 'call': shake(700, 2); S.kick({ dy: -140 }); this.feel('surprised', 2200); break;
      case 'hungry': S.kick({ dy: -110 }); this.feel('hungry', 60000); break;
      case 'eat': S.wave('chew', 1100, (t, v) => { v.gap += Math.max(0, Math.sin(t * 17)) * 0.4; v.sy += Math.sin(t * 17) * 0.04; }); if (await this.feel('chew', 1100)) this.feel('love', 1100); break;
      case 'here': S.kick({ dy: -110 }); this.feel('joy', 1400); break;
      case 'gone': this.feel('sad', 1800); break;
      case 'break': this.feel('yawn', 1300).then((mine) => mine && this.feel('happy', 1500)); break;
      case 'note': this.feel('curious', 1500); break;
      default: this.feel(what, 1500);
    }
  }
  // Poked: it minds, then plays along, then it has had enough.
  poke() {
    if (!this.on || !this.o.acts) return;
    const now = performance.now();
    this.pokes = now - this.poked < 1600 ? this.pokes + 1 : 1;
    this.poked = now;
    this.wake();
    this.springs.kick({ sy: -5, sx: 4, dy: 60 });
    if (this.music) return void this.party(!this.partying, true);
    if (this.pokes <= 1) this.feel('surprised', 500).then((mine) => mine && this.feel('happy', 700));
    else if (this.pokes === 2) this.feel('naughty', 1500);
    else if (this.pokes <= 4) this.feel('cheeky', 1500);
    else if (this.pokes <= 6) { this.springs.wave('dizzy', 1700, (t, v) => { v.px = Math.cos(t * 9) * 0.95; v.py = Math.sin(t * 9) * 0.8; v.rot += Math.sin(t * 5) * 7; }); this.feel('dizzy', 1700); } else { this.pokes = 0; this.act('loud'); }
  }
  // The pointer back and forth over it.
  stroke() { this.pet += 1; clearTimeout(this.petted); this.petted = setTimeout(() => { this.pet = 0; }, 500); if (this.pet === 26 && this.on && this.o.acts) { this.pet = 0; this.feel('love', 2200); } }
  // The bar at the edge fills: it comes up, looks left, right, and at who is there.
  arrive(ms) {
    if (!this.on) return;
    this.wake();
    this.springs.kick({ dy: -60, sy: 4 });
    this.feel('curious', ms, { rot: 0, earR: 0 });
    const turn = this.turn, at = (k, x, y) => setTimeout(() => { if (turn === this.turn) this.look(x, y); }, ms * k);
    at(0.06, -0.9, 0.1); at(0.42, 0.9, 0.1); at(0.78, 0, 0.5);
    setTimeout(() => { if (turn === this.turn) this.blink(); }, ms * 0.36);
  }
  setMusic(on) {
    this.music = on;
    if (!on) { if (this.mood === 'groove') this._be(this.base); this.wake(); } // to bed, then
    if (!on && this.partying) this.party(false);
    clearTimeout(this.always);
    if (on && this.o.dance === 'always') { const go = () => { if (!this.music || this.o.dance !== 'always') return; if (this.on && this.awake) this.dance(8000); this.always = setTimeout(go, 7900); }; go(); }
  }
  setPhones(on) { if (this.phones === on) return; this.phones = on; if (this.on) { this.springs.set({ hp: on ? 1 : 0 }); this.act(on ? 'phones' : 'bare'); } }
}

if (typeof module !== 'undefined') module.exports = { KINDS, MOODS, BASE, picture, parts, target, Springs };
