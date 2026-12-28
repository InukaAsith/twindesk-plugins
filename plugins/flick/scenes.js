// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// The eight scenes. Each says where the file is (file), and draws what's behind it (under) and in front of it (over). They all
// get the same `q`:
//   at(u, v)   the point u into the screen from the edge and v along it         D, S   those two directions
//   in         coming in here (else leaving)     L   where the file goes: its place on the screen, the pointer, or over the edge
//   k          0 to 1 from let go to there       h   0 to 1, how far it has come up while held       rest   seconds after k = 1
//   t, now, dt seconds     Z   the size          c   its three colours             gone   0 to 1, fading at the end
'use strict';

const curve = (a, b, c, d, k) => { const m = 1 - k; return { x: m * m * m * a.x + 3 * m * m * k * b.x + 3 * m * k * k * c.x + k * k * k * d.x, y: m * m * m * a.y + 3 * m * m * k * b.y + 3 * m * k * k * c.y + k * k * k * d.y }; };
const between = (a, b, k) => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) });
const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const held = (q) => ({ ...q.at(mix(-60, 0, q.h) * q.Z), r: Math.sin(q.now * 1.7) * 0.03, s: 0.9, a: q.h }); // half here, half there

function burst(q, p, n, speed, o = {}) {
  for (let i = 0; i < n * much; i++) { const a = rand(TAU), v = speed * q.Z * rand(0.25, 1); emit({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, slow: 3, life: rand(0.4, 1), size: rand(2, 7) * q.Z, c: pick(q.c), ...o }); }
}
function wavefront(g, p, r, c, a, w) {
  if (a <= 0.01) return;
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = rgba(c, a);
  for (const m of [1, 0.35]) { g.lineWidth = w * m; g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.stroke(); }
  g.globalCompositeOperation = 'source-over';
}

const SCENES = {
  // A saucer brings the file in its beam, sets it down, and is gone in a streak. Leaving, it takes it away.
  ufo: {
    colours: ['#39ff7a', '#8dffb4', '#14d865'], time: 1.5, rest: 0.85, needs: ['ufo', 'ufo-light', 'beam'], tints: [['ufo-light', 0], ['beam', 0], ['beam', 1]],
    ship(q) {
      const Z = q.Z, over = 205 * Z;
      if (q.hold) { const p = q.at(mix(-190, -6, q.h) * Z); return { x: p.x, y: p.y - over + Math.sin(q.now * 2.2) * 7 * Z, r: Math.sin(q.now * 1.6) * 0.045, beam: q.h }; }
      if (q.in) {
        const k = smooth(q.k), a = q.at(-6 * Z), p = between(a, q.L, k), away = in3(q.rest / 0.55), sway = Math.sin(q.k * TAU * 1.2) * 30 * Z * (1 - q.k);
        return { x: p.x + sway + away * q.D.x * 500 * Z + away * 260 * Z, y: p.y - over - Math.sin(q.k * Math.PI) * 26 * Z - away * (q.L.y + 500 * Z), r: (q.D.x || 0.3) * 0.3 * Math.sin(q.k * Math.PI) - Math.cos(q.k * TAU * 1.2) * 0.06 * (1 - q.k) + away * 0.45, beam: 1 - smooth(q.rest / 0.22) };
      }
      const come = q.was ? 1 : out3(q.k / 0.34), go = in3(part(q.k, 0.42, 1)), p = q.at((q.was ? -6 : 60) * Z - go * 760 * Z);
      return { x: p.x, y: p.y - over - (1 - come) * 420 * Z - go * 60 * Z, r: -(q.D.x || 0.4) * go * 0.42, beam: smooth(part(q.k, q.was ? -1 : 0.16, 0.34)) };
    },
    file(q) {
      const u = this.ship(q);
      if (q.hold) return { ...held(q), y: held(q).y + Math.sin(q.now * 2.2) * 5 * q.Z };
      if (q.in) {
        const lag = 1 - smooth(part(q.k, 0.82, 1)), hung = { x: u.x - u.r * 190 * q.Z, y: u.y + 205 * q.Z };
        const p = q.rest > 0 ? q.L : between(q.L, hung, lag);
        return { ...p, r: u.r * 0.7 * lag * (q.rest > 0 ? 0 : 1), s: 0.9 + 0.1 * back(part(q.k, 0.75, 1)), a: 1 };
      }
      const rise = smooth(part(q.k, 0.3, 0.6)), p = q.at((q.was ? 0 : 60) * q.Z);
      return { x: mix(p.x, u.x, part(q.k, 0.3, 0.45)), y: mix(p.y, u.y + 60 * q.Z, rise), r: rise * u.r, s: 0.9 - 0.55 * rise, a: 1 };
    },
    under(g, q) {
      const u = this.ship(q), Z = q.Z;
      if (u.beam < 0.01) return;
      const flick = 0.92 + 0.08 * Math.sin(q.now * 23) * Math.sin(q.now * 7.3);
      g.save();
      g.translate(u.x, u.y);
      g.rotate(u.r * 0.6);
      g.save();
      g.translate(0, 168 * Z);
      g.scale(0.25 + 0.75 * u.beam, 1);
      show(g, 'beam', q.c[0], 1, 1, 0, 330 * Z, u.beam * flick, true);
      g.scale(-0.72, 1); // once more the other way round: brighter down the middle
      show(g, 'beam', q.c[1], 1, 1, 0, 330 * Z, 0.55 * u.beam, true);
      g.restore();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) { // rings running up it
        const k = 1 - ((q.now * 0.75 + i / 4) % 1), w = mix(26, 128, k) * Z * u.beam;
        g.globalAlpha = 0.5 * u.beam * Math.sin(k * Math.PI);
        g.strokeStyle = q.c[1];
        g.lineWidth = mix(1, 3.4, k) * Z;
        g.beginPath();
        g.ellipse(0, 26 * Z + k * 262 * Z, w, w * 0.2, 0, 0, TAU);
        g.stroke();
      }
      g.save(); // the pool of light under it
      g.translate(0, 292 * Z);
      g.scale(1, 0.24);
      glow(g, 0, 0, 200 * Z * u.beam, q.c[0], 0.75 * u.beam * flick);
      glow(g, 0, 0, 110 * Z * u.beam, q.c[1], 0.5 * u.beam);
      g.restore();
      g.restore();
      every('beam', 42 * u.beam, q.dt, () => { const w = rand(-115, 115) * Z; emit({ under: 1, x: u.x + w, y: u.y + 275 * Z, vx: -w * 0.95, vy: -260 * Z, life: 0.95, size: rand(2, 6) * Z, c: pick(q.c) }); });
    },
    over(g, q) {
      const u = this.ship(q), Z = q.Z, c = q.c, W = 372 * Z, m = W / 13.35; // m: a metre of it
      const beat = 0.8 + 0.2 * Math.sin(q.now * 5), spin = q.now * 0.42, step = Math.PI / 60, f = (spin % (Math.PI / 6)) / step, i = f | 0;
      if (q.in && q.rest > 0.12) every('streak', 120, q.dt, () => emit({ x: u.x + rand(-90, 90) * Z, y: u.y + rand(-8, 14) * Z, life: 0.45, size: rand(5, 13) * Z, c: pick(c) }));
      glow(g, u.x, u.y + 14 * Z, 250 * Z, c[0], 0.3 * beat);
      g.save();
      g.translate(u.x, u.y - 0.42 * m);
      g.rotate(u.r);
      show(g, 'ufo', '', 2, 5, i, W); // ten frames of a turn, one fading into the next
      show(g, 'ufo', '', 2, 5, (i + 1) % 10, W, f - i);
      show(g, 'ufo-light', c[0], 1, 1, 0, W, 0.5 + 0.35 * beat * (0.3 + u.beam), true);
      for (let n = 0; n < 24; n++) { // its lamps, a brighter pair running round
        const a = (n / 24) * TAU + spin, x = Math.sin(a) * 4.85 * m, y = (0.93 - Math.cos(a) * (Math.cos(a) < 0 ? 0.7 : 0.9)) * m, run = Math.max(0, Math.cos(2 * a - q.now * 7)) ** 5;
        glow(g, x, y, (5 + 9 * run) * Z, c[0], 0.75);
        if (run > 0.15) glow(g, x, y, 22 * Z * run, c[1], 0.8 * run);
      }
      const eye = 1.16 * m, e = (0.35 + 0.65 * u.beam) * beat; // the lens it shines from, with a streak across as in a camera
      g.save();
      g.translate(0, eye);
      g.scale(1, 0.26);
      glow(g, 0, 0, 74 * Z, c[0], e);
      glow(g, 0, 0, 38 * Z, '#ffffff', 0.8 * e);
      g.restore();
      g.save();
      g.translate(0, eye);
      g.scale(1, 0.035);
      glow(g, 0, 0, 230 * Z, c[1], 0.6 * e);
      g.restore();
      g.restore();
    },
  },

  // A rocket bursts out of the edge with the file on a line, lets go and climbs away. Leaving, it pushes the file out.
  rocket: {
    colours: ['#ff2d24', '#ff6a3a', '#ffb27a'], time: 1.2, rest: 0.95, needs: ['rocket', 'rocket-light', 'fire', 'smoke'], tints: [['rocket-light', 0], ['fire', 0]],
    ship(q) {
      const Z = q.Z;
      if (!q.in) {
        const shake = q.hold ? 1.2 : 4 * part(q.k, 0, 0.3) * (1 - part(q.k, 0.35, 0.5)), go = q.hold ? 0 : in3(part(q.k, 0.3, 1)), p = q.at((q.was || q.hold ? mix(380, 206, q.h) : mix(400, 250, out3(q.k / 0.25))) * Z - go * 1000 * Z, rand(-shake, shake) * Z);
        return { ...p, r: Math.atan2(-q.D.y, -q.D.x), fire: q.hold ? 0.3 * q.h : mix(0.5, 1.3, part(q.k, 0.1, 0.4)) };
      }
      if (q.hold) { const p = q.at(mix(-190, 24, q.h) * Z, Math.sin(q.now * 2.4) * 4 * Z); return { ...p, r: Math.atan2(q.D.y, q.D.x) + Math.sin(q.now * 2.4 + 1) * 0.02, fire: 0.35 }; }
      // Past where the file goes and up, off the screen.
      const way = (w) => curve(q.at((q.was ? 24 : -190) * Z), q.at(330 * Z), { x: q.L.x + q.D.x * 330 * Z, y: q.L.y + q.D.y * 260 * Z + 60 * Z }, { x: q.L.x + (q.D.x || 0.6) * 520 * Z, y: -560 * Z }, w);
      const t = q.k * this.time + q.rest * 1, w = mix(0, 0.52, smooth(clamp(t / this.time))) + 0.56 * in3(clamp((t - this.time * 0.72) / 1.0)), p = way(w);
      return { ...p, r: angle(way(w - 0.01), way(w + 0.01)), fire: q.k < 0.62 ? 0.6 : 1.1, behind: (d) => { // along the way it came, as on a line
        let a = p;
        for (let v = w - 0.02; d > 0; v -= 0.02) {
          if (v < 0) { const back0 = way(0), u = Math.max(-d, q.was ? -24 * Z : -1e9); return { x: back0.x + q.D.x * u, y: back0.y + q.D.y * u }; } // held before: it waits at the edge until the line is tight
          const b = way(v), l = Math.hypot(b.x - a.x, b.y - a.y);
          if (l >= d) return between(a, b, d / l);
          d -= l;
          a = b;
        }
        return a;
      } };
    },
    file(q) {
      if (q.hold) return held(q);
      const s = this.ship(q), Z = q.Z, far = 206 * Z;
      if (!q.in) return { x: s.x + Math.cos(s.r) * far, y: s.y + Math.sin(s.r) * far, r: 0, s: 0.9, a: 1 };
      const tow = s.behind(far), k = smooth(part(q.k, 0.5, 1));
      return { ...between(tow, q.L, k), r: Math.sin(q.k * 9) * 0.14 * (1 - k), s: 0.9 + 0.1 * back(k), a: 1 };
    },
    under(g, q) {
      const s = this.ship(q), Z = q.Z, back0 = Math.cos(s.r), side0 = Math.sin(s.r), bx = s.x - back0 * 132 * Z, by = s.y - side0 * 132 * Z, own = q.c[0] === this.colours[0];
      if (q.in && !q.hold && !q.carried && q.k < 0.55) { const f = q.f; g.strokeStyle = 'rgba(235,238,245,.8)'; g.lineWidth = 2 * Z; g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo((bx + f.x) / 2, (by + f.y) / 2 + 14 * Z, f.x, f.y); g.stroke(); }
      every('smoke', 58 * Math.min(1.2, s.fire), q.dt, () => { const a = s.r + Math.PI + rand(-0.22, 0.22), v = rand(120, 380) * Z, d = rand(90, 170) * Z * s.fire; emit({ under: 1, kind: 'cloud', x: bx - back0 * d, y: by - side0 * d, vx: Math.cos(a) * v, vy: Math.sin(a) * v, slow: 2.6, ay: -22, life: rand(0.8, 1.6), size: rand(14, 24) * Z, grow: 58 * Z, a: 0.62, turn: rand(TAU), spin: rand(-0.7, 0.7), i: (Math.random() * 4) | 0 }); });
      every('sparks', 60 * s.fire, q.dt, () => { const a = s.r + Math.PI + rand(-0.2, 0.2), v = rand(360, 860) * Z; emit({ under: 1, kind: 'spark', x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, slow: 2.4, ay: 260, life: rand(0.25, 0.65), size: rand(1.2, 2.4) * Z, c: pick(q.c) }); });
      glow(g, bx - back0 * 70 * Z, by - side0 * 70 * Z, 270 * Z * Math.min(1.1, s.fire + 0.25), q.c[0], 0.6); // red on the smoke
      // The flame, twelve frames round and round; half a frame between two of them.
      const long = 300 * Z * (0.35 + 0.65 * Math.min(1.2, s.fire)), f = q.now * 26, i = f | 0;
      g.save();
      g.translate(bx, by);
      g.rotate(s.r + Math.PI);
      g.translate(long / 2 - 6 * Z, 0);
      g.scale(1, (300 * Z) / long);
      for (const [n, a] of [[i, 1 - (f - i)], [i + 1, f - i]]) { show(g, 'fire', own ? '' : q.c[0], 3, 4, n % 12, long, a); show(g, 'fire', q.c[0], 3, 4, n % 12, long, 0.7 * a, true); }
      g.restore();
      glow(g, bx - back0 * 14 * Z, by - side0 * 14 * Z, 62 * Z, '#ffffff', 0.55 * Math.min(1, s.fire + 0.2));
    },
    over(g, q) {
      const s = this.ship(q), Z = q.Z, left = Math.cos(s.r) < -0.001, W = 304 * Z, pulse = 0.8 + 0.14 * Math.sin(q.now * 41) + 0.1 * Math.sin(q.now * 67);
      g.save();
      g.translate(s.x, s.y);
      g.rotate(s.r);
      if (left) g.scale(1, -1); // lit from above, and its name the right way round, whichever way it flies
      show(g, 'rocket', '', 1, 2, left ? 1 : 0, W);
      show(g, 'rocket-light', q.c[0], 1, 1, 0, W, (0.45 + 0.6 * Math.min(1, s.fire)) * pulse, true);
      g.restore();
    },
  },

  // A black hole opens at the edge, its disc of light turning. Leaving, the file is drawn out long and in; coming, thrown out.
  hole: {
    colours: ['#ff9b3d', '#ffd9a0', '#8f6bff'], time: 1.25, rest: 0.85,
    size(q) { return (q.hold ? q.h : q.in ? (q.was ? 1 : back(q.k / 0.25)) * (1 - smooth(part(q.rest, 0.02, 0.4))) : (q.was ? 1 : back(q.k / 0.25)) * (1 - smooth(part(q.k, 0.86, 1)))) * 92 * q.Z; },
    where(q) { return q.at(54 * q.Z); },
    file(q) {
      const o = this.where(q);
      if (q.in && q.was && !q.hold && q.k < 0.14) { const k = in3(q.k / 0.14), p = held(q); return { ...between(p, o, k), r: k * 2, s: 0.9 - 0.86 * k, a: 1 }; }
      if (q.hold) { const a = q.now * 1.1, p = held(q); return { ...p, x: p.x + Math.cos(a) * 9 * q.Z, y: p.y + Math.sin(a) * 9 * q.Z, r: Math.sin(a) * 0.1 }; }
      if (q.in) {
        const k = out3(part(q.k, 0.16, 1)), a = angle(o, q.L), d = Math.hypot(q.L.x - o.x, q.L.y - o.y) * k, turn = (1 - k) * 4.4, way = a - turn;
        return { x: o.x + Math.cos(way) * d, y: o.y + Math.sin(way) * d, r: -turn * 1.3, s: mix(0.04, 1, k), a: q.was ? 1 : part(q.k, 0.14, 0.2), sx: 1 + (1 - k) * 0.7, sy: 1 - (1 - k) * 0.4, way: way + 1.2 };
      }
      const from = q.at((q.was ? 0 : 210) * q.Z, (q.was ? 0 : 90) * q.Z), k = q.k, fall = in3(part(k, 0.12, 0.88)), a = angle(o, from) + 5.6 * in3(k) + 0.9 * k, d = Math.max(2, Math.hypot(from.x - o.x, from.y - o.y)) * (1 - fall) * (1 + 0.5 * Math.sin(k * Math.PI));
      return { x: o.x + Math.cos(a) * d, y: o.y + Math.sin(a) * d, r: 5 * in3(k), s: mix(0.9, 0.03, fall), a: 1 - part(k, 0.84, 0.9), sx: 1 + 1.5 * Math.sin(fall * Math.PI), sy: 1 - 0.55 * Math.sin(fall * Math.PI), way: a + 0.5 };
    },
    disc(g, q, R, front) {
      const o = this.where(q), tilt = q.D.x ? -0.32 * q.D.x : 0.2, flat = 0.24;
      g.save();
      g.translate(o.x, o.y);
      g.rotate(tilt);
      g.beginPath(); // the half in front of the hole, or behind it
      g.rect(-R * 6, front ? 0 : -R * 3, R * 12, R * 3);
      g.clip();
      g.scale(1, flat);
      g.globalCompositeOperation = 'lighter';
      const f = g.createRadialGradient(0, 0, R * 1.12, 0, 0, R * 4.1);
      f.addColorStop(0, rgba(q.c[1], 0));
      f.addColorStop(0.05, rgba('#ffffff', 0.95));
      f.addColorStop(0.18, rgba(q.c[1], 0.9));
      f.addColorStop(0.45, rgba(q.c[0], 0.62));
      f.addColorStop(0.75, rgba(q.c[2], 0.28));
      f.addColorStop(1, rgba(q.c[2], 0));
      g.fillStyle = f;
      g.beginPath(); g.arc(0, 0, R * 4.1, 0, TAU); g.fill();
      g.lineCap = 'round';
      for (let i = 0; i < 60; i++) { // streaks in it, the inner ones faster
        const h = (i * 0.618034) % 1, r = R * mix(1.25, 3.9, h), a = i * 2.39996 + q.now * 7 / (r / R) ** 1.4, n = mix(1.5, 0.6, h);
        g.globalCompositeOperation = i % 3 ? 'lighter' : 'source-over';
        g.strokeStyle = i % 3 ? rgba(h < 0.4 ? '#ffffff' : q.c[1], mix(0.5, 0.2, h)) : rgba('#1a0712', 0.34);
        g.lineWidth = mix(3, 7, h) * q.Z;
        g.beginPath(); g.arc(0, 0, r, a, a + n); g.stroke();
      }
      g.restore();
    },
    under(g, q) {
      const R = this.size(q), o = this.where(q);
      if (R < 2) return;
      const f = g.createRadialGradient(o.x, o.y, R * 0.8, o.x, o.y, R * 6.5); // the light round it goes too
      f.addColorStop(0, 'rgba(3,2,12,.92)');
      f.addColorStop(0.28, 'rgba(6,4,22,.62)');
      f.addColorStop(1, 'rgba(8,6,28,0)');
      g.fillStyle = f;
      g.beginPath(); g.arc(o.x, o.y, R * 6.5, 0, TAU); g.fill();
      glow(g, o.x, o.y, R * 3, q.c[0], 0.42);
      every('fall', 62, q.dt, () => { const a = rand(TAU), d = R * rand(3, 6); const v = d * 0.95, w = q.in && !q.hold ? -1 : 1; emit({ under: 1, kind: 'spark', x: o.x + Math.cos(a) * d, y: o.y + Math.sin(a) * d, vx: (-Math.cos(a) * w - Math.sin(a) * 0.9) * v, vy: (-Math.sin(a) * w + Math.cos(a) * 0.9) * v, life: rand(0.5, 0.9), size: rand(1.2, 2.6) * q.Z, c: pick([...q.c, '#ffffff']) }); });
      this.disc(g, q, R, false);
      const l = g.createRadialGradient(o.x, o.y, R * 0.98, o.x, o.y, R * 1.95); // the disc behind it, its light bent over the top
      l.addColorStop(0, rgba('#ffffff', 0.95));
      l.addColorStop(0.16, rgba(q.c[1], 0.8));
      l.addColorStop(0.5, rgba(q.c[0], 0.3));
      l.addColorStop(1, rgba(q.c[0], 0));
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = l;
      g.beginPath(); g.arc(o.x, o.y, R * 1.95, 0, TAU); g.fill();
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#010106';
      g.beginPath(); g.arc(o.x, o.y, R, 0, TAU); g.fill();
      for (const [w, a, c] of [[9, 0.3, q.c[0]], [4.5, 0.6, q.c[1]], [1.8, 1, '#ffffff']]) { // light bent all the way round
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = rgba(c, a);
        g.lineWidth = w * q.Z;
        g.beginPath(); g.arc(o.x, o.y, R * 1.05, 0, TAU); g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
    },
    over(g, q) {
      const R = this.size(q), o = this.where(q);
      if (R > 2) this.disc(g, q, R, true);
      const t = q.in ? q.rest - 0.36 : (q.k - 1) * this.time + q.rest + 0.06;
      if (!q.hold && t > 0) { glow(g, o.x, o.y, 260 * q.Z * (1 - part(t, 0, 0.3)), '#ffffff', 1 - part(t, 0, 0.3)); wavefront(g, o, 900 * q.Z * out3(t / 0.6), q.c[1], 0.55 * (1 - part(t, 0, 0.5)), 12 * q.Z); }
    },
  },

  // A ring of sparks is drawn in the air, and the file steps through from the other side.
  portal: {
    colours: ['#ffa02e', '#ffdc7a', '#ff5a1f'], time: 1.15, rest: 0.95,
    ring(q) {
      const open = q.hold ? q.h : (q.was ? 1 : back(q.k / 0.32)) * (1 - smooth(q.in ? part(q.rest, 0.12, 0.45) : part(q.k, 0.8, 1)));
      return { ...q.at(66 * q.Z), R: 178 * q.Z * open, way: Math.atan2(q.D.y, q.D.x) };
    },
    file(q) {
      const o = this.ring(q);
      if (q.in && q.was && !q.hold && q.k < 0.2) { const k = smooth(q.k / 0.2), p = held(q); return { ...between(between(p, o, 0.4), o, k), r: p.r, s: 0.78 - 0.53 * k, a: 1 }; }
      if (q.hold) { const p = held(q); return { ...between(p, o, 0.4 * q.h), r: p.r, s: 0.78, a: q.h }; }
      if (q.in) { const k = back(part(q.k, 0.22, 1)); return { ...between(o, q.L, k), r: (1 - part(q.k, 0.22, 1)) * -0.35, s: mix(0.25, 1, out3(part(q.k, 0.22, 0.9))), a: q.was ? 1 : part(q.k, 0.18, 0.34) }; }
      const k = in3(part(q.k, 0.25, 0.85)), a = q.at((q.was ? 26 : 260) * q.Z);
      return { ...between(a, o, k), r: k * 0.4, s: mix(0.9, 0.12, k), a: 1 - part(q.k, 0.74, 0.85) };
    },
    under(g, q) {
      const o = this.ring(q);
      if (o.R < 3) return;
      g.save();
      g.translate(o.x, o.y);
      g.rotate(o.way);
      g.scale(0.44, 1);
      g.beginPath(); g.arc(0, 0, o.R, 0, TAU); g.save(); g.clip();
      const f = g.createRadialGradient(0, 0, 0, 0, 0, o.R); // the other side
      f.addColorStop(0, rgba(blend(q.c[1], '#ffffff', 0.35), 0.92));
      f.addColorStop(0.35, rgba(blend(q.c[2], '#241050', 0.45), 0.92));
      f.addColorStop(1, 'rgba(14,8,40,.94)');
      g.fillStyle = f;
      g.fillRect(-o.R, -o.R, o.R * 2, o.R * 2);
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round';
      for (let i = 0; i < 26; i++) { const r = o.R * (0.18 + 0.8 * ((i * 0.618) % 1)), a = i * 2.4 - q.now * (1.4 + 60 * q.Z / r); g.strokeStyle = rgba(q.c[i % 3], 0.3); g.lineWidth = 5 * q.Z; g.beginPath(); g.arc(0, 0, r, a, a + 0.8); g.stroke(); }
      g.restore();
      g.globalCompositeOperation = 'lighter';
      for (const [w, a, c] of [[30, 0.16, q.c[2]], [14, 0.42, q.c[0]], [6, 0.85, q.c[1]], [2.5, 1, '#ffffff']]) {
        g.strokeStyle = rgba(c, a);
        g.lineWidth = w * q.Z;
        g.beginPath();
        for (let i = 0; i <= 72; i++) { const n = (i / 72) * TAU, r = o.R * (1 + 0.022 * Math.sin(n * 9 + q.now * 21) + 0.018 * Math.sin(n * 14 - q.now * 33)); g[i ? 'lineTo' : 'moveTo'](Math.cos(n) * r, Math.sin(n) * r); }
        g.stroke();
      }
      g.restore();
      glow(g, o.x, o.y, o.R * 2.3, q.c[0], 0.3);
      every('ring', 300, q.dt, () => { // flung off it as it turns
        const n = rand(TAU), u = Math.cos(n) * o.R * 0.44, v = Math.sin(n) * o.R, w = rand(240, 620) * q.Z, c = Math.cos(o.way), s = Math.sin(o.way), tu = -Math.sin(n) * 0.44 + Math.cos(n) * 0.35, tv = Math.cos(n) + Math.sin(n) * 0.35;
        emit({ kind: 'spark', under: Math.cos(n) < 0 ? 1 : 0, x: o.x + u * c - v * s, y: o.y + u * s + v * c, vx: (tu * c - tv * s) * w, vy: (tu * s + tv * c) * w, slow: 1.6, ay: 520, life: rand(0.25, 0.8), size: rand(1.4, 3.4) * q.Z, c: pick([...q.c, '#fff3d0']) });
      });
    },
    over(g, q) {
      if (q.in && !q.hold && q.k > 0.2 && q.k < 0.75) every('step', 70, q.dt, () => emit({ x: q.f.x + rand(-55, 55) * q.Z, y: q.f.y + rand(-55, 55) * q.Z, vy: rand(30, 90), life: rand(0.4, 0.9), size: rand(3, 8) * q.Z, c: pick(q.c) }));
    },
  },

  // The file rides a comet: a long bright tail, and a ring of light where it lands.
  comet: {
    colours: ['#4db8ff', '#b9f0ff', '#8a6bff'], time: 0.95, rest: 1.1,
    way(q, k) {
      const Z = q.Z;
      if (!q.in) { const w = in3(part(k, 0.34, 1)); return q.at((q.was ? 0 : 90) * Z + Math.sin(part(k, 0, 0.34) * Math.PI / 2) * 55 * Z * (1 - w) - w * 900 * Z); }
      const a = q.at((q.was ? 0 : -260) * Z), up = q.D.x ? { x: 0, y: -230 * Z } : { x: 260 * Z, y: 0 };
      return curve(a, { x: mix(a.x, q.L.x, 0.35) + up.x, y: mix(a.y, q.L.y, 0.35) + up.y }, { x: mix(a.x, q.L.x, 0.82) + up.x * 0.75, y: mix(a.y, q.L.y, 0.82) + up.y * 0.75 }, q.L, k < 0.5 ? 2 * k * k * 0.9 + 0.1 * k * 2 * 0.5 : 1 - (1 - k) * (1 - k) * 1.8 - (1 - k) * 0.1);
    },
    file(q) {
      if (q.hold) return held(q);
      const p = this.way(q, q.k), land = q.in && q.rest > 0 ? Math.exp(-q.rest * 7) * Math.sin(q.rest * 26) : 0;
      return { ...p, r: q.in ? (1 - q.k) * 0.5 : 0, s: q.in ? 0.72 + 0.28 * smooth(part(q.k, 0.6, 1)) + 0.09 * land : 0.85, a: 1 };
    },
    under(g, q) {
      const f = q.f, Z = q.Z;
      if (q.hold || (!q.in && q.k < 0.36)) { // it gathers
        const p = q.hold ? 0.55 * q.h : mix(0.6, 1.2, q.k / 0.36);
        glow(g, f.x, f.y, 210 * Z * p, q.c[0], 0.75 * p);
        every('gather', 90 * p, q.dt, () => { const a = rand(TAU), d = rand(120, 300) * Z; emit({ under: 1, x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d, vx: -Math.cos(a) * d * 1.7, vy: -Math.sin(a) * d * 1.7, life: 0.55, size: rand(3, 7) * Z, c: pick(q.c) }); });
        return;
      }
      if (q.rest <= 0) {
        g.globalCompositeOperation = 'lighter'; // the tail, along the way it came
        for (let i = 40; i > 0; i--) { const k = q.k - i * 0.0125; if (k < 0) continue; const p = this.way(q, k), n = 1 - i / 41; g.globalAlpha = 0.62 * n ** 1.4; const r = mix(20, 122, n) * Z; g.drawImage(dot(q.c[i % 3 === 0 ? 2 : 0]), p.x - r, p.y - r, r * 2, r * 2); }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        glow(g, f.x, f.y, 190 * Z, q.c[1], 0.95);
        const b = this.way(q, Math.max(0, q.k - 0.02)), vx = (f.x - b.x) / 0.02, vy = (f.y - b.y) / 0.02;
        every('tail', 240, q.dt, () => emit({ under: 1, kind: Math.random() < 0.4 ? 'spark' : 'light', x: f.x + rand(-34, 34) * Z, y: f.y + rand(-34, 34) * Z, vx: vx * rand(0.02, 0.2) + rand(-50, 50), vy: vy * rand(0.02, 0.2) + rand(-50, 50), slow: 1.4, life: rand(0.5, 1.5), size: rand(1.6, 8) * Z, c: pick([...q.c, '#ffffff']) }));
      } else if (q.in) {
        if (!q.once) { q.first(); burst(q, q.L, 90, 1050, { kind: 'spark', size: 2.6 * Z }); burst(q, q.L, 60, 620); }
        const t = q.rest;
        glow(g, q.L.x, q.L.y, 430 * Z * (0.4 + out3(t / 0.3)), q.c[1], 0.9 * (1 - part(t, 0, 0.42)));
        wavefront(g, q.L, 760 * Z * out3(t / 0.75), q.c[1], 0.7 * (1 - part(t, 0, 0.6)), 14 * Z);
        wavefront(g, q.L, 470 * Z * out3(t / 0.75), q.c[2], 0.5 * (1 - part(t, 0.05, 0.6)), 8 * Z);
      }
    },
    over() {},
  },

  // The file folds into a paper plane, loops the loop, and opens again where it lands.
  plane: {
    colours: ['#ffffff', '#9fd0ff', '#5aa2ff'], time: 1.75, rest: 0.75, needs: ['smoke'],
    way(q, k) {
      const Z = q.Z, r = 118 * Z;
      if (!q.in) { const w = in3(part(k, 0.12, 1)) * 0.85 + part(k, 0.12, 1) * 0.15, p = q.at((q.was ? 0 : 170) * Z + Math.sin(part(k, 0, 0.45) * Math.PI) * 90 * Z - w * 900 * Z); return { x: p.x, y: p.y - Math.sin(k * Math.PI) * 120 * Z }; }
      const p = between(q.at((q.was ? 0 : -170) * Z), q.L, mix(k, smooth(k), 0.55)), a = smooth(part(k, 0.26, 0.76)) * TAU, w = q.D.x < 0 ? -1 : 1;
      return { x: p.x + Math.sin(a) * r * w, y: p.y - (1 - Math.cos(a)) * r - Math.sin(k * Math.PI) * 34 * Z };
    },
    fold(q) { return q.hold ? 0 : q.in ? smooth(part(q.k, 0, 0.14)) * (1 - smooth(part(q.k, 0.87, 1))) : smooth(part(q.k, 0, 0.2)); },
    file(q) {
      if (q.hold) return held(q);
      const n = 1 - this.fold(q);
      return { ...this.way(q, q.k), r: (1 - n) * 1.4, s: n, a: n, sx: 1, sy: 0.35 + 0.65 * n, way: 0 };
    },
    under(g, q) {
      if (q.hold) return glow(g, q.f.x, q.f.y, 190 * q.Z * q.h, q.c[1], 0.4 * q.h);
      const a = 1 - part(q.rest, 0, 0.45);
      g.lineCap = 'round';
      g.lineWidth = 4 * q.Z;
      for (let i = 0; i < 74; i++) { // the way it came, in dashes
        const k = i / 74;
        if (k > q.k - 0.045) break;
        const p = this.way(q, k), n = this.way(q, k + 0.0065), f = a * clamp(1 - (q.k - k) * 1.15);
        if (f <= 0.02) continue;
        g.strokeStyle = 'rgba(10,25,60,' + 0.28 * f + ')';
        g.beginPath(); g.moveTo(p.x, p.y + 2 * q.Z); g.lineTo(n.x, n.y + 2 * q.Z); g.stroke();
        g.strokeStyle = rgba(q.c[k > 0.5 ? 1 : 0], 0.95 * f);
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(n.x, n.y); g.stroke();
      }
    },
    over(g, q) {
      const n = this.fold(q);
      if (q.in && q.k > 0.92 && !q.once && !q.hold) { q.first(); burst(q, q.f, 34, 430, { kind: 'fleck', size: 5 * q.Z, ay: 420 }); }
      if (n < 0.02) return;
      const p = this.way(q, q.k), w = angle(this.way(q, q.k - 0.006), this.way(q, q.k + 0.006)), Z = q.Z * 1.2 * n, up = Math.cos(w) < 0 ? -1 : 1;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(w);
      g.scale(Z, Z * up);
      g.shadowColor = 'rgba(8,20,50,.4)';
      g.shadowBlur = 18;
      g.shadowOffsetY = 12;
      const shape = (c, ...l) => { g.fillStyle = c; g.beginPath(); l.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.fill(); g.shadowColor = 'transparent'; };
      const flap = Math.sin(q.now * 15) * 3;
      shape(blend(q.c[1], '#8593ad', 0.35), [82, 0], [-62, -34 - flap], [-40, -4]); // the far wing
      shape(blend(q.c[2], '#33415f', 0.3), [82, 0], [-40, -4], [-46, 24]); // the fold
      shape(blend(q.c[0], '#ffffff', 0.55), [82, 0], [-40, -4], [-74, 13 + flap]); // the near wing
      g.strokeStyle = 'rgba(60,85,130,.45)';
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(82, 0); g.lineTo(-40, -4); g.stroke();
      g.restore();
    },
  },

  // The sea comes in over the edge with the file on its crest, and draws back without it. Leaving, it takes it along.
  wave: {
    colours: ['#0a6fd8', '#29c4e8', '#c8fbff'], time: 1.3, rest: 1.05, warm: () => swirl(),
    front(q) {
      const Z = q.Z, far = q.D.x ? Math.abs(q.L.x - q.P.x) : Math.abs(q.L.y - q.P.y), low = q.hold || q.was ? (74 + 12 * Math.sin(q.now * 2.3)) * Z : 0;
      if (q.hold) return low * q.h;
      if (q.in) return mix(low, far + 105 * Z, smooth(q.k)) * (1 - smooth(q.rest / 0.95)) - 130 * Z * smooth(q.rest / 0.95);
      return q.k < 0.42 ? mix(low, 300 * Z, smooth(q.k / 0.42)) : mix(300 * Z, -190 * Z, smooth(part(q.k, 0.42, 1)));
    },
    line(q, v, i, u) { const w = (q.D.x ? q.h0 : q.w0) * 0.42, b = Math.exp(-((v / w) ** 2)); return u * (0.30 + 0.7 * b) - i * 30 * q.Z + (Math.sin(v * 0.011 / q.Z + q.now * 3.1 + i * 1.7) * 15 + Math.sin(v * 0.027 / q.Z - q.now * 4.3 + i) * 6) * q.Z * Math.min(1, Math.abs(u) / (80 * q.Z)); },
    file(q) {
      if (q.hold) { const p = held(q); return { ...p, y: p.y + Math.sin(q.now * 2.3) * 7 * q.Z, r: Math.sin(q.now * 2.3 + 1) * 0.09 }; }
      const u = this.front(q) - 58 * q.Z, bob = Math.sin(q.now * 6) * 0.12;
      if (q.in) { const p = q.at(u), k = smooth(part(q.k, 0.72, 1)), side = between(q.at(0), q.L, smooth(q.k)); const on = q.D.x ? { x: p.x, y: side.y } : { x: side.x, y: p.y }; return { ...between(on, q.L, k), y: mix(on.y, q.L.y, k) - Math.sin(q.k * Math.PI) * 24 * q.Z, r: bob * (1 - k) - 0.2 * (q.D.x || 0.5) * Math.sin(q.k * Math.PI), s: 0.92 + 0.08 * k, a: 1 }; }
      const stay = (q.was ? 0 : 150) * q.Z, p = q.at(q.k < 0.42 ? stay : Math.min(stay, u));
      return { ...p, r: bob * part(q.k, 0.3, 0.5), s: 0.9, a: 1 };
    },
    water(g, q, i, a) {
      const u = this.front(q), half = (q.D.x ? q.h0 : q.w0) + 80, step = 26, deep = Math.max(60, u);
      if (u < -40 * q.Z) return;
      const p0 = q.at(-40), p1 = q.at(deep), f = g.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
      f.addColorStop(0, rgba(blend(q.c[0], '#04234f', 0.45 - i * 0.12), a));
      f.addColorStop(0.6, rgba(i === 2 ? q.c[1] : q.c[0], a * 0.9));
      f.addColorStop(1, rgba(i === 0 ? blend(q.c[1], '#ffffff', 0.25) : q.c[1], a * 0.75));
      g.beginPath();
      let p = q.at(-60, -half);
      g.moveTo(p.x, p.y);
      for (let v = -half; v <= half; v += step) { p = q.at(this.line(q, v, i, u), v); g.lineTo(p.x, p.y); }
      p = q.at(-60, half);
      g.lineTo(p.x, p.y);
      g.fillStyle = f;
      g.fill();
      // The crest: a bright line, and foam behind it.
      for (const [w, o, c] of [[13, 0.3, q.c[2]], [4.5, 0.95, '#ffffff']]) {
        g.beginPath();
        for (let v = -half; v <= half; v += step) { p = q.at(this.line(q, v, i, u) - w / 2, v); g[v === -half ? 'moveTo' : 'lineTo'](p.x, p.y); }
        g.lineWidth = w * q.Z * (i ? 0.6 : 1);
        g.strokeStyle = rgba(c, o * (i ? 0.45 : 0.9) * a);
        g.stroke();
      }
    },
    under(g, q) {
      const u = this.front(q);
      this.water(g, q, 0, 0.72);
      this.water(g, q, 1, 0.6);
      if (u > 20) every('foam', q.hold ? 26 : 210, q.dt, () => { const w = (q.D.x ? q.h0 : q.w0) * 0.4, v = rand(-w, w), p = q.at(this.line(q, v, 0, u) + rand(-14, 8) * q.Z, v), s = rand(40, 300) * q.Z * (q.hold ? 0.4 : 1); emit({ kind: 'fleck', x: p.x, y: p.y, vx: q.D.x * s + rand(-60, 60), vy: q.D.y * s - rand(40, 260) * q.Z, ay: 760 * q.Z, life: rand(0.35, 0.85), size: rand(2, 6.5) * q.Z, a: 0.9, c: pick(['#ffffff', q.c[2]]) }); });
    },
    over(g, q) { // the nearest water, over the foot of the file, gone where it lands
      const a = q.in && !q.hold ? 1 - smooth(part(q.k, 0.6, 0.95)) : 1;
      if (a > 0.01) { g.save(); g.globalAlpha = 0.6 * a; this.water(g, q, 2, 0.6); g.restore(); }
      if (q.in && q.rest > 0 && q.rest < 0.7) every('drip', 40, q.dt, () => emit({ kind: 'fleck', x: q.L.x + rand(-50, 50) * q.Z, y: q.L.y + rand(20, 62) * q.Z, vy: 40, ay: 700, life: 0.6, size: rand(2, 4.5) * q.Z, c: q.c[2] }));
    },
  },

  // Clouds gather at the edge, and the file comes down a bolt of lightning.
  storm: {
    colours: ['#8fb4ff', '#dce8ff', '#a97bff'], time: 0.95, rest: 1.05, needs: ['smoke'], tints: [], warm: () => { swirl(); sheet('smoke', '#4c5180'); },
    much(q) { return q.hold ? q.h : (q.was ? 1 : out3(q.k / 0.3)) * (1 - smooth(q.in ? part(q.rest, 0.25, 0.9) : q.rest / 0.5)); },
    file(q) {
      if (q.hold) return held(q);
      if (q.in) { const k = smooth(part(q.k, 0.42, 0.62)), shake = 5 * q.Z * (1 - part(q.k, 0.5, 1)); return { ...between(q.at(20 * q.Z), q.L, k), x: mix(q.at(20 * q.Z).x, q.L.x, k) + rand(-shake, shake), r: 0, s: 0.75 + 0.25 * back(part(q.k, 0.55, 1)), a: q.was ? 1 : part(q.k, 0.42, 0.5), sx: 1 + 1.6 * Math.sin(k * Math.PI), sy: 1 - 0.5 * Math.sin(k * Math.PI), way: angle(q.at(0), q.L) }; }
      const p = q.at((q.was ? 0 : 180) * q.Z), k = smooth(part(q.k, 0.5, 0.72)), to = q.at(-200 * q.Z);
      return { ...between(p, to, k), r: 0, s: 0.9, a: 1, sx: 1 + 1.8 * Math.sin(k * Math.PI), sy: 1 - 0.55 * Math.sin(k * Math.PI), way: angle(p, to) };
    },
    bolt(g, a, b, q, w, o) {
      const l = [a];
      const cut = (p, r, d) => { if (!d) return l.push(r); const n = Math.hypot(r.x - p.x, r.y - p.y) * 0.17, m = { x: (p.x + r.x) / 2 + rand(-n, n), y: (p.y + r.y) / 2 + rand(-n, n) }; cut(p, m, d - 1); cut(m, r, d - 1); };
      cut(a, b, 5);
      g.globalCompositeOperation = 'lighter';
      g.lineJoin = 'round';
      for (const [m, i, c] of [[9, 0.14, q.c[2]], [4, 0.45, q.c[0]], [1.3, 1, '#ffffff']]) { g.strokeStyle = rgba(c, i * o); g.lineWidth = w * m * q.Z; g.beginPath(); l.forEach((p, n) => g[n ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke(); }
      g.globalCompositeOperation = 'source-over';
      return l;
    },
    under(g, q) {
      const m = this.much(q), Z = q.Z;
      if (m > 0.01) for (let i = 0; i < 46; i++) { // the clouds, lit from inside now and then
        const v = ((i * 0.618) % 1 - 0.5) * 1120 * Z, d = 1 - Math.abs(v) / (600 * Z), u = (((i * 0.377) % 1) * 235 - 50) * d * Z * m + Math.sin(q.now * 0.9 + i) * 9 * Z, p = q.at(u - (1 - m) * 130 * Z, v + Math.sin(q.now * 0.5 + i * 2) * 14 * Z), r = mix(80, 175, (i * 0.733) % 1) * Z * (0.55 + 0.45 * d);
        g.globalAlpha = 0.92 * m;
        g.drawImage(dot(['#222b45', '#4a5a80', '#7486ad', '#30395a'][i % 4], 1), p.x - r, p.y - r, r * 2, r * 2);
        const lit = Math.max(0, Math.sin(q.now * 2.1 + i * 1.9) - 0.86) * 6;
        if (lit > 0) glow(g, p.x, p.y, r * 0.8, q.c[i % 3], lit * m);
      }
      g.globalAlpha = 1;
      every('rain', 130 * m, q.dt, () => { const p = q.at(rand(0, 260) * Z, rand(-480, 480) * Z); emit({ under: 1, kind: 'spark', x: p.x, y: p.y, vx: -70, vy: 900 * Z, life: 0.3, size: 1.8 * Z, a: 0.7, c: q.c[1] }); });
    },
    over(g, q) {
      const Z = q.Z, f = q.f, from = q.at(70 * Z), to = q.in ? q.L : f;
      if (q.hold) { if (Math.sin(q.now * 5) > 0.86) this.bolt(g, from, { x: f.x + rand(-70, 70) * Z, y: f.y + rand(-70, 70) * Z }, q, 0.8, 0.8 * q.h); return; }
      const t = (q.k - 0.4) * this.time + q.rest, on = t > 0 && t < 0.34 ? 1 - part(t, 0.14, 0.34) : 0;
      if (on > 0) {
        if (!q.once) { q.first(); burst(q, to, 80, 1000, { kind: 'spark', size: 2.4 * Z, ay: 500 }); }
        const l = this.bolt(g, from, to, q, 2.5, on);
        for (const i of [9, 17, 24]) if (l[i]) this.bolt(g, l[i], { x: l[i].x + rand(-190, 190) * Z, y: l[i].y + rand(-150, 190) * Z }, q, 0.95, on * 0.85);
        glow(g, to.x, to.y, 430 * Z, q.c[1], 0.95 * on);
        g.fillStyle = rgba(q.c[1], 0.17 * on); // one soft flash, never a flicker
        g.fillRect(0, 0, q.w0, q.h0);
      }
      const crawl = q.in ? 1 - part(t, 0.3, 0.95) : part(q.k, 0.05, 0.4) * (1 - part(q.k, 0.6, 0.7)); // sparks running over it
      if (crawl > 0.02 && (t > 0 || !q.in)) for (let i = 0; i < 3; i++) { const a = rand(TAU), b = a + rand(0.7, 1.9), r = 76 * Z; this.bolt(g, { x: f.x + Math.cos(a) * r, y: f.y + Math.sin(a) * r }, { x: f.x + Math.cos(b) * r, y: f.y + Math.sin(b) * r }, q, 0.45, crawl); }
    },
  },

  // Water swells out of the edge around the file, pinches off, drifts in wobbling and bursts. Leaving, a drop takes it back.
  bubble: {
    colours: ['#1f8fff', '#7fe3ff', '#d6f7ff'], time: 1.15, rest: 0.55, warm: () => water(),
    drop(q) {
      const Z = q.Z, breath = Math.sin(q.now * 2.3) * 4 * Z;
      if (q.hold) { const e = mix(-130, 34, q.h) * Z + breath; return { ...q.at(e), e, r: 104 * Z, lev: 74 * Z * q.h, a: q.h, sx: 1 }; }
      if (q.in) {
        const k = 1 - (1 - q.k) ** 2.4, from = q.at((q.was ? 34 : -130) * Z), p = between(from, q.L, k), burst0 = part(q.rest, 0, 0.09);
        const e = (p.x - q.P.x) * q.D.x + (p.y - q.P.y) * q.D.y, speed = (1 - q.k) ** 1.4 * Math.sin(Math.min(1, q.k * 5) * Math.PI / 2);
        return { x: p.x + Math.sin(q.k * 7) * 9 * Z * q.S.x * (1 - q.k), y: p.y + Math.sin(q.k * 7) * 9 * Z * q.S.y * (1 - q.k), e, r: (104 + 16 * burst0) * Z, lev: 74 * Z * (1 - smooth(part(q.k, 0.12, 0.5))), a: 1 - burst0, sx: 1 + 0.2 * speed + 0.05 * Math.sin(q.now * 13) * (1 - q.k) };
      }
      const g0 = q.was ? 1 : back(part(q.k, 0, 0.3)), go = in3(part(q.k, 0.3, 0.85)), e = ((q.was ? 34 : 66) - 270 * go) * Z;
      return { ...q.at(e), e, r: 104 * Z * clamp(g0, 0, 1.2), lev: 74 * Z * (q.was ? 1 - smooth(part(q.k, 0.6, 1)) : Math.sin(part(q.k, 0.35, 1) * Math.PI)), a: 1, sx: 1 + 0.16 * go };
    },
    file(q) {
      const b = this.drop(q), sway = Math.sin(q.now * 2.6) * 0.06;
      if (q.hold) return { ...held(q), s: 0.84 };
      if (q.in) { const k = back(part(q.rest, 0, 0.3)); return { ...(q.rest > 0 ? q.L : { x: b.x, y: b.y }), r: sway * (1 - part(q.rest, 0, 0.2)), s: mix(0.84, 1, k), a: 1, sx: 1 + (b.sx - 1) * 0.4, sy: 1 / (1 + (b.sx - 1) * 0.4), way: Math.atan2(q.D.y, q.D.x) }; }
      return { x: b.x, y: b.y, r: sway, s: q.was ? 0.84 : mix(0.95, 0.84, part(q.k, 0, 0.3)), a: 1 };
    },
    under(g, q) {
      const b = this.drop(q);
      glow(g, b.x, b.y + 16 * q.Z, 170 * q.Z, q.c[0], 0.22 * b.a);
      if (!q.hold && q.in ? q.rest < 0.1 : q.k < 0.8) every('rise', 9, q.dt, () => { const a = rand(TAU), d = rand(20, 80) * q.Z; emit({ kind: 'light', x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, vy: -40 * q.Z, life: 0.6, size: rand(1.5, 4) * q.Z, c: q.c[2], a: 0.7 }); });
    },
    over(g, q) {
      const b = this.drop(q), Z = q.Z, spray = (p, n, v, way, wide) => { for (let i = 0; i < n * much; i++) { const a = way + rand(-wide, wide), s = rand(0.35, 1) * v * Z; emit({ kind: 'drop', x: p.x + Math.cos(a) * 60 * Z * (wide > 3 ? 1.6 : 0.3), y: p.y + Math.sin(a) * 60 * Z * (wide > 3 ? 1.6 : 0.3), vx: Math.cos(a) * s, vy: Math.sin(a) * s, ay: 900 * Z, slow: 1.1, life: rand(0.35, 0.7), size: rand(1.6, 5.5) * Z, c: q.c[0] }); } };
      drawWater(g, q, b);
      if (!q.hold && !q.once && (q.in ? q.rest > 0.02 : q.k > 0.72)) { q.first(); if (q.in) spray(q.L, 34, 420, -1.57, 3.1416); else spray(q.at(4 * Z), 26, 430, Math.atan2(q.D.y, q.D.x), 0.9); }
    },
  },
};
