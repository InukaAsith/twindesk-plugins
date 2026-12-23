// TwinDesk plugins. GPL-3.0, see LICENSE.
// An automation as data: checked and cleaned (from the editor, the disk or somebody's file, all the same way), described
// in words, what is missing, what in it deserves a second look, values put into text, and import and export. No I/O.
//
//   automation {id, name, on, when: [trigger], match: 'all'|'any', if: [condition], do: [step],
//               busy: 'skip'|'queue'|'restart', cooldown (s), perMinute, limit (minutes), keepGoing,
//               from: 'me'|'import', allowed}     an imported one asks before what risks() lists, until allowed
'use strict';

const crypto = require('crypto');
const D = require('./defs.js');

const MAX = { automations: 200, when: 20, if: 20, steps: 100, depth: 4, file: 1024 * 1024, text: 4000, paths: 100, vars: 200 };
const CHOOSE = '?'; // a device of somebody else's file: to be chosen here
const FORMAT = 'twindesk-automations';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const newId = () => crypto.randomBytes(6).toString('hex');
const ID = /^[a-z0-9]{4,24}$/;
// No control characters, and none that turn the direction of what's shown around.
/* eslint-disable no-control-regex */
const line = (v, max = 200) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) : '');
const lines = (v, max = MAX.text) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) : '');
const num = (v, lo, hi, d) => (typeof v !== 'boolean' && v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
const whole = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const list = (v, max, what) => { if (v === undefined || v === null) return []; if (!Array.isArray(v)) throw new Error(`${what}: not a list`); if (v.length > max) throw new Error(`${what}: more than ${max}`); return v; };

// http or https, and no name and password in it. '' is none yet.
function address(v) {
  let s = line(v, 2000).trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[\w.-]+:\d+(\/|$)/.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s.replace(/\{\w+\}/g, 'x')); } catch (_) { throw new Error('Not a web address'); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) throw new Error('Only http and https addresses');
  if (u.username || u.password) throw new Error('No name or password in the address');
  if (/\{\w+\}/.test(s.split('?')[0])) throw new Error('Values can be used only after the ? of an address');
  return s;
}

function field(d, v) {
  switch (d.type) {
    case 'number': return Number(num(v, d.min, d.max, d.def === undefined ? d.min : d.def).toFixed(1));
    case 'select': return d.options.some((o) => o.value === v) ? v : d.def || d.options[0].value;
    case 'bool': return typeof v === 'boolean' ? v : d.def === true;
    case 'time': return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d.def;
    case 'days': return [...new Set(Array.isArray(v) ? v : [])].filter((x) => Number.isInteger(x) && x >= 0 && x <= 6).sort();
    case 'paths': return (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x && x.length <= 2000 && !/[\u0000-\u001f]/.test(x)).slice(0, MAX.paths);
    case 'url': return address(v);
    case 'lines': return v === undefined && d.def ? d.def : lines(v);
    case 'device': return line(v, 100);
    case 'keys': return line(v, 80);
    default: return v === undefined && d.def ? d.def : line(v, d.max || 500).trim();
  }
}
const shown = (d, x) => !d.show || Object.entries(d.show).every(([k, vs]) => vs.includes(x[k]));

function item(defs, raw, what) {
  const def = isObj(raw) && typeof raw.type === 'string' ? defs.get(raw.type) : null;
  if (!def) throw new Error(`${what} this version doesn’t know: ${line(isObj(raw) ? raw.type : '', 40) || 'nothing'}`);
  const out = { type: def.type };
  for (const d of def.fields) out[d.key] = field(d, raw[d.key]);
  return out;
}

const scalar = (v) => (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) ? v : typeof v === 'string' ? lines(v) : undefined);
// An action's own values: whatever the catalogue asks for, plain ones only. The app checks them again as it runs it.
function args(raw) {
  const out = {};
  for (const [k, v] of Object.entries(isObj(raw) ? raw : {}).slice(0, 12)) {
    if (!/^[a-z][A-Za-z]{0,19}$/.test(k) || ['k', 'what', 'steps'].includes(k)) continue;
    const x = Array.isArray(v) ? field({ type: 'paths' }, v) : scalar(v);
    if (x !== undefined) out[k] = x;
  }
  return out;
}

function steps(raw, what, box, depth = 0) {
  if (depth > MAX.depth) throw new Error('Steps inside steps: too deep');
  return list(raw, MAX.steps, what).map((r) => {
    if (++box.n > MAX.steps) throw new Error(`More than ${MAX.steps} steps`);
    const s = item(D.S, r, 'A step');
    if (s.type === 'action') {
      s.id = typeof r.id === 'string' && /^[a-z][\w.]{0,40}$/i.test(r.id) ? r.id : '';
      if (s.id === 'macro') throw new Error('A step this version doesn’t know: macro');
      s.args = args(r.args);
    } else if (s.type === 'if') Object.assign(s, { match: r.match === 'any' ? 'any' : 'all', if: conditions(r.if), then: steps(r.then, 'Then', box, depth + 1), else: steps(r.else, 'Otherwise', box, depth + 1) });
    else if (s.type === 'repeat') Object.assign(s, { times: Math.round(s.times), steps: steps(r.steps, 'Repeat', box, depth + 1) });
    else if (s.type === 'setting') s.value = scalar(r.value) === undefined ? '' : scalar(r.value);
    else if (s.type === 'set') s.name = varName(s.name);
    return s;
  });
}
const varName = (v) => String(v || '').replace(/[^A-Za-z0-9_]/g, '').replace(/^[^A-Za-z]+/, '').slice(0, 30);
const conditions = (raw) => list(raw, MAX.if, 'Conditions').map((c) => item(D.C, c, 'A condition'));

// Anything → a well-formed automation, or an error in a sentence. Nothing unknown is dropped in silence: an automation
// that lost a condition would do more than it says.
function clean(raw) {
  if (!isObj(raw)) throw new Error('Not an automation');
  return {
    id: typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : newId(),
    name: line(raw.name, 80).trim() || 'Automation',
    on: raw.on === true,
    when: list(raw.when, MAX.when, 'Triggers').map((t) => item(D.T, t, 'A trigger')),
    match: raw.match === 'any' ? 'any' : 'all',
    if: conditions(raw.if),
    do: steps(raw.do, 'Steps', { n: 0 }),
    busy: ['skip', 'queue', 'restart'].includes(raw.busy) ? raw.busy : 'skip',
    cooldown: whole(raw.cooldown, 0, 86400, 0),
    perMinute: whole(raw.perMinute, 1, 60, 20),
    limit: whole(raw.limit, 1, 1440, 10),
    keepGoing: raw.keepGoing === true,
    from: raw.from === 'import' ? 'import' : 'me',
    allowed: raw.allowed === true,
  };
}

// Every step, those inside others too.
function* walk(list) { for (const s of list) { yield s; for (const k of ['then', 'else', 'steps']) if (Array.isArray(s[k])) yield* walk(s[k]); } }
const everyCondition = (a) => [...a.if, ...[...walk(a.do)].flatMap((s) => (s.type === 'if' ? s.if : []))];

// ---- in words ----

// names: {device(id), action(id), automation(id)} → a name
function value(d, v, names) {
  if (d.type === 'select') return (d.options.find((o) => o.value === v) || {}).label || '';
  if (d.type === 'days') return v.length ? v.map((x) => DAYS[x]).join(', ') : 'every day';
  if (d.type === 'device') return v === '' ? d.none : v === CHOOSE ? 'to be chosen' : names.device(v) || 'a device that isn’t here';
  if (d.type === 'automation') return names.automation(v) || (v ? 'one that is gone' : '');
  if (d.type === 'bool') return v ? 'yes' : 'no';
  if (d.type === 'paths') return v.join(', ');
  return String(v);
}
// All of it, on one line: a line break shows as ⏎, so text can't pretend to be another line.
const flat = (s) => String(s).replace(/\n/g, ' ⏎ ');
// brief: for the list, without what is as it was at first.
function say(defs, x, names, brief) {
  const def = defs.get(x.type);
  if (x.type === 'action') {
    const more = Object.entries(x.args).filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${k === 'device' ? names.device(v) || 'a device that isn’t here' : Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v}`);
    return flat([names.action(x.id) || x.id || 'No action chosen', ...more].join(', '));
  }
  if (brief) {
    const some = def.fields.filter((d) => shown(d, x) && !(d.type === 'device' && x[d.key] === '') && !(d.type === 'select' && ['any', 'skip'].includes(x[d.key])) && !(Array.isArray(x[d.key]) && !x[d.key].length));
    const said = some.map((d) => (d.type === 'number' ? `${x[d.key]} ${d.label.toLowerCase()}` : value(d, x[d.key], names))).filter(Boolean);
    return flat(def.label + (said.length ? `: ${said.join(', ')}` : '')).slice(0, 160);
  }
  const parts = def.fields.filter((d) => shown(d, x)).map((d) => [d.label, value(d, x[d.key], names)]).filter(([, v]) => v !== '').map(([l, v]) => (l ? `${l}: ${v}` : v));
  if (x.type === 'setting') parts.push(String(x.value));
  return flat(def.label + (parts.length ? `. ${parts.join(', ')}` : ''));
}
// The whole automation: [{in: how far in, text}]
function describe(a, names) {
  const out = [];
  const put = (depth, text) => out.push({ in: depth, text });
  const conds = (l, match, depth) => l.forEach((c, i) => put(depth, `${i ? (match === 'any' ? 'or ' : 'and ') : ''}${say(D.C, c, names)}`));
  put(0, 'When');
  if (a.when.length) a.when.forEach((t) => put(1, say(D.T, t, names))); else put(1, 'You or another automation runs it');
  if (a.if.length) { put(0, 'Only if'); conds(a.if, a.match, 1); }
  put(0, 'Do');
  const go = (l, depth) => {
    for (const s of l) {
      put(depth, say(D.S, s, names));
      if (s.type === 'if') { conds(s.if, s.match, depth + 1); put(depth, 'Then'); go(s.then, depth + 1); if (s.else.length) { put(depth, 'Otherwise'); go(s.else, depth + 1); } }
      if (s.type === 'repeat') go(s.steps, depth + 1);
    }
  };
  go(a.do, 1);
  return out;
}

// What has to be filled in before it can be switched on.
function problems(a, ids) {
  const out = new Set();
  const look = (defs, l) => {
    for (const x of l) {
      const def = defs.get(x.type);
      for (const d of def.fields) {
        if (!shown(d, x)) continue;
        if (d.type === 'device' && x[d.key] === CHOOSE) out.add(`${def.label}: choose the device`);
        else if (d.need && (x[d.key] === '' || (Array.isArray(x[d.key]) && !x[d.key].length))) out.add(`${def.label}: ${d.label || 'something'} is missing`);
        else if (d.type === 'automation' && !ids.includes(x[d.key])) out.add('Run another automation: that one is gone');
      }
      if (x.type === 'action' && !x.id) out.add('A step has no action chosen');
      if (x.type === 'action' && x.args.device === CHOOSE) out.add('An action: choose the device');
      if (x.type === 'if' && !x.if.length) out.add('If: nothing to check');
    }
  };
  look(D.T, a.when);
  look(D.C, everyCondition(a));
  look(D.S, [...walk(a.do)]);
  if (!a.do.length) out.add('Nothing to do');
  return [...out];
}

// ---- what deserves a second look ----

// The actions that only change how this computer or a phone sounds, looks or is arranged. Any other, one unknown here
// too, counts as one that can do harm: programs, files, addresses, keys and typing.
const HARMLESS = /^(media\.\w+|volume\.\w+|mic\.mute|output|mix\.\w+|bright\.\w+|bt\.\w+|win\.(?!close)\w+|sys\.(lock|sleep|screenoff|darkmode|desktop|overview|switcher|screenshot|shotarea|dnd)|phone\.(ring|ringstop|lock|dnd|torch|volume|notify))$/;
const WHY = [[/^script$/, 'Runs a script'], [/^(app|open)$/, 'Opens a program or file'], [/^(keys|text|clip\.\w+)$/, 'Presses keys or types, which can run commands'], [/^phone\.send/, 'Sends something'], [/^obs\./, 'Records or streams']];
function riskOf(s) {
  if (s.type !== 'action') return D.S.get(s.type).risk || '';
  return !s.id || HARMLESS.test(s.id) ? '' : (WHY.find(([re]) => re.test(s.id)) || [0, 'Does something on this computer'])[1];
}
const risks = (a, names) => [...walk(a.do)].map((s) => ({ why: riskOf(s), text: say(D.S, s, names) })).filter((r) => r.why);

// ---- values ----

// {name} → its value. One pass: a value with {…} in it stays as it is. An unknown name stays too.
function fill(text, get, max = MAX.text) { return String(text).replace(/\{([A-Za-z]\w{0,29})\}/g, (all, k) => { const v = get(k); return v === undefined || v === null ? all : String(v); }).slice(0, max); }
// In an address only after the ?, and encoded: a value can't lead it elsewhere or add to it.
function fillUrl(url, get) {
  const i = url.indexOf('?');
  return i < 0 ? url : url.slice(0, i + 1) + url.slice(i + 1).replace(/\{([A-Za-z]\w{0,29})\}/g, (all, k) => { const v = get(k); return encodeURIComponent(v === undefined || v === null ? '' : String(v).slice(0, 1000).toWellFormed()); });
}

// ---- files ----

// Devices are named by ids of this network: they stay here, and are chosen again there.
function strip(x) {
  if (Array.isArray(x)) return x.map(strip);
  if (!isObj(x)) return x;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'device' && v ? CHOOSE : strip(v)]));
}
function toFile(all) {
  return JSON.stringify({ format: FORMAT, version: 1, automations: all.map((a) => { const { from, allowed, on, ...x } = strip(a); return x; }) }, null, 2) + '\n';
}
// A file's text → [automation], with ids of their own, off, and not allowed. They can only run each other.
function fromFile(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX.file) throw new Error('The file is too large');
  let raw;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (_) { throw new Error('Not an automations file'); }
  if (!isObj(raw) || raw.format !== FORMAT || !Array.isArray(raw.automations)) throw new Error('Not an automations file');
  if (raw.version !== 1) throw new Error('Made by a newer version of Automations');
  if (!raw.automations.length || raw.automations.length > 100) throw new Error('1 to 100 automations in a file');
  const ids = new Map();
  const out = raw.automations.map((r, i) => {
    let a;
    try { a = clean(strip(r)); } catch (e) { throw new Error(`${line(isObj(r) ? r.name : '', 80) || `Number ${i + 1}`}: ${e.message}`); }
    const id = newId();
    if (isObj(r) && typeof r.id === 'string') { if (ids.has(r.id)) throw new Error('Two automations with the same id'); ids.set(r.id, id); }
    return Object.assign(a, { id, on: false, from: 'import', allowed: false });
  });
  for (const a of out) for (const s of walk(a.do)) if (s.type === 'run') s.automation = ids.get(s.automation) || '';
  return out;
}

module.exports = { MAX, CHOOSE, DAYS, clean, walk, everyCondition, say, describe, problems, riskOf, risks, fill, fillUrl, toFile, fromFile, newId, varName, line, lines, isObj };
