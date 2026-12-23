// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// Screens and edges: where the pointer leaves one computer's desktop and where it comes in on the next one,
// and the route the cat takes through the computers it has learned.
'use strict';

const SIDES = ['left', 'right', 'top', 'bottom'];
const OUT = { left: [-2, 0], right: [2, 0], top: [0, -2], bottom: [0, 2] };

function validRect(r) {
  return r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;
}

function contains(r, p) {
  return p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// The screen a point is on, or the closest one.
function nearestScreen(screens, p) {
  const list = (screens || []).filter(validRect);
  if (!list.length || !p) return null;
  const inside = list.find((r) => contains(r, p));
  if (inside) return inside;
  let best = null;
  let bestD = Infinity;
  for (const r of list) {
    const dx = p.x - clamp(p.x, r.x, r.x + r.w - 1);
    const dy = p.y - clamp(p.y, r.y, r.y + r.h - 1);
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

// Whether a point on a screen's side is on the desktop's outside edge (no other screen of this computer beyond it).
function isOuter(screens, side, q) {
  const [ox, oy] = OUT[side];
  return !(screens || []).filter(validRect).some((r) => contains(r, { x: q.x + ox, y: q.y + oy }));
}

// The closest point on the desktop's outside edge: {x, y, side, dist}.
function snap(screens, p) {
  const r = nearestScreen(screens, p);
  if (!r) return null;
  const px = clamp(p.x, r.x, r.x + r.w - 1);
  const py = clamp(p.y, r.y, r.y + r.h - 1);
  const off = Math.hypot(p.x - px, p.y - py);
  const cands = [
    { side: 'left', x: r.x, y: py, d: px - r.x },
    { side: 'right', x: r.x + r.w - 1, y: py, d: r.x + r.w - 1 - px },
    { side: 'top', x: px, y: r.y, d: py - r.y },
    { side: 'bottom', x: px, y: r.y + r.h - 1, d: r.y + r.h - 1 - py },
  ];
  const outer = cands.filter((c) => isOuter(screens, c.side, c));
  const pick = (outer.length ? outer : cands).reduce((a, b) => (b.d < a.d ? b : a));
  return { x: Math.round(pick.x), y: Math.round(pick.y), side: pick.side, dist: pick.d + off };
}

// Where the cat's centre stands to touch that edge from inside.
function inset(screens, e, size) {
  const r = nearestScreen(screens, e);
  if (!r) return { x: e.x, y: e.y };
  const h = Math.ceil(size / 2) + 1;
  let x = clamp(e.x, r.x + h, r.x + r.w - h);
  let y = clamp(e.y, r.y + h, r.y + r.h - h);
  if (e.side === 'left') x = r.x + h;
  if (e.side === 'right') x = r.x + r.w - h;
  if (e.side === 'top') y = r.y + h;
  if (e.side === 'bottom') y = r.y + r.h - h;
  return { x: Math.round(x), y: Math.round(y) };
}

// The next computer on the way from `from` to `to`, through learned links between computers in `ok`.
function route(links, from, to, ok) {
  if (from === to) return null;
  const next = new Map();
  for (const k of Object.keys(links || {})) {
    const l = links[k];
    if (!l || !ok.has(l.from) || !ok.has(l.to)) continue;
    if (!next.has(l.from)) next.set(l.from, []);
    next.get(l.from).push(l.to);
  }
  const first = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const at = queue.shift();
    for (const n of next.get(at) || []) {
      if (first.has(n)) continue;
      first.set(n, at === from ? n : first.get(at));
      if (n === to) return first.get(n);
      queue.push(n);
    }
  }
  return null;
}

function validEdge(e) {
  return !!e && typeof e === 'object' && Number.isFinite(e.x) && Number.isFinite(e.y) && SIDES.includes(e.side);
}

module.exports = { SIDES, contains, nearestScreen, isOuter, snap, inset, route, validEdge, validRect };
