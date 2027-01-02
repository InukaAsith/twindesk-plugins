// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Its small drawings (ui/face.js, ui/icons.js) are SVG. Here they become what a window draws that has no page: win.draw().
//   const t = tree(svg); items(t, css) → [{path, fill…}, {in, at}]   css(class, tag) → {fill, stroke, 'stroke-width'…}, over what the tag says
'use strict';

// Only what those drawings are made of: tags with "attributes", nothing else.
function tree(text) {
  const root = { tag: 'g', a: {}, in: [] }, up = [root];
  for (const [, end, tag, attrs, alone] of text.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (end) { if (up.length > 1) up.pop(); continue; }
    const n = { tag, a: Object.fromEntries([...attrs.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])), in: [] };
    up[up.length - 1].in.push(n);
    if (!alone) up.push(n);
  }
  return root;
}
const nums = (s) => (String(s || '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) || []).map(Number);
const times = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const spin = (d) => { const a = d * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
// transform="translate(1 2) rotate(3)…" → a matrix, null: none
function matrix(s) {
  let m = null;
  for (const [, what, args] of String(s || '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = nums(args), one = what === 'translate' ? [1, 0, 0, 1, n[0] || 0, n[1] || 0] : what === 'scale' ? [n[0], 0, 0, n.length > 1 ? n[1] : n[0], 0, 0] : what === 'rotate' ? spin(n[0]) : null;
    if (one) m = m ? times(m, one) : one;
  }
  return m;
}
// 'M0 1C…' of only big M, C and Z, as the body's outline is: {x, y, w, h} and the same path in that box as 0 to 1, for a gradient that goes by the box.
function boxed(d) {
  const n = nums(d), at = (a, b, c, e, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * e; };
  let x = Math.min(n[0]), y = n[1], X = x, Y = y;
  for (let i = 0; i + 7 < n.length; i += 6) for (let t = 0; t <= 1; t += 0.125) { const px = at(n[i], n[i + 2], n[i + 4], n[i + 6], t), py = at(n[i + 1], n[i + 3], n[i + 5], n[i + 7], t); x = Math.min(x, px); X = Math.max(X, px); y = Math.min(y, py); Y = Math.max(Y, py); }
  const w = X - x || 1, h = Y - y || 1, u = n.map((v, i) => Math.round((i % 2 ? (v - y) / h : (v - x) / w) * 1e4) / 1e4);
  let path = `M${u[0]} ${u[1]}`;
  for (let i = 2; i + 5 < u.length; i += 6) path += `C${u.slice(i, i + 6).join(' ')}`;
  return { x, y, w, h, path: `${path}Z` };
}

const STYLE = ['fill', 'stroke', 'stroke-width', 'stroke-linecap'];
const shape = (n) => {
  const { a } = n, v = (k) => Number(a[k]) || 0;
  if (n.tag === 'path') return a.d ? { path: a.d } : null;
  if (n.tag === 'circle') return { circle: [v('cx'), v('cy'), v('r')] };
  if (n.tag === 'ellipse') return { circle: [v('cx'), v('cy'), v('rx'), v('ry')] };
  return n.tag === 'rect' ? { box: [v('x'), v('y'), v('width'), v('height')], round: v('rx') } : null;
};
// of: what is inherited. A fill that is {round: …} goes by the shape's own box.
function item(n, css, of) {
  const seen = n.a.opacity === undefined ? 1 : Number(n.a.opacity);
  if (!(seen > 0) || n.tag === 'defs') return null;
  const st = { ...of };
  for (const k of STYLE) if (n.a[k] !== undefined) st[k] = /^#\w{3,4}$/.test(n.a[k]) ? n.a[k].replace(/\w/g, '$&$&') : n.a[k];
  Object.assign(st, css(n.a.class || '', n));
  const at = matrix(n.a.transform), more = { ...(at && { at }), ...(seen < 1 && { seen }) };
  if (n.in.length) { const l = n.in.map((x) => item(x, css, st)).filter(Boolean); return l.length ? { in: l, ...more } : null; }
  const s = shape(n);
  if (!s) return null;
  const fill = st.fill === 'none' ? undefined : st.fill, stroke = st.stroke === 'none' ? undefined : st.stroke;
  if (!fill && !stroke) return null;
  const line = stroke && { stroke, width: Number(st['stroke-width'] === undefined ? 1 : st['stroke-width']), ...(st['stroke-linecap'] !== 'round' && { ends: 'flat' }) };
  if (fill && fill.round && s.path) { const b = boxed(s.path); return { in: [{ path: b.path, fill, at: [b.w, 0, 0, b.h, b.x, b.y] }], ...more }; }
  return { ...s, ...(fill && { fill }), ...line, ...more };
}
const items = (t, css, of = {}) => t.in.map((n) => item(n, css, { fill: '#000000', ...of })).filter(Boolean);

module.exports = { tree, items, matrix };
