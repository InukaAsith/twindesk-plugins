// TwinDesk plugins. GPL-3.0, see LICENSE.
// A layout of controls ("scheme"): what each kind of control has, the check of a file that says it is one, and the files
// NectarLink makes (docs/guide/mirroring.md there describes them). No I/O.
//   {format: 'twindesk-keymap', version: 1, name, app, note, landscape: [control], portrait: [control]}
//   A control: {type, x, y, …}. x, y and every place: 0 to 1 of the picture, from the left and the top. Lengths (r, far…):
//   parts of the picture's shorter side, so a circle is a circle whatever the screen's shape.
// The editor builds its options from KINDS too, so what can be set and what is accepted are one list.
'use strict';

const K = require('./keys.js');

const FORMAT = 'twindesk-keymap';
const VERSION = 1;
const MAX_FILE = 256 * 1024;
const MAX_CONTROLS = 120; // in each orientation
const MAX_STEPS = 100;
const WAYS = ['landscape', 'portrait'];
const STICKS = [['', 'None'], ['left', 'Left stick'], ['right', 'Right stick']];

const num = (k, label, def, min, max, step, o) => ({ k, label, t: 'num', def, min, max, step, ...o });
const pick = (k, label, options, o) => ({ k, label, t: 'pick', def: options[0][0], options, ...o });
const yes = (k, label, o) => ({ k, label, t: 'yes', def: false, ...o });
const R = (def) => num('r', 'Size', def, 0.02, 1, 0.01);
const ANGLE = num('angle', 'Direction (degrees: 0 right, 90 down)', 0, -180, 180, 5);
const SENS = [num('sensX', 'Sensitivity, sideways', 1, 0.05, 10, 0.05), num('sensY', 'Sensitivity, up and down', 1, 0.05, 10, 0.05)];
const RECENTRE = [
  num('range', 'How far the finger goes before it starts again', 0.35, 0.05, 1, 0.01),
  num('gap', 'Pause before it starts again (ms)', 0, 0, 200, 5),
  num('rest', 'Lift when the mouse rests (ms, 0 never)', 0, 0, 5000, 50),
];
const HERO = { k: 'hero', label: 'Your character', def: [0.5, 0.5] };
const REACH = num('reach', 'Mouse distance for the full throw', 0.35, 0.05, 1.5, 0.05);

// keys: [name, label, where its chip sits: {to: a point} | {r: a length, at: degrees or the name of an angle}, default key]
// points: other places it has. fields: what else can be set; when: shown only while another field has that value.
const KINDS = {
  tap: { label: 'Tap spot', hint: 'A finger there while you hold the key', keys: [['key', 'Key']], fields: [
    pick('mode', 'How', [['hold', 'While the key is held'], ['toggle', 'Press to hold, press again to let go'], ['tap', 'One short tap']]), num('time', 'Tap length (ms)', 60, 20, 2000, 10, { when: ['mode', 'tap'] })] },
  repeat: { label: 'Repeated tap', hint: 'Taps again and again', keys: [['key', 'Key']], fields: [
    num('rate', 'Taps a second', 10, 1, 25, 1), pick('mode', 'How', [['hold', 'While the key is held'], ['toggle', 'Press to start, press again to stop'], ['count', 'A number of taps']]), num('count', 'Taps', 3, 1, 100, 1, { when: ['mode', 'count'] })] },
  dpad: { label: 'D-pad', hint: 'A movement stick', keys: [['up', 'Up', { r: 'r', at: -90 }, 'KeyW'], ['left', 'Left', { r: 'r', at: 180 }, 'KeyA'], ['down', 'Down', { r: 'r', at: 90 }, 'KeyS'], ['right', 'Right', { r: 'r', at: 0 }, 'KeyD'], ['fast', 'Go the longer distance', { r: 'far', at: -45 }]], fields: [
    R(0.18), num('far', 'Longer distance (run)', 0.26, 0.02, 1, 0.01), yes('double', 'Press a direction twice to go the longer distance'), pick('stick', 'Controller', STICKS)] },
  aim: { label: 'Aim, pan and shoot', hint: 'The mouse looks around, a click fires', keys: [['key', 'Start and stop aiming', null, 'F1'], ['fire', 'Fire', { to: 'fireAt' }, 'Mouse0'], ['pause', 'Free the mouse', { r: 'range', at: 90 }]], points: [{ k: 'fireAt', label: 'Fire', def: [0.86, 0.6] }], fields: [
    ...SENS, ...RECENTRE, pick('pauseMode', 'Free the mouse', [['hold', 'While its key is held'], ['toggle', 'Press, and press again']]), pick('stick', 'Controller', STICKS)] },
  look: { label: 'Free look', hint: 'Look around with the mouse or keys', keys: [['key', 'Look with the mouse'], ['up', 'Up', { r: 'range', at: -90 }], ['left', 'Left', { r: 'range', at: 180 }], ['down', 'Down', { r: 'range', at: 90 }], ['right', 'Right', { r: 'range', at: 0 }]], fields: [
    pick('mode', 'How', [['hold', 'While the key is held'], ['toggle', 'Press, and press again']]), ...SENS, num('speed', 'Speed with keys', 0.8, 0.05, 5, 0.05), ...RECENTRE, pick('stick', 'Controller', STICKS)] },
  swipe: { label: 'Swipe', hint: 'One quick drag, in any direction', keys: [['key', 'Key', { r: 'r', at: 'angle' }], ['back', 'The other way', { r: 'r', at: 'angle', turn: 180 }]], fields: [
    R(0.2), ANGLE, num('time', 'Time (ms)', 120, 20, 3000, 10), yes('stay', 'Keep the finger down until the key is let go')] },
  zoom: { label: 'Zoom', hint: 'Two fingers apart or together', keys: [['in', 'Zoom in', { r: 'r', at: 'angle' }], ['out', 'Zoom out', { r: 'r', at: 'angle', turn: 180 }]], fields: [
    R(0.25), ANGLE, num('speed', 'Speed while held', 1, 0.1, 5, 0.1), num('step', 'Each press or wheel notch', 0.15, 0.02, 1, 0.01)] },
  rotate: { label: 'Rotate', hint: 'Two fingers turning', keys: [['left', 'Turn left', { r: 'r', at: 180 }], ['right', 'Turn right', { r: 'r', at: 0 }]], fields: [
    R(0.2), num('speed', 'Speed while held (degrees a second)', 120, 10, 720, 10), num('step', 'Each press or wheel notch (degrees)', 15, 1, 180, 1)] },
  walk: { label: 'MOBA movement', hint: 'Walk to where you click', keys: [['key', 'Walk to the pointer', null, 'Mouse2'], ['stop', 'Stop', { r: 'r', at: 90 }]], points: [HERO], fields: [
    R(0.16), pick('mode', 'How', [['click', 'Click, and it walks there'], ['hold', 'While held']]), num('pace', 'Time to walk the picture’s shorter side (ms)', 2500, 200, 20000, 100, { when: ['mode', 'click'] })] },
  skill: { label: 'MOBA skill pad', hint: 'Hold, aim with the mouse, let go', keys: [['key', 'Skill'], ['cancel', 'Cancel', { to: 'cancelAt' }]], points: [HERO, { k: 'cancelAt', label: 'Cancel', def: [0.85, 0.2] }], fields: [
    R(0.14), REACH, pick('mode', 'How', [['aim', 'Hold to aim, let go to cast'], ['quick', 'Cast at the pointer at once']])] },
  edge: { label: 'Edge scroll', hint: 'The pointer at the edge moves the map', keys: [['key', 'On and off (none: always on)']], fields: [
    num('margin', 'Width of the edge', 0.04, 0.01, 0.3, 0.01), num('speed', 'Speed', 0.8, 0.05, 5, 0.05), num('range', 'How far the finger goes before it starts again', 0.35, 0.05, 1, 0.01)] },
  scroll: { label: 'Scroll', hint: 'Scrolls a list', keys: [['up', 'Up', { r: 0.08, at: -90 }], ['down', 'Down', { r: 0.08, at: 90 }]], fields: [
    num('amount', 'Wheel notches each time', 1, 0.1, 10, 0.1), num('rate', 'Times a second while held', 10, 1, 30, 1)] },
  script: { label: 'Script', hint: 'Touches one after another', keys: [['key', 'Key']], fields: [
    pick('mode', 'How', [['once', 'Once'], ['hold', 'Again and again while held'], ['toggle', 'Again and again until pressed again']])], steps: true },
};
const STEPS = { down: ['finger', 'at'], move: ['finger', 'at', 'ms'], up: ['finger'], tap: ['at', 'ms'], wait: ['ms'], key: ['key', 'ms'] };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const round = (v) => Math.round(v * 10000) / 10000;
const bad = (why) => { throw new Error(why); };
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, max) : '');
const APP = /^[A-Za-z0-9_.-]{0,200}$/;

function unit(v, at) {
  if (typeof v !== 'number' || !(v >= 0 && v <= 1)) bad(`${at}: a number from 0 to 1`);
  return round(v);
}
const place = (v, at) => (isObj(v) ? { x: unit(v.x, `${at}.x`), y: unit(v.y, `${at}.y`) } : bad(`${at}: {x, y}`));
function number(v, min, max, at) {
  if (typeof v !== 'number' || !(v >= min && v <= max)) bad(`${at}: a number from ${min} to ${max}`);
  return round(v);
}

function step(s, at) {
  if (!isObj(s) || typeof s.do !== 'string' || !Object.hasOwn(STEPS, s.do)) bad(`${at}.do: ${Object.keys(STEPS).join(', ')}`);
  const o = { do: s.do };
  for (const f of STEPS[s.do]) {
    if (f === 'finger') { o.finger = number(s.finger === undefined ? 1 : s.finger, 1, 10, `${at}.finger`); if (!Number.isInteger(o.finger)) bad(`${at}.finger: a whole number`); }
    else if (f === 'at') { o.x = unit(s.x, `${at}.x`); o.y = unit(s.y, `${at}.y`); }
    else if (f === 'ms') o.ms = number(s.ms === undefined ? (s.do === 'move' ? 0 : 50) : s.ms, 0, 10000, `${at}.ms`);
    else o.key = K.board(s.key) || bad(`${at}.key: a key of the keyboard`);
  }
  return o;
}

// One control, as it is kept: every field there, nothing else. Throws what is wrong and where.
function control(c, at = 'control') {
  if (!isObj(c)) bad(`${at}: a control`);
  if (typeof c.type !== 'string' || !Object.hasOwn(KINDS, c.type)) bad(`${at}.type: ${Object.keys(KINDS).join(', ')}`);
  const kind = KINDS[c.type];
  const o = { type: c.type, x: unit(c.x, `${at}.x`), y: unit(c.y, `${at}.y`) };
  for (const [k] of kind.keys) {
    if (c[k] === undefined || c[k] === '') { o[k] = ''; continue; }
    o[k] = K.key(c[k]) || bad(`${at}.${k}: not a key this knows`);
  }
  for (const f of kind.fields) {
    const v = c[f.k];
    if (v === undefined) o[f.k] = f.def;
    else if (f.t === 'num') o[f.k] = number(v, f.min, f.max, `${at}.${f.k}`);
    else if (f.t === 'yes') o[f.k] = typeof v === 'boolean' ? v : bad(`${at}.${f.k}: true or false`);
    else o[f.k] = f.options.some((x) => x[0] === v) ? v : bad(`${at}.${f.k}: ${f.options.map((x) => x[0] || '""').join(', ')}`);
  }
  for (const p of kind.points || []) o[p.k] = c[p.k] === undefined ? { x: p.def[0], y: p.def[1] } : place(c[p.k], `${at}.${p.k}`);
  if (kind.steps) {
    const list = c.steps === undefined ? [] : c.steps;
    if (!Array.isArray(list) || list.length > MAX_STEPS) bad(`${at}.steps: up to ${MAX_STEPS} steps`);
    o.steps = list.map((s, i) => step(s, `${at}.steps[${i}]`));
  }
  return o;
}

// A whole scheme → the same, cleaned. Throws a sentence.
function scheme(v) {
  if (!isObj(v)) bad('This isn’t a key mapping');
  if (v.format !== FORMAT) bad('This isn’t a key mapping');
  if (!Number.isInteger(v.version) || v.version < 1) bad('version: a whole number');
  if (v.version > VERSION) bad('This was made by a newer version of Key mapping: update the plugin');
  const o = { format: FORMAT, version: VERSION, name: text(v.name, 60) || bad('name: it needs one'), app: '', note: text(v.note, 500) };
  if (v.app !== undefined) o.app = typeof v.app === 'string' && APP.test(v.app) ? v.app : bad('app: an app’s package name, like com.example.game');
  for (const w of WAYS) {
    const list = v[w] === undefined ? [] : v[w];
    if (!Array.isArray(list) || list.length > MAX_CONTROLS) bad(`${w}: a list of up to ${MAX_CONTROLS} controls`);
    o[w] = list.map((c, i) => control(c, `${w}[${i}]`));
  }
  return o;
}

// NectarLink's profile. Its joystick's r is a part of the picture's width; ours of the shorter side (a 20:9 screen here).
const THEIRS = { MouseLeft: 'Mouse0', MouseMiddle: 'Mouse1', MouseRight: 'Mouse2', MouseX1: 'Mouse3', MouseX2: 'Mouse4' };
function fromNectar(v) {
  const way = v.orientation === 'portrait' ? 'portrait' : v.orientation === 'landscape' ? 'landscape' : bad('orientation: landscape or portrait');
  if (!Array.isArray(v.items) || v.items.length > MAX_CONTROLS) bad(`items: up to ${MAX_CONTROLS}`);
  const theirs = (k) => (typeof k === 'string' && Object.hasOwn(THEIRS, k) ? THEIRS[k] : k);
  const list = v.items.map((c, i) => {
    if (!isObj(c)) bad(`items[${i}]: an item`);
    if (c.type === 'tap') return { type: 'tap', key: theirs(c.key), x: c.x, y: c.y };
    if (c.type !== 'joystick') bad(`items[${i}].type: tap or joystick`);
    const keys = isObj(c.keys) ? c.keys : bad(`items[${i}].keys`);
    const r = Math.min(1, Math.max(0.02, number(c.r, 0, 1, `items[${i}].r`) * (way === 'landscape' ? 20 / 9 : 1)));
    return { type: 'dpad', x: c.x, y: c.y, r, far: r, up: theirs(keys.up), left: theirs(keys.left), down: theirs(keys.down), right: theirs(keys.right) };
  });
  return scheme({ format: FORMAT, version: 1, name: v.name, app: v.app === undefined || v.app === null ? '' : v.app, [way]: list });
}

// What a file has → a scheme. Throws a sentence.
function parse(file) {
  if (Buffer.byteLength(file) > MAX_FILE) bad('The file is too large for a key mapping');
  let v;
  try { v = JSON.parse(String(file).replace(/^\ufeff/, '')); } catch (_) { bad('This isn’t a key mapping'); }
  return isObj(v) && v.format === 1 && Array.isArray(v.items) ? fromNectar(v) : scheme(v);
}
const write = (s) => JSON.stringify(scheme(s), null, 2) + '\n';

// Where each of its keys shows: {x, y} of the picture, and dx, dy in shorter sides from there.
function chips(c) {
  const out = [];
  for (const [k, , at] of KINDS[c.type].keys) {
    if (!c[k]) continue;
    const p = at && at.to ? c[at.to] : c;
    let dx = 0, dy = 0;
    if (at && at.r) {
      const r = typeof at.r === 'number' ? at.r : c[at.r];
      const a = (((typeof at.at === 'string' ? c[at.at] : at.at) + (at.turn || 0)) * Math.PI) / 180;
      dx = r * Math.cos(a); dy = r * Math.sin(a);
    }
    out.push({ x: p.x, y: p.y, dx: round(dx), dy: round(dy), text: K.label(c[k]) });
  }
  return out;
}

// All of them for the picture while playing: what is at one place (a key and a controller's button) in one.
function shown(list) {
  const by = new Map();
  for (const c of list.flatMap(chips)) {
    const at = [c.x, c.y, c.dx, c.dy].join();
    if (by.has(at)) by.get(at).text += ` / ${c.text}`; else by.set(at, c);
  }
  return [...by.values()];
}

module.exports = { FORMAT, VERSION, MAX_FILE, MAX_CONTROLS, MAX_STEPS, WAYS, KINDS, STEPS, APP, control, scheme, parse, write, chips, shown, text };
