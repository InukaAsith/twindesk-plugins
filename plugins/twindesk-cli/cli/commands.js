// TwinDesk plugins. GPL-3.0, see LICENSE.
// What each command does, the same with TwinDesk running (client.js) and without (offline.js): both have call(name, …).
//   t: {api, opts, args, dir, info, print(text), json(value), note(text), read(), open(o), launch()}
'use strict';

const fs = require('fs');
const path = require('path');
const { SIDES, Usage } = require('./args.js');

const refuse = (why, exit = 1) => { throw Object.assign(new Error(why), { exit }); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const OS = { mac: 'Mac', win: 'Windows', linux: 'Linux', android: 'Android', ios: 'iPhone' };
// Names and notifications come from other devices: nothing in them may steer the terminal.
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ');
const yes = (v) => (/^(on|yes|true|1)$/i.test(v) ? true : /^(off|no|false|0)$/i.test(v) ? false : null);
const onOff = (v) => (v === true ? 'on' : v === false ? 'off' : v === '' ? 'none' : String(v));
const seconds = (v, d) => { if (v === undefined) return d; const n = Number(v); if (!(n >= 0 && n <= 3600) || v === '') throw new Usage('--wait: seconds, 0 to 3600'); return n; };
const only = (args, n) => { if (args.length > n) throw new Usage(`Too many words: ${args.slice(n).join(' ')}. Put quotes around a name with spaces`); };

function table(rows) {
  const wide = [];
  for (const r of rows) r.forEach((c, i) => { wide[i] = Math.max(wide[i] || 0, clean(c).length); });
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? clean(c) : clean(c).padEnd(wide[i]))).join('  ').trimEnd()).join('\n');
}

// A device by its id, its name, or the start of its name.
function pick(list, given) {
  const q = given.toLowerCase();
  const hit = list.filter((d) => d.id === given);
  const named = hit.length ? hit : list.filter((d) => d.name.toLowerCase() === q);
  const some = named.length ? named : list.filter((d) => q && d.name.toLowerCase().startsWith(q));
  if (some.length === 1) return some[0];
  if (!some.length) refuse(`No device "${given}". See twindesk devices`);
  return refuse(`"${given}" is more than one device: ${some.map((d) => `${d.name} (${d.id})`).join(', ')}. Use its id`);
}
const device = async (t, given) => pick(await t.api.call('devices'), given);

// ---- settings ----

const GROUPS = {
  mouse: { speed: 'kvm.speed', 'scroll-speed': 'kvm.scrollSpeed', 'reverse-scroll': 'kvm.reverseScroll', sharing: 'kvm.linked', share: 'kvm.mouse', control: 'kvm.driveOther', 'edge-resistance': 'kvm.resistancePx',
    'crossing-key': 'kvm.crossingModifier', 'stay-fullscreen': 'kvm.stayFullscreen', gestures: 'kvm.gestures', 'shake-home': 'kvm.shakeHome', 'shake-level': 'kvm.shakeLevel', 'one-pointer': 'kvm.syncPads', bluetooth: 'kvm.ble' },
  keyboard: { share: 'kvm.keyboard', 'swap-ctrl-cmd': 'keys.swapCtrlCmd', hotkey: 'keys.hotkey', 'hotkey-switch': 'kvm.hotkeySwitch' },
  audio: { send: 'audio.send', receive: 'audio.receive', 'mute-here': 'audio.muteLocal', volume: 'audio.volume', microphone: 'audio.micSend', 'screen-volume': 'monitor.volume', 'screen-mute': 'monitor.mute' },
};
const NOT_THERE = {
  'mouse acceleration': 'TwinDesk has no setting for acceleration: the pointer moves with your system’s own. twindesk mouse speed changes how fast it is on the other computer.',
  'mouse corners': 'TwinDesk has no setting for corners. twindesk mouse edge-resistance makes edges harder to cross.',
};
const allowed = (s) => (s.offOnly ? 'off only' : s.type === 'switch' ? 'on, off' : s.type === 'number' ? `${s.min} to ${s.max}` : s.type === 'select' ? s.options.map(onOff).join(', ') : '#rrggbb or none');

function valueOf(s, given) {
  const bad = () => refuse(`${s.path}: ${allowed(s)}`, 2);
  if (s.type === 'switch') { const v = yes(given); return v === null ? bad() : v; }
  if (s.type === 'number') {
    const pc = /^(\d+(?:\.\d+)?)%$/.exec(given);
    const n = pc && s.max === 1 ? Number(pc[1]) / 100 : /^-?\d*\.?\d+$/.test(given) ? Number(given) : NaN;
    return n >= s.min && n <= s.max ? n : bad();
  }
  if (s.type === 'select') { const o = s.options.find((x) => onOff(x).toLowerCase() === given.toLowerCase()); return o === undefined ? bad() : o; }
  return /^none$/i.test(given) ? '' : /^#[0-9a-f]{6}$/i.test(given) ? given.toLowerCase() : bad();
}
const find = (list, name) => list.find((s) => s.path.toLowerCase() === name.toLowerCase()) || refuse(`No setting "${name}" here. See twindesk settings list`);
async function put(t, s, v) {
  const r = await t.api.call('set', s.path, v);
  if (!r.ok) refuse(`${s.path}: ${r.why}`);
  return r.value;
}
async function change(t, s, given) {
  const value = await put(t, s, valueOf(s, given));
  t.later({ path: s.path, value }, `${s.path} = ${onOff(value)}`);
}
const show = (t, list) => t.out(list, () => table(list.map((s) => [s.name || s.path, onOff(s.value), allowed(s), s.label])));

async function group(t, kind) {
  const [name, value] = t.args;
  only(t.args, 2);
  if (NOT_THERE[`${kind} ${name}`]) refuse(NOT_THERE[`${kind} ${name}`]);
  const list = await t.api.call('list');
  const here = Object.entries(GROUPS[kind]).map(([n, p]) => { const s = list.find((x) => x.path === p); return s ? { name: n, ...s } : null; }).filter(Boolean);
  if (!name) return show(t, here);
  if (!Object.hasOwn(GROUPS[kind], name)) throw new Usage(`${kind}: ${here.map((s) => s.name).join(', ')}`);
  const s = here.find((x) => x.name === name) || refuse(`${OS[t.info.os]} has no ${kind} ${name}`);
  return value === undefined ? t.out({ path: s.path, value: s.value }, () => onOff(s.value)) : change(t, s, value);
}

// What a setting is on a new TwinDesk, from its own code.
function defaults(app, system, dir) {
  if (system !== 'mac') return require(path.join(app, system === 'win' ? 'windows' : 'linux', 'settings.js')).normalize({});
  const store = require(path.join(app, 'mac', 'store.js'));
  const empty = fs.mkdtempSync(path.join(dir, 'new-'));
  try { store.init(empty); return store.loadSettings(); } finally { fs.rmSync(empty, { recursive: true, force: true }); }
}

// Many at once: what can't be is said and the rest is done.
async function many(t, wanted) {
  const done = [], left = [];
  await t.api.batch(async () => {
    for (const [s, v] of wanted) {
      if (v === undefined || v === s.value) continue;
      const r = await t.api.call('set', s.path, v);
      if (r.ok) done.push(s.path); else left.push({ path: s.path, why: r.why });
    }
  });
  for (const x of left) t.note(`${x.path}: ${x.why}`);
  t.later({ changed: done, left }, done.length ? `Changed: ${done.join(', ')}` : 'Nothing to change');
  return left.length ? 1 : 0;
}

async function settings(t) {
  const [what = 'list', ...rest] = t.args;
  const list = await t.api.call('list');
  if (what === 'list') {
    only(rest, 1);
    const q = (rest[0] || '').toLowerCase();
    return show(t, list.filter((s) => `${s.path} ${s.label}`.toLowerCase().includes(q)));
  }
  if (what === 'get') {
    if (rest.length !== 1) throw new Usage('settings get <setting>');
    const s = find(list, rest[0]);
    return t.out(s, () => onOff(s.value));
  }
  if (what === 'set') {
    if (rest.length !== 2) throw new Usage('settings set <setting> <value>');
    return change(t, find(list, rest[0]), rest[1]);
  }
  if (what === 'reset') {
    if (!t.opts.all === !rest.length) throw new Usage('settings reset <setting>... or settings reset --all');
    const first = defaults(t.app(), t.info.os, t.dir);
    const of = (s) => { const [g, k] = s.path.split('.'); return first[g] ? first[g][k] : undefined; };
    return many(t, (t.opts.all ? list : rest.map((n) => find(list, n))).map((s) => [s, of(s)]));
  }
  if (what === 'export') {
    only(rest, 1);
    const o = { twindesk: 'settings', version: 1, os: t.info.os, settings: Object.fromEntries(list.map((s) => [s.path, s.value])) };
    if (!rest[0] || rest[0] === '-') return t.print(JSON.stringify(o, null, 2));
    fs.writeFileSync(path.resolve(rest[0]), JSON.stringify(o, null, 2) + '\n');
    return t.out({ file: path.resolve(rest[0]) }, () => `Written to ${path.resolve(rest[0])}`);
  }
  if (what === 'import') {
    if (rest.length !== 1) throw new Usage('settings import <file>');
    let o;
    try { o = JSON.parse(rest[0] === '-' ? await t.read() : fs.readFileSync(path.resolve(rest[0]), 'utf8')); } catch (e) { refuse(e.code ? `${rest[0]} can’t be read (${e.code})` : `${rest[0]} isn’t a settings file`); }
    if (!o || o.twindesk !== 'settings' || !o.settings || typeof o.settings !== 'object') refuse(`${rest[0]} isn’t a settings file`);
    const wanted = [];
    for (const [p, v] of Object.entries(o.settings)) {
      const s = list.find((x) => x.path === p);
      if (s) wanted.push([s, v]); else t.note(`${clean(p).slice(0, 60)}: not a setting here`);
    }
    return many(t, wanted);
  }
  throw new Usage(`settings has no "${what}"`);
}

// ---- devices ----

const how = (d) => (d.connected ? 'connected' : d.nearby ? 'nearby' : d.paired ? 'not connected' : d.via ? 'through another device' : '');
async function devices(t) {
  only(t.args, 0);
  const list = await t.api.call('devices');
  t.out(list, () => (list.length ? table(list.map((d) => [d.name || d.id, OS[d.os] || d.os, how(d) + (d.paired ? '' : ', not paired'), d.id])) : 'No devices yet. Pair one in TwinDesk'));
}
async function until(fn, secs) { const end = Date.now() + secs * 1000; for (;;) { const v = await fn(); if (v || Date.now() >= end) return v; await pause(300); } }

async function connect(t) {
  if (t.args.length !== 1) throw new Usage('connect <device>');
  const wait = seconds(t.opts.wait, 15);
  const d = await device(t, t.args[0]);
  await t.api.call('connect', d.id);
  const up = await until(async () => (await t.api.call('devices')).some((x) => x.id === d.id && x.connected), wait);
  if (!up && wait) refuse(`${d.name || d.id} didn’t connect in ${wait} seconds`);
  t.out({ id: d.id, connected: !!up }, () => (up ? `${d.name || d.id} is connected` : `Asked ${d.name || d.id}`));
}
async function disconnect(t) {
  only(t.args, 1);
  const up = (await t.api.call('devices')).filter((d) => d.connected);
  const d = t.args[0] ? await device(t, t.args[0]) : up.length === 1 ? up[0] : refuse(up.length ? `Which one? ${up.map((x) => x.name).join(', ')}` : 'Nothing is connected');
  await t.api.call('disconnect', d.id);
  t.out({ id: d.id, connected: false }, () => `${d.name || d.id} is disconnected`);
}

// ---- layouts ----

const WORDS = { above: 'top', up: 'top', over: 'top', below: 'bottom', down: 'bottom', under: 'bottom' };
const sideOf = (w) => { const s = String(w || '').toLowerCase(); return WORDS[s] || (SIDES.includes(s) ? s : ''); };
const pair = (v, what) => { const m = /^(-?\d+),(-?\d+)$/.exec(v); if (!m) throw new Usage(`${what}: two whole numbers, as 1,-2`); return { x: Number(m[1]), y: Number(m[2]) }; };
const box = (list) => { const x = Math.min(...list.map((m) => m.x)), y = Math.min(...list.map((m) => m.y)); return { x, y, w: Math.max(...list.map((m) => m.x + m.width)) - x, h: Math.max(...list.map((m) => m.y + m.height)) - y }; };

async function whole(t) {
  const [l, list] = [await t.api.call('layout.get'), await t.api.call('devices')];
  if (!t.info.multi) return { multi: false, side: l.side, along: l.along === undefined ? null : l.along };
  const map = await t.api.call('layout.map');
  const name = (id) => (id === t.info.id ? t.info.name || 'this computer' : (list.find((d) => d.id === id) || {}).name || id);
  return { multi: true, self: t.info.id, cells: l.cells.map((c) => ({ id: c.id, name: name(c.id), x: c.x, y: c.y })), arranged: map.arranged, skip: map.skip, positions: map.positions, monitors: map.monitors.map((m) => ({ ...m, name: name(m.device) })) };
}
function draw(w) {
  if (!w.multi) return w.side ? `The other computer is ${{ left: 'on the left', right: 'on the right', top: 'above', bottom: 'below' }[w.side]}${w.along === null ? '' : `, ${w.along} along`}` : 'No side was picked yet';
  const xs = [...new Set(w.cells.map((c) => c.x))].sort((a, b) => a - b), ys = [...new Set(w.cells.map((c) => c.y))].sort((a, b) => a - b);
  const cell = (x, y) => { const c = w.cells.find((k) => k.x === x && k.y === y); return c ? `[${c.name}${c.id === w.self ? ' *' : ''}]` : ''; };
  return [table(ys.map((y) => xs.map((x) => cell(x, y)))), '* this computer', '', `Monitors, ${w.arranged ? 'where you put them' : 'lined up from the grid'}`, table(w.monitors.map((m) => [m.name, m.id, `${m.width} x ${m.height}`, `at ${m.x},${m.y}`])),
    w.skip ? 'The pointer passes devices that are away' : 'The pointer stops at devices that are away'].join('\n');
}
const tell = async (t) => { const w = await whole(t); t.later(w, draw(w)); };
const moved = (r) => (r && r.ok ? r : refuse((r && { disconnected: 'Every device has to be next to another', cells: 'That isn’t a layout' }[r.why]) || (r && r.why) || 'TwinDesk didn’t take it'));

// layout set …: one-to-one a side of this computer; in Multi-device a side of any device, in the grid, or on the map once
// someone arranged it (or with --offset).
async function place(t, words) {
  const { offset, cell, at } = t.opts;
  if ([offset, cell, at].filter((x) => x !== undefined).length > 1) throw new Usage('One of --offset, --cell and --at');
  if (offset !== undefined && !/^-?\d{1,5}$/.test(offset)) throw new Usage('--offset: a whole number of pixels');
  const w = [...words];
  let who = '', side = '', by = 'this';
  if (w.length && !(sideOf(w[0]) && w.length !== 2) && !(w.length >= 2 && sideOf(w[0]) && /^of$/i.test(w[1]))) who = w.shift();
  if (w.length) { side = sideOf(w.shift()); if (!side) throw new Usage(`Sides: ${SIDES.join(', ')}`); }
  if (w.length && /^of$/i.test(w[0])) { w.shift(); if (!w.length) throw new Usage('of which device?'); by = w.shift(); }
  if (w.length || (!side && !cell && !at) || (side && (cell || at))) throw new Usage('layout set [device] <side> [of <device>], or layout set <device> --cell x,y');

  if (!t.info.multi) {
    if (cell || at) refuse('One-to-one there is no grid or map: twindesk layout set left, right, top or bottom');
    if (who && who !== 'this') await device(t, who);
    if (by !== 'this') { if (who !== 'this') refuse('One-to-one there are two computers: this one and the other'); await device(t, by); }
    if (who === 'this') side = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }[side];
    if (offset === undefined) moved(await t.api.call('layout.set', { side })); else moved(await t.api.call('layout.move', { side, along: Number(offset) * (who === 'this' ? -1 : 1) }));
    return tell(t);
  }

  const l = await whole(t);
  const list = l.cells.map((c) => ({ id: c.id, name: c.name }));
  const idOf = (n) => (n === 'this' ? t.info.id : pick(list, n).id);
  const others = list.filter((c) => c.id !== t.info.id);
  const id = who ? idOf(who) : others.length === 1 ? others[0].id : refuse(others.length ? 'Which device? twindesk layout set <device> <side>' : 'There is no other device to place');
  if (cell) { moved(await t.api.call('layout.move', { id, cell: pair(cell, '--cell') })); return tell(t); }
  if (at) { moved(await t.api.call('layout.move', { id, ...pair(at, '--at'), snap: 0 })); return tell(t); }
  const to = idOf(by);
  if (to === id) throw new Usage('A device can’t be next to itself');
  if (!l.arranged && offset === undefined) {
    const c = l.cells.find((x) => x.id === to), [dx, dy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[side];
    moved(await t.api.call('layout.move', { id, cell: { x: c.x + dx, y: c.y + dy } }));
    return tell(t);
  }
  const mine = box(l.monitors.filter((m) => m.device === id)), b = box(l.monitors.filter((m) => m.device === to)), o = Number(offset || 0);
  const spot = { left: { x: b.x - mine.w, y: b.y + o }, right: { x: b.x + b.w, y: b.y + o }, top: { x: b.x + o, y: b.y - mine.h }, bottom: { x: b.x + o, y: b.y + b.h } }[side];
  moved(await t.api.call('layout.move', { id, ...spot, ...(offset === undefined ? {} : { snap: 0 }) }));
  if (offset !== undefined) {
    const now = (await whole(t)).monitors, x = box(now.filter((m) => m.device === id)), y = box(now.filter((m) => m.device === to));
    if (x.x - y.x !== spot.x - b.x || x.y - y.y !== spot.y - b.y) t.note('Not exactly there: another device is in the way');
  }
  return tell(t);
}

const savedFile = (t) => path.join(t.dir, 'layouts.json');
function saved(t) {
  let v = null;
  try { v = JSON.parse(fs.readFileSync(savedFile(t), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') refuse(`Your saved layouts can’t be read: ${savedFile(t)} is damaged`, 4); }
  return new Map(Object.entries(v && typeof v === 'object' ? v : {}));
}
const nameOf = (rest) => { if (rest.length !== 1 || !rest[0].trim() || rest[0].length > 60) throw new Usage('One name, up to 60 letters'); return rest[0].trim(); };
const keep = (t, change) => require('./offline.js').locked(t.dir, async () => { const all = saved(t); change(all); require('./offline.js').writeWhole(savedFile(t), JSON.stringify(Object.fromEntries(all), null, 2)); });

async function restore(t, name) {
  const s = saved(t).get(name) || refuse(`No layout "${name}". See twindesk layout list`);
  if (s.multi !== t.info.multi) refuse(`"${name}" was saved ${s.multi ? 'in Multi-device' : 'one-to-one'}`);
  if (!s.multi) { moved(s.along === null ? await t.api.call('layout.set', { side: s.side }) : await t.api.call('layout.move', { side: s.side, along: s.along })); return tell(t); }
  let off = [];
  await t.api.batch(async () => {
    const now = await whole(t), here = new Set(now.cells.map((c) => c.id));
    const gone = s.cells.filter((c) => !here.has(c.id));
    if (gone.length) t.note(`Not here any more: ${gone.map((c) => clean(c.name || c.id)).join(', ')}`);
    const cells = s.cells.filter((c) => here.has(c.id)).map(({ id, x, y }) => ({ id, x, y }));
    if (cells.length < 2) refuse('Too few of its devices are left');
    // Those that came since stay: where one is in the way, everything moves one row below.
    moved(await t.api.call('layout.set', { cells: clear(cells, now.cells.filter((c) => !cells.some((k) => k.id === c.id))) }));
    if (s.skip !== now.skip) moved(await t.api.call('layout.move', { skip: s.skip }));
    if (!s.positions) { if (now.arranged) moved(await t.api.call('layout.move', { reset: true })); return; }
    // The map closes up around each device put down, so the first ones may need a second go. Seen from this computer:
    // the plane has no place of its own.
    const ids = Object.keys(s.positions).filter((id) => here.has(id) && id !== t.info.id);
    const from = s.positions[t.info.id];
    for (let i = 0; from && i < 4; i++) {
      const p = (await whole(t)).positions, me = p[t.info.id];
      off = ids.filter((id) => !p[id] || p[id].x - me.x !== s.positions[id].x - from.x || p[id].y - me.y !== s.positions[id].y - from.y);
      if (!off.length || i === 3) break;
      for (const id of off) moved(await t.api.call('layout.move', { id, x: s.positions[id].x - from.x + me.x, y: s.positions[id].y - from.y + me.y, snap: 0 }));
    }
  });
  if (off.length) t.note(`${off.length === 1 ? 'One device is' : `${off.length} devices are`} not exactly where it was: monitors changed since`);
  return tell(t);
}
function clear(cells, others) {
  for (const c of others) if (cells.some((k) => k.x === c.x && k.y === c.y)) {
    const row = Math.max(...cells.map((k) => k.y)) + 1, x = cells.find((k) => k.y === row - 1).x;
    return [...cells, ...others.map((k, i) => ({ id: k.id, x: x + i, y: row }))];
  }
  return cells;
}

async function layout(t) {
  const [what = 'show', ...rest] = t.args;
  if (what === 'show') { only(rest, 0); const w = await whole(t); return t.out(w, () => draw(w)); }
  if (what === 'set') return place(t, rest);
  if (what === 'reset' || what === 'skip') {
    if (!t.info.multi) refuse('Only in Multi-device');
    const on = what === 'skip' ? yes(rest[0] || '') : null;
    if (what === 'skip' ? on === null || rest.length !== 1 : rest.length) throw new Usage('layout reset, or layout skip on|off');
    moved(await t.api.call('layout.move', what === 'skip' ? { skip: on } : { reset: true }));
    return tell(t);
  }
  if (what === 'list') {
    only(rest, 0);
    const all = [...saved(t)].map(([name, s]) => ({ name, multi: s.multi, devices: s.multi ? s.cells.length : 2, saved: s.saved }));
    return t.out(all, () => (all.length ? table(all.map((s) => [s.name, s.multi ? 'Multi-device' : 'one-to-one', `${s.devices} devices`, String(s.saved || '').slice(0, 10)])) : 'No saved layouts. twindesk layout save <name>'));
  }
  if (what === 'save') {
    const name = nameOf(rest), w = await whole(t);
    if (!w.multi && !w.side) refuse('No side was picked yet');
    await keep(t, (all) => { if (all.size >= 100 && !all.has(name)) refuse('100 layouts are saved already'); all.set(name, { ...(w.multi ? { multi: true, cells: w.cells, skip: w.skip, positions: w.arranged ? w.positions : null } : w), saved: new Date().toISOString() }); });
    return t.out({ saved: name }, () => `Saved "${name}"`);
  }
  if (what === 'load' || what === 'apply') return restore(t, nameOf(rest));
  if (what === 'delete') { const name = nameOf(rest); await keep(t, (all) => { if (!all.delete(name)) refuse(`No layout "${name}"`); }); return t.out({ deleted: name }, () => `Deleted "${name}"`); }
  throw new Usage(`layout has no "${what}"`);
}

async function monitors(t) {
  if (t.args[0] === 'list') t.args.shift();
  only(t.args, 0);
  const [list, all] = [await t.api.call('monitors'), await t.api.call('devices')];
  if (!t.info.running && list.length) t.note('As they were when TwinDesk last started');
  t.out(list, () => (list.length ? table(list.map((m) => [m.device ? (all.find((d) => d.id === m.device) || {}).name || m.device : 'this computer', m.id, m.name || 'Monitor', `${m.width} x ${m.height}`, `at ${m.x},${m.y}`, `${Math.round((m.scale || 1) * 100)}%${m.primary ? ', main' : ''}`])) : 'Not known yet: start TwinDesk once'));
}

// ---- what needs the app ----

const text = async (t, words) => (words.length === 1 && words[0] === '-' ? t.read() : words.join(' '));
const MODES = { home: 'The keyboard and mouse are here', driving: 'The keyboard and mouse are on', driven: 'The keyboard and mouse here are used from' };

async function status(t) {
  only(t.args, 0);
  const list = await t.api.call('devices');
  const ask = async (n) => { try { return await t.api.call(n); } catch (_) { return null; } };
  const o = { ...t.info, devices: list.filter((d) => d.connected), paired: list.filter((d) => d.paired).length, layout: await ask('layout.get') };
  if (t.info.running) Object.assign(o, { kvm: await ask('kvm.get'), locked: await ask('kvm.locked'), sharing: await ask('share.get') });
  const name = (id) => (list.find((d) => d.id === id) || {}).name || 'the other computer';
  t.out(o, () => [
    `TwinDesk ${o.version} ${o.running ? 'is running' : 'isn’t running'}${o.multi ? ', Multi-device' : ''}`,
    ...(o.running ? [o.devices.length ? `Connected: ${o.devices.map((d) => clean(d.name || d.id)).join(', ')}` : 'Nothing is connected'] : []), `Paired devices: ${o.paired}`,
    ...(o.kvm ? [`${MODES[o.kvm.mode] || MODES.home}${o.kvm.mode === 'driving' || o.kvm.mode === 'driven' ? ` ${clean(name(o.kvm.device))}` : ''}${o.locked ? ', and locked there' : ''}`] : []),
    ...(o.sharing && o.sharing.on ? ['This screen is shared'] : []),
  ].join('\n'));
}

async function kvm(t) {
  const [what, ...rest] = t.args;
  if (what === 'on' || what === 'off') { only(rest, 0); return change(t, find(await t.api.call('list'), 'kvm.linked'), what); }
  if (!what) { const k = await t.api.call('kvm.get'); return t.out(k, () => `${k.mode}${k.device ? ` ${k.device}` : ''}`); }
  if (what === 'home') { only(rest, 0); await t.api.call('kvm.home'); return t.out({ mode: 'home' }, () => 'The keyboard and mouse are here'); }
  if (what !== 'to' || rest.length !== 1) throw new Usage('kvm to <device>, kvm home, kvm on or kvm off');
  if (!t.info.multi) refuse('One-to-one, push the pointer over the edge or double-tap the hotkey: jumping to a computer is Multi-device’s');
  const d = await device(t, rest[0]);
  if (!await t.api.call('kvm.to', d.id)) refuse(d.connected ? `${d.name} didn’t take the keyboard and mouse. Is sharing on, on both?` : `${d.name} isn’t connected`);
  return t.out({ mode: 'driving', device: d.id }, () => `The keyboard and mouse are on ${d.name}`);
}

async function clipboard(t) {
  const [what, ...rest] = t.args;
  if (t.opts.device && what !== 'send') throw new Usage('--device goes with clipboard send');
  if (what === 'get') { only(rest, 0); const v = String(await t.api.call('clipboard.get') || ''); return t.opts.json ? t.json({ text: v }) : t.raw(v); }
  if (what === 'set') { if (!rest.length) throw new Usage('clipboard set <text>, or - to read it'); const v = await text(t, rest); if (v.length > 1e6) refuse('Too long: up to a million letters'); await t.api.call('clipboard.set', v); return t.out({ ok: true }, () => 'Copied'); }
  if (what === 'send') {
    const v = rest.length ? await text(t, rest) : undefined;
    const d = t.opts.device ? await device(t, t.opts.device) : null;
    const r = await t.api.call('clipboard.send', d ? d.id : '', ...(v === undefined ? [] : [v]));
    if (r === false) refuse('It wasn’t sent');
    return t.out({ ok: true }, () => 'Sent');
  }
  throw new Usage('clipboard get, set or send');
}

async function send(t) {
  if (!t.args.length) throw new Usage('send <file>... [--to device]');
  const files = [];
  for (const a of t.args) {
    // cmd and PowerShell leave * to the program.
    const got = process.platform === 'win32' && /[*?]/.test(a) && fs.globSync ? fs.globSync(a) : [a];
    if (!got.length) refuse(`No file matches ${a}`);
    files.push(...got.map((f) => path.resolve(f)));
  }
  for (const f of files) if (!fs.existsSync(f)) refuse(`There is no ${f}`);
  if (files.length > 1000) refuse('Up to 1000 files at once');
  const up = (await t.api.call('devices')).filter((d) => d.connected);
  const d = t.opts.to ? await device(t, t.opts.to) : up.length > 1 ? refuse(`To which one? --to ${up.map((x) => x.name).join(', ')}`) : up[0] || refuse('Nothing is connected');
  await t.api.call('send', files, d.id);
  t.out({ files, device: d.id }, () => `${files.length === 1 ? path.basename(files[0]) : `${files.length} files`} on the way to ${clean(d.name || d.id)}. TwinDesk shows how far it is`);
}

const phoneOf = async (t) => { if (!t.opts.device) return ''; const d = await device(t, t.opts.device); return d.phone ? d.id : refuse(`${d.name} isn’t a phone`); };
async function notify(t) {
  const [title, ...rest] = t.args;
  if (!title) throw new Usage('notify <title> [text]');
  const id = await phoneOf(t);
  if (id) done(await t.api.call('actions.run', { id: 'phone.notify', args: { title, text: rest.join(' ') }, device: id })); else await t.api.call('notify', title, rest.join(' '));
  t.out({ ok: true }, () => 'Shown');
}
async function phone(t) {
  only(t.args, 1);
  const what = t.args[0], id = await phoneOf(t);
  if (what === 'lock') await t.api.call('phone.lock', id); else if (what === 'ring' || what === 'stop') await t.api.call('phone.ring', what === 'ring', id); else throw new Usage('phone ring, stop or lock');
  t.out({ ok: true }, () => ({ lock: 'Asked the phone to lock', ring: 'The phone rings. twindesk phone stop ends it', stop: 'Asked the phone to stop' }[what]));
}
const done = (r) => (r && r.ok === false ? refuse(r.why || 'It didn’t work') : r);

async function share(t) {
  const [what = 'list'] = t.args;
  only(t.args, 1);
  if (what === 'list') { const s = await t.api.call('share.get'); return t.out(s, () => (s.targets.length ? table(s.targets.map((x) => [x.name || x.device, x.mode, x.status])) : s.on ? `Shared, ${s.mode}` : 'Not shared')); }
  if (what === 'stop') { const d = t.opts.device ? await device(t, t.opts.device) : null; done(await t.api.call('share.stop', ...(d ? [d.id] : []))); return t.out({ on: false }, () => 'Not shared any more'); }
  if (what !== 'start') throw new Usage('share start, stop or list');
  const mode = t.opts.mode || 'mirror', wait = seconds(t.opts.wait, 30);
  if (!['mirror', 'extend'].includes(mode)) throw new Usage('--mode: mirror or extend');
  if (!t.info.running) { t.note('Starting TwinDesk…'); await t.launch(60); }
  const id = t.opts.device ? (await device(t, t.opts.device)).id : '';
  if (!await until(async () => (await t.api.call('devices')).some((d) => d.connected && (!id || d.id === id)), wait)) refuse('No device connected in time');
  const r = done(await t.api.call('share.start', { mode, device: id, monitor: t.opts.monitor || '' }));
  return t.out(r.value, () => (mode === 'extend' ? 'This computer has another display there' : 'This screen is shared'));
}

async function actions(t) {
  const [what = 'list', ...rest] = t.args;
  const list = await t.api.call('actions.catalog');
  if (what === 'list') { only(rest, 1); const q = (rest[0] || '').toLowerCase(), some = list.filter((a) => `${a.id} ${a.label} ${a.group}`.toLowerCase().includes(q)); return t.out(some, () => table(some.map((a) => [a.id, a.label, a.fields.map((f) => `${f.key}=${f.type}`).join(' '), a.why || '']))); }
  if (what !== 'run' || !rest.length) throw new Usage('actions list, or actions run <action> [key=value]...');
  const a = list.find((x) => x.id === rest[0]) || refuse(`No action "${rest[0]}". See twindesk actions list`);
  const args = {};
  for (const w of rest.slice(1)) {
    const at = w.indexOf('='), key = w.slice(0, at), f = a.fields.find((x) => x.key === key);
    if (at < 1 || !f) throw new Usage(`${a.id}: ${a.fields.map((x) => `${x.key}=…`).join(' ') || 'takes nothing'}`);
    const v = w.slice(at + 1);
    if (f.type === 'number') { if (!v || !Number.isFinite(Number(v))) throw new Usage(`${key}: a number`); args[key] = Number(v); }
    else if (f.type === 'switch') { if (yes(v) === null) throw new Usage(`${key}: on or off`); args[key] = yes(v); }
    else if (f.type === 'steps') { try { args[key] = JSON.parse(v); } catch (_) { throw new Usage(`${key}: JSON`); } }
    else if (f.type === 'path') args[key] = path.resolve(v);
    else if (f.type === 'paths') args[key] = [path.resolve(v)];
    else args[key] = v;
  }
  const d = t.opts.device ? await device(t, t.opts.device) : null;
  const r = done(await t.api.call('actions.run', { id: a.id, args, ...(d ? { device: d.id } : {}) }));
  return t.out(r, () => 'Done');
}

async function plugins(t) {
  const [what = 'list', ...rest] = t.args;
  const list = await t.api.call('plugins.list');
  if (what === 'list') { only(rest, 0); return t.out(list, () => (list.length ? table(list.map((p) => [p.id, p.name, p.version, p.running ? 'running' : p.on ? 'on' : 'off'])) : 'No plugins')); }
  if (!['on', 'off'].includes(what) || rest.length !== 1) throw new Usage('plugins list, on <plugin> or off <plugin>');
  const p = list.find((x) => x.id === rest[0] || x.name.toLowerCase() === rest[0].toLowerCase()) || refuse(`No plugin "${rest[0]}"`);
  const r = done(await t.api.call('plugins.set', p.id, what === 'on'));
  if (r.restart) t.note('Restart TwinDesk to see all of it');
  return t.out({ id: p.id, on: what === 'on' }, () => `${p.name} is ${what}${p.id === 'twindesk-cli' && what === 'off' ? '. Switch it on again in TwinDesk' : ''}`);
}

async function watch(t) {
  const all = await t.api.call('events.names');
  const names = t.args.length ? t.args : all;
  for (const n of names) if (!all.includes(n)) throw new Usage(`No event "${n}". ${all.join(', ')}`);
  const line = (event, d) => {
    const at = new Date();
    if (t.opts.json) return t.print(JSON.stringify({ at: at.toISOString(), event, ...(d && typeof d === 'object' ? { data: d } : {}) }));
    return t.print(clean([at.toTimeString().slice(0, 8), event, ...Object.entries(d || {}).filter(([, v]) => v !== '' && v !== null && typeof v !== 'object').map(([k, v]) => `${k}=${/\s/.test(String(v)) ? JSON.stringify(v) : v}`)].join(' ')));
  };
  const over = new Promise((r) => t.api.gone(r));
  await t.api.watch(names, line);
  await over;
  return refuse('TwinDesk went away', 3);
}

async function start(t) {
  only(t.args, 0);
  if (t.info.running && t.opts.hidden) return t.out({ running: true }, () => 'TwinDesk is running already');
  const wait = seconds(t.opts.wait, 0);
  await t.launch(wait, !t.opts.hidden);
  return t.out({ running: true, ready: wait > 0 }, () => (wait ? 'TwinDesk is running' : 'Started TwinDesk'));
}

const RUN = {
  status, devices, connect, disconnect, layout, monitors, kvm, clipboard, send, notify, phone, share, settings, actions, plugins, watch, start,
  mouse: async (t) => {
    if (t.args[0] !== 'lock') return group(t, 'mouse');
    only(t.args, 2);
    if (t.args[1] === undefined) { const on = await t.api.call('kvm.locked'); return t.out({ locked: on }, () => onOff(on)); }
    const on = yes(t.args[1]);
    if (on === null) throw new Usage('mouse lock on|off');
    done(await t.api.call('kvm.lock', on));
    return t.out({ locked: on }, () => (on ? 'The pointer stays where it is' : 'The pointer can cross again'));
  },
  keyboard: (t) => group(t, 'keyboard'), audio: (t) => group(t, 'audio'),
  pair: (t) => { if (t.args[0] === 'list') t.args.shift(); else if (t.args.length) refuse('Pairing needs a person at TwinDesk’s window. twindesk pair list shows the paired ones'); return pairs(t); },
};
async function pairs(t) { only(t.args, 0); const list = (await t.api.call('devices')).filter((d) => d.paired); t.out(list, () => (list.length ? table(list.map((d) => [d.name || d.id, OS[d.os] || d.os, how(d), d.id])) : 'No paired devices. Pair one in TwinDesk')); }

module.exports = { RUN, GROUPS, table, clean, valueOf, onOff };
