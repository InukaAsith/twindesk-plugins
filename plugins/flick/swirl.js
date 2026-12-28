// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// The openings that are made of something: a whirlpool, a storm seen from above, a mass of water, ice that breaks through, clouds that
// part. The first two are one small shader in a canvas of its own; without a graphics card, clouds or a plain pool in their place.
'use strict';

const SWIRL = `precision highp float;
uniform float t, open, gone, storm, flash; uniform vec3 c0, c1, c2;
varying vec2 v;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bump(vec2 p, float n) { // noise that meets itself after n steps round
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  float a = mod(i.x, n), b = mod(i.x + 1., n);
  return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x), mix(hash(vec2(a, i.y + 1.)), hash(vec2(b, i.y + 1.)), f.x), f.y);
}
float arms(vec2 q, float twist, float pace) { // drawn out along the way it turns
  float r = length(q) + 1e-4, l = log(r), a = atan(q.y, q.x) / 6.28318 + twist * l - t * pace;
  return .46 * bump(vec2(a * 6., l * 2.2 + 3.), 6.) + .27 * bump(vec2(a * 14., l * 5. + 9.), 14.) + .16 * bump(vec2(a * 32., l * 10. + 1.), 32.) + .11 * bump(vec2(a * 70., l * 21.), 70.);
}
float puff(vec2 q) { // and the same without a way to it: clouds
  float r = length(q) + 1e-4, s = 1.5 * log(r) - t * .55; q = mat2(cos(s), -sin(s), sin(s), cos(s)) * q;
  float n = 0., k = .5; for (int i = 0; i < 5; i++) { n += k * bump(q * 2.6 + 40., 999.); q = mat2(1.6, 1.2, -1.2, 1.6) * q; k *= .5; }
  return n;
}
void main() {
  float r = length(v), way = atan(v.y, v.x), round0 = .80 + .10 * bump(vec2((way / 6.28318 + .5) * 7. - t * .5, 2.), 7.) + .035 * sin(way * 5. + t * 2.3);
  float R = round0 * open * (1. + gone * .5), k = r / max(R, .001);
  if (k > 1.25) { gl_FragColor = vec4(0.); return; }
  vec2 q = v / max(open, .05);
  vec3 col; float A;
  if (storm < .5) {
    float h = arms(q, .42, .16), hx = arms(q + vec2(.012, 0.), .42, .16), hy = arms(q + vec2(0., .012), .42, .16);
    vec3 N = normalize(vec3((h - hx) * 9., (h - hy) * 9., 1.) + vec3(-normalize(v + 1e-4) * .55 * smoothstep(.95, .2, k), 0.));
    float down = smoothstep(.02, .85, k); // the funnel, dark at its foot
    col = mix(c0 * .10, c0 * .85, down); col = mix(col, c1, smoothstep(.55, 1., k) * .75 + (h - .5) * .5 * down);
    float sun = max(dot(N, normalize(vec3(-.45, -.6, .66))), 0.);
    col *= .55 + .75 * sun;
    col += pow(sun, 34.) * .75 * vec3(1.);
    float foam = smoothstep(.56, .70, h + .13 * smoothstep(.35, 1., k)) * smoothstep(.12, .5, k) + smoothstep(.10, .0, abs(k - .97 + (h - .5) * .10)) * .9;
    col = mix(col, vec3(.95, 1., 1.), clamp(foam, 0., 1.) * .85);
    A = smoothstep(1.02 + (h - .5) * .12, .96 + (h - .5) * .12, k);
    A *= smoothstep(gone * 1.35 - .30, gone * 1.35, h * 1.05 + (1. - k) * .12);
  } else {
    float n = puff(q * 1.35), m = puff(q * 1.35 + vec2(.05, .07)), h = .55 * n + .45 * arms(q, .55, .10), thick = smoothstep(.36, .60, h + .17 * (1. - abs(k - .62) * 1.7));
    float eye = smoothstep(.13, .30, k + (n - .5) * .16);
    float lit = clamp(.52 + (n - m) * 7., 0., 1.);
    col = mix(c0 * .26, mix(c0, vec3(.86, .88, .97), .52), lit * (.35 + .65 * h));
    col += (c1 * 1.1 + .25) * flash * smoothstep(.75, .1, k) * (.35 + thick); // lightning inside it
    col = mix(mix(c2, vec3(1.), .35) * (.55 + .8 * flash) , col, eye); // the eye, light from below
    A = max(thick * eye, (1. - eye) * .85) * smoothstep(1.16, .74, k + (n - .5) * .5);
    A *= smoothstep(gone * 1.3 - .35, gone * 1.3, n + .1);
  }
  A *= smoothstep(0., .25, open) * (1. - smoothstep(.75, 1., gone));
  gl_FragColor = vec4(min(col, 1.), 1.) * clamp(A, 0., 1.);
}`;

let eddy = null;
function swirl() {
  if (eddy !== null) return eddy;
  const c = document.createElement('canvas');
  c.width = c.height = 560;
  const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, failIfMajorPerformanceCaveat: true, powerPreference: 'low-power' });
  if (!gl) return (eddy = false);
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 v; void main() { v = vec2(p.x, -p.y) * 1.3; gl_Position = vec4(p, 0., 1.); }'], [gl.FRAGMENT_SHADER, SWIRL]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS) !== true) { console.error('[flick] ' + gl.getShaderInfoLog(s)); return (eddy = false); }
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const i = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0);
  const at = {};
  return (eddy = { canvas: c, gl, at: (k) => (at[k] ||= gl.getUniformLocation(prog, k)) });
}
function whirl(g, q, p, R, colours, o) { // R: how far it reaches when open
  const w = swirl();
  if (!w) return false;
  const { gl, at } = w;
  for (const [k, v] of Object.entries({ t: q.now, storm: 0, flash: 0, ...o })) gl.uniform1f(at(k), v);
  colours.forEach((c, i) => gl.uniform3f(at('c' + i), ...rgb(c).map((v) => v / 255)));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const s = R * 1.3 / 0.88;
  g.drawImage(w.canvas, p.x - s, p.y - s, s * 2, s * 2);
  return true;
}

// Thick puffs in a ring about p (media/smoke.webp), turning; spread: how far they have parted.
function puffs(g, q, p, R, n, tint, a, spread, turn, size) {
  for (let i = 0; i < n; i++) {
    const h = (i * 0.618034) % 1, w = i * 2.39996 + q.now * turn * (1.3 - h * 0.6), d = R * (0.74 + 0.36 * h) * (1 + spread * (0.8 + 0.7 * ((i * 0.377) % 1))), s = size * (0.75 + 0.55 * ((i * 0.733) % 1)) * (1 + spread * 0.5);
    g.save();
    g.translate(p.x + Math.cos(w) * d, p.y + Math.sin(w) * d);
    g.rotate(Math.sin(i * 7 + q.now * 0.35) * 0.6 + i);
    show(g, 'smoke', tint, 4, 1, i % 4, s, a * (1 - spread) * (0.72 + 0.28 * ((i * 0.51) % 1)));
    g.restore();
  }
}

const OWN = {
  wave(g, q, open, out) {
    const Z = q.Z, p = q.at(-10 * Z), R = 300 * Z;
    shade(g, p, R * 1.7, 0.4 * open * (1 - out));
    glow(g, p.x, p.y, R * 1.5, q.c[1], 0.32 * open * (1 - out));
    if (!whirl(g, q, p, R, [q.c[0], q.c[1], q.c[2]], { open, gone: out })) glow(g, p.x, p.y, R, q.c[0], open * (1 - out), false);
    every('spray', 46 * open * (1 - out), q.dt, () => { // flung off the lip as it turns
      const w = Math.atan2(q.D.y, q.D.x) + rand(-1.4, 1.4), x = p.x + Math.cos(w) * R * 0.95 * open, y = p.y + Math.sin(w) * R * 0.95 * open, v = rand(160, 420) * Z;
      emit({ kind: 'drop', x, y, vx: (Math.cos(w) * 0.55 - Math.sin(w) * 0.9) * v, vy: (Math.sin(w) * 0.55 + Math.cos(w) * 0.9) * v - 90 * Z, ay: 620 * Z, life: rand(0.35, 0.8), size: rand(1.6, 5) * Z, c: q.c[1] });
    });
  },
  storm(g, q, open, out) {
    const Z = q.Z, p = q.at(10 * Z), R = 330 * Z, beat = Math.max(0, Math.sin(q.now * 2.3) * Math.sin(q.now * 1.31 + 1)) ** 2; // soft, and never quickly on and off
    shade(g, p, R * 2.1, 0.6 * open * (1 - out));
    if (!whirl(g, q, p, R, ['#5a5f92', q.c[1], q.c[2]], { open, gone: out, storm: 1, flash: beat })) puffs(g, q, p, R * 0.8 * open, 40, '#5a5f92', open, out, 0.3, 190 * Z);
    puffs(g, q, p, R * open, 22, '#4c5180', 0.85 * open, out, 0.26, 170 * Z); // its outer clouds, thick
    if (out < 0.5) for (let i = 0; i < 3; i++) { // lightning from cloud to cloud, its shape kept for a moment
      const tick = Math.floor(q.now * 1.7 + i * 0.37), k = (q.now * 1.7 + i * 0.37) % 1, seed = Math.sin(tick * 91.7 + i * 37) * 0.5 + 0.5;
      if (seed < 0.45 || k > 0.4) continue;
      const w = Math.atan2(q.D.y, q.D.x) + (seed - 0.7) * 3.4, a = { x: p.x + Math.cos(w) * R * 0.45, y: p.y + Math.sin(w) * R * 0.45 }, b = { x: p.x + Math.cos(w + 0.5) * R * (1.15 + 0.3 * seed), y: p.y + Math.sin(w + 0.5) * R * (1.15 + 0.3 * seed) }, o = open * (1 - k / 0.4);
      glow(g, (a.x + b.x) / 2, (a.y + b.y) / 2, 170 * Z, q.c[0], 0.5 * o);
      fork(g, q, a, b, tick * 13 + i * 7, 1.5, o);
      const m = { x: mix(a.x, b.x, 0.5), y: mix(a.y, b.y, 0.5) };
      fork(g, q, m, { x: m.x + Math.cos(w + 1.3) * 110 * Z, y: m.y + Math.sin(w + 1.3) * 110 * Z }, tick * 17 + i * 3, 0.8, o);
    }
  },
  bubble(g, q, open, out) {
    const Z = q.Z, big = { ...q, Z: Z * 2.15 }, sink = smooth(out), p = q.at(0); // the water of the bubble itself, a great swell of it
    shade(g, p, 430 * Z, 0.36 * open * (1 - out));
    glow(g, p.x, p.y, 420 * Z, q.c[0], 0.5 * open * (1 - out));
    drawWater(g, big, { x: p.x, y: p.y, r: 0, e: 0, lev: 120 * big.Z * open * (1 - sink) + 6 * big.Z * Math.sin(q.now * 2.1) * (1 - sink), a: Math.min(1, open) * (1 - out ** 3), sx: 1 });
    for (let i = 0; i < 5; i++) { // drops that leave it and fall back
      const k = (q.now * (0.34 + i * 0.05) + i * 0.29) % 1, w = (((i * 0.618) % 1) - 0.5) * 2, d = (150 + 150 * Math.sin(k * Math.PI)) * Z * open * (1 - sink), s = (26 + (i % 3) * 16) * Z * (1 - out), c = q.at(d, w * 210 * Z);
      g.globalAlpha = Math.min(1, open) * Math.min(1, Math.sin(k * Math.PI) * 2.2) * (1 - out);
      g.drawImage(world('drop', q.c[0], q.c[1]), c.x - s / 2, c.y - s / 2, s, s);
    }
    g.globalAlpha = 1;
  },
  // Ice that breaks through the edge, each crystal with a lit and a dark side.
  comet(g, q, open, out) {
    const Z = q.Z, p = q.at(-70 * Z), way = Math.atan2(q.D.y, q.D.x), a = Math.min(1, open) * (1 - smooth(out));
    shade(g, p, 560 * Z, 0.5 * open * (1 - out));
    glow(g, p.x, p.y, 520 * Z, q.c[0], 0.75 * a);
    const N = 34;
    for (let i = 0; i < N; i++) {
      const h = (i * 0.618034) % 1, row = i / N, w = way + (((i * 0.754877) % 1) - 0.5) * 2.75, up = back(part(open, row * 0.35, 0.65 + row * 0.35)), long = (190 + 220 * h) * Z * (1 - 0.45 * row) * up * (1 - 0.45 * Math.abs(w - way) / 1.4), wide = (17 + 21 * ((i * 0.377) % 1)) * Z;
      if (long < 4) continue;
      const fly = in3(out) * (420 + 500 * h) * Z, turn = w + in3(out) * (h - 0.5) * 4;
      g.save();
      g.globalAlpha = a;
      g.translate(p.x + Math.cos(w) * fly, p.y + Math.sin(w) * fly);
      g.rotate(turn);
      const tip = long + wide * 1.5, light = 0.5 + 0.5 * Math.sin(w * 2.3 + 1), f = g.createLinearGradient(0, 0, tip, 0);
      f.addColorStop(0, rgba(q.c[0], 0.2)); f.addColorStop(0.45, rgba(blend(q.c[1], q.c[0], 0.35), 0.72)); f.addColorStop(1, rgba('#ffffff', 0.96));
      g.fillStyle = f; g.beginPath(); g.moveTo(0, -wide * 0.6); g.lineTo(long, -wide); g.lineTo(tip, 0); g.lineTo(0, 0); g.fill(); // the lit side
      const d = g.createLinearGradient(0, 0, tip, 0);
      d.addColorStop(0, rgba(blend(q.c[0], '#071a4a', 0.55), 0.35)); d.addColorStop(0.6, rgba(blend(q.c[0], '#1a3f9c', 0.35), 0.8)); d.addColorStop(1, rgba(q.c[2], 0.85));
      g.fillStyle = d; g.beginPath(); g.moveTo(0, wide * 0.6); g.lineTo(long, wide); g.lineTo(tip, 0); g.lineTo(0, 0); g.fill(); // the dark one
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = rgba('#ffffff', 0.35 + 0.45 * light); g.lineWidth = 1.5 * Z; g.beginPath(); g.moveTo(long * 0.12, 0); g.lineTo(tip, 0); g.moveTo(long * 0.3, -wide * 0.7); g.lineTo(long, -wide); g.lineTo(tip, 0); g.stroke();
      g.restore();
      const s = Math.sin(q.now * 2.1 + i * 1.7); // now and then one of the tips catches the light
      if (s > 0.86) glow(g, p.x + Math.cos(w) * (tip + fly), p.y + Math.sin(w) * (tip + fly), 34 * Z, '#ffffff', (s - 0.86) * 6 * a);
    }
    every('frost', 40 * open * (1 - out), q.dt, () => { const w = way + rand(-1.3, 1.3), d = rand(150, 380) * Z; emit({ x: p.x + Math.cos(w) * d, y: p.y + Math.sin(w) * d, vx: Math.cos(w) * 40 * Z, vy: Math.sin(w) * 40 * Z + 18, life: rand(0.8, 1.6), size: rand(2, 5.5) * Z, c: pick(['#ffffff', q.c[1]]) }); });
  },
  // Clouds that part: blue sky and the sun behind them.
  plane(g, q, open, out) {
    const Z = q.Z, p = q.at(-10 * Z), R = 225 * Z * open, a = Math.min(1, open) * (1 - smooth(out));
    shade(g, p, 460 * Z, 0.26 * a);
    g.save();
    g.globalAlpha = a;
    const f = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 1.15);
    f.addColorStop(0, '#fff6d8'); f.addColorStop(0.16, '#d8efff'); f.addColorStop(0.5, '#7fc0ff'); f.addColorStop(0.84, '#3f8fe8'); f.addColorStop(1, 'rgba(63,143,232,0)');
    g.fillStyle = f; g.beginPath(); g.arc(p.x, p.y, R * 1.15, 0, TAU); g.fill();
    g.restore();
    glow(g, p.x, p.y, R * 0.9, '#fff0c0', 0.8 * a);
    rays(g, q, p, 640 * Z, '#ffe9b8', 0.85 * a, 9, 0.2, Math.atan2(q.D.y, q.D.x), 2.6);
    puffs(g, q, p, R * 1.06, 30, '', a, out, 0.07, 185 * Z);
    puffs(g, q, p, R * 1.32, 16, '', 0.8 * a, out, -0.05, 150 * Z);
  },
};

// A bolt whose shape comes from its seed: the same one for as long as it lasts.
function fork(g, q, a, b, seed, w, o) {
  if (o <= 0.02) return;
  const l = [], at = (n) => (Math.sin(n * 12.9898) * 43758.5453) % 1, wide = Math.hypot(b.x - a.x, b.y - a.y) * 0.13;
  for (let i = 0; i <= 12; i++) { const k = i / 12, m = Math.sin(k * Math.PI) ** 0.5; l.push({ x: mix(a.x, b.x, k) + at(seed + i) * wide * m, y: mix(a.y, b.y, k) + at(seed + i * 3 + 50) * wide * m }); }
  g.globalCompositeOperation = 'lighter';
  g.lineJoin = 'round';
  for (const [m, i, c] of [[9, 0.16, q.c[2]], [4, 0.5, q.c[0]], [1.4, 1, '#ffffff']]) { g.strokeStyle = rgba(c, i * o); g.lineWidth = w * m * q.Z; g.beginPath(); l.forEach((p, n) => g[n ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke(); }
  g.globalCompositeOperation = 'source-over';
}
