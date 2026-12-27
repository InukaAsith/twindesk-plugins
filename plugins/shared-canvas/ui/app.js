// Shared canvas. GPL-3.0, see LICENSE.
// The page: on this computer in TwinDesk's window, on a phone in TwinDesk's app. TwinDesk.call(op) reaches main.js, onState() says
// when a board changed. Everything drawn is an element (draw.js), and a changed element is a new object with a higher version.
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null && k !== false)); return e; };
  const canvas = $('c'), g = canvas.getContext('2d'), MAC = /Mac/.test(navigator.platform), TOUCH = matchMedia('(pointer: coarse)').matches;
  const { clamp } = Draw;
  const rnd = (n = 2 ** 31) => Math.floor(Math.random() * (n - 1)) + 1;
  const newId = () => { const b = crypto.getRandomValues(new Uint8Array(10)); return [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); };

  // ---- what is on the board ----
  let S = { boards: [], shared: [], off: [], can: {} };
  let board = '', known = 0, els = new Map(), order = [], chosen = new Set();
  let dark = matchMedia('(prefers-color-scheme: dark)').matches, view = { x: 0, y: 0, k: 1 };
  const views = new Map(); // where each board was looked at
  const paper = () => (dark ? '#121212' : '#ffffff');
  const live = () => order;
  const sortOrder = () => { order = [...els.values()].filter((e) => !e.isDeleted).sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1)); for (const id of [...chosen]) if (!els.has(id) || els.get(id).isDeleted) chosen.delete(id); };
  const picked = () => order.filter((e) => chosen.has(e.id));

  // ---- sent to main.js, and what others changed ----
  const waiting = new Set();
  let sending = false, sendTimer = 0, pulling = false, again = false;
  const later = (ms) => { sendTimer ||= setTimeout(() => { sendTimer = 0; flush(); }, ms); };
  async function flush() {
    if (sending) return void later(60);
    if (!waiting.size || !board) return;
    sending = true;
    const id = board, ids = [], list = [];
    let size = 0;
    for (const x of waiting) { const e = els.get(x), n = e ? JSON.stringify(e).length * 1.1 : 0; if (list.length && size + n > 150000) break; ids.push(x); if (e) { list.push(e); size += n; } }
    for (const x of ids) waiting.delete(x);
    try {
      const r = await TwinDesk.call('put', { id, els: list });
      if (id === board && r) { if (r.was === known) known = r.rev; if (r.full) say('This board is full. Start another one.'); }
    } catch (e) {
      if (id === board) { for (const x of ids) waiting.add(x); if (/any more/.test(e.message)) waiting.clear(); else setTimeout(() => later(0), 2500); say(e.message); }
    } finally { sending = false; if (waiting.size) later(80); }
  }
  async function pull() {
    if (pulling) { again = true; return; }
    pulling = true;
    try {
      do {
        again = false;
        const id = board;
        if (!id) break;
        const r = await TwinDesk.call('since', { id, rev: known });
        if (id !== board) { again = true; continue; }
        let changed = false;
        for (const e of r.els) {
          const had = els.get(e.id);
          if (had && (busy(e.id) || had.version > e.version || (had.version === e.version && had.versionNonce <= e.versionNonce))) continue;
          els.set(e.id, e); changed = true;
        }
        known = Math.max(known, r.rev);
        if (changed) { sortOrder(); draw(); panel(); }
        if (r.more) again = true;
      } while (again);
    } catch (e) { if (!/any more/.test(e.message)) say(e.message); } finally { pulling = false; }
  }
  // Being drawn or moved here: what others say of it waits, and the newest change wins after.
  const busy = (id) => (now && now.ids && now.ids.has(id)) || (writing && writing.id === id);

  // ---- changes, and undoing them ----
  let past = [], future = [], step = null;
  function begin() { step ||= new Map(); }
  function touch(id) { begin(); if (!step.has(id)) step.set(id, els.get(id) || null); }
  function end() {
    if (!step) return;
    const s = [...step].filter(([id, was]) => els.get(id) !== was).map(([id, was]) => ({ id, was, is: els.get(id) }));
    step = null;
    if (s.length) { past.push(s); if (past.length > 200) past.shift(); future = []; }
    buttons();
  }
  const stamp = (e) => ({ ...e, version: (e.version || 0) + 1, versionNonce: rnd(), updated: Date.now() });
  function put(e, quiet) { touch(e.id); els.set(e.id, e); waiting.add(e.id); if (!quiet) sortOrder(); later(70); draw(); }
  const change = (e, patch) => { const n = stamp({ ...e, ...patch }); put(n, !('z' in patch)); if (!('z' in patch)) { const i = order.findIndex((x) => x.id === n.id); if (i >= 0) order[i] = n; } return n; };
  const remove = (e) => put(stamp({ ...e, isDeleted: true }));
  function replay(from, to, k) {
    const s = from.pop();
    if (!s) return;
    for (const x of s) {
      const cur = els.get(x.id), want = x[k];
      const n = stamp({ ...(want || cur), version: Math.max(cur ? cur.version : 0, want ? want.version : 0), isDeleted: want ? !!want.isDeleted : true });
      els.set(x.id, n); waiting.add(x.id);
    }
    to.push(s); later(20); sortOrder(); draw(); panel(); buttons();
  }
  const undo = () => { finishText(); replay(past, future, 'was'); }, redo = () => replay(future, past, 'is');
  const buttons = () => { $('undo').disabled = !past.length; $('redo').disabled = !future.length; };
  const top = () => (order.length ? order[order.length - 1].z + 1 : 1);

  // ---- the view ----
  let frame = 0;
  const draw = () => { frame ||= requestAnimationFrame(paint); };
  const toBoard = (x, y) => [x / view.k + view.x, y / view.k + view.y];
  const toScreen = (x, y) => [(x - view.x) * view.k, (y - view.y) * view.k];
  function paint() {
    frame = 0;
    const r = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
    if (canvas.width !== Math.round(W * r) || canvas.height !== Math.round(H * r)) { canvas.width = Math.round(W * r); canvas.height = Math.round(H * r); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = paper(); g.fillRect(0, 0, canvas.width, canvas.height);
    const k = view.k * r;
    g.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
    const x2 = view.x + W / view.k, y2 = view.y + H / view.k, o = { dark, paper: paper(), image };
    for (const e of order) {
      if (writing && writing.id === e.id) continue;
      const b = Draw.around([e]), s = Draw.spill(e);
      if (b[0] - s > x2 || b[1] - s > y2 || b[2] + s < view.x || b[3] + s < view.y) continue;
      if (now && now.rubbed && now.rubbed.has(e.id)) { g.globalAlpha = 0.25; Draw.element(g, e, o); g.globalAlpha = 1; } else Draw.element(g, e, o);
    }
    g.setTransform(r, 0, 0, r, 0, 0);
    marks();
    $('hint').hidden = !!order.length || !!now || !!writing || !board;
    $('zoom').textContent = `${Math.round(view.k * 100)}%`;
  }
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#0a84ff';
  // The frame round what is chosen: [corners on the screen], and its handles.
  function frameOf() {
    const l = picked();
    if (!l.length) return null;
    const one2 = l.length === 1 ? l[0] : null, a = one2 ? one2.angle || 0 : 0, b = one2 ? Draw.box(one2) : Draw.around(l), m = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], pad = 6 / view.k;
    const at = (x, y) => toScreen(...(a ? Draw.turn([x, y], m, a) : [x, y])), [x1, y1, x3, y3] = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
    const ends = one2 && ['line', 'arrow'].includes(one2.type) ? one2.points.map((p, i) => ({ h: `p${i}`, at: at(one2.x + p[0], one2.y + p[1]) })) : null;
    const tall = (b[3] - b[1]) * view.k > 40, broad = (b[2] - b[0]) * view.k > 40, free = !l.some((e) => ['text', 'image'].includes(e.type));
    const hs = ends || [['nw', x1, y1], ['ne', x3, y1], ['se', x3, y3], ['sw', x1, y3], ...(free && broad ? [['n', m[0], y1], ['s', m[0], y3]] : []), ...(free && tall ? [['w', x1, m[1]], ['e', x3, m[1]]] : [])].map(([h, x, y]) => ({ h, at: at(x, y) }));
    if (!ends && one2) hs.push({ h: 'turn', at: at(m[0], y1 - 22 / view.k) });
    return { box: b, angle: a, corners: [at(x1, y1), at(x3, y1), at(x3, y3), at(x1, y3)], handles: hs, ends: !!ends, one: one2 };
  }
  function marks() {
    const c = accent();
    if (now && now.band) { const [a, b] = [toScreen(now.x0, now.y0), toScreen(now.x, now.y)]; g.fillStyle = c; g.globalAlpha = 0.1; g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.globalAlpha = 1; g.strokeStyle = c; g.lineWidth = 1; g.setLineDash(now.band === 'hide' ? [5, 4] : []); g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.setLineDash([]); }
    if (writing || (now && now.ids && now.kind !== 'handle')) return;
    const f = frameOf();
    if (!f) return;
    g.strokeStyle = c; g.lineWidth = 1.2; g.setLineDash([]);
    if (!f.ends) { g.beginPath(); f.corners.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.stroke(); }
    if (chosen.size > 1) { g.globalAlpha = 0.5; for (const e of picked()) { g.beginPath(); Draw.corners(e).map((p) => toScreen(...p)).forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.stroke(); } g.globalAlpha = 1; }
    g.fillStyle = dark ? '#232325' : '#fff';
    const s = TOUCH ? 6 : 4;
    for (const h of f.handles) { g.beginPath(); if (h.h === 'turn' || f.ends) g.arc(h.at[0], h.at[1], s, 0, 7); else g.roundRect(h.at[0] - s, h.at[1] - s, s * 2, s * 2, 2); g.fill(); g.stroke(); }
  }
  function zoomAt(k, sx, sy) { const [x, y] = toBoard(sx, sy); view.k = clamp(k, 0.1, 8); view.x = x - sx / view.k; view.y = y - sy / view.k; placeText(); draw(); }
  function fit(max = 1.5) {
    const b = Draw.around(order);
    if (!b) view = { x: -innerWidth / 2, y: -innerHeight / 2, k: 1 };
    else { const k = clamp(Math.min((innerWidth - 80) / Math.max(1, b[2] - b[0]), (innerHeight - 190) / Math.max(1, b[3] - b[1])), 0.1, max); view = { k, x: (b[0] + b[2]) / 2 - innerWidth / 2 / k, y: (b[1] + b[3]) / 2 - innerHeight / 2 / k }; }
    placeText(); draw();
  }

  // ---- images ----
  const images = new Map(); // fileId → ImageBitmap, or 0 while it comes, or how often it didn't
  const blobs = new Map();
  let picsSeen = -1;
  function image(id) {
    const x = images.get(id);
    if (x && typeof x === 'object') return x;
    if (x === undefined) load(id);
    return null;
  }
  async function load(id) {
    images.set(id, 0);
    try {
      const parts = [];
      let at = 0, size = 1, mime = '';
      while (at < size) {
        const r = await TwinDesk.call('file', { id, at });
        if (!r || !r.data) return; // not here yet: asked again when images arrived (onState)
        const b = bytes(r.data);
        parts.push(b); at += b.length; size = r.size; mime = r.mime;
      }
      const blob = new Blob(parts, { type: mime });
      images.set(id, await createImageBitmap(blob)); blobs.set(id, blob); draw();
    } catch (_) { /* stays a placeholder */ }
  }
  const bytes = (s) => { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
  const base64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  // Sent in parts, each within a message.
  async function parts(blob, send) {
    const u = new Uint8Array(await blob.arrayBuffer()), n = 141000;
    let r = null;
    for (let i = 0; i < u.length; i += n) r = await send({ from: i, size: u.length, data: base64(u.subarray(i, i + n)), more: i + n < u.length });
    return r;
  }
  async function keep(blob, bitmap) { const key = newId(), r = await parts(blob, (p) => TwinDesk.call('addFile', { key, ...p })); images.set(r.id, bitmap); blobs.set(r.id, blob); return r.id; }
  const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This image couldn’t be read.'))), type, q));
  const surface = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  // As it is when it is small enough and of a kind every device shows; else smaller, and as WebP.
  async function addImage(blob, at, i = 0) {
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch (_) {
      if (!/svg/.test(blob.type)) throw new Error('This image couldn’t be read.');
      const img = new Image(), url = URL.createObjectURL(blob);
      try { img.src = url; await img.decode(); const k = Math.min(4, 1600 / Math.max(img.naturalWidth || 300, img.naturalHeight || 300)), c = surface((img.naturalWidth || 300) * k, (img.naturalHeight || 300) * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); blob = await toBlob(c, 'image/png'); bmp = await createImageBitmap(blob); } catch (_e) { throw new Error('This image couldn’t be read.'); } finally { URL.revokeObjectURL(url); }
    }
    const big = Math.max(bmp.width, bmp.height);
    if (big > 2600 || blob.size > 3e6 || !/^image\/(png|jpeg|webp|gif)$/.test(blob.type)) {
      const k = Math.min(1, 2600 / big), c = surface(bmp.width * k, bmp.height * k), x = c.getContext('2d');
      x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
      blob = await toBlob(c, 'image/webp', 0.9); bmp = await createImageBitmap(blob);
    }
    place(await keep(blob, bmp), bmp.width, bmp.height, at, i);
  }
  function place(fileId, w, h, at, i = 0) {
    const k = Math.min(1, (innerWidth * 0.62) / view.k / w, (innerHeight * 0.56) / view.k / h), [x, y] = at || toBoard(innerWidth / 2, innerHeight / 2);
    const e = make('image', x - (w * k) / 2 + i * 24, y - (h * k) / 2 + i * 24, { width: w * k, height: h * k, fileId, scale: [1, 1], status: 'saved', opacity: 100, roundness: null });
    put(e); end(); chosen = new Set([e.id]); setTool('select');
  }
  async function addImages(files, at) {
    let i = 0;
    for (const f of files) { try { say('Adding the image…', 0, 1); await addImage(f, at, i++); hush(); } catch (e) { say(e.message); } }
  }

  // Hidden for good: that part of the picture is made of a few large squares, in a new image. Nothing under them is kept in it.
  async function hide(x1, y1, x2, y2) {
    const [a, b, c, d] = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
    const e = [...order].reverse().find((x) => x.type === 'image' && Draw.around([x])[0] < c && Draw.around([x])[2] > a && Draw.around([x])[1] < d && Draw.around([x])[3] > b), bmp = e && image(e.fileId);
    if (!bmp) return say('Hide covers part of an image. Drag over an image.');
    // The dragged box in the image's own pixels, whichever way it was turned.
    const mid = Draw.centre(e), px = [[a, b], [c, b], [c, d], [a, d]].map((p) => { const q = Draw.turn(p, mid, -(e.angle || 0)); return [((q[0] - e.x) / e.width) * bmp.width, ((q[1] - e.y) / e.height) * bmp.height]; });
    const [sx, sy] = e.scale || [1, 1], xs = px.map((p) => (sx < 0 ? bmp.width - p[0] : p[0])), ys = px.map((p) => (sy < 0 ? bmp.height - p[1] : p[1]));
    const X1 = clamp(Math.floor(Math.min(...xs)), 0, bmp.width), Y1 = clamp(Math.floor(Math.min(...ys)), 0, bmp.height), X2 = clamp(Math.ceil(Math.max(...xs)), 0, bmp.width), Y2 = clamp(Math.ceil(Math.max(...ys)), 0, bmp.height);
    if (X2 - X1 < 2 || Y2 - Y1 < 2) return say('Hide covers part of an image. Drag over an image.');
    const cv = surface(bmp.width, bmp.height), t = cv.getContext('2d', { willReadFrequently: true });
    t.drawImage(bmp, 0, 0);
    const s = Math.max(12, Math.min(X2 - X1, Y2 - Y1) / 2, Math.max(X2 - X1, Y2 - Y1) / 24);
    for (let y = Y1; y < Y2; y += s) for (let x = X1; x < X2; x += s) {
      const w = Math.min(s, X2 - x), h = Math.min(s, Y2 - y), p = t.getImageData(x, y, Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
      let r = 0, gr = 0, bl = 0;
      for (let i = 0; i < p.length; i += 4) { r += p[i]; gr += p[i + 1]; bl += p[i + 2]; }
      // A shade beside the true one, so what was there can't be worked out from it.
      const n = p.length / 4, j = () => Math.round((Math.random() - 0.5) * 28), v = (q) => clamp(Math.round(q / n) + j(), 0, 255);
      t.fillStyle = `rgb(${v(r)},${v(gr)},${v(bl)})`; t.fillRect(x, y, w + 1, h + 1);
    }
    try {
      const png = (blobs.get(e.fileId) || {}).type === 'image/png' && bmp.width * bmp.height < 3e6, blob = await toBlob(cv, png ? 'image/png' : 'image/webp', 0.92), id = await keep(blob, await createImageBitmap(blob)), cur = els.get(e.id);
      if (cur && !cur.isDeleted) { change(cur, { fileId: id }); end(); }
    } catch (x) { say(x.message); }
  }

  // ---- how the next one looks ----
  const INKS = ['#1e1e1e', '#e03131', '#2f9e44', '#1971c2', '#f08c00', '#9c36b5'], FILLS = ['transparent', '#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99', '#eebefa'];
  const look = { strokeColor: INKS[0], backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, fontSize: 20, fontFamily: 5, round: true, startArrowhead: null, endArrowhead: 'arrow' };
  const marker = { strokeColor: '#f08c00', strokeWidth: 8, opacity: 45 };
  function make(type, x, y, more) {
    const { fontSize, fontFamily, round, startArrowhead, endArrowhead, ...l } = look, mark = tool === 'marker' && type === 'freedraw';
    return stamp({
      id: newId(), type, x, y, width: 0, height: 0, angle: 0, ...l, ...(mark ? { ...marker, backgroundColor: 'transparent', strokeOptions: { variability: 'constant' } } : {}), seed: rnd(), z: top(), version: 0, isDeleted: false,
      roundness: round && ['rectangle', 'diamond', 'line', 'arrow'].includes(type) ? { type: type === 'rectangle' ? 3 : 2 } : null,
      ...(type === 'arrow' ? { startArrowhead, endArrowhead } : {}), ...(type === 'text' ? { fontSize, fontFamily, textAlign: 'left', lineHeight: 1.25, text: '' } : {}), ...more,
    });
  }

  // ---- tools ----
  const P = (d, o = '') => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"${o}>${d}</svg>`;
  const TOOLS = [
    ['select', 'Select', 'V', '<path d="M6 4l12 7-5.200 1.500L10 18z"/>'], ['hand', 'Move the board', 'H', '<path d="M8 12V6.500a1.500 1.500 0 0 1 3 0V11V5a1.500 1.500 0 0 1 3 0v6V6.500a1.500 1.500 0 0 1 3 0V14a6 6 0 0 1-6 6c-2.500 0-3.700-1-5-3l-2-3.300a1.500 1.500 0 0 1 2.500-1.500z"/>'], null,
    ['pen', 'Pen', 'P', '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>'], ['marker', 'Marker', 'M', '<path d="M9 14l-4 4v2h5l2-2M9 14l7-9 4 4-8 7zM9 14l3 2.500"/>'], ['eraser', 'Eraser', 'E', '<path d="M19 20H9l-4.500-4.500a1.500 1.500 0 0 1 0-2l8-8a1.500 1.500 0 0 1 2 0l5 5a1.500 1.500 0 0 1 0 2L12 20M8.500 9.500l6.500 6.500"/>'], null,
    ['rectangle', 'Rectangle', 'R', '<rect x="4" y="6" width="16" height="12" rx="2.500"/>'], ['ellipse', 'Ellipse', 'O', '<ellipse cx="12" cy="12" rx="8.500" ry="7"/>'], ['diamond', 'Diamond', 'D', '<path d="M12 4l8 8-8 8-8-8z"/>'], ['arrow', 'Arrow', 'A', '<path d="M4 12h15M14 7l5 5-5 5"/>'], ['line', 'Line', 'L', '<path d="M5 19L19 5"/>'], ['text', 'Text', 'T', '<path d="M6 7V5h12v2M12 5v14M9.500 19h5"/>'], null,
    ['image', 'Add an image', 'I', '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><circle cx="8.500" cy="10" r="1.500"/><path d="M5 17l4.500-4 3 2.500L16 12l4 4"/>'], ['hide', 'Hide part of an image', 'B', '<rect x="4" y="5" width="16" height="14" rx="2.500"/><path class="f" d="M8 9h4v3H8zM12 12h4v3h-4z"/>'],
  ];
  let tool = 'select';
  const toolButtons = new Map();
  for (const t of TOOLS) {
    if (!t) { $('tools').append(el('span', 'cut')); continue; }
    const b = el('button', 'b'); b.type = 'button'; b.innerHTML = P(t[3]); b.title = `${t[1]} (${t[2]})`; b.setAttribute('aria-label', t[1]); b.setAttribute('aria-pressed', 'false');
    b.onclick = () => { const same = tool === t[0]; if (t[0] === 'image') { $('pick').click(); return; } setTool(t[0]); if (same || !TOUCH || innerWidth > 560) return panel(true); return panel(false); };
    toolButtons.set(t[0], b); $('tools').append(b);
  }
  function setTool(t) {
    finishText();
    tool = t;
    if (t !== 'select') chosen.clear();
    for (const [id, b] of toolButtons) b.setAttribute('aria-pressed', String(id === t));
    canvas.style.cursor = { select: 'default', hand: 'grab', text: 'text' }[t] || 'crosshair';
    panel(); draw();
  }

  // ---- the panel: how what is chosen looks, or what is drawn next ----
  let wants = false; // on a small screen it opens with a second press on the tool
  const mixed = (l, k, d) => (l.length ? (l.every((e) => e[k] === l[0][k]) ? l[0][k] : undefined) : d);
  function panel(open) {
    if (open !== undefined) wants = open;
    const l = picked(), box = $('style'), kinds = new Set(l.length ? l.map((e) => (e.type === 'freedraw' && e.strokeOptions ? 'marker' : e.type)) : [tool === 'pen' ? 'freedraw' : tool]);
    const drawn = ['freedraw', 'marker', 'rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'text'], any = (...k) => k.some((x) => kinds.has(x)), small = innerWidth <= 560;
    if (!l.length && !any(...drawn)) { box.hidden = true; return; }
    if ((now && now.ids) || writing || (small && !wants && !l.length) || (small && l.length && !wants && TOUCH && now)) { box.hidden = true; return; }
    const base = !l.length && tool === 'marker' ? marker : look, get = (k) => (l.length ? mixed(l, k) : base[k]);
    const set = (k, v) => { if (!l.length || k !== 'opacity') base[k] = v; if (l.length) { for (const e of picked()) { const p = { [k]: v }; if (e.type === 'text' && (k === 'fontSize' || k === 'fontFamily')) Object.assign(p, Draw.measure({ ...e, ...p })); change(e, p); } end(); } panel(); };
    const rows = [], group = (name, ...kids) => rows.push(el('div', '', el('span', 'k', name), el('div', 'row', ...kids)));
    const swatches = (k, list) => {
      const v = get(k), mk = (c) => { const b = el('button', `sw${c === 'transparent' ? ' none' : ''}`); b.type = 'button'; if (c !== 'transparent') b.style.backgroundColor = Draw.colour(c, dark); b.setAttribute('aria-pressed', String(v === c)); b.setAttribute('aria-label', c === 'transparent' ? 'None' : c); b.onclick = () => set(k, c); return b; };
      const own = el('span', 'sw any'), i = el('input'); i.type = 'color'; i.setAttribute('aria-label', 'Any colour'); i.value = /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#1971c2'; i.onchange = () => set(k, i.value); own.append(i);
      if (v && !list.includes(v)) { own.style.background = Draw.colour(v, dark); own.setAttribute('aria-pressed', 'true'); }
      return [...list.map(mk), own];
    };
    const opts = (k, list) => { const v = get(k); return list.map(([x, label, pic]) => { const b = el('button', 'op'); b.type = 'button'; if (pic) b.innerHTML = P(pic); else b.textContent = label; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(v === x)); b.onclick = () => set(k, x); return b; }); };
    const shape = any('rectangle', 'ellipse', 'diamond', 'line');
    if (any(...drawn)) group(any('text') && kinds.size === 1 ? 'Text' : 'Line', ...swatches('strokeColor', INKS));
    if (shape || (l.length && any('freedraw'))) group('Fill', ...swatches('backgroundColor', FILLS));
    if (shape && get('backgroundColor') !== 'transparent') group('Fill style', ...opts('fillStyle', [['solid', 'Solid', '<rect class="f" x="4" y="5" width="16" height="14" rx="2"/>'], ['hachure', 'Lines', '<path d="M4 14L14 4M4 20L20 4M10 20L20 10"/>'], ['cross-hatch', 'Crossed lines', '<path d="M4 14L14 4M4 20L20 4M10 20L20 10M4 10l10 10M4 4l16 16M10 4l10 10"/>']]));
    if (any('marker')) group('Width', ...opts('strokeWidth', [[4, 'Thin', '<path d="M4 12h16" stroke-width="3"/>'], [8, 'Medium', '<path d="M4 12h16" stroke-width="6"/>'], [14, 'Thick', '<path d="M5 12h14" stroke-width="10"/>']]));
    else if (any(...drawn.filter((x) => x !== 'text'))) group('Width', ...opts('strokeWidth', [[1, 'Thin', '<path d="M4 12h16" stroke-width="1.200"/>'], [2, 'Medium', '<path d="M4 12h16" stroke-width="2.600"/>'], [4, 'Thick', '<path d="M4 12h16" stroke-width="5"/>']]));
    if (shape || any('arrow')) {
      group('Style', ...opts('strokeStyle', [['solid', 'Solid', '<path d="M3 12h18"/>'], ['dashed', 'Dashed', '<path d="M3 12h4M10 12h4M17 12h4"/>'], ['dotted', 'Dotted', '<path d="M4 12h.01M9.300 12h.01M14.700 12h.01M20 12h.01" stroke-width="2.600"/>']]));
      group('Drawn', ...opts('roughness', [[0, 'With a ruler', '<path d="M4 18L20 6"/>'], [1, 'By hand', '<path d="M4 17c5-1 6-6 9-7s4 0 7-3"/>'], [2, 'Loosely', '<path d="M4 17c5 1 3-8 7-6s2 5 5 1 1-6 4-6"/>']]));
    }
    if (any('arrow')) group('Ends', ...opts('startArrowhead', [['arrow', 'Head at the start', '<path d="M20 12H5M10 7l-5 5 5 5"/>'], [null, 'None at the start', '<path d="M20 12H5"/>']]), ...opts('endArrowhead', [[null, 'None at the end', '<path d="M4 12h15"/>'], ['arrow', 'Head at the end', '<path d="M4 12h15M14 7l5 5-5 5"/>'], ['triangle', 'Filled head at the end', '<path d="M4 12h9"/><path class="f" d="M12 7l8 5-8 5z"/>']]));
    if (any('text')) { group('Size', ...opts('fontSize', [[16, 'S'], [20, 'M'], [28, 'L'], [36, 'XL']])); group('Font', ...opts('fontFamily', [[5, 'Hand'], [2, 'Plain'], [3, 'Code']])); }
    { const i = el('input'); i.type = 'range'; i.min = 10; i.max = 100; i.step = 5; i.value = get('opacity') || 100; i.setAttribute('aria-label', 'Opacity'); i.oninput = () => { if (!l.length) base.opacity = Number(i.value); else for (const e of picked()) change(e, { opacity: Number(i.value) }); }; i.onchange = () => end(); rows.push(el('div', '', el('span', 'k', 'Opacity'), i)); }
    if (l.length) {
      const act = (label, pic, fn, bad) => { const b = el('button', `op${bad ? ' bad' : ''}`); b.type = 'button'; b.innerHTML = P(pic); b.title = label; b.setAttribute('aria-label', label); b.onclick = fn; return b; };
      group('', act('To the front', '<path d="M12 20V7M7 11l5-5 5 5M5 3h14"/>', () => layer(1)), act('To the back', '<path d="M12 4v13M7 13l5 5 5-5M5 21h14"/>', () => layer(-1)), act('Duplicate', '<rect x="8" y="8" width="12" height="12" rx="2.500"/><path d="M4 15V6a2 2 0 0 1 2-2h9"/>', copyHere), act('Delete', '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', wipe, true));
      rows[rows.length - 1].firstChild.remove();
    }
    const y = box.scrollTop;
    box.replaceChildren(...rows); box.hidden = false; box.scrollTop = y;
  }
  function layer(way) { const l = picked(); let z = way > 0 ? top() : order[0].z - l.length; for (const e of l) change(e, { z: z++ }); end(); }
  const wipe = () => { for (const e of picked()) remove(e); chosen.clear(); end(); panel(); };
  function insert(list, dx = 0, dy = 0) { const ids = []; let z = top(); for (const e of list) { const n = stamp({ ...e, id: newId(), seed: rnd(), x: e.x + dx, y: e.y + dy, z: z++, version: 0, isDeleted: false }); put(n, true); ids.push(n.id); } sortOrder(); end(); setTool('select'); chosen = new Set(ids); panel(); draw(); }
  const copyHere = () => insert(picked(), 16, 16);

  // ---- writing ----
  let writing = null; // {id, isNew}
  function write(e, isNew) {
    writing = { id: e.id, isNew, e };
    const t = $('type');
    t.hidden = false; t.value = e.text; placeText(); panel(); draw();
    t.focus();
    if (!isNew) t.select();
  }
  function placeText() {
    if (!writing) return;
    const t = $('type'), e = writing.e, s = Draw.measure({ ...e, text: t.value || ' ' }), [x, y] = toScreen(e.x, e.y);
    Object.assign(t.style, { left: `${x}px`, top: `${y}px`, width: `${s.width + e.fontSize}px`, height: `${s.height + 4}px`, font: Draw.fontOf(e), lineHeight: String(e.lineHeight), color: Draw.colour(e.strokeColor, dark), textAlign: e.textAlign, transform: `scale(${view.k})${e.angle ? ` rotate(${e.angle}rad)` : ''}` });
  }
  function finishText() {
    if (!writing) return;
    const w = writing, t = $('type'), text = t.value.replace(/\s+$/, '');
    writing = null; t.hidden = true;
    const cur = els.get(w.id) || w.e;
    if (!text.trim()) { if (!w.isNew && !cur.isDeleted) remove(cur); } else if (w.isNew || text !== cur.text) put(stamp({ ...cur, text, isDeleted: false, ...Draw.measure({ ...cur, text }) }));
    end(); sortOrder(); draw(); panel();
  }
  $('type').addEventListener('input', placeText);
  $('type').addEventListener('blur', () => { const w = writing; setTimeout(() => { if (writing === w && document.activeElement !== $('type')) finishText(); }, 0); });
  $('type').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); setTool('select'); canvas.focus(); } });

  // ---- the pointer ----
  let now = null; // what is going on: {kind, …}
  const fingers = new Map();
  let pinch = null, space = false, lastTap = { at: 0, x: 0, y: 0 };
  const tol = () => (TOUCH ? 12 : 6) / view.k;
  const under = (x, y) => { for (let i = order.length - 1; i >= 0; i--) if (Draw.hit(order[i], x, y, tol())) return order[i]; return null; };
  function linear(e, pts) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { points: pts, width: c - a, height: d - b }; }
  function cancel() { // a second finger came: what the first one began isn't meant
    if (!now) return;
    if (step) for (const [id, was] of step) { const cur = els.get(id); if (cur && cur !== was) { els.set(id, was ? stamp({ ...was, version: cur.version }) : stamp({ ...cur, isDeleted: true })); waiting.add(id); } }
    step = null; now = null; later(20); sortOrder(); draw();
  }

  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    closeMenu();
    const wrote = !!writing;
    if (wrote) { finishText(); }
    if (ev.pointerType !== 'mouse') fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (fingers.size === 2) { cancel(); const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: view.k, at: toBoard((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) }; return; }
    if (fingers.size > 2 || pinch) return;
    const [x, y] = toBoard(ev.clientX, ev.clientY);
    now = { kind: '', id: ev.pointerId, x0: x, y0: y, x, y, sx: ev.clientX, sy: ev.clientY, moved: false };
    if (ev.button === 1 || ev.button === 2 || tool === 'hand' || space) { now.kind = 'pan'; now.vx = view.x; now.vy = view.y; canvas.style.cursor = 'grabbing'; return; }
    if (tool === 'select') return grab(ev, x, y);
    if (tool === 'eraser') { now.kind = 'erase'; now.rubbed = new Set(); return rub(x, y); }
    if (tool === 'hide') { now.kind = 'hide'; now.band = 'hide'; return undefined; }
    if (tool === 'text') { now = null; if (wrote) return undefined; const had = under(x, y); ev.preventDefault(); if (had && had.type === 'text') write(had); else { const e = make('text', x, y - look.fontSize * 0.62); write(e, true); } return undefined; }
    if (tool === 'pen' || tool === 'marker') {
      const real = ev.pointerType === 'pen' && ev.pressure > 0;
      now.kind = 'ink'; now.e = make('freedraw', x, y, { points: [[0, 0]], simulatePressure: !real, pressures: real ? [ev.pressure] : [] });
    } else { now.kind = 'shape'; now.e = make(tool, x, y, tool === 'line' || tool === 'arrow' ? { points: [[0, 0]] } : {}); }
    now.ids = new Set([now.e.id]); panel(); draw();
    return undefined;
  });

  function grab(ev, x, y) {
    const f = frameOf(), reach = TOUCH ? 20 : 9, h = f && f.handles.map((q) => ({ ...q, d: Math.hypot(q.at[0] - ev.clientX, q.at[1] - ev.clientY) })).filter((q) => q.d <= reach).sort((a, b) => a.d - b.d)[0];
    if (h) { Object.assign(now, { kind: 'handle', h: h.h, f, was: picked(), ids: new Set(chosen) }); return; }
    const e = under(x, y), inside = f && !e && picked().some((q) => Draw.hit(q, x, y, tol(), true));
    if (e && ev.shiftKey) { if (chosen.has(e.id)) chosen.delete(e.id); else chosen.add(e.id); now = null; panel(); draw(); return; }
    if (e && !chosen.has(e.id)) chosen = new Set([e.id]);
    if (e || inside) { now.kind = 'move'; now.was = picked(); now.ids = new Set(chosen); now.only = e && !ev.shiftKey ? e.id : ''; draw(); return; }
    if (!ev.shiftKey) chosen.clear();
    now.kind = 'band'; now.band = 'select'; now.had = new Set(chosen); panel(); draw();
  }
  // Along the way since the last point, not only where the pointer was reported: a quick stroke skips over thin lines.
  function rub(x, y) {
    const [px, py] = now.last || [x, y], n = clamp(Math.ceil(Math.hypot(x - px, y - py) / tol()), 1, 200);
    now.last = [x, y];
    for (const e of order) for (let i = 1; i <= n && !now.rubbed.has(e.id); i++) if (Draw.hit(e, px + ((x - px) * i) / n, py + ((y - py) * i) / n, tol())) now.rubbed.add(e.id);
    draw();
  }

  canvas.addEventListener('pointermove', (ev) => {
    if (fingers.has(ev.pointerId)) fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (pinch) {
      if (fingers.size < 2) return;
      const [a, b] = [...fingers.values()], sx = (a[0] + b[0]) / 2, sy = (a[1] + b[1]) / 2;
      view.k = clamp((pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d, 0.1, 8); view.x = pinch.at[0] - sx / view.k; view.y = pinch.at[1] - sy / view.k; draw(); return;
    }
    if (!now || now.id !== ev.pointerId) return hover(ev);
    if (!now.moved && Math.hypot(ev.clientX - now.sx, ev.clientY - now.sy) < (now.kind === 'ink' ? 0.5 : TOUCH ? 7 : 3)) return undefined;
    now.moved = true;
    const [x, y] = toBoard(ev.clientX, ev.clientY);
    now.x = x; now.y = y;
    if (now.kind === 'pan') { view.x = now.vx - (ev.clientX - now.sx) / view.k; view.y = now.vy - (ev.clientY - now.sy) / view.k; return draw(); }
    if (now.kind === 'erase') return rub(x, y);
    if (now.kind === 'hide') return draw();
    if (now.kind === 'band') { const [a, b, c, d] = [Math.min(now.x0, x), Math.min(now.y0, y), Math.max(now.x0, x), Math.max(now.y0, y)]; chosen = new Set(now.had); for (const e of order) { const q = Draw.around([e]); if (q[0] >= a && q[1] >= b && q[2] <= c && q[3] <= d) chosen.add(e.id); } return draw(); }
    if (now.kind === 'move') { let dx = x - now.x0, dy = y - now.y0; if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } for (const e of now.was) change(els.get(e.id), { x: e.x + dx, y: e.y + dy }); return undefined; }
    if (now.kind === 'handle') return size(x, y, ev);
    if (now.kind === 'ink') return ink(ev);
    if (now.kind === 'shape') return shape(x, y, ev);
    return undefined;
  });
  function ink(ev) {
    const list = ev.getCoalescedEvents && ev.getCoalescedEvents().length ? ev.getCoalescedEvents() : [ev], e = now.e, pts = e.points.slice(), pr = e.pressures.slice();
    for (const q of list) { const [x, y] = toBoard(q.clientX, q.clientY), p = [Math.round((x - e.x) * 100) / 100, Math.round((y - e.y) * 100) / 100], l = pts[pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) * view.k < 0.8) continue; pts.push(p); if (!e.simulatePressure) pr.push(q.pressure || 0.5); }
    if (pts.length === e.points.length) return;
    now.e = stamp({ ...e, ...linear(e, pts), pressures: pr });
    // Others see it as it is drawn, less often as it gets long.
    touch(e.id); els.set(e.id, now.e); const i = order.findIndex((q) => q.id === e.id); if (i >= 0) order[i] = now.e; else sortOrder();
    waiting.add(e.id); later(pts.length > 800 ? 400 : 90); draw();
    if (pts.length >= 5500) { end(); now.e = make('freedraw', e.x + pts[pts.length - 1][0], e.y + pts[pts.length - 1][1], { points: [[0, 0]], simulatePressure: e.simulatePressure, pressures: e.simulatePressure ? [] : [0.5] }); now.ids.add(now.e.id); }
  }
  function shape(x, y, ev) {
    const e = now.e, line = ['line', 'arrow'].includes(e.type);
    let dx = x - now.x0, dy = y - now.y0;
    if (line) {
      if (ev.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), d = Math.hypot(dx, dy); dx = Math.cos(a) * d; dy = Math.sin(a) * d; }
      now.e = stamp({ ...e, ...linear(e, [[0, 0], [dx, dy]]) });
    } else {
      if (ev.shiftKey) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = m * (Math.sign(dx) || 1); dy = m * (Math.sign(dy) || 1); }
      now.e = stamp({ ...e, x: Math.min(now.x0, now.x0 + dx), y: Math.min(now.y0, now.y0 + dy), width: Math.abs(dx), height: Math.abs(dy) });
    }
    put(now.e);
  }
  function size(x, y, ev) {
    const { h, f, was } = now, one2 = f.one, [x1, y1, x2, y2] = f.box, m = [(x1 + x2) / 2, (y1 + y2) / 2];
    if (h === 'turn') { let a = Math.atan2(y - m[1], x - m[0]) + Math.PI / 2; if (ev.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12); else if (Math.abs(a - Math.round(a / (Math.PI / 2)) * (Math.PI / 2)) < 0.04) a = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); change(els.get(one2.id), { angle: a }); return; }
    if (h[0] === 'p') { // an end of a line, in the line's own turn
      const i = Number(h.slice(1)), [px, py] = one2.angle ? Draw.turn([x, y], m, -one2.angle) : [x, y], pts = one2.points.map((p) => p.slice());
      pts[i] = [px - one2.x, py - one2.y];
      const [ox, oy] = pts[0], moved = pts.map((p) => [p[0] - ox, p[1] - oy]);
      change(els.get(one2.id), { x: one2.x + ox, y: one2.y + oy, ...linear(one2, moved) }); return;
    }
    // The opposite side stays where it is.
    const [px, py] = f.angle ? Draw.turn([x, y], m, -f.angle) : [x, y], w = Math.max(1, x2 - x1), hh = Math.max(1, y2 - y1), west = h.includes('w'), north = h.includes('n'), side = h.length === 1;
    let kx = h === 'n' || h === 's' ? 1 : Math.max(0.02, (west ? x2 - px : px - x1) / w), ky = h === 'w' || h === 'e' ? 1 : Math.max(0.02, (north ? y2 - py : py - y1) / hh);
    if (!side && (ev.shiftKey || was.some((e) => ['text', 'image'].includes(e.type)) || was.length > 1)) kx = ky = Math.max(kx, ky);
    const ax = west ? x2 : x1, ay = north ? y2 : y1;
    for (const e of was) {
      const nx = ax + (e.x - ax) * kx, ny = ay + (e.y - ay) * ky, p = { x: nx, y: ny, width: e.width * kx, height: e.height * ky };
      if (Draw.LINES.includes(e.type)) Object.assign(p, linear(e, e.points.map((q) => [q[0] * kx, q[1] * ky])));
      if (e.type === 'text') { p.fontSize = clamp(e.fontSize * ky, 4, 400); Object.assign(p, Draw.measure({ ...e, ...p })); }
      if (f.angle) { const c0 = Draw.centre({ ...e, ...p }), c1 = Draw.turn(c0, m, f.angle); p.x += c1[0] - c0[0]; p.y += c1[1] - c0[1]; } // its middle moved: the still side stays put on the screen
      change(els.get(e.id), p);
    }
  }
  function hover(ev) {
    if (ev.pointerType !== 'mouse' || tool !== 'select' || space) return;
    const f = frameOf(), h = f && f.handles.find((q) => Math.hypot(q.at[0] - ev.clientX, q.at[1] - ev.clientY) <= 9), [x, y] = toBoard(ev.clientX, ev.clientY);
    canvas.style.cursor = h ? (h.h === 'turn' ? 'grab' : f.ends || f.angle ? 'pointer' : `${h.h}-resize`) : under(x, y) || picked().some((q) => Draw.hit(q, x, y, tol(), true)) ? 'move' : 'default';
  }
  function up(ev) {
    fingers.delete(ev.pointerId);
    if (pinch) { if (!fingers.size) pinch = null; return; }
    if (!now || now.id !== ev.pointerId) return;
    const n = now;
    now = null;
    if (n.kind === 'pan') canvas.style.cursor = tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    if (n.kind === 'erase') { for (const id of n.rubbed) { const e = els.get(id); if (e && !e.isDeleted) remove(e); } end(); }
    if (n.kind === 'hide' && n.moved) hide(n.x0, n.y0, n.x, n.y);
    if (n.kind === 'ink') { put(stamp(n.e)); end(); }
    if (n.kind === 'shape') {
      if (n.moved && Math.max(n.e.width, n.e.height) * view.k > 4) { end(); chosen = new Set([n.e.id]); setTool('select'); wants = false; } else if (els.has(n.e.id)) { remove(els.get(n.e.id)); end(); }
    }
    if (n.kind === 'move' || n.kind === 'handle') {
      if (!n.moved && n.kind === 'move' && n.only && chosen.size > 1) chosen = new Set([n.only]);
      end();
      // Twice on a text: write in it. Twice beside everything: a new one.
    }
    if (!n.moved && ev.button === 0 && tool === 'select' && ['move', 'band'].includes(n.kind)) {
      if (ev.timeStamp - lastTap.at < 380 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 14) { const e = under(n.x0, n.y0); lastTap.at = 0; if (e && e.type === 'text') { chosen.clear(); write(e); } else if (!e && n.kind === 'band') write(make('text', n.x0, n.y0 - look.fontSize * 0.62), true); } else lastTap = { at: ev.timeStamp, x: ev.clientX, y: ev.clientY };
    }
    panel(); draw();
  }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', (ev) => { fingers.delete(ev.pointerId); if (!fingers.size) pinch = null; if (now && now.id === ev.pointerId) { if (now.kind === 'ink' || now.kind === 'move' || now.kind === 'handle') end(); now = null; draw(); } });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('wheel', (e) => {
    if (e.target.closest && e.target.closest('#menu, #style, #tools')) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) return zoomAt(view.k * Math.exp(-clamp(e.deltaY, -60, 60) * 0.008), e.clientX, e.clientY);
    view.x += (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) / view.k; view.y += (e.shiftKey && !e.deltaX ? 0 : e.deltaY) / view.k; placeText(); return draw();
  }, { passive: false });

  // ---- keys, the clipboard, files dropped ----
  const field = (t) => t && t.closest && t.closest('input, textarea');
  addEventListener('keydown', (e) => {
    if (field(e.target)) return;
    const mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
    if (e.key === ' ') { if (e.target.closest && e.target.closest('button')) return; space = true; canvas.style.cursor = 'grab'; e.preventDefault(); return; }
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (mod && k === 'y') { e.preventDefault(); redo(); } else if (mod && k === 'a') { e.preventDefault(); setTool('select'); chosen = new Set(order.map((x) => x.id)); panel(); draw(); } else if (mod && k === 'd') { e.preventDefault(); if (chosen.size) copyHere(); } else if (mod && (k === '0' || k === '+' || k === '=' || k === '-')) { e.preventDefault(); if (k === '0') zoomAt(1, innerWidth / 2, innerHeight / 2); else zoomAt(view.k * (k === '-' ? 0.8 : 1.25), innerWidth / 2, innerHeight / 2); } else if (mod || e.altKey) return;
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (chosen.size) { e.preventDefault(); wipe(); } } else if (e.key === 'Escape') { closeMenu(); chosen.clear(); setTool('select'); } else if (e.key.startsWith('Arrow') && chosen.size) { e.preventDefault(); const d = e.shiftKey ? 10 : 1, [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key]; for (const x of picked()) change(x, { x: x.x + dx, y: x.y + dy }); end(); } else if (e.shiftKey && e.code === 'Digit1') fit();
    else { const t = TOOLS.find((x) => x && x[2].toLowerCase() === k); if (t) { e.preventDefault(); toolButtons.get(t[0]).click(); } }
  });
  addEventListener('keyup', (e) => { if (e.key === ' ') { space = false; canvas.style.cursor = tool === 'select' ? 'default' : tool === 'hand' ? 'grab' : 'crosshair'; } });
  const COPIED = 'excalidraw/clipboard';
  const onCopy = (cut) => (e) => { if (field(e.target) || !chosen.size) return; e.preventDefault(); e.clipboardData.setData('text/plain', JSON.stringify({ type: COPIED, elements: forFile(picked()) })); if (cut) wipe(); };
  addEventListener('copy', onCopy(false)); addEventListener('cut', onCopy(true));
  addEventListener('paste', (e) => {
    if (field(e.target)) return;
    const files = [...(e.clipboardData.files || [])].filter((f) => f.type.startsWith('image/')), text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    if (files.length) return void addImages(files);
    if (!text) return;
    try { const j = JSON.parse(text); if (j && j.type === COPIED && Array.isArray(j.elements)) { const l = fromFile(j.elements), b = Draw.around(l), [x, y] = toBoard(innerWidth / 2, innerHeight / 2); if (b) insert(l, x - (b[0] + b[2]) / 2, y - (b[1] + b[3]) / 2); return; } } catch (_) { /* only text */ }
    const [x, y] = toBoard(innerWidth / 2, innerHeight / 2), t = make('text', 0, 0, { text: text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').slice(0, 20000) }), s = Draw.measure(t);
    put(stamp({ ...t, ...s, x: x - s.width / 2, y: y - s.height / 2 })); end(); setTool('select'); chosen = new Set([t.id]); panel(); draw();
  });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); const all = [...e.dataTransfer.files], im = all.filter((f) => f.type.startsWith('image/')), doc = all.find((f) => /\.(excalidraw|json)$/i.test(f.name)); if (im.length) addImages(im, toBoard(e.clientX, e.clientY)); else if (doc) openDoc(doc); });
  $('pick').onchange = () => { const f = [...$('pick').files]; $('pick').value = ''; addImages(f); };
  $('openFile').onchange = () => { const f = $('openFile').files[0]; $('openFile').value = ''; if (f) openDoc(f); };

  // ---- as a file: Excalidraw's own format, both ways ----
  const forFile = (l) => l.map(({ z, ...e }) => ({ ...e, groupIds: [], frameId: null, boundElements: null, link: null, locked: false, ...(e.type === 'text' ? { verticalAlign: 'top', containerId: null, originalText: e.text, autoResize: true } : {}), ...(e.type === 'arrow' ? { startBinding: null, endBinding: null, elbowed: false, lastCommittedPoint: null } : {}), ...(e.type === 'image' ? { crop: null } : {}) }));
  const fromFile = (l) => l.filter((e) => e && !e.isDeleted && ['rectangle', 'diamond', 'ellipse', 'line', 'arrow', 'freedraw', 'text', 'image'].includes(e.type) && Number.isFinite(e.x) && Number.isFinite(e.y) && (!Draw.LINES.includes(e.type) || (Array.isArray(e.points) && e.points.length && e.points.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])))))
    .map((e) => ({ angle: 0, strokeColor: INKS[0], backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, seed: rnd(), roundness: null, width: 0, height: 0, ...(e.type === 'freedraw' ? { simulatePressure: true } : {}), ...(e.type === 'text' ? { text: '', fontSize: 20, fontFamily: 5, textAlign: 'left', lineHeight: 1.25 } : {}), ...(e.type === 'image' ? { scale: [1, 1] } : {}), ...e, ...(e.type === 'freedraw' && !Array.isArray(e.pressures) ? { pressures: [], simulatePressure: true } : {}), ...(e.type === 'text' ? { text: String(e.text || '') } : {}) }));
  async function openDoc(f) {
    try {
      const j = JSON.parse(await f.text());
      if (!j || !Array.isArray(j.elements)) throw new Error();
      const l = fromFile(j.elements), files = j.files && typeof j.files === 'object' ? j.files : {}, ids = new Map();
      say('Opening…', 0, 1);
      for (const e of l) if (e.type === 'image' && !ids.has(e.fileId)) {
        const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(((files[e.fileId] || {}).dataURL) || '');
        if (!m) continue;
        try { let blob = new Blob([bytes(m[2])], { type: m[1] }), bmp = await createImageBitmap(blob); if (blob.size > 3e6 || !/png|jpeg|webp|gif/.test(m[1])) { const c = surface(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); blob = await toBlob(c, 'image/webp', 0.9); bmp = await createImageBitmap(blob); } ids.set(e.fileId, await keep(blob, bmp)); } catch (_) { /* left out */ }
      }
      const b = await TwinDesk.call('new', { title: f.name.replace(/\.[^.]+$/, '') });
      await openBoard(b.id);
      insert(l.filter((e) => e.type !== 'image' || ids.has(e.fileId)).map((e) => (e.type === 'image' ? { ...e, fileId: ids.get(e.fileId) } : e)));
      chosen.clear(); past = []; buttons(); panel(); fit(); hush();
    } catch (_) { say('That isn’t a drawing this can open. It opens .excalidraw files.'); }
  }
  const what = () => (chosen.size ? picked() : order);
  function area(l, pad) { const b = Draw.around(l), s = Math.max(...l.map(Draw.spill)) + pad; return [b[0] - s, b[1] - s, b[2] + s, b[3] + s]; }
  async function png() {
    const l = what(), a = area(l, 10), k = Math.min(2, 8000 / (a[2] - a[0]), 8000 / (a[3] - a[1])), c = surface((a[2] - a[0]) * k, (a[3] - a[1]) * k), x = c.getContext('2d');
    for (const e of l) if (e.type === 'image' && !image(e.fileId)) await load(e.fileId);
    x.fillStyle = paper(); x.fillRect(0, 0, c.width, c.height); x.setTransform(k, 0, 0, k, -a[0] * k, -a[1] * k);
    for (const e of l) Draw.element(x, e, { dark, paper: paper(), image });
    return toBlob(c, 'image/png');
  }
  const dataUrl = (b) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
  async function urls(l) { const m = new Map(); for (const e of l) if (e.type === 'image' && !m.has(e.fileId)) { if (!blobs.has(e.fileId)) await load(e.fileId); if (blobs.has(e.fileId)) m.set(e.fileId, await dataUrl(blobs.get(e.fileId))); } return m; }
  const title = () => (S.boards.find((b) => b.id === board) || {}).title || 'Board';
  async function give(kind, to) {
    if (!order.length) return say('There’s nothing on this board yet.');
    try {
      let blob;
      if (kind === 'png') blob = await png();
      else { const l = kind === 'svg' ? what() : order, u = await urls(l); blob = kind === 'svg' ? new Blob([Draw.svg(l, area(l, 10), { dark, paper: paper(), back: paper(), url: (id) => u.get(id) })]) : new Blob([JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://github.com/InukaAsith/twindesk-plugins', elements: forFile(l), appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files: Object.fromEntries([...u].map(([id, dataURL]) => [id, { id, mimeType: blobs.get(id).type, dataURL, created: Date.now() }])) }, null, 2)]); }
      const r = await parts(blob, (p) => TwinDesk.call('out', { ...p, kind, to, title: title() }));
      return say(r.copied ? 'Copied. Paste it anywhere, on your other devices too.' : `Saved: ${r.file.replace(/^.*[\\/]/, '')}`);
    } catch (e) { return say(e.message); }
  }

  // ---- the boards, and the rest of what it does ----
  const menu = $('menu');
  function closeMenu() { if (menu.hidden) return; menu.hidden = true; for (const b of [$('boards'), $('more')]) b.setAttribute('aria-expanded', 'false'); }
  function openMenu(at, kids) { menu.replaceChildren(...kids); menu.hidden = false; at.setAttribute('aria-expanded', 'true'); const r = at.getBoundingClientRect(); menu.style.top = `${r.bottom + 6}px`; menu.style.left = `${clamp(r.left, 12, Math.max(12, innerWidth - menu.offsetWidth - 12))}px`; }
  const item = (label, fn, o = {}) => { const b = el('button', `m${o.bad ? ' bad' : ''}`, el('span', 'w', label), o.side && el('span', 's', o.side)); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.disabled = !!o.off; if (o.now) b.setAttribute('aria-current', 'true'); b.onclick = () => { if (!o.stay) closeMenu(); fn(); }; return b; };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
  $('boards').onclick = () => {
    if (!menu.hidden) return closeMenu();
    finishText();
    return openMenu($('boards'), [...S.boards.map((b) => item(b.title, () => openBoard(b.id), { side: ago(b.updatedAt), now: b.id === board })), el('hr'),
      item('New board', async () => { try { await openBoard((await TwinDesk.call('new', {})).id); } catch (e) { say(e.message); } }), item('Rename…', rename, { stay: true, off: !board }), item('Delete…', askDelete, { stay: true, off: !board, bad: true })]);
  };
  function rename() {
    const i = el('input'), go = async () => { const t = i.value.trim(); closeMenu(); if (t && t !== title()) try { await TwinDesk.call('rename', { id: board, title: t }); } catch (e) { say(e.message); } }, ok = el('button', 'btn go', 'Rename'), no = el('button', 'btn', 'Cancel');
    i.type = 'text'; i.maxLength = 80; i.value = title(); i.setAttribute('aria-label', 'The board’s name'); i.onkeydown = (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') closeMenu(); }; ok.onclick = go; no.onclick = closeMenu;
    openMenu($('boards'), [i, el('div', 'two', ok, no)]); i.focus(); i.select();
  }
  function askDelete() {
    const ok = el('button', 'btn bad', 'Delete'), no = el('button', 'btn', 'Cancel'), id = board;
    ok.onclick = async () => { closeMenu(); try { await TwinDesk.call('delete', { id }); } catch (e) { say(e.message); } }; no.onclick = closeMenu;
    openMenu($('boards'), [el('p', '', `Delete “${title()}”? It’s deleted on your other devices too, and can’t be brought back.`), el('div', 'two', ok, no)]); no.focus();
  }
  $('more').onclick = () => {
    if (!menu.hidden) return closeMenu();
    finishText();
    const some = chosen.size > 0, l = [item('Add an image…', () => $('pick').click())];
    if (S.can.screen) l.push(item('Add a picture of the screen', async () => { try { say('Waiting for the picture…', 0, 1); const r = await TwinDesk.call('screen', {}); hush(); place(r.id, r.width, r.height); } catch (e) { say(/not allowed/.test(e.message) ? 'The screen wasn’t allowed.' : e.message); } }));
    l.push(el('hr'));
    if (S.can.copy) l.push(item(some ? 'Copy what’s chosen as a picture' : 'Copy as a picture', () => give('png', 'copy')));
    if (S.can.save) l.push(item('Save as PNG', () => give('png')), item('Save as SVG', () => give('svg')), item('Save as an Excalidraw file', () => give('excalidraw')));
    l.push(item('Open an Excalidraw file…', () => $('openFile').click()), el('hr'), item('Show all of the board', () => fit()), item('Clear the board', () => { for (const e of [...order]) remove(e); chosen.clear(); end(); panel(); say('Cleared.', 6000, 0, ['Undo', undo]); }, { off: !order.length, bad: true }));
    return openMenu($('more'), l);
  };
  addEventListener('pointerdown', (e) => { if (!menu.hidden && !e.target.closest('#menu, #boards, #more')) closeMenu(); }, true);
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); canvas.focus(); } });
  $('undo').onclick = undo; $('redo').onclick = redo;
  $('in').onclick = () => zoomAt(view.k * 1.25, innerWidth / 2, innerHeight / 2); $('out').onclick = () => zoomAt(view.k * 0.8, innerWidth / 2, innerHeight / 2); $('zoom').onclick = () => fit();

  let sayTimer = 0;
  function say(text, ms = 4200, stay = 0, act = null) { $('sayText').textContent = text; $('say').hidden = false; $('sayDo').hidden = !act; if (act) { $('sayDo').textContent = act[0]; $('sayDo').onclick = () => { hush(); act[1](); }; } clearTimeout(sayTimer); if (!stay) sayTimer = setTimeout(hush, ms); }
  const hush = () => { clearTimeout(sayTimer); $('say').hidden = true; };

  async function openBoard(id) {
    finishText();
    if (board && board !== id) { views.set(board, view); await flush(); }
    if (board === id && known) return;
    board = id; known = 0; els = new Map(); order = []; chosen.clear(); past = []; future = []; waiting.clear(); step = null; now = null;
    const b = S.boards.find((x) => x.id === id); if (b) $('name').textContent = b.title;
    await pull(); // (a pull that is running takes the new board next)
    while (pulling) await new Promise((r) => { setTimeout(r, 15); });
    if (board !== id) return;
    if (views.has(id)) { view = views.get(id); draw(); } else fit(1);
    buttons(); panel();
  }

  let making = false;
  async function onState(s) {
    if (!s) return;
    S = { ...S, ...s };
    if (S.pics !== picsSeen) { picsSeen = S.pics; for (const [id, x] of images) if (x === 0) images.delete(id); draw(); }
    const mine = S.boards.find((b) => b.id === board), n = S.shared.length;
    $('who').textContent = S.phone ? '' : S.syncing ? 'Syncing…' : n ? `Shared with ${n > 2 ? `${n} computers` : S.shared.join(' and ')}` : S.off.length ? `Not on ${S.off.join(' and ')} yet` : '';
    if (mine) { $('name').textContent = mine.title; if (mine.rev > known) pull(); return; }
    if (making) return;
    making = true;
    try {
      if (S.boards.length) await openBoard(S.boards[0].id);
      else { board = ''; await openBoard((await TwinDesk.call('new', {})).id); }
    } catch (e) { say(e.message); } finally { making = false; }
  }

  // ---- in TwinDesk's own look ----
  function dress(d) {
    const app = TwinDesk.look || null; // on a phone: {dark, accent}
    dark = app ? app.dark : d ? !!d.dark : matchMedia('(prefers-color-scheme: dark)').matches;
    const r = document.documentElement, v = (d && d.vars) || {}, own = /[?&]accent=(%23|#)?([0-9a-f]{6})/i.exec(location.search);
    r.classList.toggle('dark', dark);
    for (const [k, x] of Object.entries({ '--fg': v['--text'], '--mut': v['--muted'], '--line': v['--line'], '--ctl': v['--control'], '--acc': v['--accent'] || (app && app.accent) || (own && `#${own[2]}`), '--bad': v['--bad'] })) if (x) r.style.setProperty(k, x);
    if (d && d.font) document.body.style.fontFamily = d.font;
    panel(); draw();
  }
  async function theme() { let d = null; if (!TwinDesk.phone) try { d = await TwinDesk.call('theme'); } catch (_) { /* its own, then */ } dress(d && d.vars && d.vars['--text'] ? d : null); }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(theme, 300));
  addEventListener('focus', theme);
  addEventListener('resize', () => { placeText(); panel(); draw(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { finishText(); flush(); } else theme(); });

  $('hint').append(el('b', '', 'Draw something'), TOUCH ? 'It shows on your computer as you draw. Move and zoom with two fingers.' : 'It shows on your other devices as you draw. Paste or drop an image to mark it up.');
  // Back on a phone: out of what is open, before out of the page.
  if (TwinDesk.phone) TwinDesk.phone.onBack(() => {
    if (!menu.hidden) { closeMenu(); return true; }
    if (writing) { finishText(); return true; }
    if (chosen.size) { chosen.clear(); panel(); draw(); return true; }
    if (wants && !$('style').hidden) { panel(false); return true; }
    return false;
  });
  buttons(); dress(null); setTool('pen'); theme();
  if (document.fonts) for (const t of ['a', 'é', 'ž']) document.fonts.load('20px Excalifont', t).then(draw, () => {});
  TwinDesk.onState(onState);
})();
