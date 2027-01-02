// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What the menu is looked at with in both its ways (test/menu.js): {name, tab, look, told: what it hears, then: for the page, both(menu): for the drawn one}[]
'use strict';

const LOOK = { style: 'island', narrow: true, place: 'top', custom: false, moves: false, k: 1, aside: false, mid: 0, flat: { left: false, right: false, top: true, bottom: false }, back: '', bar: null, match: '', glass: 40, level: 20, shut: 'black', shutColour: '#000000', veil: 45, glassTint: '#24283a', tone: 'auto', real: '', sysLight: false, light: false, locked: false, paint: { colour: '#202020', clear: 0, desktop: '' },
  q: 1, notch: null, under: 0, theme: 'black', accent: '#7cc4ff', motion: 'none', open: 'click', wait: 450, edge: 300, waves: true, devicesMedia: true, wheel: true, face: 'notchie', looks: true, blink: false, sleep: false, acts: false, shift: false, dance: 'off', frames: 'smooth', saver: true, away: false, right: 'bars', lyrics: false, titles: false, stay: 4, private: false, windows: false, mac: false, sized: false,
  tabs: ['home', 'music', 'shelf', 'windows', 'devices', 'notifs', 'today', 'ask', 'clips', 'note', 'rezume', 'focus', 'power', 'notchie'], minutes: { focus: 25, rest: 5 }, tuck: true, desks: true, clock: 'off', ring: 'battery', hours: '24', week: 'auto', topClock: true, tabColors: true, wider: 100, taller: 100, peek: 'hover', last: '', calm: false, tucked: false, wear: [], live: false, high: 0, beside: true, restLyrics: true, lineWide: 300, glow: false, popReply: true, pending: true, notchLine: true, cardNews: false, cardLive: false, cardShelf: false, hello: false,
  layout: null };
const ART = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SONG = { title: 'Morning light', artist: 'The Larks', app: 'Music', from: '', device: '', playing: false, art: ART, duration: 200, position: 70, ago: 0, can: {} };
const LINES = { t: 'lyrics', song: 'Morning light/The Larks', lines: ['The river runs', 'And the morning light comes in over all of the roofs of the town', 'Stay a while', '', 'Nobody knows', 'Where the larks go'].map((text, i) => ({ at: i * 30, text })) };
const layout = (more = {}) => { const { Layout } = require('../lib/layout.js'), fs = require('fs'), os = require('os'), path = require('path'), f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'notchie-')), 'layout.json'), v = new Layout(f, LOOK.tabs, true).look(); return { ...v, ...more, parts: { ...v.parts, ...more.parts } }; };

module.exports = (W, H) => {
  const all = [], base = layout(), add = (tab, name, told, look, more) => all.push({ tab, name: `${tab}: ${name}`, told: [{ t: 'battery', has: true, now: { level: 62, charging: false } }, { t: 'glance', list: [] }, { t: 'rezume', offer: null, on: true }, { t: 'focus', focus: null }, { t: 'cells', cells: [] }, { t: 'devices', devices: [] }, { t: 'going', going: [] }, { t: 'notifs', list: [], icons: {}, phones: 1 }, ...told], look: { ...LOOK, ring: 'time', layout: base, ...look }, ...more });
  const music = (m, more) => ({ t: 'music', music: m, places: [], on: 'here', level: null, ...more }), sound = { t: 'sound', sound: { level: 0.6, muted: false, phones: false, outputs: [{ id: 'a', name: 'Speakers', on: true }, { id: 'b', name: 'Headphones', on: false }] } }, places = [{ id: 'here', name: 'This computer' }, { id: 'p', name: 'Pixel 9' }];
  const looks = [{}, { topClock: false }, { face: 'none' }, { topClock: false, face: 'none' }, { custom: true }, { high: 420 }, { place: 'left', aside: true, narrow: false, mid: 300, flat: { left: true } }, { private: true }, { hours: '12' }];
  for (const l of looks) {
    add('music', JSON.stringify(l), [music(SONG), sound], l);
    add('music', `nothing ${JSON.stringify(l)}`, [music(null), sound], l);
    add('music', `places ${JSON.stringify(l)}`, [music({ ...SONG, from: 'Pixel 9' }, { places, on: 'p', level: 0.4 }), sound], l);
    add('music', `lyrics ${JSON.stringify(l)}`, [music(SONG), LINES, sound], { ...l, lyrics: true });
  }
  add('music', 'lyrics under it', [music(SONG), LINES, sound], { lyrics: true, beside: false });
  add('music', 'places, nothing', [music(null, { places, on: 'p' }), sound]);
  add('music', 'other order', [music(SONG), sound], { layout: layout({ parts: { music: { order: ['loud', 'keys', 'time', 'lyrics'], off: ['time'] } } }) });
  add('music', 'outputs', [music(SONG), sound], {}, { then: "document.getElementById('m-out').click()", both: (m) => { m.outs = true; } });
  const phone = (more) => ({ id: 'p', phone: true, name: 'Pixel 9', battery: 62, charging: false, connected: true, ...more }), devices = { t: 'devices', devices: [phone(), { id: 'c', phone: false, name: 'Studio computer', battery: null, charging: false, connected: true }, phone({ id: 'q', name: 'Old phone', connected: false })], came: [] };
  const offer = { t: 'rezume', offer: { title: 'Reading about larks', app: 'Chrome', kind: 'web', icon: '' }, on: true }, glance = { t: 'glance', list: [{ title: 'Dinner with Ada', at: Date.now() + 30.3 * 60000, end: Date.now() + 90 * 60000 }] }, focus = (kind, running, left) => ({ t: 'focus', focus: { kind, running, left, whole: 1500000 } });
  const cells = { t: 'cells', cells: [{ id: 'p', name: 'Pixel 9', phone: true, level: 0.15, charging: false }, { id: 'c', name: 'A laptop with quite a long name that has to be cut somewhere here', phone: false, level: 1, charging: true }] };
  for (const l of looks) {
    add('home', `little ${JSON.stringify(l)}`, [music(null), { t: 'devices', devices: [] }], l);
    add('home', `all ${JSON.stringify(l)}`, [music(SONG), devices, offer, glance, focus('focus', false, 600000)], l);
    add('power', JSON.stringify(l), [cells], l);
    add('rezume', JSON.stringify(l), [offer], l);
    add('focus', `idle ${JSON.stringify(l)}`, [{ t: 'focus', focus: null }], l);
    add('focus', `on ${JSON.stringify(l)}`, [focus('focus', true, 600000)], l);
  }
  add('power', 'none', [{ t: 'battery', has: false }, { t: 'cells', cells: [] }]); add('power', 'many', [{ t: 'cells', cells: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`, name: `Device ${i}`, phone: i % 2 > 0, level: i / 8, charging: i % 3 === 0 })) }]);
  add('rezume', 'nothing', [{ t: 'rezume', offer: null, on: true }]); add('rezume', 'off', [{ t: 'rezume', offer: null, on: false }]);
  add('focus', 'watch', [focus('watch', false, 65000)]); add('focus', 'break', [focus('rest', false, 65000)]); add('focus', 'own', [{ t: 'focus', focus: null }], { minutes: { focus: 40, rest: 5 } });
  const board = (...l) => layout({ pages: [{ id: 'p-x', name: 'Mine', icon: 'board', items: l.map(([what, w], i) => (what[0] === '!' ? { id: `i${i}`, k: 'action', action: 'a.b', args: {}, label: what.slice(1), icon: '', w } : { id: `i${i}`, k: 'widget', what, w })) }] }), tabs = [...LOOK.tabs, 'p-x'], now = { t: 'board', id: 'p-x', now: { load: { cpu: 12, memory: 64 }, bright: [{ id: '1', level: 0.7 }], mixer: [{ name: 'Firefox', level: 0.5 }, { name: 'A music player', level: 1 }, { name: 'Game', level: 0.2 }], note: 'Buy milk, and eggs, and when there is time left the bread from the baker at the corner of the street by the station' } };
  for (const l of looks) {
    add('p-x', `widgets ${JSON.stringify(l)}`, [music(SONG), devices, glance, sound, cells, now], { ...l, tabs, layout: board(['cpu', 1], ['memory', 1], ['battery', 2], ['volume', 2], ['brightness', 2], ['mixer', 4]) });
    add('p-x', `more ${JSON.stringify(l)}`, [music(null), devices, glance, now, { t: 'focus', focus: null }], { ...l, tabs, layout: board(['clock', 2], ['media', 4], ['event', 2], ['focus', 2], ['devices', 4], ['note', 4], ['!Lock it', 1], ['!A very long name', 1], ['mixer', 2], ['cpu', 2]) });
  }
  add('p-x', 'empty', [now], { tabs, layout: board() });
  const min = 60000, alert = (id, more) => ({ id, device: 'p', app: 'com.chat', appName: 'Chat', title: 'Ada', text: 'Are you coming tonight?', at: Date.now() - 5.2 * min, from: '', reply: true, picture: false, actions: [{ i: 0, label: 'Reply' }, { i: 1, label: 'Mark as read' }, { i: 2, label: 'Mute this conversation for a while' }], ...more });
  const news = (list, more) => ({ t: 'notifs', icons: {}, list, phones: 1, off: false, system: false, why: '', ...more }), long = 'The river runs under the bridge, and past the mill, and on by the long wall to where the boats are, and there it is wide and slow and the larks go over it all morning. '.repeat(5);
  const three = [alert('a'), alert('b', { app: 'com.mail', appName: 'Mail with a very long name for an app', title: 'Your order, which was sent this morning, comes tomorrow between nine and twelve', text: long, at: Date.now() - 200 * min, from: 'Pixel 9', reply: false, actions: [] }), alert('c', { title: '', picture: true }), alert('sys:1', { device: '', app: 'x', appName: 'Backup', title: 'Done', text: '', from: 'This computer', reply: false, actions: [], at: Date.now() - 3 * 1440 * min })];
  const open = (id) => ({ then: `told = '${id}'; drawAlerts()`, both: (m) => { m.told = id; m.near = true; } });
  for (const l of looks) {
    add('notifs', JSON.stringify(l), [news(three)], l);
    add('notifs', `open ${JSON.stringify(l)}`, [news(three)], l, open('a'));
  }
  add('notifs', 'long open', [news(three)], {}, open('b')); add('notifs', 'picture open', [news(three)], {}, open('c')); add('notifs', 'one', [news([alert('a')])]);
  add('notifs', 'one app', [news(three)], {}, { then: "onlyApp = 'Backup'; drawAlerts()", both: (m) => { m.onlyApp = 'Backup'; } });
  add('notifs', 'none', [news([])]); add('notifs', 'no phone', [news([], { phones: 0 })]); add('notifs', 'off', [news([], { off: true })]); add('notifs', 'why', [news([], { system: true, why: 'Windows doesn’t let TwinDesk read its notifications' })]);
  const more = { t: 'devices', devices: [...devices.devices, phone({ id: 'm', name: 'A phone with a name that is far too long for the line it is on', charging: true, media: { title: 'Evening', artist: 'The Larks', playing: true, art: ART } })], came: [] };
  const detail = (d) => ({ t: 'detail', id: 'p', device: { ...phone(), does: ['ring', 'lock'], ringing: false, media: { title: 'Evening', artist: 'The Larks', playing: true }, level: 0.4, quick: [{ id: 'wifi', on: true }, { id: 'bluetooth', on: false }, { id: 'data', on: true }, { id: 'hotspot', on: false }, { id: 'dnd', on: false }], ringer: 'normal', share: 'off', sharing: [{ path: 'a', label: 'Keyboard and mouse', on: true, fixed: false }, { path: 'b', label: 'Copy on one, paste on the other, pictures and files too', on: false, fixed: false }, { path: 'c', label: 'Files', on: false, fixed: true }], ...d } });
  const part = (p, id = '') => ({ then: `toPart('${p}', '${id}'); tolds.forEach(window.hear)`, both: (m) => require('../lib/menu/devices.js').open(m, { part: p, one: id }), late: true }), blue = (b) => ({ t: 'bluetooth', on: true, can: true, devices: [{ id: '1', name: 'Headphones', connected: true, audio: true }, { id: '2', name: 'A speaker', connected: false, audio: true }, { id: '3', name: 'Mouse', connected: true, audio: false }], ...b }), mixer = { t: 'mixer', can: true, apps: [{ name: 'Firefox', level: 0.5, muted: false }, { name: 'A music player with a long name', level: 1, muted: true }] };
  for (const l of looks) {
    add('devices', JSON.stringify(l), [more], l);
    add('devices', `sound ${JSON.stringify(l)}`, [more, sound, mixer], l, part('sound'));
    add('devices', `bluetooth ${JSON.stringify(l)}`, [more, blue()], l, part('bluetooth'));
    add('devices', `one ${JSON.stringify(l)}`, [more, detail()], l, part('one', 'p'));
  }
  add('devices', 'none', []); add('devices', 'computer', [more, { ...detail({ id: 'c', phone: false, name: 'Studio computer', battery: null, media: null, level: null, quick: [], ringer: '', share: null }), id: 'c' }], {}, part('one', 'c'));
  add('devices', 'no bluetooth', [blue({ can: false })], {}, part('bluetooth')); add('devices', 'joining', [blue(), { t: 'joining', id: '2' }], {}, part('bluetooth')); add('devices', 'no apps', [sound, { ...mixer, apps: [] }], {}, part('sound'));
  const files = [{ id: '/a', name: 'holiday.jpg', ext: 'JPG', folder: false, picture: false }, { id: '/b', name: 'A letter with quite a long name.pdf', ext: 'PDF', folder: false, picture: false }, { id: '/c', name: 'Work', ext: '', folder: true, picture: false }, { id: '/d', name: 'none', ext: '', folder: false, picture: false }], shelf = (n) => ({ t: 'shelf', count: n, items: Array.from({ length: n }, (_, i) => ({ ...files[i % 4], id: `/${i}` })) }), targets = { t: 'targets', share: 'Share', devices: [{ id: 'p', name: 'Pixel 9', phone: true }, { id: 'c', name: 'Studio computer', phone: false }, { id: 'd', name: 'Third', phone: false }] };
  const going = { t: 'going', going: [{ id: 'g', out: true, name: 'film.mp4', to: 'Pixel 9', files: 1, part: 0.4, left: 90, stop: true }, { id: 'h', out: false, name: 'A file with a name that is very much too long to be shown.zip', to: 'Studio computer', files: 1, part: 0.1, left: 20, stop: false }] };
  const wins = (n, more) => ({ id: n, title: `Window ${n} of it, with a title`, minimized: false, display: 'd', x: 0.1 * n, y: 0.1, width: 0.4, height: 0.5, ...more }), screens = { displays: [{ id: 'd', width: 1920, height: 1080, primary: true }, { id: 'e', width: 1280, height: 1024 }], can: { move: true, add: true }, desktops: [{ id: '1', current: true, windows: [] }, { id: '2', windows: [{ id: 9, app: 'Mail', icon: '', display: 'd', x: 0, y: 0, width: 1, height: 1 }] }] };
  const desk = (apps, m) => ({ t: 'windows', board: { ...screens, apps, ...m } }), two2 = [{ name: 'Firefox', icon: '', windows: [wins(1), wins(2, { title: 'News', minimized: true })] }, { name: 'Mail', icon: ART, windows: [wins(3)] }];
  const at = (h, m = 0) => { const d = new Date(); return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m); }, key = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const today = { t: 'today', linked: true, why: '', events: [{ start: Date.now() - min, end: Date.now() + 50 * min, title: 'Lunch', place: 'The mill', join: 'https://x.example' }, { start: at(9), end: at(10), title: 'Tomorrow’s', place: '', join: '' }, { start: at(0) - 86400000, end: at(0), day: true, title: 'A holiday with a name that is longer than its line', place: '' }], tasks: [{ id: 'a', text: 'Buy milk', day: key(Date.now()), time: '23:59', done: false }, { id: 'b', text: 'Call home', day: key(Date.now()), time: '', done: true }, { id: 'c', text: 'From before', day: key(Date.now() - 3 * 86400000), time: '', done: false }] };
  for (const l of looks) {
    add('shelf', JSON.stringify(l), [shelf(4), targets], l); add('shelf', `many ${JSON.stringify(l)}`, [shelf(17), { ...targets, share: '' }, going], l);
    add('windows', JSON.stringify(l), [desk(two2)], l); add('windows', `many ${JSON.stringify(l)}`, [desk([...two2, ...two2.map((a) => ({ ...a, name: `${a.name} 2`, windows: a.windows.map((w) => ({ ...w, id: w.id + 20 })) }))], { desktops: [] })], l);
    add('today', JSON.stringify(l), [today], l); add('notchie', JSON.stringify(l), [], l);
    add('notchie', `dressing ${JSON.stringify(l)}`, [], l, { then: 'wardrobe(true)', both: (m) => { m.dressing = true; m.robe = 1; } });
  }
  add('shelf', 'none', [shelf(0), { t: 'targets', share: '', devices: [] }]); add('shelf', 'none to send to', [shelf(1), { t: 'targets', share: '', devices: [] }]); add('shelf', 'no foot', [shelf(4)], { layout: layout({ parts: { shelf: { order: ['foot'], off: ['foot'] } } }) });
  add('windows', 'none', [desk([])]); add('windows', 'one on', [desk(two2)], {}, { then: 'chosen = 1; drawWindows()', both: (m) => { m.chosen = 1; } }); add('windows', 'desks first', [desk(two2)], { layout: layout({ parts: { windows: { order: ['desks', 'apps'], off: [] } } }) }); add('windows', 'many desks', [desk(two2, { desktops: Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, current: i === 5, windows: [] })) })]);
  add('windows', 'held', [desk(two2)], { topClock: false }, { then: "grab = { id: 1, app: board.apps[0], x: 0, y: 0, on: false }; dragWindow({ clientX: 360, clientY: 100 })", both: (m, i) => { const q = require('../lib/menu/windows.js'), app = m.board.apps[0]; q.pulled(m, app, app.windows[0], 200, 90, 'start'); i.list(); q.pulled(m, app, app.windows[0], 200, 90, 'move'); } });
  add('today', 'nothing', [{ ...today, events: [], tasks: [] }]); add('today', 'no calendar', [{ ...today, events: [], tasks: [], linked: false }]); add('today', 'why', [{ ...today, events: [], tasks: [], linked: false, why: 'Your calendar could not be read, as the address it has answers with a page and not with a calendar' }]);
  add('today', 'tomorrow', [today], {}, { then: "dayOn = dayKey(Date.now() + 86400000); drawToday()", both: (m) => { m.dayOn = key(Date.now() + 86400000); } }); add('today', 'month first', [today], { layout: layout({ parts: { today: { order: ['month', 'events'], off: [] } } }) }); add('today', 'no month', [today], { layout: layout({ parts: { today: { order: ['events', 'month'], off: ['month'] } } }) });
  add('today', 'next month', [today], {}, { then: "document.getElementById('after').click()", both: (m) => { m.monthAt = 1; } });
  add('notchie', 'eyes', [], { face: 'eyes' }, { then: 'wardrobe(true)', both: (m) => { m.dressing = true; m.robe = 1; } });
  return all;
};
module.exports.LOOK = LOOK;
