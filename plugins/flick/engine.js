// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// What every scene draws with: easing, colours, soft dots made once per colour, particles and the files themselves.
'use strict';

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, k) => a + (b - a) * k;
const part = (k, a, b) => clamp((k - a) / (b - a)); // how far k is from a to b
const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const out3 = (k) => 1 - (1 - clamp(k)) ** 3;
const in3 = (k) => clamp(k) ** 3;
const back = (k) => { k = clamp(k) - 1; return 1 + 2.2 * k ** 3 + 1.2 * k ** 2; }; // a little too far, then there
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (l) => l[(Math.random() * l.length) | 0];

const rgb = (c) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgba = (c, a) => { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; };
const blend = (c, d, k) => { const a = rgb(c), b = rgb(d); return '#' + a.map((v, i) => Math.round(mix(v, b[i], k)).toString(16).padStart(2, '0')).join(''); };

// A soft dot, drawn once per colour: far cheaper than a gradient for each particle.
const dots = new Map();
function dot(c, hard = 0) {
  const key = c + hard;
  let d = dots.get(key);
  if (!d) {
    d = document.createElement('canvas');
    d.width = d.height = 64;
    const g = d.getContext('2d'), f = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    f.addColorStop(0, rgba(hard ? c : blend(c, '#ffffff', 0.65), 1));
    f.addColorStop(hard ? 0.35 : 0.18, rgba(c, hard ? 0.75 : 0.8));
    f.addColorStop(hard ? 0.7 : 0.5, rgba(c, hard ? 0.28 : 0.2));
    f.addColorStop(1, rgba(c, 0));
    g.fillStyle = f;
    g.fillRect(0, 0, 64, 64);
    if (dots.size > 60) dots.clear();
    dots.set(key, d);
  }
  return d;
}

// Light at a point; add: over what's there, as light is.
function glow(g, x, y, r, c, a = 1, add = true) {
  if (a <= 0.004 || r <= 0) return;
  g.globalCompositeOperation = add ? 'lighter' : 'source-over';
  g.globalAlpha = Math.min(1, a);
  g.drawImage(dot(c), x - r, y - r, r * 2, r * 2);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

// ---- pictures (media/): frames rendered beforehand, on a sheet ----

const sheets = new Map();
// The picture, once it's there. tint: its shades in that colour instead, made once.
function sheet(name, tint) {
  const key = name + (tint || '');
  let p = sheets.get(key);
  if (!p) {
    if (!tint) { p = { img: new Image(), is: null }; p.img.onload = () => { p.is = p.img; }; p.img.src = 'media/' + name + '.webp'; } else p = { is: null };
    sheets.set(key, p);
  }
  if (tint && !p.is) {
    const from = sheet(name);
    if (!from) return null;
    const c = p.is = document.createElement('canvas'), g = c.getContext('2d');
    c.width = from.width;
    c.height = from.height;
    g.drawImage(from, 0, 0);
    g.globalCompositeOperation = 'color';
    g.fillStyle = tint;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(from, 0, 0);
  }
  return p.is;
}
// Frame i of a sheet of cols by rows, its middle at 0, 0 and w wide.
function show(g, name, tint, cols, rows, i, w, a = 1, add = false) {
  const p = sheet(name, tint);
  if (!p || a <= 0.004) return;
  const fw = p.width / cols, fh = p.height / rows, h = (w * fh) / fw;
  g.globalCompositeOperation = add ? 'lighter' : 'source-over';
  g.globalAlpha = Math.min(1, a);
  g.drawImage(p, (i % cols) * fw, ((i / cols) | 0) * fh, fw, fh, -w / 2, -h / 2, w, h);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

// ---- particles: 'light' (a soft dot of light), 'spark' (a line the way it flies), 'puff' (smoke, growing), 'cloud' (thick smoke, turning), 'drop' (of water), 'fleck' (a solid dot) ----

const MOST = 900;
let bits = [];
function emit(o) {
  if (bits.length >= MOST) return;
  bits.push({ kind: 'light', vx: 0, vy: 0, ax: 0, ay: 0, slow: 0, age: 0, life: 0.8, size: 6, grow: 0, a: 1, c: '#ffffff', ...o });
}
// n a second, whatever the frame rate; `much`: the setting.
let owed = {};
function every(name, n, dt, fn) {
  owed[name] = (owed[name] || 0) + n * dt * much;
  while (owed[name] >= 1) { owed[name]--; fn(); }
}
let much = 1;

function moveBits(dt) {
  for (const b of bits) {
    b.age += dt;
    const k = Math.exp(-b.slow * dt);
    b.vx = (b.vx + b.ax * dt) * k;
    b.vy = (b.vy + b.ay * dt) * k;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.size += b.grow * dt;
  }
  bits = bits.filter((b) => b.age < b.life);
}

function drawBits(g, under) {
  for (const b of bits) {
    if (!!b.under !== under) continue;
    const k = b.age / b.life, a = b.a * (b.kind === 'puff' ? Math.min(1, k * 6) * (1 - k) : 1 - k * k);
    if (b.kind === 'spark') {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = a;
      g.strokeStyle = b.c;
      g.lineWidth = b.size;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(b.x, b.y);
      g.lineTo(b.x - b.vx * 0.03, b.y - b.vy * 0.03);
      g.stroke();
    } else if (b.kind === 'drop') {
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = a * 0.85;
      g.fillStyle = b.c;
      g.beginPath();
      g.arc(b.x, b.y, b.size, 0, TAU);
      g.fill();
      g.globalAlpha = a;
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(b.x - b.size * 0.3, b.y - b.size * 0.35, b.size * 0.42, 0, TAU);
      g.fill();
    } else if (b.kind === 'cloud') {
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.turn + b.spin * b.age);
      show(g, 'smoke', '', 4, 1, b.i, b.size * 2, b.a * Math.min(1, k * 9) * (1 - k) ** 1.3);
      g.restore();
    } else {
      g.globalCompositeOperation = b.kind === 'light' ? 'lighter' : 'source-over';
      g.globalAlpha = a;
      g.drawImage(dot(b.c, b.kind === 'light' ? 0 : 1), b.x - b.size, b.y - b.size, b.size * 2, b.size * 2);
    }
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

// ---- the files ----

const F = 128; // a file, before the size setting
let files = [], fileCount = 1;
function setFiles(l, n) {
  fileCount = n || 1;
  files = (l.length ? l : [{ name: '' }]).map((f) => {
    const o = { dir: f.dir, kind: ((/\.([a-z0-9]{1,4})$/i.exec(f.name) || [])[1] || '').toUpperCase(), img: null };
    if (f.thumb) { const i = new Image(); i.onload = () => { o.img = i; o.drawn = null; }; i.src = f.thumb; }
    return o;
  });
}

function round(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

// Drawn once, with its shadow, and only moved after that: a soft shadow in every frame is what a slow graphics chip feels.
const ROOM = F * 1.5, SHARP = 2;
function drawn(f) {
  if (f.drawn) return f.drawn;
  const c = f.drawn = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = ROOM * SHARP;
  g.scale(SHARP, SHARP);
  g.translate(ROOM / 2, ROOM / 2);
  oneFile(g, f);
  return c;
}

function oneFile(g, f) {
  g.shadowColor = 'rgba(0,0,0,.35)';
  g.shadowBlur = 22 * SHARP; // a shadow isn't scaled
  g.shadowOffsetY = 8 * SHARP;
  if (f.img) {
    const r = clamp(f.img.width / f.img.height, 0.6, 1.8), w = r > 1 ? F : F * r, h = r > 1 ? F / r : F;
    round(g, -w / 2, -h / 2, w, h, 12);
    g.fillStyle = '#fff';
    g.fill();
    g.shadowColor = 'transparent';
    g.save();
    g.clip();
    g.drawImage(f.img, -w / 2, -h / 2, w, h);
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.lineWidth = 3;
    g.stroke();
    return;
  }
  if (f.dir) {
    const w = F, h = F * 0.78, c = g.createLinearGradient(0, -h / 2, 0, h / 2);
    c.addColorStop(0, '#7cc4ff');
    c.addColorStop(1, '#3f9bf0');
    g.fillStyle = '#3a8fe0';
    round(g, -w / 2, -h / 2, w * 0.45, h * 0.4, 9);
    g.fill();
    g.fillStyle = c;
    round(g, -w / 2, -h / 2 + 13, w, h - 13, 12);
    g.fill();
    g.shadowColor = 'transparent';
    return;
  }
  const w = F * 0.78, h = F, cut = 26;
  g.beginPath();
  g.moveTo(-w / 2 + 10, -h / 2);
  g.lineTo(w / 2 - cut, -h / 2);
  g.lineTo(w / 2, -h / 2 + cut);
  g.lineTo(w / 2, h / 2 - 10);
  g.quadraticCurveTo(w / 2, h / 2, w / 2 - 10, h / 2);
  g.lineTo(-w / 2 + 10, h / 2);
  g.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - 10);
  g.lineTo(-w / 2, -h / 2 + 10);
  g.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + 10, -h / 2);
  g.fillStyle = '#fbfcfe';
  g.fill();
  g.shadowColor = 'transparent';
  g.fillStyle = '#d5dce8';
  g.beginPath();
  g.moveTo(w / 2 - cut, -h / 2);
  g.lineTo(w / 2 - cut, -h / 2 + cut);
  g.lineTo(w / 2, -h / 2 + cut);
  g.fill();
  g.fillStyle = '#7c8aa3';
  g.font = '600 19px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(f.kind, 0, h / 2 - 20);
}

// p: {x, y, r (turn), s (size), a (0 to 1), sx, sy (stretch), way (the angle it is stretched along)}
function drawFiles(g, p, Z) {
  if (!p || p.a <= 0.01 || p.s <= 0.01) return;
  g.save();
  g.globalAlpha = clamp(p.a);
  g.translate(p.x, p.y);
  if (p.sx && p.way !== undefined) { g.rotate(p.way); g.scale(p.sx, p.sy); g.rotate(-p.way); }
  g.rotate(p.r || 0);
  g.scale(p.s * Z, p.s * Z);
  for (let i = files.length - 1; i >= 0; i--) {
    g.save();
    if (i) { g.rotate((i % 2 ? 1 : -1) * 0.14); g.translate(i % 2 ? 9 : -9, i * 3); }
    g.drawImage(drawn(files[i]), -ROOM / 2, -ROOM / 2, ROOM, ROOM);
    g.restore();
  }
  if (fileCount > 1) {
    const t = fileCount > 999 ? '999+' : String(fileCount);
    g.font = '700 17px system-ui, sans-serif';
    const w = Math.max(30, g.measureText(t).width + 16);
    g.fillStyle = '#ff3b4e';
    round(g, F / 2 - w / 2 - 4, -F / 2 - 16, w, 30, 15);
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.fillText(t, F / 2 - 4, -F / 2 + 5);
  }
  g.restore();
}
