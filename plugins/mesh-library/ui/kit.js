// Media Library. GPL-3.0, see LICENSE.
// What every part of the page uses: elements, icons, words for times and sizes, menus, questions and notes. The parts meet
// in one object, ML: kit.js makes it, then manage, pages, queue and stage add theirs, and app.js starts it all.
'use strict';
const ML = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, o = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) { if (k === 'text') e.textContent = v; else if (k === 'cls') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'role') e[k] = v; else e.setAttribute(k, v); }
    e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return e;
  };
  const svg = (d, cls = 'ico') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
  const I = {
    home: 'M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z', note: 'M9 18V6l10-2v12M9 18a2.5 2 0 1 1-5 0a2.5 2 0 1 1 5 0zM19 16a2.5 2 0 1 1-5 0a2.5 2 0 1 1 5 0z', disc: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0zM14.5 12a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0z',
    person: 'M16 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0zM4 20.5c.6-4 3.8-6 8-6s7.4 2 8 6', genre: 'M4 4h7l9 9-7 7-9-9zM8.2 8.2h.01', year: 'M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8', film: 'M4 6h16v12H4zM8 6v12M16 6v12M4 10h4M4 14h4M16 10h4M16 14h4',
    dir: 'M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', down: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14', list: 'M4 6h16M4 12h16M4 18h10', pc: 'M4 5h16v11H4zM9 20h6M12 16v4', phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2',
    gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', heart: 'M12 20C5 15.5 3 12 3 8.8A4.6 4.6 0 0 1 7.6 4.2c1.9 0 3.4 1 4.4 2.6 1-1.6 2.5-2.6 4.4-2.6A4.6 4.6 0 0 1 21 8.8C21 12 19 15.5 12 20z',
    dots: 'M6 12h.01M12 12h.01M18 12h.01', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', enqueue: 'M4 6h16M4 11.5h16M4 17h7M17 14v7M13.5 17.5h7', play: 'M8 5v14l11-7z', pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', mix: 'M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M18 4l3 3-3 3M18 14l3 3-3 3',
    left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', chev: 'M6 9.5l6 6 6-6', grip: 'M9 7h.01M15 7h.01M9 12h.01M15 12h.01M9 17h.01M15 17h.01', vol: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  };
  const time = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const long = (s) => { const h = s / 3600; return h >= 48 ? `${Math.round(h / 24).toLocaleString()} days` : h >= 1 ? `${Math.floor(h)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`; };
  const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
  const many = (n, one, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
  const cover = (id) => `td-stream://mesh-library/cover/${id}`;
  // name: for one without a picture, its first letters on a colour of its own
  const art = (id, d = I.note, cls = '', name = '') => {
    const all = String(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean), named = all.filter((x) => !/^\d/.test(x)), w = named.length ? named : all, a = el('div', { cls: `art ${cls}` }, w.length ? el('b', { text: (w.length > 1 ? w[0][0] + w[1][0] : [...w[0]].slice(0, 2).join('')).toUpperCase() }) : svg(d));
    if (w.length) { let h = 7; for (const c of w.join(' ').toLowerCase()) h = (h * 31 + c.codePointAt(0)) % 9973; a.classList.add('named'); a.style.setProperty('--h', h % 360); }
    if (id) { const i = new Image(); i.alt = ''; i.draggable = false; i.onload = () => a.replaceChildren(i); i.src = cover(id); }
    return a;
  };
  // The words looked for, marked in a text: accents and capitals don't matter, as in the search.
  const fold = (s) => [...s].map((c) => (c.normalize('NFD')[0] || c).toLowerCase()[0] || c);
  function mark(text, q) {
    text = String(text || ''); const words = fold(String(q || '')).join('').split(/[^\p{L}\p{N}]+/u).filter(Boolean); if (!words.length || !text) return [text];
    const c = [...text], f = fold(text), on = new Array(c.length).fill(false), all = f.join('');
    if (all.length === c.length) for (const w of words) for (let i = all.indexOf(w); i >= 0; i = all.indexOf(w, i + 1)) for (let k = 0; k < w.length; k++) on[i + k] = true;
    const out = []; for (let i = 0; i < c.length;) { let k = i; while (k < c.length && on[k] === on[i]) k++; const t = c.slice(i, k).join(''); out.push(on[i] ? el('mark', { text: t }) : t); i = k; }
    return out;
  }

  let toastEnd = null;
  // act: [words, what it does], a button in the note
  function toast(text, bad, act) {
    const t = $('toast'); t.replaceChildren(el('span', { text }), ...(act ? [el('button', { type: 'button', text: act[0], onclick: () => { t.hidden = true; run(Promise.resolve(act[1]())); } })] : []));
    t.className = bad ? 'bad' : ''; t.hidden = false; clearTimeout(toastEnd); toastEnd = setTimeout(() => { t.hidden = true; }, bad || act ? 6000 : 2800);
  }
  const run = async (p) => { try { return await p; } catch (e) { toast(e.message, true); return undefined; } };
  const lib = (call, ...args) => TwinDesk.call('lib', { call, args });

  // ---- menus: [words, what it does, danger], '-' a line, {t, s, on, icon, fn} with a second line and a tick, {head} a title ----
  let opener = null;
  function menu(where, items) {
    const m = $('menu'); closeMenu(); const at = where.getBoundingClientRect ? where : null; opener = at;
    items = items.filter(Boolean).filter((x, i, l) => x !== '-' || (i > 0 && i < l.length - 1 && l[i + 1] !== '-'));
    const go = (fn) => () => { closeMenu(true); run(Promise.resolve(fn())); };
    m.replaceChildren(...items.map((x) => (x === '-' ? el('hr') : x.head ? el('div', { cls: 'mhead', text: x.head }) : Array.isArray(x) ? el('button', { type: 'button', role: 'menuitem', cls: x[2] ? 'danger' : '', text: x[0], onclick: go(x[1]) })
      : el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(!!x.on), cls: `two${x.on ? ' on' : ''}`, onclick: go(x.fn) }, x.icon ? svg(x.icon) : null, el('span', { cls: 'w' }, el('span', { cls: 'one', text: x.t }), x.s ? el('span', { cls: 'one small muted', text: x.s }) : null)))));
    m.hidden = false;
    const b = at ? at.getBoundingClientRect() : { left: where.clientX, right: where.clientX, top: where.clientY, bottom: where.clientY }, r = m.getBoundingClientRect();
    m.style.left = `${Math.max(6, Math.min(innerWidth - r.width - 6, at ? b.right - r.width : b.left))}px`;
    m.style.top = `${Math.max(6, b.bottom + 4 + r.height > innerHeight - 6 && b.top - r.height - 4 > 6 ? b.top - r.height - 4 : Math.min(innerHeight - r.height - 6, b.bottom + 4))}px`;
    const f = m.querySelector('button'); if (f) f.focus({ preventScroll: true });
  }
  function closeMenu(back) { const m = $('menu'); if (m.hidden) return; m.hidden = true; if (back === true && opener && opener.isConnected) opener.focus({ preventScroll: true }); }

  // ---- questions ----
  function dialog(title, kids, foot) { const d = $('dlg'); $('form').replaceChildren(el('h3', { text: title }), ...kids, el('div', { cls: 'foot' }, ...foot)); if (!d.open) d.showModal(); return d; }
  const no = (t = 'Cancel') => el('button', { cls: 'btn', type: 'button', text: t, onclick: () => $('dlg').close() });
  const yes = (t, fn, bad) => el('button', { cls: `btn ${bad ? 'danger' : 'primary'}`, type: 'submit', text: t, onclick: (e) => { e.preventDefault(); $('dlg').close(); run(Promise.resolve(fn())); } });
  const sure = (title, text, t, fn) => dialog(title, [el('p', { text })], [no(), yes(t, fn, true)]);
  function ask(title, value, t, fn) { const i = el('input', { type: 'text', value, maxLength: 100, 'aria-label': 'Name' }); i.style.width = '100%'; dialog(title, [i], [no(), yes(t, () => { if (i.value.trim()) return fn(i.value.trim()); return null; })]); i.select(); }

  const btn = (t, fn, cls = '', icon) => el('button', { cls: `btn ${cls}`, type: 'button', onclick: (e) => run(Promise.resolve(fn(e))) }, icon ? svg(icon, `ico${icon === I.play ? ' fill' : ''}`) : null, el('span', { text: t }));
  const icon = (d, label, fn, cls = 'small') => el('button', { cls: `icon-btn ${cls}`, type: 'button', 'aria-label': label, title: label, onclick: (e) => { e.stopPropagation(); run(Promise.resolve(fn(e))); } }, svg(d, `ico${d === I.dots || d === I.grip ? ' dots' : d === I.play || d === I.pause ? ' fill' : ''}`));
  // What this page remembers for itself; without it, it starts as new.
  const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem(`ml.${k}`); localStorage.setItem(`ml.${k}`, v); } catch (_) { /* not allowed here */ } return null; };

  // ---- songs carried with the mouse: to the queue or a playlist. {ids: () => a promise of them, n, title, from: its place in the queue} ----
  let drag = null;
  function carry(e, o) {
    drag = o; ML.drag = o; e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('application/x-mesh-library', '1');
    const g = $('ghost'); g.replaceChildren(svg(I.note), el('span', { cls: 'one', text: o.n > 1 ? `${many(o.n, 'song')}` : o.title })); e.dataTransfer.setDragImage(g, -12, 10);
    setTimeout(() => { if (drag === o) { document.body.classList.add('carrying'); ML.carrying(true); } }, 0);
  }
  function dropped() { if (!drag) return; drag = null; ML.drag = null; document.body.classList.remove('carrying'); ML.carrying(false); }
  document.addEventListener('dragend', dropped);
  document.addEventListener('drop', () => setTimeout(dropped, 0)); // the row it came from may be gone: no dragend then
  return { $, el, svg, I, time, long, size, many, cover, art, mark, toast, run, lib, menu, closeMenu, dialog, no, yes, sure, ask, btn, icon, keep, carry, S: null, V: null, drag: null };
})();
