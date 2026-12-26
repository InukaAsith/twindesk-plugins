// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Draws lib/pages.js: the tabs on the left, the open one's cards on the right. Drawn again when a setting changes, but never
// under a control that is in use.
'use strict';

/* global TwinDesk */
const $ = (id) => document.getElementById(id);
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k || k === 0)); return e; };
const accent = new URLSearchParams(location.search).get('accent');
if (/^#[0-9a-f]{6}$/i.test(accent || '')) document.documentElement.style.setProperty('--accent', accent);

const unfolded = new Set(); // the pages whose details show
let all = [], open = '', drawn = '', busy = 0, failed = {}, recording = null, late = false;
const name = (r) => r.key || r.label;
async function run(r, value) {
  delete failed[name(r)];
  try { const x = await TwinDesk.call(r.op, { ...r.args, value }); if (r.opens && x) unfolded.add(`page:${x}`); } catch (e) { failed[name(r)] = String(e.message || e); }
  load();
}

// Drawn on a canvas by the processor: the graphics card left small marks in a few of these.
const pictures = new Map();
let walls = ['#7fb7ff', '#c7a5ff'];
const wall = (url) => (url.startsWith('data:image/svg+xml;base64,') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new TextDecoder().decode(Uint8Array.from(atob(url.slice(26)), (c) => c.charCodeAt(0))).replaceAll('#7fb7ff', walls[0]).replaceAll('#c7a5ff', walls[1]))}` : url);
function draw2(url) {
  const c = el('canvas'); c.width = 320; c.height = 200;
  const put = (i) => c.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0, 320, 200);
  let p = pictures.get(url);
  if (!p) { p = new Image(); p.src = wall(url); pictures.set(url, p); }
  if (p.complete && p.naturalWidth) put(p); else p.addEventListener('load', () => put(p), { once: true });
  return c;
}
const DRAW = {
  info: (r) => el('span', 'hint', r.value),
  button: (r) => { const b = el('button', 'btn', r.button); b.onclick = () => run(r); return b; },
  switch: (r) => { const i = el('input', 'switch'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); i.checked = r.value === true; i.onchange = () => run(r, i.checked); return i; },
  select: (r) => { const i = el('select', '', ...r.options.map((o) => { const x = el('option', '', o.label); x.value = o.value; return x; })); i.value = r.value; i.onchange = () => run(r, i.value); return i; },
  input: (r) => {
    const i = el('input', 'text-in');
    i.type = r.password ? 'password' : 'text'; i.value = r.value; i.maxLength = r.max || 200; i.placeholder = r.placeholder || ''; i.spellcheck = false; i.autocomplete = 'off';
    i.onchange = () => run(r, i.value); i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); }; i.onblur = () => setTimeout(() => { if (late) load(); });
    return i;
  },
  slider: (r) => {
    const i = el('input'), n = el('output'), show = () => { n.textContent = `${Number(i.value)}${r.unit === '%' ? '%' : r.unit ? ` ${r.unit}` : ''}`; };
    Object.assign(i, { type: 'range', min: r.min, max: r.max, step: r.step }); i.value = r.value; show();
    let last = 0, timer = 0;
    const put = () => { last = Date.now(); timer = 0; TwinDesk.call(r.op, { ...r.args, value: Number(i.value) }).catch(() => {}); };
    i.onpointerdown = () => { busy++; addEventListener('pointerup', () => { busy--; if (late) setTimeout(load, 60); }, { once: true }); };
    i.oninput = () => { show(); if (r.live && !timer) timer = setTimeout(put, Math.max(0, 90 - (Date.now() - last))); };
    i.onchange = () => { clearTimeout(timer); timer = 0; run(r, Number(i.value)); };
    return el('span', 'slider', i, n);
  },
  pick: (r) => {
    const box = el('div', 'picks', ...r.options.map((o) => { const img = draw2(o.image); const b = el('button', 'pick', img, el('span', '', o.label)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(o.value === r.value)); b.onclick = () => run(r, o.value); return b; }));
    box.setAttribute('role', 'radiogroup');
    return box;
  },
  color: (r) => {
    const any = el('input'); any.type = 'color'; any.value = r.value; any.title = 'Other colour'; any.setAttribute('aria-label', 'Other colour'); any.onchange = () => run(r, any.value);
    const box = el('span', 'colors', ...r.options.map((o) => { const b = el('button'); b.style.setProperty('--c', o.value); b.title = o.label; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', o.label); b.setAttribute('aria-checked', String(o.value === r.value)); b.onclick = () => run(r, o.value); return b; }), any);
    box.setAttribute('role', 'radiogroup');
    return box;
  },
  keys: (r) => {
    const b = el('button', 'btn keys', r.value ? r.value.replace(/\bSuper\b/, 'Win').split('+').join(' + ') : 'None'), x = r.value && el('button', 'clear', '✕');
    b.onclick = () => { if (recording) recording.end(); recording = { r, end() { recording = null; busy--; b.classList.remove('on'); load(); } }; busy++; b.classList.add('on'); b.textContent = 'Press keys…'; };
    b.onblur = () => { if (recording && recording.r === r) recording.end(); };
    if (x) { x.setAttribute('aria-label', `Clear: ${r.label}`); x.onclick = () => run(r, ''); }
    return el('span', '', x, b);
  },
};
// One of Notchie's pages: its place, its switch, and unfolded its name, its parts, and on a page of one's own what stands on it.
const SIGNS = { up: 'M6 14l6-6 6 6', down: 'M6 10l6 6 6-6', x: 'M7 7l10 10M17 7L7 17' };
function small(i, label, fn, off) { const b = el('button', 'mini'); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNS[i]}"/></svg>`; b.title = label; b.setAttribute('aria-label', label); b.disabled = !!off; b.onclick = fn; return b; }
const choice = (options, value, fn, label) => { const i = el('select'); const groups = new Map(); for (const o of options) { const x = el('option', '', o.label); x.value = o.value; x.disabled = !!o.off; if (o.group) { if (!groups.has(o.group)) { const g = el('optgroup'); g.label = o.group; groups.set(o.group, g); i.append(g); } groups.get(o.group).append(x); } else i.append(x); } i.value = value; i.setAttribute('aria-label', label); i.onchange = () => fn(i.value); return i; };
const flip = (on, label, fn, off) => { const i = el('input', 'switch'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); i.setAttribute('aria-label', label); i.checked = on; i.disabled = !!off; i.onchange = () => fn(i.checked); return i; };
const field = (value, label, fn, o = {}) => { const i = el('input', 'text-in'); Object.assign(i, { type: 'text', value, maxLength: 200, spellcheck: false, ...o }); i.setAttribute('aria-label', label); i.onchange = () => fn(i.value); i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); }; i.onblur = () => setTimeout(() => { if (late) load(); }); return i; };
DRAW.page = (r) => {
  const act = (args, value) => run({ key: r.key, op: 'layout', args: { id: r.id, ...args } }, value), edit = el('button', 'btn', unfolded.has(r.key) ? 'Close' : 'Edit');
  edit.setAttribute('aria-expanded', String(unfolded.has(r.key)));
  edit.onclick = () => { if (!unfolded.delete(r.key)) unfolded.add(r.key); drawn = ''; draw(); };
  return el('span', 'page-row', edit, r.toggle && flip(r.toggle.value === true, r.label, (v) => run({ key: r.key, ...r.toggle }, v)), small('up', `${r.label}: up`, () => act({ a: 'move', by: -1 }), r.first), small('down', `${r.label}: down`, () => act({ a: 'move', by: 1 }), r.last));
};
function details(r) {
  const act = (args, value) => run({ key: r.key, op: 'layout', args: { id: r.id, ...args } }, value), line = (label, ...kids) => el('div', 'sub-row', el('span', 'grow', label), ...kids), box = el('div', 'details');
  box.append(line('Name', field(r.name, `${r.label}: name`, (v) => act({ a: 'name' }, v), { placeholder: r.original, maxLength: 24 })));
  r.parts.forEach((x, i) => box.append(line(x.label, r.moves && small('up', `${x.label}: up`, () => act({ a: 'partmove', part: x.id, by: -1 }), !i), r.moves && small('down', `${x.label}: down`, () => act({ a: 'partmove', part: x.id, by: 1 }), i === r.parts.length - 1), flip(x.on, x.label, (v) => act({ a: 'part', part: x.id }, v), x.stays))));
  if (!r.own) return box;
  const names = { board: 'Board', star: 'Star', music: 'Music', windows: 'Windows', devices: 'Devices', today: 'Calendar', note: 'Note', focus: 'Timer', web: 'Web', keys: 'Keyboard', grid: 'Dots', folder: 'Folder', bolt: 'Bolt', chip: 'Chip', dnd: 'Moon', notchie: 'Notchie' }, icons = r.adding.icons.map((v) => ({ value: v, label: names[v] || v }));
  box.append(line('Icon', choice(icons, r.own.icon, (v) => act({ a: 'icon' }, v), 'Icon')));
  r.own.items.forEach((x, i) => {
    const set = (v) => act({ a: 'item', item: x.id }, v), w = choice([1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} of 4 wide` })), String(x.w), (v) => set({ w: Number(v) }), `${x.label}: width`);
    box.append(el('div', 'sub-row item', el('span', 'grow', x.label, el('span', 'hint', x.sub)), w, small('up', `${x.label}: before`, () => act({ a: 'itemmove', item: x.id, by: -1 }), !i), small('down', `${x.label}: after`, () => act({ a: 'itemmove', item: x.id, by: 1 }), i === r.own.items.length - 1), small('x', `Remove ${x.label}`, () => act({ a: 'take', item: x.id }))));
    if (!x.action) return;
    const more = el('div', 'fields', el('label', '', 'Label', field(x.name, 'Label', (v) => set({ label: v }), { maxLength: 40, placeholder: x.label })), el('label', '', 'Icon', choice(icons, x.icon, (v) => set({ icon: v }), 'Icon')));
    for (const f of x.fields) more.append(el('label', '', f.label, f.type === 'switch' ? flip(f.value === true, f.label, (v) => set({ args: { [f.key]: v } })) : f.options ? choice(f.options, f.value, (v) => set({ args: { [f.key]: v } }), f.label) : field(f.value, f.label, (v) => set({ args: { [f.key]: f.type === 'number' ? Number(v) || 0 : v } }), f.type === 'number' ? { type: 'number', min: f.min, max: f.max } : { maxLength: 2000 })));
    box.append(more);
  });
  const put = (value) => act({ a: 'put' }, value), none = (label) => ({ value: '', label });
  box.append(line('Add', choice([none('Widget…'), ...r.adding.widgets], '', (v) => v && put({ k: 'widget', what: v }), 'Add a widget'), r.adding.actions.length > 0 && choice([none('Deck action…'), ...r.adding.actions], '', (v) => v && put({ k: 'action', action: v, label: (r.adding.actions.find((y) => y.value === v) || {}).label }), 'Add a Deck action')));
  const gone = el('button', 'btn', 'Delete this page'); gone.onclick = () => { unfolded.delete(r.key); act({ a: 'remove' }); };
  box.append(line('', gone));
  return box;
}
// A shortcut, as TwinDesk's own recorder writes it.
const KEY = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return' };
addEventListener('keydown', (e) => {
  if (!recording) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') { recording.end(); return; }
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return;
  const mac = /Mac/.test(navigator.platform), code = /^(?:Key|Digit)(.)$/.exec(e.code), key = code ? code[1] : /^Numpad\d$/.test(e.code) ? `num${e.code.slice(6)}` : KEY[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const { r } = recording;
  recording.end();
  run(r, [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && (mac ? 'Command' : 'Super'), key === '+' ? 'Plus' : key].filter(Boolean).join('+'));
}, true);

function rowOf(r) {
  const c = DRAW[r.kind](r), wide = r.kind === 'pick', why = failed[name(r)];
  const label = el('div', '', r.label), hint = el('div', `hint${r.bad || why ? ' bad' : ''}`, why || r.hint);
  const target = r.kind === 'page' ? c : c.matches('input, select, button') ? c : c.querySelector('input, .keys') || c;
  target.setAttribute('aria-label', r.kind === 'button' ? `${r.label}: ${r.button}` : r.kind === 'keys' ? `${r.label}: ${r.value || 'None'}` : r.label);
  if (r.kind === 'color') c.setAttribute('aria-label', r.label);
  const e = el('div', wide ? 'row wide' : 'row', el('div', 'text', label, hint), c);
  e.dataset.key = name(r);
  if (r.kind === 'page' && unfolded.has(r.key)) { e.classList.add('unfolded'); e.append(details(r)); }
  return e;
}
const typing = () => { const a = document.activeElement; return !!a && a.matches('.text-in'); };
function draw() {
  if (busy > 0 || typing()) { late = true; return; }
  late = false;
  const p = all.find((x) => x.id === open) || all[0];
  if (!p) return;
  open = p.id;
  const now = JSON.stringify([all, open, failed]);
  if (now === drawn) return;
  const same = drawn && JSON.parse(drawn)[1] === open, at = same ? $('page').scrollTop : 0, a = document.activeElement, was = same && a && a.closest('.row'), nth = was ? [...was.querySelectorAll('button, input, select')].indexOf(a) : -1, tab = a && a.closest('nav');
  drawn = now;
  $('tabs').replaceChildren(...all.map((x) => { const b = el('button', '', x.title); b.dataset.tab = x.id; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(x.id === open)); b.tabIndex = x.id === open ? 0 : -1; b.onclick = () => { open = x.id; failed = {}; draw(); }; return b; }));
  $('page').setAttribute('aria-label', p.title);
  $('page').replaceChildren(...p.cards.map((c, i) => el('section', 'group', el('h2', '', c.title || (i ? '' : p.title)), c.note && el('p', 'note', c.note), el('div', 'card', ...c.rows.map(rowOf)))));
  for (const h of document.querySelectorAll('h2')) if (!h.textContent) h.remove();
  $('page').scrollTop = at;
  if (tab) $('tabs').querySelector('[aria-selected="true"]').focus();
  else if (nth >= 0) { const r = [...document.querySelectorAll('.row')].find((x) => x.dataset.key === was.dataset.key), t = r && r.querySelectorAll('button, input, select')[nth]; if (t) t.focus({ preventScroll: true }); }
}
$('tabs').addEventListener('keydown', (e) => {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key], i = all.findIndex((x) => x.id === open), to = by && all[i + by];
  if (!to) return;
  e.preventDefault(); open = to.id; failed = {}; draw();
});
let asked = 0;
// TwinDesk's own colours, and its background under this page.
async function theme() {
  let d = null;
  try { d = await TwinDesk.call('theme'); } catch (_) { /* its own, then */ }
  if (!d || !d.vars || !d.vars['--text']) return;
  const r = document.documentElement, v = d.vars, to = { '--fg': v['--text'], '--soft': v['--muted'], '--line': v['--row-line'] || v['--line'], '--card': d.card.background, '--card-line': d.card.border, '--r': d.card.radius, '--shadow': d.card.shadow, '--btn': d.btn.background, '--btn-line': d.btn.border, '--btn-r': d.btn.radius, '--btn-text': d.btn.color, '--btn-shadow': d.btn.shadow, '--bad': v['--bad'], '--chosen': v['--accent-text'] || v['--accent'], '--key': v['--control'], '--edge': v['--control-line'] || v['--line'], '--rim': v['--line'], '--track': v['--track-off'], '--accent': v['--accent'], '--base': v['--base'], '--font': d.font };
  for (const [k, x] of Object.entries(to)) if (x) r.style.setProperty(k, x);
  r.classList.add('dressed');
  // The small pictures of a screen: its wallpaper is of TwinDesk's accent too.
  const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), mix = (other, part) => { x.fillStyle = '#000'; x.fillStyle = `color-mix(in srgb, ${v['--accent']} ${part}%, ${other})`; x.fillRect(0, 0, 1, 1); return `#${[...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('')}`; };
  const now = [mix('#ffffff', 55), mix('#5a5f78', 60)];
  if (now.join() !== walls.join()) { walls = now; pictures.clear(); drawn = ''; draw(); }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { setTimeout(theme, 300); });
addEventListener('focus', theme); document.addEventListener('visibilitychange', () => { if (!document.hidden) theme(); });
async function load() { const n = ++asked; try { const x = await TwinDesk.call('settings'); if (n === asked && Array.isArray(x)) { all = x; draw(); } } catch (_) { /* it stopped: asked again when it is back */ } }
TwinDesk.onState(load);
theme(); load();
