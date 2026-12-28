// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// One flick after another: TwinDesk's messages in (docs/flick.md there), the picked scene drawn, close() when it's over.
// Nothing runs between two, and a file carried around with the scene over is only drawn when the pointer moves.
'use strict';

const canvas = document.getElementById('c'), g = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPEED = { quick: 1.6, normal: 1.1, slow: 0.8 }, SIZE = { small: 1, normal: 1.38, large: 1.8 }, MUCH = { less: 0.45, normal: 1, more: 1.6 };

let s = null, asked = 0, before = '';
const go = () => { if (!asked) asked = requestAnimationFrame(frame); };

function begin(m) {
  const d = m.data || {}, names = Object.keys(SCENES);
  let name = d.style;
  if (!SCENES[name]) { const l = names.filter((n) => n !== before); name = pick(l); } // Surprise me: not the same twice
  before = name;
  const scene = SCENES[name], c = d.colour === 'own' || !/^#[0-9a-f]{6}$/i.test(d.colour || '') ? scene.colours : [d.colour, blend(d.colour, '#ffffff', 0.55), blend(d.colour, '#5a2bd8', 0.35)];
  much = MUCH[d.much] || 1;
  bits = [];
  owed = {};
  setFiles(m.files || [], m.count);
  for (const n of scene.needs || []) sheet(n);
  canvas.width = m.width;
  canvas.height = m.height;
  s = { m: { ...m }, scene, name, c, speed: SPEED[d.speed] || 1, Z: (SIZE[d.size] || 1) * clamp(Math.min(m.width, m.height) / 1080, 0.6, 1.5), phase: m.do, t: 0, h: 0, was: m.do === 'hold', now: 0, last: 0, once: false, end: 0,
    hx: m.x, hy: m.y, x: m.x, y: m.y, L: null, fx: null, gone: 0, wait: 0, near: 0 };
  go();
}

function frame(ms) {
  asked = 0;
  if (!s) return;
  if (s.wait++ < 12 && (s.scene.needs || []).some((n) => !sheet(n))) return go(); // its pictures, a moment
  if (!s.ready) { // everything it will draw, once, too faint to see: none of it is made or loaded in the middle of a flight
    s.ready = true;
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const n of s.scene.needs || []) show(g, n, '', 1, 1, 0, 8, 0.005);
    for (const [n, i] of s.scene.tints || []) show(g, n, s.c[i], 1, 1, 0, 8, 0.005, true);
    if (s.scene.warm) s.scene.warm();
  }
  const now = ms / 1000, dt = s.last ? Math.min(0.05, now - s.last) * s.speed : 0;
  s.last = now;
  s.now += dt;
  s.t += dt;
  // Still held in the hand: the file is with the pointer at once, and the scene plays by the edge, out of the way, and quicker.
  const m = s.m, scene = s.scene, hold = s.phase === 'hold', off = s.phase === 'off';
  s.x += (s.hx - s.x) * (1 - Math.exp(-18 * dt));
  s.y += (s.hy - s.y) * (1 - Math.exp(-18 * dt));
  s.h = off ? Math.max(0, s.h - dt * 5) : Math.min(1, s.h + dt * 3.2);
  const D = { x: m.dx, y: m.dy }, S = { x: -m.dy, y: m.dx }, Z = s.Z, P = { x: s.x, y: s.y };
  // Whole along the edge near a corner, however big the scene is.
  if (D.x) P.y = clamp(P.y, Math.min(150 * Z, m.height / 2), Math.max(m.height - 130 * Z, m.height / 2)); else P.x = clamp(P.x, Math.min(130 * Z, m.width / 2), Math.max(m.width - 130 * Z, m.width / 2));
  const at = (u, v = 0) => ({ x: P.x + D.x * u + S.x * v, y: P.y + D.y * u + S.y * v }), coming = !m.leaving;
  const carried = coming && m.drag, up = carried && s.fx ? 62 * Z : 0, goal = coming ? (carried && s.fx ? { x: s.fx.x, y: s.fx.y - up } : m.land) : at(-420 * Z);
  if (!s.L || !carried) s.L = { ...goal };
  else { const k = 1 - Math.exp(-(s.end ? 40 : 16) * dt); s.L.x += (goal.x - s.L.x) * k; s.L.y += (goal.y - s.L.y) * k; }
  if (carried && s.phase !== 'hold') s.near = Math.min(1, s.near + dt / 0.2);
  const flown = hold || off ? 0 : s.t * (carried ? 1.25 : 1), short = carried ? Math.min(scene.rest, 0.6) : scene.rest;
  const q = { at, D, S, P, in: coming, carried, L: carried && !hold ? at(190 * Z) : s.L, hold: hold || off, was: s.was, h: smooth(s.h), k: clamp(flown / scene.time), rest: Math.max(0, flown - scene.time), t: s.t, now: s.now, dt, Z, c: s.c, w0: m.width, h0: m.height, once: s.once, first: () => { s.once = q.once = true; } };

  // The end: after it has lain there a moment; carried, once it's dropped.
  const after = q.rest - short;
  if (s.phase === 'drop' && !s.end) s.end = s.now;
  s.gone = carried ? (s.end ? part(s.now - s.end, 0.02, 0.3) : 0) : hold || off ? 0 : part(after, -0.3, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (calm) { q.f = { ...(hold || off ? held({ ...q, Z }) : q.L), r: 0, s: 1, a: hold || off ? s.h : Math.min(1, flown * 5) }; q.f.a *= 1 - s.gone; drawFiles(g, q.f, Z); }
  else {
    q.f = scene.file(q);
    if (carried && !hold) { const k = smooth(s.near); q.f = { ...q.f, x: mix(q.f.x, s.L.x, k), y: mix(q.f.y, s.L.y, k), r: (q.f.r || 0) * (1 - k), s: mix(q.f.s, 0.56, k), a: mix(q.f.a, 0.92, k), sx: 0 }; } // small, so that what's under it can be seen
    if (s.gone) { q.f.s *= 1 - 0.3 * s.gone; q.f.a *= 1 - s.gone; }
    moveBits(dt);
    g.globalAlpha = 1;
    backdrop(g, q, s.name, short);
    if (q.rest < short + 0.2) scene.under(g, q);
    if (FRONT.includes(s.name)) gate(g, q, s.name, scene.time);
    drawBits(g, true);
    drawFiles(g, q.f, Z);
    if (q.rest < short + 0.2) scene.over(g, q);
    drawBits(g, false);
  }
  const done = off ? s.h <= 0 : carried ? s.end && s.gone >= 1 : !hold && after >= 0;
  if (done && (bits.length === 0 || calm || s.late > 24)) return finish();
  if (done) s.late = (s.late || 0) + 1; // the last sparks
  if (carried && !s.end && s.phase === 'go' && q.rest > short + 0.25 && !bits.length && Math.hypot(goal.x - s.L.x, goal.y - s.L.y) < 0.4) { s.idle = true; s.last = 0; return; }
  go();
}

function finish() {
  s = null;
  bits = [];
  files = [];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  TwinDesk.close();
}

TwinDesk.onMessage((m) => {
  if (!m) return;
  if (m.do === 'hold') return begin(m);
  if (m.do === 'go') { if (!s || s.phase !== 'hold') return begin(m); Object.assign(s.m, { land: m.land, drag: m.drag }); s.phase = 'go'; s.t = 0; s.hx = m.x; s.hy = m.y; return go(); }
  if (!s) return;
  if (m.do === 'at') { s.hx = m.x; s.hy = m.y; }
  if (m.do === 'pics') setFiles(m.files, fileCount);
  if (m.do === 'follow') s.fx = { x: m.x, y: m.y };
  if ((m.do === 'off' || m.do === 'drop') && s.phase !== m.do) { s.phase = m.do; if (m.do === 'off') s.t = 0; }
  if (s.idle) s.idle = false;
  go();
});
