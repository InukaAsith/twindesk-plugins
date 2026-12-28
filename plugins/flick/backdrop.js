// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// What glows and moves behind each scene: first a little shade, so that light shows on a bright screen too, then its own sky.
// Only soft dots made beforehand (engine.js), thin lines and a few wedges of light: nothing that a slow graphics chip feels.
'use strict';

// How much of it there is: it rises with the file, stays while something happens and goes before the file does.
function presence(q, rest) {
  if (q.hold) return q.h;
  const up = q.was ? 1 : smooth(part(q.t, 0, 0.3));
  return up * (q.carried ? 1 - smooth(part(q.k, 0.5, 1)) : q.in ? 1 - smooth(part(q.rest, rest * 0.45, rest * 0.95)) : 1 - smooth(part(q.k, 0.7, 1)));
}

function shade(g, p, r, a) {
  if (a <= 0.004) return;
  g.globalAlpha = Math.min(1, a);
  g.drawImage(dot('#050a1c', 1), p.x - r, p.y - r, r * 2, r * 2);
  g.globalAlpha = 1;
}
// Three breathing lights, a little apart.
function halo(g, q, p, r, a, c = q.c) {
  for (let i = 0; i < 3; i++) { const w = q.now * (0.5 + i * 0.17) + i * 2.1, b = 0.85 + 0.15 * Math.sin(q.now * 1.3 + i * 1.7); glow(g, p.x + Math.cos(w) * r * 0.16, p.y + Math.sin(w) * r * 0.16, r * (1 - i * 0.2) * b, c[i % c.length], a * (0.55 - i * 0.1)); }
}
// A beam of light, widening and soft at its sides, drawn once per colour: many thin wedges laid over each other.
const beams = new Map();
function beam(c) {
  let d = beams.get(c);
  if (!d) {
    d = document.createElement('canvas');
    d.width = 256; d.height = 128;
    const g = d.getContext('2d'), n = 16;
    for (let i = 1; i <= n; i++) {
      const f = g.createLinearGradient(0, 0, 256, 0), o = 0.115 * (1 - (i / n) ** 2 * 0.72), w = 62 * (i / n);
      for (const [at, m] of [[0, 0], [0.06, 1], [0.3, 0.62], [0.65, 0.2], [1, 0]]) f.addColorStop(at, rgba(blend(c, '#ffffff', 0.25 * (1 - i / n)), o * m));
      g.fillStyle = f;
      g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64 - w); g.lineTo(256, 64 + w); g.fill();
    }
    if (beams.size > 24) beams.clear();
    beams.set(c, d);
  }
  return d;
}
// Beams from a point, swaying and each breathing in its own time; way and wide: only within that angle.
function rays(g, q, p, r, c, a, n, turn, way = 0, wide = TAU) {
  if (a <= 0.004 || r < 2) return;
  const b = beam(c);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const t = i * 2.39996, at = way + (wide === TAU ? ((i + 0.35 * Math.sin(t)) / n) * TAU + q.now * turn * 0.5 : ((i + 0.5) / n - 0.5) * wide + Math.sin(q.now * turn + t) * 0.07);
    const o = Math.min(1, a) * (0.45 + 0.55 * Math.sin(q.now * (0.7 + (i % 4) * 0.23) + t) ** 2), long = r * (0.72 + 0.28 * Math.sin(t * 3 + q.now * 0.6)), half = Math.tan(Math.min(0.5, (wide / n) * (0.55 + 0.35 * Math.sin(t * 2)))) * long;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(at);
    g.globalAlpha = o;
    g.drawImage(b, 0, -half, long, half * 2);
    g.restore();
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}
// Small stars that twinkle, always in the same places round p.
function stars(g, q, p, r, a, n, c = q.c) {
  if (a <= 0.004) return;
  for (let i = 0; i < n; i++) {
    const w = i * 2.39996 + q.now * 0.05, d = r * Math.sqrt(((i * 0.618034) % 1) * 0.94 + 0.06), t = 0.5 + 0.5 * Math.sin(q.now * (1.6 + (i % 5) * 0.5) + i * 1.3), x = p.x + Math.cos(w) * d, y = p.y + Math.sin(w) * d, s = (3 + (i % 4) * 1.6) * q.Z * (0.6 + 0.4 * t);
    glow(g, x, y, s * 1.7, i % 3 ? '#ffffff' : c[i % c.length], a * (0.25 + 0.75 * t) * (1 - 0.5 * (d / r)));
    if (i % 6 === 0 && t > 0.7) { // the brightest with a cross
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = rgba('#ffffff', Math.min(1, a) * (t - 0.7) * 2.4);
      g.lineWidth = 1.2 * q.Z;
      g.beginPath(); g.moveTo(x - s * 2.6, y); g.lineTo(x + s * 2.6, y); g.moveTo(x, y - s * 2.6); g.lineTo(x, y + s * 2.6); g.stroke();
      g.globalCompositeOperation = 'source-over';
    }
  }
}
// Rings that open from a point one after another.
function ripples(g, q, p, r, c, a, n, pace, flat = 1) {
  if (a <= 0.004) return;
  g.save();
  g.translate(p.x, p.y);
  g.scale(1, flat);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const k = (q.now * pace + i / n) % 1, o = Math.min(1, a) * Math.sin(Math.PI * k) ** 1.3;
    for (const [w, m] of [[26, 0.09], [11, 0.13], [2, 0.34]]) { g.strokeStyle = rgba(c, o * m); g.lineWidth = w * q.Z; g.beginPath(); g.arc(0, 0, r * (0.12 + 0.88 * k), 0, TAU); g.stroke(); }
  }
  g.restore();
}

const BACK = {
  ufo(g, q, a, p) {
    const u = SCENES.ufo.ship(q), Z = q.Z, s = { x: u.x, y: u.y + 10 * Z };
    shade(g, { x: p.x, y: p.y - 70 * Z }, 520 * Z, 0.5 * a);
    halo(g, q, { x: u.x, y: u.y + 120 * Z }, 430 * Z, 0.75 * a);
    rays(g, q, s, 560 * Z, q.c[1], 0.8 * a * (0.35 + 0.65 * u.beam), 9, 0.5, Math.PI / 2 + u.r * 0.6, 1.9);
    stars(g, q, { x: u.x, y: u.y + 60 * Z }, 460 * Z, 0.7 * a, 26);
    ripples(g, q, { x: u.x, y: u.y + 300 * Z }, 330 * Z, q.c[0], 0.6 * a * u.beam, 3, 0.45, 0.22);
  },
  rocket(g, q, a, p) {
    const s = SCENES.rocket.ship(q), Z = q.Z, bx = s.x - Math.cos(s.r) * 150 * Z, by = s.y - Math.sin(s.r) * 150 * Z, e = q.at(10 * Z);
    shade(g, p, 500 * Z, 0.46 * a);
    halo(g, q, e, 420 * Z, 0.7 * a, [q.c[0], q.c[1], q.c[0]]); // where it broke through, still hot
    rays(g, q, { x: bx, y: by }, 520 * Z, q.c[1], 0.7 * a * Math.min(1, s.fire), 7, 0.9, s.r + Math.PI, 1.5);
    ripples(g, q, { x: bx, y: by }, 380 * Z, q.c[2], 0.42 * a * Math.min(1, s.fire), 3, 1.1);
    every('ember', 34 * a, q.dt, () => { const t = q.at(rand(0, 330) * Z, rand(-240, 240) * Z); emit({ under: 1, x: t.x, y: t.y, vx: rand(-30, 30), vy: rand(-130, -40) * Z, life: rand(0.7, 1.4), size: rand(2, 5) * Z, a: 0.85, c: pick(q.c) }); });
  },
  hole(g, q, a) {
    const o = SCENES.hole.where(q), Z = q.Z;
    shade(g, o, 640 * Z, 0.5 * a);
    for (let i = 0; i < 7; i++) { const w = i * 0.9 + q.now * 0.35, d = (190 + 34 * i) * Z; glow(g, o.x + Math.cos(w) * d, o.y + Math.sin(w) * d * 0.7, (190 + (i % 3) * 50) * Z, i % 2 ? q.c[2] : q.c[0], 0.26 * a); } // a cloud of dust, going round
    stars(g, q, o, 620 * Z, 0.85 * a, 40, ['#ffffff', q.c[1], q.c[2]]);
    g.globalCompositeOperation = 'lighter'; // starlight, drawn out into arcs
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) { const h = (i * 0.618034) % 1, r = mix(230, 560, h) * Z, w = i * 2.39996 + q.now * mix(1.5, 0.5, h); g.strokeStyle = rgba(i % 3 ? q.c[2] : q.c[1], 0.34 * a * (1 - 0.5 * h)); g.lineWidth = mix(2.6, 1.2, h) * Z; g.beginPath(); g.arc(o.x, o.y, r, w, w + mix(0.6, 0.25, h)); g.stroke(); }
    g.globalCompositeOperation = 'source-over';
  },
  portal(g, q, a) {
    const o = SCENES.portal.ring(q), Z = q.Z;
    shade(g, o, 540 * Z, 0.48 * a);
    halo(g, q, o, 440 * Z, 0.7 * a);
    rays(g, q, o, 560 * Z, q.c[0], 0.8 * a, 12, 0.35);
    g.save(); // two turning rings of signs behind it
    g.translate(o.x, o.y); g.rotate(o.way); g.scale(0.44, 1);
    g.globalCompositeOperation = 'lighter';
    for (const [r, n, v, w] of [[1.32, 18, 0.5, 2.4], [1.55, 30, -0.34, 1.6]]) {
      g.strokeStyle = rgba(q.c[1], 0.5 * a); g.lineWidth = w * Z;
      g.beginPath(); g.arc(0, 0, o.R * r, 0, TAU); g.stroke();
      g.beginPath();
      for (let i = 0; i < n; i++) { const t = (i / n) * TAU + q.now * v, l = i % 3 ? 0.05 : 0.11; g.moveTo(Math.cos(t) * o.R * r, Math.sin(t) * o.R * r); g.lineTo(Math.cos(t) * o.R * (r + l), Math.sin(t) * o.R * (r + l)); }
      g.stroke();
    }
    g.restore();
    stars(g, q, o, 480 * Z, 0.6 * a, 24);
  },
  comet(g, q, a, p) {
    const Z = q.Z;
    shade(g, p, 600 * Z, 0.5 * a);
    g.save(); // northern lights: three curtains, each of many thin soft strips that hang from a waving line
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) for (let n = 0; n < 30; n++) {
      const k = n / 29, x = (k - 0.5) * 980 * Z, y = (-250 + i * 74 + Math.sin(k * 5.2 + q.now * 0.55 + i * 1.6) * 52 + Math.sin(k * 11 - q.now * 0.8 + i) * 16) * Z, tall = (150 + 60 * Math.sin(k * 17 + q.now * 1.1 + i * 2)) * Z;
      g.globalAlpha = 0.3 * a * Math.sin(k * Math.PI) * (0.6 + 0.4 * Math.sin(k * 23 + q.now * 1.7 + i));
      g.drawImage(dot(q.c[(i + (k > 0.55 ? 2 : 0)) % 3], 1), p.x + x - 34 * Z, p.y + y - tall * 0.3, 68 * Z, tall * 1.6);
    }
    g.restore();
    stars(g, q, p, 600 * Z, 0.95 * a, 46);
    halo(g, q, q.f, 330 * Z, 0.6 * a);
    if (q.in && q.rest > 0) rays(g, q, q.L, 560 * Z * out3(q.rest / 0.4), q.c[1], 0.9 * a * (1 - part(q.rest, 0.2, 0.9)), 16, 0.4);
  },
  plane(g, q, a, p) {
    const Z = q.Z;
    shade(g, p, 540 * Z, 0.3 * a);
    if (!q.hold) every('wind', 16 * a, q.dt, () => { const t = q.at(rand(0, 460) * Z, rand(-300, 300) * Z), w = rand(420, 760) * Z * (q.in ? 1 : -1); emit({ under: 1, kind: 'spark', x: t.x, y: t.y, vx: q.D.x * w, vy: q.D.y * w, life: 0.5, size: 1.6 * Z, a: 0.5, c: '#ffffff' }); });
  },
  wave(g, q, a, p) {
    const Z = q.Z;
    shade(g, p, 560 * Z, 0.4 * a);
    halo(g, q, q.at(120 * Z), 500 * Z, 0.7 * a, [q.c[1], q.c[0], q.c[1]]);
    rays(g, q, q.at(-60 * Z), 760 * Z, q.c[2], 0.75 * a, 11, 0.45, Math.atan2(q.D.y, q.D.x), 2.3); // light through the water
    every('mist', 30 * a, q.dt, () => { const t = q.at(rand(40, 330) * Z, rand(-340, 340) * Z); emit({ under: 1, x: t.x, y: t.y, vx: q.D.x * 40 * Z, vy: q.D.y * 40 * Z - 46 * Z, life: rand(0.8, 1.6), size: rand(3, 9) * Z, a: 0.55, c: pick([q.c[1], q.c[2], '#ffffff']) }); });
  },
  storm(g, q, a, p) {
    const Z = q.Z, beat = Math.max(0, Math.sin(q.now * 1.7) * Math.sin(q.now * 0.73 + 1)); // slow, soft: never a flicker
    shade(g, p, 700 * Z, 0.62 * a);
    halo(g, q, q.at(90 * Z), 560 * Z, (0.45 + 0.4 * beat) * a, [q.c[2], q.c[0], q.c[2]]);
    for (let i = 0; i < 6; i++) { const w = q.now * 0.3 + i * 1.05, d = (210 + (i % 3) * 70) * Z, o = q.at(150 * Z); glow(g, o.x + Math.cos(w) * d, o.y + Math.sin(w) * d, 190 * Z, i % 2 ? q.c[2] : q.c[0], (0.16 + 0.2 * beat) * a); }
    if (q.in && !q.hold) { const t = (q.k - 0.4) * SCENES.storm.time + q.rest; if (t > 0) { rays(g, q, q.L, 560 * Z, q.c[1], 0.85 * a * (1 - part(t, 0.1, 0.7)), 12, 0.3); ripples(g, q, q.L, 420 * Z, q.c[2], 0.5 * a * (1 - part(t, 0.3, 1)), 3, 0.9); } }
  },
  bubble(g, q, a, p) {
    const b = SCENES.bubble.drop(q), Z = q.Z;
    shade(g, p, 500 * Z, 0.4 * a);
    halo(g, q, b, 410 * Z, 0.62 * a, [q.c[0], q.c[1], q.c[0]]);
    rays(g, q, { x: b.x, y: b.y - 330 * Z }, 720 * Z, q.c[1], 0.7 * a, 8, 0.4, Math.PI / 2, 1.25); // sun from above the water
    g.globalCompositeOperation = 'lighter'; // small ones rising
    for (let i = 0; i < 18; i++) { const k = (q.now * (0.16 + 0.1 * ((i * 0.377) % 1)) + i * 0.618) % 1, x = p.x + (((i * 0.733) % 1) - 0.5) * 620 * Z + Math.sin(q.now * 2 + i) * 9 * Z, y = p.y + (0.5 - k) * 620 * Z, r = (4 + (i % 5) * 2.6) * Z, o = a * Math.sin(k * Math.PI); g.strokeStyle = rgba(q.c[2], 0.6 * o); g.lineWidth = 1.5 * Z; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); glow(g, x - r * 0.3, y - r * 0.3, r * 0.6, '#ffffff', 0.7 * o); }
    g.globalCompositeOperation = 'source-over';
  },
};

function backdrop(g, q, name, rest) {
  if (!FRONT.includes(name)) gate(g, q, name, SCENES[name].time);
  const a = presence(q, rest) * 0.6; // round the gate, a little of the scene's own
  if (a <= 0.004 || !BACK[name]) return;
  g.save();
  BACK[name](g, q, a, between(q.at(110 * q.Z), q.f, q.hold ? 0 : 0.55));
  g.restore();
}
