// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The pages as the person wants them: their order and names, the parts of each, and pages of their own with the Deck's widgets and
// actions on them. Kept in a file of its own (layout.json); whatever is in it is checked as it is read.
'use strict';

const fs = require('fs');
const crypto = require('crypto');

// The parts of a page that can go, and where two or more can change places.
const PARTS = {
  home: { moves: true, of: { clock: 'Time and what comes next', notif: 'Newest notification', rezume: 'ReZume', media: 'What is playing', focus: 'Focus timer', devices: 'Connected devices' } },
  music: { moves: true, of: { time: 'Place in the song', lyrics: 'Lyrics', keys: 'Previous, play, next', loud: 'Volume' } },
  windows: { moves: true, of: { apps: 'Windows', desks: 'Desktops' }, stays: ['apps'] },
  devices: { moves: true, of: { list: 'Devices', sound: 'Sound', bluetooth: 'Bluetooth' } },
  notifs: { of: { apps: 'Filter by app', clear: 'Clear all' } },
  today: { moves: true, of: { events: 'Events and tasks', month: 'Month' }, stays: ['events'] },
  clips: { of: { find: 'Search' } },
  note: { of: { names: 'List of notes' } },
  ask: { of: { translate: 'Translate', search: 'Search the web' } },
  shelf: { of: { foot: 'Send to' } },
  power: { of: { computer: 'This computer', devices: 'Devices' } },
};
// What can stand on a page of one's own: [name, how wide at first (of 4)]
const WIDGETS = { clock: ['Clock', 2], media: ['What is playing', 4], cpu: ['CPU', 1], memory: ['Memory', 1], battery: ['Batteries', 2], volume: ['Volume slider', 2], brightness: ['Brightness slider', 2], mixer: ['App volumes', 4], event: ['Next event or task', 2], focus: ['Focus timer', 2], devices: ['Connected devices', 4], note: ['Latest note', 4] };
const ICONS = ['board', 'star', 'music', 'windows', 'devices', 'today', 'note', 'focus', 'web', 'keys', 'grid', 'folder', 'bolt', 'chip', 'dnd', 'notchie'];
// At first: what no other place in Notchie shows. The time is over every page, and the song has one of its own.
const START = ['cpu', 'memory', 'battery', 'volume', 'brightness', 'mixer'].map((what) => ({ k: 'widget', what }));
const WAS = 'clock2,cpu1,memory1,volume2,brightness2,media4,mixer4'; // up to 2.2.0; nobody changed it, so it goes along
const MAX_PAGES = 8, MAX_ITEMS = 24;
const text = (v, n) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const plain = (v) => typeof v === 'string' ? v.slice(0, 2000) : typeof v === 'boolean' || Number.isFinite(v) ? v : undefined;

function item(x) {
  if (!x || typeof x !== 'object') return null;
  const w = Math.min(4, Math.max(1, Math.round(Number(x.w)) || 0)), id = typeof x.id === 'string' && /^[a-z0-9]{1,16}$/.test(x.id) ? x.id : crypto.randomBytes(4).toString('hex');
  if (x.k === 'widget' && Object.hasOwn(WIDGETS, x.what)) return { id, k: 'widget', what: x.what, w: Number(x.w) ? w : WIDGETS[x.what][1] };
  if (x.k !== 'action' || typeof x.action !== 'string' || !/^[\w.-]{1,60}$/.test(x.action)) return null;
  const args = {};
  for (const [k, v] of Object.entries(x.args && typeof x.args === 'object' ? x.args : {}).slice(0, 12)) if (/^\w{1,30}$/.test(k) && plain(v) !== undefined) args[k] = plain(v);
  return { id, k: 'action', action: x.action, args, label: text(x.label, 40), icon: ICONS.includes(x.icon) ? x.icon : '', w: Number(x.w) ? w : 1 };
}
function page(x) {
  if (!x || !/^p-[a-z0-9]{1,16}$/.test(x.id)) return null;
  return { id: x.id, name: text(x.name, 24) || 'Widgets', icon: ICONS.includes(x.icon) ? x.icon : 'board', on: x.on !== false, items: (Array.isArray(x.items) ? x.items : []).map(item).filter(Boolean).slice(0, MAX_ITEMS) };
}
const by = (list, id, n) => { const i = list.findIndex((x) => (x.id || x) === id), to = i + Math.sign(n); if (i < 0 || to < 0 || to >= list.length) return false; [list[i], list[to]] = [list[to], list[i]]; return true; };
const before = (list, id, to) => { const at = (x) => list.findIndex((y) => (y.id || y) === x), i = at(id); if (i < 0 || to === id || (to && at(to) < 0)) return false; const [x] = list.splice(i, 1); list.splice(to ? at(to) : list.length, 0, x); return true; };

class Layout {
  // ready: a page of widgets is there from the start; deleted, it stays away
  constructor(file, tabs, ready = false) {
    this.file = file; this.own = tabs;
    let had = null;
    try { had = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* as it comes */ }
    if (!had || typeof had !== 'object') had = ready ? { pages: [{ id: 'p-widgets', name: 'Widgets', items: START }] } : {};
    this.pages = (Array.isArray(had.pages) ? had.pages : []).map(page).filter((x, i, l) => x && l.findIndex((y) => y && y.id === x.id) === i).slice(0, MAX_PAGES);
    { const p = this.find('p-widgets'); if (p && p.items.map((x) => `${x.what}${x.w}`).join() === WAS) p.items = START.map(item); }
    this.icons = {};
    for (const [k, v] of Object.entries(had.icons || {})) if (tabs.includes(k) && ICONS.includes(v)) this.icons[k] = v;
    this.names = {};
    for (const [k, v] of Object.entries(had.names || {})) if (tabs.includes(k) && text(v, 24)) this.names[k] = text(v, 24);
    this.parts = {};
    for (const [k, v] of Object.entries(had.parts || {})) if (Object.hasOwn(PARTS, k) && v) this.parts[k] = { order: this._order(k, v.order), off: (Array.isArray(v.off) ? v.off : []).filter((x) => Object.hasOwn(PARTS[k].of, x) && !(PARTS[k].stays || []).includes(x)) };
    this.order = this._all(Array.isArray(had.order) ? had.order : []);
  }

  _order(k, l) { const all = Object.keys(PARTS[k].of); return PARTS[k].moves && Array.isArray(l) ? [...new Set(l.filter((x) => all.includes(x))), ...all.filter((x) => !l.includes(x))] : all; }
  // Every page there is, those that are new to it where they come by themselves.
  _all(l) {
    const all = [...this.own, ...this.pages.map((p) => p.id)], out = [...new Set(l.filter((x) => all.includes(x)))];
    if (!out.length) return all;
    for (const x of all) if (!out.includes(x)) { const before = all[all.indexOf(x) - 1]; out.splice(before && out.includes(before) ? out.indexOf(before) + 1 : out.length, 0, x); }
    return out;
  }
  sort(tabs) { return [...tabs].sort((a, b) => this.order.indexOf(a) - this.order.indexOf(b)); }
  part(k) { return this.parts[k] || { order: Object.keys(PARTS[k].of), off: [] }; }
  // For its page: only what isn't as it comes.
  look() { return { names: this.names, icons: this.icons, parts: Object.fromEntries(Object.keys(PARTS).map((k) => [k, this.part(k)])), pages: this.pages.map((p) => ({ id: p.id, name: p.name, icon: p.icon, items: p.items })) }; }
  find(id) { return this.pages.find((p) => p.id === id); }

  // One change from the settings → true when it took.
  act(m) {
    const p = this.find(m.id), it = p && p.items.find((x) => x.id === m.item);
    const done = (() => {
      switch (m.a) {
        case 'move': return by(this.order, m.id, m.by);
        case 'name': if (p) { p.name = text(m.value, 24) || 'Widgets'; return true; } if (!this.own.includes(m.id)) return false; if (text(m.value, 24)) this.names[m.id] = text(m.value, 24); else delete this.names[m.id]; return true;
        case 'icon': if (!p && this.own.includes(m.id) && !m.value) { delete this.icons[m.id]; return true; } if (!ICONS.includes(m.value)) return false; if (p) p.icon = m.value; else if (this.own.includes(m.id)) this.icons[m.id] = m.value; else return false; return true;
        // dragged: before another one, or last
        case 'place': return before(this.order, m.id, m.before);
        case 'itemplace': return !!p && before(p.items, m.item, m.before);
        case 'partplace': { if (!Object.hasOwn(PARTS, m.id) || !PARTS[m.id].moves) return false; const x = this.parts[m.id] = structuredClone(this.part(m.id)); return before(x.order, m.part, m.before); }
        case 'on': if (!p) return false; p.on = m.value === true; return true;
        case 'part': { if (!Object.hasOwn(PARTS, m.id) || !Object.hasOwn(PARTS[m.id].of, m.part)) return false; const x = this.parts[m.id] = structuredClone(this.part(m.id)); x.off = x.off.filter((y) => y !== m.part); if (m.value === false && !(PARTS[m.id].stays || []).includes(m.part)) x.off.push(m.part); if (m.id === 'devices' && x.off.length === 3) x.off.pop(); return true; }
        case 'partmove': { if (!Object.hasOwn(PARTS, m.id) || !PARTS[m.id].moves) return false; const x = this.parts[m.id] = structuredClone(this.part(m.id)); return by(x.order, m.part, m.by); }
        case 'add': { if (this.pages.length >= MAX_PAGES) return false; const x = page({ id: `p-${crypto.randomBytes(4).toString('hex')}`, name: m.value || `Widgets${this.pages.length ? ` ${this.pages.length + 1}` : ''}`, items: START.slice(0, 5) }); this.pages.push(x); this.order.push(x.id); this.made = x.id; return true; }
        case 'remove': if (!p) return false; this.pages = this.pages.filter((x) => x !== p); this.order = this.order.filter((x) => x !== p.id); return true;
        case 'put': { const x = item(m.value); if (!p || !x || p.items.length >= MAX_ITEMS) return false; p.items.push(x); return true; }
        case 'take': if (!it) return false; p.items = p.items.filter((x) => x !== it); return true;
        case 'itemmove': return !!p && by(p.items, m.item, m.by);
        case 'item': { if (!it) return false; const x = item({ ...it, ...(m.value || {}), id: it.id, args: { ...it.args, ...((m.value || {}).args || {}) } }); if (!x) return false; p.items[p.items.indexOf(it)] = x; return true; }
        case 'reset': this.pages = this.pages.filter(() => true); this.names = {}; this.icons = {}; this.parts = {}; this.order = this._all([]); return true;
        default: return false;
      }
    })();
    if (done) fs.writeFileSync(this.file, JSON.stringify({ order: this.order, names: this.names, icons: this.icons, parts: this.parts, pages: this.pages }));
    return done;
  }
}

module.exports = { Layout, PARTS, WIDGETS, ICONS };
