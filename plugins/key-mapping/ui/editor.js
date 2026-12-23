// TwinDesk plugins. GPL-3.0, see LICENSE.
// The editor in a phone's window: the picture made smaller beside a panel, the scheme's controls on it. Controls are
// dragged on, moved and made bigger; a key pressed is the chosen control's. It changes a copy: Save sends it to main.js,
// which checks it (lib/model.js) and keeps it. Loaded when the editor is opened, gone when it closes.
//   layer.data {app, title, list, id, scheme, kinds, steps, ways, labels, templates, max, fingers, rules, prefs, typeLabel}
/* global layer */
'use strict';

const D = layer.data;
const EITHER = { ControlLeft: 'Ctrl', ControlRight: 'Ctrl', ShiftLeft: 'Shift', ShiftRight: 'Shift', AltLeft: 'Alt', AltRight: 'Alt', MetaLeft: 'Meta', MetaRight: 'Meta' };
const ELSE = ['Mouse0', 'Mouse2', 'Mouse1', 'Mouse3', 'Mouse4', 'WheelUp', 'WheelDown', ...Object.keys(D.labels).filter((k) => /^Pad(\d|L|R)/.test(k))];
const PANEL = 300;
const ICONS = { // 24 by 24
  tap: 'M12 5a7 7 0 1 0 .01 0z M12 10.5a1.5 1.5 0 1 0 .01 0z', repeat: 'M12 8a4 4 0 1 0 .01 0z M4.5 8.5A8.5 8.5 0 0 1 19 7 M19.5 15.5A8.5 8.5 0 0 1 5 17 M19 3.5V7h-3.5 M5 20.5V17h3.5',
  dpad: 'M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z', aim: 'M12 6a6 6 0 1 0 .01 0z M12 2.5V9 M12 15v6.5 M2.5 12H9 M15 12h6.5', look: 'M2.5 12S6 6 12 6s9.5 6 9.5 6S18 18 12 18 2.5 12 2.5 12z M12 9.5a2.5 2.5 0 1 0 .01 0z',
  swipe: 'M4 12h15 M14.5 7l5 5-5 5 M4 8v8', zoom: 'M14 10l6-6 M15.5 4H20v4.5 M10 14l-6 6 M8.5 20H4v-4.5', rotate: 'M19.5 12A7.5 7.5 0 1 1 17 6.4 M17.5 2.5v4.5H13', walk: 'M12 3v18 M3 12h18 M9.5 5.5L12 3l2.5 2.5 M9.5 18.5L12 21l2.5-2.5 M5.5 9.5L3 12l2.5 2.5 M18.5 9.5L21 12l-2.5 2.5',
  skill: 'M12 3.5a8.5 8.5 0 1 0 .01 0z M12 12l4.5-4.5 M13 7.5h3.5V11', edge: 'M4 4h16v16H4z M12 7v3 M12 14v3 M7 12h3 M14 12h3', scroll: 'M8 3.5h8a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4z M12 8v8 M9.5 10L12 7.5l2.5 2.5 M9.5 14l2.5 2.5 2.5-2.5', script: 'M8.5 7L3.5 12l5 5 M15.5 7l5 5-5 5 M13.5 5l-3 14',
  new: 'M12 5v14 M5 12h14', copy: 'M9 9h10v11H9z M15 9V4H5v11h4', rename: 'M4 20h4L19 9l-4-4L4 16z', delete: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13', import: 'M12 4v11 M7.5 10.5L12 15l4.5-4.5 M4 20h16', export: 'M12 15V4 M7.5 8.5L12 4l4.5 4.5 M4 20h16', folder: 'M3.5 6h6l2 2.5h9V19h-17z',
  undo: 'M8.5 5L4 9.5 8.5 14 M4 9.5h10a5.5 5.5 0 0 1 0 11h-3', redo: 'M15.5 5L20 9.5 15.5 14 M20 9.5H10a5.5 5.5 0 0 0 0 11h3', hide: 'M8 5l7 7-7 7', close: 'M6 6l12 12 M18 6L6 18',
};

// ---- small things ----

const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
const iconButton = (name, title, fn) => { const b = el('button', { className: 'tdkm-ib', title }, [icon(name)]); b.setAttribute('aria-label', title); b.onclick = fn; return b; };
const button = (text, fn, cls = '') => { const b = el('button', { className: `tdkm-btn ${cls}`, textContent: text }); b.onclick = fn; return b; };
const label = (v) => String(v || '').split('+').map((p) => D.labels[p] || p).join(' + ');
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const round = (v) => Math.round(v * 10000) / 10000;
const json = (v) => JSON.stringify(v);
const send = (t, o) => layer.send({ t, ...o });
const kind = (c) => D.kinds[c.type];

// ---- what is being edited ----

let doc = null; // the scheme, a copy
let id = '';
let list = D.list;
let kept = ''; // as it was saved
let undos = [], redos = [], same = '';
let way = 'landscape';
let sel = -1;
const here = () => (doc ? doc[way] : []);
const cur = () => here()[sel] || null;
const dirty = () => !!doc && json(doc) !== kept;

// One change. key: changes with the same one in a row (a slider pulled, an arrow held) are one step back.
function change(fn, key = '') {
  if (!doc) return;
  const was = json(doc);
  fn();
  if (json(doc) === was) return;
  if (!key || key !== same) { undos.push(was); if (undos.length > 100) undos.shift(); }
  redos = []; same = key;
  draw();
}
function step(from, to) {
  if (!from.length) return;
  to.push(json(doc));
  doc = JSON.parse(from.pop());
  same = '';
  if (sel >= here().length) sel = -1;
  stopHearing();
  drawAll();
}
const undo = () => step(undos, redos), redo = () => step(redos, undos);

function fresh(type, x, y) {
  const k = D.kinds[type], c = { type, x: round(clamp(x)), y: round(clamp(y)) };
  for (const [n, , , def] of k.keys) c[n] = def || '';
  for (const f of k.fields) c[f.k] = f.def;
  for (const p of k.points || []) c[p.k] = { x: p.def[0], y: p.def[1] };
  if (k.steps) c.steps = [{ do: 'tap', x: c.x, y: c.y, ms: 50 }];
  return c;
}
function add(c) {
  if (!doc) return;
  if (here().length >= D.max) { say(`Up to ${D.max} controls`, true); return; }
  change(() => { here().push(c); sel = here().length - 1; });
  select(sel);
}
function duplicate() {
  const c = cur();
  if (c) add({ ...JSON.parse(json(c)), x: round(clamp(c.x + 0.03)), y: round(clamp(c.y + 0.05)) });
}
function remove() {
  if (!cur()) return;
  stopHearing();
  change(() => { here().splice(sel, 1); });
  select(-1);
}

// ---- the window ----

const root = el('div', { className: 'tdkm-ed' });
const over = el('div', { className: 'tdkm-over' });
over.setAttribute('role', 'group');
over.setAttribute('aria-label', 'Controls on the picture');
const panel = el('div', { className: 'tdkm-panel' });
panel.setAttribute('role', 'region');
panel.setAttribute('aria-label', 'Key mapping');
const showBtn = button('Show the panel', () => { hidden = false; place(); }, 'tdkm-show');
root.append(over, panel, showBtn);
layer.root.append(root);
// What happens in here is not the phone window's: it would send keys to the phone and take the focus.
for (const n of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'pointermove', 'contextmenu', 'wheel', 'beforeinput', 'input']) root.addEventListener(n, (e) => e.stopPropagation());

const stage = document.getElementById('stage'), canvas = document.getElementById('screen');
let hidden = false;
let P = { w: 1, h: 1, s: 1 }; // the picture as shown, in pixels, and its shorter side
// The picture is made smaller by a transform: its own size stays, so an app's window isn't told to turn or resize.
function place() {
  const W = stage.offsetWidth, H = stage.offsetHeight, cw = canvas.offsetWidth || W, ch = canvas.offsetHeight || H;
  const beside = Math.min(1, (W - PANEL) / cw, H / ch), low = Math.min(400, Math.round(H * 0.52)), under = Math.min(1, W / cw, (H - low) / ch);
  const side = beside >= under;
  const k = hidden ? 1 : Math.max(0.05, side ? beside : under);
  const aw = hidden || !side ? W : W - PANEL, ah = hidden || side ? H : H - low;
  stage.style.transformOrigin = '0 0';
  stage.style.transform = `translate(${(aw - k * W) / 2}px, ${(ah - k * H) / 2}px) scale(${k})`;
  Object.assign(panel.style, side ? { left: `${stage.offsetLeft + W - PANEL}px`, top: `${stage.offsetTop}px`, width: `${PANEL}px`, height: `${H}px` } : { left: `${stage.offsetLeft}px`, top: `${stage.offsetTop + H - low}px`, width: `${W}px`, height: `${low}px` });
  panel.classList.toggle('low', !side);
  panel.hidden = hidden;
  showBtn.hidden = !hidden;
  const r = layer.canvasRect;
  P = { w: r.width || 1, h: r.height || 1, s: Math.min(r.width, r.height) || 1 };
  Object.assign(over.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
  drawItems();
}
const px = (d) => (d * P.s) / P.w, py = (d) => (d * P.s) / P.h;

// ---- the controls on the picture ----

const at = (e, x, y) => { e.style.left = `${x}px`; e.style.top = `${y}px`; return e; };
const rad = (a) => (a * Math.PI) / 180;
function chipSpot(c, spec) {
  const w = spec[2];
  if (!w || !w.r) return [0, 0];
  const r = (typeof w.r === 'number' ? w.r : c[w.r]) * P.s, a = rad((typeof w.at === 'string' ? c[w.at] : w.at) + (w.turn || 0));
  return [r * Math.cos(a), r * Math.sin(a)];
}
const lengthOf = (c) => ('r' in c ? 'r' : 'range' in c ? 'range' : ''); // what the handle changes
const name = (c) => { const k = kind(c), keys = k.keys.map(([n]) => c[n]).filter(Boolean).map(label).join(', '); return `${k.label}${keys ? `: ${keys}` : ', no key yet'}`; };

function drawItems() {
  const focus = over.contains(document.activeElement);
  const twice = new Set(clashes().flatMap((x) => x.at));
  over.replaceChildren(...here().map((c, i) => {
    const k = kind(c), on = i === sel;
    const box = el('div', { className: `tdkm-item ${c.type}${on ? ' on' : ''}`, tabIndex: 0 });
    box.setAttribute('role', 'button');
    box.setAttribute('aria-label', name(c));
    box.setAttribute('aria-pressed', String(on));
    box.dataset.i = i;
    at(box, c.x * P.w, c.y * P.h);
    const ring = (r, cls) => { const e = at(el('div', { className: `tdkm-ring ${cls || ''}` }), 0, 0); e.style.width = e.style.height = `${2 * r * P.s}px`; box.append(e); };
    const len = lengthOf(c);
    if ('r' in c) ring(c.r);
    if (on && 'range' in c) ring(c.range, 'dash');
    if (c.type === 'dpad' && (c.fast || c.double)) ring(c.far, 'dash');
    if (c.type === 'swipe') { const l = el('div', { className: 'tdkm-line' }); l.style.width = `${c.r * P.s}px`; l.style.transform = `rotate(${c.angle}deg)`; box.append(l); }
    const own = k.keys.length === 1 && !k.keys[0][2]; // its one key is in its middle
    if (!own) box.append(at(el('div', { className: 'tdkm-mid' }, [icon(c.type)]), 0, 0));
    for (const spec of k.keys) {
      const [n] = spec;
      if (spec[2] && spec[2].to) continue;
      const hearing = on && ear && ear.k === n;
      if (!c[n] && !hearing && !(own && n === 'key')) continue;
      let [x, y] = chipSpot(c, spec);
      if (!own && !spec[2]) y = 24; // under the middle
      if (own) y = 23 * (here().slice(0, i).filter((o) => o.x === c.x && o.y === c.y && kind(o).keys.length === 1).length % 4); // two at one place, a key and a controller's button: both seen
      box.append(at(el('div', { className: `tdkm-chip${twice.has(`${i}.${n}`) ? ' twice' : ''}${hearing ? ' hear' : ''}`, textContent: hearing ? '…' : c[n] ? label(c[n]) : '?' }), x, y));
    }
    if (own && c.type !== 'tap') box.append(at(el('div', { className: 'tdkm-tag' }, [icon(c.type)]), 14, 13));
    if (on && len) {
      const a = rad('angle' in c ? c.angle : -45), h = at(el('div', { className: 'tdkm-handle', title: 'Size' }), c[len] * P.s * Math.cos(a), c[len] * P.s * Math.sin(a));
      h.dataset.drag = 'size';
      box.append(h);
    }
    // Its other places: a fire button, a character, a script's touches.
    const spots = (k.points || []).map((p) => ({ p: c[p.k], n: p.k, text: p.label, key: (k.keys.find((x) => x[2] && x[2].to === p.k) || [])[0] }))
      .filter((s) => (s.key ? c[s.key] : on)).map((s) => ({ ...s, text: s.key ? `${s.text}: ${label(c[s.key])}` : s.text, bad: s.key && twice.has(`${i}.${s.key}`) }));
    if (on && c.steps) c.steps.forEach((s, j) => { if ('x' in s) spots.push({ p: s, n: `step${j}`, text: String(j + 1) }); });
    for (const s of spots) {
      const e = at(el('div', { className: `tdkm-chip tdkm-spot${s.bad ? ' twice' : ''}`, textContent: s.text }), (s.p.x - c.x) * P.w, (s.p.y - c.y) * P.h);
      e.dataset.drag = s.n;
      box.append(e);
    }
    return box;
  }));
  if (focus && sel >= 0 && over.children[sel]) over.children[sel].focus({ preventScroll: true });
}

// The same key for two things → [{key, at: ['index.name'], text}]
function clashes() {
  const by = new Map();
  here().forEach((c, i) => { for (const [n, what] of kind(c).keys) if (c[n]) { if (!by.has(c[n])) by.set(c[n], []); by.get(c[n]).push({ i, n, c, what }); } });
  const out = [];
  for (const [key, l] of by) {
    if (l.length < 2 || l.every((x) => x.c.type === 'skill' && x.n === 'cancel')) continue; // one key cancels them all
    out.push({ key, at: l.map((x) => `${x.i}.${x.n}`), text: `${label(key)} is used twice: ${l.map((x) => (kind(x.c).keys.length > 1 ? `${kind(x.c).label} (${x.what})` : kind(x.c).label)).join(', ')}` });
  }
  return out;
}

function select(i, focus = true) {
  if (i !== sel) stopHearing();
  sel = i;
  drawAll();
  if (focus) (over.children[i] || panel).focus({ preventScroll: true });
}

let drag = null;
const spot = (e) => { const r = over.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height), dx: e.clientX - r.left, dy: e.clientY - r.top }; };
over.addEventListener('pointerdown', (e) => {
  closeMenu();
  if (ear && ear.asked && e.button) { e.preventDefault(); heard(`Mouse${e.button}`); return; }
  const item = e.target.closest('.tdkm-item');
  if (!item) { if (!e.button) select(-1); return; }
  const i = Number(item.dataset.i);
  if (i !== sel || !ear) select(i);
  if (e.button) return;
  e.preventDefault();
  over.setPointerCapture(e.pointerId);
  const p = spot(e), c = cur();
  drag = { what: e.target.dataset.drag || 'move', from: json(c), dx: p.x - c.x, dy: p.y - c.y, x: e.clientX, y: e.clientY, key: `drag${Math.random()}` };
});
over.addEventListener('pointermove', (e) => {
  if (!drag || !cur()) return;
  if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
  drag.on = true;
  const p = spot(e), was = JSON.parse(drag.from);
  change(() => {
    const c = cur();
    if (drag.what === 'move') { c.x = round(clamp(p.x - drag.dx)); c.y = round(clamp(p.y - drag.dy)); }
    else if (drag.what === 'size') {
      const x = p.dx - c.x * P.w, y = p.dy - c.y * P.h, k = lengthOf(c), f = kind(c).fields.find((v) => v.k === k);
      c[k] = round(clamp(Math.hypot(x, y) / P.s, f.min, f.max));
      if (c.type === 'dpad') c.far = round(clamp(was.far * (c.r / was.r), c.r, 1));
      if ('angle' in c) { const a = Math.round((Math.atan2(y, x) * 180) / Math.PI); c.angle = [-180, -135, -90, -45, 0, 45, 90, 135, 180].find((v) => Math.abs(v - a) < 5) ?? a; }
    } else { const q = /^step/.test(drag.what) ? c.steps[Number(drag.what.slice(4))] : c[drag.what]; if (q) { q.x = round(p.x); q.y = round(p.y); } }
  }, drag.key);
});
const dropped = () => { if (drag && drag.on) { same = ''; drawPanel(); } drag = null; };
over.addEventListener('pointerup', dropped);
over.addEventListener('pointercancel', dropped);
over.addEventListener('contextmenu', (e) => { e.preventDefault(); const item = e.target.closest('.tdkm-item'); if (item && !(ear && ear.asked)) { select(Number(item.dataset.i)); menuFor(e.clientX, e.clientY); } });
over.addEventListener('focusin', (e) => { const i = Number(e.target.dataset && e.target.dataset.i); if (Number.isInteger(i) && i !== sel) { sel = i; stopHearing(); drawAll(); } });
over.addEventListener('wheel', (e) => { if (ear && ear.asked && e.deltaY) { e.preventDefault(); heard(e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); } }, { passive: false });

// ---- a menu, and a question ----

let menu = null;
function closeMenu() { if (menu) { menu.remove(); menu = null; } }
function openMenu(x, y, items) {
  closeMenu();
  menu = el('div', { className: 'tdkm-menu' }, items.map(([text, fn, cls]) => button(text, () => { closeMenu(); fn(); }, cls || '')));
  menu.setAttribute('role', 'menu');
  for (const b of menu.children) b.setAttribute('role', 'menuitem');
  root.append(menu);
  at(menu, clamp(x, 4, window.innerWidth - menu.offsetWidth - 4), clamp(y, 4, window.innerHeight - menu.offsetHeight - 4));
  menu.firstChild.focus();
}
root.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
function menuFor(x, y) {
  const c = cur(), k = kind(c);
  openMenu(x, y, [
    ...k.keys.slice(0, 5).map(([n, what]) => [c[n] ? `Change ${what.toLowerCase()} (${label(c[n])})` : `Set ${what.toLowerCase()}`, () => hear(n)]),
    ['More options', () => { hidden = false; place(); drawPanel(); const f = panel.querySelector('.tdkm-opts input, .tdkm-opts select, .tdkm-opts button'); if (f) f.focus(); }],
    ['Duplicate', duplicate], ['Delete', remove, 'danger'],
  ]);
}
let asking = null;
function ask(text, answers) {
  if (asking) asking.remove();
  const done = (fn) => () => { asking.remove(); asking = null; fn(); };
  asking = el('div', { className: 'tdkm-ask' }, [el('div', { className: 'tdkm-box' }, [el('p', { textContent: text }), el('div', { className: 'tdkm-row' }, answers.map(([t, fn, cls]) => button(t, done(fn), cls)))])]);
  asking.setAttribute('role', 'alertdialog');
  asking.setAttribute('aria-label', text);
  root.append(asking);
  asking.querySelector('button:last-child').focus();
}
let then = null; // after a save that went well
function safe(fn) { // what would lose changes
  if (!dirty()) { fn(); return; }
  ask('Save the changes first?', [['Discard', fn, 'danger'], ['Keep editing', () => {}], ['Save', () => { then = fn; save(); }, 'primary']]);
}
const close = () => safe(() => send('close'));
const save = () => { if (doc) send('save', { id, scheme: doc }); };

// ---- a key for a control ----
// Asked for (its button pressed): anything goes, the mouse and a controller too. Else a letter or so pressed while a control
// is chosen is its key.

let ear = null; // {k, asked, parts, queue}
let looking = 0;
function hear(k, queue = []) {
  stopHearing();
  ear = { k, asked: true, parts: [], queue };
  const was = pads();
  const look = () => { // a controller has no events
    const now = pads(), hit = now.find((p) => !was.includes(p));
    if (hit) { heard(hit); return; }
    was.splice(0, was.length, ...was.filter((p) => now.includes(p)));
    looking = requestAnimationFrame(look);
  };
  if (navigator.getGamepads) looking = requestAnimationFrame(look);
  drawAll();
}
function stopHearing() { if (looking) cancelAnimationFrame(looking); looking = 0; ear = null; }
function pads() {
  const out = [];
  for (const g of navigator.getGamepads ? navigator.getGamepads() : []) {
    if (!g || !g.connected) continue;
    g.buttons.forEach((b, i) => { if (i < 17 && b.value > 0.5) out.push(`Pad${i}`); });
    [['L', 0], ['R', 2]].forEach(([s, i]) => { const x = g.axes[i] || 0, y = g.axes[i + 1] || 0; if (Math.hypot(x, y) > 0.7) out.push(`Pad${s}${Math.abs(x) > Math.abs(y) ? (x > 0 ? 'Right' : 'Left') : y > 0 ? 'Down' : 'Up'}`); });
  }
  return out;
}
function heard(code) {
  const parts = [...ear.parts.filter((p) => p !== code), code].slice(-3), { k, queue } = ear;
  stopHearing();
  setKey(k, parts.join('+'));
  if (queue.length) hear(queue[0], queue.slice(1));
}
const setKey = (k, v) => { stopHearing(); change(() => { if (cur()) cur()[k] = v; }); drawAll(); };

const field = () => { const f = document.activeElement; return f && root.contains(f) && f.matches('input, select, textarea') ? f : null; };
function key(e) {
  if (e.type === 'blur') { if (ear) { stopHearing(); drawAll(); } return false; }
  if (e.type !== 'keydown' && e.type !== 'keyup') return false;
  const f = field(), c = cur();
  if (e.type === 'keyup') {
    if (ear && ear.parts.length) { const p = ear.parts.pop(); heard(p); return true; }
    return !f && !inPanel();
  }
  const code = EITHER[e.code] || e.code;
  if (ear && ear.asked) {
    if (e.code === 'Escape') { stopHearing(); drawAll(); return true; }
    if (!e.repeat && e.code in D.labels && !ear.parts.includes(code)) { ear.parts.push(code); if (ear.parts.length === 3) heard(ear.parts.pop()); }
    return true;
  }
  const cmd = e.ctrl || e.meta;
  if (e.code === 'Escape') {
    if (menu) closeMenu(); else if (asking) { asking.remove(); asking = null; } else if (f && f.dataset.name) f.blur(); else if (c) select(-1); else close();
    return true;
  }
  if (asking) return false;
  if (cmd && e.code === 'KeyS') { save(); return true; }
  if (cmd && !f && e.code === 'KeyZ') { ear = null; if (e.shift) redo(); else undo(); return true; }
  if (cmd && !f && e.code === 'KeyY') { ear = null; redo(); return true; }
  if (e.code === 'Tab') {
    if (root.contains(document.activeElement)) return false;
    (over.querySelector('.tdkm-item') || panel.querySelector('button, select')).focus();
    return true;
  }
  if (f || menu || inPanel()) return false;
  if (!c) return true;
  if (cmd && e.code === 'KeyD') { ear = null; duplicate(); return true; }
  if (e.code === 'Delete' || e.code === 'Backspace') { remove(); return true; }
  if (e.code === 'Enter') { hear(kind(c).keys[0][0]); return true; }
  if (e.code === 'ContextMenu' || (e.code === 'F10' && e.shift)) { const r = over.children[sel].getBoundingClientRect(); menuFor(r.left, r.top); return true; }
  const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
  if (arrow) {
    const n = e.shift ? 10 : 1;
    change(() => { c.x = round(clamp(c.x + (arrow[0] * n) / P.w)); c.y = round(clamp(c.y + (arrow[1] * n) / P.h)); }, `nudge${sel}`);
    return true;
  }
  // Its key, just pressed.
  if (kind(c).keys[0][0] === 'key' && e.code in D.labels && !e.repeat) {
    ear ||= { k: 'key', asked: false, parts: [], queue: [] };
    if (!ear.parts.includes(code)) ear.parts.push(code);
  }
  return true;
}
const inPanel = () => { const a = document.activeElement; return !!a && (panel.contains(a) || (menu && menu.contains(a)) || (asking && asking.contains(a)) || a === showBtn) && a !== panel; };
layer.capture(key);

// ---- the panel ----

const line = el('p', { className: 'tdkm-say2' });
line.setAttribute('role', 'status');
let quiet = 0;
function say(text, bad = false) {
  clearTimeout(quiet);
  line.textContent = text || '';
  line.className = `tdkm-say2${bad ? ' bad' : ''}`;
  if (text && !bad) quiet = setTimeout(() => { line.textContent = ''; }, 6000);
}

const head = el('div', { className: 'tdkm-head' }), body = el('div', { className: 'tdkm-body' }), foot = el('div', { className: 'tdkm-foot' });
panel.tabIndex = -1;
panel.append(head, body, foot);
let undoB, redoB, saveB, resetB;

function drawHead() {
  undoB = iconButton('undo', 'Undo (Ctrl+Z)', undo);
  redoB = iconButton('redo', 'Redo (Ctrl+Y)', redo);
  const pickS = el('select', { title: 'Scheme' });
  pickS.setAttribute('aria-label', 'Scheme');
  pickS.append(el('option', { value: '', textContent: 'None: keys go to the phone' }));
  const groups = [['This app', list.filter((x) => x.app === D.app && D.app)], ['For any app', list.filter((x) => !x.app)], ['Other apps', list.filter((x) => x.app && x.app !== D.app)]];
  for (const [text, l] of groups) if (l.length) pickS.append(el('optgroup', { label: text }, l.map((x) => el('option', { value: x.id, textContent: x.name }))));
  pickS.value = id;
  pickS.onchange = () => { const v = pickS.value; pickS.value = id; safe(() => send('choose', { id: v })); };
  const tools = [
    iconButton('new', 'New scheme', (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, starts()); }),
    ...(doc ? [iconButton('copy', 'Copy this scheme', () => safe(() => send('copy', { id }))), iconButton('rename', 'Rename', rename),
      iconButton('delete', 'Delete this scheme', () => ask(`Delete ${doc.name}?`, [['Delete', () => send('delete', { id }), 'danger'], ['Cancel', () => {}]]))] : []),
    iconButton('import', 'Import from a file', () => safe(() => send('import'))),
    ...(doc ? [iconButton('export', 'Export to Downloads', () => safe(() => send('export', { id })))] : []),
    iconButton('folder', 'Open the folder of schemes', () => send('folder')),
  ];
  head.replaceChildren(
    el('div', { className: 'tdkm-row' }, [el('b', { textContent: 'Key mapping' }), el('span', { className: 'tdkm-gap' }), undoB, redoB, iconButton('hide', 'Hide the panel', () => { hidden = true; place(); }), iconButton('close', 'Close (Esc)', close)]),
    pickS, el('div', { className: 'tdkm-row' }, tools), line,
  );
}
const starts = () => [['Empty', () => safe(() => send('new', { from: 'empty' }))], ...D.templates.map(([k, text]) => [text, () => safe(() => send('new', { from: k }))])];
function rename() {
  const i = el('input', { type: 'text', maxLength: 60, value: doc.name });
  i.dataset.name = '1';
  i.setAttribute('aria-label', 'Name');
  let over1 = false;
  const end = (ok) => { if (over1) return; over1 = true; const v = i.value.trim(); if (ok && v && v !== doc.name) send('rename', { id, name: v }); drawHead(); drawFoot(); };
  i.onkeydown = (e) => { if (e.key === 'Enter') end(true); };
  i.onblur = () => end(true);
  head.querySelector('select').replaceWith(i);
  i.select(); i.focus();
}

function slider(f, v, set, key) {
  const n = el('input', { type: 'number', min: f.min, max: f.max, step: f.step, value: v }), r = el('input', { type: 'range', min: f.min, max: f.max, step: f.step, value: v });
  n.setAttribute('aria-label', f.label); r.setAttribute('aria-label', f.label);
  r.oninput = () => { n.value = r.value; set(Number(r.value), key); };
  n.oninput = () => { const x = Number(n.value); if (n.value !== '' && x >= f.min && x <= f.max) { r.value = x; set(x, key); } };
  n.onblur = () => { n.value = r.value; };
  r.onchange = n.onchange = () => { same = ''; };
  return el('div', { className: 'tdkm-num' }, [r, n]);
}
const opt = (text, control) => el('div', { className: 'tdkm-opt' }, [el('span', { textContent: text }), control]);
const selectOf = (options, v, set, text) => { const s = el('select', {}, options.map(([o, t]) => el('option', { value: o, textContent: t }))); s.value = v; s.setAttribute('aria-label', text); s.onchange = () => set(s.value); return s; };

function keyRow(c, [n, what]) {
  const on = ear && ear.asked && ear.k === n;
  const b = button(on ? 'Press a key…' : c[n] ? label(c[n]) : 'Set', () => { if (on) { stopHearing(); drawAll(); } else hear(n); }, `tdkm-key${on ? ' hear' : ''}`);
  b.setAttribute('aria-label', `${what}: ${c[n] ? label(c[n]) : 'none'}. Change`);
  const more = selectOf([['', '…'], ...ELSE.map((k) => [k, label(k)])], '', (v) => { if (v) setKey(n, v); }, `${what}: mouse or controller`);
  more.className = 'tdkm-more';
  more.title = 'Mouse, wheel or controller';
  const x = c[n] ? iconButton('close', `Clear ${what}`, () => setKey(n, '')) : el('span', { className: 'tdkm-ib' });
  return el('div', { className: 'tdkm-keyrow' }, [el('span', { textContent: what }), b, more, x]);
}

function stepRows(c) {
  const kinds = { tap: 'Tap', down: 'Finger down', move: 'Move', up: 'Finger up', wait: 'Wait', key: 'Press a key' };
  const make = (d, was) => { const s = { do: d }; for (const f of D.steps[d]) { if (f === 'at') { s.x = was && 'x' in was ? was.x : c.x; s.y = was && 'y' in was ? was.y : c.y; } else if (f === 'ms') s.ms = was && was.ms ? was.ms : d === 'move' ? 100 : 50; else if (f === 'finger') s.finger = (was && was.finger) || 1; else s.key = 'Space'; } return s; };
  const small = (v, lo, hi, title, set) => { const i = el('input', { type: 'number', min: lo, max: hi, value: v, title }); i.setAttribute('aria-label', title); i.onchange = () => { const n = Math.round(clamp(Number(i.value) || lo, lo, hi)); i.value = n; change(() => set(n)); }; return i; };
  const boards = Object.keys(D.labels).filter((k) => !/^(Mouse|Wheel|Pad(\d|L|R)|Ctrl$|Shift$|Alt$|Meta$)/.test(k));
  const rows = c.steps.map((s, i) => el('div', { className: 'tdkm-step' }, [
    el('b', { textContent: String(i + 1) }),
    selectOf(Object.entries(kinds), s.do, (v) => { change(() => { c.steps[i] = make(v, s); }); drawPanel(); }, `Step ${i + 1}`),
    'finger' in s ? small(s.finger, 1, 10, 'Which finger', (n) => { s.finger = n; }) : null,
    'key' in s ? selectOf(boards.map((k) => [k, label(k)]), s.key, (v) => change(() => { s.key = v; }), 'Key') : null,
    'ms' in s ? small(s.ms, 0, 10000, 'Milliseconds', (n) => { s.ms = n; }) : null,
    el('span', { className: 'tdkm-gap' }),
    iconButton('close', `Remove step ${i + 1}`, () => { change(() => c.steps.splice(i, 1)); drawPanel(); }),
  ]));
  return el('div', {}, [el('h4', { textContent: 'Steps' }), el('p', { className: 'tdkm-hint', textContent: 'Drag the numbers on the picture to where they touch.' }), ...rows,
    c.steps.length < 100 ? button('Add a step', () => { change(() => c.steps.push(make('tap'))); drawPanel(); }) : null]);
}

function options(c) {
  const k = kind(c);
  const set = (f) => (v, key) => change(() => { c[f.k] = v; if (c.type === 'dpad' && c.far < c.r) c.far = c.r; }, key || '');
  const fields = k.fields.filter((f) => !f.when || c[f.when[0]] === f.when[1]).map((f) => {
    if (f.t === 'num') return opt(f.label, slider(f, c[f.k], set(f), `${sel}.${f.k}`));
    if (f.t === 'pick') return opt(f.label, selectOf(f.options, c[f.k], (v) => { set(f)(v); drawPanel(); }, f.label));
    const b = el('input', { type: 'checkbox', checked: c[f.k] });
    b.onchange = () => { set(f)(b.checked); };
    return el('label', { className: 'tdkm-check' }, [b, el('span', { textContent: f.label })]);
  });
  return el('div', { className: 'tdkm-opts' }, [
    el('div', { className: 'tdkm-row' }, [icon(c.type), el('b', { textContent: k.label }), el('span', { className: 'tdkm-gap' }), button('Duplicate', duplicate), button('Delete', remove, 'danger')]),
    el('p', { className: 'tdkm-hint', textContent: k.hint }),
    ...k.keys.map((x) => keyRow(c, x)),
    c.type === 'dpad' ? button('Set all four, one after another', () => hear('up', ['left', 'down', 'right'])) : null,
    ...fields, k.steps ? stepRows(c) : null,
    button('Back to the controls', () => select(-1)),
  ]);
}

function tiles() {
  const grid = el('div', { className: 'tdkm-grid' }, Object.entries(D.kinds).map(([type, k]) => {
    const b = el('button', { className: 'tdkm-tile', title: k.hint }, [icon(type), el('span', { textContent: k.label })]);
    let from = null, ghost = null;
    b.onclick = () => { if (!b.dataset.pulled) { let n = 0; while (here().some((c) => c.x === round(0.5 + n * 0.03) && c.y === round(0.5 + n * 0.03)) && n < 12) n++; add(fresh(type, 0.5 + n * 0.03, 0.5 + n * 0.03)); } delete b.dataset.pulled; };
    b.onpointerdown = (e) => { if (!e.button) { from = e; b.setPointerCapture(e.pointerId); } };
    b.onpointermove = (e) => {
      if (!from || (!ghost && Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < 6)) return;
      if (!ghost) { ghost = el('div', { className: 'tdkm-ghost' }, [icon(type)]); root.append(ghost); b.dataset.pulled = '1'; }
      at(ghost, e.clientX, e.clientY);
    };
    b.onpointerup = (e) => {
      const r = over.getBoundingClientRect();
      if (ghost && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) add(fresh(type, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
      if (ghost) ghost.remove();
      from = ghost = null;
    };
    b.onpointercancel = () => { if (ghost) ghost.remove(); from = ghost = null; };
    return b;
  }));
  const other = way === 'landscape' ? 'portrait' : 'landscape', turned = way === 'landscape' ? 'sideways' : 'upright';
  return el('div', {}, [
    el('h4', { textContent: 'Add controls' }), el('p', { className: 'tdkm-hint', textContent: `Drag one onto the picture, then press its key. These are for the picture held ${turned}: turn the phone or the app for the other way.` }), grid,
    !here().length && doc[other].length ? button(`Start with the ${doc[other].length} controls of the other way`, () => { change(() => { doc[way] = JSON.parse(json(doc[other])); }); drawAll(); }) : null,
  ]);
}

function drawPanel() {
  const top = body.scrollTop, kind1 = body.dataset.of;
  const parts = [];
  if (!doc) {
    parts.push(el('h4', { textContent: 'No keys for this app yet' }), el('p', { className: 'tdkm-hint', textContent: 'Start with an empty scheme or a general one, and move its controls onto the game’s buttons.' }),
      el('div', { className: 'tdkm-starts' }, starts().map(([text, fn]) => button(text, fn))));
  } else parts.push(cur() ? options(cur()) : tiles());
  const warn = el('div', { className: 'tdkm-warn' });
  warn.dataset.warn = '1';
  parts.push(warn);
  const show = el('input', { type: 'checkbox', checked: D.prefs.overlay }), strong = el('input', { type: 'range', min: 10, max: 100, step: 5, value: D.prefs.opacity });
  strong.setAttribute('aria-label', 'How strongly the keys show');
  show.onchange = strong.onchange = () => { D.prefs.overlay = show.checked; D.prefs.opacity = Number(strong.value); send('look', D.prefs); };
  if (!cur()) parts.push(el('h4', { textContent: 'While playing' }), el('label', { className: 'tdkm-check' }, [show, el('span', { textContent: 'Show the keys on the picture' })]), opt('How strongly', strong),
    el('p', { className: 'tdkm-hint', textContent: `Press ${D.typeLabel} to switch between playing and typing.${D.fingers === 1 ? ' This connection holds one finger at a time: for several, use wireless debugging or the cable.' : ''}` }), el('p', { className: 'tdkm-hint', textContent: D.rules }));
  body.replaceChildren(...parts);
  body.dataset.of = cur() ? `${sel}` : '';
  if (kind1 === body.dataset.of) body.scrollTop = top; else body.scrollTop = 0;
  drawWarn();
}
function drawWarn() {
  const w = body.querySelector('[data-warn]');
  if (!w) return;
  const none = here().filter((c) => kind(c).keys.every(([n]) => !c[n]) && !c.stick && c.type !== 'edge').length;
  w.replaceChildren(...clashes().map((x) => el('p', { textContent: x.text })), ...(none ? [el('p', { textContent: none === 1 ? 'One control has no key yet' : `${none} controls have no key yet` })] : []));
}
function drawFoot() {
  resetB = button('Reset', () => { change(() => { doc = JSON.parse(kept); }); select(-1); }, 'danger');
  resetB.title = 'Back to what was saved';
  saveB = button('Save', save, 'primary');
  foot.replaceChildren(resetB, saveB);
  drawState();
}
function drawState() {
  const d = dirty();
  foot.hidden = !doc;
  resetB.disabled = saveB.disabled = !d;
  undoB.disabled = !undos.length; redoB.disabled = !redos.length;
}
function draw() { drawItems(); drawWarn(); drawState(); }
function drawAll() { drawItems(); drawPanel(); drawState(); }

// ---- from main.js ----

function take(m) {
  list = m.list;
  if (m.keep) { if (doc && m.scheme && m.id === id && m.scheme.name !== doc.name) { const k = JSON.parse(kept); k.name = doc.name = m.scheme.name; kept = json(k); } }
  else if (m.saved) { doc = m.scheme; kept = json(doc); }
  else { id = m.id; doc = m.scheme; kept = doc ? json(doc) : ''; undos = []; redos = []; same = ''; sel = -1; stopHearing(); }
  drawHead(); drawFoot(); drawAll();
  say(m.saved ? 'Saved' : m.say, m.bad);
  if (m.saved && then) { const f = then; then = null; f(); } else if (m.bad) then = null;
}
layer.on('message', (m) => { if (m.t === 'state') take(m); else if (m.t === 'close?') close(); });
function turned(size) {
  const w = size.width >= size.height ? 'landscape' : 'portrait';
  if (w !== way) { way = w; sel = -1; stopHearing(); drawAll(); }
  requestAnimationFrame(place);
}
layer.on('size', turned);
const sizes = new ResizeObserver(() => place());
for (const e of [document.documentElement, stage, canvas]) sizes.observe(e);
layer.on('stop', () => { stopHearing(); clearTimeout(quiet); sizes.disconnect(); stage.style.transform = stage.style.transformOrigin = ''; });

way = layer.size.width >= layer.size.height ? 'landscape' : 'portrait';
take({ list: D.list, id: D.id, scheme: D.scheme });
place();
panel.focus({ preventScroll: true });
