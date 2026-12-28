// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// The gate each scene comes through: a tunnel that opens in the edge, half on this screen and half on the other device's, in rings
// of the scene's own colours, with another place inside it and small worlds floating round it. Held, it turns and breathes; once
// the file is through, it bursts into thin rings that run over the screen.
'use strict';

// rings: from the outside in. place: what is seen through it. round: what floats about. The others have an opening of their own
// (swirl.js), or are one themselves (the black hole, the portal): those only have what floats about them.
const GATES = {
  ufo: { rings: ['#062b1c', '#0b5a34', '#12984f', '#39ff7a', '#c6ffd8'], sky: ['#0b3a2a', '#020c0a'], round: ['planet', 'moon', 'rock'], tint: ['#2bd97b', '#7dffc0'] },
  rocket: { rings: ['#2a0a5e', '#7a12c9', '#ff2d6b', '#ff7a1f', '#ffe0a1'], sky: ['#24145a', '#070316'], round: ['planet', 'moon', 'rock'], tint: ['#ff6a3a', '#ffc46b'] },
  hole: { round: ['planet', 'rock', 'moon'], tint: ['#8f6bff', '#ffb35c'] },
};
const FRONT = ['wave', 'storm']; // before the scene's own water or clouds

// A small world, lit from the upper left: drawn once, then only moved.
const worlds = new Map();
function world(kind, a, b) {
  const key = kind + a + b;
  let d = worlds.get(key);
  if (d) return d;
  d = document.createElement('canvas');
  d.width = d.height = 192;
  const g = d.getContext('2d'), ball = (r, c0, c1, c2) => { const f = g.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.05, -r * 0.1, -r * 0.1, r * 1.15); f.addColorStop(0, c0); f.addColorStop(0.45, c1); f.addColorStop(1, c2); return f; };
  g.translate(96, 96);
  if (kind === 'planet') {
    const hoop = (from, to) => { for (const [r, w, c] of [[76, 9, b], [64, 6, blend(b, '#ffffff', 0.5)]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.ellipse(0, 0, r, r * 0.27, 0, from, to); g.stroke(); } };
    g.rotate(-0.32);
    hoop(Math.PI, TAU);
    g.fillStyle = ball(44, blend(a, '#ffffff', 0.7), a, blend(a, '#12051f', 0.72));
    g.beginPath(); g.arc(0, 0, 44, 0, TAU); g.save(); g.fill(); g.clip();
    g.globalAlpha = 0.28; g.fillStyle = blend(a, '#2a0a20', 0.5);
    for (const [y, h] of [[-24, 7], [-4, 11], [19, 6]]) g.fillRect(-50, y, 100, h);
    g.restore();
    hoop(0, Math.PI);
  } else if (kind === 'moon') {
    g.fillStyle = ball(40, '#ffffff', blend(b, '#d5dcef', 0.6), blend(a, '#1a1c33', 0.7));
    g.beginPath(); g.arc(0, 0, 40, 0, TAU); g.save(); g.fill(); g.clip();
    for (const [x, y, r] of [[-12, -8, 9], [14, 6, 12], [-4, 22, 7], [18, -20, 6]]) { g.fillStyle = 'rgba(30,34,70,.24)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.arc(x + 2, y + 2, r * 0.8, 0, TAU); g.fill(); }
    g.restore();
  } else if (kind === 'cloud') {
    for (const [x, y, r, c] of [[0, 14, 44, '#bcd3ef'], [-40, 16, 32, '#c9dcf4'], [42, 16, 30, '#c9dcf4'], [-22, -4, 38, '#ffffff'], [18, -8, 42, '#ffffff'], [50, 10, 24, '#f4f9ff'], [-54, 12, 22, '#f4f9ff']]) { const f = g.createRadialGradient(x, y - r * 0.3, r * 0.2, x, y, r); f.addColorStop(0, c); f.addColorStop(0.7, c); f.addColorStop(1, rgba(c, 0)); g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  } else if (kind === 'drop') {
    const f = g.createRadialGradient(0, 0, 8, 0, 0, 46);
    f.addColorStop(0, rgba(a, 0.1)); f.addColorStop(0.72, rgba(a, 0.3)); f.addColorStop(0.94, rgba(b, 0.85)); f.addColorStop(1, rgba('#ffffff', 0.7));
    g.fillStyle = f; g.beginPath(); g.arc(0, 0, 46, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.ellipse(-17, -21, 11, 6.5, -0.7, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.arc(19, 21, 5, 0, TAU); g.fill();
  } else { // rock, ice: a few flat sides, each in its own light
    const ice = kind === 'ice', c = ice ? '#bfefff' : '#8d86a6', n = 7, p = [];
    for (let i = 0; i < n; i++) { const w = (i / n) * TAU, r = 30 + ((i * 37) % 17); p.push([Math.cos(w) * r, Math.sin(w) * r * (ice ? 1.35 : 1)]); }
    for (let i = 0; i < n; i++) { const w = ((i + 0.5) / n) * TAU, light = 0.5 - 0.5 * Math.cos(w - 0.75); g.fillStyle = blend(blend(c, a, 0.3), light > 0.5 ? '#ffffff' : '#0b0a1e', Math.abs(light - 0.5) * 1.3); g.beginPath(); g.moveTo(-5, -6); g.lineTo(...p[i]); g.lineTo(...p[(i + 1) % n]); g.closePath(); g.fill(); }
  }
  if (worlds.size > 30) worlds.clear();
  worlds.set(key, d);
  return d;
}

// How far it is open, and how far it has burst.
function opened(q, time) {
  if (q.hold) return { open: back(smooth(q.h)), out: 0 };
  const t = q.k * time + q.rest, from = time * (q.in ? 0.55 : 0.74);
  return { open: q.was ? 1 : back(part(t, 0, 0.34)), out: part(t, from, from + 0.95) };
}

function gate(g, q, name, time) {
  const G = GATES[name], { open, out } = opened(q, time), Z = q.Z, now = q.now;
  if ((!G && !OWN[name]) || open <= 0.01 || out >= 1) return;
  if (OWN[name]) { g.save(); OWN[name](g, q, open, out); g.restore(); return; }
  const own = q.c[0] === SCENES[name].colours[0], paint = (c) => (own ? c : blend(blend('#000000', q.c[0], Math.min(1, 0.25 + lum(c) * 1.5)), '#ffffff', Math.max(0, lum(c) - 0.55))); // a colour that was picked: all of it in that one
  const tint = own ? G.tint : [q.c[0], q.c[1]], c = q.at(-26 * Z), R = 262 * Z * open * (1 + 0.012 * Math.sin(now * 1.9)), left = 1 - out;
  g.save();
  if (!G.rings) { floats(g, q, G, c, R, open, out, tint, tint[0]); g.restore(); return; }
  const rings = G.rings.map(paint);
  shade(g, c, R * 2.9, 0.5 * open * left);
  // Wide, faint shells of its light, far over the screen.
  for (let i = 4; i > 0; i--) {
    const r = R * (1 + i * 0.36 + 0.03 * Math.sin(now * 1.1 - i * 0.9)) * (1 + 1.1 * out);
    g.fillStyle = rgba(tint[i % 2], 0.052 * open * left);
    g.beginPath(); g.arc(c.x, c.y, r, 0, TAU); g.fill();
    g.strokeStyle = rgba(tint[(i + 1) % 2], 0.13 * open * left);
    g.lineWidth = 1.4 * Z; g.beginPath(); g.arc(c.x, c.y, r, 0, TAU); g.stroke();
  }
  glow(g, c.x, c.y, R * 1.75, tint[0], 0.5 * open * left);
  // Each ring rounded by its light, and turning at its own pace.
  const n = rings.length, inner = 0.43, wide = (1 - inner) / n;
  for (let i = 0; i < n; i++) {
    const late = Math.max(0, out * 1.35 - (n - 1 - i) * 0.07), spread = 1 + 2.7 * out3(late) , r1 = R * (1 - i * wide) * spread, w = Math.max(1.6 * Z, R * wide * (1 - out) ** 2.4 * 1.04), r = r1 - w / 2, a = Math.min(1, open) * (1 - smooth(late));
    if (a <= 0.01 || r <= w / 2) continue;
    const f = g.createRadialGradient(c.x, c.y, Math.max(0, r - w / 2), c.x, c.y, r + w / 2);
    f.addColorStop(0, rgba(blend(rings[i], '#ffffff', 0.34), a)); f.addColorStop(0.22, rgba(rings[i], a)); f.addColorStop(1, rgba(blend(rings[i], '#05020f', 0.38), a));
    g.strokeStyle = f; g.lineWidth = w;
    g.beginPath(); g.arc(c.x, c.y, r, 0, TAU); g.stroke();
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (let j = 0; j < 7; j++) { // streaks running round in it
      const at = j * 2.39996 + i * 1.3 + now * (0.5 + 0.28 * i) * (i % 2 ? -1 : 1), long = 0.16 + ((j * 0.37) % 1) * 0.42;
      g.strokeStyle = rgba(blend(rings[Math.min(n - 1, i + 1)], '#ffffff', 0.35), 0.42 * a * left); g.lineWidth = Math.max(1, w * (0.07 + ((j * 0.61) % 1) * 0.13));
      g.beginPath(); g.arc(c.x, c.y, r + w * (((j * 0.73) % 1) - 0.5) * 0.66, at, at + long); g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
  }
  through(g, q, G, c, R * inner, Math.min(1, open) * (1 - part(out, 0, 0.35)), tint);
  // A dashed line round it, and what floats there.
  g.strokeStyle = rgba('#ffffff', 0.5 * open * left ** 2); g.lineWidth = 1.7 * Z; g.lineCap = 'butt';
  for (let i = 0; i < 26; i++) { const at = (i / 26) * TAU - now * 0.16; g.beginPath(); g.arc(c.x, c.y, R * 1.11 * (1 + 1.6 * out), at, at + 0.09); g.stroke(); }
  floats(g, q, G, c, R, open, out, tint, G.rings[1]);
  g.restore();
}
const lum = (c) => { const [r, g, b] = rgb(c); return (r * 0.3 + g * 0.59 + b * 0.11) / 255; };

// The place on the other side.
function through(g, q, G, c, r, a, tint) {
  if (a <= 0.01 || r < 3) return;
  const Z = q.Z, now = q.now;
  g.save();
  g.globalAlpha = a;
  g.beginPath(); g.arc(c.x, c.y, r, 0, TAU); g.clip();
  const f = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
  f.addColorStop(0, G.sky[0]); f.addColorStop(1, G.sky[1]);
  g.fillStyle = f; g.fillRect(c.x - r, c.y - r, r * 2, r * 2);
  for (let i = 0; i < 34; i++) { // stars that come out of the middle, as down a tunnel
    const k = ((now * 0.16 + i * 0.618034) % 1) ** 1.6, w = i * 2.39996; glow(g, c.x + Math.cos(w) * r * k, c.y + Math.sin(w) * r * k, (1.5 + 5 * k) * Z, i % 4 ? '#ffffff' : tint[i % 2], a * Math.min(1, k * 5) * 0.95);
  }
  g.globalAlpha = a; // darker at its rim: it lies deep behind the rings
  const d = g.createRadialGradient(c.x, c.y, r * 0.62, c.x, c.y, r);
  d.addColorStop(0, 'rgba(2,2,12,0)'); d.addColorStop(1, 'rgba(2,2,12,.62)');
  g.fillStyle = d; g.fillRect(c.x - r, c.y - r, r * 2, r * 2);
  g.restore();
  g.globalAlpha = 1;
}

function floats(g, q, G, c, R, open, out, tint, dark) {
  const Z = q.Z, now = q.now, a = Math.min(1, open) * (1 - smooth(part(out, 0.35, 0.95))), way = Math.atan2(q.D.y, q.D.x);
  if (a <= 0.01) return;
  for (let i = 0; i < 16; i++) { // small lights drawn to it, and thrown away as it bursts
    const k = q.hold || !q.in ? 1 - ((now * 0.22 + i * 0.618) % 1) : (now * 0.3 + i * 0.618) % 1, w = way + (((i * 0.377) % 1) - 0.5) * 2.7 + (1 - k) * 0.5, d = R * (1.05 + 1.5 * k) * (1 + out), o = a * Math.sin(k * Math.PI), x = c.x + Math.cos(w) * d, y = c.y + Math.sin(w) * d, s = (3 + (i % 4) * 2.2) * Z;
    glow(g, x, y, s * 1.8, i % 3 ? '#ffffff' : tint[i % 2], 0.85 * o);
    if (i % 4 === 0) { g.globalCompositeOperation = 'lighter'; g.fillStyle = rgba('#ffffff', 0.9 * o); g.beginPath(); for (let j = 0; j < 8; j++) { const v = (j / 8) * TAU, l = s * (j % 2 ? 0.3 : 1.7); g[j ? 'lineTo' : 'moveTo'](x + Math.cos(v) * l, y + Math.sin(v) * l); } g.closePath(); g.fill(); g.globalCompositeOperation = 'source-over'; }
  }
  G.round.forEach((kind, i) => {
    const w = way + [-0.78, 0.62, 1.02][i] + Math.sin(now * (0.5 + i * 0.13) + i * 2) * 0.13, d = R * ([1.38, 1.5, 1.2][i] + 0.05 * Math.sin(now * 0.9 + i)) * (0.6 + 0.4 * Math.min(1, open)) * (1 + 1.7 * in3(out)), s = [132, 70, 54][i] * Z * (kind === 'cloud' ? 1.5 : 1) * Math.min(1, open);
    g.save();
    g.globalAlpha = a;
    g.translate(c.x + Math.cos(w) * d, c.y + Math.sin(w) * d);
    if (kind === 'planet' || kind === 'moon') glow(g, 0, 0, s * 0.8, tint[0], 0.4 * a);
    g.globalAlpha = a;
    g.rotate(kind === 'rock' || kind === 'ice' ? now * (0.4 + i * 0.2) : Math.sin(now * 0.7 + i) * 0.14);
    g.drawImage(world(kind, i % 2 ? tint[1] : blend(tint[0], dark, 0.25), i % 2 ? tint[0] : tint[1]), -s / 2, -s / 2, s, s);
    g.restore();
  });
  g.globalAlpha = 1;
}
