// Shared canvas. GPL-3.0, see LICENSE.
// How an element looks, where it is and whether the pointer is on it. Adapted from Excalidraw's sources (packages/element: shape.ts,
// bounds.ts, renderElement.ts, utils.ts; packages/common: colors.ts), MIT License, Copyright (c) 2020 Excalidraw: the same options, corners,
// arrowheads and strokes, so a board looks the same there. Elements are never changed in place: a changed one is a new object.
'use strict';

const Draw = (() => {
  const rough = new Rough.RoughGenerator();
  const LINES = ['line', 'arrow', 'freedraw'];
  const FONTS = { 2: 'Helvetica, Arial, sans-serif', 3: 'Cascadia Code, Consolas, Menlo, monospace', 5: 'Excalifont, "Segoe Print", "Comic Sans MS", cursive' };
  const fontOf = (e) => `${e.fontSize}px ${e.fontFamily === 1 ? FONTS[5] : e.fontFamily === 8 ? FONTS[3] : FONTS[e.fontFamily] || FONTS[2]}`;

  // ---- colours: in the dark they turn as Excalidraw's do, "invert(93%) hue-rotate(180deg)" ----
  const darks = new Map();
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function colour(c, dark) {
    if (!dark || c === 'transparent') return c;
    if (darks.has(c)) return darks.get(c);
    let h = c.slice(1);
    if (h.length < 6) h = [...h].map((x) => x + x).join('');
    const [r, g, b] = [0, 2, 4].map((i) => { const v = parseInt(h.slice(i, i + 2), 16); return v * 0.07 + (255 - v) * 0.93; });
    const out = [[-0.574, 1.43, 0.144], [0.426, 0.43, 0.144], [0.426, 1.43, -0.856]].map((m) => clamp(Math.round(m[0] * r + m[1] * g + m[2] * b), 0, 255).toString(16).padStart(2, '0'));
    const to = `#${out.join('')}${h.slice(6, 8)}`;
    if (darks.size > 300) darks.clear();
    darks.set(c, to);
    return to;
  }

  // ---- shapes ----
  const loop = (p) => p.length >= 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) <= 8;
  function corner(x, e) {
    if (!e.roundness) return 0;
    if (e.roundness.type !== 3) return x * 0.25;
    return x <= 32 / 0.25 ? x * 0.25 : 32;
  }
  function roughness(e) {
    const w = Math.abs(e.width), h = Math.abs(e.height), max = Math.max(w, h), min = Math.min(w, h);
    if ((min >= 20 && max >= 50) || (min >= 15 && e.roundness && ['rectangle', 'diamond', 'line'].includes(e.type)) || (['line', 'arrow'].includes(e.type) && max >= 50)) return e.roughness;
    return Math.min(e.roughness / (max < 10 ? 3 : 2), 2.5);
  }
  function options(e, dark, continuous) {
    const w = e.strokeWidth, o = {
      seed: e.seed, strokeLineDash: e.strokeStyle === 'dashed' ? [8, 8 + w] : e.strokeStyle === 'dotted' ? [1.5, 6 + w] : undefined,
      disableMultiStroke: e.strokeStyle !== 'solid', strokeWidth: e.strokeStyle !== 'solid' ? w + 0.5 : w, fillWeight: w / 2, hachureGap: w * 4,
      roughness: roughness(e), stroke: colour(e.strokeColor, dark), preserveVertices: continuous || e.roughness < 2,
    };
    if (['rectangle', 'diamond', 'ellipse'].includes(e.type) || (['line', 'freedraw'].includes(e.type) && loop(e.points))) {
      o.fillStyle = e.fillStyle;
      o.fill = e.backgroundColor === 'transparent' ? undefined : colour(e.backgroundColor, dark);
      if (e.type === 'ellipse') o.curveFitting = 1;
    }
    return o;
  }
  const turn = ([x, y], [cx, cy], a) => { const c = Math.cos(a), s = Math.sin(a); return [(x - cx) * c - (y - cy) * s + cx, (x - cx) * s + (y - cy) * c + cy]; };

  // An arrow's head at one of its ends: from the curve that was drawn, so it points the way the line comes in.
  function head(e, shape, at, type) {
    const all = shape.sets.find((s) => s.type === 'path').ops, second = all.findIndex((op, i) => i > 0 && op.op === 'move' && e.points.length > 2 && e.roundness);
    const ops = second > 0 ? all.slice(0, second) : all, i = at === 'start' ? 1 : ops.length - 1, d = ops[i] && ops[i].data;
    if (!d || d.length !== 6) return null;
    const prev = ops[i - 1].data, p0 = prev.length === 6 ? [prev[4], prev[5]] : prev, p1 = [d[0], d[1]], p2 = [d[2], d[3]], p3 = [d[4], d[5]];
    const on = (t, k) => (1 - t) ** 3 * p3[k] + 3 * t * (1 - t) ** 2 * p2[k] + 3 * t * t * (1 - t) * p1[k] + p0[k] * t ** 3;
    const [x2, y2] = at === 'start' ? p0 : p3, x1 = on(0.3, 0), y1 = on(0.3, 1), far = Math.hypot(x2 - x1, y2 - y1);
    if (!far) return null;
    const nx = (x2 - x1) / far, ny = (y2 - y1) / far, l = e.points, [a, b] = at === 'end' ? [l[l.length - 1], l[l.length - 2]] : [l[0], l[1]];
    const full = type === 'arrow' ? 25 : 15, size = Math.min(full, Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.5), xs = x2 - nx * size, ys = y2 - ny * size;
    if (type.startsWith('circle')) return { circle: [x2, y2, Math.max(2, size + e.strokeWidth - 2)] };
    const angle = (type === 'bar' ? 90 : type === 'arrow' ? 20 + 10 * clamp((25 - size) / 15, 0, 1) : 25) * Math.PI / 180;
    return { tip: [x2, y2], sides: [turn([xs, ys], [x2, y2], -angle), turn([xs, ys], [x2, y2], angle)] };
  }
  // The outline of a small head is filled along itself: rough's own solid fill strays from it.
  function filled(d, fill) {
    const ops = d.sets.flatMap((s) => s.ops).map((op, i) => (i && op.op === 'move' ? { ...op, op: 'lineTo' } : op));
    return { ...d, options: { ...d.options, fill }, sets: [{ type: 'fillPath', ops }, ...d.sets] };
  }
  function heads(e, line, dark, paper) {
    const out = [], o = options(e, dark), plain = { ...o, roughness: Math.min(1, o.roughness || 0) };
    if (e.strokeStyle === 'dotted') plain.strokeLineDash = [1.5, 4 + e.strokeWidth]; else delete plain.strokeLineDash;
    for (const [at, type] of [['start', e.startArrowhead], ['end', e.endArrowhead]]) {
      const h = type && e.points.length > 1 && head(e, line, at, type);
      if (!h) continue;
      const fill = type.endsWith('_outline') ? paper : o.stroke, small = { ...o, disableMultiStroke: true, preserveVertices: true, strokeLineDash: undefined };
      if (h.circle) out.push(filled(rough.circle(...h.circle, { ...small, roughness: Math.min(0.5, o.roughness) }), fill));
      else if (type.startsWith('triangle')) out.push(filled(rough.polygon([h.tip, ...h.sides], { ...small, roughness: Math.min(1, o.roughness) }), fill));
      else for (const s of h.sides) out.push(rough.line(s[0], s[1], h.tip[0], h.tip[1], plain));
    }
    return out;
  }

  const even = (e) => !!e.strokeOptions && e.strokeOptions.variability === 'constant'; // the marker: as wide everywhere
  // A freehand stroke's outline, as an SVG path.
  function stroke(e) {
    const p = Freehand.getStroke(e.simulatePressure ? e.points : e.points.map(([x, y], i) => [x, y, e.pressures[i]]), {
      simulatePressure: e.simulatePressure, size: e.strokeWidth * (even(e) ? 2.8 : 4.25), thinning: even(e) ? 0 : 0.6, smoothing: 0.5, streamline: 0.5, easing: (t) => Math.sin((t * Math.PI) / 2), last: true });
    if (!p.length) return '';
    const n = (v) => Math.round(v * 100) / 100, mid = (a, b) => `${n((a[0] + b[0]) / 2)} ${n((a[1] + b[1]) / 2)}`;
    return `M ${n(p[0][0])} ${n(p[0][1])} Q ${p.map((a, i) => `${n(a[0])} ${n(a[1])} ${mid(a, p[(i + 1) % p.length])}`).join(' ')} Z`;
  }

  // → [{d, fill} | {d, line, width, dash}], in the element's own coordinates. Kept for each element object.
  const kept = new WeakMap();
  function paths(e, dark, paper) {
    const had = kept.get(e);
    if (had && had.dark === dark && had.paper === paper) return had.list;
    const w = e.width, h = e.height;
    let shapes = [], ink = '';
    if (e.type === 'rectangle') {
      const r = corner(Math.min(Math.abs(w), Math.abs(h)), e);
      shapes = [r ? rough.path(`M ${r} 0 L ${w - r} 0 Q ${w} 0, ${w} ${r} L ${w} ${h - r} Q ${w} ${h}, ${w - r} ${h} L ${r} ${h} Q 0 ${h}, 0 ${h - r} L 0 ${r} Q 0 0, ${r} 0`, options(e, dark, true)) : rough.rectangle(0, 0, w, h, options(e, dark))];
    } else if (e.type === 'diamond') {
      const [tx, ty, rx, ry, bx, by, lx, ly] = [Math.floor(w / 2) + 1, 0, w, Math.floor(h / 2) + 1, Math.floor(w / 2) + 1, h, 0, Math.floor(h / 2) + 1];
      if (e.roundness) {
        const v = corner(Math.abs(tx - lx), e), u = corner(Math.abs(ry - ty), e);
        shapes = [rough.path(`M ${tx + v} ${ty + u} L ${rx - v} ${ry - u} C ${rx} ${ry}, ${rx} ${ry}, ${rx - v} ${ry + u} L ${bx + v} ${by - u} C ${bx} ${by}, ${bx} ${by}, ${bx - v} ${by - u} L ${lx + v} ${ly + u} C ${lx} ${ly}, ${lx} ${ly}, ${lx + v} ${ly - u} L ${tx - v} ${ty + u} C ${tx} ${ty}, ${tx} ${ty}, ${tx + v} ${ty + u}`, options(e, dark, true))];
      } else shapes = [rough.polygon([[tx, ty], [rx, ry], [bx, by], [lx, ly]], options(e, dark))];
    } else if (e.type === 'ellipse') shapes = [rough.ellipse(w / 2, h / 2, w, h, options(e, dark))];
    else if (e.type === 'line' || e.type === 'arrow') {
      const o = options(e, dark), p = e.points.length > 1 ? e.points : [[0, 0], [0.1, 0.1]];
      const line = e.roundness && p.length > 2 ? rough.curve(p, o) : o.fill ? rough.polygon(p, o) : rough.linearPath(p, o);
      shapes = [line, ...(e.type === 'arrow' ? heads(e, line, dark, paper) : [])];
    } else if (e.type === 'freedraw') {
      if (loop(e.points) && e.backgroundColor !== 'transparent') shapes = [rough.curve(Paths.simplify(e.points, 0.75), { ...options(e, dark), stroke: 'none' })];
      ink = stroke(e);
    }
    const list = shapes.flatMap((s) => s.sets.map((set) => {
      const d = rough.opsToPath(set, 2);
      if (set.type === 'fillPath') return { d, fill: s.options.fill };
      if (set.type === 'fillSketch') return { d, line: s.options.fill, width: s.options.fillWeight < 0 ? s.options.strokeWidth / 2 : s.options.fillWeight };
      return { d, line: s.options.stroke, width: s.options.strokeWidth, dash: s.options.strokeLineDash };
    }));
    if (ink) list.push({ d: ink, fill: colour(e.strokeColor, dark) });
    kept.set(e, { dark, paper, list });
    return list;
  }

  // ---- where it is ----
  // [x1, y1, x2, y2], not turned
  function box(e) {
    if (LINES.includes(e.type)) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of e.points) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
      return [e.x + a, e.y + b, e.x + c, e.y + d];
    }
    return [Math.min(e.x, e.x + e.width), Math.min(e.y, e.y + e.height), Math.max(e.x, e.x + e.width), Math.max(e.y, e.y + e.height)];
  }
  const centre = (e) => { const [a, b, c, d] = box(e); return [(a + c) / 2, (b + d) / 2]; };
  const corners = (e) => { const [a, b, c, d] = box(e), m = centre(e); return [[a, b], [c, b], [c, d], [a, d]].map((p) => (e.angle ? turn(p, m, e.angle) : p)); };
  const around = (list) => { const p = list.flatMap(corners); return p.length ? [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] : null; };
  // What it draws beside its own box: strokes, roughness, arrowheads.
  const spill = (e) => (e.type === 'freedraw' ? e.strokeWidth * 4.25 + 3 : e.strokeWidth + 6 + e.roughness * 4 + (e.type === 'arrow' ? 14 : 0));

  const near = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l, 0, 1) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  // Is the pointer on it? tol: how far beside it still counts. whole: also inside a shape that isn't filled.
  function hit(e, x, y, tol, whole) {
    const m = centre(e), [px, py] = e.angle ? turn([x, y], m, -e.angle) : [x, y], [a, b, c, d] = box(e), t = tol + e.strokeWidth / 2;
    if (LINES.includes(e.type)) {
      const w = e.type === 'freedraw' ? tol + e.strokeWidth * 1.6 : t;
      if (px < a - w - 20 || px > c + w + 20 || py < b - w - 20 || py > d + w + 20) return false;
      const p = [px - e.x, py - e.y], l = e.roundness && e.type !== 'freedraw' && e.points.length > 2 ? Paths.pointsOnBezierCurves(Paths.curveToBezier(e.points), 1) : e.points;
      if (l.length === 1) return Math.hypot(p[0] - l[0][0], p[1] - l[0][1]) <= w;
      for (let i = 1; i < l.length; i++) if (near(p, l[i - 1], l[i]) <= w) return true;
      if (e.type === 'arrow' || !loop(e.points) || !(whole || e.backgroundColor !== 'transparent')) return false;
      let inside = false;
      for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < ((l[j][0] - l[i][0]) * (p[1] - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) inside = !inside;
      return inside;
    }
    if (px < a - t || px > c + t || py < b - t || py > d + t) return false;
    if (e.type === 'image' || e.type === 'text') return true;
    const fill = whole || e.backgroundColor !== 'transparent', rx = (c - a) / 2 || 1, ry = (d - b) / 2 || 1, ux = Math.abs(px - m[0]), uy = Math.abs(py - m[1]);
    if (e.type === 'rectangle') return fill || ux > rx - t || uy > ry - t;
    if (e.type === 'ellipse') { const out = (ux / (rx + t)) ** 2 + (uy / (ry + t)) ** 2 <= 1; return out && (fill || rx <= t || ry <= t || (ux / (rx - t)) ** 2 + (uy / (ry - t)) ** 2 >= 1); }
    const far = near([ux, uy], [rx, 0], [0, ry]); // a diamond's side
    return far <= t || (fill && ux / rx + uy / ry <= 1);
  }

  // ---- text ----
  const probe = document.createElement('canvas').getContext('2d');
  const linesOf = (text) => String(text).replace(/\r\n?/g, '\n').split('\n');
  function measure(e) {
    probe.font = fontOf(e);
    const l = linesOf(e.text);
    return { width: Math.max(8, ...l.map((x) => probe.measureText(x).width)), height: l.length * e.fontSize * e.lineHeight };
  }

  // ---- on a canvas whose units are the board's ----
  const inks = new WeakMap(); // a path's Path2D
  function element(c, e, { dark, paper, image }) {
    const m = centre(e);
    c.save();
    c.globalAlpha *= e.opacity / 100;
    if (e.angle) { c.translate(m[0], m[1]); c.rotate(e.angle); c.translate(-m[0], -m[1]); }
    c.translate(e.x, e.y);
    if (e.type === 'text') {
      c.font = fontOf(e); c.fillStyle = colour(e.strokeColor, dark); c.textAlign = e.textAlign; c.textBaseline = 'alphabetic';
      const lh = e.fontSize * e.lineHeight, x = e.textAlign === 'center' ? e.width / 2 : e.textAlign === 'right' ? e.width : 0;
      linesOf(e.text).forEach((t, i) => c.fillText(t, x, i * lh + lh / 2 + e.fontSize * 0.34));
    } else if (e.type === 'image') {
      const img = image && image(e.fileId);
      if (img) {
        const [sx, sy] = e.scale || [1, 1];
        c.save();
        if (e.roundness) { c.beginPath(); c.roundRect(0, 0, e.width, e.height, corner(Math.min(e.width, e.height), e)); c.clip(); }
        c.translate(e.width / 2, e.height / 2); c.scale(sx, sy); c.drawImage(img, -e.width / 2, -e.height / 2, e.width, e.height); c.restore();
      } else { // on its way
        c.fillStyle = dark ? '#2b2b2e' : '#ececef'; c.fillRect(0, 0, e.width, e.height);
        c.strokeStyle = dark ? '#5a5a60' : '#b4b4ba'; c.lineWidth = 2; c.setLineDash([6, 6]); c.strokeRect(0, 0, e.width, e.height);
      }
    } else {
      c.lineJoin = c.lineCap = 'round';
      for (const p of paths(e, dark, paper)) {
        let ink = inks.get(p);
        if (!ink) inks.set(p, ink = new Path2D(p.d));
        if (p.fill) { c.fillStyle = p.fill; c.fill(ink); } else { c.setLineDash(p.dash || []); c.strokeStyle = p.line; c.lineWidth = p.width; c.stroke(ink); }
      }
    }
    c.restore();
  }

  // ---- as an SVG file ----
  const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
  function svg(list, [x1, y1, x2, y2], { dark, paper, back, url }) {
    const w = x2 - x1, h = y2 - y1, n = (v) => Math.round(v * 100) / 100;
    const body = list.map((e) => {
      const m = centre(e), at = `translate(${n(e.x - x1)} ${n(e.y - y1)})${e.angle ? ` rotate(${n((e.angle * 180) / Math.PI)} ${n(m[0] - e.x)} ${n(m[1] - e.y)})` : ''}`, open = `<g transform="${at}"${e.opacity < 100 ? ` opacity="${e.opacity / 100}"` : ''}>`;
      if (e.type === 'text') {
        const lh = e.fontSize * e.lineHeight, x = e.textAlign === 'center' ? e.width / 2 : e.textAlign === 'right' ? e.width : 0;
        return `${open}${linesOf(e.text).map((t, i) => `<text x="${n(x)}" y="${n(i * lh + lh / 2 + e.fontSize * 0.34)}" font-family="${esc(fontOf(e).replace(/^\S+ /, ''))}" font-size="${e.fontSize}" fill="${colour(e.strokeColor, dark)}" text-anchor="${{ left: 'start', center: 'middle', right: 'end' }[e.textAlign]}" xml:space="preserve">${esc(t)}</text>`).join('')}</g>`;
      }
      if (e.type === 'image') return url(e.fileId) ? `${open}<image href="${url(e.fileId)}" width="${n(e.width)}" height="${n(e.height)}" preserveAspectRatio="none"/></g>` : '';
      return `${open}${paths(e, dark, paper).map((p) => (p.fill ? `<path d="${p.d}" fill="${p.fill}"/>` : `<path d="${p.d}" fill="none" stroke="${p.line}" stroke-width="${n(p.width)}"${p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}/>`)).join('')}</g>`;
    }).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}" stroke-linecap="round" stroke-linejoin="round">\n${back ? `<rect width="100%" height="100%" fill="${back}"/>\n` : ''}${body}\n</svg>\n`;
  }

  return { LINES, FONTS, fontOf, colour, paths, box, centre, corners, around, spill, hit, measure, element, svg, turn, clamp };
})();
