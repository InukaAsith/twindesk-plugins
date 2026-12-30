// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What its settings page shows (ui/settings.html), as data: [{id, title, cards: [{title, note, rows}]}]. A row is one of its
// settings as the control that changes it, or a control of its own: {label, hint, kind, op, args, value, …}.
'use strict';

const { settings } = require('../twindesk-plugin.json');
const Pictures = require('./pictures.js');
const { PARTS, WIDGETS, ICONS } = require('./layout.js');

const WIDGET = Object.fromEntries(require('./widget.js').OPTIONS.map((x) => [x.key, x]));
const DEF = new Map([...settings, ...require('./widget.js').OPTIONS].map((x) => [x.key, x]));
// How a number moves on its slider: [step, unit]
const STEPS = { trayHigh: [2, 'px'], lineWide: [10, 'px'], wider: [5, '%'], taller: [5, '%'], moveX: [1, 'px'], moveY: [1, 'px'], atX: [0.5, '%'], atY: [0.5, '%'], widgetX: [0.5, '%'], veil: [5, '%'], wTurn: [5, 's'], wFont: [1, 'px'], wMost: [10, 'px'], glass: [5, '%'], level: [5, '%'], clear: [5, '%'], edge: [20, 'ms'], wait: [50, 'ms'], stay: [1, 's'], focus: [1, 'min'], rest: [1, 'min'], remind: [1, 'min'] };
const LIVE = ['trayHigh', 'lineWide', 'wider', 'taller', 'moveX', 'moveY', 'atX', 'atY', 'widgetX', 'clear', 'wFont', 'wMost', 'glass', 'level', 'veil']; // seen as it is dragged

function pages(o) {
  const { s, KEYS } = o;
  const row = (key, more) => {
    const d = DEF.get(key), r = { key, label: d.label, hint: d.hint || '', op: 'set', args: { key }, value: s[key] };
    if (d.type === 'bool') r.kind = 'switch';
    else if (d.type === 'choice') { r.kind = 'select'; r.options = d.options; } else if (d.type === 'color') { r.kind = 'color'; r.options = d.options; } else if (d.type === 'number') { const [step, unit] = STEPS[key] || [1, '']; Object.assign(r, { kind: 'slider', min: d.min, max: d.max, step, unit, live: LIVE.includes(key) }); } else Object.assign(r, { kind: 'input', max: d.max });
    return { ...r, ...more };
  };
  const pick = (key, more) => row(key, { kind: 'pick', options: DEF.get(key).options.filter((x) => x.value !== 'auto' || key in WIDGET).map((x) => ({ ...x, image: Pictures.of(key, x.value) })), ...more });
  const rows = (...l) => l.filter(Boolean).map((x) => (typeof x === 'string' ? row(x) : x));
  const spot = o.style === 'spot', round = o.real && o.style === 'notch', manual = s.place === 'manual';
  const move = (key, [min, max]) => max > min && row(key, { min, max, value: Math.min(max, Math.max(min, s[key])) });
  const key = (id, label) => ({ key: `key:${id}`, label, hint: o.whyKeys[id] || '', bad: !!o.whyKeys[id], kind: 'keys', op: 'key', args: { id }, value: o.keys[id] || '' });
  const widget = o.style === 'widget', dragged = 'Drag Notchie on the screen, or use the slider', solid = !['acrylic', 'mica', 'glass', 'dynamic'].includes(s.theme), seeing = ['acrylic', 'mica'].includes(s.theme);
  const screens = o.displays.length > 1 && row('display', { kind: 'select', options: [{ value: '', label: 'Primary' }, ...o.displays.map((d, i) => ({ value: d.id, label: d.name || `Display ${i + 1}` }))] });
  const match = (what, label, hint) => ({ label, hint, kind: 'button', button: 'Match', op: 'match', args: { what } });
  const themes = widget
    ? { title: 'Style', rows: rows(pick('widget', { value: o.kind }), o.kind === 'windows' && pick('wPanel'), o.kind === 'windows' && s.wPanel === 'solid' && 'wBack', !(o.kind === 'windows' && ['taskbar', 'solid'].includes(s.wPanel)) && pick('tone'), o.kind === 'windows' && o.real11 && ['acrylic', 'mica'].includes(s.wPanel) && 'veil', ...(o.kind === 'mac' ? ['glassTint', 'glass'] : []), pick('wPlate'), pick('wRound')) }
    : { title: 'Background', rows: rows(pick('theme', { options: pick('theme').options.filter((x) => x.value !== 'acrylic' || o.real11 || s.theme === 'acrylic') }), s.theme === 'custom' && 'back', !solid && s.theme !== 'dynamic' && pick('tone'), seeing && o.real11 && 'veil', ...(['glass', 'dynamic'].includes(s.theme) ? ['glassTint', 'glass', s.theme === 'dynamic' && 'level', 'shut', s.shut === 'colour' && 'shutColour'] : []), solid && 'clear', o.picks && match('taskbar', 'Match taskbar colour', 'Reads the colour of the taskbar or panel from the screen once'), o.picks && match('here', 'Match colour at this position', 'Reads the colour beside Notchie from the screen once')) };
  const shows = { title: 'Contents', rows: rows('wSong', s.wSong && pick('wKeys'), pick('wShow'), ...(s.wShow === 'lines' ? ['wLine1', 'wLine2'] : []), ...(['device', 'auto', 'turns'].includes(s.wShow) || (s.wShow === 'lines' && [s.wLine1, s.wLine2].some((x) => /^device/.test(x))) ? [row('wDevice', { kind: 'select', options: [{ value: '', label: 'Any' }, ...o.devices] })] : []), s.wShow === 'turns' && 'wTurn', ...(s.wShow === 'text' || (s.wShow === 'lines' && [s.wLine1, s.wLine2].some((x) => /^text/.test(x))) ? ['wTitle', 'wText'] : []), 'wTap', pick('wGrow')) };
  // ---- the pages: each a line with its place, its name, whether it shows, and what is on it ----
  const { layout } = o, order = layout.order.filter((id) => id !== 'windows' || o.windows), catalog = layout.pages.length ? o.catalog() : [];
  const itemOf = (x) => {
    if (x.k === 'widget') return { id: x.id, label: WIDGETS[x.what][0], sub: 'Widget', w: x.w, icon: SIGN[x.what] };
    const a = catalog.find((y) => y.id === x.action);
    return { id: x.id, label: x.label || (a ? a.label : x.action), sub: a ? a.group : 'Not available', w: x.w, action: true, name: x.label, icon: x.icon || 'bolt', fields: ((a && a.fields) || []).map((f) => ({ ...f, value: x.args[f.key] === undefined ? '' : x.args[f.key], options: f.type === 'device' ? [{ value: '', label: 'The last one connected' }, ...o.devices] : undefined })) };
  };
  const SIGN = { clock: 'focus', media: 'music', cpu: 'chip', memory: 'chip', battery: 'power', volume: 'loud', brightness: 'sun', mixer: 'loud', event: 'today', focus: 'focus', devices: 'devices', note: 'note' };
  const pageRow = (id, i) => {
    const own = layout.find(id), key2 = id === 'clips' ? 'clips' : `tab${id[0].toUpperCase()}${id.slice(1)}`, has = DEF.has(key2), P = PARTS[id], part = P && layout.part(id);
    return {
      key: `page:${id}`, label: o.titleOf(id), hint: own ? 'Widgets and actions' : id === 'power' ? 'Opens from the battery ring' : id === 'notchie' ? 'Opens with a click on Notchie' : has && DEF.get(key2).hint ? DEF.get(key2).hint : '', kind: 'page', id, first: i === 0, last: i === order.length - 1, name: own ? own.name : layout.names[id] || '', original: o.PAGES[id] || '',
      toggle: own ? { op: 'layout', args: { a: 'on', id }, value: own.on } : has ? { op: 'set', args: { key: key2 }, value: s[key2] } : null,
      icon: own ? own.icon : layout.icons[id] || id, bar: !['power', 'notchie'].includes(id),
      moves: !!(P && P.moves), parts: P ? part.order.map((x) => ({ id: x, label: P.of[x], on: !part.off.includes(x), stays: (P.stays || []).includes(x) })) : [],
      own: own ? { icon: own.icon, items: own.items.map(itemOf) } : null,
    };
  };
  const adding = layout.pages.length ? { widgets: Object.entries(WIDGETS).map(([value, [label]]) => ({ value, label })), actions: catalog.map((x) => ({ value: x.id, label: x.label, group: x.group, off: !x.ok })), icons: ICONS } : null;
  return [
    { id: 'type', title: 'Type', cards: [{ rows: rows(pick('style', { value: o.style }), o.real && { label: 'Built-in notch', hint: 'The notch shape surrounds it; other shapes sit below it', kind: 'info', value: round ? 'In use' : 'Not in use' }) }, themes] },
    ...(widget ? [{ id: 'widget', title: 'Widget', cards: [shows, { title: 'Layout', rows: rows(pick('wLines'), pick('wIcon'), 'wFont', 'wMost', row('size', { label: 'Size of the open panel', hint: '' })) }] }] : []),
    { id: 'position', title: 'Position', cards: [widget ? { note: o.wayland || '', rows: rows(pick('widgetAt', { hint: s.widgetAt === 'manual' ? dragged : DEF.get('widgetAt').hint }), ...(s.widgetAt === 'manual' ? ['widgetX', 'lock'] : []), screens) } :
      { note: o.wayland || '', rows: rows(pick('place', { hint: manual ? 'Drag Notchie on the screen, or use the sliders' : DEF.get('place').hint }), ...(manual ? ['atX', 'atY', 'lock'] : o.room ? [move('moveX', o.room.x), move('moveY', o.room.y)] : []), 'taskbar',
        screens) },
    ] },
    ...(widget ? [] : [{ id: 'shape', title: 'Size', cards: [
      { rows: rows(pick('size'), ...(round || spot ? [] : ['wider', 'taller']), 'high', s.high === 'lock' && 'trayHigh') },
      { title: 'Closed shape', rows: rows(!round && !spot && pick('width'), !spot && pick('clock'), pick('right'), s.right === 'bars' && 'waves') },
    ] }]),
    { id: 'look', title: 'Appearance', cards: [{ rows: rows('accent', 'tabColors') }, { title: 'Motion', rows: rows('still', !s.still && 'motion', !s.still && pick('alive'), o.careful && { label: 'Old graphics driver', hint: 'The driver of this computer’s Intel graphics is from before 2022, and such drivers can crash Windows. Notchie leaves out Acrylic, Mica and moving pictures, and its glass shows your wallpaper. Update the driver from Intel to have them', kind: 'info', value: '' }, { label: 'Preview', kind: 'button', button: 'Show', op: 'try' }) }] },
    { id: 'face', title: 'Face', cards: [{ rows: rows(pick('face')) }, ...(s.face === 'none' ? [] : [{ title: 'Behaviour', rows: rows('look', 'blink', 'sleep', 'acts', 'shift', 'dance') }, { title: 'Performance', rows: rows('frames', 'battery') }])] },
    { id: 'open', title: 'Opening', cards: [
      { rows: rows(pick('peek'), ...(s.peek === 'tray' ? [pick('open')] : [pick('peekOpen'), pick('open', { value: o.opening, options: pick('open').options.filter((x) => x.value !== 'hover') })]), 'wait', ...(s.peek !== 'tray' ? ['hello', 'cardNews', 'cardLive', 'cardShelf'] : [])) },
      { title: 'Hiding', rows: rows('show', 'edge', 'tuck', o.full ? { label: DEF.get('full').label, hint: o.full, kind: 'info', value: '' } : 'full') },
      { title: 'Input', rows: rows('wheel') },
    ] },
    { id: 'pages', title: 'Pages', cards: [{ note: 'Drag the icons and what is on a page to where you want them. The list below does the same with buttons.', rows: [{ key: 'editor', label: '', hint: '', kind: 'editor', pages: order.map((id, i) => pageRow(id, i)), adding, icons: ICONS }, ...order.map((id, i) => ({ ...pageRow(id, i), adding: layout.find(id) ? adding : null })), { label: 'Another page of widgets', hint: 'The Deck’s widgets and actions: sliders, CPU, app volumes, apps, shortcuts and more', kind: 'button', button: 'Add', op: 'layout', args: { a: 'add' }, opens: true }] }, ...(s.tabNote ? [{ title: 'Notes', rows: rows(row('sharedNotes', o.shared ? {} : { kind: 'info', value: 'Not installed', hint: 'With the Shared notepad plugin the Note page has the same notes on all your computers' })) }] : []), ...(o.windows && s.tabWindows ? [{ title: 'Windows', rows: rows('desks', o.carry && 'carry') }] : [])] },
    { id: 'media', title: 'Media', cards: [{ rows: rows('devicesMedia', !widget && 'titles', 'glow') }, { title: 'Lyrics', rows: rows('lyrics', ...(s.lyrics ? ['lyricsLook', !widget && 'restLyrics', !widget && s.restLyrics && (round ? 'notchLine' : 'lineWide')] : [])) }] },
    { id: 'alerts', title: 'Notifications', cards: [
      { rows: rows('popNotify', s.popNotify && 'popReply', s.popNotify && 'pending', o.system && row('sysNotify', o.systemWhy ? { hint: o.systemWhy, bad: true } : {}), 'popCall', 'popFile', 'popSend', 'popSong', 'popDevice', 'popBlue', 'popCharge', 'popRezume') },
      { rows: rows('stay') },
    ] },
    { id: 'time', title: 'Date and calendar', cards: [
      { rows: rows('topClock', s.topClock && 'ring', 'hours', 'week') },
      { title: 'Calendar', rows: rows({ label: 'iCal address', hint: o.calendar.says || (o.calendar.link ? 'Connected. Stored encrypted' : 'Secret address from Google Calendar, Outlook or iCloud. Stored encrypted'), bad: !!o.calendar.says, kind: 'input', password: true, op: 'calendar', value: o.calendar.link, placeholder: 'https://…/basic.ics', max: 2000 }, 'remind') },
      { title: 'Focus timer', rows: rows('focus', 'rest') },
    ] },
    ...(s.tabAsk ? [{ id: 'ask', title: 'Ask', cards: [{ rows: rows({ label: 'Gemini API key', hint: `${o.key ? 'Set' : 'Create one at aistudio.google.com'}. Stored encrypted. Requests go to Google`, kind: 'input', password: true, op: 'gemini', value: o.key, placeholder: 'API key', max: 200 }, ...(o.key ? ['askModel', 'askLanguage'] : [])) }] }] : []),
    { id: 'keys', title: 'Shortcuts', cards: Object.entries(KEYS).map(([title, l]) => ({ title, note: title === 'Devices' ? 'Numbered in the order the Devices page has them; Bluetooth devices by name.' : '', rows: Object.entries(l).map(([id, label]) => key(id, title === 'Pages' ? `Open ${label}` : label)) })) },
    { id: 'privacy', title: 'Privacy', cards: [{ rows: rows('private') }] },
  ];
}

module.exports = { pages };
