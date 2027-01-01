// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Notchie's face, drawn from a few numbers (how open the eyes are, how much the mouth smiles…), each on a spring of its own:
// a mood is only a set of them, so any mood flows into any other. The springs run while something moves and stop when it's
// still: asleep, or not to be seen, nothing runs and no timer waits.
'use strict';

// Without a page there are no frames to wait for (lib/island.js): a timer does.
const nextFrame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(performance.now()), 16));
const noFrame = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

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
  go() { if (!this.frame && !this.held) { this.last = performance.now(); this.frame = nextFrame((t) => this._step(t)); } }
  // least: ms between two drawings, for what needn't follow the display. A timer waits, not frames: those cost as much as drawing.
  _next(now) {
    const ms = this.least ? this.least(this) : 0;
    this.last = now;
    if (ms) { this.frame = -1; this.timer = setTimeout(() => { this.frame = nextFrame((t) => this._step(t)); }, ms - 8); } else this.frame = nextFrame((t) => this._step(t));
  }
  hold(yes) { this.held = yes; if (yes) { noFrame(this.frame); clearTimeout(this.timer); this.frame = 0; this.waves = []; } else this.go(); }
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
  open: 1, up: 0, down: 0, tilt: 0, eye: 1, shutL: 0, shutR: 0, heart: 0, px: 0, py: 0, lx: 0, ly: 0, gx: 0, gy: 0, // (gx, gy: only the eyes, at the pointer)
  // the eyes and where it turns
  mouth: 0, smile: 0.6, gap: 0, mw: 2, skew: 0, tongue: 0, blush: 0, tear: 0,
  ear: 1, earL: 0, earR: 0, point: 0, long: 0, dip: 1, melt: 0, fat: 0, // the body
  mad: 0, paw: 0, spin: 0, // cross; a paw at the glass; round its middle
  hp: 0, cap: 0, zap: 0, spiky: 0, wisk: 0, dx: 0, dy: 0, rot: 0, sx: 1, sy: 1,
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
  kiss: { up: 1, mouth: 1, smile: 0, gap: 0.3, mw: 0.95, blush: 1, ear: 1.5, rot: 7 },
  angry: { down: 0.12, tilt: 1, mouth: 1, smile: -0.7, mw: 2, ear: 0.45, dip: 0.6, mad: 1, sx: 1.05 },
  sulk: { down: 0.4, tilt: 0.9, px: -1, rot: -6, mouth: 1, smile: -0.7, mw: 1.6, ear: 0.4, mad: 0.55 },
  sad: { tilt: -0.5, py: 0.55, mouth: 1, smile: -0.7, mw: 1.7, ear: 0.2, melt: 0.35, dip: 0.5 },
  cry: { tilt: -0.5, py: 0.35, mouth: 1, smile: -0.9, mw: 1.9, tear: 1, ear: 0.1, melt: 0.5, dip: 0.5 },
  bored: { down: 0.5, px: -0.6, py: 0.3, rot: -7, ear: 0.6, melt: 0.35 },
  sleepy: { down: 0.82, px: -0.12, py: 0.3, rot: -4, mouth: 1, smile: 0.4, mw: 1.3, ear: 0.7, melt: 0.35, blush: 0.8, sy: 0.96, cap: 1 },
  yawn: { cap: 1, down: 1, mouth: 1, smile: 0, gap: 1.15, mw: 2.1, ear: 0.7, sy: 1.1, py: -0.3 },
  asleep: { down: 1, px: -0.22, py: 0.3, rot: -9, mouth: 1, smile: 0.55, mw: 1.5, ear: 0.75, melt: 0.6, fat: 0.35, sy: 0.92, sx: 1.05, blush: 1, cap: 1 }, // tucked in, in its nightcap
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
  on('body', 'transform', `translate(${r2(30 + v.dx + v.lx * 0.4)} ${r2(33.6 + v.dy + v.ly * 0.3)}) rotate(${r2(v.rot)}) scale(${r2(v.sx * (bare ? 1.5 : 1))} ${r2(v.sy * (bare ? 1.5 : 1))}) translate(0 ${bare ? -8 : -11.6})${v.spin ? ` rotate(${r2(v.spin)})` : ''}`);
  if (!bare) { const d = outline(v); on('skin', 'd', d); if (v.mad > 0.01) on('flush', 'd', d); }
  seen('flush', bare ? 0 : v.mad * 0.34); seen('vein', bare ? 0 : v.mad * 1.4 - 0.4);
  on('paw', 'transform', `translate(${r2(6.5 - v.paw * 2)} ${r2(8 - v.paw * 5)}) scale(${r2(Math.max(0.01, v.paw))})`); seen('paw', bare ? 0 : v.paw * 4);
  const turn = Math.max(-1.1, Math.min(1.1, v.px)), nod = Math.max(-1.1, Math.min(1.1, v.py)), ey = 0.4 + nod * 3.6 + v.melt * 1.4;
  for (const [n, side] of [['L', -1], ['R', 1]]) {
    const x = side * 4.5 + turn * 5 + v.gx * 2.3, near = Math.sqrt(Math.max(0.12, 1 - (x / 12.4) ** 2)); // narrower towards the edge of the body: it is round
    on(`eye${n}`, 'transform', `translate(${r2(x)} ${r2(ey + v.gy * 1.8)}) scale(${r2(bare ? 1 : 0.35 + near * 0.7)} 1)`); on(`ball${n}`, 'd', eye(v, side));
    const shut = side < 0 ? v.shutL : v.shutR;
    // The glint goes by shrinking: something this small, half seen, was drawn as a white square.
    on(`shine${n}`, 'transform', `translate(-.55 -1.150) scale(${r2(v.eye * Math.min(1, Math.max(0, 1 - Math.max(v.up * 2.5, v.down * 1.5, shut * 2))) * (1 - Math.min(1, Math.max(0, v.heart))))})`);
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
  on('top', 'transform', `translate(${r2(turn * 1.6)} ${r2(v.melt * 1.2)})`); seen('top', bare ? 0 : 1 - v.hp - v.cap);
  seen('cap', bare ? 0 : v.cap - v.hp); on('cap', 'transform', `translate(${r2(turn * 1.6)} ${r2(v.melt * 1.2 - (1 - v.cap) * 9)})`); on('specs', 'transform', `translate(${r2(turn * 5)} ${r2(ey)})`); seen('specs', bare ? 0 : 1);
  seen('zap', v.zap); seen('spiky', bare ? 0 : v.spiky * 1.4); on('spiky', 'transform', `translate(0 -10) scale(1 ${r2(Math.max(0.01, v.spiky))})`);
  return out;
}
// What it can put on: drawn on its head (about 0, -9) or round its eyes. a: the accent.
const WEAR = {
  phones: { label: 'Headphones' }, // (drawn already: they come with real ones too)
  bow: { label: 'Bow', at: 'top', d: (a) => `<g transform="translate(7 -10.500) rotate(14)" fill="${a}" stroke="#0003" stroke-width=".4"><path d="M0 0C-2-3.400-5.600-3.600-5.400 0-5.600 3.600-2 3.400 0 0ZM0 0C2-3.400 5.600-3.600 5.400 0 5.600 3.600 2 3.400 0 0Z"/><circle r="1.500"/></g>` },
  flower: { label: 'Flower', at: 'top', d: () => `<g transform="translate(-7 -10)">${[0, 72, 144, 216, 288].map((r) => `<circle cy="-2.300" r="1.900" fill="#ff9ec4" transform="rotate(${r})"/>`).join('')}<circle r="1.500" fill="#ffd166"/></g>` },
  hat: { label: 'Top hat', at: 'top', d: (a) => `<g transform="translate(0 -8.600) rotate(-7)"><path d="M-4.600 0-5.200-8.600Q0-9.800 5.200-8.600L4.600 0Z" fill="#3a3d52"/><path d="M-4.700-1.200-4.880-3.600Q0-2.700 4.880-3.600L4.700-1.200Z" fill="${a}"/><ellipse rx="8" ry="1.500" fill="#4a4e68"/></g>` },
  crown: { label: 'Crown', at: 'top', d: () => '<g transform="translate(0 -8.300)"><path d="M-5.600 0-6.600-6.800-3-3.600 0-8.200 3-3.600 6.600-6.800 5.600 0Q0 1.300-5.600 0Z" fill="#ffd24a" stroke="#d99a1c" stroke-width=".5" stroke-linejoin="round"/><circle cy="-2" r="1" fill="#ff5d7d"/></g>' },
  party: { label: 'Party hat', at: 'top', d: (a) => `<g transform="translate(0 -8.200) rotate(6)"><path d="M-4.600 0 0-10.500 4.600 0Q0 1.400-4.600 0Z" fill="${a}"/><path d="M-3.300-3 2.200-5.400M-4.400-.4 3.700-2.500" stroke="#fff" stroke-width="1.100" fill="none"/><circle cy="-10.600" r="1.600" fill="#fff"/></g>` },
  glasses: { label: 'Glasses', at: 'specs', d: () => '<g fill="#ffffff26" stroke="#2b2d3d" stroke-width=".9"><circle cx="-4.700" r="4"/><circle cx="4.700" r="4"/><path d="M-.8-.6Q0-1.300.8-.6" fill="none"/></g>' },
  shades: { label: 'Sunglasses', at: 'specs', d: () => '<g fill="#15161f"><path d="M-9.200-2.600H9.200L8.600.6Q7.900 3.200 4.900 3.200 1.700 3.200 1-.9H-1Q-1.700 3.200-4.900 3.200-7.900 3.200-8.600.6Z"/><path d="M-7.400-1.300-5.600 1.300M2.600-1.300 4.400 1.300" stroke="#fff5" stroke-width=".8"/></g>' },
};
const worn = (wear, at, accent) => (wear || []).filter((id) => WEAR[id] && WEAR[id].at === at).map((id) => WEAR[id].d(accent)).join('');
// With glasses it turns its face less, or they would leave its head.
const fitted = (v, wear) => ((wear || []).some((id) => WEAR[id] && WEAR[id].at === 'specs') ? { ...v, px: Math.max(-0.4, Math.min(0.4, v.px)), gx: v.gx * 0.6, gy: v.gy * 0.6 } : v);
const HEART = 'M0 2.700C-4.500-.3-3-3.300-1.260-3.150-.45-3.090 0-2.400 0-1.800 0-2.400.45-3.090 1.260-3.150 3-3.300 4.500-.3 0 2.700Z';
const draw = (id) => {
  const one = (n) => `<g data-p="eye${n}"><path class="ball" data-p="ball${n}"/><path class="shine" data-p="shine${n}" transform="scale(0)" d="M.72 0C.72.96-.72.96-.72 0-.72-.96.72-.96.72 0Z"/><path class="heart" data-p="heart${n}" opacity="0" d="${HEART}"/></g>`;
  return `<svg viewBox="0 0 60 40"><defs><radialGradient id="${id}s" cx=".36" cy=".2" r=".95"><stop class="s1" offset="0"/><stop class="s2" offset=".52"/><stop class="s3" offset="1"/></radialGradient></defs><g data-p="body"><path class="hair" data-p="spiky" opacity="0" d="M-10 3l-2.500-5 4 1.500-.5-5.500 4 3.500L-3.500-8 0-3.500 3.500-8 5-2.500 9-6l-.5 5.500 4-1.500L10 3"/><path class="skin" data-p="skin" fill="url(#${id}s)"/><path class="flush" data-p="flush" opacity="0"/>${['L', 'R'].map((n) => `<ellipse class="blush" data-p="blush${n}" opacity="0" rx="1.900" ry="1.150"/>`).join('')}${one('L')}${one('R')}<path class="line" data-p="mouth" opacity="0"/><path class="tongue" data-p="tongue" opacity="0" d="M-1.200 0h2.400v1.500a1.200 1.200 0 0 1-2.400 0z"/><path class="line thin" data-p="wisk" opacity="0" d="M-9.500-.5l-5-.9M-9.500 1.300l-5 .9M9.500-.5l5-.9M9.500 1.300l5 .9"/><path class="tear" data-p="tear" opacity="0" d="M0-2q2.300 2.900 0 4q-2.300-1.100 0-4"/><g data-p="specs"></g><g data-p="top"></g><g data-p="cap" opacity="0"><path d="M-7.200-8.200C-6.400-14.500-1-18.600 5.200-16.600 10.800-14.800 14-10.400 14.600-5.600 11.400-9.200 9-9.800 7-8.200Z" fill="#7f9cf5"/><path d="M-3.900-13.500C-2.800-11.800-2.500-10-2.700-8.300M2.300-17C4-14.200 4.600-11 4.200-8.300M8.600-15.200C10-13 10.400-11 10.200-9.300" fill="none" stroke="#c9d6ff" stroke-width="1.300" stroke-linecap="round"/><path d="M-7.600-7.700Q0-5.900 7.600-7.700" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="14.700" cy="-4.600" r="2.300" fill="#fff"/></g><path class="vein" data-p="vein" opacity="0" d="M7.200-8.800Q9.200-8.400 9.100-10.400M10.500-10.400Q10.400-8.400 12.400-8.800M12.400-7.300Q10.400-7.600 10.500-5.700M9.100-5.700Q9.200-7.600 7.200-7.300"/><g data-p="hp" opacity="0"><path class="band" d="M-13.600 0C-15-21 15-21 13.600 0"/><rect class="cup" x="-16.200" y="-4.500" width="5.600" height="10" rx="2.800"/><rect class="cup" x="10.600" y="-4.500" width="5.600" height="10" rx="2.800"/></g><g data-p="paw" opacity="0"><circle class="paw" r="6"/><ellipse class="pad" cy="1.700" rx="2.500" ry="2"/><circle class="pad" cx="-3" cy="-1.500" r="1.050"/><circle class="pad" cy="-2.900" r="1.150"/><circle class="pad" cx="3" cy="-1.500" r="1.050"/></g></g><g data-p="zap" opacity="0"><path class="zap" d="M9 9l3.500 3.500-3 1 3.500 4.500M51 9l-3.500 3.500 3 1-3.500 4.500M8 25l3.500 1.500-2.500 2 3.500 2.500M52 25l-3.500 1.500 2.500 2-3.500 2.500"/></g><g class="zz"><path d="M49 12h3.200l-3.200 3.800h3.200"/><path d="M53.500 4.500h4.200l-4.200 5h4.200"/></g></svg>`;
};
const kindOf = (id) => KINDS[id] || KINDS.notchie;
const target = (kind, mood) => { const a = kindOf(kind).always || {}, m = MOODS[mood] || {}, o = { ...BASE, ...a, ...m }; if (a.ear) o.ear = a.ear * Math.min(1.25, 0.55 + (m.ear === undefined ? 1 : m.ear) * 0.4); if (a.point) o.point = 1; return o; };

// Where there's no page: a picture of it, for its settings page and the tests.
const COAT = ['#ffffff', '#e4e7f5', '#aab2d4'];
const picture = (kind, mood, { id = 'n', extra = {}, coat = COAT, eyes = '#fff', accent = '#7cc4ff', wear = [] } = {}) => {
  let s = draw(id).replace('<g data-p="specs">', (x) => x + worn(wear, 'specs', accent)).replace('<g data-p="top">', (x) => x + worn(wear, 'top', accent));
  const K = kindOf(kind), put = new Map(), ink = K.bare ? eyes : '#1b1c26';
  for (const [p, k, x] of parts(K, fitted({ ...target(kind, mood), ...(wear.includes('phones') ? { hp: 1 } : {}), ...extra }, wear))) { if (!put.has(p)) put.set(p, {}); put.get(p)[k] = x; }
  s = s.replace(/data-p="(\w+)"( opacity="0"| transform="scale\(0\)")?/g, (all, p) => Object.entries(put.get(p) || {}).map(([k, x]) => `${k}="${x}"`).join(' '));
  const css = `.s1{stop-color:${coat[0]}}.s2{stop-color:${coat[1]}}.s3{stop-color:${coat[2]}}.i-${id} .ball{fill:${ink};stroke:${ink};stroke-width:.9;stroke-linejoin:round}.shine{fill:${K.bare ? 'none' : '#fff'}}.heart{fill:#ff4f79}.line{stroke:#1b1c26;stroke-width:1.050;stroke-linecap:round;stroke-linejoin:round}.thin{stroke:#8d95b8;stroke-width:.8}.blush{fill:#ff8fab}.tongue{fill:#ff8fa3}.tear{fill:#5bb8ff}.band{fill:none;stroke:${accent};stroke-width:2.2}.cup{fill:${accent}}.hair{fill:#dfe3f3}.flush{fill:#ff3b3b}.vein{fill:none;stroke:#ff4545;stroke-width:1.1;stroke-linecap:round}.paw{fill:#fff;stroke:#c9cfe6;stroke-width:.6}.pad{fill:#ff9db3}.zap{fill:none;stroke:#ffd84a;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}.zz{fill:none;stroke:#fff;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;opacity:${mood === 'asleep' ? 0.8 : 0}}`;
  return `<style>${css}</style><g class="i-${id}">${s.replace(/<svg viewBox="0 0 60 40">|<\/svg>/g, '')}</g>`;
};

// ---- how it behaves ----
const FEEL = { gx: [330, 28], gy: [330, 28], open: [420, 24], shutL: [1500, 62], shutR: [1500, 62], px: [330, 28], py: [330, 28], lx: [190, 21], ly: [190, 21], rot: [150, 13], dy: [260, 15], dx: [260, 17], sx: [330, 15], sy: [330, 15], ear: [260, 11], earL: [240, 10], earR: [240, 10], point: [190, 17], long: [190, 15], melt: [90, 15], fat: [200, 12], hp: [170, 14], gap: [340, 22], smile: [260, 19], spiky: [420, 16], tear: [40, 11], heart: [260, 22] };
// Its moves, at a of the beat (a turn is one there and back), e strong: bounce, sway, twirl, shuffle. Another one each time.
const ears = (v, a, e) => { v.earL += Math.max(0, a) * 1.3 * e; v.earR += Math.max(0, -a) * 1.3 * e; }; // they keep time
const part = (at) => { const f = at / (Math.PI * 2); return (f % 1 + 1) % 1; }, ease = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const MOVES = [
  (v, at, e) => { const a = Math.sin(at), b = Math.abs(a); ears(v, a, e); v.dy -= b * 5.5 * e; v.sy += (b - 0.45) * 0.24 * e; v.sx -= (b - 0.45) * 0.2 * e; },
  (v, at, e) => { const a = Math.sin(at); ears(v, a, e); v.rot += a * 17 * e; v.dx += a * 3 * e; v.px += a * 0.5 * e; },
  (v, at, e) => { const a = Math.sin(at); ears(v, a, e); v.px += Math.sin(at / 2) * 1.05 * e; v.sx *= 1 - (1 - Math.abs(Math.cos(at / 2))) * 0.16 * e; v.dy -= Math.abs(a) * 2.5 * e; },
  (v, at, e) => { const a = Math.sin(at); ears(v, a, e); v.dx += Math.sign(a) * Math.min(1, Math.abs(a) * 3) * 3.6 * e; v.dy -= Math.abs(Math.sin(at * 2)) * 2 * e; v.rot -= a * 6 * e; },
  // once round, a flip like a card, a somersault, a shimmy
  (v, at, e) => { const f = part(at / 2), t = ease(f / 0.62); v.spin += 360 * t * e; v.dy -= Math.sin(t * Math.PI) * 2.5 * e; ears(v, Math.sin(at), e); if (t === 1) v.sy -= Math.abs(Math.sin(at)) * 0.1 * e; },
  (v, at, e) => { const f = part(at / 2), t = ease(f / 0.55); v.sx *= mix(1, Math.cos(t * Math.PI * 2), e); v.dy -= Math.sin(t * Math.PI) * 5 * e; ears(v, Math.sin(at), e); v.rot += (t === 1 ? Math.sin(at) * 8 : 0) * e; },
  (v, at, e) => { const f = part(at / 2), t = ease((f - 0.12) / 0.5), low = f < 0.12 ? f / 0.12 : f > 0.62 && f < 0.78 ? 1 - (f - 0.62) / 0.16 : 0; v.spin -= 360 * t * e; v.dy -= Math.sin(t * Math.PI) * 8 * e; v.sy -= low * 0.18 * e; v.sx += low * 0.14 * e; },
  (v, at, e) => { const a = Math.sin(at * 3); v.dx += a * 1.7 * e; v.rot += a * 5 * e; v.dy += (Math.sin(at) * 0.5 + 0.5) * 2 * e; v.sy -= (Math.sin(at) * 0.5 + 0.5) * 0.12 * e; ears(v, a, e); },
];
const TWICE = new Set([2, 4, 5, 6]); // these take two beats
// One clock for all ready-made pictures, so what moves moves in the same drawing: a slow one, one for the dance beside the song, 12 a second or as is picked.
const clockOf = (ms) => ({
  of: new Map(), n: 0, timer: 0,
  add(name, fn) { this.of.set(name, fn); fn(this.n); if (!this.timer) this.timer = setInterval(() => { this.n += 1; for (const f of this.of.values()) f(this.n); }, ms); },
  drop(name) { if (this.of.delete(name) && !this.of.size) { clearInterval(this.timer); this.timer = 0; } },
  pace(to) { if (ms === to) return; ms = to; if (this.timer) { clearInterval(this.timer); this.timer = 0; const l = [...this.of]; this.of.clear(); for (const [k, f] of l) this.add(k, f); } },
});
const PACE = { saver: 125, smooth: 83, full: 16 };
const Beat = clockOf(125), SongBeat = clockOf(83), HillBeat = clockOf(125); // the dance, and the hills of the song's place
const LIVE_MS = 33; // between two drawings when it is drawn as it goes
const BORED_MS = 14000, SLEEP_MS = 30000;
const rand = (a, b) => a + Math.random() * (b - a);
const later = (ms) => new Promise((r) => { setTimeout(r, ms); });

class Face {
  constructor(el) {
    Object.assign(this, { el, kind: '', o: {}, seen: false, awake: true, base: 'calm', mood: 'calm', turn: 0, music: false, phones: false, pokes: 0, poked: 0, pet: 0 });
    this.springs = new Springs(BASE, (v) => this._draw(v), (k) => (this.o.none ? [0, 0] : FEEL[k] || [250, 22]));
    this.springs.least = () => (this.o.frames === 'saver' ? 40 : this.home || (this.lively && this.o.frames === 'full') ? 16 : LIVE_MS);
    this.springs.hold(true);
  }
  _draw(v) {
    for (const [p, k, x] of parts(kindOf(this.kind), fitted(v, this.o.wear))) { const n = this.at[p], key = `${p}/${k}`; if (n && this.was[key] !== x) { this.was[key] = x; n.setAttribute(k, x); } }
  }

  _made(svg) {
    this.el.innerHTML = svg;
    this.strip = document.createElement('i'); this.strip.className = 'pictures'; this.el.append(this.strip); this.drawn = {};
    this.at = Object.fromEntries([...this.el.querySelectorAll('[data-p]')].map((n) => [n.dataset.p, n]));
    this.was = {};
  }

  // Its own tab is where it lives, drawn as smoothly as can be. Beside the song it is awake too; in every other tab it does nothing by itself.
  get idle() { return !this.home && !(this.lively && !this.saving) && (!this.small || this.saving); }
  get hp() { return this.phones || (this.o.wear || []).includes('phones') ? 1 : 0; }

  // o: main.js's look: face, looks, blink, sleep, acts, shift, dance
  set(o) {
    if (this.o.frames && this.o.frames !== o.frames) this._live();
    this.o = { ...o, none: o.still };
    SongBeat.pace(PACE[o.frames] || 83);
    if (o.face !== this.kind) {
      this.kind = o.face;
      this._made(this.kind === 'none' ? '' : draw('f'));
      this.turn += 1;
      this.springs.set({ ...target(this.kind, this.base), hp: this.hp }, true);
      this.dressed = '';
      if (this.kind !== 'none') this._draw(this.springs.v);
    }
    const dress = JSON.stringify([o.wear, o.accent]);
    if (this.dressed !== dress && this.at.top) { this.dressed = dress; for (const k of ['top', 'specs']) this.at[k].innerHTML = worn(o.wear, k, o.accent); this.springs.set({ hp: this.hp }); this._live(); }
    this.springs.hold(!this.seen || this.kind === 'none');
    this.wake();
  }
  watch(on) { this.watched = on; } // the pointer is on it
  show(on) { if (this.seen === on) return; this.seen = on; this.springs.hold(!on || this.kind === 'none'); if (on) { this.wake(); this._party(); this._jam(); } else { clearTimeout(this.jamming); this.jamming = 0; this._stop(); this._live(); clearTimeout(this.partying); this.partying = 0; } }
  _stop() { clearTimeout(this.turning); for (const k of ['next', 'night', 'dull', 'back']) { clearTimeout(this[k]); this[k] = 0; } }
  get on() { return this.seen && this.kind !== 'none'; }

  _be(mood, x, snap) { this._live(); this.mood = mood; const { gx, gy, px, py, lx, ly } = this.springs.to, to = { ...target(this.kind, mood), hp: this.hp, ...x }; if (this.eyes && !(MOODS[mood] || {}).px) Object.assign(to, { gx, gy, px, py, lx, ly }); this.springs.set(to, snap); }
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
    if (this.idle) { if (this.o.sleep) this.night = setTimeout(() => this.rest(), SLEEP_MS); return; }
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
    const quiet = this.idle;
    if (!quiet && this.o.acts && (!await this.feel('sleepy', 900) || !await this.feel('yawn', 1300) || !await this.feel('sleepy', 1100))) return;
    if (!this.seen) return;
    this.awake = false;
    this._stop();
    this.eyes = false;
    this._be('asleep', { lx: 0, ly: 0 }, quiet);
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
  // Where it looks: -1 to 1 each way. At the pointer its eyes follow, and only they are drawn again; its body turns after them
  // eight times a second, till it is there. On battery only its eyes, in a few steps.
  look(x, y, held) {
    this.eyes = held === true;
    clearTimeout(this.turning); this.turning = 0;
    if (!held) { this.springs.set({ px: x, py: y, lx: x * 2.6, ly: y * 1.8, gx: 0, gy: 0 }); return; }
    const steps = this.saving || this.o.frames === 'saver';
    if (steps) { x = Math.round(x * 3) / 3; y = Math.round(y * 2) / 2; if (x === this.springs.to.gx && y === this.springs.to.gy) return; }
    this.springs.set({ gx: x, gy: y }, steps);
    if (!steps) this._turnTo(x * 0.5, y * 0.5);
  }

  _turnTo(x, y) {
    const wait = Math.max(0, 125 - (performance.now() - (this.turnedAt || 0)));
    this.turning = setTimeout(() => {
      this.turning = 0;
      if (!this.eyes || !this.on || !this.awake || (MOODS[this.mood] || {}).px) return;
      this.turnedAt = performance.now();
      const { px, py } = this.springs.to, there = Math.abs(x - px) + Math.abs(y - py) < 0.04, to = there ? [x, y] : [px + (x - px) * 0.55, py + (y - py) * 0.55];
      this.springs.set({ px: to[0], py: to[1], lx: to[0] * 2.6, ly: to[1] * 1.8 }, true);
      if (!there) this._turnTo(x, y);
    }, wait);
  }

  // ---- things that happen ----
  // Ready-made pictures (_strip), but drawn as it goes when it was just clicked.
  dance(ms, asked, live) {
    if (!this.on || (this.o.dance === 'off' && !asked) || (this.idle && !asked)) return;
    if (!this.picks || !this.lively) this.picks = MOVES.map((_, i) => i);
    this.step = ((this.step === undefined ? -1 : this.step) + 1) % this.picks.length;
    const way = this.picks[this.step];
    if (!(live || (this.lively && this.o.frames === 'full')) || this.small) { this.feel('groove', ms, undefined, true); if (!this.small || !this.saving) this._strip(way); return; }
    this.feel('groove', ms);
    const beat = 5.6 + Math.random();
    this.springs.wave('dance', ms, (t, v, k) => MOVES[way](v, t * beat, Math.min(1, t * 3, (1 - k) * 6)));
  }
  // A round of the dance drawn once, as a strip of pictures, and the strip shifted: nothing is drawn again, whatever it lasts.
  async _strip(way) {
    const mine = this.turn, fast = !!this.lively && this.o.frames !== 'saver', per = fast ? 12 : 8, n = TWICE.has(way) ? per * 2 : per, W = 84, H = 66, k = Math.min(3, this.el.getBoundingClientRect().width / 60 * devicePixelRatio || 1);
    const css = getComputedStyle(this.el), white = document.body.classList.contains('t-white');
    const look = { coat: white ? ['#eef0fb', '#cfd5ee', '#8f99c6'] : COAT, eyes: css.getPropertyValue('--fg').trim() || '#fff', accent: this.o.accent || '#7cc4ff', wear: this.o.wear || [] };
    const low = this.small; // there's no room above its ears in the closed shape
    const all4 = JSON.stringify([this.kind, low, fast, this.hp, Math.round(k * 20), look]);
    if (this.drawn.key !== all4) this.drawn = { key: all4 }; // each of its dances is drawn once, and kept while it looks the same
    const drawn = this.drawn;
    if (!drawn[way]) {
      const to = { ...target(this.kind, 'groove'), hp: this.hp };
      const all = (off) => Array.from({ length: n }, (_, i) => { const extra = { ...to }; MOVES[way](extra, ((i + off) / per) * Math.PI * 2, 1); if (low) { extra.dy = extra.dy * 0.5 + 2.6; extra.ear = 0.9; } return `<g transform="translate(${i * W + 12} 16)">${picture(this.kind, 'groove', { id: `n${i}`, extra, ...look })}</g>`; }).join('');
      // Blurred as it moves, so few pictures look smooth: each is mixed with the moments before and after it. Done once, here.
      const w = Math.ceil(W * k), h = Math.ceil(H * k), shots = [[0, 0.28], [-0.07, 0.16], [0.07, 0.16], [-0.14, 0.12], [0.14, 0.12], [-0.21, 0.08], [0.21, 0.08]].map(([off, part]) => { const img = new Image(); img.part = part; img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * n}" height="${h}" viewBox="0 0 ${W * n} ${H}" preserveAspectRatio="none">${all(off)}</svg>`)}`; return img; });
      try { await Promise.all(shots.map((img) => img.decode())); } catch (_) { return; }
      const c = document.createElement('canvas');
      c.width = w * n; c.height = h; c.style.width = `${W * n}px`;
      const g = c.getContext('2d');
      g.globalCompositeOperation = 'lighter';
      for (const img of shots) { g.globalAlpha = img.part; g.drawImage(img, 0, 0); }
      drawn[way] = c;
      const old = Object.keys(drawn).filter((x) => x !== 'key' && Number(x) !== way); if (old.length > 3) delete drawn[old[Math.floor(Math.random() * old.length)]]; // four of them are kept
    }
    if (mine !== this.turn || !this.on) return;
    if (this.strip.firstChild !== drawn[way]) this.strip.replaceChildren(drawn[way]);
    this.el.classList.add('strip');
    const c = this.strip.firstChild;
    let from = -1;
    (fast ? SongBeat : Beat).add('dance', (i) => { if (from < 0) from = i; c.style.transform = `translateX(${-W * ((i - from) % n)}px)`; });
  }
  _live() { Beat.drop('dance'); SongBeat.drop('dance'); this.el.classList.remove('strip'); }
  // Small at the edge, or where someone looks; and whether to spare the battery: then nothing moves by itself.
  where(small, saving, home, lively) { // lively: beside the song it blinks, looks round and dances now and then
    if (this.lively === lively && this.small === small && this.saving === saving && this.home === home) return;
    const danced = this.mood === 'groove';
    if (this.lively && !lively) { this.drawn = {}; this.strip && this.strip.replaceChildren(); } // its many pictures aren't kept
    this.small = small; this.saving = saving; this.home = home; this.lively = lively;
    this._live();
    clearTimeout(this.partying); this.partying = 0;
    this.springs.calm('dance');
    if (danced && this.on && this.awake) { this.turn += 1; this._be(this.base); }
    if (this.on && this.awake) this.wake();
    this._party();
    this._jam();
  }
  // Beside the song it dances along in ready-made pictures: four moves, then a breather, when it looks round or at the pointer.
  _jam() {
    const yes = () => this.lively && !this.saving && this.music && this.o.dance !== 'off' && this.on;
    if (!yes()) { clearTimeout(this.jamming); this.jamming = 0; return; }
    if (this.jamming) return;
    this.picks = MOVES.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, 4); this.step = -1;
    const next = (n) => {
      if (!yes()) { this.jamming = 0; return; }
      if (n < 4 && (this.mood === this.base || this.mood === 'groove')) this.dance(2050);
      this.jamming = setTimeout(() => next((n + 1) % 5), n < 4 ? 2000 : 3000);
    };
    this.jamming = setTimeout(() => next(0), 500);
  }
  // At home it dances as long as music plays, one move after another.
  _party() { if (this.home && this.music && this.o.dance !== 'off' && this.on && !this.partying) this.party(true); }
  party(on) {
    clearTimeout(this.partying); this.partying = 0;
    if (!on) { this.springs.calm('dance'); this.turn += 1; this._be(this.base); return; }
    if (!this.music || !this.home || !this.on) return;
    this.wake();
    this.dance(2600, true, true);
    if (this.o.dance !== 'off') this.partying = setTimeout(() => this.party(true), 2400);
  }
  async act(what) {
    if (!this.on) return;
    if (!this.o.acts) { if (what === 'song' && this.o.blink) this.wink(); return; }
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
      case 'hush': this.feel('sleepy', 1200, { cap: 0, mouth: 1, smile: 0, mw: 1.4 }); break;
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
  // Clicked: a kiss, a tap back, a wink, something else each time. Again and again: it is cross, then it sulks.
  poke() {
    if (!this.on || !this.o.acts) return;
    const now = performance.now(), ways = ['kiss', 'tap', 'cheeky', 'flip', 'naughty', 'surprised'];
    this.pokes = now - this.poked < 1100 ? this.pokes + 1 : 1;
    this.poked = now;
    this.wake();
    this.springs.kick({ sy: -5, sx: 4, dy: 60 });
    if (this.pokes >= 8) { this.pokes = 0; this.react('sulk'); } else if (this.pokes === 6) this.react('dizzy'); else if (this.pokes >= 4) this.react('angry'); else { this.react(ways[this.way = ((this.way === undefined ? -1 : this.way) + 1) % ways.length]); }
  }
  async react(what) {
    const S = this.springs, S1 = (fn) => { if (this.on) fn(); };
    clearTimeout(this.partying); this.partying = 0; S.calm('dance'); // it stops dancing for it
    let mine;
    switch (what) {
      case 'kiss': setTimeout(() => S1(() => this.kissed && this.kissed()), 330); S.wave('kiss', 700, (t, v, k) => { const a = Math.sin(k * Math.PI); v.sx += a * 0.1; v.sy += a * 0.08; v.dy -= a * 1.5; }); mine = await this.feel('kiss', 800) && await this.feel('love', 900); break;
      case 'tap': // at the glass, twice
        for (const ms of [190, 560]) setTimeout(() => S1(() => this.knock && this.knock()), ms);
        S.wave('tap', 1000, (t, v, k) => { v.paw = Math.min(1, t * 6, (1 - k) * 6) * (0.8 + 0.55 * Math.max(0, Math.sin(t * 17 - 1.6))); });
        mine = await this.feel('curious', 1000, { rot: -4 }) && await this.feel('happy', 700); break;
      case 'flip': S.wave('flip', 700, (t, v, k) => { const e = ease(k); v.spin += 360 * e; v.dy -= Math.sin(e * Math.PI) * 9; }); mine = await this.feel('joy', 1300); break;
      case 'angry': S.wave('shake', 520, (t, v, k) => { v.dx += Math.sin(t * 62) * 1.5 * (1 - k); }); if (this.pokes === 5) { setTimeout(() => S1(() => this.knock && this.knock()), 190); S.wave('tap', 620, (t, v, k) => { v.paw = Math.min(1, t * 7, (1 - k) * 6) * (0.9 + 0.7 * Math.max(0, Math.sin(t * 17 - 1.6))); }); } mine = await this.feel('angry', 1700); break;
      case 'dizzy': S.wave('dizzy', 1500, (t, v) => { v.px = Math.cos(t * 9) * 0.95; v.py = Math.sin(t * 9) * 0.8; v.rot += Math.sin(t * 5) * 7; }); mine = await this.feel('dizzy', 1500); break;
      case 'sulk': mine = await this.feel('sulk', 3000) && await this.feel('curious', 700) && await this.feel('happy', 900); break; // and it's good again
      case 'surprised': mine = await this.feel('surprised', 500) && await this.feel('happy', 700); break;
      default: mine = await this.feel(what, 1500);
    }
    if (mine) this._party();
  }
  // The pointer back and forth over it.
  stroke() {
    if (this.home && this.on && ++this.pet % 9 === 0) { this.wake(); this.springs.kick({ sy: -1.6, sx: 1.2, rot: Math.random() < 0.5 ? 30 : -30 }); if (this.mood !== 'love') this.feel('love', 1500); if (this.petting) this.petting(); }
    if (this.home) return;
    this.pet += 1; clearTimeout(this.petted); this.petted = setTimeout(() => { this.pet = 0; }, 500); if (this.pet === 26 && this.on && this.o.acts) { this.pet = 0; this.feel('love', 2200); } }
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
    this._party(); this._jam();
    clearTimeout(this.always);
    if (on && this.o.dance === 'always') { const go = () => { if (!this.music || this.o.dance !== 'always') return; if (this.on && this.awake && !this.home) this.dance(8000); this.always = setTimeout(go, 7900); }; go(); }
  }
  setPhones(on) { if (this.phones === on) return; this.phones = on; if (this.on) { this.springs.set({ hp: this.hp }); this.act(on ? 'phones' : 'bare'); } }
}

if (typeof module !== 'undefined') module.exports = { Face, draw, MOVES, TWICE, COAT, kindOf, fitted, worn, WEAR, KINDS, MOODS, BASE, picture, parts, target, Springs };
